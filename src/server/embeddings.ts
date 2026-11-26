import { and, eq, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { faqs, glossary, knowledgeChunks, products, type Faq, type Product } from "@/db/schema";
import { embedTexts } from "@/lib/ai";
import type { GlossaryEntry } from "@/lib/search-core";

const glossaryCache = new Map<string, { at: number; entries: GlossaryEntry[] }>();

export async function loadGlossary(dealerId: string): Promise<GlossaryEntry[]> {
  const hit = glossaryCache.get(dealerId);
  if (hit && Date.now() - hit.at < 60_000) return hit.entries;
  const rows = await db
    .select()
    .from(glossary)
    .where(or(isNull(glossary.dealerId), eq(glossary.dealerId, dealerId)));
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

export async function embedProduct(p: Product) {
  const g = await loadGlossary(p.dealerId);
  const { vectors, model } = await embedTexts([productEmbeddingText(p)], "document", g);
  await db.update(products).set({ embedding: vectors[0], embeddingModel: model }).where(eq(products.id, p.id));
}

export async function embedFaq(f: Faq) {
  const g = await loadGlossary(f.dealerId);
  const { vectors, model } = await embedTexts([`${f.question}\n${f.answer}\n${f.answerUr ?? ""}`], "document", g);
  await db.update(faqs).set({ embedding: vectors[0], embeddingModel: model }).where(eq(faqs.id, f.id));
}

/** Re-embed everything for a dealer (after switching provider/model). */
export async function reembedAll(dealerId: string) {
  const g = await loadGlossary(dealerId);
  const ps = await db.select().from(products).where(eq(products.dealerId, dealerId));
  for (let i = 0; i < ps.length; i += 50) {
    const batch = ps.slice(i, i + 50);
    const { vectors, model } = await embedTexts(batch.map(productEmbeddingText), "document", g);
    await Promise.all(batch.map((p, j) => db.update(products).set({ embedding: vectors[j], embeddingModel: model }).where(eq(products.id, p.id))));
  }
  const fs = await db.select().from(faqs).where(eq(faqs.dealerId, dealerId));
  for (let i = 0; i < fs.length; i += 50) {
    const batch = fs.slice(i, i + 50);
    const { vectors, model } = await embedTexts(batch.map((f) => `${f.question}\n${f.answer}\n${f.answerUr ?? ""}`), "document", g);
    await Promise.all(batch.map((f, j) => db.update(faqs).set({ embedding: vectors[j], embeddingModel: model }).where(eq(faqs.id, f.id))));
  }
  const cs = await db.select().from(knowledgeChunks).where(eq(knowledgeChunks.dealerId, dealerId));
  for (let i = 0; i < cs.length; i += 50) {
    const batch = cs.slice(i, i + 50);
    const { vectors, model } = await embedTexts(batch.map((c) => `${c.sourceLabel}\n${c.text}`), "document", g);
    await Promise.all(
      batch.map((c, j) => db.update(knowledgeChunks).set({ embedding: vectors[j], embeddingModel: model }).where(eq(knowledgeChunks.id, c.id))),
    );
  }
  return { products: ps.length, faqs: fs.length, chunks: cs.length };
}

export async function embeddingCoverage(dealerId: string, currentModel: string) {
  const ps = await db.select({ m: products.embeddingModel }).from(products).where(eq(products.dealerId, dealerId));
  const fs = await db.select({ m: faqs.embeddingModel }).from(faqs).where(eq(faqs.dealerId, dealerId));
  const cs = await db.select({ m: knowledgeChunks.embeddingModel }).from(knowledgeChunks).where(eq(knowledgeChunks.dealerId, dealerId));
  const all = [...ps, ...fs, ...cs];
  return { total: all.length, current: all.filter((x) => x.m === currentModel).length, stale: all.filter((x) => x.m !== currentModel).length };
}

export { and };
