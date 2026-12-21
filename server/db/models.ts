/**
 * MongoDB data model (Mongoose). One collection per former Postgres table, same field names.
 *
 * Ids are UUID strings (not ObjectIds) so every id the n8n workflows, Chatwoot notes and tracking links
 * already carry keeps working, and the API's z.string().uuid() validators stay valid.
 * The `leanId` plugin adds `id` (= _id) to lean query results so service code reads `doc.id` everywhere.
 */
import { randomUUID } from "node:crypto";
import mongoose, { Schema, type Model } from "mongoose";
import type {
  AnimalType,
  BusinessHours,
  DealerSettings,
  HandoffReason,
  KnowledgeKind,
  Language,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ProductCategory,
  Purpose,
  Role,
  SearchFilters,
  Species,
  Stage,
} from "@shared/types";

// ------------------------------------------------------------------ helpers
const uuid = { type: String, default: () => randomUUID() };
const str = { type: String, default: null };
const num = { type: Number, default: null };
const date = { type: Date, default: null };
const ref = (required = false) => ({ type: String, default: null, ...(required ? { required: true } : {}) });

function addId(doc: unknown) {
  if (!doc || typeof doc !== "object") return;
  const d = doc as Record<string, unknown>;
  if ("_id" in d && !("id" in d)) d.id = d._id;
  if (Array.isArray(d.items)) d.items.forEach(addId); // embedded order lines
}

/** lean() results get `id`; toJSON() drops _id/__v and exposes `id`. */
function leanId(schema: Schema) {
  schema.post(["find", "findOne", "findOneAndUpdate", "findOneAndDelete"], function (res: unknown) {
    if (!res) return;
    if (Array.isArray(res)) res.forEach(addId);
    else addId(res);
  });
  schema.set("toJSON", {
    virtuals: true,
    versionKey: false,
    transform: (_doc, ret: Record<string, unknown>) => {
      delete ret._id;
      return ret;
    },
  });
  schema.set("toObject", { virtuals: true });
}
mongoose.plugin(leanId);

const opts = { timestamps: true, versionKey: false } as const;

/** Fields every document has. */
export interface Base {
  _id: string;
  id: string;
  createdAt: Date;
  updatedAt: Date;
}
interface Embedded {
  embedding: number[] | null;
  embeddingModel: string | null;
}
const embeddingFields = { embedding: { type: [Number], default: undefined }, embeddingModel: str };

/** Untyped schema builder: the document interfaces above are the source of truth for types, and letting
 * Mongoose infer types from every schema literal makes the TypeScript compiler run out of memory. */
function schema(def: Record<string, unknown>, options: Record<string, unknown> = {}): Schema {
  return new Schema(def as never, options as never);
}

/** (Cast through unknown: comparing Model<any> with a generic Model<T> sends tsc into a multi-GB type check.) */
function model<T>(name: string, schema: Schema): Model<T> {
  return (mongoose.models[name] ?? mongoose.model(name, schema)) as unknown as Model<T>;
}

// ------------------------------------------------------------------ tenants & users
export interface Dealer extends Base {
  name: string;
  slug: string;
  city: string;
  phone: string | null;
  whatsappNumber: string | null;
  wahaSession: string;
  chatwootAccountId: number | null;
  chatwootInboxId: number | null;
  businessHours: BusinessHours[];
  vetName: string | null;
  vetPhone: string | null;
  defaultLanguage: Language;
  settings: DealerSettings;
}
export const DealerModel = model<Dealer>(
  "Dealer",
  schema(
    {
      _id: uuid,
      name: { type: String, required: true },
      slug: { type: String, required: true, unique: true },
      city: { type: String, required: true },
      phone: str,
      whatsappNumber: str,
      wahaSession: { type: String, default: "default" },
      chatwootAccountId: num,
      chatwootInboxId: { type: Number, default: null, index: true },
      businessHours: { type: [{ _id: false, day: Number, open: String, close: String }], default: [] },
      vetName: str,
      vetPhone: str,
      defaultLanguage: { type: String, default: "roman_ur" },
      settings: { type: Schema.Types.Mixed, default: () => ({ outboundDailyLimit: 30, humanReplyTimeoutMin: 15 }) },
    },
    { ...opts, collection: "dealers", minimize: false },
  ),
);

