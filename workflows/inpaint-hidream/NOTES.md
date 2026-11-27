# HiDream-O1 — inpaint by instruction

Paint over the area you want changed (make it transparent in the image's alpha channel) and write the instruction. HiDream-O1 has **no mask input**, so this recipe:

1. lets the model redraw the whole frame from your instruction (at ~4 MP),
2. scales the result back to the source size,
3. pastes **only the painted area** (edge feathered with a blur 31 / sigma 8) onto the untouched original.

Everything outside the mask stays pixel-for-pixel identical. Because the model can't see the mask, **say where in the picture the change goes** ("in the bottom-right corner").

## Test machine

- GPU: NVIDIA RTX 3090, 24 GB VRAM (Windows 11, WDDM — about 1.4 GB is taken by the desktop)
- System RAM: 64 GB
- ComfyUI 0.34.0, Windows portable build, PyTorch 2.13 + CUDA 13
- Times are ComfyUI's own execution time for one image. "Cold" means the model had to be loaded from disk in that run.
- VRAM is the peak whole-card usage seen by `nvidia-smi` (sampled every ~3 s), so it includes the desktop's share.
- Seed 42 for every image. All results compared at full size, not thumbnails.

## Models (official links)

Both are Comfy-Org's repackaged fp8 checkpoints of HiDream-ai's release. Put them in `models/checkpoints/`.

| File | Size | Used for |
|---|---|---|
| [hidream_o1_image_fp8_scaled.safetensors](https://huggingface.co/Comfy-Org/HiDream-O1-Image/resolve/main/checkpoints/hidream_o1_image_fp8_scaled.safetensors) | 8.07 GB | **Best** preset (Full model) |
| [hidream_o1_image_dev_fp8_scaled.safetensors](https://huggingface.co/Comfy-Org/HiDream-O1-Image/resolve/main/checkpoints/hidream_o1_image_dev_fp8_scaled.safetensors) | 8.07 GB | **Fast** preset (Dev / distilled model) |

Original model: [HiDream-ai/HiDream-O1-Image](https://huggingface.co/HiDream-ai/HiDream-O1-Image). ComfyUI guide: [docs.comfy.org — HiDream-O1](https://docs.comfy.org/tutorials/image/hidream/hidream-o1).
The official templates also include an optional Gemma-4 "prompt enhancement" step (`gemma4_e4b_it_fp8_scaled.safetensors`, text_encoders). It is switched off in the templates by default and these recipes leave it out, so you do not need it.

No custom nodes: everything is built into ComfyUI (0.21.1 or newer).

## Presets

| | Best | Fast |
|---|---|---|
| Checkpoint | hidream_o1_image_fp8_scaled | hidream_o1_image_dev_fp8_scaled |
| ModelNoiseScale | 8.0 | 7.6 |
| Steps (BasicScheduler, normal) | 40 | 28 |
| CFG | 5.0 | 1.0 |
| Sampler | dpmpp_2m_sde_gpu | LCM (s_noise 1, noise_clip_std 2.5) |
| Patch Seam Smoothing | on (0.8→1.0, single_shift, ramp_2_4, median, strength 1) | off |

These are exactly the values in ComfyUI's official `HiDream O1` (Full) and `HiDream O1 Dev` templates. One graph does both: a Switch node picks the sampler and the rest are plain values.

## What we tried (source 2016x1152, mask = bottom-right street corner, prompt: "Add a red vintage bicycle parked on the sidewalk on the right side of the street, in the bottom-right corner. Keep everything else exactly the same.")

| Try | Settings | Time | Peak VRAM | Result |
|---|---|---|---|---|
| Fast | Dev, official, 4 MP, pasted into mask | 135 s | 11.9 GB | Bike in the right place. Patch is greyer/hazier than the photo around it; you can see a soft box at the mask edge. |
| **Best** | Full, official, 4 MP, pasted into mask | 440 s | 14.6 GB | Very clean, well-built bike, sharp. Patch is a little brighter/cooler than the warm sunset around it; faint edge on one side. |
| Compare: Flux Fill dev | 20 steps, guidance 30, euler, real mask input | 239 s (cold) | 23.9 GB | **Best blend.** Lighting and grain match perfectly, no seam. But it drew a row of blurry bikes instead of one clean bike. |

Result images: `02_inpaint_*.png` (`02_inpaint_SOURCE_mask-shown-red.png` shows the mask).

## Verdict

Roughly a tie, with different strengths. **Flux Fill** blends better into the photo because it sees the mask; **HiDream Full** draws a cleaner, more accurate object. We keep both recipes.

## Second test: "add a yellow taxi at the kerb on the right" (STORY TOWN rainy night street)

Mask = a box on the road at the right kerb. Best preset (Full fp8), seed 42.

| Source | HiDream Full (Best) | Flux Fill dev (20 steps, guidance 30, source at 2048 wide) | Cloud |
|---|---|---|---|
| Recraft v4 image, 3072x1536 | 425 s, 14.4 GB. One clean yellow taxi exactly at the kerb. Patch is a bit brighter / less rainy than its surroundings and the top edge of the box shows. Roof-sign text is gibberish. | 231 s (cold), 23 GB. Perfect blend (rain, light, no seam), but drew a row of small cabs in the middle of the road instead of one at the kerb. | fal Flux Fill: failed (painted dogs on the sidewalk). |
| Our HiDream render, 2560x1440 | 390 s, 14.2 GB. One clean yellow taxi at the kerb with a wet reflection under it; night and rain match well. **Winner.** | 238 s (cold), 23 GB. **Failed**: repainted the box as plain wet road, no taxi. | — |

**Updated verdict:** HiDream is the more reliable one for "put THIS object THERE" — it drew the right object in the right spot both times; Flux Fill ignored or misread the object twice in this scene. Flux Fill still wins on blending. The colour/brightness mismatch at the mask edge is HiDream's main remaining problem (see Known problems). Result images: `B_*_inpaint_*.png`, masks in `B_*_inpaint_SOURCE_mask-shown-red.png`.

## Known problems

- The model doesn't know where the mask is. If the instruction doesn't say where, the new object can land outside the mask and get cut off by the paste.
- Small colour/brightness mismatch at the patch is possible (most visible with Dev). A bigger, softer mask helps.

## Things we learned about HiDream-O1 (all recipes)

- **Resolution matters a lot.** It works directly on pixels and was trained at about 4 megapixels (2048x2048, 2560x1440, 1728x2304, 2688x1536 …). Our first smoke test at 1024x576 with 8 steps came out as **pure noise**. At the official 28 steps and source size (~2.3 MP) it worked; at ~4 MP it got clearly better. Don't go small to save time; use the Dev model instead.
- **Dev shows a faint 32-pixel grid and a slight haze** at 100% zoom (the model works in 32 px patches). Adding the Full template's *Patch Seam Smoothing* node to the Dev graph reduced the grid but cost about 40% more time and did not fix the haze. Full with its official settings had no grid at all in our tests.
- **Full is about 3–4x slower than Dev** on a 3090 (roughly 6–7 min vs 1.5–2.5 min at 4 MP) and uses about 2.5 GB more VRAM (~14.5 GB vs ~12 GB peak). Both fit easily in 24 GB. A 16 GB card should run Dev; Full is likely tight at 4 MP.
- The first run after switching models adds a load (8 GB from disk) — budget an extra 10–60 s.

## Licence

HiDream-O1-Image is released under the MIT licence by HiDream-ai (info only, check the model page yourself).
