# ltx-long-shot — smoke renders (measured, not assumed)

## 2026-11-15T18:43:50.586Z — PASS in 957 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: shotG.mp4 — codec_type=video|width=2560|height=1088|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","prompt":"a jukebox glowing in an empty 1950s diner at night, neon reflections on the chrome"}`
- Output `ltx-long-shot_00001_.mp4` (5.10 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1280|height=704|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=481 · duration=20.041667
- Looked at (Axon, 2026-11-15): FAIL as a test — the smoke sent only the video, not the opening picture (source_image), so it made text-to-video (a man with a tambourine in a different diner). Re-run with the first frame.

## 2026-11-15T19:05:54.409Z — PASS in 991 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: shotG.mp4 — codec_type=video|width=2560|height=1088|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","source_image":"(file)","prompt":"a jukebox glowing in an empty 1950s diner at night, slow push-in, neon reflections on the chrome"}`
- Output `ltx-long-shot_00002_.mp4` (7.30 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1280|height=704|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=481 · duration=20.041667
- Looked at (Axon, 2026-11-15, run 2 with opening picture): starts on the jukebox shot, pushes in to a close-up by ~7 s, then the room drifts wider and changes (windows, booths) by 13–20 s; the jukebox stays the subject throughout. No smearing or breakdown. Known LTX long-shot trait: the scene drifts over 20 s. No audio (known gap).
