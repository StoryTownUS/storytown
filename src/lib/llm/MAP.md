# src/lib/llm — AI Operations Layer (see README.md for the full picture)

## Bridge S2 (Axon, 2026-11-06) — ONE writing system, through the Bridge
- `generateText()` picks the writing engine (brain pick → provider → per-task tier preference →
  fal fallback → priority, local Ollama last) and then calls the Studio Bridge's OWN executor
  `executeManifest()` (studio-bridge/routing.ts) — the same one `route()` runs. No second fetch here.
  Keys are looked up by each manifest's `auth.clientField` — never a hand list.
- `generateTextSync()` (child-process transport over llm-adapters) is DELETED. Its 4 routes
  (analyze-location-image, analyze-photos, analyze-vision, extract-document) `await generateText`.
  Side effect: pictures/PDFs now reach Gemini and Claude (the old adapters sent them text only).
- `llm-resolver.resolveLLM` + `llm-adapters` are now used ONLY by `/api/chat` (streaming), which
  has no caller in the live app (only the Lab used useAIChat) → on the step-9 cleanup list.

## New in BRIDGE-S1a
- `llm-keys-server.ts` — `llmKeysFromBody(body)`: the ONE server helper that merges an
  LLMKeyBag from a route's parsed body, in priority order: `body.llmKeys` →
  `body.providerKeys` (full client config) → legacy top-level fields (`openaiKey`,
  `googleKey`, `anthropicKey`, `openrouterKey`, `falKey`, `ollamaBaseUrl`). Trims, drops
  empty strings. Every writing route does:
  `llmKeys: await resolveLLMKeyBag(request, llmKeysFromBody(body))`.
  Pass the WHOLE llmKeys/providerKeys object through to it — never relist individual
  fields in a literal (`{ openaiKey: ..., googleKey: ..., ... }`) at a call site; that
  pattern is exactly what the Bridge one-door lock (`scripts/check-bridge-door.mjs`)
  flags as a "hand-keys" hit. Tests: `src/__tests__/llm-keys-server.test.ts`.
- `llm-keys-client.ts` — `getLLMKeyBag()` (client-side mirror, pre-existing): builds an
  LLMKeyBag from `providerStore.getProviderConfig()` for sending in a fetch body.

## AD brain by kind of work (owner lock 2026-11-11)
- `ad-brain-tiers.ts` — THE table for the AD's brain (creative→flagship, working→standard default, chore→economy),
  `classifyADTurn(messages, directorLine)` (word rules + mid-job creative-tool upgrade) and `adBrainModel(provider, kind)`
  (`resolveTierModel`, fal via `pickFalModelForTier` in model-tiers.ts). Used by `/api/chat/open-thought` only.
  Lock: `src/__tests__/ad-brain-tiers-lock.test.ts`.

- `bridge-text.ts` (Step 4, 2026-11-16) — SERVER. `bridgeText(req, body, {task, system, prompt, maxTokens, brain…})`: the request's key bag (`resolveLLMKeyBag`, guest pass) → `pickWriter` (llmClient: the brain else the tier's Auto pick; fal when it is the only key) → Studio Bridge `route()` → `recordTextUsage`. Optional `content` = the user message as parts (text + a `data:` clip — `/api/training/caption` sends a video to Gemini this way). Used by `/api/enhance-shot-prompt` (Prompt Composer + Enhance), `/api/film-spell-check` (both on `check:bridge`'s ROUTE_ONLY list) and `/api/training/caption` (not on it: it reads the clip from our own storage with fetch first; brain `google:gemini-3.5-flash` = Lightricks' captioner model, owner pick).

## Traps
- A route on `check:bridge`'s ROUTE_ONLY list (Composer, Film Check, technical-script, ad-chat-summary, bridge-text) may never call `generateText` / `executeManifest` / `fetch` — `generateText` skips route() (no guest routing; S21 "OpenRouter not authenticated" on a fal guest).
- `getModelPlan` rows follow the live writer door (H-RT-10, 2026-11-13): with 2+ direct keys and no forced provider, the tier's `TIER_PROVIDER_PREFERENCE` decides the row's provider. A plan that disagrees with `resolveManifestLLM` puts the wrong provider on ask cards. Lock: `__tests__/ad-ask-card-engine.test.ts`.
- The AD brain must NOT use `resolveModelForTask(…, 'open-thought')`: on OpenAI it reads TASK_MODELS (= Sol) and pins every
  turn to the flagship. Go through `adBrainModel(provider, classifyADTurn(...))`. ('open-thought' stays flagship for
  the other callers, e.g. classify-content.)
- `generateText` writes the `usage_events` row right after the maker answers (before the NO_CONTENT/CUT_OFF throws — those were paid) and ONLY when the caller passes `request`. A route that forgets `request` is missing from Usage (guard: `usage-ledger-guard.test.ts`).
- A route that reads `body.openaiKey`/`body.googleKey`/... field-by-field into an object
  literal for `resolveLLMKeyBag`/`buildKeyBag` will fail `npm run check:bridge` — always
  go through `llmKeysFromBody`/`buildKeyBag(wholeObject)` instead (BRIDGE-S1a, 2026-11-06).
- `/api/generate-identity` used to call `generateText` with NO keys at all (always
  MISSING_KEY) — its client caller (`use-story-identity.ts`) must send
  `llmKeys: getLLMKeyBag()`.
- `/api/import-screenplay` used to hard-require `body.openaiKey` and pass `apiKey` to
  `generateText` — any writing key now works via `llmKeys`.
