# ltx-dub-it — smoke renders (measured, not assumed)

## 2026-11-12T01:58:53.640Z — PASS in 48 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: talk_768x384.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=97 · duration=2.041667
- Inputs: `{"source_video":"(file)","width1":384,"height1":192,"latent_w":384,"latent_h":192,"width":768,"height":384,"prompt":"An elderly woman with gray hair in a cream knit sweater stands by a lighthouse window at dusk, speaking in English saying: \"The light still burns tonight.\""}`
- Output `ltx-dubit_00001_.mp4` (0.24 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=768|height=384|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=95 · duration=2.041667
- Looked at / listened by numbers: same woman, framing and light; mouth shapes differ frame by frame from the source (lips re-made, 8 frames side by side). The sound is NEW speech: its 100 ms loudness curve does not follow the source's (correlation −0.14), speech from 0.4 s to 2.0 s (~1.6 s, the length of "The light still burns tonight."), same level (−19.7 vs −16.1 dB mean). The exact words were NOT checked by ear (no speech-to-text on this machine).
