# src/app/api/app-events

- `route.ts` — GET → `{recording, health}`; POST `{user, events}` → `app_events` rows (service role). Both also send the
  AI-call rows held for that person. Sign-in: `checkSignIn`; who is recorded: `fullRecordFor`. See `src/lib/app-events/MAP.md`.

## Traps
- Cloud unreachable = 503 `recording: null`, never `recording: false`. A repeated id is skipped quietly (not an error).
- The table has no browser door (RLS on, no policies): this route and `noteBridgeCall` are the only writers.
