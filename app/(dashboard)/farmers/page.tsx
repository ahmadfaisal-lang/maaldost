import Link from "next/link";
import { db } from "@/db";
import { areas } from "@/db/schema";
import { eq } from "drizzle-orm";
import { Badge, Button, Card, CardBody, CardHeader, Empty, Field, Input, PageHeader, SampleBadge, Select, Table, Td, Th } from "@/components/ui";
import { Flash } from "@/components/flash";
import { ago, money } from "@/lib/format";
import { formatPhoneLocal } from "@/lib/phone";
import { getSessionCtx } from "@/server/http";
import { listFarmers } from "@/server/farmers";
import { saveFarmer } from "../actions";

export const metadata = { title: "Farmers" };

export default async function FarmersPage({ searchParams }: { searchParams: Promise<{ q?: string; area?: string; optIn?: string; balance?: string; msg?: string }> }) {
  const sp = await searchParams;
  const ctx = (await getSessionCtx())!;
  const areaList = await db.select().from(areas).where(eq(areas.dealerId, ctx.dealerId));
  const list = await listFarmers(ctx.dealerId, {
    q: sp.q,
    areaId: sp.area || undefined,
    optIn: (sp.optIn as "reminders") || undefined,
    balance: (sp.balance as "owing") || undefined,
  });
  return (
    <>
      <PageHeader title="Farmers" description="Everyone who has messaged on WhatsApp or been added by staff." />
      <Flash msg={sp.msg} />
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <Card>
          <CardBody className="border-b border-line">
            <form className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto_auto]">
              <Input name="q" placeholder="Search name, phone, village" defaultValue={sp.q} />
              <Select name="area" defaultValue={sp.area ?? ""}>
                <option value="">All areas</option>
                {areaList.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
              <Select name="optIn" defaultValue={sp.optIn ?? ""}>
                <option value="">Any opt-in</option>
                <option value="reminders">Reminders on</option>
                <option value="price">Price updates on</option>
                <option value="none">No opt-in</option>
              </Select>
              <Select name="balance" defaultValue={sp.balance ?? ""}>
                <option value="">Any balance</option>
                <option value="owing">Owing</option>
                <option value="clear">Clear</option>
              </Select>
              <Button type="submit" variant="secondary">
                Filter
              </Button>
            </form>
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
                  <Th>Opt-ins</Th>
                  <Th>Last message</Th>
                </tr>
              </thead>
              <tbody>
                {list.map((f) => (
                  <tr key={f.id} className="hover:bg-paper/50">
                    <Td>
                      <Link href={`/farmers/${f.id}`} className="font-medium text-brand hover:underline">
                        {f.name ?? "(no name)"}
                      </Link>{" "}
                      {f.isSample && <SampleBadge />}
                      <div className="text-xs text-ink-400">{formatPhoneLocal(f.phone)}</div>
                    </Td>
                    <Td>{f.areaName ?? f.village ?? "-"}</Td>
                    <Td className="tabular">{f.herdCount || "-"}</Td>
                    <Td className="tabular">{f.balance > 0 ? <span className="font-medium text-red-800">{money(f.balance)}</span> : money(f.balance)}</Td>
                    <Td className="space-x-1">
                      {f.optedOutAt ? <Badge tone="red">STOP</Badge> : null}
                      {f.optInReminders && <Badge tone="green">reminders</Badge>}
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
            <form action={saveFarmer} className="space-y-3">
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
            </form>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
