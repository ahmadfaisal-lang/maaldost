/** /api/agent/*: the tools the n8n AI Agent calls (x-internal-key). Paths and payloads match the n8n workflows. */
import { Router } from "express";
import { z } from "zod";
import { rs } from "@shared/labels";
import { parsePaymentMethod } from "@shared/orders";
import { templates } from "@shared/templates";
import { HANDOFF_REASONS, type Species, type Stage } from "@shared/types";
import { readImage, transcribeAudio } from "../lib/ai";
import { fetchRemoteFile, storage } from "../lib/storage";
import { buildContext, claimMessage, handleAgentFailure, handleInbound, handleReply, updateInteraction } from "../services/agent";
import { farmerProfile, getFarmer, optOut, updateFarmer } from "../services/farmers";
import { performHandoff } from "../services/handoff";
import { farmerBalance, lastPayment } from "../services/ledger";
import { sendLedgerSheet } from "../services/ledger-sheet";
import { jsonArray, optBool, optStr, optUuid } from "../services/lenient";
import { cancelOrder, confirmOrder, createOrUpdateDraft, recentOrders } from "../services/orders";
import { claimPayment } from "../services/payments";
import { listProducts } from "../services/products";
import { calculateForFarmer, calculateForHerd } from "../services/ration";
import { hybridSearch, searchForAgent } from "../services/search";
import { body, HttpError, query, withInternal } from "./http";

export const agentRouter = Router();
const REASONS = HANDOFF_REASONS as [string, ...string[]];

/** Chatwoot agent-bot event (forwarded by n8n) -> filter, dedupe, context, media, hard rules. */
agentRouter.post(
  "/inbound",
  withInternal(async (req) => handleInbound(req.body ?? {})),
);

agentRouter.post(
  "/reply",
  withInternal(async (req) =>
    handleReply(
      body(
        req,
        z.object({
          conversationId: z.coerce.number().int(),
          messageId: z.coerce.string(),
          text: z.string().default(""),
          toolsUsed: z.array(z.string()).optional(),
          intermediateSteps: z.unknown().optional(),
          startedAt: z.coerce.number().optional(),
          dryRun: z.coerce.boolean().optional(),
        }),
      ),
    ),
  ),
);

agentRouter.post(
  "/fail",
  withInternal(async (req) =>
    handleAgentFailure(
      body(req, z.object({ conversationId: z.coerce.number().int(), messageId: z.coerce.string(), error: z.string().optional(), dryRun: z.coerce.boolean().optional() })),
    ),
  ),
);

agentRouter.post(
  "/context",
  withInternal(async (req, ctx) => {
    const b = body(req, z.object({ phone: z.string().min(5), conversationId: z.coerce.number().int().nullish(), contactName: z.string().nullish() }));
    return buildContext(ctx.dealerId, { phone: b.phone, conversationId: b.conversationId, contactName: b.contactName });
  }),
);

/** mode=claim: check-and-insert for dedupe ({duplicate:true} if already handled). mode=update: patch fields. */
agentRouter.post(
  "/log",
  withInternal(async (req, ctx) => {
    const b = body(
      req,
      z.object({
        mode: z.enum(["claim", "update"]).default("update"),
        chatwootMessageId: z.coerce.string(),
        conversationId: z.coerce.number().int().nullish(),
        farmerId: z.string().uuid().nullish(),
        inputType: z.enum(["text", "voice", "image"]).optional(),
        inputText: z.string().nullish(),
        transcript: z.string().nullish(),
        intent: z.string().nullish(),
        toolsUsed: z.array(z.string()).optional(),
        replyText: z.string().nullish(),
        handoff: z.boolean().optional(),
        handoffReason: z.enum(REASONS).nullish(),
        latencyMs: z.coerce.number().int().nullish(),
        dryRun: z.boolean().optional(),
      }),
    );
    if (b.mode === "claim") {
      const fresh = await claimMessage({
        dealerId: ctx.dealerId,
        chatwootMessageId: b.chatwootMessageId,
        chatwootConversationId: b.conversationId ?? null,
        farmerId: b.farmerId,
        inputType: b.inputType,
        inputText: b.inputText,
        dryRun: b.dryRun,
      });
      return { duplicate: !fresh };
    }
    const { mode: _m, chatwootMessageId, conversationId: _c, ...rest } = b;
    const patch = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
    await updateInteraction(chatwootMessageId, patch as never);
    return { ok: true };
  }),
);

