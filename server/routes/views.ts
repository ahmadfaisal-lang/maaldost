/**
 * /api/views/*: one read endpoint per dashboard page, returning exactly the data that page renders
 * (what the Next.js server components used to query directly).
 */
import { Router } from "express";
import { ORDER_TRANSITIONS } from "@shared/orders";
import { templates } from "@shared/templates";
import { money } from "@shared/format";
import type { Species, Stage } from "@shared/types";
import {
  AiInteractionModel,
  AreaModel,
  BroadcastModel,
  FarmerModel,
  OrderModel,
  PaymentModel,
  ReminderModel,
  UserModel,
  type AiInteraction,
  type Area,
  type Broadcast,
  type Farmer,
  type Order,
  type Payment,
  type Reminder,
  type User,
} from "../db/models";
import { aiStatus } from "../lib/ai";
import { chatwoot } from "../lib/chatwoot";
import { config } from "../lib/config";
import { waha } from "../lib/waha";
import { aiBreakdown, kpis, ordersPerDay, topProducts, topQueries, zeroResultQueries } from "../services/analytics";
import { getDealer } from "../services/dealers";
import { paymentsDue } from "../services/dues";
import { embeddingCoverage } from "../services/embeddings";
import { farmerProfile, getFarmer, listFarmers } from "../services/farmers";
import { serviceHealth } from "../services/health";
import { docChunks, listDocs, listFaqs, listGlossary } from "../services/knowledge";
import { ledgerFor, ledgerSummaryByFarmer } from "../services/ledger";
import { getOrderWithItems, listOrders, recentOrders, trackUrl } from "../services/orders";
import { outboundStatus } from "../services/outbound";
import { ordersAwaitingPayment } from "../services/payments";
import { getProduct, listProducts, productPriceHistory } from "../services/products";
import { calculateForFarmer, calculateForHerd, loadRationInputs, rationRulesAreSample } from "../services/ration";
import { listRuns } from "../services/workflows";
import { ANY_ROLE, HttpError, query, withSession } from "./http";

export const viewsRouter = Router();
const areasOf = (dealerId: string) => AreaModel.find({ dealerId }).sort({ name: 1 }).lean<Area[]>();
const safeUser = ({ passwordHash: _p, ...u }: User) => u;
/** The dashboard numbers a rider may see: no shop sales or pending payment totals. */
const withoutMoney = ({ revenue: _r, pendingPayments: _n, pendingAmount: _a, ...k }: Awaited<ReturnType<typeof kpis>>) => k;

/** Shell: who is signed in, the dealer, header badges. */
viewsRouter.get(
  "/layout",
  withSession(async (_req, ctx) => {
    const dealer = await getDealer(ctx.dealerId).catch(() => null);
    if (!dealer) throw new HttpError(401, "Dealer not found");
    const ai = aiStatus();
    return {
      user: { id: ctx.userId, name: ctx.name, email: ctx.email, role: ctx.role },
      dealer: { id: dealer.id, name: dealer.name, slug: dealer.slug },
      dryRun: config.dryRun,
      llm: { available: ai.llmAvailable, provider: ai.provider, model: ai.llmModel },
    };
  }, ANY_ROLE),
);

viewsRouter.get(
  "/dashboard",
  withSession(async (_req, ctx) => {
    const [today, week, orders, sample] = await Promise.all([kpis(ctx.dealerId, 1), kpis(ctx.dealerId, 7), listOrders(ctx.dealerId), rationRulesAreSample(ctx.dealerId)]);
    const latest = orders.slice(0, 8);
    if (ctx.role === "rider") return { today: withoutMoney(today), week: withoutMoney(week), latest, sample };
    return { today, week, latest, sample };
  }, ANY_ROLE),
);

viewsRouter.get("/health", withSession(async () => serviceHealth(), ANY_ROLE));

