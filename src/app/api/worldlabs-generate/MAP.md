# src/app/api/worldlabs-generate — World Labs (Marble) route

## Files
- `route.ts` — `POST` handler for "Build 3D set". Owns the World Labs wire calls
  (`POST /worlds:generate`, `GET /operations/{id}` poll, `GET /worlds/{id}`,
  `GET /credits`) via `WLT-Api-Key` (BYOK from body `worldlabsKey`, OR the guest-pass
  key bag — KEY-G1d Part B). All wire field names/parsers live in the manifest
  `src/lib/studio-bridge/manifests/world-labs.ts` (imported from `@/lib/studio-bridge`)
  — this file only orchestrates.

## Key functions (route.ts)
- `fetchCredits(key)` — `GET /credits` → `remaining_credits` (undefined on error).
- `readyPayload(locationId, raw, credits, totalCredits?)` — builds the READY JSON from
  `parseWorldLabsWorld`. `creditsUsed` = before/after delta, else `totalCredits`.
- `POST(req)` — validates key + description, then either resume (`operationId`/`worldId`)
  or fresh build (`images[]`/`imageUrl`); polls up to `MAX_POLL_ATTEMPTS` × `POLL_INTERVAL_MS`.
- `GenerateRequest.textPrompt?` — optional room description (trimmed, ≤ `MAX_TEXT_PROMPT_CHARS`
  = 2000, else 400). Sent as `world_prompt.text_prompt` next to the image prompt. Legacy
  `prompt?` is honored as a fallback. Capacity/credit behaviour unchanged (1,580 credits).

## How it connects
`buildWorldLabsPrompt` (manifest) shapes `world_prompt`; `parseWorldLabsWorld` /
`pickWorldLabsSpzUrl` / `worldLabsPageUrl` (manifest) shape the reply. Client:
`src/components/coverage/location-set-actions.ts` ("Build 3D set").

## Traps
- NEVER log the description text — log its LENGTH only (`console.info('[WorldLabs] room
  description: N chars')`); it is user content.
- On a RESUME call `creditsBefore` is never read (only set on the first call), so the
  before/after delta is unavailable — `creditsUsed` must fall back to the finished
  operation's own `cost.total_credits` (t_0bab6b4b). Do not assume `creditsBefore` exists.
- The page URL is `/world/<id>` (singular), not `/worlds/`.
- **KEY-G1d Part B/A3**: `resolveKeyBag(req, {WORLDLABS_API_KEY: body.worldlabsKey},
  {inFlightJob})` gates/overlays BEFORE any World Labs call. `inFlightJob:true` ONLY
  for the `worldId` resume path (re-fetching an already-finished world — no new
  charge, so no re-gate/re-meter). An `operationId` resume still gates normally and
  IS metered at poll success (it polls toward a real, not-yet-billed completion).
  `meterGuestCostLater(keyBag, WORLDLABS_USD_PER_WORLD)` fires once, at the poll-done
  branch only — never at the worldId-resume return, never at submitOnly/pending
  returns. `WORLDLABS_USD_PER_WORLD` ($1.28, source: docs.worldlabs.ai/api/pricing)
  lives in the manifest, imported here — never hardcode the number in this route.
- AI failures answer 500 with plain words, never 502 (lock `ai-routes-never-502.test.ts`).
