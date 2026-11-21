# The Artificial Filmmaker Academy

A self-contained personal research classroom at `/academy`, with 32 stable module URLs, thirteen substantive **draft** lessons (1.1–4.1), inspectable interactive laboratories, local Python examples, and a portable browser notebook. No new dependencies, API routes, database tables, auth gates, model calls, or production configuration changes.

## Inspected architecture and implementation choice

The requested `StotyTown/story-town` repository redirects to **StoryTownUS/story-town**. This feature branches from `main`. Inspected: root AGENTS.md, recursive file tree, package.json, tsconfig, Next config, Vercel config, root layout/providers, auth provider, middleware, shared Button, and public FAQ rendering.

StoryTown uses Next.js 16 App Router, React 19, TypeScript, existing `react-markdown`, global DM Sans / Playfair / JetBrains fonts, and Vercel's Next.js preset. Its middleware rewrites the marketing root and a fixed list of public pages; other non-root paths pass through. `/academy` therefore needs no rewrite/config change and is outside studio/pipeline route groups. It inherits the root providers but does not call into project stores or require an account. Small semantic native controls and scoped `.aca` styles avoid pulling in production-specific workflow components. Existing font variables and Markdown renderer are reused.

All changes are additive under `src/app/academy`, `src/academy`, and this documentation directory. Existing app, landing page, auth, API, deployment config, package.json, and lockfile remain untouched.

## Source and editorial status

The user handoff supplies the exact eight-phase, 32-module map. Prior-context retrieval recovered the original 9–12 month part-time sequence and Module 1.1 scope: LLM versus agent, observation/action, state/environment/tools/policy/termination, ReAct, a minimal Python directing agent, StoryTown shot trace, and attribution without parameter learning. It **did not return the full original detailed syllabus verbatim**. A targeted file search did not locate it either.

Do not claim the full detailed syllabus has been imported. Planned metadata arrays intentionally remain empty and their study durations null. The UI explicitly identifies the import/review gap. Module 1.1 is a newly developed draft consistent with the recovered scope, not a verbatim recovered lesson. Its version is `1.0.0-draft`, awaiting Alejandro's editorial review. Do not silently replace future syllabus detail with generated filler.

Primary sources verified on 2026-10-22:

- ReAct: https://arxiv.org/abs/2210.03629 (Yao et al., ICLR 2023; preprint first submitted 2022).
- Python installation: https://www.python.org/downloads/
- Python environments: https://docs.python.org/3/tutorial/venv.html

The simulation is deterministic, makes no model calls, and does not reproduce ReAct's experiments or benchmark results. Framing rules are examples, not universal film grammar. Browser course notes never enter its policy. Errors and budget exhaustion are explicit terminal states.

## Add a lesson

1. Preserve stable IDs in `content/curriculum.ts`. This is the canonical map and `Lesson` schema.
2. Develop and review the source syllabus before filling a planned lesson. Create `content/lesson-X-Y.ts` exporting a `Lesson`. Keep narrative sections as Markdown strings and use stable section/exercise/question IDs, not array positions, for persisted records.
3. Fill every metadata field: phase_id, module_id, title, learning_objectives, prerequisites, estimated_duration (minutes), vocabulary, research_references (including verification dates), software_requirements, practical_exercises, comprehension_tests, version, sections, status.
4. Register the authored object in `content/lessons.ts`. The route automatically uses that registry; static params and the dashboard cover every mapped lesson.
5. Keep draft labels until editorial review. If introducing a published status, extend the type and status presentation together. Verify every research/software URL against its primary source; distinguish a simplified simulation from an actual experiment.
6. Every substantial lesson should locate input/output, context, external storage, learned state and weights; explain what changes; connect to StoryTown; and specify a test that can falsify its claim.
7. Classify exercises as Browser, Local Python, or External model / GPU. Include prerequisites, install steps, code, expected output and troubleshooting. Do not execute arbitrary learner code on a server.
8. Render the page, test direct navigation/refresh, quiz feedback, notes and phone layout. Bump version when content changes; preserve existing question meanings or migrate stored results explicitly.

The visual lesson, browser narration and plain-text download derive from the same structured lesson object. Narration reads coherent prose sections in paragraph chunks and supports play/resume, pause, stop and speed (set while stopped). Voice availability and behavior vary by browser/OS; the text download is the fallback. Reading mode hides the table of contents and simulator. Print styles remove navigation and controls.

## Progress and backup

`artificial-filmmaker-academy:v1` is the sole localStorage key. Data contains a schema version, resume lesson ID, started/completed flags, exercise flags, selected comprehension answers and personal notes. Scores are derived from persisted answers. Completion is a learner-controlled flag, not a certificate or quiz gate. Export produces JSON; restore validates the format and replaces the local copy. Export before restoring to preserve both copies. A failed load/write displays an explicit warning. Data belongs to this browser/origin and will not automatically appear on another device or Vercel preview origin.

No cross-device sync yet. A later opt-in implementation can reuse StoryTown's existing Supabase identity and infrastructure, keeping the same versioned progress schema and a migration/export path. Do not mix the Academy namespace with project or media storage.

## Run and review

In a normal authenticated repository checkout:

```sh
npm ci
npx tsc --noEmit
npx vitest run src/academy/progress.test.ts
npm run dev
```

Open `http://localhost:3000/academy` and `http://localhost:3000/academy/1.1`. The existing dev-server rule remains port 3000. `npm run build` uses the normal Next.js/Vercel pipeline. No extra environment variables are needed by Academy itself; root StoryTown providers retain their existing environment requirements.

## Preview and deployment

Open the Vercel **Preview** attached to this feature-branch PR and append `/academy`. Do not merge or deploy production without approval. The feature is statically prerenderable, and all 32 module paths are generated. Verify `/academy/1.1` by direct navigation and refresh, `/academy/8.4` as planned, and an unknown module as 404. Confirm marketing root, FAQ and app routes retain their existing behavior.

If Cloudflare origin lockdown variables are enforced on Preview, use the project's existing preview configuration/access path; do not disable production protections for Academy. A branch preview URL is not the production URL. The production route exists only after the PR is approved and merged/deployed through the existing workflow.

Validation notes were dated one-off runs and are no longer kept in the repo.