export interface User extends Base {
  dealerId: string;
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  phone: string | null;
  chatwootAgentId: number | null;
}
export const UserModel = model<User>(
  "User",
  schema(
    {
      _id: uuid,
      dealerId: { type: String, required: true, index: true },
      name: { type: String, required: true },
      email: { type: String, required: true, unique: true, lowercase: true },
      passwordHash: { type: String, required: true },
      role: { type: String, default: "staff" },
      phone: str,
      chatwootAgentId: num,
    },
    { ...opts, collection: "users" },
  ),
);

// ------------------------------------------------------------------ catalog
export interface Product extends Base, Embedded {
  dealerId: string;
  name: string;
  nameUr: string | null;
  brand: string | null;
  category: ProductCategory;
  animalTypes: AnimalType[];
  purpose: Purpose[];
  proteinPct: number | null;
  fatPct: number | null;
  fiberPct: number | null;
  bagKg: number;
  pricePerBag: number;
  priceUpdatedAt: Date;
  stockBags: number;
  active: boolean;
  description: string;
  descriptionUr: string | null;
  imageUrl: string | null;
  isSample: boolean;
}
export const ProductModel = model<Product>(
  "Product",
  schema(
    {
      _id: uuid,
      dealerId: { type: String, required: true, index: true },
      name: { type: String, required: true },
      nameUr: str,
      brand: str,
      category: { type: String, default: "other" },
      animalTypes: { type: [String], default: [] },
      purpose: { type: [String], default: [] },
      proteinPct: num,
      fatPct: num,
      fiberPct: num,
      bagKg: { type: Number, default: 40 },
      pricePerBag: { type: Number, required: true },
      priceUpdatedAt: { type: Date, default: () => new Date() },
      stockBags: { type: Number, default: 0 },
      active: { type: Boolean, default: true },
      description: { type: String, default: "" },
      descriptionUr: str,
      imageUrl: str,
      isSample: { type: Boolean, default: false },
      ...embeddingFields,
    },
    { ...opts, collection: "products" },
  ),
);

export interface PriceHistory extends Base {
  dealerId: string;
  productId: string;
  oldPrice: number | null;
  price: number;
  changedBy: string | null;
  changedAt: Date;
}
export const PriceHistoryModel = model<PriceHistory>(
  "PriceHistory",
  schema(
    {
      _id: uuid,
      dealerId: { type: String, required: true },
      productId: { type: String, required: true, index: true },
      oldPrice: num,
      price: { type: Number, required: true },
      changedBy: str,
      changedAt: { type: Date, default: () => new Date() },
    },
    { ...opts, collection: "price_history" },
  ),
);

// ------------------------------------------------------------------ knowledge
export interface KnowledgeDoc extends Base {
  dealerId: string;
  title: string;
  kind: KnowledgeKind;
  fileUrl: string | null;
  mimeType: string | null;
  rawText: string | null;
  status: "processing" | "ready" | "failed";
  error: string | null;
  chunkCount: number;
  isSample: boolean;
}
export const KnowledgeDocModel = model<KnowledgeDoc>(
  "KnowledgeDoc",
  schema(
    {
      _id: uuid,
      dealerId: { type: String, required: true, index: true },
      title: { type: String, required: true },
      kind: { type: String, required: true },
      fileUrl: str,
      mimeType: str,
      rawText: str,
      status: { type: String, default: "processing" },
      error: str,
      chunkCount: { type: Number, default: 0 },
      isSample: { type: Boolean, default: false },
    },
    { ...opts, collection: "knowledge_docs" },
  ),
);

export interface KnowledgeChunk extends Base, Embedded {
  docId: string;
  dealerId: string;
  position: number;
  text: string;
  lang: string;
  sourceLabel: string;
}
export const KnowledgeChunkModel = model<KnowledgeChunk>(
  "KnowledgeChunk",
  schema(
    {
      _id: uuid,
      docId: { type: String, required: true, index: true },
      dealerId: { type: String, required: true, index: true },
      position: { type: Number, default: 0 },
      text: { type: String, required: true },
      lang: { type: String, default: "en" },
      sourceLabel: { type: String, required: true },
      ...embeddingFields,
    },
    { ...opts, collection: "knowledge_chunks" },
  ),
);

export interface Faq extends Base, Embedded {
  dealerId: string;
  question: string;
  answer: string;
  answerUr: string | null;
  isSample: boolean;
}
export const FaqModel = model<Faq>(
  "Faq",
  schema(
    {
      _id: uuid,
      dealerId: { type: String, required: true, index: true },
      question: { type: String, required: true },
      answer: { type: String, required: true },
      answerUr: str,
      isSample: { type: Boolean, default: false },
      ...embeddingFields,
    },
    { ...opts, collection: "faqs" },
  ),
);

