import { describe, expect, it } from "vitest";
import { formatPhoneLocal, fromWhatsAppChatId, normalizePhone, toWhatsAppChatId, waMeLink } from "@/lib/phone";

describe("normalizePhone", () => {
  it.each([
    ["03001234567", "+923001234567"],
    ["+92 300 1234567", "+923001234567"],
    ["923001234567", "+923001234567"],
    ["0092 300 1234567", "+923001234567"],
    ["3001234567", "+923001234567"],
    ["0300-1234567", "+923001234567"],
    ["+44 7700 900123", "+447700900123"],
  ])("%s -> %s", (input, out) => {
    expect(normalizePhone(input)).toBe(out);
  });

  it("rejects junk", () => {
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("abc")).toBeNull();
    expect(normalizePhone("123")).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });
});

describe("WhatsApp chat ids", () => {
  it("converts both ways", () => {
    expect(fromWhatsAppChatId("923001234567@c.us")).toBe("+923001234567");
    expect(fromWhatsAppChatId("923001234567@s.whatsapp.net")).toBe("+923001234567");
    expect(toWhatsAppChatId("03001234567")).toBe("923001234567@c.us");
    expect(toWhatsAppChatId("+923001234567")).toBe("923001234567@c.us");
  });
  it("ignores groups and lids", () => {
    expect(fromWhatsAppChatId("120363000000@g.us")).toBeNull();
    expect(fromWhatsAppChatId("1234567890@lid")).toBeNull();
  });
  it("formats", () => {
    expect(formatPhoneLocal("+923001234567")).toBe("0300 1234567");
    expect(waMeLink("+923001234567", "salam")).toBe("https://wa.me/923001234567?text=salam");
  });
});
