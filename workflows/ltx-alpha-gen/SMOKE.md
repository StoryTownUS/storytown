# ltx-alpha-gen — smoke renders (measured, not assumed)

## 2026-11-12T00:13:10.527Z — FAIL (looked at: alpha INVERTED — subject transparent, background opaque) in 59 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_dancer.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","short_side":384}`
- Output `ltx-alpha_00001.mov` (15.75 MB, HTTP 200): codec_name=prores|profile=4444|codec_type=video|width=768|height=384|pix_fmt=yuva444p12le|color_transfer=bt709|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · duration=2.041667
- Output `ltx-tool_00001_.mp4` (0.18 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=768|height=384|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=91 · duration=2.041667
- Looked at the alpha plane: inverted (JoinImageWithAlpha writes 1 - mask). Fixed: InvertMask before the join; re-smoked below.

## 2026-11-12T00:36:42.875Z — PASS in 53 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_dancer.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","short_side":384}`
- Output `ltx-alpha_00002.mov` (15.75 MB, HTTP 200): codec_name=prores|profile=4444|codec_type=video|width=768|height=384|pix_fmt=yuva444p12le|color_transfer=bt709|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · duration=2.041667
- Output `ltx-tool_00011_.mp4` (0.18 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=768|height=384|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=91 · duration=2.041667
- Looked at the alpha plane: subject + smoke white (opaque), background black (clear), soft smoke edges kept — correct after the InvertMask fix. The take shows the matte mp4; the .mov is the professional file.
