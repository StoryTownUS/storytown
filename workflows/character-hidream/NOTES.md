# HiDream-O1 — same character, new scene

Give it one clear picture of a person and describe a new scene. HiDream-O1 reads the reference picture directly (the *HiDream-O1 Reference Images* node); no face-ID model or LoRA. The node takes up to 10 references; this recipe wires one.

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

## What we tried (reference = 768x896 crop of a woman's face/shoulders; prompt: "The same woman from the reference image, sitting at a small table in a cozy café at night, reading a book, warm tungsten lamp light, wearing a dark green knit sweater, rain on the window behind her, cinematic 35mm photo.")

| Try | Settings | Time | Peak VRAM | Result |
|---|---|---|---|---|
| Fast | Dev, official, 1728x2304 | 138 s | 11.7 GB | Scene exactly as asked, clean hands. Likeness close (hair, smile, face shape) but freckles lost. Book-cover text garbled. |
| **Best** | Full, official, 1728x2304 | 360 s | 14.4 GB | Scene as asked, sharper, no grid. Likeness close, similar to Dev. |
| Compare: PuLID (Flux dev + realism LoRAs) | 20 steps, guidance 3.5, weight 0.9, 1024x1440 | 78 s (cold) | 23 GB | Good likeness, keeps fine details like freckles a little better. Lower resolution. Needs a custom node pack + face models. |

Result images: `03_character_*.png`.

## Verdict

Roughly a tie. HiDream gives higher resolution, better scene following and no custom nodes. PuLID holds fine face details slightly better and is faster. We keep both.

## Second test: the woman from the "STORY TOWN" rainy street, now inside a café

Reference = a crop of the woman from each source picture (scaled to 1024 px tall). Prompt: "Cinematic film still: the same woman from the reference image (<short description of her look>) sitting at a small table inside a cozy cafe, holding a cup of coffee, warm tungsten light, rain on the window behind her, 35mm, shallow depth of field." HiDream at 2560x1440 (Best preset, Full fp8); PuLID with our character-consistent recipe at 1536x864. Seed 42.

| Source | HiDream Full (Best) | PuLID + Flux dev |
|---|---|---|
| Recraft v4 woman (black hat, red trench coat) | 333 s, 13.7 GB. Same woman: face, black hat, dark hair, red coat; café, coffee, rain on the window; clean hands. **Winner.** | 75 s, 23 GB. Hat and red coat kept, but a wide shot with a small face; no rain on the window. |
| Our HiDream woman (wavy hair, dark-red coat, black scarf) | 334 s, 13.8 GB. Same woman including the scarf; café, coffee, rain on window; clean hands. **Winner.** | 75 s, 23 GB. Similar face, but a turtleneck instead of the scarf; less detail. |

**Updated verdict:** in this scene HiDream kept the person (face *and* outfit) more faithfully than PuLID, at 2.8x the pixels. PuLID is 4x faster and fine for quick drafts. Result images: `B_*_character_*.png`.

## Tips

- Start the prompt with "The same woman/man from the reference image, …".
- Use a trained size: 1728x2304 (portrait), 2048x2048, 2560x1440 (landscape).

## Things we learned about HiDream-O1 (all recipes)

- **Resolution matters a lot.** It works directly on pixels and was trained at about 4 megapixels (2048x2048, 2560x1440, 1728x2304, 2688x1536 …). Our first smoke test at 1024x576 with 8 steps came out as **pure noise**. At the official 28 steps and source size (~2.3 MP) it worked; at ~4 MP it got clearly better. Don't go small to save time; use the Dev model instead.
- **Dev shows a faint 32-pixel grid and a slight haze** at 100% zoom (the model works in 32 px patches). Adding the Full template's *Patch Seam Smoothing* node to the Dev graph reduced the grid but cost about 40% more time and did not fix the haze. Full with its official settings had no grid at all in our tests.
- **Full is about 3–4x slower than Dev** on a 3090 (roughly 6–7 min vs 1.5–2.5 min at 4 MP) and uses about 2.5 GB more VRAM (~14.5 GB vs ~12 GB peak). Both fit easily in 24 GB. A 16 GB card should run Dev; Full is likely tight at 4 MP.
- The first run after switching models adds a load (8 GB from disk) — budget an extra 10–60 s.

## Licence

HiDream-O1-Image is released under the MIT licence by HiDream-ai (info only, check the model page yourself).
