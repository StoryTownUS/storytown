/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Provider Registry
   
   Single source of truth for all registered ProviderManifests.
   Manifests self-register by being imported into this module.
   
   Usage:
     import { getProviderById, getProvidersForCapability } from '@/lib/studio-bridge/registry';
     const fal = getProviderById('fal-nano-banana');
     const imageProviders = getProvidersForCapability('text-to-image', keyBag);
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    Capability,
    CapabilityCategory,
    CapabilityCoverage,
} from './types';
import { CAPABILITY_CATEGORY } from './types';
import type { KeyBag } from '@/lib/ai/key-bag';
import { resolveKey } from '@/lib/ai/key-bag';

// ── Manifest Imports ──
// Each manifest file exports its manifest as a named export.
// Add new manifests here as they are created.
import { comfyUIManifest, kickoffComfyUISync } from './manifests/comfyui';
import { falNanoBananaManifest } from './manifests/fal-nano-banana';
import { falGptImageManifest } from './manifests/fal-gpt-image';
import { falEsrganManifest } from './manifests/fal-esrgan';
import { falBirefnetManifest } from './manifests/fal-birefnet';
import { falFluxFillManifest } from './manifests/fal-flux-fill';
import { falBriaExpandManifest } from './manifests/fal-bria-expand';
import { falQwenAnglesManifest } from './manifests/fal-qwen-angles';
import { falFaceEnhanceManifest, falRecraftUpscaleManifest, falClarityUpscaleManifest } from './manifests/fal-skin';
import { falCodeformerManifest } from './manifests/fal-codeformer';
import { falIclightManifest } from './manifests/fal-iclight';
import { falVeo31Manifest } from './manifests/fal-veo31';
import { falFluxKontextManifest } from './manifests/fal-flux-kontext';
import { falSeedreamEditManifest } from './manifests/fal-seedream-edit';
import { falTopazUpscaleManifest } from './manifests/fal-topaz-upscale';
import { falLumaModifyManifest } from './manifests/fal-luma-modify';
import { falSeedvrManifest } from './manifests/fal-seedvr';
// import { falFlashvsrManifest } from './off-models/fal-flashvsr';   // RETIRED 2026-12-08, see below
import { falFluxVideoUpscaleManifest, falLtx25UpscaleManifest, falFlashvsrPlusManifest } from './manifests/fal-upres-upscalers';
import { falGeminiOmniUpscaleManifest, falCrystalVideoUpscaleManifest, falTopazStarlightUpscaleManifest, falBytedanceUpscalerManifest, falKandinskyVideoSrManifest, falVideoUpscalerManifest } from './manifests/fal-upres-upscalers-2';
import { falBriaRmbgManifest } from './manifests/fal-bria-rmbg';
import { falBriaVideoMatteManifest } from './manifests/fal-bria-video-matte';
import { falVeedVideoMatteManifest } from './manifests/fal-veed-video-matte';
import { falLtxAlphaGenManifest } from './manifests/fal-ltx-alpha-gen';
import { ltxDirectAlphaGenManifest } from './manifests/ltx-direct-alpha-gen';
import { falBriaCleanPlateManifest } from './manifests/fal-bria-clean-plate';
import { falBriaErasePromptManifest } from './manifests/fal-bria-erase-prompt';
import { falBriaEraseKeypointsManifest } from './manifests/fal-bria-erase-keypoints';
import { falBriaVideoUpscaleManifest } from './manifests/fal-bria-video-upscale';
import { falLtxDecompressionManifest } from './manifests/fal-ltx-decompression';
import { falTopazVideoDenoiseManifest } from './manifests/fal-topaz-video-denoise';
import { falTopazVideoRefineManifest } from './manifests/fal-topaz-video-refine';
import { falTopazVideoPrecisionManifest } from './manifests/fal-topaz-video-precision';
import { falTopazVideoCreativeManifest } from './manifests/fal-topaz-video-creative';
import { falTopazSdrToHdrManifest } from './manifests/fal-topaz-sdr-to-hdr';
import { falLtxDetailerManifest } from './manifests/fal-ltx-detailer';
import { falLtxHdrManifest } from './manifests/fal-ltx-hdr';
import { falLtxColorizationManifest } from './manifests/fal-ltx-colorization';
import { falLtxQualityEffectsManifest } from './manifests/fal-ltx-quality-effects';
import { falLtx25HdrManifest } from './manifests/fal-ltx-25-hdr';
import { falColorCorrectionManifest } from './manifests/fal-color-correction';
import { falTopazColorizeVideoManifest } from './manifests/fal-topaz-colorize-video';
import { falRecraftV4Manifest } from './manifests/fal-recraft-v4';
import { nanoBananaManifest } from './manifests/nano-banana';
import { bflFlux2MaxManifest } from './manifests/bfl-flux-2-max';
// Google image: Nano Banana 2.1 — Interactions API (its own manifest; NB2/NB Pro stay on generateContent).
import { googleNanoBanana21Manifest } from './manifests/google-nano-banana-21';
import { openaiManifest } from './manifests/openai';
import { openaiTTSManifest } from './manifests/openai-tts';
import { ltxDirectManifest } from './manifests/ltx-direct';
import { runwayManifest } from './manifests/runway';
import { elevenlabsManifest } from './manifests/elevenlabs';
import { falElevenlabsV4Manifest } from './manifests/fal-elevenlabs-v4';
import { falSyncLipsyncManifest, falMinimaxH3LipsyncManifest, hedraLipsyncManifest } from './manifests/lipsync';
import { stabilityAudioManifest, minimaxTtsManifest } from './manifests/sound-direct';
import { falElevenlabsV3Manifest, falElevenlabsSfxManifest, falCassetteSfxManifest, falElevenlabsMusicManifest, falStableAudio25Manifest } from './manifests/fal-audio';
// Google video: ONE dispatcher. gemini-omni-1.1-flash replaced the three Veo
// preview ids Google shut down 2026-10-22 (deprecations page). google-veo /
// google-veo-fast / google-veo-lite are alias-only now — see PROVIDER_ALIASES
// below (old saved projects resolve to google-omni; no menu entries for them).
import { googleOmniManifest } from './manifests/google-omni';
import { klingManifest } from './manifests/kling';
import { falKlingManifest } from './manifests/fal-kling';
import { falKlingV3Manifest } from './manifests/fal-kling-v3';
import { falKlingV4Manifest, falKlingV4FlashManifest } from './manifests/fal-kling-v4';
import { falKlingO3EditManifest } from './manifests/fal-kling-o3-edit';
import { wanReplicateManifest } from './manifests/wan-replicate';
import { falLtxManifest } from './manifests/fal-ltx';
import { falLtxA2vManifest } from './manifests/fal-ltx-a2v';
import { falLtxFastA2vManifest } from './manifests/fal-ltx-fast-a2v';
import { falLtxProA2vManifest } from './manifests/fal-ltx-pro-a2v';
import { FAL_SEEDANCE_MANIFEST } from './manifests/fal-seedance';
import { FAL_SEEDANCE_2_5_MANIFEST } from './manifests/fal-seedance-2.5';
import { falSeedanceA2vManifest } from './manifests/fal-seedance-a2v';
import { FAL_WAN3_MANIFEST } from './manifests/fal-wan3';
import { FAL_FLUX3_MANIFEST } from './manifests/fal-flux3';
import { falFlux3DraftEnhanceManifest } from './manifests/fal-flux3-draft-enhance';
import { falSeedance25DraftCompleteManifest } from './manifests/fal-seedance-2.5-draft-complete';
import { FAL_FLUX_3_MAX_MANIFEST } from './manifests/fal-flux-3-max';
import { FAL_MINIMAX_H3_MANIFEST } from './manifests/fal-minimax-h3';
import { FAL_MINIMAX_H3_MAX_MANIFEST } from './manifests/fal-minimax-h3-max';
import {
    FAL_MINIMAX_H3_MAX_TURBO_MANIFEST,
    FAL_MINIMAX_H3_MAX_REF_MANIFEST,
    FAL_MINIMAX_H3_MAX_EXTEND_MANIFEST,
    FAL_MINIMAX_H3_MAX_RELIGHT_MANIFEST,
    FAL_MINIMAX_H3_MAX_CAMERA_MANIFEST,
    FAL_MINIMAX_H3_MAX_3D_MANIFEST,
} from './manifests/fal-minimax-h3-max-extras';
import { FAL_MINIMAX_H3_MAX_RECAST_MANIFEST } from './manifests/fal-minimax-h3-max-recast';
import { FAL_LIVE_PORTRAIT_MANIFEST } from './manifests/fal-live-portrait';
import { FAL_WAN_ANIMATE_REPLACE_MANIFEST } from './manifests/fal-wan-animate-replace';
import { akoolManifest } from './manifests/akool';
import { FAL_GROK_VIDEO_MANIFEST } from './manifests/fal-grok-video';
import { FAL_HAPPYHORSE_MANIFEST } from './manifests/fal-happyhorse';
// import { FAL_MAREY_MANIFEST, FAL_MAREY_TRANSFER_MANIFEST } from './off-models/fal-marey';   // OFF, see below
import { lumaRayManifest } from './manifests/luma-ray';
import { lumaRayVideoManifest } from './manifests/luma-ray-video';
// LLM manifests — coverage + Settings rendering (routing via llm-resolver)
import { openaiLLMManifest } from './manifests/openai-llm';
import { googleLLMManifest } from './manifests/google-llm';
import { anthropicLLMManifest } from './manifests/anthropic-llm';
import { openrouterLLMManifest } from './manifests/openrouter-llm';
import { falLLMManifest } from './manifests/fal-llm';
import { ollamaLLMManifest } from './manifests/ollama-llm';
import { openrouterImageManifest } from './manifests/openrouter-image';
import { openrouterVideoManifest } from './manifests/openrouter-video';
// Higgsfield (t_ac988d43): promoted out of coming-soon — one pasted key, three
// models (Genjutsu motion transfer, Cinema Studio 4.0 video, Soul 2 image).
import { higgsfieldManifest } from './manifests/higgsfield';
// 3D world — World Labs Marble (t_90080b0e: promoted out of coming-soon; real call)
import { worldLabsManifest } from './manifests/world-labs';
// Coming Soon — display-only stubs (never routed)
import {
    hedraManifest, syncLabsManifest,
    sunoManifest, minimaxManifest, stabilityManifest,
    wavespeedManifest, runwareManifest, pixazoManifest,
    novitaManifest, freepikManifest,
    bflManifest,
} from './manifests/coming-soon';
// Reference libraries — searched by the Look Space browser, never routed for generation
import { tmdbManifest, pexelsManifest } from './manifests/reference-libraries';

