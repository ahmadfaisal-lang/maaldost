import { and, count, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { broadcasts, farmers } from "@/db/schema";
import { Button, Card, CardBody, CardHeader, Empty, Field, Notice, PageHeader, Table, Td, Textarea, Th } from "@/components/ui";
import { Flash } from "@/components/flash";
import { StatusBadge } from "@/components/order-status";
import { dateTime, money } from "@/lib/format";
import { templates } from "@/lib/templates";
import { getDealer } from "@/server/dealers";
import { getSessionCtx } from "@/server/http";
import { outboundStatus } from "@/server/outbound";
import { listProducts } from "@/server/products";
import { createBroadcast, startBroadcastAction, stopBroadcastAction } from "../actions";

export const metadata = { title: "Broadcasts" };

export default async function BroadcastsPage({ searchParams }: { searchParams: Promise<{ msg?: string; draft?: string }> }) {
  const sp = await searchParams;
  const ctx = (await getSessionCtx())!;
  const [list, products, cap, dealer] = await Promise.all([
    db.select().from(broadcasts).where(eq(broadcasts.dealerId, ctx.dealerId)).orderBy(desc(broadcasts.createdAt)),
    listProducts(ctx.dealerId, { activeOnly: true }),
    outboundStatus(ctx.dealerId),
    getDealer(ctx.dealerId),
  ]);
  const [{ n: audience }] = await db
    .select({ n: count() })
    .from(farmers)
    .where(and(eq(farmers.dealerId, ctx.dealerId), eq(farmers.optInPriceUpdates, true), isNull(farmers.optedOutAt)));
  const suggested = products
    .slice(0, 3)
    .map((p) => `${p.name.replace(" (sample)", "")} ${money(p.pricePerBag)}/${p.bagKg}kg`)
    .join(", ");
  const preview = templates.priceUpdate({ name: "Aslam", text: sp.draft || suggested, dealer: dealer.name });
  const isOwner = ctx.role === "owner";

  return (
    <>
      <PageHeader title="Price-update broadcasts" description="Sent by the price-broadcast n8n workflow in batches of 10, with random 20–60 s gaps, the daily cap and a stop button." />
      <Flash msg={sp.msg} />
      <Notice className="mb-5" title={`Audience: ${audience} farmers opted in to price updates`}>
        Daily cap: {cap.sentToday}/{cap.limit} used today (shared with reminders). A broadcast larger than the remaining cap continues automatically the next day. No links are sent to farmers who never messaged first.
      </Notice>
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader title="Broadcasts" />
          {list.length === 0 ? (
            <Empty title="No broadcasts yet" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Created</Th>
                  <Th>Message</Th>
                  <Th>Status</Th>
                  <Th>Sent / skipped</Th>
                  <Th></Th>
                </tr>
              </thead>
              <tbody>
                {list.map((b) => (
                  <tr key={b.id}>
                    <Td className="text-ink-600">{dateTime(b.createdAt)}</Td>
                    <Td className="max-w-sm text-sm">{b.text}</Td>
                    <Td>
                      <StatusBadge status={b.status} />
                    </Td>
                    <Td className="tabular">
                      {b.sentCount} / {b.skippedCount}
                    </Td>
                    <Td className="whitespace-nowrap">
                      {isOwner && (b.status === "draft" || b.status === "stopped") && (
                        <form action={startBroadcastAction} className="inline">
                          <input type="hidden" name="id" value={b.id} />
                          <Button className="py-1.5 text-xs">Start</Button>
                        </form>
                      )}
                      {isOwner && b.status === "sending" && (
                        <form action={stopBroadcastAction} className="inline">
                          <input type="hidden" name="id" value={b.id} />
                          <Button variant="danger" className="py-1.5 text-xs">
                            Stop
                          </Button>
                        </form>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        {isOwner && (
          <Card className="self-start">
            <CardHeader title="Compose" />
            <CardBody>
              <form action={createBroadcast} className="space-y-3">
                <Field label="Rate update text">
                  <Textarea name="text" rows={4} required defaultValue={sp.draft || suggested} />
                </Field>
                <fieldset>
                  <legend className="text-sm font-medium">Products mentioned</legend>
                  <div className="mt-1 max-h-40 space-y-1 overflow-y-auto text-sm">
                    {products.map((p) => (
                      <label key={p.id} className="flex items-center gap-2">
                        <input type="checkbox" name="productIds" value={p.id} /> {p.name} · {money(p.pricePerBag)}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div>
                  <div className="text-xs font-semibold uppercase text-ink-400">Preview</div>
                  <div className="mt-1 whitespace-pre-line rounded-lg bg-[#dcf8c6] px-3 py-2 text-[13px] shadow-sm">{preview}</div>
                </div>
                <Button type="submit">Save draft</Button>
              </form>
            </CardBody>
          </Card>
        )}
      </div>
    </>
  );
}
