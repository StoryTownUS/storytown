# src/components/bible — the Story Bible (Visualize step 1)

Route `/bible` (`src/app/(pipeline)/bible/page.tsx`) renders `BibleStudio`. **The Story Bible is the only Bible** (owner
2026-11-10): it always opens (ReviewPage passes `storyBibleConcept(activeConcept, projectName)` — no "Create your story
first" lock). The Writer's Room "Characters & Places" tab is the writer's view of these same entries. Not owned by one lane: changes here are routed by Axon.

## Files
- `BibleStudio.tsx` card overlay = GenerationProgress by entry id (the fake % bar is gone); `generateOneImage` reports `bible:<entry id>` to the job list (as `src/lib/bible-picture.ts` does for the AD door).
- `BibleStudio.tsx` — the canvas of cards (characters, locations, props, notes), pan/zoom, card menus, the detail panel,
  the dock, and the floating panels below. Very large: add new UI as its own file and mount it with one line.
  The OPEN card (detail panel) is `bible-view-store` `openCardId` (t_3611f197): `setSelectedCard` is a thin wrapper over
  `openCard(id)`, so double-click and the AD's openBibleCard are one door. Never a local useState for it again.
- `lib/bible-new-entry.ts` — THE shape of a new character / location / prop (`newCharacterBible`, `newLocationBible`, `newPropBible`).
  BibleStudio's addChar / addLoc / addProp AND the Muybridge canvas's New character (vpb/bible-canvas.ts) build here — never fork it.
- Muybridge shows these same entries as canvas cards (vpb/BibleCardNode.tsx, by id) and a "Story Bible" tab in the Bin drawer.
- `MakeItsPicture.tsx` (REFERENCE PICTURES 2026-11-13) — the "Make its picture" link (→ lib/make-its-picture: this page, that
  entry, its picture tool open) + `NoPictureHold` (the no-picture red line + links) for the Make box and canvas cards.
  The picture-tool request is bible-view-store `pictureToolId` (BibleStudio's `editorRequest`), never local state.
- `BibleDock.tsx` — the dock toolbar (add cards, screenplay, mood board, deep extract, LoRAs). CSS `.bible-dock-wrapper` starts at left 196px
- `BiblePictureVersions.tsx` (BIBLE CARD VERSIONS, owner 2026-11-26) — under the Looks timeline (one mount line in renderLooksStrip): the image tool's OWN `image-editor/VersionsStrip` with the card's main-picture versions + the quiet "Used in N shots …" line (lib/bible-versions usedIn). A version click = bible-media `setBibleCardVersion` (the AD's setBiblePictureVersion too); a shot label opens that shot's picture in the Bin's Quick Look (`openBinQuickLook`). `BiblePictureVersionsView` is store-free.
- Mood Board → Visual Signature (BibleStudio's MoodBoard children): the chip tables + the write live in `lib/bible-look.ts` (`FILM_STOCKS`… `LOOK_CLEAR`, `setLookStyle`) — the chips, Start From, Clear and the AD's `setLookPreset` / `setLookRows` are ONE door (bible-page 2026-11-26). Door audit of this page: `docs/ad/bible-doors.md`.
  so the dock centres right of the zoom controls (`.bible-canvas-controls`, left 24 + 160 wide) and never covers them.
- `flipCardRoom.ts` (job 29, pure) — screen px → the zoomed flip card's CSS px: `readAppZoom(el)`, `toZoomedPx`, `freeRoomPx` (room left of a docked AD).
- `DeepExtractPanel.tsx` — Bible v2 two-pass extraction (floating, draggable).
- `ScreenplayViewer.tsx` — read-only screenplay beside the cards.
- Character entry (flip card): look paragraph (`CharacterProfileBlock`) + **Wardrobe** and **Inner life** (EditText →
- `CharacterVoiceLine.tsx` (S24, 2026-11-16) — the Voice line under Wardrobe / Inner life (a voice-only character too): house voice pick (▶ = the free sample in /public/voice-samples), Preview (PAID: their own line; the price only in the confirm), Keep; previews listed as ▶ takes. Calls lib/line-reads-run (same functions as the AD's pickCharacterVoice / previewVoice). Coverage's "Pick a voice for X" opens the card here (`openCard`).
  `bible-actions writeEntry`, the same fields Characters & Places edits). A background GROUP reads "Background group ·
  N people" (never a tier, H-RUN-19); the Cast header counts groups in "background".
- `CharacterProfile.tsx`, `DepartmentDesk.tsx`, `ContinuityStrip.tsx`, `FilmSpellCheckFlag.tsx` — card details / helpers.
- `BackgroundCastPanel.tsx` (Coverage C10) — the "Background" section, top-left, folded by default: each background group's
  name, headcount, look, a collapsible seat list; "Feature" on a seat (name + prop) promotes it; "Back to group" demotes;
  "Add group", "Add seats". `BackgroundCastView` = plain props (tests render it); the default export connects the store.
  Buttons call `components/coverage/background-actions.ts` — the SAME functions as the AD tools. Pure data: `lib/background-cast.ts`.
  C12: seats fold by SECTION; "Break apart" per section → small person cards (portrait, editable look, Picture, Feature).
  The group's own Bible picture stays the background layer; a card picture = the Bible picture route, saved via putMediaToBin.
  Job 18: the box IS the **Cast panel** — header `Cast · N principal · N supporting · N background`, three folders
  (`▾ Principal · 3`). Folder open = tier shown on the board: open/closed is `bible-view-store` hiddenTiers (toggleTier),
  no own state. Click a name = pick (Shift/Ctrl adds), right-click a picked name → Principal/Supporting/Background;
  folder right-click → "Pick everyone in …". The groups block above lives inside the Background folder, unchanged.
- `cast-folders.ts` (Job 18, pure, store-free) — `castFolders(entities, spoken)` → people by tier (no crowds, by name,
  ids from the entity); `moveCast(ids, tier, set = setCastTier)` → `{ moved, failed }` (never stops at a miss);
  `moveReport` → "2 of 3 moved — reason". The panel AND the AD `setCastTier` (`names: [..]`) both run moveCast.
- (`LocationSidesPanel.tsx` REMOVED, t_673ac818 — the 4 side pictures are retired; old saved side pictures stay in the Bin, unused.)
- `LocationSetLine.tsx` (t_b58d8805) — the "Build 3D set" line, shown right under a location's Main picture in BibleStudio's Looks timeline via `MainPictureSetLine` (locations only; wraps to the 150px card; t_9d12e52e moved it out of LocationSidesPanel): Build 3D set + "Sends: North, South, East" / building status / "3D set ready · Open in Marble · Rebuild" (askConfirm first) / failed in red. `LocationSetLineView` is store-free. Calls `components/coverage/location-set-actions.ts` buildLocationSet (same as AD buildLocationSet3D); on mount resumeLocationSetBuilds(). No cost on the button (Settings → Usage only).

## Traps
- versions strip lives under the main picture for every kind — never inside renderLooksStrip (characters don't render it). One `<BiblePictureVersions>` per card branch (char / loc / prop); lock: `bible-card-versions-every-kind.test.tsx`.
- BIBLE CARD VERSIONS: the strip is `image-editor/VersionsStrip` — never copy its markup here. The Main picture click's image tool (`lightboxUrl` editor) saves through `persistBibleImage` (it used to set an in-memory imageUrl only — lost on reload); a LOOK picture opened there still lands as the MAIN picture (old behaviour, now a version you can go back from). Looks have no versions yet. The `.iel-*` colours come from `.bdp-versions` (ImageEditLightbox.css) — outside `.iel-app` they are undefined.
- KLOTHO-A/A2: an off-screen character card (character-kind `offScreenKind`) hides Wardrobe, ContinuityStrip and the desks; the face slot + CastRefs hide only for 'voice' / 'mentioned' (`noFace`) — a photo-only person keeps them (the photo needs the face). Voice line and Inner life stay. The "On screen" / "Off screen" button = bible-actions `setOnScreen` (by id). The board card says "Voice only" / "In a photo only" / "Mentioned only" instead of a tier; the Cast panel lists them under one "Off screen" heading with their kind (`castFolders(…, scenes).voices[].kind`).
- Drop-downs here are `StSelect` (`@/components/ui/select`, native-like props) — never a native `<select>`, and never a menu look (bg / corners / font) at the call site: the look is st-design.css "ONE MENU LOOK" (lock `one-menu-look-lock.test.ts`).
- Pictures are made only here. Characters & Places opens an entry here (`openCard(id)` + navigate); never add a
  picture-making button to it.
- `/api/bible-auto-roll` sends a character's `profileText` (the look paragraph) as the identity when set; the old
  hair/features/personality pieces only when it is empty. Don't add a second look field the route doesn't read.
- Light theme: the dock hover tips and the hovered dock-button label are hard-coded `#fff` (bible-studio.css), but their `--tc-bg-*` fills turn light. The fix is the light-only overrides at the end of bible-studio.css; never add more `#fff` text on a `--tc-bg-*` fill.
- BRIDGE-S3 (2026-11-06): `BibleStudio.tsx`'s `resolveProvider()` no longer hand-picks
  nano-banana/fal-nano-banana by which key is set — it always returns `{providerId:null,
  modelId:null}` now, so `generateOneImage`/`generateAllImages` send NO `preferredProvider` and
  `/api/bible-auto-roll`'s own `route()` call decides. Both callers gate first with
  `canRun('text-to-image', buildKeyBag(getProviderConfig()))` and show
  `missingKeyMessage(...)` instead of a hand-written "need a Google or fal key" toast.
- `analyze-location-image` fetch (BRIDGE-S1d, t_e9a464a6): sends `llmKeys: getLLMKeyBag()`
  (`@/lib/llm/llm-keys-client`), never a single `openaiKey` field — the route reads the whole
  bag via `llmKeysFromBody` (BRIDGE-S1a) so any LLM provider key works, not just OpenAI's.
- The flip card (`.bdp-panel.bdp-flip`) sits INSIDE the app zoom (`.pipeline-zoom-wrapper`, CSS `zoom: --app-zoom`). Screen px
  (100vw, innerWidth, clientX, getBoundingClientRect, `--ad-dock-w`) must be divided by `--app-zoom` before they are used as
  the card's CSS px — use `flipCardRoom.ts` (readAppZoom / toZoomedPx / freeRoomPx) in JS, `/ var(--app-zoom, 1)` in CSS (job 29).
- `renderToStaticMarkup` of a store-reading component (e.g. `LocationSetLine`) uses zustand's server snapshot (initial state, no project) → renders empty. Test the store-free `*View` instead.
- The studio root pans on mousedown and zooms on wheel: a floating panel must stop those events (BackgroundCastPanel does).
- A background group IS a character card (`castKind: 'background-group'`), so its reference picture is the normal card picture
  (media.imageRef → MediaKey). Never add a second picture path or save a `blob:` URL.
- Deleting a featured character leaves its seat's `featuredId` pointing at nothing: it reads as a free seat (can be featured again).
- Errors in the Background section show inline AND in the bell (appToast.error) — never a silent catch.
- Cast folders: never give a folder its own open/closed state — open MUST equal "tier not in hiddenTiers", or the
  panel and the board disagree. A crowd (background group) has no tier: castFolders skips it; setCastTier refuses it.
- The Cast header is ONE string (`Cast · …`), now the chip's hover `title`; the chip shows `Cast · N · M off screen` (owner 2026-11-20)
  and opens ui/popover. A nested span splits the string and HTML tests stop matching.
- Popovers here (Cast, LoRAs) pass `portal={typeof document !== 'undefined'}`: a portal has no static markup, and the tests render
  with renderToStaticMarkup. React events still bubble through the portal → keep `stop` on PopoverContent (the studio pans on mousedown).
- `position: fixed` inside a Radix popover is relative to its transformed wrapper: the Cast right-click menu is portaled to body.
- Never bring a "Sides" section back under the Main picture (owner 10-31: "the idea of the four walls is gone"). Old `media.sideRefs` / `sideWords` stay saved, unread — never delete them.
- The open card lives in memory (bible-view-store, not saved). A full page load to /bible (the AD's live test bridge does
  `window.location.href`) starts empty, so openBibleCard also writes the one-shot `st-open-bible-card` hand-off — but only
  when the Bible is NOT already on screen (a leftover key would reopen the card on the next visit).
- 3D set (t_b58d8805): never save a World Labs signed address (storage.googleapis…X-Goog) — download through /api/proxy-media and save MediaKeys. The old `buildWorldForLoc` in BibleStudio was dead code and is deleted; don't revive it.
- The card-picture refresh (BibleStudio, on mount) goes through `media-url-cache` `resolveMediaUrl` (same picture = same URL), resolves all cards in parallel, and writes ONLY cards whose URL changed. Never one `getMediaUrl` + store write per card (fresh blob each visit + a write storm).
- `BibleDetailPanel` is private to BibleStudio and wired to page state (generating set, lightbox, look editor): it can't be mounted on
  the Muybridge canvas without surgery — the canvas card edits name / look / wardrobe through the same bible-actions update*.
- `TrainActorLine.tsx` (Training Studio, 2026-11-12): "Train this actor" under a CHARACTER's Main picture (BibleStudio, next to `MainPictureSetLine`) → `/training?entity=<id>&kind=actor`. Pro only (Free sees it grayed with the reason); shows the last kept version.
- `ProjectLorasPanel.tsx` (PROJECT LoRAs, owner 2026-11-19, docs/ad/project-loras.md) — the Story Bible's "LoRAs" group. Default export =
  `ProjectLorasDockButton`: a BibleDock button ("LoRAs · N") opening ui/popover ABOVE the dock (owner 2026-11-20; was a floating box over
  the zoom controls). Each 'lora' entry = name, what it learned, trigger, Version (kept versions, the one in use), "Not on your GPU yet ·
  Install it", "Use on new shots" (Off · All GPU shots · GPU shots in scene N), Train / Train more (→ `/training?entity=<id>&kind=<learns>`),
  "+ New LoRA" (opens `TrainKindMenu` in an app dialog → creates → the studio). `ProjectLorasView` = store-free (tests); `ProjectLorasList`
  = connected (also Settings → Training). Buttons call lib/project-lora — the AD's newProjectLora / setProjectLora / openTraining call the same.
  Free: read-only + `LORA_PRO_LINE`.
- `TrainKindMenu.tsx` (owner 2026-11-19) — "What do you want to train?": Lightricks' kinds as big cards (lib/training/lora-kinds.ts) →
  a form with ONLY that kind's fields → `onCreate` (= `createProjectLora`). Voice / Sound and Control: `COMING_NEXT`, nothing made.
  Store-free. Lock `train-kind-menu.test.tsx`.
- `TrainKindHost.tsx` (owner 2026-11-20) — the menu opened from OUTSIDE the page: `openTrainKindMenu()` + ONE `<TrainKindHost/>` in
  (pipeline)/layout.tsx (the confirm-host pattern). Settings → Training "+ New LoRA" closes Settings and calls it (`ProjectLorasList onAdd`).
  `useCreateProjectLora` (ProjectLorasPanel) = the one "Add and train". Lock `train-kind-menu-front.test.tsx`.
- Trap: a `ui/dialog` opened from inside Settings sits at `--z-modal` (10000) BEHIND the Settings window (`--z-system` 100000) and dies
  when Settings closes. Close Settings + open from a host outside it; dialog z = confirm-host's `z-[2000000]`.
- Trap: a 'lora' entry is NOT a card on this board (BibleStudio draws characters / places / props from the concept) and never a cast
  member; the name finder (`findBibleCard`) skips it, so "Orchestra" the background group and "Orchestra" the LoRA never collide.
- (bible-page) The card's name, On screen / Off screen and a place's Time of Day / Atmosphere have AD doors that call the SAME bible-actions functions (`ad-bible-doors.ts`; lock `bible-page-lock.test.ts` pins the handler text) — change a handler there and the lock tells you which tool to move with it.
- (bible-durable-fix 2026-11-26) Location Extras and prop Visual Details / Significance / Current State are BibleEntity fields (`extras`, `visualDetails`, `significance`, `currentState`) written by `bible-actions.updateLocation` / `updateObject` AND the legacy `bible-store` update*Bible (both must carry a new field, or the box vanishes again) and read back by `project-bible-adapter`. The prop reference photo = putMediaToBin + `MediaKey.bibleReference` → `media.referenceRef` (updateObject refuses a data:/blob:). Lock `bible-durable-save-lock.test.ts`.
