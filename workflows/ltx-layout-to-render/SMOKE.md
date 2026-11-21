# ltx-layout-to-render — smoke renders (measured, not assumed)

## 2026-11-12T00:35:38.316Z — PASS in 105 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","reference_image":"(file)","short_side":384,"prompt":"Fishermen on a painted wooden boat crossing a calm blue sea on a sunny day."}`
- Output `ltx-layout_00001_.mp4` (1.52 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1536|height=768|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · duration=2.041667
- Pipeline proven (layout clip + look still → 1536×768, 2 s, no sound — the official graph makes none). Not looked at for quality: the smoke used a real clip as the 'layout', not a clay previs.
