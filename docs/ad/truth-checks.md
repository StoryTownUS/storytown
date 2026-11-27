# AD truth checks — every tool, its check, and the real read-back

Owner, 2026-11-11: "We created the steps to honesty a long time ago. We have new tools, so we have to apply that to EVERY tool so the app checks itself."

Measured over all **249** AD tools (AD_TOOLS) before this change: **23** media-checked · **83** change-checked (CONFIRMS) · **101** SELF_CHECKED (the tool vouches for itself) · **42** read-only (LOOK_ONLY_TOOLS, counted as "no check").

**After this branch:** 23 media-checked · **170** change-checked (independent read-back by id) · **47** read-only (explicit) · **9** SELF_CHECKED (allow-list below) · 0 unchecked. Guarded by `src/__tests__/ad-every-tool-checked.test.ts`.

## One Story Bible (owner plan 2026-11-10; lock `one-story-bible-lock.test.ts`)

**Story Bible = the real one; Characters & Places = the writer's view of the same entries.** There is no second
Bible: the Writer's Room tab is "Characters & Places" and its boxes ARE the entry's fields. Every AD tool that reads or
changes a character, place or prop goes through the Story Bible's own actions, so its read-back reads what both views show.

| Tool | Story Bible action it calls | Real read-back |
|---|---|---|
| `addBibleCards` | `bible-actions createEntry` / `writeEntry` (look → look paragraph, wardrobe, inner life) | `writeEntry` reads the entry back and throws on a miss; change-check: every named card is in the Story Bible |
| `ingestVisualBible` | `commitVisualBible` → `writeEntry(…, 'append')` / `updateLocation` / `createEntry` | names land on Story Bible entries (change-check); free → no pay card |
| `makeBiblePicture` | `bible-picture makeBibleCardPicture` (sends the entry's look + wardrobe) | media-checked + the picture eye against the entry's own words |
| `bibleStatus` | `bible-actions entryWords` | read-only; the reply (also the `lookAtAll` look) lists every card with its picture state and shown/hidden on the page (H-RUN-17); the `lookAtAll` look is PAID → `paidWhen` → the ask card first (H-RT-26) |
| `setCastTier` / `showCastTiers` | `bible-actions setCastTier` / `bible-view-store setHiddenTiers` | the tier / the hidden list read back; showCastTiers says "done" so it is not re-run |
| `featureFromGroup` | `background-actions` → `promoteFromGroup` (a clean entry, never the group's text) | the new entry + its seat link |
| `deleteBibleCard` | `bible-actions remove*` | the entry is gone |

## Why checks that existed still let lies through

In the live test EVERY tool that misreported HAD a check. The pattern:

1. **The check read a field the director doesn't see** (setShotTake → project row, card shows React state; pickShotForMoment → a mark no screen reads).
2. **The check asked "is something saved", never "is it WHERE / WHAT was asked"** (character start, sendShotsToTimeline).
3. **Nothing looked at the REST of the object** — side effects on other shots / lines / links (setShotCamera, stopCameraMove, addCoverageLine's duplicate).
4. **The check read too early** (sendSoundToCanvas) or **compared too little** (undoEdit) → a FALSE failure the lie check can't catch.
5. **A turn ended on a promise** no rule recognised (renameTrack, putOnCanvas).

| Tool | What went wrong (root cause) |
|---|---|
| `setShotTake` | read `shotRows.media.imageRef`, but the storyboard card draws its React state (`imageHistory[activeVersion]`), hydrated ONCE — the AD write never reaches the screen. Real read-back: the card state (getVpbStates) by shotRowId. |
| `setCharacterStartInShot` | `placeOnPlan` never looks at doors/windows: "front door" matched /front/ → the front WALL (below the counter). The check only asked "is a hand start saved", never WHERE, and the reply said the resolver's label, not the saved spot. |
| `moveCharacterDuringShot` | same resolver as above; the self-check compared only the path shape, never x/y. |
| `sendShotsToTimeline` | the check only asked "does each returned clip id exist" (always true right after a send). It never checked WHICH shot (assetId send-<kind>-<shotId>) or WHERE (start); the tool gave no times, the model made up 6–9 s. |
| `pickShotForMoment` | writes `playsBySceneLine`, read only by `momentRows()` (tests); the Storyboard "Plays" toggle was removed 2026-10-27 — no screen shows it. The "self-check" note claimed a read-back that the tool never does. |
| `addCoverageLine` | `drawLine` never checks for an existing line with the same span + size, and a throw AFTER the write keeps the line — the AD retries and makes a duplicate. The check read only "is the new line there". |
| `setShotCamera` | the self-check reads only the target shot; `followCone`/`followSize` re-save EVERY shot in the scene and `_settleCoverage` can re-home a line whose shot row is in another scene. Nothing looked past the one shot. |
| `stopCameraMove` | `clearCameraMoveOp` rewrites every move with `chainFrom === line` (the 1C→1D link) — on purpose — but the check only asked "is cameraMoves[line] gone". |
| `renameTrack` | not a check miss: the turn ended on "Renaming only the new V5 track to QA." — no subject, no next/now → no promise rule matched (step 4). |
| `putOnCanvas` | the turn ended on a lead line ("I'm reading the canvas first…"); the next model reply came back empty and ad-loop returned "talked" without any check (step 4). |
| `sendSoundToCanvas` | FALSE FAILURE: read the card once, right away; the card lands on React's next render (nodesRef refreshes on render). Needs the same ≤1 s retry as canvasCardThere. |
| `undoEdit` | FALSE FAILURE: the before/after fingerprint (`seen`) leaves out media/slip/shot boxes, so a real undo of a picture swap "changed nothing". Real read-back: canRedo flips true. |

## The fix (this branch)

- **ad-world.ts** — before/after snapshot of the app BY ID (project store incl. coverage/shot rows/Bible/Bin, Muybridge shots, timeline clips/tracks, canvas cards/cables, script lines). Every changing tool gets the diff.
- **Unasked changes**: a change to anything the call never named (not its target, not pointing at it) is put on the receipt as `⚠ Check this: this step also changed …` — the lie check (hidden-flaw) then refuses a reply that doesn't say so.
- **SELF_CHECKED → CONFIRMS**: each changing tool gets an independent read-back (below) in `ad-read-backs.ts`.
- **False failures**: a FAILED tool whose read-back passes AND whose diff shows the change becomes ok ("the tool said it failed, but the app shows it landed"); a failed tool that still changed things says so. The lie check catches "failed / did not appear / couldn't" over OK receipts.
- **Promises**: a reply ending on a subject-less "Renaming …" step, or an empty reply after a promising lead line, no longer ends the turn.
- **Guard**: `__tests__/ad-every-tool-checked.test.ts` — every tool in exactly one of MEDIA_CHECKED / CONFIRMS / READ_ONLY; SELF_CHECKED only on the short allow-list below, each with its reason.

## Allow-list (SELF_CHECKED stays, with the reason)

| Tool | Why the app cannot read it back itself |
|---|---|
| `exportProject` | writes a FILE on the director's disk — the browser cannot read a download back; the door throws on failure and returns the real name + size |
| `exportScreenplay` | same: a downloaded file / print window outside the app |
| `reportBug` | the report lives on the server; its ok + messageId is the only receipt that exists |
| `rememberInProductionBook` | the line is a server row; the insert…select reads that row back from the server |
| `rememberInMyNotes` | same server row read-back |
| `forgetLine` | server row update; the updated ids come back from the server |
| `addGuestBudget` | server-side guest budget; the tool re-loads the guest list from the server after |
| `setGuestOn` | server-side guest flag; re-loaded from the server after |
| `runPictureToolCard` | a paid run whose result is saved by the card's own Run (putMediaToBin) — the card answers only after the Bin holds it |

## Training Studio (owner 2026-11-12; lock `ad-training-tools.test.ts`)

| Tool | Action it calls (same as the page) | Real read-back |
|---|---|---|
| `readTrainingStudio` | `training-store` state + `refresh()` (asks the GPU) | read-only; lines from `training-report.ts` — the same state the page shows |
| `explainTrainingSetting` | `training-choices HELP` (the page's "?" words) | read-only |
| `startTraining` (costly, asks first) | `training-store start()` (= the page's Train button) | `ad-read-backs-training`: the GPU is asked again by run id; a failed run = loud no |
| `stopTraining` | `training-store stop()` | the GPU is asked again until the run reads stopped/done/failed |
| `continueTraining` (costly, asks first) | `training-store continueTraining()` (= the studio's "Continue from step N") | the GPU is asked again by the NEW run id + the studio's run record says the step it continues from |
A saved version counts only after Storytown storage is read back with its size (`storedSize`), at save AND at "Use this one".

## Project LoRAs (owner 2026-11-19; lock `project-loras-lock.test.ts`, map `docs/ad/project-loras.md`)

| Tool | Action it calls (same as the LoRAs panel) | Real read-back |
|---|---|---|
| `newProjectLora` | `lib/project-lora createProjectLora` (= "+ New LoRA") | `LORA_READ_BACKS`: the entry by id, read from the Story Bible again |
| `setProjectLora` | `setLoraVersion` / `setLoraUse` (= the entry's Version + "Use on new shots" menus) | the entry by id: the version in use / use-on value the director asked |
| `openTraining` | `trainingHref` → the navigator (= Train / Train more), or `openSettingsOn('training')` | the app is on /training, or the Settings window is open |
| `setShotSettings` `styleLora` | `setShotStyleLora` (= the shot card's Style LoRA row), by Bible NAME | the shot's saved styleLora + strength, said through `shotLora` |

## Make box phase 2 (owner 2026-11-13; lock `make-box-ad-lock.test.ts`)

| Tool | Action it calls (same as the Make box) | Real read-back |
|---|---|---|
| `fillMakeBox` (free, never Generate) | `lib/make-box/make-fill` — the box's own doors: shot store write / `setShotPicture` / Bible card + `getCanvasConnector` / the box store | the reply IS `readMakeBox()` after the fill; `MAKE_BOX_READ_BACKS` (ad-make-box-tools) reads the box again and compares mode, target, prompt, engine, refs, takes |
| `readMakeBox` | `readMakeBox()` — the box store + the shot + the canvas wiring + the card's `videoCell` for W×H / length | read-only |
## Cloud GPU (2026-11-13; lock `cloud-gpu-rent.test.ts`)

| Tool | Action it calls (same as Settings / the clock) | Real read-back |
|---|---|---|
| `rentCloudGpu` (costly, asks) | `cloud-gpu rentCloudGpu` → `/api/cloud-gpu/rent` | RunPod lists the pod by id (it is SETTING UP — said so, never "ready") |
| `cloudGpuStatus` | `cloud-gpu cloudGpuStatus` | read-only; RunPod + the pod's gate asked live |
| `extendCloudGpu` (costly, asks) | `cloud-gpu extendCloudGpu` → the gate's `/gate/extend` | the gate's own minutes left matches |
| `stopCloudGpu` | `cloud-gpu stopCloudGpu` → `/api/cloud-gpu/stop` | RunPod no longer lists the pod (never "asked to stop") |

## Every tool

Columns: check today → what a REAL read-back reads (the state the director sees, by id) → the gap. Every changing tool ALSO gets the unasked-change diff.

| # | Tool | Area | Check today | Real read-back | Gap |
|---|---|---|---|---|---|
| 1 | `openSection` | project | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 2 | `listFilmLooks` | bible | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 3 | `setFilmLook` | bible | change-checked | keeps its CONFIRMS | read only the target → + unasked-change diff |
| 4 | `addScene` | write | change-checked | keeps: "sceneInScript" | read only the target → + unasked-change diff |
| 5 | `writeSceneLines` | write | change-checked | keeps: "… line(s) are in the script under " | read only the target → + unasked-change diff |
| 6 | `updateShotAction` | storyboard | change-checked | keeps: "the shot now reads " | read only the target → + unasked-change diff |
| 7 | `setDirectorStyle` | project | change-checked | keeps: "directing style is " | read only the target → + unasked-change diff |
| 8 | `generateImage` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 9 | `generateVideo` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 10 | `generateVoice` | sound | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 11 | `generateSfx` | sound | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 12 | `generateMusic` | sound | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 13 | `lipsync` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 14 | `perfTransfer` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 15 | `listConcepts` | story | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 16 | `generateConcepts` | story | change-checked | keeps: "…" | read only the target → + unasked-change diff |
| 17 | `selectConcept` | story | change-checked | keeps: "concept … is the chosen one" | read only the target → + unasked-change diff |
| 18 | `classifyDocument` | story | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 19 | `ingestBeatsheet` | story | change-checked | keeps: "…" | read only the target → + unasked-change diff |
| 20 | `ingestDocument` | story | change-checked | keeps: "nothing was filed — it only read the document" | read only the target → + unasked-change diff |
| 21 | `ingestVisualBible` | bible | change-checked | keeps: "…" | read only the target → + unasked-change diff |
| 22 | `surpriseMe` | story | SELF (tool vouches) | none needed: only suggests an idea in the chat | was SELF_CHECKED but changes nothing → READ_ONLY |
| 23 | `landTreatment` | story | change-checked | keeps: "the treatment is in the story document" | read only the target → + unasked-change diff |
| 24 | `readProject` | project | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 25 | `importScreenplay` | write | change-checked | keeps: "the script is in the Writer" | read only the target → + unasked-change diff |
| 26 | `runFilmCheck` | write | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 27 | `readFilmCheck` | write | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 28 | `renameProject` | project | change-checked | keeps: "the project is named " | read only the target → + unasked-change diff |
| 29 | `scriptMap` | write | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 30 | `readScene` | write | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 31 | `findInScript` | write | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 32 | `setFrameShape` | storyboard | change-checked | keeps: "frame shape is …" | read only the target → + unasked-change diff |
| 33 | `setCastTier` | bible | change-checked | keeps: "… is …" | read only the target → + unasked-change diff |
| 34 | `showCastTiers` | bible | change-checked | keeps its CONFIRMS | read only the target → + unasked-change diff |
| 35 | `setLookPreset` | bible | change-checked | keeps: "the project look is " | read only the target → + unasked-change diff |
| 36 | `addBibleCards` | bible | change-checked | keeps: "…" | read only the target → + unasked-change diff |
| 37 | `makeBiblePicture` | bible | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 38 | `bibleStatus` | bible | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 39 | `storyboardQuickPiece` | storyboard | change-checked | keeps: "…" | read only the target → + unasked-change diff |
| 40 | `writeShotDescription` | storyboard | SELF (tool vouches) | shotRows[shotId] holds the paragraph | the app took the tool's word → CONFIRMS |
| 41 | `makeShotPicture` | storyboard | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 42 | `editShotPictureArea` | storyboard | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 43 | `composeShotPicture` | storyboard | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 44 | `setShotIngredient` | storyboard | SELF (tool vouches) | shotRows[shotId] ingredient switch | the app took the tool's word → CONFIRMS |
| 45 | `setShotTake` | storyboard | change-checked | the storyboard CARD state (getVpbStates, by shotRowId) shows that take; not a no-op | see root cause above → fixed |
| 46 | `listPictureModels` | storyboard | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 47 | `setPictureModel` | storyboard | change-checked | keeps: "storyboard pictures use that model" | read only the target → + unasked-change diff |
| 48 | `setPictureSettings` | storyboard | SELF (tool vouches) | the picture settings store holds what it reports | the app took the tool's word → CONFIRMS |
| 49 | `readTimeline` | muybridge | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 50 | `listBin` | project | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 51 | `changeClip` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 52 | `importTimeline` | muybridge | SELF (tool vouches) | none needed: only opens the Import window | was SELF_CHECKED but changes nothing → READ_ONLY |
| 53 | `makeSegment` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 54 | `addShot` | muybridge | change-checked | keeps: "… is on the timeline" | read only the target → + unasked-change diff |
| 55 | `makeIt4k` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 56 | `setSegmentPicture` | muybridge | SELF (tool vouches) | the canvas picture reader shows the wired key on that shot | the app took the tool's word → CONFIRMS |
| 57 | `exportShotFrame` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 58 | `unlinkShot` | muybridge | change-checked | keeps: "the shot no longer has a picture linked" | read only the target → + unasked-change diff; FAILS on a gold play-order cable change (H-RT-25) |
| 59 | `showShot` | muybridge | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 60 | `arrangeCanvas` | muybridge | change-checked | keeps: "… of …" | read only the target → + unasked-change diff |
| 61 | `setShotFormat` | muybridge | SELF (tool vouches) | segments[segmentId] holds every asked field | the app took the tool's word → CONFIRMS |
| 62 | `setShotSettings` | muybridge | SELF (tool vouches) | segments[segmentId] holds every asked field | the app took the tool's word → CONFIRMS |
| 63 | `setTimelineOrder` | muybridge | SELF (tool vouches) | the play-order reader returns the asked order | the app took the tool's word → CONFIRMS |
| 64 | `readPlayOrder` | muybridge | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 65 | `connectNodes` | muybridge | change-checked | keeps: "the second shot now plays right after the first" | read only the target → + unasked-change diff |
| 66 | `sendShotsToTimeline` | muybridge | change-checked | each placed clip (by id): assetId = send-<kind>-<shotId>-…, start as placed; the real range said back | see root cause above → fixed |
| 67 | `disconnectNodes` | muybridge | change-checked | keeps: "the cable is gone from the canvas" | read only the target → + unasked-change diff; H-RT-28: a cable into a shot names it (`segmentId`) and FAILS on a kind / engine / length / place change |
| 68 | `cutMusicIntoShots` | sound | change-checked | keeps: "…" | read only the target → + unasked-change diff |
| 69 | `sendSoundToCanvas` | sound | change-checked | the sound card by id with its saved sound, read up to 1 s (the card lands on the next render) | see root cause above → fixed |
| 70 | `bringSoundToTimeline` | sound | change-checked | keeps: "the sound clip is on the timeline" | read only the target → + unasked-change diff |
| 71 | `listVideoEngines` | muybridge | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 72 | `setVideoEngine` | muybridge | change-checked | keeps its CONFIRMS | read only the target → + unasked-change diff |
| 73 | `setProjectBudget` | project | change-checked | keeps its CONFIRMS | read only the target → + unasked-change diff |
| 74 | `readProjectBudget` | project | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 75 | `readActionLog` | project | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 76 | `planJob` | project | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 77 | `lookUpPrice` | project | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 78 | `listMoreTools` | project | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 79 | `deleteFromTimeline` | muybridge | change-checked | keeps: "…" | read only the target → + unasked-change diff |
| 80 | `deleteStoryboardShot` | storyboard | change-checked | keeps: "the storyboard shot is gone" | read only the target → + unasked-change diff |
| 81 | `deleteBibleCard` | bible | change-checked | keeps: "the Bible card is gone and no shot uses it" | read only the target → + unasked-change diff |
| 82 | `deleteGap` | muybridge | change-checked | keeps: "the gap is closed" | read only the target → + unasked-change diff |
| 83 | `clearScenePictures` | storyboard | SELF (tool vouches) | the scene's shot rows have no picture | the app took the tool's word → CONFIRMS |
| 84 | `readCoverage` | coverage | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 85 | `approveCoverageLine` | coverage | SELF (tool vouches) | coverage{scene}.lines[lineId].status is solid | the app took the tool's word → CONFIRMS |
| 86 | `addCoverageLine` | coverage | SELF (tool vouches) | exactly ONE new line in that scene (diff), solid, no other line with the same span + size; one new shot row | see root cause above → CONFIRMS |
| 87 | `setShotSubjects` | coverage | SELF (tool vouches) | coverage{scene}.setups[setupId].subjectIds = the asked people | the app took the tool's word → CONFIRMS |
| 88 | `removeCoverageLine` | coverage | SELF (tool vouches) | coverage{scene}.lines[lineId] is gone | the app took the tool's word → CONFIRMS |
| 89 | `setCoverageLineSize` | coverage | change-checked | keeps: "the shot list says … (no camera distance to measure yet)" | read only the target → + unasked-change diff |
| 90 | `resizeCoverageLine` | coverage | SELF (tool vouches) | lines[lineId].start/end script line ids = asked | the app took the tool's word → CONFIRMS |
| 91 | `coverScene` | coverage | SELF (tool vouches) | every line it names is in coverage{scene} and dashed; the count added in the diff = the count it says | the app took the tool's word → CONFIRMS |
| 92 | `rebuildShotList` | coverage | SELF (tool vouches) | removed shot rows gone, every added line present | the app took the tool's word → CONFIRMS |
| 93 | `setSceneTurn` | coverage | SELF (tool vouches) | coverage{scene}.turnLineId = the asked line (none = absent) | the app took the tool's word → CONFIRMS |
| 94 | `addToSceneCast` | coverage | SELF (tool vouches) | the scene's cast holds the character id | the app took the tool's word → CONFIRMS |
| 95 | `approveAllCoverageLines` | coverage | SELF (tool vouches) | no dashed line left in coverage{scene} | the app took the tool's word → CONFIRMS |
| 96 | `setShotCamera` | coverage | SELF (tool vouches) | project.shotRows[shotId] holds every asked camera field; nothing in another scene changed (unasked diff) | see root cause above → CONFIRMS |
| 97 | `deleteShot` | coverage | SELF (tool vouches) | shotRows[shotId] gone and no line points at it | the app took the tool's word → CONFIRMS |
| 98 | `duplicateShot` | coverage | SELF (tool vouches) | shotRows[new id] exists, same scene as the source | the app took the tool's word → CONFIRMS |
| 99 | `pickShotForMoment` | storyboard | SELF (tool vouches) | playsBySceneLine{scriptLine} = shot — AND says plainly no screen shows this pick (the timeline order decides) | see root cause above → CONFIRMS |
| 100 | `readFloorPlan` | coverage | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 101 | `setUpFloorPlan` | coverage | SELF (tool vouches) | coverage{scene}.floorPlan has walls; every scene person has a spot; every line has a camera | the app took the tool's word → CONFIRMS |
| 102 | `setFloorPlanRoomSize` | coverage | SELF (tool vouches) | floorPlan wall bounds = the asked width × depth | the app took the tool's word → CONFIRMS |
| 103 | `pickRoom` | coverage | SELF (tool vouches) | floorPlan.roomId = the picked room | the app took the tool's word → CONFIRMS |
| 104 | `readRoom` | coverage | SELF (tool vouches) | each scene it names holds the read room id | the app took the tool's word → CONFIRMS |
| 105 | `reblockFromScript` | coverage | SELF (tool vouches) | every person it moved stands on their script spot; hand-placed cameras did not move | the app took the tool's word → CONFIRMS |
| 106 | `moveCoverageCamera` | coverage | SELF (tool vouches) | setups[setupId].x/y = the spot it says | the app took the tool's word → CONFIRMS |
| 107 | `aimCoverageCamera` | coverage | SELF (tool vouches) | setups[setupId].aim = the aim it says | the app took the tool's word → CONFIRMS |
| 108 | `moveCoverageCharacter` | coverage | SELF (tool vouches) | actorPositions{actor}.x/y = the spot it says | the app took the tool's word → CONFIRMS |
| 109 | `turnCoverageCharacter` | coverage | SELF (tool vouches) | actorPositions{actor}.facingDeg | the app took the tool's word → CONFIRMS |
| 110 | `giveShotACamera` | coverage | SELF (tool vouches) | lines[lineId].shotId = the shot, with a camera (setupId) that exists | the app took the tool's word → CONFIRMS |
| 111 | `setFloorPlanSetting` | coverage | SELF (tool vouches) | floorPlan.setting | the app took the tool's word → CONFIRMS |
| 112 | `turnFloorPlanCompass` | coverage | SELF (tool vouches) | floorPlan.northDeg | the app took the tool's word → CONFIRMS |
| 113 | `describeFloorPlanSide` | coverage | SELF (tool vouches) | the wall's saved words | the app took the tool's word → CONFIRMS |
| 114 | `checkCoverageRules` | coverage | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 115 | `explainFilmRule` | coverage | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 116 | `markCoverageRuleOnPurpose` | coverage | SELF (tool vouches) | ruleBreaks[breakId] has the rule + the same set of setups | the app took the tool's word → CONFIRMS |
| 117 | `undoCoverageRuleOnPurpose` | coverage | SELF (tool vouches) | no ruleBreak for that rule left | the app took the tool's word → CONFIRMS |
| 118 | `describeShotPlacement` | coverage | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 119 | `readBackgroundCast` | bible | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 120 | `createBackgroundGroup` | bible | SELF (tool vouches) | bibleEntities[group.id] exists | the app took the tool's word → CONFIRMS |
| 121 | `addBackgroundSeats` | bible | SELF (tool vouches) | every new seat id is on the group | the app took the tool's word → CONFIRMS |
| 122 | `featureFromGroup` | bible | SELF (tool vouches) | new character links the seat and the seat is featured | the app took the tool's word → CONFIRMS |
| 123 | `unfeatureToGroup` | bible | SELF (tool vouches) | character and seat no longer linked | the app took the tool's word → CONFIRMS |
| 124 | `placeGroupOnFloorPlan` | coverage | SELF (tool vouches) | coverage{scene}.groupAreas{group} exists | the app took the tool's word → CONFIRMS |
| 125 | `addGroupWalkPath` | coverage | SELF (tool vouches) | coverage{scene}.paths[path.id] exists | the app took the tool's word → CONFIRMS |
| 126 | `breakApartGroupSection` | bible | SELF (tool vouches) | every seat of the section has a person card | the app took the tool's word → CONFIRMS |
| 127 | `setBackgroundSeatLook` | bible | SELF (tool vouches) | the seat card's look = the asked words | the app took the tool's word → CONFIRMS |
| 128 | `featureFromPersonCard` | bible | SELF (tool vouches) | new character links the seat; seat featured | the app took the tool's word → CONFIRMS |
| 129 | `makeBackgroundSeatPicture` | bible | SELF (tool vouches) | the seat card holds a picture key AND the vault file exists | the app took the tool's word → CONFIRMS |
| 130 | `readLocationSet3D` | bible | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 131 | `buildLocationSet3D` | bible | SELF (tool vouches) | the location's 3D set status is under way / ready with an operation id | the app took the tool's word → CONFIRMS |
| 132 | `openBibleCard` | bible | SELF (tool vouches) | none needed: opens the Bible card view only (the story is unchanged) | was SELF_CHECKED but changes nothing → READ_ONLY |
| 133 | `readShotBackgroundCrop` | storyboard | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 134 | `makeShotBackgroundCrop` | storyboard | SELF (tool vouches) | backgroundCrops{line} holds the media key it returned | the app took the tool's word → CONFIRMS |
| 135 | `moveCameraDuringShot` | coverage | SELF (tool vouches) | cameraMoves{line} exists; other shots' links (chainFrom) unchanged | the app took the tool's word → CONFIRMS |
| 136 | `flipCameraMove` | coverage | SELF (tool vouches) | cameraMoves{line} changed (diff) | the app took the tool's word → CONFIRMS |
| 137 | `chainCameraMoves` | coverage | SELF (tool vouches) | cameraMoves{to}.chainFrom = from | the app took the tool's word → CONFIRMS; H-RT-27: `unlink` (to) = the camera card's "Starts: —" door; read-back `unlinkVerdict` (no link made, camera back + where it stands); only the asked shot's move is "asked" (`NAMED_ONLY`) |
| 138 | `linkShotToNextShot` | coverage | SELF (tool vouches) | cameraMoves{next}.chainFrom = line (or not, when unlinking) | the app took the tool's word → CONFIRMS; unlink: the freed shot's camera = its pre-link camera, said where it stands (H-RT-24) |
| 139 | `moveCharacterDuringShot` | coverage | SELF (tool vouches) | actorMoves{line}{actor} saved; the SAVED end said in words; near the named door/window when the words name one | see root cause above → CONFIRMS |
| 140 | `placeFloorPlanThing` | coverage | SELF (tool vouches) | floorPlan.lights|pieces[id] exists | the app took the tool's word → CONFIRMS |
| 141 | `moveDoorOrWindow` | coverage | SELF (tool vouches) | floorPlan.openings[id] side/at/w = what it says | the app took the tool's word → CONFIRMS |
| 142 | `showInBlocking` | coverage | SELF (tool vouches) | the Blocking view store's hidden layers | the app took the tool's word → CONFIRMS |
| 143 | `addLibraryLight` | coverage | SELF (tool vouches) | floorPlan.lights[id] with that preset | the app took the tool's word → CONFIRMS |
| 144 | `placeCharacterOnFloorPlan` | coverage | SELF (tool vouches) | actorPositions{actor}.x/y | the app took the tool's word → CONFIRMS |
| 145 | `blockShotsTogether` | coverage | SELF (tool vouches) | the Blocking view store shows exactly those lines together | the app took the tool's word → CONFIRMS |
| 146 | `moveCameraAcrossShots` | coverage | SELF (tool vouches) | every later line chains from the one before | the app took the tool's word → CONFIRMS |
| 147 | `setCharacterStartInShot` | coverage | SELF (tool vouches) | actorStarts{line}{actor} saved (or cleared); the SAVED spot said in words; near the named door/window when the words name one | see root cause above → CONFIRMS |
| 148 | `moveCoverageLight` | coverage | change-checked | keeps: "lightBack" | read only the target → + unasked-change diff |
| 149 | `aimCoverageLight` | coverage | change-checked | keeps: "lightBack" | read only the target → + unasked-change diff |
| 150 | `setCoverageLight` | coverage | change-checked | keeps: "lightBack" | read only the target → + unasked-change diff |
| 151 | `swapCoverageLight` | coverage | change-checked | keeps: "lightBack" | read only the target → + unasked-change diff |
| 152 | `duplicateCoverageLight` | coverage | change-checked | keeps: "lightBack" | read only the target → + unasked-change diff |
| 153 | `removeFloorPlanThing` | coverage | change-checked | keeps: "the … is gone from the saved room" | read only the target → + unasked-change diff |
| 154 | `faceCoverageCharacter` | coverage | change-checked | keeps: "…" | read only the target → + unasked-change diff |
| 155 | `setCharacterWalkShape` | coverage | change-checked | keeps: "the saved walk is …" | read only the target → + unasked-change diff |
| 156 | `characterStaysPut` | coverage | change-checked | keeps: "no walk is saved for them in that shot" | read only the target → + unasked-change diff |
| 157 | `stopCameraMove` | coverage | change-checked | cameraMoves{line} gone AND any link (chainFrom) it broke named on the receipt | see root cause above → fixed |
| 158 | `setLogline` | story | change-checked | keeps: "Story → Logline holds it" | read only the target → + unasked-change diff |
| 159 | `setSummary` | story | change-checked | keeps: "Story → Narrative Summary holds it" | read only the target → + unasked-change diff |
| 160 | `setStoryWorld` | story | change-checked | keeps: "Story → Story World holds it" | read only the target → + unasked-change diff |
| 161 | `addBeat` | story | change-checked | keeps: "the beat is in Story → Beats" | read only the target → + unasked-change diff |
| 162 | `editBeat` | story | change-checked | keeps: "the beat reads the new words" | read only the target → + unasked-change diff |
| 163 | `moveBeat` | story | change-checked | keeps: "the beat is beat …" | read only the target → + unasked-change diff |
| 164 | `deleteBeat` | story | change-checked | keeps: "the beat is gone" | read only the target → + unasked-change diff |
| 165 | `beatsToTreatment` | story | change-checked | keeps: "the section is in Story → Treatment" | read only the target → + unasked-change diff |
| 166 | `addTreatmentSection` | story | change-checked | keeps: "the section is in Story → Treatment" | read only the target → + unasked-change diff |
| 167 | `editTreatmentSection` | story | change-checked | keeps: "the section reads the new words" | read only the target → + unasked-change diff |
| 168 | `treatmentToScene` | story | change-checked | keeps: "sceneInScript" | read only the target → + unasked-change diff |
| 169 | `beatToScene` | story | change-checked | keeps: "sceneInScript" | read only the target → + unasked-change diff |
| 170 | `exportProject` | project | SELF (tool vouches) | outside the app (see allow-list) | stays SELF_CHECKED (allow-list) |
| 171 | `exportScreenplay` | project | SELF (tool vouches) | outside the app (see allow-list) | stays SELF_CHECKED (allow-list) |
| 172 | `authorshipStatus` | project | SELF (tool vouches) | none needed: reads Settings only | was SELF_CHECKED but changes nothing → READ_ONLY |
| 173 | `switchPersonality` | project | SELF (tool vouches) | Settings says who is on | the app took the tool's word → CONFIRMS |
| 174 | `rememberInProductionBook` | project | SELF (tool vouches) | outside the app (see allow-list) | stays SELF_CHECKED (allow-list) |
| 175 | `rememberInMyNotes` | project | SELF (tool vouches) | outside the app (see allow-list) | stays SELF_CHECKED (allow-list) |
| 176 | `proposeForDirectorSheet` | project | SELF (tool vouches) | none needed: only shows the Yes/No card (Yes saves + reads back) | was SELF_CHECKED but changes nothing → READ_ONLY |
| 177 | `forgetLine` | project | SELF (tool vouches) | outside the app (see allow-list) | stays SELF_CHECKED (allow-list) |
| 178 | `addGuestBudget` | guests | SELF (tool vouches) | outside the app (see allow-list) | stays SELF_CHECKED (allow-list) |
| 179 | `setGuestOn` | guests | SELF (tool vouches) | outside the app (see allow-list) | stays SELF_CHECKED (allow-list) |
| 180 | `expandPicture` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 181 | `upscalePicture` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 182 | `editPicture` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 183 | `anglePicture` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 184 | `openSkill` | project | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 185 | `enhanceFace` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 186 | `listProjects` | project | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 187 | `createProject` | project | change-checked | keeps its CONFIRMS | read only the target → + unasked-change diff |
| 188 | `openProject` | project | change-checked | keeps its CONFIRMS | read only the target → + unasked-change diff |
| 189 | `deleteScene` | write | change-checked | keeps its CONFIRMS | read only the target → + unasked-change diff |
| 190 | `showBinItem` | project | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 191 | `renameBinItem` | project | SELF (tool vouches) | binAssets[id].label | the app took the tool's word → CONFIRMS |
| 192 | `listModels` | project | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 193 | `readToolEngines` | project | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 194 | `addToolCard` | muybridge | change-checked | keeps: "the tool card is on the canvas" | read only the target → + unasked-change diff |
| 195 | `makeToolCard` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 196 | `sendToolCardToTimeline` | muybridge | change-checked | keeps: "the shot\" | read only the target → + unasked-change diff |
| 197 | `listClipVersions` | muybridge | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 198 | `setClipVersion` | muybridge | change-checked | keeps: "the clip shows that version" | read only the target → + unasked-change diff |
| 199 | `putClipVersionAbove` | muybridge | change-checked | keeps: "the version is on a new clip on the track above" | read only the target → + unasked-change diff |
| 200 | `reportBug` | project | SELF (tool vouches) | outside the app (see allow-list) | stays SELF_CHECKED (allow-list) |
| 201 | `setToolCard` | muybridge | SELF (tool vouches) | the card node (by id) shows what it reports | the app took the tool's word → CONFIRMS |
| 202 | `readToolCards` | muybridge | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 203 | `addCanvasCard` | muybridge | change-checked | keeps: "canvasCardThere" | read only the target → + unasked-change diff |
| 204 | `setCanvasCard` | muybridge | change-checked | keeps: "canvasCardThere" | read only the target → + unasked-change diff |
| 205 | `setShotPrompt` | muybridge | change-checked | keeps: "the shot\" | read only the target → + unasked-change diff |
| 206 | `putOnCanvas` | muybridge | change-checked | keeps: "canvasCardThere" | see root cause above → fixed |
| 207 | `deleteCanvasCard` | muybridge | change-checked | keeps: "canvasCardGone" | read only the target → + unasked-change diff |
| 208 | `duplicateCanvasCard` | muybridge | change-checked | keeps: "canvasCardThere" | read only the target → + unasked-change diff |
| 209 | `groupCanvasCards` | muybridge | change-checked | keeps: "canvasCardThere" | read only the target → + unasked-change diff |
| 210 | `ungroupCanvasCards` | muybridge | change-checked | keeps: "canvasCardGone" | read only the target → + unasked-change diff |
| 211 | `addStickyNote` | muybridge | change-checked | keeps: "canvasCardThere" | read only the target → + unasked-change diff |
| 212 | `splitClip` | muybridge | SELF (tool vouches) | each named clip now ends at the split time and a new clip starts there on its track | the app took the tool's word → CONFIRMS |
| 213 | `trimClip` | muybridge | SELF (tool vouches) | the clip's start/end = what it says | the app took the tool's word → CONFIRMS |
| 214 | `rippleDelete` | muybridge | SELF (tool vouches) | every deleted id gone from the timeline | the app took the tool's word → CONFIRMS |
| 215 | `setClipSpeed` | muybridge | SELF (tool vouches) | clips[clipId].speed | the app took the tool's word → CONFIRMS |
| 216 | `undoEdit` | muybridge | SELF (tool vouches) | the editor can redo now (canRedo) and the timeline differs from before | see root cause above → CONFIRMS |
| 217 | `redoEdit` | muybridge | SELF (tool vouches) | the timeline differs from before | the app took the tool's word → CONFIRMS |
| 218 | `addTrack` | muybridge | SELF (tool vouches) | tracks[trackId] exists | the app took the tool's word → CONFIRMS |
| 219 | `renameTrack` | muybridge | SELF (tool vouches) | tracks[trackId].name | see root cause above → CONFIRMS |
| 220 | `deleteTrack` | muybridge | SELF (tool vouches) | tracks[trackId] gone | the app took the tool's word → CONFIRMS |
| 221 | `setTrackMute` | muybridge | SELF (tool vouches) | tracks[trackId].muted | the app took the tool's word → CONFIRMS |
| 222 | `setTrackLock` | muybridge | SELF (tool vouches) | tracks[trackId].locked | the app took the tool's word → CONFIRMS |
| 223 | `setInOut` | muybridge | SELF (tool vouches) | inPoint/outPoint | the app took the tool's word → CONFIRMS |
| 224 | `clearInOut` | muybridge | SELF (tool vouches) | both marks null | the app took the tool's word → CONFIRMS |
| 225 | `copyClips` | muybridge | SELF (tool vouches) | clipboard holds that many clips | the app took the tool's word → CONFIRMS |
| 226 | `cutClips` | muybridge | SELF (tool vouches) | clips gone + clipboard holds them | the app took the tool's word → CONFIRMS |
| 227 | `pasteClips` | muybridge | SELF (tool vouches) | the diff adds that many clips | the app took the tool's word → CONFIRMS |
| 228 | `duplicateClips` | muybridge | SELF (tool vouches) | the diff adds one clip per named clip | the app took the tool's word → CONFIRMS |
| 229 | `exportTimeline` | muybridge | SELF (tool vouches) | the Export window's posted status is running or saved | the app took the tool's word → CONFIRMS |
| 230 | `readExport` | muybridge | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 231 | `cropPicture` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 232 | `recreatePicture` | muybridge | media-checked | the file in the vault + Bin item + where it was put (ad-landing-check) | no unasked-change look → added (diff) |
| 233 | `addPictureToolCard` | muybridge | SELF (tool vouches) | canvas node by id exists | the app took the tool's word → CONFIRMS |
| 234 | `runPictureToolCard` | muybridge | SELF (tool vouches) | outside the app (see allow-list) | stays SELF_CHECKED (allow-list) |
| 235 | `readMediaAssets` | muybridge | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 236 | `importMediaFromDisk` | muybridge | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 237 | `replaceClipFromDisk` | muybridge | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 238 | `placeMediaOnTimeline` | muybridge | SELF (tool vouches) | the diff adds a clip on the timeline | the app took the tool's word → CONFIRMS |
| 239 | `putBibleOnCanvas` | muybridge | change-checked | keeps: "bibleCardThere" | read only the target → + unasked-change diff |
| 240 | `newBibleOnCanvas` | muybridge | change-checked | keeps: "bibleCardThere" | read only the target → + unasked-change diff |
| 241 | `pickLocationRoom` | muybridge | change-checked | keeps: "the room is on the location\" | read only the target → + unasked-change diff |
| 242 | `putCoverageCardOnCanvas` | muybridge | change-checked | keeps: "the Coverage & Blocking card is on the canvas, asking for its location" | read only the target → + unasked-change diff |
| 243 | `addCoverageCamera` | muybridge | change-checked | keeps: "the camera is in the room" | read only the target → + unasked-change diff |
| 244 | `attachCoverageToScene` | muybridge | change-checked | keeps: "the blocking is in the screenplay scene" | read only the target → + unasked-change diff |
| 245 | `moveClips` | muybridge | SELF (tool vouches) | clips[clipId].start / trackId | the app took the tool's word → CONFIRMS |
| 246 | `relinkShotClip` | muybridge | SELF (tool vouches) | the shot (by id) holds the clip id | the app took the tool's word → CONFIRMS |
| 247 | `readCanvas` | muybridge | read-only | none needed (reads only) | mark READ_ONLY explicitly |
| 248 | `cropOnCanvas` | muybridge | change-checked | keeps: "canvasCardThere" | read only the target → + unasked-change diff |
| 249 | `exportShotAudio` | muybridge | change-checked | keeps: "canvasCardThere" | read only the target → + unasked-change diff |
