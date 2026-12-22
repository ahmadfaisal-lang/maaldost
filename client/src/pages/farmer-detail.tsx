import { useParams } from "react-router";
import { Form } from "@/components/form";
import { Link } from "@/components/link";
import { StatusBadge } from "@/components/order-status";
import { ReminderSwitch, SendReminder } from "@/components/send-reminder";
import { Badge, Button, Card, CardBody, CardHeader, Empty, Field, Input, LinkButton, PageHeader, Select, Table, Td, Textarea, Th } from "@/components/ui";
import { addLedgerEntryAction, recordPaymentAction, saveFarmer, saveHerdLine } from "@/lib/actions";
import { Loaded, useApi } from "@/lib/data";
import { useSession } from "@/lib/session";
import { useTitle } from "@/lib/title";
import type { AiInteraction, Area, Farmer, RationResult } from "@/lib/types";
import { dateTime, money } from "@shared/format";
import { SPECIES, STAGES, speciesEn, stageEn } from "@shared/labels";
import { formatPhoneLocal } from "@shared/phone";
import type { OrderStatus, PaymentStatus, Species, Stage } from "@shared/types";

interface View {
  farmer: Farmer;
  profile: { balance: number; herd: { species: Species; stage: Stage; count: number; avgMilkLitres: number | null }[] };
  orders: { orderId: string; code: string; createdAt: string; items: string[]; total: number; status: OrderStatus; paymentStatus: PaymentStatus }[];
  ledger: { id: string; note: string; at: string; type: "debit" | "credit"; amount: number }[];
  ration: RationResult;
  ai: AiInteraction[];
  areas: Area[];
  chatUrl: string | null;
}

