import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {compareSceneFeatures,sceneFeatures,translatedBlocking} from "./representation-lab";
import {lesson34} from "./content/lesson-3-4";
describe("representation and geometric transformations",()=>{
 it("preserves relative geometry only when the entire arrangement translates",()=>{
  const initial=translatedBlocking(0,true),all=translatedBlocking(3,true),actor=translatedBlocking(3,false);
  expect(all.relativeA).toEqual(initial.relativeA);expect(all.distanceA).toBe(initial.distanceA);
  expect(all.actorA.x-initial.actorA.x).toBe(3);expect(all.camera.x-initial.camera.x).toBe(3);
  expect(actor.relativeA).toEqual({x:5,y:2});expect(actor.distanceA).toBeCloseTo(Math.sqrt(29));
  expect(actor.camera).toEqual(initial.camera);expect(actor.actorB).toEqual(initial.actorB);
 });
 it("matches the supplied nonzero similarities without implying artistic equivalence",()=>{
  expect(compareSceneFeatures(sceneFeatures.drama_scene,1).cosine).toBeCloseTo(1);
  expect(compareSceneFeatures(sceneFeatures.thriller_scene,1).cosine?.toFixed(3)).toBe("0.993");
  expect(compareSceneFeatures(sceneFeatures.comedy_scene,1).cosine?.toFixed(3)).toBe("0.940");
  expect(compareSceneFeatures(sceneFeatures.documentary_scene,1).cosine?.toFixed(3)).toBe("0.995");
 });
 it("keeps nonzero cosine invariant under positive scaling while magnitude changes",()=>{
  const a=compareSceneFeatures(sceneFeatures.comedy_scene,0.5),b=compareSceneFeatures(sceneFeatures.comedy_scene,2);
  expect(a.cosine).toBeCloseTo(b.cosine!);expect(b.magnitude).toBeCloseTo(a.magnitude*4);expect(a.distance).not.toBe(b.distance);
  expect(compareSceneFeatures(sceneFeatures.comedy_scene,0).cosine).toBeNull();
  expect(compareSceneFeatures([0,0,0],1).cosine).toBeNull();
 });
 it("rejects incompatible dimensions and nonfinite or out-of-range controls",()=>{
  for(const values of [[1,2],[NaN,0,0],[1.1,0,0]])expect(()=>compareSceneFeatures(values,1)).toThrow();
  expect(()=>compareSceneFeatures([1,0,0],Infinity)).toThrow();expect(()=>translatedBlocking(-1,true)).toThrow();
 });
 it("retains the complete source inventory, preface and explicit notation repairs",()=>{
  const archive=readFileSync("public/academy/lectures/3.4-supplied.txt","utf8");
  expect(createHash("sha256").update(archive).digest("hex")).toBe(lesson34.source?.sha256);
  expect(lesson34.sections.map(s=>s.id)).toEqual(["previous-exercise","introduction",...Array.from({length:29},(_,i)=>`part-${i+1}`),"phase-3-complete"]);
  expect(lesson34.sections[0].markdown).toContain("we can know whether the system improved on the particular evaluation");
  for(const id of ["part-3","part-7"])expect(lesson34.sections.find(s=>s.id===id)!.markdown).toContain("Editorial notation repair");
  expect(lesson34.sections.at(-1)!.markdown).toContain("4.1 — Neural Networks, Tensors, and Transformers");
 });
});
