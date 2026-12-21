/**
 * Offline "hashing" embeddings used when no embedding API key is configured.
 * Words + character trigrams are hashed (signed feature hashing) into a fixed-size vector, then L2-normalised.
 * Not as smart as a real model, but it keeps semantic search working without any key (graceful degradation).
 */
import { normalizeText } from "@shared/text";

function fnv1a(s: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const STOP = new Set([
  "ka", "ki", "ke", "hai", "hain", "ho", "kya", "ko", "se", "mein", "me", "aur", "ya", "wali", "wala", "wale", "liye", "ke liye",
  "the", "a", "an", "of", "for", "to", "and", "is", "are", "in", "on", "with", "per", "my", "meri", "mera", "mere", "deti", "deta",
  "kitni", "kitna", "chahiye", "do", "de", "dein", "please", "ji", "bhai", "sir",
]);

export function localEmbedding(text: string, dims = 1536): number[] {
  const v = new Float64Array(dims);
  const tokens = normalizeText(text)
    .split(" ")
    .filter((t) => t && !STOP.has(t));
  const add = (feature: string, weight: number) => {
    const h = fnv1a(feature);
    const idx = h % dims;
    const sign = (fnv1a(feature, 0x9e3779b1) & 1) === 0 ? 1 : -1;
    v[idx] += sign * weight;
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    add(`w:${t}`, 1.0);
    if (i + 1 < tokens.length) add(`b:${t}_${tokens[i + 1]}`, 0.5);
    const padded = `#${t}#`;
    if (padded.length > 4) {
      for (let j = 0; j + 3 <= padded.length; j++) add(`c:${padded.slice(j, j + 3)}`, 0.25);
    }
  }
  let norm = 0;
  for (let i = 0; i < dims; i++) norm += v[i] * v[i];
  norm = Math.sqrt(norm) || 1;
  return Array.from(v, (x) => x / norm);
}
