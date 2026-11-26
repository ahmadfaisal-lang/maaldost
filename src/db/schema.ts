import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

/** Fixed by the migration. Changing it needs a new migration and a full re-embed. */
export const EMBEDDING_DIMENSIONS = 1536;

const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

const id = () => uuid("id").primaryKey().defaultRandom();
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const timestamps = {
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};
const embeddingCols = {
  embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
  embeddingModel: text("embedding_model"),
};

// ---------- shared value types
export type Language = "roman_ur" | "ur" | "pa" | "en";
export type Role = "owner" | "staff" | "rider";
export type ProductCategory =
  | "wanda"
  | "khal"
  | "binola"
  | "chokar"
  | "mineral_mix"
  | "silage"
  | "fodder"
  | "other";
export type AnimalType = "buffalo" | "cow" | "goat" | "sheep" | "calf";
export type Purpose = "milk" | "fattening" | "growth" | "maintenance";
export type Species = "buffalo" | "cow" | "goat" | "sheep";
export type Stage = "milking" | "dry" | "heifer" | "calf" | "fattening";
export type OrderStatus = "draft" | "confirmed" | "dispatched" | "delivered" | "cancelled";
export type OrderSource = "whatsapp_ai" | "whatsapp_staff" | "dashboard";
export type PaymentMethod = "cash" | "jazzcash" | "easypaisa" | "bank" | "credit";
export type PaymentStatus = "unpaid" | "claimed" | "partial" | "paid";
export type HandoffReason =
  | "asked_for_human"
  | "animal_health"
  | "complaint"
  | "out_of_scope"
  | "low_confidence"
  | "payment_issue";

export interface SearchFilters {
  animal?: AnimalType;
  purpose?: Purpose;
  category?: ProductCategory;
}

export interface BusinessHours {
  day: number; // 0 = Sunday … 6 = Saturday
  open: string; // "08:00"
  close: string; // "20:00"
}
export interface DealerSettings {
  outboundDailyLimit: number;
  humanReplyTimeoutMin: number;
  deliveryNote?: string;
  creditReminderMinDays?: number;
}

// ---------- tenants & users
export const dealers = pgTable("dealers", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  city: text("city").notNull(),
  phone: text("phone"),
  whatsappNumber: text("whatsapp_number"),
  wahaSession: text("waha_session").notNull().default("default"),
  chatwootAccountId: integer("chatwoot_account_id"),
  chatwootInboxId: integer("chatwoot_inbox_id"),
  businessHours: jsonb("business_hours").$type<BusinessHours[]>().notNull().default([]),
  vetName: text("vet_name"),
  vetPhone: text("vet_phone"),
  defaultLanguage: text("default_language").$type<Language>().notNull().default("roman_ur"),
  settings: jsonb("settings")
    .$type<DealerSettings>()
    .notNull()
    .default({ outboundDailyLimit: 30, humanReplyTimeoutMin: 15 }),
  ...timestamps,
});

export const users = pgTable(
  "users",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role").$type<Role>().notNull().default("staff"),
    phone: text("phone"),
    chatwootAgentId: integer("chatwoot_agent_id"),
    ...timestamps,
  },
  (t) => [uniqueIndex("users_email_uq").on(t.email)],
);

// ---------- catalog
export const products = pgTable(
  "products",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    nameUr: text("name_ur"),
    brand: text("brand"),
    category: text("category").$type<ProductCategory>().notNull().default("other"),
    animalTypes: text("animal_types").array().$type<AnimalType[]>().notNull().default(sql`'{}'::text[]`),
    purpose: text("purpose").array().$type<Purpose[]>().notNull().default(sql`'{}'::text[]`),
    proteinPct: doublePrecision("protein_pct"),
    fatPct: doublePrecision("fat_pct"),
    fiberPct: doublePrecision("fiber_pct"),
    bagKg: doublePrecision("bag_kg").notNull().default(40),
    pricePerBag: integer("price_per_bag").notNull(),
    priceUpdatedAt: ts("price_updated_at").notNull().defaultNow(),
    stockBags: integer("stock_bags").notNull().default(0),
    active: boolean("active").notNull().default(true),
    description: text("description").notNull().default(""),
    descriptionUr: text("description_ur"),
    imageUrl: text("image_url"),
    isSample: boolean("is_sample").notNull().default(false),
    ...embeddingCols,
    ...timestamps,
  },
  (t) => [
    index("products_dealer_idx").on(t.dealerId),
    index("products_embedding_hnsw").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("products_name_trgm").using("gin", sql`${t.name} gin_trgm_ops`),
    index("products_name_ur_trgm").using("gin", sql`${t.nameUr} gin_trgm_ops`),
  ],
);

