# ltx-outpaint — smoke renders (measured, not assumed)

## 2026-11-12T01:59:47.793Z — PASS in 53 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: people_512x384.mp4 — codec_type=video|width=512|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","short_side":384,"width":768,"height":384,"prompt":"Fishermen on a painted wooden boat on calm blue sea, wide open water on both sides."}`
- Output `ltx-reframe_00001_.mp4` (0.83 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=768|height=384|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=91 · duration=2.041667
- Looked at (frames 0.2 s + 1.9 s, source above): the 4:3 shot sits whole in the middle; the crew, boat stern and sea continue left, open sea right; but COLOURED SEAM BANDS (green/magenta/blue) run down both borders in every frame. Pipeline runs; result NOT usable — not wired (Reframe uses the 2.5 graph, ltx-outpaint-25).
