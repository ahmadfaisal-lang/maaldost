/**
 * WhatsApp group messages, as WAHA's Chatwoot app forwards them.
 * A group is ONE Chatwoot contact ("1203...@g.us") and ONE conversation; WAHA puts the real sender
 * at the top of every message (template whatsapp.group.message):
 *
 *   👥 *Ali Raza (923001234567@c.us)*      or  👥 *923001234567@c.us*   or  👥 *Ali (12345678901234@lid)*
 *   `member tag`                            (optional line)
 *
 *   binola khal ka rate kya hai?
 */

export function isGroupChatId(id: string | null | undefined): boolean {
  return !!id && /@g\.us$/i.test(String(id).trim());
}

/**
 * Not a chat: someone's WhatsApp Status ("status@broadcast"), a broadcast list or a channel.
 * WAHA forwards a Status like a group message, and answering it would publish the answer as the shop's OWN Status.
 */
export function isPublicPostId(id: string | null | undefined): boolean {
  return !!id && /@(broadcast|newsletter)$/i.test(String(id).trim());
}

export type GroupSender = {
  /** WhatsApp id of the sender: "923001234567@c.us" or "12345678901234@lid" */
  jid: string;
  /** true when WhatsApp hid the number behind a LID; resolve it through WAHA */
  isLid: boolean;
  name: string | null;
  /** the message without WAHA's sender header */
  text: string;
};

const HEADER = /^\s*👥\s*\*([^\n]+?)\*[ \t]*(?:\r?\n|$)/u;
const JID = /([0-9]{5,20}@(?:c\.us|s\.whatsapp\.net|lid))\s*\)?\s*$/i;

/** Parse WAHA's group header. Returns null if the message has none. */
export function parseGroupMessage(content: string | null | undefined): GroupSender | null {
  const raw = String(content ?? "");
  const m = HEADER.exec(raw);
  if (!m) return null;
  const who = m[1].trim();
  const j = JID.exec(who);
  if (!j) return null;
  const jid = j[1].toLowerCase();
  let name: string | null = who.slice(0, j.index).replace(/\(\s*$/, "").trim() || null;
  if (name && /^[+\d\s()-]+$/.test(name)) name = null; // a bare number is not a name

  let rest = raw.slice(m[0].length);
  rest = rest.replace(/^[ \t]*`[^`\n]*`[ \t]*(?:\r?\n|$)/, ""); // optional member-tag line
  return { jid, isLid: jid.endsWith("@lid"), name, text: rest.trim() };
}

/** First name for addressing someone in a group reply ("Ali Raza" -> "Ali"). */
export function firstName(name: string | null | undefined): string | null {
  const n = String(name ?? "").trim().split(/\s+/)[0];
  return n && n.length <= 30 ? n : null;
}
