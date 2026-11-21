import { describe, expect, it } from "vitest";
import { initialExperiences, learnPreferences, parseExperiences, recommendCamera, scoreComparison } from "./transfer-lab";

describe("approved-choice baseline and sequential evaluation", () => {
  it("does not transfer to an unobserved goal or count rejected examples", () => {
    const memory = learnPreferences([...initialExperiences, { goal: "create_loneliness", camera: "wide", approved: false }]);
    expect(recommendCamera("preserve_ambiguity", memory).camera).toBe("static");
    expect(recommendCamera("create_immediacy", memory).camera).toBe("handheld");
    expect(recommendCamera("express_instability", memory).camera).toBe("handheld");
    expect(recommendCamera("create_loneliness", memory).camera).toBe("insufficient_evidence");
    expect(recommendCamera("Preserve_ambiguity", memory).camera).toBe("insufficient_evidence");
  });
  it("preserves Python's first encountered tie break and clears ties when a leader emerges", () => {
    const rows = [
      { goal: "g", camera: "wide", approved: true },
      { goal: "g", camera: "close", approved: true },
    ];
    expect(recommendCamera("g", learnPreferences(rows))).toEqual({ camera: "wide", tied: true });
    expect(recommendCamera("g", learnPreferences([...rows].reverse()))).toEqual({ camera: "close", tied: true });
    expect(recommendCamera("g", learnPreferences([...rows, rows[1]]))).toEqual({ camera: "close", tied: false });
  });
  it("validates bounded data and safely treats prototype names as ordinary labels", () => {
    for (const text of ['{}', '[null]', '[{"goal":"g","camera":"c","approved":"false"}]', '[{"goal":"","camera":"c","approved":true}]', " ".repeat(12001), JSON.stringify(Array(31).fill(initialExperiences[0]))]) {
      expect(() => parseExperiences(text)).toThrow();
    }
    const rows = parseExperiences('[{"goal":"__proto__","camera":"constructor","approved":true}]');
    expect(recommendCamera("__proto__", learnPreferences(rows)).camera).toBe("constructor");
    expect(learnPreferences(parseExperiences("[]")).size).toBe(0);
  });
  it("compares earlier tasks with their own post-adaptation scores, not a universal starting point", () => {
    expect(scoreComparison(2, "drama").backwardChange).toBe(-12);
    expect(scoreComparison(2, "documentary").backwardChange).toBe(-6);
    expect(scoreComparison(2, "thriller").backwardChange).toBeNull();
    expect(scoreComparison(1, "thriller")).toMatchObject({ changeFromAfterA: 6, backwardChange: null, directlyAdapted: false });
    expect(() => scoreComparison(3, "drama")).toThrow();
  });
});
