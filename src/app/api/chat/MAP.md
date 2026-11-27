# src/app/api/chat — MAP.md

## Files
- `open-thought/route.ts` — the Assistant Director's cognition endpoint (POST).
  Builds an `LLMGenerationRequest` and dispatches it through the studio-bridge's
  `route()` — the single provider spine (local Ollama/Muse is just another
  manifest, same path as every cloud provider).
- `open-thought/chat-error-kind.ts` — `classifyChatError` (below); lives outside route.ts so the build passes.
- `route.ts` — the screenplay chat (POST), THROUGH the Bridge: `bridgeText` (whole conversation, `keepCutOff`) → credit
  switch → route(). One plain-text body (route() isn't streaming; the client accumulates). Re-asks busy/rate-limited 3×
  (1s/2s/4s); out of credits → 402 plain line (named) or the switch line first in the reply + `X-AD-Switched` (Auto);
  Bridge free-tier fallback → `X-Provider-Tier: free`. Errors `{error, details, category, retryable}`, `classifyChatError` status.
  No live caller today (`useAIChat`'s default endpoint; only the Lab mounts it, with its own). Lock: `bridge-cleanup-1-lock.test.ts`.

## Key functions (`open-thought/route.ts` + `chat-error-kind.ts`)
- `parseBrain(brain)` — splits a `"provider:model"` brain string on the first `:`.
- `classifyChatError(err)` *(chat-error-kind.ts, AD-R1)* — the route's bottom catch calls
  this to turn a thrown error into `{ status, category, retryable, retryAfterMs? }`.
  Reuses the bridge's OWN classification — `AllProvidersFailedError.category`/
  `.retryable`/`.retryAfterMs` (set by a manifest's `errorMapper`, carried through
  `routing.ts`) or `MissingKeyError` → `auth_failed`. Never a second classifier.
  Status mapping: `rate_limited`→429, `network`/`timeout`→504,
  `model_unavailable`→503, everything else→500 (unchanged). `retryable` is forced
  `false` for `content_filtered`/`insufficient_credits`/`invalid_request`/
  `auth_failed`/`billing_required`/`payload_too_large` regardless of what a
  manifest said. Tested in `src/__tests__/ad-chat-route-error-kinds.test.ts`.
- The route's bottom `catch` responds `{ error, category, retryable, retryAfterMs? }`
  with `classifyChatError`'s status — it does NOT retry anything itself (that's a
  separate AD-side card); it only tells the truth about the kind of failure.
- H-RUN-100: `classifyChatError` also turns any maker's "no money" words (`isOutOfCredits`, ad-brain-down.ts) into
  `insufficient_credits` (never retried). That failure answers `{ error: said, said, detail }` — `said` =
  `outOfCreditsLine(<maker of firstDoor>)`, the sentence the chat shows. Brain: Auto ONLY (no `brain`): an out-of-credits
  first door → the next verified llm-chat door the key bag reaches, model `adBrainModel(<it>, <same kind>)`;
  the reply carries `X-AD-Switched` (URI-encoded `switchedBrainLine`) and the hook shows it. A named brain never
  switches. Test: `src/__tests__/ad-brain-down.test.ts`.

- AD brain by kind of work (owner lock 2026-11-11): no named model → `classifyADTurn(messages, adDirectorLine)` →
  `adTurnModel` → `adBrainModel` (src/lib/llm/ad-brain-tiers.ts): creative = flagship, working = standard (default).
  A named model (`brain` "provider:model") is used as-is. The reply carries `X-AD-Level`. Lock: `ad-brain-tiers-lock.test.ts`.

## Traps
- Never call a provider adapter / `resolveLLM` / `fetch` here, never hand-list keys, never estimate cost or keep a fallback
  map — that's the Bridge's (bridge-cleanup-1; `check:bridge` ROUTE_ONLY + `bridge-cleanup-1-lock.test.ts`).
- A route file exports ONLY Next's names (GET/POST/… + segment config) — anything else breaks `next build`
  (lock: build-route-exports-lock.test.ts). Helpers/lists a test needs go in a sibling file.
- Never resolve the AD's model with `resolveModelForTask(…, 'open-thought')` — that pinned every turn to the flagship.
- Every brain turn writes ONE Usage row via `recordTextUsage` (task `assistant-director:<kind>` on Auto, plain `assistant-director` for a named brain): the paid answer (empty/cut-off too, marked failed) or, in the catch, a $0 failed row. `ad_metrics`/`X-AD-Usage` are NOT the ledger. `route.ts` (chat) gets its row from `bridgeText` (the Bridge's real cost + tokens, task `chat`).
- Header values are Latin-1 only: a line with "—" or a model label must be `encodeURIComponent`-ed (`X-AD-Switched`).
- Don't write a second error classifier here — the bridge (`MappedError`/
  `errorMapper`/`AllProvidersFailedError`) already carries `category`/`retryable`/
  `retryAfterMs`; this route only reads them.
- An unclassified plain `Error` (e.g. the `preferredProvider` mismatch guard) must
  stay `category: 'unknown'`, HTTP 500, not retryable — today's behavior, unchanged.
- `KeyBag` built via `buildKeyBag(keys)` (BRIDGE-S1a) where `keys = { ...llmKeys }` with
  the legacy top-level `openaiKey` merged in BEFORE the call — never write
  `buildKeyBag({ openaiKey: ..., googleKey: ..., ... })` as a literal; that relisting
  fails `check:bridge`'s hand-keys rule. `OLLAMA_BASE_URL` stays a separate explicit
  override (the AD body has no `localAiEnabled` flag, unlike Settings).
- AI failures answer 500 with plain words, never 502 (lock `ai-routes-never-502.test.ts`).
