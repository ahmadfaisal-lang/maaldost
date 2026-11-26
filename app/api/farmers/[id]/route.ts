import { z } from "zod";
import { body, withSession, HttpError } from "@/server/http";
import { farmerProfile, updateFarmer } from "@/server/farmers";

const herdLine = z.object({
  species: z.enum(["buffalo", "cow", "goat", "sheep"]),
  stage: z.enum(["milking", "dry", "heifer", "calf", "fattening"]),
  count: z.coerce.number().int().min(0),
  avgMilkLitres: z.coerce.number().min(0).nullish(),
});

export const GET = withSession(async (_req, ctx, params) => {
  const p = await farmerProfile(ctx.dealerId, params.id);
  if (!p) throw new HttpError(404, "Not found");
  return p;
});

export const PATCH = withSession(async (req, ctx, params) => {
  const b = await body(
    req,
    z.object({
      name: z.string().nullish(),
      village: z.string().nullish(),
      areaId: z.string().uuid().nullish(),
      language: z.enum(["roman_ur", "ur", "pa", "en"]).optional(),
      creditLimit: z.coerce.number().int().min(0).optional(),
      optInReminders: z.boolean().optional(),
      optInPriceUpdates: z.boolean().optional(),
      notes: z.string().nullish(),
      herd: z.array(herdLine).optional(),
    }),
  );
  const f = await updateFarmer(ctx.dealerId, params.id, b);
  if (!f) throw new HttpError(404, "Not found");
  return farmerProfile(ctx.dealerId, f.id);
}, { roles: ["owner", "staff"] });
