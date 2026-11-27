# Muybridge canvas — door audit (AD vs. the hand)

> **Re-checked 2026-11-26** (muybridge-page): every row looked up again — see "Canvas rows re-checked" in
> [`muybridge-doors.md`](muybridge-doors.md) (today's file:line, 2 NEXT rows filled: `addDraftShot`, `addCardToTimeline`;
> Download take is gone from the card). The file:line numbers below are 2026-11-10's and stale.

Owner rule: **one action, two doors** — every AD tool calls the SAME function the menu / button calls.
Audit date 2026-11-10, branch `cc/ad-canvas-doors`. `G` = `src/components/vpb/MuybridgeNodeGraph.tsx`,
`GCM` = `src/components/vpb/GraphContextMenu.tsx`, `MCN` = `src/components/vpb/MuybridgeCardNode.tsx`.

Status: **HAS** (AD key calls the same function) · **PARTIAL** (why) · **NO DOOR** · **FIXED** (filled in this job) · **NEXT** (left, with why).

## 1. Canvas right-click (Add Node menu)

| Action (director's words) | AD key / status | Where |
|---|---|---|
| New picture | HAS — `generateImage` (landNewPicture) / door `openNewPicture` | GCM:395 |
| Shot (a draft shot card here) | PARTIAL — `addShot` makes a TIMELINE shot through `getSegmentAdder`; the menu's draft-shot lambda is inline, not exposed. NEXT: name the lambda, expose it as a door | GCM:396, G:7424 |
| New character / location / prop | HAS — `newBibleOnCanvas` (placeBibleCard) | GCM:402-404 |
| Coverage & Blocking | HAS — `putCoverageCardOnCanvas` (placeCoverageCard) | GCM:405 |
| Prompt / Emotion / FX / Transition | HAS — `addCanvasCard` (handleAddPrompt…Transition). No `reframe` kind (removed 2026-11-10: crop = the Image editor) | GCM:408-413 |
| Merge / Matte / Refine Details / Upscale / Decompression / Grade (unwired) | **FIXED** — `addToolCard {unwired:true}` → `canvasCardDoors.addToolCardAt` → the SAME handleAddMerge/Matte/Finishing/Grade | GCM:416-421, G:5437 |
| Group Selected | HAS — `groupCanvasCards` | GCM:271 |
| Sticky Note | HAS — `addStickyNote` | GCM:425 |

## 2. Card right-click

| Action | AD key / status | Where |
|---|---|---|
| Add to timeline (a card with a playable clip/sound) | PARTIAL — `sendShotsToTimeline` (shots) / `placeMediaOnTimeline` (Assets panel) are other functions than `addNodeToTimeline`. NEXT: expose addNodeToTimeline as a door | GCM:261, G:6730 |
| Duplicate | HAS — `duplicateCanvasCard` | GCM:291 |
| Delete / Remove from canvas | HAS — `deleteCanvasCard` | GCM:307 |
| Ungroup | HAS — `ungroupCanvasCards` | GCM:234 |
| Attach to scene (Coverage) | HAS — `attachCoverageToScene` | GCM:282 |
| Reset (old Output node only) | NO DOOR — NEXT: legacy node, no longer addable | GCM:298 |
| Shot: Send to timeline | HAS — `sendShotsToTimeline` (getShotTimelineSender) | GCM:334 |
| Shot: Export first / last frame | HAS — `exportShotFrame` | GCM:345-350 |
| Shot: Export audio | **FIXED** — `exportShotAudio` → `getShotAudioExporter()` (the menu's own door) | GCM:361, G:6619 |
| Shot: Give this shot a clip… | HAS — `relinkShotClip` | GCM:57 |
| Shot: change-this-clip tools — tool cards | HAS — `addToolCard {clipId}` | GCM:384 |
| Shot: Make it 4K / New take / Restyle / Reimagine | HAS — `makeIt4k` / `makeSegment` / `changeClip` | GCM:383-386 |

## 3. Card "+" menu (picture / clip cards)

| Action | AD key / status | Where |
|---|---|---|
| Picture: Image to Video | PARTIAL — AD wires a picture into a shot with `setSegmentPicture`/`connectNodes`, not `handleAddModifierFromCard('to-video')`. NEXT: that branch returns no id; give it one, then call it | MCN:171, G:5624 |
| Picture: Edit picture… (Edit card wired to it) | **FIXED** — `addPictureToolCard {tool:'edit'}` → `pictureToolDoor.addToolCard` (same handleAddModifierFromCard) | MCN:172 |
| Picture: **Crop** (Edit picture… → editor Crop → result card) | **FIXED** — `cropOnCanvas`: same addToolCard('edit') + the editor's `cropImage` + the Edit card's own run (`buildOnModifierRun` ready-result path: putMediaToBin + a picture card wired from the Edit card) | MCN:172, G:4520 |
| Picture: Step Inside | HAS — `addPictureToolCard {tool:'step-inside'}` | MCN:173 |
| Clip: Upscale / Matte / Merge / Grade / Refine / Fix compression | HAS — `addToolCard {cardId}` (getCardToolCardAdder) | MCN:182 |
| Clip: Replace Character | HAS — `addPictureToolCard` + `runPictureToolCard` | MCN:197 |
| Clip: Reimagine / Restyle (legacy modifier cards) | NO DOOR — NEXT: adding is one line, but no AD tool can RUN those cards (runPictureToolCard is Replace Character only); adding a card it can't run = half-built | MCN:165 |

## 4. Card bodies / buttons

| Card | Action | AD key / status |
|---|---|---|
| Shot | Take ▾ | HAS — `setShotTake` / take switcher |
| Shot | prompt words | HAS — `setShotPrompt` |
| Shot | Properties (engine, format, settings) | HAS — `setVideoEngine` / `setShotFormat` / `setShotSettings` |
| Shot | Make it / Generate | HAS — `makeSegment` (ask-first) |
| Shot | inputs piled → Fan | HAS — `arrangeCanvas` preset fan |
| Shot | Download take | NO DOOR — NEXT: a browser save to the director's disk, not a film change |
| Tool cards | Make it | HAS — `makeToolCard` (ask-first, price) |
| Tool cards | engine / Output / settings | HAS — `setToolCard` |
| Tool cards | Send to timeline | HAS — `sendToolCardToTimeline` |
| Tool cards | version picker (v1, v2…) on the card | NO DOOR — NEXT: needs the shell's version setter exposed |
| Grade | Exact lift/gamma/LUT | NO DOOR — NEXT (already stated in addToolCard's text: the card's own free button) |
| Direction cards | pickers (emotion, FX, transition, text) | HAS — `setCanvasCard` |
| Edit card | Open editor | the director's hands (full editor UI); AD equivalents: `cropOnCanvas`, `editPicture`, `recreatePicture`, `expandPicture`, `upscalePicture` |
| Replace Character | Run | HAS — `runPictureToolCard` |
| Bible card | name / Make a picture / Build the world / Use a ready room / Block this location | HAS — `newBibleOnCanvas` / `makeBiblePicture` / `buildLocationSet3D` / `pickLocationRoom` / `putCoverageCardOnCanvas` |
| Bible card | Pick from the Bin / New picture with Sal | not verified in this pass |
| Coverage card | Place a camera / + Camera / Attach | HAS — `addCoverageCamera` / `attachCoverageToScene` |
| Sticky | words | HAS — `setCanvasCard` |
| Sticky | colour dots | hand bug (below) — nothing to call |
| Group | name | HAS — `setCanvasCard {name}` |
| Group | collapse to a chip | NO DOOR — NEXT (view-only) |
| Sound card | Add / Replace / Add on a new track | HAS — `bringSoundToTimeline` (getSoundTimelinePlacer) |
| Sound card | Remove from canvas | HAS — `deleteCanvasCard` |

## 5. Wires, drops, double-click, the whole canvas

| Action | AD key / status | Where |
|---|---|---|
| Drag a cable card → card | HAS — `connectNodes` (writeCableRef / onConnect) | |
| Click a cable = cut | HAS — `disconnectNodes` (same handleEdgesChange) | G:7237 |
| Right-click a video cable → Which frame | NO DOOR — NEXT: the frame box (first/mid/last/custom grab) writes edge.data.frame inside the component | G:7256 |
| Cable let go on empty canvas → New picture with @mentions | PARTIAL — `generateImage` exists; the cable's mentions are not passed | |
| Bin drag onto the canvas | HAS — `putOnCanvas` (placeBinAssetCard) | |
| Story Bible shelf drag | HAS — `putBibleOnCanvas` | |
| Double-click a picture card → Image editor | the director's hands (editor UI); AD: picture tools | MuybridgeImportNode.tsx:282 |
| Double-click a shot card → flip | view only | SegmentCard.tsx:267 |
| Arrange buttons | HAS — `arrangeCanvas` | |
| Send selected shots (toolbar) | HAS — `sendShotsToTimeline` | |
| **See / list what is on the canvas** | **FIXED** — `readCanvas` (canvasCardDoors.list = the canvas's own live nodes + edges) | |

## Same name, two different things (hand-UI bugs)

1. **"Crop"** meant three things: the picture editor's Crop (a new Bin still), the retired Crop card (swept off the canvas on open),
   and Coverage's background "crop" (`readShotBackgroundCrop` — really a render of the 3D set through the shot's camera).
   **FIXED 2026-11-10 (owner: "the crop should happen in the image tool"):** Crop = the Image editor ONLY.
   - Recook of any crop recipe (old card, cropOnCanvas, editor) opens the Bin's Image editor on Crop over the SOURCE picture;
     the result lands in the Bin ("Crop of <source>") and as a picture card (`putBinAsset`, the Bin drop's door). No Crop card.
     (Live cause: cropOnCanvas results carry `tool:'edit', params.mode:'crop'` — not an ImageRecipe — so Recook took the canvas
     event and built `reframe-recook-<ts>` with toolKey edit, which the toolKey-based sweep missed.)
   - The on-open sweep (`retired-picture-tools.ts`) also takes every `reframe-recook-*` card; a swept card's own crop result
     (`croppedMediaKey`) that no card shows becomes a normal picture card. Same plain toast.
   - Coverage's button "Crop background" → **"Make background view"** (stale line: "background view out of date — press Make
     background view"); Bin Info's type "Reframe" (every canvas tool card's result) → **"Canvas tool"**.
2. **"Reframe"**: the AD's `addCanvasCard {kind:'reframe'}` made a crop-only card the hand can no longer make. **FIXED 2026-11-10:**
   the kind and its `aspect` param are gone; asking for it refuses toward cropOnCanvas / cropPicture / setShotFormat; setCanvasCard
   refuses a reframe-shell tool card (setToolCard). The canvas's internal `add('reframe')` door stays (no AD tool reaches it).
   Clip "Reframe" (clip-tools / model list: new aspect ratio for a video) is the makers' job name — kept.
3. **"Edit picture"**: the "+" pick adds an Edit card (result lands as a card wired from it); double-clicking the same picture card opens
   the editor straight, with no Edit card — two doors, two different landings.
4. **Sticky colour** is `useState` only (MuybridgeStickyNote.tsx:39) — never saved; a reload loses it.
5. Canvas menu **Merge / Matte / finishing / Grade** took no undo snapshot (every other Add did). Fixed in passing: the snapshot now
   lives INSIDE those handlers, so the menu and the AD door make the same one undo step.

## Counts

- Rows audited: 60.
- **HAS: 39** · **PARTIAL: 6** (Shot draft, Add to timeline, Image to Video, cable → New picture, Edit card's editor and a picture's
  double-click = the director's hands in the editor) · **NO DOOR: 12** · other: 3 (1 not verified, 1 hand bug, 1 view only).
- NO DOOR → **FIXED: 5** — readCanvas, Crop on canvas (cropOnCanvas), Edit picture card (addPictureToolCard edit), unwired tool
  cards (addToolCard unwired, 6 kinds), Export audio (exportShotAudio).
- NO DOOR → **NEXT: 7** — Reset (legacy), Reimagine/Restyle cards, Download take, tool-card version picker, Grade Exact, group
  collapse, Which frame. The AD-only "Reframe" card (bug 2 above): owner decided 2026-11-10 — removed.
