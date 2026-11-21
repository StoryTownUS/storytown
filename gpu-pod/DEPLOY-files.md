| # | File | Hugging Face repo | Size on pod | Folder (under `ComfyUI/`) | App recipes that use it |
|---|---|---|---|---|---|
| 1 | `dw-ll_ucoco_384_bs5.torchscript.pt` | [hr16/DWPose-TorchScript-BatchSize5](https://huggingface.co/hr16/DWPose-TorchScript-BatchSize5) | 0.1 GB | `custom_nodes/comfyui_controlnet_aux/ckpts/hr16/DWPose-TorchScript-BatchSize5/` | — |
| 2 | `ltx-2.3-22b-dev.safetensors` | [Lightricks/LTX-2.3](https://huggingface.co/Lightricks/LTX-2.3) | 46.1 GB | `models/checkpoints/` | — |
| 3 | `(folder, fp16 files)` | [stabilityai/stable-video-diffusion-img2vid-xt](https://huggingface.co/stabilityai/stable-video-diffusion-img2vid-xt) | 4.5 GB | `models/depthcrafter/stabilityai_stable-video-diffusion-img2vid-xt/` | video-reimagine-combined, video-union-control (via DepthCrafter node) |
| 4 | `(folder, fp16 files)` | [tencent/DepthCrafter](https://huggingface.co/tencent/DepthCrafter) | 3.0 GB | `models/depthcrafter/tencent_DepthCrafter/` | video-reimagine-combined, video-union-control (via DepthCrafter node) |
| 5 | `ltx-2.5-22b-dev-transformer-bf16.safetensors` | [Lightricks/LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5) | 42.0 GB | `models/diffusion_models/` | — |
| 6 | `ltx-2.5-22b-distilled-transformer-bf16.safetensors` | [Lightricks/LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5) | 42.0 GB | `models/diffusion_models/` | all 10 (via stand-in name †) |
| 7 | `ltx-2.3-spatial-upscaler-x1.5-1.0.safetensors` | [Lightricks/LTX-2.3](https://huggingface.co/Lightricks/LTX-2.3) | 1.1 GB | `models/latent_upscale_models/` | — |
| 8 | `ltx-2.3-spatial-upscaler-x2-1.1.safetensors` | [Lightricks/LTX-2.3](https://huggingface.co/Lightricks/LTX-2.3) | 1.0 GB | `models/latent_upscale_models/` | — |
| 9 | `ltx-2.3-temporal-upscaler-x2-1.0.safetensors` | [Lightricks/LTX-2.3](https://huggingface.co/Lightricks/LTX-2.3) | 0.3 GB | `models/latent_upscale_models/` | — |
| 10 | `ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors` | [Lightricks/LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5) | 1.0 GB | `models/latent_upscale_models/` | ltx-upscale-2x, video-lipsync-ltx25, video-two-stage-hires, video-union-control |
| 11 | `ltx-2.5-latent-temporal-upscaler-x2-bf16-1.0.safetensors` | [Lightricks/LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5) | 0.3 GB | `models/latent_upscale_models/` | — |
| 12 | `ltx-2.3-22b-distilled-lora-384-1.1.safetensors` | [Lightricks/LTX-2.3](https://huggingface.co/Lightricks/LTX-2.3) | 7.6 GB | `models/loras/` | — |
| 13 | `ltx-2.3-22b-ic-lora-clean-plate-1.0.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Clean-Plate](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Clean-Plate) | 0.3 GB | `models/loras/` | — |
| 14 | `ltx-2.3-22b-ic-lora-colorization-0.9.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Colorization](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Colorization) | 0.9 GB | `models/loras/` | — |
| 15 | `ltx-2.3-22b-ic-lora-cross-eyed-0.9.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Cross-Eyed](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Cross-Eyed) | 0.3 GB | `models/loras/` | — |
| 16 | `ltx-2.3-22b-ic-lora-day-to-night-0.9.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Day-To-Night](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Day-To-Night) | 0.3 GB | `models/loras/` | — |
| 17 | `ltx-2.3-22b-ic-lora-deblur-0.9.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Deblur](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Deblur) | 0.9 GB | `models/loras/` | — |
| 18 | `ltx-2.3-22b-ic-lora-decompression-0.9.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Decompression](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Decompression) | 0.9 GB | `models/loras/` | — |
| 19 | `ltx-2.3-22b-ic-lora-dubit-0.9.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-DubIt](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-DubIt) | 2.5 GB | `models/loras/` | — |
| 20 | `ltx-2.3-22b-ic-lora-hdr-0.9.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-HDR](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-HDR) | 0.3 GB | `models/loras/` | — |
| 21 | `ltx-2.3-22b-ic-lora-hdr-scene-emb.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-HDR](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-HDR) | 13 MB | `models/loras/` | — |
| 22 | `ltx-2.3-22b-ic-lora-in-outpainting-0.9.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-In-Outpainting](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-In-Outpainting) | 1.3 GB | `models/loras/` | — |
| 23 | `ltx-2.3-22b-ic-lora-ingredients-0.9.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Ingredients](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Ingredients) | 1.3 GB | `models/loras/` | — |
| 24 | `ltx-2.3-22b-ic-lora-instant-shave-0.9.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Instant-Shave](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Instant-Shave) | 0.7 GB | `models/loras/` | — |
| 25 | `ltx-2.3-22b-ic-lora-motion-track-control-ref0.5.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Motion-Track-Control](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Motion-Track-Control) | 0.3 GB | `models/loras/` | video-motion-track, video-reimagine-combined |
| 26 | `ltx-2.3-22b-ic-lora-pixel-spatial-upscaler-x2-0.9.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Pixel-Spatial-Upscaler](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Pixel-Spatial-Upscaler) | 0.7 GB | `models/loras/` | — |
| 27 | `ltx-2.3-22b-ic-lora-pixel-spatial-upscaler-x4-0.9.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Pixel-Spatial-Upscaler](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Pixel-Spatial-Upscaler) | 0.7 GB | `models/loras/` | — |
| 28 | `ltx-2.3-22b-ic-lora-relight-1.0.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Relight](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Relight) | 0.3 GB | `models/loras/` | — |
| 29 | `ltx-2.3-22b-ic-lora-union-control-ref0.5.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Union-Control](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Union-Control) | 0.7 GB | `models/loras/` | video-reimagine-combined, video-union-control |
| 30 | `ltx-2.3-22b-ic-lora-water-simulation-0.9.safetensors` | [Lightricks/LTX-2.3-22b-IC-LoRA-Water-Simulation](https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Water-Simulation) | 0.9 GB | `models/loras/` | — |
| 31 | `ltx-2.3-22b-lora-cinemagraph-0.9.safetensors` | [Lightricks/LTX-2.3-22b-LoRA-Cinemagraph](https://huggingface.co/Lightricks/LTX-2.3-22b-LoRA-Cinemagraph) | 0.2 GB | `models/loras/` | — |
| 32 | `ltx-2.3-22b-lora-foley-v2a-1.0.safetensors` | [Lightricks/LTX-2.3-22b-LoRA-Foley-V2A](https://huggingface.co/Lightricks/LTX-2.3-22b-LoRA-Foley-V2A) | 0.2 GB | `models/loras/` | — |
| 33 | `ltx-2.5-22b-distilled-lora-450-bf16.safetensors` | [Lightricks/LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5) | 8.9 GB | `models/loras/` | — |
| 34 | `ltx-2.5-22b-ic-lora-alpha-gen-0.9.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-Alpha-Gen](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Alpha-Gen) | 1.3 GB | `models/loras/` | — |
| 35 | `ltx-2.5-22b-ic-lora-clean-plate-1.0.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-Clean-Plate](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Clean-Plate) | 0.3 GB | `models/loras/` | first-last-frame, image-to-video, ltx-upscale-2x, text-image-to-video, video-two-stage-hires (via stand-in name †) |
| 36 | `ltx-2.5-22b-ic-lora-colorization-0.9.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-Colorization](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Colorization) | 0.9 GB | `models/loras/` | — |
| 37 | `ltx-2.5-22b-ic-lora-day-to-night-0.9.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-Day-To-Night](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Day-To-Night) | 0.3 GB | `models/loras/` | — |
| 38 | `ltx-2.5-22b-ic-lora-deblur-0.9.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-Deblur](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Deblur) | 0.9 GB | `models/loras/` | — |
| 39 | `ltx-2.5-22b-ic-lora-decompression-0.9.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-Decompression](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Decompression) | 0.9 GB | `models/loras/` | — |
| 40 | `ltx-2.5-22b-ic-lora-ingredients-0.9.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-Ingredients](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Ingredients) | 1.3 GB | `models/loras/` | — |
| 41 | `ltx-2.5-22b-ic-lora-layout-to-render-1.0.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-Layout-To-Render](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Layout-To-Render) | 1.3 GB | `models/loras/` | — |
| 42 | `ltx-2.5-22b-ic-lora-pixel-spatial-upscaler-x2-1.0.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-Pixel-Spatial-Upscaler](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Pixel-Spatial-Upscaler) | 0.3 GB | `models/loras/` | — |
| 43 | `ltx-2.5-22b-ic-lora-refine-details-1.0.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-Refine-Details](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Refine-Details) | 1.3 GB | `models/loras/` | — |
| 44 | `ltx-2.5-22b-ic-lora-restore-1.0.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-Restore](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Restore) | 1.7 GB | `models/loras/` | — |
| 45 | `ltx-2.5-22b-ic-lora-sdr-to-hdr-1.0.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-SDR-To-HDR](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-SDR-To-HDR) | 1.3 GB | `models/loras/` | — |
| 46 | `ltx-2.5-22b-ic-lora-sdr-to-hdr-scene-emb.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-SDR-To-HDR](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-SDR-To-HDR) | 13 MB | `models/loras/` | — |
| 47 | `ltx-2.5-22b-ic-lora-water-simulation-0.9.safetensors` | [Lightricks/LTX-2.5-22b-IC-LoRA-Water-Simulation](https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Water-Simulation) | 0.9 GB | `models/loras/` | — |
| 48 | `ltx-2.5-22b-lora-cinemagraph-0.9.safetensors` | [Lightricks/LTX-2.5-22b-LoRA-Cinemagraph](https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Cinemagraph) | 0.2 GB | `models/loras/` | — |
| 49 | `ltx-2.5-22b-lora-slow-motion-control-1.0.safetensors` | [Lightricks/LTX-2.5-22b-LoRA-Slow-Motion-Control](https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Slow-Motion-Control) | 0.7 GB | `models/loras/` | — |
| 50 | `ltx-2.5-duration-head-bf16.safetensors` | [Lightricks/LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5) | 4 MB | `models/model_patches/` | — |
| 51 | `comfy_gemma_3_12B_it.safetensors` | [Comfy-Org/ltx-2](https://huggingface.co/Comfy-Org/ltx-2) | 24.4 GB | `models/text_encoders/` | — |
| 52 | `gemma4-12b-with-proj-ltx-2.5-bf16.safetensors` | [Lightricks/LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5) | 26.3 GB | `models/text_encoders/` | all 10 (via stand-in name †) |
| 53 | `gemma4_e2b_it_bf16.safetensors` | [Comfy-Org/gemma-4](https://huggingface.co/Comfy-Org/gemma-4) | 10.3 GB | `models/text_encoders/` | first-last-frame, image-to-video, ltx-upscale-2x, text-image-to-video, video-two-stage-hires |
| 54 | `ltx-2.5-audio-vae-bf16.safetensors` | [Lightricks/LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5) | 0.4 GB | `models/vae/` | all 10 |
| 55 | `ltx-2.5-video-vae-bf16.safetensors` | [Lightricks/LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5) | 1.5 GB | `models/vae/` | — |
| 56 | `ltx-2.5-video-vae-conv-bf16.safetensors` | [Lightricks/LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5) | 1.5 GB | `models/vae/` | first-last-frame, image-to-video, ltx-upscale-2x, text-image-to-video, video-lipsync-ltx25, video-motion-track, video-reimagine-combined, video-two-stage-hires, video-union-control |
| 57 | `video_depth_anything_vits.pth` | [depth-anything/Video-Depth-Anything-Small](https://huggingface.co/depth-anything/Video-Depth-Anything-Small) | 0.1 GB | `models/videodepthanything/` | — |

**57 / 57 needed files on the pod, 250 GB**. Recipes checked: 10 GPU (LTX) recipes in the app's `workflows/`.

† **App file-name stand-ins** (links `install-ltx-package.sh` makes, so the app's recipes, written for the 3090's int8 files, load the A100's bf16 files):

| App asks for | Pod gives it | Used by |
|---|---|---|
| `diffusion_models/ltx-2.5-22b-distilled-transformer-comfy-int8-convrot.safetensors` | `ltx-2.5-22b-distilled-transformer-bf16.safetensors` | first-last-frame, image-to-video, ltx-upscale-2x, text-image-to-video, video-audio-t2a, video-lipsync-ltx25, video-motion-track, video-reimagine-combined, video-two-stage-hires, video-union-control |
| `loras/lora_blank.safetensors` | `ltx-2.5-22b-ic-lora-clean-plate-1.0.safetensors` | first-last-frame, image-to-video, ltx-upscale-2x, text-image-to-video, video-two-stage-hires |
| `text_encoders/gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors` | `gemma4-12b-with-proj-ltx-2.5-bf16.safetensors` | first-last-frame, image-to-video, ltx-upscale-2x, text-image-to-video, video-audio-t2a, video-lipsync-ltx25, video-motion-track, video-reimagine-combined, video-two-stage-hires, video-union-control |
