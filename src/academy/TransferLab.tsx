"use client";
import { useState } from "react";
import { initialExperiences, learnPreferences, parseExperiences, recommendCamera, scoreComparison, scores, taskIds, taskLabels, type TaskId } from "./transfer-lab";

import { StSelect } from '@/components/ui/select';
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}`;

export function ContinualMatrix() {
  const [stage, setStage] = useState(0);
  const [task, setTask] = useState<TaskId>("drama");
  const comparison = scoreComparison(stage, task);
  return <div className="aca-resource aca-teaching">
    <p className="aca-kicker">ILLUSTRATIVE SCORES · NO TRAINING RUNS HERE</p>
    <h3>Look beyond the newest task</h3>
    <p>The exact fictional table from this lesson. Move through adaptation stages and watch earlier scores. These controls select observations; they do not train a model or simulate EWC.</p>
    <label htmlFor="transfer-stage">Adaptation stage: After {String.fromCharCode(65 + stage)}</label>
    <input id="transfer-stage" type="range" min="0" max="2" step="1" value={stage} onChange={e => setStage(Number(e.target.value))} style={{ width: "100%" }} />
    <label htmlFor="transfer-task">Inspect task</label>{" "}
    <StSelect id="transfer-task" value={task} onChange={e => setTask(e.target.value as TaskId)}>
      {taskIds.map(id => <option key={id} value={id}>{taskLabels[id]}</option>)}
    </StSelect>
    <div style={{ overflowX: "auto", marginTop: 16 }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <caption>Hypothetical performance, out of 100</caption>
        <thead><tr><th scope="col">Stage</th>{taskIds.map(id => <th key={id} scope="col">{taskLabels[id]}</th>)}</tr></thead>
        <tbody>{scores.map((row, i) => <tr key={i} style={{ background: i === stage ? "rgba(126,160,130,.18)" : undefined }}>
          <th scope="row">After {String.fromCharCode(65 + i)}{i === stage ? " ←" : ""}</th>
          {taskIds.map(id => <td key={id} style={{ textAlign: "center", padding: "10px 4px", fontWeight: id === task ? 700 : 400 }}>{row[id]}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <div style={{ display: "grid", gap: 12, marginTop: 20 }}>
      {taskIds.map(id => <div key={id}>
        <div>{taskLabels[id]}: {scores[stage][id]} / 100</div>
        <div style={{ height: 12, background: "rgba(150,150,150,.2)", borderRadius: 6 }}>
          <div style={{ height: "100%", width: `${scores[stage][id]}%`, background: id === task ? "#91b99a" : "#8993a4", borderRadius: 6 }} />
        </div>
      </div>)}
    </div>
    <div role="status" className="aca-feedback">
      <p><strong>{taskLabels[task]}: {comparison.score} / 100.</strong> Change since After A: {signed(comparison.changeFromAfterA)} score points.</p>
      {comparison.backwardChange !== null ? <p>Change since this task’s own adaptation: {signed(comparison.backwardChange)} points. {comparison.backwardChange < 0 ? "Earlier-task performance has declined in this fictional example." : "Earlier-task performance has not declined in this comparison."}</p> : <p>{comparison.directlyAdapted ? "This is the score just after this task’s own adaptation." : "This task has not yet received direct adaptation. A higher score alone does not establish forward transfer."}</p>}
    </div>
    <p>Try After C with Drama: 80 → 68, a decline of 12 points. Then inspect Documentary: 84 → 78, a decline of 6 points. Thriller’s 88 does not tell the whole story.</p>
    <p className="aca-footnote">These score differences describe the table, not causation. There is no pre-sequence baseline, matched control or uncertainty estimate here. Thriller’s 50 → 56 before C is a clue to investigate, not proof or a formal estimate of forward transfer. Repeated evaluations are needed.</p>
  </div>;
}

const initialJSON = JSON.stringify(initialExperiences, null, 2);
type LookupResult = { memory: ReturnType<typeof learnPreferences>; query: string; camera: string; tied: boolean };
export function PreferenceLookup() {
  const [text, setText] = useState(initialJSON);
  const [query, setQuery] = useState("create_loneliness");
  const [result, setResult] = useState<LookupResult | null>(null);
  const [error, setError] = useState("");
  function run() {
    try {
      const memory = learnPreferences(parseExperiences(text));
      if (!query.trim() || query.length > 100) throw new Error("Enter a goal of 1–100 characters.");
      setResult({ memory, query, ...recommendCamera(query, memory) });
      setError("");
    } catch (e) { setResult(null); setError(e instanceof Error ? e.message : "Could not read these experiences."); }
  }
  return <div className="aca-resource aca-teaching">
    <p className="aca-kicker">BROWSER DATA EXERCISE · EXACT LABEL LOOKUP</p>
    <h3>A memory table cannot make the leap for you</h3>
    <p>Edit the JSON data, then run the same counting mechanism as the Python example. Only approved records count. Nothing executes Python, trains a network or infers a new principle.</p>
    <label htmlFor="transfer-experiences">Experiences (JSON)</label>
    <textarea id="transfer-experiences" rows={17} maxLength={12000} spellCheck={false} value={text} onChange={e => { setText(e.target.value); setResult(null); setError(""); }} style={{ width: "100%", boxSizing: "border-box", fontFamily: "monospace" }} />
    <label htmlFor="transfer-query">Dramatic goal to look up</label>
    <input id="transfer-query" maxLength={100} value={query} onChange={e => { setQuery(e.target.value); setResult(null); setError(""); }} style={{ width: "100%", boxSizing: "border-box" }} />
    <div className="aca-actions">
      <button onClick={run}>Build memory and look up goal</button>
      <button onClick={() => { setText(initialJSON); setQuery("create_loneliness"); setResult(null); setError(""); }}>Reset experiences</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {result && <div role="status" className="aca-feedback">
      <p><strong>Output: {result.camera}</strong></p>
      <p>Queried exact label: {result.query}</p>
      {result.camera === "insufficient_evidence" ? <p>No approved experience has this exact goal. Similar words and meanings are not compared.</p> : <p>This is a count-based lookup, not a judgment that this shot suits your new scene.</p>}
      {result.tied && <p>Counts are tied. Like Python’s max over an insertion-ordered dictionary, this example returns the first encountered camera among the tied leaders. That tie-break is not artistic evidence.</p>}
      <ul>{Array.from(result.memory, ([goal, cameras]) => <li key={goal}><strong>{goal}</strong>: {Array.from(cameras, ([camera, count]) => `${camera} = ${count}`).join("; ")}</li>)}</ul>
      {result.memory.size === 0 && <p>No approved experiences were stored.</p>}
    </div>}
    <p>Try preserve_ambiguity: expect static. Then try create_loneliness: expect insufficient_evidence. Add an approved create_loneliness example and rerun: now it is recall of an explicit label, not transfer. Set approved to false to see it disappear.</p>
    <p className="aca-footnote">Use JSON true/false and double quotes. Labels match exactly, including spaces and capitalization. At most 30 records; lab edits last for this page visit. Save observations in your notebook. Real generalization would need a richer representation and held-out evaluation.</p>
  </div>;
}

const boundaryCases = {
  bird: { label: "Drama → nature documentary", technique: "Copy the psychological-drama push-in and describe the bird’s inner emotion.", principle: "Consider how a push-in changes audience attention, without claiming evidence of the bird’s inner state.", missing: "Documentary intent, observable behavior, ethical framing and the filmmaker’s desired audience relationship. A push-in itself is not universally forbidden." },
  comedy: { label: "Drama → comedy", technique: "Always remove explicit emotional cues because the director previously wanted subtlety.", principle: "Ask whether an extra explanation repeats what the audience already knows or serves a necessary comic purpose.", missing: "The setup, timing, audience knowledge and intended joke. Genre names alone do not establish transfer distance or the right edit." },
  overwhelm: { label: "Subtlety → emotional overwhelm", technique: "Remove the close-up and music because earlier scenes rewarded restraint.", principle: "Reconsider the rule’s scope: does this moment invite inference, or deliberately overwhelm the audience?", missing: "The current directing intention and alternatives. A deliberate exception can expose a limit in the abstraction without erasing earlier episodes." },
};
export function TransferBoundary() {
  const [caseId, setCaseId] = useState<keyof typeof boundaryCases>("bird");
  const [shown, setShown] = useState(false);
  const c = boundaryCases[caseId];
  return <div className="aca-resource aca-teaching">
    <p className="aca-kicker">PREWRITTEN COMPARISON · NOT AN AI EVALUATOR</p>
    <h3>Transfer a relationship, then check its scope</h3>
    <label htmlFor="transfer-case">New situation</label>{" "}
    <StSelect style={{ maxWidth: "100%" }} id="transfer-case" value={caseId} onChange={e => { setCaseId(e.target.value as keyof typeof boundaryCases); setShown(false); }}>
      {Object.entries(boundaryCases).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
    </StSelect>
    <div className="aca-resource"><strong>Mechanical reuse</strong><p>{c.technique}</p></div>
    <p>Before opening the comparison, name one condition that the old rule leaves out.</p>
    <button aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? "Hide comparison" : "Show a context-sensitive alternative"}</button>
    {shown && <div role="status" className="aca-feedback"><p><strong>Candidate reasoning:</strong> {c.principle}</p><p><strong>Evidence still needed:</strong> {c.missing}</p></div>}
    <p className="aca-footnote">Neither card establishes a correct artistic answer or demonstrates learned transfer. Compare the same model with and without directing experience on held-out scenes; preserve prompts, budgets and evidence. The final nature-documentary question remains open for your notebook.</p>
  </div>;
}
