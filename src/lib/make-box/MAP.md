# src/lib/make-box — the Make box's logic (no JSX)

Owner decisions 2026-11-12 (`WORK_ORDER_ad_make_box.md`), phase 1: Make · Picture and Make · Video in the AD panel.
The component is `components/assistant-director/MakeBox.tsx`; this folder is everything it decides.

## Files
- `make-modes.ts` — `MAKE_MODES` (picture, video: label, icon, prompt placeholder, chip list), `SETTING_TITLE` (ENGINE,
  QUALITY, RESOLUTION, RATIO, LENGTH, FPS, TAKES), `drawerGroups(toolGroups)` = the "+" drawer with "Make" FIRST
  (entries `action: 'make'`, `mode`), minus `REPLACED_BY_MAKE` (generateImage/generateVideo rows; the tools stay), `TAKE_COUNTS`.
- `make-target.ts` — `followSelection(selectedIds, selectedClipIds, segments)` (exactly one card, or one clip that is a
  shot's), `targetRefusal(target, segments, mode)` (none / gone → plain line), `targetWords`, `NEW_CARD`.
- `make-engines.ts` — `videoEngineRows(ranked)` (rankModels rows minus `wireOwner`, as videoCell; grayed + unlock),
  `videoQualityChoices(rows, pick)` (LTX on your GPU: Standard | Fidelity = `DFR_PICK`), `pictureEngineRows(runnable,
  engineMenu)`, `bareCell`.
- `make-run.ts` — Generate: `runVideoTakes(go, deps, onResult)` (card run `maker(shotId, pin)`, serial, stale check per
  take, `makeNewCard` via the adder), `runPictureTakes(args, n, deps, onResult)` (the generateImage executor with the
  Generate sheet's args), `stoppedLine`, `MakeResult` (`projectId` = its chat's project, stamped by make-box-store `addResult` — H3 KR4-9; measured from the SAVED file via `probe` / `hasSound`; `prevKey` = the key the shot's clip showed before
  the take). `removeFromTimeline(r, doors)` / `putBackOnTimeline` — the version switcher by media key, read back; a FIRST take (no `prevKey`)
  goes through `doors.takes` (muybridge-handle `liftShotClip` / `placeShotTake`, by shot id): clip off, take stays in the
  Bin and on the shot; put back = same asset, same range (`r.sound` = lay its sound clip again).

  `takeResult(r, pin, deps, prevKey)` (S3-2) = a take made OUTSIDE the box as the same MakeResult; `make-fill` `showTakeInChat`
  puts it in the store, so the AD's makeSegment / generateVideo take shows the SAME MakeResultCard (Keep · Retake · Remove).
- `make-fill.ts` — phase 2 (2026-11-13): the box's WRITE doors (`writeVideo`, `ensureShot`, `putFrame`, `addRef`, `removeRef`,
  GUARD Q2 (KC12-2): `shotTakeRecords(seg)` = EVERY take record of the shot, the shown one first — `videoAskOf` and the AD pay card (ad-budget) pass it as `take`, so `takeMadeSize` finds the take the card's engine made.
  `addPictureRef`, `liveMakeDeps`), what it shows (`videoTargetOf`, `draftSeg`, `videoAskOf`, `videoSendLine`, `pictureRowsNow`,
  `pictureCellOf` = picture-cell `makeImageCell`: closest shape + notice; `PICTURE_RATIOS` = fal NB2's 14), `readMakeBox()` + `makeBoxLines()` (plain fields / lines) and `fillMakeBox(args)` (the AD: check every id
  first, then fill through the doors above, then read back). Never Generate.
  `resolveFillNames(args)` = a Story Bible name / a shot name ("Shot C" or "C" = the canvas label) → its id, ONCE,
  exact + case-insensitive; unknown or ambiguous → refused with the names it could mean (fill and its read-back share it).
  H-RT-14 (2026-11-13): `shotHolds(shotId)` = the shot's refs + frames BEFORE the fill; `unaskedInBox(read, before, asked)` = anything in the box
  neither asked nor there before (→ the fill FAILS loudly, and the CONFIRMS read-back too, via `data.before`); the reply `said` lists what THIS fill SET and what was already on the shot.

  MAKER DOORS (2026-11-14): `boxRecipe` / `checkBoxSettings` / `PICTURE_RUN` / `pictureChoicesOf` — the shown GPU recipe's settings: `readMakeBox().settings`
  (settingRowsFor rows + settingRowLine lines), `fillMakeBox settings:{key: value}` checked BEFORE the first write then `setMakerChoice` (shot by id;
  a new card is made first; picture = `{ runId: PICTURE_RUN }`). Picture runs send them as `PictureArgs.settings` → generateImage `settings`.

