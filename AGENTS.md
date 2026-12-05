# StoryTown — Agent Working Rules

Rules every bot/agent MUST follow when working in this repo. These load automatically.

## AI CALLS: declare a TIER, never a model id (the #1 rule)

When you build ANY new code path that makes an AI call (text/LLM, image, video, voice),
you do **NOT** pick or hardcode a model id. You declare *what KIND of call you need* — its
**tier** — and the Studio Bridge resolves the concrete model for whatever provider key the
user holds (BYOK).

**Why:** model lineups rot every few weeks (gpt-4o shut down, gpt-4.1-nano retired, Claude
moved to Sonnet 5.5 / Opus 5.5). A feature that names a model id breaks silently the day
that id dies. This rule exists because film-spell-check was written several times with the
wrong model id — the tier system removes model ids from feature code entirely.

**How:**
1. New task → add it to the `AITask` union (`src/lib/llm/llmTypes.ts`).
2. Assign its **tier** in `TASK_TIERS` (`src/lib/llm/llmModels.ts`) — craft judgment, not a
   user choice:
   - **flagship** — creative/complex (screenplay, story, narrator, shot-breakdown, Open Thought, VO)
   - **standard** — balanced (logline, film-spell-check, entity extraction, condense)
   - **economy** — high-volume extraction/classification (Bible, continuity, vision, imports, general)
