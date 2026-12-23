/**
 * The WhatsApp agent pipeline on the MaalDost side (plan Section 7.2).
 * n8n: Webhook -> POST /api/agent/inbound (filter, dedupe, context, media, hard rules) -> AI Agent (tools) -> POST /api/agent/reply.
 */
import { firstName, isGroupChatId, isPublicPostId, parseGroupMessage, type GroupSender } from "@shared/group";
import { dropLocalLinks } from "@shared/links";
import { normalizePhone } from "@shared/phone";
import { detectHardRule, isStartMessage, replyHasFeedAmount, replyViolatesHealthRule } from "@shared/rules";
import { templates } from "@shared/templates";
import { detectLanguage } from "@shared/text";
import type { HandoffReason } from "@shared/types";
import { AiInteractionModel, HandoffModel, type AiInteraction } from "../db/models";
import { readImage, transcribeAudio } from "../lib/ai";
import { chatwoot } from "../lib/chatwoot";
import { config } from "../lib/config";
import { waha } from "../lib/waha";
import { fetchRemoteFile, storage } from "../lib/storage";
import { dealerByInbox, dealerPublicInfo } from "./dealers";
import { farmerProfile, optIn, optOut, upsertFarmerFromContact } from "./farmers";
import { performHandoff } from "./handoff";
import { claimPayment } from "./payments";
import { rationRulesAreSample } from "./ration";
import { recordRun } from "./workflows";

// ---------------------------------------------------------------- payload parsing
export interface ParsedEvent {
  event: string;
  messageId: string | null;
  conversationId: number | null;
  conversationStatus: string | null;
  inboxId: number | null;
  messageType: string | null;
  isPrivate: boolean;
  senderType: string | null; // contact | user | agent_bot
  senderId: number | null;
  content: string;
  attachments: Array<{ fileType: string; url: string; mimeType?: string }>;
  contactId: number | null;
  phone: string | null;
  contactName: string | null;
  dryRun: boolean;
  /** a WhatsApp Status, broadcast list or channel: never answered */
  isPublicPost: boolean;
  /** WhatsApp group chat: one Chatwoot conversation shared by every member */
  isGroup: boolean;
  /** the member who wrote this group message (from WAHA's "👥 *Name (number)*" header) */
  groupSender: GroupSender | null;
}

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const MESSAGE_TYPES = ["incoming", "outgoing", "activity", "template"];

export function parseChatwootEvent(raw: AnyObj): ParsedEvent {
  const p: AnyObj = raw?.body && !raw.event ? raw.body : raw; // n8n sometimes wraps the body
  const conv: AnyObj = p.conversation ?? {};
  const sender: AnyObj = p.sender ?? conv?.meta?.sender ?? {};
  const metaSender: AnyObj = conv?.meta?.sender ?? {};
  const mt = typeof p.message_type === "number" ? MESSAGE_TYPES[p.message_type] : p.message_type;
  const attachments = (p.attachments ?? []).map((a: AnyObj) => ({
    fileType: String(a.file_type ?? a.fileType ?? "file"),
    url: String(a.data_url ?? a.dataUrl ?? a.url ?? ""),
    mimeType: a.content_type ?? a.mime_type ?? undefined,
  }));
  const phoneRaw =
    metaSender.phone_number ?? sender.phone_number ?? metaSender.identifier ?? sender.identifier ?? conv?.contact_inbox?.source_id ?? null;
  const content = String(p.content ?? "").trim();
  const chatIdentifier = metaSender.identifier ?? sender.identifier ?? null;
  const isPublicPost = [metaSender, sender].some((s) => isPublicPostId(s.identifier) || isPublicPostId(s.custom_attributes?.waha_whatsapp_chat_id));
  const header = parseGroupMessage(content);
  const isGroup = isGroupChatId(chatIdentifier) || (!!header && !metaSender.phone_number && !sender.phone_number);
  const groupSender = isGroup ? header : null;
  return {
    event: String(p.event ?? ""),
    messageId: p.id != null ? String(p.id) : null,
    conversationId: conv.id != null ? Number(conv.id) : p.conversation_id != null ? Number(p.conversation_id) : null,
    conversationStatus: conv.status ?? null,
    inboxId: conv.inbox_id ?? p.inbox?.id ?? null,
    messageType: mt ?? null,
    isPrivate: !!p.private,
    senderType: sender.type ?? (p.sender_type ? String(p.sender_type).toLowerCase() : null),
    senderId: sender.id ?? null,
    content: groupSender ? groupSender.text : content,
    attachments,
    contactId: metaSender.id ?? (sender.type === "contact" ? sender.id : null) ?? null,
    phone: isGroup
      ? groupSender && !groupSender.isLid ? normalizePhone(groupSender.jid) : null
      : phoneRaw ? normalizePhone(String(phoneRaw)) : null,
    contactName: isGroup ? groupSender?.name ?? null : metaSender.name ?? sender.name ?? null,
    dryRun: config.dryRun || raw?.dry_run === true || p?.dry_run === true || raw?.meta?.dry_run === true,
    isPublicPost,
    isGroup,
    groupSender,
  };
}

