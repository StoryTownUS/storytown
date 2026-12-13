# scripts/ — map

- `measure-fal-nb2-shapes.mjs` (Step 4d) — ONE fal Nano Banana 2 0.5K call per shape, prints W×H from the PNG header.
  `FAL_KEY=… node scripts/measure-fal-nb2-shapes.mjs [shape …]` (key from env only, never printed). Paid (~$0.06/call).

## Studio Bridge one-door lock (BRIDGE-L1, 2026-11-06)
- `check-bridge-door.mjs` — scans `src/**` (skips `studio-bridge/manifests/**` itself, key-bag
  plumbing, tests, dead code) for: direct maker-host calls (`maker-call`), hand-picked
  key fields (`hand-keys`), server-env key reads (`env-key`), key-in-URL (`key-in-url`), and any http(s)
  host on neither list (`unknown-host`, 2026-11-24 — exports `scanText` for the lock test). Hits are frozen
  per-file in `bridge-door-baseline.json`; a file may only go DOWN from its frozen count.
  - `node scripts/check-bridge-door.mjs` — fail if any file's count rose, or a new file has hits.
  - `--update` — write the current (lower-only) counts as the new baseline.
  - `--init` — write baseline from scratch (first run only).
  - `--against <git-ref>` — fail if the **working** `bridge-door-baseline.json` has a new file, or a
    higher count for any file, vs. the baseline committed at `<git-ref>` (reads it via
    `git show <ref>:scripts/bridge-door-baseline.json`). Stops someone hand-raising the baseline file
    to slip a bypass past review. CI runs this against the PR base (`.github/workflows/typecheck.yml`);
    run it locally against `HEAD` before committing (no husky hook wired yet — manual for now).
- `bridge-door-baseline.json` — READ ONLY from this script's own edits; only `--init`/`--update` write it.
  Hand-editing it to raise a count is exactly what `--against` is for catching.
- `bridge-door-other-hosts.json` — non-AI hosts (exact host → one-line reason: our domains, docs/citation links,
  CDNs, icon/stock APIs, timestamp proofs, localhost). A new AI maker never goes here — it gets a manifest.
  `--against` treats a rule kind absent at the ref as its first freeze (how `unknown-host` joined), not growth.
- `bridge-door-hosts.json` — the ONE list of AI-maker hosts (plain strings, e.g. `"api.openai.com"`,
  `"openrouter.ai/api"`) the Bridge is allowed to know about. `check-bridge-door.mjs` escapes the dots
  itself to build the `maker-call` regex; `src/__tests__/bridge-door-hosts.test.ts` reads the same file
  and asserts every real request URL inside `src/lib/studio-bridge/manifests/**` matches one of these
  patterns — so a new manifest wired to an unlisted host fails CI even though `manifests/` itself is
  skipped by the scan above. Add a host here (reviewed) before a new provider manifest ships.

## LOCKS (owner 2026-11-11)
- `check-locks.mjs` — reads the table in repo-root `LOCKS.md`, vitest-runs exactly those guard files
  (`npm run check:locks`, in CI after tsc). Missing file fails unless its date cell says `pending`.
  `--against <ref>` fails if a guard file in `<ref>`'s LOCKS.md is gone without a `REMOVED by owner YYYY-MM-DD` line naming it.

