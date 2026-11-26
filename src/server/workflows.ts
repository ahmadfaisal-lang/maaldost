/** Fire n8n webhooks for event-driven workflows, and record workflow runs. */
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { workflowRuns } from "@/db/schema";
import { config } from "@/lib/config";
import { httpJson } from "@/lib/http";

export type WorkflowEvent = "order-confirmed" | "order-status-changed" | "payment-claimed" | "payment-verified" | "price-broadcast";

/** Fire-and-forget (awaited with a short timeout so errors are logged, never thrown). */
export async function notifyWorkflow(event: WorkflowEvent, payload: Record<string, unknown>) {
  const url = config.n8n.webhook(`maaldost-${event}`);
  const r = await httpJson(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-internal-key": config.internalApiKey },
    body: JSON.stringify({ event, ...payload, dryRun: config.dryRun || payload.dryRun === true }),
    timeoutMs: 5000,
  });
  if (!r.ok) {
    console.warn(`[workflow] ${event} webhook not delivered (${r.status}): ${r.error ?? ""}`);
    await db
      .insert(workflowRuns)
      .values({ name: event, trigger: "webhook", status: "error", input: payload, error: `n8n webhook not delivered: ${r.status} ${r.error ?? ""}`.slice(0, 500), finishedAt: new Date() })
      .catch(() => {});
  }
  return r.ok;
}

export async function recordRun(p: {
  id?: string;
  name: string;
  trigger?: "schedule" | "webhook" | "manual";
  status: "running" | "ok" | "error";
  input?: unknown;
  output?: unknown;
  error?: string | null;
  executionId?: string | null;
  dealerId?: string | null;
}) {
  if (p.id) {
    const [row] = await db
      .update(workflowRuns)
      .set({
        status: p.status,
        output: p.output ?? undefined,
        error: p.error ?? undefined,
        finishedAt: p.status === "running" ? undefined : new Date(),
      })
      .where(eq(workflowRuns.id, p.id))
      .returning();
    if (row) return row;
  }
  const [row] = await db
    .insert(workflowRuns)
    .values({
      name: p.name,
      trigger: p.trigger ?? "manual",
      status: p.status,
      input: p.input ?? null,
      output: p.output ?? null,
      error: p.error ?? null,
      executionId: p.executionId ?? null,
      dealerId: p.dealerId ?? null,
      finishedAt: p.status === "running" ? null : new Date(),
    })
    .returning();
  return row;
}

export async function listRuns(limit = 100) {
  return db.select().from(workflowRuns).orderBy(desc(workflowRuns.startedAt)).limit(limit);
}
