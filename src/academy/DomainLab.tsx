"use client";
import { useState } from "react";
import { approveDemoProposal, domainNames, domainTools, initialDemoProject, runDomainRequest, type Domain } from "./domain-lab";

import { StSelect } from '@/components/ui/select';
export function OneADMap() {
  return <div className="aca-resource aca-teaching">
    <p className="aca-kicker">PROPOSED LOGICAL ARCHITECTURE</p>
    <h3>One collaborator, several bounded capabilities</h3>
    <div className="aca-resource"><strong>Filmmaker ↔ AD / CoDirector</strong><p>One conversational identity interprets intention, gathers perspectives and explains tradeoffs.</p></div>
    <p>Delegation passes through orchestration: select the task, prepare authorized context, enforce permissions.</p>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 10 }}>
      {Object.entries(domainNames).map(([id, title]) => <div className="aca-resource" key={id}><strong>{title}</strong><p>{id === "coverage" ? "Camera setups, blocking and coverage proposals." : id === "editing" ? "Edit structure, timeline constraints and proposed changes." : "Approved identities, references and consistency checks."}</p></div>)}
    </div>
    <div className="aca-resource"><strong>Shared project state · stable shot and scene IDs</strong><p>Services read permitted records and submit proposals. Validated, authorized writes go through an application boundary. Shared storage does not mean unrestricted access or that all records enter every model’s context.</p></div>
    <p className="aca-footnote">This diagram is a design proposal, not a map of verified production endpoints. The same underlying model could support bounded calls in several domains. More roles do not establish more intelligence, parameter changes or a benefit from multi-agent collaboration.</p>
  </div>;
}

const attempts = ["getSceneCoverage", "proposeCameraSetup", "commitCoverageChange", "getEditPlan", "getContinuityReferences", "rewriteScreenplay", "deleteProject"];
export function DomainPermissionLab() {
  const [project, setProject] = useState(initialDemoProject);
  const [domain, setDomain] = useState<Domain>("coverage");
  const [tool, setTool] = useState("proposeCameraSetup");
  const [target, setTarget] = useState("demo-film");
  const [trace, setTrace] = useState<{ id: number; text: string }[]>([]);
  const [nextTrace, setNextTrace] = useState(1);
  function log(text: string) { setTrace(rows => [...rows, { id: nextTrace, text }]); setNextTrace(n => n + 1); }
  return <div className="aca-resource aca-teaching">
    <p className="aca-kicker">FICTIONAL BROWSER SIMULATION · NO REAL PROJECT OR MODEL</p>
    <h3>Try a request. Let the software boundary decide.</h3>
    <p>The AD remains one conversational identity. Select a specialist and attempted operation. Requests include intentionally unavailable tools so you can see a denial. The local checker represents a small part of what a real trusted backend must enforce.</p>
    <label htmlFor="ad-domain">Specialist</label>{" "}
    <StSelect style={{ maxWidth: "100%" }} id="ad-domain" value={domain} onChange={e => setDomain(e.target.value as Domain)}>{Object.entries(domainNames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</StSelect>
    <p><strong>Allowed toy tools:</strong> {domainTools[domain].join(", ")}</p>
    <label htmlFor="ad-tool">Attempted operation</label>{" "}
    <StSelect style={{ maxWidth: "100%" }} id="ad-tool" value={tool} onChange={e => setTool(e.target.value)}>{attempts.map(t => <option key={t} value={t}>{t}</option>)}</StSelect>
    <p><label htmlFor="ad-project">Requested project</label>{" "}<StSelect id="ad-project" value={target} onChange={e => setTarget(e.target.value)}><option value="demo-film">Authorized demo film</option><option value="other-film">Another film (not authorized)</option></StSelect></p>
    <div className="aca-actions">
      <button onClick={() => { const r = runDomainRequest(project, domain, tool, target); setProject(r.state); log(`${domainNames[domain]} · ${tool} → ${r.outcome}: ${r.message}`); }}>Run attempted request</button>
      <button disabled={!project.proposal || project.proposal.approved || project.proposal.applied || project.proposal.baseVersion !== project.version} onClick={() => { setProject(approveDemoProposal(project)); log(`Simulated filmmaker approval for ${project.proposal!.id}. Coverage is still unchanged.`); }}>Simulate approval of this proposal</button>
      <button onClick={() => { setProject({ ...project, version: project.version + 1 }); log("A separate fictional scene edit advanced its version. Old proposals must be reviewed again."); }}>Simulate another scene edit</button>
      <button onClick={() => { setProject(initialDemoProject()); setDomain("coverage"); setTool("proposeCameraSetup"); setTarget("demo-film"); setTrace([]); setNextTrace(1); }}>Reset demo</button>
    </div>
    <div className="aca-resource" aria-live="polite">
      <p><strong>Demo coverage:</strong> {project.framing} · scene version {project.version}.</p>
      <p><strong>Proposal:</strong> {project.proposal ? `${project.proposal.id} · ${project.proposal.framing} · based on v${project.proposal.baseVersion} · ${project.proposal.applied ? "applied to demo" : project.proposal.approved ? "approved in demo" : "awaiting approval"}` : "none"}.</p>
    </div>
    <ol role="log" aria-label="Domain request trace">{trace.map(row => <li key={row.id}>{row.text}</li>)}</ol>
    <p>Try: request a camera proposal → attempt a commit → approve that proposal → attempt the commit again. Then try rewriteScreenplay: approval does not add that permission. Change the project or advance the scene version to test other boundaries.</p>
    <p className="aca-footnote">Only ephemeral in-page data changes. The approval button is a learner-controlled simulation, not authentication or a secure production authorization mechanism. Real enforcement must live in trusted application/server code with project ownership, scoped approval, validation and concurrency handling. No actual AD, Coverage, screenplay, database or API is modified; model weights do not change.</p>
  </div>;
}
