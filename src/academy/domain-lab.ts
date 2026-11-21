export const domainNames = {
  coverage: "Cinematography → Coverage",
  editing: "Editing → Finish",
  continuity: "Continuity → Visual Bible",
} as const;
export type Domain = keyof typeof domainNames;
export const domainTools: Record<Domain, readonly string[]> = {
  coverage: ["getSceneCoverage", "proposeCameraSetup", "commitCoverageChange"],
  editing: ["getEditPlan"],
  continuity: ["getContinuityReferences"],
};
export type DemoProposal = {
  id: string; projectId: string; sceneId: string; baseVersion: number;
  framing: string; approved: boolean; applied: boolean;
};
export type DemoProject = {
  projectId: string; sceneId: string; version: number; framing: string;
  proposal: DemoProposal | null;
};
export const initialDemoProject = (): DemoProject => ({
  projectId: "demo-film", sceneId: "scene-distance", version: 1,
  framing: "close-up", proposal: null,
});
export function approveDemoProposal(state: DemoProject): DemoProject {
  if (!state.proposal || state.proposal.applied || state.proposal.baseVersion !== state.version) return state;
  return { ...state, proposal: { ...state.proposal, approved: true } };
}
export function runDomainRequest(state: DemoProject, domain: Domain, tool: string, projectId: string) {
  const blocked = (reason: string) => ({ state, outcome: "Blocked", message: reason });
  if (projectId !== state.projectId) return blocked("The specialist has no access to the requested project.");
  if (!domainTools[domain].includes(tool)) return blocked(`${tool} is outside this specialist’s allowed tool set. Approval cannot grant an unavailable tool.`);
  if (tool === "getSceneCoverage") return { state, outcome: "Read", message: `${state.sceneId}, version ${state.version}: ${state.framing}. No change.` };
  if (tool === "getEditPlan") return { state, outcome: "Read", message: "Fictional edit constraint: preserve a time transition. No timeline change." };
  if (tool === "getContinuityReferences") return { state, outcome: "Read", message: "Fictional reference: retain the approved character and screen direction. No Bible change." };
  if (tool === "proposeCameraSetup") {
    const proposal: DemoProposal = { id: `demo-wide-v${state.version}`, projectId: state.projectId, sceneId: state.sceneId, baseVersion: state.version, framing: "wide two-shot", approved: false, applied: false };
    return { state: { ...state, proposal }, outcome: "Proposed", message: "Prewritten wide two-shot proposal. Current coverage is unchanged; approval is not implied." };
  }
  const p = state.proposal;
  if (!p) return blocked("No proposal exists. Request a proposal first.");
  if (p.projectId !== state.projectId || p.sceneId !== state.sceneId) return blocked("The proposal belongs to a different project or scene.");
  if (p.applied) return blocked("This proposal was already applied; it will not be applied twice.");
  if (p.baseVersion !== state.version) return blocked("The scene changed after the proposal. Review a fresh proposal instead.");
  if (!p.approved) return blocked("The filmmaker has not approved this exact proposal.");
  return { state: { ...state, version: state.version + 1, framing: p.framing, proposal: { ...p, applied: true } }, outcome: "Applied to demo", message: "The approved proposal passed these toy checks. Only the fictional in-page coverage changed." };
}
