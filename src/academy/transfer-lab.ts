export type Experience = { goal: string; camera: string; approved: boolean };
export const initialExperiences: Experience[] = [
  { goal: "preserve_ambiguity", camera: "static", approved: true },
  { goal: "create_immediacy", camera: "handheld", approved: true },
  { goal: "express_instability", camera: "handheld", approved: true },
];

// Deliberately constrained JSON data; never evaluate learner-submitted code.
export function parseExperiences(text: string): Experience[] {
  if (text.length > 12000) throw new Error("Use at most 12,000 characters.");
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows) || rows.length > 30) throw new Error("Use an array of at most 30 experiences.");
  return rows.map((row: unknown, i: number) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error(`Experience ${i + 1} must be an object.`);
    const r = row as Record<string, unknown>;
    for (const key of ["goal", "camera"]) {
      if (typeof r[key] !== "string" || !(r[key] as string).trim() || (r[key] as string).length > 100) {
        throw new Error(`Experience ${i + 1}: ${key} must be a nonempty string of at most 100 characters.`);
      }
    }
    if (typeof r.approved !== "boolean") throw new Error(`Experience ${i + 1}: approved must be true or false.`);
    return { goal: r.goal as string, camera: r.camera as string, approved: r.approved };
  });
}

export function learnPreferences(experiences: Experience[]) {
  const memory = new Map<string, Map<string, number>>();
  for (const e of experiences) {
    if (!e.approved) continue;
    if (!memory.has(e.goal)) memory.set(e.goal, new Map());
    const choices = memory.get(e.goal)!;
    choices.set(e.camera, (choices.get(e.camera) || 0) + 1);
  }
  return memory;
}

export function recommendCamera(goal: string, memory: ReturnType<typeof learnPreferences>) {
  const choices = memory.get(goal);
  if (!choices?.size) return { camera: "insufficient_evidence", tied: false };
  let highest = -1;
  let camera = "";
  let tied = false;
  for (const [choice, count] of choices) {
    if (count > highest) { highest = count; camera = choice; tied = false; }
    else if (count === highest) tied = true;
  }
  return { camera, tied };
}

export const taskIds = ["drama", "documentary", "thriller"] as const;
export type TaskId = typeof taskIds[number];
export const taskLabels: Record<TaskId, string> = { drama: "Drama", documentary: "Documentary", thriller: "Thriller" };
export const scores: Record<TaskId, number>[] = [
  { drama: 80, documentary: 45, thriller: 50 },
  { drama: 72, documentary: 84, thriller: 56 },
  { drama: 68, documentary: 78, thriller: 88 },
];
export function scoreComparison(stage: number, task: TaskId) {
  if (!Number.isInteger(stage) || stage < 0 || stage > 2) throw new Error("Select a stage from 0 to 2.");
  const learnedAt = taskIds.indexOf(task);
  const score = scores[stage][task];
  return {
    score,
    changeFromAfterA: score - scores[0][task],
    // Compare an earlier task against its score immediately after its own adaptation.
    backwardChange: stage > learnedAt ? score - scores[learnedAt][task] : null,
    directlyAdapted: stage >= learnedAt,
  };
}