// ─── The Registry ───

/**
 * All registered provider manifests.
 * Order doesn't matter — lookups use id and priority sorting.
 */
export const PROVIDERS: ProviderManifest[] = [
    // ── Image ──
    comfyUIManifest,           // Directive #68: ComfyUI on the user's own GPU (priority 0, local)
    nanoBananaManifest,        // Sprint 2: Google AI / Gemini direct (priority 1)
    googleNanoBanana21Manifest, // Google AI · Nano Banana 2.1 (gemini-nano-banana-2.1) via the Interactions API (priority 2, t_a2242a6f)
    falNanoBananaManifest,     // Sprint 1: fal.ai · Nano Banana Pro (priority 2)
    openaiManifest,            // Sprint 2: OpenAI DALL-E 3 / GPT Image 1 (priority 3)
    falGptImageManifest,       // 2026-12-11: fal.ai · GPT Image 2.6 Sunburst + Flare — same models as openai, second door ('text-to-image'+'instruct-edit'+'inpaint' w/ mask, FAL_KEY, wireVerified:false)
    falEsrganManifest,         // Step 4: fal.ai · Real-ESRGAN image upscale ('upscale' capability)
    falBirefnetManifest,       // Remove BG: fal.ai · BiRefNet v2 ('remove-background' capability, FAL_KEY, wireVerified:true — live-verified 2026-10-12)
    falFluxFillManifest,       // Expand/Inpaint: fal.ai · FLUX.1 Fill ('outpaint'+'inpaint', mask-based, FAL_KEY, wireVerified:true — live-verified 2026-10-12, priority 2 for 'inpaint' behind nano-banana)
    falBriaExpandManifest,     // Expand (no-mask): fal.ai · Bria Expand ('outpaint', frame-geometry — no mask, priority 3, FAL_KEY, wireVerified:true — live-verified 2026-11-06, t_af9cdb30)
    falQwenAnglesManifest,     // Coverage: fal.ai · Qwen Multi-Angle ('character-angle' capability)
    falFaceEnhanceManifest,    // Skin: fal.ai · Face Enhancement ('image-edit')
    falCodeformerManifest,     // Skin: fal.ai · CodeFormer face repair ('image-edit', priority 2 behind Face Enhancement, FAL_KEY, wireVerified:true — live-verified 2026-11-06, t_af9cdb30)
    falRecraftUpscaleManifest, // Skin: fal.ai · Recraft Crisp Upscale ('upscale')
    falClarityUpscaleManifest, // Skin: fal.ai · Clarity Upscaler ('upscale')
    falIclightManifest,        // Relight: fal.ai · IC-Light V2 ('relight', priority 2 behind nano-banana, FAL_KEY, wireVerified:true — live-verified 2026-10-12, async queue lifecycle)
    falVeo31Manifest,          // Video: fal.ai · Veo 3.1 ('text-to-video'+'image-to-video'+'keyframed-start-end', priority 2, FAL_KEY, async queue, native audio, wireVerified:true, RETIRING 2026-11-17 — see manifest header for why no Google-key door exists for Veo 3.1 GA, t_9c98794d)
    falFluxKontextManifest,    // Instruct-edit: fal.ai · FLUX.1 Kontext [pro] ('instruct-edit', priority 2 behind nano-banana, FAL_KEY, wireVerified:true — live-verified 2026-10-12)
    falSeedreamEditManifest,   // Unified edit/composite: fal.ai · Seedream 4.0 Edit ('instruct-edit'+'character-composite', priority 3, FAL_KEY, wireVerified:true — live-verified 2026-10-12, keeps source aspect via image_size)
    falTopazUpscaleManifest,   // Pro upscale: fal.ai · Topaz Generative Upscale ('upscale', FAL_KEY, wireVerified:true — live-verified 2026-10-12)
    falBriaRmbgManifest,       // Remove BG: fal.ai · Bria RMBG 2.0 ('remove-background', commercial-safe, FAL_KEY, wireVerified:true — live-verified 2026-10-12)
    falRecraftV4Manifest,      // Typography T2I: fal.ai · Recraft V4 [pro] ('text-to-image', FAL_KEY, wireVerified:true — live-verified 2026-10-12)
    bflFlux2MaxManifest,       // BRIDGE-S3: Black Forest Labs · FLUX.2 Max direct ('character-composite'+'inpaint', BFL_API_KEY, wireVerified:false — legacy image-router 'flux-kontext'/'flux-inpaint' stay as fallback until Axon proves it)
    // ── Video ──
    falLumaModifyManifest,     // Video to Video (Restyle / Reimagine): fal.ai · Luma Ray 2 (Flash) Modify (FAL_KEY, live-verified 2026-10-18)
    falSeedvrManifest,         // Video to Video (Upscale): fal.ai · SeedVR2 clip upscaler to 4K (FAL_KEY, live-verified 2026-10-26, t_1c7d465c — replaces the gated HF 4K-video-upscale recipe)
    // RETIRED 2026-12-08: FlashVSR (fal-ai/flashvsr/upscale/video) — fal: "This endpoint is deprecated — This model is no
    // longer supported." Code kept in off-models/fal-flashvsr.ts; a saved pick opens on FlashVSR+ (retired-models.ts).
    // falFlashvsrManifest,
    falFlashvsrPlusManifest,   // UPRES LADDER 2026-12-08: fal.ai · FlashVSR+ (openimaginglab/flashvsr-plus), 1-4x to about 4K — replaces FlashVSR (wireVerified:false)
    falFluxVideoUpscaleManifest, // UPRES LADDER 2026-12-08: fal.ai · Flux Video Upscale (blackforestlabs/flux-video-upscale), 1080p/2K/4K (wireVerified:false)
    falLtx25UpscaleManifest,   // UPRES LADDER 2026-12-08: fal.ai · LTX 2.5 Upscale (lightricks/ltx-2.5/upscale), 1080p/4K/8K (wireVerified:false)
    // MORE UPSCALERS (owner GO 2026-12-08): six more Upscale-card engines on fal (manifests/fal-upres-upscalers-2.ts, wireVerified:false)
    falGeminiOmniUpscaleManifest,     // Gemini Omni Flash 1.2 Upscale (google/gemini-omni-flash/v1.2/upscale), 720p/1080p/4K
    falCrystalVideoUpscaleManifest,   // Crystal Upscaler [Video] (clarityai/crystal-video-upscaler), up to 5K, wireVerified:true — live-verified 2026-12-08 (1914×810 and 2546×1080 from 1472×624)
    falTopazStarlightUpscaleManifest, // Topaz Upscale Video Generative / Starlight (topaz/upscale/video/generative), up to 4K, wireVerified:true — live-verified 2026-12-08 (2544×1078 from 1472×624)
    falBytedanceUpscalerManifest,     // ByteDance Upscaler (fal-ai/bytedance-upscaler/upscale/video), up to 8K
    falKandinskyVideoSrManifest,      // Kandinsky Video SR 2.0 (kandinsky/video-sr/v2), x2/x2.25/x4
    falVideoUpscalerManifest,         // Video Upscaler (fal-ai/video-upscaler, RealESRGAN), x1-x8
    falLtxAlphaGenManifest, // ltx-alpha-gen-api (owner 2026-11-27): LTX Alpha Gen on fal — the Matte card's first choice ('video-matte', FAL_KEY)
    ltxDirectAlphaGenManifest, // ltx-alpha-gen-api: LTX Alpha Gen on the LTX key ('video-matte', ltxDirectKey) — second
    falBriaVideoMatteManifest, // TOOLS-C1: fal.ai · Bria Video Background Removal ('video-matte' capability, priority 1, FAL_KEY, wireVerified:false)
    falVeedVideoMatteManifest, // TOOLS-C1: fal.ai · VEED Video Background Removal ('video-matte' capability, priority 2, FAL_KEY, wireVerified:false)
    falBriaCleanPlateManifest, // TOOLS-C2: fal.ai · Bria Video Eraser (mask) ('clean-plate' capability, FAL_KEY, wireVerified:false)
    falBriaErasePromptManifest, // TOOLS-C5 (2026-11-08): fal.ai · Bria Video Eraser (prompt) ('clean-plate' capability, FAL_KEY, wireVerified:false, usable today)
    falBriaEraseKeypointsManifest, // TOOLS-C5 (2026-11-08): fal.ai · Bria Video Eraser (keypoints) ('clean-plate' capability, FAL_KEY, wireVerified:false, usable today)
    falBriaVideoUpscaleManifest, // TOOLS-C4 (2026-11-08, owner exception): fal.ai · Bria Video Upscaling 2x/4x 8K ('upscale-video' capability, FAL_KEY, wireVerified:false, usable today)
    falLtxDecompressionManifest, // TOOLS-C2: fal.ai · LTX 2.3 Quality Decompression ('decompress' capability, FAL_KEY, wireVerified:false)
    falTopazVideoDenoiseManifest, // TOOLS-C5 (2026-11-08): fal.ai · Topaz Denoise Video / Nyx ('decompress' capability, FAL_KEY, wireVerified:false, usable today)
    falTopazVideoRefineManifest, // TOOLS-C2: fal.ai · Topaz Upscale Video Generative / Starlight ('refine' capability, FAL_KEY, wireVerified:false)
    falTopazVideoPrecisionManifest, // TOPAZ-TRIO (2026-11-23): fal.ai · Topaz Precision (job 'upscale-video', FAL_KEY, wireVerified:false, usable today)
    falTopazVideoCreativeManifest,  // TOPAZ-TRIO (2026-11-23): fal.ai · Topaz Creative / Astra 2 (job 'upscale-video', FAL_KEY, wireVerified:false, usable today)
    falTopazSdrToHdrManifest,       // TOPAZ-TRIO (2026-11-23): fal.ai · Topaz SDR to HDR / Hyperion 2.5 ('hdr-look', job 'grade' beside LTX 2.3 HDR, FAL_KEY, wireVerified:false, usable today)
    falLtxDetailerManifest, // TOOLS-C5 (2026-11-08): fal.ai · LTX 2.3 22B Detailer ('refine' capability, FAL_KEY, wireVerified:false, usable today)
    falLtxHdrManifest,         // TOOLS-C3: fal.ai · LTX 2.3 Quality HDR ('hdr-look' capability, job 'grade', FAL_KEY, status not tested)
    falLtxQualityEffectsManifest, // LTX-LATEST 2026-12-10: LTX 2.3 Quality Day to Night / Clean Plate / Water Simulation / Render to Real on the Change it cards
    falLtx25HdrManifest, // LTX-LATEST 2026-12-10: LTX 2.5 SDR to HDR on the HDR card ('hdr-look')
    falLtxColorizationManifest, // TOOLS-C3: fal.ai · LTX 2.3 Quality Colorization ('colorize' capability, job 'colorize', FAL_KEY, status not tested)
    falColorCorrectionManifest, // TOOLS-C3: fal.ai · post-processing/color-correction ('color-correction' capability, job 'grade', PICTURES ONLY, FAL_KEY, status not tested)
    falTopazColorizeVideoManifest, // TOOLS-C3: fal.ai · Topaz Colorize Video ('colorize' capability, job 'colorize', FAL_KEY, status not tested)
    googleOmniManifest,        // Google video: Gemini Omni Flash (gemini-omni-1.1-flash) — the ONE Google dispatcher (priority 1, video). Replaces the Veo previews shut down 2026-10-22.
    ltxDirectManifest,         // Sprint 4: LTX Video direct API (priority 2, video)
    falLtxManifest,            // Sprint 4: LTX 2.3 via fal.ai queue (priority 3, video, FAL_KEY)
    falLtxA2vManifest,         // LTX 2.3 Quality audio-to-video via fal.ai queue (priority 4, video, FAL_KEY, secondary fallback)
    falLtxFastA2vManifest,     // LTX 2.5 Fast a2v (dedicated manifest): lightricks/ltx-2.5/audio-to-video/fast, 2–20 s (priority 3, video, FAL_KEY)
    falLtxProA2vManifest,      // LTX 2.5 Pro a2v (dedicated manifest): lightricks/ltx-2.5/audio-to-video/pro, 2–10 s, higher quality (priority 3, video, FAL_KEY)
    falSeedanceA2vManifest,    // Seedance 2.5 audio-to-video (owner pick 2026-10-19): audio ref drives rhythm, image ref carries the look, 480p default (priority 2)
    klingManifest,             // Phase 1: native Kling AI JWT auth + async — DORMANT (wireVerified:false); future native option
    falKlingManifest,          // Kling v2.6 via fal.ai — AD-fireable path (FAL_KEY, native audio, first/last) (priority 2, video)
    falKlingV3Manifest,        // Kling 3.0 Pro via fal.ai — 3–15s, 720p/1080p, native audio, multi-shot, first+last (FAL_KEY, priority 2, video)
    falKlingV4Manifest,        // Kling 4.0 via fal.ai — 3–30s, 720p/1080p, start + optional end frame (FAL_KEY, video)
    falKlingV4FlashManifest,   // Kling 4.0 Flash via fal.ai — a DIFFERENT model: 3–20s, 720p only, start frame only (FAL_KEY, video)
    falKlingO3EditManifest,    // Reimagine: Kling O3 Edit video-to-video — keeps performance+audio, swaps actor/set (FAL_KEY, 3 tiers, t_2ff49b9b)
    runwayManifest,            // Sprint 4: Runway Gen-3/4 async lifecycle + Aleph 2.0 video-edit (priority 3, video; t_2ff49b9b added aleph2)
    wanReplicateManifest,      // Phase 1: Wan via Replicate (priority 4, video)
    lumaRayManifest,           // Performance Reimagination: Luma Ray 3.2 video_edit (priority 1, perf-transfer)
    lumaRayVideoManifest,      // Luma Ray 3.2 text/image-to-video on the Luma key (Luma Agents API, video)
    FAL_SEEDANCE_MANIFEST,     // WO-004: Seedance 2.0 video-conditioning (3D blocking → styled video)
    FAL_SEEDANCE_2_5_MANIFEST, // Seedance 2.5: up-to-30s single-pass I2V + native synced audio (priority 2, video)
    FAL_WAN3_MANIFEST,         // Wan 3.0 (fal): 2–30s T2V/I2V, up to 1080p, native audio, first+optional last frame (wireVerified:false)
    FAL_FLUX_3_MAX_MANIFEST,   // FLUX 3 Max (fal): BFL post-trained FLUX 3 — T2V/I2V(first+last)/keyframes(≤10), 5–20s, 720p/1080p, native audio, reasoning_level (priority 1, owner pick 2026-10-21)
    FAL_FLUX3_MANIFEST,        // Flux 3 (fal): BFL frontier native-audio I2V, 5–20s, 720p/1080p (wireVerified:false)
    // UPRES LADDER (2026-12-08): the makers' own "finish a draft" doors (job 'finish-draft' — same take, bigger).
    falSeedance25DraftCompleteManifest, // Seedance 2.5 draft/complete → 1080p / 4K
    falFlux3DraftEnhanceManifest,       // FLUX 3 draft-enhance → full-quality 1080p
    FAL_MINIMAX_H3_MANIFEST,   // MiniMax H3 (fal): up to 2K/15s @24fps, native stereo audio, first+last frame, T2V/I2V (wireVerified:false)
    FAL_MINIMAX_H3_MAX_MANIFEST, // MiniMax H3 Max (fal): post-trained H3, up to 1080P/15s, first+last frame, prompt_expansion_mode, target_audio_url (wireVerified:false)
    // ── MiniMax H3 Max extras (fal) — t_4f84858e: link the remaining H3 Max endpoints
    //    into the tools the app ALREADY has (no new tools). Each is its own endpoint
    //    → its own manifest.
    FAL_MINIMAX_H3_MAX_TURBO_MANIFEST,   // H3 Max Turbo: t2v/i2v, faster/cheaper, 5–15s, up to 1080P
    FAL_MINIMAX_H3_MAX_REF_MANIFEST,     // H3 Max Reference to Video → video-conditioning (where Seedance 2.5 ref is)
    FAL_MINIMAX_H3_MAX_EXTEND_MANIFEST,  // H3 Max Extend Video → extend-video
    FAL_MINIMAX_H3_MAX_RELIGHT_MANIFEST, // H3 Max Relight → relight (next to iclight-v2)
    FAL_MINIMAX_H3_MAX_CAMERA_MANIFEST,  // H3 Max Camera Controls → character-angle (the 'angles' / Coverage tool)
    FAL_MINIMAX_H3_MAX_3D_MANIFEST,      // H3 Max 3D to Video → video-to-video (AXON: joins the EXISTING tool; no new screen)
    FAL_MINIMAX_H3_MAX_RECAST_MANIFEST,  // H3 Max Recast → performance-transfer (t_7cfc255d: GRID price gap, no door at all before this)
    FAL_WAN_ANIMATE_REPLACE_MANIFEST, // same-model-doors-tools 2026-11-27: Wan 2.2 Animate Replace's fal door (same model as wan-replicate's)
    FAL_LIVE_PORTRAIT_MANIFEST,  // VIDEO-GRID 2026-11-11: LivePortrait expression transfer → performance-transfer (was the perf router's own fal call; price not published)
    akoolManifest,               // VIDEO-GRID 2026-11-11: Akool Character Swap V5 → performance-transfer (was the perf router's own call; price not published)
    FAL_GROK_VIDEO_MANIFEST,   // Grok Imagine 1.5 (fal): xAI, 6–15s @24fps 720p, native single-pass audio, still→video (wireVerified:false)
    FAL_HAPPYHORSE_MANIFEST,   // Happy Horse 1.1 (fal): Alibaba #1 talking-head/lip-sync, up to 1080p/15s, T2V only (wireVerified:false)
    // OFF (owner 2026-11-29): Marey Realism V1.5 — fal sunsets it Nov 30, 2026 (fal changelog 2026-11-20; live run
    // 2026-11-29 = 422 "Failed to generate video"); Moonvalley's own API is a waitlist. Code kept in
    // off-models/fal-marey.ts — move it back to manifests/ and re-add these two lines if Moonvalley reopens access.
    // FAL_MAREY_MANIFEST, FAL_MAREY_TRANSFER_MANIFEST,
    higgsfieldManifest,        // Higgsfield (t_ac988d43): Genjutsu motion transfer + Cinema Studio 4.0 video + Soul 2 image; ONE pasted key (wireVerified:false)
    // ── Audio ──
    elevenlabsManifest,        // Sprint 4.7: ElevenLabs TTS (priority 1, audio)
    falElevenlabsV3Manifest,      // Bridge S4 · fal sound engines moved out of audio-router (fal-audio.ts)
    falElevenlabsSfxManifest,
    falCassetteSfxManifest,
    falElevenlabsMusicManifest,
    falStableAudio25Manifest,
    falElevenlabsV4Manifest,  // fal.ai · Eleven V4 TTS ('text-to-speech', priority 2 behind direct ElevenLabs, FAL_KEY, async queue, wireVerified:false, t_af9cdb30)
    // ── Lip-sync (SOUND-GRID: ids = the grid's lipsync-router doors; through route(), not the router's own fetches) ──
    falSyncLipsyncManifest,
    falMinimaxH3LipsyncManifest,
    hedraLipsyncManifest,      // GRID-GAPS: Hedra Character-3 on a Hedra key (current /web-app/public API; price not published by Hedra → click)
    // ── Sound on the maker's own key (GRID-GAPS: back on the grid — manifests/sound-direct.ts) ──
    stabilityAudioManifest,
    minimaxTtsManifest,
    openaiTTSManifest,         // t_4d00c360: OpenAI TTS (priority 2, audio) — split from `openai` (image), wireVerified:true
    // ── LLM (writing / chat) ──
    anthropicLLMManifest,      // Priority 1: Claude Sonnet/Haiku
    openaiLLMManifest,         // Priority 2: GPT-4o / GPT-5
    googleLLMManifest,         // Priority 3: Gemini 3.6 Flash
    openrouterLLMManifest,     // Batch 1: OpenRouter gateway — Llama, DeepSeek, Qwen, Mistral
    falLLMManifest,            // t_18de244f: Claude/GPT/Gemini via fal.ai — one key, no direct provider needed
    ollamaLLMManifest,         // Local: Ollama (Muse) — free, no key, last-resort priority (AD forces it)
    openrouterImageManifest,   // Phase 3: OpenRouter image — Nano Banana 2, GPT Image, FLUX via one key
    openrouterVideoManifest,   // Phase 4: OpenRouter video — Seedance, Veo, Kling via one key
    // ── 3D World ──
    worldLabsManifest,         // 3D World: World Labs Marble (t_90080b0e — real manifest, capability '3d-world')
    // ── Coming Soon (display-only — never routed) ──
    hedraManifest,             // Lip-Sync: Hedra Character-1
    syncLabsManifest,          // Lip-Sync: Sync Labs
    sunoManifest,              // Music: Suno
    minimaxManifest,           // Music/TTS: MiniMax
    stabilityManifest,         // Music/SFX: Stability AI
    wavespeedManifest,         // Aggregator: WaveSpeed
    runwareManifest,           // Aggregator: Runware
    pixazoManifest,            // Aggregator: Pixazo
    novitaManifest,            // Aggregator: Novita AI
    freepikManifest,           // Aggregator: Freepik
    bflManifest,               // Image: BFL (Flux direct)
    // ── Reference libraries (Look Space browser — 'reference-search', never routed) ──
    tmdbManifest,              // TMDB: cinematic film stills / backdrops / posters
    pexelsManifest,            // Pexels: photographic references
];