/** Global glossary (dealerId null) plus optional dealer-added terms. */
export interface Glossary extends Base {
  dealerId: string | null;
  term: string;
  variants: string[];
  meaningEn: string;
  category: string;
  filter: SearchFilters | null;
}
export const GlossaryModel = model<Glossary>(
  "Glossary",
  schema(
    {
      _id: uuid,
      dealerId: { type: String, default: null, index: true },
      term: { type: String, required: true },
      variants: { type: [String], default: [] },
      meaningEn: { type: String, required: true },
      category: { type: String, default: "general" },
      filter: { type: Schema.Types.Mixed, default: null },
    },
    { ...opts, collection: "glossary" },
  ),
);

export interface RationRule extends Base {
  dealerId: string;
  species: Species;
  stage: Stage;
  baseKgPerDay: number;
  kgPerLitreMilk: number;
  maxKgPerDay: number;
  recommendedProductId: string | null;
  notes: string;
  isSample: boolean;
}
const rationRuleSchema = schema(
  {
    _id: uuid,
    dealerId: { type: String, required: true },
    species: { type: String, required: true },
    stage: { type: String, required: true },
    baseKgPerDay: { type: Number, required: true },
    kgPerLitreMilk: { type: Number, default: 0 },
    maxKgPerDay: { type: Number, required: true },
    recommendedProductId: ref(),
    notes: { type: String, default: "" },
    isSample: { type: Boolean, default: false },
  },
  { ...opts, collection: "ration_rules" },
);
rationRuleSchema.index({ dealerId: 1, species: 1, stage: 1 }, { unique: true });
export const RationRuleModel = model<RationRule>("RationRule", rationRuleSchema);

// ------------------------------------------------------------------ farmers
export interface Area extends Base {
  dealerId: string;
  name: string;
  nameUr: string | null;
  deliveryFee: number;
  deliveryDays: string[];
  riderUserId: string | null;
}
export const AreaModel = model<Area>(
  "Area",
  schema(
    {
      _id: uuid,
      dealerId: { type: String, required: true, index: true },
      name: { type: String, required: true },
      nameUr: str,
      deliveryFee: { type: Number, default: 0 },
      deliveryDays: { type: [String], default: [] },
      riderUserId: ref(),
    },
    { ...opts, collection: "areas" },
  ),
);

export interface Farmer extends Base {
  dealerId: string;
  phone: string;
  whatsappChatId: string | null;
  name: string | null;
  village: string | null;
  areaId: string | null;
  language: Language;
  chatwootContactId: number | null;
  lastConversationId: number | null;
  optInReminders: boolean;
  optInPriceUpdates: boolean;
  optedOutAt: Date | null;
  creditLimit: number;
  notes: string | null;
  lastMessageAt: Date | null;
  isSample: boolean;
}
const farmerSchema = schema(
  {
    _id: uuid,
    dealerId: { type: String, required: true },
    phone: { type: String, required: true },
    whatsappChatId: str,
    name: str,
    village: str,
    areaId: ref(),
    language: { type: String, default: "roman_ur" },
    chatwootContactId: num,
    lastConversationId: num,
    optInReminders: { type: Boolean, default: false },
    optInPriceUpdates: { type: Boolean, default: false },
    optedOutAt: date,
    creditLimit: { type: Number, default: 0 },
    notes: str,
    lastMessageAt: date,
    isSample: { type: Boolean, default: false },
  },
  { ...opts, collection: "farmers" },
);
farmerSchema.index({ dealerId: 1, phone: 1 }, { unique: true });
export const FarmerModel = model<Farmer>("Farmer", farmerSchema);

export interface Herd extends Base {
  farmerId: string;
  species: Species;
  stage: Stage;
  count: number;
  avgMilkLitres: number | null;
}
export const HerdModel = model<Herd>(
  "Herd",
  schema(
    {
      _id: uuid,
      farmerId: { type: String, required: true, index: true },
      species: { type: String, required: true },
      stage: { type: String, required: true },
      count: { type: Number, required: true },
      avgMilkLitres: num,
    },
    { ...opts, collection: "herds" },
  ),
);

