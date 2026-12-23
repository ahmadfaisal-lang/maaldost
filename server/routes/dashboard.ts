/** Dashboard REST API (session cookie). Every write is role-checked and scoped to the user's dealer. */
import bcrypt from "bcryptjs";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import { normalizePhone } from "@shared/phone";
import type { OrderStatus } from "@shared/types";
import {
  AreaModel,
  BroadcastModel,
  DealerModel,
  FarmerModel,
  LedgerEntryModel,
  OrderModel,
  PaymentModel,
  RationRuleModel,
  UserModel,
  type Area,
  type Broadcast,
  type Dealer,
  type Payment,
  type RationRule,
  type User,
} from "../db/models";
import { storage } from "../lib/storage";
import { waha } from "../lib/waha";
import { aiBreakdown, kpis, ordersPerDay, topProducts, topQueries, zeroResultQueries } from "../services/analytics";
import { sendReminderNow, startBroadcast, stopBroadcast } from "../services/automation";
import { clearDealerCache } from "../services/dealers";
import { refreshFarmerPayments } from "../services/dues";
import { embedProduct, reembedAll } from "../services/embeddings";
import { createFarmer, farmerProfile, findFarmerByPhone, listFarmers, updateFarmer } from "../services/farmers";
import { serviceHealth } from "../services/health";
import { addGlossaryTerm, createDocFromUpload, deleteDoc, deleteFaq, docChunks, listDocs, listFaqs, processDoc, upsertFaq } from "../services/knowledge";
import { balancesByFarmer, ledgerFor } from "../services/ledger";
import { changeOrderStatus, confirmOrder, createOrUpdateDraft, getOrderWithItems, listOrders } from "../services/orders";
import { recordCashPayment, rejectPayment, verifyPayment } from "../services/payments";
import { createProduct, getProduct, listProducts, productInput, productPriceHistory, updateProduct } from "../services/products";
import { calculateForHerd } from "../services/ration";
import { areaInput } from "../services/schemas";
import { hybridSearch } from "../services/search";
import { listRuns } from "../services/workflows";
import { ANY_ROLE, body, HttpError, loadSession, query, withSession } from "./http";

export const dashboardRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const OWNER = { roles: ["owner" as const] };
const STAFF = { roles: ["owner" as const, "staff" as const] };
const SPECIES = z.enum(["buffalo", "cow", "goat", "sheep"]);
const STAGES = z.enum(["milking", "dry", "heifer", "calf", "fattening"]);
const herdLine = z.object({ species: SPECIES, stage: STAGES, count: z.coerce.number().int().min(0), avgMilkLitres: z.coerce.number().min(0).nullish() });
/** A number typed by staff. Stricter than normalizePhone: a missing digit must not be saved. */
function typedPhone(input: string): string {
  const p = normalizePhone(input);
  if (!p || p.startsWith("+0") || (p.startsWith("+92") && p.length !== 13)) throw new HttpError(400, "This phone number is not complete. Write it like 0300 1234567.");
  return p;
}
const safeUser = ({ passwordHash: _p, ...u }: User) => u;

// ------------------------------------------------------------------ health + analytics
/** ?live=1 -> liveness only (used by the Docker healthcheck). Otherwise reports every service. */
dashboardRouter.get("/health", async (req, res) => {
  if (req.query.live) {
    res.json({ ok: true });
    return;
  }
  const h = await serviceHealth();
  res.status(h.ok ? 200 : 503).json(h);
});

dashboardRouter.get(
  "/analytics/:metric",
  withSession(async (req, ctx, params) => {
    const days = Number(query(req).get("days") ?? 30);
    switch (params.metric) {
      case "kpis":
        return { today: await kpis(ctx.dealerId, 1), week: await kpis(ctx.dealerId, 7) };
      case "orders-per-day":
        return ordersPerDay(ctx.dealerId, days);
      case "top-products":
        return topProducts(ctx.dealerId, days);
      case "ai":
        return aiBreakdown(ctx.dealerId, days);
      case "zero-result-queries":
        return zeroResultQueries(ctx.dealerId, days);
      case "top-queries":
        return topQueries(ctx.dealerId, days);
      default:
        throw new HttpError(404, "Unknown metric");
    }
  }),
);

