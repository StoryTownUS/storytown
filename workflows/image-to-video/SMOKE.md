# image-to-video — smoke renders (measured, not assumed)

## 2026-11-12T01:10:52.470Z — PASS in 74 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people_f0.png — codec_type=video|width=768|height=384|nb_frames=N/A · duration=N/A
- Inputs: `{"prompt":"Fishermen on a painted wooden boat glide across the calm blue sea, gentle waves.","text":"Fishermen on a painted wooden boat glide across the calm blue sea, gentle waves.","seed":42,"width":1280,"height":704,"motion_prompt":"Fishermen on a painted wooden boat glide across the calm blue sea, gentle waves.","source_image":"(file)","duration":1,"use_image":true}`
- Output `output_00002_.mp4` (0.71 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1280|height=704|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=25 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=48 · duration=1.041667
- Looked at: frame 0 = the still (boat + crew close-up); by ~1 s the shot pulls out to a wide view of the boat on the sea; LTX-1 proof: asked 1280×704 through the app's own comfyui manifest (bridge=1) → made **1280×704** (was 960×544 under the old 720p preset).
