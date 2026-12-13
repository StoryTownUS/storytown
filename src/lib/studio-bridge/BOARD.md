# Studio Bridge board — GENERATED, do not edit

Built from the manifests by `src/__tests__/bridge-board.test.ts`. Rebuild: `UPDATE_BOARD=1 npx vitest run bridge-board`.
✅ = proven by a real run (route() uses it) · ⏳ = written, not proven yet (route() skips it) · ✖ = retired by the maker (never offered, refused if named).

## Per key — what it runs

| Key | Jobs | Engines |
|---|---|---|
| ComfyUI (your computer) `comfyUrl` | Text → picture ✅ | ComfyUI (Local) |
| Google `googleKey` | Text → picture ✅, Put characters in a picture ✅, Paint inside a mask ✅, Relight ✅, Edit by instruction ✅, Text → video ✅, Picture → video ✅, Start + end frame ✅, Writing / thinking ✅, Reading pictures ✅ | Nano Banana (Google); Nano Banana 2.1; Google AI · Gemini Omni Flash; Google AI |
| fal.ai `falKey` | Text → picture ✅, Picture edit ✅, Put characters in a picture ✅, New camera angle ✅, Paint inside a mask ✅, Upscale ✅, Cut out ✅, Expand picture ✅, Relight ⏳, Edit by instruction ✅, color-correction ⏳, Text → video ✅, Picture → video ✅, Video → video ✅, 3D blocking → video ✅, Extend video ⏳, Start + end frame ✅, Many keyframes ✅, Sound → video ✅, video-matte ⏳, upscale-video ✅, refine ✅, decompress ✅, clean-plate ⏳, hdr-look ⏳, color-grade ✅, colorize ⏳, restyle-video ✅, relight-video ✅, background-video ✅, region-edit-video ✅, vfx-video ✅, reimagine-performance ✅, finish-draft ✅, Maker prompt rewrite ✅, Voice ✅, Sound effects ✅, Music ✅, Lip-sync ✅, Performance transfer ✅, Writing / thinking ✅, Reading pictures ✅ | Nano Banana (fal); GPT Image (fal) ⏳; Real-ESRGAN; BiRefNet (Remove BG); FLUX.1 Fill (Expand / Inpaint); Bria Expand; Qwen Multi-Angle; Face Enhancement; CodeFormer; Recraft Crisp Upscale; Clarity Upscaler; IC-Light V2; Veo 3.1; FLUX.1 Kontext [pro]; Seedream 4.0 Edit; Topaz Generative Upscale; Bria RMBG 2.0; Recraft V4 [pro]; Ray 3.2 (Video to Video) · fal.ai ⏳; SeedVR2 Video Upscale; FlashVSR+ ⏳; Flux Video Upscale ⏳; LTX 2.5 Upscale ⏳; Gemini Omni Flash 1.2 Upscale ⏳; Crystal Upscaler [Video]; Topaz Upscale Video Generative; ByteDance Upscaler; Kandinsky Video SR 2.0; Video Upscaler ✖ retired by the maker 2026-12-08; LTX Alpha Gen ⏳; Bria Video Background Removal ⏳; VEED Video Background Removal ⏳; Bria Video Eraser ⏳; Bria Video Eraser (prompt) ⏳; Bria Video Eraser (keypoints) ⏳; Bria Video Upscaling ⏳; LTX 2.3 Quality Decompression ⏳; Topaz Denoise Video ⏳; Topaz Upscale Video Generative ⏳; Topaz Upscale Video Precision ⏳; Topaz Upscale Video Creative ⏳; Topaz SDR to HDR Video ⏳; LTX 2.3 22B Detailer ⏳; LTX 2.3 Quality HDR ⏳; LTX 2.3 Quality effects; LTX 2.5 SDR to HDR ⏳; LTX 2.3 Quality Colorization ⏳; fal Post-Processing Color Correction ⏳; Topaz Colorize Video ⏳; LTX Video 2.5 · fal.ai; LTX 2.3 Quality · Audio to Video ⏳; LTX 2.5 Fast · Audio to Video ⏳; LTX 2.5 Pro · Audio to Video ⏳; Seedance 2.5 · Audio to Video ⏳; Kling v2.6 · fal.ai; Kling 3.0 Pro; Kling 4.0; Kling 4.0 Flash; Kling O3 Edit · fal.ai; Seedance 2.0 · fal.ai; Seedance 2.5 · fal.ai; Wan 3.0 · fal.ai; FLUX 3 Max; Flux 3 · fal.ai; Seedance 2.5 Draft Complete · fal.ai ⏳; FLUX 3 Draft Enhance · fal.ai ⏳; MiniMax H3 · fal.ai; MiniMax H3 Max; MiniMax H3 Max Turbo ⏳; MiniMax H3 Max Reference ⏳; MiniMax H3 Max Extend ⏳; MiniMax H3 Max Relight ⏳; MiniMax H3 Max Camera ⏳; MiniMax H3 Max 3D to Video ⏳; MiniMax H3 Max Recast ⏳; Wan 2.2 Animate Replace; LivePortrait ⏳; Grok Imagine 1.5 · fal.ai; Happy Horse 1.1 · fal.ai ⏳; Eleven v3; SFX v3; CassetteAI Sound Effects; Eleven Music; Stable Audio 2.5; Eleven V4 (via fal.ai); Sync Lipsync 2.0; MiniMax H3 Max Lip Sync ⏳; Thinking models via fal.ai |
| OpenAI `openaiKey` | Text → picture ✅, Voice ✅, Writing / thinking ✅, Reading pictures ✅ | GPT Image; OpenAI Voice; OpenAI |
| Black Forest Labs `bflKey` | Put characters in a picture ⏳, Paint inside a mask ⏳ | FLUX.2 Max ⏳ |
| LTX `ltxDirectKey` | Text → video ✅, Picture → video ✅, Start + end frame ✅, Sound → video ✅, video-matte ⏳ | LTX Alpha Gen · Direct API ⏳; LTX Video · Direct API |
| Kling `klingKey` | Text → video ⏳, Picture → video ⏳, Motion control ⏳, reimagine-performance ⏳, Performance transfer ⏳ | Kling AI · v2 ⏳ |
| Runway `runwayKey` | Text → video ✅, Picture → video ✅, Video → video ✅, color-grade ✅, restyle-video ✅, relight-video ✅, background-video ✅, region-edit-video ✅, vfx-video ✅, reimagine-performance ✅, Performance transfer ✅ | Runway · Gen-3/4 |
| Replicate `replicateKey` | Text → video ⏳, Picture → video ⏳, Video → video ⏳, reimagine-performance ⏳, Performance transfer ⏳ | Replicate ⏳ |
| Luma `lumaKey` | Text → video ✅, Picture → video ✅, Video → video ⏳, Start + end frame ✅, restyle-video ⏳, relight-video ⏳, background-video ⏳, reimagine-performance ⏳, Performance transfer ⏳ | Luma Ray 3.2 ⏳; Luma Ray 3.2 |
| Akool `akoolKey` | reimagine-performance ⏳, Performance transfer ⏳ | Akool Character Swap ⏳ |
| Higgsfield `higgsfieldKey` | Text → picture ⏳, Text → video ⏳, Picture → video ⏳, Video → video ⏳, reimagine-performance ⏳, Performance transfer ⏳ | Higgsfield ⏳ |
| ElevenLabs `elevenlabsKey` | Voice ✅, Voice clone ✅, Sound effects ✅ | ElevenLabs |
| Hedra `hedraKey` | Lip-sync ⏳ | Hedra Character-3 ⏳ |
| Stability AI `stabilityKey` | Sound effects ⏳, Music ⏳ | Stable Audio 2.5 ⏳ |
| MiniMax `minimaxKey` | Voice ⏳ | MiniMax Voice ⏳ |
| Anthropic `anthropicKey` | Writing / thinking ✅, Reading pictures ✅ | Anthropic |
| OpenRouter `openrouterKey` | Text → picture ✅, Text → video ✅, Picture → video ✅, Start + end frame ✅, Writing / thinking ✅, Reading pictures ✅ | OpenRouter; Image (multi-model); OpenRouter · Video |
| Ollama (your computer) `ollamaBaseUrl` | Writing / thinking ✅ | Local (Ollama) |
| World Labs `worldlabsKey` | 3D world ✅ | World Labs · Marble |
| TMDB `tmdbKey` | Reference search ✅ | TMDB |
| Pexels `pexelsKey` | Reference search ✅ | Pexels |

