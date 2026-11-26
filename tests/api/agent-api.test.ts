/**
 * API tests (plan Section 11). The auth tests need nothing; the order tests need the local Postgres
 * (docker compose up -d postgres + pnpm db:migrate + pnpm seed) and are skipped when it is not reachable.
 */
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/server/workflows", () => ({ notifyWorkflow: vi.fn(async () => true), recordRun: vi.fn(async () => ({})), listRuns: vi.fn(async () => []) }));

const req = (url: string, init: { method?: string; body?: unknown; key?: string | null } = {}) =>
  new NextRequest(`http://test.local${url}`, {
    method: init.method ?? "POST",
    headers: { "content-type": "application/json", ...(init.key === null ? {} : { "x-internal-key": init.key ?? "test-internal-key" }) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
const route = <P extends Record<string, string>>(params: P) => ({ params: Promise.resolve(params) });

describe("agent API auth", () => {
  it("rejects a missing x-internal-key", async () => {
    const { POST } = await import("../../app/api/agent/search/route");
    const res = await POST(req("/api/agent/search", { body: { query: "wanda" }, key: null }), route({}));
    expect(res.status).toBe(401);
  });
  it("rejects a wrong x-internal-key", async () => {
    const { POST } = await import("../../app/api/agent/ration/route");
    const res = await POST(req("/api/agent/ration", { body: { species: "buffalo", count: 1 }, key: "wrong" }), route({}));
    expect(res.status).toBe(401);
  });
  it("rejects workflow endpoints without the key", async () => {
    const { POST } = await import("../../app/api/workflows/outbound/record/route");
    const res = await POST(req("/api/workflows/outbound/record", { body: {}, key: null }), route({}));
    expect(res.status).toBe(401);
  });
});

async function dbReachable() {
  if (!process.env.DATABASE_URL) return false;
  try {
    const { getSql } = await import("@/db");
    await getSql()`select 1 from dealers limit 1`;
    return true;
  } catch {
    return false;
  }
}
const hasDb = await dbReachable();

describe.skipIf(!hasDb)("orders and scoping (needs local Postgres + seed)", () => {
  let dealerId: string;
  let farmerId: string;
  let productId: string;
  let areaId: string;

  beforeAll(async () => {
    const { db } = await import("@/db");
    const { areas, products } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    const { getDefaultDealerId } = await import("@/server/dealers");
    const { createFarmer } = await import("@/server/farmers");
    dealerId = (await getDefaultDealerId())!;
    farmerId = (await createFarmer(dealerId, { phone: `+9239811${String(Date.now()).slice(-5)}`, name: "API test farmer" })).id;
    productId = (await db.select().from(products).where(eq(products.dealerId, dealerId)).limit(1))[0].id;
    areaId = (await db.select().from(areas).where(eq(areas.dealerId, dealerId)).limit(1))[0].id;
  });

  afterAll(async () => {
    const { db, getSql } = await import("@/db");
    const { farmers } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    if (farmerId) await db.delete(farmers).where(eq(farmers.id, farmerId));
    await getSql().end();
  });

  it("scopes farmers by dealer", async () => {
    const { getFarmer } = await import("@/server/farmers");
    expect(await getFarmer(dealerId, farmerId)).not.toBeNull();
    expect(await getFarmer("00000000-0000-4000-8000-000000000000", farmerId)).toBeNull();
  });

  it("confirms only a draft, and only after a clear yes", async () => {
    const { createOrUpdateDraft } = await import("@/server/orders");
    const { POST } = await import("../../app/api/agent/orders/[id]/confirm/route");
    const draft = await createOrUpdateDraft(dealerId, { farmerId, items: [{ productId, qtyBags: 2 }], areaId, paymentMethod: "cash", address: "test" });
    expect(draft.readyToConfirm).toBe(true);
    expect(draft.say).toContain("Confirm karein");

    const no = await POST(req(`/api/agent/orders/${draft.orderId}/confirm`, { body: { confirmedText: "nahi abhi nahi" } }), route({ id: draft.orderId }));
    expect(no.status).toBe(409);

    const yes = await POST(req(`/api/agent/orders/${draft.orderId}/confirm`, { body: { confirmedText: "haan ji" } }), route({ id: draft.orderId }));
    expect(yes.status).toBe(200);
    expect((await yes.json()).code).toBe(draft.code);

    const again = await POST(req(`/api/agent/orders/${draft.orderId}/confirm`, { body: { confirmedText: "haan" } }), route({ id: draft.orderId }));
    expect(again.status).toBe(409);
  });

  it("blocks cancel after dispatch", async () => {
    const { createOrUpdateDraft, confirmOrder, changeOrderStatus } = await import("@/server/orders");
    const { POST } = await import("../../app/api/agent/orders/[id]/cancel/route");
    const d = await createOrUpdateDraft(dealerId, { farmerId, items: [{ productId, qtyBags: 1 }], areaId, paymentMethod: "cash", address: "test" });
    await confirmOrder(dealerId, d.orderId, { confirmedText: "haan" });
    await changeOrderStatus(dealerId, d.orderId, "dispatched");
    const res = await POST(req(`/api/agent/orders/${d.orderId}/cancel`, { body: {} }), route({ id: d.orderId }));
    expect(res.status).toBe(409);
  });

  it("debits the ledger on confirm and credits it on cancel", async () => {
    const { createOrUpdateDraft, confirmOrder, cancelOrder } = await import("@/server/orders");
    const { farmerBalance } = await import("@/server/ledger");
    const before = await farmerBalance(dealerId, farmerId);
    const d = await createOrUpdateDraft(dealerId, { farmerId, items: [{ productId, qtyBags: 1 }], areaId, paymentMethod: "cash", address: "test" });
    await confirmOrder(dealerId, d.orderId, { confirmedText: "ji" });
    expect(await farmerBalance(dealerId, farmerId)).toBe(before + d.total);
    await cancelOrder(dealerId, d.orderId);
    expect(await farmerBalance(dealerId, farmerId)).toBe(before);
  });

  it("enforces the outbound opt-in", async () => {
    const { recordOutbound } = await import("@/server/outbound");
    const r = await recordOutbound(dealerId, { farmerId, kind: "price_update" });
    expect(r).toMatchObject({ ok: false, reason: "not_opted_in", status: 403 });
    const { updateFarmer } = await import("@/server/farmers");
    await updateFarmer(dealerId, farmerId, { optInPriceUpdates: true });
    // opted in, but never messaged the shop -> still refused (no unsolicited first contact)
    expect(await recordOutbound(dealerId, { farmerId, kind: "price_update" })).toMatchObject({ ok: false, reason: "never_messaged" });
  });
});
