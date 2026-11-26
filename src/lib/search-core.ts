/** Pure parts of the hybrid search pipeline (plan Section 6.2): glossary expansion, filter extraction, RRF, boosting. */
import type { SearchFilters } from "@/db/schema";
import { containsPhrase, normalizeText } from "./text";

export interface GlossaryEntry {
  term: string;
  variants: string[];
  meaningEn: string;
  category: string;
  filter?: SearchFilters | null;
}

export interface Expansion {
  normalized: string;
  expanded: string;
  matchedTerms: string[];
  meanings: string[];
  filters: SearchFilters;
}

export function expandWithGlossary(query: string, glossary: GlossaryEntry[]): Expansion {
  const normalized = normalizeText(query);
  const matchedTerms: string[] = [];
  const meanings: string[] = [];
  const filters: SearchFilters = {};
  for (const g of glossary) {
    const forms = [g.term, ...(g.variants ?? [])];
    if (forms.some((f) => containsPhrase(normalized, f))) {
      matchedTerms.push(g.term);
      if (!meanings.includes(g.meaningEn)) meanings.push(g.meaningEn);
      if (g.filter?.animal && !filters.animal) filters.animal = g.filter.animal;
      if (g.filter?.purpose && !filters.purpose) filters.purpose = g.filter.purpose;
      if (g.filter?.category && !filters.category) filters.category = g.filter.category;
    }
  }
  const expanded = meanings.length ? `${normalized} ${meanings.join(" ")}` : normalized;
  return { normalized, expanded, matchedTerms, meanings, filters };
}

export interface RankedItem {
  key: string; // e.g. "product:uuid"
}

export interface FusedItem<T extends RankedItem> {
  item: T;
  score: number;
  ranks: Record<string, number>;
}

export const RRF_K = 60;

/** Reciprocal Rank Fusion: score = Σ 1/(k + rank), rank starting at 1. */
export function reciprocalRankFusion<T extends RankedItem>(
  lists: Record<string, T[]>,
  k = RRF_K,
): FusedItem<T>[] {
  const map = new Map<string, FusedItem<T>>();
  for (const [listName, list] of Object.entries(lists)) {
    list.forEach((item, i) => {
      const rank = i + 1;
      const existing = map.get(item.key);
      if (existing) {
        existing.score += 1 / (k + rank);
        existing.ranks[listName] = rank;
      } else {
        map.set(item.key, { item, score: 1 / (k + rank), ranks: { [listName]: rank } });
      }
    });
  }
  return [...map.values()].sort((a, b) => b.score - a.score);
}

export interface FilterableProduct {
  animalTypes?: string[] | null;
  purpose?: string[] | null;
  category?: string | null;
}

/** Number of extracted filters this product satisfies. */
export function filterMatches(p: FilterableProduct, f: SearchFilters): number {
  let n = 0;
  if (f.animal && p.animalTypes?.includes(f.animal)) n++;
  if (f.purpose && p.purpose?.includes(f.purpose)) n++;
  if (f.category && p.category === f.category) n++;
  return n;
}

export const FILTER_BOOST = 0.25;

export function boostScore(score: number, matches: number): number {
  return score * (1 + FILTER_BOOST * matches);
}

export function mergeFilters(a: SearchFilters, b: SearchFilters | null | undefined): SearchFilters {
  return {
    animal: a.animal ?? b?.animal,
    purpose: a.purpose ?? b?.purpose,
    category: a.category ?? b?.category,
  };
}

/** "kaise / kyun / kab / how / why" questions want the guide or an FAQ, not a product card. */
export function isHowToQuery(normalized: string): boolean {
  return /\b(kaise|kese|kaisay|kyun|kyon|kab|kitni dair|kya karein|kya karun|tarika|tareeqa|how|why|when|should|can i|kaun sa waqt)\b/.test(normalized) ||
    /(کیسے|کیوں|کب|طریقہ)/.test(normalized);
}

export const HOWTO_BOOST = 0.35;

export function snippet(text: string, max = 220): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}
