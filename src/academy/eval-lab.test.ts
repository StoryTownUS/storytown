import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { compareScores, fixtureOutputs, pairedScores, parseFixtureOutputs, runFixtureSuite } from "./eval-lab";
import { lesson31 } from "./content/lesson-3-1";

describe("fixture evaluation and attribution limits", () => {
  it("scores exact membership without duplicate credit or claims about art", () => {
    const outputs = parseFixtureOutputs(JSON.stringify(fixtureOutputs));
    const report = runFixtureSuite(outputs);
    expect(report.cases.map(c => c.score)).toEqual([1, 0.5]);
    expect(report.meanCaseScore).toBe(0.75);
    expect(report.artisticQuality).toBe("not evaluated");
    expect(report.configuration.model).toBeNull();
    outputs.scene_002.push("wide_shot", "invented_quality_label");
    expect(runFixtureSuite(outputs).meanCaseScore).toBe(0.75);
    outputs.scene_002.push("no_dialogue");
    expect(runFixtureSuite(outputs).meanCaseScore).toBe(1);
    expect(report.cases[1].output).toEqual(["wide_shot"]);
  });
  it("rejects incomplete or malformed suites rather than silently skipping failures", () => {
    for (const text of ['{}', '[]', 'null', '{"scene_001":[],"scene_002":"wide_shot"}', '{"scene_001":[],"scene_002":[],"unknown":[]}', 'x'.repeat(10001)]) {
      expect(() => parseFixtureOutputs(text)).toThrow();
    }
    const empty = parseFixtureOutputs('{"scene_001":[],"scene_002":[]}');
    expect(runFixtureSuite(empty).meanCaseScore).toBe(0);
  });
  it("keeps the lower-scoring paired case visible alongside the higher average", () => {
    const r = compareScores(pairedScores);
    expect(r.baselineMean).toBeCloseTo(0.6625);
    expect(r.memoryMean).toBeCloseTo(0.7375);
    expect(r.difference).toBeCloseTo(0.075);
    expect(r.regressions).toEqual(["scene_004"]);
    expect(r.cases[3].difference).toBeCloseTo(-0.05);
  });
  it("rejects invalid score scales, empty samples and duplicate identities", () => {
    expect(() => compareScores([])).toThrow();
    expect(() => compareScores([pairedScores[0], pairedScores[0]])).toThrow();
    for (const value of [NaN, Infinity, -0.1, 1.1]) expect(() => compareScores([{ id: "test", baseline: value, memory: 0.5 }])).toThrow();
  });
  it("keeps all supplied prose in the canonical narration source and fingerprints its archive", () => {
    const archive = readFileSync("public/academy/lectures/3.1-supplied.txt", "utf8");
    expect(createHash("sha256").update(archive).digest("hex")).toBe(lesson31.source?.sha256);
    expect(lesson31.sections.map(s => s.id)).toEqual(["introduction", ...Array.from({ length: 23 }, (_, i) => `part-${i + 1}`), "academy-position"]);
    const body = archive.split("Estimated listening time: 25–30 minutes.\n\n")[1].trim();
    const canonical = lesson31.sections.map((s, i) => `${i ? s.title + "\n\n" : ""}${s.markdown.replace(/^```python\n|^```\n?/gm, "")}`).join("\n\n").trim();
    expect(canonical).toBe(body);
  });
});
