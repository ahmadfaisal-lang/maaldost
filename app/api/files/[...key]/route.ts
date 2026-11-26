import { NextResponse, type NextRequest } from "next/server";
import { storage } from "@/lib/storage";
import { getSessionCtx } from "@/server/http";

/** Uploaded files (payment proofs, voice notes, docs). Staff only. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ key: string[] }> }) {
  if (!(await getSessionCtx())) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { key } = await params;
  const f = await storage().get(key.join("/"));
  if (!f) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new NextResponse(f.data as unknown as BodyInit, { headers: { "content-type": f.mimeType, "cache-control": "private, max-age=3600" } });
}
