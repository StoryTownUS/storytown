# Cinematic realism (Flux dev + Realism LoRA) — text to image

A moodier, graded "cinematic realism" look: Flux.1 dev with the XLabs Realism LoRA at full
strength, generated at ~2 MP and finished with a 4K film-refine pass. Our judge's reaction to the
1024 px version of this look was "looks really cool"; this recipe is the full-size version of it.
It sits next to `text-to-image-zimage` (the default natural film look) as a second Best option.

## Test machine

- GPU: NVIDIA RTX 3090, 24 GB VRAM (Windows 11), 64 GB RAM
- ComfyUI 0.34.0, Windows portable, PyTorch 2.13 + CUDA 13
- Times = ComfyUI execution time for the whole graph. VRAM = peak whole-card `nvidia-smi` (includes ~1.4 GB for the desktop).

## Models (official links)

| File | Folder | Size |
|---|---|---|
| [flux1-dev.safetensors](https://huggingface.co/Comfy-Org/flux1-dev/resolve/main/flux1-dev.safetensors) (bf16) | models/diffusion_models | 23.8 GB |
| [flux_realism_lora.safetensors](https://huggingface.co/comfyanonymous/flux_RealismLora_converted_comfyui/resolve/main/flux_realism_lora.safetensors) (XLabs Realism LoRA, ComfyUI-converted) | models/loras | 22 MB |
| [clip_l.safetensors](https://huggingface.co/comfyanonymous/flux_text_encoders/resolve/main/clip_l.safetensors) | models/text_encoders | 0.25 GB |
| [t5xxl_fp16.safetensors](https://huggingface.co/comfyanonymous/flux_text_encoders/resolve/main/t5xxl_fp16.safetensors) | models/text_encoders | 9.8 GB |
| [ae.safetensors](https://huggingface.co/Comfy-Org/Lumina_Image_2.0_Repackaged/resolve/main/split_files/vae/ae.safetensors) | models/vae | 0.3 GB |
| [RealESRGAN_x4plus.pth](https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth) | models/upscale_models | 67 MB |

Original LoRA: [XLabs-AI/flux-RealismLora](https://huggingface.co/XLabs-AI/flux-RealismLora). No custom nodes.

## The graph

```
base:  Flux dev bf16 + Realism LoRA 1.0, 1920x1088, 28 steps euler / simple, FluxGuidance 3.5
4K:    RealESRGAN x4 -> lanczos to 2880x1632 -> VAE encode
       -> 10 steps euler / simple at denoise 0.25 (same model + LoRA + prompt)
       -> tiled VAE decode -> lanczos to 3840x2176
```

Both the native 1920x1088 and the 4K PNG are saved; the 4K is the deliverable.

## Presets

| | Best (default) | Fast |
|---|---|---|
| Base | 1920x1088, 28 steps | 1920x1088, 20 steps |
| 4K refine | 10 steps, denoise 0.25, at 2880 | same |
| LoRA strength | 1.0 | 1.0 |
| Time on a 3090 | ~175 s (91 s base + ~80 s 4K) | ~130 s (base 49 s measured; refine as Best) |
| Peak VRAM | ~23–24 GB | ~23–24 GB |

The Fast preset was not run end-to-end as one graph; both halves were run separately.

## What we tried (fisherman prompt, seed 7)

Prompt: *"A cinematic film still: an old fisherman with a grey beard mends a net on a wooden dock, natural morning light"*

| Try | Time | Result |
|---|---|---|
| 1024x1024, 20 steps, LoRA 1.0 (the old `styled-generation` default) | 24 s | The look the judge liked; too small. A few orange specks near the boat. |
| **1920x1088, 28 steps, LoRA 1.0** | **91 s** | **Base of the recipe.** Same look at ~2 MP, clean hands and beard, no duplicated objects. |
| 1920x1088, 28 steps, LoRA 0.8 | 68 s | A little lighter, slightly less "graded"; LoRA 1.0 kept. |
| 1920x1088, 28 steps, LoRA 1.0 + ModelSamplingFlux | 69 s | Similar look, different composition (same seed). No reason to add it. |
| 1920x1088, 20 steps, LoRA 1.0 | 49 s | Close to 28 steps; used for Fast. |
| 4K refine at 2880, denoise 0.20 / **0.25** / 0.30 | ~76–100 s | 0.20 slightly soft, **0.25 natural beard strands and skin**, 0.30 a touch more texture. |
| 4K refine at 3840 (instead of 2880), d0.25 | 279 s | No visible gain over 2880 and 2.8x slower. We keep 2880 then lanczos to 3840: in our plain-Flux test a refine at 3840 drew a faint checkerboard in flat sky. |
| LoRA 0.8 + 4K refine d0.25 | 86 s | Fine, a little flatter than 1.0. |

Honesty note: the refine strength / size / LoRA-0.8 sweep above ran on the ModelSamplingFlux base image
(a file-matching mistake on our side); the shipped recipe's own run (base without ModelSamplingFlux,
refine d0.25 at 2880) was checked separately at 100%: real beard strands and skin texture, same face,
no grid (measured in flat sky).

Result images: `quality-pass/try_flux-realism_*`, `quality-pass/WINNER_new-settings_text-to-image-flux-realism_*`.

## Gap to cloud

Compared with the Recraft / Google cloud images in our tests this is a *styled* realism (graded,
slightly painterly light) rather than a photographed look; Z-Image with its film refine is the more
"straight photo" of the two local options. Flux dev still invents nonsense text on signs.

## Licence

FLUX.1 [dev] Non-Commercial License (Black Forest Labs); the Realism LoRA is under the same
licence (XLabs-AI). RealESRGAN: BSD-3-Clause. Info only, check the model pages yourself.
