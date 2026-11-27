# ltx-colorize — smoke renders (measured, not assumed)

## 2026-11-12T00:24:18.921Z — PASS in 53 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people_bw.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","short_side":384,"prompt":"Reference shows fishermen on a painted wooden boat on the sea, rendered in monochrome. Edited shows the same scene with natural colors restored. COLORIZE fishermen on a painted wooden boat on the sea, in vivid natural colors. Subject identity, framing, and background geometry are identical to the reference; only color information differs between reference and edited."}`
- Output `ltx-tool_00005_.mp4` (0.66 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=768|height=384|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=91 · duration=2.041667
- Looked at: grayscale source → natural colours (sea, boat paint, shirts); same framing and motion.

## 2026-11-15T20:35:40.849Z — PASS in 401 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: 7-draft.mp4 — codec_type=video|width=960|height=544|nb_frames=121 · codec_type=audio|nb_frames=236 · duration=5.041667
- Inputs: `{"source_video":"(file)"}`
- Output `ltx-tool_00004_.mp4` (1.06 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=960|height=544|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=121 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=232 · duration=5.041667
- Looked at (Axon, 2026-11-15): colour source in, so near-identical colours out (tool is for black-and-white footage); no breakage, sound kept. A black-and-white test is still owed.
