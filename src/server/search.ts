/**
 * Hybrid semantic search (plan Section 6.2):
 * normalize -> glossary expansion -> LLM rewrite (cached) -> pgvector cosine + keyword (tsvector / pg_trgm) -> RRF -> filter boost.
 */
import { and, cosineDistance, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { faqs, knowledgeChunks, knowledgeDocs, products, searchLogs, type SearchFilters } from "@/db/schema";
import { embedTexts, rewriteQuery } from "@/lib/ai";
import {
  boostScore,
  expandWithGlossary,
  filterMatches,
  HOWTO_BOOST,
  isHowToQuery,
  mergeFilters,
  reciprocalRankFusion,
  snippet,
} from "@/lib/search-core";
import { loadGlossary } from "./embeddings";

export interface SearchHit {
  key: string;
  type: "product" | "guide" | "faq";
  id: string;
  title: string;
  snippet: string;
  sourceLabel: string;
  score: number;
  ranks: Record<string, number>;
  vectorSimilarity?: number;
  product?: {
    pricePerBag: number;
    bagKg: number;
    stockBags: number;
    category: string;
    animalTypes: string[];
    purpose: string[];
    proteinPct: number | null;
    isSample: boolean;
    nameUr: string | null;
  };
  filterMatches?: number;
}

export interface SearchResponse {
  query: string;
  normalized: string;
  expanded: string;
  rewrite: { english: string; urdu: string } | null;
  filters: SearchFilters;
  embeddingModel: string;
  results: SearchHit[];
}

const KEYWORD_STOP = new Set(["ka", "ki", "ke", "hai", "kya", "ko", "se", "mein", "wali", "wala", "liye", "the", "for", "and", "of", "a", "is", "me", "meri", "mera", "do", "de"]);

function keywordTokens(text: string): string[] {
  const toks = text
    .toLowerCase()
    .split(/[^a-z0-9؀-ۿ]+/)
    .filter((t) => t.length >= 2 && !KEYWORD_STOP.has(t));
  return [...new Set(toks)].slice(0, 24);
}

function tsQuery(tokens: string[]): string | null {
  if (!tokens.length) return null;
  return tokens.map((t) => `${t.replace(/'/g, "")}:*`).join(" | ");
}

export async function hybridSearch(
  dealerId: string,
  query: string,
  opts: { limit?: number; source?: "agent" | "tester" | "api"; useLlm?: boolean; log?: boolean } = {},
): Promise<SearchResponse> {
  const limit = Math.min(Math.max(opts.limit ?? 8, 1), 30);
  const glossary = await loadGlossary(dealerId);
  const exp = expandWithGlossary(query, glossary);

  const rw = opts.useLlm === false ? null : await rewriteQuery(query);
  const rwFilters: SearchFilters = rw
    ? {
        animal: rw.animal !== "none" ? rw.animal : undefined,
        purpose: rw.purpose !== "none" ? rw.purpose : undefined,
        category: rw.category !== "none" ? rw.category : undefined,
      }
    : {};
  const filters = mergeFilters(exp.filters, rwFilters);

  const vectorText = [query, exp.meanings.join(" "), rw?.english, rw?.urdu].filter(Boolean).join("\n");
  const { vectors, model } = await embedTexts([vectorText], "query", glossary);
  const qvec = vectors[0];

  const kwTokens = keywordTokens([exp.expanded, rw?.english ?? "", rw?.urdu ?? ""].join(" "));
  const tsq = tsQuery(kwTokens);
  const trgmText = exp.normalized;

  // ---- vector lists
  const pDist = cosineDistance(products.embedding, qvec);
  const vecProducts = await db
    .select({ p: products, dist: pDist })
    .from(products)
    .where(and(eq(products.dealerId, dealerId), eq(products.active, true), isNotNull(products.embedding), eq(products.embeddingModel, model)))
    .orderBy(pDist)
    .limit(20);

  const cDist = cosineDistance(knowledgeChunks.embedding, qvec);
  const vecChunks = await db
    .select({ c: knowledgeChunks, dist: cDist })
    .from(knowledgeChunks)
    .innerJoin(knowledgeDocs, eq(knowledgeDocs.id, knowledgeChunks.docId))
    .where(and(eq(knowledgeChunks.dealerId, dealerId), isNotNull(knowledgeChunks.embedding), eq(knowledgeChunks.embeddingModel, model)))
    .orderBy(cDist)
    .limit(20);

  const fDist = cosineDistance(faqs.embedding, qvec);
  const vecFaqs = await db
    .select({ f: faqs, dist: fDist })
    .from(faqs)
    .where(and(eq(faqs.dealerId, dealerId), isNotNull(faqs.embedding), eq(faqs.embeddingModel, model)))
    .orderBy(fDist)
    .limit(20);

  // ---- keyword lists
  const productText = sql`coalesce(${products.name},'') || ' ' || coalesce(${products.nameUr},'') || ' ' || coalesce(${products.brand},'') || ' ' || ${products.category} || ' ' || array_to_string(${products.animalTypes}, ' ') || ' ' || array_to_string(${products.purpose}, ' ') || ' ' || coalesce(${products.description},'')`;
  const productRank = sql<number>`greatest(similarity(${products.name}, ${trgmText}), similarity(coalesce(${products.nameUr}, ''), ${trgmText}), word_similarity(${trgmText}, ${products.name}))
        + ${tsq ? sql`ts_rank(to_tsvector('simple', ${productText}), to_tsquery('simple', ${tsq}))` : sql`0`}`;
  const kwProducts = await db
    .select({ p: products, rank: productRank })
    .from(products)
    .where(
      and(
        eq(products.dealerId, dealerId),
        eq(products.active, true),
        sql`(similarity(${products.name}, ${trgmText}) > 0.12 OR word_similarity(${trgmText}, ${products.name}) > 0.3
          OR similarity(coalesce(${products.nameUr}, ''), ${trgmText}) > 0.12
          ${tsq ? sql`OR to_tsvector('simple', ${productText}) @@ to_tsquery('simple', ${tsq})` : sql``})`,
      ),
    )
    .orderBy(desc(productRank))
    .limit(20);

  const chunkRank = sql<number>`ts_rank(${knowledgeChunks.tsv}, to_tsquery('simple', ${tsq ?? ""}))`;
  const kwChunks = tsq
    ? await db
        .select({ c: knowledgeChunks, rank: chunkRank })
        .from(knowledgeChunks)
        .where(and(eq(knowledgeChunks.dealerId, dealerId), sql`${knowledgeChunks.tsv} @@ to_tsquery('simple', ${tsq})`))
        .orderBy(desc(chunkRank))
        .limit(20)
    : [];

  const faqText = sql`${faqs.question} || ' ' || ${faqs.answer} || ' ' || coalesce(${faqs.answerUr}, '')`;
  const faqRank = sql<number>`ts_rank(to_tsvector('simple', ${faqText}), to_tsquery('simple', ${tsq ?? ""}))`;
  const kwFaqs = tsq
    ? await db
        .select({ f: faqs, rank: faqRank })
        .from(faqs)
        .where(and(eq(faqs.dealerId, dealerId), sql`to_tsvector('simple', ${faqText}) @@ to_tsquery('simple', ${tsq})`))
        .orderBy(desc(faqRank))
        .limit(20)
    : [];

  // ---- build hits
  const hits = new Map<string, SearchHit>();
  const productHit = (p: typeof products.$inferSelect, sim?: number): SearchHit => ({
    key: `product:${p.id}`,
    type: "product",
    id: p.id,
    title: p.name,
    snippet: snippet(p.description || p.name),
    sourceLabel: "Catalog",
    score: 0,
    ranks: {},
    vectorSimilarity: sim,
    product: {
      pricePerBag: p.pricePerBag,
      bagKg: p.bagKg,
      stockBags: p.stockBags,
      category: p.category,
      animalTypes: p.animalTypes,
      purpose: p.purpose,
      proteinPct: p.proteinPct,
      isSample: p.isSample,
      nameUr: p.nameUr,
    },
    filterMatches: filterMatches(p, filters),
  });
  const chunkHit = (c: typeof knowledgeChunks.$inferSelect, sim?: number): SearchHit => ({
    key: `guide:${c.id}`,
    type: "guide",
    id: c.id,
    title: c.sourceLabel.split(" › ").pop() ?? c.sourceLabel,
    snippet: snippet(c.text, 320),
    sourceLabel: c.sourceLabel,
    score: 0,
    ranks: {},
    vectorSimilarity: sim,
  });
  const faqHit = (f: typeof faqs.$inferSelect, sim?: number): SearchHit => ({
    key: `faq:${f.id}`,
    type: "faq",
    id: f.id,
    title: f.question,
    snippet: snippet(f.answerUr ? `${f.answer} / ${f.answerUr}` : f.answer, 320),
    sourceLabel: "FAQ",
    score: 0,
    ranks: {},
    vectorSimilarity: sim,
  });

  const lists: Record<string, SearchHit[]> = {
    vec_products: vecProducts.map((r) => productHit(r.p, 1 - Number(r.dist))),
    vec_guides: vecChunks.map((r) => chunkHit(r.c, 1 - Number(r.dist))),
    vec_faqs: vecFaqs.map((r) => faqHit(r.f, 1 - Number(r.dist))),
    kw_products: kwProducts.map((r) => productHit(r.p)),
    kw_guides: kwChunks.map((r) => chunkHit(r.c)),
    kw_faqs: kwFaqs.map((r) => faqHit(r.f)),
  };
  for (const list of Object.values(lists)) {
    for (const h of list) {
      const prev = hits.get(h.key);
      if (!prev || (h.vectorSimilarity !== undefined && prev.vectorSimilarity === undefined)) hits.set(h.key, h);
    }
  }

  const fused = reciprocalRankFusion(lists);
  const howTo = isHowToQuery(exp.normalized);
  const results = fused
    .map((f) => {
      const h = hits.get(f.item.key)!;
      const score =
        h.type === "product" ? boostScore(f.score, howTo ? 0 : (h.filterMatches ?? 0)) : howTo ? f.score * (1 + HOWTO_BOOST) : f.score;
      return { ...h, score: Math.round(score * 1e5) / 1e5, ranks: f.ranks };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  if (opts.log !== false) {
    await db
      .insert(searchLogs)
      .values({
        dealerId,
        query: query.slice(0, 500),
        source: opts.source ?? "api",
        resultCount: results.length,
        topType: results[0]?.type ?? null,
        topTitle: results[0]?.title ?? null,
      })
      .catch(() => {});
  }

  return {
    query,
    normalized: exp.normalized,
    expanded: exp.expanded,
    rewrite: rw ? { english: rw.english, urdu: rw.urdu } : null,
    filters,
    embeddingModel: model,
    results,
  };
}

/** Compact version for the LLM tool. */
export function searchForAgent(r: SearchResponse) {
  return {
    query: r.query,
    results: r.results.map((h) =>
      h.type === "product"
        ? {
            type: "product",
            productId: h.id,
            name: h.title,
            nameUr: h.product?.nameUr,
            pricePerBag: h.product?.pricePerBag,
            bagKg: h.product?.bagKg,
            inStock: (h.product?.stockBags ?? 0) > 0,
            stockBags: h.product?.stockBags,
            for: h.product?.animalTypes,
            purpose: h.product?.purpose,
            proteinPct: h.product?.proteinPct,
            info: h.snippet,
            isSample: h.product?.isSample,
          }
        : { type: h.type, title: h.title, source: h.sourceLabel, text: h.snippet },
    ),
    note: r.results.length ? undefined : "Nothing relevant found. Say so and offer a human.",
  };
}
