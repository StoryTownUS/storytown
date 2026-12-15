# components/ — LTX editor components (Story Town fork)

Modal/dialog + widget layer for the editor. Kept short; only what is load-bearing here.

## Files
- `AudioWaveform.tsx` — two waveforms: `AudioWaveform` (the monitor, whole-file) and
  `ClipWaveform` (inline, per timeline clip). Peak cache + `loadSourcePeaks` live here.
- `audio-waveform-geometry.ts` — **the source-time pinning rules** (pure, no React/DOM).
  `waveformLayerLeftPx` / `waveformLayerWidthPx` / `waveformSourceTimeAtX` / `waveformRate`.
  Imported by BOTH `AudioWaveform.tsx` and `views/editor/useTimelineDrag.ts`.
- `ExportModal.tsx`, `ImportTimelineModal.tsx`, … — dialogs. ExportModal's Package button = `useTimelineXmlExport` (edit-package.ts zip, at the window's fps/size) — its old `generateFCPXML` (blob: srcs, 1 s frames) is gone.
  `ImportTimelineModal` web Relink → "Find the rest" (owner 2026-12-15): `linkMissingFromFolder(refs, startIn)` is the ONE
  folder match (Search Folder startIn = the XML, Find the rest startIn = the relinked file's handle), keyed by ref id. Lock `relink-finds-the-rest-lock`.
  AD-DOOR-3: `ExportModal` registers an `ExportRunner` while open (registerExportRunner) — its own lists + `start(pick)` that sets its pickers and presses its own Export button on the next render — and posts its status (setExportStatus). `QUALITY_RANGE` / `PRORES_RANGES` feed both the sliders/buttons and the runner; never a second copy of the lists.

## How a timeline waveform is positioned (the rule)
The drawing covers the WHOLE source file and the clip box merely reveals it
(`overflow:hidden` on the parent). For a clip with source in-point `trimStart`, rate
`speed` and timeline scale `pixelsPerSecond`:
- `layer.left  = −trimStart / speed × pixelsPerSecond`
- `layer.width =  sourceDuration / speed × pixelsPerSecond`
`ClipWaveform` gets `pixelsPerSecond` + `sourceDuration` passed in; without them it falls
back to the legacy "fill the box with this clip's slice" behaviour. The layer carries
`data-waveform-layer="source"` so the trim preview can find it in the DOM.

- `MenuBar.tsx` — the top File/Edit/Clip/Sequence/Tools/View/Help menu bar + its search-enabled
  Help dropdown. **KEEP-2c (t_b941c51b):** the dropdown panel, items, divider, search box and
  results were hard-coded `zinc-*`/`white` Tailwind utilities — a BLACK dropdown in light theme
  (no theme awareness at all). Switched every one to text/bg classes on the --mbm tokens
  arbitrary-value classes — new tokens added to `src/components/vpb/muybridge-nodes.css`
  (`--mbm-bg`, `--mbm-bg2`, `--mbm-border`, `--mbm-text`, `--mbm-text-item`, `--mbm-text-sec`,
  `--mbm-text-muted`, `--mbm-text-faint`, `--mbm-text-disabled`, `--mbm-text-disabled2`) whose
  dark value is the EXACT zinc hex each call site used before (dark pixel-identical) and whose
  light value reuses the Daylight Slate recipe (no new palette). `st-sel-item`/`st-sel-on`
  (search-result highlight) are the SHARED app-wide selection classes — untouched, out of lane.

## Traps
- Import window: a folder picker right after a file picker's await usually throws SecurityError (the click was used up) — that is the "Find the rest" offer (`needsFreshClick`), never a silent no-op; any other error is the red line.
- `ui/select.tsx` `Select` = label + badge over the app's `StSelect` (ONE MENU LOOK); no native `<select>` in the editor.
- **Never stretch the drawing to the clip box.** `absolute inset-0 w-full h-full` on a
  canvas whose content is a clip slice = the squish/stretch bug (t_1f5d5511): a trim
  rescaled the picture and a zoom stretched it for one frame then snapped. Geometry must
  come from `pixelsPerSecond`, never from the box's own width.
- **Both call sites must use `audio-waveform-geometry.ts`.** A second copy of the formula
  drifts, and a left-edge trim then slides the sound out from under the mouse.
- `ClipWaveform` is memoised by VALUE — a new prop it does not compare is a silent no-op
  re-render. Add any new prop to both the props interface and the comparator.
- The canvas is capped at `MAX_CANVAS_PX` (16384) — over that the browser refuses the
  bitmap; draw at reduced density and let CSS scale it.
- `KeyboardShortcutsModal.tsx` — Delete preset asks with `askConfirm` (never the native confirm box).