// ------------------------------------------------------------------ orders & money
/** Atomic sequences (replaces Postgres sequences). */
export interface Counter {
  _id: string;
  seq: number;
}
export const CounterModel = model<Counter>("Counter", schema({ _id: String, seq: { type: Number, default: 0 } }, { collection: "counters", versionKey: false }));

export interface OrderItem {
  id: string;
  productId: string;
  productName: string;
  bagKg: number;
  qtyBags: number;
  unitPrice: number;
  lineTotal: number;
}
/** Order lines are embedded in the order document (they are always read and written with it). */
const orderItemSchema = schema(
  {
    _id: uuid,
    productId: { type: String, required: true },
    productName: { type: String, required: true },
    bagKg: { type: Number, required: true },
    qtyBags: { type: Number, required: true },
    unitPrice: { type: Number, required: true },
    lineTotal: { type: Number, required: true },
  },
  { versionKey: false },
);

export interface Order extends Base {
  dealerId: string;
  farmerId: string;
  code: string;
  status: OrderStatus;
  source: OrderSource;
  areaId: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  deliveryDate: string | null; // YYYY-MM-DD
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  subtotal: number;
  deliveryFee: number;
  total: number;
  items: OrderItem[];
  chatwootConversationId: number | null;
  summaryShownAt: Date | null;
  confirmedAt: Date | null;
  dispatchedAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
  riderUserId: string | null;
  publicToken: string;
  notes: string | null;
  isSample: boolean;
}
const orderSchema = schema(
  {
    _id: uuid,
    dealerId: { type: String, required: true },
    farmerId: { type: String, required: true, index: true },
    code: { type: String, required: true, unique: true },
    status: { type: String, default: "draft" },
    source: { type: String, default: "dashboard" },
    areaId: ref(),
    address: str,
    lat: num,
    lng: num,
    deliveryDate: str,
    paymentMethod: { type: String, default: "cash" },
    paymentStatus: { type: String, default: "unpaid" },
    subtotal: { type: Number, default: 0 },
    deliveryFee: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    items: { type: [orderItemSchema], default: [] },
    chatwootConversationId: num,
    summaryShownAt: date,
    confirmedAt: date,
    dispatchedAt: date,
    deliveredAt: date,
    cancelledAt: date,
    riderUserId: ref(),
    publicToken: { type: String, required: true, unique: true },
    notes: str,
    isSample: { type: Boolean, default: false },
  },
  { ...opts, collection: "orders" },
);
orderSchema.index({ dealerId: 1, status: 1 });
export const OrderModel = model<Order>("Order", orderSchema);

export interface Payment extends Base {
  dealerId: string;
  farmerId: string;
  orderId: string | null;
  amount: number;
  method: PaymentMethod;
  txnId: string | null;
  paidAt: Date | null;
  proofUrl: string | null;
  extracted: Record<string, unknown> | null;
  status: "claimed" | "verified" | "rejected";
  verifiedBy: string | null;
  verifiedAt: Date | null;
  rejectReason: string | null;
  chatwootConversationId: number | null;
}
const paymentSchema = schema(
  {
    _id: uuid,
    dealerId: { type: String, required: true },
    farmerId: { type: String, required: true, index: true },
    orderId: { type: String, default: null, index: true },
    amount: { type: Number, required: true },
    method: { type: String, required: true },
    txnId: str,
    paidAt: date,
    proofUrl: str,
    extracted: { type: Schema.Types.Mixed, default: null },
    status: { type: String, default: "claimed" },
    verifiedBy: ref(),
    verifiedAt: date,
    rejectReason: str,
    chatwootConversationId: num,
  },
  { ...opts, collection: "payments" },
);
paymentSchema.index({ dealerId: 1, status: 1 });
export const PaymentModel = model<Payment>("Payment", paymentSchema);

export interface LedgerEntry extends Base {
  dealerId: string;
  farmerId: string;
  /** debit = farmer owes more (credit sale); credit = farmer paid */
  type: "debit" | "credit";
  amount: number;
  orderId: string | null;
  paymentId: string | null;
  note: string;
  at: Date;
  createdBy: string | null;
}
const ledgerSchema = schema(
  {
    _id: uuid,
    dealerId: { type: String, required: true },
    farmerId: { type: String, required: true },
    type: { type: String, required: true },
    amount: { type: Number, required: true },
    orderId: ref(),
    paymentId: ref(),
    note: { type: String, default: "" },
    at: { type: Date, default: () => new Date() },
    createdBy: str,
  },
  { ...opts, collection: "ledger_entries" },
);
ledgerSchema.index({ dealerId: 1, farmerId: 1 });
export const LedgerEntryModel = model<LedgerEntry>("LedgerEntry", ledgerSchema);