dashboardRouter.get(
  "/search",
  withSession(async (req, ctx) => {
    const q = query(req).get("q");
    if (!q) throw new HttpError(400, "q required");
    return hybridSearch(ctx.dealerId, q, { limit: Number(query(req).get("limit") ?? 10), source: "tester" });
  }),
);

// ------------------------------------------------------------------ products
dashboardRouter.get(
  "/products",
  withSession(async (req, ctx) => {
    const q = query(req);
    return { products: await listProducts(ctx.dealerId, { category: q.get("category") || undefined, animal: q.get("animal") || undefined, purpose: q.get("purpose") || undefined }) };
  }),
);
dashboardRouter.post("/products", withSession(async (req, ctx) => createProduct(ctx.dealerId, body(req, productInput) as never, ctx.userId), STAFF));
dashboardRouter.get(
  "/products/:id",
  withSession(async (_req, ctx, params) => {
    const p = await getProduct(ctx.dealerId, params.id);
    if (!p) throw new HttpError(404, "Not found");
    const { embedding: _e, ...rest } = p;
    return { ...rest, priceHistory: await productPriceHistory(ctx.dealerId, p.id) };
  }),
);
dashboardRouter.patch("/products/:id", withSession(async (req, ctx, params) => updateProduct(ctx.dealerId, params.id, body(req, productInput.partial()) as never, ctx.userId), STAFF));
dashboardRouter.delete(
  "/products/:id",
  withSession(async (_req, ctx, params) => {
    await updateProduct(ctx.dealerId, params.id, { active: false }, ctx.userId);
    return { ok: true, deactivated: true };
  }, OWNER),
);
dashboardRouter.post(
  "/products/:id/reembed",
  withSession(async (_req, ctx, params) => {
    const p = await getProduct(ctx.dealerId, params.id);
    if (!p) throw new HttpError(404, "Not found");
    await embedProduct(p);
    return { ok: true };
  }, STAFF),
);
dashboardRouter.post(
  "/embeddings/reembed-all",
  withSession(async (_req, ctx) => {
    const r = await reembedAll(ctx.dealerId);
    return { ok: true, ...r, message: `Re-embedded ${r.products} products, ${r.faqs} FAQs, ${r.chunks} chunks` };
  }, OWNER),
);

// ------------------------------------------------------------------ knowledge
dashboardRouter.get("/knowledge-docs", withSession(async (_req, ctx) => ({ docs: await listDocs(ctx.dealerId) })));

function guessMime(name: string) {
  if (name.endsWith(".pdf")) return "application/pdf";
  if (name.endsWith(".md")) return "text/markdown";
  if (/\.(png|jpe?g|webp)$/i.test(name)) return `image/${name.split(".").pop()!.toLowerCase().replace("jpg", "jpeg")}`;
  return "text/plain";
}

/** multipart/form-data: file + title + kind, or JSON/form {title, kind, text}. Upload -> extract -> chunk -> embed. */
/** Reject unauthenticated uploads before multer reads the file into memory. */
const signedIn: RequestHandler = async (req, _res, next) => ((await loadSession(req)) ? next() : next(new HttpError(401, "Not signed in")));

