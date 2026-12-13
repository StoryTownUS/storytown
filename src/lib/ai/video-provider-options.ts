/* ═══════════════════════════════════════════════════════════════
   video-provider-options — the shot panel's choices as the Bridge's
   providerOptions (GRID-HONEST review fix, 2026-11-07).
   NODE-FREE on purpose: the browser imports this (studio-bridge/cell-price.ts
   prices a grid cell with the SAME options the shot run sends). Never import
   the router, routing, the comfyui loader, fs or child_process here — only a
   type import of VideoRequest (erased at build). video-router.ts re-exports it,
   so server callers are unchanged. Lock: src/__tests__/client-import-graph.test.ts.
   ═══════════════════════════════════════════════════════════════ */

import { STYLE_LORA_DEFAULT_STRENGTH } from '@/lib/project-lora';
import type { VideoRequest } from './video-router';

/** The picked model + per-shot extras as the bridge's providerOptions (manifests read their own keys:
 *  ltx-direct `tier`, fal-ltx `tier`+`generateAudio`, runway/openrouter `model`, comfyui `seed`/`negativePrompt`,
 *  fal-wan3 + fal-flux-3-max `promptRewrite`). Exported so tests can assert the panel→wire plumbing without a paid call. */
export function shotProviderOptions(req: VideoRequest): Record<string, unknown> | undefined {
    const o: Record<string, unknown> = {};
    if (req.modelId) {
        o.model = req.modelId;
        if (/fast/i.test(req.modelId)) o.tier = 'fast';
        else if (/pro/i.test(req.modelId)) o.tier = 'pro';
    }
    if (typeof req.generateAudio === 'boolean') o.generateAudio = req.generateAudio;
    // Prompt rewrite — only the models that expose it read this (fal-wan3
    // `enable_prompt_expansion`, fal-flux-3-max `reasoning_level`); everyone else ignores the
    // key. Forwarded as providerOptions.promptRewrite; the manifests pick the values they know.
    if (req.promptRewrite) o.promptRewrite = req.promptRewrite;
    // Prompt strength — the model's own adherence number. We set BOTH key spellings; each manifest
    // reads only the one it knows (Kling 3 `cfgScale`, LTX 2.5 a2v `guidanceScale`) and ignores the
    // other. Unset = send nothing → the maker's default. Owner rule 2026-10-22.
    if (typeof req.promptStrength === 'number') { o.cfgScale = req.promptStrength; o.guidanceScale = req.promptStrength; }
    if (req.negativePrompt) o.negativePrompt = req.negativePrompt;
    if (typeof req.seed === 'number') o.seed = req.seed;
    if (req.styleLora) { o.styleLora = req.styleLora; o.styleLoraStrength = req.styleLoraStrength ?? STYLE_LORA_DEFAULT_STRENGTH; }
    // Motion Track's drawn paths (pixel splines, src/lib/motion-track-points.ts). Not a VideoRequest field yet (the router
    // is another job's lane): /api/generate-video spreads them onto the request; comfyui buildRecipeInputs reads them.
    const mt = req as VideoRequest & { motionTracks?: string; motionTrackStrength?: number };
    if (typeof mt.motionTracks === 'string') { o.motionTracks = mt.motionTracks; if (typeof mt.motionTrackStrength === 'number') o.motionTrackStrength = mt.motionTrackStrength; }
    if (req.makerSettings && Object.keys(req.makerSettings).length) o.makerSettings = req.makerSettings; // your GPU (comfyui buildRecipeInputs)
    if (req.v2vMode) o.mode = req.v2vMode;
    // Video to Video source facts (LTX-2 19B makes + bills the clip at the source's size and length — ltx19bSend).
    if (req.sourceWidth && req.sourceHeight) { o.sourceWidth = req.sourceWidth; o.sourceHeight = req.sourceHeight; }
    if (req.sourceSeconds) o.sourceSeconds = req.sourceSeconds;
    if (req.bitrateMode) o.bitrateMode = req.bitrateMode;
    // UPRES LADDER: the maker's own draft (Seedance 2.5 `draft: true`, FLUX 3 `/draft`) — only manifests with
    // ModelSpec.draft read it; the quote (cell-price) and the run send the SAME key.
    if (req.makerDraft) o.draft = true;
    // LTX-1: your GPU makes exactly these pixels (comfyui buildRecipeInputs reads them).
    if (req.width && req.height) { o.width = req.width; o.height = req.height; }
    // Shot timing (Muybridge): beatSync rides through to the bridge as providerOptions;
    // manifests ignore it (prompt-level, applied by the runner). No takeLengthSec exists
    // (owner, v1.98) — the runner slices exactly the shot's own length.
    if (typeof req.beatSync === 'boolean') o.beatSync = req.beatSync;
    return Object.keys(o).length ? o : undefined;
}
