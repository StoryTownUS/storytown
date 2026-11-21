# Flux.1 Dev — text to image (Stylized / illustration look)

**Stylized / illustration look — not for natural film.** Flux dev gives smooth, graphic, slightly
"painted" people (the well-known Flux face). That is a look, not a bug: use it when you want an
illustrated or stylized frame. For a natural cinematic film still use `text-to-image-zimage`
(Best = 4K film refine) instead.

Type a description, get a 1920x960 picture, plus a copy upscaled to 3840 px wide with 4x-UltraSharp. In the "STORY TOWN rainy street" benchmark it came third: it spells the main sign right, but it tends to invent extra gibberish signs and adds little falling rain.

## Test machine

- GPU: NVIDIA RTX 3090, 24 GB VRAM (Windows 11), 64 GB RAM
- ComfyUI 0.34.0, Windows portable, PyTorch 2.13 + CUDA 13
- Times = ComfyUI execution time incl. the 4K upscale. VRAM = peak whole-card `nvidia-smi` (includes ~1.4 GB for the desktop). Seed 42.

## Models (official links)

| File | Folder | Size |
|---|---|---|
| [flux1-dev.safetensors](https://huggingface.co/Comfy-Org/flux1-dev/resolve/main/flux1-dev.safetensors) (bf16) | models/diffusion_models | 23.8 GB |
| [clip_l.safetensors](https://huggingface.co/comfyanonymous/flux_text_encoders/resolve/main/clip_l.safetensors) | models/text_encoders | 0.25 GB |
| [t5xxl_fp16.safetensors](https://huggingface.co/comfyanonymous/flux_text_encoders/resolve/main/t5xxl_fp16.safetensors) | models/text_encoders | 9.8 GB |
| [ae.safetensors](https://huggingface.co/Comfy-Org/Lumina_Image_2.0_Repackaged/resolve/main/split_files/vae/ae.safetensors) | models/vae | 0.3 GB |
| [4x-UltraSharp.pth](https://huggingface.co/Kim2091/UltraSharp/resolve/main/4x-UltraSharp.pth) | models/upscale_models | 67 MB |

Graph = ComfyUI's official Flux dev template + FluxGuidance + ModelSamplingFlux (resolution-aware shift) + a 4K upscale stage. No custom nodes. The full bf16 model almost fills a 24 GB card (~23 GB peak).

## Presets

| | Best (default) | Fast |
|---|---|---|
| Size | 1920x960 | 1536x768 |
| Steps / sampler / scheduler | 30 / euler / beta | 20 / euler / simple |
| Guidance | 3.0 | 3.5 |
| Time on a 3090 | ~70 s | ~35–55 s |
| Peak VRAM | ~23 GB | ~23 GB |

## What we tried (prompts: see `text-to-image-hidream/NOTES.md`, "The benchmark")

| Try | Time | Peak VRAM | Result |
|---|---|---|---|
| 20 steps euler/simple, g3.5, 1536x768, short | 55 s (incl. load) | 23.4 GB | Sign correct. The most cinematic short-prompt result: back view, walking to the café. Little rain. |
| 30 steps euler/beta, g3.0, 1920x960, short | 70 s | 23.2 GB | Sign correct. Posed portrait looking at camera, flat depth. |
| 50 steps dpmpp_2m/beta, g3.5, 1920x960, short | 112 s | 23.1 GB | Duplicated "STORY TOWN" signs. 60% slower for no gain. |
| 20 steps euler/simple, g3.5, 1536x768, detailed | 35 s | 23.4 GB | Sign correct + made-up second sign. |
| **30 steps euler/beta, g3.0, 1920x960, detailed** | **70 s** | **23.2 GB** | **Winner.** Best depth and reflections, taxis with streaks. Still a gibberish extra sign ("WITTE") and a cut-off vertical "ORY" sign; little falling rain; slightly plastic Flux skin. |
| 50 steps dpmpp_2m/beta, g3.5, 1920x960, detailed | 112 s | 23.1 GB | Similar, made-up sign again. Not worth the time. |

Result images: `A_flux-dev_*.png` (+ `_4K-UltraSharp-lanczos3840_` copies).

## Gap to cloud (Recraft v4)

Behind: invents extra signs with nonsense words, very little visible rain, and the typical smooth "Flux face". Use HiDream-O1 or Z-Image for scenes with text.

## Quality pass (fisherman film still, seed 7)

| Try | Time | Peak VRAM | Result at 100% |
|---|---|---|---|
| Best preset, 1920x960 + plain 4x-UltraSharp 4K copy | 94 s (incl. load) | 22.6 GB | Clean, no artefacts. Smooth/illustrated skin, the "net" came out as a coil of rope. The 4K copy is a little etched but much less than Z-Image's. |
| 4K copy via RealESRGAN + 8-step euler/beta re-diffusion at denoise 0.25 (the Z-Image refine trick) | 214 s | 23.7 GB | Face cleaner, BUT Flux draws a faint regular checkerboard in flat areas (sky/walls) at 3840 px: we measured a strong 4-pixel period in the sky that is absent from the plain upscale. Flux is not trained that large. **Not shipped.** |

Result images: `quality-pass/BEFORE_t2i-flux_*`, `VAR_t2i-flux_*`.

## Tips

- Guidance 3.0 looked a bit more natural than 3.5.
- More than 30 steps did not help.
- Avoid asking for a lot of signage; Flux fills the gaps with made-up words.

## Licence

FLUX.1 [dev] Non-Commercial License (Black Forest Labs). 4x-UltraSharp: CC-BY-4.0. Info only.
