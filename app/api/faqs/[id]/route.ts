import { z } from "zod";
import { body, withSession, HttpError } from "@/server/http";
import { deleteFaq, upsertFaq } from "@/server/knowledge";

export const PATCH = withSession(async (req, ctx, params) => {
  const b = await body(req, z.object({ question: z.string().min(3), answer: z.string().min(1), answerUr: z.string().nullish() }));
  const row = await upsertFaq(ctx.dealerId, { ...b, id: params.id });
  if (!row) throw new HttpError(404, "Not found");
  const { embedding: _e, ...f } = row;
  return f;
}, { roles: ["owner", "staff"] });

export const DELETE = withSession(async (_req, ctx, params) => {
  await deleteFaq(ctx.dealerId, params.id);
  return { ok: true };
}, { roles: ["owner", "staff"] });
