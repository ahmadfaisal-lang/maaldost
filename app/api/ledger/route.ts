import { z } from "zod";
import { body, query, withSession } from "@/server/http";
import { db } from "@/db";
import { ledgerEntries } from "@/db/schema";
import { balancesByFarmer, ledgerFor } from "@/server/ledger";

export const GET = withSession(async (req, ctx) => {
  const farmerId = query(req).get("farmerId");
  if (farmerId) return { entries: await ledgerFor(ctx.dealerId, farmerId) };
  return { balances: Object.fromEntries(await balancesByFarmer(ctx.dealerId)) };
});

export const POST = withSession(async (req, ctx) => {
  const b = await body(req, z.object({ farmerId: z.string().uuid(), type: z.enum(["debit", "credit"]), amount: z.coerce.number().int().positive(), note: z.string().default("Manual entry") }));
  return (await db.insert(ledgerEntries).values({ ...b, dealerId: ctx.dealerId, createdBy: ctx.userId }).returning())[0];
}, { roles: ["owner"] });
