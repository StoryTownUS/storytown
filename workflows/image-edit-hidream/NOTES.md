# HiDream-O1 — instruction edit

Tell it what to change in plain words ("make it night, keep everything else"). The source picture is scaled to ~4 MP inside the graph (the official template's optional *ImageScaleToTotalPixels* node, switched on, 4 MP) and the output keeps the source's aspect ratio.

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

## What we tried (source 2016x1152 street portrait, prompt: "Make it night. Keep everything else exactly the same: same woman, same pose, same framing, same buildings and palm trees.")

| Try | Settings | Time | Peak VRAM | Result |
|---|---|---|---|---|
| Smoke | Dev, 8 steps, 1024x576 | 58 s | 9.7 GB | Pure noise. Too small and too few steps. |
| Smoke 2 | Dev, official 28 steps, source size 2016x1152 | 48 s | 10.9 GB | Works. Faint 32 px grid, a bit soft. |
| Fast | Dev, official, source scaled to 4 MP → 2688x1536 | 96 s | 12.1 GB | Night ✔, same woman + framing ✔. Faint grid + light haze at 100%. |
| Fast + seam fix | same + Patch Seam Smoothing | 136 s | 12.4 GB | Grid reduced, haze unchanged. Not worth +40% time. |
| **Best** | Full, official, 4 MP → 2688x1536 | 380 s (cold) | 14.6 GB | **Cleanest.** No grid, sharp hair and skin, same woman and framing. Edit is gentler (dusk-blue rather than deep night). |
| Compare: Flux Kontext dev | fp8, 20 steps, guidance 2.5, euler | 139 s (cold) | 23 GB | Strongest night look, clean, same woman. Outputs only ~1 MP (1328x800). |

Result images: `01_edit_*.png`.

## Verdict

- HiDream Full gives the cleanest, highest-resolution edit and keeps the rest of the frame very faithfully, but it is careful: "night" became blue dusk. Say it more strongly ("deep night, black sky, only street lamps") if you want a bigger change.
- Flux Kontext makes bolder edits and is faster, at about a quarter of the pixels.
- We keep both recipes; pick Kontext for a big change, HiDream for a high-res edit that must not touch anything else.

## Second test: the "STORY TOWN" rainy street (change + relight)

Two sources: a rainy-night street made by Recraft v4 (cloud, 3072x1536) and our own best local render (HiDream-O1 text-to-image, 2560x1440). Same settings as the Best preset (Full fp8, official template). Seed 42.

| Job | Source | HiDream Full (Best) | Flux Kontext dev | Cloud for comparison |
|---|---|---|---|---|
| "Make it a sunny afternoon, no rain. Keep the woman, her red coat, the umbrella and the STORY TOWN sign exactly the same." | Recraft | 486 s, 14.4 GB. Hazy overcast rather than sunny, street still wet, her hat disappeared, face drifted a little. | 140 s (cold), 23 GB. Real sunny afternoon, everything kept, but the street stays wet. **Best local.** | Google: dry, sunny, everything kept (best). fal Flux Kontext: sunny but deleted the sign. fal Seedream: failed. |
| same | our render | 453 s. Daylight, but it **reframed** the shot (zoomed in, sign cropped to "STORY T"). | 139 s. Daylight sky, everything kept, street still soaking wet. **Best local.** | — |
| "Warm golden sunset light from the left. Change only the lighting." | Recraft | 424 s. **Failed**: muddy brown/green grade, the red coat turned brown. | 49 s. Strong golden light, everything kept. **Best local**, close to Google. | Google: golden flare from the left (best). fal IC-Light: replaced the whole scene. |
| same | our render | 389 s. **Failed**: amber grade but reframed, sign became "STORY VV". | 49 s. Warm sunset glow, everything kept. **Best local.** | — |

**Conclusion:** for lighting and time-of-day changes use **Flux Kontext**, not HiDream. HiDream-O1 Full tends to regrade colours muddily and sometimes reframes the picture on these instructions. Neither local model "dries" a wet street the way Google's cloud edit does. Result images: `B_*_change_*.png`, `B_*_relight_*.png`.

## Tips

- Always say what must stay the same.
- Use the Fast preset to try prompts, then rerun the one you like with Best.

## Things we learned about HiDream-O1 (all recipes)

- **Resolution matters a lot.** It works directly on pixels and was trained at about 4 megapixels (2048x2048, 2560x1440, 1728x2304, 2688x1536 …). Our first smoke test at 1024x576 with 8 steps came out as **pure noise**. At the official 28 steps and source size (~2.3 MP) it worked; at ~4 MP it got clearly better. Don't go small to save time; use the Dev model instead.
- **Dev shows a faint 32-pixel grid and a slight haze** at 100% zoom (the model works in 32 px patches). Adding the Full template's *Patch Seam Smoothing* node to the Dev graph reduced the grid but cost about 40% more time and did not fix the haze. Full with its official settings had no grid at all in our tests.
- **Full is about 3–4x slower than Dev** on a 3090 (roughly 6–7 min vs 1.5–2.5 min at 4 MP) and uses about 2.5 GB more VRAM (~14.5 GB vs ~12 GB peak). Both fit easily in 24 GB. A 16 GB card should run Dev; Full is likely tight at 4 MP.
- The first run after switching models adds a load (8 GB from disk) — budget an extra 10–60 s.

## Licence

HiDream-O1-Image is released under the MIT licence by HiDream-ai (info only, check the model page yourself).
