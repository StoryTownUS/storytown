# StoryTown — the Action Map (2026-10-18, v1.58)

**Rule (Alejandro):** the AD has exactly the app's own tools. One action, two doors: the button and the AD call
the **same function**. No AD-only copies. The MCP is **internal only** — our training/research space, never a door
for outside apps (`ad-outside.ts` `internalTools()` = every AD tool).

How to read the tables:
- **AD tool** — the name in `AD_TOOLS` (also the name on our internal MCP). `—` = the AD can't do this yet.
- **Same code?** ✅ the AD calls the button's own function · ⚠️ the AD has its own copy (fix listed below) ·
  — not applicable.
- **Costs** = asks the director first (`classification: 'costly'`).
- Keep this file updated in every PR that adds or changes a button or an AD tool.

---

## Getting around (header)

| Button | Function | AD tool | Same code? |
|---|---|---|---|
| Write / Visualize / Muybridge tabs | router navigation | `openSection` | ✅ same routes |
| Project name (rename) | `renameOpenProject` (`lib/project-actions.ts`) — header + Studio toolbar | `renameProject` (costs) | ✅ v1.58 |
| Format & Look (frame shape) | `useOutputAspect` store | `setFrameShape` | ✅ |
| Film look picker | look presets store | `listFilmLooks` / `setFilmLook` / `setLookPreset` | ✅ |
| Bin (Media Library), Settings, Search projects | UI only | — | — |

## Write (screenplay)

| Button | Function | AD tool | Same code? |
|---|---|---|---|
| Import screenplay | `importScreenplayFile` (`lib/screenplay-import.ts`) | `importScreenplay` (costs) | ✅ |
| Film Spell-Check (run / run again) | `storytown:run-film-check` event → the panel's own run | `runFilmCheck` (costs) | ✅ |
| Read the script / scenes | screenplay store | `readProject` | ✅ (scene-by-scene reading is on branch `feat/ad-recorder`) |
| Add scene / edit a shot's action | project store | `addScene` / `updateShotAction` | ✅ |
| Write a logline, Condense, Montage breakdown, Treatment, Beat sheet | their own panels | — | not exposed yet |
| Story concepts (generate / pick) | `generateStoryConcepts` (`hooks/use-generation-actions.ts`) | `generateConcepts` (costs) / `listConcepts` / `selectConcept` | ✅ v1.58 |
| Bring in documents (beat sheet, treatment, visual bible) | ingest paths | `classifyDocument` / `ingestBeatsheet` / `ingestDocument` / `ingestVisualBible` | ✅ same `/api/extract-document` path StoryChat uses |

## Visualize → Story Bible

| Button | Function | AD tool | Same code? |
|---|---|---|---|
| Add character / location / prop | `lib/bible-actions.ts` (`addCharacter`, `addLocation`, `addObject`, `bulkImportEntities`) | `addBibleCards` | ✅ |
| Card picture (generate / redo / change / surprise) | `makeBibleCardPicture` (`lib/bible-picture.ts`) | `makeBiblePicture` (costs) | ✅ |
| What's done / missing | project store | `bibleStatus` | ✅ |
| Remove a card | `removeCharacter` / `removeLocation` / `removeObject` | — | not exposed (live MCP has a test-only `deleteBibleCard`) |
| Reference photo, Compare, Department desk, looks board, sticky notes | their own components | — | not exposed yet |

## Visualize → Storyboard

| Button | Function | AD tool | Same code? |
|---|---|---|---|
| Make a shot's picture | `storytown:make-shot-picture` → the storyboard's own generator (uses the Bible pictures) | `makeShotPicture` (costs) | ✅ |
| Quick storyboard piece | the storyboard's own flow | `storyboardQuickPiece` (costs) | ✅ |
| Picture model menu | `useImageEngine` store (`resolveImageEngine`) | `listPictureModels` / `setPictureModel` | ✅ |
| Director style | pipeline UI store | `setDirectorStyle` | ✅ |

## The image tool (Image editor — Bible, Muybridge, Bin all open the same one)

