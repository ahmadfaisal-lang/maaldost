import { z } from "zod";
import { chatwoot } from "@/lib/chatwoot";
import { config } from "@/lib/config";
import { normalizePhone } from "@/lib/phone";
import { waha } from "@/lib/waha";
import { body, withInternal } from "@/server/http";

const schema = z.object({
  text: z.string().min(1).max(4000),
  numbers: z.preprocess((v) => (typeof v === "string" ? v.split(",") : v), z.array(z.string()).optional()),
  conversationId: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().int().optional()),
  skip: z.preprocess((v) => v === true || v === "true", z.boolean()).optional(),
  dryRun: z.preprocess((v) => v === true || v === "true", z.boolean()).optional(),
});

/**
 * Internal WhatsApp alert to staff (or the owner) through WAHA, plus an optional Chatwoot private note.
 * Defaults to STAFF_WHATSAPP_NUMBERS. Honours DRY_RUN.
 */
export const POST = withInternal(async (req) => {
  const b = await body(req, schema);
  if (b.skip) return { ok: true, skipped: true };
  const numbers = (b.numbers?.length ? b.numbers : config.outbound.staffNumbers).map((n) => normalizePhone(n)).filter((n): n is string => !!n);
  const dryRun = config.dryRun || b.dryRun === true;
  const results: Array<{ to: string; ok: boolean; error?: string }> = [];
  for (const to of numbers) {
    if (dryRun) {
      results.push({ to, ok: true });
      continue;
    }
    const r = await waha.sendText(to, b.text);
    results.push({ to, ok: r.ok, error: r.ok ? undefined : r.error });
  }
  let note: boolean | undefined;
  if (b.conversationId && !dryRun && config.chatwoot.configured) note = (await chatwoot.privateNote(b.conversationId, b.text)).ok;
  return { ok: true, dryRun, sent: results.filter((r) => r.ok).length, results, note, info: numbers.length ? undefined : "No staff numbers configured (STAFF_WHATSAPP_NUMBERS)" };
});
