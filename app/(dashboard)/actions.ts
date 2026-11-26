"use server";
/** Server actions behind the dashboard forms. Every action is session-checked, role-checked and dealer-scoped. */
import bcrypt from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { areas, broadcasts, dealers, farmers, ledgerEntries, rationRules, users, type Role } from "@/db/schema";
import { parsePaymentMethod } from "@/lib/orders";
import { normalizePhone } from "@/lib/phone";
import { waha } from "@/lib/waha";
import { startBroadcast, stopBroadcast } from "@/server/automation";
import { reembedAll } from "@/server/embeddings";
import { createFarmer, updateFarmer } from "@/server/farmers";
import { getSessionCtx, type SessionCtx } from "@/server/http";
import { addGlossaryTerm, createDocFromUpload, deleteDoc, deleteFaq, processDoc, upsertFaq } from "@/server/knowledge";
import { changeOrderStatus, confirmOrder, createOrUpdateDraft } from "@/server/orders";
import { recordCashPayment, rejectPayment, verifyPayment } from "@/server/payments";
import { createProduct, productInput, updateProduct } from "@/server/products";
import { notifyWorkflow } from "@/server/workflows";

async function ctx(roles: Role[] = ["owner", "staff"]): Promise<SessionCtx> {
  const c = await getSessionCtx();
  if (!c) redirect("/login");
  if (!roles.includes(c.role)) throw new Error("Not allowed for your role");
  return c;
}

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return v === null ? undefined : String(v).trim();
};
const num = (f: FormData, k: string) => {
  const v = str(f, k);
  return v === undefined || v === "" ? undefined : Number(v);
};
const list = (f: FormData, k: string) => f.getAll(k).map(String).filter(Boolean);

function back(path: string, msg?: string): never {
  revalidatePath(path);
  redirect(msg ? `${path}${path.includes("?") ? "&" : "?"}msg=${encodeURIComponent(msg)}` : path);
}

// ---------------------------------------------------------------- products
export async function saveProduct(f: FormData) {
  const c = await ctx();
  const id = str(f, "id");
  const data = productInput.parse({
    name: str(f, "name"),
    nameUr: str(f, "nameUr") || null,
    brand: str(f, "brand") || null,
    category: str(f, "category"),
    animalTypes: list(f, "animalTypes"),
    purpose: list(f, "purpose"),
    proteinPct: num(f, "proteinPct") ?? null,
    bagKg: num(f, "bagKg"),
    pricePerBag: num(f, "pricePerBag"),
    stockBags: num(f, "stockBags") ?? 0,
    active: f.get("active") === "on",
    description: str(f, "description") ?? "",
    descriptionUr: str(f, "descriptionUr") || null,
  });
  if (id) await updateProduct(c.dealerId, id, data, c.userId);
  else await createProduct(c.dealerId, data, c.userId);
  back("/products", id ? "Product saved" : "Product added");
}

export async function reembedProduct(f: FormData) {
  const c = await ctx();
  const id = str(f, "id")!;
  const { getProduct } = await import("@/server/products");
  const { embedProduct } = await import("@/server/embeddings");
  const p = await getProduct(c.dealerId, id);
  if (p) await embedProduct(p);
  back("/products", "Re-embedded");
}

export async function reembedEverything() {
  const c = await ctx(["owner"]);
  const r = await reembedAll(c.dealerId);
  back("/knowledge", `Re-embedded ${r.products} products, ${r.faqs} FAQs, ${r.chunks} chunks`);
}

// ---------------------------------------------------------------- knowledge
export async function uploadDoc(f: FormData) {
  const c = await ctx();
  const file = f.get("file");
  const text = str(f, "text");
  const title = str(f, "title") || (file instanceof File && file.name) || "Untitled";
  const kind = (str(f, "kind") as "feeding_guide" | "faq" | "policy" | "product_sheet") || "feeding_guide";
  const hasFile = file instanceof File && file.size > 0;
  if (!hasFile && !text) back("/knowledge", "Choose a file or paste text");
  await createDocFromUpload(c.dealerId, {
    title,
    kind,
    text: hasFile ? null : text,
    file: hasFile ? { data: new Uint8Array(await (file as File).arrayBuffer()), mimeType: (file as File).type || guessMime((file as File).name), name: (file as File).name } : null,
  });
  back("/knowledge", "Document processed");
}

