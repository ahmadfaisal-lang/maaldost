import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { ledgerEntries, payments } from "@/db/schema";

/** Amount the farmer owes: Σ debits − Σ credits. Debits = confirmed orders, credits = verified payments. */
export async function farmerBalance(dealerId: string, farmerId: string): Promise<number> {
  const [r] = await db
    .select({
      bal: sql<number>`coalesce(sum(case when ${ledgerEntries.type} = 'debit' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end), 0)::int`,
    })
    .from(ledgerEntries)
    .where(and(eq(ledgerEntries.dealerId, dealerId), eq(ledgerEntries.farmerId, farmerId)));
  return Number(r?.bal ?? 0);
}

export async function balancesByFarmer(dealerId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({
      farmerId: ledgerEntries.farmerId,
      bal: sql<number>`coalesce(sum(case when ${ledgerEntries.type} = 'debit' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end), 0)::int`,
    })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.dealerId, dealerId))
    .groupBy(ledgerEntries.farmerId);
  return new Map(rows.map((r) => [r.farmerId, Number(r.bal)]));
}

export async function lastPayment(dealerId: string, farmerId: string) {
  const [p] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.dealerId, dealerId), eq(payments.farmerId, farmerId), eq(payments.status, "verified")))
    .orderBy(desc(payments.verifiedAt))
    .limit(1);
  return p ?? null;
}

export async function addLedgerEntry(e: typeof ledgerEntries.$inferInsert) {
  const [row] = await db.insert(ledgerEntries).values(e).returning();
  return row;
}

export async function ledgerFor(dealerId: string, farmerId: string) {
  return db
    .select()
    .from(ledgerEntries)
    .where(and(eq(ledgerEntries.dealerId, dealerId), eq(ledgerEntries.farmerId, farmerId)))
    .orderBy(desc(ledgerEntries.at));
}
