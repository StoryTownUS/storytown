# HiDream-O1 — text to image (EXPERIMENTAL)

> **Experimental — not a default anywhere.** In our 100% quality pass (October 2026) the look was judged
> "overcooked / strange" with every setting we tried (official settings, lower CFG, euler, the
> Dev-distill LoRA). It still has the best layout and sign text of the local models, so it stays
> installed for people who want that, but for a natural film still use `text-to-image-zimage`
> (or `text-to-image-flux-realism` for a graded cinematic look). Details: "Quality pass" below.

Type a description, get a 2560x1440 picture (HiDream-O1's trained 16:9 size), plus a second copy upscaled to 3840 px wide with RealESRGAN x4.

In our "STORY TOWN rainy street" benchmark this was the **best local text-to-image model** we have: it spelled the sign right every time and built the deepest scene (puddle reflections in front, the woman on the left third, taxis with light streaks in the middle, buildings fading into haze). It is still a step behind the cloud reference (Recraft v4); see "Gap to cloud" below.

## Test machine

- GPU: NVIDIA RTX 3090, 24 GB VRAM (Windows 11, WDDM — about 1.4 GB is taken by the desktop)
- System RAM: 64 GB
- ComfyUI 0.34.0, Windows portable build, PyTorch 2.13 + CUDA 13
- Times are ComfyUI's own execution time for one image (model already loaded unless it says otherwise). They include the 4K upscale stage (~5–10 s).
- VRAM is the peak whole-card usage seen by `nvidia-smi` (sampled every ~3 s), so it includes the desktop's share.
- Seed 42 for every image. Everything judged at full size and at 100% crops, not thumbnails.

## Models (official links)

Put checkpoints in `models/checkpoints/`, the upscaler in `models/upscale_models/`.

| File | Size | Used for |
|---|---|---|
| [hidream_o1_image_bf16.safetensors](https://huggingface.co/Comfy-Org/HiDream-O1-Image/resolve/main/checkpoints/hidream_o1_image_bf16.safetensors) | 16.4 GB | **Best** preset (Full model, bf16) |
| [hidream_o1_image_dev_fp8_scaled.safetensors](https://huggingface.co/Comfy-Org/HiDream-O1-Image/resolve/main/checkpoints/hidream_o1_image_dev_fp8_scaled.safetensors) | 8.1 GB | **Fast** preset (Dev / distilled, fp8) |
| [hidream_o1_image_fp8_scaled.safetensors](https://huggingface.co/Comfy-Org/HiDream-O1-Image/resolve/main/checkpoints/hidream_o1_image_fp8_scaled.safetensors) | 8.1 GB | optional: Full in fp8, for 16 GB cards |
| [RealESRGAN_x4plus.pth](https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth) | 67 MB | 4K copy |
| optional: [hidream_o1_dev_lora_rank_64_bf16.safetensors](https://huggingface.co/Kijai/hidream-O1-image_comfy/resolve/main/loras/hidream_o1_dev_lora_rank_64_bf16.safetensors) (models/loras) | 0.44 GB | Dev-distill LoRA, tested on Full (see Quality pass) — not used by the presets |

Original model: [HiDream-ai/HiDream-O1-Image](https://huggingface.co/HiDream-ai/HiDream-O1-Image). ComfyUI guide: [docs.comfy.org — HiDream-O1](https://docs.comfy.org/tutorials/image/hidream/hidream-o1). No custom nodes (ComfyUI 0.21.1 or newer).

## Presets

| | Best (default) | Fast |
|---|---|---|
| Checkpoint | hidream_o1_image_bf16 | hidream_o1_image_dev_fp8_scaled |
| ModelNoiseScale | 8.0 | 7.6 |
| Steps (BasicScheduler, normal) | 40 | 28 |
| CFG | **3.0** (official template: 5.0) | 1.0 |
| Sampler | **euler** (official template: dpmpp_2m_sde_gpu) | LCM (s_noise 1, noise_clip_std 2.5) |
| Patch Seam Smoothing | **off** (official template: on) | off |
| Size | 2560x1440 | 2560x1440 |
| 4K copy | RealESRGAN x4 + lanczos | same |
| Time on a 3090 | ~85 s warm, ~240 s incl. loading the model | ~40–120 s |
| Peak VRAM | ~20–21 GB | ~14 GB |

The Fast preset is exactly the official `HiDream O1 Dev` template. The Best preset started as the
official `HiDream O1` (Full) template but was changed in our quality pass (below): at 100% the
official Full settings looked over-sharpened. A Switch node in the graph picks the sampler.

## The benchmark

Two prompts, every model, seed 42.

**Short** (the exact prompt that made the cloud reference):
> A film still: a woman in a red coat stands on a rainy city street at night, neon sign reading "STORY TOWN" above a cafe, cinematic

**Detailed** (cinematographer version):
> Cinematic film still, shot on a 35mm anamorphic lens at f/2.0, eye-level, night, heavy rain. Foreground: wet asphalt and a wide puddle along the bottom of the frame, mirroring the neon and the warm cafe windows in rippled reflections. Left third of the frame: a woman in a long red wool coat, dark hair, holding a black umbrella, standing on the sidewalk and looking up, rim light from the neon on her face and umbrella edge. Mid-ground: yellow taxis and dark cars on the street to the right with red tail lights and long white headlight streaks on the wet road. Behind her: a corner cafe with large glowing amber windows, and above it a bright blue-white neon sign in clean capital letters that reads "STORY TOWN". Background: wet stone buildings and street lamps receding into blue haze and mist. Rain streaks catching the light, cool teal-blue night palette with warm amber and red accents, shallow depth of field, soft film grain, photorealistic.

## What we tried

| Try | Time | Peak VRAM | Result |
|---|---|---|---|
| Dev fp8, 28 steps LCM, 2560x1440, short | 119 s (incl. model load) | 13.7 GB | Sign correct. Woman centred, medium shot; fewer depth layers than the cloud image. |
| Dev fp8, 3104x1312, short | 43 s | 13.7 GB | Sign correct, wider frame. |
| Dev fp8, 2560x1440, detailed | 40 s | 14.1 GB | Sign correct + a readable "CAFE" sign. Woman on the left third, taxi, rain, reflections. Clean. |
| Dev fp8, 3104x1312, detailed | 43 s | 14.1 GB | Sign correct; woman smaller, more sidewalk. Good. |
| Full fp8, 40 steps, 2560x1440, short | 195 s (incl. model load) | 15.4 GB | Sign correct, busier café (added a small "STORY CAFE" sign). |
| Full fp8, 3104x1312, short | 129 s | 13.5 GB | Sign correct. |
| Full fp8, 2560x1440, detailed | 117 s | 13.6 GB | Sign correct; every layer from the prompt is there; face and hand on the umbrella clean at 100%; no patch grid. Slightly smooth/painterly at 100%. |
| Full fp8, 3104x1312, detailed | 130 s | 13.6 GB | Bigger puddle reflection, heavy rain. Very good. |
| Full **bf16**, 2560x1440, short | 218 s (incl. load) | 20.7 GB | Same as fp8 composition, sign correct. |
| **Full bf16, 2560x1440, detailed** | **142 s** | **20.6 GB** | **Winner.** Same layout as fp8 (same seed) with a little more background detail (pedestrians, lamp post, more rain streaks). |
| Dev bf16, 2560x1440, short | 139 s (incl. load) | 21.0 GB | Sign correct. |
| Dev bf16, 2560x1440, detailed | 62 s | 20.9 GB | Very close to Full. Clean, no visible grid. |

Result images: `A_hidream-o1-*.png` (each has a matching `_4K-UltraSharp-lanczos3840_` file).

### bf16 vs fp8

Same seed, same settings: the composition is identical. At 100% the bf16 image has slightly more small background detail, but sharpness, skin and text are the same, and you would not tell them apart side by side at normal size. bf16 costs ~7 GB more VRAM and ~20% more time. We made bf16 the Best default because it fits on a 24 GB card; on a 16 GB card use `hidream_o1_image_fp8_scaled` with the same settings.

### 4K upscale

4x-UltraSharp, then lanczos down to 3840 px wide. At 100% it is clean and a bit crisper: no halos, no waxy skin, no crunchy rain. It does not invent real new detail, it just makes a clean 4K file. We also tried 4x Remacri (17 s) and RealESRGAN x4plus (15 s) on the same image: at 100% all three look almost the same (RealESRGAN a hair smoother), so we kept UltraSharp at that time. (Changed to RealESRGAN in the quality pass, see below.)

## Quality pass: the "overcooked" look and how we tamed it

Judged at 100% on a natural film-still prompt (fisherman, seed 7; prompt in `text-to-image-zimage/NOTES.md`).
The judge's verdict on the official Full settings: **over-sharpened / "overcooked", HDR-like, a defect on the
nose, not natural.** What we tried, all Full bf16 at 2560x1440 (plus the Dev-distill LoRA on Full):

| Try | Time (warm) | Result at 100% |
|---|---|---|
| Official Full: cfg 5, dpmpp_2m_sde_gpu, seam smoothing on, 4x-UltraSharp 4K | 236 s (incl. load) | **Defect.** Crunchy, HDR-like local contrast, etched wrinkles, halo along the beard/cap edges; nose bridge has a hard, painted highlight. |
| cfg 3.5, dpmpp_2m_sde, seam smoothing off | 86 s | Milder, still crunchy/painted texture. |
| cfg 3.5, dpmpp_2m, seam smoothing off | 85 s | Similar; slightly calmer. |
| **cfg 3, euler, seam smoothing off** | **85 s** | **Best HiDream.** The crunchy HDR texture is gone (high-frequency energy on the face about half the official setting's), soft natural light, nose clean. Skin still a bit smoother than Z-Image's 4K refine. |
| + Dev-distill LoRA 0.5, 28 steps, cfg 2, dpmpp_2m | 64 s | **Worse.** Even harsher micro-contrast than official (we measured the highest high-frequency energy of all runs). |
| Dev-distill LoRA 0.3 / cfg 2.5 | 182 s (incl. LoRA load) | Still harsh. |
| Dev-distill LoRA 0.7 / cfg 1.5 | 63 s | Still harsh. |
| Dev-distill LoRA 0.5 / cfg 2 / euler | 64 s | Calmer than with dpmpp_2m but no better than plain euler cfg 3 without the LoRA. |
| HiDream (LoRA 0.5, harsh) base -> 4K via RealESRGAN + Z-Image refine pass (d0.25) | +45 s | Cross-model trick: the refine cannot undo a harsh base; the coat and beard stay crunchy. Not tested on the clean euler base. Not used. |

4K copy: 4x-UltraSharp added etched texture and halos on top of HiDream's own sharpness; RealESRGAN x4 is
gentler, so the 4K stage now uses RealESRGAN.

**Can HiDream reach the Z-Image look?** Close, not equal. With cfg 3 / euler / no seam smoothing the
"overcooked" defect is gone and the frame is natural, and HiDream still has the best layout, depth and sign
text of the local models. On pure skin/film texture at 100%, Z-Image with its 4K film refine is still the
more natural of the two. The Dev-distill LoRA does not help the look (it is a speed tool).

Result images: `quality-pass/BEFORE_t2i-hidream_*`, `HTUNE_t2i-hidream_*`.

## Gap to cloud (Recraft v4, same short prompt)

- **Recraft is still better** at: real photographic texture (skin, wet stone), dense believable falling rain everywhere in the frame, and a wide deep composition from a one-line prompt.
- **HiDream needs the detailed prompt** to get there. With the short prompt it makes a centred medium shot with less depth.
- **Text**: HiDream got "STORY TOWN" right in all 12 images. Small background signs are still sometimes made-up words.
- **Resolution**: HiDream is 2560x1440 native (3.7 MP), Recraft's reference was 3072x1536.

## Tips

- Write layered prompts: foreground / subject (and where in the frame) / mid-ground / background / light / lens.
- Stay at a trained size (2560x1440, 3104x1312, 2048x2048, 1440x2560 ...). Below ~2 MP HiDream falls apart (pure noise at 1024x576 in our earlier test).
- Use Fast to try prompts (~40 s), then rerun the winner with Best.

## Licence

HiDream-O1-Image is released under the MIT licence by HiDream-ai. RealESRGAN is BSD-3-Clause (xinntao). Info only, check the model pages yourself.