function guessMime(name: string) {
  if (name.endsWith(".pdf")) return "application/pdf";
  if (name.endsWith(".md")) return "text/markdown";
  if (/\.(png|jpe?g|webp)$/i.test(name)) return `image/${name.split(".").pop()!.replace("jpg", "jpeg")}`;
  return "text/plain";
}

export async function reprocessDoc(f: FormData) {
  const c = await ctx();
  await processDoc(c.dealerId, str(f, "id")!);
  back("/knowledge", "Re-processed");
}

export async function removeDoc(f: FormData) {
  const c = await ctx(["owner"]);
  await deleteDoc(c.dealerId, str(f, "id")!);
  back("/knowledge", "Document deleted");
}

export async function saveFaq(f: FormData) {
  const c = await ctx();
  await upsertFaq(c.dealerId, { id: str(f, "id") || undefined, question: str(f, "question")!, answer: str(f, "answer")!, answerUr: str(f, "answerUr") || null });
  back("/knowledge", "FAQ saved");
}

export async function removeFaq(f: FormData) {
  const c = await ctx();
  await deleteFaq(c.dealerId, str(f, "id")!);
  back("/knowledge", "FAQ deleted");
}

export async function addTerm(f: FormData) {
  const c = await ctx();
  await addGlossaryTerm(c.dealerId, {
    term: str(f, "term")!,
    variants: (str(f, "variants") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    meaningEn: str(f, "meaningEn")!,
  });
  back("/knowledge", "Glossary term added");
}

// ---------------------------------------------------------------- ration rules
export async function saveRationRule(f: FormData) {
  const c = await ctx(["owner"]);
  const id = str(f, "id");
  const values = {
    species: str(f, "species") as "buffalo",
    stage: str(f, "stage") as "milking",
    baseKgPerDay: num(f, "baseKgPerDay") ?? 0,
    kgPerLitreMilk: num(f, "kgPerLitreMilk") ?? 0,
    maxKgPerDay: num(f, "maxKgPerDay") ?? 0,
    recommendedProductId: str(f, "recommendedProductId") || null,
    notes: str(f, "notes") ?? "",
    isSample: false,
  };
  if (values.maxKgPerDay <= 0 || values.baseKgPerDay < 0) back("/ration-rules", "Amounts must be positive");
  if (id) await db.update(rationRules).set(values).where(and(eq(rationRules.dealerId, c.dealerId), eq(rationRules.id, id)));
  else
    await db
      .insert(rationRules)
      .values({ ...values, dealerId: c.dealerId })
      .onConflictDoUpdate({ target: [rationRules.dealerId, rationRules.species, rationRules.stage], set: values });
  back("/ration-rules", "Rule saved (no longer SAMPLE)");
}

export async function deleteRationRule(f: FormData) {
  const c = await ctx(["owner"]);
  await db.delete(rationRules).where(and(eq(rationRules.dealerId, c.dealerId), eq(rationRules.id, str(f, "id")!)));
  back("/ration-rules", "Rule deleted");
}

// ---------------------------------------------------------------- areas
export async function saveArea(f: FormData) {
  const c = await ctx(["owner"]);
  const id = str(f, "id");
  const values = {
    name: str(f, "name")!,
    nameUr: str(f, "nameUr") || null,
    deliveryFee: num(f, "deliveryFee") ?? 0,
    deliveryDays: list(f, "deliveryDays"),
    riderUserId: str(f, "riderUserId") || null,
  };
  if (id) await db.update(areas).set(values).where(and(eq(areas.dealerId, c.dealerId), eq(areas.id, id)));
  else await db.insert(areas).values({ ...values, dealerId: c.dealerId });
  back("/areas", "Area saved");
}

export async function deleteArea(f: FormData) {
  const c = await ctx(["owner"]);
  await db.delete(areas).where(and(eq(areas.dealerId, c.dealerId), eq(areas.id, str(f, "id")!)));
  back("/areas", "Area deleted");
}

// ---------------------------------------------------------------- farmers
export async function saveFarmer(f: FormData) {
  const c = await ctx();
  const id = str(f, "id");
  if (!id) {
    const farmer = await createFarmer(c.dealerId, {
      phone: str(f, "phone")!,
      name: str(f, "name") || null,
      village: str(f, "village") || null,
      areaId: str(f, "areaId") || null,
      creditLimit: num(f, "creditLimit") ?? 0,
    });
    back(`/farmers/${farmer.id}`, "Farmer added");
  }
  await updateFarmer(c.dealerId, id!, {
    name: str(f, "name") || null,
    village: str(f, "village") || null,
    areaId: str(f, "areaId") || null,
    creditLimit: num(f, "creditLimit") ?? 0,
    optInReminders: f.get("optInReminders") === "on",
    optInPriceUpdates: f.get("optInPriceUpdates") === "on",
    notes: str(f, "notes") || null,
  });
  back(`/farmers/${id}`, "Farmer saved");
}

export async function saveHerdLine(f: FormData) {
  const c = await ctx();
  const id = str(f, "farmerId")!;
  await updateFarmer(c.dealerId, id, {
    herd: [
      {
        species: str(f, "species") as "buffalo",
        stage: str(f, "stage") as "milking",
        count: num(f, "count") ?? 0,
        avgMilkLitres: num(f, "avgMilkLitres") ?? null,
      },
    ],
  });
  back(`/farmers/${id}`, "Herd updated");
}

// ---------------------------------------------------------------- orders
export async function createManualOrder(f: FormData) {
  const c = await ctx();
  let farmerId = str(f, "farmerId");
  const phone = str(f, "phone");
  if (!farmerId && phone) {
    const e164 = normalizePhone(phone);
    if (!e164) back("/orders?new=1", "Invalid phone number");
    const [existing] = await db.select().from(farmers).where(and(eq(farmers.dealerId, c.dealerId), eq(farmers.phone, e164!))).limit(1);
    farmerId = existing?.id ?? (await createFarmer(c.dealerId, { phone: e164!, name: str(f, "farmerName") || null, areaId: str(f, "areaId") || null })).id;
  }
  if (!farmerId) back("/orders?new=1", "Choose a farmer or enter a phone number");
  const productIds = f.getAll("productId").map(String);
  const qtys = f.getAll("qty").map((q) => Number(q));
  const items = productIds.map((p, i) => ({ productId: p, qtyBags: qtys[i] })).filter((i) => i.productId && i.qtyBags > 0);
  const draft = await createOrUpdateDraft(c.dealerId, {
    farmerId: farmerId!,
    items,
    areaId: str(f, "areaId") || null,
    address: str(f, "address") || null,
    paymentMethod: parsePaymentMethod(str(f, "paymentMethod")) ?? "cash",
    source: "dashboard",
  });
  if (!draft.readyToConfirm) back("/orders?new=1", `Order incomplete: ${draft.missing.join(", ") || "credit limit"}`);
  await confirmOrder(c.dealerId, draft.orderId, { skipTextCheck: true, byUserId: c.userId });
  back(`/orders/${draft.orderId}`, `Order ${draft.code} created`);
}

export async function setOrderStatus(f: FormData) {
  const c = await ctx(["owner", "staff", "rider"]);
  const id = str(f, "id")!;
  const to = str(f, "status") as "dispatched";
  if (c.role === "rider" && !["dispatched", "delivered"].includes(to)) throw new Error("Riders can only mark dispatched/delivered");
  await changeOrderStatus(c.dealerId, id, to, c.userId);
  const ret = str(f, "return") || `/orders/${id}`;
  back(ret, `Order marked ${to}`);
}

// ---------------------------------------------------------------- payments & ledger
export async function verifyPaymentAction(f: FormData) {
  const c = await ctx();
  await verifyPayment(c.dealerId, str(f, "id")!, c.userId, { amount: num(f, "amount"), orderId: str(f, "orderId") || null });
  back("/payments", "Payment verified");
}

export async function rejectPaymentAction(f: FormData) {
  const c = await ctx();
  await rejectPayment(c.dealerId, str(f, "id")!, c.userId, str(f, "reason"));
  back("/payments", "Payment rejected");
}

export async function recordPaymentAction(f: FormData) {
  const c = await ctx();
  await recordCashPayment(c.dealerId, c.userId, {
    farmerId: str(f, "farmerId")!,
    amount: num(f, "amount")!,
    orderId: str(f, "orderId") || null,
    method: (parsePaymentMethod(str(f, "method")) ?? "cash") as "cash",
  });
  back(str(f, "return") || "/payments", "Payment recorded");
}

export async function addLedgerEntryAction(f: FormData) {
  const c = await ctx(["owner"]);
  const amount = num(f, "amount");
  if (!amount || amount <= 0) back("/ledger", "Amount must be positive");
  await db.insert(ledgerEntries).values({
    dealerId: c.dealerId,
    farmerId: str(f, "farmerId")!,
    type: str(f, "type") === "credit" ? "credit" : "debit",
    amount: amount!,
    note: str(f, "note") || "Manual entry",
    createdBy: c.userId,
  });
  back(str(f, "return") || "/ledger", "Ledger entry added");
}

// ---------------------------------------------------------------- broadcasts
export async function createBroadcast(f: FormData) {
  const c = await ctx(["owner"]);
  const text = str(f, "text");
  if (!text) back("/broadcasts", "Write the message");
  await db.insert(broadcasts).values({ dealerId: c.dealerId, text: text!, productIds: list(f, "productIds"), createdBy: c.userId });
  back("/broadcasts", "Draft saved");
}

export async function startBroadcastAction(f: FormData) {
  const c = await ctx(["owner"]);
  const id = str(f, "id")!;
  const r = await startBroadcast(c.dealerId, id);
  const sent = await notifyWorkflow("price-broadcast", { broadcastId: id, dealerId: c.dealerId });
  back("/broadcasts", `Broadcast started for ${r.audience} opted-in farmers${sent ? "" : " (n8n not reachable: it will resume on the daily run)"}`);
}

export async function stopBroadcastAction(f: FormData) {
  const c = await ctx(["owner"]);
  await stopBroadcast(c.dealerId, str(f, "id")!);
  back("/broadcasts", "Broadcast stopped");
}

// ---------------------------------------------------------------- settings
const hhmm = z.string().regex(/^\d{2}:\d{2}$/);

export async function saveDealerSettings(f: FormData) {
  const c = await ctx(["owner"]);
  const open = hhmm.safeParse(str(f, "open")).success ? str(f, "open")! : "08:00";
  const close = hhmm.safeParse(str(f, "close")).success ? str(f, "close")! : "20:00";
  const days = list(f, "days").map(Number);
  const [d] = await db.select().from(dealers).where(eq(dealers.id, c.dealerId)).limit(1);
  await db
    .update(dealers)
    .set({
      name: str(f, "name") || d.name,
      city: str(f, "city") || d.city,
      phone: normalizePhone(str(f, "phone")) ?? d.phone,
      whatsappNumber: normalizePhone(str(f, "whatsappNumber")) ?? null,
      vetName: str(f, "vetName") || null,
      vetPhone: normalizePhone(str(f, "vetPhone")) ?? null,
      businessHours: days.map((day) => ({ day, open, close })),
      settings: {
        ...d.settings,
        outboundDailyLimit: Math.min(Math.max(num(f, "outboundDailyLimit") ?? 30, 0), 500),
        humanReplyTimeoutMin: Math.min(Math.max(num(f, "humanReplyTimeoutMin") ?? 15, 1), 600),
        deliveryNote: str(f, "deliveryNote") || undefined,
      },
    })
    .where(eq(dealers.id, c.dealerId));
  back("/settings", "Settings saved");
}

export async function addUser(f: FormData) {
  const c = await ctx(["owner"]);
  const email = str(f, "email")!.toLowerCase();
  const password = str(f, "password")!;
  if (password.length < 8) back("/settings", "Password must be at least 8 characters");
  await db.insert(users).values({
    dealerId: c.dealerId,
    name: str(f, "name")!,
    email,
    role: (str(f, "role") as Role) || "staff",
    phone: normalizePhone(str(f, "phone")) ?? null,
    chatwootAgentId: num(f, "chatwootAgentId") ?? null,
    passwordHash: await bcrypt.hash(password, 10),
  });
  back("/settings", `User ${email} added`);
}

export async function removeUser(f: FormData) {
  const c = await ctx(["owner"]);
  const id = str(f, "id")!;
  if (id === c.userId) back("/settings", "You cannot remove yourself");
  await db.delete(users).where(and(eq(users.dealerId, c.dealerId), eq(users.id, id)));
  back("/settings", "User removed");
}

export async function startWhatsAppSession() {
  await ctx(["owner"]);
  await waha.startSession();
  back("/settings/whatsapp", "Session start requested");
}