## Canvas speed benchmark (2026-11-13)
- `perf-canvas.mjs` — CDP (:9400) benchmark of /muybridge: open-to-interactive, fps/p95/worst while zooming at fit-all and
  100 %, DOM / `<video>` / `<img>` / heap. Build the film first: `<url>/dev/speed-test?size=1000` (or `78`).
  open-speed (2026-11-13): also FILM open → interactive (timeline clips drawn + 1 s of frames < 50 ms, reported at that
  second's start — was 3 frames, which fired between long tasks), Tab → canvas, and timeline scroll/zoom fps (run last).
- `profile-open.mjs` — CDP (:9400) film-open CPU profile: top functions by self time + by file (`--canvas 1` also opens the
  canvas, `--out` saves the .cpuprofile); `--trace 1` = devtools trace, main-thread time by event type + longest layouts.
- `repro-canvas-loop.mjs` — CDP (:9400) crash repro: builds the test film (`--size 78|1000`), opens the canvas, Fit, crosses
  the light-card zoom both ways, Arrange, hover/click, pan; prints every console error / uncaught exception, exit 1 if any.
- `speed-test-media/` — 8 tiny ffmpeg testsrc files (4 clips, 4 pictures) the dev film stores once and reuses by key.

## Go-live gate (GUARD Q1, owner 2026-11-18)
- `deploy-gate.mjs <sha>` (`npm run deploy:gate -- <sha>`) — via the logged-in `gh` CLI reads the commit's check runs +
  statuses and main's required checks (rulesets + classic protection) plus `typecheck` and `tests` always; exit 0 only if
  all are `success`, else lists each as RED / PENDING / MISSING and exits 1. The full suite runs in `.github/workflows/tests.yml`.
- `check-one-truth.mjs` (GUARD Q2, 2026-11-18) — ONE TRUTH: fails code outside the owner file that re-implements the job word (`startFromJob(…)?.label ??`, `TOOL_NAME[seg.job]`), the engines (walking START_MODES, a private shape check), the wait words ("usually about …" literals, `waitKind ===`), the made size (a take's `.Resolution`) , the video price (`videoCostUsd(` off the price door), a narrow make-started check (`claimsRunning(` outside ad-honesty / ad-loop — use `presentsMakeUnderway`, FIX R1) or builder talk in a can't reason ("endpoint wired" — `doorWhy`). `RULES` = pattern + allow list (owner + files that WRITE/QUOTE the fact); comments are skipped. `--root <dir>` scans another tree (its test). Part of `npm run check:bridge` (`check:one-truth`). Test: `src/__tests__/guard-q2.test.tsx`.

## Traps
- capture: a CDP call on a closed tab never answers — bound every wait in a stop path, or the recording never ends.
- capture: ending only on "someone touches a stop file / calls stop" is how 326 GB was filled (2026-12-01, by
  `~/StoryTown/boards/rec.mjs`, NOT this repo's recorder). Every recorder needs its own time + disk limit.
- capture: never wait on `requestAnimationFrame` in a CDP evaluate — it never fires while the browser sits on a hidden
  Hyprland workspace (the eval hangs); use a timer. Chromium rewrites its argv into ONE space-joined string in /proc/<pid>/cmdline.
  The MCP SDK's stdio client strips env (no HYPRLAND_INSTANCE_SIGNATURE) unless `env: process.env` is passed; a region
  recording films the screen, so the browser's workspace must be showing.
- `ad-mcp-reply-check.ts` imports ad-honesty LAZILY, only when the turn has a liveCallTool call — it runs on EVERY Claude
  Code stop on this machine, so a turn without storytown calls must exit before loading the AD graph.
- Don't hardcode the host list in two places — both the lock script and the vitest read
  `bridge-door-hosts.json`; editing only one silently desyncs them.
- `--against` compares the **baseline file**, not a fresh scan — that's intentional (the attack it
  blocks is a hand-edited baseline, not new code; new code is caught by the plain no-arg run).
- The GH Actions step needs `fetch-depth: 0` (or at least enough depth to reach `origin/main` /
  `origin/<base_ref>`) or `git show <ref>:...` fails with "unknown revision".
- deploy-gate: a re-run creates a second check run with the same name — the newest (highest id) wins; `skipped` /
  `neutral` are NOT green.

## Other scripts (not owned by Bridge work — see their own headers)
- `build-capability-map.mjs`, `build-room-library.mjs` — content/library generation, unrelated.
- `ad-mcp-*`, `ad-live/`, `ad-record-export.mjs` — Axon-Director MCP tooling, unrelated.
- `ad-mcp-live-bridge.ts` (Track B, owner-only dev MCP `storytown`) — MCP-HONESTY 2026-11-20: `approved` is ignored
  (the tab puts up the app's Go-ahead card and waits ≤10 min for the click); answers carry `stateReport` + `note`.
- `ad-mcp-capture.ts` (2026-11-27) — the bridge's capture tools `captureScreenshot` / `startRecording` / `stopRecording`:
  CDP Page.captureScreenshot (page only) after clearing tooltips + a bounded media wait; `startTabRecorder` films the TAB
  (CDP Page.startScreencast → ffmpeg mp4, copied from Puppeteer's ScreenRecorder, Apache-2.0) so any workspace works
  (rehearsal2 G3; the old gpu-screen-recorder `appRegion`/`startRecorder` stay exported, unused by the bridge); files `~/StoryTown/docs/how-to/runs/<date>-<slug>/NN-<name>.png|mp4`
  + `run-log.md` (last liveCallTool + note). A running recording is saved on server exit. Limits
  (2026-12-02, `RecorderLimits`): max length, disk, lost tab, parent gone, ffmpeg dead / too slow — every ending goes through
  `end()` → `save()` → ffprobe (`videoFacts`) → `RecordingEnd` (never throws; read `ok`). No frames folder exists.
  Tests `src/__tests__/ad-mcp-capture-guard.test.ts`, `src/__tests__/ad-mcp-capture.test.ts`,
  `src/__tests__/ad-mcp-tab-recording.test.ts` (live: `LIVE_CDP=9400`).
- `ad-mcp-reply-check.ts` — Claude Code Stop hook: last reply vs this turn's liveCallTool results through the AD's OWN
  `checkReply` (ad-honesty; `note` read by `receiptsSinceDirector`). Held → `{"decision":"block"}`; else silent.
  Install snippet: docs/design/ad-mcp-dev-tools.md. Test `src/__tests__/ad-mcp-reply-check.test.ts`.
- `sync-maker-guides.mjs` — copies the maker prompt-guide pages (`~/StoryTown/internal/ad-skills/maker-*/SKILL.md`)
  verbatim into `src/lib/maker-guides/` (pages.ts + open/ + reserved/). Lock `maker-guides-lock.test.ts`.
- `release/make-public-copy.sh` — makes the public copy. Public-only files live beside it and are copied over the
  private ones: `LICENSE-public.txt`, `README-public.md`, `dependabot-public.yml` (2026-11-29: security fixes only,
  every `open-pull-requests-limit: 0` so no routine bump PRs land on a copy the next release overwrites). Lock:
  `src/__tests__/security-front-door-lock.test.ts`.
- `theme-audit.py`, `make-horse-film-sprite.py`, `copy-c2pa-wasm.mjs`, `alias-*.mjs`, `dev.sh`/`dev.ps1` —
  misc dev tooling, unrelated to the Bridge lock.

## LTX GPU tool recipes (2026-11-11)
- `ltx-recipes/` — official Lightricks graph → app recipe (`workflows/ltx-*`) → pod check → smoke. See its own MAP.md.