dashboardRouter.post("/knowledge-docs", signedIn, upload.single("file"), withSession(async (req, ctx) => {
  const kind = z.enum(["feeding_guide", "faq", "policy", "product_sheet"]).catch("feeding_guide").parse(req.body?.kind);
  const file = req.file;
  if (file && file.size > 0) {
    const id = await createDocFromUpload(ctx.dealerId, {
      title: String(req.body?.title || file.originalname),
      kind,
      file: { data: new Uint8Array(file.buffer), mimeType: file.mimetype && file.mimetype !== "application/octet-stream" ? file.mimetype : guessMime(file.originalname), name: file.originalname },
    });
    return { id };
  }
  const b = body(req, z.object({ title: z.string().min(1).default("Untitled"), text: z.string().min(1, "Choose a file or paste text") }));
  return { id: await createDocFromUpload(ctx.dealerId, { title: b.title, kind, text: b.text }) };
}, STAFF));
dashboardRouter.get("/knowledge-docs/:id", withSession(async (_req, ctx, params) => ({ chunks: await docChunks(ctx.dealerId, params.id) })));
dashboardRouter.post("/knowledge-docs/:id", withSession(async (_req, ctx, params) => processDoc(ctx.dealerId, params.id), STAFF));
dashboardRouter.delete(
  "/knowledge-docs/:id",
  withSession(async (_req, ctx, params) => {
    await deleteDoc(ctx.dealerId, params.id);
    return { ok: true };
  }, OWNER),
);

const faqInput = z.object({ question: z.string().min(3), answer: z.string().min(1), answerUr: z.string().nullish() });
dashboardRouter.get("/faqs", withSession(async (_req, ctx) => ({ faqs: await listFaqs(ctx.dealerId) })));
dashboardRouter.post("/faqs", withSession(async (req, ctx) => upsertFaq(ctx.dealerId, body(req, faqInput)), STAFF));
dashboardRouter.patch(
  "/faqs/:id",
  withSession(async (req, ctx, params) => {
    const row = await upsertFaq(ctx.dealerId, { ...body(req, faqInput), id: params.id });
    if (!row) throw new HttpError(404, "Not found");
    return row;
  }, STAFF),
);
dashboardRouter.delete(
  "/faqs/:id",
  withSession(async (_req, ctx, params) => {
    await deleteFaq(ctx.dealerId, params.id);
    return { ok: true };
  }, STAFF),
);

dashboardRouter.post(
  "/glossary",
  withSession(async (req, ctx) => {
    const b = body(req, z.object({ term: z.string().min(1), variants: z.union([z.array(z.string()), z.string()]).default([]), meaningEn: z.string().min(1) }));
    const variants = (Array.isArray(b.variants) ? b.variants : b.variants.split(",")).map((s) => s.trim()).filter(Boolean);
    return addGlossaryTerm(ctx.dealerId, { term: b.term, variants, meaningEn: b.meaningEn });
  }, STAFF),
);

// ------------------------------------------------------------------ ration rules
const ruleInput = z.object({
  species: SPECIES,
  stage: STAGES,
  baseKgPerDay: z.coerce.number().min(0),
  kgPerLitreMilk: z.coerce.number().min(0).default(0),
  maxKgPerDay: z.coerce.number().positive("Amounts must be positive"),
  recommendedProductId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullish()),
  notes: z.string().default(""),
});
dashboardRouter.get("/ration-rules", withSession(async (_req, ctx) => ({ rules: await RationRuleModel.find({ dealerId: ctx.dealerId }).lean<RationRule[]>() })));

/** Bulk upsert by (species, stage). Saved rules are no longer SAMPLE. */
dashboardRouter.put(
  "/ration-rules",
  withSession(async (req, ctx) => {
    const b = body(req, z.object({ rules: z.array(ruleInput).min(1) }));
    for (const r of b.rules) {
      await RationRuleModel.updateOne({ dealerId: ctx.dealerId, species: r.species, stage: r.stage }, { $set: { ...r, isSample: false } }, { upsert: true });
    }
    return { ok: true, saved: b.rules.length };
  }, OWNER),
);

