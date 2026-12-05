# src/lib/xray — X-Ray library code (developer-only)

Owned by the X-Ray (branch `xray`). Rules: `xray/README.md`. Never imported by the live app.

## Files
- `trace-recorder.ts` (job 4) — server-side. `startTrace(name)` subscribes to the existing bus
  (`subscribePipeline` in `src/lib/pipeline-bus.ts`); `stopTrace({dir?})` unsubscribes and writes
  `xray/traces/<UTC stamp>-<name>.json` (format `xray-trace/1`: events in order with `seq`, `t` ms since start).
  `isRecording()`, `abortTrace()`. `sanitize()` / `summarizeText()` = the safety filter. State on `globalThis`.
- `secret-name.ts` — `SECRET_NAME` (moved from trace-recorder, which re-exports it) so live code can use the rule.
- `trace-recorder.test.ts` — job 4 check (3 events between start/stop → exactly those 3, in order, no secrets).
  Run: `npx vitest run --config xray/vitest.config.mts` (the app's vitest config only runs `src/__tests__/`).

- `xray-data.ts` (job 6) — server-only `loadXRayData()`: reads `xray/systems.json`, `reports/knip.json`, every
  `coverage/<session>/files.json` and `traces/*.json` → `XRayData` for the map (per-file ran / unreachable / unused
  exports, callers/callees, last 8 events per system). Same longest-path ownership rule as `xray/tools/systems.mjs`.

- `track.ts` (job 5) — `xrayStep(system, step, meta)` / `xrayDone(...)`: the one-line markers. No-op unless
  `NODE_ENV === 'development'`; server → `pipelineStart/Done` (dynamic import), browser → serial POSTs to
  `/api/dev/pipeline-emit` so steps arrive in order. The 9 approved spots: `xray/reports/job5-tracker-spots.md`.
- `track.test.ts` — markers reach the bus in order in development; nothing in production.

- `tab-data.ts` — `loadXRayTabData()` for the `/observability` X-Ray tab (called by the owner's route only after his
  viewer check). Development → `loadXRayData()` (live files); live site → `xray/snapshot.json` (frozen with
  `xray/tools/snapshot.mts`; Vercel can only read files shipped with the release and never records).
  `tab-data.test.ts` checks both sources and that the snapshot matches `systems.json`.

- The owner's X-Ray tab numbers (AD turns, app records) are NOT here: `src/lib/observability/run-map.ts` (`adTurnCounts`,
  `partUsage`) and `app-events-read.ts`. The top line's "recorded sessions / traces" shows only off the owner's page.

## How it connects
- Driven by `src/app/dev/xray/trace/route.ts` (GET status, POST start/stop). Browser code reaches the same bus through
  `/api/dev/pipeline-emit` (`src/lib/pipeline-client.ts`), so one recording holds browser and server events.

## Traps
- Field names matching `SECRET_NAME` (key, token, secret, passw, credential, authoriz, cookie, bearer, jwt) are DROPPED,
  including harmless ones like `tokens` or `mediaKey`. Pass such values under neutral names (`usage`, `count`, `media`).
- Text over 120 characters is kept only as `{ summary, length }`; every kept string also goes through `redactString`.
- Only one recording at a time: a second `startTrace` throws (409 from the route). Stop or `abortTrace()` first.
- A new file anywhere in `src/` must fall under a path in `xray/systems.json` (this folder is in `dev-tools`), or the job 3 test fails: re-run `node xray/tools/systems.mjs`.
- `xray-data.ts` reads files from computed paths: every `join(...)` there carries a turbopackIgnore comment, or
  `next build` traces the whole project into the live server bundle. Never put that comment's closing characters
  inside a block comment (it ends the comment).
