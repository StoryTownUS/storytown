# src/lib/llm — AI Operations Layer (see README.md for the full picture)

## Bridge S2 (Axon, 2026-11-06) — ONE writing system, through the Bridge
- `generateText()` picks the writing engine (brain pick → provider → per-task tier preference →
  fal fallback → priority, local Ollama last) and then calls the Studio Bridge's OWN executor
  `executeManifest()` (studio-bridge/routing.ts) — the same one `route()` runs. No second fetch here.
  Keys are looked up by each manifest's `auth.clientField` — never a hand list.
- `generateTextSync()` (child-process transport over llm-adapters) is DELETED. Its 4 routes
  (analyze-location-image, analyze-photos, analyze-vision, extract-document) `await generateText`.
  Side effect: pictures/PDFs now reach Gemini and Claude (the old adapters sent them text only).
- `llm-resolver.resolveLLM` + `llm-adapters` have NO route caller since bridge-cleanup-1 (2026-11-24: `/api/chat` goes
  through `bridgeText`). Suspect, not dead — kept (owner OK needed to delete); the lock test replays their stream parser.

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

- `bridge-text.ts` (Step 4, 2026-11-16) — SERVER. `bridgeText(req, body, {task, system, prompt, maxTokens, brain…})`: the request's key bag (`resolveLLMKeyBag`, guest pass) → `pickWriter` (llmClient: the brain else the tier's Auto pick; fal when it is the only key) → Studio Bridge `route()` → `recordTextUsage`. Optional `messages` = the whole conversation (`/api/chat`), `keepCutOff` = return a cut-off reply (`cutOff: true`) instead of throwing, `usageTask` = the Usage row's task name; the result's `freeTierModel` = the Bridge's free-tier fallback ran (free Google key). Optional `content` = the user message as parts (text + a `data:` clip — `/api/training/caption` sends a video to Gemini this way). Used by `/api/enhance-shot-prompt` (Prompt Composer + Enhance), `/api/film-spell-check` (both on `check:bridge`'s ROUTE_ONLY list) and `/api/training/caption` (not on it: it reads the clip from our own storage with fetch first; brain `google:gemini-3.5-flash` = Lightricks' captioner model, owner pick).

- `bridge-text.ts` also: the call goes through `routeWithCreditSwitch` (studio-bridge/credit-switch.ts; Auto moves on when the first brain is out of credits, named never) and `bridgeTextFailure(err, tag, noReason)` is the ONE error answer of its routes (Composer, Film Check, caption): out of credits → 402 `{error: said, category, retryable:false, detail}`; else 500 — never 502 (a proxy swaps a 502 for its HTML page).

- `brain-offer.ts` (ai-out-of-credits 2026-11-27, CLIENT) — `offersOf(body)` + `offerBrains(message, offers, retry)`: THE toast
  for a named brain that can't answer — [Use <brain>] = `setSelectedBrain` (Settings' own setter; it now fires an in-tab
  'storage' event so BrainPicker updates) + retry, [Settings] = Access. Doors: technical-script/run.ts, use-assistant-director.
  `bridgeTextFailure` also: 402 carries `reason` + `offers`; a maker still busy after the switch's retry → 429 `said`.
  useful-error-popups (2026-11-27): `offerBrains({what, message, offers, fix, retry})`; `fixOf(body)` reads the server's `fix`
  (credits/key/access/busy + WHY + maker + manifest `billingUrl`); `aiFailurePopup` (pure) = WHAT · WHY · HOW + ≤2 buttons per kind.
  The ✕ is the Toaster's (ui/sonner.tsx). Lock `useful-error-popups-lock.test.tsx`. Trap: Sonner draws `cancel` LEFT of `action` — the main fix goes in `action`.
- `brain-name.ts` (G-31, 2026-11-24) — `brainManifest(manifests, provider)` = THE brain → manifest lookup (llmClient `resolveManifestLLM` + the brain picker); `brainName(saved)` = the model's own name, else its real id, never another model's; "Auto" when none. BrainPicker reads `getSelectedBrain()` every render (useSyncExternalStore). Test `brain-name-g31.test.tsx`.

## ai-switch-offer (owner GO 2026-11-29) — every AI task offers "switch to another AI"
- `generateText` sends through `routeWithCreditSwitch` (its `send` = the same `executeManifest`; a maker error with a
  `category` is wrapped as `AllProvidersFailedError` so the switch reads the kind). Named = `brain`/`model`/`provider`
  given → never switches (OutOfCreditsError + offers, thrown as-is, never retried); Auto → `NormalizedLLMResponse.switched`.
- `bridge-text.ts aiSwitchFailure(err, tag)` — every generateText route's catch asks it first (402 + offers + fix / 429 busy).
- `brain-offer.ts offerFromBody(body, what, retry)` / `offerFromError(err, …)` / `aiBodyError(body, fallback)` /
  `saySwitched(body)` — THE client door; inventory + callers: `docs/ai/credit-switch-doors.md`.

## Traps
- A new LLM route must answer its catch with `aiSwitchFailure` / `bridgeTextFailure` and be listed in
  `docs/ai/credit-switch-doors.md` (lock `ai-switch-offer-lock.test.ts`); never its own `isOutOfCredits` loop.
- no-price-pick (owner 2026-11-27): no text-model chooser ranks makers by price, most expensive first. Auto order = `PROVIDER_PRIORITY` (model-tiers.ts) = manifest priority; tier = TASK_TIERS. Only the economy chat summary ranks cheapest-first (`cheapestSummaryModel`). Lock: `__tests__/no-price-pick-lock.test.ts` (getLLMPricing importers = a pinned list).
- G-31: never keep a copy of the saved brain in component state from mount — the call re-reads `getSelectedBrain()` each send, so a copy names the wrong brain (live: "Gemini 3.6 Flash" over a whole Inkling 2 Small run).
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
- `bridgeTextFailure` + `aiErrorKind(err)` = THE AI failure answer: plain words, the kind, 500 (402 out of credits), never 502. `/api/ad-chat-summary` uses it and goes through `routeWithCreditSwitch` (its cheapest pick first, Auto: `resolveModelForTask(p, 'ad-chat-summary')` on the next door).
- A caller's `maxTokens` = the ANSWER's room; the text door adds the thinking room (google-llm `answerCapFor`, openai-llm `OPENAI_REASONING_ROOM`). Never bump a route's maxTokens for thinking; never lower the thinking.
- `gemini-36-flash-price.ts` — Google's dated Gemini 3.6 Flash price ($0.75/$3.75 → $1.50/$7.50 per 1M on 2027-01-01); llmPricing + the google-llm manifest read it (tests mock llmPricing — keep it in its own file). A saved brain of a retired model runs its replacement (`currentBrain`, studio-bridge/retired-models.ts) in `resolveManifestLLM` + `resolveLLM`.