/** Save one rule (by id, or upsert by species+stage). */
dashboardRouter.post(
  "/ration-rules",
  withSession(async (req, ctx) => {
    const b = body(req, ruleInput.extend({ id: z.string().uuid().optional() }));
    const { id, ...values } = b;
    const set = { ...values, isSample: false };
    if (id) await RationRuleModel.updateOne({ _id: id, dealerId: ctx.dealerId }, { $set: set });
    else await RationRuleModel.updateOne({ dealerId: ctx.dealerId, species: values.species, stage: values.stage }, { $set: set }, { upsert: true });
    return { ok: true, message: "Rule saved (no longer SAMPLE)" };
  }, OWNER),
);
dashboardRouter.delete(
  "/ration-rules/:id",
  withSession(async (_req, ctx, params) => {
    await RationRuleModel.deleteOne({ _id: params.id, dealerId: ctx.dealerId });
    return { ok: true };
  }, OWNER),
);
dashboardRouter.post(
  "/ration-rules/preview",
  withSession(async (req, ctx) => {
    const b = body(req, z.object({ herd: z.array(herdLine.extend({ count: z.coerce.number().int().min(1) })).min(1) }));
    return calculateForHerd(ctx.dealerId, b.herd);
  }),
);

// ------------------------------------------------------------------ areas
dashboardRouter.get("/areas", withSession(async (_req, ctx) => ({ areas: await AreaModel.find({ dealerId: ctx.dealerId }).lean<Area[]>() })));
dashboardRouter.post("/areas", withSession(async (req, ctx) => (await AreaModel.create({ ...body(req, areaInput), dealerId: ctx.dealerId })).toJSON(), OWNER));
dashboardRouter.patch(
  "/areas/:id",
  withSession(async (req, ctx, params) => {
    const a = await AreaModel.findOneAndUpdate({ _id: params.id, dealerId: ctx.dealerId }, { $set: body(req, areaInput.partial()) }, { returnDocument: "after" }).lean<Area>();
    if (!a) throw new HttpError(404, "Not found");
    return a;
  }, OWNER),
);
dashboardRouter.delete(
  "/areas/:id",
  withSession(async (_req, ctx, params) => {
    const r = await AreaModel.deleteOne({ _id: params.id, dealerId: ctx.dealerId });
    if (r.deletedCount) {
      // ON DELETE SET NULL
      await FarmerModel.updateMany({ areaId: params.id }, { $set: { areaId: null } });
      await OrderModel.updateMany({ areaId: params.id }, { $set: { areaId: null } });
    }
    return { ok: true };
  }, OWNER),
);

// ------------------------------------------------------------------ farmers
dashboardRouter.get(
  "/farmers",
  withSession(async (req, ctx) => {
    const q = query(req);
    return {
      farmers: await listFarmers(ctx.dealerId, {
        q: q.get("q") || undefined,
        areaId: q.get("areaId") || q.get("area") || undefined,
        optIn: (q.get("optIn") as "reminders") || undefined,
        balance: (q.get("balance") as "owing") || undefined,
      }),
    };
  }),
);
dashboardRouter.post(
  "/farmers",
  withSession(async (req, ctx) => {
    const b = body(
      req,
      z.object({
        phone: z.string().min(5),
        name: z.string().nullish(),
        village: z.string().nullish(),
        areaId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullish()),
        creditLimit: z.coerce.number().int().min(0).optional(),
      }),
    );
    const phone = typedPhone(b.phone);
    if (await findFarmerByPhone(ctx.dealerId, phone)) throw new HttpError(409, "A farmer with this number already exists");
    return createFarmer(ctx.dealerId, { ...b, phone });
  }, STAFF),
);
dashboardRouter.get(
  "/farmers/:id",
  withSession(async (_req, ctx, params) => {
    const p = await farmerProfile(ctx.dealerId, params.id);
    if (!p) throw new HttpError(404, "Not found");
    return p;
  }),
);
dashboardRouter.patch(
  "/farmers/:id",
  withSession(async (req, ctx, params) => {
    const b = body(
      req,
      z.object({
        phone: z.string().optional(),
        name: z.string().nullish(),
        village: z.string().nullish(),
        areaId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullish()),
        language: z.enum(["roman_ur", "ur", "pa", "en"]).optional(),
        creditLimit: z.coerce.number().int().min(0).optional(),
        optInReminders: z.boolean().optional(),
        optInPriceUpdates: z.boolean().optional(),
        notes: z.string().nullish(),
        herd: z.array(herdLine).optional(),
      }),
    );
    const phone = b.phone === undefined ? undefined : typedPhone(b.phone);
    const other = phone ? await findFarmerByPhone(ctx.dealerId, phone) : null;
    if (other && other.id !== params.id) throw new HttpError(409, `${other.name ?? "Another farmer"} already has this number`);
    const f = await updateFarmer(ctx.dealerId, params.id, { ...b, phone });
    if (!f) throw new HttpError(404, "Not found");
    return farmerProfile(ctx.dealerId, f.id);
  }, STAFF),
);

