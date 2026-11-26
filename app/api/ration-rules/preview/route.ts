import { z } from "zod";
import { body, withSession } from "@/server/http";
import { calculateForHerd } from "@/server/ration";

export const POST = withSession(async (req, ctx) => {
  const b = await body(req, z.object({ herd: z.array(z.object({ species: z.enum(["buffalo", "cow", "goat", "sheep"]), stage: z.enum(["milking", "dry", "heifer", "calf", "fattening"]), count: z.coerce.number().int().min(1), avgMilkLitres: z.coerce.number().min(0).nullish() })).min(1) }));
  return calculateForHerd(ctx.dealerId, b.herd);
});
