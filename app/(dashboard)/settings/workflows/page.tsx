import { Card, CardHeader, Empty, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui";
import { StatusBadge } from "@/components/order-status";
import { dateTime } from "@/lib/format";
import { listRuns } from "@/server/workflows";

export const metadata = { title: "Workflow runs" };

export default async function WorkflowRunsPage() {
  const runs = await listRuns(150);
  const n8nPublic = process.env.N8N_PUBLIC_URL || `http://localhost:${process.env.N8N_PORT || 5678}`;
  return (
    <>
      <PageHeader title="Workflow runs" description="Every n8n workflow posts its start/end here. Open n8n for step-by-step executions." actions={<LinkButton href={`${n8nPublic}/home/executions`} target="_blank" variant="secondary">n8n executions</LinkButton>} />
      <Card>
        <CardHeader title="Latest runs" />
        {runs.length === 0 ? (
          <Empty title="No runs yet">Import the workflows (pnpm setup:n8n) and run one from n8n.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Started</Th>
                <Th>Workflow</Th>
                <Th>Trigger</Th>
                <Th>Status</Th>
                <Th>Output / error</Th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <Td className="whitespace-nowrap text-ink-600">{dateTime(r.startedAt)}</Td>
                  <Td className="font-medium">{r.name}</Td>
                  <Td>{r.trigger}</Td>
                  <Td>
                    <StatusBadge status={r.status} />
                  </Td>
                  <Td className="max-w-lg truncate font-mono text-xs text-ink-600">{r.error ?? (r.output ? JSON.stringify(r.output).slice(0, 200) : "")}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
