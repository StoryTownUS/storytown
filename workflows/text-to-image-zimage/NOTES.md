# Z-Image Turbo — text to image (natural film look)

Type a description, get a 2048x1024 picture in about 20 seconds, then a **4K film-refine pass**
(about 45 s more) that turns it into a 3840x1920 frame with natural skin, hair and film texture.
In our quality pass this is the **most natural, most "film" looking local text-to-image recipe**
(the judge's pick: "film vibe, cinematic, natural"). It also came second in the "STORY TOWN rainy
street" layout benchmark, behind HiDream-O1.

## Test machine

- GPU: NVIDIA RTX 3090, 24 GB VRAM (Windows 11), 64 GB RAM
- ComfyUI 0.34.0, Windows portable, PyTorch 2.13 + CUDA 13
- Times = ComfyUI execution time for the whole graph. VRAM = peak whole-card `nvidia-smi` (includes ~1.4 GB for the desktop).

## Models (official links)

| File | Folder | Size |
|---|---|---|
| [z_image_turbo_bf16.safetensors](https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/diffusion_models/z_image_turbo_bf16.safetensors) | models/diffusion_models | 12 GB |
| [qwen_3_4b.safetensors](https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/text_encoders/qwen_3_4b.safetensors) | models/text_encoders | 8 GB |
| [ae.safetensors](https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/vae/ae.safetensors) (saved as z_image_ae.safetensors) | models/vae | 0.3 GB |
| [RealESRGAN_x4plus.pth](https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth) | models/upscale_models | 67 MB |

No custom nodes. Graph = ComfyUI's official `image_z_image_turbo` template, followed by the same
4K stage as ComfyUI's official `utility_z_image_turbo_2k_upscaler` template, scaled to 4K:

```
base:   8 steps res_multistep / simple, CFG 1, shift 3, 2048x1024
4K:     RealESRGAN x4  ->  lanczos to 3840 wide  ->  VAE encode
        ->  KSampler 5 steps dpmpp_2m_sde / beta, CFG 1, denoise 0.25 (same Z-Image model + prompt)
        ->  tiled VAE decode (1024 px tiles, 128 overlap)  ->  3840x1920 PNG
```

Both images are saved: the native 2048x1024 and the refined 4K.

## Presets

| | Best (default) | Fast |
|---|---|---|
| Base size | 2048x1024 | 1536x768 |
| Base sampling | 8 steps res_multistep / simple, CFG 1 | same |
| 4K refine | RealESRGAN x4 + 5 steps dpmpp_2m_sde / beta, denoise 0.25 | same |
| Time on a 3090 | ~60–75 s (≈20 s base + ≈45 s 4K) | a little less |
| Peak VRAM | ~16–22 GB | similar |

## Why the 4K refine pass (quality-pass finding)

The old recipe made its 4K copy with a plain 4x-UltraSharp upscale. At 100% that copy had
**etched, crunchy skin and wiry, drawn-looking hair**: an ESRGAN model sharpens what is there,
it cannot invent real skin texture. The native 2048x1024 image did not have the defect.
Running a short, low-strength second diffusion pass over the upscaled image (what ComfyUI's
own Z-Image upscaler template does) replaces the upscaler texture with real, film-like skin, beard
and fabric detail while keeping the composition and identity.

Even the native, un-refined Turbo image has slightly **"strange", over-smooth skin** at 100%
(typical of an 8-step distilled model). The refine pass fixes that too, so the 4K output is the
one to use.

## What we tried (fisherman film still, seed 7)

Prompt: *"A cinematic film still: an old fisherman with a grey beard and a weathered face mends a
fishing net with both hands on a wooden dock in a small harbour, early morning, soft natural daylight
from the left, fishing boats and white houses behind him, shot on 35mm film, shallow depth of field,
realistic skin texture"*

| 4K method | Extra time | Result at 100% |
|---|---|---|
| 4x-UltraSharp + lanczos (old default) | ~5 s | **Defect:** etched/crunchy skin, wiry hair. |
| RealESRGAN x4 + lanczos only | ~10 s | Smoother but waxy; no real texture. |
| RealESRGAN + refine, denoise 0.15 | ~45 s | Some upscaler smoothness left. |
| RealESRGAN + refine, denoise 0.20 | ~45 s | Good, slightly soft. |
| **RealESRGAN + refine, denoise 0.25** | **~45 s** | **Winner.** Natural film skin, pores, beard and knit detail; same face. |
| RealESRGAN + refine, denoise 0.30 | ~45 s | Very good, a bit more texture. |
| RealESRGAN + refine, denoise 0.33 (official template value) | ~45 s | Good, starting to over-texture. |
| RealESRGAN + refine, denoise 0.35 | ~45 s | **Too far:** blotchy skin, eyes start to change (the template warns above 0.35). |
| RealESRGAN + refine, 8 steps instead of 5 (d0.25) | +30 s | No visible gain. |
| 4x-UltraSharp + refine d0.25 | ~45 s | Close to RealESRGAN; hair a touch more wiry. |
| 4x Remacri / 4x NMKD-Siax + refine d0.25 | ~50 s | Close to RealESRGAN; no reason to switch. |
| + film grain (ImageAddNoise 0.02 / 0.035) after refine | ~0 s | Reads as digital RGB noise, not film grain. **Not shipped**; add grain in your editor. |

No tile seams from the tiled decode (checked at 100% and numerically: no periodic pattern in flat sky).

Result images: `quality-pass/BEFORE_t2i-zimage_*`, `VAR_t2i-zimage_*`, `ZEXPLORE_t2i-zimage_*`.

## Earlier layout benchmark ("STORY TOWN rainy street", seed 42, prompts in `text-to-image-hidream/NOTES.md`)

| Try | Time | Peak VRAM | Result |
|---|---|---|---|
| 8 steps res_multistep, 1536x768, short | 31 s (incl. model load) | 21.6 GB | **Sign misspelled ("SORY TOWN")**, extra "TOWN" fragment. Too small for clean text. |
| **8 steps res_multistep, 2048x1024, short** | 24 s | 20.8 GB | Sign correct. Woman centred, posed, looking at camera (catalogue look). Wet ground but little falling rain. |
| 12 steps dpmpp_2m / sgm_uniform, 2048x1024, short | 31 s | 18.6 GB | Extra "STORY" side sign; woman centred. No better. |
| 8 steps, 1536x768, detailed | 14 s | 20.7 GB | Sign correct; woman small in frame. |
| **8 steps res_multistep, 2048x1024, detailed** | **25 s** | **18.9 GB** | Sign correct, woman on the left with a clean black umbrella, yellow taxi, rain streaks, reflections. |
| 12 steps dpmpp_2m / sgm_uniform, 2048x1024, detailed | 32 s | 20.7 GB | Almost identical to the 8-step image. Not worth +30%. |

## Gap to cloud (Recraft v4)

On texture, the refined 4K output is now the closest local result to a photographed look. Still behind
on layout from a one-line prompt (flat, centred, little falling rain); give it a detailed,
cinematographer-style prompt.

## Tips

- Keep the base around 2 MP. Text gets misspelled at 1.2 MP.
- Refine denoise 0.20–0.30 is the useful range; 0.25 is the default.
- More base steps or a different base sampler did not help this distilled model.

## Licence

Z-Image Turbo: Apache-2.0 (Tongyi Lab). RealESRGAN: BSD-3-Clause. Info only.
