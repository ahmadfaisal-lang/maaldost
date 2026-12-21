/**
 * Hybrid semantic search (plan Section 6.2):
 * normalize -> glossary expansion -> LLM rewrite (cached) -> vector cosine + keyword (trigram / prefix rank) -> RRF -> filter boost.
 *
 * MongoDB keeps the embeddings next to each document. A dealer's catalog, FAQs and guide chunks are a few hundred
 * documents at most, so cosine similarity and keyword scoring run in the app over the dealer's documents.
 */
import {
  boostScore,
  expandWithGlossary,
  filterMatches,
  HOWTO_BOOST,
  isHowToQuery,
  mergeFilters,
  reciprocalRankFusion,
  snippet,
} from "@shared/search-core";
import { cosine, prefixRank, similarity, wordSimilarity } from "@shared/text-rank";
import type { SearchFilters } from "@shared/types";
import { FaqModel, KnowledgeChunkModel, ProductModel, SearchLogModel, type Faq, type KnowledgeChunk, type Product } from "../db/models";
import { embedTexts, rewriteQuery } from "../lib/ai";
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
const LIST_SIZE = 20;

function keywordTokens(text: string): string[] {
  const toks = text
    .toLowerCase()
    .split(/[^a-z0-9؀-ۿ]+/)
    .filter((t) => t.length >= 2 && !KEYWORD_STOP.has(t));
  return [...new Set(toks)].slice(0, 24);
}

/** Top-N by score, dropping rows that score <= 0. */
function topBy<T>(rows: T[], score: (r: T) => number, n = LIST_SIZE): Array<{ row: T; score: number }> {
  return rows
    .map((row) => ({ row, score: score(row) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

const productText = (p: Product) => [p.name, p.nameUr, p.brand, p.category, p.animalTypes.join(" "), p.purpose.join(" "), p.description].filter(Boolean).join(" ");
const faqText = (f: Faq) => [f.question, f.answer, f.answerUr].filter(Boolean).join(" ");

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
  const trgmText = exp.normalized;

  // one read per collection: the dealer's searchable documents (with vectors)
  const [products, chunks, faqs] = await Promise.all([
    ProductModel.find({ dealerId, active: true }).lean<Product[]>(),
    KnowledgeChunkModel.find({ dealerId }).lean<KnowledgeChunk[]>(),
    FaqModel.find({ dealerId }).lean<Faq[]>(),
  ]);
  const sameModel = <T extends { embedding: number[] | null; embeddingModel: string | null }>(r: T) => !!r.embedding?.length && r.embeddingModel === model;

  // ---- vector lists (cosine similarity)
  const vecProducts = topBy(products.filter(sameModel), (p) => cosine(qvec, p.embedding!) + 1);
  const vecChunks = topBy(chunks.filter(sameModel), (c) => cosine(qvec, c.embedding!) + 1);
  const vecFaqs = topBy(faqs.filter(sameModel), (f) => cosine(qvec, f.embedding!) + 1);

  // ---- keyword lists (trigram similarity on names + prefix rank on text)
  const kwProducts = topBy(products, (p) => {
    const nameSim = similarity(p.name, trgmText);
    const urSim = similarity(p.nameUr ?? "", trgmText);
    const wordSim = wordSimilarity(trgmText, p.name);
    const rank = prefixRank(kwTokens, productText(p));
    const isHit = nameSim > 0.12 || wordSim > 0.3 || urSim > 0.12 || rank > 0;
    return isHit ? Math.max(nameSim, urSim, wordSim) + rank : 0;
  });
  const kwChunks = kwTokens.length ? topBy(chunks, (c) => prefixRank(kwTokens, `${c.sourceLabel} ${c.text}`)) : [];
  const kwFaqs = kwTokens.length ? topBy(faqs, (f) => prefixRank(kwTokens, faqText(f))) : [];

  // ---- build hits
  const hits = new Map<string, SearchHit>();
  const productHit = (p: Product, sim?: number): SearchHit => ({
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
  const chunkHit = (c: KnowledgeChunk, sim?: number): SearchHit => ({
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
  const faqHit = (f: Faq, sim?: number): SearchHit => ({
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
    vec_products: vecProducts.map((r) => productHit(r.row, r.score - 1)),
    vec_guides: vecChunks.map((r) => chunkHit(r.row, r.score - 1)),
    vec_faqs: vecFaqs.map((r) => faqHit(r.row, r.score - 1)),
    kw_products: kwProducts.map((r) => productHit(r.row)),
    kw_guides: kwChunks.map((r) => chunkHit(r.row)),
    kw_faqs: kwFaqs.map((r) => faqHit(r.row)),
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
    await SearchLogModel.create({
      dealerId,
      query: query.slice(0, 500),
      source: opts.source ?? "api",
      resultCount: results.length,
      topType: results[0]?.type ?? null,
      topTitle: results[0]?.title ?? null,
    }).catch(() => {});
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
