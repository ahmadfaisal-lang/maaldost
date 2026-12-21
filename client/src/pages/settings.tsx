import { Form } from "@/components/form";
import { Link } from "@/components/link";
import { Badge, Button, Card, CardBody, CardHeader, Field, Input, LinkButton, PageHeader, Select, Table, Td, Th } from "@/components/ui";
import { addUser, removeUser, saveDealerSettings } from "@/lib/actions";
import { Loaded, useView } from "@/lib/data";
import { useSession } from "@/lib/session";
import { useTitle } from "@/lib/title";
import type { ServiceHealth, User } from "@/lib/types";
import { DAY_LABELS } from "@shared/hours";
import type { BusinessHours, DealerSettings } from "@shared/types";

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

interface View {
  dealer: { name: string; city: string; phone: string | null; whatsappNumber: string | null; vetName: string | null; vetPhone: string | null; businessHours: BusinessHours[]; settings: DealerSettings };
  staff: User[];
  health: ServiceHealth;
  chatwootUrl: string;
  chatwootInboxesUrl: string;
  ai: { llmAvailable: boolean; provider: string; llmModel: string | null; embeddingModel: string };
}

export default function SettingsPage() {
  useTitle("Settings");
  const { user } = useSession();
  const view = useView<View>("settings");
  const isOwner = user.role === "owner";
  return (
    <Loaded view={view}>
      {({ dealer: d, staff, health, chatwootUrl, chatwootInboxesUrl, ai }) => {
        const open = d.businessHours[0]?.open ?? "08:00";
        const close = d.businessHours[0]?.close ?? "20:00";
        return (
          <>
            <PageHeader
              title="Settings"
              actions={
                <>
                  <LinkButton href="/settings/whatsapp">WhatsApp connection</LinkButton>
                  <LinkButton href="/settings/workflows" variant="secondary">
                    Workflow runs
                  </LinkButton>
                </>
              }
            />
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader title="Dealer profile" description="Shown to farmers by the bot (name, hours, vet contact)." />
                <CardBody>
                  <Form action={saveDealerSettings} className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Shop name">
                        <Input name="name" defaultValue={d.name} disabled={!isOwner} />
                      </Field>
                      <Field label="City">
                        <Input name="city" defaultValue={d.city} disabled={!isOwner} />
                      </Field>
                      <Field label="Shop phone">
                        <Input name="phone" defaultValue={d.phone ?? ""} disabled={!isOwner} />
                      </Field>
                      <Field label="Owner WhatsApp" hint="(daily summary)">
                        <Input name="whatsappNumber" defaultValue={d.whatsappNumber ?? ""} disabled={!isOwner} />
                      </Field>
                      <Field label="Vet name">
                        <Input name="vetName" defaultValue={d.vetName ?? ""} disabled={!isOwner} />
                      </Field>
                      <Field label="Vet phone">
                        <Input name="vetPhone" defaultValue={d.vetPhone ?? ""} disabled={!isOwner} />
                      </Field>
                    </div>
                    <fieldset>
                      <legend className="text-sm font-medium">Business hours</legend>
                      <div className="mt-1 flex flex-wrap gap-3 text-sm">
                        {DAY_ORDER.map((day) => (
                          <label key={day} className="flex items-center gap-1.5">
                            <input type="checkbox" name="days" value={day} defaultChecked={d.businessHours.some((h) => h.day === day)} disabled={!isOwner} />
                            {DAY_LABELS[KEYS[day]]}
                          </label>
                        ))}
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-3">
                        <Input name="open" type="time" defaultValue={open} aria-label="opens" disabled={!isOwner} />
                        <Input name="close" type="time" defaultValue={close} aria-label="closes" disabled={!isOwner} />
                      </div>
                    </fieldset>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Outbound daily limit" hint="(WhatsApp safety)">
                        <Input name="outboundDailyLimit" type="number" min={0} max={500} defaultValue={d.settings.outboundDailyLimit} disabled={!isOwner} />
                      </Field>
                      <Field label="Human reply timeout (min)">
                        <Input name="humanReplyTimeoutMin" type="number" min={1} defaultValue={d.settings.humanReplyTimeoutMin} disabled={!isOwner} />
                      </Field>
                    </div>
                    <Field label="Delivery note">
                      <Input name="deliveryNote" defaultValue={d.settings.deliveryNote ?? ""} disabled={!isOwner} />
                    </Field>
                    {isOwner && <Button type="submit">Save settings</Button>}
                  </Form>
                </CardBody>
              </Card>
              <div className="space-y-6">
                <Card>
                  <CardHeader title="Services" description={health.dryRun ? "DRY_RUN is on: replies are logged, not sent." : undefined} />
                  <CardBody className="space-y-2 text-sm">
                    {Object.entries(health.services).map(([k, s]) => (
                      <div key={k} className="flex items-start gap-2">
                        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${s.ok ? "bg-emerald-500" : "bg-amber-500"}`} />
                        <span>
                          <span className="font-medium capitalize">{k}</span>: <span className="text-ink-600">{s.label}</span>
                        </span>
                      </div>
                    ))}
                    <div className="flex flex-wrap gap-2 pt-2">
                      <LinkButton href={chatwootUrl} target="_blank" variant="secondary">
                        Open Chatwoot
                      </LinkButton>
                      <LinkButton href={chatwootInboxesUrl} target="_blank" variant="ghost">
                        Chatwoot inboxes
                      </LinkButton>
                    </div>
                  </CardBody>
                </Card>
                <Card>
                  <CardHeader title="Staff users" description="Chatwoot agent id lets handoffs auto-assign." />
                  <Table>
                    <thead>
                      <tr>
                        <Th>Name</Th>
                        <Th>Email</Th>
                        <Th>Role</Th>
                        <Th></Th>
                      </tr>
                    </thead>
                    <tbody>
                      {staff.map((u) => (
                        <tr key={u.id}>
                          <Td>
                            {u.name}
                            {u.chatwootAgentId ? <div className="text-xs text-ink-400">Chatwoot agent #{u.chatwootAgentId}</div> : null}
                          </Td>
                          <Td className="text-ink-600">{u.email}</Td>
                          <Td>
                            <Badge tone={u.role === "owner" ? "green" : "neutral"}>{u.role}</Badge>
                          </Td>
                          <Td>
                            {isOwner && u.id !== user.id && (
                              <Form action={removeUser}>
                                <input type="hidden" name="id" value={u.id} />
                                <button className="text-sm text-red-700 hover:underline">Remove</button>
                              </Form>
                            )}
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                  {isOwner && (
                    <CardBody className="border-t border-line">
                      <Form action={addUser} className="grid gap-2 sm:grid-cols-2">
                        <Input name="name" placeholder="Name" required />
                        <Input name="email" type="email" placeholder="Email" required />
                        <Input name="password" type="password" placeholder="Password (8+)" required minLength={8} />
                        <Select name="role" defaultValue="staff">
                          <option value="staff">staff</option>
                          <option value="rider">rider</option>
                          <option value="owner">owner</option>
                        </Select>
                        <Input name="phone" placeholder="Phone (optional)" />
                        <Input name="chatwootAgentId" type="number" placeholder="Chatwoot agent id (optional)" />
                        <Button type="submit" className="sm:col-span-2">
                          Add user
                        </Button>
                      </Form>
                    </CardBody>
                  )}
                </Card>
                <p className="text-xs text-ink-400">
                  AI: {ai.llmAvailable ? `${ai.provider} / ${ai.llmModel}` : "no LLM key"} · embeddings: {ai.embeddingModel}. Keys live in <code>.env</code>; see{" "}
                  <Link className="underline" href="/settings/workflows">
                    workflow runs
                  </Link>{" "}
                  for automation health.
                </p>
              </div>
            </div>
          </>
        );
      }}
    </Loaded>
  );
}
