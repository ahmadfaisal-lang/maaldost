import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { areas, farmers, payments } from "@/db/schema";
import { Button, Card, CardBody, CardHeader, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui";
import { Flash } from "@/components/flash";
import { StatusBadge } from "@/components/order-status";
import { chatwoot } from "@/lib/chatwoot";
import { dateOnly, dateTime, money } from "@/lib/format";
import { canCancel, ORDER_TRANSITIONS } from "@/lib/orders";
import { formatPhoneLocal } from "@/lib/phone";
import { getSessionCtx } from "@/server/http";
import { getOrderWithItems, trackUrl } from "@/server/orders";
import { setOrderStatus } from "../../actions";
import { PrintButton } from "./print-button";

export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = (await getSessionCtx())!;
  const o = await getOrderWithItems(ctx.dealerId, id);
  if (!o) notFound();
  const [farmer] = await db.select().from(farmers).where(eq(farmers.id, o.farmerId)).limit(1);
  const area = o.areaId ? (await db.select().from(areas).where(eq(areas.id, o.areaId)).limit(1))[0] : null;
  const pays = await db.select().from(payments).where(and(eq(payments.dealerId, ctx.dealerId), eq(payments.orderId, o.id)));
  const next = ORDER_TRANSITIONS[o.status].filter((s) => s !== "cancelled");
  const cw = chatwoot.conversationUrl(o.chatwootConversationId ?? farmer?.lastConversationId);
  const timeline = [
    ["Created", o.createdAt],
    ["Confirmed", o.confirmedAt],
    ["Dispatched", o.dispatchedAt],
    ["Delivered", o.deliveredAt],
    ["Cancelled", o.cancelledAt],
  ].filter(([, d]) => d) as [string, Date][];

  return (
    <>
      <PageHeader
        title={`Order ${o.code}`}
        description={`${farmer?.name ?? ""} · ${formatPhoneLocal(farmer?.phone)} · source: ${o.source.replace("_", " ")}`}
        actions={
          <>
            <PrintButton />
            <LinkButton href={trackUrl(o)} target="_blank" variant="secondary">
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
      <Flash msg={sp.msg} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2 print:border-0 print:shadow-none">
          <CardHeader title="Delivery slip" description={`${area?.name ?? "-"} · ${o.address ?? ""} · delivery ${dateOnly(o.deliveryDate)}`} actions={<><StatusBadge status={o.status} /> <StatusBadge status={o.paymentStatus} /></>} />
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
                  <form key={s} action={setOrderStatus}>
                    <input type="hidden" name="id" value={o.id} />
                    <input type="hidden" name="status" value={s} />
                    <Button type="submit">Mark {s}</Button>
                  </form>
                ))}
                {canCancel(o.status) && ctx.role !== "rider" && (
                  <form action={setOrderStatus}>
                    <input type="hidden" name="id" value={o.id} />
                    <input type="hidden" name="status" value="cancelled" />
                    <Button type="submit" variant="danger">
                      Cancel
                    </Button>
                  </form>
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
}
