# ltx-cross-eyed — smoke renders (measured, not assumed)

## 2026-11-15T18:13:54.364Z — PASS in 314 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: shotG.mp4 — codec_type=video|width=2560|height=1088|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","prompt":"a jukebox glowing in an empty 1950s diner at night, neon reflections on the chrome"}`
- Output `ltx-cross-eyed_00001_.mp4` (1.41 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1280|height=544|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=91 · duration=2.041667

## 2026-11-15T21:07:17.032Z — PASS in 174 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: 16-face-source.mp4 — codec_type=video|width=960|height=544|nb_frames=73 · codec_type=audio|nb_frames=143 · duration=3.041667
- Inputs: `{"source_video":"(file)","prompt":"a man in a 1950s diner booth at night"}`
- Output `ltx-cross-eyed_00002_.mp4` (0.36 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=960|height=544|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=73 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=140 · duration=3.041667