// ------------------------------------------------------------------ orders
dashboardRouter.get(
  "/orders",
  withSession(async (req, ctx) => {
    const q = query(req);
    return { orders: await listOrders(ctx.dealerId, { status: (q.get("status") as OrderStatus) || undefined, farmerId: q.get("farmerId") || undefined }) };
  }),
);

/** Manual order from the dashboard: creates the draft and confirms it. A new farmer can be created by phone. */
dashboardRouter.post(
  "/orders",
  withSession(async (req, ctx) => {
    const b = body(
      req,
      z.object({
        farmerId: z.preprocess((v) => (v === "" ? undefined : v), z.string().uuid().optional()),
        phone: z.string().optional(),
        farmerName: z.string().optional(),
        items: z.array(z.object({ productId: z.string().uuid(), qtyBags: z.coerce.number().int().min(1) })).min(1, "Add at least one product with a quantity"),
        areaId: z.string().uuid({ message: "Choose a delivery area" }),
        address: z.string().nullish(),
        paymentMethod: z.enum(["cash", "jazzcash", "easypaisa", "bank", "credit"]).default("cash"),
        confirm: z.boolean().default(true),
      }),
    );
    let farmerId = b.farmerId;
    if (!farmerId && b.phone) {
      const e164 = normalizePhone(b.phone);
      if (!e164) throw new HttpError(400, "Invalid phone number");
      farmerId = (await findFarmerByPhone(ctx.dealerId, e164))?.id ?? (await createFarmer(ctx.dealerId, { phone: e164, name: b.farmerName || null, areaId: b.areaId })).id;
    }
    if (!farmerId) throw new HttpError(400, "Choose a farmer or enter a phone number");
    const d = await createOrUpdateDraft(ctx.dealerId, { farmerId, items: b.items, areaId: b.areaId, address: b.address, paymentMethod: b.paymentMethod, source: "dashboard" });
    if (!b.confirm) return d;
    if (!d.readyToConfirm) throw new HttpError(409, `Order incomplete: ${d.missing.join(", ") || "credit limit"}`, { missing: d.missing, credit: d.credit });
    return confirmOrder(ctx.dealerId, d.orderId, { skipTextCheck: true, byUserId: ctx.userId });
  }, STAFF),
);
dashboardRouter.get(
  "/orders/:id",
  withSession(async (_req, ctx, params) => {
    const o = await getOrderWithItems(ctx.dealerId, params.id);
    if (!o) throw new HttpError(404, "Not found");
    return o;
  }),
);

/** Status transitions (confirmed -> dispatched -> delivered, or cancelled before dispatch). Notifies the farmer. */
dashboardRouter.post(
  "/orders/:id/status",
  withSession(async (req, ctx, params) => {
    const b = body(req, z.object({ status: z.enum(["confirmed", "dispatched", "delivered", "cancelled"]) }));
    if (ctx.role === "rider" && !["dispatched", "delivered"].includes(b.status)) throw new HttpError(403, "Riders can only mark dispatched/delivered");
    return changeOrderStatus(ctx.dealerId, params.id, b.status, ctx.userId);
  }, ANY_ROLE),
);

