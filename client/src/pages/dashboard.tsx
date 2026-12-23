import { Link } from "@/components/link";
import { StatusBadge } from "@/components/order-status";
import { Card, CardBody, CardHeader, Empty, LinkButton, Notice, PageHeader, Stat, Table, Td, Th } from "@/components/ui";
import { Loaded, useApi, useView } from "@/lib/data";
import { useSession } from "@/lib/session";
import { useTitle } from "@/lib/title";
import type { Kpis, OrderRow, ServiceHealth } from "@/lib/types";
import { ago, money } from "@shared/format";

function Health() {
  const { data: h } = useApi<ServiceHealth>("/api/views/health");
  if (!h) return <Card className="p-5 text-sm text-ink-400">Checking services…</Card>;
  return (
    <Card>
      <CardHeader title="System status" description="Every service degrades gracefully; the bot hands chats to staff when something is down." />
      <CardBody className="grid gap-2 sm:grid-cols-2">
        {Object.entries(h.services).map(([k, s]) => (
          <div key={k} className="flex items-start gap-2 text-sm">
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${s.ok ? "bg-emerald-500" : "bg-amber-500"}`} />
            <span>
              <span className="font-medium capitalize">{k}</span>: <span className="text-ink-600">{s.label}</span>
            </span>
          </div>
        ))}
      </CardBody>
    </Card>
  );
}

export default function DashboardPage() {
  useTitle("Dashboard");
  const isRider = useSession().user.role === "rider";
  const view = useView<{ today: Kpis; week: Kpis; latest: OrderRow[]; sample: boolean }>("dashboard");
  return (
    <Loaded view={view}>
      {({ today, week, latest, sample }) => (
        <>
          <PageHeader
            title="Dashboard"
            description="Today and the last 7 days at a glance."
            actions={
              !isRider && (
                <>
                  <LinkButton href="/orders?new=1">New order</LinkButton>
                  <LinkButton href="/search-tester" variant="secondary">
                    Search tester
                  </LinkButton>
                </>
              )
            }
          />
          {sample && !isRider && (
            <Notice title="Ration rules are still SAMPLE values" className="mb-5">
              The bot adds “Ye aam andaza hai, dealer se confirm kar lein.” to every ration answer until you edit them.{" "}
              <Link className="underline" href="/ration-rules">
                Review ration rules
              </Link>
            </Notice>
          )}
          <div className={`grid grid-cols-2 gap-3 ${isRider ? "lg:grid-cols-3" : "lg:grid-cols-4"}`}>
            <Stat tone="brand" label="Orders today" value={today.orders} sub={`${week.orders} in 7 days`} />
            <Stat label="Bags today" value={today.bags} sub={`${week.bags} in 7 days`} />
            {!isRider && (
              <>
                <Stat label="Revenue today" value={money(today.revenue)} sub={`${money(week.revenue)} in 7 days`} />
                <Stat tone="wheat" label="Pending payments" value={today.pendingPayments} sub={money(today.pendingAmount)} />
              </>
            )}
            <Stat label="AI-handled (7d)" value={week.aiHandledPct === null ? "-" : `${week.aiHandledPct}%`} sub={`${week.chats} chats`} />
            <Stat label="Handoffs (7d)" value={week.handoffs} sub="to staff / vet" />
            <Stat label="Avg AI reply" value={week.avgAiReplySec === null ? "-" : `${week.avgAiReplySec}s`} sub="first reply, 7d" />
            <Stat label="Avg human reply" value={week.avgHumanReplyMin === null ? "-" : `${week.avgHumanReplyMin} min`} sub="after handoff, 7d" />
          </div>
          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader
                title="Latest orders"
                actions={
                  <LinkButton href="/orders" variant="ghost">
                    All orders
                  </LinkButton>
                }
              />
              {latest.length === 0 ? (
                <Empty title="No orders yet">Orders from WhatsApp and the dashboard appear here.</Empty>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>Order</Th>
                      <Th>Farmer</Th>
                      <Th>Bags</Th>
                      <Th>Total</Th>
                      <Th>Status</Th>
                      <Th>When</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {latest.map((o) => (
                      <tr key={o.id} className="hover:bg-paper/50">
                        <Td>
                          <Link href={`/orders/${o.id}`} className="font-medium text-brand hover:underline">
                            {o.code}
                          </Link>
                        </Td>
                        <Td>{o.farmerName ?? o.farmerPhone}</Td>
                        <Td className="tabular">{o.bags}</Td>
                        <Td className="tabular">{money(o.total)}</Td>
                        <Td>
                          <StatusBadge status={o.status} /> <StatusBadge status={o.paymentStatus} />
                        </Td>
                        <Td className="text-ink-600">{ago(o.createdAt)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
            <Health />
          </div>
        </>
      )}
    </Loaded>
  );
}
