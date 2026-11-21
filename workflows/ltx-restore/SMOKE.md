# ltx-restore — smoke renders (measured, not assumed)

## 2026-11-12T00:23:24.988Z — PASS in 361 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people_crushed.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","prompt":"Fishermen on a painted wooden boat on calm sea. Restored archival film footage, clean, stable, natural period colours and light."}`
- Output `ltx-tool_00004_.mp4` (3.09 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1920|height=960|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=91 · duration=2.041667
- Looked at: a crushed 60 kb/s source (macroblocks) → clean 1920×960 FullHD-class, same framing/people/boat; detail is re-made (shirts/boat paint differ from the original) — it restores, it does not recover.

## 2026-11-15T20:58:47.391Z — PASS in 1090 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: 7-draft.mp4 — codec_type=video|width=960|height=544|nb_frames=121 · codec_type=audio|nb_frames=236 · duration=5.041667
- Inputs: `{"source_video":"(file)"}`
- Output `ltx-tool_00005_.mp4` (3.48 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1920|height=1088|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=121 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=232 · duration=5.041667
- Looked at (Axon, 2026-11-15): 960×544 draft jukebox → 1920×1088, same picture and framing, cleaner edges and less noise; sound kept.
