# ltx-instant-shave — smoke renders (measured, not assumed)

## 2026-11-15T18:08:38.112Z — PASS in 90 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: shotG.mp4 — codec_type=video|width=2560|height=1088|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","prompt":"a jukebox glowing in an empty 1950s diner at night, neon reflections on the chrome"}`
- Output `ltx-tool_00001_.mp4` (1.08 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1280|height=544|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=25/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=91 · duration=1.960000

## 2026-11-15T21:04:20.950Z — PASS in 158 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: 16-face-source.mp4 — codec_type=video|width=960|height=544|nb_frames=73 · codec_type=audio|nb_frames=143 · duration=3.041667
- Inputs: `{"source_video":"(file)","prompt":"a man in a 1950s diner booth at night"}`
- Output `ltx-tool_00006_.mp4` (0.29 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=960|height=544|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=25/1|nb_read_frames=73 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=137 · duration=2.920000

## 2026-11-15T21:12:23.459Z — PASS in 264 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: 16-face-source.mp4 — codec_type=video|width=960|height=544|nb_frames=73 · codec_type=audio|nb_frames=143 · duration=3.041667
- Inputs: `{"source_video":"(file)","prompt":"REMOVEBEARD a man in a 1950s diner booth at night, completely smooth and clean-shaven, bare skin, no beard, no stubble, no facial hair."}`
- Output `ltx-tool_00007_.mp4` (0.29 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=960|height=544|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=25/1|nb_read_frames=73 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=137 · duration=2.920000
