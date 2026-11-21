# ltx-reimagine-combined-v2 — smoke renders (measured, not assumed)

## 2026-11-14T18:39 — PASS in 52 s

- GPU: A100 80GB SXM (RunPod d38do7osozr5eh), ComfyUI behind the token gate; app path = runGpuTool (use-segment-runner → runWorkflow), started by the AD from its chat (owner GPU test)
- Source: Shot E take (2592×1088, 2.0 s, LTX-2.5 single stage, made on the same GPU)
- Inputs: `{"source_video":"(file)","prompt":"the dog becomes a red fox in the same red cape, same movement","structure_strength":1,"motion_strength":0,"motion_tracks":"[]"}` + attention_strength 5012=1, 6012=0
- Output `video-reimagine-combined_00001_.mp4` (0.56 MB, HTTP 200): codec_type=video|width=1280|height=512 · duration=2.04 (browser probe; app read-back passed, placed as a new take)
- Looked at (frame at 1.0 s): the run works (same cloud layout and movement as the source, a warm pink/sunset grade) but the subject is small and reads only as a red cape — the FOX is NOT readable at this size. Quality verdict: runs, identity change weak on a small subject; the manifest's QUALITY PASS note says depth keeps the source identity unless a reference picture is sent (not wired yet).