/** In a group, start the reply with the member's name so everyone sees who it is for. */
export function addressReply(text: string, group: { isGroup?: boolean | null; senderName?: string | null } | null | undefined) {
  if (!group?.isGroup) return text;
  const n = firstName(group.senderName);
  return n ? `${n} ji, ${text}` : text;
}

// ---------------------------------------------------------------- dedupe / log
/** Check-and-insert: returns false if this Chatwoot message id was already handled. */
export async function claimMessage(row: {
  dealerId: string;
  chatwootMessageId: string;
  chatwootConversationId: number | null;
  farmerId?: string | null;
  inputType?: "text" | "voice" | "image";
  inputText?: string | null;
  dryRun?: boolean;
  isGroup?: boolean;
  senderName?: string | null;
}): Promise<boolean> {
  // upsert on the unique chatwootMessageId index: only the first delivery of a message inserts
  try {
    const r = await AiInteractionModel.updateOne(
      { chatwootMessageId: row.chatwootMessageId },
      {
        $setOnInsert: {
          dealerId: row.dealerId,
          chatwootMessageId: row.chatwootMessageId,
          chatwootConversationId: row.chatwootConversationId,
          farmerId: row.farmerId ?? null,
          inputType: row.inputType ?? "text",
          inputText: row.inputText ?? null,
          dryRun: row.dryRun ?? false,
          isGroup: row.isGroup ?? false,
          senderName: row.senderName ?? null,
          status: "received",
          at: new Date(),
        },
      },
      { upsert: true },
    );
    return r.upsertedCount > 0;
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return false; // a parallel delivery won
    throw err;
  }
}

export async function updateInteraction(messageId: string, patch: Partial<AiInteraction>) {
  await AiInteractionModel.updateOne({ chatwootMessageId: messageId }, { $set: patch });
}

// ---------------------------------------------------------------- context
export async function buildContext(dealerId: string, p: { phone: string; conversationId?: number | null; contactName?: string | null; contactId?: number | null }) {
  const { farmer, isNew } = await upsertFarmerFromContact(dealerId, {
    phone: p.phone,
    contactName: p.contactName,
    chatwootContactId: p.contactId,
    conversationId: p.conversationId,
  });
  const profile = await farmerProfile(dealerId, farmer.id);
  const dealer = await dealerPublicInfo(dealerId);
  const sample = await rationRulesAreSample(dealerId);
  return {
    farmer: { ...profile!, firstContact: isNew },
    dealer,
    rationRulesAreSample: sample,
    now: new Date().toLocaleString("en-PK", { timeZone: config.tz }),
  };
}