3. At the call site pass the **task** (or tier) — never a `model:` string. The resolver
   (`llm-resolver.ts` → `resolveLLM`) maps `tier × active-provider` → the real model.
   Pass an explicit `model` ONLY when the USER picked one (chat brain / Writer's Room dropdown).
4. Image/video: route through the Studio Bridge `route()` dispatcher by **capability**
   (+ optional `preferredProvider`). Describe the need, not the model.

**The tier→model matrix lives in the bridge (`TIER_MODELS`), owned by bridgedev — NOT in
feature code.** To know what will fire, call `getModelPlan(keys)` (task→tier→model→cost).
Never copy model ids into feature code. If the matrix must change, that's a bridgedev card
with the id verified against the provider's official deprecation docs (cite the URL). No
invented ids, ever. `claude-fable-5-1` is an optional "ultra" opt-in, never a default tier.

DO:   `generateText({ task: 'film-spell-check', ... })`
DON'T: `generateText({ model: 'gpt-4o', ... })` or any literal model id in feature code.

## House laws (enforced on review)
- **BYOK** — keys from the user's key bag only; never `process.env`, never logged.
- **Durable media** — `putMediaToBin` + `MediaKey` only; never a `blob:` URL saved as durable.
- **Loud errors** — never a silent catch behind a green success state.
- **Serial ComfyUI** — one render job at a time (`comfy-serial.ts`).
- **Identity by id**, never array position.
- **The AD's 12 steps to honesty: read `docs/ad/HONESTY.md` before building any tool the AD can use.**
- **Every new tool ships with its honesty lock** (owner, 2026-11-11) — every tool (button or AD tool, one action two
  doors) comes with the honesty steps: a real read-back of the app after it runs (media / change check, or marked
  read-only), a loud failure, and its result visible to the AD so it can only say what really happened. Paid tools
  also go through the Studio Bridge grid (picked engine = engine run = price shown = usage record). The guard test
  `ad-every-tool-checked` fails the build for a tool without one.
- **AD brain by kind of work** (owner lock, 2026-11-11) — on Brain: Auto each AD turn is classified before the call
  (director's words + story-writing tools the job reached; no extra AI call): creative = top tier, working = middle
  (the DEFAULT — unsure means working), chores = cheapest. One table: `src/lib/llm/ad-brain-tiers.ts`. A brain the
  director named in Settings is never tiered. Lock = `ad-brain-tiers-lock.test.ts`.
- **One name rule** (owner, 2026-11-16): any door that creates/matches a Bible entry or scene heading uses `entityNameKey`
  (`src/lib/entity-name-key.ts`) — never its own name cleaning. Lock: `script-coherence/one-entry.test.ts`.
- **Pro gifts: only the owner, by hand** (owner, 2026-11-18) — Pro is gifted / re-dated / ended ONLY on /observability →
  Guests (`guests-actions` → owner-only route, `lib/observability/pro-gift-server.ts`). NO AD door, ever; a gift ending
  never deletes anything; a payment takes it over. Locks: `pro-gift-lock.test.ts`, `pro-gift-ui.test.tsx`.
- **The AD record never stops silently** (owner, 2026-12-01): "could not check" is never "no" — a sign-in / record
  check that can't reach the cloud answers 503 (`lib/sign-in-check.ts`), the record host holds steps locally and says it
  once, and no catch in the record files only logs to the console. Lock: `record-never-silent-lock.test.ts`.
- **Owner decisions become locks** (owner, 2026-11-11): each gets a row in [`LOCKS.md`](LOCKS.md) + a guard test that
  runs in CI (`npm run check:locks`). A decision without a lock is not done. A row leaves only with a
  "REMOVED by owner <date>" line (CI checks it against the base branch).
- **Before any live deploy: `npm run deploy:gate -- <sha>` must pass** (owner, 2026-11-18) — it reads GitHub's checks for
  that commit (`typecheck`, `tests` = the full vitest suite in `.github/workflows/tests.yml`, and every check main requires)
  and exits 1 on anything red / pending / missing. An admin merge never excuses a red check.
- **Never push to `main`** (production). Branch → PR; required check = `tsc --noEmit`.
- **While working, type-check with `npm run check:types:fast`** (TypeScript 7, ~3 s). Before you finish, the required check is still `npx tsc --noEmit` (TypeScript 5): run that one last.
- **`npm run check:build` before every ship** (owner, 2026-11-14) — `next build` (what Vercel runs) + `next build --webpack`
  (the stricter route type-check). `tsc` alone misses build-only errors: a route/page file may export only Next's own
  names (helpers go in a sibling file), and `'use client'` must be the first statement. Fast guard:
  `build-route-exports-lock.test.ts`. In a worktree whose `node_modules` is a symlink, Turbopack can't find Next —
  build from a hard-linked copy (`cp -al`) and restore the symlink after.
- One canonical dev server on **:3000**. Working/trunk branch = **main** (Vercel deploys main; `develop` is a
  legacy branch kept in sync with main as of 2026-10-17 — do NOT base new work on develop assuming it's ahead;
  always branch from/PR against **origin/main**).

## Canvas cards: ONE card (owner GO 2026-11-13)
- **Every canvas card is StCard. New kind = StCard + its back.** `src/components/vpb/card/StCard.tsx` is the root of
  every card (header `StCardHead`, ONE picture frame `CardMedia`, handles, front/back flip, selected/busy/failed, the
  zoomed-out light look). A kind passes in only what is its own (back controls, which handles, header fields).
- A card's picture/video goes through `CardMedia` only (real shape, never `object-fit: cover`, sound = slim player row).
- Kinds not moved yet are on `card/not-yet-one-card.ts` — a shrink-only list. Lock: `one-card-lock.test.tsx`.

## Menus: ONE look (owner GO 2026-11-14)
- **Every menu is the shared menu; change its look in one place.** A drop-down = `StSelect` (`src/components/ui/select.tsx`,
  same props as a native `<select>`: `value`, `onChange(e => e.target.value)`, `<option disabled title="reason">`);
  action menus = `ui/dropdown-menu` / `ui/context-menu` / `ui/menubar`. Never a native `<select>`.
- The look lives ONLY in the "ONE MENU LOOK" block of `src/styles/st-design.css` (`.st-ctx`, `.st-ctx-item`, `.st-select`).
  A call site passes layout only (width / margin / flex) — never background, corners or font. Card-header picks use
  `variant="text"` (plain words + ▾). Lock: `one-menu-look-lock.test.ts` (hand-rolled menus: shrink-only list there).

## Folder maps: `MAP.md` (read first, update before you finish)
Knowledge about the code lives IN the code, next to the files, not inside any bot's or person's notes, so any
developer or AI tool can walk into a folder and understand it.
- **Before exploring a folder, read its `MAP.md`** (and its parent folders' maps). Trust it; search only for what it
  doesn't cover.
- **Before you commit, update that folder's `MAP.md`** (create it if missing). Under 60 lines:
  - what each file does (one line each);
  - the key functions and where they live;
  - how the pieces connect;
  - a `## Traps` list.

  Facts only. Delete lines that are no longer true.
- **A mistake caught in review becomes a line under `## Traps`** in that folder's map, so nobody repeats it.

## "Looks unused" is a label, never a delete
- Code that a tool flags as unused, or that didn't run in one session, is a **suspect**, not dead. Odd code is
  often load-bearing.
- **Never delete, move, rename or broadly refactor existing code without the owner's (the owner's) explicit OK.**
- Architecture docs and filenames can be stale. Verify from imports, call sites and runtime evidence before trusting them.

## X-Ray (formerly "Architecture Observatory")
A developer-only X-ray of the app (which code runs, where requests go). It lives on the **`xray`** branch; its rulebook
is `xray/README.md` and its full briefing `xray/HANDOFF.md` (both on that branch). Read them before X-Ray work.
- **Every X-Ray session starts by syncing from `main`:** `git checkout xray && git fetch origin && git pull origin xray
  && git merge origin/main && npm ci`. Never build on a stale branch. The `sync-xray.yml` Action also merges main
  into `xray` after every push to main; on a conflict, main's side wins.
- Changes flow `main → xray` only. Nothing from `xray` reaches `main` without the owner's OK.
- Not to be confused with the owner's `/observability` page (live, owner-only): X-Ray work never edits it.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