| Tool | Function | AD tool | Same code? |
|---|---|---|---|
| Generate (describe) / Area edit (inpaint) | `makePicture` (`lib/image-make.ts`) → Studio Bridge | `generateImage` (costs) | ✅ since v1.51 |
| Recreate, Expand, Relight, Change, Angle, Coverage, Face, Extras, Remove background, Upscale, Crop, Adjust | inside `ImageEditLightbox.tsx` | — | not exposed yet |

## Muybridge — the timeline and shots

| Button | Function | AD tool | Same code? |
|---|---|---|---|
| (reading the timeline) | `buildTimelineSnapshot` via the editor's registered reader | `readTimeline` | ✅ |
| File → Import Timeline (XML / FCPXML) | the editor's own Import Timeline window | `importTimeline` | ✅ (opens the same window, pre-filled) |
| Bottom bar: Text to Video, Image to Video, First→Last Frame, Audio to Video, Text to Speech, Music, Sound Effects | `addSegmentAt` + the shot card's Make it (`use-segment-runner` `run`) | `makeSegment` (costs); `generateVideo` / `generateVoice` / `generateSfx` / `generateMusic` (costs) = a new shot at the end | ✅ |
| Shot Properties → Model | `seg.modelPick` | `listVideoEngines` / `setVideoEngine` | ✅ same ranked list |
| Shot sound → its own sound clip on the timeline | `insertGeneratedGapAsset({ createAudio })` | (part of `makeSegment`) | ✅ since v1.56 |
| Delete a shot (card, timeline, Properties) | `removeShot` | — | not exposed yet |
| Canvas Arrange (Row / Grid / Storyboard) | `cascadeLayout` (`lib/canvas-cascade.ts`) | — | not exposed yet |
| Playback, cut, trim, move, takes, tracks, undo | the editor's ~170 actions (`editor-actions.ts`) | — | not exposed yet (readTimeline only) |

### Clip right-click → "Change this shot"

| Tool | Runs on | Wired in the app | AD tool |
|---|---|---|---|
| New Take | your keys or your GPU | ✅ | `makeSegment` (re-run = new take) |
| Restyle / Reimagine (Video to Video) | fal (Luma Modify) | ✅ v1.52 | `changeClip` (costs) ✅ same function |
| Retake a Part, Extend, Replace Character, Voice Changer | paid service | ❌ not wired | — |
| Reframe, SDR to HDR | your keys or your GPU | ❌ not wired | — |
| Relight, Day to Night, Remove or Replace, Clean Plate, Water, Layout to Render, Upscale, Refine Details, Matte, Restore, Colorize, Deblur, Fix Compression, Lip-Sync, New Lines, Sound Effects | cloud GPU (LTX) | ❌ waits for the rented GPU | — |

### Other AD tools on Muybridge material

| AD tool | Does | Same code? |
|---|---|---|
| `lipsync` (costs) | make a picture/video speak an audio clip | ✅ v1.58 — `lipSync` (`lib/performance-actions.ts`), same as the shot panel's Talking head |
| `perfTransfer` (costs) | move a performance from one video onto a character | ✅ v1.58 — `transferPerformance` (`lib/performance-actions.ts`), same as the shot panel and the canvas Performance node |
| `setShotFormat` | set resolution, bitrate, and/or length of a shot | ✅ same as the Properties → Format panel (`useSegments.update`) |
| `cutMusicIntoShots` | split a music clip into one audio-to-video shot per storyboard picture | ✅ uses the same `addSegmentAt` + `setSegmentPicture` wiring as the bottom bar and shot Properties |

---

## No copies left (v1.58)

Every AD tool now calls the app's own function. The four that used to have their own code were moved into one
function each (the button and the AD both call it): rename → `renameOpenProject`, story concepts →
`generateStoryConcepts`, lip-sync → `lipSync`, performance transfer → `transferPerformance` (that one also had two
copies inside the app — shot panel and canvas node — now all three use it).
`src/__tests__/one-door.test.ts` fails if a second copy ever appears.

## Not exposed yet (candidates, in the order Alejandro is likely to want them)
Delete a shot · Arrange the canvas · cut/trim/move clips and takes · image tool's other tools (Upscale, Relight, Expand…) ·
Bible card delete / reference photo · Write: logline, condense.
