import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {bootstrapDifferences,falsePositiveChance,parsePairedRows,statisticsRows,summarizeDifferences} from "./statistics-lab";
import {lesson33} from "./content/lesson-3-3";
import {oneAdNarrative,oneAdSource} from "./content/one-ad-supplement";
describe("paired statistics and declared assumptions",()=>{
 it("matches the supplied standard-library paired calculation",()=>{
  const s=summarizeDifferences(statisticsRows);expect(s.mean).toBeCloseTo(0.65);expect(s.sd).toBeCloseTo(0.1509230856);expect(s.se).toBeCloseTo(0.0477260702);
 });
 it("validates scale, pair identity and sample size without dropping cases",()=>{
  for(const text of ['[]','null','[{}]',JSON.stringify([statisticsRows[0],statisticsRows[0]]),JSON.stringify([{id:"a",baseline:11,memory:1},{id:"b",baseline:1,memory:2}])])expect(()=>parsePairedRows(text)).toThrow();
  expect(parsePairedRows(JSON.stringify(statisticsRows))).toEqual(statisticsRows);
 });
 it("reproduces seeded with-replacement draws and keeps intervals within observed extremes",()=>{
  const a=bootstrapDifferences(statisticsRows,42),b=bootstrapDifferences(statisticsRows,42);
  expect(a).toEqual(b);expect(new Set(a.firstIds).size).toBeLessThan(a.firstIds.length);
  expect(a.lower).toBeGreaterThanOrEqual(0.49);expect(a.upper).toBeLessThanOrEqual(0.91);expect(a.lower).toBeLessThan(a.upper);
 });
 it("reports undefined standardized effect for constant differences, not infinity",()=>{
  const rows=[{id:"a",baseline:1,memory:2},{id:"b",baseline:4,memory:5}];
  expect(summarizeDifferences(rows)).toMatchObject({mean:1,sd:0,se:0,dz:null});
  expect(bootstrapDifferences(rows,42)).toMatchObject({lower:1,upper:1});
 });
 it("calculates all-null independent familywise risk without interpreting a posterior",()=>{
  expect(falsePositiveChance(1)).toBeCloseTo(0.05);expect(falsePositiveChance(20)).toBeCloseTo(0.6415140776);expect(()=>falsePositiveChance(0)).toThrow();
 });
 it("retains full new sources, explicit repairs and stable supplemental identities",()=>{
  const source=readFileSync("public/academy/lectures/3.3-supplied.txt","utf8");
  expect(createHash("sha256").update(source).digest("hex")).toBe(lesson33.source?.sha256);
  expect(lesson33.sections.map(s=>s.id)).toEqual(["introduction",...Array.from({length:26},(_,i)=>`part-${i+1}`),"what-we-learned"]);
  expect(lesson33.sections.find(s=>s.id==="part-5")!.markdown).toContain("Editorial notation repair");
  const discussion=readFileSync("public/academy/lectures/1.3-one-ad-supplied.txt","utf8");
  expect(createHash("sha256").update(discussion).digest("hex")).toBe(oneAdSource.sha256);
  const canonicalDiscussion=oneAdNarrative.map(s=>s.title+"\n\n"+s.markdown).join("\n\n");
  for(const paragraph of discussion.trim().split(/\n\n/)) {
    if(paragraph.includes("FILMMAKER\n")||paragraph.startsWith("Architecture\t"))continue;
    expect(canonicalDiscussion).toContain(paragraph.trim());
  }
  expect(oneAdNarrative).toHaveLength(11);expect(new Set(oneAdNarrative.map(s=>s.id)).size).toBe(11);
  expect(oneAdNarrative.at(-1)!.markdown).toContain("Should a cinematography specialist maintain its own accumulated knowledge and memories");
 });
});
