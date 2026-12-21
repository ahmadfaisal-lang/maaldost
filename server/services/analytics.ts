/** Dashboard KPIs and charts (MongoDB aggregation pipelines). */
import { startOfZonedDay } from "@shared/hours";
import { AiInteractionModel, HandoffModel, OrderModel, PaymentModel, SearchLogModel } from "../db/models";
import { config } from "../lib/config";

const DAY = 86_400_000;
const bagsOf = { $sum: "$items.qtyBags" };

export async function kpis(dealerId: string, days: 1 | 7) {
  const since = days === 1 ? startOfZonedDay(new Date(), config.tz) : new Date(Date.now() - 7 * DAY);
  const [[o], [pp], [ai], [hr]] = await Promise.all([
    OrderModel.aggregate<{ n: number; revenue: number; bags: number }>([
      { $match: { dealerId, confirmedAt: { $gte: since }, status: { $ne: "cancelled" } } },
      { $group: { _id: null, n: { $sum: 1 }, revenue: { $sum: "$total" }, bags: { $sum: bagsOf } } },
    ]),
    PaymentModel.aggregate<{ n: number; amount: number }>([{ $match: { dealerId, status: "claimed" } }, { $group: { _id: null, n: { $sum: 1 }, amount: { $sum: "$amount" } } }]),
    AiInteractionModel.aggregate<{ total: number; handoffs: number; avgLatency: number | null }>([
      { $match: { dealerId, at: { $gte: since }, dryRun: false } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          handoffs: { $sum: { $cond: ["$handoff", 1, 0] } },
          avgLatency: { $avg: { $cond: [{ $eq: ["$status", "replied"] }, "$latencyMs", null] } },
        },
      },
    ]),
    HandoffModel.aggregate<{ avgMin: number | null }>([
      { $match: { dealerId, createdAt: { $gte: since }, firstHumanReplyAt: { $ne: null } } },
      { $group: { _id: null, avgMin: { $avg: { $divide: [{ $subtract: ["$firstHumanReplyAt", "$createdAt"] }, 60_000] } } } },
    ]),
  ]);
  const total = ai?.total ?? 0;
  const handed = ai?.handoffs ?? 0;
  return {
    orders: o?.n ?? 0,
    revenue: o?.revenue ?? 0,
    bags: o?.bags ?? 0,
    pendingPayments: pp?.n ?? 0,
    pendingAmount: pp?.amount ?? 0,
    chats: total,
    handoffs: handed,
    aiHandledPct: total ? Math.round(((total - handed) / total) * 100) : null,
    avgAiReplySec: ai?.avgLatency ? Math.round(ai.avgLatency / 100) / 10 : null,
    avgHumanReplyMin: hr?.avgMin ? Math.round(hr.avgMin * 10) / 10 : null,
  };
}

export async function ordersPerDay(dealerId: string, days = 30) {
  const since = new Date(Date.now() - days * DAY);
  const rows = await OrderModel.aggregate<{ _id: string; n: number; revenue: number }>([
    { $match: { dealerId, confirmedAt: { $gte: since }, status: { $ne: "cancelled" } } },
    { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$confirmedAt", timezone: config.tz } }, n: { $sum: 1 }, revenue: { $sum: "$total" } } },
  ]);
  const map = new Map(rows.map((r) => [r._id, r]));
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * DAY).toLocaleDateString("en-CA", { timeZone: config.tz });
    const r = map.get(d);
    out.push({ day: d.slice(5), orders: r?.n ?? 0, revenue: r?.revenue ?? 0 });
  }
  return out;
}

export async function topProducts(dealerId: string, days = 30) {
  const since = new Date(Date.now() - days * DAY);
  const rows = await OrderModel.aggregate<{ _id: string; bags: number; revenue: number }>([
    { $match: { dealerId, createdAt: { $gte: since }, status: { $nin: ["draft", "cancelled"] } } },
    { $unwind: "$items" },
    { $group: { _id: "$items.productName", bags: { $sum: "$items.qtyBags" }, revenue: { $sum: "$items.lineTotal" } } },
    { $sort: { bags: -1 } },
    { $limit: 8 },
  ]);
  return rows.map((r) => ({ name: r._id, bags: r.bags, revenue: r.revenue }));
}

async function groupCount(model: typeof AiInteractionModel | typeof HandoffModel, match: Record<string, unknown>, field: string) {
  return (model as typeof AiInteractionModel).aggregate<{ _id: unknown; n: number }>([{ $match: match }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }, { $sort: { n: -1 } }]);
}

export async function aiBreakdown(dealerId: string, days = 30) {
  const since = new Date(Date.now() - days * DAY);
  const base = { dealerId, at: { $gte: since }, dryRun: false };
  const [handled, intents, inputs, reasons] = await Promise.all([
    groupCount(AiInteractionModel, base, "handoff"),
    groupCount(AiInteractionModel, base, "intent"),
    groupCount(AiInteractionModel, base, "inputType"),
    groupCount(HandoffModel, { dealerId, createdAt: { $gte: since }, dryRun: false }, "reason"),
  ]);
  return {
    handled: [
      { name: "AI", value: handled.find((h) => !h._id)?.n ?? 0 },
      { name: "Human", value: handled.find((h) => h._id)?.n ?? 0 },
    ],
    intents: intents.map((i) => ({ name: (i._id as string) ?? "unknown", value: i.n })),
    inputs: inputs.map((i) => ({ name: i._id as string, value: i.n })),
    handoffReasons: reasons.map((r) => ({ name: r._id as string, value: r.n })),
  };
}

export async function zeroResultQueries(dealerId: string, days = 30) {
  const since = new Date(Date.now() - days * DAY);
  const rows = await SearchLogModel.aggregate<{ _id: string; n: number; last: Date }>([
    { $match: { dealerId, at: { $gte: since }, resultCount: 0 } },
    { $group: { _id: "$query", n: { $sum: 1 }, last: { $max: "$at" } } },
    { $sort: { n: -1 } },
    { $limit: 20 },
  ]);
  return rows.map((r) => ({ query: r._id, n: r.n, last: r.last }));
}

export async function topQueries(dealerId: string, days = 30) {
  const since = new Date(Date.now() - days * DAY);
  const rows = await SearchLogModel.aggregate<{ _id: string; n: number; top: string | null }>([
    { $match: { dealerId, at: { $gte: since } } },
    { $group: { _id: "$query", n: { $sum: 1 }, top: { $max: "$topTitle" } } },
    { $sort: { n: -1 } },
    { $limit: 15 },
  ]);
  return rows.map((r) => ({ query: r._id, n: r.n, top: r.top }));
}
