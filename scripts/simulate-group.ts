/**
 * Simulates a WhatsApp GROUP without phones: one Chatwoot contact "<id>@g.us" (like WAHA creates for a group)
 * and messages with WAHA's sender header "👥 *Name (923...@c.us)*". Same path as a real group message.
 *   pnpm tsx scripts/simulate-group.ts "Gaon Group" "Ali|+923001112222|binola khal ka rate?" "Bilal|+923003334444|meri 3 gaye 6 litre, kitni wanda?"
 */
import "./load-env";
import { conversationState, sendAsFarmer } from "./simulate-farmer";

const CW = (process.env.CHATWOOT_URL || "http://localhost:3001").replace(/\/$/, "");
const IDENT = process.env.CHATWOOT_INBOX_IDENTIFIER!;

async function main() {
  const [groupName, ...lines] = process.argv.slice(2);
  if (!groupName || !lines.length) throw new Error('usage: pnpm tsx scripts/simulate-group.ts "Group name" "Name|+92300...|message" [...]');
  const groupId = `120363${Date.now()}@g.us`;
  const res = await fetch(`${CW}/public/api/v1/inboxes/${IDENT}/contacts`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: `${groupName} (Group)`, identifier: groupId }),
  });
  const contact = await res.json();
  const conv = await (await fetch(`${CW}/public/api/v1/inboxes/${IDENT}/contacts/${contact.source_id}/conversations`, { method: "POST" })).json();
  console.log(`group conversation #${conv.id} (${groupId})`);
  for (const line of lines) {
    const [name, phone, ...rest] = line.split("|");
    const text = rest.join("|");
    await sendAsFarmer(contact.source_id, conv.id, `👥 *${name} (${phone.replace(/\D/g, "")}@c.us)*\n\n${text}`);
    console.log(`${name}: ${text}`);
    await new Promise((r) => setTimeout(r, Number(process.env.SIM_WAIT_MS || 15000)));
  }
  const s = await conversationState(conv.id);
  console.log(`\nstatus=${s.status} labels=${JSON.stringify(s.labels)}`);
  for (const m of s.messages) {
    const who = m.type === 0 ? "member" : m.private ? "note  " : m.type === 1 ? "bot   " : "system";
    console.log(`${who}: ${String(m.content ?? "").replace(/\n/g, " ⏎ ")}`);
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
