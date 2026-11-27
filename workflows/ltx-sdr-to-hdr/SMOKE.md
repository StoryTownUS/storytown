# ltx-sdr-to-hdr — smoke renders (measured, not assumed)

## 2026-11-12T03:34:46.122Z — PASS in 380 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","seed":7,"exr_dir":"storytown_hdr_exr/smoke-1794454091"}`
- Output `hdr_hlg_00001_.mp4` (0.57 MB, HTTP 200): codec_name=h264|profile=High 10|codec_type=video|width=768|height=384|pix_fmt=yuv420p10le|color_transfer=arib-std-b67|color_primaries=bt2020|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=95 · duration=2.041667
- EXR zip `hdr_exr.zip` (49 frames, 46.82 MB of EXR, zip 46.82 MB): app read-back {"frames":49,"width":768,"height":384,"half":true,"channels":["B","G","R"],"broken":0} · exrheader frame 0: channels (type chlist): | B, 16-bit floating-point, sampling 1 1 | G, 16-bit floating-point, sampling 1 1 | R, 16-bit floating-point, sampling 1 1 | chromaticities (type chromaticities): | compression (type compression): zip: zlib/deflate compression, in blocks of 16 scan lines. | dataWindow (type box2i): (0 0) - (767 383)
- Looked at (frame at 1 s): SDR source vs the HLG preview (raw on an SDR screen = flat/washed, as HLG is) vs the HLG
  tone-mapped (zscale npl=203 → hable): same shot, same people, boat and water; no shift, no artefacts. PASS by eye.
- EXR values (frame 0 decoded by hand — ffmpeg's EXR decoder clamps at 1.0): scene-linear ACEScg (AP1 chromaticities
  0.713/0.293 · 0.165/0.83 · 0.128/0.044), min 0.0076, median 0.351, p99 3.14, max 5.59; 7.1 % of values above 1.0 =
  real highlight headroom, not a clipped SDR copy.
- EXR frames are NOT in ComfyUI's history (LTXVHDRDecodePostprocess has no UI output): fetched by name
  `frame_00000.exr …` from the run's own folder (`exr_dir`) via /view until a 404 — 49 = the clip's 49 frames.