export const priceHistory = pgTable(
  "price_history",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    oldPrice: integer("old_price"),
    price: integer("price").notNull(),
    changedBy: text("changed_by"),
    changedAt: ts("changed_at").notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [index("price_history_product_idx").on(t.productId)],
);

// ---------- knowledge
export const knowledgeDocs = pgTable("knowledge_docs", {
  id: id(),
  dealerId: uuid("dealer_id")
    .notNull()
    .references(() => dealers.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  kind: text("kind").$type<"feeding_guide" | "faq" | "policy" | "product_sheet">().notNull(),
  fileUrl: text("file_url"),
  mimeType: text("mime_type"),
  rawText: text("raw_text"),
  status: text("status").$type<"processing" | "ready" | "failed">().notNull().default("processing"),
  error: text("error"),
  chunkCount: integer("chunk_count").notNull().default(0),
  isSample: boolean("is_sample").notNull().default(false),
  ...timestamps,
});

export const knowledgeChunks = pgTable(
  "knowledge_chunks",
  {
    id: id(),
    docId: uuid("doc_id")
      .notNull()
      .references(() => knowledgeDocs.id, { onDelete: "cascade" }),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    text: text("text").notNull(),
    lang: text("lang").notNull().default("en"),
    sourceLabel: text("source_label").notNull(),
    ...embeddingCols,
    tsv: tsvector("tsv").generatedAlwaysAs(sql`to_tsvector('simple', coalesce(source_label, '') || ' ' || text)`),
    ...timestamps,
  },
  (t) => [
    index("chunks_dealer_idx").on(t.dealerId),
    index("chunks_embedding_hnsw").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("chunks_tsv_gin").using("gin", t.tsv),
  ],
);

export const faqs = pgTable(
  "faqs",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    answerUr: text("answer_ur"),
    isSample: boolean("is_sample").notNull().default(false),
    ...embeddingCols,
    ...timestamps,
  },
  (t) => [
    index("faqs_dealer_idx").on(t.dealerId),
    index("faqs_embedding_hnsw").using("hnsw", t.embedding.op("vector_cosine_ops")),
  ],
);

/** Global glossary (dealerId null) plus optional dealer-added terms. */
export const glossary = pgTable(
  "glossary",
  {
    id: id(),
    dealerId: uuid("dealer_id").references(() => dealers.id, { onDelete: "cascade" }),
    term: text("term").notNull(),
    variants: text("variants").array().notNull().default(sql`'{}'::text[]`),
    meaningEn: text("meaning_en").notNull(),
    category: text("category").notNull().default("general"),
    filter: jsonb("filter").$type<SearchFilters>(),
    ...timestamps,
  },
  (t) => [index("glossary_dealer_idx").on(t.dealerId)],
);

export const rationRules = pgTable(
  "ration_rules",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    species: text("species").$type<Species>().notNull(),
    stage: text("stage").$type<Stage>().notNull(),
    baseKgPerDay: doublePrecision("base_kg_per_day").notNull(),
    kgPerLitreMilk: doublePrecision("kg_per_litre_milk").notNull().default(0),
    maxKgPerDay: doublePrecision("max_kg_per_day").notNull(),
    recommendedProductId: uuid("recommended_product_id").references(() => products.id, {
      onDelete: "set null",
    }),
    notes: text("notes").notNull().default(""),
    isSample: boolean("is_sample").notNull().default(false),
    ...timestamps,
  },
  (t) => [uniqueIndex("ration_rules_uq").on(t.dealerId, t.species, t.stage)],
);