// ------------------------------------------------------------------ reminders
dashboardRouter.post(
  "/reminders",
  withSession(async (req, ctx) => {
    const b = body(req, z.object({ farmerId: z.string().uuid(), type: z.enum(["reorder", "credit"]) }));
    return sendReminderNow(ctx.dealerId, b.farmerId, b.type);
  }, STAFF),
);

// ------------------------------------------------------------------ payments & ledger
dashboardRouter.get(
  "/payments",
  withSession(async (req, ctx) => {
    const status = query(req).get("status");
    const rows = await PaymentModel.find({ dealerId: ctx.dealerId, ...(status ? { status } : {}) } as never).sort({ createdAt: -1 }).limit(300).lean<Payment[]>();
    return { payments: rows };
  }),
);
const PROOF_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
/** JSON, or multipart/form-data with the payment screenshot in `proof`. */
dashboardRouter.post(
  "/payments",
  signedIn,
  upload.single("proof"),
  withSession(async (req, ctx) => {
    const b = body(
      req,
      z.object({
        farmerId: z.string().uuid(),
        amount: z.coerce.number().int().positive(),
        orderId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullish()),
        method: z.enum(["cash", "jazzcash", "easypaisa", "bank"]).default("cash"),
      }),
    );
    let proofUrl: string | null = null;
    if (req.file?.size) {
      if (!PROOF_TYPES.includes(req.file.mimetype)) throw new HttpError(400, "The screenshot must be a JPG, PNG, WebP or PDF file");
      proofUrl = (await storage().put(new Uint8Array(req.file.buffer), { mimeType: req.file.mimetype, prefix: "images" })).url;
    }
    return recordCashPayment(ctx.dealerId, ctx.userId, { ...b, proofUrl });
  }, STAFF),
);
dashboardRouter.post(
  "/payments/:id/verify",
  withSession(async (req, ctx, params) => {
    const b = body(req, z.object({ amount: z.coerce.number().int().positive().optional(), orderId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullish()) }));
    return verifyPayment(ctx.dealerId, params.id, ctx.userId, b);
  }, STAFF),
);
dashboardRouter.post(
  "/payments/:id/reject",
  withSession(async (req, ctx, params) => {
    const b = body(req, z.object({ reason: z.string().max(300).optional() }));
    return rejectPayment(ctx.dealerId, params.id, ctx.userId, b.reason);
  }, STAFF),
);

dashboardRouter.get(
  "/ledger",
  withSession(async (req, ctx) => {
    const farmerId = query(req).get("farmerId");
    if (farmerId) return { entries: await ledgerFor(ctx.dealerId, farmerId) };
    return { balances: Object.fromEntries(await balancesByFarmer(ctx.dealerId)) };
  }),
);
dashboardRouter.post(
  "/ledger",
  withSession(async (req, ctx) => {
    const b = body(req, z.object({ farmerId: z.string().uuid(), type: z.enum(["debit", "credit"]), amount: z.coerce.number().int().positive("Amount must be positive"), note: z.string().default("Manual entry") }));
    const farmer = await FarmerModel.exists({ _id: b.farmerId, dealerId: ctx.dealerId });
    if (!farmer) throw new HttpError(404, "Farmer not found");
    const entry = await LedgerEntryModel.create({ ...b, note: b.note || "Manual entry", dealerId: ctx.dealerId, createdBy: ctx.userId });
    await refreshFarmerPayments(ctx.dealerId, b.farmerId);
    return entry.toJSON();
  }, OWNER),
);

