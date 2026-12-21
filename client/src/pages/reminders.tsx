import { Link } from "@/components/link";
import { StatusBadge } from "@/components/order-status";
import { Card, CardHeader, Empty, Notice, PageHeader, Stat, Table, Td, Th } from "@/components/ui";
import { Loaded, useView } from "@/lib/data";
import { useTitle } from "@/lib/title";
import type { CapStatus } from "@/lib/types";
import { dateTime } from "@shared/format";

interface Row {
  r: { id: string; farmerId: string; type: string; text: string; status: string; createdAt: string; sentAt: string | null };
  name: string | null;
  phone: string | null;
}

export default function RemindersPage() {
  useTitle("Reminders");
  const view = useView<{ rows: Row[]; cap: CapStatus }>("reminders");
  return (
    <Loaded view={view}>
      {({ rows, cap }) => (
        <>
          <PageHeader
            title="Reminders"
            description="Reorder reminders (daily 09:00) and credit reminders (Monday 10:00) from n8n. Only opted-in farmers, max once per 5 / 7 days, and STOP stops them instantly."
          />
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat tone="brand" label="Sent today" value={`${cap.sentToday} / ${cap.limit}`} sub="daily outbound cap" />
            <Stat label="Remaining today" value={cap.remaining} />
            <Stat label="Gap between messages" value={`${cap.minGapSeconds}–${cap.maxGapSeconds}s`} sub="random, enforced in n8n" />
            <Stat tone="wheat" label="Queued" value={rows.filter((r) => r.r.status === "queued").length} />
          </div>
          <Notice tone="blue" className="mb-5">
            Messages only go to farmers who opted in and have messaged the shop before (WhatsApp ban-risk rules). Run the <b>reorder-reminders</b> workflow manually in n8n to test.
          </Notice>
          <Card>
            <CardHeader title="Queue & history" />
            {rows.length === 0 ? (
              <Empty title="No reminders yet">They appear after the n8n workflows run.</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Created</Th>
                    <Th>Farmer</Th>
                    <Th>Type</Th>
                    <Th>Message</Th>
                    <Th>Status</Th>
                    <Th>Sent</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ r, name, phone }) => (
                    <tr key={r.id}>
                      <Td className="text-ink-600">{dateTime(r.createdAt)}</Td>
                      <Td>
                        <Link className="text-brand hover:underline" href={`/farmers/${r.farmerId}`}>
                          {name ?? phone}
                        </Link>
                      </Td>
                      <Td>{r.type}</Td>
                      <Td className="max-w-md whitespace-pre-line text-sm">{r.text}</Td>
                      <Td>
                        <StatusBadge status={r.status} />
                      </Td>
                      <Td className="text-ink-600">{dateTime(r.sentAt)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </>
      )}
    </Loaded>
  );
}
