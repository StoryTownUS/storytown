# src/lib/studio-bridge — MAP

Capability-based provider-routing spine. Every image/video/audio/LLM provider
is a **manifest** here; `route()` picks one by capability + priority.

## PICKED = runs; AUTO = proven first (owner 2026-11-09: "how can I test it if the option is off?")
- A NAMED engine (preferredProvider / menu pick / tool card / AD on the user's behalf) runs with its key alone —
  `wireVerified`/proof never blocks it (`resolveManifestForCapability`). A real run is how it gets proven.
- "Best available" (no engine named) only picks `wireVerified` engines. A pick never swaps to another model.
- Menus show an untested engine with the quiet note "Not yet test-run on StoryTown" — never hidden/disabled.
  `canRun` = auto (proven only); `canReach` = any keyed engine (tool locks use this). `inheritablePick` (new shot
  copying the previous engine) still skips untested ones on purpose.

## The three rules (owner, 2026-11-05 — the heart of the app)
1. **One door** — every AI job goes through the Bridge with the user's WHOLE key bag
   (client: `providerKeys: getProviderConfig()`; server: `keyBagFromRequest(body)`). No file outside
   `manifests/` calls a maker's address.
2. **One list** — manifests are the only list of models, keys, prices and controls. Menus, the AD,
   Muybridge tool locks and "needs a key" text are derived from them.
3. **One question** — "what can this user's keys run?" = `key-access.ts` (`accessFor`, `canRun`,
   `canRunCategory`, `heldKeyKinds`, `missingKeyMessage`). Never a hand key list.
- `BOARD.md` — GENERATED per-key / per-job board (rebuild: `UPDATE_BOARD=1 npx vitest run bridge-board`).
- `local-tools.ts` — free in-browser tools (cut-out, remove, select, depth) so the board is complete.
- Lock: `npm run check:bridge` (`scripts/check-bridge-door.mjs` + `bridge-door-baseline.json`) fails on
  any NEW maker call / hand key list / env key / `?key=` outside the Bridge; the baseline may only shrink.
  Runs in CI (typecheck workflow). After cleaning a file: `node scripts/check-bridge-door.mjs --update`.
  Step 4 (2026-11-16): its ROUTE_ONLY list (Prompt Composer, Film Check, technical-script, ad-chat-summary,
  `lib/llm/bridge-text.ts`, + both chat routes since bridge-cleanup-1, + generate-identity, condense-screenplay and the two story agents since leftovers-bridge 2026-11-26) fails if one calls generateText / executeManifest / fetch or stops calling route().
  Unknown-host rule (2026-11-24): every http(s) host in scanned src must be a maker host (`bridge-door-hosts.json`)
  or a non-AI service in `scripts/bridge-door-other-hosts.json` (host → reason); anything else fails "unknown-host".

## Adding a provider — the only way
Owner 2026-11-24. Lock: `src/__tests__/new-provider-door-lock.test.ts`.
1. **Manifest** in `manifests/` (copy the closest existing one; key via `auth.clientField`/`envVar` = a pair in
   `CLIENT_KEY_TO_ENV`, `lib/ai/key-bag.ts` — never `process.env`, never a key in code).
2. **Hosts list** — its API host(s) in `scripts/bridge-door-hosts.json` (`bridge-door-hosts.test.ts`).
3. **Registry** — add it to `PROVIDERS` in `registry.ts` (an unregistered manifest fails).
4. **Names** — every model's `name` = the maker's documented name + `sourceUrl` + `checkedAt`, with its row in
   `docs/model-names.md` (`model-names-docs-lock.test.ts`).
5. **Price** — every model priced from the maker's page, or in `KNOWN_UNPRICED` with why (`money-grid-guards.test.ts`).
6. **Grid** — it shows up as a cell in `grid.ts` `GRID` (menus + AD read it); `KNOWN_NOT_IN_GRID` only shrinks.
7. **wireVerified: true** — only after a real run by Axon (proof in `proofs.ts`, `models-grid-lock.test.ts`).
8. **fal doors: `falEndpoints`** — every fal endpoint id the manifest can send (else its model ids with '/'), so the
   weekly fal check asks about it (`fal-endpoints-lock.test.ts` runs the requestTransformer + reads the file's literals).
9. **Model ids stay in here** — a model / endpoint id outside `src/lib/studio-bridge/` fails `check:bridge`
   ("model id outside the Bridge", `scripts/check-model-ids.mjs`); a new model widens the net after
   `UPDATE_MODEL_IDS=1 npx vitest run model-ids-outside-bridge`.

## Weekly fal check + model-id lock (grid-locks, owner GO 2026-12-08)
- `fal-endpoints.ts` — `falEndpointsOf(manifest)`, `falSentEndpoints()` (endpoint → manifest ids, from PROVIDERS),
  `falWireValues(manifest)` (RUNS the requestTransformer over the sizes/lengths/shapes the model offers → field → values sent).
- `catalog/fal-drift.ts` (PURE) — `parseFalModelFacts` (fal `metadata.status`, `retires_at`, `replacement`, input-schema
  enums + booleans from `expand=openapi-3.0`), `driftLinesFor` (plain lines), `parseFalPublicPrice` (llms.txt "## Pricing":
  ONE amount per second/image, else "not checked" + why), `priceCheck` (> 5% = a line).
- `manifests/fal-catalog-door.ts` — + `fetchFalModelsByIds` (find mode, 10 ids per call = fal's max with expand, 404 batch
  split in halves → gone ids, 429 retry-after up to 3×, BYOK key) + `fetchFalPublicPricing` (fal.ai/models/<id>/llms.txt).
- Server: `lib/observability/fal-drift-check.ts` (`runFalDriftCheck`, store/read `fal_drift_checks`, migration 037);
  route `/api/observability/models/fal-check` (cron GET / owner GET latest / owner POST "Check fal now"); `vercel.json` cron
  `0 7 * * 1`. Page: ModelsView amber lines + "fal changes waiting".
- Part 2: `scripts/check-model-ids.mjs` + `model-ids-baseline.json` (shrink-only) + `model-id-patterns.json` (generated);
  inventory `docs/model-lists-outside-bridge.md`.
Never call the maker from a route/component: `npm run check:bridge` fails "unknown-host" / "maker-call".

## Files
- Marey Realism V1.5 (2026-11-29): `manifests/fal-marey.ts` (2 manifests) + `video-pricing` `marey-realism-v1.5` ($0.30/s) + `pixel-table` `fal-marey` 1080p row (5 shapes, maker sizes) + `reference-images` START_MODES first frame. Lock `marey-lock.test.ts`. **OFF 2026-11-29 (owner): fal sunsets Marey Nov 30, 2026; Moonvalley API = waitlist. Unregistered; file moved to `studio-bridge/off-models/fal-marey.ts`; menu/route checks skipped, 'Marey is OFF' check added.**
  `ModelSpec.pricedPerRun` (types.ts) = a flat per-video price (Marey transfers $2.00): `cellPrice` says it per run, never ÷ 8 s.
- Honest job progress: `fal-queue.ts` remembers each `status()` answer (`takeFalQueueState`, read once); `routing.ts pollAsyncJob` turns IN_QUEUE/IN_PROGRESS into `{done:false, state, place}` (place 1 = next) for the `mode:'poll'` answer — no second fal call, no manifest edits. Manifests polling with raw fetch give no place.
- `types.ts` — `ProviderManifest` (8 surfaces), `Capability` (incl. `'prompt-rewrite'`),
  `ModelSpec.toolCalling` (OR-4, 2026-11-13): false = an LLM brain that can't use the app's tools (chat only, greyed in BrainPicker). Absent = can.
  `GenerationRequest` variants, `VideoControlsDescriptor`,
  `Resolution` ('480p'|'720p'|'1080p'|'1440p'|'4k'). `ErrorCategory` (AD-R1) now
  includes `'network'` (connection never reached an HTTP response — DNS/TCP/fetch
  rejected) distinct from `'timeout'` (sent, no answer in time). `MappedError`
  gained `retryAfterMs?: number` — set ONLY from a real provider `Retry-After`
  header, never guessed.
- `registry.ts` — `PROVIDERS[]` (import each manifest + add here) and lookups:
  `getProviderById`, `getProvidersForCapability`, `getVerifiedProvidersForCapability`,
  `computeCoverage`. Duplicate ids throw at module load.
- `credit-switch.ts` (ai-fallback-honest 2026-11-23, SERVER) — `routeWithCreditSwitch({req, keyBag, firstDoor, named, modelFor})`:
  ai-switch-offer (2026-11-29): ALSO inside `generateText` (llmClient, its `send` = executeManifest) + /api/continuity-check +
  /api/read-set-room — every LLM route; inventory `docs/ai/credit-switch-doors.md`. The other doors come from
  `job.req.capability` (a picture job only switches to doors that see).
  THE out-of-credits switch for every writing call (bridgeText + /api/chat/open-thought). Only Brain: Auto (`named` false)
  moves to the next verified LLM door; the caller's `modelFor` picks the model there; returns `switched.line`. Named /
  nothing left → `OutOfCreditsError` (`.said` plain line, `.message` the maker's words). Remembers an empty Auto door
  10 min per instance (door + SHA-256 of the key, never the key) and skips it when another door exists — logged.
  ai-out-of-credits (2026-11-27): `deadReason(e)` = credits | key (auth_failed / "invalid api key") | access ("does not
  exist or you do not have access", not_found_error, permission_denied) — all three switch on Auto, each said in its words
  (ad-brain-down `deadLine`). Named → `OutOfCreditsError` with `.reason` + `.offers` (other unremembered doors, the caller's
  model). `doing` = "none of your other keys can <doing>". Busy 429 (not credits) → one wait (Retry-After ≤ 8 s, else 2 s) +
  one retry on the same door, then `.said` "<maker> is busy …" on the thrown error. Callers: bridgeText, AD chat,
  ad-chat-summary, /api/technical-script.
  useful-error-popups (2026-11-27): `fixFor(reason, door, model)` = the pop-up's WHY + maker + `billingUrl` from the door's manifest; rides on `OutOfCreditsError.fix` and the busy error's `fix`. The text-AI manifests' `billingUrl` = each maker's own add-credits page (source in a comment).
- `guest-pass-providers.ts` (KEY-G1d Part A, `src/lib/`) — the ONE `GUEST_PROVIDERS`
  list (`{id, name, env, field, llmField?}`), covering EVERY key Settings → Access
  offers (~21) plus `openrouter`. `guest-pass.ts`'s `GUEST_PROVIDER_TO_ENV`/
  `GUEST_PROVIDER_TO_LLM_FIELD`, `providerStore.ts`'s `GUEST_PROVIDER_TO_CONFIG_FIELD`,
  and `observability/guests-actions.ts`'s `GUEST_KEY_PROVIDERS` are all DERIVED from
  this one list — never hand-add a 5th hardcoded copy. `isGuestProviderId(id)` guards
  the admin route's setKey/removeKey against an id not in the list.
- `guest-pass.ts` (KEY-G1/G1b/G1d) — StoryTown-provided AI keys for guest test accounts,
  budget model. Two resolve calls, same contract: `resolveKeyBag(req, clientBag)`
  (KeyBag shape) and `resolveLLMKeyBag(req, clientBag)` (LLMKeyBag shape —
  openaiKey/googleKey/anthropicKey/openrouterKey/falKey). EVERY `/api/*` route that
  reads a provider key from the request calls one of these instead of using the raw
  bag directly — BYOK untouched for anyone without an active `guest_passes` row; a
  guest gets a key bag built from `guest_keys` (AES-256-GCM, decrypted with
  `GUEST_KEYS_SECRET` — THE ONLY file allowed to read that env var), tagged with an
  enumerable `GUEST_METER` Symbol (survives `{...bag}`, invisible to
  Object.keys/JSON.stringify). Throws `GuestBudgetExceededError` /
  `GuestPassInactiveError` / `GuestKeysNotSetError` (loud, pre-call, never an empty
  bag) — `guestErrorResponse(err)` turns any of the three into a 402 with the exact
  message; every wired route's catch calls it first.
  `meterGuestCost(bag, costUsd)` reads the GUEST_METER tag off `bag` (no-op without
  it) and calls the `guest_add_spend` Postgres RPC (one atomic update + log insert,
  no read-then-write race) — called from EXACTLY 3 places app-wide (never add a
  4th — double-counts): `routing.ts` `route()` (wrapped in try/catch around `after()`
  — `after()` throws SYNCHRONOUSLY outside a real request scope, e.g. direct
  `executeManifest()` callers like `bridge-test` or any test, so the catch falls back
  to firing `meterGuestCost` immediately), `routing.ts` `pollAsyncJob()` (once, on
  job completion), and `llmClient.ts` `generateText()` (`app/api/chat/route.ts` was a 4th until bridge-cleanup-1 2026-11-24 — it now goes through route()).
  DIRECT-fetch routes that bypass the bridge (worldlabs-generate, tts, transcribe,
  bible/extract-individuals, lab, lab/chat, lab/google — KEY-G1d Part B) call
  `meterGuestCostLater(bag, costUsd)` themselves, right after a successful call —
  this is NOT one of the "3 places", it's the direct-provider-call escape hatch
  `meterGuestCostLater`'s own doc already describes; a 5th central-dispatch site
  would still double-count, a direct-fetch route metering itself does not.
  `getGuestPassStatus(req)` backs `GET /api/guest-pass` (adds `providers: string[]`
  — names only, never keys). Owner-only admin API `/api/observability/guests`
  manages passes/budgets/keys PLUS (KEY-G1d Part C/D) `createGuest`/
  `resetGuestPassword`/`deleteGuest`: `masked` key display reads `guest_keys.key_last4`
  (last 4 of the REAL key, set by `setKey` before encrypting — never the
  ciphertext's last 4). `makeGuest {userId,label}` inserts the pass ONLY if missing
  (never resets an existing guest's spend/budget) and upserts
  `user_tiers.research_consent = true`. `createGuest {email,label?}` makes an
  EXISTING account a guest, or `auth.admin.createUser` + makeGuest for a new email —
  either way the generated password (16+ chars, no look-alikes) is returned ONCE,
  never logged/stored/put in `guest_spend_log`. `resetGuestPassword {userId}` is the
  same once-only-password contract for an existing guest. `deleteGuest {userId}`
  (guest-only, 400 otherwise) removes, IN ORDER: storage media files under
  `{userId}/` in the `media` bucket → `public.projects` rows → detaches
  `guest_spend_log.user_id` to null (ROW KEPT for the money record) → the
  `guest_passes` row → `auth.admin.deleteUser`. ANY step failing returns the exact
  error and says what was/wasn't removed so far — never reports success on a partial
  delete. Every admin POST action logs one `guest_spend_log` row of kind `'admin'`
  (provider-only for setKey/removeKey, never the key; no email/password for
  createGuest/resetGuestPassword/deleteGuest). A static-scan test
  (`guest-pass.test.ts`, KEY-G1d Part B) is DRIVEN by `GUEST_PROVIDERS` fields (not a
  hand regex) and fails if any `src/app/api/**/route.ts` reading a guest-pass field
  (destructured, `body.x`, or an `x-*-key` header) doesn't also call
  `resolveKeyBag`/`resolveLLMKeyBag` — catches a new route skipping the wiring. A
  SECOND static-scan test (KEY-G1c A1) fails if any route calling
  `resolveKeyBag`/`resolveLLMKeyBag` doesn't also call `guestErrorResponse`. A THIRD
  test (KEY-G1d A2) asserts `GUEST_PROVIDERS`' envs/fields match SettingsPanel's
  `ENV_TO_FIELD` exactly — a new Settings key fails this test until it's added to
  `guest-pass-providers.ts`. Admin-action tests (createGuest/resetGuestPassword/
  deleteGuest) live in `src/__tests__/guests-admin.test.ts`.
  Migration: `supabase/migrations/020_guest_pass.sql` (adds `key_last4`,
  the `guest_add_spend` RPC; NOT applied — owner runs it). UI (Settings → Access,
  key-presence checks) is a separate card.
- `routing.ts` — `route()`, `executeManifest()`, `resolveManifestForCapability()`,
  `submitAsyncJob`/`pollAsyncJob`, `startJob`/`jobStatus` (lost-clip START/STATUS doors,
  see below). Errors: `MissingKeyError`, `AllProvidersFailedError`, `JobStillRunningError`.
  `executeManifest` handles async submit→poll (submit/poll/cancel) and PCM-audio transcode.
  AD-R1: `retryAfterMsFromResponse(response)` reads a raw `Retry-After` header (seconds
  or HTTP-date) → ms. `mappedErrorToError()` now also carries `retryable`/`retryAfterMs`
  onto the thrown Error's bag (previously silently dropped `retryable`). Both internal
  throw sites and the final `AllProvidersFailedError` throw attach `category`/`retryable`/
  `retryAfterMs` so a caller can read WHAT KIND of failure happened without re-parsing
  message text. `route()`'s catch also detects abort/timeout (`AbortError`/`signal.aborted`)
  before the error is collapsed to a plain message string.
- `index.ts` — the ONLY public surface for consumers (import from here, not internals).
  ALSO re-exports the World Labs Marble helpers (t_90080b0e): `worldLabsManifest`,
  `buildWorldLabsPrompt`, `parseWorldLabsWorld`, `pickWorldLabsSpzUrl`, `worldLabsPageUrl`,
  `checkWorldLabsKey`, `mapWorldLabsError`, `WORLDLABS_BASE/MODEL/USD_PER_WORLD` +
  `WorldLabsImage`/`WorldLabsWorld`/`WorldLabsKeyCheck` types. The route
  `app/api/worldlabs-generate/route.ts` (the long-run submit→poll→resume leg) imports these
  helpers so the wire body/parse rules live in ONE copy.
- `video-pricing.ts` — `VIDEO_PRICING` map keyed by model id; `videoCostUsd(model,dur,res,pixels?)`.
  Two rule kinds on `VideoRate`: flat `perSecond`/`perSecondXXXp` tiers (most models), OR a
  `tokenRule` (hole #55, 2026-11-07: `{fps, ratePerKTokens:{tier:rate}}`) for fal models that bill
  per TOKEN (`tokens = width*height*seconds*fps/1024`), not per second — Seedance 2.0/2.5 use this;
  a `tokenRule` is AUTHORITATIVE over `perSecond*` when both would exist (they never do in practice —
  `perSecond` is omitted for token-priced models). `RESOLUTION_PIXELS` gives the canonical w×h per
  tier when a caller passes a resolution string but not exact `pixels`. Duration always rounds UP
  to a whole second before pricing (Higgsfield Genjutsu's stated rule, applied as the ONE rounding
  rule here). **Every manifest/router call MUST pass the REAL resolution it sent on the wire** when
  the model has more than one price tier — a 2-arg call for a multi-tier model is exactly hole #55's
  bug (Seedance 4K quoted ~$2, billed $12.51) and is now statically locked by
  `src/__tests__/video-price-sweep-2026-11-07.test.ts` (scans every manifest + perf-transfer-router.ts
  source for a literal 2-arg `videoCostUsd('id', dur)` call against a multi-tier id). fal's Platform
  API (docs.fal.ai) has no per-request billed-cost endpoint to poll, so Usage records our COMPUTED
  `videoCostUsd` result — same function/same resolution as the quote and the OK-card estimate, never
  a second hand-rolled price lookup (ad-muybridge-tools.ts's price preview was one such duplicate;
  now calls `videoCostUsd` directly). The full sweep (per-model old/new 8s prices)
  is in the owner's private notes; the test locks the result.
  previs-5-true-price: `seedance-2.5-video-ref` = fal's Seedance 2.5 reference-to-video rate WITH a video reference ($0.0128/1k 480p/720p, $0.0140 1080p; input + output seconds). `types.ts CostEstimate.videoInputSeconds` = the input video an estimate priced (absent → a movement quote refuses).
- `sound-cell.ts` `DEPRECATED_PICKS` (model-names-docs 2026-11-24): a saved / spoken pick of a maker-deprecated model (TTS-1 / TTS-1 HD) runs its replacement (GPT-4o mini TTS) and the card's FIRST note says so; a wire's `priceNote` = a maker that bills on what the card can't measure first (OpenAI tokens) → no $, named + clicked only.
- `retired-models.ts` (retired-models-swap, owner GO 2026-11-24) — THE one list of maker-retired/deprecated models → the maker's named replacement: `RETIRED_MODELS` ({from ids, old names, to, note, source}), `retiredPick(idOrWords)`, `currentModelId(manifestId, modelId)` (manifests send the replacement for an old id), `currentBrain(brain)` (saved "google:gemini-3.5-flash" → 3.6 + note). Readers: sound-cell (DEPRECATED_PICKS/OLD_NAMES), audio-pricing `soundShotCostUsd`, picture-cell `notes`, image-editor-providers `resolveEnginePick`, llmClient/llm-resolver brain, BrainPicker note. Lock: `retired-models-swap.test.ts`.
- `sound-cell.ts` (SOUND-GRID 2026-11-11) — **THE sound / lip-sync decider**, like `pictureCell`:
  `soundCell(job, want, amount, ctx)` → ONE grid cell + the exact `SoundSend` + `usd` of that send + `quote`
  ("Eleven v3 voice · fal · 312 characters · $0.025"), or a refusal listing what CAN run. `SOUND_WIRES` = every
  cell the app can SEND, per job, in best-available order (owner's main voice first: ElevenLabs via fal);
  `soundOptions` = the "ready" list (wire for THIS job + `runGate` + a published price + a known amount);
  `truthFromKeyBag` = the server's TruthContext; `soundSendUsd` / `soundExampleUsd` = the one price;
  `assertRanSoundCell` refuses an answer from another cell. Client AND server call it (the server re-decides).
  GRID-GAPS (owner 2026-11-11, "supported = ON"): best available = proven first, else the first ready PRICED cell
  (named on the card). `unpublishedBy` (Hedra) → `usd: null` + `priceNote` "price not published by Hedra": runs only
  when NAMED, and the AD gate always asks (ad-budget `mustClick`). New cells: OpenAI TTS-1 HD, MiniMax Speech 2.8
  HD/Turbo, Stable Audio 2.5 (Stability, music + SFX), Hedra Character-3; Suno is a grid row with `wired:false`
  (Suno publishes no API — it says so, never silently gone).
- `audio-pricing.ts` — the ONE audio + lip-sync price table: `AUDIO_PRICING` (source URL + date per rate) +
  `audioCostUsd`; `AUDIO_SHOT_PRICING` keys it by GRID cell id (`byResolution` for MiniMax H3 lip-sync) and
  `soundShotCostUsd` is the price the decider, `cellPrice`, the elevenlabs + lip-sync manifests and the ledger
  all read. `AUDIO_PROVIDER_PRICING`/`audioProviderCostUsd` (old router keys) are kept for old callers only.
- BRIDGE-E3 (t_e31b35e5) added the `fal-elevenlabs-v4` entry to `src/lib/capability-map.data.ts` (job
  `text-to-speech`, `keyNeeded: 'fal'`) so the director/AD menus can actually pick v4, not just the router.
- `card-settings.ts` (TOPAZ-TRIO 2026-11-23, pure) — an engine's OWN tool-card settings (`ModelSpec.cardSettings`, type
  `CardSetting` in types.ts): `cardSettingRefusal` (range/type check, the AD's door) + `cardSettingsWire` (only set ones,
  out-of-range throws) + `sliderCentre`. `output-options.ts` `cardSettingsFor(manifestId, modelId)` reads them and
  `cardSizeNote` reads `ModelSpec.sizeNote(opts)` (the engine's words when it can't make the exact picked pixels).
- CHANGE-CARDS-SETTINGS (2026-12-09): `CardSetting` kinds slider / text / choice / switch / number / media (wire one / list /
  kling-elements / url-object); `sendAs` = the maker's field name (dotted = nested). `applyCardSettings(body, engine, fields,
  providerOptions.cardSettings)` is how EVERY manifest writes them (throws on a missing required media);
  `cardSettingsMissing` / `cardSettingValueWords` / `cardSettingRangeWords`. Each Change card model's list must equal its
  maker's fields minus the door-owned ones: `src/__tests__/fixtures/maker-fields/change-card-engines.json` (lock
  `change-cards-settings-lock`). Change card abilities: restyle-video, relight-video, background-video, region-edit-video,
  vfx-video, reimagine-performance (all → job video-to-video in CAPABILITY_TO_JOB).
- `cost.ts`, `validation.ts`, `friendly-error.ts`, `run-bridge-job.ts`, `audio-transcode.ts`.
- `pay-card-line.ts` (H-RUN-95 + NO-PRICES lock, 2026-11-11) — `payCardLine({engine, seconds, sizeText, amount, usd, priceNote, notes})` =
  THE pay card line "Engine · Provider · length · W×H (notes)" — NO price. `pricedCardLine` = the same + the decider's
  `cardUsd` — ONLY for the AD's answer to "how much?" (ad-job-quote `pricedQuoteLine` → lookUpPrice). videoCellLine,
  soundCell's `quote` and ad-job-quote `quoteLine` (the AD card) are `payCardLine`. Pure, no imports.
- `sound-cell.ts` lip-sync size (H-RUN-95): `SoundAmount.source` = the picture's/clip's real pixels (measured in the browser,
  `performance-actions.measureSourcePixels`); `lipsyncPixels` → MiniMax/Hedra keep the picture's shape with the setting as the
  SHORT side (768p on 3:4 → 768×1024; long side ×64), Sync keeps the clip's pixels. `SoundCell.sizeText` + `notes`
  ("makes 768×1024 (portrait, follows the picture), not 720p") are on the card before the click.
- fal uploads (H-RUN-96): `manifests/fal-storage-upload.ts falClientUpload` = fal's own client path — initiate → PUT, and above
  90 MB `initiate-multipart` → 10 MB parts → `complete` (read from @fal-ai/client storage.js). `uploadToFalCdn` sends every
  clip/sound that way (the simple serverless upload said "too large" for a 5 s 720p clip) and falls back to it on 401/403/413.
  The only size limit is ours: 50 MB from the browser (`performance-actions.MAX_INLINE_BYTES` = next.config bodySizeLimit),
  said on the lip-sync card before the click (`tooLargeToSend`).
- `finishing-tool.ts recordFinishedJob(data, jobId, cell)` (H-RUN-85/98): ONE usage row per finished job, keyed by the maker's
  id (`generationId`, else the job handle) in localStorage `st:finishing-recorded-jobs` — run, resume and a filed-result retry
  all call it; a body without `_usage` still writes a row from its own `cost`.
- `manifests/fal-seedvr.ts` (H-RUN-98): `seedvrTarget(req)` = targetResolution, else the tool card's Size (width×height short
  side), else resolution, else 4K — wire, `costEstimator` and the ledger read it. $0.001/MP of video data (fal page 2026-11-11);
  the $0.25 floor is kept (never under-quote) though the page no longer states it.
- `finishing-tool.ts` (TOOLS-C1, 2026-11-07; review fix 2026-11-07) — `runFinishingTool({job,
  modelId, door, inputMediaKey, settings})` → `{mediaKey?, priceQuoted, pending?}`. THE one door
  a Tool card / the AD calls to run a finishing job (video-matte today) on an existing clip:
  resolves the EXACT grid cell via `grid.ts`'s `gridCellByMenuId('<door>|<modelId>')` (never
  swaps engine), runs it through `run-bridge-job.ts`'s `runBridgeJob()`, files the result via
  `bin-media.ts`'s `putMediaToBin()`. On a job that outlives the poll loop (already billed, still
  running) it returns `{pending:{jobId, resumeToken, message}}` instead of throwing — resume with
  `resumeFinishingTool(args, pending)`, which polls via `run-bridge-job.ts`'s `pollBridgeJobOnce`
  and files through the SAME shared `fileFinishingResult` helper (one copy). TOOLS-H8 (2026-11-08):
  the run gate is `runGate(cell.door.manifestId, cell.doorModelId, ctx)` from `key-access.ts`
  (GRID-HONEST, `ctx` from `browser-truth.ts`'s `browserTruthContextNow()`) — NOT the capability-
  wide `canRun`; refusal is `gate.reason` verbatim. `FINISHING_JOB_CAPABILITY`
  maps a Job → its Capability for jobs that have a real door; a Job with no entry (refine/hdr/
  decompress/clean-plate — names only so far) throws loudly rather than silently no-op'ing.
  TOOLS-C3 review fix (2026-11-07): 'grade' is NOT in `FINISHING_JOB_CAPABILITY` (it spans
  `hdr-look`/`color-correction`/the tag-only `color-grade` across pictures+video) — it's in the
  separate `PER_CELL_CAPABILITY_JOBS` allowlist instead, and `resolveWireCapability(job, cell)`
  picks its real wire capability from the PICKED cell's own abilities after `resolveFinishingCell`
  resolves the cell (falls back to the door's wide `capabilities` via `registry.ts`'s
  `getProviderById` when the model doesn't narrow its own `abilities` — see Trap below).
  `tool-engines.ts`'s `toolEngines(job, ctx, {medium})` does the same fallback so the Grade card
  (`{medium:'video'}`) excludes fal Color Correction (pictures-only) without needing every
  video-grade model to redundantly declare its one capability as `ModelSpec.capabilities`.
- `reference-images.ts` (VIDEO REFS, 2026-11-09) — `videoReferencePlan(manifestId, modelId, capability, names, count)` →
  AD-FIX I1 (2026-11-17): a `referenceDoor` (another endpoint) is never used for image-to-video / keyframed (→ "takes a first frame or references, not both"); `firstFrameIsReference(manifestId, modelId)` reads `ModelSpec.firstFrameIsReference` (Higgsfield Cinema Studio 4.0, MiniMax H3 Max Reference, Seedance 2.5 a2v — their "first frame" is a reference). Kling 4.0 / Flash refs = text-to-video only (r2v); refs + a frame throw. Happy Horse 1.1 i2v = `alibaba/happy-horse/v1.1/image-to-video` (image_url).
  ALSO (2026-11-09) `shotRunDoor(manifestId, modelId, capability, names)` = THE "which door really runs" answer
  (the picked door, or plan.via's Reference door); `doorDurations`/`doorSeconds` = that door's own lengths (same
  rule as clip-ai `fitDuration`). Runner (length sent), AD spend gate (`ad-budget.resolveAndPriceVideo`) and the
  AD engine list (`ad-tool-engines.shotPriceOf`) all ask it — length + price before spending = the door that runs.
  LENGTH LOCK (owner 2026-11-13; replaced TRUE COST's `billedLengthWords` "makes at least … billed" note):
  `allowedLengths(manifestId, spec)` = THE lengths a shot can be (door list ∩ the model's own), `nearestLength`,
  `lengthRangeWords` ("6 to 10 s" / "6, 8 or 10 s"), `snappedLengthWords` (the AD: "made at 6 s, not 5 s — the shortest
  … makes (…)"; '' when it makes it). Read by vpb/ltx/video-cell `shotLengths`/`lockedLength`, `ad-job-quote` and
  `ad-tool-engines.shotPriceOf`. Guard: `__tests__/length-lock.test.ts` (LOCKS.md).
  AFTER: `routing.withBilledCost` wraps EVERY `responseTransformer` result (sync, async, job-mode poll): no maker cost
  (null/0) on a paid door → the manifest's `costEstimator` on the request AS SENT. Usage + the AD "made" line read it.
  `{takes, max, field, via?, line}`: THE answer to "does this engine take the character's picture?", read from
  `ModelSpec.referenceImages` (`ReferenceImageSpec {field, max?, framesCount?, jobs, sourceUrl}`) or `ModelSpec.referenceDoor`
  (a GRID menu id of the same model's reference door — only its cell's `wired` gates it). `proven` NEVER gates refs (owner
  2026-11-09): an unproven door still sends, its line ends "Not yet test-run on StoryTown."; the via door is a named
  preferredProvider, so route() runs it like any pick (picked = runs). `line` is the plain sentence for the
  box under the prompt ("Seedance 2.5 can't take reference pictures — Sal goes in as words."). Declared today: fal-kling-v3
  (`elements`, i2v/keyframed), google-omni (image parts, ≤6 incl. frames), fal-minimax-h3-max → `fal-minimax-h3-max-ref`
  (`reference_image_urls` ≤9), higgsfield Cinema Studio 4.0 (`image_urls` ≤30 incl. frames), fal-kling-v4/-flash
  (`<base>/reference-to-video` `image_urls` ≤10 incl. frames, t2v/i2v/keyframed), fal-kling-o3-edit (`image_urls` ≤4 incl.
  caller images/elements, v2v), and words → video only (reference endpoints with no frame field): fal-grok-video
  (`reference_image_urls` ≤7), fal-wan3 (`reference_image_urls` ≤10), fal-minimax-h3 (`reference_image_urls` ≤9),
  fal-happyhorse (`image_urls` ≤9), fal-veo31 (`image_urls`, no published cap). Seedance 2.0/2.5 NOT declared: their
  reference endpoint has no frame field and the manifests don't run words → video.
  VIDEO-J2 (2026-11-17): `START_MODES` = THE per-engine mode facts (`{ firstFrame, ingredients }` endpoint or null, every video engine in the menu; fal ids checked on fal's queue OpenAPI) + `startModesOf(manifestId, modelId, jobs?)` (table, else `deriveStartModes` from the engine's own fields — GPU recipes / stand-ins). `videoReferencePlan` refuses references on any framed capability for an engine that takes references (no more Kling 3.0 Pro `elements` / Gemini Omni next to a first frame) unless its first frame IS a reference; a words → video shot's refs reach a references-only door under its own job name (`via.capability`: MiniMax H3 Max → Reference as image-to-video, no frame — the router applies it).
- `reference-wire.ts` — pure manifest helpers: `refsOf(req, engine, max)` (loud refusal over the cap) + `refsByEntity`.
  Imports types only (manifests import it — never the registry).
- `poll-token.ts` (t_2185e90a) — the ONE `trimReqForPollToken`/`encodePollToken`/`decodePollToken`
  implementation. `app/api/studio-bridge/route.ts` and `app/api/generate-video/route.ts` both import
  it; never redefine these three functions in a route file again.
- `fal-content-block.ts` — the ONE fal content-check refusal helper (card AD-13):
  `parseFalContentBlock(status, body)` (422 + `detail[].type==='content_policy_violation'` only),
  `contentBlockMessage(modelName)` (the plain sentence), `falContentBlockMapping(status, body, modelName)`
  (full MappedError w/ `kind:'content-blocked'` + verbatim `detail`, or null), and
  `extractHttpFromMessage(msg)` (sniffs `HTTP 4xx: <json>` out of an async manifest's thrown message).
  Every fal manifest's `errorMapper` calls `falContentBlockMapping` FIRST; `route()`'s catch calls
  `extractHttpFromMessage`+`parseFalContentBlock` so the ASYNC path (submit→poll→result, which never
  reaches errorMapper) also reads plainly. `MappedError` gained optional `kind`/`detail`; `AllProvidersFailedError`
  carries them too; the API route returns them as JSON `kind`/`detail` (Bell detail line, never the headline).
- `fal-key-check.ts` — the ONE fal key-validity check: `validateFalKey(key)` does a FREE
  `GET api.fal.ai/v1/models/usage?limit=1` (no body, no POST, no billable job). 200 or 403
  "not permitted" → ok (key is real, just non-admin); 401 → not ok with fal's own message
  (`'fal.ai says: ' + message`); any other status → not ok with status + message/body snippet;
  fetch throw (network/CORS) → ok + "couldn't check from here" (never tell the user "Didn't
  work" for OUR reachability problem). Every manifest with `auth.envVar==='FAL_KEY'` imports
  this for `auth.validate` — never re-implement per manifest. Test: `fal-key-check.test.ts`.
- `fal-queue.ts` — the ONE fal door: `falQueue(key, endpoint)` →
  `{ submit, status, result, cancel }` built on `createFalClient({ credentials: key })`
  (NEW client per call). Helpers: `takeEndpointMarker(body)`, `resolveEndpointFromUrls()`.
- `senders/aisdk-fal.ts` (t_12dcc91b) — the ai7 (`ai@7.0.164` alias) + `@ai-sdk/fal@3.0.77`
  sender for fal video endpoints NOT under the `fal-ai/` org (e.g. `minimax/h3-max/*`),
  via `createFal({ apiKey, fetch })`'s OFFICIAL override point — not a hack.
  `buildFalFetch(endpoint)` rewrites ONLY the one wrong submit URL `@ai-sdk/fal` always
  builds for a 3rd-party-org endpoint; every other URL (status/result, driven by fal's
  own `response_url`) passes through untouched. `falVideoSender(endpoint, apiKey)` throws
  loudly on an empty/missing key — BYOK; never reads `process.env`. `startJob` parses fal's
  REAL queue `request_id` out of `operation.responseUrl` (IDENTITY BY ID — throws loudly,
  never falls back to the endpoint) and gives Bridge-shaped `{jobId,pollUrl}`; `jobStatus`
  gives `{done,result}`. Used ONLY by `fal-minimax-h3-max.ts`'s text-to-video lane, and ONLY
  when that manifest's `AISDK_T2V_ENABLED` is true (default false — see "AI SDK as sender"
  below). Exempted from `check-bridge-door.mjs`'s scan (it's a Bridge door
  lane, same as `manifests/`) — see scripts/MAP.md if one exists, else `check-bridge-door.mjs`'s
  own `SKIP` list.
- `manifests/<provider>.ts` — one file per provider. fal queue providers copy the
  `fal-minimax-h3` / `fal-flux3` shape: `requestTransformer` (builds body + `_endpoint`),
  `asyncLifecycle.submit/poll/cancel` via `falQueue()` (fal-queue.ts), `responseTransformer`.
- `manifests/fal-nano-banana.ts` — id `fal-nano-banana`, aggregator, `wireVerified:true`, priority 2.
  ONE `/edit` send path serves `character-composite`, `instruct-edit` (a location's four walls), AND any
  request carrying reference pictures: `isEdit = isComposite || capability==='instruct-edit' || hasReferences`
  → `fal-ai/nano-banana-pro/edit`, pictures in `image_urls` in arrival order. Only the composite
  reference-framing prompt is gated on `isComposite`; plain instruct-edit / ref-carrying text-to-image
  passes `req.prompt` through. The text-to-image endpoint (`/fal-ai/nano-banana-pro`) takes the PROMPT ONLY,
  so refs sent there were silently dropped (Maya #38) — never send a ref-carrying request there. Model
  `nano-banana-pro/edit` = "Nano Banana Pro Edit" (t_b0b9246e). Test: `fal-nano-banana-refs.test.ts`.
- **Reference FILENAMES reach the model (owner #15, job 5).** `ImageGenerationRequest.allReferenceImages[i].filename?`
  (optional, e.g. `sal.jpg`, declared in BOTH `types.ts` ~311 and `src/lib/ai/image-router.ts` ~67) is what the model
  uses to tell named refs apart. fal (`fal-nano-banana.ts`, `fal-seedream-edit.ts`): each named `data:` ref is hosted
  via `prepareRequest` → `hostNamedReferences(req, apiKey, keyBag)` → `uploadToFalCdn(ref.dataUrl, falKey, ref.filename)`
  (fal key from `apiKey || keyBag['FAL_KEY']`), so `image_urls` carries public URLs in `allReferenceImages` order;
  upload failure throws loudly naming the file. Google direct (`nano-banana.ts`, `google-nano-banana-21.ts`): a
  `{ text: "<filename>:" }` part is pushed BEFORE each named ref's image part. Refs with no filename behave exactly as
  before. `uploadToFalCdn(dataUri, falKey, fileName?)` (provider-utils.ts) keeps a caller name's OWN extension
  (`sal.jpg` stays `sal.jpg`), only sanitising to `[a-z0-9.-]`; it falls back to the generated
  `storyboard-frame-<ts>.<ext>` only when no name is given. Test: `src/__tests__/bridge-ref-filenames.test.ts`.
- `comfy-reachability.ts` — `getCachedComfyReachable(key)` (sync cache read) +
  `kickoffComfyReachabilityProbe(key)` (debounced fire-and-forget probe, 10 s TTL). Cache reports
  UNREACHABLE until the first probe lands (default-safe), so "unknown" is indistinguishable from "off".
- `grid.ts` `i2vShapeFromImage(manifestId, modelId)` (S25, 2026-11-16) = the model's `ModelSpec.i2vShapeFromImage` (copied onto `GridCell`), else the door's `videoControls.pictureSetsShape`. True = its i2v makes the FIRST FRAME's shape (no aspect_ratio in its fal schema).
- `grid.ts` (BRIDGE GRID 4a→4c review fix, t_a7ab5c16, t_784b9eab) — THE one list, source of
  truth: `GRID` = `foldInSameModelDoors(buildGrid(buildMenuModels(RESEARCH_MAP, PROVIDERS),
  PROVIDERS), PROVIDERS)` → `GridRow[]` (one row per official model name, door suffixes
  stripped by `rowNameFromModel`, the ONE copy of that normaliser; GPU rows never merge with
  API rows) carrying `GridCell[]` (one cell per menu entry: door, doorModelId, menuId, jobs,
  price, except[] (empty for now), proven, wired, retiringAt/Note, `sourceIndex` + `menuModel`
  — internal, let `menuModelsFromGrid` round-trip the exact menu order/object; both are now
  ABSENT/`sourceIndex:-1` on a `routedOnly` cell, see below). `gridCellByMenuId(id)`
  (alias-aware), `gridToMenuRows(grid)` (inverse id projection, skips `routedOnly`),
  `menuModelsFromGrid(grid)` (the 4b flip: returns every non-`routedOnly` cell's `menuModel`,
  re-sorted by `sourceIndex` — `menu-models.ts` sets `MENU_MODELS` from this). Nothing the user
  sees changes (proved by `src/__tests__/grid-shape.test.ts` + `grid-source-flip.test.ts`).
  Deliberately has NO import from `'@/lib/studio-bridge'` or from `'../menu-models'` (that file
  imports `GRID` back — a two-value cycle crashes module load with a TDZ error; see `../MAP.md`
  Traps) — only `./types`, `./registry`, `./same-model-doors`, `'../menu-models-builder'` (the
  cycle-free `buildMenuModels`), `'../capability-map'`/`.data`.
- same-model-doors-tools (owner 2026-11-27): the EDIT tools use the same table. Row `fal-wan-animate-replace` = Wan 2.2 Animate
  Replace on fal + Replicate (ONE grid row, `DOOR_TABLE_ROW_NAME`; one Recast pill). `sameModelCells(cell)` = the cell + its
  same-model doors, `sameModelName(cell)`. `videoCell` (ability set) moves a keyless door to a keyed one + a card note;
  `runPerfTransferCell` moves on a vendor failure (`vendorWhy`: credits/key/access/down) → `doorLine`. Lock
  `same-model-doors-tools-lock.test.ts`.
- `same-model-doors.ts` (BRIDGE GRID 4c review fix, t_784b9eab, 2026-11-07) — plain data, no
  node/router/index-barrel imports: `VideoDoor`, `VIDEO_SAME_MODEL_DOORS` (the cross-door
  routing table `resolveVideoDoor` reads), `OR_FRAMES_CAPS`/`GROK_CAPS` (cap lists),
  `VIDEO_ENGINE_NAMES` — moved verbatim out of `src/lib/ai/video-router.ts` (a big,
  node-dependent file) so `grid.ts` can import the table directly. `video-router.ts` imports +
  RE-EXPORTS all five — ONE table, no copy; every existing `from '@/lib/ai/video-router'`
  import of these names still works. `grid.ts`'s `foldInSameModelDoors(rows, providers)` folds
  every row's EXTRA doors (not its native one) in as `routedOnly: true` cells — a cell with no
  MENU_MODELS entry, reached only through this routing table, not yet its own shot-menu pick
  (a later card). Matched to a row by `manifestId`/`bridgeId:modelId`, NEVER array position.
  Three models (MiniMax H3/H3 Max, Grok Imagine 1.5) are special: OpenRouter already sells
  them as their OWN MENU_MODELS entry (`openrouter-video.ts`'s `OPENROUTER_VIDEO_SPECS`
  spread), but its ModelSpec name strips to a DIFFERENT row than the fal model — `grid.ts`
  merges that already-real row's cell onto the fal row instead of injecting a duplicate, and
  renames the row to the maker's fuller official name (`DOOR_TABLE_ROW_NAME`). Veo 3.1
  Fast/Lite have no native door at all (Google retired direct Veo) — `foldInSameModelDoors`
  creates a brand-new row for them (`NEW_ROW_NAME`).

- `manifests/higgsfield-upload.ts` — the ONE upload-before-submit helper (t_6b699641):
  `hostForHiggsfield(src, 'video'|'image', {higgsfieldKey, falKey, readBytes})` turns a
  data:/blob:/MediaKey source into a public HTTPS URL. Prefers Higgsfield's OWN presigned
  upload (`POST /files/generate-upload-url` → PUT → `public_url`), then falls back to the
  no-key Supabase host (`hostFrame`/`hostMedia`), then fal CDN (`uploadToFalCdn`).
  `HIGGSFIELD_INPUT_MAX_BYTES` = 50 MB → a loud plain error before any call.
  A `MediaKey`/`blob:` with no `readBytes` throws loudly (the server can't read those).

## Key functions
- Add a provider: create `manifests/<id>.ts`, register in `registry.ts` `PROVIDERS`,
  add a row to `VIDEO_PROVIDER_CATALOG` in `src/app/api/capabilities/route.ts`, and (if
  keyframed) the id to `KEYFRAMED_BRIDGE_PROVIDERS` in `src/lib/ai/video-router.ts`.
  For a BYOK key: also map `clientField → envVar` in `src/lib/ai/key-bag.ts`
  (`CLIENT_KEY_TO_ENV`), add the field to `UserProviderConfig` (`src/lib/providerStore.ts`),
  and to `ENV_TO_FIELD` in `src/components/SettingsPanel.tsx` — else the settings card
  can't save it and the key bag never receives it.
- model id ↔ pricing: manifest `models[].id` must match a `VIDEO_PRICING` key.

## Higgsfield (`manifests/higgsfield.ts`, t_ac988d43) — promoted out of coming-soon
- id `higgsfield`, `wireVerified:false`, aggregator. ONE pasted key
  (`higgsfieldKey` → `HIGGSFIELD_API_KEY`), always `Authorization: Key <value>` as-is
  (plain key OR `KEY_ID:SECRET` — same header). Signup: https://open.higgsfield.ai/api-keys.
- 3 models: Genjutsu motion transfer (`video-to-video`), Cinema Studio 4.0
  (`text-to-video`/`image-to-video`), Soul 2 (`text-to-image`). Async submit→poll.
- PRICE (t_979c6bae, 2026-10-24): Genjutsu publishes a per-second LIST rate on Higgsfield's
  own model page — `$0.318/s 480p`, `$0.681/s 720p`, `$1.632/s 1080p` (LIST, t_55b5a65c — the
  earlier 0.816 was the DISCOUNTED figure) — stored in the
  ONE table `video-pricing.ts` under id `higgsfield/genjutsu/motion-transfer/v1.0`.
  `costEstimator` prices a `video-to-video` run = rate(tier) × ceil(duration) (default 5 s), so the AD
  spend gate sees a real number instead of "no clear price". Soul 2 / Cinema Studio still return
  0 (no published static rate → gate ASKS). The responseTransformer reads the `usd` Higgsfield
  echoes for the ACTUAL cost; the perf router falls back to the table when `usd` is absent.
- RESOLUTION (t_979c6bae): Genjutsu's `resolution` is FIXED tiers only (480p/720p/1080p, default
  720p — no "match source"). The perf router picks the HIGHEST (1080p) when the caller names no
  tier and sets `resolutionNote` saying so; an explicit tier is honoured exactly (no note).
- `prepareRequest` (t_6b699641) hosts EVERY media input as a public URL before submit:
  Genjutsu `sourceVideo` + `image_urls`, Cinema Studio `firstFrame`/`lastFrame` + extra
  `imageUrls`. Uses `hostForHiggsfield` (higgsfield-upload.ts). `executeManifest` runs
  `prepareRequest` (before `requestTransformer`) for ANY manifest that declares it.

## Video manifests added 2026-10 (owner: FLUX 3 Max first)
- `fal-flux-3-max.ts` id `fal-flux-3-max` — FLUX 3 Max; t2v/i2v(+end_image_url)/keyframes-to-video
  (≤10 {image_url,frame_index}); 5–20s; 720p/1080p ONLY (4k throws); reasoning_level low|high (DEFAULT **low**
  when unset or bad — owner 2026-10-22; the shot panel's Prompt rewrite row owns the default); generate_audio.
- `fal-wan3.ts` id `fal-wan3` — Wan 3.0; t2v/i2v/keyframed; **ALWAYS sends `enable_prompt_expansion`**
  (Card K 2026-10-22): false unless `providerOptions.promptRewrite` = 'balanced'|'quality'|'on'. fal's
  default was TRUE (silent rewrite). Capability tag `'prompt-rewrite'`.
- `fal-seedream-edit.ts` id `fal-seedream-edit` — Seedream V4 Edit; synchronous; **ALWAYS sends
  `enhance_prompt_mode`** — fal has NO off value (enum standard|fast), so it defaults to `'fast'`
  (least rewriting) unless 'balanced'|'quality'|'standard'; panel must say "can't be fully off".
- `fal-kling-v3.ts` id `fal-kling-v3` — Kling 3.0 Pro; t2v/i2v; duration STRING 3–15s (NOT v2.6's {5,10});
  start_image_url + optional end_image_url; shot_type/negative_prompt/cfg_scale/enable_safety_checker; multi_prompt.
- `fal-minimax-h3-max.ts` id `fal-minimax-h3-max` — MiniMax H3 Max; t2v/i2v; 5–15s; wire enum 480P/768P/1080P
  (1080P top — above throws); prompt_expansion_mode; i2v target_audio_url; sync_mode.
- IDs are registered in `registry.ts` PROVIDERS, `VIDEO_PRICING`, capabilities `VIDEO_PROVIDER_CATALOG`,
  and (keyframed) `KEYFRAMED_BRIDGE_PROVIDERS` in video-router.ts. Tests: `src/__tests__/video-router-new-models.test.ts`.

## H3 Max "extras" — linking one endpoint per existing tool (t_4f84858e)
- `fal-minimax-h3-max-extras.ts` — every remaining H3 Max (fal) endpoint as its own manifest
  (one endpoint = one engine). All share `falQueueLifecycle()` + `makeResponseTransformer()`
  helpers and `mapFalError`.
  - `fal-minimax-h3-max-turbo` → t2v/i2v ("MiniMax H3 Max Turbo"), wire enum 480P/768P/1080P.
  - `fal-minimax-h3-max-ref` → `video-conditioning` (where Seedance 2.5 ref lives).
  - `fal-minimax-h3-max-extend` → `extend-video` (mirrored by legacy `minimax-h3-max-extend`
    in video-router VIDEO_PROVIDERS; the bridge intercept does NOT cover extend-video).
  - `fal-minimax-h3-max-relight` → `relight` (next to iclight-v2; needs a lighting-sphere ref).
  - `fal-minimax-h3-max-camera` → `character-angle` (the 'angles' / Coverage tool).
  - `fal-minimax-h3-max-3d` → `video-to-video` (AXON: joins the EXISTING Video-to-video tool).
  - `fal-minimax-h3-max-recast.ts` (own file, t_7cfc255d, cherry-picked into GRID-9cad
    t_9cad7e2e 2026-11-07) → real `ProviderManifest` (door id `fal-minimax-h3-max-recast`,
    model id `minimax-h3-max-recast`) for `performance-transfer`. Endpoint
    `minimax/h3-max/recast`: video_url + reference_image_urls (1-4, ≤4 cap), resolution
    768P/1080P. Price reads `VIDEO_PRICING['minimax/h3-max/recast']` (the slash-key t_b356ff49
    entry, with `datedRates`) — do NOT add a second dash-keyed `'minimax-h3-max-recast'` price
    entry (see video-pricing.ts comment at that spot). `wireVerified:false`, NO `MODEL_PROOFS`
    row — never borrow H3 Max's own video proof. GRID-9cad gave the MODEL (not just the door)
    `capabilities: ['performance-transfer']` so `toolEngines(job, ctx, {ability:...})` picks it
    up — the manifest-level `capabilities` alone is not enough (see TOOLS-G2a pattern below).
    VIDEO-GRID (2026-11-11): runs through `route()` on its cell like every perf cell (the router's
    executor table + `PERF_ENGINE_BY_CELL` are gone — see "Performance transfer through the grid" below).
    Before t_7cfc255d it had NO Bridge door at all, so GRID price lookup always showed "unavailable".
- lip-sync IS a Bridge manifest now (SOUND-GRID): `manifests/lipsync.ts` `lipsync-router:minimax-h3-max-lipsync`
  (+ `lipsync-router:sync-labs`), run by `lipsync-router.ts` through route().
- `director` is DROPPED for good (Axon owner change, overrides card body line 32) — never build it.
- Test: `src/__tests__/h3max-match.test.ts` (one describe per card row).

## Brain via fal.ai — LLM thinking with ONLY a fal key (t_18de244f, 2026-11-03; model-parity fix t_a61d3891, 2026-11-03)
- `manifests/fal-llm.ts` — id `fal-llm`, org `'fal.ai'`, `auth.envVar:'FAL_KEY'`, auth
  scheme `Authorization: Key <key>` (NOT Bearer). POSTs OpenAI-shaped chat-completions
  to `https://fal.run/openrouter/router/openai/v1/chat/completions` (fal's proxy of
  OpenRouter's router). Models = `buildFalModels()`, DERIVED from `TIER_MODELS`
  (model-tiers.ts) × the 3 maker-tier ids each, via `toFalModelId()` — SAME 9 ids
  the direct manifests (openai-llm/anthropic-llm/google-llm) offer today, never a
  hand copy. (t_a61d3891 fixed a hand-copied stale trio — claude-sonnet-4.6,
  gpt-4.1, gemini-2.5-flash — that broke the AD's honesty check; never hardcode
  fal ids in this file again, always derive from TIER_MODELS.) Pricing = the
  underlying maker's direct price × `FAL_MARKUP` (1.05) — fal publishes no
  per-token rate for this route. Streaming and tool/function calls are UNVERIFIED
  through this route — never assumed.
- Auto brain is maker-aware, NOT Claude-only: `pickFalModelForTask()` (model-tiers.ts)
  picks the SAME maker AND SAME tier-model Auto would pick with a direct key for
  that task (per-tier preference, default openai-first) via `TIER_MODELS[maker][tier]`
  — so fal-only Auto always matches the direct-key pick for that task, not just a
  fixed per-maker default — and fal only ever substitutes for a MISSING direct key,
  never out-competes one the user already has. `FAL_MODEL_BY_MAKER` is now just the
  flagship-tier id per maker (derived, for "which makers are fal-routable" checks) —
  do NOT use it to resolve a task's model; use `pickFalModelForTask()`. Implemented
  in BOTH `resolveManifestLLM` (llmClient.ts, step 3a/3b — `generateText()`) and
  `resolveLLM` (llm-resolver.ts, step 3b — streaming `/api/chat` + `generateTextSync`).
  `llm-adapters.ts` has a matching `falAdapter` for the sync/adapter path.
- Brain menu: `BrainPicker.tsx` `routeFor()` renders a plain secondary route per
  option ("via fal.ai" / "Direct · <maker>", no badge) + one cost note under the
  fal.ai group header. Test: `src/__tests__/fal-llm.test.ts`.
- Registered wherever `openrouter-llm` is: `registry.ts`, `providerStore.ts`
  (`'fal-llm': cfg.falKey`), `llmTypes.ts` (`LLMProvider`, `LLMKeyBag.falKey`),
  `model-tiers.ts`, `llm-resolver.ts`, `llm-adapters.ts`, `llmClient.ts`,
  `llm-keys-client.ts`, `open-thought/route.ts`, and every writing-tool API route
  that builds its own `llmKeys` (film-spell-check, extract-entities-v2, generate-logline,
  generate-screenplay, extract-bibles, enrich-story, generate, generate-vo,
  montage-breakdown, condense-screenplay, classify-content, chat, analyze-vision,
  analyze-photos, analyze-location-image, read-set-room, continuity-check,
  redigest-scenes, enhance-shot-prompt). `key-bag.ts`'s shared `buildKeyBag` already
  had `falKey → FAL_KEY` — any route using THAT path needed no change.

## Key ownership — organization = WHO ISSUES THE KEY (t_eb012690, owner bug 2026-11-03)
- Settings groups key cards by manifest `organization`; that field is NOT branding, it's
  which Settings card writes which key. Every manifest with `auth.envVar: 'FAL_KEY'` MUST
  declare `organization: 'fal.ai'` — the maker (Black Forest Labs, Kuaishou, MiniMax, …)
  goes in `name`/`description` only (e.g. `"FLUX 3 Max (Black Forest Labs)"`,
  `"MiniMax H3 Max Turbo (by MiniMax) …"`). Fixed files: `fal-flux-3-max.ts`,
  `fal-kling-v3.ts`, `fal-minimax-h3-max.ts`, `fal-minimax-h3-max-extras.ts` (6 manifests)
  — all previously claimed the maker as organization, so a user pasting a real BFL/MiniMax
  key there silently corrupted `falKey`. Guard: `src/__tests__/key-ownership.test.ts`
  (org↔envVar is 1:1; every FAL_KEY manifest is organization 'fal.ai').
- Direct-maker routes exist OUTSIDE the bridge with their OWN envVar but no manifest/Settings
  card yet: `MINIMAX_API_KEY` (`audio-router.ts` ~130, legacy `providers/index.ts` voice list).
  It has a `key-bag.ts` `CLIENT_KEY_TO_ENV` mapping (`minimaxKey`) but no card feeds it yet —
  Axon/owner decide whether to promote it to a real manifest; do not invent one.
  `BFL_API_KEY` is now a real manifest (`manifests/bfl-flux-2-max.ts`, BRIDGE-S3,
  `wireVerified:false` until Axon proves it) — the legacy `flux-kontext`/`flux-inpaint`
  entries in `image-router.ts` stay as the fallback until then.

## AI SDK as sender — spike result (t_8495f5bc PART 1 blocked, t_12dcc91b PART 2 resolved,
t_96e9e549 REVIEW FIX closed 3 holes — lane stays OFF by default)
Part 1 (2026-11-07, STOPPED, no code changed): `@ai-sdk/fal@3.0.77` (the ai7-compatible
build — confirmed via matching `@ai-sdk/provider`/`provider-utils` peer versions) hardcodes
`fal-ai/` as a LITERAL prefix in `FalVideoModel.submitToQueue()`
(`https://queue.fal.run/fal-ai/${modelId}`, not derived from the modelId). It only reaches
real fal video models registered under the `fal-ai/` org as-is.

Part 2 (2026-11-07, RESOLVED — not a workaround): `createFal({ apiKey, fetch })`'s `fetch`
option IS the package's own supported override point — every request (submit AND
status/result) goes through it. `senders/aisdk-fal.ts` ships a custom `fetch` that rewrites
ONLY the one wrong submit URL `@ai-sdk/fal` builds for a non-`fal-ai/`-org endpoint (e.g.
`minimax/h3-max/text-to-video`) back to the real queue path; status/result need NO rewrite
at all because `fetchStatus()` never reconstructs a URL from the modelId — it fetches
whatever `response_url` fal's own submit response returned, which is already correct once
the submit landed on the real app.

REVIEW FIX (t_96e9e549, 2026-11-07) closed 3 holes Axon flagged before this could touch the
live default model:
1. **IDENTITY BY ID** — `senders/aisdk-fal.ts`'s `startJob()` no longer returns `jobId:
   endpoint` (every job sharing ONE id broke the lost-clip resume's `shouldLandResume`).
   `parseFalRequestId(operation.responseUrl)` parses fal's REAL `request_id` out of
   `https://queue.fal.run/<app>/requests/<request_id>` and throws loudly (never falls back
   to the endpoint) if it can't.
2. **CANCEL** — `fal-minimax-h3-max.ts`'s `submit()` (aisdk lane) now returns
   `jobId: \`${realRequestId}|${endpoint}\`` — the EXACT SAME shape `falQueue.ts`'s lane
   produces — so the manifest's existing `cancel()` (unchanged code, splits jobId on `'|'`,
   calls `falQueue(key, endpoint).cancel(requestId)`) already routes an aisdk-lane cancel
   through the one fal door. No new hand-written cancel URL/path was added.
3. **PROOF FLAG** — `export let AISDK_T2V_ENABLED` in `fal-minimax-h3-max.ts`, default
   `false`, gates the aisdk branch in `submit()`. With it false, t2v submit is
   byte-identical to the pre-spike wire (goes through `falQueue` unconditionally, same as
   i2v) — `wireVerified: true` stays UNCHANGED (that's the proven falQueue lane's proof, not
   this new lane's). Axon flips the flag to `true` after one real run. Test-only setter
   `__setAisdkT2vEnabledForTest(v)` exists because `let` exports are live bindings a test
   module can read but not assign directly — production code never calls it.

`fal-minimax-h3-max.ts`'s `asyncLifecycle.submit`/`poll` route text-to-video through this
sender ONLY when `AISDK_T2V_ENABLED` is true (image-to-video is NEVER part of this lane,
flag or no flag — still `fal-queue.ts` unconditionally). Tests: `src/__tests__/aisdk-fal.test.ts`, `src/__tests__/fal-minimax-h3-max-aisdk.test.ts`.
No `lost-clip*` test file exists in this worktree/branch (`wt/aisdk-spike`) — that fix
(t_2185e90a) lives on sibling branch `wt/lost-clip-bridge`, not yet merged here; the task's
done-criteria `vitest run ... lost-clip*` glob matches 0 files on this branch (not a failure).

## AISDK-2 — sender fact on every grid cell + the fal finishing door CAN'T carry today (t_cbf5e7f5, 2026-11-08)
**1. Sender fact.** `ProviderManifest.aisdkSenderModelIds?: () => string[]` (types.ts) lets a
manifest name which of ITS OWN `doorModelId`s send through an `senders/aisdk-*.ts` sender RIGHT
NOW — a live function, not a frozen flag copy, so a gated lane (like `AISDK_T2V_ENABLED`) never
drifts out of sync with what a real call does. `grid.ts`'s `cellFor` (both call sites — the
normal menu-derived path AND the same-model-door fold-in) reads it into `GridCell.sender: 'aisdk'
| 'native'` — absent manifest = 'native' always, the safe default. Surfaced: `/observability`
Models (`ModelsView.tsx` shows a small "AI SDK" badge on an aisdk cell; `MatrixCell.sender`
aggregates a column's cells — 'aisdk' only if ALL are, 'mixed' if some, computed in
`model-matrix.ts`'s `buildCell`) and AD `listModels` (`CatalogDoor.sender`, printed as
"— sender: AI SDK" in `modelLine()`, `ad-model-catalog.ts`). Today ONLY
`fal-minimax-h3-max.ts`'s `aisdkSenderModelIds()` returns non-empty (`['minimax-h3-max']`, only
when `AISDK_T2V_ENABLED` is true) — every other manifest reports 'native' for every cell.
Granularity trap: `minimax-h3-max` is ONE doorModelId that carries BOTH t2v (aisdk when flagged
on) and i2v (ALWAYS native — the flag never touches i2v); the grid is model-grain, not
endpoint-grain, so that cell is reported 'aisdk' whenever ANY of its jobs sends that way. Exact
per-job detail stays a comment, not a second GridCell field — adding one would be overbuilt for
a single cell's edge case.

**2. Fal finishing door — proven it CANNOT move to the AI SDK today, not "not done yet".**
`finishing-tool.ts` gained `export let AISDK_FINISHING_ENABLED = false` (+ test-only
`__setAisdkFinishingEnabledForTest`) per the house rule "flagged, proven before ON" — but unlike
`AISDK_T2V_ENABLED`, there is no real branch for it to gate, because every job `runFinishingTool`
dispatches (video-matte/refine/decompress/clean-plate/colorize/grade) is `type:'video'` with a
`sourceVideo` — a genuine video-TO-video edit of a clip that already exists. Read straight from
`@ai-sdk/fal@3.0.77`'s own source (`node_modules/@ai-sdk/fal/dist/index.js`, `FalVideoModel.getArgs`):
the ONLY media-input field it ever puts on the wire is `image` (`options.image.type === 'url' |
'file'` → `image_url`) — there is no `video`/`sourceVideo` field anywhere in that model's request
shape, and ai7's own `experimental_startVideo` options type mirrors it (`prompt` + optional
`image`, nothing else). The package can start a video from TEXT or an IMAGE seed; it cannot edit
a video that already exists. So the AI SDK genuinely can't carry ANY of today's finishing jobs —
this is `@ai-sdk/fal@3.0.77`'s own capability hole, confirmed by reading its source, not a missing
sender. `runFinishingTool` throws loudly and immediately if `AISDK_FINISHING_ENABLED` is ever
flipped true (naming the exact reason) rather than silently keeping native (which would make the
flag a lie) or silently attempting a call the package has no field for. It stays off until either
(a) `@ai-sdk/fal` ships a video-to-video input, or (b) the owner accepts an IMAGE-only aisdk lane
for the subset of finishing jobs that operate on a still (none exist on the current roster — every
finishing job here is a video job) — at which point a real sender file + a real gated branch
belongs here, same shape as `senders/aisdk-fal.ts`.
Tests: `src/__tests__/aisdk-sender-fact.test.ts` (sender fact present + correct on every grid
cell, flips live with `AISDK_T2V_ENABLED`, and the finishing flag's loud-throw guard fires).


## GRID price gaps — doorPriceWords only accepts an EXACT min===max (t_a1e048fe, 2026-11-07)
`ad-model-catalog.ts`'s `ask()` treats a costEstimator's `{min,max}` with `min !== max` as a
RANGE, not a price — `num(e)` returns null, so the AD shows "price unavailable"/"about $X for
5s" even when the door's own page publishes a real, single number. Fixed doors (each verified
against the maker's OWN page, 2026-11-07): CassetteAI SFX (`cost: ()=>null` → real $0.01/gen,
`AUDIO_PRICING['cassette-sfx-fal']`), CodeFormer/FLUX Fill (both already had the right $/MP rate,
just padded into a range — now exact at 1 MP), LTX 2.3 A2V (range AND a stale rate, now exact +
re-verified $0.0024075/MP), ElevenLabs direct Sound Effects (fell through to the per-char TTS
branch — ask() sends no `text` for a duration-based job), Nano Banana 2 via OpenRouter (hardcoded
$0.01–$0.10 range → exact $0.067, matches OpenRouter's own `image_output` rate and Google's direct
equivalent), Luma Ray 3.2 (read `providerOptions.durationSec`, a field `ask()` never sets — always
quoted the 5s default AND padded `cost*2`), SeedVR2 (the real $0.25 job-floor broke the AD's 5s/10s
doubling check below the floor — the pre-run QUOTE now uses the unfloored rate, floor still applies
to the real bill). `openRouterVideoCostUsd()` no longer requires a full `OPENROUTER_VIDEO_SPECS`
entry to price a model (only `VIDEO_PRICING`) — added 9 OpenRouter-only video doors (Kling 3.0 Pro,
Veo 3.1/Fast/Lite, Wan 3.0, Gemini Omni 1.2 Flash, Seedance 2.0/2.0-fast/2.5) from OpenRouter's
public `/api/v1/videos/models` `pricing_skus`. Test: `src/__tests__/grid-price-gaps.test.ts`.

Genuinely UNVERIFIED (no number invented, documented in the test + commits):
- **ElevenLabs Voice Changer** (`audio-to-audio`) has no Bridge `Capability` or manifest wiring
  anywhere under `studio-bridge/` — same follow-up-card situation, not a pricing fix.
- **ElevenLabs Music (direct)** — `elevenlabs.ts` has no request/response branch for
  `music-generation` (capability-map.data.ts itself already flags this: "not declared in
  elevenlabs.ts capabilities"). The rate IS in `AUDIO_PRICING['elevenlabs-music-direct']` already;
  only the actual POST /v1/music wiring is missing.
- **Higgsfield Genjutsu (picture job)/Soul 2/Cinema Studio 4.0** publish no public per-call $ rate
  — Higgsfield sells credits via subscription plans only (higgsfield.ai/pricing, checked
  2026-11-07); the manifest already says so honestly via `POST /estimate/<model>`, never a guess.

- `manifests/fal-seedance-2.5.ts` (2026-11-14): capabilities + text-to-video (`bytedance/seedance-2.5/text-to-video`, fal docs) + video-to-video → reference-to-video Mode 2 with video_urls / image_urls (`providerOptions.refImageUrls`) / audio_urls; Mode 2 now sets `_endpoint` (the async submit read it; without it a reference run went to image-to-video).

- REHEARSAL 3 (2026-11-28): `finishing-tool.ts` `cardCannotRun(job, cell)` = the run's own capability check; `toolEngines` greys a card cell it refuses (G5: a router-only row — the Topaz router rows are gone since 2026-12-08). `manifests/fal-seedvr.ts` `seedvrFactorPlan` / `seedvrJobUsd` = factor mode when Size + clip size are known; quote = ledger on the REAL output W×H (G9).

## Traps
- TAKE SHAPE FIT (2026-12-10): every `video-to-video` GridCell carries `fitsToShot` (pixel-table `takeFitFlag` + the live PIXEL_OBSERVATIONS rows 'real run 2026-12-10'); the Models page shows it (`data-fits-to-shot`). A new Change it engine seen making another size → add its PIXEL_OBSERVATIONS row.
- LTX-FIX (live 2026-12-10): LTX-2.3 22B makes each side rounded UP to 32 (sent 1280×720 → made 1280×736). `ltx19bSend` now sends + prices that size and `pixel-table` promises it — a size cell must equal what the maker makes, not what we asked. GuideFramesSpec pinned `min` (Shot Edit = 1): `guideBlock` blocks Make it with no look, so no Go-ahead is ever shown for a send the manifest refuses.
- GPT-IMAGE-FAL fix (2026-12-11): `ModelSpec.priceAt` (types.ts) = what a one-example listed price is quoted at; model-matrix shows it as the price label (fal GPT Image "1024×1024 · high quality · low reasoning"). pixel-table `FAL_GPT_TABLE` = the fal GPT Image wire sizes (+ `PICTURE_SETTINGS` 1K/2K/4K in pixel-sizes.ts).
- LTX-RUN-FIX-2 (live 2026-12-10): `fal-ltx-quality-effects` logs `Submitting to <endpoint>` + each poll like fal-ltx — a door with no log line looks like "nothing was submitted". Open: fal made Day to Night Take 12 at 1152×704 while the card promised the 720p short side (fal seems to shrink to its IC-LoRA budget) — not verified, grid unchanged.
- A model retired by its maker on a door that still runs other models = `ModelSpec.retiringAt` (+ `retiringNote`, `replacedBy`)
  — the grid cell reads model-then-door (`cellFor`), `routing.refuseRetiredModel` refuses a send before anything goes out,
  the card pre-picks `replacedBy` (change-card-facts `retiredPick`). A fal 410 (or 404 on submit) = `isFalRetiredAnswer` → "was retired
  by its maker" (provider-job-failed, fal-ltx raw submit, http-fail-words 410) — never a connection word (LTX-LATEST 2026-12-10).
- `rowNameFromModel` strips a trailing " Edit" (door-mode suffix) — except "Shot Edit" (fal's own name, LTX 2.5 Shot Edit).
- Upscale sizes: `upscale-outputs.ts` `upscaleOutputs(menuId, src)` reads `ModelSpec.upscaleRule` (factors / range / enum,
  copied from the maker docs) and lists every output from THIS source in its shape. Enum rows without maker pixels are
  `confirmed: false` ("size confirmed after first run"). Never build a size from the project aspect.
- fal find mode (`/v1/models?endpoint_id=…`): ONE unknown id = the WHOLE batch answers 404; pages at 10 by default and
  refuses `limit` > 10 with `expand=openapi-3.0` (400). Keyless = ~3 calls then 429 retry-after 40-46 s.
- `falWireValues` only drives the standard request fields — a value reachable ONLY via a providerOptions knob shows as
  "the app never sends it". Picture `supportedSizes` (e.g. nano-banana '1024x1024') are fed as `resolution`.
- `check:bridge` "hand-keys" counts `falKey:` / `falKey,` in any object literal — pass a BYOK key with
  `options.falKey = key` (study-shelf.ts style) or a differently named field.
- the old Upscale Video modifier (tool-manifest 'upscale-video') is gone — saved nodes migrate to the Upscale card on load (`old-upscaler-migration.ts`, lock `old-upscaler-migration.test.ts`). Your-GPU Upscale engines (`comfyui|ltx-upscale-x2`, `ltx-tiled-fusion-4k`, `ltx-2.5-upscale-2x`; x4 grayed) run from the card: `finishing-tool.ts` `gpuUpscaleRecipe` (LTX_GPU_TOOLS ready + the recipe's own `capability:<x>` from the synced comfyui models) + `gpuUpscaleOptions` (comfyRecipeId + `recipeInputs` = gpuToolInputs). Each GPU upscale row carries `maxShortEdge` (2176; Tiled Fusion 4320).
- fal SeedVR2 `target` mode's output size is NOT documented (1536×672 at 1080p came back 4368×1920) — never price a target-mode run as if it made the named 16:9 size; use factor mode (rehearsal 3 G9).
- routing.ts executeManifest: a `local: true` manifest's sync URL (Ollama) is checked with net-guard assertFetchableUrl
  before the fetch — refused on Vercel for a private address, allowed on a personal / local install (2026-11-27).
- `default-picture-model.ts` (model-names-1) = THE one default picture model with no pick (Nano Banana Pro, per door id). Readers: manifests/fal-nano-banana `falModelFor`, manifests/nano-banana `resolveRequestedModel`, components/image-editor-providers `resolveEnginePick`, api/bible-auto-roll (`defaultModelOn`). Never `models[0]` or a literal id as a default.
- Removing a model from a manifest WITHOUT a `retired-models.ts` row = a saved pick silently falls to another default (resolveEnginePick → Nano Banana Pro; brain → stale id sent). Retire = manifest + row + menu alias + docs row together (retired-models-swap 2026-11-24).
- Out of credits: never write a second switch in a route — call `routeWithCreditSwitch` (the Composer had none and said "HTTP 502" ×3, live v2.15.1).
- A first frame and references go together ONLY on the engine's own image-to-video endpoint. Don't route a frame to `<model>/reference-to-video` because it lists a start-image field — Kling 4.0's did not open on it (Klotho rerun 5). Lock `ad-fix-i1.test.ts`.
- SHIP-FAL-D (2026-11-13, `__tests__/ship-fal-d-lock.test.ts` + `-cards-lock`): (R-11) `pollAsyncJob` wraps the manifest's
  `responseTransformer` — a maker-FINISHED job whose answer can't be read throws `PaidJobUnusableError` (provider-job-failed.ts,
  a ProviderJobFailedError carrying `charged` = costEstimator) → route.ts poll leg answers 422 jobFailed WITH `_usage`
  (`respondWithUsage(…, 422)`, success:false) and `postBridge` records that `_usage` in the browser list. A paid job ALWAYS gets
  its Usage row. (R-8) `fal-queue.result()` 400/422 = fal refused the job for good → ProviderJobFailedError with fal's own
  `detail[].msg`; every fal result retry loop rethrows it untouched. `fileFinishingResult` files `metadata.exrZipUrl` (HDR) as
  its own Bin item `<key>:exr` (application/zip) → `exrKey` on the card version → Send to timeline puts it on the take as
  `EXR_KEY` (ltx-gpu-tools — the GPU's key, one way). Never class-parameter-properties in provider-job-failed.ts: the offline
  MCP server loads it with Node's strip-only TypeScript (ad-mcp-offline-server test).
- SHIP-FAL-C (2026-11-13, `__tests__/ship-fal-c-lock.test.ts`): `VideoControlsDescriptor.pictureSetsShape` = the maker's picture endpoint takes no aspect_ratio (MiniMax H3 Max / Turbo i2v) — videoCell says "the start picture sets the shape" on the card instead of a shape it won't make (R-2).
- SHIP-FAL-A (2026-11-13): `runFinishingTool` sends the card's `settings.prompt` as `req.prompt` (S3-13 — it was always `''`, so Detailer/HDR could never run); `toFriendlyError` PROVIDER_ERROR leads with the maker's own reason (S3-14), never only "failed. Details are in the error log". `ProviderManifest.sourceMinPx` = the smallest source short side the maker takes (videoCell refuses below it).
- LTX-2: `comfyUIManifest.capabilities` starts as text-to-image only and fills ASYNC from /workflows — a sync capability check on a picked GPU must `await syncComfyUICapabilities()` first (`routing.ts gpuRecipesRead`), or a fresh server says "comfyui can't do image to video".
- A fal door never gets a source clip inline (data:) — `hostClipOnFal` (routing.ts, executeManifest + submitAsyncJob) hosts it on fal's CDN first; MiniMax H3 Max 3D to Video got the data URI and failed (H-RUN-104). Aleph 2.0's size is MEASURED 1920×1080 at 16:9 for every setting — Runway's docs say "preserves input resolution", real runs disagree (H-RUN-105).
- LTX-2 19B (fal-ltx `ltx-2-19b` + `ltx-2-19b-distilled`) is a real restyle since 2026-11-11 (`video_strength`, ModelSpec
  `supportedFeatures` 'restyle' → `canRestyle`). A restyle is made at the SOURCE's pixels + length
  (`providerOptions.sourceWidth/sourceHeight/sourceSeconds`), priced ceil(MP) × $0.0018 / $0.0008 — wire, card
  (`CostEstimate.sizeText`) and ledger all read `ltx19bSend`; don't price it from the 720p/1080p setting when source facts exist.
  The ComfyUI (GPU) LTX path is separate and unchanged.
- Higgsfield Cinema Studio 4.0's model list shows "$0.1234 – $0.2774 / sec" — that's the 0.6× WITH-video-input rate;
  our wire sends no video input, so the page's own text rate ($0.0214 / 1,000 tokens = $0.2057 / $0.4623 per s) stays
  (re-read 2026-11-12; guard engine-fixes-lock.test.ts). Re-read the pricing TEXT, not the list range.
- Never write a price as "$X for N s at size" or "engine: size — about $X" — every card/quote is `payCardLine` (H-RUN-95).
- NO-PRICES lock (owner 2026-11-11): never put a price on a card, menu or engine row ("the whole app looks like a store") —
  Settings → Usage, the Plan tab, lookUpPrice's answer and the AD brain alarm are the only places. Keep computing the
  price (Usage records it); just don't show it. Guard: no-prices-lock.test.ts (scans the UI for "$"+digit, "/s", formatters).
- GRAYED-MENUS lock: a menu never filters out a model the keys can't reach — list it disabled with `truth.unlock`.
- SeedVR2 used to read only `targetResolution`, so the Upscale card's Size row (width/height) never held — always 4K (H-RUN-98).
- fal's simple `serverless/files/upload` refuses a normal clip as "too large"; clips/sounds go up `falClientUpload` (H-RUN-96).
- pixel-table: `fal-ltx:ltx-2-5-fast` 720p 16:9 = 1280×720 is MEASURED (H-RUN-88); the other LTX-on-fal sizes are Lightricks'
  own table (H-RUN-90). Seedance / FLUX 3 / Runway / Wan 2.1 rows are the makers' tables (`fromTable`); sources in
  docs/ad/money-doors.md. Kling, MiniMax, Veo, Luma, Higgsfield, Wan 3.0 publish size names only — never fill from a label.
- pixel-table (owner 2026-11-13): a door running the SAME model as one already in the table reuses its numbers (fal Nano
  Banana 2/Pro = Google's tables; fal MiniMax H3 ↔ OpenRouter Hailuo 3; Grok fal ↔ OpenRouter) — guard pixel-sizes.test.ts.
  `source: 'ours'` = our own GPU graph sends that exact size (comfyui civic-standard-v1 = comfyWorkflows.ts PLATFORM_SIZES).
  Still unknown → the shape + "exact size shown after the first take", and the door must be listed in
  docs/pixels/needs-a-run.md (test fails otherwise). A maker table for its NATIVE size word (Recraft, ByteDance Seedream)
  doesn't count when our wire sends fal's image_size enum instead.
- A model narrower than its door declares `ModelSpec.resolutions` (pixelOffers reads it first, so videoCell clamps and
  says so) — e.g. fal-ltx ltx-2-19b = 720p/1080p. A manifest's wire, cost and result must read ONE size helper
  (`seedanceA2vResolution`, `ltx19bResolution`); guard `src/__tests__/video-wire-sizes.test.ts`.
- H-RUN-93: a fal lip-sync job gets public links — `manifests/lipsync.ts hostOnFal` hosts `data:` inputs with
  `uploadToFalCdn` (the user's fal key) in `submit`; a `blob:` is refused. A manifest model's `priceNote` is the catalog's
  price words (`cell-facts` → `cell-truth priceLabelOf`), never "no price yet"; a sound cell with no key says "needs a
  <door> key". A `lipsync-router:` research row with no manifest is dropped (`menu-models-builder`) — LivePortrait is perf
  transfer only; `soundCell` refuses it as lip-sync. Guard: `src/__tests__/ad-lipsync-any-voice.test.ts`.
- GRID-GAPS: a new key kind (stability/minimax/suno) must be added in FOUR places or its cells say "no key" with the
  key held: `KeyName` (capability-map.ts), `KEY_NAMES` (menu-models-builder), `KEYNAME_TO_FIELD` (cell-truth),
  `userKeySet` (capability-keys).
- VIDEO-GRID (2026-11-11): router cells with no manifest ("perf-transfer-router:…"; the "post-processing-router:…" Topaz rows left 2026-12-08) are
  priced by `cellPrice` from `VIDEO_PRICING[doorModelId]` (cell-price.ts) — add the maker's rate there, never in the
  router. `finishing-tool.ts` writes a finished job to the browser usage list ONCE (`recordFinishedJob`, run or resume);
  `run-bridge-job.ts` must NOT (picture-actions / the image editor record their own → a double row). Genjutsu rates
  re-read 2026-11-11 ($0.1540/$0.3446/$0.8346 per s); Topaz fal $0.01/$0.02/$0.08 per s by output size (×2 at 60 fps).
- **MONEY-GRID (2026-11-11): a picture model id that isn't on the door is REFUSED (`refuseModelNotOnDoor`,
  routing.ts — executeManifest AND submitAsyncJob).** Manifests turn an unknown id into their default
  (nano-banana → NB2; fal-nano-banana → Pro), which billed the wrong model silently. Pictures only for now (video/sound
  doors take wire aliases). Map of every paid door: `docs/ad/money-doors.md`.
- Higgsfield Soul 2 is $0.0032 (720p) / $0.0057 (1080p or default) — open.higgsfield.ai, 2026-11-11; a $0 estimate on a
  paid door means Usage logs $0 (`withBilledCost` skips 0). fal CodeFormer bills OUTPUT megapixels — the ledger reads
  the answer's width×height, never a flat 1 MP.
- A model's Reference door has its OWN price + lengths: MiniMax H3 Max Reference is `'minimax/h3-max/reference-to-video'`
  in video-pricing ($0.08/s 768p, no promo) and 1–15 s — never price it on `'minimax-h3-max'` (the t2v promo rate).
- `/api/capabilities` video rows take sizes/lengths from the manifest's `videoControls` (`rowSizesAndLengths`); the
  hand row only fills in when there are none. A hand row once offered Higgsfield 1080p (Cinema Studio refuses it).
- A take recorded $0.00 (Higgsfield 4 s, 2026-11-09): its responseTransformer returns `cost: null` without a `usd`
  echo, and `/api/generate-video` fell to `estimateVideoCost('higgsfield')` = 0. Never trust a null maker cost —
  `withBilledCost` (routing.ts) prices the sent request; don't add per-route fallbacks.
- Never gate a PICKED engine on `wireVerified` (the old "hasn't been proven on StoryTown yet" throw blocked 33
  manifests incl. Higgsfield/Veo 3.1). Proof only orders AUTO picks.
- VIDEO REFS: never add a model to "takes reference pictures" by hand in a router/UI — declare `referenceImages` (or
  `referenceDoor`) on its ModelSpec from the maker's schema; the card line, runner and routeVideo all read `videoReferencePlan`.
  Seedance r2v has no start-frame field, so Seedance stays words-only on picture shots; Grok / MiniMax H3 r2v are not wired.
- X-Ray markers in `route()` (owner-approved 2026-11-07): "Provider chosen" after `resolveManifestForCapability`, "Model replied" after `executeManifest`, BEFORE the guest-pass meter. Dev-only no-ops in production (`@/lib/xray/track`); keep them on a merge.
- A quote must include the door's job minimum and the real output pixels (upscale factor, canvas clamp). Never quote a fixed 1 MP or a floor-free rate to make $/s look clean.
- A grid cell's `proven` comes from the manifest `wireVerified` AND `loggedProof(manifest, model)` — never a hard-coded `true` (folded door-table cells once claimed proven for every OpenRouter model).
- `canRun`/`missingKeyMessage` gate on manifest-level `capabilities` + `wireVerified` — fine for a capability that IS a real manifest-level capability, but WRONG for a MODEL-level-only ability tag (TOOLS-H8: `'upscale-video'` lives only on `ModelSpec.capabilities` for SeedVR2/FlashVSR/Bria Video Upscaling; the manifests' own top-level `capabilities` is `['video-to-video']`) — `canRun('upscale-video', ...)` then finds ZERO manifests and refuses "No engine in the app can do this yet." even for a proven engine. `runFinishingTool` no longer uses `canRun`/`missingKeyMessage` at all (TOOLS-H8, 2026-11-08) — see the new trap below.
- **TOOLS-H8 (2026-11-08): `runFinishingTool`'s gate is now the per-cell `runGate(manifestId, modelId, ctx)` from `key-access.ts` (GRID-HONEST), not the capability-wide `canRun`.** `'upscale-video'` moved from `FINISHING_JOB_CAPABILITY` into `PER_CELL_CAPABILITY_JOBS` (alongside `'grade'`) and is resolved per-cell by `resolveWireCapability` via `ABILITY_TAG_WIRE_CAPABILITY['upscale-video'] = 'video-to-video'` — the capability actually sent on the wire is `'video-to-video'` (every fal upscaler's `requestTransformer` only echoes `req.capability`, confirmed by reading FlashVSR/SeedVR/Bria's transformers, so nothing else on the wire changes). `routing.ts`'s `resolveManifestForCapability` was NOT touched — it was never broken; it only mis-picks when the WRONG capability (`'upscale-video'`) is sent, and `resolveWireCapability` already fixed that at the source.
- **GRID-HONEST discovery (TOOLS-H8): `cellTruth` counts `status:'not-tested'` as `usable:true` whenever the cell is `wired` and the user holds the key — `wireVerified:false` alone does NOT refuse a cell under `runGate`.** This means FlashVSR (wireVerified:false) and SeedVR2 (wireVerified:true) are BOTH usable with just a fal key once the capability bug is fixed — that's the SAME "not tested but usable with your own key" exception every other fal finishing door (video-matte, refine, decompress, clean-plate, colorize) already ships, not a new hole. Don't assume `wireVerified:false` ⇒ refused when reasoning about `runGate`/`cellTruth` — check `cell.wired` + the key bag instead; `wireVerified` only feeds `proven`/display wording, not `usable`.
- **Price from the exact endpoint's `llms.txt` TODAY, never trust a prior commit's comment — a bot wrote Bria video matte as $0.0042/s; the real rate on fal's own page is $0.14/s (33x under-quote, TOOLS-C1 review fix, 2026-11-07).** Re-verify against `curl <model>/llms.txt` "## Pricing" before shipping any per-second/per-unit constant, and check `wireVerified:false`'s own proof-run budget against the CORRECTED rate (a $0.40 proof cap is ~2.85s at $0.14/s, not the ~95s the wrong $0.0042/s figure implied).
- **`runFinishingTool` must never throw away a `pending` (already-submitted, already-billed) async job — return it instead.** It returns `{priceQuoted:null, pending:{jobId, resumeToken, message}}` (mediaKey absent) rather than throwing when `runBridgeJob` reports `result.pending`; the caller persists `pending` and resumes with `resumeFinishingTool(args, pending)`, which polls the SAME job via `run-bridge-job.ts`'s exported `pollBridgeJobOnce(pollToken, providerKeys)` (the one `mode:'poll'` resume door every other Bridge caller uses) and files the result through the SAME `fileFinishingResult` helper `runFinishingTool` uses on its own direct-landed path — one copy, never two.
- **TOOLS-H12b (2026-11-08): `onSubmitted` saves `pending` the INSTANT a job is submitted, not only when the whole call eventually returns.** `RunBridgeJobOptions.onSubmitted?: (p) => void` fires right after the submit leg returns a `pollToken`/`jobId`, BEFORE the first poll — same shape as every `{pending:true,...}` return (all four sites, including `onSubmitted`, build it from the ONE `pendingInfo()` helper so they can't drift). `runFinishingTool`'s `onPending?` forwards it (remapping `pollToken`→`resumeToken`); `runFinishingCard`/`runMatteCard` always pass `onPending: p => deps.updateCardData(cardId, {pending:p, error:undefined})`. Fixes the real loss (fal job `01a1bcf9`): previously `pending` was written ONLY when `runFinishingTool` RETURNED, so a page change/reload during the up-to-10-minute in-memory poll lost the job entirely — now it's on the card before the first poll ever fires. `grade-card-run.ts`'s AI-engine branch delegates straight to `runFinishingCard` and gets this for free; `merge-card-run.ts` has no async paid-job call (grepped, 0 matches) so needs nothing. The `onSubmitted` call is wrapped in try/catch (never let a persistence-hook bug blow up an already-billed submit) — this is scoped protection of the submit, not a silent-catch of a real error. Test: `tool-card-pending-survives-unmount.test.ts`'s two TOOLS-H12b cases (hang-forever poll checked mid-flight before the call returns; the TOOLS-H11 in-flight registry blocking a same-tab resume while the original run is still live).
- **A tool card keeps pending on any error EXCEPT `BridgeJobFailedError` (t_98e415b6).** `pollBridgeJobOnce` throws `BridgeJobFailedError` (fields `reason`, `jobId?`) ONLY when the route's `mode:'poll'` leg returns `{jobFailed:true, error}` (HTTP 422) — a genuine terminal failure reported by the maker/provider itself. Every other poll failure (network reject, generic 500, auth, timeout) stays a plain `Error` so the pending paid job is kept and retried. `resumeFinishingTool` does NOT wrap the `pollBridgeJobOnce` call in try/catch — both error kinds must propagate unchanged so the Tool card layer can `instanceof BridgeJobFailedError` check and stop re-polling a dead job, vs. keep a `pending` object alive for a transient blip. Never fold a maker failure into the same generic 500 as a network error — the card would poll a dead job forever.
- **Only `ProviderJobFailedError` (`provider-job-failed.ts`, review fix t_2abe1613) may become `{jobFailed:true}` — a result-fetch blip on an already-COMPLETED (billed) job keeps pending.** `pollAsyncJob`/`jobStatus` in `routing.ts` can throw for THREE different reasons: (1) a manifest's `poll()` reads the provider's own terminal-failure status — the only legitimate case, now `throw new ProviderJobFailedError(...)`; (2) `queue.result(requestId)`/a manifest's own result-fetch rethrows a network/5xx blip AFTER the maker already reported `COMPLETED` (e.g. `fal-queue.ts`'s `result()`, called post-`status==='COMPLETED'` by every fal manifest) — this is OUR plumbing failing on a job the customer already paid for, never the maker's fault; (3) an internal bug (bad `responseTransformer`, unknown manifest id). route.ts's `mode:'poll'` catch and `routing.ts`'s `jobStatus()` catch both gate on `instanceof ProviderJobFailedError` — ONLY that type maps to `jobFailed:true`/`{status:'failed'}`; everything else rethrows to the generic 500 so the card stays pending and retries. When adding a new async manifest, convert the maker's terminal-failure status check (and ONLY that check) to `throw new ProviderJobFailedError(...)` — never wrap a result-fetch call in it, and never let a plain `throw new Error` sit at a `status === 'failed'`-style check (it will silently NOT become jobFailed and loop forever — the inverse bug).
- **TOOLS-H13 (2026-11-08): `resumeFinishingTool` must treat `result.done !== true` as
  "still cooking", not just `result.pending` — the two are NOT the same shape.** The route's
  `mode:'poll'` leg answers a still-running job with `{ done: false }` (route.ts ~line 122,
  `runBridgeJob`'s own loop already handles this correctly by continuing to poll — copy that
  meaning). `resumeFinishingTool` previously checked only `result.pending`, so `{done:false}`
  fell through to `filingResultOrPending` as if finished, wrapping it as a filed-result token
  with `jobId:''` — PERMANENTLY overwriting the real pollToken/jobId (every future "Check
  again" just re-files the same empty body forever, even though fal is still actually working).
  Fix: a `result.done !== true` (and no `result.pending`) branch returns the SAME `pending`
  object the caller already had, completely unchanged — never calls filing. `filingResultOrPending`
  also throws loudly if ever called with `done === false` (defensive — a caller bug, not a real
  path) and its filing-failure fallback jobId now falls back to the caller's own pending jobId
  (an optional 4th `fallbackJobId` arg), never `''`. See `finishing-tool-resume-in-progress.test.ts`.
- **TOOLS-H14 (2026-11-08): a card ALREADY holding the pre-H13 broken filed-result token must say
  so plainly and clear itself — "Check again" can never work once the real job id is gone.**
  `resumeFinishingTool`'s filed-result branch now runs `isBrokenFiledResultToken(token, jobId)`
  BEFORE calling `filingResultOrPending`: broken = `result.done === false`, OR no usable output
  (`cdnUrl`/`outputUrl`/`url`) AND no job id anywhere (`result.generationId`/`result.jobId`/the
  caller's own `pending.jobId`) — the exact shape the old bug saved. If broken, throws
  `FinishingJobLinkLostError('The link to this job was lost by an old bug (now fixed). Nothing
  more will be charged — make it again.')` — never calls filing/poll. `finishing-card-run.ts` and
  `matte-card-run.ts` catch `instanceof FinishingJobLinkLostError` FIRST (before the generic
  catch) and clear `pending: undefined` (back to a plain makeable "Make it" state, no "Check
  again" button) instead of keeping it like every other error. Separately, the defensive
  `done:false` throw inside `filingResultOrPending` is now a distinct `FinishingToolBugError`
  class (never a plain `Error`) so a caller can `instanceof`-check it and NEVER show its code
  words ("done:false", "caller bug") on screen: both card-run files map it to "couldn't check
  this job — something went wrong in the app; it's been reported." and fire an error-log-store
  `bell(...)` call (dynamically imported, same CLIENT-SAFE pattern as the other Node/IDB-only
  imports in this file) so Axon sees it if it ever fires. Both error classes are exported from
  `finishing-tool.ts` directly (not re-exported via `index.ts`, matching `BridgeJobFailedError`'s
  own precedent) — any test file that `vi.mock`s `'@/lib/studio-bridge/finishing-tool'` must
  include stub classes for both, or the real card-run code's `instanceof` checks throw on an
  `undefined` import. See `finishing-tool-lost-job-link.test.ts`.
- **TOOLS-H9 (2026-11-08) Job 1 finding: the `{data,requestId}` SDK-wrapper URL-loss bug is
  ALREADY FIXED and does not reproduce — `fal-queue.ts`'s `result()` (line ~190) already
  unwraps `@fal-ai/client`'s `queue.result()` down to `res.data` (fixed 2026-10-22, per its
  own comment, well before this card's live evidence). Traced the FULL real path (SDK mock →
  fal-queue.ts → fal-seedvr.ts's `asyncLifecycle.poll()` → `pollAsyncJob`/`responseTransformer`
  → the real `/api/studio-bridge` route.ts POST handler, mode:'submit' then mode:'poll') with
  the EXACT live-evidence JSON and the cdnUrl survives every layer —
  `src/__tests__/studio-bridge-route-fal-seedvr-poll.test.ts` is a passing REGRESSION GUARD for
  this wrapper-unwrap bug class, not a fail→fix test. Don't re-investigate this path for a
  "URL lost" report without first checking whether the REAL bug is Job 2 below instead — a job
  that lands its URL fine here can still be dropped entirely by an unguarded filing failure
  downstream, which reads identically to the AD ("no output... never landed").
- **TOOLS-H9 Job 2 — the actual root cause: `runFinishingTool`'s/`resumeFinishingTool`'s DONE
  branch called `fileFinishingResult()` UNGUARDED (no try/catch), while `resumeFinishingCard`'s
  own catch (finishing-card-run.ts) already treats any non-`BridgeJobFailedError` throw as
  "keep pending" — but `runFinishingCard`'s catch has NO existing `pending` to fall back to on
  a card's FIRST run.** So a job that fal had already billed and landed (real `cdnUrl` or not)
  — filing failing for ANY reason (no usable URL, a download blip, `putMediaToBin` throwing) —
  threw straight past `runFinishingCard`'s catch with nothing preserved, and the next "Make it
  again" submitted a SECOND paid job. Fixed via a new shared `filingResultOrPending()` tail
  (finishing-tool.ts) used by BOTH `runFinishingTool`'s and `resumeFinishingTool`'s DONE
  branches: it catches the filing throw and returns `{pending}` carrying the already-done
  `result` itself as a tagged `FiledResultToken` (`__tools_h9_filed_result`) resume token —
  NEVER a pollToken, because the provider job is already finished; there is nothing left to
  poll. `resumeFinishingTool` checks `isFiledResultToken(pending.resumeToken)` FIRST and, if
  set, retries ONLY `fileFinishingResult` on the stored result — no second provider call, no
  second bill, ever. See `src/__tests__/finishing-tool-pending-on-filing-error.test.ts`.
- **TOOLS-H9 Job 3 — the card never trims the source clip before sending; the WHOLE stored
  source blob always goes out as `sourceVideo` (confirmed: no trim logic anywhere in
  `finishing-tool.ts`/`run-bridge-job.ts`), so the quote/bill MUST be priced off the clip's
  REAL length, never a stale `card.data.settings.durationSec` (e.g. left over from a shorter
  timeline-trimmed segment).** `runFinishingCard`'s settings merge (`finishing-card-run.ts`)
  used to be `{...defaults, ...facts, ...cardSettings}` — `cardSettings` always won, including
  for `durationSec`/`sourceFps`, which is correct for width/height (a card MAY legitimately
  override those — kept as-is, see `finishing-card-run-source-facts.test.ts`'s "card's OWN
  settings win on a collision") but WRONG for how long the clip actually is: there is no
  legitimate manual override of a file's real duration. Fix: after the merge, `durationSec`/
  `sourceFps` are force-set from `facts` whenever `clipSourceFacts` resolved them, so
  `fal-seedvr.ts`'s `frameCount(req)`/`seedvrCostFor` (and every other manifest reading
  `providerOptions.durationSec`/`.fps`) always prices the file that is ACTUALLY uploaded, not
  the one the UI's stale settings object remembers. See
  `src/__tests__/finishing-card-run-quote-vs-sent.test.ts`. If a future card DOES start
  trimming the clip before sending, this must flip back — update this trap and point
  `durationSec` at the trimmed length instead, never both at once.
- **`@ai-sdk/fal`'s `createFal({ fetch })` is the SUPPORTED override for a 3rd-party-org
  endpoint, not a hack — confirmed by reading `fal-video-model.ts` (t_12dcc91b).** Every
  request (submit AND status/result) goes through `this.config.fetch`, set by that
  option. `submitToQueue()` hardcodes `fal-ai/${normalizedModelId}` so a non-`fal-ai/`-org
  endpoint (e.g. `minimax/h3-max/*`) needs a custom `fetch` to rewrite ONLY that one wrong
  submit URL — but `fetchStatus()` never reconstructs ITS url from the modelId at all, it
  fetches fal's own returned `response_url`, so nothing else needs rewriting once submit
  lands correctly. See `senders/aisdk-fal.ts`. Don't add a second rewrite point "to be
  safe" — there's only one URL this package ever gets wrong.
- **`@ai-sdk/fal`'s own `loadFalApiKey()` does NOT treat an empty string `''` as missing —
  only `null`/`undefined` falls back to `process.env`.** A BYOK sender MUST refuse an empty
  key itself, before ever calling `createFal`/`fal.video(...)` — passing `''` through would
  silently send a blank `Authorization: Key ` header, not trigger the package's own env
  fallback (which would at least be loud). `falVideoSender`'s own `if (!apiKey) throw` does
  this; never remove it as "redundant" with the package's check.
- **A `videoCostUsd(model, duration)` 2-arg call for a multi-tier model silently mis-prices — never
  omit resolution.** (hole #55, 2026-11-07): Seedance 2.0 4K quoted ~$2, billed $12.51, because
  `fal-seedance.ts` dropped the resolution at both call sites and the rate table was a flat $/s.
  Every manifest/router call to `videoCostUsd` for a model with >1 price tier MUST pass the REAL
  resolution sent on the wire — statically locked by `src/__tests__/video-price-sweep-2026-11-07.test.ts`.
- **A manifest may never `import('sharp')` (or fs/child_process) — even dynamically.** registry.ts is imported by
  client components, so `bfl-flux-2-max.ts`'s `await import('sharp')` pulled detect-libc into the browser bundle and
  blanked every page (500) right after the Bridge S3 merge, with tsc + tests green. It now uses
  `import(/* webpackIgnore: true */ /* turbopackIgnore: true */ 'sharp')`; after any manifest merge, LOAD a page.
- **Same rule applies to `senders/aisdk-fal.ts` (ai7 + @ai-sdk/fal): never a static top-level
  import in a manifest file.** `fal-minimax-h3-max.ts` statically imported it (GRID check,
  2026-11-07, Axon's AI SDK proof run) — load it lazily inside `asyncLifecycle.submit()`/
  `.poll()` only (`loadAisdkFal()` pattern in that file), never at module scope.
- **`modelJobs()` in `menu-models-builder.ts` decides a model's Pictures-vs-Video kind from
  its cost `unit` — a model with `unit: 'per-generation'` (no medium signal) or a capability
  that maps to the OTHER medium's Job (`relight`/`character-angle` → `image-edit`) must NOT
  silently inherit the manifest's full/wrong-medium job list.** Fixed 2026-11-07 (GRID check:
  Wan 2.1/2.2 Animate Replace/Higgsfield Genjutsu showed under Pictures via a sibling's
  text-to-image job; MiniMax H3 Max Camera/Relight showed under Pictures via `image-edit`).
  The fix derives from the model's OWN `supportedFeatures`/medium first, intersected with
  what the manifest claims — an empty manifest claim (`capabilities: []`, e.g. retired
  `fal-iclight`) must stay empty, never invent a job. See
  `src/__tests__/grid-data-fixes.test.ts`.
- **`videoCostUsd()` supports `VideoRate.datedRates` for maker promo windows (e.g. MiniMax
  H3 Max's fal promo through 2026-11-15) — pass the model's real billing date as the 5th
  `asOf` arg when quoting a time-boxed rate; omit it to use "now".** Added 2026-11-07
  because a frozen "never under-state" rate quoted $0.40 for a clip that actually bills
  $0.28 under fal's live promo price.
- **A `datedRates` window array must carry EVERY promo tier fal actually ran, not just the
  first one you find — and must be re-checked against fal's LIVE `llms.txt`, never copied
  from an earlier card's numbers.** (review fix, t_806d0b92, 2026-11-07): h3-max/h3-max-turbo
  shipped with only the Oct-dated window (already expired) — the Nov 1-15 window was missing
  entirely, so `videoCostUsd` fell through to the stale Oct numbers (~2.8x under the real bill)
  for any `asOf` in Nov. Fixed by adding BOTH windows (through 2026-10-31, then 2026-11-01..
  2026-11-15) with base fields holding the post-2026-11-16 standard rate. Cite
  `https://fal.ai/models/<org>/<model>/text-to-video/llms.txt` in the comment and re-verify
  the figures against that live page, not against a previous commit's comment.
- **In `videoCostUsd()`'s `datedRates` lookup, a matched window's flat `perSecond` must NEVER
  overwrite a tier-specific field (`perSecond4k`/`perSecond1440p`/etc.) the window itself
  doesn't set.** (review fix, t_806d0b92, 2026-11-07): the override only fires when the
  resolution resolved through the base/fallback path (720p or unknown) — a 4k/1440p request
  keeps its own base-rate tier even while a dated window is active, because the window's
  `perSecond` represents the window's OWN base tier, not a universal override. Test fixture:
  a fake rate with `perSecond4k: 1.0` and `datedRates: [{ perSecond: 0.1 }]` must price 4k at
  `1.0`, not `0.1`.
- **A capability-map row's `manifestId`/`modelId` re-key breaks every OLD saved pick unless
  something preserves the old `"manifestId|modelId"` string as a lookup alias — audio rows
  do NOT get this for free.** (review fix, t_806d0b92, 2026-11-07): `menu-models-builder.ts`'s
  research re-key loop (lines ~234-241) auto-adds `aliases: [oldId]` ONLY for rows it passes
  through its video/picture job re-key path. TTS-1's re-key from `openai|tts-1` to
  `openai-tts|tts-1` (t_c60f897e) is a plain audio row that never passes through that loop, so
  it got no alias and `findMenuModel()` couldn't resolve old saved picks (`AUDIO_SHOT_PRICING`
  also still only had the pre-rename key, pricing new picks as null). Fixed by (a) adding
  `'openai-tts|tts-1'`/`'openai-tts|tts-1-hd'` keys to `AUDIO_SHOT_PRICING` in
  `audio-pricing.ts` alongside the kept old `'openai|tts-1'`/`'openai|tts-1-hd'` keys, and
  (b) hand-adding `aliases: ["openai|tts-1"]` directly on the TTS-1 row in
  `capability-map.data.ts` (audio rows need this done by hand — there's no automatic re-key
  loop for them). Whenever ANY audio-job row's `manifestId`/`modelId` changes, check both of
  these by hand; don't assume the video/picture auto-alias machinery covers it.
- **AD-R1: callers must read `category`/`retryable`/`retryAfterMs` off `AllProvidersFailedError`/
  `MissingKeyError`, never re-classify.** `app/api/chat/open-thought/route.ts`'s `classifyChatError()`
  does exactly this (rate_limited→429, network/timeout→504, model_unavailable→503, else 500) and
  forces `retryable:false` for content_filtered/insufficient_credits/invalid_request/auth_failed/
  billing_required/payload_too_large regardless of what a manifest said. Don't write a second
  classifier elsewhere — every manifest's `errorMapper` already feeds this through `routing.ts`.
- **A `data:` URI has no name — named refs must be UPLOADED (fal) or LABELLED with a text part (Google).** The
  `filename` on `allReferenceImages` is the ONLY thing that tells the model which picture is which; a raw `data:`
  URI carries none, so fal must host it (`uploadToFalCdn(..., filename)`) and Google must prepend `{ text: "<name>:" }`.
  Keep `image_urls` order identical to `allReferenceImages`. Never re-derive a caller's extension from the data URI's
  mime — `sal.jpg` must reach the model as `sal.jpg`.
- **A route/feature file must ask the Bridge for keys, never build its own `llmKeys` list (t_54e861a2,
  owner architecture rule).** The AD and every writing tool must stay decoupled from which keys exist —
  only the Bridge (`registry.ts`/`routing.ts`) knows that. Client call sites that hand-rolled
  `{ openaiKey: cfg.openaiKey, anthropicKey: ..., googleKey: ..., openrouterKey: ... }` inline silently
  dropped `falKey`/`ollamaBaseUrl` for a fal-only or local-only user even though the Bridge itself already
  supports fal-llm. Fixed call sites (now use the shared `getLLMKeyBag()` from `llm-keys-client.ts`, which
  already carries every manifest's clientField): `use-segment-runner.ts` (`enhanceWords`), `ad-continuity.ts`
  (`ask`), `shot-description/write.ts` (`askWriter`), `location-set-actions.ts` (`readLocationSet`'s room
  read). `/api/chat/open-thought/route.ts` (the AD's REAL llm-chat endpoint) was ALREADY correct — it
  dispatches through `route()`/`registry.ts` by capability, never its own provider list; it has no `tools`/
  `tool_calls` wire field because the AD's "tool calls" are prompt-parsed ```ad-action text fences
  (`ad-protocol.ts`), not the OpenAI function-calling API — so a fal-llm plain-text completion already
  satisfies it with no passthrough needed. `MissingKeyError`'s message no longer says "or as environment
  variables" (BYOK). Test: `fal-llm.test.ts` → "Studio Bridge route() — the AD's llm-chat path".
- **A manifest's BYOK key needs THREE registrations or it is silently dropped (t_11469acb).** A
  manifest declaring `auth.envVar` + `auth.clientField` is not enough: (1)
  `CLIENT_KEY_TO_ENV` in `src/lib/ai/key-bag.ts` (clientField → envVar, else the bag never gets
  it), (2) the field on `UserProviderConfig` (`src/lib/providerStore.ts`), (3) `ENV_TO_FIELD` in
  `src/components/SettingsPanel.tsx` (envVar → config field, else the settings card drops the
  paste). World Labs (`coming-soon.ts`, `envVar:'WORLDLABS_API_KEY'`, `clientField:'worldlabsKey'`)
  was missing from (1) and (3) → the typed key vanished with no message. Regression guard:
  `src/__tests__/provider-keys-never-silently-dropped.test.ts` walks every LIVE keyed manifest
  (skips `comingSoon`/`local`) and asserts `buildKeyBag` banks its key. SettingsPanel now also
  falls back to the manifest `clientField` and fires `appToast.error` + `console.error` for an
  unmapped provider instead of a silent `return`.
- **The model the user picked is the model that runs (Maya #42, 2026-10-30).** Google's Nano
  Banana 2 and Pro share ONE provider id (`nano-banana`); the ONLY discriminator is
  `providerOptions.model` (set by the picker via `pickedModelOptions`). In `executeManifest`'s
  freeTierFallback branch, `preferredModel` must be the REQUESTED model
  (`extractSentModel(transformed.body, transformed.url)`), never `manifest.models[0].id` (the
  default) — hardcoding the default billed/ran NB2 for a Pro pick. And when the caller PINNED a
  model (`providerOptions.model` set), `fallbackModel` is forced to `null`: a picked model is
  never silently downgraded — it runs, or fails loudly. The tier ladder only downgrades an
  UNPICKED (default) model. The fallback URL rewrite regex is `/models\/[^:/?#]+/` (the old
  `[^:/]+` left `?key=…` glued to the id). Test: `bridge-picked-model-runs.test.ts`.
- A provider that takes media inputs ONLY as public HTTPS URLs (Higgsfield) must declare
  `prepareRequest` — it runs async inside `executeManifest` BEFORE `requestTransformer`.
  Never make `requestTransformer` async; it is sync by contract. A `blob:` URL / bare
  MediaKey CANNOT be read server-side (page-local / IndexedDB) — the CLIENT must convert
  them to bytes first (`performance-actions.ts` `toReadableMedia`); the server only hosts
  data:/http(s). Do NOT duplicate upload code per model — `hostForHiggsfield` is the one copy.
- A fal content-check refusal (HTTP 422, `detail[].type==='content_policy_violation'`) is the MAKER's
  filter, NOT a broken key/engine — say it plainly via `fal-content-block.ts` and tag
  `kind:'content-blocked'`. Do NOT add per-model wording; a new fal manifest just calls
  `falContentBlockMapping(status, body, '<Human Model Name>')` first in its `errorMapper`. Any OTHER 422
  keeps its old mapping (bad input, not a block). The sync path attaches `kind`/`detail` via
  `mappedErrorToError`; the ASYNC path (async manifests throw plain Errors) is caught in `route()`.
- **GRID-OUT review fix (2026-11-07) — output sizes print through `sizeText()`, never a bare maker label.** `OutputOptions.wireSizes` (types.ts, renamed from `pixelSizes`) holds the maker's internal wire word ('720p'/'1080p'/…) and is NEVER shown raw; `outputOptionsWords()` (output-options.ts) resolves each through `pixelSize()`/`sizeText()` (pixel-table.ts) using the block's OWN REQUIRED `manifestId`/`modelId` fields (added so the function keeps its single-arg signature — `ad-model-catalog.ts` calls it with only the OutputOptions block, no cell), printing the real `W×H` when a `source:'maker'`/`'measured'` entry exists for that setting, else `"<word> (exact size shown after the first take)"`. A size with no published exact pixel example (e.g. fal-topaz-video-refine's 1080p/4k, fal-seedvr's 720p/1440p/2160p) stays unmeasured — NEVER computed from the label (same rule as pixel-table.ts's header). Coverage: fal-esrgan + fal-topaz-upscale (image upscalers) now declare `outputOptions` too; fal-skin.ts's recraft-upscale/clarity-upscale publish no output choice at all and correctly have none (never invented).
- **An Output card pick (`providerOptions.outputFormat`/`.outputQuality`) must be SENT, not just stored (t_acc6dcdc, 2026-11-08).** TOOLS-B8 wrote the pick into `providerOptions` but most manifests dropped it on the floor (fal-seedvr hardcoded `output_format`; fal-topaz-video-refine read a different legacy key `h264Output`; fal-esrgan/fal-topaz-upscale never read it at all; fal-bria-video-matte/fal-bria-clean-plate read the WRONG key `outputContainerAndCodec` instead of `outputFormat` — the UI never writes that key). Fixed: each of the 8 manifests with an `outputOptions` block now reads `providerOptions.outputFormat` and maps it to the maker's own wire field ONLY when it is one of that block's own words (`OutputOptions.formats`); anything else (stale pick, none) keeps today's existing default — never a silent drop, never a throw for a merely-unrecognized value (except fal-veed-video-matte, whose single offered word has no silent-fallback case to default to — an unoffered pick there throws loudly by design, matching its existing `h264` refusal). fal-bria-video-matte/fal-bria-clean-plate needed a LABEL→wire-codec table (`FORMAT_LABEL_TO_CODEC`) because `OutputOptions.formats` there are human labels (`'mov (ProRes, alpha)'`), not the literal `output_container_and_codec` enum (`'mov_proresks'`) — never assume a block's format words ARE the wire values; check each manifest's own enum. fal-topaz-video-refine's Tier pick already worked (`providerOptions.model` matches the wire `model` field by key) — only the H.264/H.265 format word needed the new `H264_output` boolean mapping. None of these 8 manifests' `costEstimator`s price by format/quality, so none needed a cost-side read. Test: `src/__tests__/studio-bridge-output-picks-on-wire.test.ts` (one case per manifest: pick → body field, plus a stale-pick-keeps-default case each).
- Cancel is NEVER silent: `fal-queue` cancel throws; `routing.ts` `cancelNote()` folds a failed cancel into the error the user sees (toast + Bell) — the job may still bill.
- New fal manifests use `fal-queue.ts` — never hand-write `queue.fal.run` URLs; client per
  call with the user's key, never `fal.config()`/global, never `process.env.FAL_KEY`.
- **A key-validity check must be FREE and side-effect-free — never probe with a real billable
  job (t_4fc9cc63 owner bug, 2026-11-03).** The old per-manifest fal key checks POSTed a real
  image job (`queue.fal.run/fal-ai/flux/schnell`) just to test a key, misread a 403
  "not permitted" (key is real, just non-admin) as invalid, and told a funded-account user
  their key "Didn't work". Fixed: ONE shared `validateFalKey` (`fal-key-check.ts`) does a FREE
  `GET /v1/models/usage` and surfaces fal's OWN message text. Never re-add a local
  `function validateFalKey` to a manifest — import the shared one.
- fal queue job-id contract (`routing.ts` poller + the API route's pollToken depend on it):
  `jobId = "<requestId>|<endpoint registered on submit>"` and
  `pollUrl = "<requestId>|||<endpoint>|||<statusUrl>|||<responseUrl>"`. `jobId.split('|')[0]`
  must keep yielding the requestId. `cancel()` reads the endpoint from the jobId so it hits
  the SAME endpoint the job was submitted to (the old code hardcoded text-to-video).
- fal normalises a long endpoint id (`fal-ai/kling-video/v3/pro/…`) to its 3-segment
  registered form in the returned URLs — `resolveEndpointFromUrls` grabs that for jobId/cancel.
- Comment blocks: never write `*/` inside a `/* */` (e.g. `flux-3-max/*/llms.txt`) — it
  ends the comment early and breaks the build. Use `<endpoint>`.
- `key` comes from the user's key bag only (`auth.envVar`, e.g. FAL_KEY) — never process.env.
- `providerOptions` is the channel for overridable UI settings (seed, generateAudio,
  promptRewrite, tier). Manifest reads them off the raw request record (untyped).
  Panel → wire plumbing: `SegmentSettings.tsx` row → `Segment.promptRewrite` →
  `use-segment-runner.ts` `shotSettings()` → `video-router.ts` `shotProviderOptions()`
  (EXPORTED for tests) → manifest `requestTransformer`. Capability visibility comes from
  `extraSupportFor(spec)` in `src/lib/capability-map.ts` (`RE.promptRewrite`/`RE.promptRewriteMin`
  over `spec.extras`), NOT a manifestId special-case — a spec that doesn't carry it shows the
  row GREYED with a reason, never hidden.
- **Prompt-rewrite knob (Card K 2026-10-22, owner rule: we feed the model exactly what we write;
  any model-side rewrite is a VISIBLE choice, default OFF).** One panel row "Prompt rewrite",
  driven by the capability-map extra discriminator `prompt-rewrite:<kind>`: `off-on` → Off|On
  (Wan 3.0), `low-high` → Low|High (FLUX 3 Max), `off-balanced-quality` → Off|Balanced|Quality
  (MiniMax H3 Max `prompt_expansion_mode`; Card L 2026-10-22), plus `prompt-rewrite-min` meaning
  the maker has NO true off value (the row explains "can't be fully off"). Segment field is
  `promptRewrite?: 'off'|'on'|'low'|'high'|'balanced'|'quality'`. H3 Max manifests map it to
  fal's `prompt_expansion_mode` (`balanced`/`quality` pass through, else `disabled`). Manifests ALWAYS send their knob — never leave the
  maker's default in place, because fal defaults flip the other way (Wan 3.0
  `enable_prompt_expansion` defaults TRUE = silent rewrite). `fal-flux-3-max` still accepts the
  legacy `providerOptions.reasoningLevel` alias.
- Resolution: send the user's EXACT pick or throw loudly — no silent downscale.
- New manifests start `wireVerified:false`; only verified ones dispatch via `route()`.
- `generateAudio` is NOT a field on `VideoGenerationRequest` — it arrives via
  `providerOptions.generateAudio` (video-router `shotProviderOptions()`).
- **`videoControls.audioMode` is the ONE source of truth for "can the user switch sound off".**
  `'forced-on'` = the model always renders a native soundtrack and the fal wire has no
  generate_audio field (MiniMax H3 Max t2v/i2v + Turbo + Ref; also Veo, Grok, HappyHorse).
  Both the Output card (`MuybridgeOutputNode.tsx`) and the shot panel (`SegmentSettings.tsx`,
  via `getProviderById(manifestId)?.videoControls?.audioMode`) read it and lock "Synced sound"
  to On with Off greyed. Set it in the manifest — never in feature code.
  Trap: `capability-map.data.ts` may list a stale `generate-audio-toggle` extra for such a
  model (h3-max has it) — that row is DATA noise, not a real wire field; verify against the
  endpoint's `llms.txt`/OpenAPI `Input` schema before trusting it.
- Per-model wire enums differ: h3 uses 480P/768P/2K/4K, h3-max 480P/768P/1080P, FLUX 3 Max
  720p/1080p, Kling v3 720p/1080p with a STRING duration. Never reuse another model's rule.
- VIDEO_PROVIDER_CATALOG types `capabilities: VideoCapability[]` (the ROUTER's union), which
  does NOT include the bridge-only `video-conditioning`. Listing it there is a tsc error; put
  bridge-only capabilities on the manifest, not the catalog row.
- The bridge `route()` intercept only covers t2v/i2v/v2v/a2v (+ keyframed with an allowlisted
  preferredProvider) — `extend-video` still goes through legacy `VIDEO_PROVIDERS`, so an
  extend engine needs BOTH a manifest (for the bridge) AND a VIDEO_PROVIDERS entry (for the router).
- Adding an id to `KEYFRAMED_BRIDGE_PROVIDERS` requires the SAME id's catalog row in
  `src/app/api/capabilities/route.ts` to list `keyframed-start-end` (test enforces it).
  STALE-BROKEN (baseline, not this lane): `comfyui-ltx` is STILL in `KEYFRAMED_BRIDGE_PROVIDERS`
  (video-router.ts) but its catalog row advertises no `keyframed-start-end`, so
  `src/__tests__/capabilities-keyframed-veo.test.ts` FAILS on baseline. Either drop `comfyui-ltx`
  from that list (its keyframed support is async-discovered, not a static catalog value) or give
  the catalog row the capability — Axon's call; do NOT hardcode a static `keyframed-start-end`
  for an async-discovered local engine.
- **Catalog ⇄ manifest drift (the AD-11 bug class):** the catalog in `capabilities/route.ts` is
  HAND-WRITTEN and MUST agree with each provider's manifest video capabilities. When it omits one,
  Muybridge's "Make it" stops LOUDLY ("… isn't available for <cap> — nothing was made") even though
  the engine can render it. `src/__tests__/capabilities-match-manifests.test.ts` now enforces
  equality (with a named `KNOWN_GAPS`/`CATALOG_ONLY` exemption list). Fix the catalog row, never the
  manifest, to clear drift — the manifest is the wire truth. Existing deliberate gaps are documented
  in that test (bridge-only `video-conditioning`, Runway/Wan v2v held off the menu, `ltx-video`
  legacy-extend row, async ComfyUI discovery).
- **Every catch block that can throw a guest-pass error must call `guestErrorResponse(err)` FIRST
  (KEY-G1c A1).** Any OTHER error-mapping in that catch (friendly-error, MissingKeyError,
  AllProvidersFailedError, a generic 500/502) runs AFTER it, never before — otherwise a guest's exact
  402 message (budget used up / pass off / keys not set up) gets rewritten into a confusing generic
  error. Enforced by a static-scan test in `guest-pass.test.ts` (any route calling
  `resolveKeyBag`/`resolveLLMKeyBag` must also contain `guestErrorResponse`).
- **An already-running async job that was already paid for must finish even if the guest's budget
  gate would now refuse it (KEY-G1c A2).** `resolveKeyBag(req, bag, { inFlightJob: true })` skips
  ONLY the active/budget checks (still builds the real key bag + GUEST_METER tag) — used ONLY by
  `studio-bridge/route.ts`'s `mode: 'poll'` path, never submit/default (those are new spend, must
  gate normally).
- **A guest spend write must survive the response being sent on Vercel (KEY-G1c A3).**
  `meterGuestCostLater(bag, costUsd)` (guest-pass.ts) wraps `meterGuestCost` in `after()` with the
  same try/fallback `route()` already used — used by `pollAsyncJob()` and `llmClient.ts`
  `generateText()`. (`app/api/chat/route.ts` metered itself until bridge-cleanup-1; it goes through route() now.)
  Exactly 3 meter call sites app-wide — never add a 4th.
- **Gemini direct (`nano-banana.ts`, `google-llm.ts`) now matches Interactions: `x-goog-api-key`
  header, never `?key=` (t_c1b4d0eb).** Both manifests' `auth.injectAuth` and key-validation
  fetches were moved off the query param — a URL with the key glued on leaks into any
  logged/echoed request URL (error messages, access logs). Regression:
  `src/__tests__/gemini-key-header-not-url.test.ts`. Out of this lane: `src/app/api/*.ts` routes,
  `src/lib/providers/nano-banana.ts`, `src/lib/llm/llmClient.ts` still build
  `?key=` URLs — tracked separately (not studio-bridge/`*-router.ts`).
- Google Interactions API (BOTH Google dispatchers share `manifests/google-interactions.ts`):
  `google-omni.ts` (video, async background + poll) and `google-nano-banana-21.ts` (image,
  SYNC — pictures do NOT need `background:true`). Auth is the `x-goog-api-key` HEADER (never
  `?key=`), plus the `Api-Revision` version pin. Output media is inline base64 in
  `steps[].content[]` (`extractStepMedia`). Adding a Google Interactions model = new manifest
  that imports these helpers — never copy them.
- New image provider makes it selectable everywhere NB2 is automatically: the image tool,
  storyboard and AD picture tools all build options from the manifest's `models[]` via
  `getEditorProviderOptions` (`src/components/image-editor-providers.ts`). No feature-code list.
- Google video: ONLY `manifests/google-omni.ts` (`gemini-omni-1.1-flash`, Interactions API).
  Old Veo preview ids (shut down 2026-10-22) are alias-only via `registry.ts` `PROVIDER_ALIASES`
  + `video-router.ts` `LEGACY_TO_BRIDGE_ID`; `google-veo*.ts` manifests are deleted (t_22926c81).
  There is NO BYOK-apiKey Google door for Veo 3.1 GA — it only exists on Vertex AI / Gemini
  Enterprise Agent Platform, which needs a GCP service account + OAuth2 (not an API key), so
  Veo 3.1 stays on `fal-veo31`/OpenRouter (t_9c98794d, 2026-11-07).
- `ProviderManifest.retiringAt?`/`retiringNote?` (types.ts, t_9c98794d 2026-11-07): ISO date +
  note for a maker-announced FUTURE retirement on an endpoint that's still live today — distinct
  from `RETIRED_NO_DOOR` (registry.ts, already-dead ids). Set on `fal-veo31` (retires 2026-11-17).
- **`ModelSpec.maxDimension?` (BRIDGE hole #43, 2026-11-06) declares a hard per-side pixel cap an
  image-edit model enforces** (e.g. `fal-flux-fill.ts`: 1440, from BFL's Fill API 256–1440/step-32
  constraint) — a canvas sent past it is silently downsized by the maker, so a mask-based Expand can
  come back SMALLER than the original. Flows to `EditorProviderOption.maxDimension`
  (`image-editor-providers.ts`); `expandPicture` (`src/lib/image-tools/picture-actions.ts`) refuses
  LOUDLY before paying when the asked frame exceeds it, naming the cap and pointing at Bria Expand
  (`expandsByFrame`, no cap) or the app's Upscale. Undeclared `maxDimension` = no known cap (true for
  frame-geometry engines). Declare it on any NEW mask/outpaint model with a known maker-side size limit.
  Hole #42's "all round" frame (`frameAllRound`, +2×N% per axis) is checked by the SAME pre-flight — a big
  picture all round on FLUX Fill refuses loudly; nothing new in the bridge.
- KNOWN pre-existing failures (NOT this lane, baseline main): studio-bridge-sprint4 runway
  (2 tests: `toHaveLength(2)` vs 3 models from `c0bae119`; v2v `body.video` field rename),
  ad-outside, ad-reading-tools, `image-editor-tools-by-key.test.ts` (2 tests), and
  `capabilities-keyframed-veo.test.ts` (1 test, same `comfyui-ltx` cause as above) — confirmed via
  `git stash` that these fail identically before t_73bf5ade's prompt-caching changes too.
- **TOOLS-G2a/GRID-9cad: a cell's `abilities` (what `toolEngines(job,ctx,{ability})` filters on)
  comes from the MODEL's OWN `ModelSpec.capabilities`, not the manifest's top-level `capabilities`.**
  A single-model door with `capabilities: ['performance-transfer']` set only at the manifest level
  (not also on its one entry in `models: []`) silently gets ZERO cells for an ability-filtered
  `toolEngines` call even though `route()`/the plain job list work fine — `grid.ts`'s `cellFor()`
  reads the model's field into `GridCell.abilities`. Always set it on BOTH when adding an
  ability-gated single-model manifest.
- **'grade' spans several capabilities — resolve the wire capability from the picked cell;
  ability tags like color-grade are never sent (TOOLS-C3 review fix, 2026-11-07).**
  `finishing-tool.ts`'s `resolveWireCapability(job, cell)` and `tool-engines.ts`'s
  `toolEngines(job, ctx, {medium})` both read `cell.abilities ?? getProviderById(cell.door.manifestId)
  ?.capabilities` — NOT `cell.abilities ?? []` — because most single-capability doors (LTX HDR,
  Topaz Colorize Video) never bother narrowing `ModelSpec.capabilities` (per the TOOLS-G2a trap
  above, "undeclared = can do everything the manifest lists"), so an empty-array fallback made
  `resolveWireCapability` throw "no video capability wired" for EVERY grade engine and made
  `toolEngines('grade', ctx, {medium:'video'})` return an empty list. A tag-only ability
  (`color-grade`) is still never sent on the wire — `ABILITY_TAG_WIRE_CAPABILITY` translates it to
  the model's REAL capability (`video-to-video`) and the fallback only supplies CANDIDATES to
  filter, never a capability to send directly unless it already is one.
- **Two pricing keys for the same model (dash `'id-with-dashes'` vs slash `'org/model/path'`) is a
  silent double-entry bug, not redundancy — `video-pricing.ts` has exactly ONE key per real
  manifest/model id.** GRID-9cad found `'minimax-h3-max-recast'` (dash, from an older price-only
  card) sitting alongside `'minimax/h3-max/recast'` (slash, matching the manifest's OWN
  `videoCostUsd()` call site) — kept the slash key only (it's what the manifest + router actually
  call) and deleted the dash one. Before adding a `VIDEO_PRICING` entry, grep the exact string the
  manifest's `costEstimator`/router passes to `videoCostUsd()` first — don't guess the key shape.

## Authorship — generationId through to `_usage` (t_3a70bade, 2026-11-04)
Proof of authorship (`docs/design/authorship-ledger-v1.md` §3): every `GenerationResult` may now carry
an optional `generationId` — the MAKER's own id for the job, never invented.
- `types.ts`: `GenerationResult.generationId?: string`.
- `routing.ts`: `requestIdFromJobId(jobId)` = `jobId.split('|')[0]` — for fal (`jobId = requestId|endpoint`,
  the documented contract above) this yields the real `requestId`; for any OTHER async manifest (Replicate,
  Runway, …) whose `jobId` IS its own task id with no `|`, split is a no-op and the id passes through
  unchanged. Set at the async submit return AND re-derived at the final poll-done return (same function,
  same contract). `extractResponseId(raw)` reads a sync response body's own `.id` field when present, else
  undefined — used at both sync-path returns (tier-fallback and standard). `withSentMetadata(result, sent,
  generationId?)` gained the 3rd param; it never overwrites a `generationId` the responseTransformer already
  set. `AsyncJobSubmission.generationId?` carries the id from submit time through `app/api/studio-bridge`'s
  pollToken (NOT via `sent`, which can be null) to `pollAsyncJob`'s new optional `generationId` 6th param.
- `respondWithUsage.ts` (`UsageMeta`) / `usage-metadata.ts` (`UsageMetadata`/`makeUsage`): optional
  `generationId?`, passed through into `_usage` unchanged — never computed there.
- `app/api/studio-bridge/route.ts`: the only API route in scope (it's the ONE route that has a bridge
  `GenerationResult` in hand for both the sync default path and the poll-done path) — both `respondWithUsage`
  calls now pass `generationId: result.generationId`. Legacy routes (`route-video`, `route-voice`, …) call
  the OLD `*-router.ts` dispatchers (different result shape entirely, not `GenerationResult`) — out of scope,
  do not touch them for this.
- Client: `fetchAI.ts` (both the inline peek and `recordUsageFromResponse`) reads `_usage.generationId` and
  passes it to `recordUsageEvent`; `usageStore.ts`'s `UsageEvent` gained `generationId?` (no other usageStore
  logic changed — `recordUsageEvent` already spreads the event object through).
- Test: `src/__tests__/studio-bridge-generation-id.test.ts` — `route()` on a mocked fal-style async manifest
  extracts the requestId from a piped jobId; a non-fal async manifest's unpiped jobId passes through
  unchanged; `recordUsageFromResponse` carries `generationId` into the recorded event, and leaves it
  undefined when `_usage` carries none.

## Prompt caching + honest cached cost (t_73bf5ade, 2026-11-03)
Anthropic only caches a prompt when the request explicitly asks via `cache_control`; OpenAI and
Google cache a stable prefix automatically. Every LLM response may now report CACHED tokens, and
cost must bill them at the maker's discounted rate, not the plain input rate.
- `manifests/anthropic-llm.ts`: `system` is sent as `[{type:'text', text, cache_control:{type:'ephemeral'}}]`.
  A second breakpoint lands on the LAST message's LAST content block via the new `withCacheControl()`
  helper (string → one-block array; existing block array → breakpoint appended to its last block —
  NEVER the first, since Anthropic caches forward from the start of what's marked). Exactly 2
  breakpoints used (API max 4). `responseTransformer` reads `usage.cache_read_input_tokens` →
  `metadata.cachedInputTokens` and `usage.cache_creation_input_tokens` → `metadata.cacheWriteTokens`;
  these are NOT a subset of `input_tokens` (Anthropic reports them separately) — cost adds all three:
  input (full rate) + cached-read (10% of input) + cache-write (125% of input).
- `manifests/openrouter-llm.ts` / `manifests/fal-llm.ts`: for `model.startsWith('anthropic/')` ONLY,
  the system message is sent as `[{type:'text', text, cache_control:{type:'ephemeral'}}]` (OpenRouter's
  documented passthrough for Anthropic caching); every other maker (openai/*, google/*) keeps a plain
  string system message — caching is automatic for them, no wire change needed or wanted.
  `responseTransformer` reads `usage.prompt_tokens_details.cached_tokens` → `metadata.cachedInputTokens`
  — THIS one IS a subset of `prompt_tokens`, so cost = (prompt_tokens − cached_tokens) × full rate +
  cached_tokens × cached rate (never add both on top of each other). Both prefer a real
  `usage.cost` from the response over any computed estimate when present.
- `manifests/openai-llm.ts` / `manifests/google-llm.ts`: same subset rule. OpenAI reads
  `usage.prompt_tokens_details.cached_tokens`; Google reads `usageMetadata.cachedContentTokenCount`.
  Google's `responseTransformer` ALSO now looks up the dispatched model's own price (previously always
  read `models[0]`, the no-price flagship preview, so every other Gemini model silently cost $0).
- `types.ts`: added `GenerationResult`'s model-spec field `cachedInputCostPerUnit?: number` — when a
  manifest doesn't set one, cost math falls back to `inputCostPerUnit * 0.10` (the common maker
  discount), never the full input price.
- `open-thought/route.ts` (AD territory — touched ONLY the usage object + the log line, nothing else):
  usage object gained `cachedInputTokens: Number(meta.cachedInputTokens) || 0`; the console log line
  gained a trailing `cached=NNNN`.
- Tests: `src/__tests__/llm-prompt-cache.test.ts` (new, 15 tests — breakpoint shape/count, per-maker
  cached-token parsing, cached cost < uncached cost) + updated 3 pre-existing
  `studio-bridge-llm-vision.test.ts` anthropic assertions (single-message requests now always pick up
  the last-message cache_control breakpoint too — expected, not a regression).

## BRIDGE-S3 — Picture edits + Bible pictures through the Bridge (2026-11-06)
- `image-router.ts` `routeImage()`: EVERY image capability (text-to-image, character-composite,
  character-angle, inpaint) now tries `route()` first whenever a `keyBag` is present — not just
  text-to-image. On a Bridge failure it throws loudly UNLESS `req.preferredProvider` names one of
  `LEGACY_ONLY_PROVIDERS` (`gemini-angles`, `fal-perspective` — no manifest at all — or
  `flux-kontext`/`flux-inpaint` — manifested as `bfl-flux-2-max` but `wireVerified:false`), in which
  case it falls through to the legacy `IMAGE_PROVIDERS` table. The `nano-banana` and `fal-nano-banana`
  legacy entries had their character-composite/character-angle/inpaint duplicate code DELETED (that
  logic now lives only in the proven bridge manifests of the same provider ids) — those two entries
  now declare `capabilities: ['text-to-image']` only.
- `manifests/bfl-flux-2-max.ts` (new) — Black Forest Labs FLUX.2 Max direct, `character-composite` +
  `inpaint`, `auth.envVar:'BFL_API_KEY'` (`x-key` header, never `Authorization`), async
  submit→poll (own fetches, no fal queue). `wireVerified:false` — Axon proves it with one real run.
  `prepareRequest` does the async sharp image-compression the legacy code did (requestTransformer is
  sync-only by contract).
- `bible-picture.ts` `bibleImageProvider()` / BibleStudio.tsx `resolveProvider()`: no more hand-picking
  `nano-banana`/`fal-nano-banana` by which key happens to be set. Both now return `null` unless the
  director made an EXPLICIT Model-menu pick — null means "send the whole key bag, no
  `preferredProvider`, let `/api/bible-auto-roll`'s own `route()` call decide." The "need a Google or
  fal key" hand-written message is gone too — both now gate with `canRun('text-to-image', bag)` +
  `missingKeyMessage(...)` from `key-access.ts`.
- `ImageEditLightbox.tsx` `handleEdit()`: the legacy masked-edit fallback (hand-picked
  `nano-banana`/`gemini-3.1-flash-image-preview` via `/api/generate-image`) is DELETED — every edit,
  masked or not, now goes through `makePicture()` → `/api/studio-bridge`.
- `app/api/generate-image/route.ts`: the key-bag builder no longer hand-merges 7 legacy top-level key
  fields (`bflKey`/`falKey`/`openaiKey`/`replicateKey`/`stabilityKey`/`siliconflowKey`/`klingKey`) —
  `keyBagFromRequest` already maps every `CLIENT_KEY_TO_ENV` field out of `body.providerKeys`. Only
  `userApiKey` (legacy flat field → `googleKey`) and local ComfyUI (`body.config.comfyUrl/comfyToken`,
  a different location entirely) still need their own line.
- NOT done in this card (explicitly out of scope, flagged for Axon): `src/lib/image-tools/picture-actions.ts`
  `expandPicture()`'s `else` branch still hand-picks `nano-banana`/`gemini-3.1-flash-image-preview` via
  `/api/generate-image` with a Google-key-only message when the chosen Expand engine isn't mask-capable —
  same bug class as the ImageEditLightbox fix above, but that file wasn't in this card's file list.

## Lost paid clip fix (#49/#53, t_3f253758, 2026-11-07) — API for the Muybridge-side card
Problem was: when OUR poll loop gave up (10 min default `asyncLifecycle.pollTimeoutMs`, or the
server's 110s request budget), the code used to CANCEL the job and throw "check your dashboard" —
but the provider job was already submitted and already billable, so the clip finished later with
nothing to receive it (fal Seedance 2.5, $3.76, lost). Fixed Bridge-side only; this section is the
exact contract the shot/segment side (Muybridge) resumes against.

- **Never cancel on a plain deadline.** `executeManifest`'s async poll loop now throws
  `JobStillRunningError` (routing.ts) instead of calling `cancelNote()`/cancel() when
  `Date.now() > deadline`. Cancel is still called for a REAL cancel (`signal.aborted`) — that
  path is unchanged.
- **`JobStillRunningError`** (exported from `index.ts`) carries `.jobId`, `.manifestId`,
  `.pollUrl`, `.sent`, `.generationId?`, `.message` (never "check your dashboard"; always
  "`<model>` is still being made — StoryTown will bring it in when it lands."). `.toPendingJob()`
  returns the plain `PendingJob` shape (`types.ts`: `{pending:true, jobId, manifestId, pollUrl,
  sent, generationId?, message}`).
- **`route()` rethrows `JobStillRunningError` unwrapped** — skips `AllProvidersFailedError`
  wrapping, skips metering (nothing to meter — `pollAsyncJob` still meters exactly once, on actual
  completion), skips the ring-buffer failure record. A caller that doesn't know this class still
  sees it as a plain thrown `Error` (its `.message` is the "still being made" sentence) — no
  caller breaks, but only an UPDATED caller can resume by jobId.
- **`app/api/studio-bridge/route.ts`** (the default/no-mode POST path) catches `JobStillRunningError`
  BEFORE `guestErrorResponse`/`toFriendlyError` and returns **HTTP 200** (not an error status):
  `{ pending: true, jobId, pollToken, message }`. `pollToken` is built the same way `mode:'submit'`
  builds one (`encodePollToken`) — feed it straight into a `mode:'poll'` POST to the SAME route
  later (reload, retry, background sweep) to pick the result up when it lands.
- **`run-bridge-job.ts`'s `runBridgeJob()`** (client job runner) no longer throws on its own
  client-side deadline, and now also recognizes a `pending:true` response from the server-side
  default path. Either case returns a plain object (still `Record<string, unknown>` — check
  `result.pending === true` instead of a new throw type) shaped like `RunBridgeJobPending`
  (documented in `run-bridge-job.ts`, not enforced in the return type to avoid breaking existing
  callers): `{ pending: true, jobId, pollToken, manifestId, modelId?, message }`.
- **START/STATUS doors** (SDK-shaped, `experimental_startVideo`/`experimental_getVideoStatus`
  pattern — exported from `index.ts`):
  - `startJob(req, keyBag, preferredProvider?) → {jobId, manifestId, modelId, pollUrl, sent, generationId?}`
    — thin wrapper over `submitAsyncJob`, adds the actually-dispatched `modelId`.
  - `jobStatus(jobId, manifestId, pollUrl, keyBag, req, sent, generationId?) → JobStatusResult`
    where `JobStatusResult = {status:'pending', jobId} | {status:'done', jobId, result: GenerationResult}
    | {status:'failed', jobId, error, category?}`. **Never throws for a job outcome** (pending/
    done/failed are all return values) — only throws for a genuine programming bug (unknown
    `manifestId`, no `asyncLifecycle`). `error` on `failed` is the MAKER's own reason (whatever
    `pollAsyncJob`/the manifest's poll() threw), never a generic message.
- **What Muybridge-side still needs to build (next card):** persist `{pollToken, jobId, manifestId,
  modelId}` on the segment/shot when a `pending` result comes back (instead of discarding it),
  surface the "still being made" message in the UI instead of an error toast, and a resume path
  (on reload, or a background sweep) that POSTs `mode:'poll'` with the saved `pollToken` — or calls
  `jobStatus()` directly if resuming server-side — and writes the clip into the segment when
  `status:'done'`. Do NOT touch stores/segments from the Bridge side; this section is the handoff.
- Test: `src/__tests__/studio-bridge-lost-clip.test.ts` — deadline → `JobStillRunningError` (cancel
  NEVER called), `toPendingJob()` round-trip, `jobStatus` pending/done/failed shapes, `startJob`
  shape, a REAL `signal.aborted` cancel still cancels (only the bare deadline must not).

## Review fix: shot video path still loses the job (t_2185e90a, 2026-11-07) — 3 holes closed
Axon's review of the t_3f253758 fix above found the direct `/api/studio-bridge` path was fixed, but
the SHOT path (Muybridge) goes `/api/generate-video` → `video-router.ts routeVideo()` → bridge
`route()` — a different caller, with its own gaps. All three fixed here, Bridge-side only.

- **Hole #1 — `app/api/generate-video/route.ts` now handles `JobStillRunningError`.** Its catch
  block checks `instanceof JobStillRunningError` BEFORE `guestErrorResponse`/the generic handler and
  returns HTTP 200 `{pending:true, jobId, pollToken, manifestId, modelId, message}` — same shape
  `api/studio-bridge/route.ts` returns. **Resume door (ONE, not two):** the pollToken this route
  builds is fed back into `POST /api/studio-bridge` with `mode:'poll'` — the SAME door
  `api/studio-bridge/route.ts` already serves for its own submit/poll cycle. `generate-video` never
  gained its own `mode:'poll'` leg; don't add one.
- **Shared helper, no copy:** `trimReqForPollToken`/`encodePollToken`/`decodePollToken` now live in
  `poll-token.ts` (see Files above); both routes import from there. `api/studio-bridge/route.ts`'s
  own local copies were deleted.
- **`JobStillRunningError.requestForResume?: GenerationRequest`** (routing.ts) — new optional field.
  `video-router.ts`'s Studio Bridge intercept (`routeVideo()`, the `useStudioBridge` branch) builds a
  translated `sbReq` (VideoRequest → bridge VideoGenerationRequest) before calling `route()`; on a
  `JobStillRunningError` it attaches that SAME `sbReq` to `err.requestForResume` before rethrowing,
  because the pollToken's `req` field must be what `route()` was actually called with (sbReq), not
  the top-level `VideoRequest` the api route received — a responseTransformer on resume needs the
  bridge-shaped fields (aspect/resolution/duration/fps/camera/providerOptions etc). The generate-video
  catch falls back to a minimal reconstructed request from `body` only for the rare legacy-path case
  where `requestForResume` is unset (no translation layer exists there).
- **Hole #2 — legacy fallback loop (`video-router.ts`, the `for (const [id, provider] of available)`
  loop in the non-bridge `VIDEO_PROVIDERS` path) now RETHROWS `JobStillRunningError`** instead of
  `continue`-ing to the next provider. A deadline on provider A used to silently start a SECOND PAID
  job on provider B for the same shot — fixed by checking `instanceof JobStillRunningError` first in
  that catch, before the `continue`.
- **Hole #2b — the picked-engine path** (same file, `if (req.preferredProvider)` block, `def.execute`
  call) **rethrows `JobStillRunningError` unwrapped** instead of folding it into
  `new Error('<name> failed: ...')`, which used to lose the type (and with it, the clip) because the
  api route's `instanceof` check could never see through a generic Error.
- **Hole #3 — every direct caller of `/api/studio-bridge` default mode or `runBridgeJob()` now checks
  `data.pending` and throws `new Error(data.message)` loudly** instead of falling through to
  "returned no image"/a silent no-op: `picture-actions.ts` (`postBridge()` AND the `runBridgeJob()`
  call in `changePicture`), `image-make.ts`, `use-vpb-generation.ts` (both the normal and orbit
  branches), `VisualPromptBuilder.tsx`, `ImageEditLightbox.tsx` (both the coverage loop and the
  recreate call), `remove-background.ts`, `run-modifier.ts`. Only the pending check was touched in
  each per the card's scope — no other logic in these files changed.
- Tests: `src/__tests__/lost-clip-bridge-holes.test.ts` — generate-video route returns
  pending+pollToken on `JobStillRunningError` (and the pollToken decodes with the shared helper);
  legacy loop with 2 fake providers, first throws `JobStillRunningError`, second is asserted
  NEVER called; picked-engine path rethrows the same class (message never says "failed:"); one
  picture caller (`upscalePicture`) with a `pending:true` response throws the server's message.

## BRIDGE GRID 4a/4b — grid.ts, the grid's data shape + source flip (t_c614b124, t_a7ab5c16, 2026-11-07)
- `menu-models.ts` does NOT export `ModelCapability`/`Job` as named types — `grid.ts` derives
  `MenuModel` structurally off `menu-models-builder.ts`'s `buildMenuModels` return type instead
  of importing a type that doesn't exist. Do this again for any future adapter over a file you
  can't touch — never re-declare the shape by hand (it silently drifts the moment the source changes).
- Trap: a file-text assertion like "doesn't import from X" must strip comments before matching —
  `grid.ts`'s own header PROSE names `'@/lib/studio-bridge'` to explain the fence it enforces, so
  a naive `text.includes("'@/lib/studio-bridge'")` check falsely fails on its own doc comment.
  Strip `/* */` and `//` first, then match only real `import .. from` / `require(...)` statements.
- Trap (4b, the real one): `grid.ts` needs `buildMenuModels`; `menu-models.ts` needs `GRID`.
  Importing EACH module's VALUE from the other at top level is a circular import that crashes on
  load — "Cannot access 'X' before initialization" (TDZ), because one side's top-level `const`
  calls into the other module while it is still mid-evaluation. Not fixable by reordering
  imports or lazy getters alone without real complexity; the clean fix is to split the shared
  logic (here, `buildMenuModels` + its helpers) into its OWN file with no dependency on either
  side — `menu-models-builder.ts`. `menu-models.ts` re-exports from it so no call site outside
  this pair had to change its import path.

## BRIDGE GRID 4c review fix — grid carries the same-model doors (t_784b9eab, 2026-11-07)
- Axon's review of 4c found the grid was missing the app's REAL same-model doors
  (`VIDEO_SAME_MODEL_DOORS`, `video-router.ts`): an OpenRouter-only key genuinely routes Veo
  3.1/Kling 3.0 Pro/Wan 3.0/Gemini Omni 1.2/Hailuo 3(+Max)/Grok Imagine 1.5 through OpenRouter,
  but those doors weren't cells anywhere in `GRID` — the Models tab (reading only `GRID` since
  4c) silently lost them. Fixed by `foldInSameModelDoors` in `grid.ts` (see `same-model-doors.ts`
  entry above for the full rule) — never touches `buildGrid` itself (its own tests, which call
  `buildGrid` directly, are untouched and still pass unmodified).
- Trap: a model can ALREADY be a real, separate MENU_MODELS row on the OTHER door before you
  ever reach the fold-in step — `openrouter-video.ts`'s `OPENROUTER_VIDEO_SPECS` spread puts
  Flux 3 / Hailuo 3 / Hailuo 3 Max / Grok Imagine Video 1.5 into the manifest's OWN
  `models[]`, so `buildMenuModels`'s derive-from-manifest pass gives each one a REAL cell
  already, before the door table is even consulted. Check `existing.has(provider|model)` and
  MERGE that row's cell onto the native row (don't just skip it as "already there, nothing to
  do" — that silently leaves it on the WRONG row, as a second line for the same model) whenever
  the stripped names don't already match (Flux 3 does; MiniMax H3/H3 Max and Grok Imagine 1.5
  don't — OpenRouter's fuller maker-name ModelSpec.name strips to a different row name).
- Trap: `grid-source-flip.test.ts` and `gridToMenuRows` directly asserted
  `allCells.length === MENU_MODELS.length` / `ids.length === MENU_MODELS.length` — true before
  this fix only because GRID carried no cell without a MENU_MODELS entry. A `routedOnly` cell
  breaks that blanket assumption on purpose; the fix is to filter `!cell.routedOnly` in those
  checks, never to drop the invariant — `grid-shape.test.ts` (which calls `buildGrid` directly,
  bypassing the fold-in) needed NO changes at all; only code reading the exported `GRID` or
  `gridToMenuRows` needs the filter.
- Trap: `VIDEO_ENGINE_NAMES` is NOT the display-name source for every row change — reusing it
  wholesale for every bridgeId in the door table is WRONG (`VIDEO_ENGINE_NAMES['google-omni']`
  is the OLD short "Gemini Omni Flash", but the real row's own model name "Gemini Omni 1.2
  Flash" is already correct and must NOT be overwritten). Only rename the 3 bridgeIds whose fal
  ModelSpec name really is a shorthand of the fuller maker name used elsewhere
  (`DOOR_TABLE_ROW_NAME` in `grid.ts`) — never apply a display-name map file-wide without
  checking every id it would touch.

## GRID 5a — fal's model sheet feeds a "To study" shelf, data only (t_507f2f3b, 2026-11-07)
- `catalog/fal-catalog.ts` (PURE — no fetch, no node imports, no `'@/lib/studio-bridge'` index
  import) — `CatalogEntry`, `StudyShelfRow`, `FAL_CATALOG_CATEGORIES` (the 10 category keys of
  `CATEGORY_TO_MEDIUM`, exported for the door file's per-category loop — GRID 5b review fix).
  `parseFalModelsPage(json)` turns one page of fal's
  `GET /v1/models` response into `CatalogEntry[]`, dropping categories we don't serve (llm,
  vision, speech-to-text, training, …) via a flat `CATEGORY_TO_MEDIUM` map; throws (loud) on any
  malformed page shape — NEVER returns `[]` for "fal has no models today". `shelfFromCatalog
  (entries, grid)` is the shelf builder: an entry is excluded only when its `endpointId` is
  already a cell on a `doorName === 'fal.ai'` door in the grid, comparing WITH and WITHOUT a
  leading `fal-ai/` (fal's `GridCell.doorModelId` strips that prefix — e.g. the catalog's
  `fal-ai/nano-banana-pro/edit` is the grid's `nano-banana-pro/edit`). Sorted by medium then name;
  identity = `endpointId`, never array position.
- `manifests/fal-catalog-door.ts` (GRID 5b review fix, 2026-11-07) — the ONLY file holding the
  `https://api.fal.ai/v1/models` URL (manifests/ is the lock's home for maker hosts), but NOT
  registered in `registry.ts` — it is not a generation door. `fetchFalCatalog(fetchImpl, {falKey?,
  maxPages?, sleep?})` loops `FAL_CATALOG_CATEGORIES` (10 cats the app serves — exported from the
  pure catalog file), one `&category=<c>` request per category (fal's keyless full-sheet crawl
  rate-limits after ~3 requests; the category filter is proven to work server-side and needs far
  fewer requests), paging each category's `next_cursor` while `has_more` is true, deduping the
  final list by `endpointId` across categories. `falKey` (BYOK, never `process.env`) adds
  `Authorization: Key <falKey>`; omitted → fully keyless as before. A 429 is honoured ONCE per
  request: reads `retry-after` (seconds, capped at 60), awaits the injectable `sleep`, retries; a
  SECOND 429 throws `fal model sheet: fal is rate-limiting the list (try again in <n> s)`. Any
  other non-200 → throws `fal model sheet answered <status>`; exhausting `maxPages` for one
  category while `has_more` is still true → throws (never a silently short list).
- Fixture `src/__tests__/fixtures/fal-models-sample.json` — 2 real pages (`{source, pages:[...]}`
  wrapper), 80 models, copied verbatim from `~/StoryTown/research/key-catalogs/
  fal-models-api-sample-2026-11-07.json`. Page 0's `image-to-image`/`text-to-image` list includes
  OTHER makers' models fal merely hosts (e.g. `google/nano-banana-2.1/edit`,
  `openai/gpt-image-2.6/sunburst/edit`) — good "definitely unstudied" shelf fixtures, since no fal
  manifest here ever uses those ids.
- Test: `src/__tests__/fal-catalog.test.ts`. Does NOT touch `grid.ts`/`menu-models*.ts` — reads
  the real exported `GRID` only, never rebuilds it.
- This card is data-only: no page/menu reads either file yet (that's the next card, vpbdev).

## GRID 5b review fix — category-scoped paging, BYOK, retry-after, last-good fallback (t_af6a936e, 2026-11-07)
- Axon measured (real): keyless `GET /v1/models?limit=100` with no `&category=` filter gets 3×200
  then 429 (`retry-after: 40-46`) — a full keyless crawl of fal's many-page sheet always died
  partway through. `&category=text-to-video`-style filters work server-side.
- Fix lives ENTIRELY in `catalog/fal-catalog.ts` (exports `FAL_CATALOG_CATEGORIES`) +
  `manifests/fal-catalog-door.ts` (loops categories, BYOK, retry-after) — see their entries above.
- `study-shelf.ts`'s `loadStudyShelf` gained a `falKey?` param and a `lastGood` fallback (kept even
  after the fresh `cache` goes stale); `/api/observability/models/study/route.ts` flipped GET→POST
  so the body can carry `{providerKeys: getProviderConfig()}` (same shape every key-reading route
  uses) and reads it with `keyBagFromRequest`/`resolveKeyBag` (required by the guest-pass static
  scan even though this route is owner-only) → `keyBag['FAL_KEY']` forwarded, never logged.

## GRID 5c — OpenRouter's model sheet feeds the SAME "To study" shelf (t_fd4c24b4, 2026-11-07)
- `catalog/types.ts` — the shared `CatalogEntry`/`StudyShelfRow` shape (widened `door:
  'fal' | 'openrouter'`). `fal-catalog.ts` re-exports both from here so every existing
  `from '../catalog/fal-catalog'` import keeps working — never a second copy of either type.
- `catalog/fal-catalog.ts`'s `shelfFromCatalog` is now door-generic: `studiedModelIds(grid, door)`
  picks the right grid `doorName` per catalog door (`fal` → `'fal.ai'` with the `fal-ai/` prefix
  normalisation, `openrouter` → `'OpenRouter'`, EXACT id match, no normalisation needed — an
  OpenRouter `GridCell.doorModelId` is already the bare OpenRouter model id, e.g.
  `bytedance/seedance-2.0`). A model studied on ONE door does NOT hide the same model id arriving
  from the OTHER door — each door is its own shelf row (owner rule).
- `catalog/openrouter-catalog.ts` (PURE — no fetch, no node imports) — `parseOpenRouterVideosPage`
  (medium 'video'), `parseOpenRouterImagesPage` (medium 'picture') and `parseOpenRouterModelsPage`
  (medium 'sound' — keeps ONLY rows whose `architecture.output_modalities` includes `'audio'`; this
  one check alone drops chat-only LLMs, embeddings, rerank and transcription models, no denylist).
  OpenRouter publishes no retirement/category metadata on these sheets, so every entry gets
  `status: 'active'`, `retiresAt: null`, `replacement: null`.
- `manifests/openrouter-catalog-door.ts` — the ONE file holding OpenRouter's catalog URLs
  (`/api/v1/videos/models`, `/api/v1/images/models`, `/api/v1/models`); NOT registered in
  `registry.ts` (not a generation door, like the fal catalog door). Keyless public GETs, run in
  parallel (`Promise.all`); confirmed 2026-11-07 against real responses that none of the three
  sheets paginate (`{data:[...]}` only, no `next_cursor`/`has_more`) — far simpler than fal's door.
  Same 429/`retry-after` handling as fal's door (cap 60s, one retry, then a loud rate-limit error).
- Fixtures `src/__tests__/fixtures/openrouter-catalog/{videos,images,models}-sample.json` — real
  trimmed responses (curled 2026-11-07): videos/images 8 rows each, models-sample mixes the 4 real
  audio-output models (`google/lyria-3-pro-preview`, `google/lyria-3-clip-preview`,
  `openai/gpt-audio`, `openai/gpt-audio-mini`) with 6 real chat-only rows, to prove the output-
  modality filter actually drops a chat-only LLM and keeps an audio-output one.
- `study-shelf.ts`'s `loadStudyShelf` now loads fal and OpenRouter INDEPENDENTLY (own cache +
  `lastGood` fallback per provider) — see observability/MAP.md for the full behaviour.
- `ModelsView.tsx`'s `StudyShelf` reads `STUDY_DOOR_LABEL[row.door]` ('via fal.ai' / 'via
  OpenRouter') instead of a hard-coded string.
- Tests: `openrouter-study-shelf.test.tsx` (parsers, door-isolation, door file, loadStudyShelf
  dual-failure, UI label); `observability-study-shelf.test.tsx` extended so its fal-only mocks
  also answer OpenRouter's three sheets with a trivial empty 200 (loadStudyShelf now always calls
  both doors).

## GRID 5d — Higgsfield's model sheet feeds the "To study" shelf (t_f245b11d, 2026-11-08)
Third independent catalog source alongside fal (5b) and OpenRouter (5c). Same shelf, same
`CatalogEntry`/`shelfFromCatalog` contract.
- `catalog/types.ts` — `CatalogEntry.door` widened to include `'higgsfield'`. Also added
  `modeSlugs?: string[]` (higgsfield-only, see Traps below) — unused/undefined for fal/openrouter.
- `catalog/higgsfield-catalog.ts` — PURE parser. `parseHiggsfieldPricingPage(json)` →
  `{entries, next}` from `GET https://dash.higgsfield.ai/api/v2/pricing/models/`'s
  `{count, next, previous, results:[...]}` (confirmed 2026-11-08 keyless, 200; `next` is a full
  URL or `null`). ONE `CatalogEntry` per top-level `results[]` row (not per `modes[]` variant —
  matches the ~34 named-models count the owner describes). `output_types` → medium
  (`video`→video, `image`→picture, `audio`→sound); a row with none of those is dropped (not
  thrown — expected, not a shape change). Throws loud on a missing `results[]`/`model_slug`
  (shape changed upstream).
- `manifests/higgsfield-catalog-door.ts` — the ONE fetch file. Follows `next` (cap 20 pages,
  ~34 models ≈ 4 pages today); honours one 429 `retry-after` (capped 60s like fal/OpenRouter's
  doors) then throws a rate-limit error on a second 429; non-200 throws loud naming Higgsfield +
  status. NOT registered in `registry.ts` (not a generation door).
- `fal-catalog.ts`'s `shelfFromCatalog`: `DOOR_GRID_NAME.higgsfield = 'Higgsfield'`; the
  higgsfield branch ALSO drops a row when any of its `modeSlugs` is already a studied cell id
  (see Traps — `endpointId` alone doesn't reliably match).
- `study-shelf.ts`'s `loadStudyShelf` loads Higgsfield as a THIRD independent provider (own
  cache + lastGood); its failure keeps fal/OpenRouter rows, error reads "Higgsfield's model list
  did not load: …".
- `ModelsView.tsx`'s `STUDY_DOOR_LABEL` gained `higgsfield: 'via Higgsfield'`.
- Fixture `src/__tests__/fixtures/higgsfield-catalog/pricing-page1.json` — 7 real curled rows
  (genjutsu, genjutsu-light, bytedance-seedance-2-5, marketing-studio-image,
  higgsfield/cinema-studio/4.0, higgsfield-ai/soul/standard, soul-2) + ONE clearly-labelled
  synthetic row (`output_types:['3d']`) added only to cover the unknown-output-type drop (real
  sheet has no non-video/image rows yet).
- Tests: `higgsfield-study-shelf.test.tsx` (parser incl. modeSlugs, door-isolation for all three
  mismatch shapes below, door file incl. 429 retry, loadStudyShelf 3-way independence, UI label);
  `observability-study-shelf.test.tsx` extended so its fal-only mocks also answer
  `dash.higgsfield.ai` with a trivial empty 200.

### Traps (GRID 5d)
- Higgsfield's sheet `model_slug` (our `endpointId`) does NOT reliably equal the Studio Bridge
  manifest's endpoint id: `genjutsu` (slug) vs `higgsfield/genjutsu/motion-transfer/v1.0`
  (manifest id, substring match works); `higgsfield/cinema-studio/4.0` (slug) vs the SAME string
  (manifest id, exact match); `soul-2` (slug) vs `higgsfield-ai/soul/v2/standard` (manifest id,
  **no substring overlap at all** — slug grouping and path naming diverge). Do not write a
  "already studied" check against `endpointId` alone for this door — use `modeSlugs` (the
  sheet's own `modes[].slug` values, which DO match manifest ids exactly) instead.

## GRID-HONEST — one truth function for every cell + the lock (t_3d319bb2, 2026-11-07)
Owner: "what we see on the grid is what we have in the app." ONE rule, four doors.
- `cell-truth.ts` — `cellTruth(facts, ctx)` (pure, client-safe). ctx = `{ keyBag (THIS browser's key fields), gpuReachable (ComfyUI health check answers now), today, dfrBlocked? }`. `dfrBlocked` (DFR row only): null = the gate's Fidelity door takes a job; a string = why not; absent = not asked → grayed.
  Returns `{ usable, status: proven|not-tested|not-connected|needs-key|needs-gpu|closed, proven, closesOn?, priceLabel, label, reason }`.
  Words: `KEY_HELD` "key in this browser" / `KEY_MISSING` "no key in this browser", `KEY_TOOLTIP` "Keys stay in each browser — Settings → Keys",
  "proven · add your <door> key to use", `GPU_NOT_CONNECTED`, `GPU_PRICE_LABEL` "your GPU time", `GPU_GROUP` "Your GPU (ComfyUI)". `usd` lives here only.
- `cell-facts.ts` — `cellBaseFacts(cell)` (registry + proofs, NO price: safe for menus + run gate), `hasProof`, `isGpuCell`, `gridCellsFor`, `gridCellRunTruth`.
- `cell-price.ts` — (G8) `video-matte` is a per-second VIDEO_JOB (Alpha Gen listed $0.10/s, not "$0.80 per run").
- `cell-price.ts` — `cellPrice(cell, job)` = THE Bridge price (door costEstimator at the smallest declared size → listed price → null). `cellFacts(cell, job)` = base facts + price.
- `model-maker.ts` — `makerOf`, `MAKER_ORDER`, `compareMakers` (grid.ts has no maker field yet).
- `browser-truth.ts` — `browserTruthContext()` (sync, cached GPU answer + kicks a probe), `browserTruthContextNow(today, { gpu })` (the GPU answer via `comfy-reachability` `probeComfyReachableSoon`: cached ~10 s, ONE shared probe, waited on ≤ 2 s — KR-8 owner rule "never wait on the GPU"; `gpu: false` = a non-GPU job (fal speech, line-reads-run) → no probe at all), `browserGpuAnswers(cfg)`. No window → no keys, GPU false (never a false yes). `probeComfyReachableNow` (Models page) still waits the full probe.
- `key-access.ts` `runGate(manifestId, modelId, ctx)` — refuses a pick not in GRID or that cellTruth calls unusable (real reason). Called before route() in the shot runner via `shotRunRefusal`.
- Consumers: Models page (`matrixCellTruth`), AD `listModels` (`ad-model-catalog`), menus (`capability-map` `rankModels`/`jobsFor` via `setMenuFacts` registered by `menu-models.ts`), AD `listVideoEngines` + `inheritablePick` (rankModels' truth), run gate.
- `capability-keys` `userKeySet`: 'comfyui' is held ONLY while the health check answers (not when an address is merely set).
- THE LOCK: `src/__tests__/grid-honest-lock.test.ts` (a–e) + `npm run check:grid-honest` (static: each door still asks the rule, no "Free") — run by `npm run check:bridge`.

### For Axon (needs grid.ts / proofs.ts — not edited here, bridgedev's lane)
- Add a `maker` field to GridRow; `model-maker.ts` guesses from row names until then.
- 7 ORPHAN proofs (sound + lipsync) name the manifest model id while GRID's cells carry another id, so those cells read "not tested":
  fal-elevenlabs-v4|eleven-v4, fal-elevenlabs-v3|eleven-v3, fal-elevenlabs-sfx|sound-effects-v2, fal-stable-audio-25|stable-audio-25,
  fal-elevenlabs-music|music, fal-cassette-sfx|sound-effects-generator, sync-labs|sync-lipsync-v2. Fix the ids in proofs.ts or grid.ts;
  `KNOWN_ORPHAN_PROOFS` in the lock test may only shrink (it fails when one is fixed, so delete it there).
- Seedance 2.0 on fal is now honestly "not tested yet" (no proof for fal-seedance|seedance-2.0); its price says "at the smallest size (exact size shown after the first take)" until pixel-table has its pixels.

## TOOLS-G1 — toolEngines(job, ctx): one grid-derived engine list for every tool (t_01fcdbe2, 2026-11-07)
Owner: every EXISTING Muybridge tool's engine list must come from GRID by job, never a
hand-kept list (PerfReimagineBody's `ENGINE_LABELS` being the worst offender).
- `tool-engines.ts` `engineMenu(job, ctx, opts)` / `engineMenuEntry(e)` (GRAYED-MENUS lock, 2026-11-11) — THE helper every
  engine menu reads: every GRID cell for the job, never hidden; a cell these keys can't reach is `disabled` with
  `cellTruth(...).unlock` ("add a fal.ai key", "add a Runway key", "connect your GPU"). Guard: grayed-menus-lock.test.ts.
- `tool-engines.ts` — `toolEngines(job: GridJob, ctx: TruthContext): ToolEngine[]` — every GRID
  cell whose `jobs` includes `job`, each given its real `cellTruth(cellBaseFacts(cell), ctx)`,
  sorted usable-first then proven-first (ties keep GRID order). `jobHasGridCell(job)` — true iff
  ANY cell anywhere carries that job (ctx-independent) — the "no engine yet" test. Both exported
  from `index.ts`. Pure/client-safe, same shape as `cellTruth` itself — no fetch, no routing.
- `TOOLS-GRID.md` — the full inventory (bridgedev's read of `tool-manifest.ts` + a read-only pass
  over Muybridge*.tsx): tool → job (via `CAPABILITY_TO_JOB`) → engines in GRID → engines the tool
  hand-lists today → mismatch. Jobs with real GRID cells today: audio-to-audio, audio-to-video,
  extend, first-last-frame, hdr, image-edit, image-to-video, keyframes, lipsync, reframe,
  remove-background, retake, text-to-image, text-to-music, text-to-sfx, text-to-speech,
  text-to-video, upscale-image, upscale-video, video-matte, video-to-video. `refine`/`decompress`/
  `clean-plate` genuinely carry NO cell (no manifest/capability exists) — honestly "no engine yet",
  never invented.
- Lock: `src/__tests__/tools-g1-grid.test.ts` (run by `npm run check:bridge`) — the inventory's
  "has cells" list matches GRID exactly (fails if GRID gains/loses a job the doc doesn't track),
  every documented job resolves ≥1 engine, every "no engine yet" job resolves `[]` under every
  key/GPU combo, every returned engine's `cell` is `===` a real GRID cell (never a copy), and the
  usable-first/proven-first sort holds.
- **For muybridgedev (next card, after TOOLS-B1):** several clip tools gate on
  `capabilityCategory:'video'` (a boolean "any video key works"), not a real `Job`, so
  `toolEngines()` can't rank them yet — `replace-char`, `restyle`, `performance-reimagine`
  ("Recast"), `upscale-video`, `vfx`, `replace-bg-video`. `performance-reimagine`'s
  `PerfReimagineBody.tsx` hand-keeps `ENGINE_LABELS` (`auto, higgsfield-genjutsu, luma-ray-edit,
  runway-act-two, kling-motion, ltx-control`) feeding its pill picker — swap it for
  `toolEngines('video-to-video', ctx)` once the tool gets a real job. `video-matte` ("matte") has
  NO canvas tool/card at all yet — only the `finishing-tool.ts` door exists; it needs a `ToolDef`
  before `toolEngines('video-matte', …)` has anywhere to plug in. `relight` has no Bridge
  video-relight capability at all (image-only `relight` capability → `image-edit` job, no manifest
  wires it) — stays "no engine yet" until a provider ships it.

## TOOLS-G2a — Recast's 5 engines now carry a real GRID cell + ability (t_525ebe4a, 2026-11-07)
Closed the gap TOOLS-G1 flagged: all 5 of `PerfReimagineBody.tsx`'s `ENGINE_LABELS` ids now have a
real GRID cell declaring `ModelSpec.capabilities` including `'performance-transfer'` — not just the
`video-to-video` job, which also carries plain-restyle models (Runway Aleph 2.0) that can't do a
performance transfer at all.
- `grid.ts`: `GridCell.abilities?: Capability[]` — the exact model's OWN `capabilities` (maker-docs,
  never derived/guessed), set in both `cellFor()` and the `foldInSameModelDoors` cell builder.
  Undefined when the model has no override (its jobs came from the door's wide list instead) — such
  a cell never matches an ability filter.
- `tool-engines.ts`: `toolEngines(job, ctx, opts?: { ability?: Capability })` — `opts.ability`
  additionally requires `cell.abilities?.includes(ability)`. No `opts` = identical to before.
- Manifest edits (model-level `capabilities`, maker docs only, never manifest top-level — that
  leaks the ability to UNRELATED sibling models sharing a `per-second` unit, see Traps):
  `higgsfield.ts` Genjutsu (already had the job; now carries the ability explicitly),
  `luma-ray.ts` ray-3.2 (same), `runway.ts` NEW model `act-two` (Runway's real performance-transfer
  endpoint, POST /v1/act-two — distinct from Aleph 2.0's plain video-to-video restyle),
  `kling.ts` NEW model `kling-v3` (perf-transfer-router.ts actually sends `model_name:'kling-v3'`,
  not the existing `kling-v2-6` model), `fal-ltx.ts` NEW model `ltx-2-19b`
  (fal-ai/ltx-2-19b/video-to-video — distinct from the LTX-2.5 t2v/i2v models already there). None
  of these new models change any wire code — perf-transfer-router.ts already calls the real
  endpoints directly; the manifest entries exist only so GRID carries a true cell for them.
  Act-Two/Kling-v3/LTX-2-19B prices are `// UNVERIFIED price` (no maker-published static rate),
  matching perf-transfer-router.ts's own existing hardcoded estimate — never a new invented number.
  All four new/changed entries stay the manifest's own `wireVerified:false` (none newly proven).
- Lock: `src/__tests__/tools-g1-grid.test.ts`'s new `'TOOLS-G2a —'` describe block — every
  `RECAST_ENGINE_GRID_IDS` entry (id → `manifestId|modelId`, read off perf-transfer-router.ts's own
  executors) is both a `full-body-transfer` row in `PERF_TRANSFER_PROVIDER_ROWS` AND present in
  `toolEngines('video-to-video', ctx, {ability:'performance-transfer'})`; Runway Aleph 2.0 is
  asserted absent; the filter only narrows (every filtered cell ⊆ unfiltered); MENU_MODELS ids
  outside the 5 touched manifests stay unique (nothing dropped/duplicated elsewhere).
- `src/__tests__/one-menu-list.test.ts`'s "derived rows: only jobs its manifest has" check now
  skips a model that has its OWN `m.capabilities` — that per-model override is BY DESIGN allowed to
  carry a job the manifest's wide top-level list doesn't (see Traps below).
- `src/__tests__/fixtures/menu-models-before-4b.json` regenerated (3 new rows: `fal-ltx|ltx-2-19b`,
  `kling|kling-v3`, `runway|act-two`; `luma-ray|ray-3.2`'s job list narrowed from 6 jobs down to its
  true single job `video-to-video` — it was previously over-claiming extend/reframe/first-last-frame/
  text-to-video/image-to-video it never had, because no model-level `capabilities` existed to narrow
  the wide research-sourced job list down to what this `video_edit`-only door really does).
- **Next (muybridgedev, child card):** swap `PerfReimagineBody.tsx`'s hand-kept `ENGINE_LABELS` for
  `toolEngines('video-to-video', ctx, {ability:'performance-transfer'})`.

### Traps
- **A tool's engine list filters by ABILITY, not just job — `video-to-video` alone includes models
  that can't do a performance transfer (Runway Aleph 2.0: plain restyle, no character replacement).**
  Pass `{ ability: 'performance-transfer' }` to `toolEngines()`; never assume every cell for a job
  can do the specific thing a tool's pills promise.
- **Setting `ModelSpec.capabilities` on the MANIFEST's top level (not the model) leaks the new
  ability/job to every SIBLING model that has no `capabilities` of its own and shares the same
  cost-unit medium.** `menu-models-builder.ts`'s `modelJobs()` narrows a capability-less model by
  `unit` ('per-second' → ANY video job in the manifest's now-widened list), so adding
  `'video-to-video'` to `kling.ts`'s or `fal-ltx.ts`'s top-level `capabilities` made `kling-v2-6` and
  `ltx-2-5-fast`/`ltx-2-5-pro` falsely claim `video-to-video` too. Always set the new ability on the
  ONE model entry that really has it (`model.capabilities`), never the manifest-wide list, when
  other models share the door.


## Performance transfer through the grid (VIDEO-GRID, owner 2026-11-11) — supersedes the wireOwner section below
- Every perf run: client `videoCell` (job video-to-video, ability performance-transfer) → card line → `transferPerformance
  ({cell})` → /api/route-perf-transfer (400 without `cell`) → `ai/perf-transfer-router.ts` `runPerfTransferCell` re-decides
  with the request's key bag (`truthFromKeyBag` + runGate) → `route()` with preferredProvider = the cell's door +
  providerOptions.model → ledger records the cell's model + the door's price. The wire is in the manifests (see
  manifests/MAP.md). No model carries `wireOwner: 'perf-transfer-router'` any more; `PERF_ENGINE_BY_CELL` deleted.
- `routing.ts` `resolveManifestForCapability`: a PICKED door whose MODEL states the capability is runnable even when the
  door-wide `capabilities` list lacks it (never for best available).
- `ModelSpec.ownProofOnly` (types.ts) replaces wireOwner's proof rule for models new on a proven door (runway act-two,
  fal-ltx ltx-2-19b …): only an exact MODEL_PROOFS row proves them. `ModelSpec.priceNote`: no money price published.
- New perf cells: `fal-live-portrait|fal-ai/live-portrait`, `akool|akool-premium-multi-person` (KeyName 'akool').

## TOOLS-G2a review fix (t_fc8b10e3, Axon review of t_525ebe4a, 2026-11-07) — wireOwner (HISTORY — superseded above)
Closed 2 honesty holes + 1 Axon add-on in the 3 new Recast model entries (runway|act-two,
kling|kling-v3, fal-ltx|ltx-2-19b — all sent by `src/lib/ai/perf-transfer-router.ts`, never their
manifest's own requestTransformer):
1. `ModelSpec.wireOwner?: string` (`types.ts`) — set to `'perf-transfer-router'` on act-two,
   kling-v3, ltx-2-19b, and luma-ray's ray-3.2 (same situation: its own `requestTransformer` is a
   documented stub). `menu-models-builder.ts`'s `hasExactProof` (new) requires an EXACT
   `MODEL_PROOFS` row for a wireOwner model's `proven` — never the door-wide `wireVerified`
   fallback `hasProof` still uses for every other model. `GridCell.wireOwner?: string` (`grid.ts`)
   copies it through for readers.
2. `executeManifest` (`routing.ts`) reads `req.providerOptions?.model`, looks it up in
   `manifest.models`, and throws `"<name> runs only from the Recast tool, not through this door."`
   before any fetch when that model carries `wireOwner` — a `route()`-based picker can no longer
   send e.g. act-two through Runway's Aleph-shaped `video_to_video` body.
3. Renamed to the makers' own names (no door flavor): `'LTX-2 19B Reimagine (fal.ai)'` →
   `'LTX-2 19B Video to Video'` (fal.ai/models/fal-ai/ltx-2-19b/video-to-video/llms.txt, checked
   2026-11-07), `'Kling v3 Motion Control'` → `'Kling 3.0 Motion Control'` (Kling's own docs title
   the feature "Motion Control 3.0"). Prices unchanged, still `// UNVERIFIED`.
- Axon add-on (item 4, same card): the Recast picker (sibling branch wt/tools-g2b-recast-pills)
  now writes the real GRID cell id into `preferredProvider` instead of the router's short executor
  id. `perf-transfer-router.ts`'s new exported `PERF_ENGINE_BY_CELL: Record<string,string>` maps
  each of the 5 Recast cell ids to its executor key; `routePerfTransfer`'s preferredProvider branch
  normalises `id = PERF_ENGINE_BY_CELL[req.preferredProvider] ?? req.preferredProvider` FIRST — the
  5 old short ids still resolve unchanged (fall through the lookup), an unrecognised id still throws.
- Fixture diff check: `menu-models-before-4b.json` changed ONLY the proven flag of ltx-2-19b
  (true→false) and the 2 renames (kling-v3, ltx-2-19b names) — verified via `git diff`.
- Tests: `src/__tests__/tools-g1-grid.test.ts`'s `'TOOLS-G2a review fix'` describe block.

### Traps
- **A model carrying `ModelSpec.wireOwner` must NEVER inherit the door's wireVerified proof and is
  refused by route() — add a MODEL_PROOFS row after a real run.** (Axon review fix, t_fc8b10e3.)
  Before this fix, `fal-ltx|ltx-2-19b` showed `proven: true` purely because fal-ltx's door earned
  `wireVerified:true` from the UNRELATED LTX-2.5 endpoints — the 19B model was never run. If you add
  a new model to a `wireVerified:true` door that is actually sent by another module (a *-router.ts),
  set `wireOwner` on it immediately — don't wait for someone to catch the false proof in a GRID dump.
- **A Recast/picker UI writing a GRID cell id (`manifestId|modelId`) into a router's
  `preferredProvider` needs the router to normalise it BEFORE the executor-key lookup, in ONE place
  (the router itself) — never duplicate the alias table in the picker or in `perf-transfer-pick.ts`.**
  `pickPerfTransferProvider` (perf-transfer-pick.ts, browser-safe AD price estimate) still compares
  `preferredProvider` against the SHORT executor ids only — it does NOT know about
  `PERF_ENGINE_BY_CELL`. If the AD ever needs to price a request whose `preferredProvider` is a GRID
  cell id, that lookup needs its own normalisation too; this card deliberately left it out per the
  task's "fix in the router (the ONE place)" scope — flag to Axon before extending the picker's reach
  into price estimation.


### Traps (GRID-HONEST)
- Never word a cell (key / GPU / proven / closed / price) anywhere but cellTruth — check:grid-honest + the lock test fail.
- GPU time is never "Free" or $0 (engine rows carry `pricePerSec: null` for GPU).
- A menu row not in GRID: `gridCellOfMenuRow` → undefined, and the lock fails (d).
- `cell-price.ts` is browser code (AD + Models page). Importing `shotProviderOptions` from `video-router`
  dragged routing → audio-transcode (`child_process`) into the bundle → every page 500, app blank; tsc +
  vitest stayed green. It now comes from node-free `lib/ai/video-provider-options.ts`. Lock:
  `src/__tests__/client-import-graph.test.ts` (walks static + dynamic imports from the client entries).
- AD consumer of `toolEngines` (TOOLS-G3): `assistant-director/ad-tool-engines.ts` — `listModels({job})` +
  `readToolEngines` call `toolEngines` directly (no copy). Change a picker's `toolEngines(...)` call → update
  `PICKER_TOOLS` there; `__tests__/ad-tool-engines.test.ts` greps the picker file and fails on drift.

## TOOLS-C3 — Grade tool + mixed-media job fix (t_00ff83ea, 2026-11-07)
Owner approved a Grade tool: job `'grade'` spans BOTH media on the SAME Job — fal Color
Correction (`fal-color-correction.ts`, pictures only) AND the HDR/prompt-driven video-edit
engines (`fal-ltx-hdr.ts` LTX-2.3 HDR; Runway Aleph 2.0, Luma Ray 3.2 Modify, Kling O3 Edit —
reused existing video-to-video cells, model-level `capabilities` now also carries `'grade'`).
`colorize` (black-and-white footage only) is a SEPARATE job: `fal-ltx-colorization.ts`,
`fal-topaz-colorize-video.ts`. All six engines ship `wireVerified: false` (status "not tested"
per owner card) with a dated price + source in each manifest (the sweep doc is in the owner's private notes).
main already added `'grade'` to `capability-map.ts` (card ae63b9dd) — kept its ONE entry/label,
only `'colorize'` was new here.
- **Fixed a real bug this surfaced:** `menu-models-builder.ts`'s `modelJobs()` narrowed a
  capability-less model's job list by `JOB_MEDIUM[job]` — a single fixed medium per Job. That's
  wrong for a job fed by capabilities of DIFFERENT categories (`'color-correction'` → image,
  `'hdr-look'`/`'color-grade'` → video, same Job `'grade'`): the fal Color Correction model (a
  `per-image` model) got narrowed to `[]` then fell back to the generic `'image-edit'` job
  instead of keeping `'grade'`. Fixed by `manifestJobsForMedium(p, medium)` — narrows by each
  CAPABILITY's own `CAPABILITY_CATEGORY`, never the job's single `JOB_MEDIUM` entry.
  `one-menu-list.test.ts`'s mirror-oracle test ("every live manifest model... in MENU_MODELS for
  EACH such job") was updated with the same per-capability narrowing so it doesn't duplicate the
  old (wrong) `JOB_MEDIUM`-only logic as a false oracle.
- `toolEngines('grade', ctx)` / `toolEngines('colorize', ctx)` work off `GRID` same as any job.
- `TOOLS-GRID.md` row added for `grade`/`colorize`.

### Traps
- **`JOB_MEDIUM[job]` is a single fixed medium per Job — never use it to narrow a model's job
  list when the Job can be fed by capabilities of BOTH media (`'grade'` is the first one: image
  via `'color-correction'`, video via `'hdr-look'`/`'color-grade'`).** Use
  `manifestJobsForMedium(p, medium)` (filters by each capability's OWN `CAPABILITY_CATEGORY`)
  instead — `JOB_MEDIUM` stays correct for `cantMakeReason`/`makesMedium` single-medium checks,
  it's only the PER-MODEL narrowing in `modelJobs()` that needed the finer-grained source.

## GRID-OUT — every maker's output/deliverable options (t_10e7a7f8, 2026-11-07)
Owner: "the user must SEE every output option a maker offers" — format, quality dial,
write-mode dial, priced TIERS, bit depth/HDR, real pixel sizes. Separate axis from
VideoControlsDescriptor (generation-request controls) — this is the OUTPUT FILE itself.
- `types.ts` — `OutputOptions` interface + `ModelSpec.outputOptions?` field. Every field is
  read verbatim from the maker's own schema (llms.txt/OpenAPI); `sourceUrl`+`checkedAt`
  (YYYY-MM-DD) are REQUIRED. Absent = not documented yet (never invented/guessed).
- `output-options.ts` — THE one reader. `outputOptions(cell)` / `outputOptionsFor(manifestId,
  modelId)` return exactly `model.outputOptions` or null (pure read, no invention).
  `cellsWithOutputOptions()` sweeps the whole GRID. `outputOptionsWords(o)` is the one-line
  UI/AD formatter (never prints price — a priced tier's own number lives in
  video-pricing.ts/audio-pricing.ts, dated separately).
- AD wiring: `assistant-director/ad-model-catalog.ts` `modelLine()` appends each door's
  `outputOptionsWords(outputOptionsFor(d.manifestId, d.modelId))` under its price/state/key
  line, omitted entirely when null (no noise on the ~70 doors not yet documented).
- Availability is STILL decided only by `cellTruth` — `outputOptions` never greys/hides a cell;
  a caller must still check `cellTruth(...).usable` separately.
- Populated so far (6 finishing engines, all via fal.ai llms.txt, checked 2026-11-07 unless noted):
  `fal-seedvr` (upscale-video, checked 2026-10-26 — X264/VP9/PRORES4444/GIF, quality + write-mode
  dials), `fal-topaz-video-refine` (refine — 5 Starlight tiers, H264/H265), `fal-ltx-decompression`
  (decompress — 480p/720p only, no container choice), `fal-bria-clean-plate` (clean-plate — 11
  container/codec combos incl. ProRes), `fal-bria-video-matte` + `fal-veed-video-matte` (matte —
  alpha-carrying codecs). The other ~70 manifests (video makers, image upscale/refine engines like
  esrgan/topaz-upscale/codeformer) have NOT been populated yet — their docs weren't re-checked in
  this pass; `outputOptions(cell)` honestly returns null for them, never a guess.
- Lock test: `src/__tests__/grid-output-options.test.ts` — every declared OutputOptions must (a)
  be the exact same object reference as the manifest's own `model.outputOptions` (never a copy/
  merge), (b) carry a real `https://` sourceUrl + ISO `checkedAt`, (c) have every present array
  field non-empty, (d) a model with none declared must read back null.

### Traps (GRID-OUT)
- Only 6 of 76 manifests carry `outputOptions` so far — don't assume a null return means "this
  door has no output format," it usually means "not yet transcribed from the maker's docs."
- `ad-model-catalog.ts` reads by `(manifestId, modelId)` off `CatalogDoor`, NOT by GridCell — a
  GridCell-based helper (`outputOptions(cell)`) exists too but isn't plumbed into the AD line
  (would need a menuId→cell map there); don't assume the AD and the Models-page grid read the
  exact same call path, they read the same underlying manifest field via two entry points.

Open: `MiniMax H3 Max Recast` cell has no price and no `performance-transfer` ability (not in the Recast picker).

## TOOLS-C4 — fill the finishing-tool engine variety (2026-11-08)

Root cause: `upscale-video` had only 2 engines (Topaz fal+Replicate) even though SeedVR2 and
FlashVSR were already fully-wired manifests — their `ModelSpec.capabilities` never named
`'upscale-video'`, so `modelJobs()` (menu-models-builder.ts) never put them under that job, so
`GRID` never carried a cell, so `toolEngines('upscale-video', ctx)` saw only 2. Fixed by
tagging the MODEL (never the manifest's top-level list — TOOLS-G2a rule): `fal-seedvr`'s
seedvr2 model now `capabilities: ['upscale-video','refine','decompress']` (general restoration
model, per owner card), `fal-flashvsr`'s model now `['upscale-video']`. Added NEW manifest
`fal-bria-video-upscale.ts` (Bria `bria/video/increase-resolution`, $0.14/s). Added 2 GPU door
rows to `capability-map.data.ts` (never merged with an API row, owner rule):
`ltx-pixel-upscaler-4k-v2` (x4 IC-LoRA, general) and `ltx-2.5-upscale-2x` (LTX-takes-only).
`upscale-video` is now 7 engines (5 API + 2 GPU). Full detail + the still-open `refine`/
`decompress`/`clean-plate` target shortfalls (documented, not silent): `TOOLS-GRID.md`'s own
"TOOLS-C4" section.

**A grid cell existing ≠ a cell being runnable** — `finishing-tool.ts`'s
`FINISHING_JOB_CAPABILITY` table is a SEPARATE gate `resolveFinishingCell()` checks before
`toolEngines()`'s cells matter at all; `'upscale-video'` was missing there too and had to be
added alongside the grid fix, or every one of the 7 engines would throw "name only" at run
time despite being pickable in the UI. Check BOTH tables when adding a finishing capability.

**Owner exception (2026-11-08, headdev) — rule 9a suspended for finishing tools:** normally a
manifest capability needs to be "studied" (full docs read, llms.txt saved) before it ships as
usable; for finishing tools (Upscale/Refine/Decompress/Clean-plate/Matte/Grade) the owner said
ship now — official name + endpoint id + inputs + output options + a dated price from the
maker's page is enough, status 'not tested' is fine, and `cellTruth` must NOT grey the cell for
being unproven (only for a missing key/GPU-down/closed-date). This is a standing exception for
THIS tool family only — do not read it as a general relaxation of rule 9a elsewhere.

### Traps (TOOLS-C4)
- Don't run the full `scripts/build-capability-map.mjs` regen casually — it reads EVERY file
  under `~/StoryTown/research/capability-map/*.json`, and if another ticket edited a research
  file without regenerating, your regen pulls in THEIR unrelated diff too (hit this: ~15
  dropped duplicate audio entries + a MiniMax H3 Max `promptRewrite` change, neither related to
  this card). Append new entries to `capability-map.data.ts` by hand (matching its existing
  JSON-literal shape) when you can't safely isolate a full regen's blast radius; still update
  the matching research `.json` file for whenever a real full regen happens.
- A GPU (`comfyui`) door row in `capability-map.data.ts`'s `modelId` must equal the workflow's
  own `manifest.json` `"id"` field exactly (convention, not enforced by types) — that's the id
  `video-router.ts`/`comfyui-loader.ts` dispatch on.
- `finishing-tool.ts`'s `resolveFinishingCell()` throws "name only" for ANY `GridJob` not in
  `FINISHING_JOB_CAPABILITY` (single-capability jobs) or `PER_CELL_CAPABILITY_JOBS` (today only
  `'grade'`) — adding grid cells for a NEW job is not enough, add it to one of those two tables
  too or the Tool card's run button will throw for every engine you just added.

## TOOLS-C5 — refine/decompress/clean-plate each go from 2/2/1 to 3 (2026-11-08)

Closed the 3 target shortfalls `TOOLS-C4` documented, by writing the 4 "next step" manifests
that pass's `TOOLS-GRID.md` notes had already named but not built:
- `fal-ltx-detailer.ts` — `fal-ai/ltx-2.3-22b/reference-video-to-video`, `ic_lora_type:
  'detailer'` fixed, `capabilities: ['refine']`, $0.001605/MP. `refine` → 3 (SeedVR2, Topaz
  Generative, this).
- `fal-topaz-video-denoise.ts` — `topaz/denoise/video` (Nyx/Nyx Fast/Nyx XL/Nyx HF tiers),
  `capabilities: ['decompress']`, $0.10-$0.60 per 10s block. `decompress` → 3 (SeedVR2, LTX 2.3
  Quality Decompression, this).
- `fal-bria-erase-prompt.ts` (`bria/video/erase/prompt`) + `fal-bria-erase-keypoints.ts`
  (`bria/video/erase/keypoints`) — confirmed real separate queue endpoints via fal's own
  llms.txt (TOOLS-C4 had flagged these as "may exist, not confirmed"), both
  `capabilities: ['clean-plate']`, $0.14/s each (same rate as the mask variant). `clean-plate`
  → 3 (Bria Eraser mask, prompt, keypoints).

All 4 registered in `registry.ts` `PROVIDERS`, `wireVerified: false` under the same TOOLS-C4
owner exception (usable with the owner's key, status "not tested"). No change needed to
`finishing-tool.ts`'s `FINISHING_JOB_CAPABILITY` — `refine`/`decompress`/`clean-plate` were
already single-capability jobs registered there since TOOLS-C2.

**GPU door: deliberately NOT extended.** Searched every `/workflows` manifest (including
`_archive_ltx23`) for a local recipe that fixes an EXISTING clip (denoise/restore/object-
removal) rather than generating a new one — none exists. The 2 existing GPU LTX doors
(`ltx-pixel-upscaler-4k-v2`, `ltx-2.5-upscale-2x`) are upscale-only; tagging them with
`refine`/`decompress`/`clean-plate` jobs in `capability-map.data.ts` without a matching
dispatch path would ship a grid cell with no real execution behind it — the exact lie this
tool family's lock tests exist to catch. See `TOOLS-GRID.md`'s "GPU door" note for the honest
writeup and what a real future recipe would need.

### Traps (TOOLS-C5)
- Before inventing a GPU door row, confirm `/workflows` actually has a recipe whose shape
  matches the job (existing-clip-in/existing-clip-out for a finishing job, not a generation
  recipe) — an upscale recipe is NOT automatically a refine/decompress recipe just because it
  touches detail; same wire-shape check applies to NEW API manifests for Topaz/Bria "model
  families" — each queue endpoint id (prompt vs. keypoints vs. mask) is its own manifest file,
  never 3 models bolted onto 1 manifest, when the request body shape actually differs.

### TOOLS-C5 REVIEW FIX (2026-11-08) — price by REAL source size, never a 720p default
- `fal-topaz-video-denoise.ts`'s `denoiseCostFor()` and `fal-ltx-detailer.ts`'s
  `detailerCostFor()` priced off `vid.resolution`, which finishing jobs never set — every clip
  silently quoted as 720p (1080p under-quoted 2×, 4K 6× on Topaz). Fixed by reading the real
  source height/width/fps off `providerOptions.sourceHeight`/`sourceWidth`/`sourceFps` (same
  pattern as `fal-flashvsr.ts`'s `outputDims()`); Topaz tier = real height (≤720/≤1080/above
  = 4K rates) scaled by `fps/30` (fal bills "per 10s at 30fps"); Detailer MP = w×h×frames,
  frames rounded to LTX's own 8n+1 grid when duration+fps are given (not the raw product —
  5s@24fps lands on 121, not 120, matching fal's own worked example). `detailerCostFor`'s
  `responseTransformer` prefers the RESPONSE's own `video.width/height` (the actual billed
  pixels) over the pre-flight estimate when fal returns them.
- Trap: when neither manifest declares `outputOptions` wireSizes that match the maker's real
  documented schema (`fal-ltx-detailer`'s endpoint has NO resolution/size wire field at all —
  only `video_size: ImageSize|Enum`), don't invent one to pass the "grep-able in llms.txt"
  lock test — leave `outputOptions` absent entirely (same precedent as recraft/clarity
  upscale), never fake the field to make a lock pass.
- Trap: a finishing-job cost estimate with no real source dims sent must say so in `unit`
  (e.g. "720p (assumed — source size not sent)") — never print a bare `$0.10` that looks as
  exact as a real-dims quote when it is actually a guess.

## SOUND-GRID (2026-11-11) — sound + lip-sync through the grid
- Doors: AD generateVoice/Music/Sfx/lipsync + makeSegment sound shots (`ad-sound-cell.ts`), the shot card's
  Make it (`use-segment-runner.soundShotRequest`), `performance-actions.lipSync` (shot panel + AD), the clone path
  (`ad-media.adGenerateVoice`). All ask `soundCell`; the routes (`/api/route-voice|music|sfx|lipsync`) re-decide
  with the request's key bag and run ONLY that cell (`audio-router.runSoundCell`, `lipsync-router.routeLipsync`)
  via route() + the cell's manifest; ledger = cell door + model + the send's price.
### Traps
- `cellPrice` prices sound/lip-sync cells ONLY through `soundExampleUsd` (voice per 1,000 characters = PriceUnit
  '1k chars', lip-sync per s, music/SFX per 8 s run). Never let `priceThroughBridge` answer a sound cell.
- A grid cell missing from `SOUND_WIRES` is never ready (no wire for that job): ElevenLabs Music direct, Voice
  Changer, Hedra, LivePortrait. Router-only engines (Stability, Suno, MiniMax TTS) are not grid cells → never run.
- Lip-sync manifest ids ARE the grid door ids (`lipsync-router:…`) and their models carry
  `capabilities: ['lipsync']` — without that the builder adds a bogus `video-to-video` job.
- Lip-sync bills the voice's REAL length (`performance-actions.measureAudioSeconds`); unknown length → refused.

## GPU-APP-FIXES (Stage 0 of the cloud-GPU plan, 2026-11-11) — lock `gpu-app-fixes.test.ts`
- `comfy-auth.ts`: `COMFY_KEY_HEADER` ('x-storytown-comfy') = the composite key (`encodeComfyKey(url, token)`) a GET
  route needs to reach the user's GPU (status check, proxy-media, Look training poll, Look recipes); `isComfyViewUrl`
  = the ONLY shape proxy-media fetches from a GPU (same origin, `<base>/view`).
- `manifests/comfyui.ts` (LTX-FIXES 2026-11-12): `buildRecipeInputs` sends exact `providerOptions.width/height` (your-GPU
  shots), `short_side`, and Story Bible `referenceImages` as `reference_image[_2|_3]` + `ingredientsPrompt` words; a
  recipe that declares `referenceImages` (Ingredients) carries it onto its ModelSpec, so `videoReferencePlan` offers it.
- `manifests/comfyui.ts` `pickRecipe`: picked = run — `providerOptions.comfyRecipeId`, else `providerOptions.model`
  (the engine row's model id IS the recipe id) runs (even when filed under a sibling capability) or refuses loudly.
- `cell-truth.ts`: a GPU cell with `wired:false` = `GPU_NEEDS_RECIPE` "needs the GPU recipe" (grayed, never a crash).
### Traps (GPU-APP-FIXES)
- KR-8 (Klotho 2026-11-17): a price check that awaited `probeComfyReachableNow` per line sat ~4 min on an unreachable ComfyUI. A price / run gate reads `browserTruthContextNow` (time-boxed); a non-GPU job passes `gpu: false`.
- A GPU row's `modelId` with no LIVE recipe (only `workflows/_archive_*`) must be `"wired": false` — the lock checks it.
- Never put the token in a query string you build server-side; it rides as `Authorization: Bearer`.
- app-events (2026-12-01): `routing.ts` `executeManifest` / `submitAsyncJob` / `pollAsyncJob` run through `noteBridgeCall` (lib/app-events/bridge-hook.ts) = one `app_events` row per AI call. Send through them, never `runManifest` / `finishPoll`.

## UPRES LADDER — upscalers (2026-12-08)
- New Upscale-card engines (grid job `upscale-video`), all in `manifests/fal-upres-upscalers.ts`, wireVerified false:
  `fal-flux-video-upscale|flux-video-upscale` Flux Video Upscale ($0.084/0.15/0.33 precise, $0.12/0.21/0.474 creative per s of
  OUTPUT at 1080p/2K/4K; max short 2160), `fal-ltx-25-upscale|ltx-2.5-upscale` LTX 2.5 Upscale ($0.08/0.30/1.20 per s of INPUT
  at 1080p/4K/8K; max short 4320), `fal-flashvsr-plus|flashvsr-plus` FlashVSR+ ($0.0005/MP of output, ×2/×4 at
  temporal_compression 2/1; max short 2160). Docs: fal llms.txt per model (sourceUrl), checked 2026-12-08.
- FlashVSR (`fal-flashvsr|flashvsr`) RETIRED: fal deprecated it. Unregistered, file in `off-models/fal-flashvsr.ts`;
  `RETIRED_MODELS` row → FlashVSR+. `currentEngine(e)` (retired-models.ts) maps a saved tool-card engine to its replacement +
  `retiredNote`: the Upscale card (engineSub line), `runFinishingCard` / resume and the AD's `engineToRun` all read it.
  /observability Models reads GRID, so FlashVSR is simply gone there (same as Marey).
- `ModelSpec.upscaleMaxShortEdge` on every upscale-video API model, from the maker doc: 4320 = LTX 2.5 Upscale ("to 1080p,
  4K, or 8K"), Bria Video Upscaling ("enhancing videos up to 8K resolution"); 2160 = SeedVR2 (target_resolution max 2160p),
  Topaz Precision / Creative (priced up to 4K), Flux Video Upscale ("1080p, 2K, or 4K"), FlashVSR+ ("about 4K").
- Bria now turns the card's size into `desired_increase` ('2'|'4', `briaIncreasePlan`) + `sizeNote`; it used to ignore it.
### Traps (UPRES LADDER)
- A picked size above an engine's max is REFUSED (requestTransformer / card warning) — never a smaller size sent silently.
- Factor-only engines (Flux 1.5–3, FlashVSR+ 1–4, Bria 2|4) never hit exact pixels for every shape: say it via `sizeNote`.
- LTX 2.5 Upscale bills per second of INPUT; Flux per second of OUTPUT — don't copy one price fn to the other.

## UPRES LADDER — draft to 8K for every video model (2026-12-08)
- `upres-ladder.ts` — THE ladder reader. `videoLadder(manifestId, modelId, aspect)` → draft (maker draft or smallest real
  size) · native sizes · maxNative · finish (the maker's own door, or LTX 2× on your GPU) · maxUpscale (biggest short edge any
  Upscale-card engine reaches). `upscaleMaxShortEdgeOf(cell)` (spec `upscaleMaxShortEdge` → GPU JobSpec `maxShortEdge` → 2160),
  `upscaleEngineMaxes()`, `shortEdgeSize`, `pxWords` ("W × H"), `videoLadderModels()`, `ladderWords()`, `MAKING_JOBS`.
  Readers: Muybridge size list + Finish row + runner, /observability Models (model-matrix `ladder` / `upscaleMax`).
- `ModelSpec.draft {resolution, keeps:'draft_id'|'draft_cache_url', validDays?}` + `ModelSpec.finish {door, resolutions}` (types.ts).
- Seedance 2.5 (`fal-seedance-2.5.ts`): 480p/720p/1080p/4k, `output_format` mp4|mov, `draft:true` (forces 480p) →
  `metadata.makerDraft {keeps:'draft_id', value, deployment 'us'|'main', videoInputSeconds}`.
  Finish door `fal-seedance-2.5-draft-complete.ts` (job `finish-draft`; main or `/us/` = where the draft was made).
- FLUX 3 (`fal-flux3.ts`): draft = the `/draft` endpoint (720p; no resolution/seed sent) → `draft_cache_url`. Finish door
  `fal-flux3-draft-enhance.ts` (1080p). FLUX 3 Max has NO draft endpoint (openapi checked 2026-12-08).
- New job `finish-draft` (capability-map + CAPABILITY_TO_JOB): its cells never show in Restyle / Upscale lists.
### Traps (UPRES LADDER — ladder)
- A ladder fact comes from the manifest (spec / pixel table / GPU row) — never a hand list on a page.
- A Seedance draft made on `/us/` must be completed on `/us/` (`providerOptions.deployment`); valid 14 days, same fal account.
- FLUX 3 draft cache lifetime is NOT documented: an expired cache = the errorMapper's plain words, never a guess of days.
- BOARD.md: a job a manifest does = manifest capabilities OR a model ability tag (bridge-board `does`) — reading only the
  manifest showed upscale-video "proven: none" though SeedVR2 runs it.

## UPRES LADDER — more upscalers + Kling 4K finish (owner GO 2026-12-08)
- `manifests/fal-upres-upscalers-2.ts` — six more Upscale-card engines (job `upscale-video`, wireVerified false), shared
  helpers imported from `fal-upres-upscalers.ts` (`optsOf`, `wantOf`, `sourceOf`, `tooBigRefusal`, `resultOf`…) + the fal
  Topaz door. Each: `upscaleMaxShortEdge`, `sizeNote`, ONE price fn:
  `fal-gemini-omni-upscale|gemini-omni-flash-1.2-upscale` Gemini Omni Flash 1.2 Upscale (720p/1080p/4k enum, bigger than the
  clip only, ≤15 s; $0.041 / $0.0819 / $0.1638 per s of output by source→target; max 2160) · `fal-crystal-video-upscaler|
  crystal-video-upscaler` Crystal Upscaler [Video] (scale_factor 1–200, ≤5K; $0.10/MP/s × fps step of 30; max 2880) ·
  `fal-topaz-video-generative-upscale|topaz-starlight-upscale` Topaz Starlight on the Upscale card (same endpoint as the
  Refine card's `fal-topaz-video-refine`; $0.12/$0.26 per s ≤1080p/4K, Fast 2 half, topazJobUsd; max 2160) ·
  `fal-bytedance-upscaler|bytedance-upscaler` ByteDance Upscaler (target_resolution 1080p…8k, target_fps = the clip's;
  $0.0072…$0.1148/s, ×2 >30 fps, ×4 >60, ×10 pro; max 4320) · `fal-kandinsky-video-sr|kandinsky-video-sr-2` Kandinsky Video
  SR 2.0 (factor 2|2.25|4, ≤361 frames at 24 fps; $0.0003/MP of output × frames; max 2160) · `fal-video-upscaler|
  video-upscaler` Video Upscaler (RealESRGAN, scale 1–8; $0.0008/MP of output × frames; max 2160) — RETIRED by fal 2026-12-08.
  Helpers: `factorPlan` (any min–max factor engine), `geminiUpscalePlan`, `crystalUpscalePlan`, `bytedanceUpscalePlan`,
  `kandinskyUpscalePlan`, `videoUpscalerPlan`, `*JobUsd`.
- Kling O3 4K Reference: model `kling-o3-reference-4k` on `fal-kling-o3-edit` (`fal-ai/kling-video/o3/4k/video-to-video/
  reference`, $0.42/s, video-pricing row). Model capabilities `['finish-draft']` → it is a Finish door only, never in
  Reimagine / Restyle / Grade lists. Exports `KLING_FINISH_MANIFEST`, `KLING_FINISH_MODELS {edit, reference}`,
  `klingFinishRefusal({seconds,width,height})` (3–15 s, LONG side 720–3840 px — the maker's "720-3840px"; a 1472×624 source passed live 2026-12-08; plain words).
- `proofs.ts`: SeedVR2 row (2026-10-26, t_1c7d465c) — the run that flipped it wireVerified.
- Models page job word `upscale-video` = "Upscale" (was "Sharpen video", `model-matrix-shape.ts`).
- Lock: `src/__tests__/upscalers-2.test.ts`.
### Traps (more upscalers)
- 6K / output caps the maker doesn't state (ByteDance 6K pixels, Kandinsky / Video Upscaler top size) are `ponytail:`
  comments in the file — a real run may raise them; never raise one without a run or a maker line.
- A new model on a door whose OTHER models inherit the door's capabilities (Kling O3 Edit) must declare its own
  `capabilities`, or it joins every tool that door serves.

## UPSCALE RETIRED HONEST (owner job 2026-12-08, live paid runs on a 1472 × 624 take)
- Video Upscaler (`fal-video-upscaler`) RETIRED by fal: 410 "This endpoint is deprecated and no longer available." → manifest
  `retiringAt: '2026-12-08'` + `retiringNote` (kept registered). cellTruth 'closed' → `toolEngines` skips it (same rule as
  `rankModels`), `resolveManifestForCapability` refuses a named pick before sending, Models page says "The maker retired it on
  … + the note" (`MatrixCell.closesNote`), BOARD marks it ✖.
- `provider-job-failed.ts`: `retiredByFalWords(name)`, `isFalRetiredAnswer(status, body)`, `saysRetiredByFal(text)`.
  `fal-queue.ts falQueueError`: a 410 / "endpoint is deprecated|no longer available" on submit / result = `ProviderJobFailedError`
  (final); on status it RETURNS `{status:'FAILED'}` (every manifest poll swallows thrown status errors as "ask again").
  The card (`ltx/finishing-card-run.ts retiredWords`) names the engine, clears `pending`, rings the Bell.
- `pixel-table.ts` UPSCALE ROUNDING: `upscaledPx(src, f, round)` + `factorFor(src, want, min, max, round)`; `upscaleRule.round`
  on Crystal `{floor:2}` (2546 × 1080) and Topaz Generative `{floor:4, shortFollows}` (2544 × 1078) — measured, the maker
  pages say nothing. Read by `upscale-outputs.ts` (rows), `factorPlan`, `topazUpscalePlan` (factor sent + promise).
- `proofs.ts`: Crystal + Topaz Generative rows 2026-12-08 → "proven". Lock: `upscale-retired-honest-lock.test.ts`.
- `proofs.ts` proofs-change-it (2026-12-10): ByteDance + Kandinsky upscale (12-08), Runway Aleph 2.0 Restyle (12-08), Kling O3 Edit Standard, Seedance 2.5 Replace Background, LTX-2.3 22B Reimagine, LTX 2.5 Shot Edit, LTX 2.3 Quality Day to Night, Wan 2.2 Animate Replace (12-10) → those doors `wireVerified: true`. pixels = made size; "landed" (shot fit) in result.
- TRAP (proofs-change-it): `loggedProof`'s door-wide fallback ("no proofs on this door yet") ignores proofs of `ownProofOnly`/`wireOwner` models — before, the first LTX-2.3 22B row un-proved LTX-2.5 Fast/Pro (`tools-g1-grid` caught it). A multi-manifest file's `PROVEN <date>` comment is read against the file's FIRST `id:` (models-grid-lock) — write "live paid run" there instead.
- change-it-polish-3 (2026-12-11): a manifest `sourceMinPx` (Kling O3 Edit 720 = HEIGHT) no longer refuses a Change it take — run-modifier SENDS it scaled up (same shape) and the grid cell `fitsToShot` says "Min height … SENT as a copy scaled up" (grid.ts). Shots (videoCell) still refuse. pixel-table: real sizes from the 1472×624 rerun (Day to Night 1472×640, LTX-2.3 22B 1280×736, Seedance 992×432; Wan 832×480 from 1152×704).
  2026-12-09: both manifests `wireVerified: true` (the run went through the SAME endpoint + body fields; later commits only
  changed the factor rounding) — a proof row on a manifest that is not wireVerified fails `observability-models-grid`.
### Traps (retired / rounding)
- A maker-closed door: set `retiringAt` (past date) — do NOT unregister it (the Models page must still show it) and do not add
  it to RETIRED_NO_DOOR (that hides it). Use retired-models.ts only when the maker names a replacement.
- A floor-rounding engine needs its factor rounded UP (`Math.ceil(x*1e4)/1e4`) or src × f lands 2 px short.

## FINISH vs UPSCALE — the Bridge side of the menus (2026-12-08)
- `finishing-tool.ts` `GPU_CARD_JOBS` (upscale-video, video-matte, refine): a your-GPU recipe runs as a card ENGINE through the
  same `gpuUpscaleRecipe` / `gpuUpscaleOptions` (Alpha-Gen on Matte, Refine Details on Refine; was upscale only).
- `cell-price.ts` VIDEO_JOBS + `finish-draft`: the maker finish doors (Seedance Draft Complete, FLUX 3 Draft Enhance, Kling
  O3 4K Reference) price per second on the Models page, never "per run".
### Traps (FINISH vs UPSCALE)
- A GPU engine on a card whose output is several files (Alpha-Gen's ProRes master) lands only the card's one video; the
  master + alpha read-back still come from `runGpuTool` (the AD's door).

## Guide frames (owner GO 2026-12-09, cc/guide-frames)
- `ModelSpec.guideFrames?: GuideFramesSpec` (types.ts) = `{kind:'pinned', max, excludes?}` (Ray 3.2 fal + Luma direct, ≤64,
  excludes = the maker's "can't combine" setting) | `{kind:'start-end', start, end, startStrength?, endStrength?}` (LTX-2 19B +
  Distilled; keys = its own cardSettings). `guideFramesOf(menuId)` (grid.ts) → the spec, undefined = none.
- `guide-frames.ts` (pure): `GuidePin` {id, at s, frameKey?, lookKey?, slot?} = the card's `toolParams.guidePins`;
  `guideBlock` (no new look / too many / excludes set → the reason Make it is blocked), `pinnedWire(pins, fps, frames, max)`
  (index = round(at × real fps), sorted, unique, inside the clip — throws), `startEndSettings`, `stripSettingKeys`, `guideStripWords`.
- Wire: pins travel inside `cardSettings` — pinned → `keyframes` (hosted URLs) + `keyframe_indexes`; start-end → the model's
  own `image_url` / `end_image_url`. Manifests check with `guideKeyframes` (fal-luma-modify.ts, shared with luma-ray.ts).
- CardSetting choice `size: true` = the card's Size row in the maker's words (no pixel size published: Ray fal, Wan fal).
- Traps: never infer guide frames from the job name ("keyframes") — read `guideFramesOf`. Never a frame index from a guessed fps
  (`run-modifier` `sourceFrames` reads the file). `start_image_url` / `start_frame` never ride with keyframes (Luma's rule).
- take-shape-fit-2 (2026-12-10): `PIXEL_OBSERVATIONS` rows carry `from` (the source W×H) — `observedMade(manifestId, modelId, src, setting)` is the made size for THAT source only (the Go-ahead's promise when the price door names none: run-modifier `changeMadeSize`). Never a guess for another source size.
