import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {it,expect} from "vitest";
import {lesson32} from "./content/lesson-3-2";
import {lesson41} from "./content/lesson-4-1";
import {narrationChunks} from "./narration-text";
import {lessons} from "./content/lessons";
for(const [lesson,parts] of [[lesson32,24],[lesson41,33]] as const){
 it(`preserves the archived ${lesson.module_id} source fingerprint and ordered part inventory`,()=>{
  const raw=readFileSync(`public${lesson.source!.original_url}`);
  expect(createHash("sha256").update(raw).digest("hex")).toBe(lesson.source!.sha256);
  expect(lesson.sections).toHaveLength(parts+2);
  expect(lesson.sections.slice(1,-1).map(s=>s.id)).toEqual(Array.from({length:parts},(_,i)=>`part-${i+1}`));
  expect(lesson.sections.at(-1)?.id).toBe("what-we-learned");
  expect(lesson.sections.find(s=>s.id===`part-${parts}`)?.markdown).toContain("Imagine");
  expect(new Set(lesson.sections.map(s=>s.id)).size).toBe(lesson.sections.length);
 });
}
it("fills the 3.2 gap and introduces only the supplied Phase 4 lesson",()=>{
 expect(lessons.find(l=>l.module_id==="3.2")?.status).toBe("draft");
 expect(lessons.find(l=>l.module_id==="4.1")?.status).toBe("draft");
 expect(lessons.find(l=>l.module_id==="4.2")?.status).toBe("planned");
});

it("narrates both complete lectures through the closing section while omitting code",()=>{
 for(const lesson of [lesson32,lesson41]){
  const chunks=narrationChunks(lesson),spoken=chunks.join(" ");
  expect(chunks.every(c=>c.length<=600)).toBe(true);
  expect(spoken).toContain("What we’ve learned");
  expect(spoken).not.toContain("training_data =");
  expect(spoken).not.toContain("results = {");
 }
 expect(narrationChunks(lesson41).join(" ")).toContain("what does it actually learn about the world?");
});
