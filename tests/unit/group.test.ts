import { describe, expect, it } from "vitest";
import { firstName, isGroupChatId, isPublicPostId, parseGroupMessage } from "@shared/group";
import { addressReply, handleInbound, parseChatwootEvent } from "../../server/services/agent";

describe("parseGroupMessage (WAHA group header)", () => {
  it("name + phone", () => {
    expect(parseGroupMessage("👥 *Ali Raza (923001234567@c.us)*\n\nbinola khal ka rate?")).toEqual({
      jid: "923001234567@c.us",
      isLid: false,
      name: "Ali Raza",
      text: "binola khal ka rate?",
    });
  });
  it("phone only, LID, member tag", () => {
    expect(parseGroupMessage("👥 *923001234567@c.us*\n\nhi")).toMatchObject({ jid: "923001234567@c.us", name: null, text: "hi" });
    expect(parseGroupMessage("👥 *Ali (123456789012345@lid)*\n`admin`\n\nhi")).toMatchObject({ jid: "123456789012345@lid", isLid: true, name: "Ali", text: "hi" });
  });
  it("no header", () => {
    expect(parseGroupMessage("binola khal ka rate?")).toBeNull();
    expect(parseGroupMessage("👥 *no id here*\nhi")).toBeNull();
  });
  it("helpers", () => {
    expect(isGroupChatId("120363012345678901@g.us")).toBe(true);
    expect(isGroupChatId("923001234567@c.us")).toBe(false);
    expect(firstName("Ali Raza")).toBe("Ali");
    expect(addressReply("Rs 3,150", { isGroup: true, senderName: "Ali Raza" })).toBe("Ali ji, Rs 3,150");
    expect(addressReply("Rs 3,150", { isGroup: false, senderName: "Ali" })).toBe("Rs 3,150");
  });
});

describe("parseChatwootEvent in a group", () => {
  const event = (content: string, sender: Record<string, unknown>) => ({
    event: "message_created",
    id: 1,
    message_type: "incoming",
    content,
    sender: { type: "contact", ...sender },
    conversation: { id: 7, status: "pending", inbox_id: 1, meta: { sender } },
  });

  it("takes the member, not the group, as the farmer", () => {
    const e = parseChatwootEvent(event("👥 *Ali Raza (923001234567@c.us)*\n\nrate?", { id: 3, name: "Gaon Group", identifier: "120363012345678901@g.us" }));
    expect(e).toMatchObject({ isGroup: true, phone: "+923001234567", contactName: "Ali Raza", content: "rate?" });
  });
  it("never answers a WhatsApp Status, broadcast list or channel", async () => {
    // the shape WAHA gives a Status: it looks like a group message with a sender header
    const status = event("👥 *Umer (151303359610928@lid)*", { id: 9, name: "🟢 Status", identifier: "status@broadcast", custom_attributes: { waha_whatsapp_chat_id: "status@broadcast" } });
    expect(await handleInbound(status)).toEqual({ action: "skip", reason: "whatsapp_status_or_channel" });
    expect(await handleInbound(event("hi", { id: 9, custom_attributes: { waha_whatsapp_chat_id: "status@broadcast" } }))).toMatchObject({ reason: "whatsapp_status_or_channel" });
    expect(["status@broadcast", "1700000000@broadcast", "120363000000000000@newsletter"].every(isPublicPostId)).toBe(true);
    expect(["120363012345678901@g.us", "923001234567@c.us", "151303359610928@lid", null].some(isPublicPostId)).toBe(false);
  });
  it("private chats are unchanged, even with a header-like text", () => {
    const e = parseChatwootEvent(event("👥 *x (923009999999@c.us)*\n\nhi", { id: 4, name: "Bilal", phone_number: "+923001111111", identifier: "923001111111@c.us" }));
    expect(e).toMatchObject({ isGroup: false, phone: "+923001111111", contactName: "Bilal" });
  });
});
