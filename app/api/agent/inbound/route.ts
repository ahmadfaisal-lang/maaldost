import { NextResponse } from "next/server";
import { handleInbound } from "@/server/agent";
import { withInternal } from "@/server/http";

/** Chatwoot agent-bot event (forwarded by n8n) -> filter, dedupe, context, media, hard rules. */
export const POST = withInternal(async (req) => {
  const raw = await req.json().catch(() => ({}));
  const result = await handleInbound(raw);
  return NextResponse.json(result);
});
