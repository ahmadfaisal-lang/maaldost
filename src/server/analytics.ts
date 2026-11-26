import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { aiInteractions, handoffs, orderItems, orders, payments, searchLogs } from "@/db/schema";
import { config } from "@/lib/config";
import { startOfZonedDay } from "@/lib/hours";

const DAY = 86_400_000;

export async function kpis(dealerId: string, days: 1 | 7) {
  const since = days === 1 ? startOfZonedDay(new Date(), config.tz) : new Date(Date.now() - 7 * DAY);
  const [o] = await db
    .select({
      n: count(),
      revenue: sql<number>`coalesce(sum(${orders.total}),0)::int`,
      bags: sql<number>`coalesce(sum((select coalesce(sum(qty_bags),0) from order_items oi where oi.order_id = "orders"."id")),0)::int`,
    })
    .from(orders)
    .where(and(eq(orders.dealerId, dealerId), gte(orders.confirmedAt, since), sql`${orders.status} <> 'cancelled'`));
  const [pp] = await db
    .select({ n: count(), amount: sql<number>`coalesce(sum(${payments.amount}),0)::int` })
    .from(payments)
    .where(and(eq(payments.dealerId, dealerId), eq(payments.status, "claimed")));
  const [ai] = await db
    .select({
      total: count(),
      handoffs: sql<number>`count(*) filter (where ${aiInteractions.handoff})::int`,
      avgLatency: sql<number>`coalesce(avg(${aiInteractions.latencyMs}) filter (where ${aiInteractions.status} = 'replied'),0)::int`,
    })
    .from(aiInteractions)
    .where(and(eq(aiInteractions.dealerId, dealerId), gte(aiInteractions.at, since), eq(aiInteractions.dryRun, false)));
  const [hr] = await db
    .select({ avgMin: sql<number>`coalesce(avg(extract(epoch from (${handoffs.firstHumanReplyAt} - ${handoffs.createdAt})) / 60) filter (where ${handoffs.firstHumanReplyAt} is not null), 0)::float` })
    .from(handoffs)
    .where(and(eq(handoffs.dealerId, dealerId), gte(handoffs.createdAt, since)));
  const total = Number(ai?.total ?? 0);
  const handed = Number(ai?.handoffs ?? 0);
  return {
    orders: Number(o?.n ?? 0),
    revenue: Number(o?.revenue ?? 0),
    bags: Number(o?.bags ?? 0),
    pendingPayments: Number(pp?.n ?? 0),
    pendingAmount: Number(pp?.amount ?? 0),
    chats: total,
    handoffs: handed,
    aiHandledPct: total ? Math.round(((total - handed) / total) * 100) : null,
    avgAiReplySec: ai?.avgLatency ? Math.round(Number(ai.avgLatency) / 100) / 10 : null,
    avgHumanReplyMin: hr?.avgMin ? Math.round(Number(hr.avgMin) * 10) / 10 : null,
  };
}

export async function ordersPerDay(dealerId: string, days = 30) {
  const since = new Date(Date.now() - days * DAY);
  const rows = await db
    .select({
      day: sql<string>`to_char(${orders.confirmedAt} at time zone ${config.tz}, 'YYYY-MM-DD')`,
      n: count(),
      revenue: sql<number>`coalesce(sum(${orders.total}),0)::int`,
    })
    .from(orders)
    .where(and(eq(orders.dealerId, dealerId), gte(orders.confirmedAt, since), sql`${orders.status} <> 'cancelled'`))
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  const map = new Map(rows.map((r) => [r.day, r]));
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * DAY).toLocaleDateString("en-CA", { timeZone: config.tz });
    const r = map.get(d);
    out.push({ day: d.slice(5), orders: Number(r?.n ?? 0), revenue: Number(r?.revenue ?? 0) });
  }
  return out;
}

export async function topProducts(dealerId: string, days = 30) {
  const since = new Date(Date.now() - days * DAY);
  return db
    .select({ name: orderItems.productName, bags: sql<number>`sum(${orderItems.qtyBags})::int`, revenue: sql<number>`sum(${orderItems.lineTotal})::int` })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(eq(orders.dealerId, dealerId), gte(orders.createdAt, since), sql`${orders.status} not in ('draft','cancelled')`))
    .groupBy(orderItems.productName)
    .orderBy(desc(sql`sum(${orderItems.qtyBags})`))
    .limit(8);
}

export async function aiBreakdown(dealerId: string, days = 30) {
  const since = new Date(Date.now() - days * DAY);
  const base = and(eq(aiInteractions.dealerId, dealerId), gte(aiInteractions.at, since), eq(aiInteractions.dryRun, false));
  const handled = await db
    .select({ handoff: aiInteractions.handoff, n: count() })
    .from(aiInteractions)
    .where(base)
    .groupBy(aiInteractions.handoff);
  const intents = await db
    .select({ intent: aiInteractions.intent, n: count() })
    .from(aiInteractions)
    .where(base)
    .groupBy(aiInteractions.intent)
    .orderBy(desc(count()));
  const inputs = await db
    .select({ type: aiInteractions.inputType, n: count() })
    .from(aiInteractions)
    .where(base)
    .groupBy(aiInteractions.inputType);
  const reasons = await db
    .select({ reason: handoffs.reason, n: count() })
    .from(handoffs)
    .where(and(eq(handoffs.dealerId, dealerId), gte(handoffs.createdAt, since), eq(handoffs.dryRun, false)))
    .groupBy(handoffs.reason);
  return {
    handled: [
      { name: "AI", value: Number(handled.find((h) => !h.handoff)?.n ?? 0) },
      { name: "Human", value: Number(handled.find((h) => h.handoff)?.n ?? 0) },
    ],
    intents: intents.map((i) => ({ name: i.intent ?? "unknown", value: Number(i.n) })),
    inputs: inputs.map((i) => ({ name: i.type, value: Number(i.n) })),
    handoffReasons: reasons.map((r) => ({ name: r.reason, value: Number(r.n) })),
  };
}

export async function zeroResultQueries(dealerId: string, days = 30) {
  const since = new Date(Date.now() - days * DAY);
  return db
    .select({ query: searchLogs.query, n: count(), last: sql<string>`max(${searchLogs.at})` })
    .from(searchLogs)
    .where(and(eq(searchLogs.dealerId, dealerId), gte(searchLogs.at, since), eq(searchLogs.resultCount, 0)))
    .groupBy(searchLogs.query)
    .orderBy(desc(count()))
    .limit(20);
}

export async function topQueries(dealerId: string, days = 30) {
  const since = new Date(Date.now() - days * DAY);
  return db
    .select({ query: searchLogs.query, n: count(), top: sql<string>`max(${searchLogs.topTitle})` })
    .from(searchLogs)
    .where(and(eq(searchLogs.dealerId, dealerId), gte(searchLogs.at, since)))
    .groupBy(searchLogs.query)
    .orderBy(desc(count()))
    .limit(15);
}
