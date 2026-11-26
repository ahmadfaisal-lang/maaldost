import Link from "next/link";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { farmers, ledgerEntries } from "@/db/schema";
import { Button, Card, CardBody, CardHeader, Empty, Field, Input, PageHeader, Select, Stat, Table, Td, Th } from "@/components/ui";
import { Flash } from "@/components/flash";
import { ago, money, olderThanDays } from "@/lib/format";
import { getSessionCtx } from "@/server/http";
import { addLedgerEntryAction } from "../actions";

export const metadata = { title: "Credit ledger" };

export default async function LedgerPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const sp = await searchParams;
  const ctx = (await getSessionCtx())!;
  const rows = await db
    .select({
      f: farmers,
      balance: sql<number>`coalesce(sum(case when ${ledgerEntries.type} = 'debit' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end), 0)::int`,
      lastDebit: sql<Date | null>`max(case when ${ledgerEntries.type} = 'debit' then ${ledgerEntries.at} end)`,
      lastCredit: sql<Date | null>`max(case when ${ledgerEntries.type} = 'credit' then ${ledgerEntries.at} end)`,
    })
    .from(farmers)
    .leftJoin(ledgerEntries, and(eq(ledgerEntries.farmerId, farmers.id), eq(ledgerEntries.dealerId, ctx.dealerId)))
    .where(eq(farmers.dealerId, ctx.dealerId))
    .groupBy(farmers.id);
  const owing = rows.filter((r) => Number(r.balance) > 0).sort((a, b) => Number(b.balance) - Number(a.balance));
  const overdue = owing.filter((r) => olderThanDays(r.lastDebit, 7));
  const total = owing.reduce((s, r) => s + Number(r.balance), 0);
  return (
    <>
      <PageHeader title="Credit ledger (udhaar)" description="Debits = confirmed orders, credits = verified payments. Balance is what the farmer owes." />
      <Flash msg={sp.msg} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat tone="brand" label="Total outstanding" value={money(total)} />
        <Stat label="Farmers owing" value={owing.length} />
        <Stat tone="wheat" label="Overdue (> 7 days)" value={overdue.length} sub={money(overdue.reduce((s, r) => s + Number(r.balance), 0))} />
        <Stat label="Over credit limit" value={owing.filter((r) => Number(r.balance) > r.f.creditLimit).length} />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader title="Balances" />
          {owing.length === 0 ? (
            <Empty title="Nobody owes anything" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Farmer</Th>
                  <Th>Balance</Th>
                  <Th>Limit</Th>
                  <Th>Last order</Th>
                  <Th>Last payment</Th>
                  <Th>Reminders</Th>
                </tr>
              </thead>
              <tbody>
                {owing.map((r) => {
                  const isOverdue = overdue.includes(r);
                  return (
                    <tr key={r.f.id}>
                      <Td>
                        <Link className="font-medium text-brand hover:underline" href={`/farmers/${r.f.id}`}>
                          {r.f.name ?? r.f.phone}
                        </Link>
                      </Td>
                      <Td className={`tabular font-medium ${isOverdue ? "text-red-800" : ""}`}>
                        {money(Number(r.balance))} {isOverdue && <span className="text-xs">overdue</span>}
                      </Td>
                      <Td className="tabular">{money(r.f.creditLimit)}</Td>
                      <Td className="text-ink-600">{ago(r.lastDebit)}</Td>
                      <Td className="text-ink-600">{ago(r.lastCredit)}</Td>
                      <Td>{r.f.optedOutAt ? "STOP" : r.f.optInReminders ? "on" : "off"}</Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
        {ctx.role === "owner" && (
          <Card className="self-start">
            <CardHeader title="Add entry" description="Opening balances or corrections." />
            <CardBody>
              <form action={addLedgerEntryAction} className="space-y-3">
                <Field label="Farmer">
                  <Select name="farmerId" required>
                    {rows.map((r) => (
                      <option key={r.f.id} value={r.f.id}>
                        {r.f.name ?? r.f.phone}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Type">
                  <Select name="type" defaultValue="debit">
                    <option value="debit">Debit (farmer owes more)</option>
                    <option value="credit">Credit (farmer paid)</option>
                  </Select>
                </Field>
                <Field label="Amount (Rs)">
                  <Input name="amount" type="number" min={1} required />
                </Field>
                <Field label="Note">
                  <Input name="note" placeholder="Opening balance" />
                </Field>
                <Button type="submit">Add entry</Button>
              </form>
            </CardBody>
          </Card>
        )}
      </div>
    </>
  );
}