viewsRouter.get(
  "/orders",
  withSession(async (req, ctx) => {
    // the new-order form lists every farmer and product: not for riders, who cannot create orders
    const showNew = query(req).get("new") === "1" && ctx.role !== "rider";
    const orders = await listOrders(ctx.dealerId);
    if (!showNew) return { orders, products: [], farmers: [], areas: [] };
    const [products, farmers, areas] = await Promise.all([
      listProducts(ctx.dealerId, { activeOnly: true }),
      FarmerModel.find({ dealerId: ctx.dealerId }, { name: 1, phone: 1 }).sort({ name: 1 }).lean(),
      areasOf(ctx.dealerId),
    ]);
    return { orders, products, farmers: farmers.map((f) => ({ id: f._id, name: f.name, phone: f.phone })), areas };
  }, ANY_ROLE),
);

viewsRouter.get(
  "/orders/:id",
  withSession(async (_req, ctx, params) => {
    const o = await getOrderWithItems(ctx.dealerId, params.id);
    if (!o) throw new HttpError(404, "Order not found");
    const [farmer, area, payments] = await Promise.all([
      FarmerModel.findById(o.farmerId).lean<Farmer>(),
      o.areaId ? AreaModel.findById(o.areaId).lean<Area>() : null,
      PaymentModel.find({ dealerId: ctx.dealerId, orderId: o.id }).lean<Payment[]>(),
    ]);
    const rider = ctx.role === "rider";
    return {
      order: o,
      // a rider sees who to deliver to and what is paid, not the farmer's credit, notes or receipts
      farmer: rider && farmer ? { id: farmer.id, name: farmer.name, phone: farmer.phone, village: farmer.village } : farmer,
      area,
      payments: rider ? payments.map((p) => ({ id: p.id, method: p.method, amount: p.amount, status: p.status })) : payments,
      next: ORDER_TRANSITIONS[o.status].filter((s) => s !== "cancelled"),
      trackUrl: trackUrl(o),
      chatUrl: chatwoot.conversationUrl(o.chatwootConversationId ?? farmer?.lastConversationId),
    };
  }, ANY_ROLE),
);

viewsRouter.get(
  "/farmers",
  withSession(async (req, ctx) => {
    const q = query(req);
    const [areas, farmers] = await Promise.all([
      areasOf(ctx.dealerId),
      listFarmers(ctx.dealerId, {
        q: q.get("q") || undefined,
        areaId: q.get("area") || undefined,
        optIn: (q.get("optIn") as "reminders") || undefined,
        balance: (q.get("balance") as "owing") || undefined,
      }),
    ]);
    return { areas, farmers };
  }),
);

viewsRouter.get(
  "/farmers/:id",
  withSession(async (_req, ctx, params) => {
    const f = await getFarmer(ctx.dealerId, params.id);
    if (!f) throw new HttpError(404, "Farmer not found");
    const [profile, orders, ledger, ration, ai, areas, dues] = await Promise.all([
      farmerProfile(ctx.dealerId, f.id),
      recentOrders(ctx.dealerId, f.id, 20),
      ledgerFor(ctx.dealerId, f.id),
      calculateForFarmer(ctx.dealerId, f.id),
      AiInteractionModel.find({ farmerId: f.id }).sort({ at: -1 }).limit(20).lean<AiInteraction[]>(),
      areasOf(ctx.dealerId),
      paymentsDue(ctx.dealerId),
    ]);
    return { farmer: f, due: dues.get(f.id) ?? null, profile, orders, ledger, ration, ai, areas, chatUrl: chatwoot.conversationUrl(f.lastConversationId) };
  }),
);

