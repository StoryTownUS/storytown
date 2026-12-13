# views/editor — LTX editor (Story Town fork)

The NLE: timeline panel, program monitor, assets panel, tools, transport (playback).

## X-Ray system: `editing-timeline` — Video editor (LTX) & finishing
This folder is part of the X-Ray system "Video editor (LTX) & finishing" (the map in `xray/systems.json` on the `xray` branch, which also holds its live/unused evidence).
- Also in this system: `src/app/ltx-editor/`, `src/lib/finish/`, `src/app/api/stitch-video/`, 23 single files or name groups in `src/hooks/`, `src/constants/`, `src/types/`, `src/`, `src/stores/`.
- Imports most from: Muybridge canvas, App shell, navigation & shared helpers, Projects & saving, Media vault (Bin). Imported most by: Muybridge canvas, Projects & saving, Media vault (Bin), AI hub (Studio Bridge) (static imports, `xray/reports/imports.json`).
- Entry points: `/api/stitch-video`, `/ltx-editor`.

## Where playback time lives

- `playbackTimeRef` (owned by `VideoEditor.tsx`) is **authoritative while playing**.
- `session.transport.currentTime` (store) is the **paused / committed** time. During
  playback it is FROZEN (it is only written when play stops) — see Traps.
- Per-frame DOM work hangs off `playbackTimeSubscriberRef` (also owned by
  `VideoEditor.tsx`): the engine calls every registered sink once per rAF with the
  authoritative time. One rAF loop drives the whole editor.

Playback-time readers, and which one each uses:

| Component | Reads | Why |
|---|---|---|
| `usePlaybackEngine.ts` | writes `playbackTimeRef`, calls sinks | owns the rAF loop |
| `ProgramMonitor.tsx` | sink → `renderFrame(time)`; `currentTime` frozen | frames + timecode, DOM only |
| `VideoEditorTimelineEditingPanel.tsx` | sink → playhead + timecode; `currentTime` frozen | 3,584 lines — must never re-render on time |
| `VideoEditor.tsx` | `currentTime` frozen; `playbackTimeRef` in callbacks | parent of everything |
| `usePlaybackAudioSync.ts` | `playbackTimeRef.current` in its loop; `currentTime` frozen | audio driven from the loop |
| `buildMenuDefinitions.ts` | never time: items with a key run the key (`runKey`) | menu is in VideoEditor's render path |
| `useEditorKeyboard.ts` | `playbackTimeRef` (prev/next edit, Add Edit while playing) | imperative commands (J/K/L, step) |

## Files (one line each)

