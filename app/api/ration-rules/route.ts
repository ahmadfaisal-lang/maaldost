import { z } from "zod";
import { body, withSession } from "@/server/http";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { rationRules } from "@/db/schema";

const rule = z.object({
  species: z.enum(["buffalo", "cow", "goat", "sheep"]),
  stage: z.enum(["milking", "dry", "heifer", "calf", "fattening"]),
  baseKgPerDay: z.coerce.number().min(0),
  kgPerLitreMilk: z.coerce.number().min(0).default(0),
  maxKgPerDay: z.coerce.number().positive(),
  recommendedProductId: z.string().uuid().nullish(),
  notes: z.string().default(""),
});

export const GET = withSession(async (_req, ctx) => ({ rules: await db.select().from(rationRules).where(eq(rationRules.dealerId, ctx.dealerId)) }));

/** Bulk upsert by (species, stage). Saved rules are no longer SAMPLE. */
export const PUT = withSession(async (req, ctx) => {
  const b = await body(req, z.object({ rules: z.array(rule).min(1) }));
  for (const r of b.rules) {
    await db
      .insert(rationRules)
      .values({ ...r, dealerId: ctx.dealerId, isSample: false })
      .onConflictDoUpdate({ target: [rationRules.dealerId, rationRules.species, rationRules.stage], set: { ...r, isSample: false } });
  }
  return { ok: true, saved: b.rules.length };
}, { roles: ["owner"] });
