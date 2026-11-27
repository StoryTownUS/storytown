# ltx-decompress — smoke renders (measured, not assumed)

## 2026-11-12T00:26:06.064Z — PASS in 52 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people_crushed.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","short_side":384,"prompt":"Reference shows fishermen on a boat at sea, heavily compressed with visible macroblocking, chroma bleed, and ringing artifacts. Edited shows the same scene restored to high quality with sharp detail, clean edges, and no compression artifacts. ENHANCE QUALITY fishermen on a boat at sea. Subject identity, framing, and background geometry are identical to the reference; only compression artifacts and image quality differ between reference and edited."}`
- Output `ltx-tool_00007_.mp4` (0.72 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=768|height=384|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=91 · duration=2.041667
- Looked at: 60 kb/s macroblocks → clean; same framing/motion. (The 'Fix Compression' clip row stays its existing canvas card; this recipe is ready for it.)
