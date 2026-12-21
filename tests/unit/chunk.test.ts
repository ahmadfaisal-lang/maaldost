import { describe, expect, it } from "vitest";
import { chunkDocument } from "@shared/chunk";

describe("chunkDocument", () => {
  it("splits by headings and labels chunks", () => {
    const doc = "# Intro\nHello farmers.\n\n## Buffalo\nGive wanda by milk.\n\n## Storage\nKeep bags dry.";
    const chunks = chunkDocument(doc, "Guide");
    expect(chunks.map((c) => c.sourceLabel)).toEqual(["Guide › Intro", "Guide › Buffalo", "Guide › Storage"]);
    expect(chunks[1].text).toContain("Give wanda");
  });
  it("splits long sections with overlap", () => {
    const para = "Wanda dene ka tareeqa. ".repeat(200);
    const chunks = chunkDocument(`## Long\n${para}`, "G", { maxTokens: 100, overlapTokens: 20 });
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(100 * 4 + 200);
  });
  it("handles empty input", () => {
    expect(chunkDocument("   ", "x")).toEqual([]);
  });
});
