# ltx-slow-motion — smoke renders (measured, not assumed)

## 2026-11-12T00:17:21.890Z — PASS in 136 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","source_image":"(file)","prompt":"Fishermen on a painted wooden boat moving across calm blue sea.","duration":2,"speed":0.5}`
- Output `ltx-slowmo_00001_.mp4` (1.80 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=1920|height=1088|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=49 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=48 · duration=2.041667
- Looked at: first frame + two later frames — the boat and crew move on from the still (camera follows); the official graph renders a FIXED 960×544 base → 1920×1088 (16:9), so a 2:1 clip comes back 16:9. Speed 0.5 = 2× slower.

## 2026-11-12 — grayed on clips (owner: Slow Motion must slow the director's ACTUAL clip)
- Lightricks' LoRA card (huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Slow-Motion-Control, README): "Modality: image-to-video",
  "Out of scope: arbitrary video restyling", a standard LoRA (not IC-LoRA); its `--image PATH FRAME_IDX STRENGTH` conditions
  the opening frame only. The official graph (LTX-2.5_I2V_Speed_Control_flow.json) and `distilled_speed_demo.py` take one still.
- No video retime / V2V slow-motion recipe exists: ComfyUI-LTXVideo `example_workflows/` (2.0 / 2.3 / 2.5, listed 2026-11-12)
  has none; the Lightricks HF org has no other slow / speed / retime / interpolation model.
- The smoke above made DIFFERENT footage (the boat moves on from the still, 16:9 instead of 2:1) — not the clip slowed. So the
  row is grayed with that reason (`src/lib/ltx-gpu-tools.ts`); the recipe stays on disk. Retime a clip with the editor's
  clip speed (`setClipSpeed`).
