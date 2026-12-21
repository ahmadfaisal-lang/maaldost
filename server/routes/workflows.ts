/** /api/workflows/*: endpoints the scheduled and event-driven n8n workflows call (x-internal-key). */
import { Router } from "express";
import { z } from "zod";
import { normalizePhone } from "@shared/phone";
import { ReminderModel } from "../db/models";
import { chatwoot } from "../lib/chatwoot";
import { config } from "../lib/config";
import { waha } from "../lib/waha";
import { ackHandoff, activeBroadcasts, broadcastNext, creditDue, dailySummary, deliverToFarmer, markBroadcastRecipient, reorderDue, staleHandoffs } from "../services/automation";
import { recordOutbound } from "../services/outbound";
import { recordRun } from "../services/workflows";
import { body, query, withInternal } from "./http";

export const workflowsRouter = Router();
const boolish = z.preprocess((v) => v === true || v === "true", z.boolean()).optional();
const blankToNull = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v === "" ? null : v), s);

workflowsRouter.get("/reorder-due", withInternal(async (_req, ctx) => reorderDue(ctx.dealerId)));
workflowsRouter.get("/credit-due", withInternal(async (_req, ctx) => creditDue(ctx.dealerId)));
workflowsRouter.get("/daily-summary", withInternal(async (_req, ctx) => dailySummary(ctx.dealerId)));
workflowsRouter.get("/stale-handoffs", withInternal(async (_req, ctx) => staleHandoffs(ctx.dealerId)));

workflowsRouter.post(
  "/stale-handoffs/ack",
  withInternal(async (req) => {
    const b = body(req, z.object({ handoffId: z.string().uuid(), pinged: z.boolean().optional(), afterHoursNotice: z.boolean().optional() }));
    await ackHandoff(b.handoffId, b);
    return { ok: true };
  }),
);

workflowsRouter.get(
  "/broadcasts/active",
  withInternal(async (_req, ctx) => ({ broadcasts: (await activeBroadcasts(ctx.dealerId)).map((b) => ({ id: b.id, text: b.text })) })),
);

/** Next batch of recipients (default 10). Returns recipients: [] when done or stopped. */
workflowsRouter.get(
  "/broadcast/:id/next",
  withInternal(async (req, ctx, params) => {
    const size = Number(query(req).get("size") ?? 10);
    return broadcastNext(ctx.dealerId, params.id, Number.isFinite(size) ? size : 10);
  }),
);

/** The outbound gate: opt-in + daily cap. 409 when the cap is reached, 403 when not opted in. */
workflowsRouter.post(
  "/outbound/record",
  withInternal(async (req, ctx, _params, res) => {
    const b = body(
      req,
      z.object({
        farmerId: z.string().uuid(),
        kind: z.enum(["reorder", "credit", "price_update", "order_update", "after_hours", "payment_update"]),
        refId: z.string().nullish(),
        text: z.string().max(2000).optional(),
      }),
    );
    const r = await recordOutbound(ctx.dealerId, b);
    if (!r.ok) {
      if (r.reason !== "cap_reached" && b.refId) {
        if (b.kind === "price_update") await markBroadcastRecipient(b.refId, b.farmerId, "skipped", r.reason);
        if (b.kind === "reorder" || b.kind === "credit") await ReminderModel.updateOne({ _id: b.refId }, { $set: { status: "skipped" } });
      }
      res.status(r.status).json({ ok: false, reason: r.reason, remaining: r.remaining, stop: r.reason === "cap_reached" });
      return;
    }
    return { ok: true, remaining: r.remaining, text: r.text, stop: r.remaining <= 0 };
  }),
);

/** Post a message into the farmer's Chatwoot conversation (existing or new). WAHA delivers it to WhatsApp. */
workflowsRouter.post(
  "/outbound/deliver",
  withInternal(async (req, ctx) => {
    const b = body(
      req,
      z.object({
        farmerId: blankToNull(z.string().uuid().nullish()),
        conversationId: blankToNull(z.coerce.number().int().nullish()),
        text: z.string().min(1).max(4000),
        kind: z.enum(["reorder", "credit", "price_update", "order_update", "after_hours", "payment_update", "agent"]),
        refId: z.string().nullish(),
        dryRun: boolish,
        skip: boolish,
      }),
    );
    if (b.skip) return { ok: true, skipped: true };
    return deliverToFarmer(ctx.dealerId, b);
  }),
);

/** Private note and/or labels on a Chatwoot conversation (used by order/payment workflows). */
workflowsRouter.post(
  "/chatwoot/note",
  withInternal(async (req) => {
    const b = body(
      req,
      z.object({
        conversationId: blankToNull(z.coerce.number().int().nullish()),
        text: z.string().min(1).max(4000).optional(),
        labels: z.array(z.string()).optional(),
        dryRun: boolish,
      }),
    );
    if (config.dryRun || b.dryRun) return { ok: true, dryRun: true };
    if (!b.conversationId) return { ok: true, skipped: "no conversation" };
    const out: Record<string, boolean> = {};
    if (b.text) out.note = (await chatwoot.privateNote(b.conversationId, b.text)).ok;
    if (b.labels?.length) out.labels = (await chatwoot.addLabels(b.conversationId, b.labels)).ok;
    return { ok: true, ...out };
  }),
);

/**
 * Internal WhatsApp alert to staff (or the owner) through WAHA, plus an optional Chatwoot private note.
 * Defaults to STAFF_WHATSAPP_NUMBERS. Honours DRY_RUN.
 */
workflowsRouter.post(
  "/staff-alert",
  withInternal(async (req) => {
    const b = body(
      req,
      z.object({
        text: z.string().min(1).max(4000),
        numbers: z.preprocess((v) => (typeof v === "string" ? v.split(",") : v), z.array(z.string()).optional()),
        conversationId: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().int().optional()),
        skip: boolish,
        dryRun: boolish,
      }),
    );
    if (b.skip) return { ok: true, skipped: true };
    const numbers = (b.numbers?.length ? b.numbers : config.outbound.staffNumbers).map((n) => normalizePhone(n)).filter((n): n is string => !!n);
    const dryRun = config.dryRun || b.dryRun === true;
    const results: Array<{ to: string; ok: boolean; error?: string }> = [];
    for (const to of numbers) {
      if (dryRun) {
        results.push({ to, ok: true });
        continue;
      }
      const r = await waha.sendText(to, b.text);
      results.push({ to, ok: r.ok, error: r.ok ? undefined : r.error });
    }
    let note: boolean | undefined;
    if (b.conversationId && !dryRun && config.chatwoot.configured) note = (await chatwoot.privateNote(b.conversationId, b.text)).ok;
    return { ok: true, dryRun, sent: results.filter((r) => r.ok).length, results, note, info: numbers.length ? undefined : "No staff numbers configured (STAFF_WHATSAPP_NUMBERS)" };
  }),
);

workflowsRouter.post(
  "/runs",
  withInternal(async (req, ctx) => {
    const b = body(
      req,
      z.object({
        id: z.string().uuid().optional(),
        name: z.string().min(1).max(80),
        trigger: z.enum(["schedule", "webhook", "manual"]).optional(),
        status: z.enum(["running", "ok", "error"]),
        input: z.unknown().optional(),
        output: z.unknown().optional(),
        error: z.string().nullish(),
        executionId: z.coerce.string().nullish(),
      }),
    );
    const row = await recordRun({ ...b, dealerId: ctx.dealerId });
    return { id: row.id ?? row._id, status: row.status };
  }),
);
