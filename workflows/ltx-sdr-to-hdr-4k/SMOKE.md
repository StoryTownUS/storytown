# ltx-sdr-to-hdr-4k — smoke renders (measured, not assumed)

## 2026-11-12T04:38:12.892Z — PASS in 1695 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_fullhd_hdr.mp4 — codec_type=video|width=1920|height=1080|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","seed":7,"seed_stage2":7,"out_width":3840,"out_height":2160,"exr_dir":"storytown_hdr_exr/smoke4k-1794456549"}`
- Output `hdr_hlg_4k_00001_.mp4` (1.33 MB, HTTP 200): codec_name=h264|profile=High 10|codec_type=video|width=3840|height=2160|pix_fmt=yuv420p10le|color_transfer=arib-std-b67|color_primaries=bt2020|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=95 · duration=2.041667
- EXR zip `hdr_exr.zip` (49 frames, 340.35 MB of EXR, zip 340.36 MB): app read-back {"frames":49,"width":3840,"height":2160,"half":true,"channels":["B","G","R"],"broken":0} · exrheader frame 0: channels (type chlist): | B, 16-bit floating-point, sampling 1 1 | G, 16-bit floating-point, sampling 1 1 | R, 16-bit floating-point, sampling 1 1 | chromaticities (type chromaticities): | compression (type compression): zip: zlib/deflate compression, in blocks of 16 scan lines. | dataWindow (type box2i): (0 0) - (3839 2159)
- Render time: **1695 s (28 min) for 2 s** at 1920×1080 → 4K on the A100 80 GB (canvas 3840×2176 → tail T1 → exact
  3840×2160); no out-of-memory. The official graph's own decode tiles (512/64/128/32) kept.
- Source: a 1248×704 4 s pod clip (woman at a diner window, low sun), first 49 frames scaled to 1920×1080 (lanczos).
- Looked at (frame at 1 s: SDR source vs the HLG preview tone-mapped zscale npl=203 → hable; frame 0: source ×2 vs the
  EXR at 100 % crop): same shot, same woman, same pose and framing, no shift, no tile seams. At 100 % the 4K pixels carry
  the SOURCE's detail (soft, painterly skin) — this graph adds range, not new detail (that is "4K / 8K"). PASS by eye.
- EXR values (frame 0 decoded by hand, every 7th sample — ffmpeg's EXR decoder clamps at 1.0): scene-linear ACEScg,
  min 0.0, median 0.203, p99 0.771, max 4.08; 0.1 % above 1.0 (a backlit window, few hot highlights — real headroom, not
  a clipped copy). Size: **~7 MB of EXR per 4K frame** (49 frames = 340 MB zip) — the browser holds the whole zip.
