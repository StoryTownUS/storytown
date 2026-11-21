# ltx-tiled-fusion-4k — smoke renders (measured, not assumed)

## 2026-11-12T00:12:00.653Z — PASS in 1696 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_fullhd.mp4 — codec_type=video|width=1920|height=1080|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(clip)","output_size":"4K","look_prompt":"The same scene, sharper and more detailed, fine textures, clean edges."}`
- Output `ltx-tiled-fusion_00001_.mp4` (10.60 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=3840|height=2176|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=91 · duration=2.041667
- Timing (ComfyUI log): cold model loads ~4 min · stage 1 (FullHD, 1 tile) ~1 min · stage 2 (3840×2176, 3×3 tiles, 3 steps) ~3.5 min · **VAEDecodeTiled 1024/256/128/48 ~21 min** (the graph note's 80 GB setting; the bottleneck — try the official 512/64/128/32 next time).
- Looked at: same framing/motion/people, finer texture on clothes, ropes and water; faces kept (small drift on the far-right man's face).
- Real size out: 3840×2176 (LTXVGetTilingSizes /32 canvas, not 2160) — the card and the AD say 3840×2176.

### 2026-11-12 — LTX-4 exact-size tail (T1 lanczos ImageScale) — tail check, NOT a full render
- Why: the full graph made 3840×2176 (the /32 tiling canvas; the graph STRETCHES the source to it, crop disabled). The
  rebuilt recipe scales the decoded frames back to `out_width`×`out_height` = `tiledOutputSize` (1920×1080 → 3840×2160 at
  4K, 7680×4320 at 8K). The sampling path is unchanged (graph diff = node `T1` + CreateVideo's `images` input).
- Pod check: the tail's nodes alone (LoadVideo → GetVideoComponents → T1 → CreateVideo → SaveVideo, copied from this
  workflow.json) through the app's submitWorkflowGraph on the A100, 2026-11-12T01:16Z (PASS in 17 s): source 768×416 (a stand-in /32
  canvas), out 768×384 → Output `ltx-tail-smoke_00001_.mp4` h264 **768×384**, 24 frames, AAC kept — PASS.
- Full 4K not re-run (28 min); 8K still never smoke-tested. Unit: `ltx-gpu-tools.test.ts` (size math + inputs).