// ---------------------------------------------------------------- inbound
export type InboundResult =
  | { action: "skip"; reason: string; messageId?: string | null }
  | {
      action: "replied";
      reason: string;
      text: string;
      handoff: boolean;
      handoffReason?: HandoffReason;
      conversationId: number;
      messageId: string;
      dryRun: boolean;
    }
  | {
      action: "agent";
      conversationId: number;
      messageId: string;
      farmerId: string;
      sessionKey: string;
      orderConversationId: number | null;
      isGroup: boolean;
      text: string;
      inputType: "text" | "voice" | "image";
      dryRun: boolean;
      startedAt: number;
      dealer: { name: string; city: string; vetName: string | null; vetPhone: string | null; isOpenNow: boolean };
      rationRulesAreSample: boolean;
      context: Awaited<ReturnType<typeof buildContext>>;
      contextJson: string;
    };

async function sendReply(conversationId: number, text: string, dryRun: boolean) {
  if (dryRun || !config.chatwoot.configured) return { sent: false };
  const r = await chatwoot.sendMessage(conversationId, text);
  return { sent: r.ok, error: r.error };
}

async function note(conversationId: number, text: string, dryRun: boolean) {
  if (dryRun || !config.chatwoot.configured) return;
  await chatwoot.privateNote(conversationId, text);
}

/** Track staff replies / status changes so handoff timers know when a human answered. */
async function trackHumanActivity(e: ParsedEvent) {
  if (!e.conversationId) return;
  if (e.event === "message_created" && e.messageType === "outgoing" && e.senderType === "user" && !e.isPrivate) {
    await HandoffModel.updateMany({ chatwootConversationId: e.conversationId, status: "open" }, { $set: { status: "replied", firstHumanReplyAt: new Date() } });
  }
  if ((e.event === "conversation_status_changed" || e.event === "conversation_resolved") && e.conversationStatus === "resolved") {
    await HandoffModel.updateMany({ chatwootConversationId: e.conversationId, status: { $ne: "resolved" } }, { $set: { status: "resolved", resolvedAt: new Date() } });
  }
}

