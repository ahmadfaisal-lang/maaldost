import { describe, expect, it } from "vitest";
import { replyHasFeedAmount, replyViolatesHealthRule, isStartMessage } from "@shared/rules";

describe("reply guards", () => {
  it("blocks medicine language", () => {
    expect(replyViolatesHealthRule("Is ko 10 ml injection lagayen")).toBe(true);
    expect(replyViolatesHealthRule("500 mg tablet dein")).toBe(true);
    expect(replyViolatesHealthRule("antibiotic course karein")).toBe(true);
    expect(replyViolatesHealthRule("Doodh Plus Wanda ka rate Rs 3,150 per bori hai")).toBe(false);
  });
  it("detects per-day feed amounts", () => {
    expect(replyHasFeedAmount("har bhains ko 4.7 kg roz dein")).toBe(true);
    expect(replyHasFeedAmount("daily 5 kg")).toBe(true);
    expect(replyHasFeedAmount("Rs 3,150 per bori (40 kg)")).toBe(false);
  });
  it("start message", () => {
    expect(isStartMessage("START")).toBe(true);
    expect(isStartMessage("start karna hai order")).toBe(false);
  });
});
