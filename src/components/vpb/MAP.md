# `src/components/vpb` — Muybridge canvas (shot-generation node graph)

React Flow canvas where a film is built as cards + wires. Media is durable: every
card's media is a `MediaKey` resolved through the Bin (`putMediaToBin`), never a blob URL.

## ONE CARD (owner GO 2026-11-13) — read `card/MAP.md`
**Every canvas card is StCard. New kind = StCard + its back.** `card/StCard.tsx` is every card's root (`data-st-card` =
node type): `StCardHead` (one header line), `CardMedia` (ONE picture frame — real shape, contain, sound = slim player
row, the shot's ▶ player), handles as children, the front/back flip, selected/busy/failed, and the light zoomed-out
look (canvas-speed `LightCard` renders `<StCard light>`). On it: `cardNode`/`shotCard` (MuybridgeCardNode +
MuybridgeCard's header/poster), `importNode`, `segmentNode` (SegmentCard), every ToolCardShell card (refine/upscale/
decompress/merge/matte/grade). Not yet: `card/not-yet-one-card.ts` (shrink-only). The registered types live in
`canvas-node-types.ts` (keys are saved in projects — never rename). Lock: `one-card-lock.test.tsx`.

## STORYBOARD = THE PICTURE DEPARTMENT (owner GO 2026-11-25, storyboard-cleanup)
Retired from the Storyboard: scene ⚡/🎬, Approve/Unlock (`ShotBottomActions` = Edit · Try again; an old `approved` shot
shows the same), Copy prompt + prompt log, Break apart, Split into Sequence (`ShotSequenceControls` + `/api/split-sequence`
deleted). **Keep selected = the approval**: `lib/shot-kept.ts` `isShotKept(row)` (hiddenImageTakes set, or an old
`status:'approved'`) — the card's ✓, readStoryboard's "kept", the authorship `direct.kept`. Size/Angle/Lens =
`shot-card-camera` → Coverage's `setShotCamera` (one record). Cast/location chips are READ-ONLY on the card (no ✕, no
"+ from Bible", a Bible drop / @ pick links nothing) — changed in Coverage / Story Bible. Lock `storyboard-cleanup-lock.test.tsx`.

## SHOT MODE FOLLOWS ITS INPUTS (owner GO 2026-11-14)
`SegmentSettings` Inputs tab: Frames (FramesRow → `setShotInput`) + `ShotInputRows` (Reference pictures · Audio · Source video): each row shows connected / Connect…, the role, `slotLine` or the unused reason; a model that can't take it offers "Models that can…" (StSelect, unreachable greyed with the unlock line; a pick re-derives via `modeFollowsInputs`). References moved here from Direction. Card header label = `modeName` ("Reference to Video"). `CONNECTED_JOBS` has video-to-video. The canvas wiring pass + sound cable use `modeFollowsInputs`; the cut path no longer pins the kind. Not done: a video→shot cable still means timeline order (gold) — a source video is given in Properties / by the AD. Lock: `shot-mode-follows-inputs-lock.test.tsx`.
(VIDEO-J3: a Storyboard-package shot no longer draws FramesRow / ShotInputRows at all — its tab shows the pictures; the `notUsed` / `refsLine` props stay for other callers.) VIDEO-J4 (2026-11-18): on a Storyboard shot the tabs come FIRST — SegmentSettings' `takeBlock` ("This take") is drawn last in the body (other shots: on top); `oneRefWord` (TakeSettingsList, every door) drops the record's doubled " (picture)" for display. `KeyThumb` (ShotVideoPlanRows) = one even 96×56 box + wrapping name; the big First frame thumb shows its W×H from `useShapeOfKey`. CardPicker: a grouped list is up to `GROUPED_MENU_MAX_H` (440) tall and, inside `.seg-settings`, its room ends at `.seg-settings__foot`; a greyed row in a grouped list shows its `why` as line 2 (`data-row-why`). Lock `video-j4-tabs-polish.test.tsx`. AD-FIX K2 (MT-8, 2026-11-17): with a Start from tool picked, FramesRow (`notUsed`) and ShotInputRows (`refsLine`) say the tool's facts only, from the SAME plan (`planInputLines`, lib/shot-video-plan + `endpointEngineName`): Ingredients → Frames "Not used — Start from is Ingredients" (no wired look), References = the Bible pictures that go + the Ingredients engine; First frame → References "Not used — Start from is First frame". MT-10: `MuybridgePicker` `menuRowClass` — a row with Start from tags is `segment-card__take-row--tagged` (name line + tags line, segment-card.css), the list `TAGGED_MENU_WIDTH` wide, clamped to the window. Lock `ad-fix-k2.test.tsx`.
FIX N1 (Klotho check 9, 2026-11-18): `ModelMenu fit` (a Storyboard shot: `fitFactsOfPlan(videoPlan, …)`) rewrites each "Can't make this shot" row's `why` with lib/shot-engine-fit `shotEngineCantWhy` (the reason for THIS shot, never the kind's generic "needs a picture"); its look = ONE MENU LOOK `[data-row-why]` (12px, readable). `ResolutionPicker`: the box says `resolutionBoxWords().box` ("1080p"), the exact size is the `.seg-res-px` line under it ("1584×672 sent"); CardPicker's words are a `.segment-card__take-word` span so the ▾ never leaves the box. "This take" `.take-words` labels = 12px `--sp-tx` in the panel. Lock `fix-n1-screen.test.tsx`.

