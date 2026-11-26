import { z } from "zod";
import { body, HttpError, withInternal } from "@/server/http";
import { jsonArray, optUuid } from "@/server/lenient";
import { calculateForFarmer, calculateForHerd } from "@/server/ration";

const SPECIES = z.preprocess((v) => (typeof v === "string" ? v.toLowerCase().replace(/^bhains$/, "buffalo").replace(/^(gaye|gai)$/, "cow").replace(/^bakri$/, "goat") : v), z.enum(["buffalo", "cow", "goat", "sheep"]));
const STAGE = z.preprocess((v) => (v === "" || v == null ? "milking" : typeof v === "string" ? v.toLowerCase() : v), z.enum(["milking", "dry", "heifer", "calf", "fattening"]));
const line = z.object({
  species: SPECIES,
  stage: STAGE.default("milking"),
  count: z.coerce.number().int().min(1).max(5000),
  milkLitres: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().min(0).max(60).nullish()),
  avgMilkLitres: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().min(0).max(60).nullish()),
});
const schema = z.object({
  farmerId: optUuid,
  herd: jsonArray(line),
  species: z.preprocess((v) => (v === "" ? undefined : v), SPECIES.optional()),
  stage: z.preprocess((v) => (v === "" ? undefined : v), STAGE.optional()),
  count: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(1).optional()),
  milkLitres: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().min(0).max(60).optional()),
});

/**
 * Deterministic ration calculation: the ONLY source of feed amounts for the bot.
 * Pass herd lines, or one species/count/milkLitres, or just farmerId to use the saved herd.
 */
export const POST = withInternal(async (req, ctx) => {
  const b = await body(req, schema);
  const herd = b.herd?.length
    ? b.herd
    : b.species && b.count
      ? [{ species: b.species, stage: b.stage ?? "milking", count: b.count, milkLitres: b.milkLitres }]
      : null;
  if (herd) {
    return calculateForHerd(
      ctx.dealerId,
      herd.map((h) => ({ species: h.species, stage: h.stage, count: h.count, avgMilkLitres: ("milkLitres" in h ? h.milkLitres : null) ?? ("avgMilkLitres" in h ? h.avgMilkLitres : null) ?? null })),
    );
  }
  if (!b.farmerId) throw new HttpError(400, "Pass herd lines (species, stage, count, milkLitres) or farmerId.");
  const r = await calculateForFarmer(ctx.dealerId, b.farmerId);
  if (!r.lines.length) throw new HttpError(422, "No herd saved for this farmer. Ask how many animals, which kind and litres of milk each, then call again with herd.");
  return r;
});
