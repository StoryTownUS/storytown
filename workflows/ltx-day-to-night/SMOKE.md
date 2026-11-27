# ltx-day-to-night — smoke renders (measured, not assumed)

## 2026-11-12T00:15:03.857Z — PASS in 53 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","short_side":384,"prompt":"A realistic nighttime scene, photorealistic moonlight, deep natural shadows. Fishermen on a painted boat on the sea. Only the lighting changes from day to night; identical composition, framing, camera movement and motion."}`
- Output `ltx-tool_00003_.mp4` (0.41 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=768|height=384|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=91 · duration=2.041667
- Looked at (mid frame vs source): night relight, moonlit sea, same framing / people / motion; the boat now carries small lights.
