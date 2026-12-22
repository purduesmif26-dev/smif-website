import { describe, it, expect } from "vitest";
import { publicationTitle, snippet } from "@/lib/seo";

describe("publicationTitle", () => {
  it("drops the site suffix when the title would be cut off", () => {
    expect(publicationTitle("Mid-Year Letter Fall 2025")).toBe(
      "Mid-Year Letter Fall 2025 | Purdue SMIF",
    );
    const long = "The Macro Brief #001: The Fed Hikes Into an Energy Shock";
    expect(publicationTitle(long)).toBe(long);
  });
});

describe("snippet", () => {
  it("returns short text unchanged", () => {
    expect(snippet("A short one.")).toBe("A short one.");
  });

  it("ends on a whole sentence when one fills most of the space", () => {
    expect(snippet("One two three four five. Six seven eight.", 30)).toBe(
      "One two three four five.",
    );
  });

  it("otherwise ends on a whole word, within the limit", () => {
    const out = snippet("Alpha beta gamma, delta epsilon zeta eta theta", 20);
    expect(out).toBe("Alpha beta gamma…");
    for (let max = 10; max < 40; max++) {
      const s = snippet("Alpha beta gamma, delta epsilon zeta eta theta", max);
      expect(s.length).toBeLessThanOrEqual(max);
      expect(s).toMatch(/(Alpha|beta|gamma|delta|epsilon|zeta|eta)…$/);
    }
  });
});
