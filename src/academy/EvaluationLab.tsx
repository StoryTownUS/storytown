"use client";
import { useState } from "react";
import { downloadText } from "./progress";
import { compareScores, fixtureCases, fixtureOutputs, pairedScores, parseFixtureOutputs, runFixtureSuite } from "./eval-lab";

import { StSelect } from '@/components/ui/select';
export function HarnessMap() {
  const cards = [
    ["1 · Cases", "Versioned scene inputs and constraints. Keep development and held-out cases separate."],
    ["2 · System run", "Capture outputs and the model, prompt, memory, tools and source versions actually used."],
    ["3 · Evaluation", "Apply explicit technical checks and appropriate human or validated judge assessments."],
    ["4 · Report + trace", "Link each score to its case and run. Keep failures and disagreement visible."],
  ];
  return <div className="aca-resource aca-teaching">
    <p className="aca-kicker">A HARNESS ORGANIZES EVIDENCE</p>
    <h3>What goes into a trustworthy result?</h3>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))", gap: 12 }}>
      {cards.map(([title, body]) => <div className="aca-resource" key={title}><strong>{title}</strong><p>{body}</p></div>)}
    </div>
    <p className="aca-footnote">This diagram describes a research workflow. The browser exercise below uses fixed label fixtures only; it does not run StoryTown or an AI model.</p>
  </div>;
}

const initialOutputs = JSON.stringify(fixtureOutputs, null, 2);
export function MiniEvalHarness() {
  const [text, setText] = useState(initialOutputs);
  const [report, setReport] = useState<ReturnType<typeof runFixtureSuite> | null>(null);
  const [error, setError] = useState("");
  function run() {
    try { setReport(runFixtureSuite(parseFixtureOutputs(text))); setError(""); }
    catch (e) { setReport(null); setError(e instanceof Error ? e.message : "Cannot evaluate this data."); }
  }
  return <div className="aca-resource aca-teaching">
    <p className="aca-kicker">LOCAL FIXTURE RUNNER · NO MODEL OR PYTHON EXECUTION</p>
    <h3>Run a tiny evaluation harness</h3>
    <p>These are the two cases from the supplied Python. A check passes only when its exact label appears in the output array.</p>
    <ul>{fixtureCases.map(c => <li key={c.id}><strong>{c.id}</strong>: {c.required.join(", ")}</li>)}</ul>
    <label htmlFor="eval-outputs">System outputs (editable JSON labels)</label>
    <textarea id="eval-outputs" spellCheck={false} rows={11} maxLength={10000} value={text} onChange={e => { setText(e.target.value); setReport(null); setError(""); }} style={{ width: "100%", boxSizing: "border-box", fontFamily: "monospace" }} />
    <div className="aca-actions">
      <button onClick={run}>Run label checks</button>
      <button onClick={() => { setText(initialOutputs); setReport(null); setError(""); }}>Reset outputs</button>
      <button disabled={!report} onClick={() => report && downloadText("academy-3.1-fixture-report.json", JSON.stringify(report, null, 2))}>Download fixture report</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {report && <div role="status" className="aca-feedback">
      <p><strong>Mean case score: {report.meanCaseScore.toFixed(2)} / 1</strong></p>
      {report.cases.map(c => <div className="aca-resource" key={c.id}>
        <strong>{c.id}: {c.score.toFixed(2)}</strong>
        <ul>{c.checks.map(check => <li key={check.label}>{check.present ? "Present" : "Missing"}: {check.label}</li>)}</ul>
      </div>)}
      <p>Artistic quality: <strong>not evaluated.</strong> Learning: <strong>not evaluated.</strong></p>
      <details><summary>Inspect the captured fixture report</summary><pre style={{ overflowX: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(report, null, 2)}</pre></details>
    </div>}
    <p>Try adding no_dialogue to scene_002. The mean becomes 1.00. Does that prove the recommendation serves the scene? No: the program checked labels, not an actual shot, constraint fulfillment or creative quality.</p>
    <p className="aca-footnote">This is public teaching data, never a protected held-out benchmark. Duplicate labels earn no extra credit; unknown labels earn none. Missing scene outputs are errors, not silently skipped cases. Use [] for an empty output. Edits are temporary; export the report or save observations in your notebook.</p>
  </div>;
}

const scoreDraft = () => pairedScores.map(r => ({ id: r.id, baseline: String(r.baseline), memory: String(r.memory) }));
const points = (x: number) => `${x > 1e-12 ? "+" : x < -1e-12 ? "−" : ""}${Math.abs(x * 100).toFixed(1)}`;
export function PairedComparison() {
  const [draft, setDraft] = useState(scoreDraft);
  const [report, setReport] = useState<ReturnType<typeof compareScores> | null>(compareScores(pairedScores));
  const [error, setError] = useState("");
  function run() {
    try {
      if (draft.some(r => !r.baseline.trim() || !r.memory.trim())) throw new Error("Fill in both scores for every case.");
      setReport(compareScores(draft.map(r => ({ id: r.id, baseline: Number(r.baseline), memory: Number(r.memory) }))));
      setError("");
    } catch (e) { setReport(null); setError(e instanceof Error ? e.message : "Cannot compare these scores."); }
  }
  return <div className="aca-resource aca-teaching">
    <p className="aca-kicker">FOUR HYPOTHETICAL PAIRS · DESCRIPTIVE ARITHMETIC</p>
    <h3>A better average can hide a worse scene</h3>
    <p>The initial scores exactly match the supplied example. Edit scores between 0 and 1, then compare the same four case IDs. This computes means and differences, not statistical significance or artistic truth.</p>
    <div style={{ display: "grid", gap: 10 }}>
      {draft.map(row => <fieldset key={row.id} style={{ minWidth: 0 }}><legend>{row.id}</legend>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))", gap: 10 }}>
          {(["baseline", "memory"] as const).map(condition => <label key={condition}>{condition === "baseline" ? "Baseline" : "Memory"}
            <input type="number" min="0" max="1" step="any" aria-label={`${row.id} ${condition}`} value={row[condition]} onChange={e => { setDraft(draft.map(r => r.id === row.id ? { ...r, [condition]: e.target.value } : r)); setReport(null); setError(""); }} style={{ width: "100%", boxSizing: "border-box" }} />
          </label>)}
        </div>
      </fieldset>)}
    </div>
    <div className="aca-actions"><button onClick={run}>Compare paired scores</button><button onClick={() => { setDraft(scoreDraft()); setReport(compareScores(pairedScores)); setError(""); }}>Reset scores</button></div>
    {error && <p role="alert">{error}</p>}
    {report && <div role="status" className="aca-feedback">
      <p>Baseline mean: <strong>{report.baselineMean.toFixed(4)}</strong>. Memory mean: <strong>{report.memoryMean.toFixed(4)}</strong>.</p>
      <p>Mean difference: <strong>{points(report.difference)} percentage points</strong> on this 0–1 score scale. This is not a relative percent increase.</p>
      <ul>{report.cases.map(r => <li key={r.id}>{r.id}: {points(r.difference)} points{report.regressions.includes(r.id) ? " · regression" : ""}</li>)}</ul>
      <p>Cases with lower scores: {report.regressions.length ? report.regressions.join(", ") : "none in this sample"}.</p>
    </div>}
    <p>In the supplied example, the mean rises 7.5 points while scene_004 falls 5.0 points. Keep that failure in the report. Inspect what the score actually measures before attributing the change to directing experience.</p>
    <p className="aca-footnote">No uncertainty estimate, randomization, judge validation or causal control is supplied by this arithmetic. All scores are hypothetical and learner edits are temporary. Plan repeated held-out comparisons and measure dimensions separately.</p>
  </div>;
}