- `VideoEditor.tsx` (views/) — the screen; owns the store, `playbackTimeRef`, the sink list, layout, and the top-level wiring.
- `editor-store.tsx` — zustand context store; `useEditorStore`, `useEditorActions`, `useEditorGetState`.
- `editor-state.ts` — `EditorState` types + `createInitialEditorState(editorModel, layout)`.
- `editor-actions.ts` — every state transition (pure `(state, ...args) => state`). Clipboard: `copySelection(state, from)` stamps `clipboard.from` 'copy'|'cut'; `pasteSelection` = a MOVE (original ids + links between pasted clips kept) when `from==='cut'` and none of its clip ids is on the timeline, else new ids, no links.
- `editor-selectors.ts` — store readers, incl. `selectCurrentTime` / `selectCurrentTimeFreezeWhilePlaying`.
  LENGTH = FILE (2026-11-13): `selectClipMaxDurationFromAssets` = THE max for every trim door — (shown take's file − trims) / speed
  via `clipFileSeconds`; video + sound only (stills/text/adjustment = Infinity); unknown length = the clip's own length (only shorter).
- `clip-length.ts` — pure length-lock rules (no store, no `@/`): `isLengthLockedClip`, `clipFileSecondsFromAsset` (take's own
  `duration`; take 1 may borrow `asset.duration`, other takes never), `clipEarliestStart`, `trimLeftEdgeTo` (THE start-edge trim:
  drag normal/ripple + `resizeClip`), `fitClipsToFiles` (shorten over-long clips; `applyGeneratedTake`/`setClipTakeIndex`/
  `deleteAssetTake` run it in the same step; the load repair is `components/vpb/ltx/clip-length-check.ts`). Lock: `clip-length-lock.test.ts`.
  LINKED SOUND (2026-11-13): `refitSquishedLinkedSound` (a linked same-file sound squished to 0.5 s and starting with its video
  gets the video's range — load repair only, judged once per clip id) + `linkedTrimBlockWords` (the Bell line when a partner
  freezes a linked trim). `video-editor-utils.ts` `groupTrimBlocker(params)` = which member froze a group trim at zero.
- `editor-project-bridging.ts` — EditorState ⇄ project model mapping.
- `usePlaybackEngine.ts` — transport clock: rAF loop, play/stop, time sinks.
- `ProgramMonitor.tsx` — the preview: video pool, compositing, frame render, monitor timecode.
  StoryTown 100% VIEW (2026-12-08): a "100%" button beside Fit = the shown clip at real pixels (`@/lib/real-pixels`, the clip's asset pixels via `selectClipDimensionsFromAssets`), label "W × H · 100%"; Fit / wheel / a dropdown pick leave it. No key: Premiere has no default monitor-100% key.
  Vendor change (bin-facts-fix 2026-12-08): the Fit dropdown's "100%" entry (1× the FITTED frame) is removed — ONE 100% = real pixels.
  Seamless cut: at a cut the outgoing pool video is HELD (`heldPoolPathRef`, paused, opacity 1 underneath) and the incoming stays
  opacity 0 until `readyState >= 2 && !seeking`; the held path stays in the pool until then.
- `preroll.ts` — `clipsToPreload(clips, time, windowSec)`: video clips (by id, ANY track) starting in (time, time+window] — what
  ProgramMonitor pre-loads and parks on their first frame (seamless cuts, owner 2026-11-13; lock `seamless-cut-lock.test.ts`).
- `VideoEditorTimelineEditingPanel.tsx` — timeline: ruler, tracks, clips, playhead, timeline timecode.
- `timeline-window.ts` (open-speed 2026-11-13) — `windowFor(scrollLeft, viewportPx, pps)` (half-screen buckets, ≥ ½ screen
  overscan each side), `inWindow(items, win, span, keep)`, `useTimeWindow(ref, pps)`. The panel draws `shownClips` /
  `shownCutPoints` / `shownGaps` / ruler ticks and passes `timeWin` to `SegmentLayer`; selected / dragged / trimmed /
  slipped clips are always kept. Lock: `src/__tests__/open-speed-lock.test.tsx`.
- `track-label.ts` — DISPLAY-ONLY header labels: `trackLabel(track, tracks)` shows "Storyline" for the FIRST video track (by kind+order, not array index) when its name is the default `V<n>` pattern; stored `track.name` is never changed (V1 stays V1 for the saved project/AD/exports).
- `VideoEditorTimelineControlPanel.tsx` / `ToolsPanel.tsx` — transport bar + toolbar.
- `VideoEditorAssetsPanel.tsx` / `VideoEditorSourceMonitor.tsx` — media bin + source viewer.
- `ClipPropertiesPanel.tsx` / `SubtitlePropertiesPanel.tsx` / `EffectsBrowser.tsx` — property drawers.
- `PropertiesBar.tsx` — the full-height Properties side bar (left of canvas + timeline, pushes them). Toggle =
  `session.ui.showPropertiesPanel`; width = layout `rightPanelWidth` (`clampPropsWidth`, 300–560), saved on drag release.
- LINKED MOVE + WIRE (v1.88): a sound-linked shot (`isSoundLinked`) and its sound piece move together both ways —
  SegmentLayer drags the piece (DOM preview, one setClips on drop); useTimelineDrag slides linked shots via
  bridge `shiftShots`. SegmentLayer draws a green wire `[data-wire-shot]` from each linked shot to its piece.
- `SegmentLayer.tsx` — Story Town shot segments drawn over the tracks; click = select (replace) + open,
  BOX UNDER A CLIP (2026-11-13): a box overlapping a placed clip on its track (`boxOverClip`, src/lib/segments.ts) takes NO mouse
  (pointer-events none, 50% opacity, `data-under-clip`) — the clip owns its grip and edges; still selectable by marquee/Ctrl+A/Delete.
  Edge drags = `boxEdgeDrag` inside `boxFreeSpan` (left drag keeps the end), length = `lockedDurationOf` (segment-store, LENGTH LOCK,
  no toast). An unlinked box dropped on a clip goes back + Bell.
  Shift/Ctrl-click = toggle; selected box carries a white ring. Renders the shot's FIRST FRAME
  (`seg.firstKey`, `FirstFrameThumb` → `getMediaUrl`; `blob:`/unresolved keys render nothing).
  KEYFRAME MARKERS (KF-4, 2026-10-22): a shot with `seg.keyframes` (job `keyframes`) draws one marker per
  picture ON its own box — a thin amber tick + a 16 px thumb (`KeyframeMarkers`/`MarkerThumb`, both here).
  Drag a marker = its time (`keyframeAtFromPx`, snapped 1/24 s); the DOM previews, ONE `update()` write on
  release (one undo step). `setKeyframe` owns the neighbour/edge bounds — the drag only says WHERE.
  Hover shows "2 · 3.3s"; right-click a marker → `onMenu(seg,x,y,keyframeKey)` → TrackRulerMenu's
  "Remove this keyframe". Drop a picture (Bin) on the box → add at the drop time (max 10 → Bell).
- `useTimelineDrag.ts` — drag/trim/resize gesture handling; the marquee also selects shot BOXES it touches.
- `segment-selection-bridge.ts` — the ONE seam to Story Town's segment selection: `registerSegmentSelection()`
  from `src/components/vpb/ltx/MuybridgeCanvasBridge.tsx`. Unregistered = no boxes (safe no-op).
- `video-editor-utils.ts` — `formatTime`, layout defaults, small pure helpers. `commitClipMove(clips, targets, movedIds)` = the clip DRAG's mouseup commit (positions + `resolveOverlaps`); the AD door's `move` calls it too.
- `premiere-edits.ts` — ripple/roll/slip/slide edit commands + `CLIP_SPEEDS` / `clipAtSpeed(clip, speed, maxDur)` (THE Speed rule: clip menu single + multi, Properties slider, AD `setClipSpeed`).
- `timeline-undo.ts` — `undoTimelineEdit(getState, actions)` → `'undone' | 'nothing' | 'canvas-newer'`: THE timeline Ctrl+Z (create-shots undo, shot-delete undo, app-wide undo order). ONE action, TWO doors: `edit.undo` key + AD `undoEdit`.
- `ClipContextMenu.tsx` single-clip layout = CLIP MENU v4 (Story Town edit, owner GO 2026-12-11): Take (`StoryTownTakeRow`) alone at the top, Edit (Copy · Paste · Copy+ · Split · Replace) / Speed / Clip (… Flip H · Flip V) button rows (`ToolButton`) + "Label" dots under Clip, AI side folders, File folder (`MenuFolder`), Delete (`deleteTimelineItems`, = Del key) · Ripple Delete side by side. Cut lives on its key only. The clip right-click stores `atTime` (timeline s under the click) in `ClipContextMenuState` → `StoryTownClipTools clickTime` → `frameTimeInClip` ("Use this frame" = playhead on the clip, else the click point). Multi-clip + background menus = upstream shape. Lock `clip-menu-short-lock`.
- `ClipContextMenu.tsx` / `AssetContextMenu.tsx` / `TakeContextMenu.tsx` / `TrackRulerMenu.tsx` — right-click menus (all announce on `menu-bus`); `buildMenuDefinitions.ts` — top menu bar.
  `TrackRulerMenu`'s `st-sel-item` row is the ONE menu look; a KF-4 marker right-click hands the menu a
  `keyframeKey` (same `kind:'segment'` state) and the menu then reads THAT picture — "Remove this keyframe".
- `useEditorKeyboard.ts` — keyboard command routing. MENUS = KEYS (2026-11-29): the switch is `run(action, e | null)` and the hook
  RETURNS `(action) => run(action, null)` (`RunEditorKey`); VideoEditor hands it to `buildMenuDefinitions` as `runKey`. Every top-menu
  item that shows a key calls `p.runKey('<that id>')` — one body, two doors. `e === null` = the menu: Undo with a newer canvas step →
  `undoNewest()` (no canvas key listener answers a click). Speed (no key) = `clipAtSpeed`; Link Audio = `premiere-edits`
  `audioLinkCandidates` + `linkAudioPartners` (the right-click's, lifted). Lock `menus-one-action-lock.test.tsx`.
- "Add to Timeline" in the Assets / take menus = `VideoEditorAssetsPanel` `addClipToTimeline(asset)` → `overwriteAtPlayhead`
  (components/vpb/ltx — the Bin's / a card's door: V1 / A1 at the playhead, toast says where).
- `timeline-delete.ts` — `deleteTimelineItems(getState, actions, {clipIds, shotIds, keepLinks})`: THE timeline delete (Premiere link rule: linked shot + sound go together, `keepLinks` = Alt; locked tracks skipped; leaves the gap) + the shot-undo stack (`pushShotUndo(segs, depth, pushed, marked?)` / `popShotUndo(depth)`; `marked` = a shot-only step that marked 'timeline' itself — undo unmarks it, clip-relink). ONE action, TWO doors: the Delete key (useEditorKeyboard) and the AD (`deleteFromTimeline`, via muybridge-handle `registerTimelineDeleter`). Never copy its body back into the key handler. Also `rippleDeleteTimelineItems(getState, actions, ids)` → `{deletedClipIds, lockedClipIds}`: THE Ripple Delete (`rippleDeleteClips`, one `setTimelineClips` step) — `edit.rippleDelete` key + AD `rippleDelete`.
- `VideoEditorTimelineEditingPanel.tsx` also registers the AD's gap door (`registerGapCloser` → its own `closeGap`).
- `close-gap.ts` — the PURE Delete-gap planner `planCloseGap(clips, segments, gap, linkedOf)` → `{ok:true, clips, segmentMoves}` | `{ok:false, reason}` (t_c11f8c70). Slides only clips ON the gap's track at/after `gap.endTime`, drags each slid clip's LINKED partner (any track: a shot's own sound, or its video), moves the shot boxes (`segmentMoves`, by id), and REFUSES with a reason if a slide would land on a clip that stays put. No `@/…` import (vendor fork). `closeGap` feeds it the links and applies the result; a refusal toasts (`useToastStore`) — never a silent no-op.
- `shot-undo.ts` — undo stack for "Create shots" operations (t_c68976c0): tracks newly created shot IDs to remove and snapshots of re-linked shots to restore on Ctrl+Z.
- `useSubtitleImportExport.ts` / `useEditorMediaImport.ts` — I/O. `useTimelineXmlExport.ts` — `handleExportTimelineXml(opts?)` = THE
  Premiere / DaVinci package (`@/components/vpb/ltx/edit-package` exportEditPackage); File menu, ExportModal Package and the AD door call it.
  Ctrl+Z (`edit.undo`) marks the key event answered (`answerUndoKey`) so the canvas listener stands down.
- `useRegeneration.ts` / `GapGenerationModal.tsx` — shot regeneration + gap generation.
- `shot-undo.ts` — Ctrl+Z after "Create shots": removes the new shots (removeIds) and puts re-linked shots back to their BEFORE state.

## Undo history
- `editor-store.tsx`: every `setStateWithHistory` write = one undo step (`recordHistoryStep`).
- Gestures (drag/trim/roll/slip/slide/lasso) wrap in `beginHistoryGesture()` (mousedown) / `endHistoryGesture()` (mouseup, blur, unmount) → writes inside push nothing; end pushes ONE step.
- **Shot deletes** (Ctrl+Z after deleting a shot): `shotUndo` stack in `useEditorKeyboard.ts` — snapshot BEFORE delete; restore on undo.
- **"Create shots"** (Ctrl+Z after creating shots from sound): `shot-undo.ts` — tracks newly created shot IDs to remove and snapshots of re-linked shots to restore (t_c68976c0).
- Ctrl+wheel zoom anchors the time under the mouse; scroll is applied in `useLayoutEffect` (before paint).

## Traps
- A top-menu item NEVER calls a store action its key doesn't (menus-one-action 2026-11-29): Undo was `actions.undo()` (skipped the
  shot undo + the one undo order), Delete skipped linked sound + shot boxes, Speed ran past the file. Give it the key: `runKey(id)`.
- No `confirm()` / `prompt()` in the editor — `askConfirm` / `askText` (components/ui/confirm-host); the grey box freezes the page.
- Story Town rehearsal 4 (2026-11-28): a clip can be switched OFF (`clip.enabled === false`, clip menu Enable / Disable) — every "does this clip play" check uses `clipIsOn(clip, tracks)` (`types/project-model.ts`), never the track flag alone.
- StoryTown merge-over (2026-11-27): `VideoEditorTimelineEditingPanel` shows a "Preview" tag (`data-preview-tag`) on a clip whose SHOWN take `isPreviewTake` (MASTER_KEY or MERGE_RECIPE_KEY, ltx-gpu-tools) — the export ships its master.
- StoryTown cutout-as-take: see-through is per TAKE (`AssetTake.hasAlpha`); `clipShowsAlpha(assets, clip)` (editor-selectors) reads the SHOWN take of the LIVE asset; `getCompositingStack` takes `assets` (the monitor passes `cache.assets`).
- Story Town F-10 (2026-11-23): `ProgramMonitor` holds the old frame when a clip keeps its id but its FILE changes; `monitor-held-frame.ts` `releaseHeldFrame` un-holds it on the new video's canplay/seeked (paused, no later render happened → the old clip stayed until reload).
- Story Town edits (2026-11-23): `buildMenuDefinitions` Sequence → "Finish the Film..." (Muybridge only) fires 'st:finish-film'; `VideoEditorTimelineEditingPanel` shows a Finished clip's "not finished — …" line (`useFinishMarks`). `duplicateTimeline` is CALLED by finish-film, never forked.
- Drop-downs here are `StSelect` (`@/components/ui/select`, native-like props) — never a native `<select>`, and never a menu look (bg / corners / font) at the call site: the look is st-design.css "ONE MENU LOOK" (lock `one-menu-look-lock.test.ts`).
- **The timeline draws only what's on screen (open-speed 2026-11-13).** Never `{clips.map(` / `{cutPoints.map(` /
  `{timelineGaps.map(` in the JSX — map the `shown*` lists. A clip that isn't drawn has NO DOM node: code that needs a clip
  reads STATE; only the drag previews (useTimelineDrag, SegmentLayer ride) look nodes up, and they're of kept clips.
  `useTimeWindow` must stay declared AFTER the zoom re-anchor layout effect (it measures the corrected scrollLeft).
- Never read layout in render (`trackContainerRef.current.scrollLeft` in JSX forced a whole-page layout per render,
  ~2.5 s of a 1000-clip open) — the playhead uses `lastScrollLeftRef`, set by `syncPlayheadPosition`.
- `assetById` (one Map per `assets`) — never `assets.find` per clip per render.
- `insertGeneratedGapAsset` re-places an asset already in the Bin (same id) without adding it again (StoryTown 2026-11-13:
  a first take put back) — never prepend a second copy of an asset id.
- **`duplicateClips` copies a clip's linked pieces too and links copies only to copies (StoryTown H-RUN-47).** Spreading `...clip` kept the ORIGINAL's `linkedClipIds`, so trimming a copy trimmed the owner's sound.
- clip-move (2026-11-10): a CUT + PASTE must keep clip ids (the shot card finds its clip by `seg.clipId`); a new id = the card says "not made" and the heal makes a second card. Never re-mint ids in `pasteSelection` for a cut's first paste. The clip drag commits ONLY through `commitClipMove` + `shiftLinkedShots` (segment-selection-bridge) — `editor-actions.ts` `moveClips` is NOT the drag's function (only `slideClip` uses it).
- `overflow: hidden` / `overflow-x: hidden` is still a SCROLL container: a too-wide row in the Properties bar let focus
  scroll it sideways and cut every row on the LEFT ("odel"). The shell is `overflow: clip`, the inner column's children
  are held to its width and clip (st-design.css); don't put back a width-growing `1fr` grid column or a fixed min-width.
- Properties lives in `PropertiesBar` (VideoEditor), NOT in `VideoEditorTimelineEditingPanel` — the old 300px timeline
  drawer + its `propertiesContent` prop are gone. `rightPanelWidth` now means the bar's width (no right column exists).
  The bar stops plain keys bubbling to the window shortcuts; Ctrl/⌘ combos + Esc pass (one undo order).
- AD-DOOR-3: `editor-actions.ts` `buildSourceRequestClips` is EXPORTED — the AD's Overwrite ask plans with it (media-export-door `planPlaceAsset`); `VideoEditor.tsx` registers the AD's media/export door (`registerMediaExportDoor`). Don't re-type the Insert/Overwrite landing rule elsewhere.
- AD-DOOR-2: the AD's timeline edits go through `components/vpb/ltx/timeline-edit-door.ts` — key/menu logic it needs must be EXPORTED here (undo → timeline-undo, ripple → timeline-delete, speed → premiere-edits `clipAtSpeed`, trim → video-editor-utils `computeGroupTrim`), never re-typed there. Track lock/mute/delete buttons call `actions.toggleTrackLock/toggleTrackMute/deleteTrack(id)` (one undo step, by id) — don't go back to `setTracks(tracks.map(...))`.
- `editor-selectors.ts`'s `selectClipPathFromAssets(assets, clip)` is also used OUTSIDE this folder by
  `src/components/vpb/ltx/web-export-input.ts` (Muybridge 6b, web export) to resolve a clip's fallback
  path exactly like the desktop ffmpeg export does — changing its signature or the "live active take"
  behaviour breaks that caller too, not just `ExportModal.tsx`'s own desktop path.
- Clip boxes must NOT animate left/width (`transition-colors`, never `transition-all`): scroll jumps instantly on zoom while a 150 ms slide drags clips behind = the 'overcompensate then snap' bug.
- Never write the store per mousemove — preview in the DOM (dragPreviewRef / resize preview + rAF), commit ONCE on mouseup.
- **Waveforms/strips are pinned to SOURCE time** (width from `pixelsPerSecond`, offset
  `−trimStart / speed × pps`), never stretched to the clip box — a stretched canvas squishes
  on trim and lags a frame on zoom. The rule lives in
  `components/audio-waveform-geometry.ts`; a LEFT-edge trim must move the layer's `left` in
  the same rAF as the box (`resizePreviewFor(..., waveformLeftPx)`).
- Every store write is an undo step — wrap any multi-move gesture in begin/endHistoryGesture.
- Apply zoom/scroll corrections in useLayoutEffect, never useEffect (one painted frame = a visible jump).
- **Shot boxes (SegmentLayer) are NOT clips: their selection lives in `segment-store.selectedIds`;
  Ctrl+A, the marquee and Delete must cover BOTH; delete goes through `removeShot()`** (t_134bc6b6).
  Vendor code cannot import `@/…` — go through `segment-selection-bridge.ts`, registered by
  `MuybridgeCanvasBridge.tsx`. Nothing registered = every bridge call is a safe no-op.
- **"Create shots" undo (t_c68976c0): never capture snapshots AFTER updating linked shots — the
  snapshot must be the pre-create state. `VideoEditor.tsx` captures `linked` shots BEFORE
  calling `seg.add()` for `made` shots, then pushes the undo entry after all shots are created.**
- **Delete-gap closes on ITS track only** (t_c11f8c70): `planCloseGap` slides clips on `gap.trackIndex` at/after
  `gap.endTime`, never every track (the shipped bug). A slid clip drags its linked partner across tracks; UNLINKED
  music does NOT move. Shot boxes (segments) move with their clip — same amount, by id — or the box is left behind
  its video. A slide that would overlap a clip that stays put is REFUSED with a reason (toast), never a silent no-op.
- A drag-box (lasso) must NEVER stick: `handleMouseMove` finishes it when `e.buttons === 0`, and Esc
  / window `blur` cancel the RECTANGLE only (Esc's deselect is the keyboard hook's own job).

- **Never subscribe a big component to `selectCurrentTime`** — during playback it updates
  4×/s and re-renders everything. Read `playbackTimeRef` (or a time sink) instead.
  `selectCurrentTimeFreezeWhilePlaying` exists for the exceptions: it is the same value,
  but stable while playing.
- **Never put a setState / store setter inside a `PlaybackTimeSink`** (or the rAF loops in
  `usePlaybackEngine` / `usePlaybackAudioSync`). One setState there = every store consumer
  re-renders at frame rate; that is the bug this folder was fixed for.
- The store time must still be written when playback STOPS (engine cleanup + `stopped`
  branch) — otherwise the paused UI shows the play-start time.
- `vitest run src/vendor/ltx-editor` matches nothing: the project's vitest `include` is
  only `src/__tests__/**`. Test this folder through a file in `src/__tests__`.
- `src/vendor/ltx-editor/` is a FORK (Apache-2.0) — edit through `src/components/vpb/ltx/`
  where possible; keep edits here minimal so upstream can be re-pulled.
- **All menus use the ONE `st-sel-item` highlight (v1.47, `src/styles/st-design.css`), with NO
  transition; menu icons are STILL.** Every row in `MenuBar.tsx`, `ClipContextMenu.tsx`,
  `AssetContextMenu.tsx`, `TakeContextMenu.tsx`, `TrackRulerMenu.tsx`, `VideoEditorLayoutMenu.tsx`
  carries `st-sel-item` — never `hover:bg-*` on a row, never `transition-colors` (a 150 ms fade
  leaves a trail of half-lit rows behind the mouse). Danger rows keep `text-red-400` text only.
  Menu icons pass `still` to `IconlyHoverIcon` so they never swap PNG → GIF; page/toolbar icons
  still animate. Track-height keys = Premiere standard, do NOT change: Ctrl+=/- video, Alt+=/- audio,
  Shift+=/- expand/minimize ALL tracks (`timeline.expandAllTracks/minimizeAllTracks`).
- **KEEP-2c sweep (t_b941c51b) — `ClipContextMenu.tsx`/`AssetContextMenu.tsx`/`TakeContextMenu.tsx`/
  `TrackRulerMenu.tsx`'s own `bg-zinc-800 border-zinc-700`/`text-zinc-*` classes are DEAD WEIGHT:**
  all four render through the SHARED `.st-menu` class (`src/styles/st-design.css`, `!important`,
  used outside this fork too — `src/components/coverage/HouseMenu.tsx`/`ShotRowMenu.tsx`/
  `BlockingDiagram.tsx`/`GenerateSheet.tsx`/`AssistantDirectorOverlay.tsx`), which wins over the
  local Tailwind classes and has NO light-theme rule — a dark-only `!important` panel+text,
  same bug as `MenuBar.tsx` had, but this one is SHARED chrome: flagged for Axon/vpbdev, not
  fixed here (two-hand job, same precedent as `.st-ctx`/`.st-sel` in the KEEP-2 report). There is
  also a SECOND, conflicting `.st-menu` definition in `src/styles/st-menu.css` that already has a
  `[data-theme='light'] .st-menu` override — it loses to `st-design.css`'s `!important` version.
  Whoever fixes this should probably delete the dead duplicate in `st-design.css` in favour of
  `st-menu.css`'s (already-themed) rule, or merge them — do not add a THIRD definition.

- Shot boxes (SegmentLayer) are NOT clips: selection = segment-store.selectedIds; Ctrl+A, marquee and Delete cover BOTH. Marquee rows come from trackTopPx/getTrackHeight (no [data-track-id] in the DOM).
- Shot ↔ sound link = source.clipId && !soundUnlinked (Premiere rule): delete either → both go; Unlink → only the selection; Alt+Delete = only the selection. Shots are OUTSIDE editor history: shot undo = shotUndo stack in useEditorKeyboard (snapshot BEFORE delete). Redo of shot deletes: not yet.
- zustand selectors must return stable values — never .map()/.filter() inside useSegments(s => …) (infinite render crash).
- A shot's FIRST FRAME is `seg.firstKey` and it must be a durable `MediaKey` — NEVER `blob:` (shipped-3× bug;
  `FirstFrameThumb` refuses to render one). "Create shots" pairs `getStoryboardPictures()` with the pieces and
  writes `{firstKey, pictureId}` via `pairPiecesWithPictures` (story order, id-based) — it never overwrites a
  first frame already set. "Unlink picture" clears BOTH `firstKey` and `pictureId` through the pure
  `unlinkPictureFromSegment`; the shot, its card and its clip are untouched.
- **`ProgramMonitor.tsx`'s compositing/selection logic is now IMPORTED, not mirrored, by the web export
  engine (6a-2)** — `getTopVisibleClipAtTime`, `getDissolveAtTime`, `getActiveTextClips`,
  `getActiveLetterbox`, `getCompositingStack`, `getClipTargetTime` (+ types `DissolvePair`,
  `ActiveLetterboxState`) are marked `export` SOLELY so `src/components/vpb/ltx/web-export.ts` can
  import them (no logic changed, just the keyword). If you rename/change the SIGNATURE of any of
  these, `web-export.ts` breaks at compile time (good — tsc catches it); if you change their BEHAVIOR,
  the export engine changes too, automatically, by design — that is the point. `getClipEffectStyles`/
  `getWipeClipPath`/`getTransitionBgColor` (in `video-editor-utils.ts`) were already exported and are
  used the same way for color correction/wipes/fade backdrops. The OLD `layersAt`/`toLayer` pure
  reimplementation in `web-export.ts` still exists (kept for back-compat with the 6a tests) but
  `renderTimelineWeb` itself now calls the 6a-2 `transitionAt` (which delegates to the functions above),
  not `layersAt`.
- clip-relink: a shot-only edit (no editor step) MUST push its shot-undo entry with `marked=true` AND `markUndoable('timeline')`, or Ctrl+Z goes to the canvas / pops an unrelated editor step.
- `VideoEditor.tsx` centre pane: the Muybridge canvas (`centerContent`) is ALWAYS rendered in `CanvasHost` (hidden in Preview); only the monitors mount/unmount with `centerView`. Never put the canvas back inside the Canvas/Preview ternary — never unmount the canvas, it owns the AD's doors + autosave (src/components/vpb/ltx/MAP.md).
- H-RUN-110: `addAssetTake` (so `applyGeneratedTake`, every new-take door) adopts a clip-only asset (`clip.asset`, an old save / LOST clip) into `editorModel.assets` first — before, a remake of a LOST voice was billed, then dropped silently. A take door must still check its take landed (`use-segment-runner` runSound throws loud).
- **LENGTH = FILE (owner 2026-11-13): a trim never asks `asset.duration` / `clip.asset.duration` directly** — that is take 1's
  file (or a stale copy) and was `Infinity` when missing, so Muybridge clips dragged "eternally" (Shot B 10.5 s on 4.2 s). Use
  `selectClipMaxDurationFromAssets` / `clipFileSeconds`. The START edge clamps the START (`trimLeftEdgeTo`), never only
  trimStart after moving the start (the old bug: start slid left, trimStart clamped to 0, the end crept left). trimStart moves × speed.
- **A trim preview draws ONLY what its commit writes (2026-11-13).** The single-clip trim (Alt / locked partner), ripple and
  roll used to draw the linked sound moving but commit only the grabbed clip — the pair fell out of step and Shot B's sound
  sat at 0.5 s, freezing every later linked start-edge trim at zero with no word. Ripple now trims the linked pair as a group;
  a group frozen at zero by a partner rings the Bell (`groupTrimBlocker`). Roll still rolls ONLY the two clips (not their sound).
- A new take MUST record its measured `duration` on the take (use-segment-runner, every door) — an unmeasured take can only shorten.
- **Shot boxes are drawn ABOVE clips (z 5).** Never let a box over a placed clip take the mouse: it swallowed the clip's start-edge
  trim and dragged a stray dashed box out to 0 (owner 2026-11-13, "6.0s"/"12.0 s" boxes). Guard: `timeline-shot-box-lock.test.ts`.
- **A cut must never paint black (owner 2026-11-13):** never hide the outgoing pool video at the switch, and never pre-load only
  "the clip after the current one ENDS" — a clip stacked on a higher track starting mid-way is a cut too. Pre-load through
  `clipsToPreload`; hold until the incoming has a decoded frame.

- StoryTown (2026-12-08): the timeline clip shows `takeTag` (DRAFT · W × H · N days to finish + `.st-take-stripe`, or Finished W × H) beside the Preview tag; `VideoEditorAssetsPanel` takes grid shows the same tag per take.
