import { Form } from "@/components/form";
import { Link } from "@/components/link";
import { StatusBadge } from "@/components/order-status";
import { Badge, Button, Card, CardHeader, Empty, Input, PageHeader, Select, Table, Td, Th } from "@/components/ui";
import { rejectPaymentAction, verifyPaymentAction } from "@/lib/actions";
import { Loaded, useView } from "@/lib/data";
import { useTitle } from "@/lib/title";
import type { Order, Payment } from "@/lib/types";
import { dateTime, money } from "@shared/format";

interface Row {
  p: Payment;
  farmerName: string | null;
  farmerPhone: string | null;
  orderCode: string | null;
  orderTotal: number | null;
}

export default function PaymentsPage() {
  useTitle("Payments");
  const view = useView<{ claimed: Row[]; done: Row[]; openOrders: Order[] }>("payments");
  return (
    <Loaded view={view}>
      {({ claimed, done, openOrders }) => (
        <>
          <PageHeader title="Payments" description="Screenshots read by AI arrive here as claimed. Staff make the final check: verify (credits the ledger and thanks the farmer) or reject." />
          <Card>
            <CardHeader title={`Claimed: waiting for verification (${claimed.length})`} />
            {claimed.length === 0 ? (
              <Empty title="Nothing to verify">When a farmer sends a JazzCash/Easypaisa screenshot it shows up here.</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {claimed.map(({ p, farmerName, farmerPhone, orderCode, orderTotal }) => {
                  const ex = (p.extracted ?? {}) as { description?: string; payment?: { senderName?: string; receiverName?: string; date?: string } };
                  return (
                    <li key={p.id} className="grid gap-4 px-5 py-4 md:grid-cols-[160px_1fr_auto]">
                      <div>
                        {p.proofUrl ? (
                          <a href={p.proofUrl} target="_blank" rel="noreferrer">
                            <img src={p.proofUrl} alt="payment proof" className="h-40 w-full rounded-lg border border-line object-cover" />
                          </a>
                        ) : (
                          <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-line text-xs text-ink-400">no image (sample)</div>
                        )}
                      </div>
                      <div className="space-y-1 text-sm">
                        <div className="font-medium">
                          <Link href={`/farmers/${p.farmerId}`} className="text-brand hover:underline">
                            {farmerName ?? farmerPhone}
                          </Link>
                        </div>
                        <div>
                          AI read: <span className="tabular font-semibold">{money(p.amount)}</span> · {p.method}{" "}
                          {p.txnId && (
                            <>
                              · txn <span className="font-mono">{p.txnId}</span>
                            </>
                          )}
                        </div>
                        {ex.payment?.date && <div className="text-ink-600">Date on receipt: {ex.payment.date}</div>}
                        {(ex.payment?.senderName || ex.payment?.receiverName) && (
                          <div className="text-ink-600">
                            {ex.payment?.senderName} → {ex.payment?.receiverName}
                          </div>
                        )}
                        <div>
                          Matched order:{" "}
                          {orderCode ? (
                            <Badge tone={orderTotal === p.amount ? "green" : "wheat"}>
                              {orderCode} · {money(orderTotal)}
                            </Badge>
                          ) : (
                            <Badge tone="gray">none</Badge>
                          )}
                        </div>
                        <div className="text-xs text-ink-400">Received {dateTime(p.createdAt)}</div>
                      </div>
                      <div className="flex flex-col gap-2 md:w-64">
                        <Form action={verifyPaymentAction} className="space-y-2">
                          <input type="hidden" name="id" value={p.id} />
                          <Input name="amount" type="number" min={1} defaultValue={p.amount || ""} aria-label="amount" required />
                          <Select name="orderId" defaultValue={p.orderId ?? ""} aria-label="order">
                            <option value="">No order (on account)</option>
                            {openOrders
                              .filter((o) => o.farmerId === p.farmerId)
                              .map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.code} · {money(o.total)} · {o.paymentStatus}
                                </option>
                              ))}
                          </Select>
                          <Button type="submit" className="w-full">
                            Verify
                          </Button>
                        </Form>
                        <Form action={rejectPaymentAction} className="flex gap-2">
                          <input type="hidden" name="id" value={p.id} />
                          <Input name="reason" placeholder="reason" aria-label="reject reason" />
                          <Button type="submit" variant="ghost" className="text-red-700">
                            Reject
                          </Button>
                        </Form>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Card className="mt-6">
            <CardHeader title="Recent verified / rejected" />
            <Table>
              <thead>
                <tr>
                  <Th>When</Th>
                  <Th>Farmer</Th>
                  <Th>Amount</Th>
                  <Th>Method</Th>
                  <Th>Order</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {done.map(({ p, farmerName, farmerPhone, orderCode }) => (
                  <tr key={p.id}>
                    <Td className="text-ink-600">{dateTime(p.verifiedAt ?? p.createdAt)}</Td>
                    <Td>{farmerName ?? farmerPhone}</Td>
                    <Td className="tabular">{money(p.amount)}</Td>
                    <Td>{p.method}</Td>
                    <Td>{orderCode ?? "-"}</Td>
                    <Td>
                      <StatusBadge status={p.status} />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </>
      )}
    </Loaded>
  );
}