// ------------------------------------------------------------------ outbound
export interface Reminder extends Base {
  dealerId: string;
  farmerId: string;
  type: "reorder" | "credit" | "price_update";
  dueAt: Date;
  sentAt: Date | null;
  status: "queued" | "sent" | "skipped" | "failed";
  text: string;
  meta: Record<string, unknown> | null;
}
const reminderSchema = schema(
  {
    _id: uuid,
    dealerId: { type: String, required: true, index: true },
    farmerId: { type: String, required: true },
    type: { type: String, required: true },
    dueAt: { type: Date, default: () => new Date() },
    sentAt: date,
    status: { type: String, default: "queued" },
    text: { type: String, required: true },
    meta: { type: Schema.Types.Mixed, default: null },
  },
  { ...opts, collection: "reminders" },
);
reminderSchema.index({ farmerId: 1, type: 1 });
export const ReminderModel = model<Reminder>("Reminder", reminderSchema);

export interface Broadcast extends Base {
  dealerId: string;
  text: string;
  productIds: string[];
  audience: "opted_in_price_updates";
  status: "draft" | "sending" | "done" | "stopped";
  sentCount: number;
  skippedCount: number;
  createdBy: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
}
export const BroadcastModel = model<Broadcast>(
  "Broadcast",
  schema(
    {
      _id: uuid,
      dealerId: { type: String, required: true, index: true },
      text: { type: String, required: true },
      productIds: { type: [String], default: [] },
      audience: { type: String, default: "opted_in_price_updates" },
      status: { type: String, default: "draft" },
      sentCount: { type: Number, default: 0 },
      skippedCount: { type: Number, default: 0 },
      createdBy: str,
      startedAt: date,
      finishedAt: date,
    },
    { ...opts, collection: "broadcasts" },
  ),
);

export interface BroadcastRecipient extends Base {
  broadcastId: string;
  farmerId: string;
  status: "queued" | "leased" | "sent" | "skipped" | "failed";
  sentAt: Date | null;
  error: string | null;
}
const broadcastRecipientSchema = schema(
  {
    _id: uuid,
    broadcastId: { type: String, required: true },
    farmerId: { type: String, required: true },
    status: { type: String, default: "queued" },
    sentAt: date,
    error: str,
  },
  { ...opts, collection: "broadcast_recipients" },
);
broadcastRecipientSchema.index({ broadcastId: 1, farmerId: 1 }, { unique: true });
export const BroadcastRecipientModel = model<BroadcastRecipient>("BroadcastRecipient", broadcastRecipientSchema);

/** One row per outbound (bot-initiated) message. */
export interface OutboundLog extends Base {
  dealerId: string;
  farmerId: string;
  kind: string;
  refId: string | null;
  sentAt: Date;
}
const outboundLogSchema = schema(
  {
    _id: uuid,
    dealerId: { type: String, required: true },
    farmerId: { type: String, required: true },
    kind: { type: String, required: true },
    refId: str,
    sentAt: { type: Date, default: () => new Date() },
  },
  { ...opts, collection: "outbound_log" },
);
outboundLogSchema.index({ dealerId: 1, sentAt: 1 });
export const OutboundLogModel = model<OutboundLog>("OutboundLog", outboundLogSchema);

/** Per dealer per local day: the atomic counter that enforces the daily outbound cap. */
export interface OutboundDay {
  _id: string; // `${dealerId}:${YYYY-MM-DD}`
  count: number;
}
export const OutboundDayModel = model<OutboundDay>("OutboundDay", schema({ _id: String, count: { type: Number, default: 0 } }, { collection: "outbound_days", versionKey: false }));