// ---------- farmers
export const areas = pgTable("areas", {
  id: id(),
  dealerId: uuid("dealer_id")
    .notNull()
    .references(() => dealers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  nameUr: text("name_ur"),
  deliveryFee: integer("delivery_fee").notNull().default(0),
  deliveryDays: text("delivery_days").array().notNull().default(sql`'{}'::text[]`),
  riderUserId: uuid("rider_user_id").references(() => users.id, { onDelete: "set null" }),
  ...timestamps,
});

export const farmers = pgTable(
  "farmers",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    phone: text("phone").notNull(),
    whatsappChatId: text("whatsapp_chat_id"),
    name: text("name"),
    village: text("village"),
    areaId: uuid("area_id").references(() => areas.id, { onDelete: "set null" }),
    language: text("language").$type<Language>().notNull().default("roman_ur"),
    chatwootContactId: integer("chatwoot_contact_id"),
    lastConversationId: integer("last_conversation_id"),
    optInReminders: boolean("opt_in_reminders").notNull().default(false),
    optInPriceUpdates: boolean("opt_in_price_updates").notNull().default(false),
    optedOutAt: ts("opted_out_at"),
    creditLimit: integer("credit_limit").notNull().default(0),
    notes: text("notes"),
    lastMessageAt: ts("last_message_at"),
    isSample: boolean("is_sample").notNull().default(false),
    ...timestamps,
  },
  (t) => [uniqueIndex("farmers_dealer_phone_uq").on(t.dealerId, t.phone)],
);

export const herds = pgTable(
  "herds",
  {
    id: id(),
    farmerId: uuid("farmer_id")
      .notNull()
      .references(() => farmers.id, { onDelete: "cascade" }),
    species: text("species").$type<Species>().notNull(),
    stage: text("stage").$type<Stage>().notNull(),
    count: integer("count").notNull(),
    avgMilkLitres: doublePrecision("avg_milk_litres"),
    ...timestamps,
  },
  (t) => [index("herds_farmer_idx").on(t.farmerId)],
);

// ---------- orders & money
export const orderCodeSeq = pgSequence("order_code_seq", { startWith: 1001 });

export const orders = pgTable(
  "orders",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    farmerId: uuid("farmer_id")
      .notNull()
      .references(() => farmers.id, { onDelete: "cascade" }),
    code: text("code").notNull().unique(),
    status: text("status").$type<OrderStatus>().notNull().default("draft"),
    source: text("source").$type<OrderSource>().notNull().default("dashboard"),
    areaId: uuid("area_id").references(() => areas.id, { onDelete: "set null" }),
    address: text("address"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    deliveryDate: date("delivery_date"),
    paymentMethod: text("payment_method").$type<PaymentMethod>().notNull().default("cash"),
    paymentStatus: text("payment_status").$type<PaymentStatus>().notNull().default("unpaid"),
    subtotal: integer("subtotal").notNull().default(0),
    deliveryFee: integer("delivery_fee").notNull().default(0),
    total: integer("total").notNull().default(0),
    chatwootConversationId: integer("chatwoot_conversation_id"),
    summaryShownAt: ts("summary_shown_at"),
    confirmedAt: ts("confirmed_at"),
    dispatchedAt: ts("dispatched_at"),
    deliveredAt: ts("delivered_at"),
    cancelledAt: ts("cancelled_at"),
    riderUserId: uuid("rider_user_id").references(() => users.id, { onDelete: "set null" }),
    publicToken: text("public_token").notNull().unique(),
    notes: text("notes"),
    isSample: boolean("is_sample").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("orders_dealer_status_idx").on(t.dealerId, t.status), index("orders_farmer_idx").on(t.farmerId)],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    productName: text("product_name").notNull(),
    bagKg: doublePrecision("bag_kg").notNull(),
    qtyBags: integer("qty_bags").notNull(),
    unitPrice: integer("unit_price").notNull(),
    lineTotal: integer("line_total").notNull(),
    ...timestamps,
  },
  (t) => [index("order_items_order_idx").on(t.orderId)],
);

