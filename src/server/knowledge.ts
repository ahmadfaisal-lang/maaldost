import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { faqs, glossary, knowledgeChunks, knowledgeDocs } from "@/db/schema";
import { describeImageForText, embedTexts } from "@/lib/ai";
import { chunkDocument, guessLang } from "@/lib/chunk";
import { storage } from "@/lib/storage";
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
  const [doc] = await db.select().from(knowledgeDocs).where(and(eq(knowledgeDocs.dealerId, dealerId), eq(knowledgeDocs.id, docId))).limit(1);
  if (!doc) throw new Error("Doc not found");
  try {
    await db.update(knowledgeDocs).set({ status: "processing", error: null }).where(eq(knowledgeDocs.id, docId));
    const text = doc.rawText ?? "";
    const chunks = chunkDocument(text, doc.title);
    const g = await loadGlossary(dealerId);
    const { vectors, model } = await embedTexts(chunks.map((c) => `${c.sourceLabel}\n${c.text}`), "document", g);
    await db.delete(knowledgeChunks).where(eq(knowledgeChunks.docId, docId));
    if (chunks.length) {
      await db.insert(knowledgeChunks).values(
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
    await db.update(knowledgeDocs).set({ status: "ready", chunkCount: chunks.length }).where(eq(knowledgeDocs.id, docId));
    return { chunks: chunks.length };
  } catch (err) {
    await db.update(knowledgeDocs).set({ status: "failed", error: (err as Error).message.slice(0, 500) }).where(eq(knowledgeDocs.id, docId));
    throw err;
  }
}

export async function createDocFromUpload(
  dealerId: string,
  p: { title: string; kind: "feeding_guide" | "faq" | "policy" | "product_sheet"; file?: { data: Uint8Array; mimeType: string; name: string } | null; text?: string | null },
) {
  let fileUrl: string | null = null;
  let rawText = p.text ?? null;
  let mimeType = "text/markdown";
  const [doc] = await db.insert(knowledgeDocs).values({ dealerId, title: p.title, kind: p.kind, status: "processing" }).returning();
  try {
    if (p.file) {
      mimeType = p.file.mimeType || "application/octet-stream";
      const stored = await storage().put(p.file.data, { mimeType, prefix: "knowledge" });
      fileUrl = stored.url;
      rawText = await extractText(p.file.data, mimeType);
    }
    await db.update(knowledgeDocs).set({ fileUrl, rawText, mimeType }).where(eq(knowledgeDocs.id, doc.id));
    await processDoc(dealerId, doc.id);
  } catch (err) {
    await db.update(knowledgeDocs).set({ status: "failed", error: (err as Error).message.slice(0, 500) }).where(eq(knowledgeDocs.id, doc.id));
  }
  return doc.id;
}

export async function listDocs(dealerId: string) {
  return db.select().from(knowledgeDocs).where(eq(knowledgeDocs.dealerId, dealerId)).orderBy(desc(knowledgeDocs.createdAt));
}

export async function docChunks(dealerId: string, docId: string) {
  return db
    .select({ id: knowledgeChunks.id, text: knowledgeChunks.text, sourceLabel: knowledgeChunks.sourceLabel, position: knowledgeChunks.position, lang: knowledgeChunks.lang, embeddingModel: knowledgeChunks.embeddingModel })
    .from(knowledgeChunks)
    .where(and(eq(knowledgeChunks.dealerId, dealerId), eq(knowledgeChunks.docId, docId)))
    .orderBy(asc(knowledgeChunks.position));
}

export async function deleteDoc(dealerId: string, docId: string) {
  await db.delete(knowledgeDocs).where(and(eq(knowledgeDocs.dealerId, dealerId), eq(knowledgeDocs.id, docId)));
}

export async function listFaqs(dealerId: string) {
  return db.select().from(faqs).where(eq(faqs.dealerId, dealerId)).orderBy(asc(faqs.question));
}

export async function upsertFaq(dealerId: string, p: { id?: string; question: string; answer: string; answerUr?: string | null }) {
  const row = p.id
    ? (await db.update(faqs).set({ question: p.question, answer: p.answer, answerUr: p.answerUr ?? null, isSample: false }).where(and(eq(faqs.dealerId, dealerId), eq(faqs.id, p.id))).returning())[0]
    : (await db.insert(faqs).values({ dealerId, question: p.question, answer: p.answer, answerUr: p.answerUr ?? null }).returning())[0];
  if (row) await embedFaq(row);
  return row;
}

export async function deleteFaq(dealerId: string, id: string) {
  await db.delete(faqs).where(and(eq(faqs.dealerId, dealerId), eq(faqs.id, id)));
}

export async function addGlossaryTerm(dealerId: string, p: { term: string; variants: string[]; meaningEn: string; category?: string }) {
  const [row] = await db.insert(glossary).values({ dealerId, term: p.term.toLowerCase(), variants: p.variants, meaningEn: p.meaningEn, category: p.category ?? "dealer" }).returning();
  clearGlossaryCache();
  return row;
}

export async function listGlossary(dealerId: string) {
  return (await loadGlossary(dealerId)).sort((a, b) => a.term.localeCompare(b.term));
}
