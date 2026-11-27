# ltx-union-control-v2 — smoke renders (measured, not assumed)

## 2026-11-14T18:37 — PASS in 131 s

- GPU: A100 80GB SXM (RunPod d38do7osozr5eh), ComfyUI behind the token gate; app path = runGpuTool (use-segment-runner → runWorkflow), started by the AD from its chat (owner GPU test)
- Source: Shot B take (2592×1088, 2.0 s, LTX-2.5 single stage, made on the same GPU)
- Inputs: `{"control_video":"(file)","prompt":"the same dog running across a moonlit cloud, silver light on the red cape","seed":(random)}`
- Output `video-union-control_00001_.mp4` (0.70 MB, HTTP 200): codec_type=video|width=1280|height=512 · duration=2.04 (browser probe of the /view file; the app's read-back passed and placed it as a new take)
- Looked at (frame at 1.0 s): the golden retriever in the red cape running over thick clouds, now moonlit — deep blue night, silver light on the cloud tops; same pose/movement as the source. Clean, no artifacts.
- Size: the recipe scales the shorter side to 544 then floors both sides to /64 → 1280×512 (the card said ≈1312×544 before this fix).