export async function handleInbound(raw: AnyObj): Promise<InboundResult> {
  const startedAt = Date.now();
  const e = parseChatwootEvent(raw);
  await trackHumanActivity(e).catch(() => {});

  // 1. filter
  if (e.event !== "message_created") return { action: "skip", reason: `event:${e.event || "none"}` };
  if (e.messageType !== "incoming") return { action: "skip", reason: `message_type:${e.messageType}` };
  if (e.isPrivate) return { action: "skip", reason: "private" };
  if (e.isPublicPost) return { action: "skip", reason: "whatsapp_status_or_channel" };
  if (e.senderType && e.senderType !== "contact") return { action: "skip", reason: `sender:${e.senderType}` };
  if (!e.conversationId || !e.messageId) return { action: "skip", reason: "missing_ids" };
  if (e.conversationStatus && e.conversationStatus !== "pending") {
    return { action: "skip", reason: `status:${e.conversationStatus} (human has the chat)`, messageId: e.messageId };
  }
  if (e.isGroup) {
    if (!config.groupReplies) return { action: "skip", reason: "group_replies_off" };
    if (!e.groupSender) return { action: "skip", reason: "group_no_sender" };
    if (!e.phone && e.groupSender.isLid) {
      const pn = await waha.lidToPhoneJid(e.groupSender.jid).catch(() => null);
      e.phone = pn ? normalizePhone(pn) : null;
    }
  }
  if (!e.phone) return { action: "skip", reason: e.isGroup ? "group_sender_unknown" : "no_phone" };

  const dealerId = await dealerByInbox(e.inboxId);
  if (!dealerId) return { action: "skip", reason: "no_dealer" };

  // 2. dedupe
  const audio = e.attachments.find((a) => a.fileType === "audio");
  const image = e.attachments.find((a) => a.fileType === "image");
  const inputType = audio ? "voice" : image ? "image" : "text";
  const fresh = await claimMessage({
    dealerId,
    chatwootMessageId: e.messageId,
    chatwootConversationId: e.conversationId,
    inputType,
    inputText: e.content || null,
    dryRun: e.dryRun,
    isGroup: e.isGroup,
    senderName: e.contactName,
  });
  if (!fresh) return { action: "skip", reason: "duplicate", messageId: e.messageId };

  // 3. context
  // a group conversation/contact belongs to the whole group: never save it as the farmer's own chat,
  // so reminders, payment and order messages keep going to the farmer privately
  const ctx = await buildContext(dealerId, {
    phone: e.phone,
    conversationId: e.isGroup ? null : e.conversationId,
    contactName: e.contactName,
    contactId: e.isGroup ? null : e.contactId,
  });
  const group = { isGroup: e.isGroup, senderName: e.contactName ?? ctx.farmer.name ?? null };
  const farmerId = ctx.farmer.farmerId;
  await updateInteraction(e.messageId, { farmerId });
  const conversationId = e.conversationId;
  const messageId = e.messageId;

  const finish = async (reason: string, text: string, handoff?: { reason: HandoffReason; summary: string }) => {
    let handoffReason: HandoffReason | undefined;
    let reply = text;
    if (handoff) {
      const h = await performHandoff(dealerId, { conversationId, farmerId, reason: handoff.reason, summary: handoff.summary, messageId, dryRun: e.dryRun });
      handoffReason = h.reason;
      reply = text || h.say;
    }
    reply = addressReply(reply, group);
    await sendReply(conversationId, reply, e.dryRun);
    await updateInteraction(messageId, {
      replyText: reply,
      intent: reason,
      status: "replied",
      latencyMs: Date.now() - startedAt,
      handoff: !!handoff,
      handoffReason: handoffReason ?? null,
    });
    return { action: "replied" as const, reason, text: reply, handoff: !!handoff, handoffReason, conversationId, messageId, dryRun: e.dryRun };
  };

  // 4. media
  let text = e.content;
  if (audio) {
    const file = await fetchRemoteFile(audio.url);
    const t = file ? await transcribeAudio(file.data, audio.mimeType ?? file.mimeType) : null;
    if (file) await storage().put(file.data, { mimeType: file.mimeType, prefix: "voice" }).catch(() => null);
    if (!t?.text) {
      return finish("voice_unreadable", "Voice note mil gaya. Hamara banda sun kar jawab dega.", {
        reason: "low_confidence",
        summary: "Voice note could not be transcribed (AI key missing or audio unreadable).",
      });
    }
    await updateInteraction(messageId, { transcript: t.text });
    await note(conversationId, `🎙️ Transcript: ${t.text}`, e.dryRun);
    text = [e.content, t.text].filter(Boolean).join("\n");
  } else if (image) {
    const file = await fetchRemoteFile(image.url);
    const stored = file ? await storage().put(file.data, { mimeType: file.mimeType, prefix: "images" }).catch(() => null) : null;
    const reading = file ? await readImage(file.data, image.mimeType ?? file.mimeType) : null;
    if (!reading) {
      return finish("image_unreadable", "Tasveer mil gayi. Hamara banda dekh kar jawab dega.", {
        reason: "low_confidence",
        summary: `Farmer sent an image that could not be read automatically.${stored ? ` File: ${config.appUrl}${stored.url}` : ""}`,
      });
    }
    if (reading.kind === "payment_proof") {
      const claim = await claimPayment(dealerId, {
        farmerId,
        amount: reading.payment?.amount ?? null,
        method: reading.payment?.method,
        txnId: reading.payment?.txnId,
        paidAt: reading.payment?.date,
        proofUrl: stored?.url ?? null,
        extracted: reading as unknown as Record<string, unknown>,
        conversationId: e.isGroup ? null : conversationId,
        dryRun: e.dryRun,
      });
      return finish("payment_proof", claim.say);
    }
    if (reading.kind === "animal" && reading.animal?.healthConcern) {
      return finish("animal_photo_health", "", {
        reason: "animal_health",
        summary: `Farmer sent a photo of an animal that may be unwell: ${reading.description}`,
      });
    }
    text = [e.content, `[Farmer sent a photo: ${reading.description}]`].filter(Boolean).join("\n");
  }

  if (!text.trim()) return finish("empty", "Ji, farmaiye? Wanda, rate ya order ke bare mein poochein.");
  await updateInteraction(messageId, { inputText: text });

  // 5. hard rules (deterministic, before the LLM)
  if (isStartMessage(text)) {
    await optIn(dealerId, farmerId);
    return finish("opt_in", "Shukriya! Reminders dobara shuru kar diye gaye hain. Band karne ke liye STOP likhein.");
  }
  const rule = detectHardRule(text);
  if (rule.action === "optout") {
    await optOut(dealerId, farmerId);
    return finish("opt_out", templates.optedOut());
  }
  if (rule.action === "handoff") {
    return finish(rule.reason, "", { reason: rule.reason, summary: `Farmer wrote: "${text.slice(0, 300)}" (matched "${rule.matched}")` });
  }

  // no LLM configured -> graceful handoff instead of a broken bot
  if (!config.ai.llmAvailable) {
    return finish("llm_missing", "", { reason: "low_confidence", summary: `LLM key missing, bot cannot answer. Farmer wrote: "${text.slice(0, 300)}"` });
  }

  // 6. hand over to the AI Agent in n8n
  const lang = detectLanguage(text);
  if (lang !== ctx.farmer.language && ctx.farmer.firstContact) {
    // first message decides the default language
  }
  return {
    action: "agent",
    conversationId,
    messageId,
    farmerId,
    // group: one memory per member, not one for the whole group
    sessionKey: e.isGroup ? `cw-${conversationId}-${e.phone.replace(/\D/g, "")}` : `cw-${conversationId}`,
    // orders made in a group send their updates to the farmer privately
    orderConversationId: e.isGroup ? null : conversationId,
    isGroup: e.isGroup,
    text,
    inputType,
    dryRun: e.dryRun,
    startedAt,
    dealer: {
      name: ctx.dealer.name,
      city: ctx.dealer.city,
      vetName: ctx.dealer.vetName,
      vetPhone: ctx.dealer.vetPhone,
      isOpenNow: ctx.dealer.isOpenNow,
    },
    rationRulesAreSample: ctx.rationRulesAreSample,
    context: ctx,
    contextJson: JSON.stringify({
      ...ctx,
      messageLanguage: lang,
      chat: e.isGroup ? { type: "group", note: "WhatsApp GROUP: other people read your reply. Never mention this farmer's balance, credit, payments or order totals here; ask them to message the shop privately for that." } : { type: "private" },
    }),
  };
}

