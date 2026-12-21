import { describe, expect, it } from "vitest";
import { boostScore, expandWithGlossary, filterMatches, reciprocalRankFusion } from "@shared/search-core";
import { normalizeText } from "@shared/text";
import { GLOSSARY } from "../../server/db/seed/glossary";

describe("normalizeText", () => {
  it("lowercases, strips emojis and unifies spellings", () => {
    expect(normalizeText("Dudh barhane wali WANDA 🐃🐄!!")).toBe("doodh barhane wali wanda");
    expect(normalizeText("Bhens ka dodh")).toBe("bhains ka doodh");
    expect(normalizeText("Binaula khall ka ret?")).toBe("binola khal ka rate");
    expect(normalizeText("haaaaan")).toBe("haan");
  });
  it("does not read 'ho gaye' (went) as cow", () => {
    expect(normalizeText("khatam ho gaye")).toBe("khatam ho gayi");
    expect(normalizeText("meri gaye")).toBe("meri gaye");
  });
});

describe("glossary expansion", () => {
  it("adds English meanings and filters", () => {
    const e = expandWithGlossary("doodh barhane wali wanda", GLOSSARY);
    expect(e.meanings.join(" ")).toMatch(/milk/);
    expect(e.meanings.join(" ")).toMatch(/concentrate feed/);
    expect(e.filters.purpose).toBe("milk");
    expect(e.filters.category).toBe("wanda");
  });
  it("detects animals including Urdu script", () => {
    expect(expandWithGlossary("bhains ke liye khal ka rate", GLOSSARY).filters).toMatchObject({ animal: "buffalo", category: "khal" });
    expect(expandWithGlossary("بھینس کے لیے ونڈا", GLOSSARY).filters.animal).toBe("buffalo");
  });
  it("leaves unknown queries alone", () => {
    const e = expandWithGlossary("hello there", GLOSSARY);
    expect(e.meanings).toEqual([]);
    expect(e.expanded).toBe("hello there");
  });
});

describe("reciprocalRankFusion", () => {
  it("sums 1/(60+rank) across lists", () => {
    const fused = reciprocalRankFusion({
      vector: [{ key: "a" }, { key: "b" }],
      keyword: [{ key: "b" }, { key: "c" }],
    });
    expect(fused[0].item.key).toBe("b");
    expect(fused[0].score).toBeCloseTo(1 / 62 + 1 / 61, 10);
    expect(fused.map((f) => f.item.key)).toEqual(["b", "a", "c"]);
    expect(fused[0].ranks).toEqual({ vector: 2, keyword: 1 });
  });
});

describe("filter boosting", () => {
  it("counts matches and boosts", () => {
    const p = { animalTypes: ["buffalo", "cow"], purpose: ["milk"], category: "wanda" };
    expect(filterMatches(p, { animal: "buffalo", purpose: "milk", category: "khal" })).toBe(2);
    expect(boostScore(1, 2)).toBeCloseTo(1.5);
    expect(boostScore(1, 0)).toBe(1);
  });
});

describe("isHowToQuery", () => {
  it("detects how/why questions", async () => {
    const { isHowToQuery } = await import("@shared/search-core");
    expect(isHowToQuery("wanda kaise rakhein")).toBe(true);
    expect(isHowToQuery("how to store feed")).toBe(true);
    expect(isHowToQuery("binola khal ka rate")).toBe(false);
  });
});
