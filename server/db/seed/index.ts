/**
 * Idempotent seed (plan Section 10). Everything is marked SAMPLE.
 * Re-running keeps existing data; pass reset=true to wipe the demo dealer and recreate it.
 */
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { computeTotals, orderCode, randomToken } from "@shared/orders";
import { normalizePhone, toWhatsAppChatId } from "@shared/phone";
import {
  AiInteractionModel,
  AreaModel,
  BroadcastModel,
  BroadcastRecipientModel,
  DealerModel,
  FaqModel,
  FarmerModel,
  GlossaryModel,
  HandoffModel,
  HerdModel,
  KnowledgeChunkModel,
  KnowledgeDocModel,
  LedgerEntryModel,
  OrderModel,
  OutboundLogModel,
  PaymentModel,
  PriceHistoryModel,
  ProductModel,
  RationRuleModel,
  ReminderModel,
  SearchLogModel,
  UserModel,
  WorkflowRunModel,
  type Area,
  type Dealer,
  type Farmer,
  type Product,
  type User,
} from "../models";
import { embedTexts } from "../../lib/ai";
import { clearDealerCache } from "../../services/dealers";
import { clearGlossaryCache, productEmbeddingText } from "../../services/embeddings";
import { processDoc } from "../../services/knowledge";
import { nextOrderNumber } from "../../services/orders";
import { AREAS, FAQS, FARMERS, FEEDING_GUIDE, ORDERS, PRODUCTS, RATION_RULES } from "./data";
import { GLOSSARY } from "./glossary";

const DAY = 86_400_000;

