import { useParams } from "react-router";
import { Form } from "@/components/form";
import { StatusBadge } from "@/components/order-status";
import { Button, Card, CardBody, CardHeader, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui";
import { setOrderStatus } from "@/lib/actions";
import { Loaded, useApi } from "@/lib/data";
import { useSession } from "@/lib/session";
import { useTitle } from "@/lib/title";
import type { Area, Farmer, Order, Payment } from "@/lib/types";
import { dateOnly, dateTime, money } from "@shared/format";
import { canCancel } from "@shared/orders";
import { formatPhoneLocal } from "@shared/phone";
import type { OrderStatus } from "@shared/types";

interface View {
  order: Order;
  farmer: Farmer | null;
  area: Area | null;
  payments: Payment[];
  next: OrderStatus[];
  trackUrl: string;
  chatUrl: string | null;
}

export default function OrderPage() {
  const { id } = useParams();
  const { user } = useSession();
  const view = useApi<View>(`/api/views/orders/${id}`);
  useTitle(view.data ? `Order ${view.data.order.code}` : "Order");
  return (
    <Loaded view={view}>
      {({ order: o, farmer, area, payments: pays, next, trackUrl, chatUrl: cw }) => {
        const timeline = (
          [
            ["Created", o.createdAt],
            ["Confirmed", o.confirmedAt],
            ["Dispatched", o.dispatchedAt],
            ["Delivered", o.deliveredAt],
            ["Cancelled", o.cancelledAt],
          ] as [string, string | null][]
        ).filter(([, d]) => d) as [string, string][];
        return (
          <>
            <PageHeader
              title={`Order ${o.code}`}
              description={`${farmer?.name ?? ""} · ${formatPhoneLocal(farmer?.phone)} · source: ${o.source.replace("_", " ")}`}
              actions={
                <>
                  <Button variant="secondary" onClick={() => window.print()}>
                    Print slip
                  </Button>
                  <LinkButton href={trackUrl} target="_blank" variant="secondary">
                    Tracking page
                  </LinkButton>
                  {cw && (
                    <LinkButton href={cw} target="_blank" variant="secondary">
                      Chat
                    </LinkButton>
                  )}
                </>
              }
            />
            <div className="grid gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2 print:border-0 print:shadow-none">
                <CardHeader
                  title="Delivery slip"
                  description={`${area?.name ?? "-"} · ${o.address ?? ""} · delivery ${dateOnly(o.deliveryDate)}`}
                  actions={
                    <>
                      <StatusBadge status={o.status} /> <StatusBadge status={o.paymentStatus} />
                    </>
                  }
                />
                <Table>
                  <thead>
                    <tr>
                      <Th>Product</Th>
                      <Th>Bags</Th>
                      <Th>Price</Th>
                      <Th className="text-right">Total</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.items.map((i) => (
                      <tr key={i.id}>
                        <Td>
                          {i.productName} <span className="text-xs text-ink-400">({i.bagKg} kg)</span>
                        </Td>
                        <Td className="tabular">{i.qtyBags}</Td>
                        <Td className="tabular">{money(i.unitPrice)}</Td>
                        <Td className="tabular text-right">{money(i.lineTotal)}</Td>
                      </tr>
                    ))}
                    <tr>
                      <Td colSpan={3}>Delivery fee</Td>
                      <Td className="tabular text-right">{money(o.deliveryFee)}</Td>
                    </tr>
                    <tr>
                      <Td colSpan={3} className="font-semibold">
                        Total · {o.paymentMethod}
                      </Td>
                      <Td className="tabular text-right font-semibold">{money(o.total)}</Td>
                    </tr>
                  </tbody>
                </Table>
                <CardBody className="text-sm text-ink-600">
                  Farmer: {farmer?.name} · {formatPhoneLocal(farmer?.phone)} · {farmer?.village}
                </CardBody>
              </Card>
              <div className="space-y-6 print:hidden">
                <Card>
                  <CardHeader title="Status" />
                  <CardBody className="space-y-3">
                    <ol className="space-y-1.5 text-sm">
                      {timeline.map(([label, d]) => (
                        <li key={label} className="flex justify-between">
                          <span>{label}</span>
                          <span className="text-ink-600">{dateTime(d)}</span>
                        </li>
                      ))}
                    </ol>
                    <div className="flex flex-wrap gap-2">
                      {next.map((s) => (
                        <Form key={s} action={setOrderStatus}>
                          <input type="hidden" name="id" value={o.id} />
                          <input type="hidden" name="status" value={s} />
                          <Button type="submit">Mark {s}</Button>
                        </Form>
                      ))}
                      {canCancel(o.status) && user.role !== "rider" && (
                        <Form action={setOrderStatus}>
                          <input type="hidden" name="id" value={o.id} />
                          <input type="hidden" name="status" value="cancelled" />
                          <Button type="submit" variant="danger">
                            Cancel
                          </Button>
                        </Form>
                      )}
                    </div>
                  </CardBody>
                </Card>
                <Card>
                  <CardHeader title="Payments" />
                  <CardBody className="space-y-2 text-sm">
                    {pays.length === 0 && <div className="text-ink-400">No payments yet.</div>}
                    {pays.map((p) => (
                      <div key={p.id} className="flex justify-between">
                        <span>
                          {p.method} {p.txnId && <span className="text-xs text-ink-400">#{p.txnId}</span>}
                        </span>
                        <span className="tabular">
                          {money(p.amount)} <StatusBadge status={p.status} />
                        </span>
                      </div>
                    ))}
                  </CardBody>
                </Card>
              </div>
            </div>
          </>
        );
      }}
    </Loaded>
  );
}
