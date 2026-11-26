/**
 * Idempotent seed (plan Section 10). Everything is marked SAMPLE.
 * Re-running keeps existing data; pass reset=true to wipe the demo dealer and recreate it.
 */
import bcrypt from "bcryptjs";
import { eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  aiInteractions,
  areas,
  dealers,
  faqs,
  farmers,
  glossary,
  herds,
  knowledgeDocs,
  ledgerEntries,
  orderItems,
  orders,
  payments,
  priceHistory,
  products,
  rationRules,
  searchLogs,
  users,
} from "@/db/schema";
import { embedTexts } from "@/lib/ai";
import { computeTotals, orderCode, randomToken } from "@/lib/orders";
import { normalizePhone, toWhatsAppChatId } from "@/lib/phone";
import { productEmbeddingText } from "@/server/embeddings";
import { processDoc } from "@/server/knowledge";
import { nextOrderNumber } from "@/server/orders";
import { AREAS, FAQS, FARMERS, FEEDING_GUIDE, ORDERS, PRODUCTS, RATION_RULES } from "./data";
import { GLOSSARY } from "./glossary";

const DAY = 86_400_000;

function slugify(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export async function seed(opts: { reset?: boolean; log?: (m: string) => void } = {}) {
  const log = opts.log ?? console.log;
  const name = process.env.SEED_DEALER_NAME || "Demo Wanda Store";
  const city = process.env.SEED_DEALER_CITY || "Sahiwal";
  const password = process.env.SEED_PASSWORD || "demo1234";
  const slug = slugify(name);

  // glossary (global) is always refreshed
  await db.delete(glossary).where(isNull(glossary.dealerId));
  await db.insert(glossary).values(GLOSSARY.map((g) => ({ term: g.term, variants: g.variants, meaningEn: g.meaningEn, category: g.category, filter: g.filter ?? null })));
  log(`✓ glossary: ${GLOSSARY.length} terms`);

  const [existing] = await db.select().from(dealers).where(eq(dealers.slug, slug)).limit(1);
  if (existing && !opts.reset) {
    log(`• dealer "${name}" already seeded (run with --reset to recreate). Users: owner@demo.local / staff@demo.local`);
    return { dealerId: existing.id, created: false };
  }
  if (existing && opts.reset) {
    await db.delete(dealers).where(eq(dealers.id, existing.id));
    log("• removed existing demo dealer");
  }

  const [dealer] = await db
    .insert(dealers)
    .values({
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
    .returning();
  log(`✓ dealer: ${dealer.name} (${dealer.city})`);

  const hash = await bcrypt.hash(password, 10);
  const [owner] = await db
    .insert(users)
    .values([
      { dealerId: dealer.id, name: "Demo Owner", email: "owner@demo.local", passwordHash: hash, role: "owner", phone: process.env.OWNER_WHATSAPP_NUMBER || null },
      { dealerId: dealer.id, name: "Demo Staff", email: "staff@demo.local", passwordHash: hash, role: "staff" },
      { dealerId: dealer.id, name: "Demo Rider", email: "rider@demo.local", passwordHash: hash, role: "rider", phone: "+923000000555" },
    ])
    .onConflictDoNothing()
    .returning();
  const rider = (await db.select().from(users).where(eq(users.email, "rider@demo.local")))[0];
  log(`✓ users: owner@demo.local, staff@demo.local, rider@demo.local (password: ${password})`);

  const areaRows = await db
    .insert(areas)
    .values(AREAS.map((a) => ({ ...a, dealerId: dealer.id, riderUserId: rider?.id ?? null })))
    .returning();
  const areaByName = new Map(areaRows.map((a) => [a.name, a]));
  log(`✓ areas: ${areaRows.length}`);

  const g = GLOSSARY;
  const prodVectors = await embedTexts(
    PRODUCTS.map((p) => productEmbeddingText({ ...p, brand: null, proteinPct: p.proteinPct ?? null })),
    "document",
    g,
  );
  const prodRows = await db
    .insert(products)
    .values(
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
    .returning();
  const prodByKey = new Map(PRODUCTS.map((p, i) => [p.key, prodRows[i]]));
  await db.insert(priceHistory).values(prodRows.map((p) => ({ dealerId: dealer.id, productId: p.id, price: p.pricePerBag, changedBy: "seed", changedAt: new Date(Date.now() - 40 * DAY) })));
  log(`✓ products: ${prodRows.length} (embeddings: ${prodVectors.model})`);

  await db.insert(rationRules).values(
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
  await db.insert(faqs).values(
    FAQS.map((f, i) => ({ dealerId: dealer.id, question: f.question, answer: f.answer, answerUr: f.answerUr ?? null, isSample: true, embedding: faqVectors.vectors[i], embeddingModel: faqVectors.model })),
  );
  log(`✓ FAQs: ${FAQS.length}`);

  const [doc] = await db
    .insert(knowledgeDocs)
    .values({ dealerId: dealer.id, title: "Feeding Guide (sample)", kind: "feeding_guide", rawText: FEEDING_GUIDE, mimeType: "text/markdown", isSample: true })
    .returning();
  const { chunks } = await processDoc(dealer.id, doc.id);
  log(`✓ feeding guide: ${chunks} chunks`);

  // farmers + herds
  const demoPhone = normalizePhone(process.env.SEED_DEMO_FARMER_PHONE ?? "");
  const farmerByKey = new Map<string, typeof farmers.$inferSelect>();
  for (const f of FARMERS) {
    const phone = f.key === "aslam" && demoPhone ? demoPhone : f.phone;
    const [row] = await db
      .insert(farmers)
      .values({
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
      .returning();
    farmerByKey.set(f.key, row);
    if (f.herd.length) await db.insert(herds).values(f.herd.map((h) => ({ farmerId: row.id, species: h.species, stage: h.stage, count: h.count, avgMilkLitres: h.avgMilkLitres ?? null })));
  }
  log(`✓ farmers: ${FARMERS.length}${demoPhone ? ` (Muhammad Aslam uses SEED_DEMO_FARMER_PHONE)` : ""}`);

  // orders, ledger, payments
  for (const o of ORDERS) {
    const farmer = farmerByKey.get(o.farmer)!;
    const area = [...areaByName.values()].find((a) => a.id === farmer.areaId) ?? null;
    const lines = o.items.map((i) => ({ product: prodByKey.get(i.product)!, qty: i.qty }));
    const totals = computeTotals(lines.map((l) => ({ qtyBags: l.qty, unitPrice: l.product.pricePerBag })), area?.deliveryFee ?? 0);
    const confirmedAt = new Date(Date.now() - (o.daysAgo + 1) * DAY);
    const deliveredAt = o.status === "delivered" ? new Date(Date.now() - o.daysAgo * DAY) : null;
    const n = await nextOrderNumber();
    const [order] = await db
      .insert(orders)
      .values({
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
        summaryShownAt: confirmedAt,
        confirmedAt,
        dispatchedAt: o.status !== "confirmed" ? new Date(confirmedAt.getTime() + 12 * 3600_000) : null,
        deliveredAt,
        publicToken: randomToken(12),
        isSample: true,
        createdAt: confirmedAt,
      })
      .returning();
    await db.insert(orderItems).values(
      lines.map((l, i) => ({ orderId: order.id, productId: l.product.id, productName: l.product.name, bagKg: l.product.bagKg, qtyBags: l.qty, unitPrice: l.product.pricePerBag, lineTotal: totals.lines[i].lineTotal })),
    );
    await db.insert(ledgerEntries).values({ dealerId: dealer.id, farmerId: farmer.id, type: "debit", amount: order.total, orderId: order.id, note: `Order ${order.code}`, at: confirmedAt, createdBy: "seed" });
    if (o.paid) {
      const [pay] = await db
        .insert(payments)
        .values({ dealerId: dealer.id, farmerId: farmer.id, orderId: order.id, amount: order.total, method: o.paymentMethod === "credit" ? "cash" : o.paymentMethod, status: "verified", verifiedBy: owner?.id ?? null, verifiedAt: deliveredAt ?? confirmedAt, paidAt: deliveredAt ?? confirmedAt, txnId: o.paymentMethod === "cash" ? null : `SAMPLE${Math.floor(Math.random() * 1e9)}` })
        .returning();
      await db.insert(ledgerEntries).values({ dealerId: dealer.id, farmerId: farmer.id, type: "credit", amount: order.total, orderId: order.id, paymentId: pay.id, note: `Payment ${pay.method}`, at: deliveredAt ?? confirmedAt, createdBy: "seed" });
    }
    if (o.claimed) {
      await db.insert(payments).values({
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
  for (let i = 0; i < 40; i++) {
    const at = new Date(Date.now() - Math.random() * 7 * DAY);
    const intent = intents[i % intents.length];
    await db.insert(aiInteractions).values({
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
      at,
    });
  }
  for (let i = 0; i < 24; i++) {
    await db.insert(searchLogs).values({ dealerId: dealer.id, query: queries[i % queries.length], source: "agent", resultCount: 5, topType: "product", at: new Date(Date.now() - Math.random() * 7 * DAY) });
  }
  await db.insert(searchLogs).values([
    { dealerId: dealer.id, query: "makai ka dana", source: "agent", resultCount: 0 },
    { dealerId: dealer.id, query: "ghee wali khal", source: "agent", resultCount: 0 },
  ]);
  log("✓ sample AI interactions + search logs (for analytics)");
  return { dealerId: dealer.id, created: true };
}
