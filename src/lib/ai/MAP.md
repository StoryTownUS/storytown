# src/lib/ai — MAP

Provider-agnostic routers. Each `*-router.ts` owns one tool family and picks an
engine by the user's key bag. Bridge (`src/lib/studio-bridge/`) is the newer spine;
these legacy tables still dispatch the capabilities the bridge does not intercept.

## Routers
- `comfyui-client.ts runWorkflow(…, { jobId })` — honest job progress: starts the read-only GPU watch (`job-status/comfy-watch.ts`) and reports the prompt id on submit.
- `comfyui-run.ts comfyFailureReason(historyEntry)` — THE plain reason a GPU run failed (execution_error node type + exception message / type / last traceback line; execution_interrupted; never "no message"). `throwIfJobFailed` (every poller) and the GPU line's Done rows use it.
  `throwIfJobFailed` / "completed but produced no declared output" throw `ProviderJobFailedError` (GPU TEST H3): the Bridge
  reads it as the maker failing the job (422 jobFailed + the failed Usage row), never "still pending".
- `video-provider-options.ts` — NODE-FREE `shotProviderOptions()` (shot panel → providerOptions); browser
  code (studio-bridge `cell-price.ts`) imports it HERE, never from video-router (which re-exports it).
- `video-router.ts` — VIDEO-J2: a request with reference pictures AND a first/last frame is refused loudly (after the engine's own reference answer); `plan.via.capability` switches the job for a references-only door. text/image/video-to-video + extend + motion. `VIDEO_PROVIDERS`
  No size picked → the '1080p' default drops to the door's largest `videoControls.resolutions` when it lacks 1080p.
  (legacy table) and `routeVideo()`. The Studio Bridge intercept covers t2v/i2v/v2v/a2v
  (+ keyframed for `KEYFRAMED_BRIDGE_PROVIDERS`); everything else runs the legacy table.
  VIDEO REFS: `VideoRequest.referenceImages` → the intercept re-asks `videoReferencePlan` for the REAL door (after
  `resolveVideoDoor`): no → loud throw before spending; via → switches to the GRID's reference door (a named pick — picked = runs); yes → hosted with
  `prepare-frames.ts` `hostReferenceImages` onto `sbReq.referenceImages`. Refs on the legacy path → loud throw.
- `lipsync-router.ts` — voice → talking picture / dubbed video. `routeLipsync()` asks the sound decider
  (`studio-bridge/sound-cell.ts`) and runs ONLY that cell via route() (manifests/lipsync.ts) or ComfyUI. No maker fetch here.
  GRID-GAPS: `cost` may be null with `priceNote` (Hedra — no published price); the route writes it into the ledger row's model words.
- `a2v-recipe-inputs.ts` — `a2vRecipeInputs`: sound + first frame + length → the LTX-2.5 A2V recipe's `driving_audio` / `source_image` /
  `duration` (ltxSeconds). THE one reader: `lipsyncRecipeInputs` and comfyui `buildRecipeInputs` (audio-to-video shots). docs/ad/a2v-music-shot.md.
- `perf-transfer-pick.ts` — **CLIENT-SAFE** half of the perf-transfer engine table: the pure
  `PERF_TRANSFER_PROVIDER_ROWS` (id → capabilities/maxDuration/resolutions/priority/apiKeyEnvVar),
  the pure `pickPerfTransferProvider(req, keyBag)` selection rule, and the `PerfTransferCapability`
  type. **NO node imports** (no fs/path/child_process/comfyui-loader) — import this from any client-
  reachable code (e.g. `assistant-director/ad-budget.ts`).
- `perf-transfer-router.ts` — VIDEO-GRID (2026-11-11): a thin cell → route() adapter, NO maker URL. `runPerfTransferCell(req,
  bag)`: `req.cell` (the card's `manifestId|modelId`) is required; re-decides it with the request's bag (`truthFromKeyBag` →
  `videoCell`, job video-to-video, ability performance-transfer: grid truth + runGate); refuses a missing/unknown/unrunnable
  cell or a size different from the card's; runs `route()` with preferredProvider = the cell's door + providerOptions.model;
  refuses an answer from another door; downloads the result to a data: URI (maker URLs expire). Genjutsu: 1–8 refs, no size
  asked → 1080p + `resolutionNote`. Result: `provider` (words), `providerId`, `cell`, `model`, `cost` (door's price, else
  the card's; null = not published), `priceNote`. Also `getAvailablePerfTransferCapabilities` (Settings discovery, pure rows).
  The wire lives in each door's manifest (luma-ray, runway Act-Two, kling Motion Control, fal-ltx LTX-2 19B, higgsfield
  Genjutsu, fal-minimax-h3-max-recast, wan-replicate Animate Replace, fal-live-portrait, akool, fal-wan-animate-replace).
  same-model-doors-tools (2026-11-27): a vendor failure (`vendorWhy` — credits / key / access / down; never content, a
  timeout or a job that failed after it started) → the SAME model's next door (`sameModelCells`), `doorLine` on the result;
  all doors dead → a plain error, no other model. The client (`performance-actions`) keeps a same-model answer + Bells the line.
- `post-processing-router.ts` — image upscale, segmentation, music. (No relight router; ONE-DOOR 2026-12-08: video upscale is gone — the Upscale card, through the Bridge.)
- `image-router.ts`, `audio-router.ts`, `model-registry.ts` (resolveModel/migrateModel).
- `audio-router.ts` — `routeVoice/routeSfx/routeMusic` → `runSoundCell(job, cellId|old word, amount, input, bag)`:
  the sound decider's cell runs via route() (preferredProvider = the cell's manifest) or ComfyUI; a failure names
  the cell, no try-next. `bestAudioProviderFor`/`audioProvidersFor` now return the decider's cell ids. The old
  VOICE_/SFX_/MUSIC_PROVIDERS tables are only reached for ComfyUI + the ElevenLabs clone helper.
- `provider-utils.ts` — `pollUntilDone`, `urlToBase64`, Kling JWT helpers.
- `host-frame.ts` — `hostFrame`/`hostMedia`/`hostVideo` (Supabase) — public URLs, never blob:.

## Traps (security)
- host-frame.ts uploads cap at `HOST_MAX_BYTES` 200 MB (checked on the base64 length before decoding). It is NOT
  `server-only`: manifests (client-bundled via registry) import it — adding `server-only` breaks the client build.
- provider-utils `urlToBase64` fetches through `installServerUrlFetch` (routing.ts installs net-guard guardedFetch); on
  Vercel with nothing installed it refuses. image-router / perf-transfer-router fetch maker result URLs via guardedFetch.
- **Gemini key travels via `x-goog-api-key` header, never `?key=` in the URL (t_c1b4d0eb).**
  `image-router.ts`'s inline Gemini calls (the `gemini-angles`/`fal-perspective` legacy-only
  entries) build `GEMINI_URL` with NO query param and pass `'x-goog-api-key': apiKey` in `fetch`
  headers — a URL with the key glued on leaks into any logged/echoed request URL. Regression:
  `src/__tests__/gemini-key-header-not-url.test.ts`.

