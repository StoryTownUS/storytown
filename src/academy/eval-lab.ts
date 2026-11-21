export const fixtureCases = [
  { id: "scene_001", required: ["static_camera", "single_camera"] },
  { id: "scene_002", required: ["wide_shot", "no_dialogue"] },
] as const;
export const fixtureOutputs = {
  scene_001: ["static_camera", "single_camera"],
  scene_002: ["wide_shot"],
};
export type FixtureOutputs = Record<string, string[]>;

export function parseFixtureOutputs(text: string): FixtureOutputs {
  if (text.length > 10000) throw new Error("Use at most 10,000 characters.");
  const data: unknown = JSON.parse(text);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Use a JSON object keyed by scene ID.");
  const record = data as Record<string, unknown>;
  const ids: string[] = fixtureCases.map(c => c.id);
  if (Object.keys(record).some(id => !ids.includes(id))) throw new Error("Only scene_001 and scene_002 are in this fixture suite.");
  const result: FixtureOutputs = {};
  for (const id of ids) {
    if (!Object.hasOwn(record, id)) throw new Error(`Missing output for ${id}. Supply [] for an empty output.`);
    const output = record[id];
    if (!Array.isArray(output) || output.length > 20 || output.some(v => typeof v !== "string" || !v.trim() || v.length > 100)) {
      throw new Error(`${id}: use an array of at most 20 nonempty label strings, each at most 100 characters.`);
    }
    result[id] = [...output];
  }
  return result;
}

export function runFixtureSuite(outputs: FixtureOutputs) {
  const cases = fixtureCases.map(c => {
    const output = outputs[c.id];
    if (!output) throw new Error(`Missing output for ${c.id}.`);
    const checks = c.required.map(label => ({ label, present: output.includes(label) }));
    return { id: c.id, output: [...output], checks, score: checks.filter(c => c.present).length / checks.length };
  });
  return {
    suite: "academy-3.1-label-fixtures-v1",
    scorer: "exact-label-membership-v1",
    configuration: { model: null, prompt: null, memory: "none; learner-edited fixture labels", tools: [] as string[] },
    cases,
    meanCaseScore: cases.reduce((sum, c) => sum + c.score, 0) / cases.length,
    artisticQuality: "not evaluated",
    learning: "not evaluated",
  };
}

export const pairedScores = [
  { id: "scene_001", baseline: 0.60, memory: 0.70 },
  { id: "scene_002", baseline: 0.75, memory: 0.85 },
  { id: "scene_003", baseline: 0.50, memory: 0.65 },
  { id: "scene_004", baseline: 0.80, memory: 0.75 },
];
export type ScorePair = typeof pairedScores[number];
export function compareScores(rows: ScorePair[]) {
  if (!rows.length) throw new Error("Supply at least one paired case.");
  if (new Set(rows.map(r => r.id)).size !== rows.length || rows.some(r => !r.id.trim())) throw new Error("Case IDs must be nonempty and unique.");
  for (const r of rows) for (const value of [r.baseline, r.memory]) {
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error("Every score must be a number from 0 to 1.");
  }
  const baselineMean = rows.reduce((sum, r) => sum + r.baseline, 0) / rows.length;
  const memoryMean = rows.reduce((sum, r) => sum + r.memory, 0) / rows.length;
  return {
    baselineMean, memoryMean, difference: memoryMean - baselineMean,
    cases: rows.map(r => ({ ...r, difference: r.memory - r.baseline })),
    regressions: rows.filter(r => r.memory < r.baseline - 1e-12).map(r => r.id),
  };
}