agentRouter.get(
  "/balance/:farmerId",
  withInternal(async (_req, ctx, params) => {
    const f = await getFarmer(ctx.dealerId, params.farmerId);
    if (!f) throw new HttpError(404, "Farmer not found");
    const balance = await farmerBalance(ctx.dealerId, f.id);
    const lp = await lastPayment(ctx.dealerId, f.id);
    return {
      balance,
      creditLimit: f.creditLimit,
      availableCredit: Math.max(0, f.creditLimit - Math.max(0, balance)),
      lastPayment: lp ? { amount: lp.amount, method: lp.method, at: lp.verifiedAt } : null,
      say: balance > 0 ? `Aapka baqaya ${rs(balance)} hai.` : "Aapka koi baqaya nahi hai. Shukriya!",
    };
  }),
);

/** Sends the farmer who is writing their ledger sheet: all debits and credits as a PDF. */
agentRouter.post(
  "/ledger-sheet",
  withInternal(async (req, ctx) =>
    sendLedgerSheet(ctx.dealerId, body(req, z.object({ farmerId: z.string().uuid(), conversationId: z.coerce.number().int().nullish(), isGroup: optBool, dryRun: optBool }))),
  ),
);

const lowerEnum = <T extends [string, ...string[]]>(values: T, fallback?: T[number]) =>
  z.preprocess((v) => (fallback && (v === "" || v == null) ? fallback : typeof v === "string" ? v.toLowerCase() : v), z.enum(values));

/** Save what the farmer told the bot. Empty fields are ignored. */
agentRouter.patch(
  "/farmers/:id",
  withInternal(async (req, ctx, params) => {
    const herdLine = z.object({
      species: lowerEnum(["buffalo", "cow", "goat", "sheep"]),
      stage: lowerEnum(["milking", "dry", "heifer", "calf", "fattening"], "milking"),
      count: z.coerce.number().int().min(0).max(5000),
      avgMilkLitres: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().min(0).max(60).nullish()),
      milkLitres: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().min(0).max(60).nullish()),
    });
    const b = body(
      req,
      z.object({
        name: optStr(80),
        village: optStr(120),
        areaId: optUuid,
        areaName: optStr(120),
        language: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["roman_ur", "ur", "pa", "en"]).optional()),
        herd: jsonArray(herdLine),
        optInReminders: optBool,
        optInPriceUpdates: optBool,
      }),
    );
    const f = await updateFarmer(ctx.dealerId, params.id, {
      ...b,
      herd: b.herd?.map((h) => ({ species: h.species as Species, stage: h.stage as Stage, count: h.count, avgMilkLitres: h.avgMilkLitres ?? h.milkLitres ?? null })),
    });
    if (!f) throw new HttpError(404, "Farmer not found");
    const profile = await farmerProfile(ctx.dealerId, f.id);
    return { ok: true, saved: Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined), profile };
  }),
);

/** Chatwoot: private note with summary + labels + status open (+ assign). Returns {say} for the farmer. */
agentRouter.post(
  "/handoff",
  withInternal(async (req, ctx) => {
    const b = body(
      req,
      z.object({
        conversationId: z.coerce.number().int(),
        farmerId: optUuid,
        reason: z.preprocess((v) => (typeof v === "string" && (REASONS as string[]).includes(v) ? v : "low_confidence"), z.enum(REASONS)),
        summary: z.preprocess((v) => (v == null ? "" : v), z.string().max(2000)),
        messageId: optStr(64),
        dryRun: z.preprocess((v) => v === true || v === "true", z.boolean()).optional(),
      }),
    );
    return performHandoff(ctx.dealerId, { ...b, reason: b.reason as (typeof HANDOFF_REASONS)[number] });
  }),
);