viewsRouter.get(
  "/payments",
  withSession(async (_req, ctx) => {
    const pays = await PaymentModel.find({ dealerId: ctx.dealerId }).sort({ createdAt: -1 }).limit(200).lean<Payment[]>();
    const [farmers, orders] = await Promise.all([
      FarmerModel.find({ _id: { $in: [...new Set(pays.map((p) => p.farmerId))] } }, { name: 1, phone: 1 }).lean(),
      OrderModel.find({ _id: { $in: pays.map((p) => p.orderId).filter(Boolean) } }, { code: 1, total: 1 }).lean(),
    ]);
    const fBy = new Map(farmers.map((f) => [f._id, f]));
    const oBy = new Map(orders.map((o) => [o._id, o]));
    const rows = pays.map((p) => ({
      p,
      farmerName: fBy.get(p.farmerId)?.name ?? null,
      farmerPhone: fBy.get(p.farmerId)?.phone ?? null,
      orderCode: (p.orderId && oBy.get(p.orderId)?.code) || null,
      orderTotal: (p.orderId && oBy.get(p.orderId)?.total) || null,
    }));
    const claimed = rows.filter((r) => r.p.status === "claimed");
    const done = rows.filter((r) => r.p.status !== "claimed").slice(0, 50);
    const farmerIds = [...new Set(claimed.map((r) => r.p.farmerId))];
    const openOrders = farmerIds.length
      ? await OrderModel.find({ dealerId: ctx.dealerId, farmerId: { $in: farmerIds }, status: { $in: ["confirmed", "dispatched", "delivered"] } }, { items: 0 }).lean<Order[]>()
      : [];
    return { claimed, awaiting: await ordersAwaitingPayment(ctx.dealerId), done, openOrders };
  }),
);

viewsRouter.get(
  "/ledger",
  withSession(async (_req, ctx) => {
    const [farmers, summary] = await Promise.all([FarmerModel.find({ dealerId: ctx.dealerId }).sort({ name: 1 }).lean<Farmer[]>(), ledgerSummaryByFarmer(ctx.dealerId)]);
    return {
      rows: farmers.map((f) => {
        const s = summary.get(f.id);
        return { f, balance: s?.balance ?? 0, lastDebit: s?.lastDebit ?? null, lastCredit: s?.lastCredit ?? null };
      }),
    };
  }),
);

viewsRouter.get(
  "/products",
  withSession(async (req, ctx) => {
    const edit = query(req).get("edit");
    const products = await listProducts(ctx.dealerId);
    const editing = edit && edit !== "new" ? await getProduct(ctx.dealerId, edit) : null;
    const history = editing ? await productPriceHistory(ctx.dealerId, editing.id) : [];
    if (editing) delete (editing as { embedding?: unknown }).embedding;
    return { products, editing, history, embeddingModel: config.ai.embeddingModel };
  }),
);

viewsRouter.get(
  "/knowledge",
  withSession(async (req, ctx) => {
    const doc = query(req).get("doc");
    const [docs, faqs, glossary, coverage, chunks] = await Promise.all([
      listDocs(ctx.dealerId),
      listFaqs(ctx.dealerId),
      listGlossary(ctx.dealerId),
      embeddingCoverage(ctx.dealerId, config.ai.embeddingModel),
      doc ? docChunks(ctx.dealerId, doc) : Promise.resolve([]),
    ]);
    return { docs, faqs, glossary, coverage, chunks, embeddingModel: config.ai.embeddingModel };
  }),
);

viewsRouter.get(
  "/ration-rules",
  withSession(async (req, ctx) => {
    const q = query(req);
    const { rules } = await loadRationInputs(ctx.dealerId);
    const products = await listProducts(ctx.dealerId);
    const species = (q.get("species") as Species) || "buffalo";
    const stage = (q.get("stage") as Stage) || "milking";
    const count = Number(q.get("count") || 5);
    const milk = q.get("milk") === null ? 8 : Number(q.get("milk"));
    const preview = await calculateForHerd(ctx.dealerId, [{ species, stage, count, avgMilkLitres: stage === "milking" ? milk : null }]);
    return { rules, products, preview, input: { species, stage, count, milk }, anySample: rules.length === 0 || rules.some((r) => r.isSample) };
  }),
);

