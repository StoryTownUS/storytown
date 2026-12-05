# src/app/api/ad-record — the AD experience record (research zone)

- `route.ts` — GET `?status=1` → `{recording, reason, health}`; POST `{events}` → upsert into `ad_session_events`
  (user id from the verified token; scrubbed payload; pre-028/031 kinds stored under an older kind + `recordKind`).
  Sign-in via `checkSignIn`, recording via `fullRecordFor` (ad-full-record-server.ts: owner / guest / research).
  A guest's insert refused by RLS (migration 035 not run yet) → 500 naming 035. Browser side: `ad-record-host.ts`.

## How it connects
- `health` = `cloudRecordHealth()` (lib/cloud-retry.ts): the host turns a failing `ad-model-calls` / `usage` into one loud line.
- POST success / failure notes `ad-events` health (`noteCloudRecordOk` / `noteCloudRecordFailure`).

## Traps
- "Could not reach the cloud" is 503 `{recording:null, offline:true}` — NEVER `{recording:false}` (that turned the record
  off for a whole visit, 2026-11-30). recording:false ONLY when Supabase answered no. POST unknown → 503 (the browser
  keeps the batch); never `{ok:true, stored:0}` for an unknown account. Lock: `record-never-silent-lock.test.ts`.