function slugify(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

/** Delete a dealer and everything that belongs to it (what ON DELETE CASCADE did in Postgres). */
export async function deleteDealer(dealerId: string) {
  const farmerIds = (await FarmerModel.find({ dealerId }, { _id: 1 }).lean()).map((f) => f._id);
  const broadcastIds = (await BroadcastModel.find({ dealerId }, { _id: 1 }).lean()).map((b) => b._id);
  await Promise.all([
    HerdModel.deleteMany({ farmerId: { $in: farmerIds } }),
    BroadcastRecipientModel.deleteMany({ broadcastId: { $in: broadcastIds } }),
    ...[
      UserModel,
      ProductModel,
      PriceHistoryModel,
      KnowledgeDocModel,
      KnowledgeChunkModel,
      FaqModel,
      GlossaryModel,
      RationRuleModel,
      AreaModel,
      FarmerModel,
      OrderModel,
      PaymentModel,
      LedgerEntryModel,
      ReminderModel,
      BroadcastModel,
      OutboundLogModel,
      AiInteractionModel,
      HandoffModel,
      WorkflowRunModel,
      SearchLogModel,
    ].map((m) => (m as typeof UserModel).deleteMany({ dealerId })),
  ]);
  await DealerModel.deleteOne({ _id: dealerId });
  clearDealerCache();
}

export async function seed(opts: { reset?: boolean; log?: (m: string) => void } = {}) {
  const log = opts.log ?? console.log;
  const name = process.env.SEED_DEALER_NAME || "Demo Wanda Store";
  const city = process.env.SEED_DEALER_CITY || "Sahiwal";
  const password = process.env.SEED_PASSWORD || "demo1234";
  const slug = slugify(name);

  // glossary (global) is always refreshed
  await GlossaryModel.deleteMany({ dealerId: null });
  await GlossaryModel.insertMany(GLOSSARY.map((g) => ({ term: g.term, variants: g.variants, meaningEn: g.meaningEn, category: g.category, filter: g.filter ?? null, dealerId: null })));
  clearGlossaryCache();
  log(`✓ glossary: ${GLOSSARY.length} terms`);

  const existing = await DealerModel.findOne({ slug }).lean<Dealer>();
  if (existing && !opts.reset) {
    log(`• dealer "${name}" already seeded (run with --reset to recreate). Users: owner@demo.local / staff@demo.local`);
    return { dealerId: existing.id, created: false };
  }
  if (existing && opts.reset) {
    await deleteDealer(existing.id);
    log("• removed existing demo dealer");
  }

  const dealer = (
    await DealerModel.create({
      name,
      slug,
      city,
      phone: "+923000000000",
      whatsappNumber: process.env.SEED_DEALER_WHATSAPP ? normalizePhone(process.env.SEED_DEALER_WHATSAPP) : null,
      wahaSession: process.env.WAHA_SESSION || "default",
      chatwootAccountId: Number(process.env.CHATWOOT_ACCOUNT_ID || 1),
      chatwootInboxId: process.env.CHATWOOT_INBOX_ID ? Number(process.env.CHATWOOT_INBOX_ID) : null,
      businessHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: "08:00", close: "20:00" })),
      vetName: "Dr. Placeholder Vet (sample)",
      vetPhone: "+923000000999",
      defaultLanguage: "roman_ur",
      settings: { outboundDailyLimit: Number(process.env.OUTBOUND_DAILY_LIMIT || 30), humanReplyTimeoutMin: 15, deliveryNote: "SAMPLE: delivery on fixed days per area.", creditReminderMinDays: 7 },
    })
  ).toObject() as unknown as Dealer;
  clearDealerCache();
  log(`✓ dealer: ${dealer.name} (${dealer.city})`);

  const hash = await bcrypt.hash(password, 10);
  const demoUsers = [
    { name: "Demo Owner", email: "owner@demo.local", role: "owner", phone: process.env.OWNER_WHATSAPP_NUMBER || null },
    { name: "Demo Staff", email: "staff@demo.local", role: "staff", phone: null },
    { name: "Demo Rider", email: "rider@demo.local", role: "rider", phone: "+923000000555" },
  ];
  for (const u of demoUsers) {
    // emails are unique across dealers: re-point an existing demo login at the new dealer
    await UserModel.updateOne({ email: u.email }, { $set: { ...u, dealerId: dealer.id, passwordHash: hash } }, { upsert: true });
  }
  const owner = await UserModel.findOne({ email: "owner@demo.local" }).lean<User>();
  const rider = await UserModel.findOne({ email: "rider@demo.local" }).lean<User>();
  log(`✓ users: owner@demo.local, staff@demo.local, rider@demo.local (password: ${password})`);

  const areaRows = (await AreaModel.insertMany(AREAS.map((a) => ({ ...a, dealerId: dealer.id, riderUserId: rider?.id ?? null })))).map((d) => d.toObject() as unknown as Area);
  const areaByName = new Map(areaRows.map((a) => [a.name, a]));
  log(`✓ areas: ${areaRows.length}`);

  const g = GLOSSARY;
  const prodVectors = await embedTexts(
    PRODUCTS.map((p) => productEmbeddingText({ ...p, brand: null, proteinPct: p.proteinPct ?? null })),
    "document",
    g,
  );
  const prodRows = (
    await ProductModel.insertMany(
      PRODUCTS.map((p, i) => ({
        dealerId: dealer.id,
        name: p.name,
        nameUr: p.nameUr,
        category: p.category,
        animalTypes: p.animalTypes,
        purpose: p.purpose,
        proteinPct: p.proteinPct ?? null,
        fatPct: p.fatPct ?? null,
        fiberPct: p.fiberPct ?? null,
        bagKg: p.bagKg,
        pricePerBag: p.pricePerBag,
        stockBags: p.stockBags,
        description: p.description,
        descriptionUr: p.descriptionUr,
        isSample: true,
        embedding: prodVectors.vectors[i],
        embeddingModel: prodVectors.model,
      })),
    )
  ).map((d) => d.toObject() as unknown as Product);
  const prodByKey = new Map(PRODUCTS.map((p, i) => [p.key, prodRows[i]]));
  await PriceHistoryModel.insertMany(prodRows.map((p) => ({ dealerId: dealer.id, productId: p.id, price: p.pricePerBag, changedBy: "seed", changedAt: new Date(Date.now() - 40 * DAY) })));
  log(`✓ products: ${prodRows.length} (embeddings: ${prodVectors.model})`);

  await RationRuleModel.insertMany(
    RATION_RULES.map((r) => ({
      dealerId: dealer.id,
      species: r.species,
      stage: r.stage,
      baseKgPerDay: r.baseKgPerDay,
      kgPerLitreMilk: r.kgPerLitreMilk,
      maxKgPerDay: r.maxKgPerDay,
      recommendedProductId: prodByKey.get(r.product)?.id ?? null,
      notes: r.notes,
      isSample: true,
    })),
  );
  log(`✓ ration rules: ${RATION_RULES.length} (SAMPLE)`);

  const faqVectors = await embedTexts(FAQS.map((f) => `${f.question}\n${f.answer}\n${f.answerUr ?? ""}`), "document", g);
  await FaqModel.insertMany(
    FAQS.map((f, i) => ({ dealerId: dealer.id, question: f.question, answer: f.answer, answerUr: f.answerUr ?? null, isSample: true, embedding: faqVectors.vectors[i], embeddingModel: faqVectors.model })),
  );
  log(`✓ FAQs: ${FAQS.length}`);

  const doc = await KnowledgeDocModel.create({ dealerId: dealer.id, title: "Feeding Guide (sample)", kind: "feeding_guide", rawText: FEEDING_GUIDE, mimeType: "text/markdown", isSample: true });
  const { chunks } = await processDoc(dealer.id, doc.id);
  log(`✓ feeding guide: ${chunks} chunks`);

  // farmers + herds
  const demoPhone = normalizePhone(process.env.SEED_DEMO_FARMER_PHONE ?? "");
  const farmerByKey = new Map<string, Farmer>();
  for (const f of FARMERS) {
    const phone = f.key === "aslam" && demoPhone ? demoPhone : f.phone;
    const row = (
      await FarmerModel.create({
        dealerId: dealer.id,
        phone,
        whatsappChatId: toWhatsAppChatId(phone),
        name: f.name,
        village: f.village,
        areaId: areaByName.get(f.area)?.id ?? null,
        creditLimit: f.creditLimit,
        optInReminders: f.optInReminders,
        optInPriceUpdates: f.optInPriceUpdates,
        optedOutAt: f.optedOut ? new Date(Date.now() - 10 * DAY) : null,
        isSample: true,
        lastMessageAt: new Date(Date.now() - Math.floor(Math.random() * 10) * DAY),
      })
    ).toObject() as unknown as Farmer;
    farmerByKey.set(f.key, row);
    if (f.herd.length) await HerdModel.insertMany(f.herd.map((h) => ({ farmerId: row.id, species: h.species, stage: h.stage, count: h.count, avgMilkLitres: h.avgMilkLitres ?? null })));
  }
  log(`✓ farmers: ${FARMERS.length}${demoPhone ? ` (Muhammad Aslam uses SEED_DEMO_FARMER_PHONE)` : ""}`);

  // orders (items embedded), ledger, payments
  for (const o of ORDERS) {
    const farmer = farmerByKey.get(o.farmer)!;
    const area = areaRows.find((a) => a.id === farmer.areaId) ?? null;
    const lines = o.items.map((i) => ({ product: prodByKey.get(i.product)!, qty: i.qty }));
    const totals = computeTotals(lines.map((l) => ({ qtyBags: l.qty, unitPrice: l.product.pricePerBag })), area?.deliveryFee ?? 0);
    const confirmedAt = new Date(Date.now() - (o.daysAgo + 1) * DAY);
    const deliveredAt = o.status === "delivered" ? new Date(Date.now() - o.daysAgo * DAY) : null;
    const n = await nextOrderNumber();
    const order = await OrderModel.create({
      dealerId: dealer.id,
      farmerId: farmer.id,
      code: orderCode(n),
      status: o.status,
      source: "whatsapp_ai",
      areaId: area?.id ?? null,
      address: farmer.village,
      deliveryDate: (deliveredAt ?? new Date(Date.now() + DAY)).toISOString().slice(0, 10),
      paymentMethod: o.paymentMethod,
      paymentStatus: o.paid ? "paid" : o.claimed ? "claimed" : "unpaid",
      subtotal: totals.subtotal,
      deliveryFee: totals.deliveryFee,
      total: totals.total,
      items: lines.map((l, i) => ({
        _id: randomUUID(),
        productId: l.product.id,
        productName: l.product.name,
        bagKg: l.product.bagKg,
        qtyBags: l.qty,
        unitPrice: l.product.pricePerBag,
        lineTotal: totals.lines[i].lineTotal,
      })),
      summaryShownAt: confirmedAt,
      confirmedAt,
      dispatchedAt: o.status !== "confirmed" ? new Date(confirmedAt.getTime() + 12 * 3600_000) : null,
      deliveredAt,
      publicToken: randomToken(12),
      isSample: true,
    });
    // backdate (createdAt is immutable through Mongoose, so use the driver directly)
    await OrderModel.collection.updateOne({ _id: order._id as never }, { $set: { createdAt: confirmedAt } });
    await LedgerEntryModel.create({ dealerId: dealer.id, farmerId: farmer.id, type: "debit", amount: order.total, orderId: order.id, note: `Order ${order.code}`, at: confirmedAt, createdBy: "seed" });
    if (o.paid) {
      const pay = await PaymentModel.create({
        dealerId: dealer.id,
        farmerId: farmer.id,
        orderId: order.id,
        amount: order.total,
        method: o.paymentMethod === "credit" ? "cash" : o.paymentMethod,
        status: "verified",
        verifiedBy: owner?.id ?? null,
        verifiedAt: deliveredAt ?? confirmedAt,
        paidAt: deliveredAt ?? confirmedAt,
        txnId: o.paymentMethod === "cash" ? null : `SAMPLE${Math.floor(Math.random() * 1e9)}`,
      });
      await LedgerEntryModel.create({ dealerId: dealer.id, farmerId: farmer.id, type: "credit", amount: order.total, orderId: order.id, paymentId: pay.id, note: `Payment ${pay.method}`, at: deliveredAt ?? confirmedAt, createdBy: "seed" });
    }
    if (o.claimed) {
      await PaymentModel.create({
        dealerId: dealer.id,
        farmerId: farmer.id,
        orderId: order.id,
        amount: order.total,
        method: "easypaisa",
        status: "claimed",
        txnId: "SAMPLE-EP-0042",
        paidAt: new Date(),
        extracted: { kind: "payment_proof", description: "SAMPLE Easypaisa receipt", payment: { amount: order.total, txnId: "SAMPLE-EP-0042", method: "easypaisa" } },
      });
    }
  }
  log(`✓ orders: ${ORDERS.length} (Aslam is due for a reorder, Rasool has an overdue credit balance, Riaz has a claimed payment)`);

  // a little sample AI activity so the dashboard/analytics are not empty
  const intents = ["product_info", "ration", "order", "order_confirm", "balance", "handoff", "product_info", "ration", "chitchat", "order_status"];
  const queries = ["doodh barhane wali wanda", "binola khal ka rate", "bhains ke liye khal", "calf starter", "silage", "wanda kaise rakhein", "bakri ki feed", "mota karne wali feed"];
  const fl = [...farmerByKey.values()];
  await AiInteractionModel.insertMany(
    Array.from({ length: 40 }, (_, i) => {
      const intent = intents[i % intents.length];
      return {
        dealerId: dealer.id,
        farmerId: fl[i % fl.length].id,
        chatwootConversationId: null,
        chatwootMessageId: `seed-${dealer.id.slice(0, 8)}-${i}`,
        inputType: i % 4 === 0 ? "voice" : i % 9 === 0 ? "image" : "text",
        inputText: "(sample interaction)",
        intent,
        toolsUsed: intent === "ration" ? ["calculate_ration"] : intent.startsWith("order") ? ["create_order_draft"] : intent === "product_info" ? ["search_catalog_and_guide"] : [],
        replyText: "(sample reply)",
        handoff: intent === "handoff",
        handoffReason: intent === "handoff" ? "asked_for_human" : null,
        latencyMs: 2500 + Math.floor(Math.random() * 4000),
        status: "replied",
        at: new Date(Date.now() - Math.random() * 7 * DAY),
      };
    }),
  );
  await SearchLogModel.insertMany([
    ...Array.from({ length: 24 }, (_, i) => ({ dealerId: dealer.id, query: queries[i % queries.length], source: "agent", resultCount: 5, topType: "product", at: new Date(Date.now() - Math.random() * 7 * DAY) })),
    { dealerId: dealer.id, query: "makai ka dana", source: "agent", resultCount: 0 },
    { dealerId: dealer.id, query: "ghee wali khal", source: "agent", resultCount: 0 },
  ]);
  log("✓ sample AI interactions + search logs (for analytics)");
  return { dealerId: dealer.id, created: true };
}
