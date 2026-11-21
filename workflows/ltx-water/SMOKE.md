# ltx-water — smoke renders (measured, not assumed)

## 2026-11-12T00:27:48.988Z — PASS in 53 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","short_side":384,"prompt":"Reference shows fishermen on a boat at sea. Edited shows the same scene with water added. ADD WATER heavy waves splashing over the bow and spray hitting the men. Subject identity, clothing, framing, and background geometry are identical to the reference; only water-related elements differ between reference and edited."}`
- Output `ltx-tool_00009_.mp4` (0.90 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=768|height=384|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=91 · duration=2.041667
- Looked at: same shot, a white bow wave / spray added along the hull; subtle for the prompt asked (waves over the bow). Works; strength is modest.
