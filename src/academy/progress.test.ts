import { describe, it, expect } from "vitest";
import { parseProgress, emptyProgress } from "./progress";
import { lessons } from "./content/lessons";
describe("portable Academy notebook", () => {
  it("round-trips notes, completion, exercise flags and quiz answers", () => {
    const p = {
      version: 1,
      lastLesson: "1.1",
      lessons: {
        "1.1": {
          started: true,
          completed: true,
          notes: "Intention → action; weights unchanged.",
          exercises: { loop: true },
          answers: { learning: 2 },
        },
      },
    };
    expect(parseProgress(JSON.stringify(p))).toEqual(p);
  });
  it("rejects unknown backup versions rather than overwriting progress", () => {
    expect(() => parseProgress('{"version":2,"lessons":{}}')).toThrow();
    expect(parseProgress(JSON.stringify(emptyProgress())).lessons).toEqual({});
  });
  it("rejects invalid lesson identities and malformed answer records", () => {
    expect(() =>
      parseProgress(
        '{"version":1,"lastLesson":"https://example.com","lessons":{}}',
      ),
    ).toThrow();
    expect(() =>
      parseProgress(
        '{"version":1,"lessons":{"1.1":{"answers":{"learning":"2"}}}}',
      ),
    ).toThrow();
    expect(() => parseProgress('{"version":1,"lessons":{"9.1":{}}}')).toThrow();
  });
  it("keeps the complete map navigable without fabricating planned content", () => {
    expect(lessons).toHaveLength(32);
    expect(new Set(lessons.map((l) => l.module_id)).size).toBe(32);
    expect(
      lessons.filter((l) => l.status === "draft").map((l) => l.module_id),
    ).toEqual(["1.1", "1.2", "1.3", "1.4", "2.1", "2.2", "2.3", "2.4", "3.1", "3.2", "3.3", "3.4", "4.1"]);
    expect(
      lessons
        .filter((l) => l.status === "planned")
        .every((l) => l.sections.length === 0),
    ).toBe(true);
  });
});
