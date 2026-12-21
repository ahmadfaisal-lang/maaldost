import { Donut, HBar, OrdersChart } from "@/components/charts";
import { Card, CardBody, CardHeader, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { Loaded, useView } from "@/lib/data";
import { useTitle } from "@/lib/title";

type NV = { name: string; value: number };
interface View {
  perDay: { day: string; orders: number; revenue: number }[];
  top: { name: string; bags: number; revenue: number }[];
  ai: { handled: NV[]; intents: NV[]; inputs: NV[]; handoffReasons: NV[] };
  zero: { query: string; n: number }[];
  queries: { query: string; n: number; top: string | null }[];
}

export default function AnalyticsPage() {
  useTitle("Analytics");
  const view = useView<View>("analytics");
  return (
    <Loaded view={view}>
      {({ perDay, top, ai, zero, queries }) => (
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
                <Donut data={ai.inputs} />
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Intents" />
              <CardBody>{ai.intents.length ? <HBar data={ai.intents as unknown as Record<string, unknown>[]} /> : <Empty title="No chats yet" />}</CardBody>
            </Card>
            <Card>
              <CardHeader title="Handoff reasons" />
              <CardBody>{ai.handoffReasons.length ? <HBar data={ai.handoffReasons as unknown as Record<string, unknown>[]} height={200} /> : <Empty title="No handoffs yet" />}</CardBody>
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
      )}
    </Loaded>
  );
}
