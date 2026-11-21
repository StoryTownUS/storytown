"use client";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import { useState } from "react";
import LessonAudio from "./LessonAudio";
import NeuronLab from "./NeuronLab";
import TrainingLab from "./TrainingLab";
import AttentionLab from "./AttentionLab";
import { FactorialLab, QualityCostLab } from "./AblationLab";
import MechanismLab from "./MechanismLab";
import { RAGPipeline, VectorLab, RetrievalLab } from "./RAGLab";
import { BlockingTransformLab, FeatureSimilarityLab } from "./RepresentationLab";
import { OneADMap, DomainPermissionLab } from "./DomainLab";
import { PairedStatisticsLab, MultipleComparisonsLab } from "./StatisticsLab";
import { HarnessMap, MiniEvalHarness, PairedComparison, ContrastPairLab } from "./EvaluationLab";
import { ContinualMatrix, PreferenceLookup, TransferBoundary } from "./TransferLab";
import { EvidenceMap, GroupingLab, RevisionTimeline } from "./RevisionLab";
import type { Lesson } from "./content/curriculum";
import { useProgress } from "./ProgressProvider";
import { downloadText } from "./progress";
import AgentLoop from "./AgentLoop";
import ToolCallLab from "./ToolCallLab";
import { lessons } from "./content/lessons";
import { phases } from "./content/curriculum";
function CopyCode({ code }: { code: string }) {
  const [message, setMessage] = useState("Copy code");
  return (
    <div className="aca-code">
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            setMessage("Copied");
          } catch {
            setMessage("Select the code below to copy.");
          }
        }}
      >
        {message}
      </button>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}
