# src/lib/app-events — what the app does, recorded (X-Ray step 2a)

Rows land in `public.app_events` (`supabase/migrations/034_app_events.sql`, already applied).

## Who is recorded
The owner + accounts on the Guests list + people whose research switch is on: `fullRecordFor`, the AD record's own rule.
034's header says "every signed-in account (beta)". That line is OUT OF DATE: the owner changed it the same day
(2026-12-01, migration 035). The .sql is applied, so it is not edited; this note is the correction.

## Files
- `shape.ts` (pure) — `AppEvent`, batch / queue limits, `SECTIONS` / `sectionOf` (path → page, plain name, X-Ray part),
  the `x-app-event` header (`appEventHeader` writes, `readAppEventHeader` checks).
- `AppEventsHost.tsx` — the one mount (Providers). Starts the host for the signed-in person; notes each section opened.
- `host.ts` (browser) — the queue: on / off / unknown, batches of 50, 500 waiting at most, one localStorage row per
  person + tab. `notePage`, `noteShotAgreement`, Bell errors (subscribes to the Bell store), `flushAppEvents`, `pollAppEventsStatus`.
- `bridge-hook.ts` (server) — `noteBridgeCall`: one `ai-call` row per Studio Bridge call.
- `server.ts` (server) — `toRow` (check + scrub), `saveRows` (service role), `recordServerEvent`, held rows (`settleHeld`).
- Route: `src/app/api/app-events/route.ts`. Locks: `app-events-lock.test.ts`, `record-never-silent-lock.test.ts`.

## How it connects
- Page + error: browser queue → POST /api/app-events → table.
- AI call: `api-auth-fetch` puts the tab / page / project / AD turn in one header on the person's own /api calls →
  `routing.ts` (`executeManifest`, `submitAsyncJob`, `pollAsyncJob`) calls `noteBridgeCall` → table, after the reply.
- Timeline import (2026-12-08): ImportTimelineModal → `noteTimelineImport` → one `action` row (format, clips, files, linked, can't play).
- Take file repair (2026-12-11): ltx-persist `runTakeFileRepair` → `noteTakeFileRepair` → one `action` row per project (counts; `detail.repair`, counted as other by app-events-read).
- Shot warning (2026-12-03): `lib/shot-agreement-news.ts recordAgreement` (a change) and the pay card's Go ahead anyway
  (`shot-findings-now`) → `noteShotAgreement` → an `action` row, part `storyboard`, detail `{check, shot, words}` only.
  warning = came / changed, ok = fixed, question = went ahead. A browser may write `page`, `action`, `error` and no other kind.
- AD turn: `ad-recorder currentADTurn()` (session id + the director message's seq = the run map's `turn`), only while
  the AD is busy. AD tool steps are NOT rows here: the AD record has them.
- Scrub: `SECRET_NAME` fields dropped, then `scrubDeep` (runs redact-keys). Never a prompt.

## Traps
- An `action` row with `detail.import` (the timeline import line, `noteTimelineImport`) counts as `other`; every other action row is a shot warning.
- "Could not check" is never "no": the queue is emptied only when the server answers recording:false. 401 = keep.
- Events belong to one person: the POST names its user and the server refuses (409) another sign-in.
- Price, time and status are written by the server only; a browser's values are ignored.
- Server-held AI-call rows are in memory: lost if the server process ends during an outage (on Vercel, another instance
  can't see them). Browser events survive: localStorage.
- A long job's row has no time (`ms` empty): one poll's time is not the job's. Nothing is written while it runs.
- AI calls that never reach the Bridge (a missing key, /api/transcribe) are not rows; the Bell's red line is.
- Two tabs made with "Duplicate tab" share one session id.
- `xray/trace-recorder.ts` writes files: import `SECRET_NAME` from `xray/secret-name.ts`, never from the recorder.
