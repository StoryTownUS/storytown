# Sizes that need one real run

The makers' docs (read 2026-11-13) print only a size NAME for these — no pixels — so the table (`src/lib/studio-bridge/pixel-table.ts`)
has no number and the app says the shape + "exact size shown after the first take". Measure each with one cheap run (ffprobe / the
returned width×height) and add it as `measured`. Kept in sync with `UNKNOWN_SIZES()` by `src/__tests__/pixel-sizes.test.ts`.

| Door | Setting: shapes | Doc read | Why no number |
|---|---|---|---|
| `fal-veo31:veo-3.1` | 720p: 9:16 · 1080p: 16:9, 9:16 · 4k: 16:9, 9:16 | https://cloud.google.com/vertex-ai/generative-ai/docs/models/veo/3-1-generate | Google lists 720p/1080p/4K names only (720p 16:9 measured 1280×720) |
| `fal-seedream-edit:seedream-v4-edit` | fixed: 1:1, 16:9, 9:16, 4:3, 3:4 | https://fal.ai/models/fal-ai/bytedance/seedream/v4/edit/llms.txt | wire sends fal's image_size enum; fal prints no pixels per enum (only "min area 921600, scaled up"); ByteDance's 1K/2K/4K table (docs.byteplus.com/en/docs/ModelArk/1541523) is for its own `size` word, not fal's enum |
| `fal-recraft-v4:recraft-v4-pro` | fixed: 1:1, 16:9, 9:16, 4:3, 3:4 | https://fal.ai/models/fal-ai/recraft/v4/pro/text-to-image/llms.txt | wire sends fal's image_size enum; Recraft's own V4 Pro table (recraft.ai/docs/api-reference/appendix.md, e.g. 16:9 = 2688×1536) is for its native `size`; fal doesn't say its enum maps to it |
| `bfl-flux-2-max:flux-2-max` | fixed: 16:9, 9:16, 1:1, 4:3, 3:2 | https://docs.bfl.ml/api-reference/models/generate-or-edit-an-image-with-flux2-[max].md | wire sends exact width/height (1920×1080 …) but BFL documents no rule that output = request or any rounding (1080 isn't a multiple of 16) |
| `google-omni:gemini-omni-1.2-flash` | 720p: 9:16 · 1080p: 16:9, 9:16 · 4k: 16:9, 9:16 | https://ai.google.dev/gemini-api/docs/omni | Google prints labels only ("720p output resolution"); 16:9 measured |
| `fal-ltx-fast-a2v:ltx-2-5-fast-a2v` | 1080p: 16:9 | https://fal.ai/models/lightricks/ltx-2.5/audio-to-video/fast/llms.txt | no size input on fal (only aspect_ratio) → one size, no picker; fal says "billed … at 1080p" — name only |
| `fal-ltx-pro-a2v:ltx-2-5-pro-a2v` | 1080p: 16:9 | https://fal.ai/models/lightricks/ltx-2.5/audio-to-video/pro/llms.txt | same as Fast: no size input, "billed … at 1080p" — name only |
| `kling:kling-v2-6` | 720p: 16:9 · 1080p: 16:9 | https://app.klingai.com/global/dev/document-api | Kling: "std … 720P / pro … 1080P" — names only |
| `kling:kling-v3` | 720p: 16:9 · 1080p: 16:9 | https://app.klingai.com/global/dev/document-api | names only |
| `fal-kling:kling-v2.6` | 1080p: 16:9, 9:16, 1:1 | https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/kling-video/v2.6/pro/text-to-video | fal has NO size field (only aspect_ratio) → one size (pro = 1080P, Kling docs), no picker; no pixels printed |
| `fal-kling-v3:kling-v3.0-pro` | 1080p: 9:16, 1:1 | https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/kling-video/v3/pro/text-to-video | no resolution field; 16:9 measured 1920×1080 |
| `fal-kling-v4:kling-v4` | 720p: 9:16, 1:1, 21:9 · 1080p: 16:9, 9:16, 1:1, 21:9 | https://fal.ai/models/kling/v4/text-to-video/llms.txt | names only ("720p", "1080p") |
| `fal-kling-v4-flash:kling-v4-flash` | 720p: 9:16, 1:1, 21:9 | https://fal.ai/models/kling/v4/flash/text-to-video/llms.txt | "Flash is 720p only" — name only |
| `luma-ray-video:ray-3.2` | 720p: 9:16, 3:4, 1:1, 4:3, 21:9 · 1080p: 9:16, 3:4, 1:1, 4:3, 16:9, 21:9 | https://docs.agents.lumalabs.ai/guides/videos/generation | "720p HD … 1080p Full HD" — names only |
| `fal-wan3:wan-3.0` | 720p: 16:9, 4:3, 1:1, 3:4, 9:16 · 1080p: 16:9, 4:3, 1:1, 3:4, 9:16 | https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation-api-reference | Alibaba: resolution 1080P/720P/480P, no size table for Wan 3.0 |
| `fal-minimax-h3:minimax-h3` | 720p: 21:9, 4:3, 1:1, 3:4, 9:16 · 1440p: 21:9, 4:3, 1:1, 3:4, 9:16 · 4k: 21:9, 16:9, 4:3, 1:1, 3:4, 9:16 | https://platform.minimax.io/docs/api-reference/video/generation/api/v2-video-generation.json | MiniMax prints names (768P/2K/4K) and an area range only |
| `fal-minimax-h3-max:minimax-h3-max` | 480p: 21:9, 4:3, 1:1, 3:4, 9:16 · 720p: 21:9, 16:9, 4:3, 1:1, 3:4, 9:16 · 1080p: 21:9, 16:9, 4:3, 1:1, 3:4, 9:16 | https://fal.ai/models/minimax/h3-max/text-to-video/llms.txt | names only |
| `fal-minimax-h3-max-turbo:minimax-h3-max-turbo` | 720p: 21:9, 16:9, 4:3, 1:1, 3:4, 9:16 · 1080p: 21:9, 16:9, 4:3, 1:1, 3:4, 9:16 | https://fal.ai/models/minimax/h3-max-turbo/text-to-video/llms.txt | names only |
| `fal-minimax-h3-max-ref:minimax-h3-max` | 720p: 16:9, 4:3, 1:1, 3:4, 9:16, 21:9 · 1080p: 16:9, 4:3, 1:1, 3:4, 9:16, 21:9 | https://fal.ai/models/minimax/h3-max/reference-to-video/llms.txt | names only |
| `fal-grok-video:grok-imagine-1.5` | 720p: 9:16, 1:1 | https://docs.x.ai/llms-full.txt | xAI: "720p | HD quality" — names only; only 16:9 has an example |
| `fal-happyhorse:happy-horse-1.1` | 720p: 16:9, 9:16, 1:1 · 1080p: 16:9, 9:16, 1:1 | https://www.alibabacloud.com/help/en/model-studio/happyhorse-text-to-video-api-reference | names only |
| `higgsfield:higgsfield/cinema-studio/4.0` | 480p: 16:9, 4:3, 1:1, 3:4, 9:16, 21:9 · 720p: 16:9, 4:3, 1:1, 3:4, 9:16, 21:9 | https://docs.higgsfield.ai/llms-full.txt | "480p", "720p" names only (the token formula uses width×height but never prints them) |
| `higgsfield:higgsfield-ai/soul/v2/standard` | fixed: 9:16, 16:9, 4:3, 3:4, 1:1, 2:3, 3:2 | https://docs.higgsfield.ai/llms-full.txt | "720p", "1080p" names only |
| `openrouter-video:minimax/hailuo-3` | 1440p: 9:16, 1:1 | https://openrouter.ai/api/v1/videos/models | supported_sizes null; 16:9 measured |
| `openrouter-video:minimax/hailuo-3-max` | 480p: 9:16, 1:1 · 720p: 16:9, 9:16, 1:1 | https://openrouter.ai/api/v1/videos/models | supported_sizes null |
| `openrouter-video:x-ai/grok-imagine-video-1.5` | 480p: 9:16, 1:1 · 720p: 9:16, 1:1 · 1080p: 16:9, 9:16, 1:1 | https://openrouter.ai/api/v1/videos/models | supported_sizes null for 1.5 (the older grok-imagine-video's list doesn't count) |
| `fal-ltx:ltx-2-5-shot-edit` | 720p, 1080p: the source clip's shape | https://fal.ai/models/lightricks/ltx-2.5/shot-edit/llms.txt | no size input (only the source clip, ≤1920×1080); fal prints no output pixels — expected the source's size, not yet measured (LTX-LATEST 2026-12-10) |