// ─── O(1) Lookup Index ───

const PROVIDER_INDEX = new Map<string, ProviderManifest>();
for (const m of PROVIDERS) {
    if (PROVIDER_INDEX.has(m.id)) {
        throw new Error(`Studio Bridge: Duplicate provider ID "${m.id}" in registry`);
    }
    PROVIDER_INDEX.set(m.id, m);
}

// ─── Provider Aliases (retired ids → their live replacement) ───
// Old saved projects store a provider id; when the maker retires that id we
// keep the project loadable by resolving the alias to the live manifest. These
// ids are NOT menu entries — they are simply "this name means that provider now".
//
// google-veo / google-veo-fast / google-veo-lite: the three Veo preview ids
// (and the models they named) were shut down by Google on 2026-10-22
// (ai.google.dev/gemini-api/docs/deprecations, Veo table) — replacement
// `gemini-omni-1.1-flash`, whose ONE manifest is `google-omni`.
// BRIDGE-S5 (exact model, owner 2026-11-06): an old 'google-veo' pick was Veo 3.1
// (Standard). It must keep running Veo 3.1 — on fal (fal-veo31, fal-ai/veo3.1) or the
// same model on OpenRouter (google/veo-3.1, see VIDEO_SAME_MODEL_DOORS in video-router) —
// NEVER Gemini Omni Flash (a different model: that alias was a hidden swap).
// 2026-11-07 (t_9c98794d): fal's veo3.1* endpoints retire 2026-11-17 (fal-veo31.ts
// retiringAt). No Google-key (BYOK apiKey) door exists for GA Veo 3.1 — the Gemini
// API preview was shut down 2026-10-22, and the GA replacement (Vertex AI / Gemini
// Enterprise Agent Platform, veo-3.1-generate-001) needs a GCP service account +
// OAuth2, not a single API key, so it can't be a manifest here without new auth
// infrastructure. Until fal's endpoints actually die, 'google-veo' stays on
// fal-veo31; after, it must resolve to the OpenRouter door — never to Gemini Omni
// Flash. 2026-11-24 (retired-models-swap): fal's veo3.1 pages are still live (no
// banner, no replacement) — the passed 2026-11-17 date was removed from fal-veo31.
export const PROVIDER_ALIASES: Record<string, string> = {
    'google-veo': 'fal-veo31',
};

