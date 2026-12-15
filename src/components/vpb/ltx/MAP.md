# `src/components/vpb/ltx` — the LTX editor bridge

Bridge between the Story Town app and the vendored LTX editor (`src/vendor/ltx-editor/`,
an Apache-2.0 FORK). Keep vendor edits minimal — route behaviour through here so upstream
can be re-pulled.

## Files
- imported-clips-are-shots take 1: `MuybridgeCanvasBridge` `takeOneForOwnFootage` — a new own-footage shot's file becomes Take 1 at heal time (vendor addAssetTake's take-1 fields minus width/height, `pinAssetPath`, no history) and goes to THE take filler (`getTakeRecipeFiller`: measured size + "Your footage"). Sink: `timeline-sink.ts` `TimelineSinkClip.fromCardId`; bridge `addToTimeline` → `isShotCopy` → `mb-copy-` / `mb-`.
- IMPORTED CLIPS ARE SHOTS (owner 2026-12-15): `MuybridgeCanvasBridge` `healCards(ownOnly)` — mount = the full heal (made + the director's own footage; THE load pass for old imported projects, idempotent by clip id, no flag: deleting a shot card deletes its clip, `removeShot`); every clip-id change (XML import, dropped file, Bin video) = `healCards(true)` (own footage only). A Finish the film copy (`makeFinishRecords().sourceOf`) gets no own-footage shots. So every tool reaches an imported clip by the normal shot path (`tool-card-door shotNodeForClip`, finish-film `v1ShotsInCutOrder`, send-backs, take-reuse). Source: `ltx-persist` `liveMediaKeyFor` / `clipKeysIn` / `durableTakeKeys` report a drive-linked file as its `local:<id>` key (media-store `getMedia` reads it for the send). `use-clip-ai` take filler: an XML file ("Imported" bin) is "Your footage" too. `StoryTownMenuItems` `ClipToolRows cantSend` = `cantPlayWords` (MXF…) greys every tool row with the reason. Lock `imported-clips-are-shots-lock`.
- TAKE FILE REPAIR (owner GO 2026-12-11): `take-file-repair.ts` `repairTakeFiles(cut, {versions, binKeys})` (pure) — run ONCE per project by ltx-persist `loadLtxProject` → `runTakeFileRepair` (flag `Saved.takeFileRepair.v`, kept by `saveLtxProject`; written at load only when it changed or flagged a take — a clean cut is never rewritten by opening (big-save-lock), its flag rides the next save; Bell + X-Ray `noteTakeFileRepair`). A take sharing its key with another take of its asset → its own key from a version record landed ±60 s of it, or an `edit-take-*` key saved just before it landed; one candidate → re-pointed (`repairedFrom`, `File check` row; `restampRepairedTake`: Model + `Maker found in: shot version record <date>` from the evidence line's `madeBy` via take-label `makerWords`, old size/`Resolution` dropped → use-clip-ai's filler measures the NEW file once the take is in the editor (`drainRepairedTakes(ready)` on `liveAssets`)). v2: a cut that ran v1 gets `restampPass` — no re-pointing, only takes with `repairedFrom` re-stamped (`record.restamped`), else `File check: file may be wrong — check` (StoryTownTakeRow hover + note). Lock `take-file-repair-lock`.
- TAKE RECIPE (owner 2026-12-11): ONE add-a-take gate = vendor `applyGeneratedTake(…, recipe: TakeRecipe, clipId?)` (`lib/image-recipe` `TakeRecipe` = ImageRecipe's modelName/tool/size; `measuredSize(probe)`, `NO_PIXELS` for sound) → `take-label` `withTakeRecipe` stamps Model / Made with / measured width×height (unreadable = `Size` note "couldn't read the size"). Applier gets `made` (addSegmentVersion `madeBy` + `card`). Old takes: `muybridge-handle` `getTakeRecipeFiller` (use-clip-ai) measures + `recoverTakeMaker` (version record with the take's key AND slot → Bin recipe; shared key = none; writes `Maker found in`; a first-filler guess `takeMakerSuspect` is re-checked), saved by path (`clip-length-check` `recordTakeByPath`); called by StoryTownTakeRow + use-shot-takes. Lock `take-recipe-lock`.
- TAKE REUSE (owner GO 2026-12-11): `take-reuse.ts` `reuseTake({clipId, take} | {key})` = THE "↺ Reuse this recipe" (words = ImageEditLightbox's, verbatim) — StoryTownTakeRow's ↺ button + BinContextMenu (video) via StoryTownMenuItems `reuseTakeClicked`, and the AD's reuseTakeRecipe. Recipe = the take's own `recipe` (vendor assetTakeSchema; use-segment-runner `shotTakeRecipe(seg, cell.pick)` → shot patch via useSegments.update) else its Bin `lineage.recipe` (Change it: buildOnModifierRun adds `sourceTake` = cardSendTake's sent key) → `getModifierCardForClip()(tool, clip, {prompt, preferredProvider, data:{toolParams, sourceTake}})`. Nothing runs. The clip-key reader's SavedTake carries `recipe`. LTX editor Regenerate maker = image-recipe `ltxEditorMaker(sent model)` (its backend reports no model). Lock `take-reuse-lock`.
- TAKE LABELS (owner GO 2026-12-08): `take-label.ts` `takeLabel(n, take)` = "Take 4 · 4420 × 1872 · Finished with Kling O3 4K Edit" — size = the take's probed `width`×`height`, else "size unknown" (`takeSizeWords`; never imports video-cell — its load sets the shot-length rule); how = its record (`takeHowWords`: Draft by / Finished with / Upscaled with / Reimagined with / made by, model = `settings.Model`; `MADE_WITH` row (maker-readback) written by use-clip-ai changeClip + finishing-card-run send). Read by `use-shot-takes` (`labels`, shot card Take list), StoryTownMenuItems (clip menu Take row), muybridge-handle `ShotTakeFacts.labels` → `takeFactsWords` (readTimeline), the take switcher's `label` (AD setShotSettings take), ad readTakes. The segment-version applier probes a sent version's pixels onto its take. Timeline badge = W × H (vendor `selectClipResolutionFromAssets`, the shown take's `takeSizeWords`). Lock `take-labels-lock`.
- BIN LABELS (owner GO 2026-12-08): `take-label.ts` also holds THE Bin words — `binItemName` (the person's name, else an auto name — code word / prompt-as-name / `seg-…` — becomes "Reimagined with X · Shot 1A · Take 4"), `binItemLine` ("[Shot 1A · Take 4 · ]4420 × 1872 · <model>"), `binGradeTag` (DRAFT / Finished), `binItemInfo` (Get Info rows), `binDownloadName`, `toolWordOf(job)` (FINISHING_CARDS / GRADE_CARD / CLIP_TOOLS names), `makerModelName` (registry). How = `binMadeRecord`: the timeline take's record wins, else the file's recipe (`params.modelName` / `modelId`+`engine`, `job`, `prompt`). `muybridge-handle` `mediaWhereMap()` = vault key → {clipId, shot name, take, settings} from readTimeline + the clip-key reader (empty when Muybridge is closed). `timeline-edit-door` `selectClip(id)` = Get Info's From. `clip-ai` `keepResult(…, lineage?)` files a take as 'gen'/'audio'/'edit' (never 'transition'); changeVideo names it "Reimagined with <model>" + recipe. Lock `bin-labels-lock`.
- REHEARSAL 5 (2026-11-28): `merge-card-run.ts` runMergeCard passes ALL settings (`...settings`) and stores `result.settings` (Auto spill resolved) in the recipe; `edit-package.ts` rebuild uses `despill ?? 'off'` (old recipes unchanged), `editorName` `_v<n>` from `shownVersionNumber` (lib/segments) for the shot's own clip; `muybridge-handle.ts` `addSegmentVersion` toasts "<Shot>'s clip is turned off — turn it on to see it?" with a Turn it on action (timeline-edit-door `setClipsEnabled`), snapshot clips carry `on`, `shotLines` says "versions: N, showing version K". Lock `rehearsal5-fixes-lock`.
- REHEARSAL 4 (2026-11-28): `matte-alpha.ts` `ALPHAMERGE_ARGS` encodes WebM **VP8** + alpha (`libvpx`); a wasm crash → `prores-render.ts` `resetProResFfmpeg`. `merge-card-run.ts` `greenClipsAbove` + `liveMergeSendExtras` = a Merge-over send switches the foreground's clip (+ its `version-<clipId>-…` cut-out copies) above the background OFF via `timeline-edit-door.ts` `setClipsEnabled` (one undo step); clip `enabled` (vendor `project-model.ts` `clipIsOn`) is honoured by monitor / audio / look / export / package. `edit-package.ts` `extOf` = container from bytes (`file-kind.ts` `containerExtFromBytes`); V_CUTOUT layer → its ProRes 4444 master (`cutoutMaster`), else WebM + README.txt line. `send-result-to-shot.ts` `sendBinResultToShot(id, deps, shotId?)` (Bin right-click "Send to shot…"). `muybridge-handle.ts` `madeSizeWords` = a changed clip's real output size. Lock `rehearsal4-fixes-lock`.
- REHEARSAL 3 (2026-11-28): `tool-card-run-deps.ts` `addCardNow` / `makeMergeOverAdder` = the canvas's card-add write, refs FIRST (G1; MuybridgeNodeGraph's Merge over + Tools-menu adders). `matte-card-run.ts` `remakeMattePreview` = the Matte card's free "Make the preview again" + the AD's makeToolCard({previewOnly}) (G2). `send-result-to-shot.ts` `sendBinResultToShot` = a Bin-only perfTransfer result → new version of its source shot (lineage `sourceRef`/`sourceKey`), AD sendToolCardToTimeline({binAssetId}). `finishing-card-run.ts` `defaultSizeFor` = the Upscale card's default Size when the run gets none (G9). Locks `merge-over-stays-lock`, `rehearsal3-fixes-lock`.
- `muybridge-handle` `CanvasCardDoors` (muybridge-page 2026-11-26): + `addDraftShot(at)` (Make → Shot) and `addToTimeline(cardId)` (a card's Add to timeline → the timeline sink → `overwrite-at-playhead`); registered by MuybridgeNodeGraph with its OWN handlers.
- LTX ALPHA GEN (owner 2026-11-27): `matte-card-run.ts` — a card with no engine takes `liveMatteDefaultEngine()` (first usable of `toolEngines('video-matte')`, order = tool-engines `JOB_FIRST_CHOICE`) and writes it on the card; a pick is never switched. `landedPatch` (run + resume) keeps `resultMatteKey` + (an `ALPHA_GEN_DOORS` ProRes cut-out) `previewMediaKey` = `seeThroughFiles` WebM alpha copy the card shows; each version carries `matteKey` / `previewKey`. `matteFailurePopup` = brain-offer `aiFailurePopup` for key / credits with [Add <maker> key] / [Use Bria]. Lock `ltx-alpha-gen-lock.test.ts`.
- CUT-OUT AS TAKE (owner 2026-11-27, rehearsal 2 G4–G9; was MATTE TO TIMELINE's layer-above): (the Send-as-take part was REVERTED by merge-over — Send is the MATTE TO TIMELINE layer above again; `addSegmentVersion`'s `alpha` option + the applier's take `hasAlpha` stay, unused by the Matte card.) The editor's `clipShowsAlpha` (editor-selectors) = the SHOWN take's flag (else the old whole-asset `hasAlpha`) → ProgramMonitor `getCompositingStack(…, assets)` draws lower tracks only while the cut-out take shows. `matte-alpha.ts` `seeThroughFiles(key, deps, { sourceKey, matteKey })`: an LTX Alpha Gen cut-out's playable WebM = FFmpeg `alphamerge` of the SOURCE clip + grayscale matte (`ALPHAMERGE_ARGS`) — never decoding the ProRes; `masterBytes` → `proFileNote` (the card's one line when the pro file is over the cloud limit). The card keeps `resultSourceKey` / version `sourceKey`. `web-export.ts` `drawProgramFrame` = the export's per-frame drawing, shared with `renderTimelineFrame(input, t)` (one JPEG) → `media-export-door` `programFrame(t)` → the AD's `lookAtTimelineFrame`. `web-export-input` keys + `source.asset` from the LIVE asset (the clip's copy is stale after a take). Locks `cutout-as-take-lock.test.ts`, `matte-to-timeline-lock.test.ts`.
- MERGE OVER (owner 2026-11-27): `matte-card-run.ts` `mergeOverFromMatte` (+ `liveMergeOverDeps`) = the Matte card's "Merge over…" StSelect AND the AD's addToolCard({kind:'merge', matteCardId, background}); `merge-over-shot.ts` `backgroundShots` / `findShotByWords` (names = ad-plain-names `shotLabelOf`); `tool-card-door.ts` `planMergeOver` (fg = the Matte card's input node, matte = the Matte card via matteOut, bg = `segment-<id>`; card data `landOnSegmentId` + `mergeOverMatteId`) applied by MuybridgeNodeGraph `handleMergeOver` (`registerMergeOverAdder`). VEED/Bria: `matte-alpha.ts` `matteFromAlpha` (alphaextract → `<preview>:alpha-matte`). `merge-card-run.ts`: a Matte card at the Matte port = its `resultMatteKey`; the run stores `resultRecipe` (MergeRecipe: fg/bg/matte/cutout/settings); Send lands on `landOnSegmentId` with `MERGE_RECIPE_KEY`. `edit-package.ts` `withMergeLayers` (disabled V_BG / V_CUTOUT layers at trackIndex +0.1/+0.2, matte = `sideFiles`), `applyMergeMasters` (rebuild = mergeClips `master: true`, ProRes 422 HQ, `merge-master:<recipe hash>`; notes → EditPackageResult.notes). Lock `merge-over-lock.test.ts`.
- FINISH THE FILM (owner GO 2026-11-23): `finish-film.ts` = the pure plan + ONE runner + the record — `v1ShotsInCutOrder` (V1 video clips by start, shot by clip id), `planFinishFilm` (chain `FINISH_CHAIN` decompress → refine → upscale → grade, untick / no-shot / no-engine skips, `existingCardFor` reuse = no new charge, total = sum of the injected card price `outputPrice`), `runFinishFilm(req, deps)` (Finished timeline via the editor's `duplicateTimeline` + `linkCopiedClips`, cut re-opened while cards run, card → card via the ONE adder, `cardToEnd` = run then CHECK a kept job, never resend; results land at the end on the Finished copies via Send to timeline with a target clip; summary done / failed / skipped; optional ProRes via the AD's `exportTimeline`), `makeFinishRecords` (project data `st:finish-film:<id>`: finished timeline id, links, marks, running), `register/getFinishFilmDoor`. `FinishFilmPanel.tsx` (mounted in MuybridgeCanvasBridge, opened by the Sequence menu's 'st:finish-film') builds the door from the editor's actions + canvas doors and draws the panel (ONE total — the pinned NO-PRICES exception — + ONE askConfirm); `useFinishMarks` feeds the clip's "not finished — …" line. Extended in place: `tool-card-door` `planToolCardForCard` takes a finishing/Grade card as the source; `sendFinishingCardToTimeline(…, target?)` → `addSegmentVersion({targetClipId})` → the applier's `{ownAsset}` (use-clip-ai: the result becomes the clip's OWN new asset, keeping in/out). Lock `finish-film-lock.test.ts`.
- SHOT MODE (owner GO 2026-11-14): `muybridge-handle` `setShotInput(id, input, key|keys|undefined)` = ONE action for the Properties input slots + the AD's `setShotInput` (write via `modeFollowsInputs` → read back → `getShotEditUndo` = one Ctrl+Z); `shotModeNow(id)` = the mode + unused/cantTake the card/AD say. `segment-provider-pick` `modeFollowsInputs(seg, patch, facts, lib)` = the client write every input door makes (cable link/unlink, timeline Link/Unlink, wiring pass, Unlink picture): re-derives on the shown model and PINS it when on Best available. Runner: `shotSendPlan` decides what rides (linked sound slice / `inputAudioKey` slice / source video / `refKeys` as data URIs + `shotMode`), `modeLimitProblems` stops before any spend; a v2v shot sends no first frame. `clip-ai.animate` takes `sourceVideo` / `refImages` / `shotMode`.
- S25 PACKAGE (2026-11-16): `shot-video-plan-now.ts` = the plan from the live stores — `segmentShotRowId` (the shot's own `shotRowId` link — the AD's pictureShotId sets it, so an unpictured storyboard shot can start from Ingredients — else picture card id → row, else the row whose picture = firstKey/madeFromKey), `packageFlowRow` (only t2v/i2v/a2v shots with NO hand inputs: linked sound, inputAudio/Video, refKeys, lastKey, keyframes keep today's path — ADD NEVER OVERRIDE), `shotStartFrom(seg, pick)` (VIDEO-J2: the stored pick, else the engine's only tool — `defaultStartFrom` is gone, no tool is invented), `videoPlanForShot(shotId, modelId, startFrom?)`, `segmentVideoPlan(seg, pick)`. `use-segment-runner` `run`: plan → `acceptPlan` (stop / skip-ask via askConfirm, `seg.packageAccepted`) → `pkgReq = videoRequestOfPlan` drives the run's own copy (job, model pinned), the prompt, the first frame (or none), the reference pictures (vault keys → data URLs) and the sound (`send.audio`); the saved shot's job is NOT rewritten. Result carries `planWords`. VIDEO-J2: `assertOneTool({ firstKey: !!frame, refs })` right before the send — a first frame + reference pictures never leave together.
- leftovers-ad (2026-11-26): `muybridge-handle.ts` `CanvasCardDoors.hasClipOrSound(cardId)` = the card menu's own `nodeMedia(...).has` (registered by MuybridgeNodeGraph) — the AD's addCardToTimeline checks it before its ask. `use-segment-runner.ts` `takeSettings`: no size asked and no maker default → Resolution "the engine's own size (not reported)", never "undefined (asked)".
- AD-FIX K2 (2026-11-17): `shot-video-plan-now.ts` `planVideoAsk(seg, pick?)` = the videoCell fields of a Storyboard shot from its PLAN (job, first frame or none, Bible names, `startFrom`) — the AD pay card (ad-budget) and the Make box (`videoAskOf`) price what the runner sends; `endpointEngineName(endpoint)` = the menu name of an endpoint's own door ("MiniMax H3 Max Reference"). `video-cell.ts` `VideoAsk.startFrom`: 'ingredients' never follows a frame and notes "Shape: 21:9 · W×H sent" (the runner passes `plan.startFrom`). `muybridge-handle.ts` `takeFactsWords` / `ShotTakeFacts`: `shotLines(segs, takes)` says "shot now set to X … · takes: 1 made on Kling 4.0, …" and the snapshot carries `takeFacts` (from each take's `settings.Model`). The runner's Bell line for a made video = ad-background-job `videoMadeLine` ("Shot 1B video made (engine)."), never "segment". Lock `ad-fix-k2.test.tsx`.
- Honest job progress (2026-11-13): `use-segment-runner.ts` reports every shot run to the job list through `@/lib/job-status/segment-jobs` one-liners at its existing status writes (billed? GPU = no, made-not-saved = yes, sent = unknown). `clip-ai.ts animate` takes `onMade` (Saving starts) and records `size` on the ledger row. `SegmentCard` shows the job's `phaseLine`.
- FIX N1 (KC9-7, 2026-11-18): `animate` returns its Usage row id (`usageId`); `use-segment-runner` stamps it with `stampFinishedWait(id, startedAt)` once the take is saved (the resume path: `pendingJob.startedAt` = the MAKE's start, no longer the moment the poll loop gave up). `video-cell.ts` `modelDoorAspects(model)` = the shapes a menu model's door makes (shotSentAspect + the model list's shape reason).
- G9 (2026-11-27): `video-cell.ts` `sourceTooSmall(manifestId, {w,h})` = the ONE words for a source below the maker's `sourceMinPx` (Kling O3 Edit 720) — videoCell refuses with it, listVideoEngines (video-to-video, the shot's clip probed) marks the row not ready with it + the Upscale card first.
- proofs-change-it (2026-12-10): `sourceMinPx` = the clip's HEIGHT (fal: "Minimum height is 720 pixels. Found 624 pixels height."). `sourceRefusal(words, manifestId, src)` = THE full refusal ("… needs a clip at least 720 px tall — this take is 624. Upscale it first or pick another model. Nothing was spent.") — videoCell, run-modifier `changeCardSizes` (card) and the restyle handler (the SENT clip probed, before /api/route-video). TRAP: the Change it ask never carries `source`, so videoCell alone never saw a card's take. Lock `kling-o3-edit-floor-lock.test.ts`. The AD Go-ahead price (ad-budget `resolveAndPriceToolCard`) still asks without the source — the run refuses before paying.
- previs-5-true-price (2026-11-30): `video-cell.ts` `VideoAsk.shotId` → `cell.movement` (previs-card shotMovement for THIS cell's pick + `send.aspect`); lit → quoted as `movementSend` (capability video-to-video + `sourceSeconds`), and a quote without `videoInputSeconds` = refusal "the price for movement-video mode is unknown — not run". `cellEngineWords` = words + "· movement: …" (videoCellLine, ad-budget). `use-segment-runner.ts` rides `cell.movement` (never a 2nd reading); `clip-ai.ts animate` sends `sourceSeconds` with the ride. Trap: never price a shot without `shotId` where the runner passes one — the card and the run would differ.
- GUARD Q2 (2026-11-18): `video-cell.ts` `shotShape(seg, film)` = the shape every engine list checks at (the shot's, else the FILM's — never a 16:9 stand-in); videoCell's Start from list = `splitByShape(shotEngines(…))` (a named off-shape engine refused by name with its shape reason); `doorWhy(job, startFrom?)` (FIX R1 KC13-6: "has no First frame mode in StoryTown yet" — plain words, never "door … endpoint wired") + `shotDoorRefusals(seg)` = the run door's refusals (`doorTakesJob`) the panel greys; `takeMadeSize(take | takes[], engine)` reads the first take THAT engine made (KC12-2); `noToolWords` names a made-up id's engine (`engineFromIdWords`). Lock `guard-q2.test.tsx`.
- OR-8 (2026-11-13): `expectsSound(seg, cell.pick)` (use-segment-runner) = the engine's spec has `native-audio` and the shot's sound is not Off → the run result carries `expectSound`; the AD's landing check flags "came back without sound".
- S3-4 (2026-11-13, a new take REPLACES on the shot's spot): `use-segment-runner` `landingClip` (= segments.ts `shotClipOf`: the
  shot's clipId, else the clip it lost, relinkLostCards' rule) is how run(), runSound and landSavedTake find the clip — never
  `seg.clipId` alone (a lost id stacked a 2nd clip). `soundFollowsTake` = the linked-sound step, shared by run() + the resumed take.
  `muybridge-handle` `buildTimelineSnapshot` reads the LIVE asset (`shownTake`: the take the clip plays, 1-based); a clip's own
  `asset` copy is stale after a new take. Trap: never report `takeIndex` raw (0-based) — the chat says 1-based. Lock: ship-fal-b-lock.
- `clip-length-check.ts` (2026-11-13, LENGTH = FILE) — `useClipLengthCheck()` (mounted by MuybridgeCanvasBridge): a video/sound
  clip whose SHOWN take has no length is measured ONCE from its file (`probeMedia`) and stamped on that take (`recordFileSeconds`,
  no undo step); then every clip longer than its file is shortened ONCE (`fitClipsToFiles`, one undo step, one Bell line
  "Shot B's clip was longer than its video — shortened to 4.2 s."; never deleted/moved; an undone repair is not redone). The shot
  box follows on the next save (`reconcileWithClips`). use-segment-runner records `duration` on every take it lands.
- `LtxEditorMount.tsx` — mounts the vendored editor into the React tree. `centerContent` = the canvas bridge + `MuybridgeAutosave`.
- `CanvasHost.tsx` (2026-11-10) — the canvas's box in VideoEditor's centre pane. Canvas|Preview NEVER unmounts it: Preview
  makes it `absolute inset-0` + `HIDDEN_STYLE` (opacity 0, clip-path inset(50%), pointer-events none, overflow hidden,
  z -1) + `inert` + `aria-hidden` (same size → React Flow keeps measure/viewport, no re-fit),
  pauses card `<video>/<audio>`, and `useCanvasHidden()` tells MuybridgeNodeGraph to stand down its document-wide keys
  (`deleteKeyCode` null, the Ctrl+Z/C/V/L/E handler returns). Proof: `src/__tests__/canvas-host-preview.test.tsx`.
  `useCloseWhenCanvasHidden(open, close)` — THE one rule closing card pop-ups portaled to <body> when Preview hides the
  canvas (context follows portals). Unsaved editors skip it and stay open. Proof: `src/__tests__/canvas-leftovers.test.tsx`.
- `overwrite-at-playhead.ts` (drawer-6, 2026-11-15) — `overwriteAtPlayhead(getState, actions, asset)`: THE timeline sink's placing = Premiere's Overwrite (".") at the playhead on the first unlocked V/A track (`insertAssetsToTimeline` + `startTime` → its `resolveOverlaps` trims/splits, no ripple, one undo); reads back by asset id, returns "Put on V1 at 00:00:04:14." (`formatTime`), throws loud. The sink (`timeline-sink.ts` `TimelineSink` → `Promise<string>`) is registered by MuybridgeCanvasBridge; Bin / drawer / Make box / canvas card all go through it. Lock: `drawer-6-lock`.
- `MuybridgeCanvasBridge.tsx` — the canvas bridge (editor ↔ Muybridge node graph). Runs
  `healCards()` (t_90f5aaec) on project load and after every delete: `cardsMissingForClips` puts back
  the card of any made video on the timeline that lost it (by clip id, idempotent, LOUD `console.warn`).
  A made video in the timeline ALWAYS keeps its canvas card; a card delete still deletes the clip.
  clip-move: `healCards` first runs `relinkCards(true)` → `relinkLostCards` (segments.ts) RE-POINTS a card that lost its
  clip (own `lostClipId` back on the timeline, or the ONE clip of its `takeAssetId` with no card) instead of making one;
  `relinkCards(false)` (id only) also runs on every change of the timeline's clip ids (paste / undo). LOUD console.warn.
  clip-relink: registers `registerShotEditUndo` (a shot-only edit → `pushShotUndo(snaps, depth, false, marked=true)` +
  `markUndoable('timeline')`); the shot-undo `restore` hook now uses `restoreSegmentSnapshots` (a live shot with the same id
  is put back too, not only deleted ones — this also makes Create-shots undo restore its re-linked shots, as its comment said).
- `muybridge-handle.ts` `liftShotClip` / `placeShotTake` (`registerShotTakeDoors`, by MuybridgeCanvasBridge; owner 2026-11-13) —
  a shot's FIRST take off / back on the timeline for the Make box's Remove / Put back: lift = `deleteClips` (clip + linked
  sound; asset stays in the Bin) + the shot becomes the reconciler's placeholder (lostClipId, takeAssetId); place = the
  runner's `insertGeneratedGapAsset` with the SAME asset at the shot's range (refused if the spot is taken). Lock: make-box-lock.
- `muybridge-handle.ts` `relinkShotClip(shotId, clipId)` (clip-relink) — ONE action, two doors (empty shot card right-click
  "Give this shot a clip…" in GraphContextMenu + AD `relinkShotClip`): reads the open timeline, applies `planShotRelink`
  (segments.ts) in ONE `setAll`, reads the shot back, parks both cards' JSON for ONE Ctrl+Z, records
  `muybridge.shot_relinked` (lazy import — this module also loads in the plain-node AD server). Never touches a clip.
- `MuybridgeAutosave.tsx` — autosave wiring for the editor. Also saves the WHOLE cut at `beforeADWorkEnds`
  (ad-recorder.ts) so the authorship record names an AD timeline edit `by:"ad"` (the editor's own save is debounced).
- `LtxEditorMount.tsx` load → window event `st:muybridge-opened` {projectId, cut:{project}, segments}: the authorship
  baseline (opening is never a decision). Not sent after File → Earlier Saves (putting a cut back IS a decision).
- `ltx-persist.ts` — `savedClipMedia()` + persistence; media is a durable `MediaKey`. `resolveForSave` = the one
  asset→key resolution (project.assets AND clip-only `clip.asset` copies; a `blob:` is never written, takes too);
  `durableClipKey(model, clipId)` = the key the saver would write (the AD result check reads it). Load repairs a
  dead saved `blob:` with `lostRecordingRepair` → UnresolvedFootage state `'lost'` → the clip shows "LOST — Recording lost — remake" + a Bell error.
  `liveMediaKeyFor(path, assetId, projectId, clipId)` (sound-cards.md) resolves a clip's durable key from the
  LIVE maps first (`pathKeys` → `assetMediaKeys`), falling back to `savedClipMedia(...)?.videoKey ?? null` — the
  ONE key resolver "Send to Canvas" uses so a bridged card always points at the SAME media the clip plays.
  SAVE SIGNAL (Card F, 2026-10-22): a landed save dispatches the window event `LTX_SAVED_EVENT` (`'st:ltx-saved'`,
  detail `{projectId}`) from `saveLtxProject`'s success path — the ONE choke point (both callers funnel through it).
  The Muybridge canvas listens and re-reads every card's media, so a shot that just finished shows its video without
  a reload. Best-effort (a listener must never fail a landed save); refused saves stay silent.
  SAVE GUARDS (v1.88, after Klotho First's cut was wiped): `saveLtxProject` refuses (a) a timeline whose
  project id ≠ the saved one, (b) an empty timeline over one with clips — both ring the Bell and return false.
  Earlier saves: `st:ltx-history:<projectId>` (last 12; `listLtxVersions` / `restoreLtxVersion`); File → Earlier Saves….
  OFFLINE MEDIA (v1.89): `reportOfflineFootage(assets)` — any clip whose path the browser can't open
  `offlineCheck()` = `{ at, gone }` of the last check (F3: lib/bell-recheck clears the "files are offline" Bell line once a newer check finds none).
  (XML import whose file wasn't found, bare disk path) is 'offline': named in FootageReconnectBar + the Bell.
  Runs after Import Timeline and on every open. Bar button "Relink offline media…" = pick a folder, match by
  file name (linkFilesFromFolder), link (rememberAssetLocal) — nothing uploaded.
  v1.90: the clip itself wears a red OFFLINE tag (VideoEditorTimelineEditingPanel, `data-offline-clip`); click → window event `st:relink-offline` → the bar's relink.
  NO BANNER (owner): FootageReconnectBar renders nothing — it only listens. Relink doors: File → Relink Offline Media…, clip right-click → Relink…, the red clip tag.
  Every save/failure lands in the Bell. `LtxEditorMount` re-keys VideoEditor per project (the editor keeps its
  timeline inside itself — reusing it across a switch saved the old film under the new id).
  MUYB-CLOUD (2026-11-07): `saveLtxProject` now stamps `savedAt` into the saved `Saved` blob and calls
  `syncMuybridgeCut(projectId, {cut})` (project-store.ts) — the cut travels in `project.muybridgeCut`
  (project_data), not just localStorage. `reconcileCloudMuybridgeCut(projectId, project.muybridgeCut)` is
  called from `LtxEditorMount`'s first effect, BEFORE `loadLtxProject`/`useSegmentProject` read localStorage:
  if the cloud copy's `savedAt` is newer, `restoreCloudLtxCut` writes it in (same identity + never-empty-over-clips
  guards as a save, plus a history-ring entry), and the cloud's `segments` win into `st:segments:<pid>` unless
  fewer than what's already local. `local:` footage stays `local:` — never uploaded, shows as needing relink.
- `timeline-sink.ts` — pushes timeline clips → segment store → canvas `segmentNode` cards.
- `merge-card-run.ts` (TOOLS-B1, 2026-11-07; review fix 2026-11-07) — `runMergeCard(cardId, deps)`: the ONE pure function
  for running a Merge tool card. Reads the card's wired Foreground/Background/Matte BY NODE ID via
  injected `getNodes`/`getEdges` (never array position), calls the EXISTING `mergeClips` (never a
  second ffmpeg path), and stores `resultMediaKey`/`resultKind` or a loud `error` via `updateCardData`.
  Missing fg/bg → `{ok:false, error}` WITHOUT calling `mergeClips`. Both the card's "Make it" button
  and the AD door call this SAME function. Also exports `sendMergeResultToTimeline(cardId, deps)`
  (TOOLS-M1, 2026-11-08) — same shape as `sendFinishingCardToTimeline`: the card's CURRENT
  `resultMediaKey` becomes a NEW VERSION on the segment of the shot wired into Merge's own
  FOREGROUND port (the "base/A" clip), via `findSourceSegmentId` (imported from
  `finishing-card-run.ts`, not copied — it already treats `MERGE_HANDLES.fgIn` as an upstream hop
  checked before `bgIn`, so starting the walk AT a merge card works with no change). The card's own
  "Send to timeline" button (`MuybridgeMergeNode.tsx`) and the AD's `sendToolCardToTimeline`
  (`ad-muybridge-tools.ts`) call this SAME export — never a copy. Proof:
  `src/__tests__/merge-card-run.test.ts`.
  `MergeCardRunDeps.clipKeyOfNode?(nodeId)` (review fix hole 1) is tried FIRST per wired source,
  falling back to the plain `mediaKeyOfNode` data-field read (import/modifier/merge cards); either
  path rejects a non-durable (`blob:`/`data:`) key. `mediaKeyOfNode` also reads `data.resultMediaKey`
  (hole 4) so one Merge's output can feed another's input. `MuybridgeMergeNode.tsx` supplies the real
  `clipKeyOfNode` — a segmentNode (shot) via `segment.clipId` → `getClipKeyReader()`, a cardNode
  (storyboard) via `project.shotRows[].media.imageRef` by `shotRowId` — never a second copy of
  either reader.
  Proof: `src/__tests__/merge-card-run.test.ts`.
- `finishing-card-run.ts` (TOOLS-B4; facts fix t_cb54e38a, 2026-11-08) — `runFinishingCard(spec, cardId,
  deps, defaults)` / `resumeFinishingCard` / `sendFinishingCardToTimeline`: the ONE shared "Make it" for the
  three finishing cards (Refine Details/Upscale/Decompression, `finishing-cards.ts`) and also called
  DIRECTLY by `grade-card-run.ts`'s AI engine path (so Grade's AI run inherits everything below with no
  separate copy). `sourceFactsFor(meta: ClipMeta)` is a PURE helper: picks only finite-positive
  `width/height/fps/duration` off a `ClipMeta`, returning `{sourceWidth, sourceHeight, sourceFps,
  durationSec}` — missing/invalid fields are OMITTED, never zero-filled or defaulted (house law "never a
  fake exact number"; `sourceFactsFor(undefined)`/`({})` both → `{}`). `export`ed `clipSourceFacts(mediaKey,
  deps)` (t_052a585f, 2026-11-08: was private, now the ONE exported resolver — `matte-card-run.ts` AND both
  node components' price-preview `useEffect`s call this, never a second copy) resolves the facts for a run:
  `deps.clipFactsOfKey?.(mediaKey)` (tests inject this) else
  `defaultClipSourceFacts(mediaKey)` — a hidden `<video>` element probe off the clip's OWN media-store blob
  (`getMedia`, never a second fetch path) for `videoWidth/videoHeight/duration`; fps is NEVER set there (no
  standard way to read fps off a `<video>` element). `runFinishingCard` computes `facts` BEFORE building
  `settings` and merges them UNDER the card's own `settings` (`{...defaults, ...facts, ...card.data.settings}`)
  so an explicit card setting still wins, then sends `settings` straight through as `providerOptions` to
  `runFinishingTool`/`route()` — this is what lets the Studio Bridge manifests (`fal-flashvsr.ts` etc.) quote
  the clip's REAL pixels/fps/length instead of assuming 1280×720. Proof:
  `src/__tests__/finishing-source-facts.test.ts` (pure `sourceFactsFor`),
  `src/__tests__/finishing-card-run-source-facts.test.ts` (facts reach `runFinishingTool`'s `settings`).
- `matte-card-run.ts` (TOOLS-B2, 2026-11-07; facts fix t_cb54e38a, 2026-11-08) — `runMatteCard(cardId, deps)` / `resumeMatteCard(cardId, deps)`:
  same shape as `merge-card-run.ts`. Reads the card's ONE wired clip BY NODE ID (`MATTE_HANDLES.clipIn`,
  never array position), calls the ONE Bridge door `runFinishingTool({job:'video-matte', door, modelId,
  inputMediaKey, settings})` (`studio-bridge/finishing-tool.ts`) with the card's EXACT picked engine
  (`data.engine.{manifestId,modelId}` — no fallback). `settings` is `{...facts, ...card.data.settings}` where
  `facts = sourceFactsFor(await (deps.clipFactsOfKey?.(inputMediaKey) ?? defaultClipSourceFacts(inputMediaKey)))`
  — imported from `finishing-card-run.ts`, NEVER a second copy of the fallback order. `findWiredClipKey` is
  `export`ed (t_052a585f) so `MuybridgeMatteNode.tsx` can resolve the same wired key for its price-preview
  `useEffect` (via `clipSourceFacts`) without its own copy. A `pending` result (job billed, still being made)
  stores `{jobId, resumeToken}` and adds NO version; `resumeMatteCard` polls the SAME job via
  `resumeFinishingTool` and is the ONLY way to pick it back up — never resubmits. `MuybridgeMatteNode.tsx`
  supplies `clipKeyOfNode` (same two-kind reader as Merge's). Proof: `src/__tests__/matte-card-run.test.ts`.
  **Review fix (2026-11-07) — a PAID job is NEVER thrown away on a thrown poll error.** `resumeMatteCard`'s
  catch block now sends the SAME `pending` handle back untouched (plus a loud `error`:
  "Matte: couldn't check the job just now (<reason>) — it is still saved, press Check again.") —
  before, ANY throw (network blip, laptop sleep, a 5xx from our own `/api`) wiped `pending`, losing the
  billed job id/resume token forever. `pending` is cleared ONLY when a result actually lands. New pure
  helper `shouldPollMatte(data, busy)` gates BOTH the mount-resume effect and the card's 15 s re-poll timer
  so they can never fire twice at once.
  **Fix 2 (TOOLS-B2 fix 2, 2026-11-07) — a MAKER-FAILED job frees the card, everything else keeps it.**
  `resumeMatteCard`'s catch now checks `e instanceof BridgeJobFailedError` (`@/lib/studio-bridge/run-bridge-job`,
  thrown by `pollBridgeJobOnce` ONLY on a genuine terminal maker failure) FIRST: that branch CLEARS `pending`
  and sets `error` = `"Matte: <door name> says the job failed: <e.reason>. Nothing was made; you can press
  Make it again."` (door name via `gridCellByMenuId(...)?.door.doorName`, falling back to the manifestId) —
  "still being made" must stop and Make it must be pressable again, because nothing is actually cooking
  anymore. EVERY other thrown error (plain `Error` — network/5xx/auth) still falls through to the EXISTING
  branch unchanged: KEEP `pending`, "press Check again". Never swap the order of these two checks — a wrong
  order either leaves a dead job stuck forever or frees a job that might still land.
- `timeline-thumb.tsx` — first-frame clip thumbnails in the timeline (fixed-height `<img>`,
  so it never stretches with clip width — leaves no squish on zoom). `draggable={false}` — see Traps.
  open-speed (2026-11-13): a clip whose take has a vault key (`liveMediaKeyFor(path)`) grabs through
  `resolveFrameThumbUrl(key, trim)` (lib/media-url-cache: ≤320px, durable local `thumb:{key}@{t}`, trim ≤ 0.1 = the
  canvas poster `thumb:{key}`, ≤ 2 decodes at once) — never re-grabbed on open. No key → a ≤320px session grab.
  First show grabs at once; a trim change waits 300 ms. `thumbStats.requests` = test seam.
- `StoryTownMenuItems.tsx` `addChangeCardToClip(row, clipId)` (AD-CHANGE-IT 2026-12-09) — THE Change it adder: the clip menu
  (`addToolCardToClip`, + its toasts) and the AD's addToolCard kind change both call it. `muybridge-handle`
  `registerGuideFrameGrab` / `getGuideFrameGrab` = the strip's "+ Add" door for the AD (the strip registers it; not yet).
- `StoryTownMenuItems.tsx` — Story Town menu items injected into the editor menus. Includes the audio clip
  right-click row **"Send to Canvas"** (owner spec: sound-cards.md) — sends the clip's id to the canvas sound
  door `getSoundClipSender()`; the card points at the SAME media + in/out (no copy) and links to the clip BY ID.
  The take row's **"Delete take N"** asks through `askConfirm` (`@/components/ui/confirm-host`) — `okLabel:'Delete'`,
  `danger:true`, handler `async`, the delete behind the answer (t_4f65471a).
- `canvas-card-door.ts` — AD-DOOR-1: pure checks for the direction cards / sticky / group: `checkCardValues(kind, values,
  current, cardId)` → the `CardWrite` the card's own picker writes (EMOTIONS / FX_PRESETS knobs+ranges / TRANSITION_PRESETS
  defaultDuration / ASPECT_PRESETS + computeDefaultCrop), `canvasCardKindOf` (modifierKind wins), `cardShownWords`,
  `cardHolds`, `CABLED_KINDS` (prompt, emotion). `muybridge-handle.ts` `CanvasCardDoors` (register/getCanvasCardDoors) is
  (2026-11-10) `CanvasCardDoors.list()` = the canvas's live nodes + edges for the AD's readCanvas; `addToolCardAt(kind, at)` = the
  canvas menu's Tools rows (handleAddMerge/Matte/Finishing/Grade, which now return the new id and take the undo snapshot).
  the door set MuybridgeNodeGraph registers with its own handlers; null = canvas closed.
- `tool-card-door.ts` — TOOLS-D1 (+D3: widened to the 3 finishing kinds): pure `planToolCardForClip(kind, clipId, nodes, segments)`
  — finds the shot card wired to a timeline clip BY ID (segment `clipId` match → `segment-<id>` node, never array
  position), builds the tool node via the SAME factories the canvas menu uses (`newMatteNode`/`newMergeNode`/
  `newFinishingNode`, `muybridge-node-factory.ts`), and plans the cable through the SAME connect rule a user's drag uses
  (`resolveMatteConnection`/`resolveMergeConnection`/`resolveFinishConnection`, `muybridge-connect.ts`). `ToolCardKind =
  'matte' | 'merge' | FinishingKind` (imported, never a second list); `TOOL_CARD_KINDS` = `['matte','merge',
  ...FINISHING_KINDS]`. No React/store/DOM — the canvas door below applies the plan. Test: `__tests__/tools-timeline-door.test.ts`.
- `tool-card-clip-key.ts` (TOOLS-D2b review fix, 2026-11-07) — `clipKeyOfToolInput(nodeId, nodes, deps)`:
  the ONE pure clip-key resolver for a tool card's (Matte/Merge) wired input. A segmentNode (shot) reads
  its CURRENT clip via `deps.getClipKey(seg.clipId)` (the caller hands in `getClipKeyReader()`'s result,
  wrapped as a plain fn — no React/store import here); a cardNode (storyboard) reads
  `deps.shotRows[].media.imageRef` by `data.shotRowId`. Rejects `blob:`/`data:` → `undefined`; unknown
  node kind/id → `undefined`. `MuybridgeMatteNode.tsx`, `MuybridgeMergeNode.tsx`, `MuybridgeFinishingNode.tsx` and
  `MuybridgeNodeGraph.tsx`'s `toolCardRunClipKeyOfNode` (the AD's run-deps registration, ~line 5228) all
  call this ONE function now — the three identical copies Axon's review caught are gone. Proof:
  `src/__tests__/tool-card-clip-key.test.ts` (unit cases + a grep guard against a new copy reappearing).
- `tool-card-run-deps.ts` (TOOLS-H6, 2026-11-08) — `makeToolCardRunDeps(nodesRef, edgesRef, setNodes,
  clipKeyOfNode)`: the ONE builder for `ToolCardRunDeps`. Its `updateCardData` writes `nodesRef.current`
  to the patched array BEFORE calling `setNodes` (never a functional updater), so `getNodes()` called
  right after — same tick or later — always sees the write. `MuybridgeNodeGraph.tsx` builds the deps it
  registers through this helper (~line 5280); see the Trap below before touching it again. Proof:
  `src/__tests__/tool-card-run-deps-sync.test.ts`.
- `muybridge-handle.ts` TOOLS-D1 door (+D3): `ToolCardAdder` type (kind now `'matte' | 'merge' | FinishingKind`) +
  `registerToolCardAdder`/`getToolCardAdder` — ONE door for "add a Tool card (Matte/Merge/Refine/Upscale/Decompression)
  wired to a timeline clip". `MuybridgeNodeGraph.tsx` registers
  the body (`handleAddToolCardForClip`, ~line 5214) on mount; `StoryTownMenuItems.tsx`'s timeline clip
  right-click "Tools" rows (Matte/Merge + the 3 finishing kinds from `FINISHING_CARDS`) call `getToolCardAdder()` and toast the result — never a second
  implementation, and the canvas's own `handleAddMatte`/`handleAddMerge`/`handleAddFinishing` share the same node factories.
- `muybridge-handle.ts` TOOLS-D2b door: `ToolCardRunDeps` type + `registerToolCardRunDeps`/`getToolCardRunDeps` —
  SAME global handle slot as `addToolCard`. Hands the AD's `makeToolCard` tool the EXACT deps shape
  `MatteCardRunDeps`/`MergeCardRunDeps` need (`getNodes`/`getEdges`/`updateCardData`/`clipKeyOfNode`) so it
  can call `runMatteCard`/`resumeMatteCard`/`runMergeCard` directly — never a copy. `MuybridgeNodeGraph.tsx`
  registers it (~line 5228) with `nodesRef.current`/`edgesRef.current` (never a stale snapshot),
  `setNodes`-based `updateCardData`, and the SAME two-kind `clipKeyOfNode` resolver
  `MuybridgeMatteNode`/`MuybridgeMergeNode` use (segmentNode → `getClipKeyReader()`, cardNode →
  `project.shotRows[].media.imageRef`); null on unmount. Proof:
  `__tests__/muybridge-handle-tool-card-run-deps.test.ts`.
- **TOOLS-H6 (2026-11-08) — `updateCardData` must write `nodesRef.current` SYNCHRONOUSLY, or
  `getNodes()` called right after (same tick) reads stale data.** `MuybridgeNodeGraph.tsx` used to build
  `toolCardRunUpdateCardData` as a bare `setNodes(prev => ...)` with no ref write; React doesn't apply
  that synchronously, so `makeToolCard`'s engine-pick branches (finishing/grade/matte: `updateCardData`
  then immediately `deps.getNodes().find(...)` to read the engine back) saw the OLD node — `engineNow`
  undefined → `outputPlan(null)` → the false "this engine doesn't offer any format picks" (live bug,
  FlashVSR + ProRes 4444). Fix lives in the shared, pure `makeToolCardRunDeps` (`ltx/tool-card-run-deps.ts`):
  its `updateCardData` writes `nodesRef.current` to the new array FIRST, THEN calls `setNodes` with that
  same array (never a functional updater) — a later `getNodes()` can never disagree with what was just
  written. `MuybridgeNodeGraph.tsx` builds `registerToolCardRunDeps`'s deps through this ONE helper now;
  never inline a bare `setNodes(prev => ...)`-only `updateCardData` again. Proof:
  `__tests__/tool-card-run-deps-sync.test.ts`.
- `muybridge-handle.ts` `addSegmentAt({…, modelPick?})`: explicit model wins, else `inheritedModelPick` gated by `inheritablePick(pick, keys)` (menu row, wired, proven, key/GPU set). Test: `__tests__/one-menu-list-inherit-engines.test.ts`.
- `muybridge-handle.ts` delete doors (2026-10-25): `registerTimelineDeleter`/`getTimelineDeleter` (MuybridgeCanvasBridge → `deleteTimelineItems`), `registerGapCloser`/`getGapCloser` (the editing panel's `closeGap`). Null = Muybridge closed → the AD says so.
- `timeline-edit-door.ts` (AD-DOOR-2) — `makeTimelineEditDoor(getState, actions)`: the AD's timeline editing door (split / trim / ripple / speed / undo / redo / tracks / In-Out / copy-cut-paste-duplicate), every method = the editor's own action (one Ctrl+Z step) or the exported key/menu helper; `move(clipId, start, trackId?)` = the clip drag's commit (`commitClipMove` + `shiftLinkedShots`; clip + linked pieces by one delta, only the grabbed clip changes track) — the AD's moveClips; `setPlayhead(t)` = `actions.setCurrentTime` (the ruler's "Move playhead here" — the AD's setPlayhead, muybridge-playhead 2026-11-26); `readTimelineEdit(state)` = the AD's by-id view (clips with locked + maxDuration, tracks, In/Out, canUndo/canRedo, clipboard). Registered by MuybridgeCanvasBridge as `registerTimelineEditDoor`/`getTimelineEditDoor` (muybridge-handle), nulled on unmount. NO checks inside: ad-timeline-edit-tools validates + reads back. Test: `__tests__/ad-timeline-edit-tools.test.ts`.
- G-7 (2026-11-24): shot-video-plan-now `segmentVideoPlan` → `wordsOnly`: a Text to Video shot with no Start from of its own whose plan inferred First frame (the engine's only tool) and has no picture → null (the package flow steps aside; the shot is made from its words) when the engine makes text-to-video. A stored Start from is never overridden. Lock `__tests__/finish-holes-3-lock.test.ts`.
- F-9 (2026-11-24): `TimelineEditView.timeline` / `timelines` (open + every timeline, by id) and door `switchTimeline(id)` = `openTimelineTab` + `switchActiveTimeline` (the tab click / MuybridgeCanvasBridge `openTimeline`). finish-film `onFinishedWords(finished, source)` = THE words when the open timeline is a Finished one (runner refusal, panel notice + "Open <cut>" button via the door's switch, AD precheck); `FinishLists.finishedFrom` = its cut.
- `edit-package.ts` (H-RUN-52, 2026-11-11) — THE Premiere / DaVinci export: `buildEditPackage(input, deps)` → one zip
  `<Project>_<Timeline>/` = `<Timeline>.xml` (Premiere xmeml v4) + `<Timeline>.fcpxml` (1.10, one gap + every clip connected on a lane)
  + `media/S01_1A_V_take4.mp4` / `S01_SB_voice_take2.mp3` (H-RUN-111 `editorName`: scene + the shot's card name by id
  (`shotLabelOf`, segment.clipId / linked clip) + V|voice|sfx|music|sound + take, `_2` on a clash; clip name in both XMLs =
  the same; bytes from the vault `getMedia(mediaKey)`, else the live path's bytes). Pass 1 reads EVERY clip; any missing →
  ONE `MissingMediaError.missing` (shot, track, time, kind) → the AD's exportTimeline `data.missing`;
  both XMLs point at `./media/…`, frames at the project rate, media lengths from the real file (mediabunny probe).
  `checkEditPackage` = its read-back (no blob:/data:/idb:, every path in the zip) — buildEditPackage throws if it fails.
  `packageClipsFrom(editor model)` (take path → `liveMediaKeyFor`, take-aware) / `packageClipsFromFinish(seq)` (wizard Finish).
  `savePackage` = download + `setExportStatus(kind 'package')`; `exportEditPackage(model)` = Muybridge's doors. Callers: useTimelineXmlExport
  (File menu + ExportModal Package + AD door `exportEditPackage`), FinishHeader. Lock: `__tests__/export-real-files.test.ts`.
- `media-export-door.ts` (AD-DOOR-3) — `makeMediaExportDoor(getState, actions, hooks)`: `openExportWindow` (actions.openExportModal), `exportEditPackage` (= edit-package.ts, H-RUN-52) / `pickAndImport` / `pickAndReplace` (VideoEditor's handleExportTimelineXml / openImport / use-clip-ai replaceFromDisk via a ref), `assets()` (`readMediaAssets`), `planPlace` (pure `planPlaceAsset` = the editor's `buildSourceRequestClips` at a time), `place` (setCurrentTime + insertSourceEdit / overwriteSourceEdit = Edit → Insert/Overwrite Edit; returns the new clip ids). Registered by VideoEditor (`registerMediaExportDoor`). Also the Export window's types: `ExportRunner` (`choices()` = ExportModal's CODEC_INFO / RESOLUTIONS / FRAME_RATES / QUALITY_RANGE / PRORES_PROFILES / PRORES_RANGES; `start(pick)` sets its pickers then an effect presses handleExportVideo / handleExportPackage), registered by ExportModal while open; `ExportStatusView` posted via `setExportStatus` on every status change. `mediaCardType(node)` = the card tool menu's still/clip rule (MuybridgeCardNode / MuybridgeImportNode). `muybridge-handle.ts` `PictureToolDoor` (register/getPictureToolDoor): MuybridgeNodeGraph's `addToolCard` (handleAddModifierFromCard, now returns the card id, behind `getToolAvailability` + `cardTypes`), `run` (buildOnModifierRun), `setParams`, `read`. Test: `__tests__/ad-media-export-tools.test.tsx`.
- `muybridge-handle.ts` sound doors (owner spec: sound-cards.md, 2026-10-25) — ONE function per action, both
  hands (user menu + AD tool) call them. `registerSoundCardPlacer`/`getSoundCardPlacer`,
  `registerSoundCardReader`/`readSoundCard`, `registerSoundCardMenuHandler`/`getSoundCardMenuHandler`,
  `registerSoundClipSender`/`getSoundClipSender`, `registerSoundTimelinePlacer`/`getSoundTimelinePlacer`,
  `registerShotAudioExporter`/`getShotAudioExporter`. `MuybridgeCanvasBridge` registers `sendSoundClip`
  (timeline clip → card, same media key via `liveMediaKeyFor`), `soundToTimeline` (add-new-track DEFAULT /
  replace-only-on-click via `insertAssetsToTimeline`; the editor store's history is Ctrl+Z), `exportShotAudio`
  (files a Bin copy via `putMediaToBin` + `MediaKey`, places the card). ONE `takeSnapshot` per card = Ctrl+Z.
  Proof: `src/__tests__/muybridge-sound-one-door.test.ts`.
- `voice-pick.ts` — `voiceProviderFor(pick)`: the ONE allow-list for `preferredProvider` sent to
  `/api/route-voice` (text-to-speech). Known engines (`fal-elevenlabs-tts`, `fal-elevenlabs-v4`,
  `openai`) pass through verbatim; anything else → `undefined` (server picks best-available).
  `use-segment-runner.ts` (`runSound`) is the only caller. Proof: `src/__tests__/voice-pick.test.ts`.
- `StoryTownClipDialogs.tsx`, `FootageReconnectBar.tsx` — clip dialogs / reconnect UI.
- `send-to-timeline.ts` — the ONE pure planner for "Send to timeline" (plan approved 2026-10-26).
  `planSendToTimeline(state, shots: SendShot[], mode, playheadSec)` → `{ok:true, nextState,
  covered, placed, rememberKeys}` | `{ok:false, reason}`. NO store, NO DOM, NO vault write, NO
  question — DESIGNED so the canvas button, the right-click menu and the 1st AD tool all call
  this SAME plan (one action, three doors). `mode`: `'end'` (default — after the last V1 clip; when the batch has a
  video it starts at `max(end of V1, end of the batch audio track)` so sound never overlaps;
  `covered=[]`), `'insert'` (at the playhead — clips on EVERY track at/after it shift by the total
  length; a clip SPANNING the playhead is SPLIT by the editor's OWN `splitClipsAtTime`, so trims
  are right and video+audio halves stay linked, never covered), `'overwrite'` (at the playhead —
  the block is split at its start AND its end with `splitClipsAtTime`, then ONLY the pieces fully
  inside `[start,end)` are dropped: a 10 s clip overlapped by 2 s keeps its 8 s; `covered` names
  each dropped piece `{clipId, seconds, trackIndex}` and the CALLER shows "This will cover N clips
  (X s)"). Per shot: its video lands as a video clip (+ a linked audio clip on the batch audio
  track) else its picture lands as a STILL (asset type `'image'`) lasting `durationSeconds`; both
  on V1 (trackIndex 0). A shot with NEITHER, or with no openable URL → `ok:false` naming it (never
  a silent skip, never a fallback to the key); empty list → `ok:false`. Identity is `shotId`/`clipId`,
  never an array position. Overwrite touches only V1 + the batch audio track (the two the new clips
  land on); a sent video's linked sound is overwritten and reported the same way, so no two clips
  overlap on a track. `SendShot.media = {mediaKey, url}`: `asset.path = url` (the session display
  URL — NEVER the mediaKey) and `rememberKeys: {assetId, mediaKey}[]` is what the caller hands to
  `rememberAssetMediaKey`. Proof: `src/__tests__/send-to-timeline.test.ts` (24 tests).
- `send-to-timeline-door.ts` — **the DOOR: the ONE function every "Send to timeline" door calls**
  (t_ef5e877f, 2026-10-26). `sendShotsToTimeline(shotIds, mode, deps: SendTimelineDeps)` =
  `{ok:true, placed, covered}` | `{ok:false, reason}`. Order of effects: **plan** (pure, against
  `deps.getState()` NOW) → **ask** (Overwrite ONLY, and only when the plan would cover clips:
  `coverWarning()` = `"This will cover N clips (X s)."` through Story Town's own `askConfirm`,
  danger + a verb button) → **apply** (ONE write, so Ctrl+Z is ONE step). Refuses the WHOLE batch by
  name (a shot with no media, a shot id gone, `readShots` throwing) and pushes NO history step on a
  refusal or a Cancel. Points a placed clip's `asset.path` at the session URL, never the key.
  **Registered as `registerShotTimelineSender`/`getShotTimelineSender` in `muybridge-handle.ts`**; the
  BODY lives in `MuybridgeCanvasBridge.tsx` (it holds the editor store + segments and resolves each
  shot's media: its clip's video else the picture WIRED into the shot via `readCanvasShotPictures`).
  **For the AD (Axon): call `getShotTimelineSender()(shotIds, mode)`** — `mode: 'end'|'insert'|'overwrite'`;
  `null` = Muybridge isn't mounted (say so loudly, don't no-op). Proof: `src/__tests__/send-to-timeline-door.test.ts` (19 tests).
- `clip-ai.ts`, `use-clip-ai.ts`, `use-segment-runner.ts` — AI clip actions + the segment runner
  GRID-GAPS: a sound shot honours the AD pay card's `pin` too (`runSound(id, wired, pin)` → `soundShotRequest(seg, text, pin)`).
  MADE BUT NOT SAVED (2026-11-09): `saveMakerResult(raw, kind, engine, label)` (clip-ai) = the ONE download
  (/api/proxy-media) + `keepResult` for a paid result; any failure throws `MadeNotSavedError` carrying the maker URL.
  The runner stores it on the shot as `seg.unsavedTake` (segments.ts) — run() catch AND the resume sweep — and the
  card/Properties "Try saving again" fires `storytown:segment-retry-save` → `retrySave` re-downloads + lands via
  `landSavedTake` (shared with the resume sweep). Never re-runs the maker. Make-again asks first while one waits.
  Refs through another door (`plan.via`) → `animate` gets that door's lengths (`doorDurations`), so 1 s stays 1 s.
  (AI calls declare a TIER, never a model id — see repo AGENTS.md).
  `withTimeout<T>(p, ms, fallback)` (clip-ai.ts, MUYB-E4) races a promise against a timeout,
  clearing the timer on either side settling — the ONE helper for "this must never hang forever".
  `probeMedia` (video `loadedmetadata`/`onerror` wait AND the image `decode()`) is wrapped in it
  (8000 ms) because a hidden/background tab never fires those media events. `runSound`
  (use-segment-runner.ts) no longer probes a `<video>` at all for sound length — it
  `decodeAudioData`s the blob it already fetched (closes the `AudioContext` in `finally`, mirrors
  `sliceAudioToWav`), falling back to the now-time-boxed `probeMedia` then `seg.duration` on
  failure — so a voice/music/SFX shot can never stay stuck on `generating`.
  `captureFrame(src, atSec)` (frame export, t_18f6aaa4) waits for **`loadedmetadata`** (never
  `loadeddata` — `videoWidth`/`duration` are 0 until metadata, which shipped a 1×1 black PNG), throws
  when the size is unknown, and seeks to `min(atSec, duration − 1/30)` (the exact `duration` lands
  past the last decodable frame → no `seeked` → a stale/blank draw), waiting for
  `requestVideoFrameCallback` when present. `inspectFrameBlob(blob)` (exported, used by the canvas
  half as `inspectFrame`) decodes a grabbed blob and reports its REAL `{width, height, uniform}` —
  the numbers the frame-export LOUD GUARD judges. Never size a capture canvas from a pre-metadata
  `videoWidth`.
  `shouldPlaceSound(fileHasAudio)` (use-segment-runner.ts) is THE rule for the linked sound clip a finished
  shot lands with: **the timeline shows what is IN the file**, never `shot.generateAudio` (the panel switch only
  steers the REQUEST; H3 Max / FLUX 3 Max return sound regardless). Proof: `src/__tests__/shot-lands-live.test.ts`.
  NEW TAKE (Card M, 2026-10-22): the `existing` branch also lays the take's sound. The ONE door is the reducer
  `addLinkedSoundClip(state, videoClipId)` in the vendor `editor-actions.ts` (free sound track over the stretch,
  else add one; links both ways; mirrors asset/stretch/trim/speed/takeIndex) — `insertGeneratedGapAsset` calls it for
  first takes, the runner calls `actions.addLinkedSoundClip(existing.id)` for new takes. An already-linked sound clip
  FOLLOWS the picture (its takeIndex is retargeted; muted if the take has none — never deleted). Audio clips DO honour
  `takeIndex`: `selectClipPathFromAssets` reads `takes[clip.takeIndex].path` for ANY clip type. Proof: `src/__tests__/new-take-sound.test.ts`.
  TAKE SETTINGS (Card R1, 2026-10-22): every take also STORES what made it, as plain words on the optional
  `settings` record of `assetTakeSchema` (vendor `types/project-model.ts`) — `{Model, Resolution, Length,
  'Prompt rewrite', 'Synced sound', Prompt}` (+`Kind`/`Voice` for sound). Built by `takeSettings(seg, modelName, result)`
  and `soundSettings(seg, modelName, seconds)` (both exported, pure, tested), sourced from `shotSettings(seg)` — the very
  object that travelled in the request — so a take keeps describing itself after the panel changes. Wired on EVERY
  take-write in `use-segment-runner.ts` (new-take + first-take, video AND sound) and the 4K upscale take.
  `use-clip-ai.ts` `addTake` also takes `opts.settings` and passes `takeSettings(undefined, engine, size, {prompt, lengthSec})`
  on its Video to Video / New take paths (those jobs send NO canvas settings, so only what they really sent is written;
  an own image edit — "Edited picture" — asks no engine, so it records nothing).
  `ltx-persist.ts` needs no fix: its take map only swaps `path` for a MediaKey and spreads the rest, so `settings` survives.
  Proof: `src/__tests__/take-settings.test.ts`. Display is Card R2 — this card only stores.
  NOT ours: the vendor's own `useRegeneration.ts` writes a take with no settings — that path is dead when the canvas is mounted.
  BILLED COST (AD-14, 2026-10-23): `animate()` in `clip-ai.ts` returns `AnimateResult.costUsd`/`latencyMs` read from the
  response `_usage` (`estimatedCost`/`latencyMs`) — the PROVIDER'S REAL billed money, never a local estimate; null when the
  server reported none. `SegmentRunResult` (use-segment-runner.ts) forwards both on the success returns, so `makeSegment`
  (`ad-muybridge-tools.ts`) can say what a take really cost. A take whose response carried no cost says so out loud.
  PENDING SPEAKS THE MODEL'S NAME (t_1af3bf72, review fix): `PendingTakeJob.engineName` carries the maker's
  own plain name (`provider.name`, e.g. "MiniMax H3 Max"), filled by `run()` when it persists a pending job —
  `manifestId`/`modelId` are code ids, never shown to the director. `resumePending`'s toasts (failure: "<name>
  couldn't finish this take: <reason>"; success: "A take landed — <name> finished making it.") and both
  `takeSettings(...)` calls read it through the pure, exported `pendingEngineName(pj)` (`use-segment-runner.ts`):
  `engineName` wins, else `modelId` (an older saved job with no `engineName`), else `'The model'` — NEVER the
  manifestId. `resumePending` also checks `tl.id === seg.timelineId` BEFORE the poll/download now, not after —
  a closed project costs nothing until it is opened (it used to poll + download the clip every 15 s sweep
  regardless, then bail at the very end). Proof: `src/__tests__/lost-clip-muybridge.test.ts`.
  LOST-CLIP FIX (Muybridge side, t_f88a92d1 — counterpart to Bridge-side t_3f253758): `animate()` can return
  `AnimatePending` (`{pending:true, jobId, pollToken, manifestId, modelId?, message}`) instead of throwing when
  `/api/generate-video` reports the job outlived OUR poll deadline — already billed, still running. `run()`
  persists it as `Segment.pendingJob` (`@/lib/segments`, keyed by segment id, never array position); `status`
  STAYS `'generating'` (never `'failed'`) and the UI/AD get `pendingJob.message`, never an error toast. Before
  starting a NEW take, `run()` asks (`askConfirm`) if the shot already has a `pendingJob` — never a silent
  second paid call. A sweep (`useEffect` inside `useSegmentRunner`, on mount + every 15 s while any segment has
  a `pendingJob`) POSTs `mode:'poll'` to `/api/studio-bridge` with the saved `pollToken` and lands the result
  through the SAME take-insert code `run()` uses (durable via `keepResult`, never a blob-only URL) — exactly
  once, because `pendingJob` is cleared in the SAME store write that lands the result, and `shouldLandResume`
  (exported, pure) refuses to land a job that is no longer the segment's CURRENT pending job. `parsePollResult`
  (exported, pure) turns the poll response into `{kind:'pending'|'failed'|'done', ...}` — a `!res.ok` poll IS
  the maker's own failure reason (`friendly`/`error`), loud, never "check your dashboard". `shotLines`/
  `buildTimelineSnapshot` (muybridge-handle.ts) say "still being made" / carry `stillBeingMade:true` while
  `pendingJob` is set — never `'failed'` for a shot that's only still cooking. Proof:
  `src/__tests__/lost-clip-muybridge.test.ts`.
- `video-cell.ts` S25 SIZE TRUTH (2026-11-16): a picture-started shot on a model whose i2v takes NO aspect_ratio (grid
- `video-cell.ts` `lockedLength` (G2, KR3-7): no notice when the snapped length equals the shot's (canonicalLength rounding); returns `maker` for the batch line (segment-store `holdLengthNotices`).
  `i2vShapeFromImage`) → note "Shape follows the first frame: 21:9 (the shot's picture is 3168×1344)" (`pictureShape`,
  nearest named shape within 4%), `send.aspect` = that shape, `send.followsFrame` = it (null when the picture's size is
  unknown), `sizeText` null. The picture's pixels: `startPictureSize(shotStartKey(seg))` in `shot-video-plan-now.ts`
  (project.mediaShapes; the runner passes the plan's firstKey). Read by the runner, make-fill `videoAskOf`, ad-budget.
- `video-cell.ts` SIZE = SHAPE (owner GO 2026-11-13, honesty #5): `shotSentAspect(row, job, asked)` = the shape the run
  really sends (videoCell's own door snap; GPU / clips that follow a source keep the asked shape) — the shot card's size
  list is built at it; `sizeInShape(words, aspect)` = pixels of another shape count as their tier (1080×1920 at 16:9 →
  1080p), used by videoCell's GPU/DFR size, mirrored on the card by `sizeAtShape` (SegmentSettings.tsx).
  GPU smoke 2026-11-15: no asked size on an LTX GPU recipe → `LTX_RECIPE_SIZE` (LTX's own W×H, NOT snapped to the shape)
  + a note when it isn't the project's shape ("pick 'fit to project 2.39:1' under Resolution").
- `video-cell.ts` LENGTH LOCK (owner 2026-11-13): `shotLengths(row, job)` = THE lengths a shot can be on that engine
- `video-cell.ts gpuPickAfterTake(seg, ranPick)` (GPU TEST H6): a GPU take on a Best-available shot pins that GPU engine —
  both landing writes in `use-segment-runner.ts` spread it (a busy GPU that doesn't answer never turns the retake paid).
  (studio-bridge `allowedLengths` of its door + spec; [] for clip/sound jobs); `lockedLength(seg, all)` = the length it
  must become + "Shot C is now 6 s — LTX 2.5 Fast makes …" — registered at module load as the segment store's rule
  (`setShotLengthRule`), so EVERY update touching modelPick/job/duration (card, Make box, AD, canvas) and every `add`
  snaps in the same write. videoCell sends `nearestLength(shotLengths)` and notes "Made at 6 s, not 5 s — the shortest …".
  `use-segment-runner run` calls `lockShotLength(id)` first (a shot made without an engine change).
- `video-cell.ts` (VIDEO-GRID, 2026-11-11) — **THE video decider**: `videoCell(ask)` → ONE grid cell (`pick`
  LTX-1: on YOUR GPU the send carries the exact `width`/`height` (`gpuVideoPixels`, ltx-gpu-tools: asked W×H snapped
  to 32, two-stage to 64) and `sizeText` = those pixels; a shot's exact pixels live in `seg.size` (callers read
  `seg.size ?? seg.resolution`); runner → animate → /api/generate-video → providerOptions.width/height → comfyui.
  "manifest|model", `bridgeId` sent, `run` door incl. a Bible-reference door) + the EXACT send (seconds = `doorSeconds`,
  resolution clamped to the MODEL's sizes, aspect, fps) + the price of that send (`quoteVideoJob`) + `notes` said before
  the run. Named engine → that cell or a loud refusal listing what's ready; none → `bestRow` (same as the Model menu),
  named. Ready = the grid's truth (rankModels/cellTruth) + `runGate`, never the hand catalog in /api/capabilities.
  `ability` narrows clip jobs (Replace Character / perf transfer = 'performance-transfer'); without it wire-owned cells
  are dropped. Users: the shot runner (`run`, pin = the AD card's cell), the shot card's line, `use-clip-ai` (Restyle /
  Reimagine / Image to Video / New take), the clip menu asks, `ad-budget` (every video pay card), `adPerfTransfer`,
  run-modifier `replace-char` + `performance-reimagine`, the Recast card line (PerfReimagineBody), the Replace Character
  card line (MuybridgeModifierNode `ChangeSizeRows` ← run-modifier `changeCardSizes`), the old panel's batch / keyframed / perf buttons and the storyboard
  "Generate video" — and the SERVER (`ai/perf-transfer-router.ts` re-decides with its key bag). `priceNote` = a maker
  with no money price ("price not published by Akool") → the line says it instead of "no price yet".
  `ranAnotherCell` = a swap after the run (loud). `progressLine` = card + AD progress.
  Guards: `src/__tests__/video-grid-guards.test.ts`.
- `segment-provider-pick.ts` — provider picker for a segment render. `resolveVideoProvider(av, seg, cap)`
  matches the shot's engine by capability; `clipCapabilityForJob(job)` is THE ONE `job → capability` rule
  (`first-last-frame` → `keyframed`, `keyframes` → `keyframed-multi`, else the job's own name). `use-segment-
  runner`'s `cap` AND the AD budget estimator (`ad-budget.capabilityForJobAsync`) both call it, so the price
  the AD shows is the price the run bills — never a second copy (t_34fa0484: a private copy in ad-budget.ts
  didn't know `keyframes`, so a Keyframes shot priced as "no clear price yet" while the run would have billed it).
- `editor-menus-context.ts`, `electron-runtime-shim.ts`, `muybridge-handle.ts`,
  `timeline-feed-types.ts` — context, shim, imperative handle, shared types.
  `muybridge-handle.ts` also owns the **TIMELINE-ORDER door (t_40cabfd0)**: `registerTimelineOrderSetter(fn)` /
  `getTimelineOrderSetter()` — the panel (owner of `orderedShots`) registers its `applyTimelineOrder`, and the
  AD's `setTimelineOrder` tool calls it. Both doors run the ONE pure `applyTimelineRequest` in
  `muybridge-wiring.ts`; null = Muybridge closed (the AD tool says so LOUDLY).
  `muybridge-handle.ts` = the ONE door per shot action: `removeShot(id)` (card + box + clip),
  **the NEW-TRACK door (ADD, NEVER OVERRIDE, 2026-10-23):** `registerTrackAdder(fn)` / `getTrackAdder()` and
  the pure `tracksHoldingClips(tracks, clips)`. The bridge registers a wrapper over the editor's OWN
  `actions.addTrack(kind)` (the "+ V / + A" action — ONE ACTION, TWO DOORS) and reads the NEW track back by
  diffing the timeline before/after, so the AD never invents a track id and never re-implements the editor's
  track model. null = Muybridge closed (the AD tool says so loudly).
  `buildTimelineSnapshot(state, segments, opts)` = what the AD/MCP reads; it now carries a compact
  `shots: string[]` (AD-1/Hole 3) built by the pure, exported `shotLines(segments)` — ONE line per
  shot in time order: `Shot <card name> · id  start–end s · card-foot word (TOOL_NAME ?? JOB_LABEL) · model ·
  linked to music: yes/no · made`. It is the FIRST key of the snapshot (JSON.stringify keeps
  insertion order) because the studio note is capped at 6 000 chars — clips are long and used to
  push the shot ids past the cut.
  A KEYFRAMES shot's `segments[]` entry also carries `keyframes: [{at, key}]` in TIME order (t_e40a799e) —
  the ONE source (`Segment.keyframes`), so the AD answers "what are shot N's keyframe times?" from the same
  list the Properties Inputs tab shows; other jobs carry no `keyframes` key.
  `deleteShots(ids, opts)` (a whole selection, locked/generating skipped and REPORTED),
  `getShotDeleter()`. One action, two doors — never reimplement delete in a menu.
  Also `registerStoryboardPictures(fn)` / `getStoryboardPictures()` → `{pictures:[{id:'shot-N',key}], skipped}`,
  the storyboard order in STORY order (leftovers included) that "Create shots" pairs pieces against;
  registered by `MuybridgeNodeGraph.tsx` from `orderedShots`; key = `shotRows[].media.imageRef` via `shotRowId`. null = Muybridge closed.
  `unlinkPictureOfShot(segmentId)` — THE one "Unlink picture" action: the shot box menu
  (`TrackRulerMenu.tsx`) and the AD both call it; it wraps the pure `unlinkPictureFromSegment`.
  `linkPictureToShot(segmentId, pictureId)` — THE one "link/swap picture" action: the canvas drop
  (`MuybridgeNodeGraph.tsx` `onNodeDragStop`) and the AD both call it; wraps the pure
  `linkPictureToSegment`. Returns the segmentId on success, null if the shot or the picture/key is
  missing (the caller then says WHY — never silent).
  `setShotPicture(segmentId, slot, key, atSeconds?)` — THE one "wire a picture onto a shot" door (AD-4,
  fixed 2026-10-23). The shot's Properties picture slots (`SegmentSettings.tsx` `FramesRow`) and the AD's
  `setSegmentPicture` tool both end up here. A PICTURE = `firstKey` + `lastKey` + `keyframes[]`, and
  `seg.keyframes` ALREADY holds all of them once a run exists — so `base` reads `keyframes` when non-empty,
  else `[firstKey, lastKey]` (reading first/last on top of the list counted them twice = duplicate pictures).
  Dedupe by KEY, cap `MAX_KEYFRAMES` (10). Returns `SetShotPictureResult | null`: `null` = shot gone
  (or the canvas rolled the wire back — see BUG B below); `{refused:'full'}` = 10 pictures already;
  `{refused:'dup'}` = that picture is already on that slot; `{refused:'no-port'}` = a sound-linked shot
  has no `last`/`more` port (AD-9); `{refused:'dropped'}` = the wire did not survive the canvas VERIFY;
  success `{segmentId, job, slot}` where `slot` is where it LANDED. `slot:'keyframe'` means "add a picture"
  and ALWAYS writes: no `firstKey` → `first`, else no `lastKey` → `last`, else the run — never a silent no-op.
  AD-5 (2026-10-23): it does NOT write the segment itself — it calls the CANVAS's own door
  `getCanvasPictureWirer()(segmentId, key, slot)`, which `MuybridgeNodeGraph` registers on mount via
  `registerCanvasPictureWirer` (a picture node + an edge into the shot, first/last re-patching the single
  consumer).  `registerCanvasPositionsReader` / `readCanvasPositions` (t_057366aa) — the canvas's READ-ONLY
  positions door: `() => {id, x, y}[]` (by node id, never an array position), registered in the same
  `MuybridgeNodeGraph` useEffect that registers the edge reader via
  `(rfInstance.current?.getNodes() ?? nodesRef.current).map(...)`; it NEVER writes (no setNodes).
  `readCanvasPositions()` returns null when Muybridge isn't mounted, so the AD's Arrange check says so.
  Proof: `src/__tests__/canvas-positions-reader.test.ts`.
  `registerCanvasConnector` / `getCanvasConnector` (t_f326192d) — the canvas's CABLE door:
  `(sourceNodeId, targetNodeId) => {ok, message, meaning?}`. The graph registers it on mount; the AD's
  `connectNodes` tool calls it. It reads the two NODE KINDS and asks `resolveConnectionMeaning`
  (components/vpb/muybridge-connect) — the SAME rule the user's drag uses — then writes the edge on the REAL
  handles. `null` = Muybridge not mounted → the tool says so LOUDLY. The graph's wiring pass then derives `keyframes` + the job from the wires, so the AD and the
  card can never disagree.
  `registerCanvasDisconnector` / `getCanvasDisconnector` (t_3cfafcfc) — the canvas's CUT door (the
  mirror of the connector): `(sourceNodeId, targetNodeId) => Promise<{ok, message, meaning?}>`. The
  graph registers it on mount; the AD's `disconnectNodes` tool calls it. The BODY is the pure, tested
  `cutCableBetween` in `components/vpb/muybridge-disconnect.ts`; the canvas's thin wrapper hands it the
  REAL deps — the live edges, React Flow's own list, and (the point) the SAME `handleEdgesChange` the
  user's Shift/Alt-click on a cable runs, through a ref so it is the CURRENT closure. So a GOLD cut
  still ASKS "Take shot B off the timeline?" (Cancel → `ok:false` "Nothing cut — you said no."), a
  GREEN sound cut still un-links the shot, and every cut is ONE Ctrl+Z. It resolves `ok:true` ONLY
  after the cable is verified GONE; `null` = Muybridge not mounted (the AD tool says so LOUDLY).
  **t_78a09fed:** the wrapper's `removeEdges` REPORTS the answer (a promise the shared gold branch
  resolves on the click), so a No is `ok:false` at once — never after the 120 s `CUT_WAIT_MS` poll.
  The picture WIRER is `null` when Muybridge isn't mounted → `setShotPicture` THROWS
  ('Muybridge is not open…') and the AD tool reports `ok:false`. The canvas is the ONE truth — never write
  pictures straight onto a segment again.
  Job re-derives through the pure `jobFromInputs` with `hasKeyframes:(next.keyframes?.length??0)>=3`.
  `pickShotJobFor(segmentId, job)` — THE ONE "pick a shot's KIND" door (t_4213c193): ONE action, THREE
  doors (the shot card back's job menu in `SegmentCard.tsx`, the Properties panel's job row in
  `SegmentSettings.tsx`, the AD's `setShotFormat` tool). It writes `{ job, jobPicked: true }` (t_3c7f5513:
  a pick wins over the canvas wiring pass) via the pure `pickShotJob` in `@/lib/segments`, supplying the
  two live facts: `pickAllowsJob` (the capability map) and the reason sentence `cantMakeReasonAt` (the
  card's OWN greyed-row words, so the AD never contradicts the card). Returns `PickShotJobResult`:
  `{ ok:true, job, label }` (label = card-foot word `TOOL_NAME ?? JOB_LABEL`) or `{ ok:false, reason }`
  for a job the shot's `modelPick` can't make, or a missing shot. NEVER an AD-only path. Proof:
  `__tests__/ad-shot-job-pick.test.ts`.
  `showShotOnCanvas(segmentId)` + `takePendingFocus()` — THE one "bring a card into view" door (sets
  `pendingFocus`, opens the segment, dispatches `storytown:open-segment`): the shot-box "Show its card"
  (`TrackRulerMenu`), the timeline double-click (`SegmentLayer`), the editing panel and the AD's
  `showShot` tool all call it. `shotModelName(seg)` (exported) is THE model name the card foot draws:
  it spells the card's own expression `plainModelName(chosenModel(rankModels(CAPABILITY_MAP, seg.job,
  userKeySet(), seg.duration), seg.modelPick)?.model)` (AD-6, 2026-10-23) — ONE default-pick rule in
  `capability-map.ts` (`chosenModel`), so `shotLines` and the AD's `shotFoot` can never disagree with
  the card. Pinned pick wins (by `manifestId|modelId`, `gpu:` prefix stripped); unpinned = the first
  unlocked row; nothing runnable = `'no model for your keys'`. NEVER the old `'best available'`.
- NO TAKE LENGTH (owner v1.98): an audio-to-video shot slices exactly its own length — the runner calls
  `sliceAudioToWav(path, sourceIn, runSeconds)` with `runSeconds = canonicalLength(seg.job, seg.duration)`
  (never `seg.takeLengthSec ?? 6`) and asks the model for that same `runSeconds`. Extra footage/tails are gone.
  A saved `takeLengthSec` on an old segment is ignored. Proof: `__tests__/no-take-length.test.ts`.
- `web-export-input.ts` (Muybridge 6b): `toWebExportInput(model, settings)` — the ONE pure helper that
  turns the editor's own `TimelineClip[]` into `WebExportClip[]` for `web-export.ts`. Drops clips on a
  disabled track itself (not left to the engine). Every clip (incl. `text`/`adjustment`, unused by 6a,
  carried for 6a-2) gets `.source` = the original `TimelineClip`. `mediaKey` via `liveMediaKeyFor`,
  `path` via the vendor's OWN `selectClipPathFromAssets(assets, clip)` (the live active take — same as
  the desktop ffmpeg path reads). Tested: `src/__tests__/muybridge-web-export-input.test.ts`.
- `electron-runtime-shim.ts`: `installElectronShim()` installs a no-op `window.electronAPI` Proxy on
  web (marked with an internal `Symbol`). `isElectronShim()` (Muybridge 6b) is the ONE legal way to ask
  "is this the web shim or a real Electron preload bridge?" — never guess by user agent. Tested:
  `src/__tests__/muybridge-electron-shim.test.ts`.
- `web-export.ts` (Muybridge 6a + 6a-2, ENGINE ONLY — no UI, no window; card 6b wires the Export window to it):
  `renderTimelineWeb(input, {onProgress, signal}) → Promise<Blob>` renders the LTX timeline to MP4
  (H.264/AAC) or WebM (VP9/Opus) entirely in the browser via `mediabunny`, streaming frame-by-frame
  (never holds the whole film in memory). Input is a NEW type `WebExportClip` (NOT `ExportClipData` —
  that one is the desktop ffmpeg path's, never touched). Pure, DOM-free helpers carry the actual
  rules and are unit-tested (`src/__tests__/muybridge-web-export.test.ts`, 34 tests):
  - `layersAt(clips, tracks, t)` (6a, kept for back-compat) → the ORIGINAL bottom-to-top visible-layers
    reimplementation; no longer called by `renderTimelineWeb`.
  - `transitionAt(clips, tracks, t)` (6a-2, what the renderer actually calls) → `{layers, bgColor}`.
    Active-clip/dissolve-pair/compositing-stack SELECTION is delegated VERBATIM to ProgramMonitor's own
    (now-exported) `getTopVisibleClipAtTime`/`getDissolveAtTime`/`getCompositingStack` — never re-derived
    — so the two can't drift. Per clip, color correction + wipe clip-path + fade opacity come from
    `getClipEffectStyles(clip.source, timeInClip)` used VERBATIM (`style.filter` → `ctx.filter`,
    `style.clipPath` → `parseInsetRect` → a canvas clip rect, `style.opacity` → layer opacity). A
    fade-to-white transition flips `bgColor` to `'white'` for its window (`getTransitionBgColor`).
    A clip with no `.source` (older callers/tests) falls back to a neutral stub (no transitions/CC) —
    behavior degrades to the 6a engine.
  - `textLayersAt(clips, tracks, t)` → active `'text'` clips via `getActiveTextClips`; drawn by
    `drawTextLayer` (font/size/position/color/stroke/shadow/background from `clip.source.textStyle`,
    matching ProgramMonitor's text overlay). `activeLetterboxAt(clips, tracks, t)` → the letterbox from
    whichever `'adjustment'` clip (`getActiveLetterbox`) covers `t`, else the caller's static
    `WebExportInput.letterbox`. Effects stay OFF — upstream hides them too ("effects are not applied
    during export").
  - `audioPlan(clips)` (6a) → `{clipId, start, offset, duration, volume, speed, reversed}` per non-muted
    audio/video clip. `soundPlan(clips, tracks)` (6a-2, what the renderer calls) additionally drops a
    clip whose track is silenced by `trackAudible(track, anySolo)` (muted, or not-solo'd while another
    track IS solo'd).
  - `parseInsetRect(insetCss, outW, outH)` / `clampSourceTime(sourceTime, mediaDuration)` — small pure
    helpers, independently unit-tested.
  Drawing: each video layer's REAL source time is `getClipTargetTime(clip.source, mediaDuration, t)` —
  reused straight from ProgramMonitor (clamps to the DECODED media's real length, honors trimEnd) —
  once a clip's `InputVideoTrack.computeDuration()` is known; `layer.sourceTime` (the naive 6a formula)
  is only the fallback when that's unavailable. Non-reversed clips decode via a FORWARD
  `CanvasSink.canvases()` async iterator per clip (`ClipMediaCache.getVideoCanvas`), advanced as `t`
  grows — never a random keyframe seek per frame; reversed clips (source time decreases) still use
  random `getCanvas(t)`. `poolSize: 2` bounds VRAM. Each image layer draws through a manual contain-fit
  `drawImage`; flip via `ctx.scale`, opacity via `ctx.globalAlpha`. Letterbox bars, text overlays and
  burned subtitles (`fillText`) draw on top, every frame; `onProgress` carries a dev-visible elapsed-time
  label.
  Sound: every `soundPlan` entry is decoded once (`AudioBufferSink`, whole usable span) and scheduled into
  one `OfflineAudioContext` (48 kHz stereo) via `AudioBufferSourceNode.playbackRate = speed` (speed≠1
  SHIFTS PITCH — there is no time-stretch here) + a gain node for volume; a reversed clip gets its decoded
  channel data `.reverse()`d before mixing. A clip with no audio STREAM decodes to `null` (silent, not an
  error); a clip WITH a stream that fails to decode throws a LOUD `Error` naming the clip — `mixAudio`
  never catches-and-skips this.
  Codecs: `canEncodeVideo`/`canEncodeAudio` gate everything — a browser that can't make the requested
  codec/size gets a plain-words `Error`, never a silent wrong export. AAC (h264 path) falls back to
  `@mediabunny/aac-encoder`'s `registerAacEncoder()` when native WebCodecs AAC is missing (confirmed
  missing on this repo's Linux Chromium) — `npm i @mediabunny/aac-encoder@1.35.1` (pinned to mediabunny
  1.35; no other new deps). VP9 path uses Opus, no fallback needed.
  Media: a clip's `mediaKey` resolves through `resolveMediaUrl` (`@/lib/media-url-cache`) — the SAME
  resolver the rest of the bridge uses — before falling back to `clip.path`; a clip with neither throws
  naming the clip (never a silent skip, matches the house "loud errors" law).
  `signal: AbortSignal` is checked before each frame and before/through the audio mix; on abort the
  output is `cancel()`ed (never `finalize()`d) and a `WebExportAbortedError` is thrown — no partial file.

- `use-segment-runner.ts` `segmentWords(seg, withLook)` (2026-11-09) — the shot's prompt with its "@Name" mentions resolved
  (lib/bible-mentions, picks by id from `seg.mentions`): video = name + look + wardrobe, sound = name only; a name that
  names nothing → loud warning toast. Both `run` and `runSound` read it.
- VIDEO REFS (2026-11-09): `run` asks `shotReferencePlan(seg, names, count)` (segment-provider-pick.ts: pick → GRID cell →
  studio-bridge `videoReferencePlan`); takes → `mentionReferenceImages` pictures (picture, then wardrobe), capped at
  `plan.max` (overflow toasts the plan line) → `animate({referenceImages})` (clip-ai.ts) → /api/generate-video. SegmentCard
  shows `plan.line` under the prompt (`data-testid="video-ref-line"`) BEFORE Make it. Bible cards have no wire port — only
  @mentions bring a character to a shot.

## How it connects
Editor timeline → `timeline-sink.ts` → `useSegments` → `MuybridgeNodeGraph.tsx` cards.
`ltx-persist.ts` saves clips as `MediaKey`s (durable — never a blob URL).

## MUYB-EXPORT-PRORES (2026-11-07, review fix 2026-11-07 23:xx): ProRes broadcast master, exported on web
- `prores-export.ts` — PURE helpers, no DOM/ffmpeg import (unit tested, `src/__tests__/prores-export.test.ts`,
  25 tests). `buildProResFilterArgs(w,h,profile?)` (scale+alpha-pad+`format=yuva444p10le|yuv422p10le` depending
  on profile), `buildProResEncoderArgs(opts)` (`prores_ks`, `-profile:v` 0..5 from `opts.profile` — default
  `DEFAULT_PRORES_PROFILE` = 4 (4444) — PCM audio or `-an`, optional `trimStartSec`/`trimEndSec` placed AFTER
  `-i` for frame accuracy), `estimateProResBytes(durationSec,w,h,profile?)` (profile-scaled Apple ProRes
  white-paper target rates, scales by pixel count), `decideProResSplit(totalBytes,budgetBytes,sections,
  durationSec)` → `{split, unsplittable?, reason, perSection?}` — ONE decision fn the Export panel's warning
  text and the render loop both call so they can't disagree; `unsplittable:true` means refuse loudly, never
  silently truncate. `PRORES_HONEST_NOTE` = the owner's exact sentence, shown verbatim in the panel.
  `PRORES_PROFILES` = the 6-entry Proxy/LT/422/HQ/4444/4444-XQ table (`-profile:v` 0..5) used by both
  `ExportModal.tsx`'s picker and the encoder args. `assertEncodedOutput(code, bytes, label)` — review-fix
  helper: throws naming `label` on a non-zero ffmpeg exec code OR on empty/non-`Uint8Array` bytes; returns
  the bytes unchanged otherwise. `proresIntermediateSettings(settings)` — review-fix helper: returns
  `settings` with `quality` forced to `PRORES_INTERMEDIATE_VP9_MBPS` (the highest `renderTimelineWeb` VP9
  bitrate), every other field untouched.
- `prores-render.ts` — the ffmpeg.wasm ORCHESTRATION (not unit tested — DOM/ffmpeg-dependent, type-checked only).
  `renderTimelineProRes(input, range, manualSections, opts)`: per section, calls `directProResPlan` FIRST (no
  rendering yet). If `direct:true` it writes each SOURCE clip's bytes straight into ffmpeg.wasm (`resolveDirectClipUrl`
  — mirrors `web-export.ts`'s private `resolveClipUrl` exactly: `mediaKey` → `resolveMediaUrl` → `clip.path`) and
  calls `buildProResEncoderArgs({ concatInputs })` — ONE ffmpeg concat straight to `prores_ks`, no VP9 copy. If
  `direct:false` it falls back to the pre-existing VP9-intermediate path (`ensureMaster()` — lazy, built from
  `renderTimelineWeb` + `proresIntermediateSettings`, rendered AT MOST ONCE total and reused by every section that
  needs it, never once per section). Every section's `note` says plainly which path ran — `"Made straight from your
  clips."` or `"Made from a high-quality in-between copy because <reason>."` — joined with `decideProResSplit`'s own
  reason; never silent either way. Checks `decideProResSplit` BEFORE encoding anything and throws a loud `Error`
  naming the reason when even the smallest unit is still over budget — never starts a doomed multi-GB render.
  Every encode's `(code, bytes)` is run through `assertEncodedOutput` before the file is treated as done — a
  failed or empty encode throws instead of saving a 0-byte `.mov` behind "Export complete".
- `ExportModal.tsx` (vendor) — Format row no longer disables ProRes on web. ProRes picks a Range (`'whole'` |
  `'section'` — reads `selectActiveTimelineInPoint`/`OutPoint` | `'perShot'` — one `ProResSection` per V-track
  video clip, timeline order) AND a Profile (own `proresProfile` state, NOT `settings.quality` — owner rule:
  quality options visible everywhere, never lose a tool), shows the size estimate (profile-aware) + the honest
  note, and the web export branch of `handleExportVideo` calls `renderTimelineProRes({..., profile:
  proresProfile})` then `saveExport` once per returned file (through the authorship export door, same as
  H.264/VP9 — never a bypass).

## MUYB-EXPORT-PRORES-2 (2026-11-08): ProRes straight from source clips when the cut is a plain cut
- `prores-export.ts` additions (PURE, no DOM/ffmpeg, unit tested in `src/__tests__/prores-direct-plan.test.ts` +
  extra cases in `prores-export.test.ts`): `directProResPlan({clips, tracks, subtitles, letterbox}, {startSec,
  endSec})` → `{direct:true, pieces:[{clipId, srcStartSec, durSec}]}` or `{direct:false, reason}`. `direct:true`
  only when: exactly one VISIBLE video track has clips in range; every clip is plain video (no other visible
  type on top); clips touch end-to-end (gap tolerance `DIRECT_GAP_TOLERANCE_SEC` = 1/24 s); default
  speed/opacity/flip/reversed/effects; no subtitles/letterbox; `transitionAt`/`textLayersAt`/`activeLetterboxAt`
  sampled at each clip's start/mid/end (reused from `web-export.ts`, never re-implemented) all come back clean;
  and `soundPlan` carries exactly these clips' own audio at default volume/speed/non-reversed. Pieces are ordered
  by timeline START time and keyed by clip `id` — the SAME clips in a different array order produce an IDENTICAL
  plan (never array position). `buildProResEncoderArgs` extended with an optional `concatInputs: ProResConcatInput[]`
  (`{path, trimStartSec, durSec, hasAudio}`) — when given, delegates to `buildProResConcatArgs` (ffmpeg
  `-filter_complex` with per-input `trim`/`atrim`+`setpts`/`asetpts`, `anullsrc` silent padding when only SOME
  pieces have audio, then one `concat=n=N:v=1:a=0|1`) instead of the single-`-i` form; `input`/`trimStartSec`/
  `trimEndSec` are ignored when `concatInputs` is set. Still the ONE `buildProResEncoderArgs` — never a second
  hand-written arg list.
- `prores-render.ts`: see the updated `renderTimelineProRes` entry above — per-section direct-vs-intermediate
  decision happens BEFORE any rendering, so a cut that's a plain cut end-to-end skips the VP9 intermediate
  entirely (`ensureMaster()` never even called).
- Trap: `directProResPlan` must stay DOM/ffmpeg-free — it imports `resolveMediaUrl`'s SIBLING helper
  (`resolveDirectClipUrl` in `prores-render.ts`, a literal copy of `web-export.ts`'s private `resolveClipUrl`)
  only in the orchestration file, never here. If `web-export.ts`'s `resolveClipUrl` logic changes, update
  `resolveDirectClipUrl` in `prores-render.ts` to match (can't import it directly — it's module-private).
- **Review fix (2026-11-08): three holes in the direct concat path.** (1) `buildProResEncoderArgs`
  now REQUIRES `fps` when `concatInputs` is given (throws if missing/≤0) and the CONCAT video-leg
  filter chain appends `setsar=1,fps=<fps>` (never the single-input path's filter — that stays
  untouched). (2) every audio leg (real `atrim`/`asetpts` leg AND silent `anullsrc` leg) now ends
  in `aresample=48000,aformat=sample_fmts=s16:channel_layouts=stereo`, so a concat never mixes a
  real clip's own sample rate/channel layout against the silent-padding default. (3)
  `prores-render.ts` exports `probeClipHasAudioTrack(url, clipLabel)` — a mediabunny
  `Input`/`getPrimaryAudioTrack()` probe, the SAME pattern `web-export.ts`'s private
  `decodeClipAudioBuffer` uses, disposing the `Input` in a `finally` and throwing loudly (naming
  the clip) on a read error. `renderTimelineProRes`'s direct branch now sets
  `hasAudio: fileHasAudio && !clip.muted` — never `!clip.muted` alone.
  Traps: **Direct ProRes: audio presence comes from the file (mediabunny getPrimaryAudioTrack),
  never from clip.muted — AI clips often have no audio stream.** **Concat legs need setsar=1 +
  fps=<export fps> + one audio format, or ffmpeg refuses mixed clips.**

## TOOLS-A (2026-11-07): segment VERSIONS
- `src/lib/segments.ts`: `Segment.versions?: SegmentVersion[]` + `currentVersionId?`. `SegmentVersion
  {id, takeIndex, mediaKey, name, madeBy, at}`. Pure fns: `addSegmentVersionEntry(seg, entry, original?)`
  (adds + makes current; synthesizes "Original" as version 0 the FIRST time, from the caller-supplied
  snapshot), `setCurrentSegmentVersion(seg, versionId)` (null = not found), `segmentVersionsNewestFirst(seg)`.
- A version rides on the clip's asset's OWN `takes[]` — `takeIndex` is the identity into `takes[]`,
  EXCEPT `takeIndex === -1` which means "the Original" (the asset's base `path`, before any take
  existed — not addressable in `takes[]` at all). This reuses the take system so versions persist
  through ltx-persist's existing per-take `MediaKey` map for free — no new parallel media store, no
  ltx-persist.ts changes needed.
- Doors (`muybridge-handle.ts`, all identity-by-id): `addSegmentVersion(segmentId, {mediaKey, name,
  madeBy})` (async) — the ONE door every tool/menu/AD calls to land a result; `setSegmentVersion(segmentId,
  versionId)` — switch which one is showing; `putSegmentVersionOnTrackAbove(segmentId, versionId)` (async)
  — copies onto a new clip on a free video track, segment's own clip untouched.
- Registered appliers (editor-side, null when Muybridge is closed → doors return a loud `ok:false`,
  never a silent/black clip): `registerSegmentVersionApplier` + `registerSegmentVersionSwitcher`
  (`use-clip-ai.ts` — resolves a MediaKey via `getMediaUrl`, `rememberPathKey` + `pinAssetPath` +
  `actions.applyGeneratedTake`/`actions.setClipTakeIndex`), `registerVersionTrackAboveCopier`
  (`MuybridgeCanvasBridge.tsx` — `pickVideoTrack` finds a free video track, `actions.addTrack('video')`
  if none, `actions.insertAssetsToTimeline`).
- UI: `muybridge-version-badge.tsx` → `<VersionBadge seg={seg}/>`, rendered inside the shot box by
  `SegmentLayer.tsx` (vendor, one import + one render line, same pattern as `KeyframeMarkers`). No
  badge at all when `versions.length <= 1`. Menu = newest-first, thumbnail, current marked, click =
  switch; "Put this version on a track above" per row; "Show its tool on the canvas" disabled (TOOLS-B).
- **TOOLS-H4 (2026-11-08):** the AD now actually calls the "every tool/menu/AD calls" doors above —
  `sendToolCardToTimeline`/`listClipVersions`/`setClipVersion`/`putClipVersionAbove` in
  `src/lib/assistant-director/ad-muybridge-tools.ts` call `sendFinishingCardToTimeline`,
  `segmentVersionsNewestFirst`, `setSegmentVersion`, `putSegmentVersionOnTrackAbove` directly — no AD-only
  copy. `listClipVersions` is read-only (`reads: true`); the other three are change-checked by re-reading
  the live `useSegments` store (`ad-change-check.ts`).
- **TOOLS-M1 (2026-11-08):** `sendToolCardToTimeline` now also handles a `merge` card kind by
  calling `sendMergeResultToTimeline` (`merge-card-run.ts`) — same ONE-ACTION-TWO-DOORS pattern as
  Grade/finishing. Matte still has no Send button and stays refused.

- **TOOLS-H11 (2026-11-08): the AD-started run and the card's own "Make it" now share ONE
  in-flight lock, so the AD can never trigger a second paid job on a card already cooking.**
  `finishing-card-run.ts` owns a module-level, IN-MEMORY-ONLY registry (`markCardRunning`/
  `clearCardRunning`/`isCardRunning`/`subscribeCardRunning`, a `Set<cardId>` + listener `Set`) —
  never stored on card data or the project store, so a reload can never leave a stale "making"
  badge. `runFinishingCard`/`resumeFinishingCard` check `isCardRunning(cardId)` FIRST and bail
  `{ok:false, error:'<Name>: already being made — wait for it (no second charge).'}` WITHOUT
  calling `updateCardData` or submitting anything; otherwise they `markCardRunning` before the
  first await and `clearCardRunning` in a `finally` (covers both a landed result AND a thrown
  error). `matte-card-run.ts`'s `runMatteCard`/`resumeMatteCard` import the SAME three functions
  from `finishing-card-run.ts` (never a second registry). `grade-card-run.ts`'s `runGradeCard`
  checks `isCardRunning` FIRST and bails the same way, but only `markCardRunning`s itself on the
  EXACT-engine branch — the AI branch delegates straight to `runFinishingCard(GRADE_CARD, …)`,
  which does its OWN mark/clear; marking twice for that branch would make `runFinishingCard` see
  its own card as already running and falsely refuse itself. Proof:
  `src/__tests__/finishing-card-in-flight.test.ts` (mark-during-run, clear-on-error,
  second-call-refused-one-submit, different-cards-dont-block).

- **A tool card's resume catch must KEEP `pending` — clearing it on a thrown poll error loses a
  billed job.** `resumeMatteCard`'s catch used to send `pending: undefined`, so a mere network blip
  during a poll wiped the paid job's jobId/resumeToken forever. KEEP `pending` on a throw; clear it
  ONLY when a result actually lands.
- **A pending tool card needs a re-poll (timer + Check again); a mount-only poll leaves it stuck
  until reload.** `MuybridgeMatteNode` only resumed once on mount — a job still cooking past that
  one poll was never checked again until the page reloaded. Fix: a "Check again" button (nodrag)
  in place of the disabled Make it while `d.pending`, PLUS a 15 s `setInterval` re-poll (gated by
  `shouldPollMatte` so it never fires while a poll is already in flight), cleared on unmount / when
  pending clears. Never call the run function while pending — that bills a SECOND job.
- **TOOLS-H12 (2026-11-08): the SUBMIT call's OWN internal poll loop can throw and lose a billed
  job — this is deeper than the resume-catch trap above.** `run-bridge-job.ts`'s `runBridgeJob`
  submits, then loops polling itself (used by the FIRST `runFinishingTool` call, before the card
  ever has a `pending` handle to fall back on). A page nav / ECONNRESET / laptop sleep aborting
  that loop's OWN `postBridge({mode:'poll'})` used to reject the WHOLE `runBridgeJob` promise,
  which threw straight through `runFinishingTool`/`runFinishingCard`'s catch — `pending` is only
  ever written from a SUCCESSFUL `{pending:true}` return, so a thrown submit NEVER got a chance to
  record `jobId`/`pollToken` anywhere; the already-billed fal job was gone with no trace (a real
  Upscale job on fal came back COMPLETED after a `checkOnly` said "no kept job remains"). Fix: the
  poll loop's `postBridge` call is now in its own try/catch — any throw that is NOT a
  `BridgeJobFailedError` (a GENUINE maker-reported terminal failure) degrades to the same
  `{pending}` shape the deadline-exceeded branch already returns, carrying the jobId/pollToken
  already known from the submit. `matte-card-run.ts`/`grade-card-run.ts`/`finishing-card-run.ts`
  needed NO changes — they all funnel through this one `runBridgeJob`, so the fix is in ONE place.
  Proof: `src/__tests__/tool-card-pending-survives-unmount.test.ts` (submit survives an aborted
  internal poll, a resume-time `AbortError`/`TypeError` also keeps `pending`, a simulated
  unmount+reload with brand-new deps still resumes and lands via `putMediaToBin`, exactly ONE
  submit call across the whole lifecycle; a real `BridgeJobFailedError` still clears `pending`).
- **TOOLS-H12b (2026-11-08): the submit-time save, plus confirmation that `updateCardData` reaches
  the SAVED canvas, not just an unmounted React Flow instance.** TOOLS-H12 above fixed a THROWN
  poll; it did NOT fix the plain case — a job submitted fine, then the user changes page/reloads
  while `runBridgeJob`'s poll is still happily running in memory (no throw at all) — nothing wrote
  `pending` to the card until that whole call eventually RETURNED, up to 10 minutes later (the real
  loss: fal job `01a1bcf9`). Fix: `run-bridge-job.ts`'s `RunBridgeJobOptions.onSubmitted?(p)` fires
  right after the submit leg gets a `pollToken`/`jobId`, BEFORE the first poll — one `pendingInfo()`
  helper builds the shape for `onSubmitted` AND all 3 `{pending:true,...}` return sites so they can't
  drift. `finishing-tool.ts`'s `onPending?` forwards it (`pollToken`→`resumeToken`);
  `finishing-card-run.ts`/`matte-card-run.ts` ALWAYS pass `onPending: p =>
  deps.updateCardData(cardId, {pending:p, error:undefined})` — not conditional on anything.
  `grade-card-run.ts`'s AI-engine branch delegates to `runFinishingCard` and gets this free;
  `merge-card-run.ts` has no async paid-job call at all (grepped `runBridgeJob|runFinishingTool`,
  0 matches). Double-landing: a card that remounts while the ORIGINAL run is still polling in the
  SAME TAB is already covered by TOOLS-H11's in-flight registry — `runFinishingCard`/`resumeFinishingCard`
  both check `isCardRunning(cardId)` first and refuse a second entry (see `MuybridgeFinishingNode.tsx`/
  `MuybridgeMatteNode.tsx`'s mount-resume effects, which both call through `resumeFinishingCard`/
  `resumeMatteCard`) — no new guard needed, just confirmed the existing one covers this path too.
  Canvas-save check: `updateCardData` → the card-run deps' `setNodes` call IS the live
  `MuybridgeNodeGraph.tsx` component's own React state (`nodesRef`/`nodes`), which its existing
  debounced autosave effect (search `canvasWiring`/`useProjectStore` in that file) already persists
  into the project store's `canvasWiring` on every change — the SAME store a reload reads. So as
  long as the tool card's OWNING `MuybridgeNodeGraph` instance is still mounted (an in-app route
  change within VPB, not a full page reload), the `onPending` write already reaches durable storage
  with no extra plumbing. The one residual gap (pre-existing, not created or claimed fixed here): if
  the WHOLE `MuybridgeNodeGraph` unmounts before `onSubmitted` fires, the write targets component
  state that no longer exists and is lost — a genuine full page reload has the same character (all
  JS memory, including this write, is gone), which is exactly why resume reads the LAST SAVED
  `pending`, not a live write, on the next mount. Tests: `tool-card-pending-survives-unmount.test.ts`'s
  2 new cases (poll that never returns — pending lands before the call returns, reload+resume lands
  once; original run in-flight — resume refuses with zero extra network calls).
- **A version's "Original" is `takeIndex: -1`, not `takeIndex: 0`** — but `takeIndex` is ONLY a hint now
  (TOOLS-A review fix, below); `takes[]` only ever holds take 1+ (the generic `TakeSwitcher`'s own `n<1`
  guard proves this) — the base/original media lives on the asset's `path`, outside `takes[]` entirely.
  `setClipTakeIndex(clipId, undefined)` is how the editor shows "the original" again. Reusing
  `TakeSwitcher` directly for version switching would reject `-1` as out of range and the Original would
  be unreachable from the badge menu.
- **TOOLS-A review fix — a version's identity is its `mediaKey`, NEVER its `takeIndex` (house law: id,
  never array position).** Deleting an earlier take (vendor `editor-actions.ts`'s
  `asset.takes.filter((_, i) => i !== n)`) shifts every later take's index, so a version's stored
  `takeIndex` can go stale the moment ANY take before it is removed. `SegmentVersionSwitcher`
  (`use-clip-ai.ts`'s `registerSegmentVersionSwitcher`) resolves by MEDIA KEY at switch time — base key
  first (`liveMediaKeyFor(clip.asset?.path, ...)` match → `setClipTakeIndex(clipId, undefined)`), else
  `findTakeIndexForMediaKey(asset.takes, mediaKey, keyForPath)` (pure helper, `src/lib/segments.ts`) over
  the CURRENT `takes[]` — never the stored index. No take holds the key anymore → loud `ok:false`, never
  a silent wrong-take swap. `takeIndex` stays on `SegmentVersion` only as a cosmetic hint; nothing may
  branch on it to decide which media to show.
- **"Original" must record what the clip REALLY showed, not a guess at the asset's base media.**
  `addSegmentVersion`'s first-ever snapshot reads `getClipKeyReader()(clip.clipId).mediaKey` — and that
  reader (`MuybridgeCanvasBridge.tsx`'s `registerClipKeyReader`) must itself resolve the clip's CURRENT
  picture: the take at `clip.takeIndex` when one is set, else the base asset path. Reading only
  `clip.asset?.path` there (ignoring `clip.takeIndex`) is exactly the bug Axon's review caught — a clip
  showing take 2 the first time a tool ran got an "Original" badge that silently meant "the base media,"
  disagreeing with what was on screen. No durable key at all (clip never saved) → `addSegmentVersion`
  returns `ok:false` ("This clip isn't saved yet…") BEFORE calling the applier — never a version with no
  Original to fall back to.

- **A card with no `mediaKey`-ish field on `node.data` is NOT "nothing wired" — check the KIND
  before trusting a plain field read (TOOLS-B1 review fix, hole 1).** `merge-card-run.ts`'s
  `mediaKeyOfNode` only ever read `data.mediaKey/croppedMediaKey/videoKey(/resultMediaKey)` — a
  segmentNode (shot) and a cardNode (storyboard) carry NEITHER; their picture lives elsewhere
  entirely (the segment's current clip via `clipId`→`getClipKeyReader()`; `project.shotRows[]`
  by `shotRowId`). Reading only the plain fields always read those two kinds as "no clip",
  surfacing "needs a foreground clip" even when a shot WAS wired. Fix: inject a
  `clipKeyOfNode(nodeId)` resolver into the pure runner (`MergeCardRunDeps`) that the CARD
  supplies from the real per-kind readers — never duplicate those readers inside the pure module.

- **Media elements never load in a hidden tab — never await a `<video>`/`<audio>`/`<img>` event
  without a timeout (MUYB-E4).** Chromium defers media loading when `document.visibilityState ===
  'hidden'`, so `onloadedmetadata`/`decode()` can hang forever with no error — a voice/music/SFX
  shot stayed on `generating` forever, billed, with no toast (breaks the loud-errors law). Wrap any
  such wait in `withTimeout` (clip-ai.ts); better yet, measure from a blob already in memory
  (`decodeAudioData`) instead of a DOM media element at all.
- **Voice engine allow-list** (`voice-pick.ts`): a new voice engine must be added to
  `KNOWN_VOICE_PROVIDERS` or `preferredProvider` silently becomes `undefined` and the server
  falls back to "best available" (Eleven v3) even though the shot/Properties pick says otherwise.
- **The web shim's `onX(cb)` must RETURN an unsubscribe function** (`electron-runtime-shim.ts`). It once returned
  undefined, and the vendored editor's effect cleanup (`unsubscribe()`) crashed Muybridge with "unsubscribe is not a
  function" when the AD opened it. Pinned in `muybridge-electron-shim.test.ts`.
- **The shared jsdom test setup (`src/__tests__/muybridge-autosave.setup.ts`) stubs a GENERIC
  `globalThis.electronAPI` proxy for EVERY DOM test, before yours runs.** `isElectronShim()` reads it as
  "real Electron" (it isn't marked), so any test of web-only behaviour must `delete
  (window as any).electronAPI` in `beforeEach`/`afterEach` first — otherwise `isElectronShim()` silently
  reads `false` in every jsdom test and the web branch never runs.
- **6a-2: ProgramMonitor's pure selection functions are IMPORTED, not re-derived (never hand-roll
  the active-clip/dissolve/compositing-stack rule a second time).** `getTopVisibleClipAtTime`,
  `getDissolveAtTime`, `getActiveTextClips`, `getActiveLetterbox`, `getCompositingStack`,
  `getClipTargetTime` were module-private in `ProgramMonitor.tsx` — the ONLY vendor edit was adding
  the `export` keyword to each (plus `DissolvePair`/`ActiveLetterboxState`), zero logic changes. If a
  future upstream pull drops these back to private, `web-export.ts` fails to compile immediately
  (tsc catches it) — re-add the `export` keyword, do not reimplement the logic locally.
- **A `WebExportClip` with no `.source` degrades gracefully, it never crashes.** `stubTimelineClip()`
  builds a neutral `TimelineClip` (no transitions, no color correction, no letterbox/textStyle) so
  every ProgramMonitor function the engine calls has something real to read — this is what keeps the
  original 6a tests (clips built with the `clip()` test helper, no `.source`) passing unchanged.
- **`getClipEffectStyles`'s `style.clipPath` IS the wipe clip-rect** — don't call `getWipeClipPath`
  separately and re-derive the rect from scratch; `getClipEffectStyles` already calls it internally
  and returns the CSS `inset(...)` string. `parseInsetRect` only parses that string into `{x,y,w,h}`
  for `ctx.rect().clip()` — it is a generic CSS parser, not a copy of the wipe math.
- **`WebExportClip.type` had to widen from `'video'|'image'|'audio'` to also include `'text'|'adjustment'`
  (6b) so `toWebExportInput` can carry those clips for 6a-2 — check `layersAt`/`audioPlan`'s type guards
  still read correctly (they do: both filter by explicit literal, a wider union is safe) before widening
  a shared type like this again.**
- **`ExportModal.tsx` (vendor fork) importing `@/...` aliases directly is ALREADY the norm here**
  (`editor-store.tsx` imports `@/lib/undo/undo-order`) — don't invent a bridge-door indirection for this
  file; wire `renderTimelineWeb`/`saveExport`/`toWebExportInput` straight in, matching existing precedent.
- **`clip.volume` is 0..1 (`el.volume = clip.volume`, `?? 1` fallback everywhere it's read), despite the
  zod schema's stale `.default(100)`** — never scale it; pass it straight through to `WebExportClip.volume`.
- **`insertAssetsToTimeline` with a `startTime` OVERWRITES — it does NOT ripple (2026-10-26).** Its cursor is
  `startTime ?? activeTrackStartTime(...)`, then it ends with `resolveOverlaps([...clips, ...inserted], insertedIds)`
  — so a clip crossing the insert point is right-trimmed, never pushed. That is why Insert mode is NOT
  `insertAssetsToTimeline({startTime})`; `send-to-timeline.ts` calls the editor's OWN `splitClipsAtTime`
  (`views/editor/editor-actions.ts`) at the playhead, THEN shifts every clip now at/after it. Omitted `startTime`
  (append at track end) IS safe and is what `addToTimeline` uses.
- **A React Flow edge must point at a port the card RENDERED at mount (audit 2026-10-25).** Both known
  "no … handle" errors come from writing the edge in the same commit the node is born, before the port is
  rendered. **FIXED for the picture cable (t_ae17bfe7):** auto picture edges target `image-out`, and
  `MuybridgeImportNode` now renders ALL its handles UNCONDITIONALLY (never gated on `showMedia`) — so the
  card born from a `imageUrl: null` picture key already has the port. See the vpb MAP trap + proof
  `src/__tests__/muybridge-import-node-handles.test.tsx`. **CLOSED for the sound cable (t_50fc8b6f):**
  `nodeKindFromType` now returns `'sound'` for a `'soundNode'`, and `SegmentCard` mounts the green
  `audio-in` target on both shot kinds — so the sound→shot rule writes a port that really exists. The
  two `it.fails` in `src/__tests__/muybridge-e2e-audit-gaps.test.ts` are now plain passing tests; the
  render + link proof is `src/__tests__/muybridge-sound-cable.test.tsx`.
- **Never hand-roll a split — call `splitClipsAtTime` (2026-10-26).** A home-made split kept the head's old
  `trimEnd` and gave the tail `linkedClipIds: []` (video+audio pair broken). `splitClipsAtTime(state, ids, t)`
  fixes `trimEnd`/`trimStart` AND re-links BOTH halves of a video+audio pair; it only splits a clip whose
  `time - startTime` is in `(0.1, duration-0.1)`, so a clip merely touching `t` is left whole. Overwrite =
  split at the block START and its END, then drop ONLY the pieces fully inside — never a whole-clip delete for
  a partial overlap (that shipped as "10 s clip, 1 s overlap → 9 s silently lost").
- **Never cache the plan across the Overwrite question (2026-10-26).** `sendShotsToTimeline` computes the plan
  TWICE when an Overwrite asks: the first names what would be covered for the sentence the user reads, the
  second (taken AFTER the awaited answer) is what gets written. Writing the first plan lands clips against a
  timeline that may have moved while the box was up — and can drop a clip the user just dragged. Re-plan after
  every `await` before a write.
- **A refusal must not cost an undo step (2026-10-26).** The door returns `{ok:false, reason}` and calls
  `apply` ZERO times — no history step, so Ctrl+Z still undoes the user's LAST real edit, not a no-op. Only a
  successful send writes, and it writes ONCE (`loadEditorDocument` through the editor store = ONE step).
- **Cloud vs local compare uses the cut's own savedAt — never Date.now() at sync time (reopen restored every
  time).** `syncMuybridgeCut` (project-store.ts) stamps `muybridgeCut.savedAt` from the cut blob's OWN
  `savedAt` field (fallback `Date.now()` only when the blob carries none) — a fresh clock taken a few ms
  after `saveLtxProject` stamped the local copy made the cloud copy look newer on EVERY reopen (false
  "restored from the cloud" toast + a duplicate history-ring entry each open). `reconcileCloudMuybridgeCut`
  restores the CUT only when `cloud.savedAt` is STRICTLY greater than the local `Saved.savedAt`. Tests:
  `src/__tests__/muyb-cloud-step2.test.ts`.
- **The cut and the shots are TWO INDEPENDENT restores in `reconcileCloudMuybridgeCut` — never gate one
  behind the other's clock (MUYB-CLOUD fix 2).** It used to bail the WHOLE function on one
  `cloud.savedAt > localLtxSavedAt(...)` check before ever looking at the shots half — so "another
  computer" (only `st:segments:<pid>` removed, `st:ltx-project:<pid>` untouched and still current) never
  got its shots back: the cut compare said "not newer", and the function returned before the segment-count
  compare ever ran. The cut restores on its own clock; the shots restore on their own count compare
  compare (`segs.length < localCount`) with NO dependency on whether the cut was newer. Also promotes an old
  project (saved before MUYB-CLOUD step 1, so `project.muybridge.clipCount` was never written) to real via
  `markProjectHasWork` on every reopen that carries a cloud cut with clips — idempotent, no-ops once the
  count matches. Tests: `src/__tests__/muyb-cloud-step2.test.ts` ("FIX 2" cases).
- **The shots have their OWN save-time clock, `segmentsSavedAt` — never piggyback their freshness on
  the cut's `savedAt` or on a raw count compare (MUYB-CLOUD fix 3).** The old rule
  (`segs.length >= localCount` wins) let a stale-but-equal/bigger cloud copy clobber a newer local edit.
  Now: segment-store's `save()` stamps `localStorage['st:segments-saved-at:<pid>'] = Date.now()` on every
  save (read back via `localSegmentsSavedAt`, exported) and passes that SAME timestamp as
  `segmentsSavedAt` into `syncMuybridgeCut({segments, segmentsSavedAt})` → `project.muybridgeCut.segmentsSavedAt`
  (project-store.ts; carries over untouched on a cut-only sync, same pattern as `segments` itself).
  `reconcileCloudMuybridgeCut` restores the shots only when local is missing/empty OR
  `cloud.segmentsSavedAt` is STRICTLY newer than `localSegmentsSavedAt(projectId)` — fewer cloud shots than
  local still never win, regardless of either clock ("never fewer-over-more stays"). Tests:
  `src/__tests__/muyb-cloud-fix3.test.ts`.
- **Capture the block start BEFORE the build loop (2026-10-26).** The loop that lays the new clips advances its
  `cursor`; reading `cursor` afterwards gave the END of the new block, so Insert/Overwrite split at the wrong
  time (covered stayed `[]`). `send-to-timeline.ts` keeps `blockStart` = the playhead (or the computed 'end'
  point) before the loop.
- **A timeline clip's `asset.path` is a display URL, never a MediaKey (house law).** The planner sets
  `path = shot.media.url` and returns `rememberKeys: {assetId, mediaKey}[]` for the caller to hand to
  `rememberAssetMediaKey` — putting the key in `path` breaks playback (the same bug as the shot card).
- The vendor's `createTimelineClipFromAsset` / `activeTrackStartTime` / `resolveOverlaps` are module-PRIVATE in
  `editor-actions.ts` (no `export`) — you cannot import them. `send-to-timeline.ts` keeps its own small
  `clipFromAsset` mirroring the same field set (same `DEFAULT_COLOR_CORRECTION` from
  `@ltx-editor/types/project-model`). Also remember `useEditorActions()` auto-exposes every *exported*
  reducer — keep a non-reducer helper unexported or it lands in the action bag.
- `useEditorActions()` (vendor `editor-store.tsx`) auto-exposes EVERY exported reducer in `editor-actions.ts` as a
  void action — a new `export function` is callable as `actions.<name>(...)` with no registration step. Keep helpers
  that are NOT state→state reducers (`fileHasAudio`, anything returning `{state, linked}`) unexported, or they land
  in the bag as confusing void actions.
- ONE unlink door: `unlinkPictureOfShot` in muybridge-handle.ts. A bot once added a copy in StoryTownMenuItems.tsx — never re-add one; menus import the handle.
- **ADD, NEVER OVERRIDE: the new-track door is the ONE way to add a track for the AD (2026-10-23).** The editor's
  own `actions.addTrack(kind)` is auto-exposed by `useEditorActions()` but returns VOID, so the track id is read
  back by diffing the timeline before/after (never "the last track" — the editor may insert in another order).
  The AD tools ask `getTrackAdder()` and never touch `editorModel.timelines` themselves. A suite that drives
  `makeSegment`/`makeShotAtEnd` MUST register a stand-in door (the real bridge registers one while Muybridge is
  mounted) or the tool fails loudly with "Muybridge is not open" — see `__tests__/ad-add-never-override.test.ts`.
- The AD's model words must be the CARD FOOT's words (AD-6, 2026-10-23). `shotModelName` used to carry its
  own copy of the default-pick logic and returned the placeholder `'best available'` for an unpinned shot —
  so `readTimeline`/`showShot` named a different model than the card foot showed. It now calls the SAME
  `chosenModel` + `plainModelName` in `@/lib/capability-map` the card's `useSegmentPlan.chosen` uses.
  Never reintroduce an AD-only model-name copy, and never a placeholder word for "no pick".
- Sound un-link is `unlinkShotsOfClip` (StoryTownMenuItems.tsx): it reads the canvas wires from
  `segment-wired-store` and hands them to `unlinkShots`, so the shot's job re-derives (a2v →
  FLF/i2v/t2v) and its pick is dropped when the new job can't use it (`pickAllowsJob`,
  `keepModelPick`). Never un-link by just setting `soundUnlinked` — the card would keep a2v.
- **A still-running take must speak the MODEL's name, not a code id (t_1af3bf72).** `resumePending`
  (use-segment-runner.ts) used to toast/record `pendingJob.manifestId` ("fal-minimax") straight to the
  director. `run()` now also saves `provider.name` as `PendingTakeJob.engineName`; every pending-job toast
  and `takeSettings` call reads it through `pendingEngineName(pj)` (exported, pure — tests it never returns
  the manifestId). The timeline-open check also moved BEFORE the poll/download in the same fix: check
  `tl.id === seg.timelineId` first, or a closed project keeps polling+downloading every 15 s sweep for nothing.
- `src/vendor/ltx-editor/` is a FORK: edit through this bridge; keep vendor diffs tiny.
- `seg.keyframes` is the WHOLE picture list (first + last + the rest), never just the extras: adding
  first/last on top of it wrote DUPLICATE pictures (AD-4). Read `keyframes` when it is non-empty; only fall
  back to `[firstKey, lastKey]` on a shot with no run. Dedupe by MediaKey, never by position.
- **Occupancy = the WIRES, never `seg.firstKey`/`seg.lastKey` (AD-8, 2026-10-23).** A music-linked shot
  keeps `audio-to-video` (the sound wins) and its pictures live ONLY on the canvas wires — nothing copies
  a wire back into the panel slots, so they read empty forever. Reading them made `slot:'keyframe'`
  ("add a picture") fall into `'last'` and REPLACE the picture already wired there (live bug).
  `setShotPicture` now asks the CANVAS: `readCanvasShotPictures(segmentId)` →
  `{first,last,more,keys,count,dups}`, registered by `MuybridgeNodeGraph` via `registerCanvasPictureReader`
  (null when Muybridge is closed). Only the frame-slot occupancy is wire-first; the segment's own
  first/last/keyframes stay a fallback for a shot with no card/wires (the panel's own slots), deduped
  against the wires. Tests: `__tests__/ad-add-keyframe-appends.test.ts`.
- **A test that registers the canvas door must reset it first (AD-8).** The wirer+reader live on
  `globalThis` for the whole vitest worker, and a sibling file registers its own at module scope — so a
  door imported LAZILY at call time (`setShotPicture` is always imported this way) can drive the OTHER
  file's canvas. `resetCanvasPictureDoor()` clears both; register at module scope, then import the door
  inside the tests.
- **The AD's timeline reorder is NOT its own copy (t_40cabfd0).** `setTimelineOrder` (ad-muybridge-tools)
  only asks the registered door (`getTimelineOrderSetter`) — the panel's `applyTimelineOrder` → the pure
  `applyTimelineRequest`. A tool that reorders by writing the store or by its own splice is the bug this
  card fixed. A test that drives it MUST register a stand-in door (the real one is registered while
  Muybridge is mounted) or the tool fails loudly with "Muybridge is not open" — see
  `__tests__/ad-timeline-order.test.ts`.
- THE CANVAS IS THE ONE TRUTH about what is plugged into a shot (AD-5, 2026-10-23). `MuybridgeNodeGraph`'s
  wiring pass rebuilds `seg.keyframes` from the WIRED pictures, so a picture written straight onto a segment
  (no picture node, no edge) is WIPED on the next pass — the AD said "Keyframes", the card went back to
  "First & Last Frame". ANY new door that sets a shot's pictures must wire through `getCanvasPictureWirer()`
  (i.e. call `setShotPicture`), never touch `firstKey`/`lastKey`/`keyframes` directly.
- `setKeyframe` returns the list UNCHANGED when it is already full (a silent no-op) — so a full
  picture run must be refused at the door (`{refused:'full'}`, MAX_KEYFRAMES=10), never left to it.
- **A picture KEY is a durable MediaKey — never a display URL (AD-9, 2026-10-23; house law).**
  `pictureKeyOfNode` (MuybridgeNodeGraph, private) is the ONE resolver both the wiring pass and the
  reader use; it reads `mediaKey` / `croppedMediaKey` / `videoKey` (+ per-frame `extractedFrameKeys`)
  and returns `undefined` for a URL-only node. It must NEVER read `approvedImageUrl` / `imageUrl` /
  `croppedUrl` — those are `blob:` and change every reload (live bug: `readShotPictures` returned
  `{first:"blob:http://localhost:3000/…"}` so the door couldn't recognise the picture it had just
  wired). `pictureKeyFromArgs` refuses a `blob:`/`data:` key on both paths. Tests:
  `__tests__/ad-picture-keys-durable.test.ts`.
- **The card's OWN ports decide what is wireable (AD-9 BUG B).** `SegmentCard` renders
  `pictures`/`prompt` (and the legacy `first`/`last`/`more` readers) ONLY when `!sound` — a
  music-linked (Audio to Video) shot has just
  its `pictures` picture port. (The `chain` port went with the chain — t_2f9dcdbe.) So `setShotPicture` refuses `last`/`keyframe` on a sound-linked shot
  (`{refused:'no-port'}`), and the AD tool answers with the plain line "This shot is linked to music,
  so it takes only one picture — unlink the music to add a last picture or keyframes." NEVER invent
  a `last`/`more` port on an A2V card.
- **Every wire is VERIFIED, never assumed (AD-9 BUG B).** `CanvasPictureWirer` returns
  `CanvasPictureWire | null`; the canvas wirer reads the wire back through the SAME picture reader and
  rolls the node+edge back (returns `null`) when it didn't stick, and `setShotPicture` re-reads too
  (`{refused:'dropped'}`). A wire that vanished must never be reported as "it's the last frame now".
  The reader body lives ONCE (`readShotPicturesNow` + `readCanvasShotPicturesRef`) so the registered
  reader and the wirer's read-back cannot disagree.
- Vendor code CANNOT import `@/…` aliases. Anything the editor needs from Story Town goes
  through a bridge module here (see `views/editor/segment-selection-bridge.ts`, registered by
  `MuybridgeCanvasBridge.tsx`); it must be a safe no-op when nothing is registered.
- Durable media only — `putMediaToBin` + `MediaKey` (a blob-only URL is a shipped-3× bug).
  A keyframe marker's thumb obeys the SAME rule: `segment.keyframes[].key` is a MediaKey and
  `blob:`/unresolved renders nothing (KF-4).
- Keyframe markers (KF-4) live in the vendor `SegmentLayer.tsx` but ride the app's own helpers —
  the px↔seconds mapping is `keyframePx`/`keyframeAtFromPx` (`@/lib/segments`), and the drag commits
  through `useSegments.update(id, {keyframes: setKeyframe(...)})` = one undo step. Bounds and the
  10-picture cap are `setKeyframe`'s; never re-derive them in the UI.
- **THE WIRES ARE THE ONE TRUTH about a card's PORTS (AD-10, 2026-10-23).** `MuybridgeNodeGraph`'s
  wiring pass re-derives `firstKey`/`lastKey`/`keyframes`/`job` from the wires, through the shared
  pure `canvasFieldsFromWires` (`@/lib/segments`) → `jobFromInputs`, for every shot that HAS a card
  on the canvas. An ORPHAN write (a `lastKey`/`firstKey` with no picture node and no edge behind it —
  e.g. a `lastKey` put straight on the segment before AD-5) is DROPPED, so it can never keep a wrong
  "First & Last Frame" foot line while only one picture is wired (live shot-4 bug). A shot with NO
  card keeps its own panel fields — there is no wire to read. Legitimate direct writes (Properties
  slots, Create shots, a picture dropped on a shot box) survive because the canvas AUTO-WIRES them
  (`edge-auto-pic-*`), so they ARE wires. Never re-add a copy of this derivation: the pass, the AD
  door and the tests all call `canvasFieldsFromWires`. Tests: `__tests__/ad-kind-not-unchanged.test.ts`.
- **The AD door and the canvas pass must never disagree on a shot's kind (AD-10).** The AD's
  `setSegmentPicture` used to read the kind from `setShotPicture`'s `res.job`, which is taken a tick
  BEFORE the wiring pass runs — so a real First & Last → Keyframes change still said "Its kind is
  unchanged." It now derives the kind from the CANVAS WIRES through the SAME `canvasFieldsFromWires`
  → `jobFromInputs` rule the card foot uses and says the card foot's own words (`TOOL_NAME ??
  JOB_LABEL`). Never report a shot's kind from a pre-pass snapshot again. (The `chained` read and
  the chain itself are GONE — t_2f9dcdbe; a chained card is now impossible.)
- **Export a frame, don't chain (t_2f9dcdbe).** The CHAIN was removed. `muybridge-handle.ts` owns the
  ONE door `exportShotFrame(segmentId, which)` ('first' | 'last') + its `registerCanvasFrameExporter` /
  `getCanvasFrameExporter` pair: the shot card's right-click menu AND the AD's `exportShotFrame` tool
  (ad-muybridge-tools) both call it. It throws LOUDLY when Muybridge isn't mounted, returns `null` when
  the shot has no clip video. The canvas registers the body: reads `savedClipMedia`, draws ONE frame at
  FULL res (`captureFrame`), saves it with `putMediaToBin` + `MediaKey.frameExport` (never a blob: URL),
  and places an `importNode` picture card next to the video — FIRST frame to the LEFT of the shot card,
  LAST frame to the RIGHT, each offset by the card's real 460px width so nothing overlaps. Old projects
  carrying `chainFrom`/`chained` still OPEN — the fields are simply ignored, never read.
- **A shot's KIND has ONE door — `pickShotJobFor` (t_4213c193).** The card's job menu, the Properties
  panel's job row and the AD's `setShotFormat` job option ALL call it; it writes `{ job, jobPicked:true }`
  and REFUSES a job the shot's `modelPick` can't make with `cantMakeReasonAt` (the card's greyed-row
  sentence). Never write `job` straight onto a segment from a UI handler or an AD tool — that bypasses the
  model check and the `jobPicked` flag, so the canvas wiring pass would snap the kind back. A refusal is
  `{ ok:false, reason }` — an AD tool returns it as `{ ok:false, message }`; never a silent write.
- **Arrange the canvas — ONE function, three doors (t_77f9784f).** `muybridge-handle.ts` owns
  `registerCanvasArranger` / `getCanvasArranger` / `arrangeCanvasNow(inputsAbove)` (no preset since 2026-11-13); the
  canvas registers its own arranger on mount (it owns `nodes`/`setNodes`, the measured sizes and
  the zoom-to-fit). The Arrange button/▲▼ (the `muybridge:menu` bus), the vendor
  `buildMenuDefinitions.ts` menu and the AD's `arrangeCanvas` tool ALL land on that one function —
  never an AD-only copy. `arrangeCanvasNow` throws LOUDLY when Muybridge isn't mounted. The ▲/▼
  direction pref is read/written here too (`readArrangeInputsAbove`/`writeArrangeInputsAbove`, key
  `muybridge-arrange-direction`, PER PROJECT), so the canvas and the AD share one rule. The old preset key
  `muybridge-arrange-orientation` is ignored (Arrange = ONE layout, the storyboard wall, owner 2026-11-13).
- The ONE "Arrange Canvas" menu item lives in the vendor `buildMenuDefinitions.ts`; the vendor file is a FORK —
  keep its edits minimal so upstream can be re-pulled.
- **NEVER `window.confirm` / `alert` — the grey browser box FREEZES the whole page (t_4f65471a).**
  It froze the AD + test browser live. StoryTown's own box is `askConfirm({message, okLabel, danger})`
  (`@/components/ui/confirm-host`, mounted once in `app/layout.tsx`); the handler goes `async` and the
  action sits BEHIND `await`. Errors that used `alert` are `toast` from sonner. Guard:
  `src/__tests__/muybridge-ask-confirm.test.ts` scans this lane for a native box returning.
- **A burst test's REAL-TIME delay budget must exceed any interval it waits on, or use fake
  timers (t_8f49a159).** `muybridge-autosave.test.tsx`'s "written while editing without pausing"
  test looped 20 real `setTimeout(200)` waits (4.15 s incl. warm-up) hoping the `MAX_WAIT_MS`
  (5 000 ms) heartbeat would fire — it only did when incidental per-iteration overhead pushed
  real elapsed time past 5 s (true in a busy full-suite run, false alone on a quiet CPU: failed
  3/3 alone, passed in the morning's full run — a timing-fragile test, not a regression; the
  product heartbeat is unconditional). Fixed with `vi.useFakeTimers()` +
  `vi.advanceTimersByTimeAsync(...)`, iterating `Math.ceil((MAX_WAIT_MS + margin − warmup) / step)`
  times so simulated elapsed time clears the interval with margin, deterministic and fast
  (fake timers advance instantly) regardless of wall-clock speed. Never hardcode an iteration
  count against a constant like `MAX_WAIT_MS` — derive it, so a constant bump doesn't resurrect
  the race.
- **"One action, two doors" for a tool card means the SAME factory, not a lookalike (TOOLS-D1).**
  The timeline "Tools" menu's Matte/Merge rows and the canvas's own add-menu must build the node
  through `newMatteNode`/`newMergeNode` and wire it through `resolveMatteConnection`/
  `resolveMergeConnection` — never a parallel node-literal or a hand-written edge object, even one
  that "looks the same". `planToolCardForClip` (`tool-card-door.ts`) is the ONE pure place that
  does both; `handleAddToolCardForClip` in `MuybridgeNodeGraph.tsx` only applies the plan
  (`setNodes`/`setEdges` + `takeSnapshot`). A clip whose segment has no `segment-<id>` node open on
  the canvas is a refusal (`{ok:false, error}`), never a guessed card.
- one clip resolver = ltx/tool-card-clip-key.ts; never add a second.
- **ffmpeg.wasm `exec` returns a code — check it and the file size, never save an empty file as done
  (MUYB-EXPORT-PRORES review fix).** The ProRes encode loop used to call `await ffmpeg.exec(args)`,
  discard the return code, and fall back to `new Uint8Array(0)` when `readFile` didn't return bytes —
  a failed encode silently became a 0-byte `.mov` reported as "Export complete" (green over nothing).
  Every `(code, bytes)` pair now goes through `assertEncodedOutput(code, bytes, label)` in
  `prores-export.ts` before the file is treated as done; it throws loudly on a non-zero code or on
  empty/non-`Uint8Array` bytes. Never add a second ffmpeg.wasm encode path that skips this check.
- **One clip-key resolver for tool cards (TOOLS-D2b review fix).** A Matte/Merge card's own
  "Make it" button and the AD's run-deps door must read a wired clip/picture through the SAME
  function, or they WILL disagree one day (the AD cutting a different clip than the button, or
  none at all). `clipKeyOfToolInput` (`tool-card-clip-key.ts`) is that ONE function — pure, no
  React/store/DOM, taking `nodes` + `{segments, getClipKey, shotRows}` as plain args. Never
  re-add a per-file `clipKeyOfNode`/`toolCardRunClipKeyOfNode` body that re-derives the
  segmentNode/cardNode two-kind read — three such copies already drifted once (Axon's review of
  98c10406) before this fix; wire every new caller to the shared function instead.
- **A finishing/grading price quote must use the clip's REAL pixels/fps/length, never the manifest's
  1280×720 fallback (t_cb54e38a).** `finishing-card-run.ts`'s `sourceFactsFor`/`clipSourceFacts`/
  `defaultClipSourceFacts` are the ONE place this is read; `matte-card-run.ts` imports them (never a second
  copy), and `grade-card-run.ts`'s AI engine path calls `runFinishingCard` directly so it inherits the fix
  for free — its Exact engine path (`gradeClip`, ffmpeg.wasm) never calls `route()`/the Bridge, so it has no
  price quote to fix. A missing/unreadable fact is OMITTED from `providerOptions`, never a guessed number —
  the card then shows the manifest's own estimate, per the owner's rule. `sourceFactsFor` stays PURE (no
  DOM/fetch) so it is unit-testable without jsdom; only `defaultClipSourceFacts` touches `document`/`<video>`.
- **The price SHOWN before "Make it" must match the price the run actually bills (t_052a585f, 2026-11-08,
  closes the gap left by t_cb54e38a above).** `tool-output.ts`'s `outputPrice(engine, job, settings, facts?)`
  now takes the SAME `ClipSourceFacts` shape and, when given, uses `facts.durationSec` instead of the fixed
  `EXAMPLE_SECONDS` and merges facts into providerOptions — one call to the manifest's own `estimateCost`,
  never a second price formula. Both `MuybridgeFinishingNode.tsx`/`MuybridgeMatteNode.tsx` resolve this
  `ClipSourceFacts` via the SAME exported `clipSourceFacts` used by the run path, in a `useEffect` with a
  cancelled flag (never `useMemo(async` — an async useMemo can't cancel a stale in-flight probe when the
  wired key changes mid-resolve).
- **TOOLS-H9 Job 3 (2026-11-08): `runFinishingCard`'s settings merge let a stale
  `card.data.settings.durationSec`/`.sourceFps` beat the freshly-probed real `clipSourceFacts` —
  under-pricing a job 5× (Axon live evidence: 5.0s SeedVR2 source quoted/priced as if 1s).** The
  card NEVER trims the clip before sending (the whole stored source blob always goes out as
  `sourceVideo` — no trim logic anywhere in `finishing-tool.ts`), so `durationSec`/`sourceFps`
  must always reflect the REAL file, unlike `sourceWidth`/`sourceHeight` (a card setting MAY
  legitimately override pixel dims — kept as-is, see `finishing-card-run-source-facts.test.ts`).
  Fix: after the `{...defaults, ...facts, ...cardSettings}` merge, `durationSec`/`sourceFps` are
  force-set back from `facts` whenever `clipSourceFacts` actually resolved them. If a future card
  starts trimming the clip before sending, this must flip to match the TRIMMED length instead —
  never quote/bill a length that isn't what's actually uploaded.
- **A `useMemo` over `useReactFlow()` getters never recomputes — subscribe to edges with `useStore`
  (t_4f6c05db, 2026-11-08).** `getNodes`/`getEdges`/`updateNodeData` from `useReactFlow()` are STABLE
  references, so `wiredClipKey = useMemo(() => findXInputKey(...), [deps, id])` in both
  `MuybridgeFinishingNode.tsx` and `MuybridgeMatteNode.tsx` computed ONCE at mount and never again — a card
  placed first and wired AFTER kept showing "for 5 s (example size)" until a page reload (the normal
  add-card-then-wire path, found at review). Fix: `wiredInputSignature(edges, cardId)` (pure,
  `ltx/tool-card-clip-key.ts`) is the sorted `source:targetHandle` of every edge targeting the card; both
  cards subscribe with `useStore(s => wiredInputSignature(s.edges, id))` (a STRING selector — no re-render
  loop) and add it, plus `useSegments(s => s.segments)` (the live array reference, never `?? []`), to the
  `wiredClipKey` useMemo deps. Also added `.catch(() => setClipFacts({}))` on both `clipSourceFacts(...)`
  calls — an unhandled rejection on a failed read is now a graceful fallback to the honest example label,
  never a silent unhandled-rejection. Proof: `src/__tests__/tool-card-wire-signature.test.ts`.

M-4K (2026-11-08): "Make it 4K" now fires on EVERY finished shot, not only LTX-on-GPU
(`use-segment-runner.ts` `upscale4k`, button gates in `SegmentSettings.tsx` + `StoryTownMenuItems.tsx`
now check only `clipId && status==='done'`, never the engine). LTX unchanged (re-renders in place). Any
other engine: `getToolCardAdder()` adds an Upscale card wired to the clip (same `addToolCard`/
`newFinishingNode` path the clip's Tools → Upscale uses), `getToolCardRunDeps().updateCardData` pre-sets
`{engine, settings:{width:3840,height:2160}}` from `toolEngines('upscale-video', browserTruthContext())[0]`
(grid-sorted usable-then-proven — never hand-typed) — nothing runs/bills; the director presses the card's
own Make it. `SegmentRunResult` gained a `cardAdded` variant for this. AD's `ad-muybridge-tools.ts`
`makeIt4k` calls the SAME `getUpscaleMaker()` door and forwards `cardAdded` results, telling the AD to
wait for the director before `makeToolCard`. Proof: `src/__tests__/ad-make-it-4k.test.ts`,
`src/__tests__/ad-tools-ad4-pixels-4k.test.ts` §2 (updated, no longer LTX-only-refusal).

- DFR (2026-11-12): a `comfyui|ltx-2.5-dfr` cell → videoCell's send carries `dfr {frames, temporal, spatial}` + W×H on the
  pod grid (`dfr-engine dfrSize`) and fps 24×2^temporal; `run` branches to `runDfrShot` (gate door, NOT animate/recipe):
  keepResult → saved bytes read back (`dfrResultProblems`) → Usage "your GPU time · … s measured". `bestRow` never picks it.
  Card settings: Frame rate 24/48/96 (`seg.fps`), 4K path Normal / Save memory (`seg.dfrSpatial`).
- `GpuToolWindow.tsx` (2026-11-14) — a "your GPU" clip row opens it (`openGpuToolWindow`, mounted in MuybridgeCanvasBridge) when its recipe has maker settings or needs words (Prompt), else runs at once; Run dispatches 'storytown:gpu-tool' with words + the clip's choices (+ `takeId` = run on THAT take; `makes` = the size line shown first — Finish in high quality). runGpuTool sends `toSettingInputs(choices)` and records `madeWithRows` on the take; shots send `seg.makerChoices[recipe]` as `makerSettings` (animate → generate-video → comfyui buildRecipeInputs) and record app + GPU words on both take branches.
- `LtxToolsButton.tsx` (owner GO 2026-11-15, item 18) — "LTX tools ▾" (ui Button + ui dropdown-menu) on the Make box result card, the AD drawer asset card and the SegmentCard back. Rows = `ltxToolRows(clipId, take, settings)` (lib/ltx-next-steps + blocked reasons: no clip / Muybridge not open = no `getGpuToolRunner` / no vault key); a row = `runNextStep` → `openGpuToolWindow({toolId, clipId, takeId})` → runGpuTool (its saved-file read-back is the honesty check). GPU on = `useHasGpu` (DraftFinish: rental or comfyUrl); off = the line "Needs your cloud GPU". A disabled item's reason sits on a wrapper `title` (Radix disabled items take no pointer). Lock: `ltx-tools-button-lock.test.tsx`.

## Change it = the Canvas cards (owner GO 2026-12-08, lock `change-it-cards-lock`)
- `StoryTownMenuItems.addToolCardToClip` (every clip menu: timeline clip, shot card `GraphContextMenu`, Properties
  `SegmentSettings`): a row with `modifier` → `getModifierCardForClip()` (MuybridgeNodeGraph `handleAddModifierCardForClip` →
  the card + dial's `handleAddModifierFromCard`, shot hub `out` → card `image-in`, `toolParams` = the row's `preset` words +
  its own ready GPU engine) → `landCardAndShow(cardId)`. `t.card` rows → `getToolCardAdder()` → `landCardAndShow`. GPU rows →
  `openGpuToolWindow`. Failures = `clipRowFailed` (appToast.error → Bell). Not-wired rows are disabled (`clipRowHint`).
- `muybridge-handle.ts` `landCardAndShow(cardId)` = THE "show the new card" door (rows, `finish-choices.addUpscaleCard`, the
  AD's addToolCard): view store → 'canvas', `storytown:focus-card` → the canvas selects, frames (setCenter) and flashes
  (`st-card-flash` class, muybridge-nodes.css). `takePendingCardFocus` = a canvas mounting later takes it.
- Modifier card Make it on a SHOT (`buildOnModifierRun`): picked engine `comfyui|<recipe>` of a Change-it GPU tool →
  `getGpuToolRunner()` (its own new take); else the clip (clip key reader → vault) runs through run-modifier and the result
  becomes a NEW take via `addSegmentVersion`. The source resolver reads a `segmentNode` source the same way.
- `tool-card-door.ts shotNodeForClip` = the ONE clip → shot card lookup (planToolCardForClip + the modifier door).
- `ltx-persist.ts cantPlayWords` / `reportUnplayableFootage` = a file type no browser plays (MXF…): words on the clip
  (VideoEditorTimelineEditingPanel `data-cant-play-clip`) + one Bell line per file; ImportTimelineModal writes
  `noteTimelineImport` (app-events, one line per import).

- CLIP MENU SHORT (owner GO 2026-12-11): `menu-rows.tsx` `ToolButton` (icon + word, lit = `on`) and `MenuFolder` (side folder on hover/click, fixed-position inside the menu DOM, flips left near the right edge; controlled `open`/`onOpen`). `StoryTownMenuItems` `ClipToolRows` groups + "Use this frame · t s" are MenuFolders; `StoryTownTakeRow` = ‹ n / N › + `take-label` `takeRowWords` (size · Made with / model / prompt as hover) + `[` `]` keys while open. Lock `clip-menu-short-lock`.
- "Use this frame · t s" read 0.00 s whenever the playhead was off the right-clicked clip (clamped to its first frame). `StoryTownMenuItems.frameTimeInClip(clip, playhead, clickTime)` = playhead when on the clip, else the right-click point (`atTime`, set in VideoEditorTimelineEditingPanel `handleClipContextMenu`). Lock `clip-menu-short-lock`.

- TAKE ROW STEADY (owner 2026-12-11): `StoryTownTakeRow` draws its own header "TAKE · <name>" (`take-label` `takeHeaderName`: Original / card · model / model) + a fixed row [‹] n / N [›] · size · delete (fixed-width number box + size slot). Lock `take-row-steady-lock`.

## Traps
- imported-clips-are-shots (Axon review): canvas "Add to timeline" (any card with media — a SHOT card, a tool / finishing / matte / merge / grade result; menu AND the AD's addCardToTimeline) and the Bin share ONE sink. A card's media on the timeline is a COPY: `addNodeToTimeline` sets `fromCardId`, and the sink names the asset `mb-copy-` when `segments.isShotCopy` (card door, or the key already is a shot's take / version) — else the heal made a duplicate shot for the SAME take. The Bin door sets no `fromCardId`: own footage from the Bin → `mb-` → its shot.
- imported-clips-are-shots: never run the FULL card heal on a clip-id change (a made shot's clip lands before its card's clipId → a second card) — `healCards(true)` = own footage only. Never dedupe imported clips by asset (one camera file, many cuts = many shots).
- Never write card data with ToolCardRunDeps.updateCardData right after the Change it adder: the adder's new node is a queued functional setNodes, so the sync write misses it and its plain-array setNodes drops the new card — pass `init.data` to the adder (take-reuse).
- take-recipe: never pass a `manifest|model` id as a take's maker (`madeBy`) — say the model's name (`change-card-facts` `engineWords`).
- Menu row hovers say what the tool DOES — never append `RUNS_HINT.card` ("adds a tool card… nothing runs until Make it") to a card row (owner 2026-12-15; menu-hints-no-mechanics-lock).
- take-file-repair v1 (fixed v2): it kept the pre-repair `Model` when the take had no `Maker found in` row — the strict filler only re-checks a missing/suspect Model, so the wrong maker stuck; the old file's `Resolution` row was kept; the drain ran at hook mount BEFORE the cut loaded (nothing to fill); and `saveLtxProject` preferred the stored flag over this load's (a v1 flag would undo v2). A repaired take's maker is written from its evidence line, never left to a filler.
- take-file-repair: a take's identity is asset id + `createdAt` (vendor takes have no id; slots shift on delete). A repair candidate must never be a key another take holds, and the asset's `mediaKeys` entry must follow a repaired ACTIVE take — loadLtxProject pins the active take's URL to `mediaKeys` and would save the wrong key back.
- take-maker-honest: `pinAssetPath` once OVERWROTE a path's own key with the asset's load-time key (the asset path follows its newest take) → every earlier take of a session was saved under another take's media key, and the filler read that wrong take's record. Never re-pin a known path; an old take's maker only from a record of THAT take (key + take slot, key unshared) — lock `take-maker-honest-lock`.
- Iconly `prev` is a RETURN arrow, not a chevron — a ‹ next to `next` must be `iconly('next')` mirrored (scaleX(-1)). `iconly()` ignores className beyond size, so mirror via a wrapping span.
- A side folder inside a scrolling menu: `position: absolute` gets clipped by the menu's `overflow-y: auto` — `MenuFolder` uses `fixed` + useFitToWindow, kept DOM-inside the menu so the window click-to-close still sees it as inside.
- Clip-menu LABEL dots: `.st-menu button` (st-design.css) gives every menu button min-height 26px + 8px padding — the `w-3 h-3` dots rendered as ~26px squares. The dots' own rule (`.st-menu [data-testid="clip-label-dots"] button`) undoes it. Tool groups all start closed; ClipContextMenu is keyed by x,y so a new right-click is a fresh menu (lock `menu-closed-lock`).
- card-lands-clear (2026-12-08): never place a new card by a corner-distance test (`|Δx|<40`) — a big card offset by 50 px was missed and the new card covered it. Tool cards (`tool-card-door.ts`, `TOOL_CARD_W/H`) and Change-it modifier cards (MuybridgeNodeGraph `handleAddModifierFromCard`) go through `new-picture.ts` `freeSpot` (whole boxes + `CARD_GAP`). Lock `card-lands-clear-lock`.
- A clip-menu row that only adds a card (`runs: 'card'`) must not print the old GPU recipe's size ("Relight · ≈1472×640") — `gpuRowWords` returns the name only (card-rows-no-size-lock).
- Kling O3 4K's "720-3840px" is the LONG side (fal took 1472 × 624, 2026-12-08) — `klingFinishRefusal`, never a short-side check.
- A video modifier card (kind `fx`) is fed on `image-in`, not its kind's `fx-in`: MuybridgeModifierNode mounts an extra `image-in` handle for `tool.inputMedia === 'video'` — without it React Flow drops the cable (error 008) and the card looks unwired.
- A shot card's grab spot is its hub `out` (CONNECT_HUB_OUT), never `image-out` — pass `sourceHandle` to `handleAddModifierFromCard`.
- bin-labels (2026-12-08): never decide a Bin file's kind by its key prefix (`mediaRole`) — a `finishing:upscale-video:…` MP4 became a broken still. Use `binAssetKind` (the file's own `fileKind`).
- A take size is its PROBED pixels in words (`takeLabel` / `takeSizeWords`) — never a "1872p" / "4K" label, never the asked size, never the asset's other take's size.
- `take-label.ts` is imported by muybridge-handle: never import video-cell into it (video-cell's load sets the shot-length rule — shots snapped to 5 s in ad-fix-f2-doors).
- `clip-ai.ts` `ClipToolAvailability` has no `videoUpscale` any more (nobody read it; /api/capabilities stopped sending it) — the old Upscale Video modifier (tool-manifest 'upscale-video') is gone, saved nodes migrate to the Upscale card on load.
- Step 9 trap: `use-segment-runner run` asks `goAheadAnyway` after the plan, and looks at the picture (`lookBeforeVideo`) only for a paid engine that starts from it, right before the send.
- @ffmpeg/core 0.12.6's `libvpx-vp9` ENCODER crashes ("memory access out of bounds", frame 1, any input) — encode alpha WebM with `libvpx` (VP8). Decoding VP9 alpha (`-c:v libvpx-vp9` before `-i`) is fine. After any wasm crash the instance is dead: reset it.
- A file's extension comes from its BYTES (`extOf`), never its stored MIME (a WebM was stored `video/mp4` → shipped as .mp4).
- A clip-level OFF (`clip.enabled === false`) must be checked wherever the track's `enabled` is — use `clipIsOn(clip, tracks)`.
- Never add a canvas card with `setNodes(prev => [...prev, card])` when a ref-based `updateCardData` may run right after — it writes back the stale ref and the card vanishes (rehearsal 3 G1). Use `addCardNow`.
- An LTX Alpha Gen cut-out (`resultMediaKey`) is ProRes 4444 — no browser plays it. The card shows `previewMediaKey` (WebM VP9 alpha); never point a `<video>` at the .mov.
- A see-through TAKE needs `take.hasAlpha` (set through the applier's `alpha`) — read it with `clipShowsAlpha(assets, clip)`, never `clip.asset.hasAlpha` (the clip's asset copy is stale after a new take). mediabunny `CanvasSink` needs `alpha: true` or a cut-out exports over black.
- ffmpeg.wasm runs out of memory ("memory access out of bounds") on a ~50 MB ProRes 4444 — never feed it the cut-out; make the playable copy from the source + matte MP4s. `mergeClips` and `seeThroughFiles` refuse a ProRes 4444 (`isProRes4444`) in plain words.
- A Matte card wired to a Merge's Matte port must give `resultMatteKey` (grayscale), never `resultMediaKey` (the cut-out: ProRes or WebM alpha whose luminance is NOT its alpha).
- A see-through clip needs `asset.hasAlpha` — without it the monitor draws it over black (compositing only ran under <100% opacity). ffprobe shows VP9 alpha as `yuv420p` + tag `alpha_mode=1`; decode it with `-c:v libvpx-vp9` BEFORE `-i` or the alpha is dropped.
- leftovers-ad: shape-not-resolution left `shotSettings().resolution` undefined for a shot with no size and no maker default — any `${x} (asked)` template must check it first.
- (G-7) An engine's ONLY tool (First frame) is not the shot's start mode — a Text to Video shot with no picture must not be stopped for a missing first frame.
- (F-9) The open timeline is the editor's `activeTimelineId` — the AD has no other way to move off a Finished timeline than the door's `switchTimeline`; never write `activeTimelineId` directly (the tab must open too).
- FINISH HOLES (paid live run 2026-11-23): a card result is reused by Finish the film ONLY when its `ranWith` (engine + asked settings + source key, written by `runFinishingCard` at submit) equals the step — `existingCardFor(kind, seg, nodes, edges, want)`; a step after a NEW run is never reused. The card's `resultSize` + version row "Made size" = the made file's real pixels (`clipSourceFacts` on the result); `made-size.ts` `sizeMismatch` is the ONE asked-vs-made wording (pure — tests mock finishing-card-run wholesale, so never import it from there in AD code). Plan steps carry the engine's `sizeNote` (`planSizeNotes` → panel ask + AD pay-card words).
- Finish the film: a take on a clip's SHARED asset (applyGeneratedTake/addAssetTake) moves the asset's own path + activeTakeIndex, so every clip on every timeline with no takeIndex shows it — the Finished copy must take its result as its OWN asset (`ownAsset`), or the cut changes. The card runs need the CUT open (the clip-key reader and the applier read the ACTIVE timeline only).
- GUARD Q2: a Start from engine list WITHOUT the shot's shape (or with `aspect: seg.aspect || '16:9'`) lets Wan 3.0 / Grok / Happy Horse into a 2.39:1 shot's "Ready for" list — pass `shotShape(seg, film)`.
- FIX O1: `doorSizes(manifestId, modelId)` (video-cell) is the ONE list of sizes a door makes — `videoCell`'s clamp and the card's Resolution list both read it. `effectivePick` / `lockedLength` / `shotModelName` rank with `rankShotModels` (the Start from's engines).
- FIX P1: `videoCell` with `startFrom` (t2v/i2v ask) ranks `shotEngines` (the Model menu's list) and uses each row's OWN `spec.job` for the door check, lengths, capability; a named engine without the tool → `noToolWords` ("X has no Ingredients mode — it can't make this shot"). `takeMadeSize(take, engineName)` = a take's real pixels when this engine made it — the pay card (`ask.take`), the Resolution rows and the box read it; `cellSizeWords` / the "made at" note say the maker's size word (`resolutionLabel`), never the shape alone.
- (AD-FIX K2) A shot's job word is NOT its Start from: an Ingredients plan may run `image-to-video` (a reference-only engine) — `videoCell` decides "follows the first frame" from `ask.startFrom`/`startPicture`, so every caller pricing a Storyboard shot must pass the plan (`planVideoAsk`), never `seg.job` + `shotHasStartPicture`.
- H9 (2026-11-17): a send refusal for an unknown id says "isn't on the Muybridge canvas" — never "no longer" (a Storyboard shot that never was there). The AD tool puts Storyboard shots on the board itself before calling the door.
- A picture-started shot's shape is NOT the shot's aspect on an `i2vShapeFromImage` model — never say "the closest shape it makes" there (live: card said 16:9, Kling made 2208×936 from a 21:9 first frame).
- `shot-video-plan-now` reads `getStoryboardPictures` inside a try: many tests mock `muybridge-handle` without it, and a missing export THROWS on access (it broke 5 Properties tests once).
- GPU smoke 2026-11-15 (R2d): `runGpuTool` takes `opts.jobId` (the AD door makes it with segment-jobs `gpuId`) and reports every step under THAT id — never `gpu:${clip.id}`. The shot runner reports `makes` ("W×H · s" from the video cell's send) right after `shotJobStart` — the AD's Started line says it.
- Motion Track: `shotSettings` sends `seg.motionTrack` only on the Motion Track engine; `animate()` places the paths on
  the first picture's real pixels (`motion-track-points.ts`, createImageBitmap) — no picture = loud refusal. Alpha Gen
  counts the clip's frames before the run (its card's 145-frame limit is refused, never cut).
- `matchVideoRows` / `rowWords` are thin wrappers over `lib/engine-names.ts` (`resolveEngine` / `engineLabel`) — add a spelling THERE, never a second matcher here. videoCell refusals list `closestEngines` (≤ 8 lines), never every ready row in one line (live 2026-11-14: a 40-engine block).
- Timeline thumbs: never a full-size frame encode on the main thread, never a grab per clip at open — only drawn clips
  mount `TimelineThumb` (timeline-window), and they read the durable `thumb:` cache first (open-speed 2026-11-13).
- BIG SAVE (2026-11-13): ltx-persist / MuybridgeAutosave read+write the cut through `lib/project-data-store`
  (`getProjectData`/`setProjectData`), never localStorage. LtxEditorMount awaits `openProjectData(pid)` BEFORE the cloud
  reconcile, the shots load and `loadLtxProject` — comparing against unopened (empty) memory would let an older cloud
  copy win. Unreadable IndexedDB → no editor (a blank one would save over the cut).
- **ltx-persist: write the saved cut ONLY through `writeCut`** (Canvas SPEED 2026-11-13). `savedClipMedia` reads a
  per-project PARSED cache (`readCut`) — it used to JSON.parse the whole cut once per shot card (6 s on a 1000-shot
  open). A raw `localStorage.setItem('st:ltx-project:…')` in this module would leave the cards on the old cut; another
  tab's write is caught by the `storage` listener.
- SHIP-FAL-D (2026-11-13): `runFinishingCard` / `runMatteCard` clear `pending` on a `BridgeJobFailedError` from the run's
  OWN poll (onPending had saved it — the card's 15 s check then re-polled a dead job forever). `failedWords` = one wording for
  run + resume; a "was charged" reason (PaidJobUnusableError) is shown as is, never "Nothing was made". `video-cell.ts
  cellSizeWords` = the card's size words — W×H, else "<shape> · exact size shown after the first take", never no shape (R-2).
  `SegmentVersionApplier` takes optional take `settings` (an HDR version's `EXR_KEY`).
- SHIP-FAL-C (2026-11-13, `__tests__/ship-fal-c-lock.test.ts`): `resolveFrameSource` never elects a sound-sourced shot's asset (the SOUND file) as its start picture (R-6: it reached /api/generate-video as an "unsupported image" → 502; the route now answers a bad keyframe with a plain 400, `BadKeyframeError`). `matchVideoRows`: an id-shaped name (provider id / "door|model") resolves only by exact id/door, else [] — never a sibling via words (R-1). `VideoAsk.startPicture` (runner: `resolveFrameSource(...) !== null`) + `pictureSetsShape` → the card says the picture sets the shape (R-2). `muybridge-handle` `soundClipOnOpenTimeline` / `shownTakeOfClip` (one take number, R-10).
- SHIP-FAL-A (2026-11-13, `ship-fal-a-lock.test.ts`): videoCell drops rows whose run door's manifest lacks the job's capability (`doorTakesJob` — route() picks doors by manifest `capabilities` only: Seedance 2.0 t2v, fal LTX 2.5 a2v); snaps `send.aspect` to the door's nearest listed shape (`doorAspects`/`nearestAspect`, said in `notes`); refuses a source under the manifest's `sourceMinPx`; a bare door id ("fal-happyhorse") names its one engine. It imports `setShotLengthRule` from `@/lib/shot-length-rule`, never the client store.
- shapes-menu (2026-11-25): a shot shape the door lacks → the note also names `nearestAspects(list, asked)` (3 nearest, nearest first) and says a video is not trimmed — videos are NEVER trimmed in the browser (pictures are, `lib/shape-fit`).
- H-RT-9 (2026-11-13): the send door's body (MuybridgeCanvasBridge `sendShotFor`) also takes a STORYBOARD card — its card id
  ("shot-7") or storyboard row id → its saved picture (`send-to-timeline-door storyboardCardToSend` over `getStoryboardPictures`,
  whose rows now carry `rowId`). A non-segment id was refused as "no longer on the canvas" while the card was there.
- LENGTH LOCK: the store rule only exists once `video-cell.ts` is loaded (SegmentCard/SegmentSettings import it statically;
  AD setters `await import` it). A new door that sets `modelPick` with Muybridge closed must import it too. A patch carrying
  `clipId` (a made take's measured length) is never snapped. Timeline trims (setAll via reconcileWithClips) are NOT locked.
- **Make box (2026-11-12) calls the card's run** through `getSegmentMaker()` with the pin it showed, and reads `fileHasSound` (now exported from use-segment-runner) on the SAVED take for its result card. A run still lands its take in the shot's own range (like Make it); "Send to timeline" on the result card is the canvas button's `getShotTimelineSender` door (end of V1).
- DFR runs ONLY through `use-segment-runner run` (shot card + AD). Other doors that call videoCell (old Muybridge panel,
  storyboard) would send it to /api/generate-video, where comfyui `pickRecipe` refuses "ltx-2.5-dfr is not installed"
  (loud, nothing spent) — wire them to runDfrShot before offering DFR there.
- LTX-11: `asset.path` is the asset's NEWEST take (addAssetTake moves it), not the take a clip shows or the one the director
  named — "Relight take 4" ran on take 5. A tool's source = `ltx-gpu-tools gpuSourceTake` (named take, else `clip.takeIndex`),
  bytes read from that take's vault key; the result carries `sourceTake` / `sourceKey`. Every read of the source (probe, frame, upload, SDR to HDR's frame count) uses `srcUrl`, never `asset.path`.
- LTX-1: a videoCell caller that passes `seg.resolution` alone drops the shot's exact pixels (`seg.size`) — your GPU then makes the preset (it made 960×544 for an asked 1280×704). Pass `seg.size ?? seg.resolution`.
- `saveMakerResult` / the segment sound save download via `fetchResult(fetchUrl, raw)` (comfyui-client) — a GPU `/view`
  result needs the machine header or proxy-media refuses it (GPU-APP-FIXES). Never a bare `fetch('/api/proxy-media?…')` for it.
- **Never name a package file from the asset's prompt** (H-RUN-111): it gave `A01_Use_Shot_1A_s_picture_exactly_as_the_ope`. Name = `editorName` (scene/shot/kind/take); and never stop at the first missing clip — list them all.
- **Never write a media path into an editing file from a clip's `path`** (H-RUN-52): it is a page-only `blob:` URL. Copy the BYTES into the package (`edit-package.ts`) and point at `./media/…`. FCPXML rational time = `frames*100/(fps*100)s` — `2400/2400s` was one SECOND per frame.
- `registerTimelineEditDoor` also registers the timeline's undo door in `lib/undo/undo-order` (one AD request = one undo) — don't register a second one.
- **Unlink picture = clear the stored first frame AND cut a picture cable (H-RUN-39).** A picture plugged in by a canvas cable (`import-pic-… → segment-…`) is not `seg.firstKey`; `unlinkPictureOfShot` alone left it driving the shot. The reader's `firstNodeId` names the cable's card; the AD's `unlinkShot` cuts it with `getCanvasDisconnector` (never an AD-only edge removal).
- H-RUN-103: a finishing job the AD started outlives runBridgeJob's 10-min poll; the card's own check finishes it. The kept `pending` carries `chatProjectId` and `resumeFinishingCard` posts done/failed to THAT project's AD chat (`addTurn(turn, projectId)`) — before, the result never reached the chat.
- changeClip sends the clip's WHOLE media file and an edit is as long as its source: price/card the probed file length, never the timeline cut (Aleph 2.0 made 6.1 s for a 5 s cut, H-RUN-105). AD restyle lists read `offeredForRestyle` (video-cell) — the same filter as videoCell (H-RUN-104).
- A clip restyle (`videoCell` job video-to-video, no ability) offers ONLY `canRestyle` cells: the server door accepts 'video-to-video' AND the model's own abilities say v2v (not performance transfer), or it has none and its door is a pure clip door. MiniMax H3 Max Camera (character-angle) was offered and priced, then 502'd (H-RUN-99). Exception: a model whose ModelSpec `supportedFeatures` says 'restyle' (LTX-2 19B, owner 2026-11-11) restyles even with performance-transfer and a door-wide list without v2v (route() runs a picked door's own-model ability). changeClip passes the probed source pixels (`VideoAsk.source` → quote, `changeVideo.sourceSize` → wire).
- `videoCellLine` is `payCardLine` (engine · provider · length · W×H · $) — never a hand-built price line (H-RUN-95).
- Make it 4K: if the canvas card door is missing, the card's engine/size were silently not written ("setting did not hold") — now a loud refusal.
- H-RUN-90: a size the director asks for ONE shot rides on the shot's own `resolution` (makeSegment / generateVideo
  `resolution` → `videoSizeSetting`); no size = `makerDefaultSize` (the first size the engine's own menu lists — there is no
  film resolution since 2026-11-25; SegmentSettings' '' row = the same); `videoCell` notes say the door's nearest size in
  REAL pixels. Guard: ad-video-size-asked.test.ts.
- `matchVideoRows` (video-cell): names carry their door ("LTX 2.5 Fast (fal.ai)", "Higgsfield Cinema Studio 4.0") — also
  match the name without its door words, or "LTX 2.5 Fast via fal" / "Cinema Studio 4.0 via Higgsfield" are refused (H-RUN-88).
- **A video run takes its engine from `videoCell`, nothing else** (VIDEO-GRID). `resolveVideoProvider` / `pickVideoProvider`
  / `pickReimagineProvider` read the hand catalog in /api/capabilities (it lacked Kling 4.0 Flash → "ready" engine refused
  at run time) and fell back to "the first provider that can" — a silent swap. Never add a sender that skips the decider
  (the guard test scans for `/api/generate-video` senders).
- The send's size is the MODEL's (`pixelOffers` settings), not the door's `videoControls` (Higgsfield's door lists
  Cinema Studio's 480p/720p; Genjutsu makes 1080p). Price and send read the same `cell.send` — never re-derive either.
- `list` / `addToolCardAt` on `CanvasCardDoors` are optional (`?`) — a test fake or an old registration may lack them; the AD
  tools treat a missing one as "canvas not open".
- An `<img>`/`<video>` inside a timeline clip or segment box MUST be `draggable={false}` — browsers drag pictures natively, so grabbing the clip by its picture drags a ghost copy and the clip never moves (timeline-thumb.tsx, 2026-11-10).
- **Never unmount the canvas — it owns the AD's doors.** MuybridgeCanvasBridge's cleanup nulls every `__stMuybridgeHandle` door and `MuybridgeAutosave` rides in the same `centerContent`; the old `centerView === 'canvas' ? canvas : monitors` ternary left the AD blind and stopped autosave in Preview (2026-11-10). Hide it with `CanvasHost`; new always-on canvas shortcuts must check `useCanvasHidden()`.
- **Never hide the canvas with `visibility:hidden` / Tailwind `invisible`.** A card with `visibility:visible` paints straight through it — Upscale/Grade cards showed over the transport row in Preview (2026-11-10). Use opacity + clip-path (`HIDDEN_STYLE`); descendants can't undo those.
- **`insertAssetsToTimeline` does NOT add the asset to `editorModel.assets`** — the asset lives only in `clip.asset` (H-RUN-109: every made voice was saved as its `blob:` and lost on reload). Call `addAssetToEditor(asset)` first (`addAssetTake` now adopts a clip-only asset itself, H-RUN-110 — LOST-clip remakes were silently dropped); the saver/loader now also resolve clip-only copies. The 316-byte image/png under a sound key in IndexedDB is the dedupe POINTER (media-dedupe.ts), not an overwrite — the bytes are under `cas:…`.

## LTX GPU tools (2026-11-11)
- `use-segment-runner.ts runGpuTool(toolId, clipId, {words, outputSize, take})` — ONE runner for the clip menus' "your GPU"
  rows (event `storytown:gpu-tool`, dispatched by `StoryTownMenuItems.addToolCardToClip`, which every clip menu calls
  first) and the AD (`registerGpuToolRunner` / `getGpuToolRunner` in `muybridge-handle.ts`). Probes the clip, runs the
  recipe from `src/lib/ltx-gpu-tools.ts`, saves via `saveMakerResult` (vault), lands a NEW take, $0 usage "your GPU time".
- A ProRes 4444 + alpha master (Alpha-Gen) is kept in the vault; its key sits in the take's settings
  (`Professional file key`) and `edit-package.ts packageClipsFrom` ships THAT file instead of the matte preview.
- SDR to HDR: the EXR frames are NOT in ComfyUI's history — `fetchExrZip` pulls `frame_00000.exr …` by name from the
  run's own folder (`exr_dir`, one per run) via proxy-media until the first miss, zips them (STORE) as ONE vault file
  (application/zip, `EXR frames key`); the HLG preview is the take. Read back from the VAULT copy (`exrZipFacts`) before
  the take lands. `edit-package` unzips it into `media/<clip>_EXR/` next to the clip (the XML plays the preview).
  Trap: JSZip in Node can't read a `Blob` — pass `await blob.arrayBuffer()`.
- Trap: a grayed GPU tool (not `ready`) toasts its real reason — never "being connected next".
- A row with a 4K choice (`at4k`, SDR to HDR) shows TWO menu rows ("· Normal" / "· 4K", each with its own size before the
  click); `ClipToolRows` → `run(t, '4K')` → `addToolCardToClip(t, clipId, '4K')` → event `outputSize` → runner `gpuToolSized`.
- Before the click the GPU row's label says what it makes (`gpuRowWords`: "4K / 8K (your GPU) · → 3840×2160 · 2.0 s",
  from `liveAsset` width/height). After the run, `gpuReadBackProblems` on the SAVED file (W×H, length, alpha / sound)
  fails typed `wrong-output` BEFORE the take lands. Seeds: GPU shots + GPU tools send `takeSeed()` (new per take) and
  record `Seed` on the take (`withSeed`). LTX-7 trap: never let a GPU recipe fall back to its graph's fixed seed.
- `MuybridgeCanvasBridge`'s clip key reader also returns the clip's width/height/seconds and `takes`
  (`ltx-persist durableTakeKeys` — the keys a reload keeps) for the AD (`listGpuTools`, `checkClipTakes`).
- GPU HOLES (2026-11-13, lock `gpu-holes-lock.test.ts`): `runGpuTool` picks take + master with `gpuOutputFiles` (LTX-13 —
  HDR has no .mov); `opts.takeId` (LTX-11) = the take by its saved key → its number NOW (`takeNumberForId(durableTakeKeys)`),
  result `sourceTakeId`. Shot runs return `refs` (the Story Bible pictures REALLY sent) and record "Reference pictures" on
  the take (`withRefs`) (LTX-14). Trap: the runner never writes canvas cards (LTX-12 was a card's own frame cache).
- **Unlink picture leaves ONLY the cable + slot (H-RT-20).** `unlinkPictureOfShot` writes `firstKey/pictureId: undefined` (the store's `update` MERGES — a deleted key was kept, so the auto-wire redrew the cable) and pins `jobPicked` so the wire pass can't flip Image→Text to Video (engine dropped, length changed). The AD cuts the cable FIRST, then clears the slot. `storyboardCardToSend` also takes `shotrow-<row id>` and returns `cardId`. Lock: `__tests__/ad-holes-d-lock.test.ts`.
- A Bin label is a PLAIN name: `runGpuTool` saves `binLabel(...)` (= `drawerRowName`: "Shot E · New Lines · take 2"), never `${name} — ${clip.id}` (ad-drawer-4). Old labels are shown through `withoutIds` (BinAssetCard `binCardName`, BinQuickLook).
- PROJECT LoRAs (owner 2026-11-19): `use-segment-runner` reads a shot's LoRA ONLY through lib/project-lora `shotLora` — `shotSettings` (`loraSend`), `takeSettings` ('Style LoRA' = `shotLoraWords`: the Bible name, "the project default", or "not used: <why>"), and the GPU run's gate `readyShotLora(seg, 'comfyui|<cell recipe>')` (installs a project LoRA's version first or throws the plain line). `clip-ai` default strength = `STYLE_LORA_DEFAULT_STRENGTH` (1.0).

## Finish… vs Upscale… (owner GO 2026-12-08 mockups; was "Finish row — draft to 8K")
- `finish-choices.ts` (pure + the one Upscale-card door):
  - `finishMenu({pick, takeSettings, aspect, clip, now})` → `{header "Finish with <model>", note, rows, foot}` or **null**
    (that take's model has no finish → NO Finish… row). Maker draft → its finish sizes (+ "· mov" on the biggest, side "for
    editing"), foot "Draft made N days ago · N days left to finish", expired → every row off "Draft expired — make a new
    draft". LTX (`comfyui`, GPU machine prefix stripped by `bareCell`) → 2× second pass + Tiled Fusion 3840 × 2160 /
    7680 × 4320 (`target.gpu`). Kling (manifest/model name) → Kling O3 4K Edit / Reference (`target.kling`), off =
    `klingFinishRefusal` (3–15 s, ≥ 720 px).
  - `upscaleMenu({aspect, clip, ctx})` → engines from `toolEngines('upscale-video')` grouped by door; each engine's sizes =
    `upscaleOutputs(menuId, clip)` (studio-bridge/upscale-outputs.ts: every size it can make FROM THIS CLIP, in its shape).
    Off = `SIZE_UNREAD` when the clip is unmeasured, or "nothing bigger".
  - `addUpscaleCard(clipId, {engine?, w?, h?, target?, takeKey?})` — THE Upscale card door (rows, runner `upscale4k`, AD
    `addToolCard`). Size must be one of the engine's rows (default = smallest); writes `upscaleTarget` + `sourceTakeKey`.
  - `takeTag(settings)` — "DRAFT · 854 × 480 · 12 days to finish" / "Finished 3840 × 2160" (timeline clip + stripe, shot
    card header, Assets takes list). `clipFactsOf(take, seconds)` — the TAKE (not its settings) → `sourceSizeOf`.
  - `runFinish(seg, target)` = event `storytown:upscale-segment-4k` {id, target}.
- `FinishUpscaleRows.tsx` — `FinishRows` / `UpscaleRows`: the two rows, each opening IN PLACE; every menu passes its own
  look (`RowLook` item/head/note): StoryTownMenuItems `menuLook`, GraphContextMenu `cardLook`, SegmentSettings `toolLook`.
- `use-segment-runner.ts` `upscale4k(id, target?)` = THE finish door: `target.upscale` → card; `target.kling` →
  `finishKling` (take words + `KLING_KEEP_LINE`, data-URI source); `target.gpu` → the registered `runGpuTool`; maker draft →
  `finishMakerDraft`; LTX → 2× re-render; else an Upscale card. Paid finishes share `runFinishJob` (ask, pendingJob at
  submit, NEW take with "Finished from", probe).
- Maker-draft facts ride with the take (`lib/maker-draft.ts` rows + `draftAge`); `seg.makerDraft` asks the draft.
- `source-size.ts` (SOURCE-SIZE TRUTH, owner 2026-12-08): `sourceSizeOf(take)` = the take's MEASURED pixels or null;
  `measuredSourceSize(take, probe, store)` probes once and stores; `SIZE_UNREAD` = the refusal words. The watcher in
  `clip-length-check.ts` stamps size on shown takes (`recordTakeSize`). Lock `source-size-truth-lock.test.ts`.
- `made-size.ts` `madeMissWords` / `sizeMismatch`: pinned size ±16 px per side + shape within 1 %; `sizeAfterRun` rows =
  same shape as the source and bigger.
### Traps (Finish row)
- Every Finish / Upscale / pay-card size starts from `sourceSizeOf(take)` — NEVER the asked size, the shot's settings,
  `asset.width` (= first take), the project aspect, or a 3840 × 2160 default. Unread → refuse with `SIZE_UNREAD`.
- A card's measured `sourceWidth/Height` beat its saved settings (`{...defaults, ...settings, ...facts}`).
- The tool id stays `'make-it-4k'` (event, AD tool `makeIt4k`, saved settings) — only its label is "Finish…". Never rename the id.
- Menus list `CLIP_MENU_TOOLS`, never `CLIP_TOOLS` (that one also has the GPU recipes that are now engines — `engineOf`).
- A row label with "…" opens a list; the card toast strips it ("an Upscale card", not "an Upscale… card").
- `FinishTarget.upscale` must skip the draft/Kling/GPU steps — an Upscale pick on a draft take is still an Upscale card.
- The Finish confirm shows NO price (NO-PRICES lock); the amount goes back to the AD as `quotedUsd` only.
- `finishMakerDraft` adds the shot to `resumeInFlight` while it polls — else the resume sweep lands the same job twice.

## Retired engine on a card (upscale-retired-honest 2026-12-08)
- `finishing-card-run.ts retiredWords(spec, engine, text)`: when fal said the endpoint is gone (`saysRetiredByFal`, from a 410 —
  fal-queue.ts), the card says "<card>: <engine> has been retired by fal — nothing more will come from this job. Pick another
  engine.", clears `pending` (back to Make it), rings the Bell. Used by `failedWords` and both generic catches (run + resume).
### Traps (retired)
- Never put a 410 into the "couldn't check the job just now … press Check again" branch — a gone endpoint never answers.
