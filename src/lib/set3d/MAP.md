# src/lib/set3d — a location's 3D set (World Labs): measuring it (PURE) + rendering a view of it (browser)

- `measure-room.ts` (t_49edd6c1) — PURE. `measureRoom(colliderGlb, { metricScaleFactor })` → `{ w, d, h, camX, camY, bounds }`
  in metres. Parses the GLB (JSON + BIN chunk, every mesh primitive's float32 POSITION), OpenCV → three
  (x, −y, −z) × scale, floor = 2nd percentile of y, h = 98th percentile of y near the camera minus floor.
  THE ROOM = WHERE THERE IS A CEILING: x/z span = 2nd..98th percentile of the ceiling points.
  Plan width = x span, plan depth = z span; the set camera sits at camX = −xMin, camY = −zMin, so plan
  North = the Main picture's view (world −z). `SET_NO_CEILING_WORDS` = the loud error (< 500 ceiling points).
- `render-set-view.ts` (t_c78696a0) — browser only. `renderSetViewInBrowser(req: SetViewRequest)` → PNG Blob of the
  set seen from `req.camera` (`lib/coverage/set-view.ts setCameraFor`), `req.width × req.height`.
  Loads the splat from the location's `media.worldRef` MediaKey with `getMedia` (never a signed URL), offscreen
  `THREE.WebGLRenderer` + Spark `SparkRenderer` + `SplatMesh({ fileBytes })`, the §6 load (quaternion (1,0,0,0),
  scale `metricScaleFactor`, position.y `groundPlaneOffset` → floor y 0, metres). Waits for `mesh.initialized`,
  draws `SETTLE_FRAMES` (40) frames, reads `canvas.toBlob`. One loaded set per worldRef cached in memory;
  renders run one at a time (queue). `disposeSetViews()` frees all (CoveragePage unmount + `pagehide`).
  Splat setup = `set-scene.ts` (shared with StepInside + the set viewer, set-viewer 2026-11-29). `samplePixels` exported (the viewer's blank check).
  `colliderMetres(glb, set)` (t_6e5c9cf8) = the collider's points in metres + floor — the ONE reader, also used by
  the room reader's height map. `SetRoom.read` = what "Read the room" found (pieces/openings, library shape, + words).
- `room-landmarks.ts` (t_6e5c9cf8) — PURE. "Read the room": `roomReadPrompt(room)` (ask2.py's prompt, numbers in),
  `parseRoomAnswer(raw)` (loud: not JSON / no walls / no lists; bad entries skipped AND named), `landmarksToPlan(answer, room)`
  → walls (answer's if inside the box, else the box) re-origined West/North = 0, `shift`, new `cam`, pieces (plain nouns:
  booth, stool, counter, kitchen, grill, table, shelf, chair, sofa, bench, desk, bed; else the label minus numbers; clamped by
  the turned footprint), openings (side + `at` from the CLOCKWISE start + w), `unsure`, `skipped`, `words`. `landmarkWords`,
  height-map maths (`heightColour`, `heightMapDots`, 50 px/m + 1 m margin) and `panoAzimuths` (yellow lines every 30°).
- `room-pictures.ts` (t_6e5c9cf8) — browser only, canvas painting: `heightMapPicture(collider, set, room)` and
  `panoramaPicture(blob)` → JPEG data URLs (sent to /api/read-set-room, never saved).

- `sharp-zone.ts` (t_6b49b1b5) — PURE. The 3D set's sharp area = the Main picture's view cone from (camX, camY) looking
  North (−y), ±35° (or ±fovDeg/2), 1–9 m, clipped to the walls: `sharpZone(room, origin)`, `inSharpZone`,
  `viewSharpness(zone, cam, subject)` (good = ≤3 m from the set camera, aim ≤60° off North, subject in the zone),
  `sharpZoneForPlan(plan, set3d, locId)` (null unless ready + plan IS `set:<locId>`). Words `SHARP_ZONE_TITLE`, `SOFT_VIEW_WORDS`.
  Used by script-staging (choices), blocking autoPlaceCameras (prefers 'good'), the shot card, both diagrams, AD readFloorPlan.
- `set-files.ts` (set-viewer, 2026-11-29) — PURE. ENGINE-NEUTRAL shape of a set = 3 saved files (splat `worldRef`, 360°
  `panoramaRef`, room shape `colliderRef`) + metricScaleFactor / groundPlaneOffset (`setFilesOf(loc)`, loud when none).
  Any world engine plugs in by saving the same three. Pose: `SetPose` {mode 360|walk, position m (x East, y up, z South,
  origin = set camera spot), yawDeg (0 North = Main picture, 90 East), pitchDeg, lensMm}; `lookDir` / `yawPitchOf`,
  `compassWord`, `startPose`, `checkPose` (walk needs the splat; 360 only from the set camera spot), `SET_LENSES` (= Coverage's
  `LENS_CHOICES`), `setPictureSize(aspect)` (1920 long side), `setPictureMeta` (the pose kept on a set picture, + `plan` spot).
- `set-scene.ts` (set-viewer) — browser. THE one Spark splat setup (`addSpark`, `makeSplat(source, set?)` = Marble 180° about X
  + the §6 load) used by vpb/StepInside, render-set-view and bible/SetViewer; `makePanoramaSphere` (three.js panorama example,
  turned `PANO_TURN_Y` so the picture's centre faces North). Lock: `set-viewer-lock.test.ts` (`new SplatMesh(` only here).
- `blocking-figures.ts` (blocking-3d + fix) — browser, three.js passed in. `buildBlockingFigures(THREE, roomFigures(...))` → a group:
  matte mannequins (capsule + head a shade darker `HEAD_SHADE`, thin dark back-face outline `OUTLINE_M`, 1.75 × 0.44 m) in each
  person's OWN colour (`lib/coverage/person-colour`), floor ring + facing chevron at FLOOR_Y, walk end 0.35 + dashed floor line; other
  cameras (polish) = `camera-marker` group: small see-through slate box `CAMERA_BOX_M` + short lens, EdgesGeometry outline, tripod line,
  + a faint floor cone; `hideNearCameras(THREE, group, view)` (SetViewer, every frame) hides a marker < 1.2 m away or covering > 3%
  (`cameraFrameShare`) — the cone stays — and fades one in front of a person (screen boxes overlap, marker nearer) to
  `CAMERA_STEP_ASIDE_OPACITY` 0.15 (each material's own opacity kept in `userData.baseOpacity`); a
  hemisphere + directional light inside the group. Tags {kind, id, at = body top}. `makeOccluder` (collider → depth-only, placed like
  the splat), `tagScreenSpot` (null behind the camera), `figureUnder` (person / personEnd / camera), `rotationOfYaw`, `disposeFigures`.
- `movements.ts` (previs-1, 2026-11-29) — PURE. THE movement catalogue: `MOTION_LIBRARIES` (a LIST; today Quaternius UAL Standard,
  CC0, `public/motion/quaternius-ual-standard.glb`), `MOVEMENTS` (one per clip, all but `NOT_MOVEMENT_CLIPS` A_TPose: id
  `<lib>:<clip>`, plain name, `MOVEMENT_GROUPS` group, loops, screenplay `words`), `personMovement(saved, walks)` (default: walks →
  Walk, else Stand (idle)), `matchMovement(text)` (longest phrase wins, tie = catalogue order, no AI), `findMovement` (name/id/clip, else match).
- `mannequin.ts` (previs-1) — browser. `loadMannequinRigs()` = ONE shared fetch + GLTFLoader parse per library (failed load not kept),
  `rigFromBytes` (tests read the file in node), `rigHeight`, `disposeMannequinRigs()` (the set viewer's unmount), `MOVEMENTS_DID_NOT_LOAD_WORDS`.
  `blocking-figures.ts` `mannequin()` clones it per person (SkeletonUtils), scale = heightM / rig height, M_Main = person colour with the
  head (bind y > `MANNEQUIN_HEAD_FROM_Y`) darker in the shader, M_Joints darker, skinned back-face outline, AnimationMixer plays the
  Action in place (one-offs LoopOnce + clamp). `buildBlockingFigures(THREE, figs, rigs?)` → `{ group, tags, mixers }`; no rigs = capsules.
- `bodies.ts` (previs-1b, 2026-11-30) — PURE. `BODY_KINDS` = THE body table (7 kinds: default height, `mesh` = a MOTION_LIBRARIES
  id, `shape` = head / legs / arms / shoulders / hips scales on the SHARED rig). `bodyFromBible(entity)` = the word rule (monster
  words → Big, creature → Small creature, age number / words, gender, tall +6% / short −6%; unknown = Adult man, `neutral`).
  `personBody(entity)` = hand-set (`body.byHand`) else the rule LIVE. `heightRange` (±40%), `clampHeight`, `bodiesKey` (the room's
  redraw key), `bodyBoneScales(kind)` (effective → each bone's local scale + `hipsLift`). Door: `lib/bible-actions setPersonBody`.
- `mannequin.ts` previs-1b: `bodyClip(THREE, rig, kind, clip)` = the clip with the body's proportions baked in (scale tracks ×
  factor, hips position × legs), cached per rig; `bodyRigHeight` = that body's rest height (share of the plain mannequin × rig height).
- `previs.ts` (previs-2-play, 2026-11-30) — PURE. `previsFrameAt(cov, lineId, tS, ctx)` = THE pose of everything at time t:
  camera START → END eased (`easeInOut`, lifted from blocking-editor/cameraMoves), the 2D's path shapes (curve = `curveControl`
  bezier, zigzag = `zigzagPoints`, circle round the start aim, turn in place), plan → world ONLY via `set-view setCameraFor` /
  `worldPointOfPlan`; people from `shotStartState` walk their drawn shape at a steady pace (arc length), facing start → path →
  end over `PREVIS_TURN_S`; `TRAVEL_SPEED_MPS` (measured from the .glb) → `clipRateOf` clamp 0.6–1.6; `previsMovementOf` = the
  clip played (a walker whose Action doesn't travel walks; the room builds the mannequin with it); `previsLengthOf` (none = 5 s).
  shot-lengths: callers pass `previsLengthS ?? durationSeconds` (lib/shot-lengths previsLengthOfRow), never `durationSeconds` alone.
  Inputs from the project: `components/coverage/previs-play-actions previsContextOf`. Print (piece 3) calls the same.
- `previs-print.ts` (previs-3-print, 2026-11-30) — PURE Print rules: `previsPixels(shape)` (long side 1280, short /32: 16:9 = 1280×704),
  `previsFps` (none = 24), `printFrameTimes(len, fps)` (i / fps, round(len × fps) frames), `PrevisTake` (on `ShotRow.previsTakes`),
  `nextPrevisTakeNumber` (counter `previsNextTake` — never reused), `pickedPrevisTake` (picked, else newest), `withPrevisTake`,
  `previsTakeName` ("Previs 1A · take 3"), `previsBlockingKey` (shortHash of every printed frame's previsFrameAt + pixels/fps/room/
  bodies), `changedSinceWords` ("Blocking changed since take N — Print to update"), `GUIDE_OF_WORDS`.
- `print-previs.ts` (previs-3-print) — browser. `renderPrevisTake(job)` → {previs, guide, guideOf} MP4s: `render-set-view withLoadedSet`
  (its own offscreen renderer + the pictures' cache + one-at-a-time line), `buildPrintFigures` + the collider occluder, each frame =
  previsFrameAt → poseMannequin → applySetViewCamera, JPEG frames → `mp4-encode`. Guide = scene.overrideMaterial
  `linearDepthMaterial` (three's MeshDepthMaterial, last line linear, near 0.6 m white → `GUIDE_FAR_M` 20 m black), splat hidden.
- `mp4-encode.ts` (previs-3-print) — THE frames → H.264 MP4 (ffmpeg.wasm, lifted from blocking-editor/export-blocking-video):
  `loadMp4Ffmpeg()` (on demand, unpkg @ffmpeg/core 0.12.6 like the Finish export), `encodeFramesToMp4(frames, {fps, ext, onFrame, ffmpeg?})`
  (async frames, exit code checked, empty file refused). The Studio recorder imports it (never two recorders).
- previs-3-print: `render-set-view.ts withLoadedSet(req, use)`; `blocking-figures.ts buildPrintFigures` + `PRINT_DROP_NAMES` (ring /
  chevron / outline / pick are NAMED so a print drops them; no walk-end copy, no cameras).
## How it connects
- Set viewer: `components/coverage/set-viewer-actions.ts` (`openLocationSetViewer`, `takeSetPicture`) ↔ `stores/set-viewer-store`
  ↔ `components/bible/SetViewer.tsx` (registers the door: pose / goTo / renderPicture). AD: `ad-set-viewer-tools.ts`.
- "Read the room": `components/coverage/location-set-actions.ts askRoomReader` (pano `media.panoramaRef` + collider from
  the Bin → the two pictures → POST /api/read-set-room) → `coverage-actions.readRoomFromSet` (landmarksToPlan → save
  `set3d.room` {w,d,camX,camY,read} + applyRoom with `shift` on every scene at the location, ONE coverage undo step).
- `components/coverage/location-set-actions.ts` `measureLocationSetRoom` loads `media.colliderRef` from the Bin,
  calls `measureRoom`, saves `set3d.room` (or `set3d.roomError`).
- `lib/coverage/location-set.ts` `locationSetRoom` turns that into the "From the 3D set" Ready room (roomId `set:<locationId>`).
- `lib/coverage/set-view.ts setCameraFor` puts a plan camera into the set: plan (camX, camY) = world (0, 0) (t_673ac818).
- `components/coverage/background-crop-actions.ts makeShotBackgroundCrop` (shot card button + AD door) injects the
  renderer (`RenderSetView` type in set-view.ts) so tests run in node. It is the ONLY shot-background maker
  (the 4 side pictures are retired, t_673ac818).

- `direct-rows.ts` (previs-2b, 2026-11-30) — PURE: the directing box's rows (`directRows(commands)`: host commands + every
  movement with its `words` + group), `COMMON_MOVEMENT_IDS` (the empty box's 8; "Walk slowly" = Walk — formal, Run = Sprint),
  `rankDirectRows(rows, q)` = cmdk's own `defaultFilter`, best first.
- `steps.ts` (previs-2c-steps, 2026-11-30) — PURE. `PersonStep` {id, atS, movementId, walkTo?, walkShape?, face?} + `CameraKey`
  {id, atS, pose (plan), lensMm, heightM}; `personStepsOf` (saved `actorSteps`, else DERIVED: step 1 at 0 s = the Action + the walk
  end), `checkSteps` (sorted, snapped 0.1 s, first at 0), `setPersonStepsOp` (also writes actorActions = step 1, actorMoves = final
  spot), `setCameraKeysOp`, `CLIP_LENGTH_S` (Sit down 1.3 s / Stand up 1.033 s, measured from the .glb), `WALKS_FAST_WORDS`.
  `previs.ts` plays them: `stepPoseAt` (each step from where the last ended; seated → standing = Stand up first, standing →
  seated = Sit down first; a walk = the old `personAt` over the rest of the step), `fade` = the clip before for `STEP_FADE_S`,
  `fastStepIds`, `stepsSpotAt` / `stepsEndSpot`; camera with middle keys = `cameraThroughKeys` (three `CatmullRomCurve3` through
  START → keys → END, lens / height eased key to key). `blocking-figures.ts poseMannequin` = the frame on a mannequin (each
  action's time SET + weights, `mixer.update(0)`); `mannequin(…, more)` builds the extra clips at weight 0.
- previs-2b: `bodies.ts headHeightM(body)` = the middle of the head (height − half a head, head = height / 7.5 × the kind's
  head scale). `previs.ts PrevisContext.aimHeightM` → setCameraFor (Play aims where the background aims).
  `blocking-figures.ts buildShotCameraKeys` = Free view's START / END cameras (the other-camera marker + three CameraHelper
  FRUSTUM_M deep, END at KEY_END_OPACITY, dashed line).
## Traps
- previs-3-print: splats write NO depth — the Motion guide is the room's SHAPE mesh (collider) + mannequins (take.guideOf says which;
  no collider = people only). A Print never draws through the visible room's renderer (the user keeps working / may close it).
  Spark sorts on a worker: each printed frame renders PRINT_SETTLE_TURNS times with timer turns (not rAF: a hidden tab still prints).
  A new marker in the room must be NAMED and listed in PRINT_DROP_NAMES (or built outside buildBlockingFigures) or it lands in prints.
- previs-2c: an old shot (no `actorSteps`, no `cameraKeys`) must play EXACTLY as before — the derived single step goes through
  the old `personAt` unchanged (lock compares with `__tests__/fixtures/previs-before-2c.ts`). Never `mixer.setTime` on a figure
  with several clips (it sets every action to the same time): `poseMannequin`. Middle keys ignore the move's path shape (curve /
  zigzag / circle) — the curve goes through the keys; a still shot with keys comes back to its start at the end.
- previs-2-play: Play drives the mannequins with `mixer.setTime(clipTimeS)` (deterministic), NOT `mixer.update(dt)`; a
  person's figure + mixer are found by `userData.id`, never by order. Crane / tilt / zoom keep one height / tilt / lens over the
  shot (the move data has no end height, tilt amount or end lens). The circle path pivots on the START aim point — the 2D's SVG
  arc differs only when the end is off that circle.
- previs-1b: every UAL clip writes EVERY bone's scale + position each frame — a bone scale set on the clone is wiped on the
  first mixer.update. Proportions live IN the body's clip copy (`bodyClip`). Scales are uniform per bone (non-uniform = shear).
  Bone names in three are sanitized (`DEF-spine.001` → `DEF-spine001`): match through `PropertyBinding.sanitizeNodeName`.
- previs-1b: `updateBibleEntity` edits the entry IN PLACE — compare a computed value (`bodiesKey`, JSON of personBody), never
  the entry or `prev` state's entries (they already hold the new words).
- previs-1: a mannequin's geometry is the SHARED rig's (`userData.shared`): disposeFigures must skip it, only disposeMannequinRigs frees it.
  The file's mannequin faces +z; figures face −z → body turned π. `_RM` clips (Roll_RM, Sword_Attack_RM) carry root motion: they move
  forward from the start spot and hold there (not stripped). Walk paths are NOT played yet (piece 2 = Play) — a walker walks in place.
- blocking-3d-polish: other cameras were "big dark panels" — a camera body 0.7 m in front of you fills the frame. Any new 3D
  marker must stay small, see-through and go through `hideNearCameras` (lock: ≤ 3% of the picture from every spot, any lens).
- Shot mode figures: splats write no depth, so walls hide figures ONLY through the collider occluder. Order matters: Spark is transparent
  (order 0) → occluder (transparent, colorWrite off, OCCLUDER_ORDER) → figures (ALL transparent materials, FIGURE_ORDER). An opaque
  figure material would draw BEFORE the occluder and show through walls again. Floor for drags = y 0 (NOT groundPlaneOffset).
- Axon 2026-11-29 "huge blobs, tags far away": bodies and tags were the SAME point (~3 m from 1A, as the plan says) — flat unlit
  grey + no occlusion made them read as broken. 24mm at 3 m = a person ~70% of the frame height: that is real, not a bug.
- Set viewer: no collisions yet (room shape saved, not used — walls can be walked through). Spark's FpsMovement listens on
  `document`: the viewer turns it off while an input has focus. The 360 sphere radius 500 m sits inside SET_VIEW_FAR_M.
- Never measure from the walls: windows show the street and World Labs fills geometry beyond them. Ceiling only.
- Node transforms are ignored on purpose (World Labs ships none). A GLB that has them would be read wrong.
- measure-room: no AI, no network, no randomness: same file = same numbers.
- Real reference: Rosie's (Main-picture builds) 7.8 × 20.3 and 7.7 × 20.2 m, h 3.3. The old 4-photo set gave a 15 × 15 m box.
- No canvas / WebGL (node, tests) → render throws "only be rendered in the app". Never return an empty picture.
- Blank frame (t_e80f0915): WebGL off renders ALL BLACK and that used to be saved with a success. `renderOne` samples
  the drawn canvas at 32×32 (`pictureIsBlank`: mean luma < 3 or std-dev < 2) and throws `BLANK_SET_VIEW_WORDS`;
  no WebGL context / context lost → `NO_WEBGL_WORDS` (lost context evicted from the cache). Never save it.
- Remake = `makeShotBackgroundCrop(..., renderSet, { fresh: true })` (AD arg `fresh`): skips the same-pose reuse and
  overwrites the SAME MediaKey (putMedia notifies the URL cache, so the thumb refreshes). Never move the camera to force it.
- A failed load is NOT cached (next try reloads); its error goes to the caller (loud, never a green success).
- Never save a blob:/data: URL from here — the caller saves the Blob with `putMediaToBin` + `MediaKey.shotBackground`.
- Near clip = `SET_VIEW_NEAR_M` 0.6 m via `applySetViewCamera` (t_2e5e889a). Spark 2.1 has no near option: it culls a
  splat whose centre is outside the camera projection, so `camera.near` is the splat clip. Scene is metres: never divide by
  metricScaleFactor. 0.01 m let a pillar beside the lens smear the whole frame.
- Read the room: a piece name must END in the noun the screenplay matcher reads (script-staging headNoun = last word):
  never "booth 3". The id tells two booths apart.
- Read the room re-origins the plan: camX/camY MUST move by the same `shift` in the same undo step as the plans
  (coverage-undo watches set3d.room), or every set background stops lining up.
- RoomOpening.at is from the side's clockwise start: South from the EAST corner, West from the SOUTH corner.
- The sharp area only ever breaks a TIE the script left (which booth, which stool, where in the middle). A script
  qualifier ("by the door") always wins; a hand-placed camera is never moved.
- Don't use StepInside's `fovForLens` (full frame, 4 lenses): the camera's `vFovDeg` comes from set-view.ts (Full frame 36 × 24, same as the floor plan cone).

## No WebGL (AD-CRASH-1, 2026-11-08)
`render-set-view.ts`: when the browser can't start WebGL the error is the plain card line ("This browser can't draw the
3D set — the background crop needs it…"), never three.js's raw text; the failure is remembered for the tab so later
calls fail at once (no retry loop). A page reload clears it.