agentRouter.post(
  "/image",
  withInternal(async (req, ctx) => {
    const b = body(req, z.object({ attachmentUrl: z.string().url(), farmerId: z.string().uuid(), conversationId: z.coerce.number().int().nullish() }));
    const file = await fetchRemoteFile(b.attachmentUrl);
    if (!file) throw new HttpError(422, "Could not download the attachment");
    const stored = await storage().put(file.data, { mimeType: file.mimeType, prefix: "images" });
    const r = await readImage(file.data, file.mimeType);
    if (!r) throw new HttpError(503, "Image reading unavailable (LLM key missing)");
    if (r.kind === "payment_proof") {
      const claim = await claimPayment(ctx.dealerId, {
        farmerId: b.farmerId,
        amount: r.payment?.amount ?? null,
        method: r.payment?.method,
        txnId: r.payment?.txnId,
        paidAt: r.payment?.date,
        proofUrl: stored.url,
        extracted: r as unknown as Record<string, unknown>,
        conversationId: b.conversationId,
      });
      return { kind: "payment_proof", amount: claim.amount, txnId: r.payment?.txnId, date: r.payment?.date, method: r.payment?.method, matchedOrderId: claim.matchedOrderId, matchedOrderCode: claim.matchedOrderCode, say: claim.say };
    }
    if (r.kind === "animal") return { kind: "animal", healthConcern: !!r.animal?.healthConcern, description: r.description };
    return { kind: r.kind, description: r.description };
  }),
);

agentRouter.post(
  "/transcribe",
  withInternal(async (req) => {
    const b = body(req, z.object({ attachmentUrl: z.string().url(), mimeType: z.string().optional() }));
    const file = await fetchRemoteFile(b.attachmentUrl);
    if (!file) throw new HttpError(422, "Could not download the attachment");
    const t = await transcribeAudio(file.data, b.mimeType ?? file.mimeType);
    if (!t) throw new HttpError(503, "Transcription unavailable (LLM key missing or audio unreadable)");
    return t;
  }),
);

agentRouter.post(
  "/optout",
  withInternal(async (req, ctx) => {
    const b = body(req, z.object({ farmerId: z.string().uuid() }));
    await optOut(ctx.dealerId, b.farmerId);
    return { ok: true, say: templates.optedOut() };
  }),
);

agentRouter.get(
  "/orders",
  withInternal(async (req, ctx) => {
    const farmerId = query(req).get("farmerId");
    if (!farmerId) throw new HttpError(400, "farmerId required");
    const orders = await recentOrders(ctx.dealerId, farmerId, 5);
    return { orders, note: orders.length ? undefined : "No orders yet." };
  }),
);

/** Create/update the farmer's draft. Returns the summary to show and what is still missing. */
agentRouter.post(
  "/orders/draft",
  withInternal(async (req, ctx) => {
    const item = z.object({
      productId: z.preprocess((v) => (v === "" ? undefined : v), z.string().uuid().optional()),
      productName: z.preprocess((v) => (v === "" ? undefined : v), z.string().max(120).optional()),
      qtyBags: z.coerce.number().int().min(1).max(10000),
    });
    const b = body(
      req,
      z.object({
        farmerId: z.string().uuid(),
        items: jsonArray(item).refine((v) => !!v && v.length > 0, "items: at least one {productName or productId, qtyBags}"),
        areaId: optUuid,
        areaName: optStr(120),
        address: optStr(300),
        paymentMethod: optStr(40),
        conversationId: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().optional()),
      }),
    );
    return createOrUpdateDraft(ctx.dealerId, {
      farmerId: b.farmerId,
      items: b.items!,
      areaId: b.areaId,
      areaName: b.areaName,
      address: b.address,
      paymentMethod: parsePaymentMethod(b.paymentMethod),
      conversationId: b.conversationId,
      source: "whatsapp_ai",
    });
  }),
);

/**
 * Requires a draft whose summary was shown AND a clear yes in `confirmedText`.
 * The n8n tool sends the farmer's actual latest message here, not text written by the LLM.
 */
agentRouter.post(
  "/orders/:id/confirm",
  withInternal(async (req, ctx, params) => {
    const b = body(req, z.object({ confirmedText: z.string().max(1000) }));
    return confirmOrder(ctx.dealerId, params.id, { confirmedText: b.confirmedText });
  }),
);