## PROPERTIES — one place, one way, for EVERY card (owner GO 2026-11-14)
- `CardPanel.tsx` — `panelFollow(nodes, open)` (canvas `onSelectionChange` / `onNodeDoubleClick`): one card selected →
  Properties shows it; double-click also opens. Shots/sounds keep `useSegments.openId` (SegmentSettings); any other kind
  clears it and `CardPanelHost` (inside the canvas's ReactFlowProvider) portals `CardPanel` into the bar's slot. The body
  = the kind's OWN component under `InCardPanelContext` (card/card-active.ts): ToolCardShell kinds → `ToolCardPanel`
  rows (engine, version, Source, Result W×H, every section open); `importNode` → `MediaFacts`; others → their own card.
  `PANEL_KIND_WORD` is typed on `nodeTypes` keys (a new kind without a panel fails tsc + the lock). Styles: `card-panel.css`.
- `@/stores/card-panel-store.ts` — `useCardPanel` {node, openSeq, slot}; `useSegments.open(id)` = show + OPEN (job list,
  timeline, the AD's showShot). `isPropertiesKey` = Shift+5 (VideoEditor toggles; PropertiesBar lets it through).
- `shot-words.tsx` — `ShotPromptBox` (the prompt FIRST in SegmentSettings; sound: "Words to speak") + `useShotWords`
  (mentions, cables, ref line — the card reads it for its engine line). The shot card BACK = read-only summary + Make.
- Honest take: `useShownTake` (SegmentSettings) → `shownTakeLine` (TakeSettingsList): "Showing Take N (model) · Take N+1
  (engine) didn't work: reason". Lock: `src/__tests__/properties-panel-lock.test.tsx`.
- Traps: a card drawn in the bar has no React Flow node-id context (not exported) — its handles are inert + hidden, the
  canvas drops warning '010'; a kind holding a value in local state needs a sync effect (sticky, group, modifier
  bodies have one) or the canvas card goes stale after a panel edit; mount-time work (a pending job's resume) must
  check `useInCardPanel()` so it runs once.

## X-Ray system: `muybridge` — Muybridge canvas
This folder is part of the X-Ray system "Muybridge canvas" (the map in `xray/systems.json` on the `xray` branch, which also holds its live/unused evidence).
- Also in this system: `src/app/(pipeline)/muybridge/`, 13 single files or name groups in `src/hooks/`, `src/stores/`, `src/lib/`.
- Imports most from: App shell, navigation & shared helpers, AI hub (Studio Bridge), Media vault (Bin), Coverage & shot planning. Imported most by: Video editor (LTX) & finishing, Assistant Director (AD) & AI chats, Storyboard & Visualize, Coverage & shot planning (static imports, `xray/reports/imports.json`).
- Entry points: `/muybridge`.

## Files
- MUYBRIDGE-PAGE DOORS (2026-11-26, lock `muybridge-page-lock.test.ts`): `MuybridgeNodeGraph` `addDraftShotAt(x, y)` = the Add Node menu's Make → Shot (a draft shot card: `draftSegment` + `pendingDraftPos`, returns the card id) and `addNodeToTimeline(id)` = a card's "Add to timeline" (RESOLVES with the sink's line, THROWS plain words: no clip / sound, no timeline); the menu's toasts live in `addNodeToTimelineFromMenu`. Both registered on `canvasCardDoors` (`addDraftShot`, `addToTimeline`) for the AD's addDraftShot / addCardToTimeline. Audit `docs/ad/muybridge-doors.md`.
- `card-media-shape.ts` (CARD SHAPE = PICTURE SHAPE, owner 2026-11-13) — `useMediaAspect(url, asked)`: a card's media
  frame wears the REAL shape of the media it shows: its MediaKey's W×H ON THE RECORD first (`key` arg →
  `lib/media-shape.ts`, saved when the media landed), else measured off `<img onLoad>` / `<video onLoadedMetadata>`
  (cached by URL; a key missing from the record gets the measure SAVED), else `asked` (`askedAspect(seg.aspect || film)`).
  `knownAspect` = the same answer outside React (Arrange). The shot's key = node `data.shapeKey` (set by the wiring pass).
  User: `card/CardMedia.tsx` (the ONE frame); SegmentCard + the picture card measure at the root too and pass `shape` in.
  The frame CSS: `aspect-ratio: var(--card-ar)` + `width: min(100%, calc(640px * (var(--card-ar))))` — a tall frame
  narrows at 640px, never crops; media is `object-fit: contain`. Lock: `card-shape-lock.test.tsx`.
- `canvas-speed.tsx` + `.css` (Muybridge SPEED, owner GO 2026-11-13) — ONE layer every card type wears (`speedNodeTypes` wraps
  GUARD Q2 (KC12-6): a shot's light card shows its job word in FULL on a second line (`.canvas-lite__job`, `[data-lite-job]`, = `shotJobLabel`) — fit view no longer reads only "1A Shot"; never a short form. `SegmentSettings` `modelMenuGroups(plan, tool, fit, seg)` = THE Model menu rows (ModelMenu draws them): off-shape (`splitByShape`) and door-refused (`shotDoorRefusals`) engines go to "Can't make this shot"; the Resolution box's "made" line = `takeMadeSize`.
  the whole `nodeTypes` map; `groupNode` stays a frame). Below `LOD_ZOOM` (0.4) a card is `LightCard`: poster still (never a
  `<video>`), number/name, kind colour, and the handles its cables use (`CanvasHandlesContext` = `handlesByNode(edges)`, same
  ids). The zoom selector only flips at the threshold. LIGHT CARD SIZE (2026-11-13/14): EVERY kind declares ONE `lightBox`
  fn ON its component (`withLightBox`, card/light-box.ts: fixed rows + the frame from its KNOWN shape); `speedNodeTypes`
  registers it per type; `[data-lite-box]` CSS = `--lite-w` × (`--lite-rows` + min(w × `--lite-hw`, 640)); `knownShapedSize`
  = the same box for Arrange's `realSize` (reads `--card-w` + `--card-h`). A fn returning null (an opened tool section, a
  storyboard clip's grab strip, Coverage, the Coverage/Skin modifier) → LAST FULL size (`lastFullSize`, by id) else kind's
  biggest else `CARD_WIDTH × CARD_H_FALLBACK`. Lock: `light-size-lock`. `useCardActive()` =
  hovered (`useCanvasHover`, written by onNodeMouseEnter/Leave) or selected → the only card whose video may mount
  (card/CardMedia — `live` default + the shot's `ShotVideo`; ▶ on a still mounts + plays; context in card/card-active.ts). Lock: `canvas-speed-lock.test.tsx`.
  The light look = `liteKind(type, data, soundShot)`: follows the FULL card's kind — sound shot (`isSoundJob(seg.job)`)
  / imported sound → Sound #64d082 + lucide `Music` mark, no poster; imported video → Video; Bible/Coverage → their accents.
  Benchmark: `/dev/speed-test?size=1000|78` (dev only) + `scripts/perf-canvas.mjs`; numbers in `docs/perf/canvas-speed.md`.
  `useBatchedNodeInternals()` = THE door for a card to make React Flow re-read its handles: every id asked in one frame
  goes out in ONE `updateNodeInternals(ids)` call (light↔full flips, ToolCardShell mounts). Lock:
  `canvas-update-depth-lock.test.tsx`; browser repro `scripts/repro-canvas-loop.mjs`.
  OPEN SPEED (2026-11-13): hidden behind Preview (`useCanvasHidden`) every card is the light shell WITHOUT a picture
  (`LightCard still={false}`); `realSize` treats hidden like zoomed out (last FULL size by id). The shot-wiring pass writes
  ALL shots in ONE `useSegmentWired.setMany` (unchanged skipped); per-card shot selectors use `segmentById` (stores).
- (REMOVED 2026-11-13, owner) the top-bar "Preview + timeline | Canvas (advanced)" switch — it duplicated the bottom-left Canvas|Preview icons. The view lives in `stores/muybridge-view-store` (Preview on every arrival).
- Honest job progress: `MuybridgePanel.handleGenerateMotion` reports `card:<shotRowId>`; `MuybridgeCard` / `MuybridgeFocusOverlay` / `VpbShotCard` pass `targetId` to GenerationProgress (no fake %, no invented phase words).
- `ShotLineReads.tsx` (S24, 2026-11-16) — on the Storyboard shot card above Ingredients: a ▶ per selected line read of the dialogue the shot covers + "N not read yet" (play only). Reads `lineReadsOfLines` — the shot package's own list.
- `new-picture.ts` (2026-11-09, "a picture is a starting point") — `landNewPicture(blob, meta, at?)`: THE landing for a
  brand-new picture — `putMediaToBin` (durable MediaKey) then `getCanvasCardDoors().putBinAsset(id, {...at, free:true})`
  (= the Bin drop's `placeBinAssetCard`). Canvas closed → Bin only, `cardId: null`. `freeSpot(start, nodes, w, h, view?)` steps down
  past overlapping cards (groups ignored), keeping a 24px `CARD_GAP` clear; with `view` (the on-screen canvas rect) it takes
  the closest free spot INSIDE the view, else the start. `spotOf` in MuybridgeNodeGraph applies it whenever the door gave NO
  explicit x,y (or `free`) — add / sticky / Bible / Coverage / Bin all land in free space; a non-free "near" card steps down
  a column beside it (freeSpot, no view); `duplicateNode` lands in free space below the original. Passes the view (canvas
  rect minus the open Bin drawer) whenever the start is on screen; no x/y → the card is centred in the view.
  `NEW_CARD_H` = 360 (2026-11-10: at 240 a Bin picture — Import card ~340 tall — landed ON the Coverage card below it).
  A Bin picture of known size is placed by its REAL height: `pictureCardHeight(knownStillSize(asset))` × `PICTURE_CARD_W`
  (460) — `spotOf(at, size)` in putBinAsset. `settleClear(fixed, movers, w, h)` = Arrange's last pass: the tool-card / loose
  row / note passes (spaced by a 380 guess) walk down until ≥ `CARD_GAP` clear of the planned band (real measured sizes).
  Proof: `src/__tests__/canvas-leftovers.test.tsx`.
  Doors: `NewPictureTool.tsx` (the Image tool EMPTY on Generate — canvas right-click "New picture" at the click spot,
  Bin empty-grid right-click "New picture" → view centre; key `MediaKey.newPicture`) and the AD's `generateImage`
  (ad-media `adGenerateImage`). Proof: `src/__tests__/new-picture.test.tsx`.
- `BinContextMenu.tsx` — `asset: null` = the Bin's empty-grid menu (only "New picture"). A video item has "Reuse this recipe" (ltx/take-reuse `reuseTake` by its key — the take row + the AD's reuseTakeRecipe are the same). `card-source-take.ts` `cardSendTake` returns the sent `key` (buildOnModifierRun keeps it as the Bin recipe's `sourceTake`).
- `bible-canvas.ts` (Job 1, 2026-11-09, "Bible on the canvas") — ONE record, two views. `newBibleEntry` refuses a name already in the Bible by the ONE NAME RULE (`findEntryByName`, 2026-11-16). A Bible card (`bibleNode`, `BibleCardNode.tsx`)
  saves ONLY `{ kind, entityId }` and shows the live entry by id. `newBibleEntry(kind, name)` = the Bible page's own builder
  (`lib/bible-new-entry.ts`) + `bible-actions` add* (empty / duplicate name → plain refusal, nothing made);
  `putBibleEntryOnCanvas(id, at)` → `getCanvasCardDoors().putBibleEntry` → MuybridgeNodeGraph `placeBibleCard` (also the shelf
  drop, `BIBLE_DRAG_MIME`, and right-click New character / location / prop with `entityId: null` → the card asks the name).
  `bibleReferenceOf(id)` = the entry's saved MediaKey for New picture's References. Its rule is lib/bible-mentions `referencePictureOf` (no copy). AD: `putBibleOnCanvas` / `newBibleOnCanvas`
  (`ad-bible-canvas-tools.ts`). Proof: `__tests__/bible-on-canvas.test.tsx`.
- `BibleCardNode.tsx` — LOOK = the tool cards' shell (`.mb-tool-card.tool-card` like Upscale: head icon · CHARACTER ·
  "Story Bible" tag · ✕, body, `tool-card__foot`), accent `--mb-bible` (lime; muybridge-card-family.css, light value too).
  `placeBibleCard` selects the new card. Name step: Enter or Create (`tool-card__go`), Cancel / Esc removes the pending card.
  Every field save (`saveField`) is read back by id → a loud toast if it didn't land. The card: name (inline) → picture (none: "Make a picture" = `makeBibleCardPicture`, price first via
  ad-budget `estimateADJobAsync('makeBiblePicture')`; or "Pick from the Bin" = `requestBinPick` → `persistBibleImage`) → look /
  wardrobe (bible-actions update*) → characters: looks + earlier takes count. "New picture with Sal" → door `openNewPicture(at, refs)`
  → `NewPictureTool refs` → the Image tool's `contextPanel.refs` (References @1…). Entry gone → "This character was removed from
  the Story Bible." ✕ / "Remove from canvas" = the card only. The Bible's own detail panel is NOT mounted here (it lives inside
  BibleStudio with ~25 props of page state) — inline fields instead.
- set-viewer (2026-11-29): `LocationSteps.tsx` ready row = "● 3D set ready · Open the set · Rebuild (= the old Change: price first) · Open in Marble ↗" (bible/set-viewer.css `.set-line`, the Bible line's look); Open the set (`coverage/set-viewer-actions.ts openLocationSetViewer`, same as the Bible line + AD openLocationSet) · Open in Marble (only with `worldUrl`). `StepInside.tsx` SplatViewer builds its splat with `lib/set3d/set-scene.ts` (the ONE Spark setup; load errors now red).
- `location-steps.ts` + `LocationSteps.tsx` (Job 2, 2026-11-09, "the location is paramount") — a LOCATION Bible card's
  steps after its picture, ONE next step at a time, done steps fold to one line + "Change": "Build the world" =
  coverage/location-set-actions `buildLocationSet` (the Bible's Build 3D set; price first = ad-budget `estimateADJobAsync`
  for `buildLocationSet3D` → `WORLDLABS_USD_PER_WORLD`, 0 for a resumable build; resumes on mount; states read from the
  SAVED `set3d`, "started N min ago") OR "Use a ready room" (free) → `LocationPlanWindow`: the REAL FloorPlanPanel
  (portal to body, every event stopped at the window, Esc closes it only) wired to the Coverage page's own actions
  (pickRoom / setRoomSize / placePiece …; the asks = coverage/replace-asks.ts). A floor plan is a SCENE's
  (`project.coverage[sceneId]`, what Coverage reads): `locationPlanOf` = the first scene AT the place (`sceneLocationId`);
  none → `locationPlanScene(id, { make })` makes ONE `Scene.loose` scene (Job 3: hidden) named after it (toast says so).
  Once a room is on the plan the next step is "Block this location" → a Coverage & Blocking card beside it (same scene). Card line:
  `roomLine` "Room 6.2 × 4.8 m". AD: `pickLocationRoom` (ad-bible-canvas-tools) = make-scene + the same pickRoom;
  world = `buildLocationSet3D`. Proof: `__tests__/location-steps.test.tsx`.
- `coverage-card.ts` + `CoverageCardNode.tsx` + `CoverageBlockingWindow.tsx` (Job 3, 2026-11-09) — the COVERAGE & BLOCKING card
  (`coverageNode`, in TOOL_CARD_TYPES; accent `--mb-coverage` pink, both themes). Saves ONLY `{ sceneId, locationId }`. Behind it: a
  `Scene.loose` scene (hidden until Job 4's "Attach to scene"). `coverageSceneFor(loc)` = the place's first LOOSE scene (the Location
  card's plan scene too — one plan, two doors), else made (a place only in screenplay scenes gets its own, with that room copied).
  Steps, next one only: location (select) → people (`addCoveragePeople` = addToSceneCast + placeCharacter, ONE Ctrl+Z) or Skip →
  "Place a camera" (`addCoverageCamera` = one shot row on the made-up line + giveShotACamera, ONE Ctrl+Z) → "2 people · 3 cameras" +
  Open / + Camera. Doors: right-click "Coverage & Blocking", Location card "Block this location", AD putCoverageCardOnCanvas
  (`getCanvasCardDoors().putCoverageCard` → MuybridgeNodeGraph `placeCoverageCard`). The window = the REAL BlockingDiagram (+ its
  CameraCard menu), a docked CameraCard for the picked camera, a Floor plan tab; `windowKey`: plain keys stopped incl. React
  Flow's document listener (`stopImmediatePropagation`), Ctrl/⌘ pass, Esc closes unless `[data-esc-open]`. Undo: Coverage edits
  = 'coverage' steps, card add/move = 'canvas' steps, ONE app order (undo-order.ts) — the loose scene itself is not undone
  (stays hidden; a redone card finds it by id). Proof: `__tests__/coverage-card.test.tsx`.
- `canvas-cables.ts` (Job 4, 2026-11-09) — cables OUT of the Bible card (one point `bible-out`) and the Coverage & Blocking card
  S25: `planCableEdges(segId, plan, nodes)` + `PLAN_EDGE` — Ingredients mode: BLUE from a Bible card on the canvas whose entry the plan uses (bible-out → CABLE_IN), GREEN from a sound card holding the used line read (audio-out → audio-in). MuybridgeNodeGraph adds them in one effect (after `useEdgesState`) and both edge saves filter `PLAN_EDGE` out — show-only, never saved.
- `ShotVideoPlanRows.tsx` (S25; VIDEO-J3 tabs 2026-11-17) — `useShotVideoPlan(seg, pick)` (re-reads on any project change) + `ShotVideoPlanRows` (Properties → Inputs, TOP: the Start from tabs `.sf-tabs` First frame | Ingredients = `seg.startFrom`, never greyed, a pick never touches the engine; unset → one line only; First frame → the storyboard thumb; Ingredients → the Bible thumbs + names; then the `model` row it is handed (SegmentSettings `ModelMenu tool=` → `groupsForTool`, only engines with that tool) and, when `startTabState` = ready, Uses / Skips (SegmentSettings then draws the engine's settings); thumbs go through `CardMedia`; a tab the engine lacks → "Pick a model for <tool>") + `PlanLines` (the card back's read-only lines). Lock `video-j3-start-tabs.test.tsx`.
  (one point per camera, `camera:<shotId>`) into a shot card / an Edit card (target point `bible-in`, mounted on SegmentCard +
  the Edit modifier) — or let go on EMPTY canvas → New picture (NewPictureTool `prompt` + `mentions` → ImageEditor
  `initialPrompt`/`initialMentions`). ONE action, two doors: `applyCables(text, links, refs, project)` turns every wired entry,
  the people a camera sees (`seenBy`) and its place into the SAME "@Name" + MentionLink the @ list makes
  (lib/bible-mentions `withWiredEntries` — never twice), camera words = the camera card's own rows (`cameraFramingWords`).
  Read at RUN time from ids (`cablesInto` → segment-wired-store `cables`): runner (`segmentWithCables`), SegmentCard line under
  the prompt (+ videoReferencePlan line), AD spend gate (ad-budget) + engine list (ad-model-tools) all read the same.
  Canvas: `planCable` (THE rule: source point, camera pick, self-wire, then resolveConnectionMeaning) via `cablePlanRef` →
  `cableRefusalRef` (isValidConnection) / `writeCableRef` (THE writer: onConnect + the AD's connector) / `openCableNewPictureRef`
  (release handler). AD `connectNodes(…, cameraId?)`: a Coverage card with several cameras and none named → a plain question,
  nothing wired. Success line = `cableSentence` ("Sal now goes along with Shot 3 — " + the shot card's shotReferencePlan line).
  Cut: muybridge-disconnect `cableMeaning` 'reference' ("the Story Bible / camera cable"; cuts every cable between the two cards).
  Proof: `__tests__/canvas-cables.test.tsx`, `__tests__/cable-door.test.tsx`.
  VIDEO-J2: the Start from row draws `plan.tools` (greyed tool = `off` tip: "<engine> can't use Ingredients — pick an engine tagged Ingredients" / "No storyboard picture yet"); nothing picked until the director picks (`plan.startFrom` undefined); Uses = `toolUsesWords`. Make (card + panel) is disabled with the plan's stop as its tip. The engine menu rows carry `tags` (`ModelOption`/`PickChoice.tags` → CardPicker `.segment-card__model-tags`: "First frame · Ingredients", text only).
- Attach to scene (Job 4, `coverage-card.ts attachCoverageToScene`) — card footer + right-click (GraphContextMenu →
  `storytown:coverage-attach` → the card's AttachStep) + AD `attachCoverageToScene`: the loose scene's shots + coverage move
  into a screenplay scene (`attachChoices` = coverage-actions currentSceneScripts), ONE coverage step; `Scene.attachedTo` set;
  the card follows via `coverageHome` (loose scene holds shots / people / lines again after Ctrl+Z → it shows the loose scene).
  Attached card: Place a camera / + Camera stay; `addCoverageCamera(looseId | the screenplay scene's id)` adds the camera into
  the screenplay scene (made-up loose line, like the moved cameras). putCoverageCard door: a card already holding that sceneId →
  that card (selected + revealed, `existing`), never a second one.
- `BibleShelf.tsx` — the Bin drawer's "Story Bible" tab (`Media | Story Bible` chips; `.bin-drawer--bible` hides the Bin parts,
  a Bin pick always shows the Bin). Characters · Locations · Props from project `bibleEntities`; wardrobe on its character;
  drag or "Put on canvas" (`putBibleEntryOnCanvas`) → toast "Sal is on the canvas.". Proof of the 2026-11-09 fixes:
  `__tests__/bible-canvas-fix.test.tsx` (in-view spot, Enter inside the real canvas, duplicate refusal, clearing the Look).
- GRID-GAPS lip-sync: `MuybridgeCard.tsx` Advanced menu has a lip-sync engine `<select>` (sound-cell `soundOptions`,
  saved as `MuybridgeState.lipsyncEngine`); `MuybridgePanel.handleGenerateTalkingHead` → `decideLipSync` → `askConfirm`
  with the cell's quote → only then `lipSync(engine: cell.cellId)`.
- `MuybridgePanel.tsx` — the Muybridge host panel: capabilities check, generate-video (image→video
  ×2 call sites), route-voice, route-sfx. **VIDEO-GRID (2026-11-11):** the batch button (`handleGenerateMotion`), the
  keyframed Output cloud run (`handleGenerateKeyframed`) and perf transfer (`handleGeneratePerfTransfer`) all ask
  `ltx/video-cell.ts` `videoCell` first (panel/node provider pick → `providerWant` = that provider's best grid row;
  none → best available), toast `videoCellLine(cell)` BEFORE the fetch, send exactly `cell.send` + `cell.bridgeId` +
  `cell.modelId`, and toast `ranAnotherCell` loud after. The local ComfyUI keyframed path (runWorkflow) is not a cell. **BRIDGE-S1c (t_8507ee99, 2026-11-06):** ALL FIVE Studio
  Bridge calls send `providerKeys: getProviderConfig()` — the user's WHOLE key bag — never a
  hand-picked subset. The old voice call sent only openai/elevenlabs/minimax and the old SFX call
  only elevenlabs/stability, so a fal-only or Google-only user got no voice/SFX at all; the video
  calls hand-picked 6 fields. Same rule applies to `SceneAudioLane.tsx`'s two route-sfx calls,
  `ltx/clip-ai.ts`'s `providerKeys()` (now a passthrough of `getProviderConfig()`, not 9 picked
  fields), and `src/hooks/vpb-video-generation.ts` (`providerKeys: getProviderConfig()` sent
  ADDITIVELY alongside the pre-existing `ltxApiKey`/`userApiKey` fields — the server route still
  reads those two, do not remove them). The server already turns `providerKeys` into the real
  KeyBag via `keyBagFromRequest`/`buildKeyBag` (`src/lib/ai/key-bag.ts`) — never hand-pick keys at
  a NEW call site either; always `providerKeys: getProviderConfig()`.
  Proof: `src/__tests__/muybridge-panel-keys.test.ts` (source contract — no hand-picked object
  remains), `scene-audio-lane-keys.test.tsx`, `vpb-video-generation-keys.test.tsx`,
  `clip-ai-comfy-keys.test.ts` (full fetch-body behavioural proofs for the other three files).
- `shot-lightbox-versions.ts` — pure `shotLightboxVersions(state, media, lookup)`: a storyboard shot's own takes (card picker order), the selected one, and each take's tool tag from `imageVersionMeta` (by URL). Feeds the storyboard editor (Job 31). Proof: `src/__tests__/shot-editor-versions.test.ts`.
- `shot-card-takes.ts` (KEEP-5, TAKES RULE) — pure `splitCardTakes(state, media, lookup)`: the card's takes (history then live image) split into `visible` (version picker) and `hidden` ("Older takes (N)"), each matched to its ref by URL; hidden = `media.hiddenImageTakes`. `VpbShotCard` "Keep selected" → `keepShotTake` (lib/shot-picture-edit) hides the rest, never deletes; an Older-takes click → `setShotCurrentTake` (same function as AD `setShotTake`), which un-hides that one. CSS: `.vpb-version-clear`, `.vpb-older-takes*` in `app/shot-cards.css`. Proof: `__tests__/keep-shot-take.test.ts`.
- `src/lib/segments.ts` — pure `pairPiecesWithPictures(pieces, pictures, usedKeys)` (pieces by `start` → pictures in story order, minus `usedKeys`; identity by id). The pairing behind the owner rule for "Create shots". Proof: `src/__tests__/pic-link.test.ts`.
- `SegmentCard.tsx` — the shot card. **Shape follows the PROJECT aspect on BOTH faces** (t_5ddc632c, reworked t_f119c5ed):
  the card WIDTH is `--card-w` and its picture area is `--card-ar` (the exact ratio), both from
  `.muybridge-rf-canvas[data-aspect]` + an inline `--card-ar` on the card root (muybridge-nodes.css / the card's
  own `style`). The card HEIGHT is NOT the ratio — it is head + media(=`aspect-ratio: var(--card-ar)`) + foot, so the
  media box measures EXACTLY the picked ratio for ANY ratio (16:9, 9:16, 1:1, 4:3, 21:9, 2:3 …), never a CinemaScope
  strip. `.segment-flip` is a **CSS grid** (both faces in cell `1/1`); the face you SEE sizes the card and the hidden one
  takes `height:0; min-height:100%` (CARD BODY HUGS ITS MEDIA, owner 2026-11-13) — front = head + media, back (flipped)
  = its own controls. A sound shot's media row is player-sized (`aspect-ratio:auto`, header padding). Lock: `card-band-lock.test.ts`.
  **The HEADER is ONE line, IDENTICAL on both faces (v1.97 FINAL, t_ab28eeb4): `Head` = `[badge] Shot · [Take N ▾] ·
  [Job ▾] · [Model ▾]`, the SAME JSX rendered on the front AND the back** (so the job and the model are switchable
  from either face; flip stays double-click). The take button shows a GREYED "Take 1" when the shot has no takes, so
  the line never jumps. The line never wraps: badge + SHOT + take are `flex: none`, the job picker may shrink, the
  model picker takes the rest and ellipsises (full name in `title`). The old per-face rows are DELETED — the front's
  `segment-front__foot` strip and the back's `segment-back__head` / `segment-back__pickers` model row (the `chained`
  tag was DELETED with the chain — t_2f9dcdbe). Front: video/poster. Back (top→bottom): the shared `Head` → prompt (the ONLY
  flexing element) → `segment-back__settings` (Duration · seconds / **Aspect ratio** / Resolution) → optional
  `segment-back__status` → foot (Properties left, Make it right). The model name is a **button** (`ModelMenu`) and the
  other pickers use `CardPicker` — both draw the SAME list the Properties panel draws (ONE builder, TWO doors); a pick writes the
  store field the panel writes (`modelPick`, `job`, `resolution`). **Duration** writes `{ duration: canonicalLength(...),
  durationAuto: false }` — the same field the timeline edge-drag writes (never a dead control). The card row captioned
  **Aspect ratio** (renamed from "Project shape", v1.97) writes the PROJECT store `useOutputAspect.setAspect(...)` (the
  same door the top format selector / project settings use) and
  shows a `segment-back__status` line + toasts; it does NOT write `seg.aspect`. **NO "Film" WORD** in the aspect /
  resolution menus (v1.97 FINAL, t_ab28eeb4) — plain `16:9`, `1080p`, `720p`; the film's own value is the UNSET row
  (`''`) carrying the plain label, and the same value is filtered out of the explicit rows so it appears ONCE.
  `ModelMenu` closes on pick,
  `mouseleave`, or a `mousedown` outside. `CardPicker`'s list is **portaled to `<body>` + `position: fixed`**
  (t_5d349b63) so the face's `overflow: hidden` / `rotateY` context can't crop it; it closes on pick, a `mousedown`
  outside (`root` OR `listRef`), Escape, and re-places on resize / capture-phase scroll. `nodrag nowheel` so a list
  scrolls without dragging/zooming. Proof: `src/__tests__/shot-card-back.test.ts`,
  `src/__tests__/ad-segment-card-picker-portal.test.tsx`.
- (C9 `MomentView.tsx` and the C17 in-board moment layout are both DELETED: the Storyboard is the shot list only.
  `moment-view-render.test.tsx` tests the moment data helpers only.)
- `SegmentCard.tsx` — the shot card. **Shape follows the PROJECT aspect on BOTH faces** (t_5ddc632c):
  `.segment-card` is `--card-w × --card-h` from `.muybridge-rf-canvas[data-aspect]` (muybridge-nodes.css) —
  never a hard-coded size. Front: video/poster + `segment-front__foot`. Back (top→bottom): the shared `Head`
  line (ONE header, both faces, v1.97 t_ab28eeb4 — badge · SHOT · Take · Job · Model, plain text) → prompt
  (flex 1) → `segment-back__settings` (Duration · seconds / Aspect ratio / Resolution) → foot (Properties left,
  New take right). The foot's model name is a **button** (`ModelMenu`) and the back's other pickers use
  `CardPicker` — both draw the SAME list the Properties panel draws (ONE builder, TWO doors); a pick writes the
  store field the panel writes (`modelPick`, `job`, `aspect`, `resolution`). `ModelMenu` closes on pick,
  `mouseleave`, or a `mousedown` outside; `CardPicker` portals its list to `<body>` (`position: fixed`,
  t_5d349b63) and closes on pick, outside click (root OR list), Escape, re-placing on resize / capture-phase
  scroll. `nodrag nowheel` so a list scrolls without dragging/zooming the canvas. Inside the card back,
  `.segment-back__settings` (Duration · Aspect ratio · Resolution) stays **one row of three at every card
  width** — squish + ellipsis, never wrap/stack (t_5d349b63). The card's ONE header line, both faces:
  `src/__tests__/shot-card-back-title-strip.test.ts`. Proof of the pickers: `src/__tests__/shot-card-back.test.ts`.
  **NO "Film" WORD** in the aspect / resolution menus — plain `16:9`, `1080p` (v1.97 t_ab28eeb4).
- `MuybridgePicker.tsx` — the card's `CardPicker` (portal list; `PickValue`; `CardPicker` named + default export;
  `groups` = titled rows, `display` = fixed button word, `title` = hover text — EVERY card list uses it: model, take, job,
  length, shape, size; owner GO 2026-11-13),
  extracted from `SegmentCard.tsx` in t_4213c193 so the Properties panel can draw it without the module cycle
  SegmentCard → SegmentSettings → SegmentCard; `SegmentCard.tsx` re-exports it so existing imports (incl. the
  portal test) are unchanged. The card's JOB row calls `pickShotJobFor` on pick — the SAME door the Properties
  panel's job row and the AD's `setShotFormat` use (t_4213c193, ONE action THREE doors), so a pick means
  `{ job, jobPicked: true }` everywhere and a job the shot's model can't make is REFUSED loudly.
- `muybridge-properties-panel.tsx` — the shot Properties panel's DUMB furniture (t_411ec85b, re-tabbed t_fee640cf):
  `PROPERTY_TABS` (**`['Inputs','Direction','Advanced','Tools']`**), `PropertyTabs` (`role=tab` + `aria-selected`),
  `InputRow` (the panel's ONE label/value grid row: icon + name | picker + role; `off` ⇒ greyed `NOT_ON_MODEL` "Not on this model", and `why` becomes a HOVER OVERLAY
  on the row's NAME — `.seg-asset__name.dv-tip[data-tip]`, never a `title` on the whole row: that bar floated up
  over the Frames row, t_264f7b09), `PanelNote` (warn = amber one-liner).
  **NO `Fold` any more** (t_fee640cf — nothing folds; its rows are the Advanced TAB as plain rows).
  **NO `Take length` row anywhere** (owner v1.98, t_a1017946) — the runner slices `runSeconds`
  (= `canonicalLength(job, seg.duration)`), exactly the shot's own length; an audio-to-video card carries no
  `tailSec`/`tailExtra` badge. Proof: `src/__tests__/no-take-length.test.ts`.
  No model list, no capability map, no store read — layout only. NO `ToolTile`: the Tools grid is the shared
  `CLIP_TOOLS` list rendered in `SegmentSettings.tsx` (one list, also used by the right-click take menu).
- `SegmentSettings.css` (owner 2026-11-13 polish, "blocky… the spaces are wrong") — the panel's LAST style layer, imported after
  segment-card.css: one padding `--sp-pad`, ONE grid (`--sp-label` | value, `--sp-row`) for `.dv-row` / `.seg-asset` / `.take-settings__row`,
  10px caps section heads, toggles = `--st-sel`, tabs = 4 equal columns in normal case (no caps / letter-spacing) with the
  `--st-sel-line` underline (round 2, 2026-11-13), house Radix selects (`PanelSelect`), the card's `CardPicker`s as `.seg-pick`
  (same select look), orange footer main action.
  A greyed `Row`/`InputRow` shows ONE muted `NOT_ON_MODEL` line instead of its controls. Proof: properties-header-and-air.test.ts.
- `SegmentSettings.tsx` Style LoRA row (your GPU only, 2026-11-12): pick from the GPU's `storytown/` + `LTX/` LoRAs (`useStyleLoras` → `listLoras`) + a strength → `seg.styleLora/styleLoraStrength` → shotSettings → /api/generate-video → `shotProviderOptions` → comfyui `buildRecipeInputs` roles `style_lora`/`lora_strength` (the recipes' LoraLoaderModelOnly 9500). The take's settings say it. LTX-15 (2026-11-13): the row writes through `lib/style-lora setShotStyleLora` — the SAME function the AD's styleLora params call; greyed via `styleLoraEngineOk` (your-GPU LTX, never DFR).
  PROJECT LoRAs (owner 2026-11-19): the menu = "Project default — <name>" ('' unset) · None ('none') · "This project" (Bible LoRAs by
  name → `bible:<id>`) · "On your GPU" (other style files); a "LoRA strength" slider 0–2 centred on Lightricks' 1.0; the row reads
  `shotLora` (lib/project-lora) and shows its plain line ("This engine can't use a LoRA — it will run without it" / "The X LoRA isn't
  on your GPU yet — install it" + Install it); greyed hover = `GPU_ONLY_HINT`; a GPU recipe without the slot is greyed too (`loraSlotOk`).
  The old Output node's Advanced → Style LoRA is legacy (migrated to a shot on restore); its "Control · IC-LoRA" group is left as it was.
- `MuybridgeNodeGraph` canvas connector (LTX-14, 2026-11-13): returns the drawn cable's `edgeId`; `registerCanvasEdgeReader(s, t, id)` reads React Flow's LIVE edges (`edgesRef` lags one render). Trap: never read back a just-drawn cable from `edgesRef`.
- `MuybridgeNodeGraph handleEdgesChange` (H-RT-28, 2026-11-13) = THE cut path (Shift/Alt-click, AD disconnectNodes, unlinkShot, Make box): a removed PICTURE cable into `segment-<id>` pins the shot's kind first (`segments pinKindOnCut` → `{job, jobPicked:true}`), so the wiring pass never turns Image to Video into Text to Video. Trap: never re-derive a kind on a cut.
- `SegmentSettings.tsx` `resolutionChoices(spec, manifestId, filmRes, isGpu, modelId?, aspect)` — cloud size rows say the REAL W×H (`pixelSize`, registry id via `BRIDGE_PROVIDER_ALIASES`); unmeasured = `resolutionLabel` + "· exact size shown after the first take" (owner 2026-11-13: never a bare 720p). `madeLength(durationRows, s)` → `useSegmentPlan().lengthMade` = the length really made (engine minimum wins); the card's Duration picker and the Make box LENGTH chip both show it. Your-GPU LTX recipe (`LTX_RECIPE_SIZE`): row 1 = '' = "1920×1088 · LTX's own size", then the film size at the shape "2560×1088 · fit to project 2.39:1" (an explicit pixel row); `sizeAtShape` matches a tier to an explicit row before '' (lock `ltx-recipe-size-lock.test.ts`).
- `SegmentSettings.tsx` `shotPlanRows(seg, ranked, filmAspect, filmRes)` / `shotPlanNow(seg)` (2026-11-13) — the card's chosen engine + duration / resolution / shape rows OUTSIDE React; `useSegmentPlan` calls it, the AD's Make box fill (lib/make-box/make-fill) too — one source.
- `SegmentSettings.tsx` — LENGTH LOCK (owner 2026-11-13): `useSegmentPlan().durationRows` = `shotLengths(chosen, job)` (ltx/video-cell —
  the run door's own lengths); `durationChoices(spec)` only where nothing is locked (follows the sound / not stated). The
  old "makes at least … billed" Properties note is GONE: the shot store sets the shot to an allowed length instead.
- `SegmentSettings.tsx` — the ONE model-list builder + shared plan hook. Its `Row` (name left / value right)
  takes an optional `note=` (string) and an `off`/`why`; BOTH become a HOVER OVERLAY on the row's NAME
  (`data-tip` on `.dv-row__k.dv-tip`, CSS `.dv-tip::after { content: attr(data-tip) }`, t_264f7b09 — the panel
  shows only names + values; the old t_550fd851 line-under-the-row is retired). **The panel header is the
  shot's NAME only (t_1545ba5e)** — no "Properties" word, NO job, NO time range, NO close × (the panel lives in
  the full-height Properties bar, ltx `editor/PropertiesBar.tsx`; the bottom-bar button opens/closes it). The name is `wired.label ?? (draft?'D':wired.number)`,
  the SAME source the card header reads; the header reads "Shot <name>" (`.seg-settings__kind` + the name, owner 2026-11-13). The FOOTER is ONE row: the
  orange `Make it` / `New take` main action + "Make it 4K" (`.seg-settings__upscale4k`, finished video shots only; what it does = its `title` hover tip) — no status line,
  no Delete, no model sub-line (the card header shows the model). Deleting a shot stays on the canvas/timeline
  (the editor Delete key → `deleteSegmentsById`; the card's right-click `TrackRulerMenu` "Delete shot").
  `buildModelOptions(ranked, cant)` (card door,
  no GPU rows) and `buildModelOptionsWithGpu(ranked, gpus, cant)` (panel door, GPU machines folded in after "Your keys").
  Both end with the greyed group `Can't make this shot` (`CANT_MAKE_TITLE`) built from `cant` — models the map
  knows that make this KIND of thing but can't take THIS shot (Card KF-5: greyed, never hidden). `planModels(job, keys, seconds)`
  returns `{ ranked, cant }`; `cant[].why` comes from `cantMakeReasonAt` in `capability-map.ts` (map-derived).
  Also exports `modelWhy`, `plainModelName`, `modelPickValue`, `useSegmentPlan`, `ModelOption[Group]`, `CantModel`.
  `modelPick` value = `manifestId|modelId`, GPU = `gpu:<id>|manifestId|modelId`.
  **The card's picker builders (t_5ddc632c) live here too** — `jobChoices(current)`,
  `durationChoices(spec, sec)`, `resolutionChoices(spec, manifestId, filmRes, isGpu)`,  `shapeChoices(spec, filmAspect, current)`,
  returning `PickChoice[]` (`{ value, label, off?, why? }`). **The aspect + resolution labels are PLAIN VALUES — no
  "Film" word** (v1.97 FINAL, t_ab28eeb4): `resolutionChoices` emits `1080p` / `720p` / … with the film's own size as
  the `''` (unset) row, and `shapeChoices` emits `16:9` / `9:16` / … with the film's own ratio as the `''` row — each
  appears ONCE (the film's value is filtered out of the explicit rows). **`shapeChoices` offers EVERY ratio** — the model's own
  `spec.aspects` list UNIONED with the standard vocabulary (16:9, 9:16, 1:1, 4:3, 3:4, 21:9, 2:3, 3:2, 5:4, 4:5); a
  vocabulary ratio the model can't make is greyed with `why` (`can't make X`), NEVER hidden (owner #5, t_f119c5ed).
  Never hard-code a preset list. `useSegmentPlan` returns them (± `filmAspect`, `filmRes`)
  alongside `ranked`/`cant`/`chosen`, so the card draws its five pickers from the panel's own facts. Proof: `src/__tests__/shot-card-back.test.ts`.
  The same file renders the shot's PROPERTIES body — FOUR tabs (t_fee640cf, see the trap below): `Inputs`
  (input rows; a KEYFRAMES shot draws `PicturesRow` — the numbered picture list with editable times, t_e40a799e),
  `Direction` (prompt, camera, drive-it, prompt tools, Model, `Synced sound`),
  `Advanced` (fps/avoid/seed/LoRA/bitrate/beat-sync, plain rows),
  `Tools` (the `CLIP_TOOLS` video grid with names). Every row keeps its old `update()` call — the tabs moved
  JSX, never logic. `Sect`/`Row`/`Seg`/`FramesRow` are the shared row furniture those tabs are built from.
- `MuybridgeNodeGraph.tsx` (~5500 lines) — the canvas. Sections, in order:
  - node types (~1–380): `cardNode` (picture), `shotCard`, `segmentNode` (video/sound,
    rendered by `SegmentCard.tsx`), `stickyNote`, `groupNode`
  - menus / toolbar / `CanvasCornerControls` (EXPORTED, ~498): the Arrange button (⧉) is ONE click →
    `arrange` (the storyboard wall; no menu, owner 2026-11-13). Beside it a ▲/▼ DIRECTION button sends `arrange-flip` and re-arranges at once, and a
    SEND TO TIMELINE button sends `send-to-timeline` (sends every selected SHOT card, mode
    'end'). **t_d73b0009: its icon is Iconly `iconly('menuAddTimeline')`** (`SendToTimelineIcon`),
    NOT the old ▶ glyph that read as PLAY — sized by `.st-canvas-send-icon` in `st-design.css`
    (needs `!important`; the iconly `<img>` carries inline width/height). Proof:
    `src/__tests__/canvas-send-to-timeline-icon.test.tsx` (static-markup render: an Iconly
    `<img>` and NO ▶).
  - menus / toolbar / `CanvasCornerControls` (~500–630, EXPORTED so a test can mount it): the
    corner toolbar. **EVERY icon is Iconly via `iconly(key)` — never a unicode glyph** (owner
    2026-10-26; the old + − ⊡ ⊠ ▶ are gone). Presentational: it dispatches every action on the
    `muybridge:menu` window event and reads NO canvas store, so it renders with no
    React Flow provider. Zoom in / Zoom out / Fit view / Arrange send `zoom-in`/`zoom-out`/`fit`/`arrange`
    (Arrange = one click, tooltip "Arrange cards (storyboard wall)", no menu); beside it a DIRECTION button sends
    `arrange-flip` — its glyph is Iconly `angle` (there is NO up/down arrow key in Iconly),
    rotated by CSS on `data-dir` in `src/styles/st-design.css` (`.st-canvas-dir[data-dir='above']`
    = -45deg, `[data-dir='below']` = +45deg; the old ▲/▼ glyphs are gone, t_4b69e2f7); the SEND TO
    TIMELINE button (`menuAddTimeline`) sends `send-to-timeline`. Icons sized by
    `.st-canvas-ctrl__icon` in `src/styles/st-design.css` (17px, `!important` — see the trap).
    **There is NO scissors/cut button** (t_4b69e2f7 removed it, owner 2026-10-26): the cut door
    is a CLICK on the cable itself, so the toolbar carries no selection-wide cut and no
    `edgesTouching`/`cutSelectedCables` helper. Do NOT add a cut button back.
  - Arrange preference storage: only the DIRECTION, in `ltx/muybridge-handle.ts`
    (`readArrangeInputsAbove`/`writeArrangeInputsAbove`, key `muybridge-arrange-direction`, PER PROJECT) — ONE rule
    shared by the canvas and the AD's `arrangeCanvas` tool. The old preset key `muybridge-arrange-orientation`
    is never read (ignored, 2026-11-13)
  - state incl. `spacingMultiplier` (~600)
  - `handleAutoLayout(inputsAbove, settling?)` — **Arrange** = `planWall` (the storyboard wall, ONE layout):
    hands it every card (real sizes) + cables + cut order, writes ONLY `position` per card in ONE
    `assembleArrangedNodes` merge, then the settle effect fits.
  - `onNodeClick` (~5002, bound ~5183): a clicked card is RAISED — `zIndex = maxZ + 1` (Stack needs it)
  - `onMenu` — the `muybridge:menu` command bus (~5280); `arrange` and every retired preset command
    (`ARRANGE_OLD_CMDS`: arrange-timeline/-grid/-stack/-fan/-row/-column/-storyboard/-last) → `arrangeCanvas()`
    (the wall). `arrange-flip` flips the direction and re-arranges. `send-to-timeline`
    → `handleSendSelectionToTimeline()` (the send button's command; the SELECTED shot cards, one send).
    `cut-selected` is GONE (t_4b69e2f7) — the cut is a click on the cable, not a command.
  - `sendShotsToTimelineNow(shotIds)` / `handleSendToTimeline(nodeId)` /
    `handleSendSelectionToTimeline()` (~5530) — the canvas halves of "Send to timeline"
    (t_ef5e877f). Both call the SAME handle door (`getShotTimelineSender()` in
    `ltx/muybridge-handle.ts` → `sendShotsToTimeline` in `ltx/send-to-timeline-door.ts`), mode
    'end' — the shot card's menu row and the toolbar button can never disagree. Only
    `segment-<id>` ids are sent (identity by id), a refusal is a toast in the door's own words,
    and success names the count + start. `null` sender → a loud toast, never a no-op.
- `muybridge-row-layout.ts` — **The Arrange engine = THE STORYBOARD WALL (2026-11-13):** pure
  `planWall(cards, edges, shotOrder, opts)` — Bible shelf on top (`WALL_SHELF_TYPE`), one column per shot
  (`WALL_SHOT_TYPE`, sound shots too) in cut order: inputs (walk cables BACK) ▲, shot, finishing (walk cables
  FORWARD, cable order) ▼; first shot in cut order claims a shared card; everything else PARKED in one wrapped
  block under the last line. Only `ARRANGE_STAYS` (group frames) stay. ONE layout, no presets (owner 2026-11-13);
  only `inputsAbove` (▲/▼). `handleAutoLayout` hands it every card except frames + grouped cards, merges
  with ONE `assembleArrangedNodes` call, frames via `dropBelowFrames`. Proof: `muybridge-arrange-wall.test.ts`
  (incl. the guard: every type in the canvas's `nodeTypes` gets a place).
  ROUND 2 (2026-11-13): sizes = `sizesByKind` over the canvas's `realSize` (internal measure → user measure → DOM);
  a shot's inputs AND its finishing tail wrap `WALL_MAX_DEEP` deep (`deepWrap`, cable order); with a pane shape every line length is
  tried (`layout(k)`), best whole-board fit zoom wins; `fitAllCards` = `fitViewportFor` (centred), run by the
  settle effect after the positions commit; `settleArrange` re-plans ONCE when moved cards measure differently.
  Proof: `muybridge-arrange-wall-round2-lock.test.ts`; one-layout lock `muybridge-arrange-one-lock.test.tsx`.
  OLDER ENGINE (no canvas caller since 2026-11-13, kept + tested until the owner says): `planRowLayout()` +
  `pictureForSegment()`, `planArrangedCards`, `nudgeApartLoose`. The notes below describe it.
  The canvas stacks in TWO y-BANDS (t_36753f91): the STORYBOARD band (every picture that feeds
  nothing — the shot-N row + loose pictures) at the top, and the ARRANGED band (each segment block:
  its feeders ABOVE, its shot BELOW) `gapY` under it. The storyboard band's live y is the caller's
  (`opts.storyboardY`/`storyboardH`) — those cards are LEFT WHERE THEY ARE, never re-homed.
  A block = one SHOT + its FEEDERS (head `feedsFromPicture` + every id in that shot's `stills`).
  ALL feeders sit ABOVE the shot (flat for Row, on the arc for Stack/Fan); the shot(s) below
  (t_b84138da — owner: "the top feeds the bottom"). A block reserves its OWN MEASURED footprint
  (`half` = widest feeder/shot overhang past the centre line, floor `2·cardW`) and the next block
  starts past it — never a fixed `2·cardW`, or a 3+ card fan draws over its neighbour.
  FAN's arc drops each LEVEL by `FAN_LEVEL_RISE` (28px, capped at `gapY/2`) so the middle feeder is
  highest and neighbours swing out AND DOWN — a raw `(1−cos step)` fell ~1.5px and read as flat.
  Proof: `src/__tests__/muybridge-row-layout.test.ts`, `muybridge-pictures-fan.test.ts`,
  `muybridge-fan-mixed-canvas.test.ts`.
  Also the pure `assembleArrangedNodes(prev, buckets)` (t_224477c2) — the ONE place that decides
  which nodes SURVIVE an arrange. Every node in `prev` that no bucket claimed is carried through
  by id, with its current position, so Arrange ONLY moves cards. Proof:
  `src/__tests__/arrange-keeps-cards.test.ts`.
  **ONE gap set + ONE entry point for every Arrange mode (t_8f911c2c).** `CARD_WIDTH = 480` (the
  real card family — NOT `NODE_WIDTH = 280`), `ARRANGE_GAP = { x: 120, y: 140 }`, and
  `seedShotX(i, cardW = CARD_WIDTH, gapX = ARRANGE_GAP.x)` live here and are the ONLY place a
  card's width/gap may be written. `planArrangedCards(cards, opts)` is what the ⧉ Arrange button
  runs: it takes every canvas node (id + React Flow `type` + MEASURED box), maps it to a `RowCard`
  (the same blocks `planRowLayout` knows) and delegates — so a card with NO place in a block (a
  shot that is not on the active timeline: shot-8 … shot-17 live) is PARKED, spaced by the same
  gap, never DROPPED and never left on its overlapping seed. The canvas must hand `handleAutoLayout`
  the WHOLE `prev` list, not just the pictured nodes. Proof:
  `src/__tests__/muybridge-arrange-spacing.test.ts` (19) + `muybridge-arrange-v198-proof.test.ts`
  (6, the real v1.98 dump: 6–8 overlapping pairs per mode BEFORE → 0 AFTER).
  **GROUP FRAMES ARE OCCUPIED SPACE (2026-11-09)** — `dropBelowFrames(cards, frames, gapY)` → the px the whole
  arranged set moves DOWN (together) so no arranged card lands on a group frame; `handleAutoLayout` applies it to the
  row/derived/unconnected/sticky buckets. Frames and grouped cards stay put. Test: `muybridge-group-ids.test.ts`.
  **THE LOOSE-CARD NUDGE (t_98960e5f)** — `nudgeApartLoose(loose, fixed, gapX = ARRANGE_GAP.x)` →
  `Map<id, {x,y}>` of ONLY the cards that moved. Owner rule #4 says a loose picture is LEFT WHERE
  IT IS (t_36753f91) and the arrange skips it; but rule #5 says no two cards may overlap, and the
  live board proved the two must be read TOGETHER: shot-8…shot-14 feed nothing, so they kept their
  OLD saved row (`x = 3780 + i·420` at y 60 — a 420 step for a 480 card ⇒ 60 px of overlap) in
  EVERY mode, because seeding (`seedShotX`) only helps a card with NO saved position. So a loose
  card is never re-homed and never changes y; it only slides RIGHT along its own row by the
  SMALLEST amount that leaves `gapX` clear of everything it overlaps. `fixed` = the arranged cards
  (never moved, their positions win). Row-major then left→right, each nudged card becoming an
  obstacle for the next, so a chain cascades into one evenly spaced row and the row's left-most
  card never moves. `CARD_H_FALLBACK = 270` (the real 480×270 card box, used ONLY by this overlap
  test — never a node width) and `ROW_TOL = 4` (±4 px = one row, owner) live here. Pure — no React,
  no store — so the rule is provable on its own. The canvas calls it ONCE, inside
  `handleAutoLayout` after `arrangedRow` is built, and applies the moves as one more bucket of the
  SAME `assembleArrangedNodes` merge (so Arrange stays ONE undo step). Proof:
  `src/__tests__/muybridge-loose-nudge.test.ts` (21: the pure rule, the call site, and the REAL
  live fixture `fixtures/muybridge-arrange-v198-live.json` whose `savedPos` carries shot-8…14's
  true x/y → 0 overlaps outside the Stack piles in every mode).
  **THE ONE TIDY LAYOUT (t_59585f52)** — owner 2026-10-29: "a good layout, organized and clean.
  Make it happen." Axon, live (Klotho First, 71 cards): Fit View framed all 71 but the board was
  still two far clusters (segments left, a long loose row far right), so everything was tiny —
  positions saved BEFORE the layout fixes are never re-laid out.
  Two pure additions, both in `muybridge-row-layout.ts`:
  • `opts.parkLoose: 'right' | 'below'` (default `'right'` = reviewed behaviour, unchanged). On
    `'below'` EVERY card no block claimed — the loose storyboard pictures AND the `'other'`
    strays — goes into ONE wrapped block DIRECTLY BELOW the arranged band, storyboard order,
    at `wrapBudgetFor(gridWidth)`. Nothing is re-homed to the right.
  • `gridWidth` is now honoured by TIMELINE too (it was GRID-only), so the block row WRAPS at the
    wrap budget. Pass NO `gridWidth` and TIMELINE is still ONE line (the pure tests do this).
  • `isSpreadBoard(bounds, naturalWidth, minPx?, factor?, paneAspect?)` + `TIDY_MIN_WIDTH_PX = 8000`,
    `TIDY_SPREAD_FACTOR = 3`, `TIDY_MIN_TALL_FACTOR = 0.5`: the ONE "is this board a spread"
    judgement. Width test `max(8000, 3 × natural width)` PLUS a SHAPE test (t_11106a22): when the
    pane is WIDER than tall (`paneAspect > 1`) a board taller than `0.5 ×` its own width is a
    spread — this is what re-tidies boards left by the first tidy. A narrow pane never fires it.
  **WRAP TO THE PANE'S SHAPE (t_11106a22)** — owner 2026-10-29, after the first tidy merged: width
  was bounded (2 640 px) but the board was 15 930 px TALL (bands wrapped at 3 cards × 28 rows) in a
  ~3–4.5 : 1 pane, so Fit View zoomed to scale 0.02. New pure helpers: `columnsForAspect(n,
  paneAspect, cellW, cellH)` (cols ≈ `ceil(sqrt(n · paneAspect · cellH / cellW))`, returns 0 with no
  viewport) and `paneAspectOf(w, h)`. New opts `cols`/`paneAspect`/`cellW`/`cellH`: when `cols > 0`
  the block row wraps at `cols` BLOCKS per line (cols wins over the px budget) and `parkWrappedBelow`
  TILES the loose page in `cellW`×`cellH` cells on the same column grid. 71 cards @ 4.48:1 → 16
  cols, board ≈ 3.5:1, fit scale ≈ 0.18. The canvas hooks: `handleAutoLayout` passes `gridWidth`
  (from viewport/zoom) + `cols`/`paneAspect`/`cellW`/`cellH` + `parkLoose: 'below'`; `tidyRanRef`
  runs the SAME arranger ONCE after `restoreDone` when
  `isSpreadBoard(boundsOfCards(...), wrapBudgetFor(w), undefined, undefined, paneAspectOf(w, h))`.
  Proof: `src/__tests__/muybridge-tidy-layout.test.ts` (23).
  ⚠️ `parkLoose:'below'` SUPERSEDES owner rule #4 ("a loose picture is left where it is") on the
  ARRANGE path — that is exactly the tidy the owner asked for. The `'right'` default keeps every
  pre-existing test and the `nudgeApartLoose` behaviour intact.
- `muybridge-viewport.ts` (t_a86c69b4) — pure "does the camera show the board?" core, no React.
  `viewportBounds(vp, pane)` (the visible flow-space box), `viewportIntersects(box, a, b)` (overlap,
  border = hit), `viewportShowsCards(vp, bounds, pane)` (does it overlap ANY card box),
  `framedOnOpen(vp, bounds, pane)` → `'keep' | 'fit'` (no saved viewport → fit; a viewport showing
  no cards → fit; a user viewport with cards → keep). Proof:
  `src/__tests__/muybridge-open-framed.test.ts`.
- `muybridge-frame-export.ts` — the frame-export core (t_2f9dcdbe; LOUD GUARD t_18f6aaa4):
  `FrameExportSide` = 'first' | 'last' | 'middle' | seconds (GPU TEST H4); `frameTime(which, duration)` = the seek time
  (past the end = the last frame); `sideWord` names it. `MediaKey.frameExport` writes a time as "2.50s".
  `runFrameExport(surface, segmentId, which)` grabs first/last frame of a shot's SELECTED take at
  full res and drops a picture card beside the video (`frameCardPosition` — first → LEFT, last →
  RIGHT; no cable). `MuybridgeNodeGraph.tsx` registers it as a thin adapter (injects the live
  canvas surface, incl. `inspectFrame`); the AD tool and the card menu both reach the SAME fn via
  `exportShotFrame` in `ltx/muybridge-handle`. Refuses (returns null) when node/clip/video/draw is
  missing. **THE LOUD GUARD (t_18f6aaa4):** `frameRefusal(which, segmentId, ins)` (pure) judges a
  decoded grab — `< MIN_FRAME_SIDE` (16) on either side OR `uniform` (all one colour) → the export
  THROWS `FrameExportRefused` BEFORE any Bin write or card, so a 1×1/blank grab can never be filed
  behind a green success. Success carries `width`/`height` so the AD states the real size.
  Proof: `src/__tests__/chain-removed-frame-export.test.ts` (verdict + wired guard),
  `src/__tests__/frame-export-loud-guard.test.ts` (the REAL decode path).
- `old-upscaler-migration.ts` — ONE-DOOR (2026-12-08) `migrateOldUpscalers(extras, edges, aspect)`: a saved old Upscale Video modifier → the Upscale card (`upscaleNode`), same id + wires; called by MuybridgeNodeGraph's restore.
- `muybridge-wiring.ts` — GROUPS BY ID (2026-11-09): `persistGroupMembers` (save: `shot-N` → `shotrow-{id}`),
  `restoreGroupMembers` (load: lasting id → today's card; an OLD `shot-N` member kept only if today's shot-N has no lasting
  id or its saved spot is inside the frame, else dropped + counted → toast), `collapseGroupsOnLoad` (saved-collapsed group:
  cards hidden, outside cables on the chip), `unrerouteForSave` (a cable on a chip saves its real ends). Wired in
  MuybridgeNodeGraph's restore + autosave + localStorage-migration write; new segment cards of a collapsed group arrive hidden.
- `muybridge-wiring.ts` — picture→video edge wiring + `LAYOUT_STORAGE_PREFIX` (canvas wiring
  persists in the PROJECT STORE, not localStorage — #67). Also the pure order core:
  `deriveSequenceOrder(edges, shotIndices)` walks the gold `sequence-out`→`sequence-in` edges
  (hopping over non-shot nodes) and returns the story order, or `null` unless the graph is ONE
  complete chain over every shot; `applySequenceOrder(prev, ordered)` applies that order to any
  `{shotIndex}[]` (identity by shotIndex; shots not in `ordered` keep their place at the end).
  Rewire = re-edit: `MuybridgeNodeGraph.tsx` calls the first, `MuybridgePanel.tsx` the second.
  Proof: `src/__tests__/muybridge-rewire-reorder.test.ts`.
  Also the PICTURE-WIRE reader (t_870cf5ae): `PICTURE_HANDLES` / `PICTURE_HANDLE_ORDER`
  (`['pictures','first','last','more']`), `isPictureHandle(h)`, `resolvePictureWires([{handle,key}])`
  (collapse every picture wire into ONE ordered KEY list, live port first, deduped by key),
  `orderedPictureEdges(edges)` (same order, EDGE-wise, for the shot-info pass). One rule, both readers.
  And the HANDLE MIGRATION (t_b84138da): `LIVE_PICTURE_HANDLE` (`'pictures'`), `migratePictureHandle(edge)`
  (idempotent: `first`/`last`/`more` → `pictures`, old role kept as `data.frame`), `migratePictureHandles(list)`.
  Proof: `src/__tests__/muybridge-pictures-fan.test.ts`.
  And the ONE FEEDER READER (t_65b3e1a8): `isPictureFeeder(edge, isPictureNode, isSegmentNode?)`,
  `feederEdges(list, isPictureNode, isSegmentNode?)`, `fedSegmentIds(list, isPictureNode)` — a feeder is
  ANY edge with an `isPictureHandle` target from a picture node (caller injects `isPictureNode`/`isSegmentNode`
  so the module stays node-shape-agnostic). NEVER key on the edge id or `sourceHandle`. Shared by Arrange
  (Fan/Row/Stack) and the `feedsSomething` storyboard pass. Proof: `src/__tests__/muybridge-fan-handdrawn-wires.test.ts`.
  And GOLD = THE TIMELINE (t_40cabfd0): `applyTimelineRequest(prev, req)` is **THE ONE
  order door** both doors call — `{mode:'putAfter'|'takeOff'|'move'}`; a refused
  request returns `{ok:false, reason}` (never a silent no-op); identity is `shotIndex`.
  **t_fe4e1d17 DROPPING A CLIP:** `putAfter`'s `to` may now be a shot NOT yet on the
  timeline — pass `entry` (the shot record) and it is INSERTED right after `from`
  instead of refused; `applyPutAfter` carries the same overload. Without an `entry`
  an off-timeline target is still refused loudly (never a silent drop).
  `onTimelineShotIndexes(orderedShots, segments, keyByShotRowId)` = which shots are ON
  the timeline (a segment with a `clipId` + a `firstKey` matching the shot's picture key)
  — the gold set; a storyboard IMPORT has no clips so it draws NO gold.
  `MuybridgePanel` owns `orderedShots` and registers the door (`registerTimelineOrderSetter`
  in `ltx/muybridge-handle`) → the AD's `setTimelineOrder` tool calls the SAME function.
  Proof: `src/__tests__/gold-timeline-order.test.ts`, `ad-timeline-order.test.ts`.
  **t_fe4e1d17 / t_47f7310f — THE STORYBOARD STOPS AT THE STORYBOARD.** Owner: a
  Storyboard reorder must NEVER reach the Muybridge; the Muybridge's own order (the
  gold cable / timeline) is saved WITH the project and restored on load.
  `mergeStoryboardShots(prev, approved)` is the ONE sync rule `MuybridgePanel`'s
  `useEffect([approvedShots])` runs: a surviving shot (matched by `shotIdentity` —
  `shotRowId`, NEVER array position) is patched in place (picture/label/cdnUrl/version);
  a shot gone from the storyboard disappears; a brand-new shot is APPENDED at the END
  (off the timeline — no gold until a clip lands). A pure no-op (a reorder) returns the
  SAME array reference. `persistShotOrder(orderedShots)` → the id list
  (`shotrow-{id}`/`shot-{idx}`) saved in `CanvasWiring.shotOrder` (schema.ts) — the SAME
  wiring record the canvas autosaves, never a second store (#67 rule). `readSavedShotOrder
  (saved, liveIds)` restores it on first open (a shot the save never named is appended,
  never inserted mid-timeline; `null` → caller seeds ONCE from the Storyboard, never
  again). `migrateLegacyShotIds` is the one-time `shot-N` → identity translation for an
  old positional save. Proof: `src/__tests__/muybridge-storyboard-unlink.test.ts`.

- `muybridge-edges.tsx` — edge rendering; the yellow cut chain. `dressEdge` gives gold
  `sequence-out` wires `type: 'straight'`, so neighbours join as one horizontal SIDE-to-SIDE line
  (no bezier loop over the pictures — t_e0461fa0 regression). `dressEdge` ALSO stamps `mb-cuttable`
  on EVERY cable (the hover = "this click cuts" arm, t_942a0de1) and carries the canvas-only
  `data.videoSource` hint the frame label reads. `frameChoiceLabel(frame)` is the ONE wording for a
  picture cable's frame choice ("First frame" / "Mid frame" / "Last frame" / "Picked frame") — the
  always-visible label and the right-click "Which frame" menu read the same four keys.
  **t_db1fc890:** `KindConnectionLine` lives HERE and nowhere else (the canvas's duplicate is
  DELETED — the canvas IMPORTS this one). It paints GOLD when a drag from a HUB source is
  SIDEWAYS (`isHubSourceHandle(fromHandle?.id) && cableKindForDrag(toX-fromX, toY-fromY) === 'sequence'`,
  gold = `GOLD.body` from `cascade-palette` — never a new gold), else today's handle colour.
  **t_4b69e2f7:** `dressEdge` ALSO has no duplicate in the canvas any more (the canvas's copy was
  deleted for the same reason `KindConnectionLine`'s was — a local copy silently wins over the
  import and the cable loses `mb-cuttable`, which is exactly why hover-to-red was dead live). The
  canvas now imports `dressEdge` from here at `MuybridgeNodeGraph.tsx:46`, and the RESTORE path
  dresses every edge it rehydrates from a saved project (`candidates.map(dressEdge)`, so OLD
  cables get `mb-cuttable` after a reload too — `dressEdge` must stay IDEMPOTENT). Guard:
  `src/__tests__/muybridge/cable-hover-cut.test.tsx` reads the canvas SOURCE and fails if
  `function dressEdge` / `function KindConnectionLine` reappear there.
- `muybridge-connect.ts` (t_f326192d) — **THE ONE MEANING RULE.** the owner: cables connect to the
  WHOLE CARD, not one dot; the meaning comes from WHAT is connected. `resolveConnectionMeaning({sourceKind,targetKind})`
  → `{ok:true, meaning:'picture'|'sound'|'timeline'|'prompt', sourceHandle, targetHandle}` or a
  LOUD `{ok:false, message}` (short plain sentence — e.g. "A picture takes no cables — pictures
  only feed shots."). `refusalMessage`, `meaningColor` (blue/green/gold), `nodeKindFromType(type, isSound?)`,
  `CONNECT_HUB_OUT`(`'out'`)/`CONNECT_HUB_IN`(`'in'`) — the NEUTRAL hub ids every card carries (ONE
  small grab spot + whole-body drop target). Called by the canvas's `isValidConnection`/`onConnect`
  AND the AD's `connectNodes` tool — NO copy. Proof: `src/__tests__/muybridge-connect-meaning.test.ts`.
  **t_50fc8b6f:** `nodeKindFromType` has a `case 'soundNode': return 'sound'` (the green card was
  'unknown' → every green cable refused), and **sound → shot AND sound → sound are GREEN**
  (`audio-out`→`audio-in`).  The shot card now MOUNTS that `audio-in` port (see `SegmentCard`
  above), so the rule's port exists on the card it names.
  **t_db1fc890 — THE COMPASS CABLE (the DIRECTION of the drag picks GOLD or BLUE).** A hub drag
  carries no role, so the kinds alone always made a picture→shot BLUE. Three pure exports add the
  one fact the kinds can't tell you — the hand's direction:
  · `cableKindForDrag(dx,dy): 'sequence'|'belonging'` — the COMPASS that paints the LIVE line:
    |angle from horizontal| ≤ `COMPASS_GOLD_DEG` (35) → 'sequence' (gold); under
    `COMPASS_MIN_TRAVEL_PX` (12) of travel → 'belonging' (no gold flicker at birth).
  · `cableKindForDrop(px,py,rect): 'sequence'|'belonging'` — where it LANDS **wins**: the target
    card's LEFT/RIGHT `COMPASS_SIDE_QUARTER` (0.25) → 'sequence'; top/bottom/centre → 'belonging'.
  · `buildCompassConnection(src,tgt,kind,srcKind,tgtKind,srcRect,tgtRect)` — the FINAL pair:
    `sequence-out`→`sequence-in` ('timeline'), the pair SWAPPED when the target is LEFT of the
    source (target on the RIGHT = next, LEFT = before); a LOUD refusal (`GOLD_REFUSAL` =
    "Gold cables join pictures and shots in order.") when a card can't carry gold. Gold needs BOTH
    ends to be `isTimelineCard` (`/^shot-\d+$/`) — a loose `importNode` (`pic-N`) has NO timeline
    position, so it refuses HERE with the one sentence rather than fail later in `runGoldCable`
    with a different one. `canCarryGold(kind)` = picture|shot.
  **t_a3557818 — THE DROP SIDE IS READ FROM THE POINTER, NEVER FROM `onConnectEnd`** (the repair:
  `onConnect` runs BEFORE `onConnectEnd`, so a drop point recorded in `onConnectEnd` was always the
  PREVIOUS gesture's — gold painted, nothing connected). `handleConnectStart` tracks the last client
  point in `lastPointerRef` (its own `mousemove`/`touchmove` window listener keeps it fresh — RF 12.10
  has **no `onConnectDrag`**) and toggles `html.mb-connecting--gold`; `onConnect` does
  `dropFromPointer(lastPointerRef.current, screenToFlowPositionRef.current, tgtRect)` where `tgtRect`
  is `nodeRectRef(connection.target)`, and a `'sequence'` kind is written through the SAME
  `runGoldCable` door a gold cable uses (ONE Ctrl+Z, the timeline still asks). `handleConnectEnd`
  only CLEANS UP: on a hub drop it defers the clear by one turn (`setTimeout(…, 0)`) so the
  synchronously-dispatched `onConnect` can still read the pointer.
  `dropFromPointer(clientPt, screenToFlow, nodeAbs)` (pure, in `muybridge-connect.ts`) maps the client
  point to flow px, decides it is over the card, and asks `cableKindForDrop` with a ZERO-origin box of
  the card's size (that fn measures against a rect's OWN origin); `null` = not over the card → blue.
  Proof: `src/__tests__/muybridge-compass-cable.test.ts` (pure rules + the wiring pinned to source).
  **t_5605f2b2 — A SIDE-STRIP RELEASE IS FINISHED IN `onConnectEnd`.** Both card side strips are
  `type="source"` hubs, and React Flow's default STRICT mode REJECTS source→source *before*
  `isValidConnection`/`onConnect` — so a cable let go ON a card's strip produced no gold edge. The
  release handler now resolves it itself: `resolveSideDrop({fromHub, madeEdge, overNodeId, kind})`
  → `'gold'|'blue'|'cancel'|'none'` (pure, in `muybridge-connect.ts`) decides, and the canvas runs the
  SAME doors `onConnect` uses (`runGoldCableRef` / `onConnectRef` with the hub pair) — NEVER a raw
  `addEdge`, and do NOT switch the canvas to `connectionMode="loose"`. The drop point is the SCREEN
  point (`lastPointerRef`, else `state.pointer`) — NOT `state.to`, which xyflow fills with the target
  handle's FLOW point when the release is valid and a raw SCREEN point when it is not (the old
  `pointFromFlowish` reader was removed as dead/mixed-space). A `connectMadeEdgeRef` flag (set at
  every place `onConnect` makes an edge) stops the release handler re-making what `onConnect` already
  made. Proof: `src/__tests__/muybridge-gold-side-drop.test.ts`.
- **TOOLS-B1 (2026-11-07) — the Merge card breaks the hub rule on purpose.** `MuybridgeMergeNode.tsx`
  is the only card with THREE real per-port target handles (`MERGE_HANDLES.fgIn/bgIn/matteIn` — Foreground/
  Background/Matte) instead of the whole-card `CONNECT_HUB_IN`; it needs to know WHICH port a cable landed
  on. `resolveMergeConnection({sourceNodeId,targetNodeId,sourceKind,targetHandle})` in `muybridge-connect.ts`
  is its OWN small rule (picture/shot in, no self-loop) — the canvas's `isValidConnection`/`onConnect` check
  `isMergeInputHandle(targetHandle)` FIRST and branch to this rule before the hub/`resolveConnectionMeaning`
  logic ever runs, because a Merge input handle id is not in `VALID_CONNECTIONS` and would otherwise be
  misread as a hub target. `ltx/merge-card-run.ts` (`runMergeCard`) reads the wired inputs by node id and
  calls the existing `mergeClips`; the "Make it" button and the AD's `makeToolCard` (TOOLS-H3) both call it.
  Proof: `src/__tests__/merge-card-run.test.ts`.
- **TOOLS-H3 (2026-11-08) — the AD can set Merge's own controls.** The card's settings spec
  (`MergeSettings`/`MERGE_MODES`/`DEFAULT_MERGE_SETTINGS`/`validateMergeSettings`) lives in
  `src/lib/compose-merge/merge-graph.ts` — `MuybridgeMergeNode.tsx`'s COMPOSITE controls (Mode, Opacity, Edge
  soften, Edge grow, Position x/y, Scale) and the AD's `makeToolCard({settings})` both read it; the AD writes
  through the SAME `updateCardData`/`onChange` path, never a second write. See
  `src/lib/assistant-director/MAP.md` TOOLS-H3 for the AD side.
- **TOOLS-B1 fix 2 (t_efb8dce6, Axon live check, 2026-11-07) — two holes, one root cause.** (1) The
  port labels ("Foreground"/"Background"/"Matte (optional)") were absolutely positioned against the
  WHOLE card's height, so as the card grew (error line, running state) they drifted onto — or on
  top of — the `Mode`/`Edge soften` settings rows. Fix: the three `<Handle>`s and their labels now
  live inside one `.mb-tool-card__ports` box (fixed `height: 78px`, normal document flow, directly
  under the header and above `.set`) — their `top` percentages are relative to THIS box, never the
  card's total height, so they can never reach the settings list. (2) "Make it" with nothing wired
  looked silent — no error, no toast — but the click handler and `runMergeCard`'s loud-error path
  were both already correct; the SAME absolute-positioned label overlay (a later sibling, painted
  ABOVE `.set` in z-order) had default `pointer-events: auto` and sat over part of the card,
  swallowing clicks meant for the settings/Make-it button. Moving the labels into the in-flow
  `.mb-tool-card__ports` box (with `pointer-events: none` on the label text) fixed both the overlap
  AND the eaten clicks. Also fixed: the card read as cut off at the right edge until a window
  resize — `newMergeNode`/`newMatteNode` (`muybridge-node-factory.ts`) now set an explicit top-level
  `width: 480` matching the card's own CSS width, so React Flow reserves the space on the FIRST
  paint instead of waiting for a ResizeObserver pass. Proof: `src/__tests__/merge-card-component.test.tsx`
  (real `<ReactFlow>` mount + real click; asserts the card shows `.mb-tool-card__error` AND fires
  `appToast.error`, never silent).
  **TOOLS-B3 supersedes the fix-2 `.mb-tool-card__ports` box** (78px box, % tops — deleted). Rule now:
  a tool-card handle's `top` is measured in px from ITS row by `ToolCardShell`; never a % of any box.
  jsdom card tests must `import './helpers/rf-jsdom-shim'` (React Flow's `updateNodeInternals` needs
  `DOMMatrixReadOnly`).
- **TOOLS-B2 (2026-11-07) — the Matte ("Alpha Gen") tool card.** `MuybridgeMatteNode.tsx` is a
  `matteNode` with ONE real target handle (`MATTE_HANDLES.clipIn`) and ONE real source handle
  (`MATTE_HANDLES.matteOut`) — same reasoning as Merge: it needs a dedicated output so its cable
  keeps a DIFFERENT colour (dashed chalk `#ece6d8`, `MATTE_CABLE_COLOR` in `muybridge-edges.tsx`)
  wherever it lands, never the whole-card hub. `resolveMatteConnection` (its own clip-input rule,
  `muybridge-connect.ts`) gates its input; `resolveMergeConnection`'s `sourceKind === 'matte'`
  branch gates its OUTPUT into Merge — a matte source may feed ONLY `MERGE_HANDLES.matteIn`
  (any other Merge port is refused: "A matte only feeds the Matte port."), and that branch is
  what hands back `MATTE_HANDLES.matteOut` as the edge's `sourceHandle` so the chalk colour
  sticks. Engine picker reads `toolEngines('video-matte', ctx)` (never a hand-kept list) and
  shows each engine's name/truth as pills (same shape as Recast's `recastPills`). "Make it" calls
  `ltx/matte-card-run.ts`'s `runMatteCard` (reads the wired clip by node id, calls the ONE door
  `runFinishingTool`); a `pending` result (job billed, still being made) is stored as
  `{jobId, resumeToken}` and resumed ONCE on mount via `resumeMatteCard` — never resubmitted.
  **Review fix (2026-11-07):** while `pending`, the card shows a "Check again" button (nodrag,
  calls `resumeMatteCard`) instead of a disabled Make it, AND re-polls every 15 s via a timer
  gated by `shouldPollMatte` (never two polls in flight at once) — a mount-only poll left a
  still-cooking job stuck until reload. `runMatteCard` is NEVER called while pending (that would
  bill a second job). Proof: `src/__tests__/matte-card-run.test.ts`.
- **t_0abff331 — `nodeRectRef` READS REACT FLOW, NOT THE USER NODE.** The old body read
  `n.internals?.positionAbsolute` off `nodesRef.current` — but those are the APP's user nodes, whose
  live keys are `id,type,position,data,measured`: there is NO `internals` (only RF's nodeLookup /
  `getInternalNode()` has it). So it returned `null` on every real drag → `dropFromPointer` never ran
  → kind undefined → the drop silently cancelled. The shape that made the old tests green (fake nodes
  WITH `internals`) is a shape the live app never has. `nodeRectRef` now does
  `rfInstance.current?.getInternalNode(id)` and hands BOTH nodes to the pure
  `cardRectFrom(userNode, internalNode?)` (`muybridge-connect.ts`): abs pos from
  `internalNode.internals.positionAbsolute`, size from `internalNode.measured ?? userNode.measured`;
  fallback `userNode.position` ONLY when there is no internal node AND `!userNode.parentId` (a child's
  `position` is parent-relative). Never null for a real measured top-level card. The `onConnect` gold
  door and `handleConnectEnd` both call `nodeRectRef`, so both inherit the fix.
  `resolveSideDrop` gained a 4th outcome: ON a card but unjudgeable (rect or pointer missing) →
  `'unreadable'`, which TOASTS `UNREADABLE_DROP_MESSAGE` ("Couldn't read where the cable landed — try
  again") instead of a silent nothing. Only a release over EMPTY canvas (`overNodeId` null) stays
  silent `'cancel'`. Proof: `src/__tests__/muybridge-gold-rect.test.ts`.
- `muybridge-sound-link.ts` (t_50fc8b6f) — the GREEN CABLE's MEANING, pure: `soundClipIdOfPayload`
  (the durable `sourceClipId` a green cable carries; null — refusal — for a Bin/import card with no
  clip, or a `blob:`/`data:` id), `soundLinkTargetOfNodeData` (the shot card's `segmentId`),
  `soundLinkEdgeData` (what rides `edge.data` on an ACCEPTED cable, so it can be read back).
  The canvas's `applySoundCableLink` turns it into the ONE write — `linkShotToSound`
  (`@/lib/segments`), the SAME function the timeline clip menu's Link uses.
  **A REFUSAL HAS NO EDGE DATA (t_a9c3ffe4)** — the old refusal carrier is DELETED; a refused
  green cable is simply not drawn (see the trap below).
  No React, no store. Proof: `src/__tests__/muybridge-sound-cable.test.tsx`.
- `muybridge-disconnect.ts` (t_3cfafcfc; answer-report t_78a09fed) — **THE CUT DOOR's BODY** (the
  mirror of `muybridge-connect.ts`).
  Pure + tested: `cutCableBetween(sourceNodeId, targetNodeId, deps)` finds the cable(s) between two
  cards and hands them to `deps.removeEdges` — which the canvas wires to the VERY SAME
  `handleEdgesChange` the user's plain click runs (never a second removal), so a GOLD cut still
  ASKS "Take shot B off the timeline?" (Cancel → `{ok:false,'Nothing cut — you said no.'}`), a GREEN
  sound cut still un-links the shot, and every cut is ONE Ctrl+Z. `cableMeaning`/`cableWord` read the
  meaning off the HANDLE PAIR; `makeWaiter` is the bounded "is it really gone?" poll (resolves false
  on timeout — never hangs). Resolves `ok:true` ONLY after the cable is verified gone; no cable →
  `{ok:false,'There is no cable between those cards.'}`. The canvas's thin wrapper calls it with the
  live edges + `handleEdgesChangeRef`. `null` door = Muybridge closed (the AD tool says so LOUDLY).
  **`removeEdges` may REPORT the answer** (`RemoveAnswer` = `'cut'|'refused'`, t_78a09fed): the wrapper
  returns a promise the shared gold branch resolves on the director's click, and `'refused'` returns
  `ok:false` AT ONCE — never after the 120 s poll.
  Proof: `src/__tests__/muybridge-canvas-disconnector.test.ts`.
- `muybridge-card-zones.tsx` + `muybridge-card-zones.css` (t_b69416f6) — **THE PICTURE ZONES.**
  Owner: "MOVE in the centre, CABLE on the sides — inside the PICTURE only." `<CardZones sides>`
  renders three abs-positioned divs INSIDE a card's own picture box (`.segment-front__media` /
  `.mv2-poster` / `.muybridge-import-card__body` / `.muybridge-sound-node__wave-wrap`):
  `.mb-zone--move` (centre, NO `<Handle>`, `pointer-events:none` → a plain drag MOVES the node) and
  `.mb-zone--cable--left/--right` (each ~20% wide, min 24px, carrying a REAL `type="source"`
  `<Handle id="cable-left|cable-right">` sized to the strip). One WORD on `:hover` ("Move" /
  "Cable" + hugeicons `CursorMoveIcon` / the owner's Iconly `link` PNG via `iconly('link')`,
  t_9375a8e2 — white `invert(1) brightness(1.5)`, held at 13px by `.mb-zone__icon`).  `sides="right"` for the shot card
  (its left edge carries the green `audio-in` plug) and the sound card (its `audio-out` rides the
  right). The retired hub tooltips are GONE.
  **t_0e111b44: the centre "Move" word can NEVER be revealed by its own `:hover`** (the centre is
  `pointer-events: none` so a drag moves the card — KEEP that). Its reveal is keyed on the CARD:
  `.react-flow__node:hover .mb-zone--move .mb-zone__word { opacity: 1 }` + its tint, and it is
  SUPPRESSED while a cable strip is hovered (`.mb-zones:has(.mb-zone--cable:hover)`), while a card
  is dragged (`.react-flow__node.dragging`) and while a cable is in flight (`html.mb-connecting`).
  Proof: `src/__tests__/muybridge-card-zones.test.ts` (t_0e111b44 block).
- **THE POINTER RULES (t_1750490c) — the ONE shared CSS block at the END of `muybridge-nodes.css`;
  there is no separate file.** It is keyed on `.react-flow__node` so every card type gets the same
  rules: body/centre = `grab` (open hand), `.react-flow__node.dragging` = `grabbing !important`
  (held the whole drag), real `<button>` / `[role=button|menuitem|option|tab]` / `select` = `pointer`
  (the finger ONLY on controls), `:disabled`/`[aria-disabled]` = `not-allowed`, `.mb-zone--cable` +
  `.muybridge-rf-handle-hub--out` + `.react-flow__handle`/`.seg-port` = `url('/icons/cursors/cable.png')
  16 16, crosshair` (the owner's Iconly "link" art, t_9375a8e2 — the Iconly file is only the PICTURE,
  the `crosshair` fallback still carries the meaning), inputs/textarea = `text`. The
  **hovering-a-cable** cut-a-cable cursor (t_942a0de1 — it was the Alt-held canvas class) is
  `html:not(.mb-connecting) .react-flow__edge.mb-cuttable:hover` (+ its `-path` and `-interaction` arms) =
  `url('/icons/cursors/cut-cable.png') 16 16, not-allowed !important` (Iconly "unlink"), together with
  `stroke: #ff4d4d !important`. Both cursor bitmaps are 32×32 and MUST stay ≤32px
  on either axis or every browser silently ignores the `url()` and falls back — never point a cursor
  at the 512px `public/icons/iconly/*.png` source, only at a ≤32px `public/icons/cursors/*.png`.
  **Never set a cursor on a card body/picture/frame — add the arm HERE.** Proof:
  `src/__tests__/muybridge-card-cursors.test.ts`.
- `floating-edge.ts` (t_f326192d) — pure geometry for "cables float": `borderPoint(rect,px,py)`
  (nearest point on a card's border, degenerate → centre) and `floatingPoints(source,target)` (each
  card's border point facing the other's centre). No React. Proof: `src/__tests__/muybridge-floating-edge.test.ts`.
- `SmoothBezierEdge.tsx` (t_f326192d) — the metallic cable, now FLOATING: reads the live measured
  boxes via `useInternalNode(source|target)` (`internals.positionAbsolute` + `measured`) and draws
  between `floatingPoints(...)`, so it re-routes as cards move; falls back to the handle coords when
  a node isn't measured yet. Metallic palette from `cascade-palette.metalForHandle`.
  **t_942a0de1** also rides the always-visible frame label here: a VIDEO picture cable
  (`sourceHandleId === 'image-out'` + `data.videoSource`) portals `.mb-edge-frame-label` through
  React Flow's `EdgeLabelRenderer` at the drawn cubic's midpoint, `pointerEvents:'none'`.
- `muybridge-node-factory.ts`, `muybridge-node-ops.ts` — node construction / mutation.
- `MuybridgeImportNode.tsx` — the import card. **ALL its `<Handle>`s render UNCONDITIONALLY
  (t_ae17bfe7)** — never gated on `showMedia`: the canvas auto-wires the card the moment it is born
  (a picture key with `imageUrl: null`), so a gated port = React Flow error 008 + the red "2 Issues"
  badge. The body shows a status placeholder while `mediaKey` is held but no thumb resolved
  ("Loading media…" / "Media in the Bin — thumbnail failed") — never the empty "drop media" prompt
  over media that already exists in the Bin. Contents = media by `MediaKey`; `handleFile` (local
  `muybridge-node-ops.ts` also exports the **keyboard-delete undo door** (t_6269b885):
  `removedNodeIds(changes)` — pure predicate over a React Flow node-change batch; returns the ids
  a batch will REMOVE (narrowing on `type === 'remove'`, loose on shape because `add`/`replace`
  carry no `id`). `MuybridgeNodeGraph`'s `onNodesChange` calls it and takes exactly ONE (t_942a0de1 adds the second
  door: the canvas's `onEdgeClick` passes a removal batch through the SAME `handleEdgesChange`, so a
  click-cut is ONE Ctrl+Z too — proof `muybridge-cable-cut-on-click.test.ts`)
  `takeSnapshot()` for the whole gesture (guarded on `> 0`). ONE ACTION, TWO DOORS: the keyboard
  Delete/Backspace and the AD's "delete these cards" action share this one function. Proof:
  `src/__tests__/muybridge-keyboard-delete-undo.test.tsx`.
- `MuybridgeImportNode.tsx` — the import card. Contents = media by `MediaKey`; `handleFile` (local
  file, data URI) / `handleBinAsset` (Bin drag) / `handleDownload` (resolves the REAL media, then
  `saveExport(blob, safe+'.'+ext, { mediaKey })` — authorship door, Phase 4 step 5, t_56085850; NO
  `digitalSource` here, an import's maker is unknown; `appToast.error(...)` on fetch failure, never
  a silent catch). Media-area
  CLICKS: filled card → select only (React Flow); empty card → file picker. DOUBLE-CLICK: picture →
  Image editor (`openEditor`), clip/audio → `BinQuickLook`. The editor is portaled inside
  `.muybridge-crop-overlay`; it gets `onViewFull={() => setShowPlayer(true)}`. That viewer is lifted
  with `BinQuickLook`'s optional `overlayZIndex={11000}` **only while the editor is open**, so it
  rides ABOVE `.iel-backdrop` (10000). No wrapper div — BinQuickLook portals to `<body>`.
- `muybridge-selection-guard.ts` — keeps the browser's TEXT selection out of the canvas.
  `guardCanvasTextSelection` (wired on `onPointerDownCapture`/`onMouseDownCapture` of the
  `div.muybridge-rf-canvas` wrapper), `isTextEntryTarget`, `clearCanvasTextSelection`,
  `SELECTABLE_FIELD_SELECTOR`. CSS half (`user-select: none` on the graph, `text` back on the
  fields) is in `muybridge-nodes.css`. Proof: `src/__tests__/muybridge-selection-guard.test.ts`.
- AD-DOOR-3: `MuybridgeNodeGraph` registers `registerPictureToolDoor` (muybridge-handle): the card tool menu's `handleAddModifierFromCard` (returns the tool card id; same `getToolAvailability` key gate + `cardTypes` as the menu) and the tool card's own Run (`buildOnModifierRun`). Trap: `ToolParamBody` seeds its local `values` from `toolParams` ONCE — an AD `setParams` runs with the AD's values but the open card body shows the old ones until it remounts. Trap: 3D Blocking's chip calls `onModifierRun(nodeId)` with NO params → `buildOnModifierRun` throws on `params.imageUrl` and the blocking handler never gets `blockingData` (not live; the AD refuses it).
- `MuybridgeCardNode.tsx` — the picture-card node. `CardToolPalette` (KF-6): the + menu
  (Image to Video / Edit picture… / Step Inside) is PORTALED to document.body at screen px — never
  render it inside the node or it inherits the canvas zoom and shrinks.
- `ToolCardShell.tsx` (TOOLS-B3, 2026-11-07) — THE ONE tool-card look = owner mockup
  `~/StoryTown/internal/design-refs/tools-nodes/template.html` `.card.tool`: head (NAME · TOOL · `v2 ▾`),
  optional Engine row (caller passes `toolEngines` options), 16:9 preview (`mediaKey` → `useMediaUrl`,
  display only), `.grp` headings + plain `.k/.v` rows with dim units, pending/error lines IN FLOW, foot
  (left slot · purple "Make it"). Props `{nodeId,name,version?,engine?,preview?,groups,inPort?,outPort,footer,error?,pending?}`.
  Every row with a `port` gets its own LEFT handle whose `top` is MEASURED in px from that row
  (`offsetTopWithin` + half height, re-measured each render + ResizeObserver, then
  `updateNodeInternals`); out handle RIGHT, level with the preview centre. No run logic. CSS: the
  `TOOLS-B3 — ToolCardShell` block at the end of `muybridge-nodes.css` (frame still from `.mb-tool-card`
  in `muybridge-card-family.css`). Proof: `src/__tests__/tool-card-shell.test.tsx`.
- TOOLS-B5 DROP ZONES (2026-11-07, in `ToolCardShell.tsx`) — while a wire is dragged (React Flow
  `useConnection`, source-handle drags only) and the pointer is over a tool card, `.tool-card__drop` covers
  the body with one big zone per input = `toolDropZones(groups, inPort)` (every INPUTS row with a `port`,
  plus `inPort` as "Clip in"), `data-tc-zone=<handle id>`. Greyed zones (`.is-off`) show the ONE rule's
  sentence (`resolveToolInputConnection`; source kind from `ToolDropContext` that the canvas provides).
  The card root carries `data-tc-card` + `data-tc-inputs`; `toolDropAtPoint(pt)` reads them for the canvas.
  Release is finished in `MuybridgeNodeGraph.handleConnectEnd` (TOOLS-B5 block): `resolveToolDrop` → zone =
  connect via `connectToolInput` (the ONE tool-input writer), gap = toast "Drop on Foreground, Background or
  Matte." `onConnect` steps aside while the pointer is over a tool card (no double write, no snapped dot).
  Proof: `src/__tests__/tool-drop-zones-in-graph.test.tsx` (real xyflow drag in the real graph) +
  `tool-drop-connect-rule.test.ts`.
- TOOLS-B6 FOLDS (2026-11-07, in `ToolCardShell.tsx`) — every group heading is a LINK (`data-tc-fold=<key>`,
  link colour, underline on hover, ▸ folded / ▾ open, Enter/Space); a group with no heading = "Settings".
  ALL sections start FOLDED, always (owner: no auto-open/auto-fold) → every tool card has the SAME closed size.
  Folded = link + one-line `summary` (`data-tc-summary`; group's `summary` or its plain row values); rows stay
  mounted but `hidden` (settings survive). Open sections = `data.openSections` (`TOOL_CARD_OPEN_FIELD`) on the
  card's OWN data via `updateNodeData` → autosaved extras → survives reload. Folded port rows: handles stack
  at the link's middle ±`FOLDED_PORT_SPREAD`. No engine pick → plain engine line (`engineNote`, Merge
  "FFmpeg · this browser") so the closed size matches. Drop zones cover the WHOLE card (`inset: 0`).
  Proof: `src/__tests__/tool-card-fold-in-graph.test.tsx` (5 cards restored from saved wiring in the real graph).
- `tool-card-source-name.ts` — `toolSourceName(sourceId, nodes)`: the name an INPUTS row shows for what's
  wired in ("Shot 3", "Alpha Gen v2", the card's `name`/`label`). Display only.
- `MuybridgeMergeNode.tsx` (TOOLS-B1; TOOLS-B3 look) — the "mergeNode" tool card via `ToolCardShell`:
  INPUTS Foreground/Background/Matte (handles `MERGE_HANDLES.fgIn/bgIn/matteIn`, each level with its row,
  each showing the wired source's name) + COMPOSITE (Mode, Opacity %, Edge soften px, Edge shrink/grow px,
  Position x·y px, Scale %; opacity/scale stored 0..1/×1, shown as %). "Make it" calls `runMergeCard`
  (`ltx/merge-card-run.ts`) and shows `data.error` loudly on the card + a toast — never a green state.
  TOOLS-M1 (2026-11-08): footer `left` also has a "Send to timeline" button (same `ToolCardShell`/look as
  Grade/finishing) next to the pre-existing disabled "Properties" placeholder; calls `sendMergeResultToTimeline`
  (`ltx/merge-card-run.ts`) — same door the AD's `sendToolCardToTimeline` calls for a merge card.
- `MuybridgeMatteNode.tsx` (TOOLS-B2; TOOLS-B3 look) — the "matteNode" (Alpha Gen) card via `ToolCardShell`:
  Engine row from `toolEngines('video-matte', browserTruthContext())` (locked engines disabled, reason on
  hover), preview, version badge menu over `versions`, Strength slider centred on the maker default
  (`settings.strength`, only stored when moved), Picks. In `MATTE_HANDLES.clipIn` / out `matteOut`.
  "Make it" → `runMatteCard`; while `pending` the go button is "Check again" (`resumeMatteCard`).
- `MuybridgeFinishingNode.tsx` (TOOLS-B4) — ONE component for "refineNode" / "upscaleNode" / "decompressNode"
  (Refine Details / Upscale / Decompression) via `ToolCardShell`, laid out like the mockup's REFINE DETAILS.
  UPRES LADDER (2026-12-08): `UPSCALE_SHORT_EDGES` = 4320/2160/1440/1080/720; `upscaleShortEdgesFor(max)` = the edges up to
  the PICKED engine's `upscaleMaxShortEdgeOf(cell)` (manifest, upres-ladder.ts) — the card, `cardDefaultSize(…, maxShort)` and
  `defaultSizeFor(spec, facts, engine)` all read it; a saved size above the max = card warning + Make it disabled (never shrunk).
  A saved maker-retired engine (FlashVSR) opens on its replacement via `currentEngine` and says the note (`engineSub`).
  `finishing-cards.ts` `FINISHING_CARDS` = the ONE table (node type, grid job, name, which rows: Strength /
  Size / Prompt); `finishingSizes(aspect)` = real pixels (3840 × 2160 …). Engines ONLY from
  `toolEngines(job)`: a needs-gpu engine is a disabled option "needs your GPU (not connected)"; no engines →
  "no engine yet" + Make it disabled with that title. Ports `FINISH_HANDLES.clipIn/clipOut` only (no gold
  order ports). Make it → `ltx/finishing-card-run.ts` `runFinishingCard` → `runFinishingTool` (C1);
  Send to timeline → `sendFinishingCardToTimeline` → `addSegmentVersion` on the SOURCE shot (walked upstream
  by id: clip-in → matte clip-in → Merge FOREGROUND → bg). Added by right-click → Tools (`handleAddFinishing`).
- Finishing cards resolve their wired clip with `clipKeyOfToolInput` from `ltx/tool-card-clip-key.ts`
  (same deps the Matte card passes: segments, getClipKeyReader, shotRows) — no vpb/-level copy.
- `MuybridgeGradeNode.tsx` (TOOLS-B7) — the "gradeNode" GRADE card via `ToolCardShell`; table in `grade-card.ts`
  (`GRADE_CARD`, job `grade`). Engine row = "Exact (in your browser · free)" (`GRADE_EXACT_ID`, the default
  when no engine is stored) + `toolEngines('grade')` (AI looks). Exact: COLOUR (Lift…Tint, -100…100 sliders
  centred on 0, stored only off 0) + LOOK (LUT .cube from the Bin via `isLutAsset`, "Add a .cube file…" →
  `addLutToBin`; Strength %), card data `grade`. AI: Prompt/Strength in card data `settings`. Lines under the
  engine via the shell's `engineSub` (tip / AI note); honest big-move banner via `warning`
  (`isBigGradeMove`). Make it → `ltx/grade-card-run.ts` `runGradeCard`: Exact → `gradeClip`
  (`src/lib/compose-grade/`), AI → `runFinishingCard(GRADE_CARD…)` (the ONE finishing door). Same
  FINISH_HANDLES ports (`muybridge-connect` kind 'finishing'). Added by right-click → Tools → Grade (`handleAddGrade`).
- **TOOLS-H11 (2026-11-08) — the three tool-card nodes now show `busy` from EITHER local
  `useState` OR the shared registry.** `MuybridgeFinishingNode.tsx`/`MuybridgeGradeNode.tsx`/
  `MuybridgeMatteNode.tsx` each do `const runningFromRegistry = useSyncExternalStore(
  subscribeCardRunning, () => isCardRunning(id)); const busy = localBusy || runningFromRegistry;`
  (imported from `ltx/finishing-card-run.ts`) — so a run the AD started directly (no React state
  touched at all) still disables "Make it" / shows "Making it…" / busies the preview on THIS
  card, closing the hole where the AD's `makeToolCard` door bypassed the button's own `busy`
  state entirely and let the director pay for a second job mid-poll. See the ltx MAP's TOOLS-H11
  entry for the registry itself.
- **TOOLS-M2 (2026-11-08) — Restyle / picture Upscale / Extend Video now read engines from the
  GRID, same as Refine/Decompression/Upscale video/Matte/Grade.** `tool-manifest.ts`'s `ToolDef`
  gained `gridJob`/`gridAbility` (restyle → `video-to-video`, upscale → `upscale-image`,
  extend-video → `extend`; `performance-reimagine` carries the same two fields too, for
  documentation/test parity — its own `PerfReimagineBody` keeps its dedicated two-step UI and
  reads the grid directly, unchanged). `tool-engine-picks.ts` (pure, no React) is `recastPills`
  generalised: `toolEnginePicks(job, ctx, savedId, opts)` = Auto + one pick per
  `toolEngines(job, ctx, opts)` cell (name/price/usability straight off the grid cell) + — when
  `savedId` matches no current cell — that id survives as its OWN pick, selected,
  `usable:false`, reason `"not available any more — pick another"` (never silently swapped to
  Auto or a different engine). `MuybridgeModifierNode.tsx`'s `ToolParamBody` renders a shared
  `GridEngineRow` whenever `tool.gridJob` is set, writing the pick into `values.preferredProvider`
  (same param name Recast uses) as `${manifestId}|${modelId}`. Dispatch: `run-modifier.ts`'s
  `upscale` handler forwards the manifestId half to `callStudioBridge(...,  preferredProvider)`;
  its `restyle` handler forwards it to `/api/route-video` as `preferredProvider` (the route now
  passes it through to `video-router.ts`, which already honoured the field — it just wasn't wired
  from the body). Extend Video stays `runState:'soon'` — the row is shown (so the picker is
  honest about what it WOULD offer) but nothing dispatches yet. Proof:
  `src/__tests__/tools-m2-grid-engines.test.ts` (loops every `toolEngines(job, ctx)` cell against
  the card's picks for all 4 cards, under all-keys and no-keys contexts, plus the
  not-available-any-more / auto-never-swapped behaviour).
- TOOLS-B8 OUTPUT — `tool-output.ts` (pure) = THE output plan from GRID-OUT `outputOptionsFor`: the owner's 3
  formats (MP4 H.264 / ProRes 4444 .mov / WebM) + low…maximum ALWAYS listed, ones the engine can't do greyed
  "not offered by <engine>" (`notOfferedBy`), maker extras (GIF, H.265) appended; tiers; sizes via pixel-table.
  `applyOutputPick` refuses greyed ids (null); picks go in card `settings` as `outputFormat` (maker's own wire
  word) / `outputQuality` / `model` (tier) → sent as providerOptions unchanged. `outputPrice(engine, job,
  settings, facts?: ClipSourceFacts)` (t_052a585f, 2026-11-08) = the manifest's own `estimateCost` — ONE price
  fn, never hand math. When `facts` (the wired clip's real `{sourceWidth,sourceHeight,sourceFps,durationSec}`,
  from `ltx/finishing-card-run.ts`'s `clipSourceFacts`) is given, they're merged into providerOptions and
  `facts.durationSec` replaces the fixed `EXAMPLE_SECONDS` — returns `{usd, seconds, sized}` (`sized` = real
  facts were used, not the example fallback). `priceWords` says `"$X for this N s clip (W×H)"` with facts,
  `"$X for 5 s (example size)"` without — never invents a size, only what facts carry. `proResNote` (Apple 4444 ≈330 Mb/s @1080p).
  `localOutputPlan` = browser FFmpeg (Merge, Grade Exact: MP4 only). `stalePicks` → Make it disabled + loud error;
  engine switch → `withoutOutputPicks`. `tool-card-output.tsx` `toolOutputGroup` = the folded "Output" group
  (Format/Quality/Tier/Size/Price/Note) every card pushes; finishing cards' own Size row moves into it.
  Shot card: `SegmentSettings` Advanced tab "Output" via `shotOutputView` — display only (a shot run has no
  output-pick door yet). Proof: `tool-card-output-in-graph.test.tsx`, `tool-output.test.ts`.
  TOOLS-D4: the AD's `makeToolCard` (ad-muybridge-tools.ts) reuses `outputPlan`/`applyOutputPick`/`currentPick`
  UNCHANGED to set a card's Output picks before running it — never a second output-logic path for the AD door.
  - TOOLS: both `MuybridgeFinishingNode.tsx` and `MuybridgeMatteNode.tsx` (t_052a585f, 2026-11-08) resolve their
    wired clip's `ClipSourceFacts` ONCE per wired key in a `useEffect` with a cancelled flag (never
    `useMemo(async`, keep it in `clipFacts` state, and pass it as `outputPrice`'s 4th arg — so the PRICE SHOWN
    before "Make it" matches the price the run actually bills (t_cb54e38a). Unwired card → `clipFacts` stays
    undefined → example wording. Resolution: Finishing via `findFinishingInputKey` + `clipSourceFacts` (both
    exported from `ltx/finishing-card-run.ts`); Matte via `findWiredClipKey` (exported from
    `ltx/matte-card-run.ts`) + the SAME `clipSourceFacts`. Proof: `tool-output-clip-price.test.ts`.
    **Review fix (t_4f6c05db, 2026-11-08):** the `wiredClipKey` useMemo's deps are `useReactFlow()` getters,
    which are STABLE — add `useStore(s => wiredInputSignature(s.edges, id))` + `useSegments(s => s.segments)`
    to the deps so a wire made AFTER the card is placed (the normal path) actually re-prices; both
    `clipSourceFacts(...)` calls now `.catch` into the honest example fallback instead of an unhandled
    rejection. See the Traps entry below and `tool-card-wire-signature.test.ts`.
- `MuybridgeSoundNode.tsx` — the GREEN sound card (owner spec: sound-cards.md). Holds a durable `mediaKey`
  + an in/out window; may point at the SAME media as a timeline clip (no copy) and remembers that clip's id
  ("from timeline · 0:12"). Shows name, a deterministic waveform (same key = same shape, no decode), length,
  play. Its menu offers "Add on new track" (DEFAULT, first row, same start, a NEW audio track) and "Replace"
  (only on click). NO fixed dots beyond the hidden `audio-out`; cables connect to the whole card.
- `muybridge-sound-card.ts` — the canvas-independent half of the sound door: `buildSoundNode`, `buildSoundNodeFromClip`
  (timeline clip → card via `soundCardFromClip`, same media + in/out, LOUD throw on no durable key),
  `soundSeedFromBinAsset`, `exportAudioCardPosition` (where "Export audio" puts the new card), `newSoundNodeId`.
  No React Flow import — provable without a mount; the canvas owns `setNodes` + the ONE undo snapshot.
- `ltx/` — the LTX editor bridge (mount / persist / timeline-sink). See its own map.
- `src/lib/canvas-cascade.ts` — `cascadeLayout()` (block-column placer) + `groupSegmentsByPicture()`.
- `retired-picture-tools.ts` — pure on-open sweep of retired picture tool cards (`isRetiredPictureTool`,
  `sweepRetiredPictureTools` → `{gone, keep}`; keep = a swept card's own crop result as a picture card). Test `crop-image-tool-only`.
- **The AD's media drawer is a 2nd VIEW of this Bin** (ad-takes-drawer 2026-11-15, `assistant-director/ADTakesDrawer.tsx`):
  it reads `useBinAssets()` by id, reuses `BinAssetCard` + `openBinQuickLook` + `BinContextMenu`, "Full Bin" opens THIS drawer (`setShowBin`). Never a second list.
- previs-3-print (2026-11-30): `ShotPrevisMark.tsx` (+ `shot-previs-mark.css`) on VpbShotCard's picture: "▶ Previs" = `openBinQuickLook(take.previsAssetId)`
  (loud when no Bin is mounted), more than one take → StSelect (text) = `pickPrevisTake`. `BinAssetCard`: a 'previs' card = Previs badge,
  `PrevisLine` ("4.0 s · 1280×704 · 24 fps" from the take on the shot), Previs / Guide switch (`bin-previs.css`; Guide plays the Motion guide
  in the card via resolveMediaUrl, display only). `BinDrawer`: "Previs" filter, the guide hidden (`isHiddenPrevisPart`).
- previs-4-card (2026-11-30): `previs-card.ts` = the Previs card + the shot's MOVEMENT rule: `PREVIS_NODE_TYPE` 'previsNode' (saved,
  data `{ shotRowId }` = birth shot), `PREVIS_OUT` 'previs-out' → the shot's `bible-in` (CableRef `{ kind: 'previs', shotRowId }`,
  canvas-cables + muybridge-connect kind 'previs'); `movementReader(pick)` (manifest caps video-conditioning|motion-control + door
  video-to-video), `takeForShape`, `movementRow` (lit / why / "4.0 s · fits" / printFor), `shotMovement(segId,…)` (reads the wiring
  store), `movementRide` (the runner's sourceVideo + refImages + shotMode), `movementWords` / `shotMovementWords` (AD readCanvas),
  `previsCardsToPlace` (graph auto-place on first print), `cablePrevisToShot` (AD door). `PrevisCardNode.tsx` (+ `previs-card.css`):
  the card (CardMedia muted loop, take pick, Previs / Motion guide, Print again = seeShotInRoom, Blocking-changed hint),
  `ShotMovementLine` (SegmentCard picture overlay, "Print for 9:16"), `usePrevisCableGreyed` (SmoothBezierEdge dims the cable).
  Graph: `placePrevisCard`, door `putPrevisCard`, pending cables → `writeCableRef`. Runner: `shotMovement` → `movementRide`. Lock `previs-card-lock`.
- previs-5-true-price (2026-11-30): `previs-card.ts` `movementSend(row)` = THE answer "a movement rides → video-to-video + the take's seconds as input" (null = nothing rides); `movementRide` sends it (+ `sourceSeconds`), `movementEngineWords` = "movement: Previs 1A take 2". `SegmentCard` passes `shotId` to videoCell and re-asks when the Previs cable / its shot row changes. Lock `previs-true-price-lock.test.ts`.
- `use-bin-item-actions.ts` — the Bin's right-click handlers (Download · Get Info · Remove from Bin · Move to… + `sendBinAssetToCanvas` + `addBinAssetToTimeline` (throws loud: picture / no file / timeline closed)), ONE copy for BinDrawer AND the AD drawer. `.bin-drawer` sits left of a docked AD (`right: var(--ad-dock-w)`) / beside a floating one (`--ad-float-right/-max`).
- bin-3d-sets (2026-11-29): a 3D set (`type 'set3d'`, lib/bin-set3d) = ONE Bin card (the pano; `BinDrawer` hides its splat/collider with `isHiddenSetPart` next to `isComposePart`), Rotate3d "3D set" badge + `Set3dLine` ("360 + walk-in · <engine from set3d.model via registry PROVIDERS> · MB") in `BinAssetCard`; set pictures get "from the 3D set"; "3D sets" filter chip. Actions in `use-bin-item-actions.ts`: `openBinSet` (= `openLocationSetViewer`, double-click + menu "Open the set"), `downloadBinSetFiles` (each file, plain names), `showBinSetInBible` (openCard + the `st-open-bible-card` hand-off), `removeBinSet` (asks first, removes every set file AND unlinks the location's set — read back). `BinInfoPanel` lists the parts with sizes. Lock: `bin-3d-sets-lock.test.ts`.
- bin-3d-sets-followups (2026-11-29): the set card's picture = `thumbKeyOf` slice thumb (lib/bin-set3d-thumb, the set viewer's flat view, 90° North) — `BinDrawer`'s sync URL pass never falls back to the full 360 for a set file; `set3dBytes` now lives in lib/bin-set3d (shared with the AD's listBin). Lock: `bin-3d-sets-followups-lock.test.ts`.
- `BinDrawer.tsx` (+ `BinAssetCard`/`BinFolderTree`/`BinQuickLook`/`BinContextMenu`/`BinInfoPanel`) — the Bin
  bin-labels (2026-12-08): tiles = `binItemName` + one line `binItemLine` (+ DRAFT/Finished `set3d-badge`), kind from `binAssetKind` (file kind); ProRes/undecodable video = a plain "No preview…" line. BinDrawer: `fillBinFacts` for every unread file while open, `mediaWhereMap` → tiles/viewer, "Biggest" sort, "4K and up" chip. BinInfoPanel = `binItemInfo` rows, From = timeline door `selectClip`, Media Key under "Technical". BinQuickLook: footer = the one line, Fit | 100% (`realPixelZoom`, drag to pan). Download = `binDownloadName`.
  panel. Reads the Bin through `useBinAssets()` (`@/lib/bin-store`); the Stills/Videos chips classify via the
  SHARED `binAssetKind(a, getCachedMimeType)` — the SAME rule the AD's `listBin` uses (AD-7). Don't re-derive
  still-vs-video locally. Import button → `importFilesToBin` (`@/lib/bin-import`, AD-T5) — the SAME per-file
  `importFileToBin` the AD chat's file door uses; failures = ONE warning toast (count + first reason).
  - **Rename (t_421893dc):** context menu "Rename" and double-click on the card NAME (Premiere) both open the
    inline box (`BinAssetCard` `RenameBox`, ui `Input`); Enter/blur commit → `renameBinAsset` (`@/lib/bin-store`),
    Esc cancels; a refused name = error toast and the box stays. Double-click elsewhere on the card = Quick Look.
    BinDrawer also mounts the 'bin' Ctrl+Z door (`handleBinUndoKey`) ALWAYS, not only while open.
  - **Quick Look outside door (`bin-quicklook-handle.ts`):** BinDrawer registers `setBinQuickLookOpener` on mount;
    `openBinQuickLook(id)` opens the drawer if closed, clears folder/type/search filters if they hide the item,
    then calls the SAME `openQuickLookFor` as double-click. Unknown id / hidden compose part / no Bin mounted = throw.
    Tests: __tests__/bin-quicklook-handle.test.tsx (jsdom, BinQuickLook stubbed).
  - **Download (Authorship 5a):** `handleCtxDownload` resolves the FULL file (`resolveMediaUrls`, never the grid
    poster URL), fetches it, and saves via `saveExport(blob, slateName.ext, { binAssetId })` from
    `@/lib/authorship/app/export-door` (notice + Content Credentials + true extension). Errors → `appToast.error`.
  - **Layout (Job 37):** `.bin-drawer` is a fixed-height flex column; ONLY `.bin-drawer__grid` shrinks
    (`flex:1 1 0; min-height:0`) and scrolls. Every other direct child is `flex-shrink:0`. Grid rows are
    `grid-auto-rows:max-content` and cards have `min-height:min-content`: an `overflow:hidden` card has
    auto min-height 0, so `auto` rows crushed every card to a ~4px strip. Thumbs are 16:9 with
    `object-fit:contain` (letterboxed, never cropped). Never put `cover` or a height cap back on Bin thumbs.
- `BinQuickLook.tsx` (+ `binQuickLookMute.ts`) — full-screen media preview opened from the Bin.
  - **Arrows BESIDE the picture** (2026-11-10): media + arrows sit in `.bin-ql-stage` (relative), so the arrows centre
    on the PICTURE (not the caption/toolbar column). `--left` = ‹ "Previous item" at `right: calc(100% + 12px)`, `--right`
    = › "Next item" at `left: calc(100% + 12px)`; hidden at the first/last item; ←/→ keys do the same. Close at
    `top: 8px; right: 8px` of `.bin-ql-overlay__content`. Proof: `__tests__/mb-polish.test.tsx`.
  - **Global mute state** (`binQuickLookMute.ts`): one shared `isMuted` value for all videos in the session;
    default `true` to avoid sudden audio. Mute button toggles via `getGlobalMute()`/`setGlobalMute()`.
  - **Playback quality tracking**: `video.getVideoPlaybackQuality()` measures `droppedVideoFrames` / `totalVideoFrames`;
    stats displayed in preview overlay for diagnosing choppy playback.
  - **NO backdrop-filter blur** in `BinDrawer.css` — all 11 occurrences removed to save GPU cycles.
- `ShotIngredients.tsx` (Job 15) — the card's plain-text "Ingredients" section: Cast (Bible thumbs) · Background · Set · Lens ("35mm · Full frame", no brand word) · Lights · Script line switchable; Props + Why shown only (not sent); Prompt collapsed. Click = `clickIngredient` → `lib/shot-ingredients setShotIngredient` (same as the AD tool). Off = dimmed + struck + orange `vpb-cast-chip-own` dot. `bare` = no title (the card's fold row is the title). Test: `__tests__/shot-ingredients.test.tsx`.
- `CardFold.tsx` (Job 26) — one folded section on the shot card: ▸ closed by default / ▾ open, remembered per `${shotId}:${section}` in a module Map while the page is open (not saved). `warning` = one short orange line on the folded row (loud warnings never hide).
- `ShotCardName.tsx` (Job 26) — the shot name in the card heading (= `subjectDescription`, the old "In frame" box). Click → inline input; Enter/blur → card `commitName` (same save as the old box: `onUpdateShot(i,{subjectDescription})` + `stampDesc`); Esc cancels; "…" + full name on hover.
- `shot-card-camera.ts` (Job 26) — card Size · Angle · Lens = Coverage camera: `cardCameraRows(shotRow)` = `lib/coverage/camera-card cameraRows('advanced')` choices (sizes `lining.ts`, angles `CAMERA_ANGLE_OPTIONS`, lenses `lens.ts` 18–200mm); `pickCardCamera` → `components/coverage/camera-actions setShotCamera` (one undo, cameraSetBy 'user', lens re-follows the cone). Loud toast on failure.
- `VpbShotCard.tsx` — storyboard shot card (outside Muybridge). **Job 26 (t_88e41130):** heading = shot label + `ShotCardName`; the
  G2 (KR3-9): the settings-line size = the selected picture's REAL pixels (`project.mediaShapes`, backfilled once) via `madeSizeLabel` (lib/image-tools/picture-cell); the planned W×H only before a picture exists (storyboard-doors-3: no "will make"). `SceneHeader` passes its shots' picture keys to `FilmSettingsButton` (RenderSettings) for the same label. `MuybridgeNodeGraph` names a shot linked by `shotRowId` with its Storyboard code even before a picture is wired (`storyboardCodeOf`).
  "In frame" box under the picture is GONE; Blocking / Sent·Not sent / Ingredients / Prompt Composer / Prompt sent are
  `CardFold`s (read once via `useShotBlocking` from `coverage/ShotBlockingWords`, `part` = 'blocking'|'sent'); "Ask the AD"
  button REMOVED (the AD's `focusShot` stays in ad-conversation-store); camera row via `shot-card-camera` (the old
  direct `updateShotRow` + `sizeMenu`/`FOCAL_LENGTH_OPTIONS` pickers are gone). Labels say "sent to the image model".
  Test: `__tests__/vpb-shot-card-clean.test.tsx`. Older notes below (C15b size table etc.) are history. **C6b: Coverage staging line** (t_d58f0b38):
  reads `useProjectStore(s => s.project?.coverage)` subscription (not `getState()`), calls shared helper
  `coveragePromptFor()` from `@/lib/coverage/prompt-bridge` (same function the generator uses — ONE text source).
  Text: staging present → "Staging from Coverage: <text>"; data missing → "Coverage: <missing words>";
  no coverage line → nothing. Plain text, no box/background (owner: minimal panels). Trap: missing-data words
  never go into the model prompt (`promptText = ''` when missing, `missingText` carries UI words).
  **FIX 2 (t_890f9239):** hook rule fixed (coverage read at top with useMemo, not inside conditional);
  uses `coverageForShot()` + `coverageCardLine()` (single text source, no double "Coverage:"); CSS class
  `.vpb-shot-card__coverage-line` (font-size 11, muted caption colour). (Note REMOVED from the card 2026-10-27: owner wants the pre-Coverage card.)
  **C15b (t_1bd11f64): Size picker reads the ONE size table** — deleted the local 5-size `SIZE_OPTIONS` array;
  the Size dropdown now builds its options from `sizeMenu('advanced')` imported from `@/lib/coverage/lining`
  (the same 12-size table: EWS/MST/WS/FS/MWS/MS/MCU/CU/BCU/ECU/INS/MAC). The chosen value lights up for every
  one of the 12 framing codes. Trap: never hard-code a size list here — the ONE table lives in `lining.ts`.
  **t_7584dc9e (2026-10-31): UI rename "shot description" → "Prompt Composer"** (button label, status text, error
  messages). The button reads "Prompt Composer"; stale/missing states say "The Prompt Composer paragraph is out of date"
  / "Run the Prompt Composer first — it's the last step before the picture." Code identifiers (shotDescriptionState,
  AD tool key) are UNCHANGED.
  **Step 4 (2026-11-16): Generate = the shot's PACKAGE → the Prompt Composer → the picture.** `handleCommitAndGenerate`
  saves the name and calls `onGenerateImage(i)` — the name box is NEVER sent as `overridePrompt` (it was the old-prompt
  door, a tester S18). The hook calls `composeForPicture` (shot-description/write): a package stop = Bell + toast with
  the fix button; the Composer runs itself when missing / stale. Card: 'blocked' shows the plain stop + fix;
  missing / stale show the "Prompt Composer" button; a failed write is a red toast (it was silent).
  **t_87b4c767 (2026-11-01): Prompt Composer 4a — save and show the prompt sent with each picture take**: back face
  shows "Prompt sent" section with the exact text that was sent to the image model for the current take (uses
  `takePrompt(media, imageRef)` helper from `@/lib/shot-take-prompt.ts`). If the prompt wasn't saved (old takes),
  displays "not saved for this take". Schema: `imageVersionMeta[].prompt?: string` stores the text.
  **t_9c30fb3b (2026-11-01): Version picker writes project imageRef**: `handleRestoreVersion` calls
  `setShotCurrentTake(shotId, take)` from `@/lib/shot-picture-edit.ts` — clicking a version thumbnail now
  updates BOTH the card's local `activeVersion` AND the project shot row's `media.imageRef`, so subsequent
  edits (AD or UI) start from the picked take. Trap: `imageHistory` holds `GeneratedImage` objects (url/cdnUrl),
  NOT refs — lookup the ref from `project.shotRows[].media.imageVersions[versionIndex]`.
  **t_56b39484 (2026-11-01): Version picker maps by URL IDENTITY, not array position**: `handleRestoreVersion`
  imports `setShotCurrentTake` statically (not dynamic), `findTakeRefByUrl` from `shot-picture-edit.ts`,
  `getCachedMediaUrl` from `media-url-cache`; finds the take ref whose cached URL matches the clicked URL
  (handles cases where `imageHistory` order differs from `imageVersions`); `handleShowCurrentVersion` also
  calls `setShotCurrentTake` for the current image; no ref found or `setShotCurrentTake` throws → `appToast`
  warning (never silent `console.error`).
  **t_88288b47: under "Prompt sent" the back face shows "Model that answered: <id>"** (`takeModel` by ref) and the
  take's `modelWarning` in amber plain text when asked ≠ answered. Guard for missing hook imports in this folder:
  `src/__tests__/vpb-hook-imports.test.ts`.
- `VpbHeader.tsx` — the old Storyboard top bar (view switch · title · N/M approved · Model · Film). **NOT rendered**
  since Job 23 (t_aa49eba5): `VisualPromptBuilder.tsx` gates it behind `SHOW_STORYBOARD_TOP_BAR = false` (file +
  props kept). So Cards view shows no Cards/List switch (List view still shows its own, ReviewPage).
- `SceneHeader.tsx` — each scene's banner (slug · shot count · **Model + Film** · edit / screenplay / note /
  clear; storyboard-cleanup 2026-11-25: no ⚡ generate-scene, no 🎬 cinematographer — Coverage's shot list has 🎬). Model = `<ImageEngineSelect capability="text-to-image" compact />`, Film =
  `<FilmSettingsButton />` — the SAME shared components as Muybridge + the image editor (one global choice:
  `useImageEngine` + the film stores), compacted by `.scene-header__render` CSS only (scene-header.css).
  `notInScriptCount` (passed to the FIRST banner only) shows the old top bar's orphan warning, only when > 0.
  Proof: `src/__tests__/storyboard-topbar-gone.test.tsx`.

## How it connects
Timeline (LTX editor) → `ltx/timeline-sink.ts` → segment store → `segmentNode` cards.
A picture card drives a shot: `image-out` → `first`; those wires are rebuilt on mount
(`muybridge-wiring.ts`), not persisted. Arrange reads the timeline (`segment.start`) and
lays every card into ONE row of BLOCKS, left → right (Timeline / Grid / Stack / Fan differ only
inside a block / at the line breaks).

## Arrange = ONE action, the storyboard wall — owner 2026-11-13
No presets ("we don't need Timeline/Grid/Stack/Fan — it's one kind of organization, just different directions").
The ⧉ button sends `arrange`; the ▲/▼ button sends `arrange-flip` (inputs above / below, finishing on the other
side, remembered per project). Both → `arrangeCanvas(inputsAbove)` → `handleAutoLayout` → `planWall`.
THREE doors, ONE function:
1. the canvas's own Arrange button / ▲▼ (the `muybridge:menu` bus);
2. the LTX editor's top-bar canvas menu — ONE "Arrange Canvas" item (`buildMenuDefinitions.ts`, when `p.muybridge`);
3. the **1st AD's `arrangeCanvas` tool** (`ad-muybridge-tools.ts`) — no preset param; via `arrangeCanvasNow(inputsAbove)`
   in `ltx/muybridge-handle.ts` → the canvas's registered arranger. An old call with `preset` still does the wall
   and its reply starts "Arrange has one layout now — the storyboard wall."
Retired commands (`ARRANGE_OLD_CMDS`) and the old saved preset key are ignored → the wall, never an error.
Proof/lock: `src/__tests__/muybridge-arrange-one-lock.test.tsx`.

## Sound on the canvas (owner spec: sound-cards.md, 2026-10-25)
A green SOUND CARD is an INGREDIENT: name, waveform, length, play; a green cable into a shot = "use this
sound". It arrives from FOUR places through the SAME door: Bin drag ("Send to Canvas"), import / AD-made
sound, a timeline clip's right-click "Send to Canvas", and a video card's "Export audio". Timeline sounds
do NOT auto-appear on the canvas — you send them deliberately.
- **Timeline clip → card**: `soundCardFromClip(clip, media)` (`@/lib/muybridge-sound`) holds exactly that
  piece — SAME media key + in/out, NO copy — and remembers the source clip BY ID (`sourceClipId`). The card
  then shows "from timeline · 0:12". Bridging is the same door the Bin uses.
- **Card menu (back to timeline)**: "Add on new track" is the DEFAULT and the FIRST row (same start time on a
  NEW audio track — layer and mix, never overwrite); "Replace" happens ONLY when clicked (old version kept in
  the Bin, Ctrl+Z restores). Never auto-replace. The card keeps its own length; `placeNewSound` warns LOUDLY
  when it runs into a neighbouring clip (`collidesWith` = clip IDs, never positions).
- **Export audio** on a video card: files a Bin copy via `putMediaToBin` + `MediaKey` (never a blob-only URL)
  and places a new sound card beside it (`exportAudioCardPosition`).
- **Identity is BY ID** everywhere — clip id, media key, node id — never array position.
- **ONE function per action, doors in `ltx/muybridge-handle.ts`**: `registerSoundCardPlacer`/`getSoundCardPlacer`,
  `registerSoundCardReader`/`readSoundCard`, `registerSoundCardMenuHandler`/`getSoundCardMenuHandler`,
  `registerSoundClipSender`/`getSoundClipSender`, `registerSoundTimelinePlacer`/`getSoundTimelinePlacer`,
  `registerShotAudioExporter`/`getShotAudioExporter`. The canvas registers placer+reader+menu handler (ONE
  `takeSnapshot` per card = Ctrl+Z); the LTX bridge registers the rest. The AD's `sendSoundToCanvas` /
  `bringSoundToTimeline` tools call the SAME doors — no AD-only copy. Proof:
  `src/__tests__/muybridge-sound-cards.test.ts`, `muybridge-sound-one-door.test.ts`.

### The shot card's GREEN sound input (`audio-in`, t_50fc8b6f)
The shot card mounts ONE `Position.Left` target `id="audio-in"`, class
`seg-port seg-port--audio` — green (`#64d082`, the SAME pearl as the sound card's own
`audio-out`, so both ends of a green cable match). It renders on BOTH shot kinds (a picture
shot and a sound/a2v shot — music under a picture). Hover word: "sound — a green cable from a
sound card means “use this sound”". The cable's MEANING is the timeline link the shot already
carries (`Segment.source = {kind:'sound', clipId}` + `soundUnlinked`): the canvas applies it in
the ONE function `applySoundCableLink` (MuybridgeNodeGraph) → `linkShotToSound`
(`@/lib/segments`) — the SAME door the timeline clip menu's Link uses, and the AD's
`connectNodes` reaches the SAME call. Cutting the cable UN-links (`handleEdgesChange` →
`unlinkShots` + `keepModelPick`, so the job re-derives). One meaning, two doors — never two truths.
A card whose piece has NO source clip (a Bin drag / fresh import) is REFUSED loudly and
NOTHING is drawn (t_a9c3ffe4 — see the trap below). Proof: `src/__tests__/muybridge-sound-cable.test.tsx`.

### Cutting a cable — the CUT DOOR (t_3cfafcfc; click gesture t_942a0de1)
The user cuts a cable with a PLAIN CLICK on it (Shift/Alt-click until t_942a0de1 — the owner:
"if I click the cable, that should cut the cable… Shift-click is an extra step that makes no
sense") → `handleEdgesChange([{type:'remove', id}])`. Hovering any cable turns it RED and shows the
owner's Iconly "unlink" cut pointer, because a plain click acts — see the `.mb-cuttable` TRAP below.
The AD had
`connectNodes` and NO way to un-cut, so `muybridge-handle.ts` now owns
`registerCanvasDisconnector`/`getCanvasDisconnector` (`(sourceNodeId, targetNodeId) =>
Promise<{ok, message, meaning?}>`), and the AD's `disconnectNodes` tool calls it. The canvas registers
a THIN wrapper (`MuybridgeNodeGraph`) that hands the pure `cutCableBetween` (`muybridge-disconnect.ts`)
the live edges and — the point — the SAME `handleEdgesChange` the plain click runs, through
`handleEdgesChangeRef` (the registration effect runs once on mount; a direct ref pins the current
closure). So a GOLD cut still ASKS first (Cancel → `ok:false`), a GREEN cut still un-links the shot,
and every cut is ONE Ctrl+Z. `ok:true` resolves ONLY after the cable is verified gone (the body
re-reads React Flow's live edge list). Proof: `src/__tests__/muybridge-canvas-disconnector.test.ts`.
**t_78a09fed — the door REPORTS the answer, so a No answers at once.** The wrapper's `removeEdges`
returns a promise; the shared path's `handleEdgesChange(changes, report?)` calls `report('refused')`
the moment the director clicks No and `report('cut')` once the timeline door took the shot off.
`cutCableBetween` refuses on `'refused'` WITHOUT polling — the old poll burned the full 120 s, because
a No leaves the cable drawn on purpose. The `onEdgeClick` (the plain click) door passes a no-op report and
keeps its own shape; a deps that returns `void` still falls back to the wait.

## Handles (owner rule t_b6b33bef, FINAL)
Two families, and where they sit says which:
- **SIDE = story order** — "what comes next". Gold `sequence-in` is `Position.Left`,
  `sequence-out` is `Position.Right`, both `style={{ top: '50%' }}` (vertically centred).
  Every card carrying a sequence handle: ImportNode, CardNode, ShotNode, OutputNode, and
  ModifierNode's `transition` kind only.
- **TOP (in) / BOTTOM (out) = "belongs to"** — the picture→video wiring. Every OTHER handle.
Handle **ids are unchanged** — saved wiring must not break. Proof:
`src/__tests__/muybridge-rewire-reorder.test.ts` (order) and `muybridge-row-layout.test.ts`.

### The shot card's top inputs (t_870cf5ae → FINAL t_b84138da)
ONE **"Pictures"** input (`id="pictures"`) CENTRED on the top edge; `Prompt` (id `prompt`,
was `direction` — UNCHANGED) small, just left of Pictures. **THE CHAIN IS GONE (t_2f9dcdbe):
no `chain-in` / `chain-out` corners, no `chained` tag, no `chain` frame source.** To build on a
frame you EXPORT it — the shot card's right-click "Export first frame" / "Export last frame"
(the SAME door the AD's `exportShotFrame` tool calls: `exportShotFrame` in `ltx/muybridge-handle`
→ the canvas's registered exporter) saves the frame to the Bin at full res (`putMediaToBin` +
`MediaKey.frameExport`) and drops a picture card NEXT TO the video (first frame LEFT of the card,
last frame RIGHT — no overlap); wire THAT in as an ordinary
picture. Labels are HOVER-ONLY (never always-on text). Which wired
picture is first/last/extra is chosen INSIDE the card (back face / Properties), never by which
port you wired. The old `first`/`last`/`more` HANDLES ARE GONE (t_b84138da); saved wires on them
are MIGRATED onto `pictures` on load by `migratePictureHandles` (role kept as `edge.data.frame`),
so pre-tidy-up projects survive AND there is exactly one picture input. The READERS still accept
the legacy ids (`isPictureHandle` / `resolvePictureWires`) for a hydration race.

- **Job 27 (wt/menu-and-icons)**: `ImageEngineSelect.tsx` exports `ImageModelMenu` — the ONE model menu (Radix
  DropdownMenu, side=bottom/align=start/no flip, File-menu styling copied from vendor MenuBar into
  `ImageEditLightbox.css .iel-model-menu*`, radio items + check, separators from `groupEngineOptions`). Used by
  ImageEngineSelect AND the image editor top bar. The card picture's Download/Pin/Extract icons are GONE; they live in
  the editor top bar (`ImageEditLightbox shotActions`), wired by VisualPromptBuilder `lightboxShotActions` →
  `lib/extract-shot-characters`, `handlePinAsReference`, `vpb.downloadImage`. Test: `__tests__/menu-and-icons.test.ts`.

- clip-relink: a segment card's right-click shows "Give this shot a clip…" ONLY when the shot has no clipId ("not made");
  it opens in place to a list of the open timeline's VIDEO clips (name · start–end s, badge = the card holding it) and calls
  `relinkShotClip` (ltx/muybridge-handle) — refusals are error toasts in its own words.

- VIDEO-GRID perf (2026-11-11): `run-modifier.ts` `replace-char` + `performance-reimagine` decide with `videoCell`
  (old saved engine ids → `recastPills`) and call `transferPerformance({ cell, … })` (performance-actions → the ONE door
  /api/route-perf-transfer). `PerfReimagineBody` shows the decider's line (was a hand "~$0.30–0.50") and disables Run on
  a refusal. Replace Character's card has `gridJob`/`gridAbility` (Engine row) + `ChangeSizeRows` (Size + decider line, run-modifier `changeCardSizes`) in `MuybridgeModifierNode`.

## Maker transparency (2026-11-14)
- `MakerSettingsRows.tsx` = one row per manifest setting (choices / on-off / slider CENTRED on the maker default / words) + "maker: X" + ↺; `useRecipeManifest`. `shownRows` hides an `onlyWhen` row while its condition is off; `lengthActual` says the 8n+1 length beside Length / seconds rows (`seconds` prop = the shot's length); ONE plain line above the rows from `manifest.source` (an object) via `sourceLine()` — official file name or the note ("built from node docs…"). Under the rows: ONE collapsed `<details>` "N differences from LTX's recipe ›" = `manifest.makerDifferences` (written by `scripts/ltx-recipes/maker-diff.ts`). GPU sound shots show them too (SegmentSettings + card back); GPU lip-sync on MuybridgeCard's lip-sync row (`lipsyncRunId(shotRowId)`) + `TakeWords` of `talkingHeadWords`. Drawn in SegmentSettings Advanced → "Maker settings" (GPU engine, `ShotMakerSettings`) and the GPU tool window. CSS `maker-settings.css`.
- `DraftFinish.tsx` (draft-finish 2026-11-15) — `DraftFinishLine` = ONE line "Draft · 960×544 · 5.0 s [Finish in high quality → 1920×1088]"
- SegmentCard back: `LtxToolsButton` (ltx/LtxToolsButton) under the DraftFinishLine on a video shot with takes — the next-step GPU tools for the shown take.
  (blue Draft / gold Final, button only on a Draft, "Needs your cloud GPU" without one) on SegmentCard's back, SegmentSettings
  "This take" and MakeBox `MakeResultCard` (= the AD drawer's card too); `finishThisTake` → `openGpuToolWindow` with the take's
  vault key (`takeId`) → runGpuTool. Words from `lib/draft-finish.ts`. TakeSettingsList hides the `Recipe` row (a code name).
- `TakeSettingsList.tsx TakeWords` = the take's words record (Words sent to the model / typed / StoryTown rewrite) + "What the enhancer is told" disclosure, via `takeWordsOf`.
- MAKER DOORS (2026-11-14): `MakerSettingsFold` (MakerSettingsRows.tsx) = collapsed "Settings · N changed" + the SAME rows, live
  via `useMakerChoices` (shot store + maker-choices subscribe) — the Make box Video / Picture; `readOnly` on the shot card back
  (`MakerSettingsSummary`). The Upscale/Refine/Decompress card adds a "Maker settings" section for a `comfyui` engine (choices by
  card id = `{ runId }`; `finishing-card-run` sends them as `makerSettings`). `rangeWords` = ONE range wording. `TakeSettingsList`
  = THE result record on every result card: always "Words sent to the model" + "Settings used" (shot back, Properties, Make box
  card, tool card versions `made`). Lock: `maker-doors-lock.test.tsx`.
- Trap: the shot card back stays READ-ONLY (CARD BACK lock) — its maker settings change in Properties, never an input on the back.

- Small "Loading…" spots here use the shared `LoadingLine` (`components/ui/loading-line.tsx`, owner 2026-11-29) — never a grey text or spinner of their own.

## Finish… / Upscale… in the shot card menu + Properties (2026-12-08)
- `GraphContextMenu.tsx` `ClipToolGroups` + `cardLook`; `SegmentSettings.tsx` Tools tab + `toolLook`, footer "Finish…" (only
  when the take's model has a finish) opens the Tools tab's Finish… (`finishOpen`). Resolution box = real pixels
  (`resolutionBoxWords` 6th arg aspect → `pixelSize`). `SegmentCard.tsx` header shows `takeTag`. Data: ltx/finish-choices.

## Change it cards (2026-12-08)
- `tool-manifest.ts`: `edit-video` / `replace-bg-video` / `relight` / `vfx` are live clip cards (`byok`, gridJob
  `video-to-video`, words + resolution); `run-modifier.ts` runs them through Restyle's ONE video-to-video handler.
- `MuybridgeModifierNode.tsx` `GridEngineRow` = GRID picks + `cardGpuEngines(card)` (your-GPU recipes not already a GRID cell).
- Menus (owner 2026-12-09): no tools header, EVERY group starts closed (clip menu + card menu), label dots 12px in one row (vendor ClipContextMenu). Lock `menu-closed-lock`.
- CHANGE-CARDS-HONEST (lock `change-cards-honest-lock`): `tool-engine-picks.ts` = ONE row per engine (same name + door →
  the model's registry name, e.g. "Kling 3.0 Omni Edit (Pro)"; same words = one endpoint wired twice → folded into
  `alsoIds`). Size row (`ToolParam.type 'size'`) = `ChangeSizeRows` ← `run-modifier.ts` `changeCardSizes` (one
  `changeCardCell` = `videoCell(changeCardAsk(...))` per size the engine offers, pixelOffers); the clip's size =
  `useClipSize` → ltx/source-size `measuredSourceSize`. Make it (Restyle family + Replace Character) runs the SAME
  `changeCardCell`. Character (`type 'picture'`) = `PictureSlot` (requestBinPick / Bin drop → `characterImageKey`).

- `MuybridgeNodeGraph` canvas connector (AD connectNodes, AD-CHANGE-IT 2026-12-09): a picture card onto a Change it card =
  its picture slot through `connectToolInput` (the hand's own writer, `resolveToolInputConnection`, `CHANGE_HANDLES.pictureIn`).

## Traps
- imported-clips-are-shots: a shot's source may be `local:<id>` (the director's file on their drive) — `cardSendTake` says Chrome's OK / relink when it can't be read, never "reopen the project".
- CHANGE-CARDS-SEND-CLIP (live 2026-12-08, Runway "Provide an HTTPS URL"): a Change it card's take is a blob:/MediaKey — `run-modifier.ts` `sendableClip` reads it into a data: URI with the perf door's reader (`performance-actions` `toReadableMedia`) before `/api/route-video`; a read failure = Bell + "Couldn't send the clip to <engine>… Nothing was spent." `/api/route-video` refuses a blob: loudly. Lock `change-cards-send-clip.test.ts`.
- A Change it card's size/engine words come from `changeCardCell` (the run's own ask) — never a hand size list, never
  route()'s own pick ("Auto" = the decider's named best), never `videoCellLine`'s "720p at 16:9" (the card replaces the
  size words with `changeSizeLabel`).
- A card added beside another card (tool card, Change-it modifier card, a copy, a Bin picture) takes its spot from `new-picture.ts` `freeSpot` — never its own overlap check (card-lands-clear 2026-12-08, lock `card-lands-clear-lock`).
- Bin names (bin-facts-fix 2026-12-08): only `labelTyped` (set by bin-store `renameBinAsset` — the Bin's Rename + the AD's renameBinItem) makes a label THE name; an app-made "Reimagine — <prompt>" with no record = "Reimagined clip", never the prompt. A read that timed out → tile line "couldn't read the file".
- the old Upscale Video modifier (tool-manifest 'upscale-video') is gone — saved nodes migrate to the Upscale card on load (`old-upscaler-migration.ts`, lock `old-upscaler-migration.test.ts`). Its id and wires are kept: into it → `finish-clip-in`, out of it → `finish-clip-out`; a picked Target (1080p / 4K) → the card's Size at the film shape. The clip `+` menu's Upscale is the card only.
- UPRES LADDER: never hand-list upscale sizes per engine in a card — `upscaleShortEdgesFor(upscaleMaxShortEdgeOf(cell))`; a test-mocked engine may have no `cell.door`, so the card guards it.
- `ShotPictureCheck.tsx` (Step 9) — the Check button on a shot's picture: asks, then `lib/shot-picture-check checkShotPicture`.
- (previs-4-card) PrevisCardNode must NOT import components/coverage/* statically: SegmentCard imports it, and the static chain
  closed an import cycle that left `nodeTypes.previsNode` undefined (light-size-lock caught it). Coverage actions load lazily there.
- leftovers-ad (2026-11-26): `registerCanvasCardDoors` also hands `hasClipOrSound` (nodeMedia's `has` — the SAME test that greys the card menu's "Add to timeline"); an AD check of placeability must read THIS, never a copy of nodeMedia's field list.
- (muybridge-page) A handler the AD also calls must return its result / throw — never `return` silently or toast inside it (the toast goes in the menu's wrapper), or the AD says done on nothing.
- (bible-durable-fix 2026-11-26) A picture dropped on the scene header → `storyboard-doors.addPictureNote` (Bin key, loud appToast on a failure); the thumb is `NoteThumb` (useMediaUrl of `imageRef`). Never a FileReader data: note again; no session picture-note state in VisualPromptBuilder.
- storyboard-doors-3: scene colour / notes, the "+" insert and the card's shape menu go through `lib/storyboard-doors` (the AD's tools call the same). Never write them with a local override or a second store call — VisualPromptBuilder reads colour + notes from the project scene. The scene header button's label is "Picture size" (RenderSettings `FilmSettingsButton`), never "Film" / "will make". `shot.edit` / `shot.tryAgain` carry no glyph — ShotBottomActions draws the svg.
- A shot's "approved" is NOT a state any more — read `isShotKept` (lib/shot-kept). The card never edits cast/location (read-only chips); the image editor's Delete never touches the Bin (`takePictureOff`).
- TOPAZ-TRIO: a finishing card draws the picked engine's OWN rows from `cardSettingsFor` (sliders centred via picture-settings
  `strengthToPos`/`posToStrength`; untouched = nothing sent) and `toolOutputGroup({sizeNote})` shows `cardSizeNote` as a Note —
  never add a per-engine row by hand. `tool-output.ts`: a ProRes **422** maker word is listed under its own words, never in the
  ProRes 4444 slot.
- Trap (FIX S1, KC14-4): a list's Escape listener must be on the CAPTURE phase (`window.addEventListener('keydown', key, true)`) and stop the key — a panel's React `onKeyDown` stopPropagation swallows a bubbling window listener (CardPicker: Escape did nothing in the shot panel).
- FIX O1: the shot's job for ranking / lengths / shape / labels = lib/shot-video-plan `shotJobOf` / `startFromJob` (a Storyboard shot's Start from), never `seg.job` directly; `planModels(job, keys, s, seg)` ranks by the tool. `resolutionChoices` reads the door's sizes (video-cell `doorSizes`) before the spec's; `ResolutionPicker` passes the shown take's `settings.Resolution` ("1568×672 made").
- FIX P1: SegmentCard's job picker shows `startFromJob(seg).label` through CardPicker `display` (`label` only shows when the value has no row — KC11-1). `resolutionChoices(…, made?)` + `ResolutionPicker`: an off row says "1080p · made at 768p" on the row; with a take by this engine (`takeMadeSize`) the made size is its real pixels and no row repeats "exact size shown after the first take". The card's engine line asks `videoCell` with `planVideoAsk(seg)` (Start from + plan job).
- (FIX N1) A Storyboard shot's "can't make" reason must come from its PLAN (`shotEngineCantWhy`), never `cantMakeReasonAt(seg.job)` — the card's kind (often Text to Video) is not what the First frame tool runs; that is how every row on 1C said "needs a picture".
- (VIDEO-J3) A Start from tab only writes `startFrom` — never `modelPick`. A tab the engine lacks must stay clickable and say "Pick a model for <tool>"; greying it (the old J2 Seg) took the choice away from the director.
- (VIDEO-J4) CardPicker's `.segment-card__model-list` CSS caps at 240px, but the inline `maxHeight` from `place()` wins — change the height there, not in the CSS.
- (AD-FIX K2) The card picker's list is a flex column with a max-height: a row taller than its min-height must not shrink (`flex-shrink: 0`) or its text spills onto the next row (MT-10: engine tags overlapped).
- A new effect in MuybridgeNodeGraph whose deps read `nodes`/`edges` must sit AFTER `useState(initialNodes)` / `useEdgesState` (deps are read during render: TDZ crash).
- **Shape, not resolution (owner 2026-11-25).** No film resolution: no Resolution menu in RenderSettings / FilmTopMenu /
  the picture editor. Pictures = the engine's TOP size; a shot's video size = its own pick, '' = `makerDefaultSize`
  (ltx/video-cell). `SafeLines.tsx` = TV safe lines (action 90 % / title 80 % / "also for" frames) from
  shapes-menu: `SAFE_ALSO_FOR` = `SHOT_ASPECTS` values (the ONE shape list; the old guide-only 4:5 is just on the list now).
  `project.safeLines`, toggled in RenderSettings `SafeLinesSetting`; mounted in VpbShotCard's `.vpb-shot-image-area` and
  ProgramMonitor's frame — on screen only. Lock `shape-not-resolution-lock.test.ts`.
- **Owner law: REAL PIXELS, never 720p / 1080p / 2K / 4K words (Step 4b).** The shot card, FilmTopMenu, RenderSettings and
  ResolutionBadge print `filmPixels(aspect)` (image-tools/picture-cell) — never a tier label. Lock:
  `__tests__/vpb-shot-card-real-pixels.test.tsx`. Not yet: the video/export nodes' own pickers (PerfReimagineBody,
  MuybridgeOutputNode, ComfySettingsPopover, ModifierBodies crop chip).
- **Step 4c: the size shown = the size made.** `filmPixels` = `filmPictureSize` on the picked engine: the engine's closest
  shape to the film's + its real W×H, and "X can't make 2.39:1, it will make 16:9" when the shape differs. The storyboard's
  bridge send (hooks/use-vpb-generation) spreads the SAME `filmPictureSize(...).send`. Lock: `__tests__/film-picture-size.test.tsx`.
- `manifest.source` is an OBJECT (`MakerSource`): never render it raw — `sourceLine()` only (raw = "Objects are not valid as a React child" in every maker door, maker-integrate 2026-11-15).
- Tool-card / card-header picks are `<StSelect variant="text">` (words + ▾, no box); the engine row's own `::after` ▾ is only for the no-picker line (`.tool-card__engine:not(:has(.st-select))`). StSelect already stops pointer/mouse down — don't add `onPointerDown` stoppers. - Drop-downs here are `StSelect` (`@/components/ui/select`, native-like props) — never a native `<select>`, and never a menu look (bg / corners / font) at the call site: the look is st-design.css "ONE MENU LOOK" (lock `one-menu-look-lock.test.ts`).
- **A card's height must be FIXED rows + the frame, declared with the kind** (light-size round 2, 2026-11-14: every kind
  but shots/pictures borrowed 480×270 zoomed out; sound shots drew 300 tall for a 78 px card). New row on a card = give
  it a fixed CSS height AND add it to that kind's `lightBox` (light-size-lock pins both); a row that wraps text is a jump.
- **A shot's `shapeKey` = the key of what its front SHOWS** — the take, or (unmade) its first wired picture. The frame used
  to keep the asked 16:9 around a wired 3:2 picture while the light card guessed again (MuybridgeNodeGraph media pass).
- A per-card selector must be O(1): `useSegments(s => segmentById(s.segments, id))`, never `s.segments.find/some` (1350 cards
  × 1000 shots per store write). A pass over all shots writes the store ONCE (`setMany`), never `set` per shot.
- The canvas is mounted under Preview: anything a hidden card renders costs at EVERY film open (open-speed 2026-11-13).
- A canvas card with its own root `<div>`, its own header or its own `<img>`/`<video>` fails `one-card-lock` — build it from
  `card/StCard` + `CardMedia`. The node type registry is `canvas-node-types.ts`, not the graph file (tests that read it there are stale).
- **A card's media frame never takes the project/sequence aspect when media is loaded** (2026-11-13: every shot frame was
  2.39 with `object-fit: cover`, cropping 16:9 takes top and bottom). Frame = `useMediaAspect` (card-media-shape.ts);
  `object-fit: cover` on a card's main media fails `card-shape-lock`.
- **Never call React Flow's `useUpdateNodeInternals` per card** (crash 2026-11-13, "Maximum update depth exceeded").
  Each call = one rAF + one store write; 78+ cards flipping/mounting in one frame = that many sync commits while the
  canvas's setNodes is pending → React throws past 50. Use `useBatchedNodeInternals` (canvas-speed.tsx).
- **A light card's look must follow its FULL card's kind, not just the node type** (2026-11-13: every sound shot drew as a
  gold "Shot"). A type that holds more than one kind (segmentNode sound/picture, importNode picture/video/sound) goes through `liteKind`.
- **Canvas SPEED: a light box is NOT a card's size** (except shot/picture, whose light box IS the data box). `realSize`
  (Arrange + Fit) reads `knownShapedSize` first, then `lastFullSize` by id below `LOD_ZOOM` / hidden, "unknown" for a card
  never seen full (→ the kind fallback). Never read `getInternalNode().measured` raw for layout while zoomed out.
- **Light size = full size only while the full front is head + frame.** Adding a row/foot under a shot's or picture's
  frame, changing `.st-card__head` height (fixed 30px), the 640px cap or a card width breaks it — update `SHAPED_W` /
  `HEAD_H` / `FRAME_MAX_H` (canvas-speed) with it; `light-size-lock` B pins the CSS.
- **The picture card is `--card-w` wide, not 460** — muybridge-card-family.css "One width for every card" (`!important`)
  beats `.muybridge-import-card { width: 460px }` (browser-measured 2026-11-13: 340 on a 9:16 film). `new-picture.ts`
  `PICTURE_CARD_W` (460) is a suspect for the same reason — not changed (placement only).
- **Canvas SPEED: a new card port must be on a cable to show when light.** The light shell mounts only the handle ids its
  cables use (by node id); a port with no cable has nothing to draw. Zoom in to start a cable from a bare port.
- **Canvas SPEED: never read a frame from a card's `<video>`** — it only exists on the hovered/selected card. Load the
  media key yourself (the frame exporter does: `savedClipMedia` → `captureFrame`).
- **Canvas SPEED: `resolveThumbUrl` is de-duplicated per ref** (one in-flight job) — a board of shots asks for the same
  take's still at once; don't bypass it with a private poster grab.
- **Arrange sizes: off-screen cards have NO `measured`** (`onlyRenderVisibleElements`) — one fallback height for all gave
  a 480 px pitch and overlaps (live 2026-11-13). Use `sizesByKind` + the settle re-plan, never `measured ?? one number`.
- **The fit's padding lives in the ZOOM only** — `fitAllCards` once added `FIT_PADDING × pane` to x/y too, pushing every
  fit right/down. Centre with `fitViewportFor`.
- **Arrange must place EVERY card (live 2026-11-13: 21 bible/upscale/grade/sound/matte/refine/decompress cards never
  moved).** The old `handleAutoLayout` let the plan place 'other' cards, then kept only picture/segment types from the
  plan AND skipped plan-placed ids in its own passes — so they fell through every bucket. Never filter Arrange by a type
  list: `planWall` classifies by cables, and `muybridge-arrange-wall.test.ts` reads `nodeTypes` and fails on a skipped type.
- **A card's HIDDEN face is still hit-tested (owner GO 2026-11-13).** The flip only rotates the faces; the front's
  picture cable strip (`.mb-zone--cable` + its handle, `pointer-events:auto`) sat over the back's "Properties" button
  and Duration picker, so clicks started a cable. segment-card.css switches off every child of the face you can't see
  (`.segment-card.is-flipped .segment-front *` / `:not(.is-flipped) .segment-back *`, `!important`). A new overlay on a
  face must not undo that; check with `document.elementFromPoint` on each back control with the card flipped.
- **Both flip faces share ONE grid row, so the HIDDEN face's content sizes the card** (2026-11-13: the back's ~290px of
  controls left ~68px of empty dark under every 16:9 picture). The face you don't see must keep `height:0; min-height:100%`.
- Properties panel styles: segment-card.css holds FOUR stacked layers of `.dv-*` rules (many `!important`); the panel's look is decided by
  `SegmentSettings.css` (scoped `.seg-settings …`). Restyle there, never add a fifth layer to segment-card.css.
- A WIRED Bible card with no picture (`applyCables(...).refused`, owner 2026-11-13): the runner stops on it before anything;
  the Edit card OPENS (follow-up 2026-11-13 — never refuse to open it again) and passes `heldRefIds` (`wiredBibleIds`) so the
  editor holds only its word-sending tools. Never turn it back into a warning that lets the run go on. The hold line + link
  = `components/bible/MakeItsPicture` `NoPictureHold` (BibleCardNode shows "No picture yet · Make its picture").
- `tool-manifest.ts` `isToolKeyAvailable`: a GPU tool opens only when the cached `/system_stats` probe (with token)
  ANSWERED — a typed address is not "available" (GPU-APP-FIXES). `run-modifier.ts` Reimagine GPU path =
  `REIMAGINE_GPU_RECIPE` (v2: no lips → lips on is refused loudly; strength mirrored to `attention_strength`).
- MuybridgePanel reattach: the pending job saves only the address; the token comes back via `comfyMachineFor(cfg, url)`.
- **A Bin card's NAME is the item's own label (`binCardName(asset)`), never the active take's (H-RUN-10).** The AD/Rename write the item; the card used to show `displayAsset.label` so a rename was invisible. Take names stay on the take dots.
- **The viewer is ALWAYS above the Bin (bin-viewer-top, 2026-11-15):** `.bin-ql-overlay` z = `calc(var(--z-modal) + 1000)` > `.bin-drawer` 10001 (it was 9999 → the Bin sat on its own viewer). `openBinQuickLook` never opens the Bin; a viewer-launched editor (Fix resolution) closes the viewer first; the Bin's Esc-clears-selection handler stands down while the viewer is up (both are window capture listeners — registration order, not intent, decides who runs first). Lock: `__tests__/bin-viewer-top-lock.test.tsx`.
- **Quick Look never no-ops silently (H-RUN-8):** `openQuickLookFor` with no viewer entry toasts + console.error; the overlay carries `data-asset-ids` / `data-has-media` so the AD's `showBinItem` reads it back.
- NO-PRICES lock (owner 2026-11-11): tool cards have no Price row (`tool-card-output.tsx`), engine pills no "$" tag, Bible /
  Location / storyboard asks no amount. `priceWords` (tool-output.ts) stays for its tests — no UI may call it.
- GRAYED-MENUS lock: engine pills (`tool-engine-picks`, Recast pills, Matte/Finishing Engine rows), the lip-sync `<select>`
  and `ImageModelMenu` (via `lockedImageEngines` → `engineMenu`, pass `capability`) list locked models disabled with
  their unlock words — never filtered out.
- The canvas menu's Merge / Matte / finishing / Grade handlers take their OWN undo snapshot and return the card id (2026-11-10) —
  the AD's `addToolCardAt` calls the same handler; never snapshot again around it.
- Sticky colour dots are local `useState` (never saved) — listed in `docs/ad/muybridge-canvas-doors.md`, not fixed.
- **Crop lives in the Image editor ONLY (owner 2026-11-10).** Never build a Crop card. A Bin take's Recook of ANY crop recipe
  (`isCropRecipe`: old card `tool:'crop'`, cropOnCanvas `params.mode:'crop'`, editor `tool:'Crop'`) opens the Bin's ImageEditor on
  Crop over the SOURCE picture (BinDrawer `handleQLRecookInEditor`, `toCanvas`) → Bin + a picture card via `putBinAsset`. The
  on-open sweep (`retired-picture-tools.ts sweepRetiredPictureTools`) takes crop/variation/legacy-crop/`reframe-recook-*` cards and
  KEEPS a card's own `croppedMediaKey` result as a picture card. Recook of other tools builds `freshCardId('reframe')` — never the
  `reframe-recook-` prefix (it is swept). cropOnCanvas results are NOT ImageRecipes, so the recipe shape check must cover `mode`.
- An editor result's name = `editResultName(source, recipe)` (bin-naming.ts): "Crop of X" / "Edit of X", on the card AND in the
  Bin — never `binSlateName` of a label-less temp asset (that gave "MayaTest_asset_qjm8q").
- **`left: calc(100% + X)` puts a box to the RIGHT of its parent** (and `right:` to the left). Bin Quick Look's
  `--left`/`--right` arrows were swapped this way, so "previous" showed on the right (fixed 2026-11-10).
- Crop card (`CropPassiveChip`, MuybridgeModifierNode): the picture is the whole source `<img>` scaled `100/crop.w %`
  and offset `-x/w`, inside a full-width frame whose `aspect-ratio` = `cropFrameRatio` (crop in real pixels). Change the
  frame's ratio without the img maths and the crop window drifts.
- (lost-scene, 2026-11-09) project-store `purgeOrphanScenes` (runs on EVERY load) dropped any scene with 0 shots and a heading
  not starting INT./EXT./SEQUENCE — a loose scene is named after its place and Attach moves every shot out, so the card's
  scene vanished on reload ("no camera yet" / "no longer in the project"). Loose scenes are now kept. Recovery
  (`lib/coverage/lost-loose.ts restoreLostLooseScenes`, same load path): a missing scene whose cameras (shot rows tied to
  `loose:<id>`) all sit in ONE screenplay scene comes back (same id, loose, attachedTo). Not found → `lostLooseMessage` plain
  words on the card (+ pick a location again), the cable rule (`planCable lost`) and the AD's coverage tools. Proof: `__tests__/lost-scene.test.tsx`.
- (attach-cams, 2026-11-09) `coverageHome` once treated ANY coverage on the loose scene as "holds" — opening it after the
  attach (Location card floor plan / an AD coverage tool given the loose id) re-seeds an EMPTY plan, the card flipped back to
  the empty loose scene and lost every camera + out point. Holds = shots, people, setups or lines only.
- (Job 4) A Bible / camera cable must NOT land on the shot's `prompt` point: `prompt` is single-consumer (SINGLE_CONSUMER_INPUTS)
  and would unplug the Prompt card. It lands on `bible-in` (multi). Their cables are answered BEFORE the hub rule
  (`isCableSourceType`) by `planCable` (canvas-cables) → resolveConnectionMeaning ('bible' / 'coverage' / 'edit' kinds,
  meaning 'reference').
- (cable door, 2026-11-09) bibleNode / coverageNode used to be 'unknown' in nodeKindFromType, so the AD's connector said "I can't
  find one of those cards" and looped (leaving duplicate Sal cards). A card the AD can cable MUST have a kind there, and its
  cable must go through the ONE writer (`writeCableRef` in MuybridgeNodeGraph: the hand's onConnect AND registerCanvasConnector).
- `putBibleEntry` (shelf "Put on canvas" + AD putBibleOnCanvas) returns the entry's EXISTING card (`existing: true`, selected +
  revealed) — one card per entry. A shelf DRAG to a spot still places a second card on purpose. Proof: `__tests__/cable-door.test.tsx`.
- (Job 4) An AD card can be placed in view and still end up off screen: a canvas the AD just opened restores its camera / runs
  its one-time tidy AFTER the card lands. The AD put-on-canvas doors call `doors.reveal(cardId)` (re-checked over ~1.6 s).
- (Job 4) The legacy Job-2 location scene (made before Scene.loose: `storyboardOnly` + heading = the place name) is NOT
  migrated — `storyboardOnly` is also the AD quick-piece marker, so it can't be told apart with certainty.
- A group's `childNodeIds` are RUNTIME ids (`shot-N` = a list position). Never save them raw — go through
  `persistGroupMembers` / `restoreGroupMembers` (muybridge-wiring.ts), or reordered pictures land in the wrong group.
- A cable rerouted onto a collapsed group's chip must be saved by its real ends (`unrerouteForSave`) — saving the chip id
  loses the cable's real end on reload.
- Muybridge prompt boxes get "@" through `components/BibleMentions` `useBibleMentionBox` — never a private list. Where the box
  can save picks, save the `MentionLink`s (Segment `mentions`, Prompt card `data.mentions` via `onTextChange(id, text, mentions)`,
  Edit card + Perf Reimagine `toolParams.mentions` → run-modifier → `mentionReferenceImages(prompt, mentions)`, Output node
  `data.mentions` via `onPromptChange(id, text, mentions)`); `directionOf` and the Output-node run resolve with `mentionWords`
  (the links of whichever box the words came from). A pick writes the words THEN the links in one tick — read the latest
  params from a ref (EditBody `latest`, ModifierNode `latestParams`, OutputNode `promptRef`), never the render's stale copy,
  or the second write drops the first. Proof: `__tests__/mention-ids-edit-perf-output.test.tsx`.
- The New picture window (NewPictureTool → ImageEditor → ImageEditLightbox) shows NO price — cost lives in Settings → Usage
  only (owner). Locked by `mention-ids-edit-perf-output.test.tsx`. Properties (SegmentSettings) has NO prompt box — the
  prompt lives on the card's back; "Also sent (wired in)" shows the resolved Prompt-card words.
- Job 3: a portal window over the canvas must stop plain keys with `nativeEvent.stopImmediatePropagation()` too — the Next root
  is `document`, so React's stopPropagation does NOT stop React Flow's own document key listener (Delete removes cards).
- Job 3: a new card that saves with `updateNodeData` must be in TOOL_CARD_TYPES (tool-card-data-write.ts) or the write is dropped.
- **Arrange must never read back a position it writes (grid drift, 2026-11-09).** `parkLoose:'below'` parks the loose
  pictures UNDER the band, so taking the band's top from their live y (`storyboardY`) pushed it ~1 500 px lower on
  every click. `planArrangedCards` anchors the band one `gapY` under the cards the canvas does NOT move (tool cards:
  kind 'other', not notes/groups — needs `x`/`y` on `ArrangeCardIn`), else y 0. Proof: `__tests__/arrange-idempotent.test.ts`.
- **Arrange must never ADD a node (duplicate nodes, 2026-11-09).** A loose picture was in TWO assemble buckets
  (placed by the row plan AND nudged from its old spot), and `assembleArrangedNodes` appended every bucket, so each
  click doubled it (44 → 68 → 116 nodes, 26 ids). `assembleArrangedNodes` now maps over `prev` by id (first bucket
  wins, ids never repeat, never appends); the nudge only takes `loosePicIds`. Proof (real door, each preset 3×):
  `__tests__/arrange-no-duplicate-nodes.test.tsx`.
- **Properties is a full-height LEFT side bar (2026-11-09), NOT a drawer in the timeline.** `SegmentSettings` /
  Clip / Subtitle panels render in ltx `views/editor/PropertiesBar.tsx`, mounted by `VideoEditor` beside the
  whole work area (canvas + timeline). It pushes, never covers. Width = editor layout `rightPanelWidth` (300–560,
  default 360, `saveLayout`). Never pass `propertiesContent` back into the timeline panel.
- **Tailwind colour utilities (bg-card / bg-popover / text-card-foreground) do NOT paint on Muybridge surfaces** — the Location floor-plan window was see-through (computed bg rgba(0,0,0,0)). Colour vpb surfaces with the card family tokens (`--mb-card-bg`, `--tc-*`). A surface portalled to `<body>` sits outside `.muybridge-rf-canvas`, so the token must be set on its own class too (`.loc-plan-window` in muybridge-card-family.css, both themes).
- **A card that writes its own data with React Flow `updateNodeData` must be in `TOOL_CARD_TYPES`** (tool-card-data-write.ts).
  The canvas drops every other 'replace'. The Bible card's name step hit this (2026-11-09): the entry was MADE, the write
  was dropped, and the card stayed on "Name the new character". A second Enter was then refused as a duplicate.
- **A `free` card asked "near" a card or at x/y must stay ON SCREEN too** (`visibleSpot`, new-picture.ts): the AD's
  newBibleOnCanvas near a low card landed at y≈1972 in a 943px view. And a full view never means "on top of a card":
  freeSpot then goes beside the card in the way (Maya landed on the Grade card).
- **The location's floor-plan window is a PORTAL** — React still bubbles its synthetic events to the Bible node (click
  selects, Delete removes the card). Stop every pointer/key/wheel event at the window root (LocationPlanWindow `stop`).
- **A tall (portrait) card is not 360 tall.** Size a new card by its picture (`pictureCardHeight`) and let Arrange's
  `settleClear` walk any card spaced by a fixed guess clear of the real heights, or it touches the card below (2026-11-10).
- **A card pop-up portaled to <body> escapes the hidden canvas.** Preview only HIDES the canvas, so a menu / viewer left
  open stays over Preview. Every new card pop-up calls `useCloseWhenCanvasHidden(open, close)` (ltx/CanvasHost.tsx);
  an editor holding unsaved work (inpaint, motion track, Edit picture, Step inside, 3D Blocking) does NOT — it stays open.
- **A card placed with no drop point must stay ON SCREEN.** `freeSpot` without a `view` walks straight down past every
  card in the way. On a canvas centred on a column of shots that walk ends off-screen, so "Put on canvas" looked like
  it did nothing. Pass the view (spotOf does).
- `bible-actions.updateCharacter` writes `physicalDescription` whenever `appearance.hair`/`distinguishing` is SENT (empty =
  cleared); it used to skip empty parts, so clearing the Look silently kept the old words.
- **Bible card re-render:** `updateBibleEntity` edits the entry object IN PLACE (same reference). A selector returning the
  entry never re-renders on a Bible-page edit — select `project.bibleEntities` (cloned on every write) and find by id.
- **Bible card data is `{ kind, entityId }` only** — never copy a name / picture / look onto the node (two truths).
- New picture: never write a second landing (AD-only or menu-only). Both doors call `landNewPicture`; a card placed
  without `free: true` can land on top of another card.
- KEEP-2c (t_b941c51b; the menu itself is GONE since 2026-11-13 — Arrange is one click): the canvas Arrange pick menu used `var(--st-panel, #16181d)`/
  `var(--st-border, #2c2f36)` — `--st-panel`/`--st-border` are NOT real tokens anywhere in the
  app (no `:root` definition), so it ALWAYS rendered the literal dark fallback in both themes —
  a dark box with near-invisible text in light. Switched to `--mbn-sound-menu`/
  `--mbn-sound-menu-border` (`muybridge-nodes.css`, already dark/light paired, dark values
  identical to the old fallback) + `color: var(--mbn-text-primary, #e6e6e8)` on each row (was
  `color: 'inherit'`, unreliable since the wrapper sets no text colour of its own). Before adding
  a NEW inline-style colour anywhere on this canvas, check it isn't a `var(--st-*, <hex>)`
  fallback-only reference — those tokens don't exist and the hex always wins.
- TAKES RULE (KEEP-5): a take is never thrown away. "Keep selected" used to wipe the card's `imageHistory`
  (versions gone, no undo). Choosing a take only changes which one is current; others go into
  `media.hiddenImageTakes` (by ref). Never clear `imageHistory` / `imageVersions` to "tidy" a card.
- TOOLS-B8: Output picks reach the maker only because each manifest's requestTransformer maps `outputFormat`
  to its wire field (t_acc6dcdc). A NEW engine with `outputOptions` must map it too, else the pick is silently
  dropped; lock = `__tests__/studio-bridge-output-picks-on-wire.test.ts`. Shot Output: check the shot runner
  sends it before making it pickable.
- TOOLS-B8: `.tool-card__set` min-height is THREE link lines (Merge = Inputs/Composite/Output); a card with
  more sections must raise it or the closed sizes differ (`cardHeight` in tool-card-fold-in-graph.test).
- TOOLS-B7: grading 8-bit clips bands — every Grade filter graph goes 16-bit (`gbrp16le`) BEFORE colour maths
  and dithers (`sws_dither=ed`) on the way out; keep both (compose-grade.test checks the string).
- TOOLS-B5: the PAINTED cable is `SmoothBezierEdge`, NOT `edge.style` — it paints its own metal from
  `cableMetal(sourceHandle, targetHandle)` (`muybridge-edges.tsx`). Change a cable's colour there (and in
  `dressEdge`, which uses the same rule), or the class/marker says purple while the cable stays steel blue.
- TOOLS-B6: never unmount folded rows (use `hidden`) — a setting typed in an open section must survive a fold;
  and a tool card with no engine pick still draws the engine line (`engineNote`) or its closed size differs.
- TOOLS-B5: a wire into a tool card is written on `toolSourceHandle(kind)` (hub `out` for pictures/shots),
  NEVER the drag's start handle — a gold `sequence-out` source would paint gold and read as timeline order.
- one clip resolver = ltx/tool-card-clip-key.ts; never add a second (TOOLS-B4 briefly added
  `vpb/tool-card-clip-key.ts` → merge conflict + drift risk; deleted, grep guard in `tool-card-clip-key.test.ts`).
- **A `useMemo` over `useReactFlow()`'s `getNodes`/`getEdges`/`updateNodeData` never recomputes — those are
  STABLE references (t_4f6c05db, 2026-11-08).** The Finishing/Matte tool cards priced "for 5 s (example
  size)" forever when a clip was wired AFTER the card was placed (the normal path), because their
  `wiredClipKey` useMemo depended only on those getters + `id`. Subscribe to the live edges with React
  Flow's `useStore` (a STRING selector via `wiredInputSignature(s.edges, id)`, `ltx/tool-card-clip-key.ts`)
  and add that string + `useSegments(s => s.segments)` to the useMemo deps instead.
- Tool engine pickers (PerfReimagineBody and any future recast-style selector) read
  `toolEngines(job, ctx, {ability})` from `@/lib/studio-bridge/tool-engines` directly — never a
  hand-kept id→label/engine map. A saved OLD engine id (pre-grid shots) is resolved through
  `ENGINE_TO_MANIFEST_ID` (the ONE copy, `useToolAvailability.ts`) matched against the live
  `toolEngines` cell for that manifest — the model id itself is never hand-typed a second time.
  Import from `@/lib/studio-bridge/tool-engines` directly, never the package index (it pulls
  server code and blanks the page). TOOLS-G2b.
- **TOOLS-M2 fix 1 (Axon review, 2026-11-08):** an Engine pick is `manifestId|modelId` — send
  BOTH halves; the door alone lets the door's default model run = a silent model swap.
  `splitEnginePick(id)` (`tool-engine-picks.ts`) is the ONE place that splits it; Restyle
  (`run-modifier.ts`) sends `modelId` to `/api/route-video`, which forwards it into
  `VideoRequest.modelId`; picture Upscale sends it as `providerOptions.model` alongside
  `preferredProvider`. Never re-split a canonical id by hand — a bare `engine.split('|')[0]`
  throws the model half away.
- **TOOLS-M2: a `ToolDef` with `gridJob` set MUST render through `ToolParamBody`'s generic
  `GridEngineRow`, never through a dedicated body component that ALSO hardcodes an engine
  picker** — two pickers for one card means two truths. `performance-reimagine` carries
  `gridJob`/`gridAbility` for documentation/test parity ONLY, because `MuybridgeModifierNode.tsx`
  routes it to its own `PerfReimagineBody` instead of `ToolParamBody` — check the body-selection
  branch before adding `gridJob` to any OTHER dedicated-body tool.
- The model picker must NOT be a Radix Select (item-aligned jump + scroll-on-move-up). Keep `ImageModelMenu`.
- A new card type with REAL per-port handles (not the whole-card hub) must be checked for in
  `isValidConnection`/`onConnect` BEFORE the `isHub`/`VALID_CONNECTIONS` lookup — a handle id absent from
  `VALID_CONNECTIONS` silently falls into the hub branch and gets judged by `resolveConnectionMeaning`
  (kind pair only, blind to which port), not your card's own rule. See the Merge card (TOOLS-B1) and
  the Matte card (TOOLS-B2 — both its own `isMatteInputHandle` branch AND Merge's matte-source branch
  needed the same early check).
- **TOOLS-B1 review fix (2026-11-07), 4 holes, all fixed on top of a05242ab:**
  1. `merge-card-run.ts`'s `mediaKeyOfNode` only read `data.mediaKey/croppedMediaKey/videoKey` — a
     segmentNode (shot) or cardNode (storyboard) wired into Merge has NEITHER field and always read as
     "nothing". Fixed with an injected `MergeCardRunDeps.clipKeyOfNode?(nodeId)`, tried FIRST, that
     `MuybridgeMergeNode.tsx` supplies from the real readers (`getClipKeyReader()` by `segment.clipId`;
     `project.shotRows[].media.imageRef` by `shotRowId`) — never a second copy of either reader, and
     never trusts a non-durable (`blob:`/`data:`) key from either path.
  2. There was no add-menu entry for Merge at all. `newMergeNode(x,y)` (pure, `muybridge-node-factory.ts`)
     + `handleAddMerge` (`MuybridgeNodeGraph.tsx`, copies `handleAddPrompt` exactly) + a new "Tools" group
     in `GraphContextMenu.tsx`. No node-type allow-list exists on the save path (the generic
     `!id.startsWith('shot-')` extras filter already covers any typed node) — nothing to add there.
  3. The card had zero CSS (`mb-tool-card*`, `set__row/k/v`, `seg-port--matte` existed nowhere). Frame/
     glow/hover/width now ride the shared `.mb-tool-card`/`--purple` group in `muybridge-card-family.css`;
     the card's own inside (header, port labels, settings list, error, Make-it) is in `muybridge-nodes.css`
     — every colour is an existing theme var, no new light/dark block needed.
  4. A Merge's own output couldn't feed another Merge. `isClipKind` (`muybridge-connect.ts`) now accepts
     `'merge'` too; the self-loop check (same source/target id) already covered the "not its own input"
     case unconditionally, so chaining just needed the kind accepted.
- **Clip/take download buttons go through `saveExport` (@/lib/authorship/app/export-door), NEVER a
  raw `<a download>`+`createObjectURL` (Authorship Phase 4 step 5, t_56085850).** `FocusOverlay`'s
  "Motion Ready" Download and `MuybridgeOutputNode`'s card Download are both `<button>`s that fetch
  the clip to a Blob and call `saveExport(blob, baseName, { mediaKey?, digitalSource? })` — only
  these two generated-take buttons may pass `digitalSource: 'trainedAlgorithmicMedia'` (stamped
  AI-made) when no Bin mediaKey match exists; `ImportNode`'s download NEVER sets `digitalSource`
  (the maker of an import is unknown). The OutputNode pop-out window's `<a download>` inside its HTML
  string (~L375) is untouched on purpose — separate page context, outside React. Loud errors only:
  `appToast.error(...)` in the catch, never a silent `catch {}`.
- **NEVER `git stash` inside a kanban worktree — it is shared across ALL worktrees on the box.**
  A sibling bot's `git stash`/`pop` pair can cross with yours mid-flight and swap your uncommitted
  diff into their tree (and theirs into yours) — observed live during t_56085850/vpbdev. To check a
  failing test against a clean base, read the file back after any such op or diff stat sanity-check
  before trusting it; better, avoid `git stash` entirely in a shared worktree box.
- Light theme (t_ab5b7526, ported KEEP-2 t_d1895c97): `muybridge-nodes.css`/`muybridge-timeline.css` top `:root` /
  `:root[data-theme="light"]` blocks hold the `--mbn-*`/`--mbt-*`/`--mbx-*` colour tokens (dark = exact old literal,
  LAW 1). Accent/cable/kind colours (gold/orange/red/green/blue/purple/pink/cyan, cascade palette, "over picture/video",
  sticky notes, modal scrims) are deliberately NOT tokenized — same colour both themes, by design
  (the old job report holding the full reasoning was removed 2026-11-20). New hardcoded colours in these files
  need the same treatment: run `python3 scripts/theme-audit.py <file>` before committing. Extended to the ToolCardShell
  look (`.mb-tool-card.tool-card` block, END of `muybridge-nodes.css` — the cards themselves,
  `MuybridgeGradeNode/MatteNode/MergeNode/FinishingNode.tsx` + `ToolCardShell.tsx`, carry NO colours of their own, all
  in `src/components/vpb/` not `ltx/`): `--tc-line/-txt/-dim/-faint/-select-bg/-drop-bg` dark defaults inside the
  selector, light override at `:root[data-theme="light"] .mb-tool-card.tool-card`. `--tc-purple(-core)`/`--tc-chalk`/
  `--tc-ink`/`--glow`/the purple `::before` spine/media-well black/handle rim/zone accent fills are Keep (same
  accent/kind-colour/drawn-on-media rule as the rest of the file) — unchanged in both themes.
- **KEEP-2b (t_55e7e13e):** `--tc-purple-core` (#e0c8ff) is right for CHIPS/handles/scrims on light too, but it is
  too pale when painted straight onto plain TEXT on a light card (Engine pick value, `.tool-card__fold-link`
  heading e.g. "Output ▾", `.mb-tool-card__make-it`/`.tool-card__go`). Added a TEXT-ONLY var `--tc-purple-text`
  next to `--tc-select-bg`/`--tc-drop-bg` (dark = `var(--tc-purple-core)`, no visual change) with a light
  override `#6b3ea0` (the spine gradient's own dark stop) in the `.mb-tool-card.tool-card` light block. Repointed
  `.tool-card__engine-pick`, `.tool-card__fold-link`, `.tool-card__go` from `--tc-purple-core` to
  `--tc-purple-text` — keep doing this for any NEW plain-text use of the purple accent; chips/handles/scrims
  stay on `--tc-purple-core`. Shot-card header picks ("Take 1 ▾ · Image to Video ▾ · Wan 3.0 ▾", classes
  `.segment-card__take-btn`/`.segment-card__model-btn` in `segment-card.css`) were already correctly tokenized
  to `#4a5363` on light by KEEP-2 — the actual bug there was `.segment-card__take-btn:disabled`'s generic
  `opacity: .5` (no takes yet / placeholder state) halving that already-correct colour against the light card
  background (~1.7:1 contrast). Fixed with a disabled-state override restating the colour at `opacity: .75`.
- Shot-picture actions belong in the image editor (`shotActions`), not as overlays on the card picture.
- **Shot card camera (Job 26):** never write shotFraming/cameraAngle/focalLength with `updateShotRow` or a local option list on the card — go through `shot-card-camera pickCardCamera` → Coverage `setShotCamera`, or the Coverage camera and the card drift apart. Never show a camera brand word ("ALEXA") in labels.
- **Scene-banner pickers must not collapse the scene (Job 23).** The banner row toggles collapse on DOUBLE-click; the
  Model/Film wrapper `.scene-header__render` stops dblclick propagation (React bubbles portaled popup events too,
  which the `closest('button…')` guard can't see). Compact
  them with scoped CSS — never add a size prop/fork to the shared `ImageEngineSelect`/`FilmSettingsButton`.
- **FIT VIEW + SPREAD (t_f8ddfbc4).** Three things made the board unframeable: (1) the 'other' tail
  trailed right in ONE line — bounded now by wrapping (`wrapBudgetFor`, floor `PARK_LINE_WIDTH`);
  (2) a new shot was seeded at `lastShotX + n*step` — now `seedShotX(i)` (its own shot-order slot,
  canvas `MuybridgeNodeGraph.tsx` orderedShots effect); (3) `minZoom` 0.1 spans only 19 k px at a
  1900 px viewport, less than a spread board — `minZoom` is now `MIN_CANVAS_ZOOM` (0.02) and Fit
  View goes through `fitAllCards()` → `boundsOfCards` + `fitZoomFor` (EVERY node's true bounds, not
  React Flow's rendered subset, since `onlyRenderVisibleElements` hides off-screen cards from
  `fitView`). STACK/FAN blocks stay ONE line. TIMELINE wraps ONLY when a `gridWidth` is passed —
  `muybridge-row-layout.test.ts` pins a lone card trailing to the RIGHT of the blocks
  (`vUnwired.x > v3.x`) because the PURE tests pass NO `gridWidth`; the canvas always passes one
  (t_59585f52), so on screen the block row wraps. Never make TIMELINE wrap with no `gridWidth`.
  Loose pictures keep `y = storyboardTop` under the default `parkLoose:'right'`
  (`muybridge-loose-nudge.test.ts`); only 'other' wraps.
- **THE TIDY SUPERSEDES RULE #4 ON THE ARRANGE PATH (t_59585f52).** Owner rule #4 ("a loose
  picture is LEFT WHERE IT IS") had `handleAutoLayout` SKIP every loose picture, so the plan's
  parking position for them was a no-op — the live board's loose row trailed 30 k px right and
  Fit View framed confetti. `parkLoose:'below'` + passing `gridWidth` for every orientation fix
  it, and the canvas now TAKES loose cards from `row.pos` (`loosePicIds` = only the loose cards
  the plan did NOT place). `nudgeApartLoose` still runs as the belt-and-braces path for those.
  Do NOT "restore" the old skip: it re-creates the far-right row the owner rejected. A pure
  caller with no `parkLoose` opt still gets the old behaviour — keep it that way, the whole
  `muybridge-loose-nudge` + `muybridge-row-layout` suites depend on it.
- **A SPREAD IS TIDIED ONCE — NEVER ON EVERY LOAD (t_59585f52).** The trigger is
  `isSpreadBoard` (`max(8000, 3 × wrapBudgetFor(width))`), guarded by `tidyRanRef`, gated on
  `restoreDone` (measure the RESTORED board, never the empty mount), ONE `takeSnapshot()` before
  it (one undo step). A board the user arranged by hand inside the bounds is never touched. Do
  not move the trigger before `restoreDone`, and do not add a second snapshot.
- **THE CANVAS OPENS FRAMED — the empty-on-arrival bug (t_a86c69b4).** A saved viewport of
  `translate(0,0) scale(1)` (the mount default, written to the store before the user ever moved the
  camera) framed 0 of 71 cards, so the board looked empty until Fit View was pressed. Three pure
  helpers in `muybridge-viewport.ts` (`framedOnOpen(viewport, bounds, pane)` → `'keep'|'fit'`,
  `viewportShowsCards(...)` — does the viewport overlap ANY card's box, `viewportIntersects(...)`;
  ties at the exact border count as a hit): `null` viewport → fit, a viewport overlapping zero cards
  → fit, an overlapping user viewport → KEEP (never fight a pan/zoom). The canvas keys the camera on
  `viewportTick` (bumped in `onMoveEnd`; the viewport itself lives in a ref so a pan does not
  re-render), and the ONE `fitAllCards()` door (bounds of EVERY node via `boundsOfCards`, not React
  Flow's rendered subset) is what the toolbar Fit View, the tidy, and the open all call. Never add a
  second fit path, and never fit AFTER the user has moved the camera (`userMovedRef`).
- **C9 By moment: never print a script line id or use `style=`.** Rows show `momentLineWords` text by id; look lives in
  review.css. `moment-view-render.test.tsx` fails on `ln-` ids or any `style=` in the HTML.
- **COVERAGE C6b: MISSING-DATA WORDS NEVER GO INTO THE MODEL PROMPT (t_d58f0b38).** `coveragePromptFor()`
  returns `{promptText, missingText}` — `promptText` = "Staging: <text>" ONLY when real placement exists;
  when missing, `promptText = ''` (nothing appended to model) and `missingText` carries the words for the UI.
  The generator (`use-vpb-generation.ts`) gates staging on `!overridePrompt` — override present → NO staging.
  Trap: never build `"Coverage: <missingText>"` as the prompt — the model would draw "no floor plan yet".
- **t_06153ebc: the sent references lead with the background crop.** `use-vpb-generation.generateShotImage` calls
  `shotSentRefs(shotId)` (lib/coverage/shot-references) and puts its `refs` FIRST in `combinedRefs`, so the
  request carries `[background crop, then each in-frame character's Bible picture, …]`; `promptLead` ("References
  sent: Image 1 is the background …, the room behind them. Image 2 is Conductor.") is prepended ONLY when every
  planned picture resolved. A stale crop is sent WITHOUT it and toasted loudly. The card line is
  `ShotBlockingWords`'s "Sent: …" (same call). The request stays `capability: 'text-to-image'` (nano-banana /
  google-nano-banana-21 forward `allReferenceImages` in order); NOT `character-composite` (its path hardcodes
  "IMAGE 1 = character / IMAGE 2 = location"). MediaKeys only — resolved via the media vault, never a blob: URL.
- **A CANVAS TOOLBAR ICON IS ICONLY, NEVER A UNICODE GLYPH (t_d73b0009).** The send-to-timeline
  button was a `▶` (`\u25B6`) — the owner read it as PLAY. Use `iconly('key')` (or
  `IconlyHoverIcon`); the key is TYPE-CHECKED against `iconly-picks-data.ts`, and an unknown key
  only console-errors + falls back at runtime (it crashed the editor once, v1.73), so pick a key
  that EXISTS. Size it with a rule that carries `!important` (the iconly `<img>` has inline
  width/height) — `.st-canvas-send-icon` in `st-design.css`. Proof:
  `src/__tests__/canvas-send-to-timeline-icon.test.tsx` (render static markup; assert an Iconly
  `<img>` and NO ▶).
- **TOOLBAR ICONS ARE ICONLY — NEVER A UNICODE GLYPH (t_d986f070).** The corner toolbar's + − ⊡ ⊠ ▶
  were unicode and the ▶ read as PLAY (owner, 2026-10-26). Every button now paints `iconly(key)`;
  the keys are `zoomIn` / `zoomOut` / `fullScreen` / `arrange` / `angle` / `menuAddTimeline` —
  ANY key you use MUST exist in `src/components/icons/iconly-picks-data.ts` (an unknown key was a
  v1.73 crash; `iconly()` errors loudly + falls back). The iconly `<img>` carries inline
  `width`/`height`, so the size rule (`.st-canvas-ctrl__icon` in `src/styles/st-design.css`) needs
  `!important` — the same trap as `.mb-zone__icon` in `muybridge-card-zones.css`. **NO unicode
  glyph is allowed in the toolbar at all** (t_4b69e2f7 removed the last two, the ▲/▼ direction
  arrows — the direction button now paints Iconly `angle` rotated by CSS, above/below on `data-dir`).
- **THE TOOLBAR HAS NO CUT BUTTON — THE CUT IS A CLICK ON THE CABLE (t_4b69e2f7).** t_d986f070
  added a scissors button + `edgesTouching(selection, edges)` + `cutSelectedCables()` sending a
  `cut-selected` command; the owner struck it ("We don't need a button that says cut the cables…
  once I connect a cable and I HOVER over it — blue or gold — the cable becomes RED and the hover
  icon is the SCISSORS"). All three are DELETED, not merely unwired: there is no `cut-selected`
  in the `muybridge:menu` bus, no `edgesTouching`/`canCut` export, no `cutSelectedCables`. A cut
  still runs the ONE `handleEdgesChange` a plain cable click runs. Do NOT add a selection-wide cut
  back; if a future feature needs "which cables touch this selection", build it fresh beside that
  feature rather than reviving these names. Guard: `src/__tests__/muybridge/cable-hover-cut.test.tsx`.
- **REACT FLOW 12.10 HAS NO `onConnectDrag` — AND `onConnect` RUNS BEFORE `onConnectEnd` (t_db1fc890).**
  To colour the cable live you must attach your OWN `mousemove`/`touchmove` on `window` in
  `onConnectStart` and remove it in `onConnectEnd` (there is no per-drag-move prop in this build;
  guessing `onConnectDrag` gives a silently dead prop — `tsc` errors, but only if you TYPE the handler).
  **AND THE ORDER BITES (t_a3557818): `onConnect(connection)` fires FIRST, `onConnectEnd` SECOND**
  (fixed in xyflow's `XYHandle.onPointerUp`). A drop-side decision made in `onConnect` therefore CANNOT
  read anything `onConnectEnd` writes — the old `lastDropRef` was always the PREVIOUS drag's value (or
  null), so the gold cable painted gold and connected NOTHING. NEVER record the drop in `onConnectEnd`
  for `onConnect` to read: track the pointer during the drag (`lastPointerRef`, written in
  `onConnectStart` + the move listener) and derive the drop from THAT point in `onConnect`
  (`dropFromPointer`). The pointer must ALSO survive `onConnectEnd` for the synchronous `onConnect`
  dispatch — clear it on a `setTimeout(…, 0)`, not inline. `finalConnectionState.to` (what
  `onConnectEnd` DOES get) is the pointer in FLOW px and `toNode.internals.positionAbsolute` is the
  card it landed on — usable for an `onConnectEnd`-side fallback, but only when `onConnect` never
  fires at all; never the primary path.
- **A CARD IS 480 WIDE — `NODE_WIDTH` IS 280 AND MUST NEVER SIZE OR SPACE A CARD (t_8f911c2c).**
  Live v1.98 dump, 55 cards: every mode had shot-8 … shot-14 OVERLAPPING by exactly 60 px (6–8
  overlapping pairs per mode). Cause: a shot with no saved position was seeded at
  `i * (NODE_WIDTH + NODE_GAP_X)` = `i * 420` — 280 + 140 — while the real cards are 480 wide, so
  each ~480 card overlapped its neighbour by `480 − 420 = 60`. The measured-size rule covers the
  Arrange engine too: `handleAutoLayout` hands EVERY node (with its `measured.width/height`) to
  `planArrangedCards`, and the seed step is `CARD_WIDTH + ARRANGE_GAP.x` = 600 via `seedShotX()`,
  never `NODE_WIDTH + NODE_GAP_X`. A card's width/gap comes from `muybridge-row-layout.ts`
  (`CARD_WIDTH`, `ARRANGE_GAP`) — never a private copy in the graph, or the copies drift apart
  again (there were FOUR: `BASE_GAP_X/Y`, `COL_W/GAP_Y`, `NODE_GAP_X`). Symptoms to look for: any
  `x = i * (<number smaller than 480 + gap>)`, any per-mode gap literal in `MuybridgeNodeGraph.tsx`.
  Proof: `muybridge-arrange-v198-proof.test.ts` — the real dump, 6–8 pairs → 0 in every mode.
- **SEEDING FIXES NEW CARDS ONLY — A CARD WITH A SAVED POSITION KEEPS ITS OVERLAP UNTIL IT IS
  NUDGED (t_98960e5f).** After t_8f911c2c shipped, the live board STILL had shot-8 × 9 … 13 × 14
  overlapping by 60 px in every mode: those cards have SAVED positions, so `seedShotX` never ran
  for them, and being loose pictures they were skipped by owner rule #4 — the fix only ever
  touched a card with no position at all. A test that only seeds fresh cards CANNOT see this;
  the fixture must carry the REAL saved x/y. So: whenever a rule is fixed for new cards, add the
  SAVED-position case too. `nudgeApartLoose` is that second half — a loose card is never re-homed
  (y never changes) and only slides RIGHT by the minimum that clears `gapX`. Proof:
  `muybridge-loose-nudge.test.ts` — the real `savedPos` row, 0 overlaps per mode, and a source
  contract that fails if the `handleAutoLayout` call site is ever dropped (a pure helper with no
  caller is not a fix).
- **A BLANKET `.muybridge-rf-handle { opacity:0 }` ALSO HIDES THE GOLD STORY DOTS (t_df616d6f).**
  The whole-card-cables rule (t_f326192d) hid EVERY `.muybridge-rf-handle` — including the gold
  `sequence-in` / `sequence-out` dots (ImportNode, CardNode) and the ModifierNode `transition`
  pair — so the owner lost the gold direction dots ("The GOLD direction cable is gone", 2026-10-26).
  EVERY hide rule must EXEMPT them: `:not([data-handleid="sequence-in"]):not([data-handleid="sequence-out"])`.
  Key on the HANDLE **ID**, never the `--input`/`--output` CLASSES: those classes are shared by the
  TOP/BOTTOM per-role dots (`--audio` on import/sound/scene-audio, `--top`/`--bottom` frame/prompt),
  and a class exemption resurrects them all. The gold dots come back with the v1.97 look (gold
  radial-gradient pearl) and STILL `pointer-events: none !important` at rest so a plain mouse-down
  moves the card — they arm (`auto`) only under `html.mb-connecting` or `:hover`. The ModifierNode
  `--transition` dot is opacity-restored only (keeps its own compact amber). Proof:
  `src/__tests__/muybridge-gold-dots-css.test.ts`.
- **THE BLUE `out` PIP IS RETIRED — never re-show it (t_df616d6f).** The little blue bottom dot
  (`hub--out` on CardNode/ImportNode, the shot card's `seg-port-hub--out`) is `background: transparent;
  opacity: 0` at rest AND on hover/in-flight on every card type; only the element, its id, its cable
  cursor and `pointer-events: auto` stay (cables still START there; React Flow error 008 if it goes).
- **FINGER = BUTTONS ONLY — never a `cursor: pointer` on a whole card (t_1750490c).** A full-size
  picture box or an `onClick` wrapper with `cursor: pointer` (the bug: `.mv2-poster`, the picture
  card's whole picture) told the user the whole card was a button, so the MOVE open hand never showed
  and shot cards that came from the Storyboard read as one big link. The pointer rules are ONE shared
  block at the end of `muybridge-nodes.css` keyed on `.react-flow__node`: body = `grab`,
  `.react-flow__node.dragging` = `grabbing !important`, a REAL `<button>`/`[role=button|menuitem|option|tab]`
  = `pointer`, `.mb-zone--cable`/`hub--out`/`.react-flow__handle` = `url('/icons/cursors/cable.png') 16 16,
  crosshair`. Add a new card to that
  block's grab list; NEVER give a card body/picture/frame its own `cursor`. An empty import card's
  "click to browse" control (`.muybridge-import-card__drop`) is the ONE full-box-ish exception that keeps
  the finger — it is a genuine control, and it is small. Proof: `src/__tests__/muybridge-card-cursors.test.ts`.
- **A CUSTOM CURSOR `url()` MUST BE ≤32px PER AXIS, or the browser silently ignores it (t_9375a8e2).**
  Firefox/Chrome/Safari all drop `cursor: url(...)` bitmaps bigger than 32×32 (Safari's cap is 128 but
  do not rely on it) and quietly fall back to the next cursor in the list — you get NO error, just the
  wrong mouse. The owner's Iconly source PNGs are 512px (`public/icons/iconly/*.png`); the cursor files are
  the downscaled copies `public/icons/cursors/cable.png` (Iconly "link") and `cut-cable.png` ("unlink"),
  both 32×32. Never point a `cursor: url()` at `public/icons/iconly/`. Give the hotspot as the bitmap
  centre (`16 16`) and always keep a real fallback after the comma (`crosshair` for cable, `not-allowed`
  for cut) so the meaning survives even if the art fails to load.
- **THE PICTURE ZONES MUST NEVER COVER THE CARD FRAME (t_b69416f6) — Take/engine/model live there.**
  `<CardZones>` is `position:absolute; inset:0`, so it paints in the nearest POSITIONED ancestor:
  render it as a child of the card's PICTURE box (which must itself be `position: relative` — see
  `.segment-front__media`, `.mv2-poster`, `.muybridge-import-card__body`, `.muybridge-sound-node__wave-wrap`)
  and NEVER of the card root, or a zone swallows the header (Take ▾ / engine / model / picture tools)
  and the foot (prompt / Make-it row / progress). `src/__tests__/muybridge-card-zones.test.ts` pins
  this per card. Any button that DOES sit inside the picture keeps `nodrag` and rides ABOVE the zones
  (`z-index: 10` vs the zones' `z 3`): the poster's take chips and the shot card's native
  `<audio controls>`. Also: a zone `<div>` is NEVER a child of a `<button>` (invalid HTML) — the
  sound card's play button keeps its zones as SIBLINGS in the `__wave-wrap`.
- **A PICTURE-ZONE CABLE STRIP IS THE SAME NEUTRAL HUB SOURCE AS THE `out` PIP (t_b69416f6).**
  A strip `<Handle id="cable-left|cable-right">` starts the SAME drag the small `out` pip starts, so
  `muybridge-connect.ts` exports `isCableStripHandle` / `isHubSourceHandle` and the canvas reads a
  strip drag through THAT — never by comparing `sourceHandle === 'out'`. Comparing the literal would
  write the raw `cable-*` id onto the wire and every downstream reader (the wiring pass, job
  derivation, `deriveSequenceOrder`) would miss the cable.
- **THE FULL-CARD `in` HUB MUST NEVER CATCH A PLAIN MOUSE-DOWN (t_3eb9a950) — cards stop moving.**
  The drop-target hub (`id="in"`) is 100% of the card (`.muybridge-rf-handle-hub--in` in
  muybridge-nodes.css, `.seg-port-hub--in` in segment-card.css) so a cable dropped ANYWHERE connects.
  But React Flow paints `.connectionindicator { pointer-events: all }` on a connectable TARGET handle
  EXACTLY when NO cable is being dragged (`connectionindicator: isConnectable && !connectionInProcess`),
  so the hub swallowed every mouse-down and the node could never be DRAGGED (owner: "the whole card now
  drags cable out"). RF v12 puts NO `connecting` class on the pane (only draggable/dragging/selection),
  so the fix is a manual gesture class: `MuybridgeNodeGraph` toggles `html.mb-connecting` via
  `onConnectStart`/`onConnectEnd`, and the CSS pair is `html:not(.mb-connecting) …--in { pointer-events:
  none !important }` / `html.mb-connecting …--in { pointer-events: auto !important }`. `!important` is
  REQUIRED (`.connectionindicator` (0,2,0) beats the hub's own rules). The `--out` pip is untouched — it
  starts the cable on RF's own `.connectionindicator`. Proof: `src/__tests__/muybridge-card-move.test.ts`.
- **A RULE THAT NAMES A PORT MUST HAVE A CARD THAT MOUNTS IT (t_50fc8b6f, the same class as t_ae17bfe7).**
  `resolveConnectionMeaning` writes the green cable to target handle `audio-in`; before this card NO
  shot card rendered it (only `MuybridgeSceneAudioNode` did), so React Flow dropped the wire — error
  008, "couldn't create edge for target handle id 'audio-in'". The fix is BOTH halves together: the
  rule learns `'soundNode'` → `'sound'` AND `SegmentCard` mounts `<Handle type="target"
  position={Position.Left} id="audio-in" className="seg-port seg-port--audio" />` on BOTH shot kinds.
  When you add a cable meaning, grep for every card that would receive it and mount the port there
  first — never write a wire and hope. (A rule whose `targetHandle` no card renders is a promise the
  canvas breaks, silently, with a console error.) Proof: `src/__tests__/muybridge-sound-cable.test.tsx`.
- **The green cable and the timeline link are ONE meaning — never a second field (t_50fc8b6f).**
  A green `audio-out`→`audio-in` cable is not just a wire: it runs `linkShotToSound`
  (`@/lib/segments`), the SAME door the clip menu's Link uses, so `Segment.source.clipId` /
  `soundUnlinked` (and the derived `audio-to-video` job) are the ONLY truth. Cutting the cable runs
  the SAME `unlinkShots` + `keepModelPick`, or the shot would stay a2v with no cable to show it —
  exactly the "two truths" this card forbids. A green cable from a card with no `sourceClipId` (a Bin
  drag) is REFUSED out loud (reason on `edge.data.soundLinkRefused`), never a silent no-op.
- **A built function with ZERO callers is not a feature (t_ef5e877f, 2026-10-26).** `planSendToTimeline`
  shipped with 24 green tests and no door: no button, no menu row, no AD tool called it, so "Send to
  timeline" did nothing anywhere for a whole cycle. When you build a user action, wire its door in the
  same change and assert the WIRE in a test (the test file reads the components and fails if a door loses
  its handler) — a unit-tested pure function proves nothing about whether anything calls it.
- **Both canvas doors go through the handle door — never a local copy of the send.** The card menu and the
  toolbar button both call `getShotTimelineSender()`; a second inline implementation would drift from the
  AD's tool (same rule as the green/red cable doors).
  drag) is REFUSED out loud, never a silent no-op.
- **A REFUSED cable is NOT DRAWN — the user's drag and the AD's door must give the SAME answer
  (t_a9c3ffe4).** `onConnect` used to write the green edge anyway on a refusal, carrying a
  refusal marker in `edge.data` — a green cable with no link behind it, while the AD's
  `connectNodes` refused and drew NOTHING. One action, two doors, two answers; a green cable that
  means nothing is a lying light. The refusal arm now `return`s BEFORE the `takeSnapshot()`/`setEdges`
  block (no edge, no undo step), and the reason lives ONLY in the warning toast. The old
  `refusedSoundLinkEdgeData` carrier is DELETED — never re-add an edge-data channel for a refusal;
  the accepted path (`soundLinkEdgeData` on `edge.data` + the success toast) is unchanged. Proof:
  `src/__tests__/muybridge-sound-cable.test.tsx` (source-contract over the real `onConnect` block;
  a refused connect that draws an edge fails it, and the AD door's answer is asserted separately).
- **A PLAIN CLICK CUTS — and the hover is the ONLY warning the user gets (t_942a0de1).** The click door
  (`onEdgeClick`) carries NO `shiftKey || altKey` test; it hands the clicked edge's id to the SAME
  `handleEdgesChange` every other removal uses. Two traps fell out of moving the cursor from a held key
  to a hover:
  (a) **the hover arm must be `html:not(.mb-connecting)`-scoped** — a bare `:hover` on the edge also
  fires while a cable is being DRAGGED out of a port or a card is being MOVED, where the cable under the
  mouse is what you are drawing past, not a cut target;
  (b) **it must list `.react-flow__edge-interaction` as well as `.react-flow__edge-path`** — the 18px
  TRANSPARENT hit path is what actually receives the mouse, so arming only the visible hairline leaves
  the fat clickable cable with no red and no cursor;
  (c) **`!important` is required** — the base `.react-flow__edge { cursor: default !important }` and the
  per-tier wire cursors carry it too, so a same-specificity hover rule loses silently (wrong mouse, no
  error). The `--alt-held` canvas class + its Alt tracker are DELETED — don't re-add a key tier.
- **A frame choice is a RIGHT-CLICK on a VIDEO cable; the always-visible label is NOT a button
  (t_942a0de1).** Double-click opens NOTHING and a still/picture cable opens NOTHING — `onEdgeContextMenu`
  bails (`if (!isVideo) return`) before it touches the menu. The box is titled **"Which frame"** and keeps
  today's four rows (First / Mid / Last / Custom → the grab-scrubber overlay); the old still-image
  "…→ Image" branch and "What flows through this wire" title are GONE. The current choice also shows as
  plain small text at the cable's middle (`.mb-edge-frame-label`, drawn by `SmoothBezierEdge` from the
  `data.videoSource` hint `dressEdge` carries) and it MUST stay `pointer-events: none` — it sits on the
  cable, and the interaction path under it is what makes a plain click cut. Two more traps:
  (a) **`event.preventDefault()` is not enough on the right-click** — React Flow's pane menu fires on the
  CAPTURE phase first, so the "Which frame" box must also `setContextMenu(null)` or the canvas "Add node"
  menu stays open underneath; (b) **never gate the video hint on `edge.data.videoUrl` being present** — a
  shot that has not been rendered yet has no `videoUrl` but IS the video source, and its label would never
  appear. Proof: `src/__tests__/muybridge-cable-cut-on-click.test.ts`.
- **Cutting a cable is the click's path — ONE removal, never a copy (t_3cfafcfc).** The AD's
  `disconnectNodes` door must run the SAME `handleEdgesChange` the user's gesture runs (the canvas hands it
  over through `handleEdgesChangeRef`, because the registration effect runs once on mount and a direct
  reference would pin the first render's closure with stale `edges`). A private `setEdges(filter)` in the door
  would cut a GOLD cable WITHOUT asking "Take shot B off the timeline?" and WITHOUT un-linking a sound shot —
  one action, two answers. And `ok:true` resolves only AFTER the cable is verified gone: a Cancel is
  `{ok:false,'Nothing cut — you said no.'}`, never a green success over a cable that is still drawn.
  **A "No" must be REPORTED, never polled for (t_78a09fed).** The verify-wait budget (`CUT_WAIT_MS`,
  120 s) is sized for a HUMAN answering the gold box — but a No leaves the cable drawn BY DESIGN, so
  polling "is it gone?" waits the WHOLE 120 s and reports "you said no" only at the end (the AD looks
  frozen). The removal must REPORT the answer: the wrapper's `removeEdges` returns a promise the shared
  path resolves on the click (`'refused'` on No → immediate `ok:false`; `'cut'` on Yes → the verify-wait
  still runs). Never solve this by shortening the budget — that would time out a Yes still being read.
- **A card's `<Handle>`s must exist FROM MOUNT — never gated on the media state (t_ae17bfe7).**
  `MuybridgeImportNode` renders every port unconditionally; the canvas auto-wire effect
  (`MuybridgeNodeGraph.tsx` ~:1124) creates the picture card AND its `image-out → pictures` edge in
  ONE pass, from a shot's picture key with `imageUrl: null`. When the handle block sat inside
  `{showMedia && (…)}` (imageUrl && !imgError) the edge pointed at a port that didn't exist yet →
  React Flow error 008 "couldn't create edge for source handle id 'image-out'" + the red "2 Issues"
  badge, and a FAILED thumb (`handleImgError` → imageUrl null) left the card portless forever. Rule:
  ports mount with the node, the body carries the loading/failed/empty state. Proof:
  `src/__tests__/muybridge-import-node-handles.test.tsx` (real jsdom render — RED on the old gate).
- **A keyboard remove batch takes ONE snapshot — never one per card, never none (t_6269b885).** React Flow's
  `deleteKeyCode` emits a single `remove` change batch into `onNodesChange`; that path had NO `takeSnapshot()`,
  so Delete/Backspace on a card (or several) left no Ctrl+Z. The fix takes exactly ONE snapshot before applying
  the batch, guarded on `removedNodeIds(filtered).length > 0` so a pure drag/select batch never burns an undo
  step. The **menu** path (`deleteNode`) snapshots in its own handler and calls `setNodes`/`setEdges` DIRECTLY —
  it does NOT flow through `onNodesChange`, so there is no double-snapshot. If you ever route the menu delete
  through `onNodesChange`, move its snapshot out or the gesture will cost two undo steps. Proof:
  `src/__tests__/muybridge-keyboard-delete-undo.test.tsx` (2 cards in one batch = exactly 1 undo step).
- **The card front face may only ever `src` a RESOLVED url — never a saved media KEY (t_d5cdba41).** A wired
  picture arrives on the wiring as a `MediaKey` (`wired.wiredStart` = `shot-img:…` / `bible-img:…`). Feeding that
  key to `<img src>` drew a **broken icon** (owner, live 2026-10-26). The canvas's media pass resolves the FIRST
  picture for display into `data.wiredStartUrl` (alongside the already-awaited `segmentMediaUrl` for video/poster);
  the front face paints `d.posterUrl || d.wiredStartUrl`. `wiredStart` STAYS a key (the wiring/AD read it as one —
  do not rename it). `wiredStartUrl` is DISPLAY-ONLY: it lives on node data only, is in the diff guard + spread,
  and is NEVER written to `segment-wired-store` (no `blob:` as a durable value). A wired picture with no resolvable
  bytes shows `.segment-front__missing` ("Picture missing", `role=status`) instead of a broken glyph; `onError`
  flags `.segment-front__media[data-media-missing]` when bytes vanish after paint. Proof:
  `src/__tests__/shot-card-picture-url.test.tsx` (real jsdom render + source contracts).
- **Never file a grabbed frame without JUDGING it (t_18f6aaa4).** A last-frame grab is the easiest place to ship a
  silent failure: seek `duration − 1/30` (the exact `duration` is past the last decodable frame), wait for
  `loadedmetadata` before reading `videoWidth` (0 before that → 1×1 canvas), and let `runFrameExport` call
  `inspectFrame` + `frameRefusal` BEFORE the Bin write / card. A `< MIN_FRAME_SIDE` (16) or `uniform` (one colour)
  grab THROWS `FrameExportRefused` — no Bin entry, no card, and the AD repeats the sentence instead of saying
  "saved". Success MUST carry the real `width`/`height` so the reply can name the size ("1920x1080").
- **A KEYFRAME shot's pictures are an INPUT list, and its times live ONCE (t_e40a799e).** `PicturesRow` (Inputs tab)
  draws the numbered list from `seg.keyframes` — the SAME `{key, at}` the canvas wiring pass derives from the wires
  (`keyframesFromWires`) and the AD reads (`buildTimelineSnapshot`'s `segments[].keyframes`). Never give it its own
  copy: a time edit goes through the pure `setKeyframe` helper (identity by MEDIA KEY, never list position). A time
  outside the shot is REFUSED in the panel (a `.dv-warn`, never a silent clamp — `setKeyframe` would clamp, so the
  panel must check first). ADD goes through the canvas's own wire door `setShotPicture(seg.id, 'keyframe', key)`
  (AD-5: a picture written straight onto the segment is wiped by the wiring pass). REMOVE cannot be a panel field
  clear (the pass puts the wire back) — it says to cut the wire on the canvas. The cap is the MODEL's own number
  (`maxKeyframesOf` reads `limitsNote`, e.g. FLUX 3's "up to 10 keyframes"), capped by `MAX_KEYFRAMES` — never 5.
  Proof: `keyframes-inputs.test.ts`, `keyframes-inputs-render.test.tsx`.
- **A LATER card wins when two branches edit the same rows — and it takes its proof test with it (t_a7161a90).**
  Integrating four branches by cherry-pick put t_fee640cf (four tabs) and t_91af2849 (drop card dupes) in the same
  rows. t_91af2849 is the later card, so its rule wins: the panel repeats NO prompt / model / length / aspect /
  resolution (the card is the one door), while t_fee640cf's structure (four tabs, no folds, Tools list) survives.
  Two traps fell out: (a) t_fee640cf's own proof tests still asserted the shape rows were in `Inputs` — a
  superseded test is a LIAR after the merge and must be rewritten to the newer rule, not deleted; (b) moving a row
  into a tab must carry its `note=` (Beat sync lost its note and re-broke t_550fd851). When resolving, take BOTH
  intents: the later card's RULE + the earlier card's STRUCTURE.
- **The storyboard row and the arranged cards must live in DIFFERENT y-BANDS (t_36753f91).** Every block
  used to get its own y origin starting at 0 (`feederTop = 0`), so the feeder pictures landed in the
  storyboard shot row's band — same y, interleaved, partly covering shot-N (owner, live). A block's y
  origin is now `arrangedBandTop` = below the whole storyboard band, and the storyboard band's live y is
  handed in as `opts.storyboardY`/`storyboardH`. Never emit an arranged card at a y that can intersect a
  storyboard card, and never move a picture that feeds nothing (owner rule #4) — `handleAutoLayout` skips
  any picture whose id is in no block, so loose cards stay where the user put them.
- **FAN's arc must be VISIBLE — `(1−cos step)` reads as a flat row (t_36753f91).** On a 40px gap the raw
  cosine lift is ~1.5px; the owner saw a flat row. Use `FAN_LEVEL_RISE` (28px per level, capped at
  `gapY/2`): the middle feeder is highest, each level out swings out AND DOWN, mirrored. Keep it a
  function of the LEVEL alone (never a card's own size) so mirrored pairs share a height.
- **One Pictures input, but the OLD handle ids must keep loading (t_870cf5ae).** Don't delete
  `first`/`last`/`more` from the reader: saved projects still carry wires on them, and
  `resolvePictureWires` maps all four ids into ONE ordered list (live `pictures` first, then
  legacy in their saved order), deduped by picture KEY — never by array position. A blob URL is
  never a picture identity.
- **The hub is a TRANSLATOR, never a new port (t_f326192d).** A cable dropped anywhere on a card arrives as
  a NEUTRAL hub edge (`out`→`in`) and is IMMEDIATELY translated onto the REAL handles the readers know
  (`pictures` / `prompt` / `sequence-out`→`sequence-in` / `audio-in`) before it enters `edges` state. Never let a
  hub id reach the wiring pass, `orderedPictureEdges`, `deriveSequenceOrder` or `keyframesFromWires` — they key on
  the real handles. The per-role dots stay MOUNTED (old projects' wires live on them) and are hidden with CSS
  only; never delete them. The MEANING is read from the two NODE KINDS by the ONE rule
  (`resolveConnectionMeaning`) — the user's drag AND the AD's `connectNodes` both call it, never a copy.
- **A FEEDER is defined by node TYPE + TARGET HANDLE, never by the edge id (t_65b3e1a8).** Wires the USER
  draws by hand get generic ids (`edge-1792821300900-6c1h`) with `sourceHandle: null`; only programmatic
  wires got `edge-picwire-…`. Keying on the id (or `sourceHandle`) made every hand-drawn feeder picture count
  as "loose" and left it parked in the storyboard shot-N row while its segment sat 860px below with no arc
  (owner's live Margaux dump). Rule: source node is a picture/import node AND target handle is an
  `isPictureHandle` id ⇒ feeder, regardless of edge id. One reader (`isPictureFeeder` / `feederEdges` /
  `fedSegmentIds` in `muybridge-wiring.ts`) serves Fan/Row/Stack AND the `feedsSomething` storyboard pass.
  Proof: `src/__tests__/muybridge-fan-handdrawn-wires.test.ts` runs the real live dump fixture.
- **A shot's FEEDER pictures sit ABOVE it — never below, never a flat row (t_b84138da).** The block's
  top row is the feeders (the head `feedsFromPicture` picture + every id in the shot's `stills`); the
  shot(s) are the row BELOW. Owner: "top and bottom means belonging … Fan clearly shows the top feeding
  the bottom." `planRowLayout` places the feeders with `feederRowOf`, the shots with `shotRowOf`, and the
  block is centred on the WIDER of the two rows. An earlier revision (t_8488631a) put the shot's stills in
  a straight column UNDER it — that is superseded; don't restore it.
- **A block reserves its OWN MEASURED footprint, never `2·cardW` (t_b84138da).** A fan of 3+ cards (or a
  tall 3:4 still) spreads FURTHER than `2·cardW`, so `2·cardW` blocks drew over each other (owner, live:
  two shot cards 267px apart, 357px wide). Compute `half` from the real card widths (`halfWidthOf`), and
  set the shot row's top to clear the TALLEST feeder + gapY — a tall still is more than `cardH` and would
  otherwise be drawn over.
- **The handle MIGRATION runs BEFORE the cardinality pass (t_b84138da).** `first`/`last` are in
  `SINGLE_CONSUMER_INPUTS`, so migrating a legacy project's picture wires AFTER the dedupe would prune them
  to one and LOSE the feeders. `sanitizeRestoredEdges` (and the graph's inline sanitizer) call
  `migratePictureHandles` first; after migration every picture wire shares `pictures` (multi-consumer) and
  all survive. A migrated edge keeps its role in `data.frame`, which `buildAutosaveWiring` must persist or
  the label is lost on the next load.
- **A `kind:'picture'` RowCard is the ONLY way `planRowLayout` learns a card's size (t_b84138da).**
  `widthOf`/`heightOf` look the id up in `cardById`, so a card referenced ONLY by id (a `stills`
  feeder) has no entry and falls back to `cardW`/`cardH` — the tall-still draw-over returns. The
  graph therefore pushes a size-only RowCard for every still id; the block's feeder row places it
  (it is in `placedPics`), so it is never ALSO placed standalone.
- **Fan reads each card's REAL measured size — don't place from a fixed card size (t_870cf5ae).**
  A `RowCard` carries `w`/`h`; the arc pitch is measured off the widest card so a tall 3:4 still
  and a wide 16:9 video can't pile. Keep `FAN_MIN_GAP` (>=40px) between boxes and assert zero
  overlapping pairs across the WHOLE canvas, not just neighbours.
- **Blue (top/bottom) dots are a big invisible hit box + a drawn pip (t_48c1f2d2; specificity
  fixed t_27cd398e).** The `24px` transparent grab box element catches the drag; `::after` draws the
  VISIBLE dot — **18px** (Pictures input + prompt) — centred with
  `translate(-50%,-50%)` so the centre stays exactly on the card edge, scaling to **1.5x** + halo on
  hover / while `.connecting` (120ms ease). Never draw a 24px solid dot (it swallows the card edge)
  and never shrink the hit box back to the visible size. **The colour lives on `::after`, never the
  element** — the element is transparent, so the `--kind` recolour rules must target `.seg-port::after`
  or the port vanishes. The `seg-port--pic` suffix is an inert extra class (kept for wiring; base
  `.seg-port` rules cover it).
  ⚠️ **Selector specificity is load-bearing here.** `.segment-card .seg-port` ties at (0,2,0) with
  the older `.segment-card .react-flow__handle { width:10px }` (segment-card.css:154) AND with
  `.muybridge-rf-canvas .react-flow__handle` (muybridge-card-family.css:167) — a tie is won by source
  order, so the 10px box silently won. The grab box must stay `.segment-card .react-flow__handle.seg-port`
  (0,3,0). (The old `chain` gold (0,3,1) specificity trap went with the chain — t_2f9dcdbe.)
- **GOLD = the timeline, and there is ONE order door for BOTH doors (t_40cabfd0).** The gold
  `edge-seq-*` cables are DERIVED from the timeline order (`orderedShots`), never stored. The canvas
  DRAWS them (`MuybridgeNodeGraph`'s gold effect), the timeline REORDERS through them, and the AD
  does the same — all three end at `applyTimelineRequest` in `muybridge-wiring.ts`. The panel owns
  `orderedShots` and registers it via `registerTimelineOrderSetter` (`ltx/muybridge-handle`); the AD's
  `setTimelineOrder` tool calls `getTimelineOrderSetter()`. **NEVER write a second reorder** (a local
  `setOrderedShots(prev => splice)` that a door calls directly is the bug this card fixed) — if a
  change needs a new shape, add it to `TimelineOrderRequest`.
- **Only shots ON the timeline draw gold — storyboard import draws NONE (t_40cabfd0).** The gold
  effect chains only the shots in `onTimelineShotIndexes(...)` (a segment with a `clipId` whose
  `firstKey` matches the shot's `shotRows[].media.imageRef`). An imported ingredient / an unmade shot
  has no clip, so it gets no cable. Do NOT chain every `orderedShots` entry — that made import paint
  auto-made gold across the board (the bug). Identity is the shot's picture key, never array position.
- **Deleting a gold cable ASKS FIRST, in StoryTown's own box (t_40cabfd0, box swapped t_4f65471a).**
  `handleEdgesChange` asks `Take shot B off the timeline?` through `confirmOffTimeline`, which routes to
  the `onConfirm` prop (the panel supplies `askConfirm` — `@/components/ui/confirm-host`) and falls back to
  `askConfirm` itself. It calls the door with `{mode:'takeOff'}` ONLY on an explicit yes; a refusal toasts
  the reason. **NEVER `window.confirm`** — the grey browser box FREEZES the whole page (it froze the AD +
  test browser live), and the old `: true` fallback is gone (no way to ask must never mean "take it off").
  The ask is awaited, so nothing reaches the timeline door before the answer. Three doors hit this path
  (the user's delete gesture, a plain click on a gold cable, the AD) — all get the box, never an auto-yes.
- **Don't move the sequence handles back to TOP/BOTTOM (t_e0461fa0 → reverted by t_b6b33bef).** With
  both gold dots on the same edge the wires bezier-loop over the pictures; with a
  Left/Right pair they are one clean horizontal line. Only `sequence-in`/`sequence-out` sit on
  the SIDES — everything else stays top/bottom.
- **`muybridge-nodes.css` `--input` / `--output` nudge the dot OFF its edge (`top/-9px`,
  `bottom/-9px`) — that only makes sense for a Top/Bottom handle.** The nudge is now the optional
  modifiers `--top` / `--bottom`: a TOP handle needs `muybridge-rf-handle--input
  muybridge-rf-handle--top`; a BOTTOM handle needs `muybridge-rf-handle--output
  muybridge-rf-handle--bottom`. A SIDE handle takes neither (React Flow centres it). Handles with
  their own class (`--reframe`, `muybridge-card-imageout`, `--audio`, `--frame`, `--prompt`) never
  had the nudge — leave them alone.
- **A help sentence is a HOVER OVERLAY on the setting's NAME — never a line in the panel (t_264f7b09,
  SUPERSEDES t_550fd851).** the owner: "ALL explanation lines baked into the panel go away and become a
  hover overlay (tooltip on the setting's name) … the panel shows only names + values." `Row` takes
  `note=` (a STRING) and `why=`; both become `data-tip` on `.dv-row__k` (which also gets `.dv-tip`), and
  the stylesheet draws it: `.dv-tip::after { content: attr(data-tip); position: absolute; … }` revealed on
  `:hover`/`:focus-visible`. A greyed INPUT row does the same on `.seg-asset__name` — the "X can't take a
  source video" sentence used to be a `title` on the WHOLE row, and that native bar floated up over the
  Frames row. **Never render a `.dv-note` under a row** — `.dv-note--in` and the `grid-column: 1 / -1`
  rule are RETIRED (do not bring them back; a `.dv-note` is now PANE STATUS only, e.g. the `wiredDirection`
  "Also sent (wired in): …" line). `.dv-tip` needs `overflow: visible` — `.dv-row__k` has `overflow: hidden`
  (its own ellipsis) and would clip the overlay. **When you MOVE a row into a tab, carry its `note=` with
  it** — a merge that rewrites a row as `<Row ...><div className="dv-note">…` silently re-breaks this (the
  t_fee640cf four-tabs integration did exactly that to Beat sync). Proof: `properties-help-notes.test.ts`
  (source+CSS shape), `properties-help-notes-geometry.test.tsx`, `properties-help-notes-end-to-end.test.tsx`
  (real render + AD `setShotSettings` by id, asserts each quoted sentence is a `data-tip` and NO `.dv-note`
  survives), `properties-header-and-air.test.ts`.
- **The Properties panel is FOUR TABS + the shared TOOLS list — nothing folds, nothing shows under every tab
  (t_fee640cf, superseding the t_411ec85b folds).** Header = the shot's NAME only (t_1545ba5e, superseding the
  t_264f7b09 `job · length · shot#` line): no "Properties" word, no job, no time, no × — the name is
  `wired.label ?? (draft?'D':wired.number)` and it is `flex: none`; tabs
  `Inputs / Direction / Advanced / Tools` (`PROPERTY_TABS`, `PropertyTabs` — assert `role=tab`/`aria-selected`).
  Each tab shows ONLY its own rows; the only thing under all of them is the footer, which is ONE thin FULL-WIDTH
  `Make it` button (t_1545ba5e — the old status line + Delete button + model sub-line are gone). Deleting a shot
  stays on the canvas/timeline: the editor Delete/Backspace key → `deleteSegmentsById`, and the card's right-click
  `TrackRulerMenu` "Delete shot" → `removeShot`. Proof: `properties-header-name-makebar.test.tsx`,
  `properties-panel-chrome-dump.test.tsx`.
  - `Inputs` — the four input rows. A FIRST & LAST FRAME shot keeps its two Frames slots; a KEYFRAMES shot
    instead draws `PicturesRow` (t_e40a799e): the numbered picture list with editable times. ABOVE them (owner GO
    2026-11-13): Model · Duration · Aspect ratio · Resolution = the card's own `ModelMenu` / `DurationPicker` /
    `AspectPicker` / `ResolutionPicker` (SegmentSettings.tsx). The old per-shot `Time & Format` group is gone.
  - `Direction` — prompt + camera/drive-it/prompt-tools + **`Synced sound`** (the Sound TAB was deleted;
    a SOUND clip keeps its `Plays under the picture` row here).
  - `Advanced` — everything the closed `Advanced` + `Delivery & timeline` folds held (Frame rate, Avoid, Seed,
    Style LoRA, Bitrate, Beat sync) as PLAIN ROWS. **NO Keyframes row** (t_e40a799e — keyframes are an INPUT now,
    see below; the old KF-3b read-out row was a second door onto `seg.keyframes` and is gone).
  - `Tools` — `CLIP_TOOLS.filter(t => t.on === 'video')`, one full-width row per tool with the NAME written next
    to the icon (people don't know the icons yet).
  The `Fold` component and its `advOpen`/`delOpen` state are GONE — don't reintroduce a fold here, and never add
  a fifth tab without changing `.seg-tabs`' `repeat(4, 1fr)`. Every existing setting must land in a tab — NEVER
  drop a control. What each control can do comes from the chosen model's `spec`
  (extras/inputs/resolutions/fps/bitrateModes), never from the mockup's example models.
  Proof: `src/__tests__/properties-panel-tabs.test.ts`, `properties-panel-render.test.tsx`.
- **ONE COMPONENT, TWO DOORS for model / length / shape / size (owner GO 2026-11-13, supersedes t_91af2849's "no field
  on both card and panel").** `ModelMenu`, `DurationPicker`, `AspectPicker`, `ResolutionPicker` are defined ONCE in
  SegmentSettings.tsx and drawn by the card (header + back) AND the panel's Inputs tab — same rows (`useSegmentPlan`),
  same setters (`sizePatch`, `pickShotShape`), same store fields. Never give the card or the panel a private copy.
  The prompt stays card-only. **`Keyframes` is an INPUT** (t_e40a799e): `PicturesRow`, cap from the model's own
  `limitsNote` (`maxKeyframesOf`), a time outside the shot refused loudly. Proof: `properties-no-card-dupes.test.ts`,
  `shot-card-panel-round2-lock.test.tsx`.
- **Size = shape (honesty #5, owner GO 2026-11-13).** The size rows are built at the shape REALLY sent
  (`shotSentAspect`, video-cell.ts = videoCell's own door snap: 2.39:1 on LTX 2.5 Fast → 16:9); the shown size is
  `sizeAtShape` (its pick if the list holds it, else the same tier, else the smallest) and the run applies the same
  rule (`sizeInShape` in videoCell). The Aspect picker shows `seg.aspect || film`; its door (`pickShotShape`) sets the
  PROJECT shape, clears the shot's override and re-picks the size. Never show the film's shape while `seg.aspect` differs.
- **The Tools grid is the `on:'video'` slice of `CLIP_TOOLS` — ONE list, never a second copy (t_47725475).** The
  Tools TAB renders head "Change this shot" → `.seg-settings__tools` with
  `CLIP_TOOLS.filter(t => t.on === 'video')` — one full-width row per tool (`IconlyHoverIcon` + the tool's NAME,
  t_fee640cf) plus tooltip `${name} — ${what}. ${RUNS_HINT[runs]}` + `" (being connected next)"` when `!wired`,
  greyed via `disabled={!seg.clipId}`. This is the SAME `CLIP_TOOLS` array the right-click take menu draws. There is
  NO `PANEL_TOOLS` array and NO `ToolTile` component (both deleted — a 5-tile duplicate and a second copy of the
  list; `ToolTile` in `muybridge-properties-panel.tsx` was removed for the same reason).
  Adding a tool = add it to `src/lib/clip-tools.ts`, never to the panel.
- **The tools COUNT is whatever `clip-tools.ts` holds — never a number written down here (t_fee640cf).** A shot's
  Tools grid shows every `on:'video'` entry; the `on:'audio'` ones belong to a SOUND clip and are correctly
  excluded — **Voice Changer is the `on:'audio'` one**. Past "25 / 26 / 27" figures in this doc were stale
  miscounts (a `grep` that also matched the `on: 'video' | 'audio'` type declaration, or missed an entry; another
  line in `properties-panel-tabs.test.ts` pinned "25" while the panel said 26). Count with code, never by eye:
  `CLIP_TOOLS.length` and `CLIP_TOOLS.filter(t => t.on === 'video').length`. NOTHING is hidden by a gate
  here (the `make-it-4k` note about a `ClipToolRows` `hide` prop describes the OLD take-menu rows; the panel
  grid has no such gate). Callers that group the list must filter the same way (`on === 'video'` for a shot,
  `on === 'audio'` for a sound clip).
- **A shot/sound (segment) Properties must STAY a panel in the bottom-left drawer beside the timeline
  (t_47725475).** the owner reversed the first attempt: *"bottom-left corner beside the timeline is the RIGHT
  place. Do NOT dock it full-height"* — a full-height `.seg-dock` in the canvas row is the WRONG shape here, and
  `.seg-dock`/`.seg-tools`/`.seg-tool` CSS were deleted along with it. The panel lives in the bottom drawer next
  to the timeline, opened by the same `showPropertiesPanel && openSegmentId && openSegmentExists` flag. The ONE
  fix kept from that attempt: the make button is ONE line — `<span class="seg-settings__make-verb">` (verb) +
  optional `<span class="seg-settings__make-model" title=…>` (grey 10px sub-line, `nowrap` + ellipsis) — never
  append the model to the verb string (`makeModel` comes from `useSegmentPlan`, not `makeLabel`).
- **`cant` is taken — the greyed-group builder needs it.** `useSegmentPlan()` returns `cant: CantModel[]`, so the
  panel destructures it. A local "X can't …" sentence MUST be named `cantSay`, not `cant` (shadowing it compiles
  under some configs and silently breaks the `Can't make this shot` group).
- **The shot's source media is `segment.source.assetId` (a Bin asset, by id) — there is NO `source.audioKey` and
  NO `wired.audioKey`.** `wired` (see `segment-wired-store`) carries `wiredStart` / `wiredEnd` / `wiredDirection`
  only; the canvas wiring pass owns the edges (AD-5), so an Inputs row POINTS at a wire, it never writes one.
- **A card's SHAPE comes from the project, never from the card's own CSS (t_5ddc632c).** `.segment-card` must be
  `width: var(--card-w) ; height: var(--card-h)` and the two faces insets of it — the canvas sets those vars per
  aspect (`.muybridge-rf-canvas[data-aspect]`, muybridge-nodes.css). Do NOT reintroduce a hard-coded `height: 380px`
  (or a "grows when flipped" height): it made every card the same shape whatever the project format, which is the
  bug this card fixed. Back-face LAYOUT turns on width via `[data-aspect="9:16"|"3:4"]` rules (pickers stack,
  the three settings become label-left/value-right rows) — never on a JS-measured width.
- **A card's SHAPE comes from the project, never from the card's own CSS (t_5ddc632c, reworked t_f119c5ed).** The
  canvas sets `--card-w` / `--card-ar` per aspect (`.muybridge-rf-canvas[data-aspect]`, muybridge-nodes.css) and the
  card inlines `--card-ar` from the LIVE project shape. The card WIDTH is `--card-w`; the HEIGHT is `head + media +
  foot` where media carries `aspect-ratio: var(--card-ar)`. Do NOT put the ratio on the whole card and then expect the
  media to be 16:9 — the head/foot ate the height and every picture came out 2.42:1 CinemaScope (the #4 bug). Do NOT
  reintroduce a hard-coded `height: 380px`. Back-face LAYOUT turns on width via `[data-aspect="9:16"|"3:4"]` rules
  (the MODEL row is already one column at every width since v1.97; the three settings become label-left/value-right
  rows) — never on a JS-measured width. Measured in a
  real browser at every ratio: 16:9→480×342, 9:16→340×676, 1:1→442×514, 4:3, 21:9, 2:3 all exact, 0 overflow.
- **`.segment-card` is a CSS GRID flip box, NOT absolute-inset faces (t_f119c5ed).** `.segment-flip` is
  `display: grid` with both faces on `grid-area: 1 / 1`, so the FRONT sizes the card and the BACK fills the same cell.
  Do NOT go back to `position: absolute; inset: 0` on `.segment-face` — then the card's height comes from `--card-h`
  and the back's content is clipped (the 281>270 foot-clipping bug). The back is a flex column where the PROMPT is the
  ONLY flexing element; head / pickers / settings / status / foot are `flex: none`, so nothing below the prompt is ever
  pushed past the card edge in any shape.
- **The header is ONE line, IDENTICAL on both faces — one `Head`, two render sites (v1.97 FINAL, t_ab28eeb4).**
  `[badge] Shot · [Take N ▾] · [Job ▾] · [Model ▾]`; the job `CardPicker` and the model `ModelMenu` live in it, with
  NO "Job"/"Model" captions. Do NOT reintroduce the per-face rows (the front's `segment-front__foot` strip, the back's
  `.segment-back__head` / `.segment-back__pickers`) — they were deleted to give the picture (front) and the prompt
  (back) that height. The card flips on DOUBLE-CLICK (`onDoubleClick={toggle}`) — never re-add a "View front" button.
  The line must NEVER wrap: `flex-wrap: nowrap`, the job picker may shrink, the model picker takes the rest and
  ellipsises (full `title`). A shot with no takes shows a greyed "Take 1" so the line doesn't jump.
  **The items are PLAIN TEXT, not buttons** (the owner style note, 2026-10-24): inside `.segment-card__head` the
  take-btn chrome is stripped (`border: 0; background: none; padding: 0`) and reads as a breadcrumb — text + a small
  `▾`, hover brightens + underlines with a pointer cursor. Do NOT re-add a pill/box/border to a header control.
  Proof: `src/__tests__/shot-card-back-title-strip.test.ts`.
- **The aspect + resolution menus carry NO "Film" word, and the film's own value appears ONCE (v1.97 FINAL, t_ab28eeb4).**
  Labels are plain (`16:9`, `1080p`, `720p`). The film's own value is the `''` (unset) row — it carries the plain label,
  and the explicit rows filter that same value out (`.filter(r => r !== filmRes)`, `if (a === filmAspect && !current)
  continue`), so `1080p` never appears twice with one ticked. Do NOT restore `Film ${…}` labels or the duplicate row.
  Proof: `src/__tests__/shot-card-back.test.ts`.
- **The card row the user reads as "Aspect ratio" writes the PROJECT store, not the shot (t_f119c5ed; renamed v1.97).**
  It was captioned "Project shape" before t_25a377ac — the Properties panel's per-shot row is `k="Aspect ratio"` too
  now, but it writes the OTHER door (`seg.aspect`). Keep both labelled "Aspect ratio"; they are different doors. The
  card row calls
  `useOutputAspect.setAspect(...)` — the same door the top format selector / project settings use (`MuybridgePanel` →
  `aspectOverride` → `selectedAspectRatio` → canvas `data-aspect` → every card reshapes). Writing `seg.aspect` changes
  ONE shot and resizes nothing — that was the dead-control bug. A pick also shows a `segment-back__status` line and
  toasts (never a silent no-op).
- shot-lengths (2026-12-01): the Duration picker calls `coverage/shot-length-actions setClipLength` (same as the AD's setShotFormat seconds); `LengthsNote` under it = the previs vs clip note. `MuybridgePanel updateMotion` writes no ShotRow (no position fallback).
- **The Duration picker is LIVE (t_f119c5ed).** It writes `{ duration: canonicalLength(job, sec), durationAuto: false }`
  — the same field the timeline edge drag writes. A picker with an empty `onPick` is a dead control and gets flagged;
  if a control can't act, render it as plain read-only text instead.
- **Shapes are NOT three presets (owner #5, t_f119c5ed).** `shapeChoices` unions the model's own `spec.aspects` with
  the standard vocabulary and greys (never hides) what the model can't make. Never hard-code a 16:9/9:16/1:1 list.
- **The card BACK's pickers are ONE ACTION, TWO DOORS (t_5ddc632c).** Their rows come from the pure builders in
  SegmentSettings.tsx (`jobChoices` / `durationChoices` / `resolutionChoices` / `shapeChoices`) exposed on
  `useSegmentPlan`; never re-derive a duration/resolution/shape list inside the card. Everything the chosen model
  can't do is GREYED with `why`, never hidden. Proof: `src/__tests__/shot-card-back.test.ts`.
- **The model list has ONE builder (`buildModelOptions` in SegmentSettings.tsx) and TWO doors (card foot + Properties panel). Never copy it.** The panel calls `buildModelOptionsWithGpu(ranked, gpus)`; the card calls `buildModelOptions(ranked)` — the ONLY difference is the GPU-machine group, which the card omits because it has no room to ask which machine (the pick keeps whatever Settings chose). Both write the same field `modelPick`. Proof: `src/__tests__/card-model-menu.test.ts`.
- A missing key NEVER hides a model — it is listed, `off`, with `why` (the key it needs). `why` comes from `modelWhy()`, the same function behind the panel's `<option title>`, so the two doors' sentences can't drift. GPU manifests (`manifestId === 'comfyui'`) are the one thing the card door leaves out.
- **A model whose `jobs` don't include the shot's job is GREYED in `Can't make this shot`, never filtered out (Card KF-5)** — the owner hunted for H3 / FLUX 3 on an audio shot and thought they were missing. The reason is `cantMakeReasonAt` (map-derived from the model's own jobs/inputs/lengths), never a model-name check. Reason priority: a model with exactly ONE job says what that one job is ("sharpens a clip", "first + last only"); otherwise it names what the shot needs that the model doesn't take ("no sound input", "needs a picture"). Both doors list the same greyed rows (panel also lists GPU ones). Proof: `src/__tests__/greyed-models.test.ts`.
- **Picture drop on a shot box = `onNodeDragStop` + `document.elementFromPoint`, same as `segmentNode` placement.** A `cardNode` let go over `over.closest('[data-segment-id]')` calls the ONE door `linkPictureToShot(segmentId, node.id)` (picture node ids are `shot-N`, same as `pictureId`); a null result gets a WARNING toast with the reason — never silent.
- Create shots LINKS to free shots already on the timeline (empty/failed, overlap ≥50% both ways, one shot per piece, by id) and only creates in the gaps — `matchPieceToExisting` / `linkPieceToSegment` in `src/lib/segments.ts`. Done/generating shots are never touched.
- **Arrange has ONE layout (owner 2026-11-13): the storyboard wall (`planWall`). Never bring back a Timeline/Grid/Stack/Fan menu, input styles or a pile count; the only choice is ▲/▼. Lock: `muybridge-arrange-one-lock.test.tsx`.**
- **`ArrangeOrientation` belongs to the OLD engine only** (`planRowLayout`/`planArrangedCards`, no app caller). The canvas and `planWall` take no orientation.
- **A block is anchored on the PICTURE's centre, and block pitch is `cardW + gapX`** — not `2·cardW`. Tests that assume a fixed `2·cardW` block span measure the wrong thing.
- **Arrange must only MOVE cards — never rebuild the node list from the plan (t_224477c2).** The first Arrange in a live project dropped `shot-8`…`shot-17`: the arranged list was assembled from the layout PLAN, so any card the plan didn't bucket (a shot the AD's shot list and the canvas order disagreed about — 39 read vs 20 in play order) simply vanished. `assembleArrangedNodes(prev, buckets)` is the ONE place that decides survival now: it places every bucketed node and CARRIES THROUGH every other `prev` node by id at its current position. Never build the next node list as `[...planned, ...newlyCreated]` alone.
- **A shot's extra picture cards (`importNode`) MUST be in the plan, or Arrange looks identical in all three modes (t_8488631a).** They wire `image-out → first|last|more` into the SEGMENT; `handleAutoLayout` collects those into `RowCard.stills` and `rowIds`/`stillIds` keep them OUT of the generic 'derived' pass (`allNonShot`) — otherwise they're placed twice (once by the plan, once below their source node). `onNodeClick` must also list `importNode`, or a clicked pile card can't be raised.
- **Fan geometry uses TWO radii**: horizontal swing on `stepX = cardW + gapX`, vertical fall on `cardH`. `FAN_Y_MIN` is a private `const` — express expectations as the DIFFERENCE between two cards in the same fan so the constant cancels; never export it just to test.
- **A shot card's video comes from the SAVED cut** (`savedClipMedia` in `ltx/ltx-persist.ts`), which the editor's
  autosave writes AFTER the runner links the clip. The card-media effect therefore also keys on `ltxSaveTick` —
  a state bumped by the `LTX_SAVED_EVENT` (`'st:ltx-saved'`) window event `saveLtxProject` dispatches on a landed
  save. Never fix "the card shows its words after a shot finishes" with a poll or a timeout; re-read on the event.
  Proof: `src/__tests__/shot-lands-live.test.ts`.
- **A shot's TYPE is derived, never a birthmark (Card KF-1, extended KF-3a).** `jobFromInputs()` in
  `src/lib/segments.ts` is the ONE rule (sound linked → a2v; **3+ pictures → `keyframes`**; 2
  pictures → FLF; 1 picture → i2v; else t2v — no chain, t_2f9dcdbe). The canvas wiring pass in
  `MuybridgeNodeGraph.tsx` re-derives the job for every shot in `DERIVED_VIDEO_JOBS` on each wiring
  change — don't set `job` from a wire handler anywhere else, and never re-derive
  `extend`/`v2v`/`retake`/sound jobs.
- **3+ picture wires into one shot ⇒ Keyframes (KF-3a).** The shot card's picture port takes extra
  wires on the same `first`/`last`/`more` handles (`IMAGE_SLOTS`); `pictureKeys` collects them in
  wire order and `keyframesFromWires()` spreads them evenly over the shot's seconds into
  `Segment.keyframes`. Dropping back to ≤2 wires clears the list and the shot returns to First &
  Last. A hand-placed key is never thrown away. Identity is by node id — never array position.
- **A shot's KIND is picked through ONE door — `pickShotJobFor` (t_4213c193).** The card back's job menu
  AND the Properties panel's job row call it (the AD's `setShotFormat` does too); it writes
  `{ job, jobPicked: true }` and REFUSES a job the shot's `modelPick` can't make, with the card's own
  greyed-row sentence (`cantMakeReasonAt`). Never write `job` from a card/panel handler directly — the
  canvas wiring pass would snap it back (t_3c7f5513) and the model check would be skipped.
- **A picture can ONLY be put on a shot through the canvas's own wire door (AD-5, 2026-10-23).**
  The wiring pass above rebuilds `keyframes` from the WIRED pictures, so a picture written straight
  onto a segment (no picture node, no edge) is WIPED on the next pass. `setShotPicture` (the ONE door
  the Properties picture slots and the AD's `setSegmentPicture` share) therefore calls
  `getCanvasPictureWirer()` — the add-node+connect fn `MuybridgeNodeGraph` registers on mount via
  `registerCanvasPictureWirer` (a picture node + an edge into `first`/`last`/`more`, first/last
  re-patching the single consumer). The pass then derives the keyframes list + job itself. The wirer
  is `null` when Muybridge isn't mounted → `setShotPicture` THROWS ('Muybridge is not open…') and the
  AD reports `ok:false`. NEVER write `firstKey`/`lastKey`/`keyframes` straight onto a segment again.
- **A job the user PICKED wins over wiring (t_3c7f5513).** The wiring pass above used to rewrite
  `job` from the wires for every video job, so picking Text to Video / Audio to Video / First & Last
  Frame off the card's job menu snapped straight back (Text to Music stuck only because sound jobs
  are not in `DERIVED_VIDEO_JOBS`). ONE rule now decides the final job — `resolveJob(seg, facts)` in
  `src/lib/segments.ts`: if `seg.jobPicked` (set by the card menu in `SegmentCard.tsx` AND the panel
  door, same `update(seg.id, { job, jobPicked: true })`) return `seg.job` untouched; else the five
  video jobs derive from inputs as before. Wiring still FILLS the job while nothing is picked.
  `jobPicked` is CLEARED when an INPUT door (the frame slots in `SegmentSettings.tsx`) changes the
  job itself, so inputs can drive again. Never re-derive the job in a second place — call `resolveJob`.
- **A keyframes shot is 5–20 s, enforced in ONE place (KF-3b).** `canonicalLength(job, seconds)`
  in `src/lib/segments.ts` is the job's own min/max rule (keyframes → `clampKeyframesDuration`; every
  other job passes through). It is applied at: `segmentFromRange` (creation), the canvas wiring pass
  (the moment a 3rd picture makes the job real), `splitForModel`, and the runner (`use-segment-runner`
  sends and writes `runSeconds`, placing the keyframes over that same number). Never re-clamp in a
  component — add the job here instead.
- **One click on a filled card SELECTS it — nothing opens** (owner rule, the owner 2026-10-24). No
  click timer, no `setShowPlayer` on click. Viewers are DOUBLE-click only (picture → editor,
  clip/audio → BinQuickLook). Empty card single click = file picker.
- **The Image editor brings its OWN full-screen backdrop — never wrap `<ImageEditor>` in a
  `.muybridge-crop-overlay`.** `ImageEditor` → `ImageEditLightbox` already `createPortal`s to
  `<body>` and paints `.iel-backdrop` (fixed, z 10000). Wrapping it (bug t_cd8b3bd3) stacked a
  second `rgba(0,0,0,.82)` fixed layer and — because children are `position: fixed` (out of flow)
  — the `.muybridge-crop-overlay__content` box collapsed to **762×2 px**, the "thin line" seen on
  the live canvas. Render `<ImageEditor>` directly (no wrapper) from `MuybridgeImportNode` and
  `MuybridgeModifierNode` (EditPassiveChip). `.muybridge-crop-overlay` is still used by StepInside
  and the ModifierNode reframe/perf overlays — do not delete it; `.muybridge-edit-overlay__content`
  is kept for StepInside. Proof: measured live in headless Chromium 152 —
  `anyCropHit: true` + `contentBox 762×2` before, `anyCropHit: false` + `contentBox null` after.
- **A viewer raised FROM the Image editor needs a z-lift — pass `overlayZIndex`, never a wrapper.**
  `.bin-ql-overlay` was 9999 (now `--z-modal + 1000`, bin-viewer-top) but `.iel-backdrop` is **10000**, so `MuybridgeImportNode` passes
  `BinQuickLook`'s optional `overlayZIndex={11000}` (applied inline on the overlay root) while the
  editor is open. A wrapper div around the viewer CANNOT work: BinQuickLook portals to `<body>`,
  outside the wrapper's stacking context. Never raise the shared `.bin-ql-overlay` default (the Bin
  uses it). `onViewFull` on `ImageEditor`/`ImageEditLightbox` is OPTIONAL: no prop = no button, so the
  other editor doors (bible/bin) render unchanged. **Escape must be declared, not assumed:**
  `ImageEditLightbox`'s Escape branch and BinQuickLook's are BOTH capture-phase and the editor
  registers first, so the editor would close on the same keypress (unsaved edits lost). Its guard
  therefore bails when `document.querySelector('.bin-ql-overlay')` is present — the raised viewer
  closes alone (Esc #1), Esc #2 closes the editor.
- **Handles read top-to-bottom: every target (input) is `Position.Top`, every source (output) is
  `Position.Bottom`** (owner rule 2026-10-24: side dots + cables looked messy; the canvas reads
  pictures-above / shots-below). A card with several ports spreads them with an inline `left: 'N%'`
  (top = inputs, bottom = outputs); the port LABEL sits in an absolutely-positioned container
  (`top: -20px`-ish) so it never overlaps the card title. No edge code hard-codes Left/Right — Bezier
  picks the direction up from the handle positions. Never flip a single handle back to Left/Right
  "for one node"; it breaks the top→bottom read and the label row.
- Don't place cards by array position — always by node id.
- Canvas wiring lives in the project store (#67); localStorage is migration-only.
- **Shift on the canvas selects cards, never text.** React Flow's `multiSelectionKeyCode="Shift"`
  starts a marquee; the browser ALSO starts a native text selection that turns the take panel,
  timeline and toolbar blue. Both halves are needed: `user-select: none` on `.muybridge-rf-canvas`
  + the capture-phase guard. React Flow only calls `preventDefault()` itself when the pointerdown
  target is NOT the pane container, so a Shift+drag on bare canvas was never covered. Text fields
  inside cards stay selectable — one list, `SELECTABLE_FIELD_SELECTOR`. Never fix this with a bare
  `window.getSelection().removeAllRanges()`: that wipes a highlight the user made in the screenplay
  editor. Proof: `src/__tests__/muybridge-selection-guard.test.ts`.
- **There is ONE chat in the canvas — the 1st AD — and it opens from its own button (t_7d9c78b4).**
  `FloatingChatBar.tsx` ("press T" overlay) and `ShotChatPanel.tsx` (dead) were DELETED, along with the
  `MuybridgePanel.tsx` `showFloatingChat` state, the T-key `useEffect`, the `<FloatingChatBar>` mount, the
  write-only `lastInteractedShot` state, and the dead `onOpenChat` prop (declared in `MuybridgeNodeGraph.tsx`,
  never destructured). **Do NOT re-add a canvas T handler — the editor keyboard follows Adobe Premiere Pro,
  so `T` must stay inert.** Never mount a second chat surface here; the AD is `src/components/assistant-director/*`.
- New canvas logic goes in the right extracted helper — don't re-bloat `MuybridgeNodeGraph.tsx`.
- `src/vendor/ltx-editor/` is an Apache-2.0 FORK — edit through the `ltx/` bridge; keep vendor edits minimal.
- **A dropdown that lives inside a card must be PORTALED to `<body>` (t_5d349b63).** The shot card's face
  and back are `overflow: hidden`, and the back adds a `rotateY(180deg)` stacking context — so an
  absolutely-positioned list is CROPPED at the card edge (owner's screenshots: Shape / Duration / Resolution
  lists cut off; on a narrow card the three pickers stacked instead of sitting in one row). `CardPicker` now
  renders its list with `createPortal(..., document.body)` + `position: fixed`, placed from the button's
  `getBoundingClientRect()` (flip up when there's no room below, clamp `left` into the viewport, cap
  `maxHeight`). Two follow-ons this always drags in: (a) the outside-click handler must test `root` OR the
  portaled list's own ref, or clicking a row closes the menu before the pick lands; (b) drop
  `onMouseLeave` — the list is no longer a DOM child of the button's container, so leaving the button
  would close it mid-travel. Close on pick / outside click / Escape; re-place on resize + capture-phase
  scroll (the canvas pans without a scroll event on the card). `ModelMenu` and the takes menu ride the same
  portal now (owner GO 2026-11-13 — the model list was clipped inside the card). Proof:
  `src/__tests__/ad-segment-card-picker-portal.test.tsx`.
- **All menus (canvas Add Node / clip right-click / top bar) use the ONE `st-sel-item` highlight
  with NO transition; menu icons are STILL.** `GraphContextMenu` rows are
  `.muybridge-context-menu__item` and get the v1.47 soft-grey fill + 2px `#f97316` underline from
  `src/styles/st-design.css`; in `muybridge-nodes.css` the `__item` rules carry NO transition and
  the live hover block repeats those exact values (the earlier duplicate block supplies layout
  only). Its icons pass `still` to `IconlyHoverIcon` — never a colour of our own, never a GIF in
  a menu row. Add new menus to this list.
- **ONE Storyboard = the shot list, as before Coverage (2026-10-27, owner order).** The C17 moment layout
  (`BoardSceneCards`, `boardMoments`, the Plays toggle, the card's "1A · Wide" setup label and "Coverage: …" note,
  "Cover this scene in Coverage…" line) is DELETED. VPB renders each scene's shots straight from the shot list
  (`group.shots.map`, same as commit b9266609). Coverage still feeds the PICTURE prompt only (`use-vpb-generation`
  → `coverageForShot(…, scriptLineIdsOfShot(shotId))`). Guard: `storyboard-one-board.test.ts`.
  **Trap:** never put a Coverage layout, label or note on the Storyboard; Coverage adds data to shot rows, nothing else.
- Cast chips (VpbShotCard) = `shotCast(..., {coverage, scenes, shotRows})` (t_f7da2c22): with a placed camera the chips (`cardCastIds`) are who is in the shot (+ "(comes in)"), the same people as the shot row; the still sends only `cast.inFrame` (the first frame). Never call shotCast without the project here.
- **Light theme on shared shot cards (t_48313f65): additive `:root[data-theme="light"]` rules, not `theme-codemod.py`.**
  `scripts/theme-audit.py`'s "count" only drops when a dark literal becomes `var(--tc-…)` via the codemod — it
  does NOT credit a parallel light-scoped override even though that satisfies "dark must not change by one pixel"
  and fixes real readability. The codemod writes into `~/GitHub/story-town/src/styles/theme-auto-tokens.css`,
  a path OUTSIDE any worktree, shared by every concurrent light-theme agent — running `--apply` there risks
  clobbering a sibling's in-flight edit. Prefer the additive override for a worktree task; only run the codemod
  if a human coordinates one pass against that shared file. Light overrides added in `muybridge.css` (`.mv2-card`
  family), `segment-card.css` (`.dv-*` Properties panel + `.seg-*`), `muybridge-nodes.css` (frame-pick dropdowns,
  output-card surface, card-node poster), `muybridge-card-family.css` (`--mb-card-bg`/`--mb-card-bg2`).
- **Light Bin (t_44354162): `BinDrawer.css` tail has a `:root[data-theme="light"]` block (panel/tiles/tree/menus/info/Quick Look).**
  Specificity trap: `:root[data-theme="light"] .x` (0,3,0) out-ranks dark state rules `.x:hover`/`.x--active` (0,2,0),
  so a light base rule silently kills accent/danger/selected colours — re-assert each state in light (see the
  "re-assert state colours" block at the file end). Media + `--warn`/missing badges intentionally not restyled.
- **Exports go through the authorship door.** Any user download (Bin, editor) = `saveExport()` only; never a hand-made
  `<a download>` + `createObjectURL` (the file would leave without the notice/Content Credentials). Pass only the key you know.
- **Never `git stash` in a worktree:** the stash list is shared by EVERY worktree, so two bots stash/popping at once swap each other's diffs. Diff to a patch file instead.
- **TOOLS-D1 (2026-11-07): timeline "Tools" (Matte/Merge) = the SAME card the canvas makes, through ONE pure function.**
  `ltx/tool-card-door.ts`'s `planToolCardForClip(kind, clipId, nodes, segments)` finds the shot card by
  `clipId` (segment match → `segment-<id>` node, never array position), builds via `newMatteNode`/`newMergeNode`/
  `newGradeNode` (shared with the canvas add-menu's `handleAddMatte`/`handleAddMerge`/`handleAddGrade`; TOOLS-H2
  widened `ToolCardKind`/`TOOL_CARD_KINDS` to include `'grade'`), and plans the cable via
  `resolveMatteConnection`/`resolveMergeConnection`/`resolveFinishConnection` (grade shares the finishing cards'
  `FINISH_HANDLES` — `muybridge-connect.ts`'s `gradeNode` case already returns `'finishing'`) — never a hand-built
  edge. `MuybridgeNodeGraph.tsx`'s
  `handleAddToolCardForClip` (~line 5214) registers as `ToolCardAdder` (`ltx/muybridge-handle.ts`); the
  timeline clip right-click menu (`StoryTownMenuItems.tsx`) calls `getToolCardAdder()` and toasts the
  result. A clip with no shot card open on the canvas refuses with `{ok:false, error}` — never a guess.
  TOOLS-H2 (the AD's `addToolCard`/`makeToolCard` 'grade' door, `ad-muybridge-tools.ts`) calls this SAME
  `handleAddToolCardForClip('grade', clipId)` — no AD-only placement copy.

- **Trap (Axon 2026-11-07): tool cards save their own data through `updateNodeData`, which reaches
  `MuybridgeNodeGraph.onNodesChange` as a 'replace' change. That handler drops replaces (echo loop),
  so tool cards were frozen (settings never stuck, "Make it" errors never showed) while their
  component tests passed. `tool-card-data-write.ts` keeps a tool card's replace when its data object
  changed. A NEW tool card type must be added to `TOOL_CARD_TYPES` there. Test tool cards INSIDE the canvas.**
  Proof the canvas mounts in jsdom: `src/__tests__/finishing-cards-in-graph.test.tsx` renders the real
  `MuybridgeNodeGraph`, adds cards via right-click → Tools, and fails if a type is missing from the set.
- **Trap (vitest 4): `beforeEach(() => mock.mockReset())` RETURNS the mock, and vitest runs a returned
  function as the test's teardown — a `mockRejectedValue` mock then fails the test with its own error.
  Use a block body: `beforeEach(() => { mock.mockReset(); })`.**
- **Trap (2026-11-09, menu off-screen): a canvas right-click menu placed at raw `menu.x/y` ran off the window
  bottom ("Group Selected" cut off). EVERY `GraphContextMenu` variant goes through `useInWindow` → pure
  `fitMenuInWindow` (measured in `useLayoutEffect`, re-fit on row resize): opens upward/leftward, pinned 8 px in,
  taller than the window → `maxHeight` + scroll. A new menu variant must use `ref={box.ref} style={box.style}`.
  "Group Region" (an empty frame) is gone from the menu; `handleAddGroup` stays — the AD door `add('group')` uses it.
  Proof: `__tests__/canvas-menu-in-window.test.tsx`.**
- **Trap (2026-11-09, groups vs Arrange): a group is a LOOSE frame (`childNodeIds`, no RF `parentId`). Arrange used
  to lay its cards out in the row and leave the frame empty. `handleAutoLayout` now drops grouped cards from the
  plan input and passes them first to `assembleArrangedNodes` (first bucket wins) — grouped cards + frame stay put.
  The frame's "3 cards" badge is counted live from `childNodeIds` (old saves hold "3 nodes" in `badgeText`).
  Known gaps: `childNodeIds` save runtime `shot-N` ids (not translated to `shotrow-`), and a COLLAPSED group's
  children are not re-hidden after a reload. Proof: `arrange-no-duplicate-nodes.test.tsx` (groups block).**
- `cutCableBetween` returns `edgeIds` (the cables it cut) so a caller reads THOSE back by id from the live edges (H-RT-20).
- H-RT-25: gold (`onTimelineShotIndexes`) reads `seg.firstKey || seg.madeFromKey` — an unlinked first frame keeps `madeFromKey` (segment store `update` → `keepMadeFrom`), so the storyboard shot its clip was made from stays on the play order.
- SegmentSettings Advanced ▸ Avoid / Seed rows: on when `takesNegativeAndSeed(manifestId)` (lib/capability-map — comfyui, fal-marey), the same answer `shotChoices` gives the AD. MuybridgeOutputNode badge: fal-marey / fal-marey-transfer = FAL.
- bin-3d-sets: a Bin-only "Remove from Bin" of a 3D set would leave the viewer working (it reads the location's `media.worldRef`, not the Bin) and the orphan sweep would bring the files back — `removeBinSet` unlinks the location too. The pano thumb's `object-fit: cover` selector MUST contain `__thumb` (one-card-lock THUMB exemption).
- bin-3d-sets: never call `useNavigation()` (next `useRouter`) in `BinDrawer` — the Bin mounts in tests/pages without the app router ("invariant expected app router to be mounted"); a menu item that jumps pages owns the hook (`BinContextMenu` `ShowInBibleItem`).
- `made-pending.ts` (2026-12-02): pictures / clips that were made but did not land, by shot id, this session only (a maker's link is never
  saved). `keepPending` returns the sentence to show; a dead link (404 / 410 / 403) is let go. VpbShotCard shows the reason with
  "Try again" (same picture) and "Make a new one instead".

## Change it cards: ONE FACE + ⤢ Expand (owner GO 2026-12-09)
- `MuybridgeModifierNode.tsx` — `isChangeCard(tool)` (byok video-to-video tools) → `ChangeCardBody`: source row (take by id via
  `useSourceTake`), Model StSelect (no Auto, grouped by door), words, `ChangeSizeRows`, Draft/Final, `PictureSlot`, error line, foot.
  Rows in `CHANGE_CARD_ROWS` order. `failLine(label, why)` = the one failure sentence (never an empty reason).
- `change-card-facts.ts` (pure) — `engineHasDraft`, `extraPictureSlot`, `changeEngineRows`.
- CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): `engineSettings(pick)` = the picked model's `ModelSpec.cardSettings` — ONE list drawn
  by `EngineSettingRows` (MuybridgeModifierNode: main rows + `<details>` "More settings", `data-row="settings"` after the words),
  sent by `run-modifier` `changeCardSettings` (media → readable URLs, required missing → throws "Nothing was spent"), read by the AD.
  Values live in `toolParams.settings` (the maker's own keys). `cardSettingsMissing` blocks Make it with the plain reason.
- `ToolExpandOverlay.tsx/.css` — the near-full-screen window (frame copied from PerfReimagineBody): Before/After monitor,
  KeyframeTimeline only when `guideFramesOf(engine) > 0`, Esc/✕ closes. Used by change cards AND `ToolCardShell` (⤢ in StCardHead).
- Node data: `expanded` (window open — card and window are ONE state), `results[]` + `resultMediaKey` (versions menu),
  `toolParams` (the face's fields; the AD writes the same ones).
- `run-modifier.ts` — `routePost` / failures read through `lib/http-fail-words.ts readAnswer` (engine's own words).
- REIMAGINE-CARD-FIX (Axon live 2026-12-09): Reimagine is a plain Change it card. `changeCardAsk` asks the decider with the
  card's manifest `gridAbility` (Reimagine + Replace Character = performance-transfer) — the SAME filter as its Model list.
  `ToolParam.onlyFor` = the door (manifest id) whose wire reads a setting: drawn as a `data-row="settings"` row (after the
  words, before Size) and sent only when that engine is picked (Reimagine's Luma Ray settings). Lock `reimagine-card-lock`.
- GUIDE FRAMES (owner GO 2026-12-09): `GuideFramesTimeline.tsx` = the strip the PICKED model takes (grid `guideFramesOf`):
  pinned track (+ Add grabs the exact source frame as PNG → Bin via putMediaToBin + MediaKey.newPicture; drag / ✕ by id) or
  Start + End spots (strength rows beside); each pin's menu = Paint over it / Make it with a picture model (ImageEditor, the
  card's words) / Pick from the Bin (requestBinPick); without monitor = the small card's line + thumbs. `ToolExpandOverlay`
  lends it `ExpandMonitor` (playhead, seek, `grab()`). Pins = `toolParams.guidePins`; `run-modifier` `changeCardSettings(pick,
  settings, {pins, clip})` turns them into the model's fields (`sourceFrames` = real fps + frame count via mediabunny). A
  CardSetting choice with `size: true` is drawn in the Size slot (`change-size-maker`). Lock `guide-frames-lock`; + Add / pin
  actions CLICKED on the real canvas: `guide-frames-add-in-graph`. Every + Add refusal (max / no clip / already pinned) =
  a note on the strip + the error log; the button is only `disabled` while busy (else `aria-disabled` + the click says why).
- PICTURE CABLE (2026-12-09): the picture slot row carries a target port `CHANGE_HANDLES.pictureIn` ('change-picture-in',
  muybridge-connect `resolveChangePictureConnection` inside the per-port `resolveToolInputConnection`: picture cards only).
  `useWiredPicture(nodeId)` reads the wired card's Bin picture (import card `mediaKey`; storyboard card's shot-row `imageRef`)
  and writes it into the SAME slot field (`characterImageKey` / `refImageKey`) the picker writes — run + AD unchanged.
## Traps (change cards)
- TAKE SHAPE FIT (2026-12-10): `buildOnModifierRun` fits a shot's Change it clip to the SOURCE take's pixels (lib/take-fit `fitLandedTake`, source = `measuredSourceSize`) before the Bin save + `addSegmentVersion`; the run returns `note` (card line `change-fit-note`, toast, AD `runChangeCard` message). `changeSizeLabel` = shape-fit `takeFitWords` (final pixels, never "changes the shape"). Lock `take-shape-fit-lock.test.ts`.
- `land-change-output.ts` (take-shape-fit-2) — `landChangeOutput`: THE landing of a modifier card's result (fetch → lib/take-fit `landChangeTake` for a shot's clip → putMediaToBin → addSegmentVersion). `buildOnModifierRun` (card Make it + the AD's makeToolCard via the picture-tool door) calls it; `use-clip-ai` changeClip calls `landChangeTake`. Lock `take-shape-fit-2-lock.test.ts`.
- TRAP (take-shape-fit-2 → SUPERSEDED by take-no-switch, 2026-12-10): a shot-wired Change it card sends the take it is WIRED to — `data.sourceTake` `{segmentId, key}` (card-source-take `cardSourceTake`, by id; no record → the shown take, recorded then; unwire clears it) — and fits against THAT take's pixels (`sentMeasured`). Never "the take the shot shows now": a landed take used to become the shown one, so the source drifted 1280×720 → 1152×704 and the fit saw "same shape".
- `card-source-take.ts` (take-no-switch) — `cardSourceTake(rec, segmentId, recorded)`: the take a Change it card sends (pure; a lost recorded take = a loud error, "nothing was sent"). Used by buildOnModifierRun, the reframe wiring effect and the card's "Shot 1A · Take N" row.
- card-source-take-2 (2026-12-10): `wireCardTake(rec, segId, n)` = THE "wire this card to Take N" (the card's Source pick `change-src-take` + the AD's setToolCard `take` both write `data.sourceTake` through it); `sourceTakeWords` = "Source: Take 1 · 1472 × 624" (card face, AD read-back, Go-ahead); `cardSendTake` = buildOnModifierRun's send step (take → URL → the fit's source = the SENT file PROBED, else its take row). The wiring sig carries the card's wired key so its `sourceVideoUrl` re-resolves. Lock `card-source-take-2-lock.test.ts`.
- TRAP (card-source-take-2): switching the TIMELINE's take (setClipVersion / the badge) never changes what a wired card sends — only `sourceTake` does. Live: a card recorded on Take 15 kept sending 1152×704 after the AD "wired it to Take 1" (it had no door to).
- change-it-polish-3 (2026-12-11): `change-card-facts` `changeCardName` = THE shown name of a Change it card (the clip-menu row whose engine it is on: Day to Night on the Relight card) — header, ⤢ window, landed take, AD (`changeToolOf` returns it as `label`). run-modifier: a take under the engine's height floor is SENT scaled up (`ltx/video-cell` `sourceSendUp` → `sendScaledUp` → lib/take-fit `scaleClipTo`), Size row = `changeSentUpWords`; `changeMadeSize` = a real run from this source (pixel-table `observedMade`) before the price door's W×H. Lock `change-it-polish-3-lock.test.ts`.
- TRAP (change-it-polish-3, live 2026-12-10): Wan "made 832×480, landed 784×480" was NOT a second landing — 784×480 is 832×480 cropped to 1152:704: the card SENT the 1152×704 take. Read a wrong landed shape against the SENT take first (`take-fit:` dev line); the Go-ahead now names each card's sent take.
- TRAP (take-no-switch, live 2026-12-10): `landChangeOutput` lands with `addSegmentVersion(…, { keepShown: true })` — the take is added, the clip + badge keep the shown take (use-clip-ai applier: `applyGeneratedTake` then `setClipTakeIndex(shownBefore)`). Switching is its own action (Take N / setSegmentVersion). Lock `take-no-switch-lock`.
- LTX-FIX (live 2026-12-10): every Change it card rides the `restyle` handler (`BRIDGE_HANDLERS[k]` with `__toolKey`) — its decider ask MUST use `params.__toolKey`, never `'restyle'` (the restyle ability matched the LTX 2.3 Quality door to Render to Real for the Day to Night card). Nothing writes `clipDuration` onto a Change it card: its length = run-modifier `changeCardSeconds` (card, AD price, Make it; the run sends it as `sourceSeconds`).
- LTX-RUN-FIX-2 (live 2026-12-10, Shot Edit 422 "Keyframe is too large: 15.1 MB"): `changeCardSettings` sends each guide-frame look at the source clip's pixels (`sourceFrames` reads `w`/`h` = the track's display size → `shape-fit` `fitPictureToSize`, JPEG). Never send a look at the size the picture model made it.
- A saved engine its maker retired (`retiredPick`, change-card-facts): the card writes the model's `replacedBy` as its engine
  + `toolParams.retiredNote` ("LTX-2 19B was retired by fal — pick another"), cleared when the director picks a model; never
  runs by itself. `run-modifier changeCardSettings` sends pinned guide frames as `keyframes` + `keyframe_indexes` +
  `keyframe_times` (s, the pinned frame's own time — LTX 2.5 Shot Edit reads times). A clip row's `engine` (clip-tools) opens
  the card on that model unless the row's your-GPU recipe is ready (LTX-LATEST 2026-12-10).
- Guide frame indexes come from the SOURCE file's real fps (`sourceFrames`), never 24 by default; a 30 fps take pinned at 1 s is frame 30.
- Ray 3.2's First frame look (`start_image_url` / `start_frame`) and guide frames are exclusive — the card greys the row (`offRows`).
- An engine whose model has a REQUIRED picture setting (Genjutsu `image_urls`) hides the Character slot (`extraPictureSlot`):
  the card's own picture list IS the character. Never show both — the run would send two character sources.
- A card's model list is ability truth: add an engine to a card by adding the card's `gridAbility` to its ModelSpec
  `capabilities` (with the maker doc line), never by a hand list. Lock `change-cards-settings-lock`.
- (live 2026-12-09) A fresh card's seed must ask with the card's ability: Reimagine seeded with the all-v2v best
  (`runway|aleph2`, a Restyle engine) → "Model: not available any more — pick another". Test a seed on the REAL graph.
- No price on a change card — `ChangeSizeRows` must not show the decider's `sizes.line` (it carries the price). Lock: `change-cards-one-face-lock`.
- Change tools are `lifecycle: 'persistent'` in tool-manifest (an ephemeral card vanished after the run, losing its versions).
- The edit-video/relight/vfx/replace-bg aliases pass `__toolKey` so the picture slot reads the right param.
- (live 2026-12-09) Guide Frames "+ Add" was DEAD: the open Bin drawer (BinDrawer.css z 10001, "above all overlays", shifted
  left beside a docked AD) sat OVER the Expand window (z 9999) right where + Add is — the real click hit the Bin; the DOM
  looked fine. ToolExpandOverlay now stops at the Bin's left edge (`.tool-expand-backdrop.bin-open`, copied from
  ImageEditLightbox `.iel-backdrop.bin-open`). Any new full-screen window over the Canvas must do the same.
- (live 2026-12-09) ⤢ Expand was DEAD on the real page: the five MuybridgeModifierNode types (fxNode…) were not in
  `TOOL_CARD_TYPES`, so `updateNodeData({ expanded })` was dropped. Test Expand by CLICKING it inside the real graph
  (`tool-expand-in-graph.test.tsx`), never by mounting a card with `expanded: true` already in its data.
- (live 2026-12-09) The Model row vanished: the fixed modifier box (--card-h, body max 220px, flex column) squeezed the
  rows and `overflow: hidden` gave the Model row min-height 0. A change card wears `muybridge-modifier-shell--change`
  (grows to fit, rows `flex: none`) and its light box is measured (null). Proof in a real browser:
  `change-cards-real-layout.test.tsx` (headless Chrome; skipped loudly if none). Foot = mockup `.foot`: 30px, one dim
  line, `tool-card__go` "Make it".