/** Retired picks with NO door selling the identical model → a loud error naming it.
 *  Veo 3.1 Fast / Lite are different models from Veo 3.1; no StoryTown manifest sells them. */
export const RETIRED_NO_DOOR: Record<string, string> = {
    // Veo 3.1 Fast / Lite are NOT retired: OpenRouter sells both (live catalog 2026-11-06, Axon) —
    // they route through VIDEO_SAME_MODEL_DOORS in video-router.ts.
};

export function retiredPickMessage(id: string): string | undefined {
    const name = RETIRED_NO_DOOR[id];
    return name
        ? `${name} can't run: Google shut down its own Veo endpoint, and no door StoryTown knows sells ${name} itself. ` +
          `Pick another video model. StoryTown won't swap in a different video model.`
        : undefined;
}

// ─── Public API ───

/**
 * Get a manifest by its stable ID. Returns undefined if not found.
 * Retired ids (see PROVIDER_ALIASES) resolve to their live replacement, so an
 * old saved project naming e.g. 'google-veo' still loads.
 */
export function getProviderById(id: string): ProviderManifest | undefined {
    const direct = PROVIDER_INDEX.get(id);
    if (direct) return direct;
    const alias = PROVIDER_ALIASES[id];
    return alias ? PROVIDER_INDEX.get(alias) : undefined;
}

