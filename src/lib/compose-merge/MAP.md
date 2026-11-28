# src/lib/compose-merge — Merge engine (TOOLS-B0)

Nuke-style Merge as a pure library: Foreground + Background + optional Matte → one clip.
Engine = @ffmpeg/ffmpeg already in the app (browser, cost $0). No UI here — the Merge
card (TOOLS-B, muybridgedev) calls `mergeClips`.

## Files
- `merge-graph.ts` — PURE. `MERGE_MODES` (8: over, screen, multiply, overlay, soft-light, lighten, darken,
  color-dodge) + `MERGE_MODE_LABELS`; `validateMergeSettings`; `assertMatteMatches(fg, matte)` (plain size error);
  `mergeOutputSize`; `buildMergeFilterGraph` (the -filter_complex string, final label `[out]`);
  `buildMergeArgs` (full ffmpeg arg list). Unit-tested as strings — no ffmpeg needed.
- `merge-clips.ts` — `mergeClips({foreground, background, matte?, mode, opacity, edgeSoften, edgeGrow, x, y, scale, size})`:
  getMedia → measure sizes → matte check → ffmpeg → `putMediaToBin` → `{mediaKey, binAssetId, kind, size}`.
  Result keys `merge-video:<id>` / `merge-img:<id>` (`mergeResultKey`). All browser bits injectable via `deps`.
  `master: true` (merge-over, the edit package) = ProRes 422 HQ .mov `merge-master:<id>` (`buildMergeArgs` `master`).
  Refuses a ProRes 4444 input (`isProRes4444`, ltx-gpu-tools) before ffmpeg — wasm can't decode one.

## How the graph works
- rehearsal 5: Remove green spill = FFmpeg `despill` (type green/blue, `DESPILL_MAKER_DEFAULTS` mix 0.5 / expand 0) on `[0:v]` colour before alphamerge + `screenShrink` × `erosion` on the matte (only while despill is green/blue). `despill: 'auto'` (default) is resolved in `mergeClips` by `screenOf` (32×18 first frames of fg + matte → pure `screenColour`); the graph treats auto/off/absent as none. `MergeClipsResult.settings` = what really ran.
- Inputs: `[0:v]` fg, `[1:v]` bg, `[2:v]` matte. Alpha = matte (alphamerge), else fg's own alpha.
- Edge grow = N × `dilation`, shrink = N × `erosion`, soften = `gblur` — on the alpha only. Then scale, then
  opacity (`colorchannelmixer=aa`).
- Over = `overlay`. Other modes: fg placed on a see-through bg copy → `blend` colours → cut back by the
  layer's alpha → overlaid on bg, so a mode only touches pixels under the fg.
- Length = background: fg/matte held on last frame (`tpad` clone, still → `-loop 1`), every join `shortest=1`.
- Video bg → H.264 mp4 (size rounded DOWN to even, bg sound kept); picture bg → one PNG frame.
- Tests: `src/__tests__/compose-merge.test.ts`.

## Traps
- A NEW Merge section on the card breaks the one-card height lock — put new rows inside Composite.
- ffmpeg `blend` is NOT symmetric for every mode (A = top input): overlay/softlight key on A → bg must be TOP;
  dodge = B/(1−A) → fg TOP. `BLEND_FOR_MODE` holds this — never swap inputs per call site.
- Never blend whole frames: `blend` ignores alpha, so without the alpha cut-back a Screen would light the
  whole background.
- Matte size is checked BEFORE ffmpeg (loud error); ffmpeg would otherwise silently fail or stretch.
- The only blob: URL is inside the size probe, revoked at once. The durable value is the MediaKey.
- Own ffmpeg loader (same unpkg core 0.12.6 as `finish/ffmpeg-export.ts`, kept separate to stay out of the
  Finish/timeline code) — a second wasm instance if both run in one session; share it later if memory bites.
