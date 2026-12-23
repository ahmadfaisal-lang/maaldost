import { useSearchParams } from "react-router";
import { Form } from "@/components/form";
import { Link } from "@/components/link";
import { StatusBadge } from "@/components/order-status";
import { Button, Card, CardBody, CardHeader, Field, Input, LinkButton, PageHeader, Select } from "@/components/ui";
import { createManualOrder, setOrderStatus } from "@/lib/actions";
import { Loaded, useView } from "@/lib/data";
import { useSession } from "@/lib/session";
import { useTitle } from "@/lib/title";
import type { Area, OrderRow, Product } from "@/lib/types";
import { ago, dateOnly, money } from "@shared/format";
import type { OrderStatus } from "@shared/types";

const COLUMNS: { status: OrderStatus; title: string; next?: OrderStatus; nextLabel?: string }[] = [
  { status: "draft", title: "Draft (awaiting yes)" },
  { status: "confirmed", title: "Confirmed", next: "dispatched", nextLabel: "Dispatch" },
  { status: "dispatched", title: "Dispatched", next: "delivered", nextLabel: "Delivered" },
  { status: "delivered", title: "Delivered" },
];

interface View {
  orders: OrderRow[];
  products: Product[];
  farmers: { id: string; name: string | null; phone: string }[];
  areas: Area[];
}

export default function OrdersPage() {
  useTitle("Orders");
  const [sp] = useSearchParams();
  const view = useView<View>("orders");
  const isRider = useSession().user.role === "rider";
  const showNew = sp.get("new") === "1" && !isRider;
  return (
    <Loaded view={view}>
      {({ orders: all, products, farmers: farmerList, areas: areaList }) => {
        const recentCancelled = all.filter((o) => o.status === "cancelled").slice(0, 10);
        return (
          <>
            <PageHeader
              title="Orders"
              description="Changing status notifies the farmer on WhatsApp (order-status-changed workflow)."
              actions={!showNew && !isRider && <LinkButton href="/orders?new=1">New order</LinkButton>}
            />
            {showNew && (
              <Card className="mb-6">
                <CardHeader
                  title="Create order manually"
                  description="Creates and confirms the order (source: dashboard). The farmer gets the order code on WhatsApp if they have a chat."
                  actions={
                    <LinkButton href="/orders" variant="ghost">
                      Close
                    </LinkButton>
                  }
                />
                <CardBody>
                  <Form action={createManualOrder} className="grid gap-4 lg:grid-cols-2">
                    <div className="space-y-3">
                      <Field label="Farmer">
                        <Select name="farmerId" defaultValue={sp.get("farmer") ?? ""}>
                          <option value="">- new farmer (enter phone) -</option>
                          {farmerList.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name ?? f.phone} · {f.phone}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="New farmer phone">
                          <Input name="phone" placeholder="0300 1234567" />
                        </Field>
                        <Field label="New farmer name">
                          <Input name="farmerName" />
                        </Field>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="Area">
                          <Select name="areaId" required>
                            {areaList.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name} ({money(a.deliveryFee)})
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Payment">
                          <Select name="paymentMethod" defaultValue="cash">
                            <option value="cash">Cash</option>
                            <option value="jazzcash">JazzCash</option>
                            <option value="easypaisa">Easypaisa</option>
                            <option value="bank">Bank</option>
                            <option value="credit">Credit (udhaar)</option>
                          </Select>
                        </Field>
                      </div>
                      <Field label="Address / landmark">
                        <Input name="address" />
                      </Field>
                    </div>
                    <div className="space-y-2">
                      <div className="text-sm font-medium">Items</div>
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="grid grid-cols-[1fr_100px] gap-2">
                          <Select name="productId" aria-label={`product ${i + 1}`}>
                            <option value="">-</option>
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} · {money(p.pricePerBag)}/{p.bagKg}kg · stock {p.stockBags}
                              </option>
                            ))}
                          </Select>
                          <Input name="qty" type="number" min={0} placeholder="bags" aria-label={`quantity ${i + 1}`} />
                        </div>
                      ))}
                      <Button type="submit" className="mt-2">
                        Create & confirm
                      </Button>
                    </div>
                  </Form>
                </CardBody>
              </Card>
            )}
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {COLUMNS.map((col) => {
                const items = all.filter((o) => o.status === col.status).slice(0, 40);
                return (
                  <div key={col.status} className="rounded-xl border border-line bg-white/60">
                    <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
                      <span className="text-sm font-semibold">{col.title}</span>
                      <span className="tabular text-xs text-ink-400">{items.length}</span>
                    </div>
                    <div className="space-y-2 p-2">
                      {items.length === 0 && <div className="px-2 py-6 text-center text-xs text-ink-400">Nothing here</div>}
                      {items.map((o) => (
                        <Card key={o.id} className="p-3">
                          <div className="flex items-start justify-between gap-2">
                            <Link href={`/orders/${o.id}`} className="font-semibold text-brand hover:underline">
                              {o.code}
                            </Link>
                            <StatusBadge status={o.paymentStatus} />
                          </div>
                          <div className="mt-1 text-sm">{o.farmerName ?? o.farmerPhone}</div>
                          <div className="text-xs text-ink-400">
                            {o.bags} bags · {money(o.total)} · {o.paymentMethod}
                            {o.paid > 0 && o.paid < o.total ? ` · paid ${money(o.paid)}` : ""}
                          </div>
                          <div className="text-xs text-ink-400">
                            {o.areaName ?? "-"} · {o.deliveryDate ? dateOnly(o.deliveryDate) : ago(o.createdAt)}
                          </div>
                          {col.next && (
                            <Form action={setOrderStatus} className="mt-2">
                              <input type="hidden" name="id" value={o.id} />
                              <input type="hidden" name="status" value={col.next} />
                              <Button variant="secondary" className="w-full py-1.5 text-xs">
                                {col.nextLabel}
                              </Button>
                            </Form>
                          )}
                        </Card>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            {recentCancelled.length > 0 && <p className="mt-4 text-xs text-ink-400">Cancelled recently: {recentCancelled.map((o) => o.code).join(", ")}</p>}
          </>
        );
      }}
    </Loaded>
  );
}
