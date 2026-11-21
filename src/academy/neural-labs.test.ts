import {describe,it,expect} from "vitest";
import {neuronOutput} from "./neuron-lab";
import {scalarStep,trainEpochs} from "./training-lab";
import {attentionRow} from "./attention-lab";
describe("neural computation demonstrations",()=>{
 it("separates a signed sum from nonlinear activations",()=>{
  expect(neuronOutput([1,1,1],[-1,0,0],0,"linear").output).toBe(-1);
  expect(neuronOutput([1,1,1],[-1,0,0],0,"relu").output).toBe(0);
  expect(neuronOutput([0,0,0],[1,1,1],0,"sigmoid").output).toBe(0.5);
 });
 it("matches the lecture update and a finite-difference gradient",()=>{
  const r=scalarStep(0.5,0.1);expect(r.gradient).toBe(-12);expect(r.nextWeight).toBeCloseTo(1.7,12);expect(r.loss).toBe(9);expect(r.nextLoss).toBeCloseTo(0.36);
  const eps=1e-5,loss=(w:number)=>(w*2-4)**2;
  expect((loss(0.5+eps)-loss(0.5-eps))/(2*eps)).toBeCloseTo(r.gradient,6);
 });
 it("exposes overshooting and a zero learning rate",()=>{
  const bad=scalarStep(0.5,0.5);expect(bad.nextLoss).toBeGreaterThan(bad.loss);
  expect(scalarStep(0.5,0).nextWeight).toBe(0.5);
 });
 it("converges across the supplied four examples without prescribing weight two",()=>{
  const r=trainEpochs(0.5,1000);expect(r.weight).toBeCloseTo(2,10);expect(r.predictionFor5).toBeCloseTo(10,10);expect(r.meanLoss).toBeLessThan(1e-20);
 });
 it("masks future positions before normalizing, preserving total mass",()=>{
  const b=attentionRow([1,0],1,true);expect(b.weights[2]).toBe(0);expect(b.weights.reduce((a,b)=>a+b,0)).toBeCloseTo(1);
  expect(b.output[0]).toBeCloseTo(0.66976155);expect(b.output[1]).toBeCloseTo(0.33023845);
  const a=attentionRow([-2,2],0,true);expect(a.weights).toEqual([1,0,0]);expect(a.output).toEqual([1,0]);
 });
 it("unmasked attention is independent of query position and combines the allowed values",()=>{
  const a=attentionRow([0,0],0,false),c=attentionRow([0,0],2,false);
  expect(a).toEqual(c);expect(a.weights).toEqual([1/3,1/3,1/3]);expect(a.output).toEqual([1,1]);
 });
 it("rejects invalid training counts and malformed vectors",()=>{
  expect(()=>trainEpochs(0.5,0)).toThrow();expect(()=>trainEpochs(0.5,1001)).toThrow();
  expect(()=>attentionRow([NaN,1],0,true)).toThrow();expect(()=>attentionRow([1,0],3,true)).toThrow();
  expect(()=>neuronOutput([1],[1,1,1],0,"linear")).toThrow();
 });
});
