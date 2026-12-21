import { useEffect } from "react";
import { Form } from "@/components/form";
import { Button, Card, CardBody, CardHeader, Notice, PageHeader } from "@/components/ui";
import { startWhatsAppSession } from "@/lib/actions";
import { Loaded, useView } from "@/lib/data";
import { useTitle } from "@/lib/title";

interface View {
  status: { status: string; reachable: boolean; engine?: string; me?: { id?: string; pushName?: string } };
  qr: string | null;
  session: string;
}

export default function WhatsAppPage() {
  useTitle("WhatsApp connection");
  const view = useView<View>("whatsapp");
  const working = view.data?.status.status === "WORKING";
  // refresh the QR / status every 15 s until linked
  useEffect(() => {
    if (working || !view.data) return;
    const t = setInterval(view.reload, 15_000);
    return () => clearInterval(t);
  }, [working, view.data, view.reload]);
  return (
    <Loaded view={view}>
      {({ status: s, qr, session }) => (
        <>
          <PageHeader title="WhatsApp connection" description={`WAHA session "${session}". Link the shop's spare WhatsApp number (not your personal one).`} />
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Status" />
              <CardBody className="space-y-4">
                {!s.reachable && (
                  <Notice tone="red" title="WAHA unreachable">
                    Start the stack with <code>docker compose up -d</code> and check WAHA_URL / WAHA_API_KEY.
                  </Notice>
                )}
                {s.status === "WORKING" && (
                  <Notice tone="green" title="Connected">
                    Linked as {s.me?.pushName ?? ""} {s.me?.id?.split("@")[0]}. The bot is live.
                  </Notice>
                )}
                {s.status === "SCAN_QR_CODE" && <Notice title="WhatsApp not connected: scan the QR code">On the spare phone: WhatsApp → Settings → Linked devices → Link a device.</Notice>}
                {(s.status === "STOPPED" || s.status === "FAILED") && (
                  <Form action={startWhatsAppSession}>
                    <Notice title={`Session ${s.status.toLowerCase()}`}>
                      Run <code>pnpm setup:waha</code> once (creates the session and the Chatwoot app), or start it here.
                    </Notice>
                    <Button className="mt-3" type="submit">
                      Start session
                    </Button>
                  </Form>
                )}
                <div className="text-sm text-ink-600">
                  Raw status: <code>{s.status}</code>
                  {s.engine ? ` · engine ${s.engine}` : ""}
                </div>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="QR code" description="Refreshes every 15 seconds." />
              <CardBody className="flex flex-col items-center gap-3">
                {qr ? (
                  <img src={qr} alt="WhatsApp QR code" className="h-64 w-64 rounded-lg border border-line bg-white p-2" />
                ) : (
                  <div className="flex h-64 w-64 items-center justify-center rounded-lg border border-dashed border-line text-center text-sm text-ink-400">
                    {s.status === "WORKING" ? "Already linked" : "No QR right now"}
                  </div>
                )}
                {s.status !== "WORKING" && <span className="text-xs text-ink-400">Auto-refreshing…</span>}
              </CardBody>
            </Card>
          </div>
        </>
      )}
    </Loaded>
  );
}