/** Only allowed before dispatch. */
agentRouter.post(
  "/orders/:id/cancel",
  withInternal(async (_req, ctx, params) => cancelOrder(ctx.dealerId, params.id)),
);

agentRouter.get(
  "/products",
  withInternal(async (req, ctx) => {
    const q = query(req);
    const list = await listProducts(ctx.dealerId, {
      category: q.get("category") || undefined,
      animal: q.get("animal") || undefined,
      purpose: q.get("purpose") || undefined,
      activeOnly: true,
    });
    return {
      products: list.map((p) => ({
        productId: p.id,
        name: p.name,
        nameUr: p.nameUr,
        category: p.category,
        for: p.animalTypes,
        purpose: p.purpose,
        proteinPct: p.proteinPct,
        bagKg: p.bagKg,
        pricePerBag: p.pricePerBag,
        priceUpdatedAt: p.priceUpdatedAt,
        inStock: p.stockBags > 0,
        stockBags: p.stockBags,
        isSample: p.isSample,
      })),
    };
  }),
);

/**
 * Deterministic ration calculation: the ONLY source of feed amounts for the bot.
 * Pass herd lines, or one species/count/milkLitres, or just farmerId to use the saved herd.
 */
agentRouter.post(
  "/ration",
  withInternal(async (req, ctx) => {
    const SPECIES = z.preprocess(
      (v) => (typeof v === "string" ? v.toLowerCase().replace(/^bhains$/, "buffalo").replace(/^(gaye|gai)$/, "cow").replace(/^bakri$/, "goat") : v),
      z.enum(["buffalo", "cow", "goat", "sheep"]),
    );
    const STAGE = lowerEnum(["milking", "dry", "heifer", "calf", "fattening"], "milking");
    const blankNum = (s: z.ZodTypeAny) => z.preprocess((v) => (v === "" ? undefined : v), s);
    const line = z.object({
      species: SPECIES,
      stage: STAGE.default("milking"),
      count: z.coerce.number().int().min(1).max(5000),
      milkLitres: blankNum(z.coerce.number().min(0).max(60).nullish()),
      avgMilkLitres: blankNum(z.coerce.number().min(0).max(60).nullish()),
    });
    const b = body(
      req,
      z.object({
        farmerId: optUuid,
        herd: jsonArray(line),
        species: blankNum(SPECIES.optional()),
        stage: blankNum(STAGE.optional()),
        count: blankNum(z.coerce.number().int().min(1).optional()),
        milkLitres: blankNum(z.coerce.number().min(0).max(60).optional()),
      }),
    );
    type Line = { species: "buffalo"; stage: "milking"; count: number; milkLitres?: number | null; avgMilkLitres?: number | null };
    const herd = (b.herd?.length ? b.herd : b.species && b.count ? [{ species: b.species, stage: b.stage ?? "milking", count: b.count, milkLitres: b.milkLitres }] : null) as Line[] | null;
    if (herd) {
      return calculateForHerd(
        ctx.dealerId,
        herd.map((h) => ({ species: h.species, stage: h.stage, count: h.count, avgMilkLitres: (h.milkLitres as number | null | undefined) ?? (h.avgMilkLitres as number | null | undefined) ?? null })),
      );
    }
    if (!b.farmerId) throw new HttpError(400, "Pass herd lines (species, stage, count, milkLitres) or farmerId.");
    const r = await calculateForFarmer(ctx.dealerId, b.farmerId);
    if (!r.lines.length) throw new HttpError(422, "No herd saved for this farmer. Ask how many animals, which kind and litres of milk each, then call again with herd.");
    return r;
  }),
);

agentRouter.post(
  "/search",
  withInternal(async (req, ctx) => {
    const b = body(req, z.object({ query: z.string().min(1).max(500), limit: z.coerce.number().int().min(1).max(10).optional() }));
    const r = await hybridSearch(ctx.dealerId, b.query, { limit: b.limit ?? 5, source: "agent" });
    return searchForAgent(r);
  }),
);
