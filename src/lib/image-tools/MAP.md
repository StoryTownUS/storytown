# `src/lib/image-tools` — picture actions shared by the picture editor and the AD

ONE action, TWO doors (AD-T4, 2026-11-06). The picture editor's AI runs (build the request, call the Studio
Bridge, turn the answer into a picture URL) live here as plain functions. The picture editor
(`components/ImageEditLightbox.tsx`) and the Assistant Director (`assistant-director/ad-picture-tools.ts`)
call the SAME functions, so the two can't drift.

## Files
- `picture-cell.ts` AD-FIX F1: `shotPictureSize(engine, filmAspect, asked)` = a size the director asked for ("smallest"/"largest"/"1K"/pixels) → the engine's setting + real pixels, or a plain refusal naming its smallest; `filmPictureSize(…, resolution?)` takes it; `pinShotPictureSize`/`shotPictureSizePin` carry it to ONE storyboard render by shot id.
- `picture-cell.ts` AD-FIX H3 (KR4-11): `biblePictureSize(engine, aspect, asked)` = `shotPictureSize` on a Bible card's shape + the bible-auto-roll target (1K→720p, 2K→1080p, 4K→4k). One size function for both tools.
- `picture-cell.ts` G2 (KR3-9): `madeSizeLabel(made, planned, unmade)` — the Storyboard card / scene header size: made pictures' REAL pixels, "size not read yet", or the planned W×H only (cut at " — ") before one exists; mixed = "<real> · not made yet <W×H>" (storyboard-doors-3: no "will make"). Pure.
- `picture-cell.ts` (MONEY-GRID, 2026-11-11) — THE one decider for every paid picture: `pictureCell(capability, want,
  send, toolName)` → `{engine, cellId 'manifest|model', words 'Model · route', usd, listed, options}` or
  `{error, options}`. `want` named → exactly that engine (cell id, provider id, model id/name, "name route") or a
  refusal listing what the keys can run; empty → the editor's pick (`pictureEngine`). Non-local cells must pass
  `runGate` (grid + keys). `priceOfSend` = the cell's manifest `costEstimator` on the request AS SENT (model,
  resolution, shape, scale), else the LISTED price. `makeImageSend(aspect, quality)` (HD/none = 2K, 4k = 4K — never the Output target) = generateImage's send — ONE
  object for the pay card, the AD Generate sheet AND the run (`adGenerateImage` spreads it into makePicture).
  `sendPixels(engine, send)` = the real W×H that send makes (pixel-sizes), shown on the card + beside the sheet's price.
  `filmPictureSize(engine, filmShape, resolution?)` (Step 4c; no film target since 2026-11-25 — size = asked, else the engine's TOP size) = THE storyboard size answer: `{send: {aspectRatio, resolution},
  text}` — `engineShape` = the film's shape when the engine offers it, else its closest offered shape (pixelOffers
  aspects); text = real W×H + "— X can't make 2.39:1; the closest shape to 2.39:1 is 21:9" when the shape differs;
  "short side N px" only when no engine/size is known. Its core `shapeOnEngine(engine, want, resolution, unknownWords)`
  (Step 4d) is ALSO read by `makeImageCell(want, aspect, quality)` = THE "Make an image" answer `{cell, send, text}`
  (the AD run `adGenerateImage`, its pay card in ad-budget, the Generate sheet, the Make box `pictureCellOf`): a shape
  the engine lacks → its closest shape is sent + re-priced, and said BEFORE spending. Read by the shot card + Film menus (`filmPixels` = it on the picked engine), the AD's
  makeShotPicture confirm (ad-budget) and the storyboard's bridge send (use-vpb-generation).
  `engineWords` = "Nano Banana 2 · via OpenRouter" (the manifest's "(via X)" dropped); refusals list these words only,
  never cell ids, and `matches` takes them back (either order, "/", raw or plain name, joining words like "through" ignored); a provider alone ("OpenRouter", "via fal") = its one engine, or "is N engines, say which". `pictureUsd` = the one picture price writer (AD quote + sheet). `defaultPictureResolution(engine?)` = the engine's TOP size (resolution-floor `topPictureTier`) = makePicture's default size (one
  copy). `assertRanCell(cell, data)` refuses an answer from another provider. Callers: AD picture tools
  (`theEngine`), `ad-media.adGenerateImage`, `ad-budget.resolveAndPricePictureCell`, `shot-picture-edit.chooseFixEngine`,
  `bible-picture.bibleImageProvider`.
- `picture-actions.ts` — client module (no node-only imports; never the `@/lib/studio-bridge` index).
  - `expandPicture({source, frame(w,h), prompt, engine, engineSupportsMask, noEngineMessage})` — Expand, THREE paths
    picked purely from `engine.expandsByFrame`/`engineSupportsMask` (never a provider-id check):
    1. `engine.expandsByFrame` (no-mask outpaint, e.g. Bria Expand) → `/api/studio-bridge` capability `outpaint`
       with the ORIGINAL image + `providerOptions.frame {width,height,x,y}` + `sourceWidth`/`sourceHeight` — the
       manifest's own requestTransformer maps that to the maker's fields (e.g. canvas_size/original_image_size/
       original_image_location). No canvas/mask built at all for this path.
    2. `engineSupportsMask` → `/api/studio-bridge` capability `outpaint`, padded canvas + generated mask (unchanged).
    3. neither → legacy Google (Gemini) mask route on the user's Google key; no engine AND no key → throws
       `noEngineMessage`.
    Returns `ExpandResult {url, data, width, height (FINAL), fromWidth, fromHeight, sentWidth/sentHeight (frame
    asked), answeredWidth/answeredHeight, trimmed, shapeNote?}`. AD-F4: a `frame.exact` frame (frameFromPlace) →
    the engine's answer is centre-cropped to EXACTLY the shape (`trimToExactShape`, never a stretch; FLUX Fill
    rounds 1440×810 → 1440×800); a trim that can't run keeps the picture and says why in `shapeNote` (loud).
  - `expandRoute(engine, supportsMask)` → 'frame'|'mask'|'google' — the ONE route rule (expandPicture, the AD's
  - `recreatePicture({source, instruction, negative, references, aspectRatio, engine, preferredProvider})` (AD-DOOR-3) — the editor's Recreate run, moved unchanged from ImageEditLightbox `handleRecreate` (character-composite, @base + @refN prompt); the AD's `recreatePicture` calls it too.
    leftovers-bridge (2026-11-26): sends the shape (asked, else the source's own via `snapAspectRatio`) through `fitShape`
    + `resolution: defaultPictureResolution(engine)` (picture-cell; was no size → the maker's 1K default). ad-budget prices
    `recreatePicture` at the same size.
    "with <model>" line and ad-budget's price all read it).
  - `frameFromPlace(w,h,ratio,place)` — the editor's ratio + placement box → frame (original at native size) that
    is EXACTLY the ratio (`exactShapeSize`: smallest a·k × b·k holding the box; grow only), marked `exact: true`.
  - `pictureEngine(cap)` → `resolveEnginePick`: no saved pick for Expand → the cheapest `expandsByFrame` engine
    (Bria Expand, `costMin` from its manifest `costEstimator`) before the mask default (FLUX.1 Fill).
  - `expand-frame.ts` (PURE, re-exported here) — `EXPAND_RATIOS` (the editor's Target aspect buttons AND the AD's
    `ratio` enum), `EXPAND_PLACES`, `placeForRatio(w,h,ratio,place)` (the editor's centred reset + a side; grow only),
    `shapeWords(w,h,ratio)` (the shape said in the AD's reply; the ratio only when EXACT), `isExactShape`,
    `exactShapeSize`, `exactCropBox`, `shapeUnits`.
  - `facePicture({source, engine})` — the editor's Face tab (capability `image-edit` = Face Enhancement, source ≤1536px,
    no prompt); the AD's `enhanceFace` calls it too.
  - `frameFromSides(w,h,{left,right,top,bottom})` — the AD's px / "25%" per side → frame; throws plain words.
  - `frameAllRound(w,h,percent)` (hole #42) — the editor's "Add space: all round, N%" (zoom out) AND the AD's
    `allRound`: N% of w on left+right, N% of h on top+bottom → same shape, original centred at native size. Grow only,
    1–`EXPAND_ALL_ROUND_MAX` (100, in expand-frame.ts with `EXPAND_SPACE_MODES` 'shape'|'round' and the editor's
    default 20); anything else throws plain words before a call. Goes through the same #43 maxDimension pre-flight.
  - `upscalePicture({source, scale, face, engine})` — capability `upscale`.
  - `anglePicture({source, angle:{h,v,zoom}, engine})` — capability `character-angle`; `ANGLE_PRESETS` = the
    editor's 8 looks.
  - `changePicture({source, instruction, kind:'change'|'relight', aspectRatio, resolution, engine, onProgress})` (aspectRatio `'measure'` = read from the source)
    — `runBridgeJob` with `instruct-edit` / `relight`, full-size source.
  - `pictureEngine(capability)` — the engine the editor's Model menu has picked (`resolveEnginePick` over
    `getEditorProviderOptions`); `withEngine` adds `pickedModelOptions` + the model id; `resultUrl(data)`.
  - `EXPAND_INSTRUCTION`, `snapAspectRatio`, `fetchWithTimeout`, `PICTURE_ACTION_CAPS` (one copy each).

## How it connects
Editor button → picture-actions fn → URL → the editor's own version/commit path (unchanged).
AD tool → the Bin file (transient blob: URL) → the SAME fn → `saveNewStill` (ad-picture-tools: putMediaToBin
+ MediaKey) → a new Bin still. Failures throw `BridgeError` (plain line + `.detail` = the provider's raw words).

## Traps
- LTX-RUN-FIX-2 (2026-12-10): a CHANGE of a picture (AD `editPicture`, its pay card) asks `picture-cell` `sourcePictureResolution(engine, w, h)` — the smallest offered size whose long side covers the source (1280×720 → Nano Banana Pro 1K). `defaultPictureResolution` (TOP size) made a 5504×3072 guide frame that LTX Shot Edit refused (> 15 MB). The director's Picture size pick still wins.
- leftovers-bridge: a picture action that sends a size must be priced at that size on the AD card (ad-budget
  `resolveAndPricePictureCell`) — money-grid-guards caught Recreate quoted $0.101 (no size), sent $0.151 (top size).
- shapes-menu (2026-11-25): `engineShape`/`shapeOnEngine` now ask `lib/shape-fit` — `FilmPictureSize.trimTo` (the answer is trimmed to it after the run) and `.error` (refuse before money; every caller must check it). `text` = the TRIMMED pixels + "made at 21:9 (…), trimmed to 2.39:1". `makeImageCell`'s `send.trimTo` must reach `makePicture` (spread). `defaultPictureResolution` = the director's Picture size pick (`PICTURE_SIZE_KEY` in image-engine-store `promptByModel[providerId]`, only a size in `pictureSizeChoices`), else the TOP size.
- `pictureCell` (retired-models-swap 2026-11-24): a named or SAVED pick of a retired model (openai|gpt-image-2) runs the replacement and returns `notes` (ad-budget puts them on the card). Never let a gone pick fall through to the default.
- Step 4c: never show a film size from one path and send from another — fal NB2 has no 2.39:1; the card said "short
  side 1080 px", the confirm 2752×1536, the wire quietly sent 16:9. Show AND send `filmPictureSize`. No crop/letterbox to
  the film shape exists yet: say "it will make 16:9", never "framed later". Guard: `__tests__/film-picture-size.test.tsx`.
- H-RUN-77: never price a picture from a send you rebuild — price the SAME `makeImageSend` object the run sends
  (priced 1K, sent 2K → $0.067 quoted, $0.1008 billed). Guard: `__tests__/ad-picture-quote-equals-send.test.ts`.
- H-RUN-79: "HD" followed the Output target (4K target → a 4K send → OpenRouter NB2 quoted $0.15 for HD), and the
  AD's quote came from another path than its card. HD = 2K fixed; lookUpPrice prices pictures through the card's door.
  Guard: `__tests__/ad-picture-quote-one-path.test.tsx`.
- H-RUN-76: director-facing words never carry `manifest|model` ids; the ask card's args carry the priced `cellId`.
- MONEY-GRID: never price a picture without `providerOptions.model` and the size the sender really sends — a
  multi-model door prices its DEFAULT model (Pro priced as NB2) and Google defaults to 2K on fresh pictures. Price
  through `pictureCell`/`priceOfSend`; never "named engine not found → use the pick".
- Never save a result URL from here as durable: it is a data:/https/blob: transient. Durable = putMediaToBin + MediaKey.
- Sources go through `imageUrlToDataUrlForApi`, which caps the INPUT at 3072 px (Angle: 1536) — the editor's
  behaviour before the move. Expand keeps the original at full size inside the bigger frame.
- The editor's Coverage SET button (handleCoverage, a character-angle loop) is NOT moved here yet.
- Never retype the Expand ratio list or placement math in a caller: import `EXPAND_RATIOS` / `placeForRatio` (AD-T4b
  live miss: the AD guessed per-side pixels and got 2.125:1 for "16:9").
- Tests: `__tests__/picture-actions.test.ts` (both doors + the frame-geometry/mask/Google expand dispatch), `__tests__/ad-picture-tools.test.ts`.
- `EditorProviderOption.expandsByFrame` (components/image-editor-providers.ts) is how a no-mask outpaint engine
  marks itself — set it from the manifest's `supportedFeatures: ['frame-geometry']`, NEVER a provider-id string
  check in picture-actions.ts (t_af9cdb30: Bria Expand).
- "16:9" means w*9 === h*16, not "within a pixel" (AD-F4 live: 1440×800 shipped as "16:9"). Never round a frame
  height from the width; size it with `exactShapeSize`, and let expandPicture trim the engine's rounded answer.
- The "nothing picked" Expand default lives ONLY in `resolveEnginePick` (both doors); never a second copy in a caller.
  Tests: `__tests__/ad-expand-exact-shape.test.ts`.
- "To fit shape" (a ratio) adds space on TWO sides only (hole #42: a 2.05:1 logo → 16:9 grew only top/bottom). For
  space on every side use `frameAllRound`; never fake it with four per-side numbers in a caller. Tests:
  `__tests__/expand-all-round.test.ts`, `ad-expand-ratio.test.ts` §5. Changing the AD tool's params/description
  changes `__tests__/fixtures/ad-describe-tools.main-2026-11-04.txt` (two pin tests) — regenerate it in the same commit.
- **BRIDGE hole #43 (2026-11-06): Expand must never come back smaller than the original.** FLUX.1 Fill silently
  downsizes an oversized canvas (BFL cap ~1440px/side) before generating — a wide source asked for 16:9 sent a
  1808×1017 frame and got back 1408×792, SMALLER than the 1798×875 original. Fix: `ModelSpec.maxDimension`
  (studio-bridge/types.ts) lets a manifest declare its hard per-side pixel cap (`fal-flux-fill.ts`: 1440); it
  flows onto `EditorProviderOption.maxDimension` via `getEditorProviderOptions`. `expandPicture` checks
  `input.engine?.maxDimension` BEFORE building the request — if the computed frame exceeds it, throws loudly
  naming the cap and pointing at Bria Expand (`expandsByFrame`, no declared cap) / the app's Upscale, instead of
  paying for a call that would shrink the picture. This is a PRE-FLIGHT check only (not a post-answer floor on
  width/height ≥ original) — a post-answer check would break the existing trim-math unit test at
  `ad-expand-exact-shape.test.ts` §2 (its mock answer is deliberately smaller than the source to test
  `trimToExactShape` geometry, unrelated to real frame sizing). Tests: `ad-expand-exact-shape.test.ts` §4.