/**
 * Get all providers that support a given capability,
 * filtered to those the user has keys for, sorted by priority.
 */
export function getProvidersForCapability(
    capability: Capability,
    keyBag?: KeyBag,
): ProviderManifest[] {
    // t_07f05153: refresh ComfyUI's discovered capabilities/models in the background
    // (debounced inside kickoffComfyUISync — a no-op while a sync is already in
    // flight, and comfyui-loader's own TTL cache keeps the underlying fs read cheap
    // even when called on every lookup). Fire-and-forget: this function stays sync,
    // so a render-dev drop-in surfaces on the NEXT lookup, not blocking this one.
    kickoffComfyUISync();
    return PROVIDERS
        .filter(m => !m.comingSoon) // Coming Soon providers are display-only — never routed
        .filter(m => m.capabilities.includes(capability))
        .filter(m => {
            if (!keyBag) return true; // No keyBag = show all (for UI listing)
            const key = resolveKey(keyBag, m.auth.envVar);
            return !!key && key.length > 0;
        })
        .sort((a, b) => a.priority - b.priority);
}

/**
 * M3.3: Get providers that are both capable AND wire-verified.
 * Only these should be dispatched through the generic executor.
 * Unverified manifests stay on their legacy execute() until live-tested.
 */
export function getVerifiedProvidersForCapability(
    capability: Capability,
    keyBag?: KeyBag,
): ProviderManifest[] {
    return getProvidersForCapability(capability, keyBag)
        .filter(m => m.wireVerified);
}

