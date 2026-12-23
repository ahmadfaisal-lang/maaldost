/**
 * Form actions: the client-side equivalents of the old Next.js server actions. Each one calls the REST API,
 * then shows a message, refreshes every view on screen and (optionally) navigates, like `back(path, msg)` did.
 * Errors are shown as a red toast instead of throwing.
 */
import { api } from "./api";
import { go, refresh, toast } from "./store";

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return v === null || v instanceof File ? undefined : String(v).trim();
};
const num = (f: FormData, k: string) => {
  const v = str(f, k);
  return v === undefined || v === "" ? undefined : Number(v);
};
const list = (f: FormData, k: string) => f.getAll(k).map(String).filter(Boolean);
const orNull = (v: string | undefined) => (v ? v : null);

/** Wrap an API call: success -> toast + refresh (+ navigate), failure -> red toast. Resolves to whether it worked. */
function action(fn: (f: FormData) => Promise<{ msg: string; to?: string } | void>) {
  return async (f: FormData) => {
    try {
      const r = await fn(f);
      if (r?.to) go(r.to);
      refresh();
      if (r?.msg) toast(r.msg);
      return true;
    } catch (err) {
      toast((err as Error).message || "Something went wrong", "red");
      return false;
    }
  };
}

// ---------------------------------------------------------------- auth
export async function logout() {
  await api("/api/auth/logout", { method: "POST" }).catch(() => {});
  location.assign("/login");
}

// ---------------------------------------------------------------- products
export const saveProduct = action(async (f) => {
  const id = str(f, "id");
  const data = {
    name: str(f, "name"),
    nameUr: orNull(str(f, "nameUr")),
    brand: orNull(str(f, "brand")),
    category: str(f, "category"),
    animalTypes: list(f, "animalTypes"),
    purpose: list(f, "purpose"),
    proteinPct: num(f, "proteinPct") ?? null,
    bagKg: num(f, "bagKg"),
    pricePerBag: num(f, "pricePerBag"),
    stockBags: num(f, "stockBags") ?? 0,
    active: f.get("active") === "on",
    description: str(f, "description") ?? "",
    descriptionUr: orNull(str(f, "descriptionUr")),
  };
  if (id) await api(`/api/products/${id}`, { method: "PATCH", body: data });
  else await api("/api/products", { method: "POST", body: data });
  return { msg: id ? "Product saved" : "Product added", to: "/products" };
});

export const reembedProduct = action(async (f) => {
  await api(`/api/products/${str(f, "id")}/reembed`, { method: "POST" });
  return { msg: "Re-embedded" };
});

export const reembedEverything = action(async () => {
  const r = await api<{ message: string }>("/api/embeddings/reembed-all", { method: "POST" });
  return { msg: r.message };
});

// ---------------------------------------------------------------- knowledge
export const uploadDoc = action(async (f) => {
  const file = f.get("file");
  const hasFile = file instanceof File && file.size > 0;
  if (!hasFile && !str(f, "text")) throw new Error("Choose a file or paste text");
  if (!hasFile) f.delete("file");
  await api("/api/knowledge-docs", { method: "POST", form: f });
  return { msg: "Document processed", to: "/knowledge" };
});

export const reprocessDoc = action(async (f) => {
  await api(`/api/knowledge-docs/${str(f, "id")}`, { method: "POST" });
  return { msg: "Re-processed" };
});

export const removeDoc = action(async (f) => {
  await api(`/api/knowledge-docs/${str(f, "id")}`, { method: "DELETE" });
  return { msg: "Document deleted", to: "/knowledge" };
});

export const saveFaq = action(async (f) => {
  const id = str(f, "id");
  const body = { question: str(f, "question"), answer: str(f, "answer"), answerUr: orNull(str(f, "answerUr")) };
  if (id) await api(`/api/faqs/${id}`, { method: "PATCH", body });
  else await api("/api/faqs", { method: "POST", body });
  return { msg: "FAQ saved", to: "/knowledge" };
});

export const removeFaq = action(async (f) => {
  await api(`/api/faqs/${str(f, "id")}`, { method: "DELETE" });
  return { msg: "FAQ deleted" };
});

export const addTerm = action(async (f) => {
  await api("/api/glossary", { method: "POST", body: { term: str(f, "term"), variants: str(f, "variants") ?? "", meaningEn: str(f, "meaningEn") } });
  return { msg: "Glossary term added" };
});