## How it connects
The box's fields live in `stores/make-box-store`. MakeBox.tsx (the hand) and `assistant-director/ad-make-box-tools.ts`
(the AD's fillMakeBox / readMakeBox) both call make-fill — one action, three doors. `liveMakeDeps()` (getSegmentMaker,
getSegmentAdder, getClipKeyReader, probeMediaKey, fileHasSound, executeADTool) feeds make-run; tests hand stubs. Engine /
size / length rows = `shotPlanNow` (SegmentSettings, the card's own builders; a fill size matches a row's value or its W×H before " · "). Results go to the store → chat cards.

## Traps
- **Fill ONLY the fields given** (H-RT-14): never say a ref / frame was "added on its own" — compare with `shotHolds` before the fill. Lock: `__tests__/ad-holes-b-lock.test.ts`.
- **Remove never deletes a take** (TAKES RULE): later takes = version switcher; a first take = its clip leaves the timeline
  (deleteClips drops CLIPS only), the Bin asset + vault key stay. A first take's clip id CHANGES on Put back — find it by shot id.
- **Never a second pipeline.** Video = the card's registered run; Picture = executeADTool('generateImage') with exactly
  `{ prompt, providerId, aspectRatio, quality }` (+ `settings` only for a your-GPU picture recipe with maker settings). Lock: `__tests__/make-box-lock.test.tsx`.
- **No pin, no run.** `go.pin` = the `pick` of the videoCell answer the box SHOWED; empty → refused (never best available).
- **A new card gets the SHOWN engine** written as its `modelPick` — otherwise `addSegmentAt` inherits the last shot's
  pick and the runner's pin check stops the run.
- **fillMakeBox checks EVERYTHING before the first write** (stale ids, no-picture refs, grayed engine/size): a refusal
  leaves the box closed and nothing changed. Its reply is `readMakeBox()` after the fill, never the request.
  Lock: `__tests__/make-box-ad-lock.test.ts`.
- **A box field written outside the store / make-fill** (a `useState` in MakeBox) is invisible to the AD — keep them in the store.
- **A `$1` in a string here trips the NO-PRICES matcher** (`/\$\s?\d/`) — use a replace function, not `'$1 …'`.
- **No prices** in any file here (the NO-PRICES matcher is run over this folder by the lock).
- **A closed box is KEPT (H-RT-21)** — `readMakeBox` reads `keptMode` when `mode` is null (`open:false`); never call it empty. The chat input sits UNDER the open box (AssistantDirectorOverlay). Lock: `__tests__/ad-holes-d-lock.test.ts`.
- **The AD's take card is the box's card (S3-2)** — never a second result component; Retake = `again` (this shot + the engine that ran). Lock: `__tests__/ship-fal-b-lock.test.ts`.
- **Retake asks first (R-3)** — the result card's Retake goes through `components/assistant-director/retake-ask.ts` (never spends on the click). `shotHasStartPicture(seg)` (make-fill) = the run will carry a start picture (R-2: `videoAskOf` passes it as `startPicture`, + S25 `startPictureSize(shotStartKey(seg))` from shot-video-plan-now). Lock: `__tests__/ship-fal-c-lock.test.ts`.
- `make-fill.ts resolveFillNames`: reference names never match a project LoRA entry (`type 'lora'`, 2026-11-19).
