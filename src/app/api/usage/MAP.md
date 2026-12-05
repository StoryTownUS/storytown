# src/app/api/usage

- `record/route.ts` — `GET /api/usage/record`: the signed-in director's cost rows the server could not save yet
  (`usage-recorder.waitingUsageRows`, no tokens), for the browser's outbox (`lib/usage-outbox.ts`). Sign-in checked
  locally (`verifyJWT`); can't check because the cloud is unreachable = 503, never a "no".

## Traps
- Read-only: never removes a row from the server outbox. Both copies may be saved; the row's own id (primary key) makes the second a "23505 already saved", so nothing is billed twice.