viewsRouter.get(
  "/reminders",
  withSession(async (_req, ctx) => {
    const list = await ReminderModel.find({ dealerId: ctx.dealerId }).sort({ createdAt: -1 }).limit(200).lean<Reminder[]>();
    const farmers = await FarmerModel.find({ _id: { $in: [...new Set(list.map((r) => r.farmerId))] } }, { name: 1, phone: 1 }).lean();
    const fBy = new Map(farmers.map((f) => [f._id, f]));
    // everyone who has written to the shop, latest first; the page turns reminders on or off for each
    const [writers, dues] = await Promise.all([
      FarmerModel.find({ dealerId: ctx.dealerId, lastMessageAt: { $ne: null } }).sort({ lastMessageAt: -1 }).limit(200).lean<Farmer[]>(),
      paymentsDue(ctx.dealerId),
    ]);
    return {
      rows: list.map((r) => ({ r, name: fBy.get(r.farmerId)?.name ?? null, phone: fBy.get(r.farmerId)?.phone ?? null })),
      cap: await outboundStatus(ctx.dealerId),
      farmers: writers.map((f) => ({ id: f.id, name: f.name, phone: f.phone, due: dues.get(f.id) ?? null, on: f.optInReminders, stopped: !!f.optedOutAt, hasChat: !!f.lastConversationId })),
    };
  }),
);

viewsRouter.get(
  "/broadcasts",
  withSession(async (req, ctx) => {
    const [list, products, cap, dealer, audience] = await Promise.all([
      BroadcastModel.find({ dealerId: ctx.dealerId }).sort({ createdAt: -1 }).lean<Broadcast[]>(),
      listProducts(ctx.dealerId, { activeOnly: true }),
      outboundStatus(ctx.dealerId),
      getDealer(ctx.dealerId),
      FarmerModel.countDocuments({ dealerId: ctx.dealerId, optInPriceUpdates: true, optedOutAt: null }),
    ]);
    const suggested = products
      .slice(0, 3)
      .map((p) => `${p.name.replace(" (sample)", "")} ${money(p.pricePerBag)}/${p.bagKg}kg`)
      .join(", ");
    const draft = query(req).get("draft");
    return { list, products, cap, audience, suggested, preview: templates.priceUpdate({ name: "Aslam", text: draft || suggested, dealer: dealer.name }) };
  }),
);

viewsRouter.get(
  "/areas",
  withSession(async (_req, ctx) => {
    const [areas, users] = await Promise.all([areasOf(ctx.dealerId), UserModel.find({ dealerId: ctx.dealerId, role: { $ne: "owner" } }, { name: 1 }).lean()]);
    return { areas, riders: users.map((u) => ({ id: u._id, name: u.name })) };
  }),
);

viewsRouter.get(
  "/analytics",
  withSession(async (_req, ctx) => {
    const [perDay, top, ai, zero, queries] = await Promise.all([
      ordersPerDay(ctx.dealerId, 30),
      topProducts(ctx.dealerId, 30),
      aiBreakdown(ctx.dealerId, 30),
      zeroResultQueries(ctx.dealerId, 30),
      topQueries(ctx.dealerId, 30),
    ]);
    return { perDay, top, ai, zero, queries };
  }),
);

viewsRouter.get(
  "/settings",
  withSession(async (_req, ctx) => {
    const [dealer, staff, health] = await Promise.all([getDealer(ctx.dealerId), UserModel.find({ dealerId: ctx.dealerId }).lean<User[]>(), serviceHealth()]);
    const ai = aiStatus();
    const cw = `${config.chatwoot.publicUrl}/app/accounts/${config.chatwoot.accountId}`;
    return {
      dealer,
      staff: staff.map(safeUser),
      health,
      chatwootUrl: cw,
      chatwootInboxesUrl: `${cw}/settings/inboxes/list`,
      ai: { llmAvailable: ai.llmAvailable, provider: ai.provider, llmModel: ai.llmModel, embeddingModel: ai.embeddingModel },
    };
  }),
);

viewsRouter.get(
  "/whatsapp",
  withSession(async () => {
    const status = await waha.sessionStatus();
    const qr = status.status === "SCAN_QR_CODE" ? await waha.qr() : null;
    return { status, qr: qr ? `data:${qr.mimetype};base64,${qr.data}` : null, session: config.waha.session };
  }),
);

viewsRouter.get(
  "/workflow-runs",
  withSession(async () => ({
    runs: await listRuns(150),
    n8nUrl: process.env.N8N_PUBLIC_URL || `http://localhost:${process.env.N8N_PORT || 5678}`,
  })),
);