export default function FarmerPage() {
  const { id } = useParams();
  const { user } = useSession();
  const view = useApi<View>(`/api/views/farmers/${id}`);
  useTitle(view.data ? (view.data.farmer.name ?? formatPhoneLocal(view.data.farmer.phone)) : "Farmer");
  return (
    <Loaded view={view}>
      {({ farmer: f, profile, orders, ledger, ration, ai, areas: areaList, chatUrl: cwUrl }) => (
        <>
          <PageHeader
            title={f.name ?? formatPhoneLocal(f.phone)}
            description={`${formatPhoneLocal(f.phone)}${f.village ? ` · ${f.village}` : ""}`}
            actions={
              <>
                {cwUrl ? (
                  <LinkButton href={cwUrl} target="_blank" variant="secondary">
                    Open chat in Chatwoot
                  </LinkButton>
                ) : (
                  <Badge tone="gray">no Chatwoot chat yet</Badge>
                )}
                <LinkButton href={`/orders?new=1&farmer=${f.id}`}>New order</LinkButton>
              </>
            }
          />
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <Card>
                <CardHeader
                  title="Herd"
                  description={ration.lines.length ? `Ration (from rules): ${ration.totalKgPerDay} kg/day · ${ration.bagsPerMonth} bags/month · ${money(ration.costPerMonth)}/month` : "No herd saved yet."}
                />
                <Table>
                  <thead>
                    <tr>
                      <Th>Animal</Th>
                      <Th>Stage</Th>
                      <Th>Count</Th>
                      <Th>Milk (L/animal)</Th>
                      <Th>Feed kg/day each</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {profile.herd.map((h, i) => (
                      <tr key={i}>
                        <Td>{speciesEn[h.species]}</Td>
                        <Td>{stageEn[h.stage]}</Td>
                        <Td className="tabular">{h.count}</Td>
                        <Td className="tabular">{h.avgMilkLitres ?? "-"}</Td>
                        <Td className="tabular">{ration.lines.find((l) => l.species === h.species && l.stage === h.stage)?.kgPerAnimal ?? "-"}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
                <CardBody className="border-t border-line">
                  <Form action={saveHerdLine} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-5">
                    <input type="hidden" name="farmerId" value={f.id} />
                    <Select name="species" aria-label="species">
                      {SPECIES.map((s) => (
                        <option key={s} value={s}>
                          {speciesEn[s]}
                        </option>
                      ))}
                    </Select>
                    <Select name="stage" aria-label="stage">
                      {STAGES.map((s) => (
                        <option key={s} value={s}>
                          {stageEn[s]}
                        </option>
                      ))}
                    </Select>
                    <Input name="count" type="number" min={0} placeholder="count (0 = remove)" required />
                    <Input name="avgMilkLitres" type="number" step="0.5" min={0} placeholder="milk L" />
                    <Button type="submit" variant="secondary">
                      Set
                    </Button>
                  </Form>
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Orders" />
                {orders.length === 0 ? (
                  <Empty title="No orders" />
                ) : (
                  <Table>
                    <thead>
                      <tr>
                        <Th>Order</Th>
                        <Th>Items</Th>
                        <Th>Total</Th>
                        <Th>Status</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {orders.map((o) => (
                        <tr key={o.orderId}>
                          <Td>
                            <Link className="font-medium text-brand hover:underline" href={`/orders/${o.orderId}`}>
                              {o.code}
                            </Link>
                            <div className="text-xs text-ink-400">{dateTime(o.createdAt)}</div>
                          </Td>
                          <Td className="text-sm">{o.items.join(", ")}</Td>
                          <Td className="tabular">{money(o.total)}</Td>
                          <Td>
                            <StatusBadge status={o.status} /> <StatusBadge status={o.paymentStatus} />
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </Card>
              <Card>
                <CardHeader title="AI interactions" description="Latest WhatsApp messages handled by the bot." />
                {ai.length === 0 ? (
                  <Empty title="No chats yet" />
                ) : (
                  <ul className="divide-y divide-line">
                    {ai.map((x) => (
                      <li key={x.id} className="px-5 py-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-400">
                          <span>{dateTime(x.at)}</span>
                          <Badge>{x.inputType}</Badge>
                          {x.intent && <Badge tone="blue">{x.intent}</Badge>}
                          {x.handoff && <Badge tone="red">handoff: {x.handoffReason}</Badge>}
                          {x.toolsUsed.map((t) => (
                            <Badge key={t} tone="green">
                              {t}
                            </Badge>
                          ))}
                          {x.dryRun && <Badge tone="gray">dry run</Badge>}
                        </div>
                        <div className="mt-1">
                          <span className="text-ink-400">Farmer:</span> {x.transcript ?? x.inputText}
                        </div>
                        {x.replyText && (
                          <div className="mt-0.5 whitespace-pre-line">
                            <span className="text-ink-400">Bot:</span> {x.replyText}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
            <div className="space-y-6">
              <Card>
                <CardHeader title="Profile" />
                <CardBody>
                  <Form action={saveFarmer} className="space-y-3">
                    <input type="hidden" name="id" value={f.id} />
                    <Field label="Name">
                      <Input name="name" defaultValue={f.name ?? ""} />
                    </Field>
                    <Field label="Village">
                      <Input name="village" defaultValue={f.village ?? ""} />
                    </Field>
                    <Field label="Area">
                      <Select name="areaId" defaultValue={f.areaId ?? ""}>
                        <option value="">-</option>
                        {areaList.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Credit limit (Rs)">
                      <Input name="creditLimit" type="number" min={0} defaultValue={f.creditLimit} />
                    </Field>
                    <label className="flex items-center gap-2 text-sm">
                      <input key={String(f.optInReminders)} type="checkbox" name="optInReminders" defaultChecked={f.optInReminders} /> Reorder & credit reminders
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="optInPriceUpdates" defaultChecked={f.optInPriceUpdates} /> Price updates
                    </label>
                    {f.optedOutAt && <div className="text-xs text-red-700">Farmer replied STOP on {dateTime(f.optedOutAt)}. Only turn opt-ins back on if they ask.</div>}
                    <Field label="Notes">
                      <Textarea name="notes" rows={2} defaultValue={f.notes ?? ""} />
                    </Field>
                    <Button type="submit">Save</Button>
                  </Form>
                </CardBody>
              </Card>
              {user.role !== "rider" && (
                <Card>
                  <CardHeader
                    title="Reminders"
                    description="Turn on only if the farmer agreed."
                    actions={!f.optedOutAt && <ReminderSwitch farmerId={f.id} name={f.name ?? formatPhoneLocal(f.phone)} on={f.optInReminders} />}
                  />
                  <CardBody>
                    <SendReminder
                      farmer={{ id: f.id, name: f.name, phone: f.phone, balance: profile.balance, on: f.optInReminders, stopped: !!f.optedOutAt, hasChat: !!f.lastConversationId }}
                    />
                  </CardBody>
                </Card>
              )}
              <Card>
                <CardHeader title="Credit ledger" description={`Balance ${money(profile.balance)} · limit ${money(f.creditLimit)}`} />
                <ul className="max-h-72 divide-y divide-line overflow-y-auto text-sm">
                  {ledger.map((l) => (
                    <li key={l.id} className="flex justify-between px-5 py-2">
                      <span>
                        {l.note}
                        <div className="text-xs text-ink-400">{dateTime(l.at)}</div>
                      </span>
                      <span className={`tabular ${l.type === "debit" ? "text-red-800" : "text-brand"}`}>
                        {l.type === "debit" ? "+" : "−"}
                        {money(l.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
                <CardBody className="space-y-3 border-t border-line">
                  <Form action={recordPaymentAction} className="grid grid-cols-[1fr_auto_auto] gap-2">
                    <input type="hidden" name="farmerId" value={f.id} />
                    <Input name="amount" type="number" min={1} placeholder="Payment Rs" required />
                    <Select name="method" defaultValue="cash">
                      <option value="cash">cash</option>
                      <option value="jazzcash">JazzCash</option>
                      <option value="easypaisa">Easypaisa</option>
                      <option value="bank">bank</option>
                    </Select>
                    <Button type="submit" variant="secondary">
                      Record
                    </Button>
                  </Form>
                  {user.role === "owner" && (
                    <Form action={addLedgerEntryAction} className="grid grid-cols-[1fr_auto_auto] gap-2">
                      <input type="hidden" name="farmerId" value={f.id} />
                      <Input name="amount" type="number" min={1} placeholder="Adjustment Rs" required />
                      <Select name="type" defaultValue="debit">
                        <option value="debit">debit (owes)</option>
                        <option value="credit">credit (paid)</option>
                      </Select>
                      <Button type="submit" variant="ghost">
                        Add
                      </Button>
                      <Input name="note" placeholder="Note" className="col-span-3" />
                    </Form>
                  )}
                </CardBody>
              </Card>
            </div>
          </div>
        </>
      )}
    </Loaded>
  );
}
