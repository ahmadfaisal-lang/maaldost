import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { calculateForFarmer, calculateForHerd } from "@/server/ration";
import { HttpError } from "@/server/http";

const schema = z.union([
  z.object({
    species: z.enum(["buffalo", "cow", "goat", "sheep"]),
    stage: z.enum(["milking", "dry", "heifer", "calf", "fattening"]).default("milking"),
    count: z.coerce.number().int().min(1).max(5000),
    milkLitres: z.coerce.number().min(0).max(60).nullish(),
  }),
  z.object({
    herd: z
      .array(
        z.object({
          species: z.enum(["buffalo", "cow", "goat", "sheep"]),
          stage: z.enum(["milking", "dry", "heifer", "calf", "fattening"]).default("milking"),
          count: z.coerce.number().int().min(1).max(5000),
          milkLitres: z.coerce.number().min(0).max(60).nullish(),
        }),
      )
      .min(1),
  }),
  z.object({ farmerId: z.string().uuid() }),
]);

/** Deterministic ration calculation. The ONLY source of feed amounts for the bot. */
export const POST = withInternal(async (req, ctx) => {
  const b = await body(req, schema);
  if ("farmerId" in b) {
    const r = await calculateForFarmer(ctx.dealerId, b.farmerId);
    if (!r.lines.length) throw new HttpError(422, "Farmer has no herd saved. Ask for animals and milk, save with update_farmer_profile, or pass species/count/milkLitres.");
    return r;
  }
  const herd = "herd" in b ? b.herd : [b];
  return calculateForHerd(
    ctx.dealerId,
    herd.map((h) => ({ species: h.species, stage: h.stage, count: h.count, avgMilkLitres: h.milkLitres ?? null })),
  );
});
