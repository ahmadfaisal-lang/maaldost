import { useEffect, useRef, useState } from "react";
import { Form } from "@/components/form";
import { Button, Card, CardBody, CardHeader, Notice, PageHeader } from "@/components/ui";
import { startWhatsAppSession } from "@/lib/actions";
import { api } from "@/lib/api";
import { Loaded, useView } from "@/lib/data";
import { useTitle } from "@/lib/title";

interface View {
  status: { status: string; reachable: boolean; engine?: string; me?: { id?: string; pushName?: string } };
  qr: string | null;
  session: string;
}

/** WhatsApp rotates the QR about every 20 s, so poll faster than that. */
const POLL_MS = 5_000;
/**
 * A QR nobody scans expires after a couple of minutes and the session ends FAILED. While this page is open we
 * ask for a fresh one by ourselves, a few times per visit (about 12 minutes of QR), then leave it to the button.
 */
const MAX_AUTO_RESTARTS = 5;
/** Minimum gap between automatic attempts (a restart takes a few seconds to show up as SCAN_QR_CODE). */
const RETRY_GAP_MS = 20_000;

export default function WhatsAppPage() {
  useTitle("WhatsApp connection");
  const view = useView<View>("whatsapp");
  const status = view.data?.status.status;
  const reachable = view.data?.status.reachable ?? false;
  const working = status === "WORKING";
  const [autoRestarts, setAutoRestarts] = useState(0);
  const lastAttempt = useRef(0);

  // refresh the QR / status until linked
  useEffect(() => {
    if (working || !view.data) return;
    const t = setInterval(view.reload, POLL_MS);
    return () => clearInterval(t);
  }, [working, view.data, view.reload]);

  // expired or stopped: get a new QR without making the owner click (checked on every refresh)
  useEffect(() => {
    if (!reachable || (status !== "FAILED" && status !== "STOPPED")) return;
    if (autoRestarts >= MAX_AUTO_RESTARTS || Date.now() - lastAttempt.current < RETRY_GAP_MS) return;
    lastAttempt.current = Date.now();
    api("/api/whatsapp/start", { method: "POST" })
      .catch(() => {})
      .finally(() => {
        setAutoRestarts((n) => n + 1);
        setTimeout(view.reload, 2_000);
      });
  }, [view.data, status, reachable, autoRestarts, view.reload]);

  const gaveUp = autoRestarts >= MAX_AUTO_RESTARTS;
  // a click means someone is at the screen again: allow a fresh round of automatic QRs
  async function newQr(fd: FormData) {
    setAutoRestarts(0);
    lastAttempt.current = Date.now();
    await startWhatsAppSession(fd);
  }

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
                {s.status === "SCAN_QR_CODE" && (
                  <Notice title="Scan the QR code to connect">
                    On the spare phone: WhatsApp → Settings → Linked devices → Link a device, then point the camera at the QR. If it expires, a
                    new one appears here by itself.
                  </Notice>
                )}
                {s.reachable && s.status === "STARTING" && <Notice title="Starting…">A QR code will appear in a few seconds.</Notice>}
                {s.reachable && (s.status === "STOPPED" || s.status === "FAILED") && (
                  <Form action={newQr}>
                    {gaveUp ? (
                      <Notice title={s.status === "FAILED" ? "QR code expired" : "Session stopped"}>
                        Nobody scanned the QR in time. Click below for a new one, then scan it within a minute or two.
                      </Notice>
                    ) : (
                      <Notice title="Getting a new QR code…">
                        {s.status === "FAILED" ? "The last QR expired before it was scanned." : "The session was stopped."} A new one is on its way.
                      </Notice>
                    )}
                    <Button className="mt-3" type="submit">
                      Get a new QR code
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
              <CardHeader title="QR code" description="Refreshes every 5 seconds." />
              <CardBody className="flex flex-col items-center gap-3">
                {qr ? (
                  <img src={qr} alt="WhatsApp QR code" className="h-64 w-64 rounded-lg border border-line bg-white p-2" />
                ) : (
                  <div className="flex h-64 w-64 items-center justify-center rounded-lg border border-dashed border-line text-center text-sm text-ink-400">
                    {s.status === "WORKING" ? "Already linked" : s.reachable && !gaveUp ? "Preparing a QR code…" : "No QR right now"}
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
