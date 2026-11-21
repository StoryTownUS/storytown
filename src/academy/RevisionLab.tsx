"use client";
import {useState} from "react";
import {exampleEpisodes,parseEpisodes,groupEpisodes,revisionCases,scopeMatches,initialHypothesis,reviseHypothesis,type Episode,type Scope} from "./revision-lab";

import { StSelect } from '@/components/ui/select';
export function EvidenceMap(){
  return <figure className="aca-resource aca-teaching" aria-label="Episode, interpretation and abstraction have different evidence status">
    <figcaption><strong>One decision, three levels of claim</strong></figcaption>
    <ol style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(min(100%, 180px), 1fr))",gap:20,paddingLeft:20}}>
      <li><strong>Episode · what happened</strong><p>Scene 12: tracking rejected, static approved.</p><small>Check against the approved shot record.</small></li>
      <li><strong>Interpretation · why it may have happened</strong><p>The movement made emotion too explicit.</p><small>Check the filmmaker’s explanation; do not invent it.</small></li>
      <li><strong>Abstraction · what might transfer</strong><p>Restraint may preserve dramatic ambiguity.</p><small>A hypothesis, linked back to evidence and tested on new scenes.</small></li>
    </ol><p>Evidence supports an interpretation; an interpretation suggests a principle. These arrows are hypotheses to investigate, not automatic proof. An illustrative confidence score does not make the last claim true.</p>
  </figure>;
}

export function GroupingLab(){
  const [raw,setRaw]=useState(JSON.stringify(exampleEpisodes,null,2)),[episodes,setEpisodes]=useState<Episode[]>(exampleEpisodes);
  const [approvedOnly,setApprovedOnly]=useState(false),[error,setError]=useState("");
  const groups=groupEpisodes(episodes,approvedOnly);
  return <div className="aca-resource aca-teaching">
    <h3>Change an episode. Watch its group move.</h3>
    <p>Constrained browser adaptation of the Python example. JSON is data: no submitted code, model, consolidation service or training runs.</p>
    <label>Episode JSON <textarea aria-label="Consolidation episode JSON" rows={11} maxLength={12000} value={raw} onChange={e=>setRaw(e.target.value)}/></label>
    <div className="aca-actions"><button onClick={()=>{try{setEpisodes(parseEpisodes(raw));setError("");}catch(e){setEpisodes([]);setError(e instanceof Error?e.message:"Invalid episode JSON.");}}}>Group by dramatic goal</button>
      <button onClick={()=>{setRaw(JSON.stringify(exampleEpisodes,null,2));setEpisodes(exampleEpisodes);setApprovedOnly(false);setError("");}}>Reset episodes</button></div>
    <label><input type="checkbox" checked={approvedOnly} onChange={e=>setApprovedOnly(e.target.checked)}/> Show approved episodes only (extra filter; the supplied Python groups all records)</label>
    {error&&<p role="alert">{error}</p>}
    <p role="status">{groups.length} {groups.length===1?"group":"groups"} · {groups.reduce((sum,g)=>sum+g.items.length,0)} episodes. Grouping is not abstraction.</p>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(min(100%, 220px), 1fr))",gap:16}}>{groups.map(g=><div key={g.goal} style={{border:"1px solid var(--aca-line)",padding:16,borderRadius:10}}>
      <h4>{g.goal}</h4><ul>{g.items.map(e=><li key={e.id}><strong>{e.id}</strong> · {e.project}<br/>{e.choice} · {e.approved?"approved":"not approved"}</li>)}</ul>
    </div>)}</div>
    <p>Try changing E3’s goal to preserve_ambiguity while retaining its project and push-in choice. Then mark E2 unapproved and toggle the filter. Same goal does not guarantee identical circumstances or a single correct choice.</p>
  </div>;
}

export function RevisionTimeline(){
  const [caseId,setCaseId]=useState<(typeof revisionCases)[number]["id"]>("context"),[scope,setScope]=useState<Scope>("all");
  const [relation,setRelation]=useState(""),[checked,setChecked]=useState(false),[history,setHistory]=useState(initialHypothesis);
  const c=revisionCases.find(x=>x.id===caseId)!;
  const matches=scopeMatches(scope,c);
  return <div className="aca-resource aca-teaching">
    <h3>A new decision arrives. Which kind of difference is it?</h3>
    <p>Fixed fictional cases and prewritten hypotheses, not model-generated insights. This timeline is session-only; personal notes and exercise completion are saved separately.</p>
    <label>New evidence <StSelect aria-label="Revision evidence case" value={caseId} onChange={e=>{setCaseId(e.target.value as typeof caseId);setChecked(false);setRelation("");setHistory(initialHypothesis());}}>{revisionCases.map(x=><option value={x.id} key={x.id}>{x.title}</option>)}</StSelect></label>
    <blockquote>{c.event}</blockquote>
    <label>Apply the candidate within <StSelect aria-label="Hypothesis scope" value={scope} onChange={e=>setScope(e.target.value as Scope)}><option value="all">Every project and intention</option><option value="project">Drama_A only</option><option value="goal">Goal: preserve_ambiguity only</option></StSelect></label>
    <p role="status">Scope match: {matches?"yes":"no"}. A scope match only permits considering a hypothesis; it does not prove it is appropriate.</p>
    <label>Classify the difference <StSelect aria-label="Difference classification" value={relation} onChange={e=>{setRelation(e.target.value);setChecked(false);}}><option value="">Choose a relationship</option>{["supersession","contextual difference","genuine conflict"].map(r=><option key={r}>{r}</option>)}</StSelect></label>
    <button disabled={!relation} onClick={()=>setChecked(true)}>Check the relationship</button>
    {checked&&<p aria-live="polite"><strong>{relation===c.relation?"That fits the stated facts. ":`Review: this case states ${c.relation}. `}</strong>{c.explanation}</p>}
    <h4>Inspect the revision history</h4>
    <p>Version 1 deliberately overgeneralizes from two Drama_A episodes. Try limiting its scope before deciding whether the new evidence actually challenges it.</p>
    <ol>{history.map(v=><li key={v.version}><strong>Version {v.version} · {v.status}</strong><p>{v.statement}</p><p>Recorded scope: {v.scope==="all"?"all projects and intentions":v.scope==="project"?"Drama_A":"preserve_ambiguity"}.</p><p>Evidence links: {v.evidence.join(", ")}. {v.version===1?"E1/E2: Drama_A, static camera, ambiguity.":c.event}</p></li>)}</ol>
    <button disabled={!checked||relation!==c.relation||caseId==="conflict"||history.length>1} onClick={()=>setHistory(reviseHypothesis(history,caseId,scope))}>Record a proposed revision</button>
    {caseId==="conflict"&&<p>Resolve which instruction is authoritative before proposing a revision. No version is overwritten.</p>}
    {history.length>1&&<p role="status">The old hypothesis and its evidence remain visible. Version 2 is still a hypothesis; no test has established improvement. Plan held-out scenes and a comparison in your notebook.</p>}
    <p>E3 is the thriller push-in example from Part 9. E4 is the selected case above. Moving to another case resets this illustration. Nothing in StoryTown’s real memory or model weights changes.</p>
  </div>;
}
