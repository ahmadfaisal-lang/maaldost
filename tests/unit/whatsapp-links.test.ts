import { describe, expect, it } from "vitest";
import { dropCommentValues } from "@shared/env";
import { dropLocalLinks, isLocalUrl } from "@shared/links";
import { templates } from "@shared/templates";

describe("links in WhatsApp messages", () => {
  it("knows which addresses open on this computer only", () => {
    for (const u of ["http://localhost:3010", "http://localhost", "http://127.0.0.1:3000/track/x", "http://[::1]:3000"]) expect(isLocalUrl(u), u).toBe(true);
    for (const u of ["https://app.example.com", "http://192.168.1.2:3010", "https://localhost.example.com/track/x"]) expect(isLocalUrl(u), u).toBe(false);
  });
  it("drops the sentence with a localhost link and keeps the rest", () => {
    const said = "Shukriya! Aapka order MD-1008 confirm ho gaya. Total Rs 18,200.\nDelivery: Budh 23/12.\nTrack: http://localhost:3010/track/5o6c623i2z2f";
    expect(dropLocalLinks(said)).toBe("Shukriya! Aapka order MD-1008 confirm ho gaya. Total Rs 18,200.\nDelivery: Budh 23/12.");
    expect(dropLocalLinks("Order rawana hai. Track: [yahan](http://localhost:3010/track/abc)")).toBe("Order rawana hai.");
    expect(dropLocalLinks("http://localhost:3010/track/abc")).toBe("");
  });
  it("leaves public links and normal text alone", () => {
    const t = "Rate Rs 3,600.\n\nTrack: https://app.example.com/track/abc";
    expect(dropLocalLinks(t)).toBe(t);
  });
  it("tells the farmer how to ask for the status when there is no link", () => {
    expect(templates.orderConfirmed({ code: "MD-1", total: 100, trackUrl: null })).toContain("mera order kahan hai?");
    expect(templates.orderConfirmed({ code: "MD-1", total: 100, trackUrl: "https://a.pk/track/x" })).toContain("Track: https://a.pk/track/x");
  });
});

describe(".env values", () => {
  it("treats a comment as not set, and keeps real values", () => {
    const env: Record<string, string | undefined> = { VISION_MODEL: "# empty = same as LLM_MODEL", PASSWORD: "#Secret1", LLM_MODEL: "gemini-flash-lite-latest" };
    dropCommentValues(env);
    expect(env).toEqual({ VISION_MODEL: "", PASSWORD: "#Secret1", LLM_MODEL: "gemini-flash-lite-latest" });
  });
});