// ---------------------------------------------------------------- ration rules
/** Save, or delete when the ✕ button (name=_action value=delete) submitted the form. */
export const saveRationRule = action(async (f) => {
  const id = str(f, "id");
  if (f.get("_action") === "delete" && id) {
    await api(`/api/ration-rules/${id}`, { method: "DELETE" });
    return { msg: "Rule deleted" };
  }
  await api("/api/ration-rules", {
    method: "POST",
    body: {
      id,
      species: str(f, "species"),
      stage: str(f, "stage"),
      baseKgPerDay: num(f, "baseKgPerDay") ?? 0,
      kgPerLitreMilk: num(f, "kgPerLitreMilk") ?? 0,
      maxKgPerDay: num(f, "maxKgPerDay") ?? 0,
      recommendedProductId: orNull(str(f, "recommendedProductId")),
      notes: str(f, "notes") ?? "",
    },
  });
  return { msg: "Rule saved (no longer SAMPLE)" };
});

// ---------------------------------------------------------------- areas
export const saveArea = action(async (f) => {
  const id = str(f, "id");
  if (f.get("_action") === "delete" && id) {
    await api(`/api/areas/${id}`, { method: "DELETE" });
    return { msg: "Area deleted" };
  }
  const body = {
    name: str(f, "name"),
    nameUr: orNull(str(f, "nameUr")),
    deliveryFee: num(f, "deliveryFee") ?? 0,
    deliveryDays: list(f, "deliveryDays"),
    riderUserId: orNull(str(f, "riderUserId")),
  };
  if (id) await api(`/api/areas/${id}`, { method: "PATCH", body });
  else await api("/api/areas", { method: "POST", body });
  return { msg: "Area saved" };
});

// ---------------------------------------------------------------- farmers
export const saveFarmer = action(async (f) => {
  const id = str(f, "id");
  if (!id) {
    const farmer = await api<{ id: string }>("/api/farmers", {
      method: "POST",
      body: { phone: str(f, "phone"), name: orNull(str(f, "name")), village: orNull(str(f, "village")), areaId: orNull(str(f, "areaId")), creditLimit: num(f, "creditLimit") ?? 0 },
    });
    return { msg: "Farmer added", to: `/farmers/${farmer.id}` };
  }
  await api(`/api/farmers/${id}`, {
    method: "PATCH",
    body: {
      phone: str(f, "phone"),
      name: orNull(str(f, "name")),
      village: orNull(str(f, "village")),
      areaId: orNull(str(f, "areaId")),
      creditLimit: num(f, "creditLimit") ?? 0,
      optInReminders: f.get("optInReminders") === "on",
      optInPriceUpdates: f.get("optInPriceUpdates") === "on",
      notes: orNull(str(f, "notes")),
    },
  });
  return { msg: "Farmer saved" };
});

export const saveHerdLine = action(async (f) => {
  const count = f.has("remove") ? 0 : (num(f, "count") ?? 0);
  await api(`/api/farmers/${str(f, "farmerId")}`, {
    method: "PATCH",
    body: { herd: [{ species: str(f, "species"), stage: str(f, "stage"), count, avgMilkLitres: num(f, "avgMilkLitres") ?? null }] },
  });
  return { msg: count ? "Herd saved" : "Removed from the herd" };
});

// ---------------------------------------------------------------- orders
export const createManualOrder = action(async (f) => {
  const productIds = f.getAll("productId").map(String);
  const qtys = f.getAll("qty").map((q) => Number(q));
  const items = productIds.map((p, i) => ({ productId: p, qtyBags: qtys[i] })).filter((i) => i.productId && i.qtyBags > 0);
  const r = await api<{ orderId: string; code: string }>("/api/orders", {
    method: "POST",
    body: {
      farmerId: str(f, "farmerId") || undefined,
      phone: str(f, "phone") || undefined,
      farmerName: str(f, "farmerName") || undefined,
      items,
      areaId: str(f, "areaId"),
      address: orNull(str(f, "address")),
      paymentMethod: str(f, "paymentMethod") || "cash",
    },
  });
  return { msg: `Order ${r.code} created`, to: `/orders/${r.orderId}` };
});

export const setOrderStatus = action(async (f) => {
  const id = str(f, "id")!;
  const to = str(f, "status");
  await api(`/api/orders/${id}/status`, { method: "POST", body: { status: to } });
  return { msg: `Order marked ${to}` };
});

