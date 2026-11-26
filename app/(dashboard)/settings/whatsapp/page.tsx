import { Button, Card, CardBody, CardHeader, Notice, PageHeader } from "@/components/ui";
import { Flash } from "@/components/flash";
import { config } from "@/lib/config";
import { waha } from "@/lib/waha";
import { startWhatsAppSession } from "../../actions";
import { QrRefresher } from "./qr-refresher";

export const metadata = { title: "WhatsApp connection" };
export const dynamic = "force-dynamic";

export default async function WhatsAppPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const sp = await searchParams;
  const s = await waha.sessionStatus();
  const qr = s.status === "SCAN_QR_CODE" ? await waha.qr() : null;
  return (
    <>
      <PageHeader title="WhatsApp connection" description={`WAHA session "${config.waha.session}". Link the shop's spare WhatsApp number (not your personal one).`} />
      <Flash msg={sp.msg} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Status" />
          <CardBody className="space-y-4">
            {!s.reachable && <Notice tone="red" title="WAHA unreachable">Start the stack with <code>docker compose up -d</code> and check WAHA_URL / WAHA_API_KEY.</Notice>}
            {s.status === "WORKING" && (
              <Notice tone="green" title="Connected">
                Linked as {s.me?.pushName ?? ""} {s.me?.id?.split("@")[0]}. The bot is live.
              </Notice>
            )}
            {s.status === "SCAN_QR_CODE" && <Notice title="WhatsApp not connected: scan the QR code">On the spare phone: WhatsApp → Settings → Linked devices → Link a device.</Notice>}
            {(s.status === "STOPPED" || s.status === "FAILED") && (
              <form action={startWhatsAppSession}>
                <Notice title={`Session ${s.status.toLowerCase()}`}>
                  Run <code>pnpm setup:waha</code> once (creates the session and the Chatwoot app), or start it here.
                </Notice>
                <Button className="mt-3" type="submit">
                  Start session
                </Button>
              </form>
            )}
            <div className="text-sm text-ink-600">
              Raw status: <code>{s.status}</code>
              {"engine" in s && s.engine ? ` · engine ${s.engine}` : ""}
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="QR code" description="Refreshes every 15 seconds." />
          <CardBody className="flex flex-col items-center gap-3">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`data:${qr.mimetype};base64,${qr.data}`} alt="WhatsApp QR code" className="h-64 w-64 rounded-lg border border-line bg-white p-2" />
            ) : (
              <div className="flex h-64 w-64 items-center justify-center rounded-lg border border-dashed border-line text-center text-sm text-ink-400">{s.status === "WORKING" ? "Already linked" : "No QR right now"}</div>
            )}
            <QrRefresher active={s.status !== "WORKING"} />
          </CardBody>
        </Card>
      </div>
    </>
  );
}
