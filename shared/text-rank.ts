/**
 * Keyword ranking for the hybrid search, computed in the app (replaces Postgres pg_trgm + tsvector).
 * - similarity / wordSimilarity follow pg_trgm's definitions (padded word trigrams).
 * - prefixRank is a ts_rank-style score for `token:*` prefix queries.
 */

const WORD = /[^\p{L}\p{N}]+/u;

function words(s: string): string[] {
  return s.toLowerCase().split(WORD).filter(Boolean);
}

/** pg_trgm trigrams: each word padded with two spaces in front and one behind. */
export function trigrams(s: string): Set<string> {
  const out = new Set<string>();
  for (const w of words(s)) {
    const p = `  ${w} `;
    const chars = [...p];
    for (let i = 0; i + 3 <= chars.length; i++) out.add(chars.slice(i, i + 3).join(""));
  }
  return out;
}

function intersect(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n;
}

/** pg_trgm similarity(a, b): shared trigrams / union of trigrams. */
export function similarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  if (!ta.size || !tb.size) return 0;
  const shared = intersect(ta, tb);
  return shared / (ta.size + tb.size - shared);
}

/**
 * pg_trgm word_similarity(a, b): best match of `a` against any run of consecutive words in `b`,
 * as shared trigrams / |trigrams(a)| (penalised by extra trigrams in the run, like pg_trgm).
 */
export function wordSimilarity(a: string, b: string): number {
  const ta = trigrams(a);
  if (!ta.size) return 0;
  const bw = words(b);
  let best = 0;
  for (let i = 0; i < bw.length; i++) {
    for (let j = i; j < Math.min(bw.length, i + 6); j++) {
      const tw = trigrams(bw.slice(i, j + 1).join(" "));
      const shared = intersect(ta, tw);
      const score = shared / (ta.size + tw.size - shared) || 0;
      const coverage = shared / ta.size;
      best = Math.max(best, Math.max(score, coverage * (shared / tw.size)));
    }
  }
  return best;
}

/** Tokens of a document for prefix matching. */
export function docTokens(text: string): string[] {
  return words(text);
}

/**
 * ts_rank-like score for an OR query of prefix tokens: matched query tokens, weighted by frequency,
 * normalised by document length. 0 means no token matched (the row is not a keyword hit).
 */
export function prefixRank(queryTokens: string[], text: string): number {
  if (!queryTokens.length) return 0;
  const toks = docTokens(text);
  if (!toks.length) return 0;
  let matched = 0;
  let freq = 0;
  for (const q of queryTokens) {
    const hits = toks.filter((t) => t.startsWith(q)).length;
    if (hits) {
      matched++;
      freq += hits;
    }
  }
  if (!matched) return 0;
  return (matched / queryTokens.length) * (1 + Math.log(1 + freq)) / (1 + Math.log(toks.length));
}

/** Cosine similarity of two equal-length vectors (vector search in the app). */
export function cosine(a: number[], b: number[]): number {
  if (!a?.length || a.length !== b?.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}
