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
