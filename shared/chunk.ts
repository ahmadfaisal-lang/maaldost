/** Heading-aware chunking for knowledge docs (~500 tokens, 80 overlap; ~4 chars per token). */

export interface Chunk {
  text: string;
  sourceLabel: string;
  position: number;
}

const CHARS_PER_TOKEN = 4;

export function chunkDocument(raw: string, title: string, opts: { maxTokens?: number; overlapTokens?: number } = {}): Chunk[] {
  const maxChars = (opts.maxTokens ?? 500) * CHARS_PER_TOKEN;
  const overlap = (opts.overlapTokens ?? 80) * CHARS_PER_TOKEN;
  const text = raw.replace(/\r\n/g, "\n").trim();
  if (!text) return [];

  // split into sections by markdown headings (#, ##, ###) or ALL-CAPS lines
  const lines = text.split("\n");
  const sections: { heading: string; body: string[] }[] = [{ heading: "", body: [] }];
  for (const line of lines) {
    const m = /^(#{1,4})\s+(.+)$/.exec(line.trim());
    if (m) sections.push({ heading: m[2].trim(), body: [] });
    else sections[sections.length - 1].body.push(line);
  }

  const chunks: Chunk[] = [];
  let position = 0;
  for (const s of sections) {
    const body = s.body.join("\n").trim();
    if (!body && !s.heading) continue;
    const label = s.heading ? `${title} › ${s.heading}` : title;
    const prefix = s.heading ? `${s.heading}\n` : "";
    if ((prefix + body).length <= maxChars) {
      if (body) chunks.push({ text: prefix + body, sourceLabel: label, position: position++ });
      continue;
    }
    // long section: split on paragraphs, then hard-wrap, with overlap
    const paras = body.split(/\n{2,}/).flatMap((p) => (p.length > maxChars ? hardWrap(p, maxChars) : [p]));
    let current = "";
    for (const p of paras) {
      if ((current + "\n\n" + p).length > maxChars && current) {
        chunks.push({ text: prefix + current.trim(), sourceLabel: label, position: position++ });
        current = current.slice(Math.max(0, current.length - overlap)) + "\n\n" + p;
      } else {
        current = current ? `${current}\n\n${p}` : p;
      }
    }
    if (current.trim()) chunks.push({ text: prefix + current.trim(), sourceLabel: label, position: position++ });
  }
  return chunks;
}

function hardWrap(p: string, max: number): string[] {
  const out: string[] = [];
  let rest = p;
  while (rest.length > max) {
    let cut = rest.lastIndexOf(". ", max);
    if (cut < max * 0.5) cut = rest.lastIndexOf(" ", max);
    if (cut < max * 0.5) cut = max;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1);
  }
  if (rest.trim()) out.push(rest.trim());
  return out;
}

export function guessLang(text: string): string {
  return /[؀-ۿ]/.test(text) ? "ur" : /\b(hai|ka|ki|mein|wanda|bhains)\b/i.test(text) ? "roman_ur" : "en";
}
