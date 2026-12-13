# src/lib/studio-bridge/manifests — MAP

One file per provider. Each exports a `ProviderManifest`: `requestTransformer` (build the
wire body, may set `_endpoint`), `auth.injectAuth` (key from the user's key bag only),
`asyncLifecycle.submit/poll/cancel` (fal queue providers use `fal-queue.ts`), and
`responseTransformer` (return base64 or URL — match the provider's REAL output shape).
Register every manifest in `../registry.ts` `PROVIDERS`. Import through `../index.ts`.
Every fal door lists `falEndpoints` (every endpoint id it can send) for the weekly fal check — lock
`fal-endpoints-lock.test.ts`. `fal-catalog-door.ts` also holds `fetchFalModelsByIds` / `fetchFalPublicPricing` (grid-locks 2026-12-08).

## Files (video)
- `fal-minimax-h3.ts` — MiniMax H3 (base, non-Max); t2v/i2v; 480P/768P/2K/4K.
- `fal-minimax-h3-max.ts` — MiniMax H3 Max; t2v/i2v; wire enum 480P/768P/1080P.
- `fal-minimax-h3-max-extras.ts` — every other H3 Max endpoint as its own manifest:
- `fal-marey.ts` (2026-11-29) — **MOVED OUT 2026-11-29 to `../off-models/fal-marey.ts` (OFF: fal sunsets Marey Nov 30, 2026).** Moonvalley Marey Realism V1.5 (licensed footage only), two manifests: `fal-marey`
  (t2v `moonvalley/marey/t2v` / i2v `.../i2v`, image_url = first frame; shape → exact `dimensions` string, 9:16 = i2v only;
  5s|10s; negative_prompt = fal's default unless Avoid; seed; guidance_scale 0–20) and `fal-marey-transfer`
  (performance-transfer: `motion-transfer` / `pose-transfer`, video_url + reference_image_url, $2.00 flat). wireVerified false.
  `-turbo` (t2v/i2v), `-ref` (video-conditioning), `-extend` (extend-video),
  `-relight`, `-camera` (character-angle), `-3d` (video-to-video). Shared helpers
  `falQueueLifecycle()` + `makeResponseTransformer()` + `mapFalError`.
  `-director` is DROPPED for good.
- Keyframes (KF-B, both FLUX 3 manifests): a request with **3+ images** is a *keyframes
  shot* — `capability:'keyframed-multi'` + `keyframes:[{image_url, frame_index}]` (≤10, unique
  frame_index in the 24 fps output, ≤ duration*24). Endpoints:
  `blackforestlabs/flux-3-max/keyframes-to-video` (durations 5..20 every whole second) and
  `blackforestlabs/flux-3/keyframes-to-video`. `resolveEndpoint` in each manifest picks the
  keyframes endpoint when `capability==='keyframed-multi'` or `keyframes` is non-empty.
- `lipsync.ts` (SOUND-GRID) — fal lip-sync: `lipsync-router:sync-labs` (voice → VIDEO) and
  `lipsync-router:minimax-h3-max-lipsync` (voice → PICTURE, size 480/768/1080p). Ids = the grid door ids; price
  from `audio-pricing` by cell; `duration` = the voice's real length. GRID-GAPS: + `lipsync-router:hedra` (Hedra
  Character-3, Hedra key, CURRENT `/web-app/public` API: models → slug at run time, voice uploaded as an asset, picture by
  https URL or upload, generations + status). Hedra publishes no API $ rate → no number (named + clicked only).
- `sound-direct.ts` (GRID-GAPS 2026-11-11) — sound on the maker's own key, back on the grid: `stability-audio`
  (Stable Audio 2.5, music + SFX, multipart `/v2beta/audio/stable-audio-2/text-to-audio`, `bodyEncoding:'multipart'`)
  and `minimax-tts` (speech-2.8-hd / -turbo, `api.minimax.io/v1/t2a_v2`, `output_format:'hex'` → decoded). Prices
  from `audio-pricing` by cell. `openai-tts.ts` sends **GPT-4o mini TTS** (`gpt-4o-mini-tts`, model-names-docs 2026-11-24: TTS-1 / TTS-1 HD deprecated by OpenAI, shut down 2027-01-06 — and so is gpt-4o-mini-tts; its listed replacement gpt-realtime-2.1-mini is Realtime-API only). Token-billed, no per-character rate → cell has `priceNote`, no $; an old `tts-1(-hd)` id runs the current model.
- PERFORMANCE TRANSFER (VIDEO-GRID 2026-11-11) — every Recast / Replace Character / perfTransfer run is `route()` on ONE
  cell (capability 'performance-transfer', providerOptions.model; `ai/perf-transfer-router.ts` is only the adapter). Wire:
  `luma-ray.ts` ray-3.2 video_edit (POST/poll agents.lumalabs.ai/v1/generations — moved 2026-12-09 from the legacy
  dream-machine/v1, result `output[].url`, source ≤18 s; conditioning controls>strength>auto, guide frames, HDR/EXR);
  `runway.ts` act-two → POST /v1/character_performance (model act_two, $0.05/s); `kling.ts` kling-v3 → POST
  /v1/videos/motion-control (std 720p $0.126/s, pro 1080p $0.168/s, polled on its own path); `fal-ltx.ts` ltx-2-19b (CLOSED 2026-12-10, fal 410) →
  fal-ai/ltx-2-19b/video-to-video (preprocessor pose|depth|canny, $0.0018/MP token rule; 720p/1080p only — model
  `resolutions`, `ltx19bResolution` clamps 1440p/4K → 1920×1080 on wire + price; the shot's shape: 9:16 = 720×1280 / 1080×1920); `higgsfield.ts` Genjutsu answers
  'performance-transfer' like 'video-to-video'; `wan-replicate.ts` wan-2.2-animate-replace (video, character_image,
  480/720 → $0.02/$0.05 s); `fal-minimax-h3-max-recast.ts`; NEW `fal-live-portrait.ts` (fal-ai/live-portrait, video_url +
  image_url) and NEW `akool.ts` (Character Swap V5: analyze → create → task/detail, x-api-key, hosts data: media on the
  fal key) — both `priceNote` (no money price published). New-on-a-proven-door models carry `ownProofOnly`.
  NEW `fal-wan-animate-replace.ts` (2026-11-27; fal-ai/wan/v2.2-14b/animate/replace, video_url + image_url + resolution
  480p|720p; fal bills frames ÷ 16 — `falWanReplaceUsd` at 24 fps: 480p $0.04, 720p $0.08 per 16 frames) = the 2nd door of
  Wan Replace (same-model-doors). Its async submit errors carry no category — the perf router's `vendorWhy` reads the words.
- `fal-flux-3-max.ts`, `fal-flux3.ts`, `fal-kling.ts`, `fal-kling-v3.ts`,
  `fal-kling-o3-edit.ts`, `fal-seedance.ts`, `fal-seedance-2.5.ts`, `fal-wan3.ts`,
  `fal-ltx.ts`, `fal-grok-video.ts`, `fal-happyhorse.ts`, `google-omni.ts`,
  `runway.ts` (+ image/other providers).
- `fal-seedvr.ts` (t_1c7d465c) — **SeedVR2 clip upscaler** on fal
  (`fal-ai/seedvr/upscale/video`, category `video-to-video`). Clip in → clip out; the
  bridge has no `video-upscale` Capability, so it lives under `video-to-video` and is an
  explicit-pick provider (priority 4). Wire: `video_url` + `target_resolution`
  720p/1080p/1440p/2160p + `upscale_mode` target|factor + `output_quality`. Cost
  `$0.001/MP of video data (w×h×frames)`, `$0.25/job` min. `wireVerified:true`
  (live 2026-10-26: 153 f 1080p→4K upscale on the owner key). Registered in
  `../registry.ts` + a `fal-seedvr` row in `app/api/capabilities/route.ts`.
- `fal-upres-upscalers.ts` (UPRES LADDER 2026-12-08) — three Upscale-card engines (job `upscale-video`), fal queue via the
  shared `fal-topaz-video-door.ts` helpers: `fal-flux-video-upscale` (Flux Video Upscale, factor 1.5–3, 1080p/2K/4K,
  creativity 0|1 card slider, ≤20 s), `fal-ltx-25-upscale` (LTX 2.5 Upscale, `resolution` 1080p|4k|8k, ≥480 px source,
  frame caps 2401/601/241), `fal-flashvsr-plus` (FlashVSR+, factor 1–4 to about 4K, video_output_type/quality/write_mode).
  Each: `upscaleMaxShortEdge`, `sizeNote`, ONE price fn (`fluxJobUsd` / `ltxJobUsd` / `flashvsrPlusJobUsd`), refusals in
  requestTransformer. wireVerified false.
- `fal-upres-upscalers-2.ts` (MORE UPSCALERS 2026-12-08) — six more Upscale-card engines: Gemini Omni Flash 1.2 Upscale,
  Crystal Upscaler [Video], Topaz Starlight (Upscale-card door of `topaz/upscale/video/generative`), ByteDance Upscaler (to
  8K), Kandinsky Video SR 2.0, Video Upscaler (RealESRGAN). Helpers from `fal-upres-upscalers.ts` (now exported). wireVerified false.
- `fal-kling-o3-edit.ts` + model `kling-o3-reference-4k` (2026-12-08, job finish-draft only) — Kling's 4K Finish "Reference".
- `fal-flashvsr.ts` — **RETIRED 2026-12-08, moved to `../off-models/fal-flashvsr.ts`** (fal: deprecated); a saved
  pick opens on FlashVSR+ (`retired-models.ts`). Old notes: (t_55a5aac4, 2026-11-08) **FlashVSR clip upscaler** on fal
  (`fal-ai/flashvsr/upscale/video`, category `video-to-video`, same reasoning as SeedVR2
  above — priority 5, behind SeedVR2). Wire: `video_url` + `upscale_factor` (1–4,
  clamped) + `acceleration` regular/high/full + `color_fix` + `quality` 0–100 (tile-blend)
  + `preserve_audio` + `output_format` X264/VP9/PRORES4444/GIF + `output_quality`
  low/med/high/maximum + `output_write_mode` fast/balanced/small. No fixed target-resolution
  tier — output dims = `upscale_factor` × source (assumed 1280×720 when caller sends no
  `providerOptions.sourceWidth/sourceHeight`). Cost `$0.0005/MP of OUTPUT video data` per
  fal's own worked example (1920×1080×121f → $0.125) — no published job minimum, quote
  marked 'estimate'. **`wireVerified:false` — fal's OWN endpoint page states "This endpoint
  is deprecated — no longer supported" (checked 2026-11-08); shipped anyway per card
  instruction, never dispatched via route() until Axon proves or retires it.** Registered in
  `../registry.ts` + a `fal-flashvsr` row in `app/api/capabilities/route.ts` + fixture
  `fal-ai-flashvsr-upscale-video.txt`.
- LTX ALPHA GEN (owner 2026-11-27) — `fal-ltx-alpha-gen.ts` (fal `lightricks/ltx-2.5/alpha-gen`, `video_url`, fal-queue
  door copied from Bria) + `ltx-direct-alpha-gen.ts` (LTX key: `ltx-direct.ts`'s exported `ltxAsyncLifecycle` /
  `mapLtxError` / `validateLtxKey`, POST `/v2/video-alpha-gen` `{video_uri}`; a data: clip goes through `ltxUpload` =
  `/v1/upload` → PUT with `required_headers` → `storage_uri`). One grid row "LTX Alpha Gen", two doors, job video-matte.
  Shared in the fal file: `alphaGenPrice` (per s of input by SHORT side: $0.10 ≤1080 / $0.25 ≤1440 / $1.00, ceil s) and
  `alphaGenResult` (cut-out ProRes 4444 = outputUrl, grayscale matte = `metadata.matteUrl` → finishing-tool files it as
  `<key>:matte`). No outputOptions (the maker has no format choice).
- `fal-bria-video-matte.ts` / `fal-veed-video-matte.ts` (TOOLS-C1, 2026-11-07) — **video-matte**
  job doors: clip in → clip out, background removed (new `video-matte` VideoCapability/Job —
  NOT `video-to-video`, unlike SeedVR2 above). Bria: `bria/video/background-removal`, $0.0042/s,
  defaults `background_color:'Transparent'` (own maker default is 'Black' — overridden so the
  job stays a true matte). VEED: `veed/video-background-removal`, $0.0225/30f refine-on /
  $0.015/30f refine-off; pinned to `output_codec:'vp9'` (single alpha file) — `h264` mode
  returns TWO files (rgb+alpha) and throws rather than silently dropping one. Both: async queue
  via `fal-queue.ts`, priced from `providerOptions.durationSec`/`fps` (defaults 5s/24fps — pass
  the real clip numbers for an exact quote), `wireVerified:false` until Axon's one ≤$0.40 run.
  Dispatched ONLY through `../finishing-tool.ts`'s `runFinishingTool()` — no card-only copy.
- TOPAZ-TRIO (owner GO 2026-11-23) — `fal-topaz-video-door.ts` = THE shared copy of every fal Topaz VIDEO door (auth, error
  mapper, `topazVideoQueue` submit/poll/cancel, `topazDurationSec`, `topazWantsH264` (untouched = H.264, S3-11)) — refine /
  denoise / colorize import it; plus `topazUpscalePlan` (card's real pixels → `upscale_factor`, fits inside the asked size,
  `note` when it can't make it exactly, `unknownSource` → the run refuses) and `topazJobUsd` (per-second rate, rounded UP once
  per job to $0.10 — the page's "credits rounded once per job"; fps/30, never under 30). Three new doors, each `wireVerified:false`
  but runnable when named: `fal-topaz-video-precision.ts` (Topaz Precision, job upscale-video, Tier = 21 models, own settings
  recover_detail/compression/noise/halo/grain), `fal-topaz-video-creative.ts` (Topaz Creative (Astra 2), job upscale-video,
  prompt/creativity 0.5/realism/sharp, always quoted + noted at 4K when upscaling), `fal-topaz-sdr-to-hdr.ts` (Topaz SDR to HDR
  (Hyperion 2.5), 'hdr-look' = Grade beside LTX HDR, output_format mp4|prores via Output). Page copies:
  `src/__tests__/fixtures/output-options/topaz-*.txt`. Lock: `topaz-trio-wire.test.ts`.
- `fal-bria-clean-plate.ts` / `fal-ltx-decompression.ts` / `fal-topaz-video-refine.ts`
  (TOOLS-C2, 2026-11-07) — **clean-plate**/**decompress**/**refine** job doors, same
  clip-in/clip-out shape as `video-matte` above, same `fal-queue.ts` async lifecycle, same
  `runFinishingTool()`-only dispatch (no new sender). Bria Video Eraser: `bria/video/erase/mask`,
  $0.14/s, needs a caller-supplied `providerOptions.maskVideoUrl` (mask AUTHORING is a separate
  Muybridge-side card — this door only sends one the caller already has). LTX 2.3 Quality
  Decompression: `fal-ai/ltx-2.3-quality/decompression`, $0.0024075/MP (computed from
  width×height×frames — 720p/121 frames ≈ $0.270). Topaz Upscale Video Generative (Starlight):
  `topaz/upscale/video/generative`, $1.20/10s-block up to 1080p@30fps (Fast 2 tier: $0.60;
  4K: $2.60/$1.30; 60fps doubles). All three `wireVerified:false` until Axon's ≤$0.40 proof runs.
  Dated price sources: in each manifest (the sweep doc is in the owner's private notes).

## Google video (google-omni)
- `google-omni.ts` is the ONLY Google video manifest: dispatches GA `gemini-omni-1.1-flash`.
  It uses the **Interactions API** (`POST /v1beta/interactions`, `background:true` + GET poll),
  NOT Veo's `:predictLongRunning` + operation poll — so it does NOT share Veo's transformer.
  Video comes back inline base64 in `steps[]`; cost from response token usage.
- Old `veo-3.1*-generate-preview` / `gemini-omni-flash-preview` ids (shut down 2026-10-22) are
  **alias-only** — resolvable via `../registry.ts` `PROVIDER_ALIASES` so saved projects still load,
  but never a menu entry and never dispatched. The `google-veo*` manifest files are DELETED.
- `frameToPart()` FAILS LOUD on a start/end frame it cannot load (network error or `!res.ok`):
  a frame the user attached must never be silently dropped — that renders a different video.
- `omniAsyncLifecycle.poll()` throws on 400/401/403/404 (key or interaction gone — retrying hides
  it forever); `{done:false}` is only for 429/5xx/network.

- `fal-recraft-v4.ts` — Recraft V4 [pro] text-to-image (typography/brand plates), SYNC fal.run.
  Picture settings wired from lib/picture-settings: `colors`/`background_color` arrive as hex
  text and are parsed to the maker's `{r,g,b}` here (`parseHexColor`/`parseColorsList` — loud
  error on malformed hex); blank = omitted, `enable_safety_checker` always sent.

## Higgsfield (`higgsfield.ts`, t_ac988d43) — promoted out of coming-soon
- 2026-11-09: Cinema Studio 4.0 makes 480p/720p ONLY — transformer throws on anything else (pre-spend). Price =
  Higgsfield's token list rate (`'higgsfield/cinema-studio/4.0'` tokenRule in video-pricing: $0.2057/s 480p,
  $0.4623/s 720p). Results come from `d3u0tzju9qaucj.cloudfront.net` (on the proxy-media allowlist).
  No published pixel sizes → pixel-table has none ("exact size shown after the first take").
- ONE pasted key (`clientField: higgsfieldKey` → `HIGGSFIELD_API_KEY`), sent as
  `Authorization: Key <value>` **as-is** — the value may be a plain opaque key OR
  `KEY_ID:SECRET`; both use the same header. Never log/echo it. New console:
  https://open.higgsfield.ai/api-keys (signupUrl).
- Exactly 3 models (official maker names): **Higgsfield Genjutsu** motion transfer
  (`video-to-video`, `higgsfield/genjutsu/motion-transfer/v1.0`, needs sourceVideo +
  1–8 refs), **Higgsfield Cinema Studio 4.0** (`text-to-video`/`image-to-video`,
  `higgsfield/cinema-studio/4.0`, 4–30s, 480p/720p), **Higgsfield Soul 2**
  (`text-to-image`, `higgsfield-ai/soul/v2/standard`). Base `https://api.higgsfield.ai/<endpoint>`.
- Async: submit → `{status:"queued", request_id, status_url, cancel_url}`; poll `status_url`
  until terminal. Terminal: `completed` → Soul 2 `images[].url` / video models `video.url`
  (HTTPS CDN → set `cdnUrl`); `failed`/`nsfw`/`canceled` throw loudly. Poll 401/403/404 throw;
  5xx/network stay `{done:false}`.
- Cost: Higgsfield publishes NO static rate table — cost is per-account via
  `POST /estimate/<model-path>`. `costEstimator` returns 0 with a unit naming that path;
  the response transformer reads a `usd` field if present. Never invent a rate here.
- Live-verified 2026-10-24: all three endpoint paths exist (unauth probe → 401
  "Invalid credentials", not 404). `wireVerified:false` until a live run on the user key.

## World Labs Marble (`world-labs.ts`, t_90080b0e) — promoted out of coming-soon
- id `world-labs`, capability `'3d-world'`, `wireVerified:true` (live 2026-10-31, handoff §5).
  Key `clientField: worldlabsKey` → `WORLDLABS_API_KEY`; header `WLT-Api-Key` (NOT Bearer).
- This manifest owns the WIRE RULES as pure, exported helpers — the route
  (`app/api/worldlabs-generate/route.ts`) is the LONG-RUN server leg (submit → poll ~330 s →
  resume-by-operationId/worldId, no re-bill) and IMPORTS these helpers so there is ONE copy:
  `buildWorldLabsPrompt(images, text)` (1 img → `type:'image'`; 2–4 → `type:'multi-image'` with
  `multi_image_prompt[{azimuth, content:{source:'data_base64',data_base64,extension}}]`; 0 imgs →
  `text`; throws loudly on blob: / >4), `worldLabsContent`, `parseWorldLabsWorld` (field is
  **`world_id`**, NOT `id`), `pickWorldLabsSpzUrl` (500k → full_res → 100k), `worldLabsPageUrl`
  (singular `/world/<id>`), `checkWorldLabsKey(key)` (GET /credits → `{ok, remainingCredits}` or
  loud `{ok:false, reason}`), `mapWorldLabsError`.
- Full result set the route returns: `spzUrls{500k,100k,full_res}`, `spzUrl`, `colliderUrl`
  (`mesh.collider_mesh_url`), `panoUrl` (`imagery.pano_url`), `metricScaleFactor` +
  `groundPlaneOffset` (`splats.semantics_metadata`), `caption`, `model`, `creditsBefore/After/Used`.
- Cost: metered per-world server-side; `costEstimator` reports the published point cost
  (`WORLDLABS_USD_PER_WORLD` = $1.28 ≈ 1,600 credits).

## audioMode (the sound lock)
`videoControls.audioMode` ∈ `'forced-on' | 'optional' | 'none'`, defined in `../types.ts`.
`'forced-on'` ⇒ the model ALWAYS renders a soundtrack and the wire has no sound-off field —
the UI shows "Synced sound" pinned On, Off greyed, and never dispatches sound-off.
Used by MiniMax H3 Max family (t2v/i2v, turbo, ref), Veo (all), Grok video, HappyHorse.

## Google image manifests (nano-banana / google-nano-banana-21 / google-llm)
## fal image manifests
- `fal-gpt-image.ts` (2026-12-11) — GPT-Image-2.6 Sunburst + Flare (OpenAI) via fal; SAME grid rows as `openai.ts`
  (names strip to the same row). `openai/gpt-image-2.6/{sunburst,flare}/{text-to-image,edit}`, sync fal.run. Sizes = real
  pixels sent as `{width,height}` from pixel-table `FAL_GPT_TABLE` (1K/2K/4K × 16:9 9:16 1:1 4:3 3:4 3:2 2:3 2.39:1, up to
  3840×2160; `falGptSize`); edit/inpaint → /edit (`image_urls` ≤16, `mask_url` white = change), size
  'auto' on a mask edit. Settings spec `picture-settings/fal-gpt-image.ts`. $0.053 = fal's 1024² example (token-billed), `priceAt` says so on the Models page. num_images = 1 (one picture per run).
  Reuses fal-nano-banana's `hostNamedReferences` + `mapFalError` (exported). wireVerified false.
- `fal-flux-kontext.ts` — FLUX.1 Kontext [pro] (instruct-edit); picture settings via
  `pictureApiFields('fal-flux-kontext', …)` spread into the body.
- `fal-nano-banana.ts` — Nano Banana Pro (Gemini 3 Pro Image) via fal; text-to-image
  (`fal-ai/nano-banana-pro`) + character-composite (`fal-ai/nano-banana-pro/edit`, composite
  prompt assembly). Picture settings via `pictureApiFields('fal-nano-banana', …)` spread into
  BOTH bodies; `seed` is special — blank = omitted (maker: no default, blank = random),
  filled must be a whole number or the transformer throws loudly. Shapes per model (`falShape`): Nano Banana 2 =
  `NB2_SHAPES` (all 14 from fal's schema, text-to-image AND /edit; also the Make-an-image shape list); Pro = 5. A shape
  the model lacks THROWS ("Nothing was sent") — callers send `engineShape`'s closest shape (Step 4d).

## Google image manifests (nano-banana / google-llm)
- `nano-banana.ts` dispatches GA ids only: default `gemini-3.1-flash-image` (Nano Banana 2),
  opt-in `gemini-3-pro-image` (Nano Banana Pro), plus `gemini-2.5-flash-image` as `freeTierFallback`
  (still served; shutdown 2027-03-15). The `-preview` ids it used were shut down 2026-06-25 —
  never dispatch them. Still on `generateContent` + `generationConfig.imageConfig` (legacy but
  fully supported) — do NOT retarget it in the NB2.1 card.
- `google-nano-banana-21.ts` (t_a2242a6f) — Nano Banana 2.1 (`gemini-nano-banana-2.1`) on the
  **Interactions API** (its own manifest; NB2.1 is documented only on Interactions). SYNC POST
  `/v1beta/interactions`, body `{model, input, response_format:{type:'image',aspect_ratio,image_size}}`;
  image comes back inline base64 in `steps[].content[]`. Sizes 1K(default)/2K/4K — **NO 0.5K**;
  9 aspect ratios; ≤14 refs. Standard paid $0.0336/$0.0504/$0.113 (no free tier). priority 2
  (default model unchanged), wireVerified:false.
- `google-interactions.ts` — the ONE shared Interactions wire module (base URL + `Api-Revision`
  header + `interactionsHeaders()` + `frameToContentPart()` + `buildInteractionsInput()` +
  `extractStepMedia()` + `validateGoogleAiKey()` + `mapInteractionsError()`). Import from here in
  BOTH Google manifests; never re-copy these helpers into a manifest.
- `google-llm.ts` `freeTierFallback: 'gemini-2.5-flash'` is NOT dead (no shutdown date) — keep it.
- `nano-banana.ts` picture settings (t_87b4b2fa): `generationConfig.thinkingConfig.thinkingLevel`
  (MINIMAL/HIGH) for `gemini-3.1-flash-image` ONLY; `tools:[{googleSearch:{searchTypes}}]` for
  both Gemini 3.x models; NOTHING for the Gemini 2.5 fallback. Shapes per
  https://ai.google.dev/api/generate-content.
- `openrouter-image.ts` picture settings: deliberately NONE (t_87b4b2fa) — OpenRouter's
  endpoints for both Gemini image models allow ONLY `cachedContent` passthrough
  (live `…/endpoints` check 2026-10-22). Re-wire if the allowlist widens.
  Price (H-RUN-77, 2026-11-11): token-billed — `image_output` $0.00006/token (openrouter.ai/api/v1/models) × Google's
  output tokens per tier (1K 1120 · 2K 1680 · 4K 2520) = $0.0672 / $0.1008 / $0.1512, from the SENT `resolution`.
  Pixels: pixel-table `openrouter-image` = Google's 3.1 Flash Image table (2K 16:9 measured 2752×1536).

- `google-llm.ts answerCapFor(model, maxTokens)` (L-1, 2026-11-23): Google counts thinking INSIDE maxOutputTokens (ai.google.dev/gemini-api/docs/thinking). Gemini 3+ → no cap (no documented thinking size; default = the model's 65,536); 2.5 → answer + the max thinkingBudget (Pro 32768, Flash/Lite 24576); other → as asked. No thinkingConfig is sent (the maker's default level stays). `openai-llm.ts`: a model with `supportsTemperature: false` (always reasons) gets `max_completion_tokens` = answer + `OPENAI_REASONING_ROOM` 25,000 (OpenAI reasoning guide). fal-llm / openrouter-llm send `max_tokens` as asked: OpenRouter documents reasoning inside max_tokens too — a Gemini / GPT reasoner through them has the same trap (not changed: the routed model varies). anthropic-llm sends no `thinking` → no trap.

## BRIDGE-E1 additions (t_af9cdb30, 2026-11-06) — missing engines the AD's model list recommended
- `fal-codeformer.ts` — CodeFormer face repair (`fal-ai/codeformer`), SYNC `fal.run`.
  'image-edit' capability (same surface as fal-skin's Face Enhancement), priority 2 behind
  it. $0.0021/MP. `fidelity` dial (0-1, default 0.5) always sent explicitly.
- `fal-elevenlabs-v4.ts` — ElevenLabs Eleven V4 TTS routed through fal (`fal-ai/elevenlabs/
  tts/eleven-v4`), ASYNC queue (raw fetch, mirrors fal-iclight's convention — NOT
  `fal-queue.ts`, matching that precedent). 'text-to-speech', priority 2 behind the direct
  `elevenlabs.ts` manifest (for users with a fal key but no ElevenLabs key). $0.08/1k chars.
- `fal-happyhorse.ts` — Alibaba Happy Horse 1.1 text-to-video, native multilingual
  lip-sync audio. 2026-11-07 door fault fix (t_9c98794d): was calling the v1.0 endpoint
  (`alibaba/happy-horse/text-to-video`) while labeled 1.1; now calls the REAL v1.1
  endpoint `alibaba/happy-horse/v1.1/text-to-video`. Price from v1.1's own llms.txt:
  $0.14/s @720p, $0.18/s @1080p (cheaper than v1.0's $0.28/s @1080p — don't "round up"
  by reusing the old number). Door id `fal-happyhorse` / model id `happy-horse-1.1`
  unchanged so saved picks still resolve.
- `fal-veo31.ts` — Google Veo 3.1 via fal, native audio, up to 4K. ONE manifest, THREE fal
  endpoints (`fal-ai/veo3.1`, `.../image-to-video`, `.../first-last-frame-to-video`) routed
  by `req.capability` in `requestTransformer` — but `asyncLifecycle.submit/poll` get NO
  capability param (dispatcher signature is `(reqBody, key)` only), so `endpointForBody()`
  re-derives the endpoint from the ALREADY-BUILT body's own fields (`image_url` vs
  `first_frame_url`+`last_frame_url` vs neither). Rate card: 720p/1080p $0.20/s (no audio)
  / $0.40/s (audio); 4K $0.40/$0.60. Priority 2 (same model also on OpenRouter).
  NO retiringAt (2026-11-24): fal's announced 2026-11-17 retirement never showed on its pages (still sold, no banner) —
  the passed date had closed the door in the app; removed. Re-read fal's page before setting a new one.
  RETIRING 2026-11-17 (fal's own announcement, t_9c98794d) — `retiringAt`/`retiringNote`
  on the manifest surface this; NO replacement fal endpoint exists yet. There is still
  NO "Google key" door for Veo 3.1 GA: the Gemini API preview was shut down 2026-10-22,
  and the GA replacement is Vertex AI / Gemini Enterprise Agent Platform
  (`veo-3.1-generate-001`), which needs a GCP service account + OAuth2, not a BYOK
  API key — out of scope for a manifest edit, flagged to Axon as separate work.
- `fal-luma-modify.ts` — Video-to-video restyle/reimagine, door id `fal-luma-modify`.
  2026-11-07 door fault fix (t_9c98794d): the old endpoints (`fal-ai/luma-dream-machine/
  ray-2/modify`, `.../ray-2-flash/modify`, "Luma Ray 2 Modify") were past fal's own
  retirement (2026-11-05). Rewritten to call `luma/agent/ray/v3.2/video-to-video`
  (maker official name "Luma Ray 3.2"), new model id `ray-3.2-video-to-video`,
  `wireVerified:false` (new id — any new id starts unverified; needs one real Axon
  run before it flips true). Pricing is per-clip (resolution × duration × HDR
  multiplier), from the endpoint's own llms.txt: 5s/10s × 540p/720p/1080p base
  $0.72–$4.32, HDR ×2, HDR+EXR ×3 (720p/1080p only, no HDR at 540p — rejects loudly
  rather than silently dropping the flag). Door id kept so the Video-to-video tool's
  wiring needs no caller-side change.
- Price fix: `ad-price-tool.ts` NAME_ROUTES gained a `flux 1 fill`/`flux fill`/`expand` →
  `fal-flux-fill` row — the AD's price lookup had NO entry for FLUX.1 Fill (the app's actual
  Expand engine), so every Expand price question answered "unknown".
- `fal-bria-expand.ts` — Bria Expand Image (`fal-ai/bria/expand`), SYNC `fal.run`. 'outpaint'
  capability, priority 3 (behind FLUX.1 Fill's mask-default). NO MASK — wants `canvas_size`
  (frame's own width/height) + `original_image_size` (the SOURCE's native w/h) +
  `original_image_location` ([frame.x, frame.y]). Marked via the model's
  `supportedFeatures: ['frame-geometry']` (see `EditorProviderOption.expandsByFrame` in
  `components/image-editor-providers.ts`), picked up by `picture-actions.ts`'s `expandPicture`
  as a THIRD dispatch branch alongside mask-outpaint and the Google fallback — never a
  provider-id check. $0.04/generation. `wireVerified: false` — schema-confirmed but not yet
  live-tested by a real fal generation.
- Sora 2 checked against OpenRouter (`openrouter-video.ts` already supports an arbitrary
  `providerOptions.model` string, so no code change would be needed to USE it) — but
  OpenRouter's own `openai/sora-2-pro` page states a maker-announced discontinuation with a
  **removal date of 2026-09-24, already past** as of this check (2026-11-06). Do NOT add it
  as a pickable model entry; it is being pulled, not newly available.

## Skin engines (`fal-skin.ts`)
Three fal.run engines sharing `validateFalKey`/`mapFalError`/`FAL_AUTH`/`falImageUrl`:
fal-face-enhance (retouch, 'image-edit'), fal-recraft-upscale ('upscale'),
fal-clarity-upscale (finisher, 'upscale'). Each reads its OWN picture-settings spec via
`pictureApiFields(<id>, opts)` — fal-face-enhance from `fal-face-enhance.ts`, the finisher
from `fal-clarity-upscale.ts` (the two endpoints' schemas differ; never mix their defaults).

## BRIDGE-S3 additions (2026-11-06)
- `bfl-flux-2-max.ts` — Black Forest Labs FLUX.2 Max direct (`api.bfl.ai/v1/flux-2-max`).
  'character-composite' + 'inpaint', `auth.envVar:'BFL_API_KEY'` with the `x-key` header
  (NOT `Authorization`). Async submit→poll are OWN fetches (no fal queue — this is BFL's own
  polling_url contract: submit returns `{id, polling_url}`, poll that URL until `status:'Ready'`
  → `result.sample` is the image URL). `prepareRequest` does the async sharp image-compression
  the legacy `image-router.ts` `flux-kontext`/`flux-inpaint` code did (requestTransformer is
  sync-only by contract, sharp is not). `wireVerified:false` — Axon proves it with one real run
  and flips it; until then `image-router.ts`'s legacy `flux-kontext`/`flux-inpaint` entries stay
  as the fallback for an explicit `preferredProvider` naming either of them.

- previs-4-card (2026-11-30): `kling.ts` kling-v3 (Motion Control) capabilities + 'motion-control' (its own supportedFeatures already said it; adds no shot job — CAPABILITY_TO_JOB null). `video-conditioning` / `motion-control` = "reads a movement video" for the Muybridge Movement row (vpb/previs-card movementReader).

## Traps
- A second door for the SAME model does NOT inherit the first door's sizes when its wire differs: fal GPT Image takes any
  legal {width,height}, so copying OpenAI's 1536×1024 for 16:9 sent 3:2 (Axon 2026-12-11). Sizes come from the wire.
- A door's `capabilities` must be jobs one of ITS models does: `wan-replicate` claimed 'text-to-image' with only video
  models, which put Wan2.1 + Wan 2.2 Animate Replace in the picture editor's Generate list (removed 2026-12-11).
- LTX-LATEST (2026-12-10): fal no longer serves `fal-ai/ltx-2-19b/*` (410). `fal-ltx.ts` keeps the 19B models CLOSED
  (`ModelSpec.retiringAt` + `replacedBy`) and adds `ltx-2-3-22b-v2v` (fal-ai/ltx-2.3-22b/video-to-video, same `ltx19bSend`
  wire minus preprocessor / first-last frame; a no-model performance transfer runs it) and `ltx-2-5-shot-edit`
  (lightricks/ltx-2.5/shot-edit, keyframes [{image_url, time}] from the card's pinned strip, ≤10, required).
  `fal-ltx-quality-effects.ts` = LTX 2.3 Quality day-to-night / clean-plate / water-simulation / render-to-real (copied from
  fal-ltx-colorization.ts; `ltxQualitySend` = size/frames/price). `fal-ltx-25-hdr.ts` = LTX 2.5 SDR to HDR ('hdr-look').
  fal titles every 2.3 Quality page "Ltx 2.3 Quality" — the app name adds fal's endpoint word. Lock `ltx-latest-lock`.
- CHANGE-CARDS-SETTINGS: a card run (`providerOptions.cardSettings` present) OWNS the fields it lists — delete the door's own
  craft value first (LTX video_strength, Luma controls/strength, Act-Two bodyControl/ratio, Seedance generate_audio) then
  `applyCardSettings`; untouched rows send nothing (the maker default runs). A new row needs the maker's schema/doc line in
  `fixtures/maker-fields` or the lock fails. Kling 3.0 Motion Control has NO rows: the manifest sends the legacy shape whose
  doc page is JS-only (no doc = no row). MiniMax Relight wire sizes: 480P / 768P / 1080P / 2K (StoryTown 720p → 768P).
- A maker that fetches the clip by https (Runway `videoUri` / Act-Two `reference.uri`, fal `video_url`) hosts a data: clip in its submit with `host-frame` `hostMedia` (signed link) — a host failure says "Couldn't send the clip to <maker>… Nothing was spent." and the maker is never called. Lock `change-cards-send-clip.test.ts`.
- Every upscale-video model declares `upscaleRule` (field + factors / min–max / enum values, from the maker's llms.txt) —
  a new upscaler without it shows only unconfirmed rows. Gemini: target's 16:9 frame must beat the clip on BOTH sides.
- comfyui.ts `buildRecipeInputs` (ONE-DOOR 2026-12-08): a video request's `sourceVideo` → the recipe's `source_video` role, and `providerOptions.recipeInputs` (the Upscale card's gpuToolInputs) win over the generic inputs. The old Upscale Video modifier (tool-manifest 'upscale-video') is gone — saved nodes migrate to the Upscale card on load. Topaz on Replicate was NOT added as a door (no Replicate clip hosting; registry owned elsewhere) — Topaz runs on fal (Precision / Creative).
- Marey motion-transfer: fal's schema DEFAULTS `first_frame_image_url` to a sample picture on fal's S3 — always send it (null when none), or the clip starts on fal's example.
- An async manifest's submit error never reaches its `errorMapper` (route() sees only the words): a door that must say
  "out of credits" / "bad key" for the same-model switch needs words `vendorWhy` (perf-transfer-router) reads.
- comfyui.ts `guardComfyUrl` (submit / poll / validate): on a Vercel server the user's ComfyUI address goes through
  the `assertFetchableUrl` server hook (installed by comfyui-server-wiring.ts) — missing hook on Vercel = refuse.
  The env check is `comfy-auth.ts onVercelServer()`: manifests never read process.env (new-provider-door-lock).
- A door that serves several models is named for the DOOR (`fal-nano-banana` = 'Nano Banana (fal)', `nano-banana` = 'Nano Banana (Google)'), never one model's name; a model word in a message reads the models[] entry. No pick → `../default-picture-model.ts` (model-names-1 2026-11-26: Google sent NB2 while fal + the menu said Pro).
- (retired-models-swap 2026-11-24) A maker-deprecated model: remove its ModelSpec, send the replacement for the old id (`currentModelId` from `../retired-models.ts`), add the RETIRED_MODELS row + menu alias. Done: openai gpt-image-2 → 2.6 Sunburst (default), google-llm/fal-llm gemini-3.5-flash → 3.6 Flash (price `@/lib/llm/gemini-36-flash-price`, dated Jan 1 2027), elevenlabs turbo v2.5 → flash v2.5, SFX v2 → v3 (direct sends `model_id` — v2 is the API default; fal `/sound-effects/v3`, 0.5–30 s).
- **Model names (model-names-docs, 2026-11-24)**: `ModelSpec.name` = the MAKER's documented name with `sourceUrl` + `checkedAt` (table: `docs/model-names.md`, lock `model-names-docs-lock.test.ts`). Rename = manifest + table row + any `capability-map.data.ts` research row with the same name (research rows whose modelId differs from the manifest's match BY NAME) + the hand name lists (`VIDEO_QUALITY_RANK` ad-muybridge-tools, `VIDEO_ENGINE_NAMES` same-model-doors, `DOOR_TABLE_ROW_NAME` grid). A trailing `(…)` is stripped on cards/sheets — never put the only distinguishing word there ("Nano Banana Pro (edit)" rendered identical to Nano Banana Pro).
- (F-11b, 2026-11-24) A shape list that lives only inside a requestTransformer is invisible to the video decider (`doorAspects` reads `aspectRatios` / `videoControls.aspectRatios` / model `supportedAspectRatios`) → a 2.39:1 ask passed the pay card and threw after Go. ltx-direct: `LTX_SHAPES` is the one table, the transformer sizes from it and `aspectRatios: Object.keys(LTX_SHAPES)` declares it.
- A Topaz video door's price is NOT ceil(seconds/10) × the 10 s line — the page's 10 s amounts are rounded examples;
  use the per-second rate (the 1-minute line ÷ 60) and `topazJobUsd` (rounded once per job).
- fal-nano-banana: never map an unknown shape to 16:9 (the old ASPECT_MAP did; QTD Test 4 made 16:9 for a 2.39:1 film).
- comfyui `buildRecipeInputs`: shot fps / negative prompt also go as `setting:fps` / `setting:negativePrompt` (a recipe's
  maker settings run last); Motion Track's `motionTracks` → role `motion_tracks`, its strength → `setting:guideStrength`
  only for a recipe that declares `motion_tracks`. Two-stage recipes get the FINAL W×H (the graph halves; gpuWireSize = identity).
- Trap (OR-4): `openrouter-llm` brains carry `toolCalling: false` when OpenRouter's `/api/v1/models` has no "tools" for them or a paid run caught them never calling a tool (DeepSeek V3.1). A new brain model needs a row in `__tests__/fixtures/openrouter-catalog/brain-tools-2026-11-13.json` (lock `ad-brain-tools-lock`).
- Trap (inkling-brain, 2026-11-24): `thinkingmachines/inkling-2-mini` reasons by default (OpenRouter `reasoning.default_enabled: true`, effort "high") and OpenRouter counts reasoning inside `max_tokens`. A small `maxTokens` call can come back with empty text. `inkling-2-small` is the same but thinking is MANDATORY (`reasoning.mandatory: true`, no effort "none"). The AD (`chat/open-thought`) sends `maxTokens: 16_000` — room for thinking, same as GPT-5.6/Gemini Pro; a cut-off/empty reply is already loud there. No `reasoning` param is sent.
- Trap (OR-8): `openrouter-video` sends `generate_audio = providerOptions.generateAudio !== false` for sound models — the shot's Synced sound defaults On (`generateAudio` undefined). `=== true` sent silence on every default shot.
- SHIP-FAL-D (2026-11-13): fal-ltx-hdr's answer is `{ preview_video, exr_frames_url }`, NOT `{ video }` — the preview is
  `outputUrl`, the zip rides in `metadata.exrZipUrl`. fal-ltx-a2v: the wire sends the ASKED size (ENGINE FIXES lock) but fal
  makes each side rounded UP to 64 (measured 1280×720 → 1280×768) — `ltxA2vMade`; `ltxA2vBill` (frames = sound s × fps + 1,
  MP rounded up) is the ONE formula for costEstimator AND responseTransformer (it once billed a made-up 49 frames).
- SHIP-FAL-A (2026-11-13): fal-veo31 declares `videoControls.durationsSec [4,6,8]` (fal 422 on "5s") so the length lock snaps it; fal-kling-o3-edit `sourceMinPx: 720`; the Topaz video makers (denoise, refine, colorize) default to `H264_output: true` — fal's H.265 default doesn't play in Chromium; H.265 only when picked by name.
- A size the maker's API can't take is never a choice (owner 2026-11-13, guard engine-fixes-lock.test.ts): fal LTX 2.5
  Fast/Pro audio-to-video and fal Kling 2.6/3.0 have NO size field (aspect_ratio only) → `resolutions: ['1080p']`, one
  size. LTX 2.3 Quality a2v DOES take `resolution` {width,height} → `ltxA2vSize` sends the asked size (was fal's 'auto').
  LTX-2 19B's `video_size` is sent in the shot's shape (it used to be always landscape). OpenRouter Seedance 2.0 Fast
  = 480p/720p only (model `resolutions`; a 1080p ask is refused in the transformer). Read the maker's openapi first.
- comfyui.ts `pickRecipe` must never fall back to `candidates[0]` when a recipe was PICKED — that ran the first-ranked
  recipe instead of the engine row's (GPU-APP-FIXES). Unknown picked id → loud refusal naming the installed ones.
- OpenAI answers an EMPTY account with HTTP 429 too ("insufficient_quota" / "You have no credits remaining"):
  `openai-llm.ts` errorMapper tags it `insufficient_credits`, not retryable — never "busy" (H-RUN-100). The SAME check is copied into `openai-tts.ts` +
  `openai.ts` (images) errorMappers BEFORE their plain-429 branch (voice-errors-honest) — a new OpenAI manifest copies it too.
- A form-only maker (Stability audio) sets `bodyEncoding: 'multipart'` and NO Content-Type header — the sync path
  (routing.ts `multipartOf`) builds the FormData; JSON-posting it fails. MiniMax `data.audio` is HEX by default, not
  base64 (the old router decoded it wrong). Hedra's `/v1/...` paths are gone — only `/web-app/public/...` exists.
- An LLM manifest returns ALL answer text joined — never `parts[0]` (Gemini splits one answer over parts) or the first
  Anthropic text block; never a reasoning item / `thought: true` part (that is private thinking). Parts[0] only lost the
  AD's trailing ad-action block (2026-11-10). The 768P floor stored as '720p' (fal-minimax-h3, -h3-max, -h3-max-recast,
  openrouter hailuo-3-max) must be in `MAKER_RES_NAMES` (lib/shot-choices) so the menu and the AD say 768p.
- A new maker = check its RESULT host is on `src/app/api/proxy-media/route.ts` ALLOWED_HOSTS (exact host; own domain
  only when its docs say hosts change). A missing host lost a paid Higgsfield take (HTTP 400) on 2026-11-09.
- Clarity's maker key is `upscale_factor` (range 1–4, def 2). The old wire key `scale` is
  NOT in the maker schema — fal silently ignored it and every run ran at 2×. Keep `scale`
  only as a legacy alias for old saved options (run-modifier.ts still computes it).
- Never dispatch a preview id that Google/OpenAI has retired; check the deprecations page
  (Google https://ai.google.dev/gemini-api/docs/deprecations, OpenAI
  https://developers.openai.com/api/docs/deprecations) before naming any model id.
- Read the provider's REAL docs (`…/llms.txt` or the queue OpenAPI `Input` schema) before
  writing a transformer: output shape (base64 vs CDN URL), auth header, async poll differ.
  `capability-map.data.ts` `extras` can carry a stale `generate-audio-toggle` for a model
  whose wire has NO generate_audio (h3-max!) — trust the endpoint schema, not that row.
- Never reuse another model's wire enum: h3 = 480P/768P/2K/4K, h3-max = 480P/768P/1080P,
  FLUX 3 Max = 720p/1080p, Kling v3 = 720p/1080p with a STRING duration.
- `generateAudio` is not a typed request field — it rides `providerOptions.generateAudio`.
- World Labs' world page URL is **singular** `/world/<id>` (the old route built `/worlds/<id>` —
  wrong). The finished-world id field is **`world_id`**, never `id`. Marble can't fetch a `blob:`
  URL — `buildWorldLabsPrompt` throws on one; callers send a data: URI or public https URL.
- Never hand-write `queue.fal.run` URLs — use `../fal-queue.ts` (`falQueue(key, endpoint)`),
  a fresh client per call with the user's key, never `fal.config()`/`process.env.FAL_KEY`.
- fal normalises a long endpoint id to its 3-segment registered form in returned URLs —
  `resolveEndpointFromUrls` recovers it for jobId/cancel.
- Never write `*/` inside a `/* */` comment (e.g. `flux-3-max/*/llms.txt`) — use `<endpoint>`.
- New manifests start `wireVerified:false`; only verified ones dispatch via `route()` on "best available" — a PICKED
  door runs with just a key, and a picked door whose MODEL states the ability (e.g. runway act-two 'performance-transfer')
  runs even though the door-wide `capabilities` list doesn't carry it (routing.ts resolveManifestForCapability).
- Never widen a door's top-level `capabilities` to reach one model's ability — it adds the job to every sibling model in
  the menus. Put it on the model (`ModelSpec.capabilities`). A model new on an already-wireVerified door → `ownProofOnly`.
- A maker with no money price (credits / GPU time) → `costPerUnit: 0` + `priceNote: 'price not published by X'` and a
  KNOWN_UNPRICED line in money-grid-guards — never a guessed $.
- `route()` caps a single job at **10 min** (`../routing.ts` poll loop). SeedVR2 4K on a
  150-frame clip runs ~17 min on fal → the job still finishes but `route()` throws
  `AllProvidersFailedError: timed out after 10 minutes` (recover by request id). LTX 4K
  (~60 s) is fine. Raise the video poll cap or use submit-then-checkout for long upscales.
- Higgsfield's key is opaque — do NOT reject it by prefix/shape. Validate by CALLING
  `POST /estimate/<model>` and reading a 401. The same `Authorization: Key <value>`
  header covers both a plain key and a `KEY_ID:SECRET` pair (both contain no space).
- Cinema Studio 4.0's director enums (`era`/`genre`/`light`/`pacing`) do NOT accept the
  literal `"auto"` — omit the field entirely to let the server choose (see `buildHiggsfieldRequest`).
- Genjutsu per-second price is `$0.318/0.681/1.632` at 480p/720p/1080p (LIST, pre-discount)
  in `video-pricing.ts` — the earlier 0.816 was the DISCOUNTED figure (t_55b5a65c). `videoCostUsd`
  rounds input seconds UP (`Math.ceil`) because per-second makers bill whole seconds
  (5.04 s → 6 s). Never quote a "per-second range ceiling" as the 1080p price; read the page.
- SHIP-FAL-C (2026-11-13, `__tests__/ship-fal-c-lock.test.ts`): fal-ltx-hdr sends `resolution: 'auto'` (`HDR_WIRE_RESOLUTION`; fal's field is ImageSize | auto/square_hd/…/landscape_16_9 — "720p" was a 422) and prices at the 720p output cap. Colorization / Decompression really take '480p'|'720p' (their llms.txt), Detailer sends no resolution. fal-minimax-h3-max / -turbo `videoControls.pictureSetsShape: true` (i2v has no aspect_ratio).
- S25 SIZE TRUTH (2026-11-16, fal openapi read per endpoint): `ModelSpec.i2vShapeFromImage` — TRUE (i2v has no aspect_ratio; the first frame sets the shape, none sent): Kling v2.6 Pro, Kling 3.0 Pro, Kling 4.0 / 4.0 Flash, MiniMax H3, H3 Max, H3 Max Turbo, Grok Imagine 1.5, Seedance 2.5 (only "auto"). FALSE (i2v takes aspect_ratio, sent): Wan 3.0, Seedance 2.0, Veo 3.1, LTX 2.5 Fast / Pro. fal-kling / -v3 / -minimax-h3 / -h3-max drop aspect_ratio on i2v; seedance-2.5 sends 'auto'. Lock: `__tests__/s25-video-shape-truth.test.ts`.
- previs-5-true-price (2026-11-30): `fal-seedance-2.5.ts` `seedance25Usd(req)` = THE price (costEstimator + responseTransformer cost): video-to-video / video-conditioning with `providerOptions.sourceSeconds` → `seedance-2.5-video-ref` on ceil(out)+ceil(in) s, else the normal `seedance-2.5` rate.
- Trap: a NEW video model must carry `i2vShapeFromImage` read from its real schema (`curl https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=<i2v endpoint>`) — absent falls back to the door's `pictureSetsShape`.
- comfyui `buildRecipeInputs`: an `audio-to-video` shot → `a2vRecipeInputs` (lib/ai/a2v-recipe-inputs.ts, the lip-sync door's reader too):
  the sound was never mapped to `driving_audio` before 2026-11-19. The Style LoRA stays ONE mapping here (roles style_lora + lora_strength).
- comfyui `buildRecipeInputs`: an unset `lora_strength` = `STYLE_LORA_DEFAULT_STRENGTH` (Lightricks' 1.0, 2026-11-19). Which recipes have the slot: lib/project-lora `LORA_SLOT_RECIPES` (pinned to the manifests by `project-loras-lock`).

- `fal-seedance-2.5-draft-complete.ts` (UPRES 2026-12-08) — Seedance 2.5 Draft Complete: draft_id → 1080p | 4k, mp4 | mov,
  main or `/us/` endpoint; job `finish-draft`; token-rule price from the maker page; plain words for an expired draft.
- `fal-flux3-draft-enhance.ts` (UPRES 2026-12-08) — FLUX 3 Draft Enhance: draft_cache_url → 1080p, $0.29/s; job `finish-draft`.
