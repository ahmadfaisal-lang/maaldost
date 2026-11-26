import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { updateFarmer, farmerProfile } from "@/server/farmers";
import { HttpError } from "@/server/http";

const herdLine = z.object({
  species: z.enum(["buffalo", "cow", "goat", "sheep"]),
  stage: z.enum(["milking", "dry", "heifer", "calf", "fattening"]).default("milking"),
  count: z.coerce.number().int().min(0).max(5000),
  avgMilkLitres: z.coerce.number().min(0).max(60).nullish(),
});
const schema = z.object({
  name: z.string().max(80).nullish(),
  village: z.string().max(120).nullish(),
  areaId: z.string().uuid().nullish(),
  areaName: z.string().max(120).nullish(),
  language: z.enum(["roman_ur", "ur", "pa", "en"]).optional(),
  herd: z.array(herdLine).optional(),
  optInReminders: z.boolean().optional(),
  optInPriceUpdates: z.boolean().optional(),
});

export const PATCH = withInternal(async (req, ctx, params) => {
  const b = await body(req, schema);
  const f = await updateFarmer(ctx.dealerId, params.id, {
    ...b,
    name: b.name ?? undefined,
    village: b.village ?? undefined,
    areaId: b.areaId ?? undefined,
  });
  if (!f) throw new HttpError(404, "Farmer not found");
  const profile = await farmerProfile(ctx.dealerId, f.id);
  return { ok: true, profile, say: "Shukriya, maine note kar liya." };
});
