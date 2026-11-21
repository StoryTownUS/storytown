export const STORAGE_KEY = "artificial-filmmaker-academy:v1";
export type Entry = {
  started?: boolean;
  completed?: boolean;
  exercises?: Record<string, boolean>;
  answers?: Record<string, number>;
  notes?: string;
};
export type Progress = {
  version: 1;
  lastLesson?: string;
  lessons: Record<string, Entry>;
};
export const emptyProgress = (): Progress => ({ version: 1, lessons: {} });
export function parseProgress(raw: string): Progress {
  const value: unknown = JSON.parse(raw);
  if (
    !value ||
    typeof value !== "object" ||
    !("version" in value) ||
    value.version !== 1 ||
    !("lessons" in value) ||
    !value.lessons ||
    typeof value.lessons !== "object" ||
    Array.isArray(value.lessons)
  )
    throw new Error("Unsupported progress file. Expected Academy version 1.");
  const v = value as Progress;
  if (
    v.lastLesson !== undefined &&
    (typeof v.lastLesson !== "string" || !/^[1-8]\.[1-4]$/.test(v.lastLesson))
  )
    throw new Error("Invalid resume lesson.");
  for (const [id, e] of Object.entries(v.lessons)) {
    if (
      !/^[1-8]\.[1-4]$/.test(id) ||
      !e ||
      typeof e !== "object" ||
      Array.isArray(e)
    )
      throw new Error("Invalid lesson record.");
    if (
      e.notes !== undefined &&
      (typeof e.notes !== "string" || e.notes.length > 100000)
    )
      throw new Error("Invalid notebook text.");
    for (const flag of ["started", "completed"] as const)
      if (e[flag] !== undefined && typeof e[flag] !== "boolean")
        throw new Error("Invalid completion flag.");
    if (
      e.exercises &&
      (typeof e.exercises !== "object" ||
        Array.isArray(e.exercises) ||
        Object.values(e.exercises).some((x) => typeof x !== "boolean"))
    )
      throw new Error("Invalid exercise record.");
    if (
      e.answers &&
      (typeof e.answers !== "object" ||
        Array.isArray(e.answers) ||
        Object.values(e.answers).some(
          (x) => !Number.isInteger(x) || x < 0 || x > 10,
        ))
    )
      throw new Error("Invalid comprehension record.");
  }
  return v;
}
export function downloadText(
  name: string,
  content: string,
  type = "text/plain",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
