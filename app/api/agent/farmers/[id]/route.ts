import { z } from "zod";
import { body, HttpError, withInternal } from "@/server/http";
import { farmerProfile, updateFarmer } from "@/server/farmers";
import { jsonArray, optBool, optStr, optUuid } from "@/server/lenient";

const herdLine = z.object({
  species: z.preprocess((v) => (typeof v === "string" ? v.toLowerCase() : v), z.enum(["buffalo", "cow", "goat", "sheep"])),
  stage: z.preprocess((v) => (v === "" || v == null ? "milking" : typeof v === "string" ? v.toLowerCase() : v), z.enum(["milking", "dry", "heifer", "calf", "fattening"])),
  count: z.coerce.number().int().min(0).max(5000),
  avgMilkLitres: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().min(0).max(60).nullish()),
  milkLitres: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().min(0).max(60).nullish()),
});
const schema = z.object({
  name: optStr(80),
  village: optStr(120),
  areaId: optUuid,
  areaName: optStr(120),
  language: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["roman_ur", "ur", "pa", "en"]).optional()),
  herd: jsonArray(herdLine),
  optInReminders: optBool,
  optInPriceUpdates: optBool,
});

/** Save what the farmer told the bot. Empty fields are ignored. */
export const PATCH = withInternal(async (req, ctx, params) => {
  const b = await body(req, schema);
  const f = await updateFarmer(ctx.dealerId, params.id, {
    ...b,
    herd: b.herd?.map((h) => ({ species: h.species, stage: h.stage, count: h.count, avgMilkLitres: h.avgMilkLitres ?? h.milkLitres ?? null })),
  });
  if (!f) throw new HttpError(404, "Farmer not found");
  const profile = await farmerProfile(ctx.dealerId, f.id);
  return { ok: true, saved: Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined), profile };
});
