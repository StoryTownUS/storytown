# src/app/api/read-set-room — "Read the room" (t_6e5c9cf8)

- `route.ts` — POST { panorama, heightMap (JPEG data URLs), room {w,d,camX,camY}, llmKeys } → { answer, model, provider, cost }.
  Prompt = `lib/set3d/room-landmarks.ts roomReadPrompt` (Axon's ask2.py). Sends both pictures through the Studio Bridge
  `route()` with capability `llm-vision`, task `room-reader` (flagship tier, `resolveModelForTask`); Google first when
  the user holds a Google key (the proven reader). Reply checked by `parseRoomAnswer`.
- ai-switch-offer (2026-11-29): the call goes through `routeWithCreditSwitch` (always Auto: an empty reader moves to the next
  key that can see pictures; the answer carries `switched`); its failure answers with `aiSwitchFailure` (402 + fix).
- Caller: `components/coverage/location-set-actions.ts askRoomReader`. Test: `__tests__/read-set-room-route.test.ts` (bridge mocked).

## Traps
- BYOK: keys from the request body only — never process.env, never logged; never log the pictures.
- Not `generateTextSync`: it sends text only (the pictures would arrive as a string). Use `llm-vision`.
- No model id in this file (test pins it); the tier resolves it.
- Bad request → 400, reader failure / bad reply → 500 (never 502 — Cloudflare eats a 502 body), each with plain words (+ `category` when the Bridge knows the kind).
- `KeyBag` built via `buildKeyBag(body.llmKeys ?? {})` (BRIDGE-S1a) — pass the WHOLE llmKeys object,
  never relist `openaiKey`/`googleKey`/... as literal fields in the call (fails `check:bridge`'s hand-keys rule).
- The answered call writes its Settings → Usage row (`recordTextUsage`, task `room-reader`) — the reply's own `cost` is not the ledger.