// ------------------------------------------------------------------ broadcasts
dashboardRouter.get("/broadcasts", withSession(async (_req, ctx) => ({ broadcasts: await BroadcastModel.find({ dealerId: ctx.dealerId }).sort({ createdAt: -1 }).lean<Broadcast[]>() })));
dashboardRouter.post(
  "/broadcasts",
  withSession(async (req, ctx) => {
    const b = body(req, z.object({ text: z.string().min(3, "Write the message").max(1000), productIds: z.array(z.string().uuid()).default([]) }));
    return (await BroadcastModel.create({ ...b, dealerId: ctx.dealerId, createdBy: ctx.userId })).toJSON();
  }, OWNER),
);
dashboardRouter.post(
  "/broadcasts/:id/start",
  withSession(async (_req, ctx, params) => {
    const r = await startBroadcast(ctx.dealerId, params.id);
    const { notifyWorkflow } = await import("../services/workflows");
    const triggered = await notifyWorkflow("price-broadcast", { broadcastId: params.id, dealerId: ctx.dealerId });
    return { ok: true, ...r, workflowTriggered: triggered, message: `Broadcast started for ${r.audience} opted-in farmers${triggered ? "" : " (n8n not reachable: it will resume on the daily run)"}` };
  }, OWNER),
);
dashboardRouter.post(
  "/broadcasts/:id/stop",
  withSession(async (_req, ctx, params) => {
    await stopBroadcast(ctx.dealerId, params.id);
    return { ok: true };
  }, OWNER),
);

// ------------------------------------------------------------------ users + settings
dashboardRouter.get("/users", withSession(async (_req, ctx) => ({ users: (await UserModel.find({ dealerId: ctx.dealerId }).lean<User[]>()).map(safeUser) }), OWNER));
dashboardRouter.post(
  "/users",
  withSession(async (req, ctx) => {
    const b = body(
      req,
      z.object({
        name: z.string().min(1),
        email: z.string().email(),
        password: z.string().min(8, "Password must be at least 8 characters"),
        role: z.enum(["owner", "staff", "rider"]).default("staff"),
        phone: z.string().nullish(),
        chatwootAgentId: z.preprocess((v) => (v === "" ? null : v), z.coerce.number().int().nullish()),
      }),
    );
    const u = await UserModel.create({
      ...b,
      email: b.email.toLowerCase(),
      phone: normalizePhone(b.phone ?? "") ?? null,
      dealerId: ctx.dealerId,
      passwordHash: await bcrypt.hash(b.password, 10),
    });
    return safeUser(u.toObject() as unknown as User);
  }, OWNER),
);
dashboardRouter.patch(
  "/users/:id",
  withSession(async (req, ctx, params) => {
    const b = body(
      req,
      z.object({ name: z.string().optional(), role: z.enum(["owner", "staff", "rider"]).optional(), phone: z.string().nullish(), chatwootAgentId: z.coerce.number().int().nullish(), password: z.string().min(8).optional() }),
    );
    const { password, ...rest } = b;
    const set = { ...rest, ...(password ? { passwordHash: await bcrypt.hash(password, 10) } : {}) };
    const u = await UserModel.findOneAndUpdate({ _id: params.id, dealerId: ctx.dealerId }, { $set: set }, { returnDocument: "after" }).lean<User>();
    if (!u) throw new HttpError(404, "Not found");
    return safeUser(u);
  }, OWNER),
);
dashboardRouter.delete(
  "/users/:id",
  withSession(async (_req, ctx, params) => {
    if (params.id === ctx.userId) throw new HttpError(400, "You cannot remove yourself");
    const r = await UserModel.deleteOne({ _id: params.id, dealerId: ctx.dealerId });
    if (r.deletedCount) await AreaModel.updateMany({ riderUserId: params.id }, { $set: { riderUserId: null } });
    return { ok: true };
  }, OWNER),
);

