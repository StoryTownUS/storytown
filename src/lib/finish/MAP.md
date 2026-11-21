# src/lib/finish — sequence & export helpers (pure-ish, no UI)

Turns a project's approved shots into a playable/exportable sequence: order, gaps, audio, and file exports.
Most callers are the retired Studio (`src/components/studio/`) and the old Finish page (`src/components/finish/`);
live-app callers today: `hooks/use-authorship-capture.ts` → `ffmpeg-export.ts`, and `hooks/use-playback.ts` → `cut-chain.ts`.

## X-Ray system: `editing-timeline` — Video editor (LTX) & finishing
This folder is part of the X-Ray system "Video editor (LTX) & finishing" (the map in `xray/systems.json` on the `xray` branch, which also holds its live/unused evidence).
- Also in this system: `src/vendor/`, `src/app/ltx-editor/`, `src/app/api/stitch-video/`, 23 single files or name groups in `src/hooks/`, `src/constants/`, `src/types/`, `src/`, `src/stores/`.
- Imports most from: Muybridge canvas, App shell, navigation & shared helpers, Projects & saving, Media vault (Bin). Imported most by: Muybridge canvas, Projects & saving, Media vault (Bin), AI hub (Studio Bridge) (static imports, `xray/reports/imports.json`).
- Entry points: `/api/stitch-video`, `/ltx-editor`.

## Files (one line each)
- `sequence-engine.ts` — the hub: `resolveFinishMeta`, `filterAndSortForFinish`, `buildSequence` → `FinishSequence` (clips, scene breaks, scene audio spans).
- `sequence-utils.ts` — lookups on a sequence by time: `getClipAtTime`, `getClipBoundaries`, `findClipIndex`, next/prev clip.
- `cut-chain.ts` — `deriveCutChain`, `getGapBefore`, `shotsInCutOrder`: the order of shots in the cut and the gaps between them.
- `ripple-gap.ts` — `planGapRipple` / `gapRippleDuration` / `getStoredGap`: closing or opening a gap ripples later shots.
- `finish-history.ts` — `applyFinishEdit` / `undoFinishEdit` / `redoFinishEdit` for finish edits.
- `audio-mixer.ts` — `createAudioMixer` (Web Audio mix of the sequence's audio).
- `video-pool.ts` — `createVideoPool`: a pool of <video> elements for gapless playback.
- `waveform.ts` — `getAudioPeaks`, `mediaHasAudio`.
- `export-bridge.ts` — `buildExportSequence`, `getExportSummary` (sequence → export input).
- `fcpxml.ts` — `generateFcpxml` / `downloadFcpxml` (Final Cut XML; blob: srcs, 1/30 s). NO LONGER the Finish Export button: FinishHeader now
  calls `@/components/vpb/ltx/edit-package` `savePackage(packageClipsFromFinish(seq))` (real files, H-RUN-52). Kept, unused by the app.
- `ffmpeg-export.ts` — `exportMp4` (ffmpeg.wasm, presets), `downloadBlob`.

## How it connects
- Everything builds on `sequence-engine.ts`; `export-bridge`, `fcpxml`, `ffmpeg-export`, `audio-mixer`, `video-pool`,
  `sequence-utils` import it. `cut-chain` feeds `export-bridge` and `hooks/use-playback.ts`.
- Live editing of the cut happens in the vendored LTX editor (`src/vendor/ltx-editor/frontend/views/editor/`), not here.

## Traps
- `audio-mixer.ts`, `video-pool.ts`, `sequence-utils.ts` are only used by the old Finish page; Knip finds them unreachable
  (X-Ray job 1). That is a label, not a reason to delete.
- `src/app/(studio)/studio` is still a route, so Studio files that use this folder still count as reachable even though
  the Studio is deprecated.
