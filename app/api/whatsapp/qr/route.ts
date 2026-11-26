import { NextResponse } from "next/server";
import { waha } from "@/lib/waha";
import { withSession } from "@/server/http";

export const GET = withSession(async () => {
  const qr = await waha.qr();
  if (!qr) return NextResponse.json({ ok: false, error: "No QR available (already connected or session not started)" }, { status: 404 });
  return new NextResponse(Buffer.from(qr.data, "base64") as unknown as BodyInit, { headers: { "content-type": qr.mimetype, "cache-control": "no-store" } });
});
