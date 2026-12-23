/**
 * API tests (plan Section 11), run against the Express app with supertest.
 * The auth tests need nothing; the rest need a reachable MongoDB (docker compose up -d mongo) and use a
 * separate `maaldost_test` database that is seeded fresh and dropped afterwards. Skipped without Mongo.
 */
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../../server/services/workflows", () => ({ notifyWorkflow: vi.fn(async () => true), recordRun: vi.fn(async () => ({})), listRuns: vi.fn(async () => []) }));

const { createApp } = await import("../../server/app");
const app = createApp({ clientDir: null });
const KEY = "test-internal-key";

describe("agent API auth", () => {
  it("rejects a missing x-internal-key", async () => {
    const res = await request(app).post("/api/agent/search").send({ query: "wanda" });
    expect(res.status).toBe(401);
  });
  it("rejects a wrong x-internal-key", async () => {
    const res = await request(app).post("/api/agent/ration").set("x-internal-key", "wrong").send({ species: "buffalo", count: 1 });
    expect(res.status).toBe(401);
  });
  it("rejects workflow endpoints without the key", async () => {
    const res = await request(app).post("/api/workflows/outbound/record").send({});
    expect(res.status).toBe(401);
  });
  it("rejects dashboard endpoints without a session", async () => {
    expect((await request(app).get("/api/orders")).status).toBe(401);
    expect((await request(app).get("/api/views/dashboard")).status).toBe(401);
  });
  it("answers the liveness probe", async () => {
    const res = await request(app).get("/api/health?live=1");
    expect(res.body).toEqual({ ok: true });
  });
});

function testUri() {
  const base = process.env.MONGODB_URI || "mongodb://localhost:27017/maaldost";
  const u = new URL(base);
  u.pathname = "/maaldost_test";
  return u.toString();
}

async function mongoReachable() {
  const mongoose = (await import("mongoose")).default;
  try {
    const c = await mongoose.createConnection(testUri(), { serverSelectionTimeoutMS: 1500 }).asPromise();
    await c.close();
    return true;
  } catch {
    return false;
  }
}
const hasDb = await mongoReachable();

