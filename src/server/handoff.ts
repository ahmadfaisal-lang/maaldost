/** Hand a conversation to a human: private note + labels + status open (+ assign). */
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { aiInteractions, areas, farmers, handoffs, users, type HandoffReason } from "@/db/schema";
import { chatwoot } from "@/lib/chatwoot";
import { config } from "@/lib/config";
import { isOpenNow, openingText } from "@/lib/hours";
import { templates } from "@/lib/templates";
import { getDealer } from "./dealers";

export const REASON_LABELS: Record<HandoffReason, string[]> = {
  asked_for_human: ["needs-human"],
  animal_health: ["needs-human", "animal-health"],
  complaint: ["needs-human", "complaint"],
  out_of_scope: ["needs-human"],
  low_confidence: ["needs-human"],
  payment_issue: ["needs-human", "payment"],
};

const REASON_TEXT: Record<HandoffReason, string> = {
  asked_for_human: "Farmer asked for a person",
  animal_health: "⚠️ Possible animal health issue — vet/human needed. Bot must not advise.",
  complaint: "Complaint",
  out_of_scope: "Outside feed/orders",
  low_confidence: "Bot unsure / error",
  payment_issue: "Payment problem",
};

export async function performHandoff(
  dealerId: string,
  p: { conversationId: number; farmerId?: string | null; reason: HandoffReason; summary: string; messageId?: string | null; dryRun?: boolean },
) {
  const dealer = await getDealer(dealerId);
  const open = isOpenNow(dealer.businessHours, new Date(), config.tz);
  const opening = openingText(dealer.businessHours, new Date(), config.tz);
  const dryRun = p.dryRun ?? config.dryRun;

  let farmerLine = "";
  if (p.farmerId) {
    const [f] = await db.select().from(farmers).where(eq(farmers.id, p.farmerId)).limit(1);
    if (f) {
      const area = f.areaId ? (await db.select().from(areas).where(eq(areas.id, f.areaId)).limit(1))[0] : null;
      farmerLine = `\nFarmer: ${f.name ?? "(name unknown)"} · ${f.phone}${f.village ? ` · ${f.village}` : ""}${area ? ` · area ${area.name}` : ""}`;
    }
  }
  // Riders don't take chats. Assign to the first staff member (then owner) who has a Chatwoot agent id.
  const staff = await db
    .select()
    .from(users)
    .where(and(eq(users.dealerId, dealerId), inArray(users.role, ["owner", "staff"])));
  const assigneeId = staff.find((s) => s.chatwootAgentId && s.role === "staff")?.chatwootAgentId ?? staff.find((s) => s.chatwootAgentId)?.chatwootAgentId ?? undefined;

  const note = `🤝 Handoff: ${REASON_TEXT[p.reason]}${farmerLine}\nSummary: ${p.summary || "-"}${p.reason === "animal_health" && dealer.vetPhone ? `\nVet: ${dealer.vetName ?? ""} ${dealer.vetPhone}` : ""}`;

  const results: Record<string, boolean> = {};
  if (!dryRun && config.chatwoot.configured) {
    results.note = (await chatwoot.privateNote(p.conversationId, note)).ok;
    results.labels = (await chatwoot.addLabels(p.conversationId, REASON_LABELS[p.reason])).ok;
    results.open = (await chatwoot.toggleStatus(p.conversationId, "open")).ok;
    if (assigneeId) results.assigned = (await chatwoot.assign(p.conversationId, { assigneeId })).ok;
  }

  const [h] = await db
    .insert(handoffs)
    .values({ dealerId, farmerId: p.farmerId ?? null, chatwootConversationId: p.conversationId, reason: p.reason, summary: p.summary.slice(0, 2000), dryRun })
    .returning();

  if (p.messageId) {
    await db.update(aiInteractions).set({ handoff: true, handoffReason: p.reason }).where(eq(aiInteractions.chatwootMessageId, p.messageId));
  }

  const say =
    p.reason === "animal_health"
      ? templates.handoffHealth({ vetName: dealer.vetName, vetPhone: dealer.vetPhone })
      : p.reason === "asked_for_human"
        ? templates.handoffHuman({ isOpenNow: open, openingText: opening })
        : `${templates.handoffGeneric()}${open ? "" : ` ${opening}`}`;

  return { handoffId: h.id, reason: p.reason, labels: REASON_LABELS[p.reason], isOpenNow: open, chatwoot: results, dryRun, say };
}
