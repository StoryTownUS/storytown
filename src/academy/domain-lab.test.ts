import {describe,it,expect} from "vitest";
import {approveDemoProposal,initialDemoProject,runDomainRequest} from "./domain-lab";
describe("fictional domain permissions",()=>{
 it("requires an approved current proposal without mutating the starting state",()=>{
  const start=initialDemoProject();
  const proposed=runDomainRequest(start,"coverage","proposeCameraSetup","demo-film").state;
  expect(start.proposal).toBeNull();expect(proposed.framing).toBe("close-up");
  expect(runDomainRequest(proposed,"coverage","commitCoverageChange","demo-film").outcome).toBe("Blocked");
  const approved=approveDemoProposal(proposed);
  const committed=runDomainRequest(approved,"coverage","commitCoverageChange","demo-film");
  expect(committed.state.framing).toBe("wide two-shot");expect(committed.state.version).toBe(2);
  expect(runDomainRequest(committed.state,"coverage","commitCoverageChange","demo-film").outcome).toBe("Blocked");
 });
 it("never lets approval grant another domain or project access",()=>{
  const state=approveDemoProposal(runDomainRequest(initialDemoProject(),"coverage","proposeCameraSetup","demo-film").state);
  for(const tool of ["rewriteScreenplay","deleteProject","getEditPlan"])expect(runDomainRequest(state,"coverage",tool,"demo-film").outcome).toBe("Blocked");
  expect(runDomainRequest(state,"coverage","commitCoverageChange","other-film").outcome).toBe("Blocked");
  expect(runDomainRequest(state,"editing","commitCoverageChange","demo-film").outcome).toBe("Blocked");
 });
 it("rejects stale and foreign scene proposals even if approved",()=>{
  const state=approveDemoProposal(runDomainRequest(initialDemoProject(),"coverage","proposeCameraSetup","demo-film").state);
  expect(runDomainRequest({...state,version:2},"coverage","commitCoverageChange","demo-film").outcome).toBe("Blocked");
  expect(runDomainRequest({...state,proposal:{...state.proposal!,sceneId:"other-scene"}},"coverage","commitCoverageChange","demo-film").outcome).toBe("Blocked");
 });
 it("permits domain reads without changing demo project data",()=>{
  const state=initialDemoProject();
  for(const [domain,tool] of [["coverage","getSceneCoverage"],["editing","getEditPlan"],["continuity","getContinuityReferences"]] as const){const r=runDomainRequest(state,domain,tool,"demo-film");expect(r.outcome).toBe("Read");expect(r.state).toBe(state);}
 });
});