## measured 2026-11-13 (step 3 paid run, through the AD; file read back from the vault)
- `fal-kling:kling-v2.6` 1080p 16:9 → 1920×1080, 5 s asked → 5.042 s
- `fal-kling-v3:kling-v3.0-pro` 1080p 16:9 (its only size) → 1920×1080, 5 s asked → 5.042 s

## measured 2026-11-13 (step-3 paid run through the AD, real files: video element / ffprobe)
- VEED Video Background Removal (fal) — 960×544 · 2.994 s WebM (source 960×544 · 3 s)
- Bria Video Background Removal (fal) — 960×544 · 3.044 s WebM
- FlashVSR (fal, 2×) — 1920×1088 · 3.042 s
- Bria Video Upscaling (fal) — 1920×1088 · 3.044 s
- Topaz Denoise Video (fal) — 960×544 · 3.042 s, HEVC (Chromium can't decode)
- LTX 2.3 Quality Decompression (fal) — 960×576 · 5.042 s (from a 3 s 960×544 clip)
- LTX-2 19B Distilled Video to Video (fal) — 960×544 · 3.040 s
- LTX-2 19B Video to Video (fal) — 960×544 · 3.040 s
- Kling O3 Edit Standard (fal) — 1280×720 · 5.042 s (from 1920×1080; needs source ≥720 px tall)
- Luma Ray 3.2 V2V (fal) — 1920×1080 · 5.042 s
- MiniMax H3 Max 3D to Video (fal) — 1920×1080 · 3.042 s (from 960×544)
- MiniMax H3 Max Reference (fal) — 1344×768 · 5.184 s (ledger says "720p")
- MiniMax H3 Max Lip Sync (fal) — 480×640 · 5.958 s (portrait picture + 5.8 s voice)
- Stable Audio 2.5 (fal) — wav · 10.000 s
- Qwen Multi-Angle (fal) — 1536×1024 png (same as source)