// ---------------------------------------------------------------- reply
const TOOL_INTENT: Array<[string, string]> = [
  ["request_human", "handoff"],
  ["confirm_order", "order_confirm"],
  ["create_order_draft", "order"],
  ["cancel_order", "order_cancel"],
  ["calculate_ration", "ration"],
  ["send_ledger_sheet", "ledger"],
  ["get_balance", "balance"],
  ["get_orders", "order_status"],
  ["search_catalog_and_guide", "product_info"],
  ["list_products", "product_info"],
  ["update_farmer_profile", "profile"],
];

export function toolsFromSteps(steps: unknown): string[] {
  if (!Array.isArray(steps)) return [];
  const names = steps
    .map((s: AnyObj) => s?.action?.tool ?? s?.tool ?? s?.name ?? null)
    .filter((x): x is string => typeof x === "string");
  return [...new Set(names)];
}

export function intentFromTools(tools: string[]): string {
  for (const [tool, intent] of TOOL_INTENT) if (tools.includes(tool)) return intent;
  return "chitchat";
}

export async function handleReply(p: {
  conversationId: number;
  messageId: string;
  text: string;
  toolsUsed?: string[];
  intermediateSteps?: unknown;
  startedAt?: number;
  dryRun?: boolean;
}) {
  const ix = await AiInteractionModel.findOne({ chatwootMessageId: p.messageId }).lean<AiInteraction>();
  const dryRun = config.dryRun || p.dryRun === true || ix?.dryRun === true;
  const tools = [...new Set([...(p.toolsUsed ?? []), ...toolsFromSteps(p.intermediateSteps)])];
  let text = (p.text ?? "").trim();
  let intent = intentFromTools(tools);
  let guard: string | null = null;

  // safety layer 2: never send medicine/dose language
  if (replyViolatesHealthRule(text)) {
    guard = "health_rule";
    const dealerId = ix?.dealerId;
    if (dealerId) {
      const h = await performHandoff(dealerId, {
        conversationId: p.conversationId,
        farmerId: ix?.farmerId,
        reason: "animal_health",
        summary: `Bot reply blocked by the health rule. Farmer wrote: "${(ix?.inputText ?? "").slice(0, 300)}"`,
        messageId: p.messageId,
        dryRun,
      });
      text = h.say;
      intent = "handoff";
    } else {
      text = templates.handoffHealth({});
    }
  } else if (replyHasFeedAmount(text) && !tools.includes("calculate_ration")) {
    // safety layer 2: feed amounts only from the ration tool
    guard = "ration_rule";
    text = "Sahi miqdar batane ke liye bata dein: kitne jaanwar hain, kaunse (bhains/gaye) aur har ek kitna litre doodh deti hai?";
  }
  // the chat memory may still hold an old localhost link; it never opens on a phone
  const linkFree = dropLocalLinks(text);
  if (linkFree !== text) {
    guard ??= "local_link";
    text = linkFree;
  }
  if (!text) text = templates.errorFallback();
  text = addressReply(text, ix);

  let sent = false;
  if (!dryRun && config.chatwoot.configured) {
    const r = await chatwoot.sendMessage(p.conversationId, text);
    sent = r.ok;
    const since = ix?.at ?? new Date(Date.now() - 120_000);
    const h = await HandoffModel.findOne({ chatwootConversationId: p.conversationId, createdAt: { $gt: since } }, { _id: 1 }).lean();
    const labels = h ? [] : ["ai-handled"];
    if (tools.some((t) => t === "create_order_draft" || t === "confirm_order")) labels.push("order");
    if (labels.length) await chatwoot.addLabels(p.conversationId, labels);
  }

  const latencyMs = p.startedAt ? Date.now() - p.startedAt : ix ? Date.now() - new Date(ix.at).getTime() : null;
  await updateInteraction(p.messageId, {
    replyText: text,
    toolsUsed: tools,
    intent,
    status: "replied",
    latencyMs,
    handoff: intent === "handoff" || ix?.handoff === true,
    error: guard ? `guard:${guard}` : null,
  });
  return { ok: true, sent, dryRun, text, toolsUsed: tools, intent, guard };
}