## BRIDGE-S3 (2026-11-06) — image-router.ts routes EVERY image capability through the Bridge
- `routeImage()` tries `route()` first for text-to-image/character-composite/character-angle/
  inpaint whenever a `keyBag` is present (previously only text-to-image did). The `nano-banana`
  and `fal-nano-banana` legacy table entries had their composite/angle/inpaint duplicate Gemini/fal
  calls DELETED — they now declare `capabilities: ['text-to-image']` only (the proven bridge
  manifests of the same ids own the rest). A Bridge failure is loud UNLESS `req.preferredProvider`
  is one of the 4 `LEGACY_ONLY_PROVIDERS` (`gemini-angles`, `fal-perspective` — no bridge manifest
  at all — or `flux-kontext`/`flux-inpaint` — manifested as `bfl-flux-2-max`, unproven), in which
  case the call falls through to that provider's legacy `execute()`.

## H3 Max engines (t_4f84858e)
- `video-router.ts`: legacy `minimax-h3-max-extend`; `lipsync-router.ts`: `minimax-h3-max-lipsync`;
  `minimax-h3-max-recast` = the perf cell `fal-minimax-h3-max-recast|minimax-h3-max-recast`. Bridge manifests (turbo/ref/relight/camera/3d)
  live in `studio-bridge/manifests/fal-minimax-h3-max-extras.ts`.

## model-registry.ts (defaults + old→new aliases)
- `IMAGE_MODELS` default = `gemini-3.1-flash-image` (GA "Nano Banana 2"); the old
  `gemini-3.1-flash-image-preview` / `gemini-3-pro-image-preview` were shut down 2026-06-25.
- `DEPRECATED_MODELS` keys are dated old ids (migrate saved projects); every TARGET must be a LIVE
  id. Dead defaults/alias targets are caught by `src/__tests__/no-dead-model-fallbacks.test.ts`.
- Model ids + shutdown dates: Google https://ai.google.dev/gemini-api/docs/deprecations,
  OpenAI https://developers.openai.com/api/docs/deprecations (deprecations page beats pricing page).

