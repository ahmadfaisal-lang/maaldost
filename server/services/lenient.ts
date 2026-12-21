/** Helpers for tool calls coming from the LLM via n8n $fromAI(): JSON may arrive as a string, "" means "not given". */
import { z, type ZodType } from "zod";

export function emptyToUndef(v: unknown) {
  if (v === "" || v === null || v === "null" || v === "undefined" || v === "none") return undefined;
  return v;
}

export function parseJsonish(v: unknown) {
  const e = emptyToUndef(v);
  if (typeof e === "string") {
    try {
      return JSON.parse(e);
    } catch {
      return e;
    }
  }
  return e;
}

export const optStr = (max = 300) => z.preprocess(emptyToUndef, z.string().max(max).optional());
export const optBool = z.preprocess((v) => {
  const e = emptyToUndef(v);
  if (typeof e === "string") return /^(true|yes|haan|1)$/i.test(e) ? true : /^(false|no|nahi|0)$/i.test(e) ? false : undefined;
  return e;
}, z.boolean().optional());
export const optUuid = z.preprocess(emptyToUndef, z.string().uuid().optional());
export function jsonArray<T extends ZodType>(item: T) {
  return z.preprocess((v) => {
    const p = parseJsonish(v);
    if (p === undefined) return undefined;
    return Array.isArray(p) ? p : [p];
  }, z.array(item).optional());
}
