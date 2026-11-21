import {describe,it,expect} from "vitest";
import {factorialSummary,initialFactorScores,qualityCostFrontier,initialQualityCosts} from "./ablation-lab";
describe("factorial and quality/cost comparisons",()=>{
 it("separates conditional effects from the additive prediction",()=>{
  expect(factorialSummary(initialFactorScores)).toEqual({memoryWithoutBrain:8,memoryWithBrain:14,brainWithoutMemory:12,brainWithMemory:18,additive:80,interaction:6});
  expect(factorialSummary({...initialFactorScores,both:80}).interaction).toBe(0);
  expect(factorialSummary({...initialFactorScores,both:70}).interaction).toBe(-10);
 });
 it("does not call a quality/cost tradeoff or equal points dominated",()=>{
  expect(qualityCostFrontier(initialQualityCosts).every(r=>r.dominatedBy.length===0)).toBe(true);
  expect(qualityCostFrontier([{id:"a",quality:8,cost:0.1},{id:"b",quality:8,cost:0.1}]).every(r=>r.dominatedBy.length===0)).toBe(true);
 });
 it("requires weak improvement on both dimensions and a strict improvement on one",()=>{
  const result=qualityCostFrontier(initialQualityCosts.map(r=>r.id==="C"?{...r,quality:7.7}:r));
  expect(result.find(r=>r.id==="C")?.dominatedBy).toEqual(["B"]);
  expect(qualityCostFrontier([{id:"a",quality:8,cost:0.1},{id:"b",quality:8,cost:0.2}])[1].dominatedBy).toEqual(["a"]);
 });
 it("rejects nonfinite values, invalid bounds and ambiguous identities",()=>{
  expect(()=>factorialSummary({...initialFactorScores,both:NaN})).toThrow();
  expect(()=>qualityCostFrontier([{id:"A",quality:11,cost:0.1}])).toThrow();
  expect(()=>qualityCostFrontier([initialQualityCosts[0],initialQualityCosts[0]])).toThrow();
 });
});
