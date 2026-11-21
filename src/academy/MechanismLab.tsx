"use client";
import { useState } from "react";

export default function MechanismLab({moduleId}:{moduleId:string}) {
  const [step,setStep] = useState(0), [limit,setLimit] = useState(3), [trace,setTrace] = useState<string[]>([]);
  const [candidate,setCandidate] = useState('{"framing":"medium"}');
  const [scene,setScene] = useState("confrontation_04"), [query,setQuery] = useState("new_scene");
  const [records,setRecords] = useState<{scene:string;proposal:string;decision:string}[]>([]);
  const [wrong,setWrong] = useState(false);
  if(moduleId==="1.4")return <div className="aca-resource aca-teaching"><h3>Change the candidate. Run bounded retries.</h3>
    <p>Constrained JavaScript simulation of Part 10. JSON data is parsed, never executed as code. No AI or project changes.</p>
    <label>Candidate JSON <textarea aria-label="Retry candidate JSON" rows={3} value={candidate} maxLength={1000} onChange={e=>setCandidate(e.target.value)}/></label>
    <label>Maximum attempts: {limit} <input aria-label="Retry limit" type="range" min="1" max="5" value={limit} onChange={e=>setLimit(Number(e.target.value))}/></label>
    <pre><code>{`for attempt in range(${limit}):\n    shot = generator()  # always returns your JSON\n    valid, message = validate_shot(shot)\n    if valid: return success\nreturn failure`}</code></pre>
    <button onClick={()=>{try{const shot:unknown=JSON.parse(candidate);if(!shot||typeof shot!=="object"||Array.isArray(shot))throw Error("Use a JSON object.");const log:string[]=[];for(let i=1;i<=limit;i++){const error=!("framing" in shot)?"Missing framing":!("movement" in shot)?"Missing movement":null;log.push(`Attempt ${i}: ${error||"Valid by key presence; stop successfully."}`);if(!error){setTrace(log);return;}}setTrace([...log,"Maximum attempts reached; stop."]);}catch(e){setTrace([e instanceof Error?e.message:"Invalid JSON"]);}}}>Run simulation</button>
    <button onClick={()=>setCandidate('{"framing":"medium","movement":"static"}')}>Add missing movement</button>
    <ol aria-live="polite">{trace.map((t,i)=><li key={i}>{t}</li>)}</ol>
    <p>Try null as a field value: presence-only validation accepts it. A production schema needs value checks, too. This simulation does not reproduce Python exceptions for arbitrary inputs.</p>
  </div>;
  if(moduleId==="2.1")return <div className="aca-resource aca-teaching"><h3>Put an episode in memory. Try to find it.</h3>
    <p>Session-only browser list, analogous to the Python list. Refresh clears these example records. Your personal notebook is separate.</p>
    <label>Episode scene <input aria-label="Episode scene ID" maxLength={80} value={scene} onChange={e=>setScene(e.target.value)}/></label>
    <button disabled={!scene.trim()} onClick={()=>setRecords([...records,{scene:scene.trim(),proposal:"slow dolly-in",decision:"rejected: reveals emotion too early"}])}>Remember rejection</button>
    <label>Retrieve by exact scene <input aria-label="Memory lookup scene ID" maxLength={80} value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <pre><code>{`memory["scene"] == ${JSON.stringify(query)}`}</code></pre>
    <p role="status">Stored episodes: {records.length}. Exact matches: {records.filter(r=>r.scene===query).length}.</p>
    <ul>{records.filter(r=>r.scene===query).map((r,i)=><li key={i}>{r.scene}: {r.proposal} → {r.decision}</li>)}</ul>
    <button onClick={()=>setQuery(scene.trim())}>Use the stored scene ID</button><button onClick={()=>setRecords([])}>Reset example memory</button>
    <p>A similar dramatic situation with a different ID returns no match. This is storage and exact lookup, not semantic retrieval, abstraction or model training.</p>
  </div>;
  const stages=["Read original screenplay", "Interpret dramatic intention", "Propose coverage", "Check continuity", "Present alternatives to filmmaker"];
  return <div className="aca-resource aca-teaching"><h3>Follow one interpretation through a workflow.</h3>
    <p>Deterministic illustration. The fictional source is fixed: the character conceals an act of kindness. No model runs.</p>
    <label><input type="checkbox" checked={wrong} onChange={e=>{setWrong(e.target.checked);setStep(0);}}/> Inject a mistaken “betrayal” interpretation</label>
    <ol>{stages.map((stage,i)=><li key={stage}><strong>{i===step?"Current: ":i<step?"Done: ":"Next: "}</strong>{stage}</li>)}</ol>
    <p role="status">{step===0?"Source: concealed kindness.":step===1?`Writer interpretation: ${wrong?"betrayal (incorrect)":"concealed kindness"}.`:step===2?`Cinematographer proposes ${wrong?"ominous asymmetry":"a restrained reveal"}.`:step===3?"Editor: the toy sequence is internally consistent. This check does not validate the original interpretation.":`No storyboard changed. ${wrong?"The chain was coherent but dramatically wrong.":"Present the proposal for the filmmaker's judgment."}`}</p>
    <button disabled={step===4} onClick={()=>setStep(step+1)}>Run next stage</button><button onClick={()=>setStep(0)}>Restart trace</button>
    <p>Different role labels do not prove separate training. Preserve the source alongside derived interpretations to locate where an error entered.</p>
  </div>;
}
