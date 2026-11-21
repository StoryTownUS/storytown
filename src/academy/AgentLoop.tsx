"use client";
import { useState } from "react";
import { StSelect } from '@/components/ui/select';
type Trace = { stage: string; detail: string; state: string };
export default function AgentLoop() {
  const [intent, setIntent] = useState("conceal");
  const [budget, setBudget] = useState(2);
  const [fail, setFail] = useState(false);
  const [trace, setTrace] = useState<Trace[]>([]);
  const [status, setStatus] = useState("Ready");
  const [checked, setChecked] = useState(false);
  const [actions, setActions] = useState(0);
  const done = ["Finished", "Tool error", "Budget exhausted"].includes(status);
  function step() {
    if (done) return;
    if (actions >= budget) {
      setStatus("Budget exhausted");
      return;
    }
    const action = checked ? "recommend_shot" : "inspect_scene";
    const result = checked
      ? intent === "conceal"
        ? "wide"
        : "close-up"
      : "Mara hides a letter; brother enters";
    const error = !checked && fail;
    setTrace([
      ...trace,
      {
        stage: "Observe",
        detail: checked
          ? "Scene facts available in application state."
          : "Scene not yet inspected.",
        state: JSON.stringify({ checked, intent }),
      },
      {
        stage: "Select",
        detail: `Handwritten policy selects ${action}.`,
        state: "No model called; no weights updated.",
      },
      {
        stage: "Validate & act",
        detail: `Allowed tool; action ${actions + 1}/${budget}.`,
        state: action,
      },
      {
        stage: "Result",
        detail: error
          ? "Inspection failed. No facts or recommendation fabricated."
          : result,
        state: error
          ? "State unchanged."
          : checked
            ? `shot: ${result}`
            : "checked: true",
      },
    ]);
    setActions(actions + 1);
    if (error) setStatus("Tool error");
    else if (checked) setStatus("Finished");
    else {
      setChecked(true);
      setStatus(actions + 1 >= budget ? "Budget exhausted" : "Running");
    }
  }
  function reset() {
    setTrace([]);
    setChecked(false);
    setActions(0);
    setStatus("Ready");
  }
  return (
    <section className="aca-lab" aria-labelledby="loop-title">
      <div className="aca-kicker">01 / INTERACTIVE LAB · BROWSER</div>
      <h2 id="loop-title">Inside the directing loop</h2>
      <p>
        A simplified, deterministic simulation. No model, training, or API
        calls. The framing rule is illustrative.
      </p>
      <blockquote>
        INT. KITCHEN — Mara slips a letter beneath a plate. Her brother enters.
      </blockquote>
      <div className="aca-controls">
        <label>
          Directing intention
          <StSelect
            disabled={actions > 0}
            value={intent}
            onChange={(e) => setIntent(e.target.value)}
          >
            <option value="conceal">Conceal the significance</option>
            <option value="reveal">Reveal the emotion</option>
          </StSelect>
        </label>
        <label>
          Action budget
          <StSelect
            disabled={actions > 0}
            value={budget}
            onChange={(e) => setBudget(Number(e.target.value))}
          >
            <option value={1}>1 action</option>
            <option value={2}>2 actions</option>
          </StSelect>
        </label>
        <label>
          <input
            type="checkbox"
            disabled={actions > 0}
            checked={fail}
            onChange={(e) => setFail(e.target.checked)}
          />{" "}
          Fail inspection tool
        </label>
      </div>
      <div className="aca-actions">
        <button className="aca-primary" disabled={done} onClick={step}>
          Step one action →
        </button>
        <button onClick={reset}>Reset run</button>
        <strong role="status">
          {status} · {actions}/{budget} actions
        </strong>
      </div>
      <ol className="aca-trace" aria-live="polite">
        {trace.map((t, i) => (
          <li key={i}>
            <span>
              {String(i + 1).padStart(2, "0")} / {t.stage}
            </span>
            <p>{t.detail}</p>
            <code>{t.state}</code>
          </li>
        ))}
      </ol>
      {!trace.length && (
        <p className="aca-muted">
          Predict the result, then step through the first action.
        </p>
      )}
      <p className="aca-footnote">
        Run state disappears on reset. Your course notebook persists separately
        and is never read by this policy.
      </p>
    </section>
  );
}
