# ltx-refine-details — smoke renders (measured, not assumed)

## 2026-11-12T00:33:52.192Z — PASS in 362 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","prompt":"The same scene, sharper and more detailed, fine textures, clean edges."}`
- Output `ltx-tool_00010_.mp4` (2.83 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1920|height=960|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=91 · duration=2.041667
- Same Tiled Fusion Upscale graph as Restore with the default Refine-Details LoRA; 768×384 → 1920×960. Not looked at frame by frame. The 'Refine Details' clip row stays its existing canvas card.