const hhmm = /^\d{2}:\d{2}$/;
dashboardRouter.put(
  "/settings/dealer",
  withSession(async (req, ctx) => {
    const b = body(
      req,
      z.object({
        name: z.string().optional(),
        city: z.string().optional(),
        phone: z.string().optional(),
        whatsappNumber: z.string().optional(),
        vetName: z.string().optional(),
        vetPhone: z.string().optional(),
        days: z.array(z.coerce.number().int().min(0).max(6)).default([]),
        open: z.string().optional(),
        close: z.string().optional(),
        outboundDailyLimit: z.coerce.number().optional(),
        humanReplyTimeoutMin: z.coerce.number().optional(),
        deliveryNote: z.string().optional(),
      }),
    );
    const d = await DealerModel.findById(ctx.dealerId).lean<Dealer>();
    if (!d) throw new HttpError(404, "Dealer not found");
    const open = b.open && hhmm.test(b.open) ? b.open : "08:00";
    const close = b.close && hhmm.test(b.close) ? b.close : "20:00";
    await DealerModel.updateOne(
      { _id: ctx.dealerId },
      {
        $set: {
          name: b.name || d.name,
          city: b.city || d.city,
          phone: normalizePhone(b.phone ?? "") ?? d.phone,
          whatsappNumber: normalizePhone(b.whatsappNumber ?? "") ?? null,
          vetName: b.vetName || null,
          vetPhone: normalizePhone(b.vetPhone ?? "") ?? null,
          businessHours: b.days.map((day) => ({ day, open, close })),
          settings: {
            ...d.settings,
            outboundDailyLimit: Math.min(Math.max(b.outboundDailyLimit ?? 30, 0), 500),
            humanReplyTimeoutMin: Math.min(Math.max(b.humanReplyTimeoutMin ?? 15, 1), 600),
            deliveryNote: b.deliveryNote || undefined,
          },
        },
      },
    );
    clearDealerCache();
    return { ok: true, message: "Settings saved" };
  }, OWNER),
);

// ------------------------------------------------------------------ WhatsApp + workflow runs + files
dashboardRouter.get(
  "/whatsapp/status",
  withSession(async () => {
    const s = await waha.sessionStatus();
    return { ...s, connected: s.status === "WORKING", message: s.status === "WORKING" ? "WhatsApp connected" : s.status === "SCAN_QR_CODE" ? "WhatsApp not connected: scan the QR code" : `WhatsApp ${s.status}` };
  }, ANY_ROLE),
);
dashboardRouter.get(
  "/whatsapp/qr",
  withSession(async (_req, _ctx, _params, res) => {
    const qr = await waha.qr();
    if (!qr) {
      res.status(404).json({ ok: false, error: "No QR available (already connected or session not started)" });
      return;
    }
    res.set({ "content-type": qr.mimetype, "cache-control": "no-store" }).send(Buffer.from(qr.data, "base64"));
  }),
);
dashboardRouter.post(
  "/whatsapp/start",
  withSession(async () => {
    const r = await waha.startSession();
    if (!r.ok) throw new HttpError(502, `WAHA could not ${r.action} the session${r.error ? `: ${r.error}` : ""}`);
    const message =
      r.action === "none" ? "Session is already running" : r.action === "restart" ? "New QR code requested" : "Session start requested";
    return { ok: true, action: r.action, message };
  }, OWNER),
);
dashboardRouter.get("/workflow-runs", withSession(async () => ({ runs: await listRuns(200) })));

/** Uploaded files (payment proofs, voice notes, docs). Owner and staff only. */
dashboardRouter.get("/files/*key", async (req, res) => {
  const user = await loadSession(req);
  if (!user || user.role === "rider") {
    res.status(user ? 403 : 401).json({ error: user ? "Not allowed for your role" : "Not signed in" });
    return;
  }
  const key = ([] as string[]).concat((req.params as Record<string, string | string[]>).key).join("/");
  const f = await storage().get(key);
  if (!f) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.set({ "content-type": f.mimeType, "cache-control": "private, max-age=3600" }).send(Buffer.from(f.data));
});
