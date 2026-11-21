# ltx-foley — smoke renders (measured, not assumed)

## 2026-11-12T01:59:47Z — FAIL (pod error after ~1 min; the smoke's poll did not see the error and was stopped by hand)

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people.mp4 — 768×384, 49 frames, 2.04 s · Inputs: frames=49, prompt = boat on calm sea (+ "No speech is present. No music is present.")
- ERROR (history ee6410bf…, node 20 SamplerCustomAdvanced): `AttributeError: 'AttentionTensorContainer' object has no attribute 'shape'`
  at comfy/ldm/lightricks/model.py:498 — inside the STG perturbed pass (GuiderParameters stg 1.0 + MultimodalGuider skip_blocks 29).
  The pod's ComfyUI core and ComfyUI-LTXVideo's STG block wrapper disagree (lab: update one to match the other).

## 2026-11-12T02:12:09.557Z — PASS in 116 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","frames":49,"prompt":"A wooden fishing boat moves across calm sea: soft water lapping against the hull, gentle splashes, a low outboard motor hum and light wind. No speech is present. No music is present."}`
- Output `ltx-foley_00001.mp3` (0.07 MB, HTTP 200): codec_name=mp3|profile=unknown|codec_type=audio|r_frame_rate=0/0|nb_read_frames=85 · duration=2.010000
- Listened by numbers (2nd smoke, STG off): 2.01 s MP3, not silent (RMS −24 dB, peak −11 dB). Spectrum: a strong low rumble (motor hum) under broadband noise (water / wind), no tonal harmonic lines — no music, no voice, as asked. Sync with the picture NOT judged by ear.

## 2026-11-15T22:48:28.924Z — PASS in 409 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: 7-draft.mp4 — codec_type=video|width=960|height=544|nb_frames=121 · codec_type=audio|nb_frames=236 · duration=5.041667
- Inputs: `{"source_video":"(file)","prompt":"quiet diner at night: jukebox playing a soft 1950s doo-wop song, neon buzz, distant traffic outside","seed":42}`
- Output `ltx-foley_00001.mp3` (0.14 MB, HTTP 200): codec_name=mp3|profile=unknown|codec_type=audio|r_frame_rate=0/0|nb_read_frames=210 · duration=5.010000
- Looked at (Axon, spectrum + loudness — not a listen): not silent (mean -34 dB, max -23 dB), a steady low hum + hiss, no clear music in the spectrum. Runs again after the audio-STG fix; the owner listens before calling it good.
