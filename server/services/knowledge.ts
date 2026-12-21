import { chunkDocument, guessLang } from "@shared/chunk";
import type { KnowledgeKind } from "@shared/types";
import { FaqModel, GlossaryModel, KnowledgeChunkModel, KnowledgeDocModel, type Faq, type KnowledgeDoc } from "../db/models";
import { describeImageForText, embedTexts } from "../lib/ai";
import { storage } from "../lib/storage";
import { clearGlossaryCache, embedFaq, loadGlossary } from "./embeddings";

export async function extractText(data: Uint8Array, mimeType: string): Promise<string> {
  if (mimeType === "application/pdf") {
    const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(data);
    const { text } = await pdfText(pdf, { mergePages: true });
    return Array.isArray(text) ? text.join("\n\n") : text;
  }
  if (mimeType.startsWith("image/")) {
    const t = await describeImageForText(data, mimeType);
    if (!t) throw new Error("Reading images needs an LLM key (vision model). Upload text/markdown/PDF instead.");
    return t;
  }
  return new TextDecoder().decode(data);
}

/** Chunk + embed a document's text, replacing old chunks. */
export async function processDoc(dealerId: string, docId: string) {
  const doc = await KnowledgeDocModel.findOne({ _id: docId, dealerId }).lean<KnowledgeDoc>();
  if (!doc) throw new Error("Doc not found");
  try {
    await KnowledgeDocModel.updateOne({ _id: docId }, { $set: { status: "processing", error: null } });
    const chunks = chunkDocument(doc.rawText ?? "", doc.title);
    const g = await loadGlossary(dealerId);
    const { vectors, model } = await embedTexts(chunks.map((c) => `${c.sourceLabel}\n${c.text}`), "document", g);
    await KnowledgeChunkModel.deleteMany({ docId });
    if (chunks.length) {
      await KnowledgeChunkModel.insertMany(
        chunks.map((c, i) => ({
          docId,
          dealerId,
          position: c.position,
          text: c.text,
          lang: guessLang(c.text),
          sourceLabel: c.sourceLabel,
          embedding: vectors[i],
          embeddingModel: model,
        })),
      );
    }
    await KnowledgeDocModel.updateOne({ _id: docId }, { $set: { status: "ready", chunkCount: chunks.length } });
    return { chunks: chunks.length };
  } catch (err) {
    await KnowledgeDocModel.updateOne({ _id: docId }, { $set: { status: "failed", error: (err as Error).message.slice(0, 500) } });
    throw err;
  }
}

export async function createDocFromUpload(
  dealerId: string,
  p: { title: string; kind: KnowledgeKind; file?: { data: Uint8Array; mimeType: string; name: string } | null; text?: string | null },
) {
  let fileUrl: string | null = null;
  let rawText = p.text ?? null;
  let mimeType = "text/markdown";
  const doc = await KnowledgeDocModel.create({ dealerId, title: p.title, kind: p.kind, status: "processing" });
  try {
    if (p.file) {
      mimeType = p.file.mimeType || "application/octet-stream";
      const stored = await storage().put(p.file.data, { mimeType, prefix: "knowledge" });
      fileUrl = stored.url;
      rawText = await extractText(p.file.data, mimeType);
    }
    await KnowledgeDocModel.updateOne({ _id: doc.id }, { $set: { fileUrl, rawText, mimeType } });
    await processDoc(dealerId, doc.id);
  } catch (err) {
    await KnowledgeDocModel.updateOne({ _id: doc.id }, { $set: { status: "failed", error: (err as Error).message.slice(0, 500) } });
  }
  return doc.id as string;
}

export async function listDocs(dealerId: string) {
  return KnowledgeDocModel.find({ dealerId }, { rawText: 0 }).sort({ createdAt: -1 }).lean<KnowledgeDoc[]>();
}

export async function docChunks(dealerId: string, docId: string) {
  const rows = await KnowledgeChunkModel.find({ dealerId, docId }, { text: 1, sourceLabel: 1, position: 1, lang: 1, embeddingModel: 1 }).sort({ position: 1 }).lean();
  return rows.map((c) => ({ id: c._id, text: c.text, sourceLabel: c.sourceLabel, position: c.position, lang: c.lang, embeddingModel: c.embeddingModel }));
}

export async function deleteDoc(dealerId: string, docId: string) {
  const r = await KnowledgeDocModel.deleteOne({ _id: docId, dealerId });
  if (r.deletedCount) await KnowledgeChunkModel.deleteMany({ docId });
}

export async function listFaqs(dealerId: string) {
  return FaqModel.find({ dealerId }, { embedding: 0 }).sort({ question: 1 }).lean<Faq[]>();
}

export async function upsertFaq(dealerId: string, p: { id?: string; question: string; answer: string; answerUr?: string | null }) {
  const values = { question: p.question, answer: p.answer, answerUr: p.answerUr ?? null };
  const row = p.id
    ? await FaqModel.findOneAndUpdate({ _id: p.id, dealerId }, { $set: { ...values, isSample: false } }, { returnDocument: "after" }).lean<Faq>()
    : ((await FaqModel.create({ ...values, dealerId })).toObject() as unknown as Faq);
  if (!row) return null;
  await embedFaq(row);
  const { embedding: _e, ...rest } = row;
  return rest;
}

export async function deleteFaq(dealerId: string, id: string) {
  await FaqModel.deleteOne({ _id: id, dealerId });
}

export async function addGlossaryTerm(dealerId: string, p: { term: string; variants: string[]; meaningEn: string; category?: string }) {
  const row = await GlossaryModel.create({ dealerId, term: p.term.toLowerCase(), variants: p.variants, meaningEn: p.meaningEn, category: p.category ?? "dealer" });
  clearGlossaryCache();
  return row.toJSON();
}

export async function listGlossary(dealerId: string) {
  return (await loadGlossary(dealerId)).sort((a, b) => a.term.localeCompare(b.term));
}
