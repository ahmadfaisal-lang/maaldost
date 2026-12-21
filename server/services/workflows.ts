/** Fire n8n webhooks for event-driven workflows, and record workflow runs. */
import { WorkflowRunModel, type WorkflowRun } from "../db/models";
import { config } from "../lib/config";
import { httpJson } from "../lib/http";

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
    await WorkflowRunModel.create({
      name: event,
      trigger: "webhook",
      status: "error",
      input: payload,
      error: `n8n webhook not delivered: ${r.status} ${r.error ?? ""}`.slice(0, 500),
      finishedAt: new Date(),
    }).catch(() => {});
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
    const set: Record<string, unknown> = { status: p.status };
    if (p.output !== undefined) set.output = p.output;
    if (p.error !== undefined && p.error !== null) set.error = p.error;
    if (p.status !== "running") set.finishedAt = new Date();
    const row = await WorkflowRunModel.findByIdAndUpdate(p.id, { $set: set }, { returnDocument: "after" }).lean<WorkflowRun>();
    if (row) return row;
  }
  const row = await WorkflowRunModel.create({
    name: p.name,
    trigger: p.trigger ?? "manual",
    status: p.status,
    input: p.input ?? null,
    output: p.output ?? null,
    error: p.error ?? null,
    executionId: p.executionId ?? null,
    dealerId: p.dealerId ?? null,
    finishedAt: p.status === "running" ? null : new Date(),
  });
  return row.toObject() as unknown as WorkflowRun;
}

export async function listRuns(limit = 100) {
  return WorkflowRunModel.find().sort({ startedAt: -1 }).limit(limit).lean<WorkflowRun[]>();
}