/**
 * Get all registered capabilities across all manifests.
 */
export function getAllCapabilities(): Capability[] {
    const caps = new Set<Capability>();
    for (const m of PROVIDERS) {
        for (const c of m.capabilities) {
            caps.add(c);
        }
    }
    return Array.from(caps);
}

/**
 * Compute capability coverage against the user's keys.
 * Returns one entry per category indicating whether the user
 * has at least one provider available.
 */
export function computeCoverage(keyBag: KeyBag): CapabilityCoverage[] {
    // Group capabilities by category
    const categoryMap = new Map<CapabilityCategory, {
        providers: Set<string>;
        localProviders: Set<string>;
        label: string;
    }>();

    const CATEGORY_LABELS: Record<CapabilityCategory, string> = {
        image: 'Image Generation',
        video: 'Video Generation',
        audio: 'Audio & Music',
        lipsync: 'Lip-Sync & Performance',
        '3d': '3D World',
        llm: 'Language Models',
        reference: 'Reference Libraries',
    };

    for (const m of PROVIDERS) {
        if (m.comingSoon) continue; // Coming Soon providers don't count as coverage
        // Directive #68: local providers (auth.type 'none') have no API key —
        // their envVar carries the server URL, which the call site injects into
        // the keyBag when the user enables them (Run Locally toggle / comfyUrl).
        const key = resolveKey(keyBag, m.auth.envVar);
        if (!key || key.length === 0) continue;

        for (const cap of m.capabilities) {
            const cat = CAPABILITY_CATEGORY[cap];
            if (!categoryMap.has(cat)) {
                categoryMap.set(cat, {
                    providers: new Set(),
                    localProviders: new Set(),
                    label: CATEGORY_LABELS[cat],
                });
            }
            categoryMap.get(cat)!.providers.add(m.id);
            if (m.local) categoryMap.get(cat)!.localProviders.add(m.id);
        }
    }


    // Build coverage list for all categories
    const result: CapabilityCoverage[] = [];
    for (const [cat, label] of Object.entries(CATEGORY_LABELS) as [CapabilityCategory, string][]) {
        const entry = categoryMap.get(cat);
        result.push({
            category: cat,
            label,
            available: !!entry,
            providers: entry ? Array.from(entry.providers) : [],
            localProviders: entry && entry.localProviders.size > 0 ? Array.from(entry.localProviders) : undefined,
            recommendation: !entry ? `Add a provider key for ${label.toLowerCase()}` : undefined,
        });
    }

    return result;
}