export function lessonText(l: Lesson) {
  return [
    `${l.module_id} — ${l.title}`,
    `Draft ${l.version}`,
    "Learning objectives",
    ...l.learning_objectives,
    ...l.sections.flatMap((s) => [s.title, s.markdown]),
    "Vocabulary",
    ...l.vocabulary.map((v) => `${v.term}: ${v.definition}`),
    "Resources",
    ...l.research_references.map((r) => `${r.title}\n${r.url}\n${r.note}`),
    ...l.software_requirements.map(
      (s) => `${s.title}\n${s.url}\n${s.instructions}`,
    ),
    "Practical exercises",
    ...l.practical_exercises.map(
      (e) =>
        `${e.title} — ${e.environment}\n${e.instructions}\nExpected: ${e.expected}\nTroubleshooting: ${e.troubleshooting}\n${e.code || ""}`,
    ),
    "Comprehension",
    ...l.comprehension_tests.map(
      (q) =>
        `${q.prompt}\n${q.options.join("\n")}\nExplanation: ${q.explanation}`,
    ),
  ].join("\n\n");
}
export default function LessonView({ lesson: l }: { lesson: Lesson }) {
  const { progress, ready, update } = useProgress();
  const entry = progress.lessons[l.module_id] || {};
  const [reading, setReading] = useState(false);
  const [checked, setChecked] = useState(false);
  if (l.status === "planned")
    return (
      <article className="aca-planned">
        <p className="aca-kicker">
          PHASE {l.phase_id} / MODULE {l.module_id}
        </p>
        <h1>{l.title}</h1>
        <span className="aca-badge">Planned</span>
        <p>
          This module is on the canonical curriculum map. Its detailed
          objectives, references, exercises, and tests are awaiting import from
          the original syllabus and editorial review.
        </p>
        <p>No completed lesson is being substituted for that source.</p>
        <Link className="aca-primary" href="/academy/1.1">
          Study Module 1.1 →
        </Link>
        <Link href="/academy">Return to curriculum</Link>
      </article>
    );
  const nextLesson =
    lessons[lessons.findIndex((item) => item.module_id === l.module_id) + 1];
  const correct = l.comprehension_tests.filter(
    (q) => entry.answers?.[q.id] === q.answer,
  ).length;
  return (
    <div className={reading ? "aca-lesson aca-reading" : "aca-lesson"}>
      <header className="aca-lesson-hero">
        <p className="aca-kicker">
          PHASE {l.phase_id} / {phases[l.phase_id - 1].title.toUpperCase()}
        </p>
        <p className="aca-module-id">
          MODULE {l.module_id} · {l.estimated_duration} MIN · {l.version}
        </p>
        <h1>{l.title}</h1>
        <p className="aca-deck">
          Locate the mechanism before naming the intelligence.
        </p>
        <span className="aca-badge">Draft · Awaiting editorial review</span>
        <div className="aca-actions">
          <button
            disabled={!ready}
            className="aca-primary"
            onClick={() => update(l.module_id, { started: true })}
          >
            {entry.started ? "Lesson started ✓" : "Mark lesson started"}
          </button>
          <button aria-pressed={reading} onClick={() => setReading(!reading)}>
            {reading ? "Exit reading mode" : "Reading mode"}
          </button>
          <button
            onClick={() =>
              downloadText(`academy-${l.module_id}.txt`, lessonText(l))
            }
          >
            Download lesson text
          </button>
        </div>
        {l.listening_duration && (
          <p className="aca-footnote">
            Estimated listening time: {l.listening_duration}
          </p>
        )}
        {l.source && (
          <details className="aca-resource">
            <summary>Lecture source & review notes</summary>
            <p>
              Source: {l.source.filename} · Version {l.version}
            </p>
            <a href={l.source.original_url} download>
              Download supplied lecture archive
            </a>
            <ul>
              {l.source.review_notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </details>
        )}
        <LessonAudio key={`${l.module_id}:${l.version}`} lesson={l} />
      </header>
      <div className="aca-lesson-grid">
        <aside className="aca-toc">
          <p className="aca-kicker">IN THIS LESSON</p>
          <nav aria-label="Lesson sections">
            {l.sections.map((s) => (
              <a key={s.id} href={`#${s.id}`}>
                {s.title}
              </a>
            ))}
            {(["1.1", "1.2", "1.3", "1.4", "2.1", "2.2", "2.3", "2.4", "3.1", "3.2", "3.3", "3.4", "4.1"].includes(l.module_id)) && (
              <a href="#agent-lab">Interactive laboratory</a>
            )}
            <a href="#resources">Research & software</a>
            <a href="#practice">Practical exercises</a>
            <a href="#comprehension">Check your understanding</a>
            <a href="#notebook">Research notebook</a>
          </nav>
        </aside>
        <article className="aca-prose">
          <section>
            <h2>What you will be able to do</h2>
            <ul>
              {l.learning_objectives.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            <p className="aca-muted">
              Prerequisites: {l.prerequisites.join("; ")}.
            </p>
          </section>
          {l.sections.map((s) => (
            <section id={s.id} key={s.id}>
              <h2>{s.title}</h2>
              <ReactMarkdown>{s.markdown}</ReactMarkdown>
              {l.module_id === "1.3" && s.id === "one-ad-2" && <div className="aca-interactive"><OneADMap /></div>}
              {l.module_id === "1.3" && s.id === "one-ad-3" && <div id="domain-permission-lab" className="aca-interactive"><DomainPermissionLab /></div>}
              {l.module_id === "3.2" && s.id === "part-7" && <div id="agent-lab" className="aca-interactive"><FactorialLab /></div>}
              {l.module_id === "3.2" && s.id === "part-18" && <div className="aca-interactive"><QualityCostLab /></div>}
              {l.module_id === "4.1" && s.id === "part-5" && <div id="agent-lab" className="aca-interactive"><NeuronLab /></div>}
              {l.module_id === "4.1" && s.id === "part-10" && <div className="aca-interactive"><TrainingLab /></div>}
              {l.module_id === "4.1" && s.id === "part-20" && <div className="aca-interactive"><AttentionLab /></div>}
              {l.module_id === "3.4" && s.id === "part-10" && <div id="agent-lab" className="aca-interactive"><BlockingTransformLab /></div>}
              {l.module_id === "3.4" && s.id === "part-19" && <div className="aca-interactive"><FeatureSimilarityLab /></div>}
              {l.module_id === "3.3" && s.id === "part-11" && <div className="aca-interactive"><MultipleComparisonsLab /></div>}
              {l.module_id === "3.3" && s.id === "part-16" && <div id="agent-lab" className="aca-interactive"><PairedStatisticsLab /></div>}
              {l.module_id === "3.1" && s.id === "part-4" && <div className="aca-interactive"><HarnessMap /></div>}
              {l.module_id === "3.1" && s.id === "part-13" && <div id="agent-lab" className="aca-interactive"><MiniEvalHarness /></div>}
              {l.module_id === "3.1" && s.id === "part-14" && <div className="aca-interactive"><PairedComparison /></div>}
              {l.module_id === "3.1" && s.id === "part-18" && <div className="aca-interactive"><ContrastPairLab /></div>}
              {l.module_id === "2.4" && s.id === "part-11" && <div id="agent-lab" className="aca-interactive"><ContinualMatrix /></div>}
              {l.module_id === "2.4" && s.id === "part-15" && <div className="aca-interactive"><TransferBoundary /></div>}
              {l.module_id === "2.4" && s.id === "part-16" && <div className="aca-interactive"><PreferenceLookup /></div>}
              {l.module_id === "2.3" && s.id === "part-3" && <div className="aca-interactive"><EvidenceMap /></div>}
              {l.module_id === "2.3" && s.id === "part-8" && <div id="revision-lab" className="aca-interactive"><RevisionTimeline /></div>}
              {l.module_id === "2.3" && s.id === "part-9" && <div id="agent-lab" className="aca-interactive"><GroupingLab /></div>}
              {l.module_id === "2.2" && s.id === "part-4" && <div id="agent-lab" className="aca-interactive"><VectorLab /></div>}
              {l.module_id === "2.2" && s.id === "part-5" && <RAGPipeline />}
              {l.module_id === "2.2" && s.id === "part-14" && <div className="aca-interactive"><RetrievalLab /></div>}
              {l.module_id === "1.2" && s.id === "part-5" && (
                <div id="agent-lab" className="aca-interactive">
                  <ToolCallLab />
                </div>
              )}
              {s.id === "anatomy" && (
                <div className="aca-flow" aria-label="Agent control flow">
                  <span>Observe</span>
                  <span>Choose</span>
                  <span>Validate & act</span>
                  <span>Record result</span>
                  <span>Stop or repeat ↺</span>
                </div>
              )}
            </section>
          ))}
          {l.module_id === "1.1" && (
            <div id="agent-lab" className="aca-interactive">
              <AgentLoop />
            </div>
          )}
          {["1.3", "1.4", "2.1"].includes(l.module_id) && <div id="agent-lab" className="aca-interactive"><MechanismLab moduleId={l.module_id} /></div>}
          <section id="vocabulary">
            <p className="aca-kicker">WORKING DEFINITIONS</p>
            <h2>Vocabulary</h2>
            <dl>
              {l.vocabulary.map((v) => (
                <div key={v.term}>
                  <dt>{v.term}</dt>
                  <dd>{v.definition}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section id="resources">
            <p className="aca-kicker">READ / INSTALL / INVESTIGATE</p>
            <h2>Research & software</h2>
            {l.research_references.map((r) => (
              <div className="aca-resource" key={r.url}>
                <a href={r.url} target="_blank" rel="noreferrer">
                  {r.title} ↗
                </a>
                <p>{r.note}</p>
                <small>
                  Link and bibliographic details verified {r.verified} against
                  the primary source.
                </small>
              </div>
            ))}
            {l.software_requirements.map((s) => (
              <div className="aca-resource" key={s.url}>
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.title} ↗
                </a>
                <p>{s.instructions}</p>
              </div>
            ))}
          </section>
          <section id="practice">
            <p className="aca-kicker">THE PRACTICAL LABORATORY</p>
            <h2>Make the mechanism inspectable.</h2>
            <p>
              These exercises run in the browser or on your own computer. No
              submitted code executes on the application server. External model
              access and GPU compute are not required for this module.
            </p>
            {l.practical_exercises.map((e) => (
              <div className="aca-exercise" key={e.id}>
                <span className="aca-badge">{e.environment}</span>
                <h3>{e.title}</h3>
                <p>{e.instructions}</p>
                {e.code && <CopyCode code={e.code} />}
                <p>
                  <strong>Expected output.</strong> {e.expected}
                </p>
                <details>
                  <summary>Troubleshooting</summary>
                  <p>{e.troubleshooting}</p>
                </details>
                <label>
                  <input
                    type="checkbox"
                    disabled={!ready}
                    checked={!!entry.exercises?.[e.id]}
                    onChange={(ev) =>
                      update(l.module_id, {
                        started: true,
                        exercises: {
                          ...entry.exercises,
                          [e.id]: ev.target.checked,
                        },
                      })
                    }
                  />{" "}
                  I completed this exercise
                </label>
              </div>
            ))}
          </section>
          <section id="comprehension">
            <p className="aca-kicker">CHECK YOUR UNDERSTANDING</p>
            <h2>Can you explain what changed?</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setChecked(true);
              }}
            >
              {l.comprehension_tests.map((q) => (
                <fieldset key={q.id}>
                  <legend>{q.prompt}</legend>
                  {q.options.map((o, i) => (
                    <label key={o}>
                      <input
                        type="radio"
                        name={q.id}
                        value={i}
                        disabled={!ready}
                        checked={entry.answers?.[q.id] === i}
                        onChange={() => {
                          setChecked(false);
                          update(l.module_id, {
                            started: true,
                            answers: { ...entry.answers, [q.id]: i },
                          });
                        }}
                      />
                      {o}
                    </label>
                  ))}
                  {checked && (
                    <p className="aca-feedback">
                      {entry.answers?.[q.id] === q.answer
                        ? "Correct. "
                        : "Review this. "}
                      {q.explanation}
                    </p>
                  )}
                </fieldset>
              ))}
              <button
                className="aca-primary"
                disabled={
                  !ready ||
                  l.comprehension_tests.some(
                    (q) => entry.answers?.[q.id] === undefined,
                  )
                }
              >
                Check answers
              </button>
              {checked && (
                <p role="status">
                  {correct} / {l.comprehension_tests.length} correct. Answers
                  are saved; you can revise them.
                </p>
              )}
            </form>
          </section>
          <section id="notebook">
            <p className="aca-kicker">YOUR RESEARCH NOTEBOOK</p>
            <h2>Where did the capability come from?</h2>
            <label htmlFor="aca-notes">
              Record your prediction, observed trace, attribution, and next
              test.
            </label>
            <textarea
              id="aca-notes"
              disabled={!ready}
              maxLength={100000}
              rows={9}
              placeholder="Input → action → consequence. What changed? What persisted? Did weights change? How will I test transfer?"
              value={entry.notes || ""}
              onChange={(e) => update(l.module_id, { notes: e.target.value })}
            />
            <p className="aca-footnote">
              Saved locally as you type when browser storage is available.
              Export from the dashboard for a portable backup.
            </p>
          </section>
          <footer className="aca-next">
            <button
              disabled={!ready}
              className="aca-primary"
              onClick={() =>
                update(l.module_id, {
                  started: true,
                  completed: !entry.completed,
                })
              }
            >
              {entry.completed
                ? "Completed ✓ · Mark incomplete"
                : "Mark lesson completed"}
            </button>
            {nextLesson ? (
              <Link href={`/academy/${nextLesson.module_id}`}>
                Next: {nextLesson.title}
                <small>
                  {nextLesson.status === "planned" ? "Planned" : "Draft lesson"}{" "}
                  →
                </small>
              </Link>
            ) : (
              <Link href="/academy">Return to curriculum</Link>
            )}
          </footer>
        </article>
      </div>
    </div>
  );
}