## Per job — which keys can run it

| Job | Proven keys | Not proven yet | Free on your computer |
|---|---|---|---|
| Text → picture | ComfyUI, Google, fal.ai, OpenAI, OpenRouter | Higgsfield | — |
| Picture edit | fal.ai | — | — |
| Put characters in a picture | Google, fal.ai | Black Forest Labs | — |
| New camera angle | fal.ai | — | — |
| Paint inside a mask | Google, fal.ai | Black Forest Labs | Remove object (free) |
| Upscale | fal.ai | — | — |
| Cut out | fal.ai | — | Cut out (free) |
| Expand picture | fal.ai | — | — |
| Relight | Google | fal.ai | — |
| Edit by instruction | Google, fal.ai | — | — |
| color-correction | **none** | fal.ai | — |
| Text → video | fal.ai, Google, LTX, Runway, Luma, OpenRouter | Kling, Replicate, Higgsfield | — |
| Picture → video | fal.ai, Google, LTX, Runway, Luma, OpenRouter | Kling, Replicate, Higgsfield | — |
| Video → video | fal.ai, Runway | Replicate, Luma, Higgsfield | — |
| 3D blocking → video | fal.ai | — | — |
| Extend video | **none** | fal.ai | — |
| Motion control | **none** | Kling | — |
| Start + end frame | fal.ai, Google, LTX, Luma, OpenRouter | — | — |
| Many keyframes | fal.ai | — | — |
| Sound → video | LTX, fal.ai | — | — |
| video-matte | **none** | fal.ai, LTX | — |
| upscale-video | fal.ai | — | — |
| refine | fal.ai | — | — |
| decompress | fal.ai | — | — |
| clean-plate | **none** | fal.ai | — |
| hdr-look | **none** | fal.ai | — |
| color-grade | fal.ai, Runway | — | — |
| colorize | **none** | fal.ai | — |
| restyle-video | fal.ai, Runway | Luma | — |
| relight-video | fal.ai, Runway | Luma | — |
| background-video | fal.ai, Runway | Luma | — |
| region-edit-video | fal.ai, Runway | — | — |
| vfx-video | fal.ai, Runway | — | — |
| reimagine-performance | fal.ai, Runway | Kling, Replicate, Luma, Akool, Higgsfield | — |
| finish-draft | fal.ai | — | — |
| Maker prompt rewrite | fal.ai | — | — |
| Voice | ElevenLabs, fal.ai, OpenAI | MiniMax | — |
| Voice clone | ElevenLabs | — | — |
| Sound effects | ElevenLabs, fal.ai | Stability AI | — |
| Music | fal.ai | Stability AI | — |
| Lip-sync | fal.ai | Hedra | — |
| Performance transfer | fal.ai, Runway | Kling, Replicate, Luma, Akool, Higgsfield | — |
| 3D world | World Labs | — | — |
| Writing / thinking | Anthropic, OpenAI, Google, OpenRouter, fal.ai, Ollama | — | — |
| Reading pictures | Anthropic, OpenAI, Google, OpenRouter, fal.ai | — | — |
| Reference search | TMDB, Pexels | — | — |

## Guide frames on a video edit

| Engine | Model | Guide frames |
|---|---|---|
| Ray 3.2 (Video to Video) · fal.ai | Ray3.2 (Video to Video) | pinned at exact frames, up to 64 (not with `start_image_url`) |
| LTX Video 2.5 · fal.ai | LTX-2 19B Video to Video | Start + End only (`image_url` / `end_image_url`) |
| LTX Video 2.5 · fal.ai | LTX-2 19B Distilled Video to Video | Start + End only (`image_url` / `end_image_url`) |
| LTX Video 2.5 · fal.ai | LTX 2.5 Shot Edit | pinned at exact frames, up to 10 |
| Luma Ray 3.2 | Ray3.2 (video editing) | pinned at exact frames, up to 64 (not with `start_frame`) |

## Free tools on your computer (no key, nothing leaves the browser)

| Tool | Model | Licence |
|---|---|---|
| Cut out (free) | BiRefNet lite | MIT |
| Remove object (free) | LaMa (big-lama) | Apache-2.0 |
| Select object | SAM 2.1 Hiera Base+ | Apache-2.0 |
| Depth | Depth Anything V2 Small | Apache-2.0 |
