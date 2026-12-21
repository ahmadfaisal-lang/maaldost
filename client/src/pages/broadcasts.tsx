import { useSearchParams } from "react-router";
import { Form } from "@/components/form";
import { StatusBadge } from "@/components/order-status";
import { Button, Card, CardBody, CardHeader, Empty, Field, Notice, PageHeader, Table, Td, Textarea, Th } from "@/components/ui";
import { createBroadcast, startBroadcastAction, stopBroadcastAction } from "@/lib/actions";
import { Loaded, useView } from "@/lib/data";
import { useSession } from "@/lib/session";
import { useTitle } from "@/lib/title";
import type { CapStatus, Product } from "@/lib/types";
import { dateTime, money } from "@shared/format";

interface View {
  list: { id: string; createdAt: string; text: string; status: string; sentCount: number; skippedCount: number }[];
  products: Product[];
  cap: CapStatus;
  audience: number;
  suggested: string;
  preview: string;
}

export default function BroadcastsPage() {
  useTitle("Broadcasts");
  const [sp] = useSearchParams();
  const { user } = useSession();
  const view = useView<View>("broadcasts");
  const isOwner = user.role === "owner";
  return (
    <Loaded view={view}>
      {({ list, products, cap, audience, suggested, preview }) => (
        <>
          <PageHeader title="Price-update broadcasts" description="Sent by the price-broadcast n8n workflow in batches of 10, with random 20–60 s gaps, the daily cap and a stop button." />
          <Notice className="mb-5" title={`Audience: ${audience} farmers opted in to price updates`}>
            Daily cap: {cap.sentToday}/{cap.limit} used today (shared with reminders). A broadcast larger than the remaining cap continues automatically the next day. No links are sent to farmers who
            never messaged first.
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
                            <Form action={startBroadcastAction} className="inline">
                              <input type="hidden" name="id" value={b.id} />
                              <Button className="py-1.5 text-xs">Start</Button>
                            </Form>
                          )}
                          {isOwner && b.status === "sending" && (
                            <Form action={stopBroadcastAction} className="inline">
                              <input type="hidden" name="id" value={b.id} />
                              <Button variant="danger" className="py-1.5 text-xs">
                                Stop
                              </Button>
                            </Form>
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
                  <Form action={createBroadcast} className="space-y-3">
                    <Field label="Rate update text">
                      <Textarea name="text" rows={4} required defaultValue={sp.get("draft") || suggested} />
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
                  </Form>
                </CardBody>
              </Card>
            )}
          </div>
        </>
      )}
    </Loaded>
  );
}
