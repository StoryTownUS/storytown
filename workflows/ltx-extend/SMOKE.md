# ltx-extend — smoke renders (measured, not assumed)

## 2026-11-15T18:27:50.855Z — PASS in 833 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: shotG.mp4 — codec_type=video|width=2560|height=1088|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","prompt":"a jukebox glowing in an empty 1950s diner at night, neon reflections on the chrome"}`
- Output `ltx-extend_00001_.mp4` (7.43 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=2560|height=1088|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=129 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=95 · duration=5.375000
- Looked at (Axon, 2026-11-15): frames at 0.5 s / 3 s / 5 s — one continuous jukebox shot, same diner and light, no glitches; the extension continues the push-in. Sound present.