const contrastIntentions = {
  unease: { label: "Unease through uncertainty", alternative: "Consider revealing the toothbrush to the audience before the character notices it, preserving uncertainty about its meaning.", question: "Does the timing create unease without prematurely explaining the intrusion?" },
  comedy: { label: "Comedy around a harmless surprise", alternative: "Consider staging the toothbrush discovery around a comic misinterpretation and reveal, guided by the intended joke rather than automatic menace.", question: "Does the timing support the harmless surprise and comic payoff?" },
};
export function ContrastPairLab() {
  const [intent, setIntent] = useState<keyof typeof contrastIntentions>("unease");
  const [revealed, setRevealed] = useState(false);
  const c = contrastIntentions[intent];
  return <div className="aca-resource aca-teaching">
    <p className="aca-kicker">CONTRAST PAIR · PREWRITTEN TEACHING CARDS</p>
    <h3>Hold the action constant. Change the intention.</h3>
    <p><strong>Same action:</strong> A woman enters an apartment and discovers a second toothbrush.</p>
    <p><strong>Same illustrative constraints:</strong> one camera, no dialogue.</p>
    <label htmlFor="eval-intention">Dramatic intention</label>{" "}
    <StSelect style={{ maxWidth: "100%" }} id="eval-intention" value={intent} onChange={e => { setIntent(e.target.value as keyof typeof contrastIntentions); setRevealed(false); }}>
      {Object.entries(contrastIntentions).map(([id, v]) => <option key={id} value={id}>{v.label}</option>)}
    </StSelect>
    <div className="aca-resource"><strong>Unchanged stock suggestion</strong><p>Use ominous framing and delay the explanation to build suspicion.</p><p>Declared labels: single_camera, no_dialogue.</p></div>
    <p>A label-only checker could accept those declarations in either version. It has not inspected the actual images or the dramatic effect.</p>
    <button aria-expanded={revealed} onClick={() => setRevealed(!revealed)}>{revealed ? "Hide evaluator questions" : "Inspect a context-sensitive alternative"}</button>
    {revealed && <div role="status" className="aca-feedback"><p><strong>Candidate alternative:</strong> {c.alternative}</p><p><strong>Human evaluation question:</strong> {c.question}</p><p>Neither answer is automatically scored as artistically correct. A purposeful choice could use the same technique differently; a changed intention does not require a different camera movement.</p></div>}
    <p className="aca-footnote">Changing this selector reveals fixed text, not model behavior or measured understanding. For a real experiment, control other inputs, blind and balance presentation order, collect multiple judgments, and retain disagreement.</p>
  </div>;
}
