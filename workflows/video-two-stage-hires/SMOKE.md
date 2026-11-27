# video-two-stage-hires — smoke renders (measured, not assumed)

## 2026-11-15T19:13:15.300Z — FAIL in 0 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: shotG.mp4 — codec_type=video|width=2560|height=1088|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","motion_prompt":"a jukebox glowing in an empty 1950s diner at night, slow push-in, neon reflections on the chrome","use_image":false,"seed":42,"seed_stage2":42,"setting:modelBuild":"distilled"}`
- ERROR: Model build: "distilled" isn't one of Full quality (BF16), Low memory (INT8), Dev / full model (BF16).
- Note (Axon): test-command error (wrong option name), not the recipe.

## 2026-11-15T19:14:07.873Z — FAIL in 52 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: shotG.mp4 — codec_type=video|width=2560|height=1088|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","motion_prompt":"a jukebox glowing in an empty 1950s diner at night, slow push-in, neon reflections on the chrome","use_image":false,"seed":42,"seed_stage2":42,"setting:modelBuild":"dev"}`
- ERROR: ComfyUI workflow failed — it stopped at SamplerCustomAdvanced (node 4829): 'AttentionTensorContainer' object has no attribute 'shape'

## 2026-11-15T19:22:30.086Z — PASS in 458 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: shotG.mp4 — codec_type=video|width=2560|height=1088|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","motion_prompt":"a jukebox glowing in an empty 1950s diner at night, slow push-in, neon reflections on the chrome","use_image":false,"seed":42,"seed_stage2":42}`
- Output `video-two-stage-hires_00002_.mp4` (3.25 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1920|height=1088|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=121 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=235 · duration=5.041667

## 2026-11-15T19:23:34.174Z — FAIL in 46 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: shotG.mp4 — codec_type=video|width=2560|height=1088|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","motion_prompt":"a jukebox glowing in an empty 1950s diner at night, slow push-in, neon reflections on the chrome","use_image":false,"seed":42,"seed_stage2":42,"setting:modelBuild":"dev","setting:stgScale":0}`
- ERROR: ComfyUI workflow failed — it stopped at SamplerCustomAdvanced (node 4829): 'AttentionTensorContainer' object has no attribute 'shape'

## 2026-11-15T22:28:49.353Z — FAIL in 0 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: shotG.mp4 — codec_type=video|width=2560|height=1088|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","prompt":"a jukebox glowing in an empty 1950s diner at night, slow push-in, neon reflections on the chrome","setting:modelBuild":"dev"}`
- ERROR: Missing required input: value (Positive/motion prompt.)

## 2026-11-15T22:41:15.026Z — PASS in 730 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: shotG.mp4 — codec_type=video|width=2560|height=1088|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","motion_prompt":"a jukebox glowing in an empty 1950s diner at night, slow push-in, neon reflections on the chrome","use_image":false,"seed":42,"seed_stage2":42,"setting:modelBuild":"dev"}`
- Output `video-two-stage-hires_00001_.mp4` (3.19 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1920|height=1088|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=121 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=235 · duration=5.041667