// ------------------------------------------------------------------ AI + ops logs
export interface AiInteraction extends Base {
  dealerId: string;
  farmerId: string | null;
  chatwootConversationId: number | null;
  chatwootMessageId: string;
  inputType: "text" | "voice" | "image";
  inputText: string | null;
  transcript: string | null;
  intent: string | null;
  toolsUsed: string[];
  replyText: string | null;
  handoff: boolean;
  handoffReason: HandoffReason | null;
  latencyMs: number | null;
  status: "received" | "replied" | "skipped" | "error";
  error: string | null;
  dryRun: boolean;
  isGroup: boolean;
  senderName: string | null;
  at: Date;
}
const aiSchema = schema(
  {
    _id: uuid,
    dealerId: { type: String, required: true },
    farmerId: { type: String, default: null, index: true },
    chatwootConversationId: num,
    chatwootMessageId: { type: String, required: true, unique: true },
    inputType: { type: String, default: "text" },
    inputText: str,
    transcript: str,
    intent: str,
    toolsUsed: { type: [String], default: [] },
    replyText: str,
    handoff: { type: Boolean, default: false },
    handoffReason: str,
    latencyMs: num,
    status: { type: String, default: "received" },
    error: str,
    dryRun: { type: Boolean, default: false },
    isGroup: { type: Boolean, default: false },
    senderName: str,
    at: { type: Date, default: () => new Date() },
  },
  { ...opts, collection: "ai_interactions" },
);
aiSchema.index({ dealerId: 1, at: -1 });
export const AiInteractionModel = model<AiInteraction>("AiInteraction", aiSchema);

export interface Handoff extends Base {
  dealerId: string;
  farmerId: string | null;
  chatwootConversationId: number;
  reason: HandoffReason;
  summary: string;
  status: "open" | "replied" | "resolved";
  firstHumanReplyAt: Date | null;
  staffPingedAt: Date | null;
  afterHoursNoticeAt: Date | null;
  resolvedAt: Date | null;
  dryRun: boolean;
}
const handoffSchema = schema(
  {
    _id: uuid,
    dealerId: { type: String, required: true },
    farmerId: ref(),
    chatwootConversationId: { type: Number, required: true, index: true },
    reason: { type: String, required: true },
    summary: { type: String, default: "" },
    status: { type: String, default: "open" },
    firstHumanReplyAt: date,
    staffPingedAt: date,
    afterHoursNoticeAt: date,
    resolvedAt: date,
    dryRun: { type: Boolean, default: false },
  },
  { ...opts, collection: "handoffs" },
);
handoffSchema.index({ dealerId: 1, status: 1 });
export const HandoffModel = model<Handoff>("Handoff", handoffSchema);

export interface WorkflowRun extends Base {
  dealerId: string | null;
  name: string;
  trigger: "schedule" | "webhook" | "manual";
  status: "running" | "ok" | "error";
  input: unknown;
  output: unknown;
  error: string | null;
  executionId: string | null;
  startedAt: Date;
  finishedAt: Date | null;
}
export const WorkflowRunModel = model<WorkflowRun>(
  "WorkflowRun",
  schema(
    {
      _id: uuid,
      dealerId: ref(),
      name: { type: String, required: true },
      trigger: { type: String, default: "manual" },
      status: { type: String, default: "running" },
      input: { type: Schema.Types.Mixed, default: null },
      output: { type: Schema.Types.Mixed, default: null },
      error: str,
      executionId: str,
      startedAt: { type: Date, default: () => new Date(), index: true },
      finishedAt: date,
    },
    { ...opts, collection: "workflow_runs" },
  ),
);

export interface SearchLog extends Base {
  dealerId: string;
  query: string;
  source: "agent" | "tester" | "api";
  resultCount: number;
  topType: string | null;
  topTitle: string | null;
  at: Date;
}
const searchLogSchema = schema(
  {
    _id: uuid,
    dealerId: { type: String, required: true },
    query: { type: String, required: true },
    source: { type: String, default: "api" },
    resultCount: { type: Number, default: 0 },
    topType: str,
    topTitle: str,
    at: { type: Date, default: () => new Date() },
  },
  { ...opts, collection: "search_logs" },
);
searchLogSchema.index({ dealerId: 1, at: -1 });
export const SearchLogModel = model<SearchLog>("SearchLog", searchLogSchema);

/** Plain object with `id` (for create() results and hydrated docs). */
export function plain<T>(doc: { toObject: () => unknown } | null | undefined): T | null {
  if (!doc) return null;
  const o = doc.toObject() as Record<string, unknown>;
  o.id = o._id;
  return o as T;
}

/** Strip the embedding vector before sending a document to a client. */
export function noEmbedding<T extends { embedding?: unknown }>(doc: T): Omit<T, "embedding"> {
  const { embedding: _e, ...rest } = doc;
  return rest;
}
