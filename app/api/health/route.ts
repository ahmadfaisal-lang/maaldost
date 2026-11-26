import { NextResponse, type NextRequest } from "next/server";
import { serviceHealth } from "@/server/health";

export const dynamic = "force-dynamic";

/** ?live=1 -> liveness only (used by the Docker healthcheck). Otherwise reports every service. */
export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get("live")) return NextResponse.json({ ok: true });
  const h = await serviceHealth();
  return NextResponse.json(h, { status: h.ok ? 200 : 503 });
}
