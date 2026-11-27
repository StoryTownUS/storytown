# text-image-to-video — smoke renders (measured, not assumed)

## 2026-11-12T01:14:13.896Z — PASS in 94 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people_f0.png — codec_type=video|width=768|height=384|nb_frames=N/A · duration=N/A
- Inputs: `{"prompt":"Fishermen on a painted wooden boat glide across the calm blue sea, gentle waves.","text":"Fishermen on a painted wooden boat glide across the calm blue sea, gentle waves.","seed":42,"width":768,"height":384,"motion_prompt":"Fishermen on a painted wooden boat glide across the calm blue sea, gentle waves.","source_image":"(file)","duration":1,"use_image":true}`
- Output `output_00004_.mp4` (0.43 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=768|height=384|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=25 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=48 · duration=1.041667
- Looked at: first frame vs the start picture SSIM 0.90 (the picture opens the shot), sea + boat move. LTX-2 proof: image-to-video on the text-and-image recipe, bridge-built inputs carry the picture + use_image=true.
## 2026-11-12T02:09:55.733Z — PASS in 225 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","use_image":false,"width":512,"height":288,"duration":1,"fps":24,"seed":7,"style_lora":"lora_blank.safetensors","lora_strength":0,"prompt":"A lighthouse keeper in a cream knit sweater walks along a stone pier at dusk, waves breaking below."}`
- Output `output_00010_.mp4` (0.15 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=512|height=288|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=25 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=48 · duration=1.041667

## 2026-11-12T02:10:12.880Z — PASS in 16 s

- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion
- Source: s_people.mp4 — codec_type=video|width=768|height=384|nb_frames=49 · codec_type=audio|nb_frames=96 · duration=2.041667
- Inputs: `{"source_video":"(file)","use_image":false,"width":512,"height":288,"duration":1,"fps":24,"seed":7,"style_lora":"storytown/train-20261112-011704-44810e-step50.safetensors","lora_strength":1,"prompt":"A lighthouse keeper in a cream knit sweater walks along a stone pier at dusk, waves breaking below."}`
- Output `output_00011_.mp4` (0.15 MB, HTTP 200): codec_name=h264|profile=High|codec_type=video|width=512|height=288|pix_fmt=yuv420p|color_transfer=iec61966-2-1|color_primaries=bt709|r_frame_rate=24/1|nb_read_frames=25 · codec_name=aac|profile=LC|codec_type=audio|r_frame_rate=0/0|nb_read_frames=48 · duration=1.041667
- Looked at (user LoRA check, 2026-11-12): the two renders above = the SAME 1 s text-to-video shot, same seed 7, 512×288 —
  first with `lora_blank.safetensors` at 0, then the pod's trained test LoRA `storytown/train-20261112-011704-44810e-step50.safetensors`
  at 1.0 on the recipe's LoraLoaderModelOnly (node 9500, right after the model loader). Frames differ (SSIM 0.88, PSNR 29.4 dB):
  same man, sweater, sea and dusk light, the face/pose/waves shift a little — the LoRA loads and acts (a 50-step test LoRA, so subtly).
  The shot card → request → recipe chain is proven by `src/__tests__/ltx-gpu-tools.test.ts` (not by a live app click).
