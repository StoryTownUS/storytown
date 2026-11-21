# src/app/dev/xray — X-Ray pages and routes (developer-only)

Every page and route here starts with `if (process.env.NODE_ENV !== 'development') notFound();` (404 in production).

## Files
- `trace/route.ts` (job 4) — `GET /dev/xray/trace` → `{ recording }`; `POST { action: 'start', name }` starts a trace;
  `POST { action: 'stop' }` writes `xray/traces/<stamp>-<name>.json` and returns `{ file, eventCount }`.
  Errors are loud: 400 bad body, 409 already/not recording or no name, 500 otherwise. Logic: `src/lib/xray/trace-recorder.ts`.
- `page.tsx` (job 6) — `/dev/xray`, the map. Server component: `await connection()`, then `loadXRayData()`
  (`src/lib/xray/xray-data.ts`) → `<XRayMap>` (`src/components/xray/`).

## Traps
- A folder can't hold both `page.tsx` and `route.ts`; routes go in sub-folders (`trace/`), the page at the top.
