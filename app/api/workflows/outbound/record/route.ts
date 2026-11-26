import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { NextResponse } from "next/server";
import { recordOutbound } from "@/server/outbound";
import { markBroadcastRecipient } from "@/server/automation";
import { db } from "@/db";
import { reminders } from "@/db/schema";
import { eq } from "drizzle-orm";

const schema = z.object({
  farmerId: z.string().uuid(),
  kind: z.enum(["reorder", "credit", "price_update", "order_update", "after_hours", "payment_update"]),
  refId: z.string().nullish(),
  text: z.string().max(2000).optional(),
});

/** The outbound gate: opt-in + daily cap. 409 when the cap is reached, 403 when not opted in. */
export const POST = withInternal(async (req, ctx) => {
  const b = await body(req, schema);
  const r = await recordOutbound(ctx.dealerId, b);
  if (!r.ok) {
    if (r.reason !== "cap_reached" && b.refId) {
      if (b.kind === "price_update") await markBroadcastRecipient(b.refId, b.farmerId, "skipped", r.reason);
      if (b.kind === "reorder" || b.kind === "credit") await db.update(reminders).set({ status: "skipped" }).where(eq(reminders.id, b.refId));
    }
    return NextResponse.json({ ok: false, reason: r.reason, remaining: r.remaining, stop: r.reason === "cap_reached" }, { status: r.status });
  }
  return { ok: true, remaining: r.remaining, text: r.text, stop: r.remaining <= 0 };
});
