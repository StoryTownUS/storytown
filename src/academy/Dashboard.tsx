"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { phases } from "./content/curriculum";
import { lessons } from "./content/lessons";
import { useProgress } from "./ProgressProvider";
import { downloadText } from "./progress";
export default function Dashboard() {
  const { progress, ready, restore } = useProgress();
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");
  const count = Object.values(progress.lessons).filter(
    (x) => x.completed,
  ).length;
  return (
    <>
      <header className="aca-hero">
        <p className="aca-kicker">STORYTOWN / PERSONAL RESEARCH PROGRAM</p>
        <h1>
          The Artificial
          <br />
          <em>Filmmaker</em> Academy
        </h1>
        <p className="aca-deck">
          Learn the systems behind an artificial collaborator.
          <br />
          Build the evidence to understand how it improves.
        </p>
        <div className="aca-actions">
          <Link
            className="aca-primary"
            href={`/academy/${progress.lastLesson || "1.1"}`}
          >
            Continue Learning <span>↗</span>
          </Link>
          <a href="#curriculum">Explore curriculum ↓</a>
        </div>
        <div className="aca-metrics">
          <div>
            <strong>08</strong>
            <span>Research phases</span>
          </div>
          <div>
            <strong>32</strong>
            <span>Connected modules</span>
          </div>
          <div>
            <strong>{ready ? String(count).padStart(2, "0") : "—"} / 32</strong>
            <span>Completed · {Math.round((count / 32) * 100)}%</span>
          </div>
          <div>
            <strong>90 min</strong>
            <span>Module 1.1 estimate</span>
          </div>
        </div>
        <progress aria-label="Course completion" value={count} max={32} />
      </header>
      <aside className="aca-question">
        <span className="aca-kicker">THE GUIDING QUESTION</span>
        <p>
          Can an artificial collaborator become better at working with a
          filmmaker through the experience of being directed?
        </p>
        <span>
          At every step: <b>Where did the capability come from?</b>
        </span>
      </aside>
      <div className="aca-section-head" id="curriculum">
        <div>
          <p className="aca-kicker">YOUR RESEARCH PATH</p>
          <h2>From agents to independent research.</h2>
        </div>
        <span className="aca-muted">
          {lessons.filter((l) => l.status !== "planned").length} draft lessons ·{" "}
          {lessons.filter((l) => l.status === "planned").length} planned
        </span>
      </div>
      <p className="aca-muted">
        Original sequence: 9–12 months part-time. Individual planned-module
        durations are not yet estimated. The detailed originating syllabus still
        needs import and review.
      </p>
      <div className="aca-phases">
        {phases.map((p, i) => (
          <section className="aca-phase" key={p.title}>
            <header>
              <span className="aca-phase-num">
                {String(i + 1).padStart(2, "0")}
              </span>
              <div>
                <p className="aca-kicker">PHASE {i + 1}</p>
                <h3>{p.title}</h3>
              </div>
            </header>
            <ol>
              {lessons
                .filter((l) => l.phase_id === i + 1)
                .map((l) => (
                  <li key={l.module_id}>
                    <Link href={`/academy/${l.module_id}`}>
                      <span className="aca-module-id">{l.module_id}</span>
                      <span>
                        {l.title}
                        <small>
                          {l.status !== "planned"
                            ? `${l.estimated_duration} min · Draft lesson`
                            : "Planned · Awaiting syllabus import"}
                        </small>
                      </span>
                      <span
                        aria-label={
                          progress.lessons[l.module_id]?.completed
                            ? "Completed"
                            : undefined
                        }
                      >
                        {progress.lessons[l.module_id]?.completed ? "✓" : "↗"}
                      </span>
                    </Link>
                  </li>
                ))}
            </ol>
          </section>
        ))}
      </div>
      <section className="aca-export">
        <div>
          <h2>Your notebook belongs to you.</h2>
          <p>
            Progress stays in this browser. Export a backup to move it between
            devices or keep a research record.
          </p>
        </div>
        <div className="aca-actions">
          <button
            onClick={() =>
              downloadText(
                "artificial-filmmaker-progress.json",
                JSON.stringify(progress, null, 2),
                "application/json",
              )
            }
          >
            Export progress & notes
          </button>
          <button onClick={() => input.current?.click()}>Restore backup</button>
        </div>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              if (f.size > 2000000) throw new Error("Backup exceeds 2 MB.");
              const raw = await f.text();
              restore(raw);
              setMessage("Backup restored.");
            } catch (err) {
              setMessage(
                err instanceof Error
                  ? err.message
                  : "Could not restore backup.",
              );
            }
            e.target.value = "";
          }}
        />
        <p role="status">{message}</p>
        <small>
          Restoring replaces progress in this browser. Export first if you want
          to keep both copies.
        </small>
      </section>
    </>
  );
}
