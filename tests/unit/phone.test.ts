import { describe, expect, it } from "vitest";
import { formatPhoneLocal, fromWhatsAppChatId, normalizePhone, toWhatsAppChatId, waMeLink } from "@shared/phone";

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

describe("embedding provider selection", () => {
  it("follows the available key", async () => {
    const { config } = await import("../../server/lib/config");
    const saved = { ...process.env };
    process.env.EMBEDDING_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "";
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = "g";
    process.env.EMBEDDING_MODEL = "text-embedding-3-small";
    expect(config.ai.embeddingProvider).toBe("google");
    expect(config.ai.embeddingModel).toBe("gemini-embedding-001");
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = "";
    expect(config.ai.embeddingProvider).toBe("local");
    expect(config.ai.embeddingModel).toBe("local-hash-v1");
    process.env.OPENAI_API_KEY = "o";
    expect(config.ai.embeddingModel).toBe("text-embedding-3-small");
    Object.assign(process.env, saved);
  });
});