- `video-capability.ts` `capabilityOfBody(body, has)` — the /api/generate-video body → bridge capability (moved out of the route; `shotMode: 'video-to-video'` = a shot's reference mode even with no video). `video-router` sends sound on a2v AND v2v; `refImageUrls` → `providerOptions.refImageUrls` (owner GO 2026-11-14).

## Maker transparency (2026-11-14)
- `comfyui-client.ts runWorkflowRead` = runWorkflow + `madeWith` (maker-readback, read from /history after the run); refuses a bad choice before the GPU sees it.
- `ltx-length.ts ltxSeconds` = the 8n+1-frame length that covers a voice. `lipsync-router lipsyncRecipeInputs` = driving_audio / source_image / duration (recipe video-lipsync-ltx25; a video-only ask is refused). `audio-router voiceRecipeInputs` / `sfxRecipeInputs` = prompt + duration, always.
- CAPABILITY_ALIASES: text-to-speech / voice → text-to-audio; audio-to-lipsync / lip-sync / lipsync → video-lipsync (the old 'video-audio-t2a' / 'video-lipdub' had no recipe). An exact 'text-to-sfx' recipe (LTX-2.3 Foley T2A) wins for sound effects.

## Traps
- the old Upscale Video modifier (tool-manifest 'upscale-video') is gone — saved nodes migrate to the Upscale card on load (`old-upscaler-migration.ts`, lock `old-upscaler-migration.test.ts`). Its router (`routeVideoUpscale`) and the comfyui-loader aliases 'video-upscale' / 'upscale-video' went with it.
- Personal mode: `hostFrame` throws `PERSONAL_HOST_FRAME_LINE` (it uploads to our Supabase bucket) — engines that
  need a public picture link fail loudly there; prepare-frames' inline fallback still applies where it existed.
- `createComfyUIExecute` (maker-length-builds): `req.recipeId` = the exact recipe (a sound cell `comfyui|<recipe>`), `req.makerSettings`
  → `setting:<key>` inputs, and an OBJECT result gets `madeWith` read from that run's /history (a bare URL result stays bare).
  Sound + lip-sync routes take `makerSettings` (makerChoicesOf); `runSoundCell` / `routeLipsync` return `madeWith`.
- comfyui-loader `executeWorkflow`/`createComfyUIExecute`: the router's `apiKey` IS the user's machine (`url#x-storytown-token=…`)
  — parse it (`parseComfyKey`), never read only `process.env.COMFYUI_URL` (old tools ran without the user's GPU/token).
- `CAPABILITY_ALIASES` must name a LIVE recipe capability (`text-to-sfx`/`text-to-music` → `text-to-audio`); an alias to an
  archived capability = "No ComfyUI workflow found". comfyui-client `comfyKeyHeaders(forUrl?)` + `fetchResult(fetchUrl, raw)`
  = the browser side of the GPU header (proxy-media / status checks).
- **A client-reachable module must NEVER import a `*-router.ts` (t_d84aaa97).** The routers are
  node-only (`comfyui-loader` → 'child_process', `provider-utils` → 'fs'/'path'). A dynamic
  `import()` from client code (it was `ad-budget.ts`) STILL bundles the module for the browser →
  Next fails "Module not found: Can't resolve 'fs/promises'" and the whole app renders BLANK. `tsc`
  does NOT catch it. Pure selection/data a client needs must live in its OWN node-free file
  (`perf-transfer-pick.ts`) that the router imports — never the reverse. Proof guard:
  `src/__tests__/perf-transfer-pick-client-safe.test.ts` walks the import graph for node builtins.
- Keys come from the key bag only (`FAL_KEY`, `LTX_DIRECT_API_KEY`, …) — never `process.env`.
- **A performance run without its cell is refused (VIDEO-GRID).** Never re-add an engine table / try-next / direct maker
  fetch to `perf-transfer-router.ts` — a new perf engine = a manifest model with `capabilities: ['performance-transfer']`
  (+ `ownProofOnly` if its door is already wireVerified). Guard: `video-grid-guards.test.ts`.
- **Every live manifest's `clientField` MUST be in `CLIENT_KEY_TO_ENV` (t_11469acb).** `buildKeyBag`
  only reads that module-private map, and it silently skips a clientField it does not know — the
  key saved in Settings then never reaches a router. World Labs (`worldlabsKey`) was the live
  miss. Guard: `src/__tests__/provider-keys-never-silently-dropped.test.ts` walks every keyed
  manifest that is not `comingSoon`/`local` and asserts `buildKeyBag` banks its key under the
  manifest's `envVar`.
- The engine list "Make it" reads is `VIDEO_PROVIDER_CATALOG` in `src/app/api/capabilities/route.ts`
  (consumed by `segment-provider-pick.ts` `resolveVideoProvider`, matching id AND capability). It is
  HAND-WRITTEN and must agree with each provider's bridge manifest — the drift guard
  `src/__tests__/capabilities-match-manifests.test.ts` enforces equality (t_4b0747da, the FLUX 3
  keyframed-multi bug). Fix the catalog row, not the manifest.
- `routeVideo()` forwards keyframed-multi to the bridge (`BRIDGE_CAPABILITIES`) only when a
  `keyBag` is present; `KEYFRAMED_BRIDGE_PROVIDERS` gates `keyframed-start-end`.
- **An id in `KEYFRAMED_BRIDGE_PROVIDERS` is a promise the bridge manifest's
  `buildRecipeInputs`/transformer actually reads `lastFrame` (t_beecafca).** `comfyui-ltx`
  was listed but the bridge `comfyui` manifest only reads `vidReq.firstFrame` — removed.
  The LEGACY `VIDEO_PROVIDERS['comfyui']` entry has a real matching workflow
  (`workflows/first-last-frame`, capability `keyframed-start-end`, role `end_image`) but its
  `mapInputs` sent the wrong key (`end_frame`, no manifest declares it) — `submitWorkflowGraph`'s
  role→fieldName fallback then silently fed the LAST-frame node the FIRST-frame image. Fixed by
  throwing loudly when `req.endFrameImage` is set instead of mis-wiring it; the one-line real fix
  (map `endFrameImage` → role `end_image`) needs a GPU render to verify — renderdev lane.
- Never let a fallback/default name a shut-down model. `gemini-2.5-flash` and
  `gemini-2.5-flash-image` are NOT dead (no date / 2027-03-15) — don't "fix" them to a preview id.
- Send the user's EXACT resolution or throw loudly; never silently downscale.
- fal queue submit returns `{request_id, status_url, response_url}`; poll `…/status`, then
  fetch the result URL (retry 2–3× — fal can 422 right after COMPLETED). Result shape: `{video:{url}}`.
  Bridge fal manifests no longer hand-roll this: they call `falQueue()` from
  `src/lib/studio-bridge/fal-queue.ts` (jobId `"<requestId>|<endpoint>"`).
- `routePerfTransfer` forces the picked engine and errors loudly if its key is missing —
  do not add a silent fallback.
- A perf engine for a wireVerified:false provider (Higgsfield) must call the manifest through
  `executeManifest()`, not `route()` — `route()` throws MissingKeyError for unverified providers.
  Never copy the provider's HTTP code into a `*-router.ts`.
- **BRIDGE-E2 (t_6cf8e7fe): `audio-router.ts` `VOICE_PROVIDERS['fal-elevenlabs-v4']`** reaches the
  `wireVerified:false` `fal-elevenlabs-v4` Studio Bridge manifest via `executeManifest()` (same
  pattern as Higgsfield above) — NOT a second hand-rolled fal call. Priority 5 (after
  `fal-elevenlabs-tts`'s priority 4), so `route()`'s normal unverified-filter still skips it by
  default; `routeVoice()` has an explicit `preferredProvider === 'fal-elevenlabs-v4'` intercept so
  a direct pick always reaches it and a v4 failure throws a loud "Eleven v4 (via fal)"-named error,
  never a silent fall to v3. Priced via `audioCostUsd('elevenlabs-v4-fal', …)` (never 0/null).
- `comfyui-run.ts submitWorkflowGraph` uploads `type: 'audio'` inputs like pictures (/upload/image; LoadAudio reads input/) — a sound
  sent as a raw data:/https URL into LoadAudio never ran (2026-11-19, A2V music shot).
- `video-provider-options.ts`: an unset Style LoRA strength = `STYLE_LORA_DEFAULT_STRENGTH` (lib/project-lora, Lightricks' 1.0; was 0.8 before 2026-11-19).
- comfyui-client `downloadResult(raw)`: THE download of a paid result. Direct link, then /api/proxy-media, 3 rounds. Logs the host only.
  Trap (2026-12-02): bare `fal.media` has no DNS address, so the proxy door asks `v3.fal.media` (same paths). Never send a `key=` link to the proxy.
  Trap: this file also loads in plain Node (headless AD server), so no constructor parameter properties (`ad-mcp-offline-server.test.ts`).

## CHANGE-CARDS-SETTINGS (2026-12-09)
- `prepare-frames.ts` `hostCardSettingMedia(values)` — hosts every data: string in a card's settings (top level or lists) via
  `hostMedia`; a failure throws. `video-router.ts` (`VideoRequest.cardSettings`) and `perf-transfer-router.ts`
  (`PerfTransferRequest.cardSettings`) put the hosted values on `providerOptions.cardSettings` for the manifest.
- Trap: the perf router's Genjutsu "needs pictures" check must also accept the card's own `cardSettings.image_urls`.