export const payments = pgTable(
  "payments",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    farmerId: uuid("farmer_id")
      .notNull()
      .references(() => farmers.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    amount: integer("amount").notNull(),
    method: text("method").$type<PaymentMethod>().notNull(),
    txnId: text("txn_id"),
    paidAt: ts("paid_at"),
    proofUrl: text("proof_url"),
    extracted: jsonb("extracted").$type<Record<string, unknown>>(),
    status: text("status").$type<"claimed" | "verified" | "rejected">().notNull().default("claimed"),
    verifiedBy: uuid("verified_by").references(() => users.id, { onDelete: "set null" }),
    verifiedAt: ts("verified_at"),
    rejectReason: text("reject_reason"),
    chatwootConversationId: integer("chatwoot_conversation_id"),
    ...timestamps,
  },
  (t) => [index("payments_dealer_status_idx").on(t.dealerId, t.status)],
);

export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    farmerId: uuid("farmer_id")
      .notNull()
      .references(() => farmers.id, { onDelete: "cascade" }),
    /** debit = farmer owes more (credit sale); credit = farmer paid */
    type: text("type").$type<"debit" | "credit">().notNull(),
    amount: integer("amount").notNull(),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    paymentId: uuid("payment_id").references(() => payments.id, { onDelete: "set null" }),
    note: text("note").notNull().default(""),
    at: ts("at").notNull().defaultNow(),
    createdBy: text("created_by"),
    ...timestamps,
  },
  (t) => [index("ledger_farmer_idx").on(t.dealerId, t.farmerId)],
);

// ---------- outbound
export const reminders = pgTable(
  "reminders",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    farmerId: uuid("farmer_id")
      .notNull()
      .references(() => farmers.id, { onDelete: "cascade" }),
    type: text("type").$type<"reorder" | "credit" | "price_update">().notNull(),
    dueAt: ts("due_at").notNull().defaultNow(),
    sentAt: ts("sent_at"),
    status: text("status").$type<"queued" | "sent" | "skipped" | "failed">().notNull().default("queued"),
    text: text("text").notNull(),
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    ...timestamps,
  },
  (t) => [index("reminders_farmer_type_idx").on(t.farmerId, t.type)],
);

