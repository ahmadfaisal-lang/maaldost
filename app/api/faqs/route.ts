import { z } from "zod";
import { body, withSession } from "@/server/http";
import { listFaqs, upsertFaq } from "@/server/knowledge";

export const GET = withSession(async (_req, ctx) => ({ faqs: (await listFaqs(ctx.dealerId)).map(({ embedding: _e, ...f }) => f) }));
export const POST = withSession(async (req, ctx) => {
  const b = await body(req, z.object({ question: z.string().min(3), answer: z.string().min(1), answerUr: z.string().nullish() }));
  const { embedding: _e, ...f } = (await upsertFaq(ctx.dealerId, b))!;
  return f;
}, { roles: ["owner", "staff"] });
