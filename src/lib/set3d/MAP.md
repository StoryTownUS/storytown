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
  Setup copied from `components/vpb/StepInside.tsx` SplatViewer (vpbdev's file — not edited, not shared).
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
## How it connects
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

## Traps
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
