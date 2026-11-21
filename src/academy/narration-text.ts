import type { Lesson } from "./content/curriculum";
/** Keep prose complete; omit code/URLs from audio, never truncate the lecture. */
export function narrationText(markdown: string) {
  return markdown.replace(/```[\s\S]*?```/g, " Code example omitted from narration; it is available in the lesson. ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " link available in the lesson ")
    .replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim();
}
export function splitNarration(text: string, limit = 600): string[] {
  if (limit < 1) throw new Error("Narration chunk limit must be positive");
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > limit) {
    let end = rest.lastIndexOf(". ", limit);
    if (end < limit / 2) end = rest.lastIndexOf(" ", limit);
    if (end < 1) end = limit; else if (rest[end] === ".") end++;
    out.push(rest.slice(0, end).trim()); rest = rest.slice(end).trim();
  }
  if (rest) out.push(rest);
  return out;
}
export function narrationChunks(lesson: Lesson, section = "all", limit = 600) {
  return lesson.sections.filter(s=>section === "all" || s.id === section)
    .flatMap(s=>splitNarration(`${s.title}. ${narrationText(s.markdown)}`,limit));
}
