# AD ↔ Blocking v2 + camera card parity (t_6ab5a36b)

Owner LAW: one action, two ways in. Every row: the person's gesture → the function it calls → the AD tool key
that calls the SAME function. Kept in step with `src/__tests__/ad-blocking-parity.test.ts` (hand-kept list).

Wiring: BlockingDiagram props → CoveragePage.tsx (`onX={… run(..., () => fn(...))}`) → `*-actions.ts`.
Light / person edits: the pure step lives in `lib/coverage/blocking-edits.ts` (the diagram calls it too);
`components/coverage/blocking-actions.ts` = that step + the same save (placeLight, removeLight, …) for the AD.
"NEW" = added by this card (it had no AD tool before).

## Camera (Blocking diagram)
| Action | Function | AD tool |
|---|---|---|
| Drag camera body | coverage-actions `moveCamera` | moveCoverageCamera |
| Drag camera aim handle / Alt+drag / turn keys | coverage-actions `aimCamera` | aimCoverageCamera |
| Drag the move's ghost END | dance-actions `setShotCameraMove` | moveCameraDuringShot |
| Path pull-down (straight/curve/circle/zigzag/turn) | dance-actions `setShotCameraMove` | moveCameraDuringShot (path) |
| Path "Still" | dance-actions `clearShotCameraMove` | stopCameraMove (NEW) |
| Flip button | dance-actions `flipShotCameraMove` | flipCameraMove |
| "Starts" pull-down (chain from) | dance-actions `chainShotCameraMove` | chainCameraMoves |
| Link / Unlink next shot | dance-actions `linkShotToNext` / `unlinkShotFromNext` | linkShotToNextShot |
| Block shots together / end | sequence-actions `blockShotsTogether` / `endBlockTogether` | blockShotsTogether |
| Move across shots (drag in together mode) | sequence-actions `moveCameraAcrossShots` | moveCameraAcrossShots |
| Click a camera = pick shot | page `pickLine` (view only) | n/a (view) |
| Crop the background | `makeShotBackgroundCrop` | makeShotBackgroundCrop |

## Camera card
| Action | Function | AD tool |
|---|---|---|
| Lens pick (film names, 18–200mm) | camera-actions `setShotCamera({lens})` → shotRow.focalLength | setShotCamera (lens) |
| Size pick | camera-actions `setShotCamera({size})` | setShotCamera (size) |
| Angle / Move / Aperture / In frame | camera-actions `setShotCamera` | setShotCamera |

## People
| Action | Function | AD tool |
|---|---|---|
| Drop / click a name onto the plan | coverage-actions `placeCharacter` | placeCharacterOnFloorPlan |
| Drag a person (scene spot) | coverage-actions `moveActor` | moveCoverageCharacter |
| Drag a person (this shot's own start) | sequence-actions `setShotActorStart` | setCharacterStartInShot |
| Turn handle / turn keys | `turnActor` / `setShotActorStart` | turnCoverageCharacter |
| Face the camera / away / another person / each other (menu, card) | blocking-edits `faceDegOf` / `faceEachOtherDeg` → `turnActor` / `setShotActorStart` (blocking-actions `facePeople`) | faceCoverageCharacter (NEW) |
| "Walk" (menu) / drag faint copy | dance-actions `setShotActorMove` | moveCharacterDuringShot |
| Walk shape (menu, card, sheet) | dance-actions `setShotActorMove` (path) (blocking-actions `setWalkShape`) | setCharacterWalkShape (NEW) |
| Stays put (menu, card, Alt-click ghost) | dance-actions `setShotActorMove(null)` (blocking-actions `staysPut`) | characterStaysPut (NEW) |
| Start where the previous shot left them | sequence-actions `setShotActorStart(null)` | setCharacterStartInShot (back=true) |
| Take out of this shot / In this shot checkbox | coverage-actions `setSetupSubjects` | setShotSubjects (only shots with nobody placed; once placed the cone decides — move/aim instead) |

## Lights
| Action | Function | AD tool |
|---|---|---|
| + Light (menu / floor right-click) | dance-actions `addLibraryLight` | addLibraryLight |
| Drag a light (outside light: round the ring) | blocking-edits `lightAfterDrag` → `placeLight` (blocking-actions `moveLight` / `moveLightToSide`) | moveCoverageLight (NEW; "side" = "from the West") |
| Drag a beam's aim | blocking-edits `lightAfterDrag('lightAim')` → `placeLight` (blocking-actions `aimLight`) | aimCoverageLight (NEW) |
| On / Off | blocking-edits `lightSwitched` → `placeLight` | setCoverageLight (on) (NEW) |
| Warmth | blocking-edits `lightWarmed` → `placeLight` | setCoverageLight (warmth) (NEW) |
| Hung high | blocking-edits `lightHung` → `placeLight` | setCoverageLight (high) (NEW) |
| Rename (card) | blocking-edits `lightRenamed` → `placeLight` | setCoverageLight (name) (NEW) |
| Through a window | dance-actions `placeLightThroughWindow` | placeFloorPlanThing (throughWindow) |
| Swap for another ready-made light | `removeLight` + `addLibraryLight` (blocking-actions `swapLight`) | swapCoverageLight (NEW) |
| Duplicate (menu / Ctrl+D) | `duplicateLight` → `placeLight` (blocking-actions `duplicateLights`) | duplicateCoverageLight (NEW) |
| Remove (menu / Delete) | dance-actions `removeLight` | removeFloorPlanThing (light) (NEW) |

## Room
Pieces are read-only in Blocking (the Floor plan tab builds the set), so no Blocking gesture. Placing/moving a
piece = placeFloorPlanThing (dance-actions `placePiece`); remove = removeFloorPlanThing (piece) (NEW, dance-actions `removePiece`).

## Reading back
| Question | AD tool |
|---|---|
| Who each shot's camera sees + lens and angle | readCoverage (lines[].sees, lines[].lens) and describeShotPlacement (sees, lens) — coverage-actions `seesNamesIn`, the same function as the card's / diagram's "Sees:" line (NEW) |