export const broadcasts = pgTable("broadcasts", {
  id: id(),
  dealerId: uuid("dealer_id")
    .notNull()
    .references(() => dealers.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  productIds: uuid("product_ids").array().notNull().default(sql`'{}'::uuid[]`),
  audience: text("audience").$type<"opted_in_price_updates">().notNull().default("opted_in_price_updates"),
  status: text("status").$type<"draft" | "sending" | "done" | "stopped">().notNull().default("draft"),
  sentCount: integer("sent_count").notNull().default(0),
  skippedCount: integer("skipped_count").notNull().default(0),
  createdBy: text("created_by"),
  startedAt: ts("started_at"),
  finishedAt: ts("finished_at"),
  ...timestamps,
});

export const broadcastRecipients = pgTable(
  "broadcast_recipients",
  {
    id: id(),
    broadcastId: uuid("broadcast_id")
      .notNull()
      .references(() => broadcasts.id, { onDelete: "cascade" }),
    farmerId: uuid("farmer_id")
      .notNull()
      .references(() => farmers.id, { onDelete: "cascade" }),
    status: text("status").$type<"queued" | "leased" | "sent" | "skipped" | "failed">().notNull().default("queued"),
    sentAt: ts("sent_at"),
    error: text("error"),
    ...timestamps,
  },
  (t) => [uniqueIndex("broadcast_recipient_uq").on(t.broadcastId, t.farmerId)],
);

/** One row per outbound (bot-initiated) message. Enforces the daily cap. */
export const outboundLog = pgTable(
  "outbound_log",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    farmerId: uuid("farmer_id")
      .notNull()
      .references(() => farmers.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    refId: text("ref_id"),
    sentAt: ts("sent_at").notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [index("outbound_dealer_sent_idx").on(t.dealerId, t.sentAt)],
);

// ---------- AI + ops logs
export const aiInteractions = pgTable(
  "ai_interactions",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    farmerId: uuid("farmer_id").references(() => farmers.id, { onDelete: "set null" }),
    chatwootConversationId: integer("chatwoot_conversation_id"),
    chatwootMessageId: text("chatwoot_message_id").notNull(),
    inputType: text("input_type").$type<"text" | "voice" | "image">().notNull().default("text"),
    inputText: text("input_text"),
    transcript: text("transcript"),
    intent: text("intent"),
    toolsUsed: text("tools_used").array().notNull().default(sql`'{}'::text[]`),
    replyText: text("reply_text"),
    handoff: boolean("handoff").notNull().default(false),
    handoffReason: text("handoff_reason").$type<HandoffReason>(),
    latencyMs: integer("latency_ms"),
    status: text("status").$type<"received" | "replied" | "skipped" | "error">().notNull().default("received"),
    error: text("error"),
    dryRun: boolean("dry_run").notNull().default(false),
    at: ts("at").notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("ai_interactions_msg_uq").on(t.chatwootMessageId),
    index("ai_interactions_dealer_at_idx").on(t.dealerId, t.at),
  ],
);

export const handoffs = pgTable(
  "handoffs",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    farmerId: uuid("farmer_id").references(() => farmers.id, { onDelete: "set null" }),
    chatwootConversationId: integer("chatwoot_conversation_id").notNull(),
    reason: text("reason").$type<HandoffReason>().notNull(),
    summary: text("summary").notNull().default(""),
    status: text("status").$type<"open" | "replied" | "resolved">().notNull().default("open"),
    firstHumanReplyAt: ts("first_human_reply_at"),
    staffPingedAt: ts("staff_pinged_at"),
    afterHoursNoticeAt: ts("after_hours_notice_at"),
    resolvedAt: ts("resolved_at"),
    dryRun: boolean("dry_run").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("handoffs_dealer_status_idx").on(t.dealerId, t.status)],
);

export const workflowRuns = pgTable(
  "workflow_runs",
  {
    id: id(),
    dealerId: uuid("dealer_id").references(() => dealers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    trigger: text("trigger").$type<"schedule" | "webhook" | "manual">().notNull().default("manual"),
    status: text("status").$type<"running" | "ok" | "error">().notNull().default("running"),
    input: jsonb("input"),
    output: jsonb("output"),
    error: text("error"),
    executionId: text("execution_id"),
    startedAt: ts("started_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
    ...timestamps,
  },
  (t) => [index("workflow_runs_started_idx").on(t.startedAt)],
);

export const searchLogs = pgTable(
  "search_logs",
  {
    id: id(),
    dealerId: uuid("dealer_id")
      .notNull()
      .references(() => dealers.id, { onDelete: "cascade" }),
    query: text("query").notNull(),
    source: text("source").$type<"agent" | "tester" | "api">().notNull().default("api"),
    resultCount: integer("result_count").notNull().default(0),
    topType: text("top_type"),
    topTitle: text("top_title"),
    at: ts("at").notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [index("search_logs_dealer_at_idx").on(t.dealerId, t.at)],
);

export type Dealer = typeof dealers.$inferSelect;
export type User = typeof users.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Farmer = typeof farmers.$inferSelect;
export type Herd = typeof herds.$inferSelect;
export type Area = typeof areas.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type RationRule = typeof rationRules.$inferSelect;
export type KnowledgeDoc = typeof knowledgeDocs.$inferSelect;
export type Faq = typeof faqs.$inferSelect;
export type Broadcast = typeof broadcasts.$inferSelect;
export type Reminder = typeof reminders.$inferSelect;
export type AiInteraction = typeof aiInteractions.$inferSelect;
export type Handoff = typeof handoffs.$inferSelect;