// ---------------------------------------------------------------- reminders
export const sendReminderAction = action(async (f) => {
  await api("/api/reminders", { method: "POST", body: { farmerId: str(f, "farmerId"), type: str(f, "type") } });
  return { msg: "Reminder sent on WhatsApp" };
});

export const setRemindersAction = action(async (f) => {
  const on = str(f, "on") === "1";
  await api(`/api/farmers/${str(f, "farmerId")}`, { method: "PATCH", body: { optInReminders: on } });
  return { msg: `Reminders turned ${on ? "on" : "off"} for ${str(f, "name")}` };
});

// ---------------------------------------------------------------- payments & ledger
export const verifyPaymentAction = action(async (f) => {
  await api(`/api/payments/${str(f, "id")}/verify`, { method: "POST", body: { amount: num(f, "amount"), orderId: orNull(str(f, "orderId")) } });
  return { msg: "Payment verified" };
});

export const rejectPaymentAction = action(async (f) => {
  await api(`/api/payments/${str(f, "id")}/reject`, { method: "POST", body: { reason: str(f, "reason") || undefined } });
  return { msg: "Payment rejected" };
});

export const recordPaymentAction = action(async (f) => {
  const proof = f.get("proof");
  if (proof instanceof File && proof.size > 0) await api("/api/payments", { method: "POST", form: f });
  else await api("/api/payments", { method: "POST", body: { farmerId: str(f, "farmerId"), amount: num(f, "amount"), orderId: orNull(str(f, "orderId")), method: str(f, "method") || "cash" } });
  return { msg: "Payment recorded" };
});

export const addLedgerEntryAction = action(async (f) => {
  const amount = num(f, "amount");
  if (!amount || amount <= 0) throw new Error("Amount must be positive");
  await api("/api/ledger", { method: "POST", body: { farmerId: str(f, "farmerId"), type: str(f, "type") === "credit" ? "credit" : "debit", amount, note: str(f, "note") || "Manual entry" } });
  return { msg: "Ledger entry added" };
});

// ---------------------------------------------------------------- broadcasts
export const createBroadcast = action(async (f) => {
  const text = str(f, "text");
  if (!text) throw new Error("Write the message");
  await api("/api/broadcasts", { method: "POST", body: { text, productIds: list(f, "productIds") } });
  return { msg: "Draft saved" };
});

export const startBroadcastAction = action(async (f) => {
  const r = await api<{ message: string }>(`/api/broadcasts/${str(f, "id")}/start`, { method: "POST" });
  return { msg: r.message };
});

export const stopBroadcastAction = action(async (f) => {
  await api(`/api/broadcasts/${str(f, "id")}/stop`, { method: "POST" });
  return { msg: "Broadcast stopped" };
});

// ---------------------------------------------------------------- settings
export const saveDealerSettings = action(async (f) => {
  await api("/api/settings/dealer", {
    method: "PUT",
    body: {
      name: str(f, "name"),
      city: str(f, "city"),
      phone: str(f, "phone"),
      whatsappNumber: str(f, "whatsappNumber"),
      vetName: str(f, "vetName"),
      vetPhone: str(f, "vetPhone"),
      days: list(f, "days").map(Number),
      open: str(f, "open"),
      close: str(f, "close"),
      outboundDailyLimit: num(f, "outboundDailyLimit"),
      humanReplyTimeoutMin: num(f, "humanReplyTimeoutMin"),
      deliveryNote: str(f, "deliveryNote"),
    },
  });
  return { msg: "Settings saved" };
});

export const addUser = action(async (f) => {
  const email = str(f, "email")!.toLowerCase();
  const password = str(f, "password") ?? "";
  if (password.length < 8) throw new Error("Password must be at least 8 characters");
  await api("/api/users", {
    method: "POST",
    body: { name: str(f, "name"), email, password, role: str(f, "role") || "staff", phone: orNull(str(f, "phone")), chatwootAgentId: num(f, "chatwootAgentId") ?? null },
  });
  return { msg: `User ${email} added` };
});

export const removeUser = action(async (f) => {
  await api(`/api/users/${str(f, "id")}`, { method: "DELETE" });
  return { msg: "User removed" };
});

export const startWhatsAppSession = action(async () => {
  const r = await api<{ message?: string }>("/api/whatsapp/start", { method: "POST" });
  return { msg: r.message ?? "Session start requested" };
});
