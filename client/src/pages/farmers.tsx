import { Pencil } from "lucide-react";
import { useSearchParams } from "react-router";
import { Form, GetForm } from "@/components/form";
import { Link } from "@/components/link";
import { ReminderSwitch } from "@/components/send-reminder";
import { Badge, Button, Card, CardBody, CardHeader, Empty, Field, Input, LinkButton, PageHeader, SampleBadge, Select, Table, Td, Th } from "@/components/ui";
import { saveFarmer } from "@/lib/actions";
import { Loaded, useView } from "@/lib/data";
import { useSession } from "@/lib/session";
import { useTitle } from "@/lib/title";
import type { Area, Farmer } from "@/lib/types";
import { ago, money } from "@shared/format";
import { formatPhoneLocal } from "@shared/phone";

type Row = Farmer & { areaName: string | null; herdCount: number; balance: number };

export default function FarmersPage() {
  useTitle("Farmers");
  const canEdit = useSession().user.role !== "rider";
  const [sp] = useSearchParams();
  const view = useView<{ areas: Area[]; farmers: Row[] }>("farmers");
  return (
    <Loaded view={view}>
      {({ areas: areaList, farmers: list }) => (
        <>
          <PageHeader title="Farmers" description="Everyone who has messaged on WhatsApp or been added by staff." />
          <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
            <Card className="min-w-0">
              <CardBody className="border-b border-line">
                <GetForm className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto_auto]">
                  <Input name="q" placeholder="Search name, phone, village" defaultValue={sp.get("q") ?? ""} />
                  <Select name="area" defaultValue={sp.get("area") ?? ""}>
                    <option value="">All areas</option>
                    {areaList.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </Select>
                  <Select name="optIn" defaultValue={sp.get("optIn") ?? ""}>
                    <option value="">Any opt-in</option>
                    <option value="reminders">Reminders on</option>
                    <option value="price">Price updates on</option>
                    <option value="none">No opt-in</option>
                  </Select>
                  <Select name="balance" defaultValue={sp.get("balance") ?? ""}>
                    <option value="">Any balance</option>
                    <option value="owing">Owing</option>
                    <option value="clear">Clear</option>
                  </Select>
                  <Button type="submit" variant="secondary">
                    Filter
                  </Button>
                </GetForm>
              </CardBody>
              {list.length === 0 ? (
                <Empty title="No farmers match" />
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>Farmer</Th>
                      <Th>Area</Th>
                      <Th>Herd</Th>
                      <Th>Balance</Th>
                      <Th>Reminders</Th>
                      <Th>Last message</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((f) => (
                      <tr key={f.id} className="hover:bg-paper/50">
                        <Td>
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <Link href={`/farmers/${f.id}`} className="font-medium text-brand hover:underline">
                                {f.name ?? "(no name)"}
                              </Link>{" "}
                              {f.isSample && <SampleBadge />}
                              <div className="text-xs whitespace-nowrap text-ink-400">{formatPhoneLocal(f.phone)}</div>
                            </div>
                            {canEdit && (
                              <LinkButton href={`/farmers/${f.id}?edit=1`} variant="secondary" className="px-3 py-1.5" aria-label={`edit ${f.name ?? f.phone}`}>
                                <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
                              </LinkButton>
                            )}
                          </div>
                        </Td>
                        <Td>{f.areaName ?? f.village ?? "-"}</Td>
                        <Td className="tabular">{f.herdCount || "-"}</Td>
                        <Td className="tabular">{f.balance > 0 ? <span className="font-medium text-red-800">{money(f.balance)}</span> : money(f.balance)}</Td>
                        <Td className="space-x-1">
                          {f.optedOutAt ? <Badge tone="red">STOP</Badge> : <ReminderSwitch farmerId={f.id} name={f.name ?? formatPhoneLocal(f.phone)} on={f.optInReminders} />}
                          {f.optInPriceUpdates && <Badge tone="blue">prices</Badge>}
                        </Td>
                        <Td className="text-ink-600">{ago(f.lastMessageAt)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
            <Card className="self-start">
              <CardHeader title="Add farmer" />
              <CardBody>
                <Form action={saveFarmer} className="space-y-3">
                  <Field label="WhatsApp number">
                    <Input name="phone" required placeholder="0300 1234567" />
                  </Field>
                  <Field label="Name">
                    <Input name="name" />
                  </Field>
                  <Field label="Village">
                    <Input name="village" />
                  </Field>
                  <Field label="Area">
                    <Select name="areaId">
                      <option value="">-</option>
                      {areaList.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Credit limit (Rs)">
                    <Input name="creditLimit" type="number" min={0} defaultValue={0} />
                  </Field>
                  <Button type="submit">Add farmer</Button>
                </Form>
              </CardBody>
            </Card>
          </div>
        </>
      )}
    </Loaded>
  );
}
