import { Card, CardBody, CardHeader, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { Donut, HBar, OrdersChart } from "@/components/charts";
import { getSessionCtx } from "@/server/http";
import { aiBreakdown, ordersPerDay, topProducts, topQueries, zeroResultQueries } from "@/server/analytics";

export const metadata = { title: "Analytics" };

export default async function AnalyticsPage() {
  const ctx = (await getSessionCtx())!;
  const [perDay, top, ai, zero, queries] = await Promise.all([
    ordersPerDay(ctx.dealerId, 30),
    topProducts(ctx.dealerId, 30),
    aiBreakdown(ctx.dealerId, 30),
    zeroResultQueries(ctx.dealerId, 30),
    topQueries(ctx.dealerId, 30),
  ]);
  return (
    <>
      <PageHeader title="Analytics" description="Last 30 days." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="lg:col-span-2">
          <CardHeader title="Orders & revenue per day" />
          <CardBody>
            <OrdersChart data={perDay} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Top products (bags)" />
          <CardBody>{top.length ? <HBar data={top.map((t) => ({ name: t.name.replace(" (sample)", ""), value: Number(t.bags) }))} /> : <Empty title="No orders yet" />}</CardBody>
        </Card>
        <Card>
          <CardHeader title="Chats handled: AI vs human" />
          <CardBody className="grid grid-cols-2 gap-2">
            <Donut data={ai.handled} />
            <Donut data={ai.inputs.map((i) => ({ name: i.name, value: i.value }))} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Intents" />
          <CardBody>{ai.intents.length ? <HBar data={ai.intents} /> : <Empty title="No chats yet" />}</CardBody>
        </Card>
        <Card>
          <CardHeader title="Handoff reasons" />
          <CardBody>{ai.handoffReasons.length ? <HBar data={ai.handoffReasons} height={200} /> : <Empty title="No handoffs yet" />}</CardBody>
        </Card>
        <Card>
          <CardHeader title="Search queries with no results" description="Add products, FAQs or glossary terms for these." />
          {zero.length === 0 ? (
            <Empty title="None. Every search found something." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Query</Th>
                  <Th>Times</Th>
                </tr>
              </thead>
              <tbody>
                {zero.map((z) => (
                  <tr key={z.query}>
                    <Td>{z.query}</Td>
                    <Td className="tabular">{Number(z.n)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        <Card>
          <CardHeader title="Top search queries" />
          <Table>
            <thead>
              <tr>
                <Th>Query</Th>
                <Th>Top result</Th>
                <Th>Times</Th>
              </tr>
            </thead>
            <tbody>
              {queries.map((q) => (
                <tr key={q.query}>
                  <Td>{q.query}</Td>
                  <Td className="text-ink-600">{q.top ?? "-"}</Td>
                  <Td className="tabular">{Number(q.n)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>
    </>
  );
}