/** Error branch of the agent workflow: apologise, hand off, record a workflow error. */
export async function handleAgentFailure(p: { conversationId: number; messageId: string; error?: string; dryRun?: boolean }) {
  const ix = await AiInteractionModel.findOne({ chatwootMessageId: p.messageId }).lean<AiInteraction>();
  const dryRun = config.dryRun || p.dryRun === true || ix?.dryRun === true;
  const text = addressReply(templates.errorFallback(), ix);
  if (ix?.dealerId) {
    await performHandoff(ix.dealerId, {
      conversationId: p.conversationId,
      farmerId: ix.farmerId,
      reason: "low_confidence",
      summary: `Agent error: ${(p.error ?? "unknown").slice(0, 300)}. Farmer wrote: "${(ix.inputText ?? "").slice(0, 300)}"`,
      messageId: p.messageId,
      dryRun,
    });
  }
  if (!dryRun && config.chatwoot.configured) await chatwoot.sendMessage(p.conversationId, text);
  await updateInteraction(p.messageId, { status: "error", error: (p.error ?? "agent error").slice(0, 1000), replyText: text, handoff: true, handoffReason: "low_confidence" });
  await recordRun({ name: "maaldost-agent", trigger: "webhook", status: "error", error: p.error ?? "agent error", input: { conversationId: p.conversationId, messageId: p.messageId } });
  return { ok: true, text };
}

export async function recentInteractions(dealerId: string, limit = 50) {
  return AiInteractionModel.find({ dealerId }).sort({ at: -1 }).limit(limit).lean<AiInteraction[]>();
}