describe.skipIf(!hasDb)("orders, scoping and atomic guards (needs MongoDB)", () => {
  let dealerId: string;
  let farmerId: string;
  let productId: string;
  let areaId: string;
  let cookie: string;

  beforeAll(async () => {
    process.env.MONGODB_URI = testUri();
    const { connectDb } = await import("../../server/db/connect");
    await connectDb();
    const mongoose = (await import("mongoose")).default;
    await mongoose.connection.dropDatabase();
    const { ensureIndexes } = await import("../../server/db/connect");
    await ensureIndexes(); // re-create indexes on the fresh database
    const { seed } = await import("../../server/db/seed");
    dealerId = (await seed({ reset: true, log: () => {} })).dealerId;
    const { createFarmer } = await import("../../server/services/farmers");
    const { ProductModel, AreaModel } = await import("../../server/db/models");
    farmerId = (await createFarmer(dealerId, { phone: `+9239811${String(Date.now()).slice(-5)}`, name: "API test farmer" })).id;
    productId = (await ProductModel.findOne({ dealerId }).lean())!._id;
    areaId = (await AreaModel.findOne({ dealerId }).lean())!._id;
    const login = await request(app).post("/api/auth/login").send({ email: "owner@demo.local", password: process.env.SEED_PASSWORD || "demo1234" });
    expect(login.status).toBe(200);
    cookie = String(login.headers["set-cookie"]).split(";")[0];
  }, 60_000);

  afterAll(async () => {
    const mongoose = (await import("mongoose")).default;
    await mongoose.connection.dropDatabase().catch(() => {});
    const { disconnectDb } = await import("../../server/db/connect");
    await disconnectDb();
  });

  it("scopes farmers by dealer", async () => {
    const { getFarmer } = await import("../../server/services/farmers");
    expect(await getFarmer(dealerId, farmerId)).not.toBeNull();
    expect(await getFarmer("00000000-0000-4000-8000-000000000000", farmerId)).toBeNull();
  });

  it("signs in and serves dashboard views", async () => {
    const me = await request(app).get("/api/auth/me").set("Cookie", cookie);
    expect(me.body.user.role).toBe("owner");
    const dash = await request(app).get("/api/views/dashboard").set("Cookie", cookie);
    expect(dash.status).toBe(200);
    expect(dash.body.latest.length).toBeGreaterThan(0);
    expect(dash.body.latest[0]).toHaveProperty("farmerName");
  });

  it("signs out a session whose user was removed", async () => {
    const { UserModel } = await import("../../server/db/models");
    const bcrypt = (await import("bcryptjs")).default;
    const email = `gone-${Date.now()}@demo.local`;
    await UserModel.create({ dealerId, name: "Temp", email, role: "staff", passwordHash: await bcrypt.hash("temp-pass-1", 4) });
    const login = await request(app).post("/api/auth/login").send({ email, password: "temp-pass-1" });
    const temp = String(login.headers["set-cookie"]).split(";")[0];
    expect((await request(app).get("/api/auth/me").set("Cookie", temp)).status).toBe(200);
    await UserModel.deleteOne({ email });
    expect((await request(app).get("/api/auth/me").set("Cookie", temp)).status).toBe(401);
    expect((await request(app).get("/api/views/layout").set("Cookie", temp)).status).toBe(401);
  });

  it("lets a rider read only the orders pages", async () => {
    const signIn = async (role: string) => {
      const login = await request(app).post("/api/auth/login").send({ email: `${role}@demo.local`, password: process.env.SEED_PASSWORD || "demo1234" });
      return String(login.headers["set-cookie"]).split(";")[0];
    };
    const [rider, staff] = await Promise.all([signIn("rider"), signIn("staff")]);
    const { OrderModel } = await import("../../server/db/models");
    const orderId = (await OrderModel.findOne({ dealerId }).lean())!._id;

    // every read route of the dashboard, so a page added later is covered too
    const { viewsRouter } = await import("../../server/routes/views");
    const { dashboardRouter } = await import("../../server/routes/dashboard");
    const reads = (prefix: string, router: typeof viewsRouter) =>
      router.stack.flatMap((l) => (l.route && (l.route as unknown as { methods: Record<string, boolean> }).methods.get ? [prefix + l.route.path] : []));
    const all = [...reads("/api/views", viewsRouter), ...reads("/api", dashboardRouter)];
    const open = ["/api/views/layout", "/api/views/dashboard", "/api/views/health", "/api/views/orders", "/api/views/orders/:id", "/api/health", "/api/whatsapp/status"];
    expect(all).toEqual(expect.arrayContaining([...open, "/api/views/payments", "/api/views/ledger", "/api/payments", "/api/files/*key"]));
    for (const path of all.filter((p) => !open.includes(p))) {
      const res = await request(app).get(path.replace(":id", farmerId).replace("*key", "images/x.png")).set("Cookie", rider);
      expect([path, res.status]).toEqual([path, 403]);
    }

    for (const page of ["layout", "dashboard", "orders", `orders/${orderId}`]) {
      expect([page, (await request(app).get(`/api/views/${page}`).set("Cookie", rider)).status]).toEqual([page, 200]);
    }
    const seen = (await request(app).get(`/api/views/orders/${orderId}`).set("Cookie", rider)).body;
    expect(Object.keys(seen.farmer).sort()).toEqual(["id", "name", "phone", "village"]);
    const totals = async (cookieOf: string) => {
      const { today, week } = (await request(app).get("/api/views/dashboard").set("Cookie", cookieOf)).body;
      return [today, week].flatMap((k) => ["revenue", "pendingPayments", "pendingAmount"].filter((f) => f in k)).length;
    };
    expect([await totals(rider), await totals(staff)]).toEqual([0, 6]);
    const form = "/api/views/orders?new=1";
    expect((await request(app).get(form).set("Cookie", rider)).body.farmers).toEqual([]);
    expect((await request(app).get(form).set("Cookie", staff)).body.farmers.length).toBeGreaterThan(0);
    for (const page of ["payments", "ledger", "farmers", "settings"]) {
      expect([page, (await request(app).get(`/api/views/${page}`).set("Cookie", staff)).status]).toEqual([page, 200]);
    }
  });

  it("finds products with hybrid search", async () => {
    const res = await request(app).post("/api/agent/search").set("x-internal-key", KEY).send({ query: "doodh barhane wali wanda" });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).toMatch(/Milk Booster/);
  });

  it("confirms only a draft, and only after a clear yes", async () => {
    const draft = await request(app)
      .post("/api/agent/orders/draft")
      .set("x-internal-key", KEY)
      .send({ farmerId, items: [{ productId, qtyBags: 2 }], areaId, paymentMethod: "cash", address: "test" });
    expect(draft.status).toBe(200);
    expect(draft.body.readyToConfirm).toBe(true);
    expect(draft.body.say).toContain("Confirm karein");
    const id = draft.body.orderId;

    const no = await request(app).post(`/api/agent/orders/${id}/confirm`).set("x-internal-key", KEY).send({ confirmedText: "nahi abhi nahi" });
    expect(no.status).toBe(409);
    const yes = await request(app).post(`/api/agent/orders/${id}/confirm`).set("x-internal-key", KEY).send({ confirmedText: "haan ji" });
    expect(yes.status).toBe(200);
    expect(yes.body.code).toBe(draft.body.code);
    const again = await request(app).post(`/api/agent/orders/${id}/confirm`).set("x-internal-key", KEY).send({ confirmedText: "haan" });
    expect(again.status).toBe(409);
  });

  it("lists a confirmed order under payments until staff record the money, with the screenshot", async () => {
    const { createOrUpdateDraft, confirmOrder } = await import("../../server/services/orders");
    const { OrderModel } = await import("../../server/db/models");
    const d = await createOrUpdateDraft(dealerId, { farmerId, items: [{ productId, qtyBags: 1 }], areaId, paymentMethod: "easypaisa", address: "test" });
    const awaiting = async () => (await request(app).get("/api/views/payments").set("Cookie", cookie)).body.awaiting.find((o: { id: string }) => o.id === d.orderId);
    expect(await awaiting()).toBeUndefined(); // a draft is not an order yet
    const c = await confirmOrder(dealerId, d.orderId, { confirmedText: "haan" });
    expect(c.say).not.toMatch(/localhost/);
    expect(await awaiting()).toMatchObject({ code: d.code, due: d.total, paymentMethod: "easypaisa" });

    const pay = (amount: number) => request(app).post("/api/payments").set("Cookie", cookie).field("farmerId", farmerId).field("orderId", d.orderId).field("method", "easypaisa").field("amount", amount);
    expect((await pay(100).attach("proof", Buffer.from("<svg/>"), { filename: "x.svg", contentType: "image/svg+xml" })).status).toBe(400);
    expect((await pay(100)).status).toBe(200);
    expect(await awaiting()).toMatchObject({ due: d.total - 100 });
    const png = Buffer.from("iVBORw0KGgo=", "base64");
    const paid = await pay(d.total - 100).attach("proof", png, { filename: "proof.png", contentType: "image/png" });
    expect(paid.status).toBe(200);
    const file = await request(app).get(paid.body.proofUrl).set("Cookie", cookie);
    expect(file.headers["content-type"]).toContain("image/png");
    expect((await request(app).get(paid.body.proofUrl)).status).toBe(401); // staff only
    expect(await awaiting()).toBeUndefined();
    expect((await OrderModel.findById(d.orderId).lean())!.paymentStatus).toBe("paid");
  });

  it("refuses a payment for another farmer's order", async () => {
    const { createOrUpdateDraft, confirmOrder } = await import("../../server/services/orders");
    const { createFarmer } = await import("../../server/services/farmers");
    const other = await createFarmer(dealerId, { phone: `+9239822${String(Date.now()).slice(-5)}`, name: "Other farmer" });
    const d = await createOrUpdateDraft(dealerId, { farmerId, items: [{ productId, qtyBags: 1 }], areaId, paymentMethod: "cash", address: "test" });
    await confirmOrder(dealerId, d.orderId, { confirmedText: "haan" });
    const res = await request(app).post("/api/payments").set("Cookie", cookie).send({ farmerId: other.id, orderId: d.orderId, amount: 100 });
    expect(res.status).toBe(404);
  });

  it("blocks cancel after dispatch", async () => {
    const { createOrUpdateDraft, confirmOrder, changeOrderStatus } = await import("../../server/services/orders");
    const d = await createOrUpdateDraft(dealerId, { farmerId, items: [{ productId, qtyBags: 1 }], areaId, paymentMethod: "cash", address: "test" });
    await confirmOrder(dealerId, d.orderId, { confirmedText: "haan" });
    await changeOrderStatus(dealerId, d.orderId, "dispatched");
    const res = await request(app).post(`/api/agent/orders/${d.orderId}/cancel`).set("x-internal-key", KEY).send({});
    expect(res.status).toBe(409);
  });

  it("debits the ledger on confirm and credits it on cancel", async () => {
    const { createOrUpdateDraft, confirmOrder, cancelOrder } = await import("../../server/services/orders");
    const { farmerBalance } = await import("../../server/services/ledger");
    const before = await farmerBalance(dealerId, farmerId);
    const d = await createOrUpdateDraft(dealerId, { farmerId, items: [{ productId, qtyBags: 1 }], areaId, paymentMethod: "cash", address: "test" });
    await confirmOrder(dealerId, d.orderId, { confirmedText: "ji" });
    expect(await farmerBalance(dealerId, farmerId)).toBe(before + d.total);
    await cancelOrder(dealerId, d.orderId);
    expect(await farmerBalance(dealerId, farmerId)).toBe(before);
  });

  it("confirms a draft only once under concurrent requests", async () => {
    const { createOrUpdateDraft, confirmOrder } = await import("../../server/services/orders");
    const { LedgerEntryModel } = await import("../../server/db/models");
    const d = await createOrUpdateDraft(dealerId, { farmerId, items: [{ productId, qtyBags: 1 }], areaId, paymentMethod: "cash", address: "test" });
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => confirmOrder(dealerId, d.orderId, { confirmedText: "haan" })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await LedgerEntryModel.countDocuments({ orderId: d.orderId, type: "debit" })).toBe(1);
  });

  it("dedupes the same Chatwoot message delivered twice", async () => {
    const { claimMessage } = await import("../../server/services/agent");
    const row = { dealerId, chatwootMessageId: `test-${Date.now()}`, chatwootConversationId: 1 };
    const results = await Promise.all([claimMessage(row), claimMessage(row), claimMessage(row)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("enforces the outbound opt-in", async () => {
    const { recordOutbound } = await import("../../server/services/outbound");
    const r = await recordOutbound(dealerId, { farmerId, kind: "price_update" });
    expect(r).toMatchObject({ ok: false, reason: "not_opted_in", status: 403 });
    const { updateFarmer } = await import("../../server/services/farmers");
    await updateFarmer(dealerId, farmerId, { optInPriceUpdates: true });
    // opted in, but never messaged the shop -> still refused (no unsolicited first contact)
    expect(await recordOutbound(dealerId, { farmerId, kind: "price_update" })).toMatchObject({ ok: false, reason: "never_messaged" });
  });

  it("edits a farmer from the dashboard; a new number leaves the old chat behind", async () => {
    const { createFarmer } = await import("../../server/services/farmers");
    const { FarmerModel, OrderModel } = await import("../../server/db/models");
    const { createOrUpdateDraft } = await import("../../server/services/orders");
    const tail = String(Date.now()).slice(-5);
    const [a, b] = await Promise.all([createFarmer(dealerId, { phone: `+9239844${tail}`, name: "Edit A" }), createFarmer(dealerId, { phone: `+9239855${tail}`, name: "Edit B" })]);
    await FarmerModel.updateOne({ _id: a.id }, { $set: { lastConversationId: 97, chatwootContactId: 5 } });
    const d = await createOrUpdateDraft(dealerId, { farmerId: a.id, items: [{ productId, qtyBags: 1 }], areaId, paymentMethod: "cash", address: "test" });
    const patch = (body: object) => request(app).patch(`/api/farmers/${a.id}`).set("Cookie", cookie).send(body);
    const now = () => FarmerModel.findById(a.id).lean();
    const orderChat = async () => (await OrderModel.findById(d.orderId).lean())!.chatwootConversationId;

    // same number in the local form, new name and village: the chat stays
    expect((await patch({ phone: `039844${tail}`, name: "Edit A2", village: "Chak 5" })).status).toBe(200);
    expect(await now()).toMatchObject({ phone: `+9239844${tail}`, name: "Edit A2", village: "Chak 5", lastConversationId: 97 });
    expect(await orderChat()).toBe(97);

    expect((await patch({ phone: "0309 501654" })).status).toBe(400); // one digit short
    const taken = await patch({ phone: b.phone, name: "nope" });
    expect(taken.status).toBe(409);
    expect(taken.body.error).toMatch(/Edit B/);
    expect(await now()).toMatchObject({ phone: `+9239844${tail}`, name: "Edit A2" }); // refused edits change nothing

    expect((await patch({ phone: `0398 66${tail}` })).status).toBe(200);
    expect(await now()).toMatchObject({ phone: `+9239866${tail}`, whatsappChatId: `9239866${tail}@c.us`, lastConversationId: null, chatwootContactId: null });
    expect(await orderChat()).toBeNull();
  });

  it("sends a reminder from the dashboard only when the farmer may get one", async () => {
    const { createFarmer, updateFarmer } = await import("../../server/services/farmers");
    const { FarmerModel, HerdModel, LedgerEntryModel, OrderModel, OutboundDayModel, OutboundLogModel, ReminderModel } = await import("../../server/db/models");
    const { createOrUpdateDraft, confirmOrder, changeOrderStatus } = await import("../../server/services/orders");
    const id = (await createFarmer(dealerId, { phone: `+9239833${String(Date.now()).slice(-5)}`, name: "Reminder farmer" })).id;
    const send = (type: string) => request(app).post("/api/reminders").set("Cookie", cookie).send({ farmerId: id, type });
    const listed = async () => (await request(app).get("/api/views/reminders").set("Cookie", cookie)).body.farmers.find((f: { id: string }) => f.id === id);

    expect((await request(app).post("/api/reminders").send({ farmerId: id, type: "reorder" })).status).toBe(401);
    expect((await send("reorder")).status).toBe(403); // has not agreed
    await updateFarmer(dealerId, id, { optInReminders: true });
    expect((await send("reorder")).body.error).toMatch(/never messaged/);
    expect(await listed()).toBeUndefined();
    await FarmerModel.updateOne({ _id: id }, { $set: { lastMessageAt: new Date() } }); // wrote in a group only
    expect(await listed()).toMatchObject({ on: true, stopped: false, hasChat: false });
    await FarmerModel.updateOne({ _id: id }, { $set: { lastConversationId: 98 } });
    expect(await listed()).toMatchObject({ on: true, hasChat: true });
    expect((await send("credit")).status).toBe(409); // owes nothing
    expect(await ReminderModel.countDocuments({ farmerId: id })).toBe(0); // refusals leave nothing in the list
    expect(await OutboundLogModel.countDocuments({ farmerId: id })).toBe(0);

    // no delivered order yet: the general text, without made-up numbers
    const general = await send("reorder");
    expect(general.status).toBe(200);
    expect(general.body.text).toMatch(/khatam hone wala/);
    expect(general.body.text).not.toMatch(/bori ~/);

    // 5 bags delivered, 10 buffaloes at 8 kg (the cap) = 80 kg/day -> 200 kg last ~3 days
    const d = await createOrUpdateDraft(dealerId, { farmerId: id, items: [{ productId, qtyBags: 5 }], areaId, paymentMethod: "cash", address: "test" });
    await confirmOrder(dealerId, d.orderId, { confirmedText: "haan" });
    await changeOrderStatus(dealerId, d.orderId, "dispatched");
    await changeOrderStatus(dealerId, d.orderId, "delivered");
    await HerdModel.create({ farmerId: id, species: "buffalo", stage: "milking", count: 10, avgMilkLitres: 20 });
    const bagKg = (await OrderModel.findById(d.orderId).lean())!.items[0].bagKg;
    expect((await send("reorder")).body.text).toContain(`5 bori ~${Math.round((5 * bagKg) / 80)} din`);
    const total = (await OrderModel.findById(d.orderId).lean())!.total;
    const code = (await OrderModel.findById(d.orderId).lean())!.code;
    const asked = await send("credit");
    expect(asked.body.text).toContain(`(order ${code})`);
    expect(asked.body.text.replace(/,/g, "")).toContain(`Rs ${total} baqi`);
    expect(await listed()).toMatchObject({ due: { amount: total, orders: [code] } });
    expect(await ReminderModel.countDocuments({ farmerId: id, status: "sent" })).toBe(3);

    // the weekly automatic one finds the same amount once it is a week old
    const { creditDue } = await import("../../server/services/automation");
    await ReminderModel.deleteMany({ farmerId: id, type: "credit" });
    const weekly = async () => (await creditDue(dealerId)).due.find((x) => x.farmerId === id);
    expect(await weekly()).toBeUndefined();
    await LedgerEntryModel.updateMany({ farmerId: id }, { $set: { at: new Date(Date.now() - 8 * 86_400_000) } });
    expect(await weekly()).toMatchObject({ balance: total, conversationId: 98 });

    // paid without naming the order: the order is paid too, and there is nothing left to remind about
    expect((await request(app).post("/api/payments").set("Cookie", cookie).send({ farmerId: id, amount: total, method: "cash" })).status).toBe(200);
    expect((await OrderModel.findById(d.orderId).lean())!.paymentStatus).toBe("paid");
    expect(await listed()).toMatchObject({ due: null });
    expect((await send("credit")).status).toBe(409);

    await FarmerModel.updateOne({ _id: id }, { $set: { optedOutAt: new Date() } }); // STOP wins over the opt-in
    expect((await send("reorder")).status).toBe(403);
    // give the day's slots back: the cap test below counts from zero
    await Promise.all([OutboundLogModel.deleteMany({ farmerId: id }), OutboundDayModel.deleteMany({}), LedgerEntryModel.deleteMany({ farmerId: id })]);
  });

  it("sends a farmer only their own ledger sheet, as a PDF or as text", async () => {
    const { createFarmer } = await import("../../server/services/farmers");
    const { LedgerEntryModel, OrderModel } = await import("../../server/db/models");
    const { waha } = await import("../../server/lib/waha");
    const { chatwoot } = await import("../../server/lib/chatwoot");
    const mine = await createFarmer(dealerId, { phone: `+9239812${String(Date.now()).slice(-5)}`, name: "Khaata ✨ Farmer" });
    const ask = (more: object = {}) => request(app).post("/api/agent/ledger-sheet").set("x-internal-key", KEY).send({ farmerId: mine.id, conversationId: 97, isGroup: false, dryRun: false, ...more });
    expect((await ask()).body).toMatchObject({ sent: false, entries: 0 });

    const draft = await request(app).post("/api/agent/orders/draft").set("x-internal-key", KEY).send({ farmerId: mine.id, items: [{ productId, qtyBags: 2 }], areaId, paymentMethod: "cash", address: "test" });
    await request(app).post(`/api/agent/orders/${draft.body.orderId}/confirm`).set("x-internal-key", KEY).send({ confirmedText: "haan" });
    const order = (await OrderModel.findById(draft.body.orderId).lean())!;
    await request(app).post("/api/payments").set("Cookie", cookie).send({ farmerId: mine.id, amount: 1000, method: "cash" });
    await LedgerEntryModel.create({ dealerId, farmerId, type: "debit", amount: 777_777, note: "somebody else" });

    const sendFile = vi.spyOn(waha, "sendFile").mockResolvedValue({ ok: true, status: 201, data: null });
    const sendMessage = vi.spyOn(chatwoot, "sendMessage").mockResolvedValue({ ok: true, status: 200, data: null });
    process.env.DRY_RUN = "false";
    try {
      const pdf = await ask();
      expect(pdf.body).toMatchObject({ sent: true, format: "pdf", entries: 2, totalDebit: order.total, totalCredit: 1000, balance: order.total - 1000 });
      const [to, file] = sendFile.mock.calls[0];
      expect(to).toBe(mine.phone);
      const { extractText, getDocumentProxy } = await import("unpdf");
      const { text } = await extractText(await getDocumentProxy(new Uint8Array(Buffer.from((file as { data: string }).data, "base64"))), { mergePages: true });
      for (const part of [order.code, "Khaata Farmer", "Debit", "Credit", order.total.toLocaleString("en-PK"), "Rs 1,000", (order.total - 1000).toLocaleString("en-PK")]) expect(text).toContain(part);
      expect(text).not.toContain("777,777");
      expect(sendMessage).not.toHaveBeenCalled();

      sendFile.mockResolvedValue({ ok: false, status: 422, data: null, error: "not connected" });
      expect((await ask()).body).toMatchObject({ sent: true, format: "text" });
      expect(sendMessage.mock.calls[0][1]).toContain(`Debit Rs ${order.total.toLocaleString("en-PK")}`);

      sendFile.mockClear();
      expect((await ask({ isGroup: true })).body.say).toMatch(/private/);
      expect(sendFile).not.toHaveBeenCalled();
    } finally {
      process.env.DRY_RUN = "true";
      vi.restoreAllMocks();
      await LedgerEntryModel.deleteMany({ note: "somebody else" });
    }
  });

  it("never exceeds the daily outbound cap under concurrency", async () => {
    const { recordOutbound } = await import("../../server/services/outbound");
    const { DealerModel, FarmerModel } = await import("../../server/db/models");
    const { clearDealerCache } = await import("../../server/services/dealers");
    await DealerModel.updateOne({ _id: dealerId }, { $set: { "settings.outboundDailyLimit": 3 } });
    clearDealerCache();
    await FarmerModel.updateOne({ _id: farmerId }, { $set: { optInPriceUpdates: true, lastConversationId: 99 } });
    const results = await Promise.all(Array.from({ length: 10 }, () => recordOutbound(dealerId, { farmerId, kind: "price_update" })));
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(results.filter((r) => !r.ok && r.reason === "cap_reached")).toHaveLength(7);
  });
});
