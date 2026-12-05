# src/components/blocking-editor — the Studio-era 3D blocking editor (React Three Fiber, a canvas node's tool)

- `BlockingEditor.tsx` — the top-level editor (portal overlay): scene, camera keyframes, playhead, export.
- `Scene.tsx` — the R3F scene wrapper: neutral ground grid, flat light. `floor-texture.ts` — the procedural checker floor.
- `ActorProxy.tsx` / `PropProxy.tsx` — grey-box people (box + sphere) and props (box / cylinder / plane).
- `CameraRig.tsx` — the shot camera as two movable objects (start A, end B). `CameraMonitor.tsx` — the floating "what the camera sees" window.
- `BlockingTimeline.tsx` — the camera keyframe timeline.
- `cameraMoves.ts` — the 11 precooked camera moves (`MOVES`: ease + `propose` END from START) and `sampleShotCamera`
  (keyframes → pose at a time). `easeInOut` comes from `lib/set3d/previs.ts` (previs-2-play: one copy).
- `export-blocking-video.ts` — the grey-box scene → MP4 (`sampleShotCamera` per frame); the encode = `lib/set3d/mp4-encode` (previs-3-print:
  ONE recorder; its old `/ffmpeg/…` core path never existed — the shared loader uses the Finish export's core).
- `types.ts` — the data kept on the node (`CameraKeyframe` …).

## How it connects
- Its data lives on the canvas node (onToolParamsChange), NOT on the Coverage / Blocking data. The Coverage room's Play
  (set viewer Shot mode) is `lib/set3d/previs.ts previsFrameAt` — keyframes here vs plan START → END there, so
  `sampleShotCamera` is not shared; only the ease curve is.

## Traps
- Don't copy `sampleShotCamera` into the Coverage lane: it reads keyframes in this editor's units, not plan poses.
