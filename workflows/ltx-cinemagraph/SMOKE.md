# ltx-cinemagraph — smoke renders (measured, not assumed)

## 2026-11-12T01:30:24.043Z — PASS in 43 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people_f0.png — codec_type=video|width=768|height=384|nb_frames=N/A · duration=N/A
- Inputs: `{"source_video":"(file)","source_image":"(file)","prompt":"CINEMAGRAPH_MOTION, tripod locked-off static camera, zero camera movement, only the sea water, gently rippling and sparkling moves, everything else stays perfectly still, seamless natural loop","width":768,"height":384,"duration":2,"seed":42}`
- Output `ltx-cinemagraph_00001_.mp4` (0.40 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=768|height=384|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=95 · duration=2.041667

## 2026-11-12T01:32:47.684Z — PASS in 55 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: street_left.png — codec_type=video|width=512|height=512|nb_frames=N/A · duration=N/A
- Inputs: `{"source_video":"(file)","source_image":"(file)","prompt":"CINEMAGRAPH_MOTION, tripod locked-off static camera, zero camera movement, only the STORY TOWN neon sign flickering and the falling rain moves, everything else stays perfectly still, seamless natural loop","width":768,"height":768,"duration":2,"seed":42}`
- Output `ltx-cinemagraph_00002_.mp4` (0.46 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=768|height=768|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=95 · duration=2.041667
- Looked at (both runs above): **FAIL by eye.** Run 1 (boat still, people in it): first frame = the still (SSIM 0.87), but
  the boat drifts and the crew change pose. Run 2 (people-free rainy street, the card's own kind of scene — "only the neon
  sign flickers"): the camera pushes in and the whole street shifts (frame 1 vs 47 SSIM 0.65). Not a cinemagraph.
  The card's settings (30 steps, guidance 4, STG v block 29) don't apply to the distilled 8-step cfg-1 graph it names.
  Tool grayed with this reason (`ltx-gpu-tools.ts`).
