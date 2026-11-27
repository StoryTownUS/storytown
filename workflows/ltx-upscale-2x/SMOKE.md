# ltx-upscale-2x — smoke renders (measured, not assumed)

## 2026-11-15T18:46:52.758Z — FAIL in 1 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: draft.mp4 — codec_type=video|width=960|height=544|nb_frames=121 · codec_type=audio|nb_frames=236 · duration=5.041667
- Inputs: `{"source_video":"(file)","prompt":"a jukebox glowing in an empty 1950s diner at night, slow push-in, neon reflections on the chrome"}`
- ERROR: Missing required input: value (The prompt the take was made with (sent as-is; the prompt writer is OFF so the upscale adds detail without reinterpreting the shot).)

## 2026-11-15T19:12:58.203Z — PASS in 414 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: draft.mp4 — codec_type=video|width=960|height=544|nb_frames=121 · codec_type=audio|nb_frames=236 · duration=5.041667
- Inputs: `{"source_video":"(file)","motion_prompt":"a jukebox glowing in an empty 1950s diner at night, slow push-in, neon reflections on the chrome"}`
- Output `ltx-upscale-2x_00001_.mp4` (2.52 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1920|height=1088|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=121 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=235 · duration=5.041667
- Looked at (Axon, 2026-11-15): same shot as the draft (960×544 → 1920×1088, same 121 frames, sound kept). Visibly sharper: jukebox lettering, chrome and city lights resolve; composition identical. Moving things (a passing car) are re-rendered slightly differently — the refine pass redraws motion, as LTX's stage 2 does.
