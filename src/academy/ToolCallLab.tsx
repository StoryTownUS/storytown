"use client";
import { useState } from "react";
import { StSelect } from '@/components/ui/select';
const initialShots = () => ({
  shot_001: "static",
  shot_002: "pan_left",
  shot_003: "static",
});
const allowed = ["static", "pan_left", "slow_dolly_in"];
export default function ToolCallLab() {
  const [shot, setShot] = useState("shot_003"),
    [movement, setMovement] = useState("slow_dolly_in");
  const [shots, setShots] = useState(initialShots),
    [failure, setFailure] = useState(false);
  const [pending, setPending] = useState<{
    shot_id: string;
    camera_movement: string;
  } | null>(null);
  const [result, setResult] = useState(
    "No request validated. Stored storyboard unchanged.",
  );
  function validate() {
    setPending(null);
    if (!Object.hasOwn(shots, shot)) {
      setResult(
        "Validation error: Shot not found. Stored storyboard unchanged.",
      );
      return;
    }
    if (!allowed.includes(movement)) {
      setResult(
        "Validation error: Unsupported movement. Stored storyboard unchanged.",
      );
      return;
    }
    setPending({ shot_id: shot, camera_movement: movement });
    setResult(
      "Validated. Awaiting filmmaker approval; stored storyboard unchanged.",
    );
  }
  function apply() {
    if (!pending) return;
    if (failure) {
      setPending(null);
      setResult(
        "Execution error: simulated storage unavailable. Stored storyboard unchanged.",
      );
      return;
    }
    setShots({ ...shots, [pending.shot_id]: pending.camera_movement });
    setPending(null);
    setResult(
      "Applied successfully after explicit approval. In-memory storyboard updated; model weights unchanged.",
    );
  }
  return (
    <section className="aca-lab" aria-labelledby="tool-lab-title">
      <p className="aca-kicker">SIMPLIFIED BROWSER SIMULATION</p>
      <h2 id="tool-lab-title">Storyboard tool simulator</h2>
      <p>
        Inspect the application’s execution layer. No real model call or
        StoryTown project is modified. The approval button represents a local
        teaching boundary, not production authentication.
      </p>
      <div className="aca-controls">
        <label>
          Shot identifier
          <StSelect
            aria-label="Shot identifier"
            value={shot}
            onChange={(e) => {
              setShot(e.target.value);
              setPending(null);
            }}
          >
            <option>shot_003</option>
            <option>shot_001</option>
            <option>missing_shot</option>
          </StSelect>
        </label>
        <label>
          Camera movement
          <StSelect
            aria-label="Camera movement"
            value={movement}
            onChange={(e) => {
              setMovement(e.target.value);
              setPending(null);
            }}
          >
            {[...allowed, "unsupported_orbit"].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </StSelect>
        </label>
        <label>
          <input
            type="checkbox"
            checked={failure}
            onChange={(e) => setFailure(e.target.checked)}
          />{" "}
          Simulate execution failure
        </label>
      </div>
      <h3>Tool arguments</h3>
      <pre>
        <code>
          {JSON.stringify(
            { shot_id: shot, camera_movement: movement },
            null,
            2,
          )}
        </code>
      </pre>
      <div className="aca-actions">
        <button onClick={validate}>Validate tool call</button>
        <button className="aca-primary" disabled={!pending} onClick={apply}>
          Approve & apply
        </button>
        <button
          onClick={() => {
            setShots(initialShots());
            setPending(null);
            setResult("Reset. Stored storyboard unchanged from initial state.");
          }}
        >
          Reset storyboard
        </button>
      </div>
      <p role="status">{result}</p>
      <h3>Application state (outside a model)</h3>
      <pre>
        <code>
          {JSON.stringify(
            {
              shots,
              pending_change: pending
                ? { ...pending, status: "awaiting_approval" }
                : null,
            },
            null,
            2,
          )}
        </code>
      </pre>
    </section>
  );
}
