# ltx-upscale-x4 — smoke renders (measured, not assumed)

## 2026-11-12T01:58:04.677Z — PASS in 47 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: people_192x96.mp4 — codec_type=video|width=192|height=96|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","short_side":384,"prompt":"Fishermen on a painted wooden boat on calm blue sea."}`
- Output `ltx-upscale-x4_00001_.mp4` (1.15 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=768|height=384|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=91 · duration=2.041667
- Looked at (frame 1 s, source above): sharp 768×384, composition kept (boat, pole, shore, sea) BUT details re-invented — boat paint, people, clothes and hats differ from the source. Pipeline runs; faithfulness NOT shown at this 192×96 input (the official case is 540p → 2160p, beyond the ≤768 px smoke rule). Not wired.
