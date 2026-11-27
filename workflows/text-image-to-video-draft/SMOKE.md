# text-image-to-video-draft — smoke renders (measured, not assumed)

## 2026-11-15T18:46:49.742Z — PASS in 163 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: shotG.mp4 — codec_type=video|width=2560|height=1088|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","prompt":"a jukebox glowing in an empty 1950s diner at night, slow push-in, neon reflections on the chrome"}`
- Output `text-image-to-video-draft_00001_.mp4` (1.14 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=960|height=544|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=121 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=235 · duration=5.041667

## 2026-11-15T21:01:40.906Z — PASS in 140 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: shotG.mp4 — codec_type=video|width=2560|height=1088|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","prompt":"close-up portrait of a middle-aged man with a thick dark beard looking straight into the camera, sitting in a 1950s diner booth at night, neon light on his face, he blinks and smiles slightly","duration":3}`
- Output `text-image-to-video-draft_00002_.mp4` (0.34 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=960|height=544|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=73 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=142 · duration=3.041667
