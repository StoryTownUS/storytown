# ltx-relight — smoke renders (measured, not assumed)

## 2026-11-12T01:57:15.850Z — PASS in 106 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","width":768,"height":384,"short_side":384,"ball":86,"ball_h":86,"ball_x":669,"ball_y":13,"frames":49,"seconds":2,"prompt":"relight the video to match the light-direction ball. hard low-angle sunlight from the right. Fishermen on a painted wooden boat on calm blue sea."}`
- Output `ltx-relight_00001_.mp4` (0.79 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=768|height=384|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=94 · duration=2.041667
- Looked at (frame 1 s, source above): same boat, people, framing and motion; the light changed — softer, warmer side light, less midday glare, sea and shore re-toned; the ball never shows in the take. A real relight, modest on an already sunny source.

## 2026-11-15T20:40:35.271Z — PASS in 292 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: 7-draft.mp4 — codec_type=video|width=960|height=544|nb_frames=121 · codec_type=audio|nb_frames=236 · duration=5.041667
- Inputs: `{"source_video":"(file)"}`
- Output `ltx-relight_00001_.mp4` (2.09 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1280|height=704|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=121 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=235 · duration=5.041667
- Looked at (Axon, 2026-11-15): with no light described the night diner came out in bright daylight — the recipe's default light. Works, but the app should ask for the light first.
