import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { readImage } from "@/lib/ai";
import { fetchRemoteFile, storage } from "@/lib/storage";
import { HttpError } from "@/server/http";
import { claimPayment } from "@/server/payments";

const schema = z.object({ attachmentUrl: z.string().url(), farmerId: z.string().uuid(), conversationId: z.coerce.number().int().nullish() });

export const POST = withInternal(async (req, ctx) => {
  const b = await body(req, schema);
  const file = await fetchRemoteFile(b.attachmentUrl);
  if (!file) throw new HttpError(422, "Could not download the attachment");
  const stored = await storage().put(file.data, { mimeType: file.mimeType, prefix: "images" });
  const r = await readImage(file.data, file.mimeType);
  if (!r) throw new HttpError(503, "Image reading unavailable (LLM key missing)");
  if (r.kind === "payment_proof") {
    const claim = await claimPayment(ctx.dealerId, {
      farmerId: b.farmerId,
      amount: r.payment?.amount ?? null,
      method: r.payment?.method,
      txnId: r.payment?.txnId,
      paidAt: r.payment?.date,
      proofUrl: stored.url,
      extracted: r as unknown as Record<string, unknown>,
      conversationId: b.conversationId,
    });
    return { kind: "payment_proof", amount: claim.amount, txnId: r.payment?.txnId, date: r.payment?.date, method: r.payment?.method, matchedOrderId: claim.matchedOrderId, matchedOrderCode: claim.matchedOrderCode, say: claim.say };
  }
  if (r.kind === "animal") return { kind: "animal", healthConcern: !!r.animal?.healthConcern, description: r.description };
  return { kind: r.kind, description: r.description };
});
