import { Badge } from "@/components/ui";

const tone = {
  draft: "gray",
  confirmed: "blue",
  dispatched: "wheat",
  delivered: "green",
  cancelled: "red",
  unpaid: "gray",
  claimed: "wheat",
  partial: "blue",
  paid: "green",
  verified: "green",
  rejected: "red",
  queued: "gray",
  sent: "green",
  skipped: "gray",
  failed: "red",
  sending: "wheat",
  done: "green",
  stopped: "red",
  running: "blue",
  ok: "green",
  error: "red",
  ready: "green",
  processing: "wheat",
} as const;

type Tone = (typeof tone)[keyof typeof tone];

export function StatusBadge({ status }: { status: string }) {
  const t = (tone as Record<string, Tone | undefined>)[status];
  return <Badge tone={t ?? "neutral"}>{status}</Badge>;
}
