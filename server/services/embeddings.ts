import type { GlossaryEntry } from "@shared/search-core";
import { FaqModel, GlossaryModel, KnowledgeChunkModel, ProductModel, type Faq, type Glossary, type Product } from "../db/models";
import { embedTexts } from "../lib/ai";

const glossaryCache = new Map<string, { at: number; entries: GlossaryEntry[] }>();

export async function loadGlossary(dealerId: string): Promise<GlossaryEntry[]> {
  const hit = glossaryCache.get(dealerId);
  if (hit && Date.now() - hit.at < 60_000) return hit.entries;
  const rows = await GlossaryModel.find({ $or: [{ dealerId: null }, { dealerId }] }).lean<Glossary[]>();
  const entries = rows.map((r) => ({ term: r.term, variants: r.variants, meaningEn: r.meaningEn, category: r.category, filter: r.filter }));
  glossaryCache.set(dealerId, { at: Date.now(), entries });
  return entries;
}

export function clearGlossaryCache() {
  glossaryCache.clear();
}

export function productEmbeddingText(p: Pick<Product, "name" | "nameUr" | "brand" | "category" | "animalTypes" | "purpose" | "proteinPct" | "description" | "descriptionUr">) {
  return [
    p.name,
    p.nameUr,
    p.brand,
    `category: ${p.category.replace("_", " ")}`,
    p.animalTypes?.length ? `for: ${p.animalTypes.join(", ")}` : "",
    p.purpose?.length ? `purpose: ${p.purpose.join(", ")}` : "",
    p.proteinPct ? `protein ${p.proteinPct}%` : "",
    p.description,
    p.descriptionUr,
  ]
    .filter(Boolean)
    .join(". ");
}

const faqText = (f: Pick<Faq, "question" | "answer" | "answerUr">) => `${f.question}\n${f.answer}\n${f.answerUr ?? ""}`;

export async function embedProduct(p: Product) {
  const g = await loadGlossary(p.dealerId);
  const { vectors, model } = await embedTexts([productEmbeddingText(p)], "document", g);
  await ProductModel.updateOne({ _id: p.id }, { $set: { embedding: vectors[0], embeddingModel: model } });
}

export async function embedFaq(f: Faq) {
  const g = await loadGlossary(f.dealerId);
  const { vectors, model } = await embedTexts([faqText(f)], "document", g);
  await FaqModel.updateOne({ _id: f.id }, { $set: { embedding: vectors[0], embeddingModel: model } });
}

/** Re-embed everything for a dealer (after switching provider/model). */
export async function reembedAll(dealerId: string) {
  const g = await loadGlossary(dealerId);
  const ps = await ProductModel.find({ dealerId }).lean<Product[]>();
  for (let i = 0; i < ps.length; i += 50) {
    const batch = ps.slice(i, i + 50);
    const { vectors, model } = await embedTexts(batch.map(productEmbeddingText), "document", g);
    await ProductModel.bulkWrite(batch.map((p, j) => ({ updateOne: { filter: { _id: p.id }, update: { $set: { embedding: vectors[j], embeddingModel: model } } } })));
  }
  const fs = await FaqModel.find({ dealerId }).lean<Faq[]>();
  for (let i = 0; i < fs.length; i += 50) {
    const batch = fs.slice(i, i + 50);
    const { vectors, model } = await embedTexts(batch.map(faqText), "document", g);
    await FaqModel.bulkWrite(batch.map((f, j) => ({ updateOne: { filter: { _id: f.id }, update: { $set: { embedding: vectors[j], embeddingModel: model } } } })));
  }
  const cs = await KnowledgeChunkModel.find({ dealerId }, { sourceLabel: 1, text: 1 }).lean();
  for (let i = 0; i < cs.length; i += 50) {
    const batch = cs.slice(i, i + 50);
    const { vectors, model } = await embedTexts(batch.map((c) => `${c.sourceLabel}\n${c.text}`), "document", g);
    await KnowledgeChunkModel.bulkWrite(batch.map((c, j) => ({ updateOne: { filter: { _id: c._id }, update: { $set: { embedding: vectors[j], embeddingModel: model } } } })));
  }
  return { products: ps.length, faqs: fs.length, chunks: cs.length };
}

export async function embeddingCoverage(dealerId: string, currentModel: string) {
  const [ps, fs, cs] = await Promise.all([
    ProductModel.find({ dealerId }, { embeddingModel: 1 }).lean(),
    FaqModel.find({ dealerId }, { embeddingModel: 1 }).lean(),
    KnowledgeChunkModel.find({ dealerId }, { embeddingModel: 1 }).lean(),
  ]);
  const all = [...ps, ...fs, ...cs];
  return { total: all.length, current: all.filter((x) => x.embeddingModel === currentModel).length, stale: all.filter((x) => x.embeddingModel !== currentModel).length };
}
