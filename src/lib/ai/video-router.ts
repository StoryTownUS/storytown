/* ═══════════════════════════════════════════════════════════════
   Story Town — Video Router
   Provider-agnostic video generation routing.
   Follows the same architecture as the image PromptRouter.
   ═══════════════════════════════════════════════════════════════ */

import { KeyBag, resolveKey } from './key-bag';
import { getProviderById, retiredPickMessage } from '../studio-bridge/registry';
import { createComfyUIExecute } from './comfyui-loader';
import { pollUntilDone, generateKlingJwt, parseKlingKey } from './provider-utils';
import { resolveModel } from './model-registry';
import { JobStillRunningError } from '../studio-bridge/routing';
import { shotProviderOptions } from './video-provider-options';

// ─── Capability Types ───

export type VideoCapability =
    | 'text-to-video'       // prompt → video
    | 'image-to-video'      // image + prompt → video (animate a still)
    | 'video-to-video'      // video + prompt → styled/edited video
    | 'motion-control'      // driving video + character image → character performs motion
    | 'extend-video'        // existing video + prompt → longer video (not available on LTX-2.5 — see ltx-direct-extend/ltx-video-extend)
    | 'keyframed-start-end' // first + last frame → video transitioning between them (M3.2a)
    | 'keyframed-multi'     // first + mid + last frames → multi-keyframe video (ComfyUI only, M3.2a)
    | 'audio-to-video';     // a piece of sound → a shot made for it; length = the sound (Segments, 2026-10-16)

// ─── Request / Result Shapes ───

export interface VideoRequest {
    capability: VideoCapability;
    prompt: string;
    image?: string;          // base64 data URI — for image-to-video (providers that accept inline data)
    imageUrl?: string;        // public HTTP URL — for providers that fetch the image server-side (LTX-direct)
    extendVideoUrl?: string; // source video URL — for extend-video requests
    drivingVideo?: string;   // URL — for motion-control
    characterImage?: string; // URL — for motion-control
    duration?: number;       // seconds, default 5
    aspectRatio?: '16:9' | '9:16' | '1:1' | '4:3';
    resolution?: '480p' | '720p' | '1080p' | '4k';
    /** LTX-1: exact pixels (your GPU) — forwarded as providerOptions.width/height (shotProviderOptions). */
    width?: number;
    height?: number;
    stageHint?: string;      // from pipeline context (e.g. "storyboard-animate")
    cameraLoRA?: string;      // from prompt compiler ltx-video dialect — LoRA filename to inject
    // ── ComfyUI generation settings (exposed in Story Town UI) ──
    quality?: 'draft' | 'final';  // draft = distilled only (~3-4 min), final = two-stage (~17 min)
    fidelity?: number;        // 0 = pixel-perfect first frame, 1 = full creative freedom. Default: 0
    steps?: number;           // inference steps (Stage 1). Higher = better, slower. Default: 15
    seed?: number;            // random seed for reproducible results
    loraStrength?: number;    // distilled LoRA strength (Stage 2). Default: 0.5
    upscale?: number;         // spatial upscale factor (0 = off, 1.5, 2, 4). Default: 0
    fp8?: boolean;            // use FP8 quantized checkpoint (less VRAM, slightly lower fidelity)
    // ── Keyframe support (M3.2a) ──
    endFrameImage?: string;   // last frame — base64 data URI OR public URL (start+end keyframing)
    midFrameImage?: string;   // middle frame — ComfyUI multi-keyframe only
    /**
     * Keyframes (card KF-B/KF-3, 2026-10-22): 3+ pictures pinned to moments →
     * a "Keyframes" shot. job `keyframes` → capability 'keyframed-multi'.
     * Each entry is `{ image_url, frame_index }` (frame_index is a frame in the
     * model's own fps, e.g. 24 → at most duration*24, unique). Public URLs or
     * data URIs. The FLUX 3 / FLUX 3 Max manifests read this directly; the
     * runner (muybridgedev, KF-3) computes frame_index = round(sec*24).
     */
    keyframes?: { image_url: string; frame_index: number }[];
    // ── Audio-to-video (Segments: "make a shot for this sound") ──
    audio?: string;           // base64 data URI — the sound clip
    audioUrl?: string;        // public HTTP URL — for providers that fetch audio server-side
    audioDurationSec?: number; // length of the audio clip, for max-length rejection (never silently clamped)
    audioBase64?: string;      // raw base64 (no data: prefix) — manifests build the full data URI
    audioMimeType?: string;    // MIME type (e.g. 'audio/wav') — pairs with audioBase64
    // ── Provider preference ──
    preferredProvider?: string;  // UI-selected provider ID — router tries this first
    // ── Shot settings (Muybridge Properties, 2026-10-18) ──
    cameraMotion?: string;       // provider enum value (LTX: dolly_in, jib_up, static…)
    fps?: number;
    generateAudio?: boolean;     // native synced sound, where the model makes it optional
    /** How hard the model rewrites/expands our prompt before rendering, where it exposes the
     *  control (Wan 3.0 `enable_prompt_expansion`: 'off'|'on'; fal FLUX 3 Max `reasoning_level`:
     *  'low'|'high', no off). Unset = the panel's default — 'off' where the model has a real off
     *  switch, else the least-rewriting value (owner rule 2026-10-22: no silent prompt rewrite). */
    promptRewrite?: 'off' | 'on' | 'low' | 'high' | 'balanced' | 'quality';
    /** Prompt strength — the model's own adherence number (Kling 3 `cfg_scale` 0–1, LTX 2.5 a2v
     *  `guidance_scale` 1–20). Forwarded as providerOptions.promptStrength; each manifest reads only
     *  its own key (cfgScale/guidanceScale). Unset = the maker's default. Owner rule 2026-10-22. */
    promptStrength?: number;
    negativePrompt?: string;     // ComfyUI recipes read it
    styleLora?: string;          // your GPU: the shot's Style LoRA file (recipe role style_lora)
    styleLoraStrength?: number;  // its strength (recipe role lora_strength)
    /** Your GPU: the shot's maker-setting choices for its recipe (maker-settings.ts) → providerOptions.makerSettings. */
    makerSettings?: import('@/lib/maker-settings').MakerChoices;
    modelId?: string;            // the exact model picked (LTX: ltx-2-5-fast / ltx-2-5-pro → tier)
    bitrateMode?: 'standard' | 'high'; // Seedance 2.5: encode quality (default high — owner directive 2026-10-20)
    /** UPRES LADDER: the shot's Draft row — the maker's own draft mode (ModelSpec.draft) → providerOptions.draft. */
    makerDraft?: boolean;
    /** CHANGE-CARDS-SETTINGS: the picked engine's own settings from its Change it card (ModelSpec.cardSettings keys →
     *  values; media already read to data:/https) → providerOptions.cardSettings, applied by the manifest LAST. */
    cardSettings?: Record<string, unknown>;
    v2vMode?: string;            // Video to Video: how far to change it (Luma adhere_* / flex_* / reimagine_*)
    /** Video to Video: the source file's pixels + exact length (probed) — a source-sized engine (LTX-2 19B) reads them. */
    sourceWidth?: number;
    sourceHeight?: number;
    sourceSeconds?: number;
    /** VIDEO REFS: Story Bible reference pictures (data URIs or URLs), picture then wardrobe. Sent only
     *  where videoReferencePlan (studio-bridge/reference-images.ts) says the door takes them. */
    referenceImages?: import('../studio-bridge/types').VideoReferenceImage[];
    /** A shot's OWN reference pictures (Properties → Reference pictures; data URIs, already downscaled) — sent on its
     *  reference / video mode as providerOptions.refImageUrls (owner GO 2026-11-14). */
    refImageUrls?: string[];
    // ── Shot timing (Muybridge) ──
    // No takeLengthSec (owner, v1.98): the runner slices exactly the shot's own length,
    // so there is no separate take length to carry on the wire.
    /** Beat-sync prompt override from the storyboard — prompt-level only
     *  (applied by the runner). Manifests ignore it. */
    beatSync?: boolean;
}

export interface VideoResult {
    provider: string;
    capability: VideoCapability;
    videoUrl: string;
    durationSec: number;
    resolution: string;
    cost: number | null;     // estimated cost if known
    /** VIDEO-GRID: the model id that really ran (the manifest's answer, else the one sent) — the ledger's model. */
    model?: string;
    /** Your GPU: the settings that ran + the words that reached the model, read from the GPU's record (maker-readback). */
    madeWith?: import('@/lib/maker-readback').MadeWith;
    /** UPRES LADDER: a maker draft's finish fact (`draft_id` / `draft_cache` URL) — the take keeps it (lib/maker-draft). */
    makerDraft?: import('@/lib/maker-draft').MakerDraftAnswer;
}

// ─── Provider Definitions ───

interface VideoProviderDef {
    capabilities: VideoCapability[];
    maxDuration: number;
    resolutions: string[];
    priority: number;        // lower = preferred
    apiKeyEnvVar: string;    // env var name to check
    execute: (req: VideoRequest, apiKey: string) => Promise<VideoResult>;
}

export const VIDEO_PROVIDERS: Record<string, VideoProviderDef> = {
    // Google video. The three Veo preview models were shut down 2026-10-22
    // (ai.google.dev/gemini-api/docs/deprecations) — replacement gemini-omni-1.1-flash,
    // which runs on the Interactions API (NOT Veo's :predictLongRunning). The Studio
    // Bridge `google-omni` manifest is the ONE Google dispatcher; the bridge intercept
    // above covers every capability this legacy entry lists whenever a keyBag is present.
    // This entry stays ONLY so getAvailableVideoCapabilities() still reports Google video
    // under the GOOGLE_AI_API_KEY. It never dispatches a model id — routeVideo maps the
    // google-veo* ids to google-omni (LEGACY_TO_BRIDGE_ID) and the bridge runs Omni.
    'google-veo': {
        capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
        maxDuration: 10,                       // Gemini Omni Flash decides 3–10 s
        resolutions: ['720p', '1080p', '4k'],
        priority: 1,
        apiKeyEnvVar: 'GOOGLE_AI_API_KEY',
        execute: async () => {
            // Loud, honest dead-end. The live path is the Studio Bridge `google-omni`
            // manifest (routeVideo's bridge intercept), which this legacy path can only
            // be reached past when there is NO keyBag — i.e. no Google key. Never name
            // a dead Veo model on the old :predictLongRunning endpoint.
            throw new Error(
                'Google video now runs as Gemini Omni Flash (gemini-omni-1.1-flash) via the Studio Bridge — ' +
                'the Veo preview models were shut down 2026-10-22. Enable the Google key (Settings) so the ' +
                'route goes through the bridge, or pick a different video engine.'
            );
        },
    },
    'ltx-video': {
        capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
        maxDuration: 20,
        resolutions: ['720p', '1080p', '1440p', '4k'],  // LTX-2.5 fast: up to 4K (docs.ltx.io/models/ltx-2-5)
        priority: 3,
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            // LTX-2.5 via fal.ai — verified 2026-10-12 against
            // https://fal.ai/ltx-2.5 (lightricks/ltx-2.5/{text,image}-to-video/fast)
            const endpoint = req.image ? 'lightricks/ltx-2.5/image-to-video/fast' : 'lightricks/ltx-2.5/text-to-video/fast';
            const input: Record<string, unknown> = {
                prompt: req.prompt,
                // fal.ai LTX-2.5 fast duration enum: 6,8,10,12,14,16,18,20 (long clips need 720p/1080p)
                duration: (req.duration || 6) <= 6 ? 6 : (req.duration || 6) <= 8 ? 8 : 10,
                // fal.ai LTX-2.5 resolution enum: '720p', '1080p', '1440p', '2160p'
                resolution: '1080p',
            };
            if (req.image) input.image_url = req.image;

            // M3.2v: end frame for keyframed-start-end
            // fal.ai LTX-2.5 accepts data URIs for both image_url and end_image_url
            if (req.endFrameImage && req.capability === 'keyframed-start-end') {
                input.end_image_url = req.endFrameImage;
                const isDataUri = req.endFrameImage.startsWith('data:');
                console.log(`[ltx-fal] keyframed: end_image_url set (${isDataUri ? `data URI, ${Math.round(req.endFrameImage.length / 1024)}KB` : req.endFrameImage.slice(0, 60)})`);
            }

            const submitRes = await fetch(`https://queue.fal.run/${endpoint}`, {
                method: 'POST',
                headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' },
                // M3.2e: fal queue REST API expects top-level fields, NOT wrapped in {input}
                body: JSON.stringify(input),
            });
            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(`fal.ai LTX submit error (${submitRes.status}): ${err.slice(0, 300)}`);
            }
            const submitData = await submitRes.json();
            const request_id = submitData.request_id;

            // fal.ai submit response includes status_url and response_url — use those
            // instead of constructing URLs manually. Fallback to constructed URL if missing.
            const statusUrl = submitData.status_url || `https://queue.fal.run/${endpoint}/requests/${request_id}/status`;
            const resultUrl = submitData.response_url || `https://queue.fal.run/${endpoint}/requests/${request_id}`;

            // Diagnostic: log submit response shape to identify URL/field issues
            console.log(`[ltx-fal] Submit OK — request_id=${request_id}`);
            console.log(`[ltx-fal] status_url=${statusUrl}`);
            console.log(`[ltx-fal] response_url=${resultUrl}`);
            console.log(`[ltx-fal] Full submit response keys: ${Object.keys(submitData).join(', ')}`);

            // Poll the lightweight /status endpoint
            interface FalStatus { status: string; error?: string; queue_position?: number }
            const statusResult = await pollUntilDone<FalStatus>(
                statusUrl,
                { Authorization: `Key ${apiKey}` },
                (d) => d.status === 'COMPLETED' || d.status === 'FAILED',
                (d) => d,
                { intervalMs: 4000, maxAttempts: 120, label: 'ltx-fal' },  // 480s — fal.ai LTX can take 3-6 min under queue load
            );

            if (statusResult.status === 'FAILED') throw new Error(`LTX generation failed: ${statusResult.error}`);

            // Fetch the full result now that it's completed
            // Retry up to 3 times — fal.ai can transiently 422/5xx on result fetch
            // right after COMPLETED, especially under heavy queue load.
            let resultRes: Response | null = null;
            let lastResultErr = '';
            for (let attempt = 0; attempt < 3; attempt++) {
                if (attempt > 0) {
                    console.log(`[ltx-fal] Result fetch retry ${attempt + 1}/3 after ${attempt * 2}s...`);
                    await new Promise(r => setTimeout(r, attempt * 2000));
                }
                resultRes = await fetch(
                    resultUrl,
                    { headers: { Authorization: `Key ${apiKey}` } },
                );
                if (resultRes.ok) break;
                // Capture the error body for diagnostics before retrying
                const errBody = await resultRes.text().catch(() => '(unreadable)');
                lastResultErr = `HTTP ${resultRes.status}: ${errBody.slice(0, 300)}`;
                console.warn(`[ltx-fal] Result fetch attempt ${attempt + 1} failed: ${lastResultErr}`);
                if (resultRes.status >= 400 && resultRes.status < 500 && resultRes.status !== 422 && resultRes.status !== 429) {
                    // Non-retryable client error (except 422 which can be transient on fal.ai)
                    break;
                }
            }
            if (!resultRes?.ok) throw new Error(`LTX result fetch failed: ${lastResultErr}`);
            const result = await resultRes.json() as { video?: { url: string } };
            if (!result.video?.url) throw new Error('LTX returned no video URL');

            return {
                provider: 'ltx-video',
                capability: req.capability,
                videoUrl: result.video.url,
                durationSec: req.duration || 6,
                resolution: req.resolution || '1080p',
                cost: (req.duration || 6) * 0.13,  // ltx-2-5-fast @ 1080p
            };
        },
    },
    'fal-seedance': {
        // ByteDance Seedance 2.0 via fal.ai — image-to-video AND native first→last
        // keyframes (end_image_url). ~$0.067/s, far cheaper than Veo. Caps at 720p.
        capabilities: ['image-to-video', 'keyframed-start-end'],
        maxDuration: 15,
        resolutions: ['480p', '720p'],
        priority: 2,
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            const endpoint = 'bytedance/seedance-2.0/image-to-video';
            const dur = Math.max(4, Math.min(15, Math.round(req.duration || 5)));
            const input: Record<string, unknown> = {
                prompt: req.prompt,
                image_url: req.image,                                  // first frame (data URI accepted)
                resolution: req.resolution === '480p' ? '480p' : '720p',
                duration: String(dur),
            };
            // First→last transition: Seedance morphs start image → end image natively.
            if (req.endFrameImage && req.capability === 'keyframed-start-end') {
                input.end_image_url = req.endFrameImage;
            }

            const submitRes = await fetch(`https://queue.fal.run/${endpoint}`, {
                method: 'POST',
                headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(input),
            });
            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(`Seedance submit error (${submitRes.status}): ${err.slice(0, 300)}`);
            }
            const submitData = await submitRes.json();
            const request_id = submitData.request_id;
            const statusUrl = submitData.status_url || `https://queue.fal.run/${endpoint}/requests/${request_id}/status`;
            const resultUrl = submitData.response_url || `https://queue.fal.run/${endpoint}/requests/${request_id}`;

            interface FalStatus { status: string; error?: string }
            const statusResult = await pollUntilDone<FalStatus>(
                statusUrl,
                { Authorization: `Key ${apiKey}` },
                (d) => d.status === 'COMPLETED' || d.status === 'FAILED',
                (d) => d,
                { intervalMs: 4000, maxAttempts: 120, label: 'fal-seedance' },
            );
            if (statusResult.status === 'FAILED') throw new Error(`Seedance generation failed: ${statusResult.error}`);

            let resultRes: Response | null = null;
            let lastResultErr = '';
            for (let attempt = 0; attempt < 3; attempt++) {
                if (attempt > 0) await new Promise(r => setTimeout(r, attempt * 2000));
                resultRes = await fetch(resultUrl, { headers: { Authorization: `Key ${apiKey}` } });
                if (resultRes.ok) break;
                const errBody = await resultRes.text().catch(() => '(unreadable)');
                lastResultErr = `HTTP ${resultRes.status}: ${errBody.slice(0, 300)}`;
                if (resultRes.status >= 400 && resultRes.status < 500 && resultRes.status !== 422 && resultRes.status !== 429) break;
            }
            if (!resultRes?.ok) throw new Error(`Seedance result fetch failed: ${lastResultErr}`);
            const result = await resultRes.json() as { video?: { url: string } };
            if (!result.video?.url) throw new Error('Seedance returned no video URL');

            return {
                provider: 'fal-seedance',
                capability: req.capability,
                videoUrl: result.video.url,
                durationSec: dur,
                resolution: req.resolution === '480p' ? '480p' : '720p',
                cost: +(dur * 0.067).toFixed(2),  // ~$0.067/s — verify vs fal pricing
            };
        },
    },
    'fal-seedance-2.5': {
        // ByteDance Seedance 2.5 via fal.ai — up-to-30s single-pass image-to-video
        // AND native first→last keyframes (end_image_url). 480p/720p. ~$0.473/s (720p).
        // audio-to-video: 480p $0.2205/s (owner pick 2026-10-19) via the Studio Bridge
        // manifest (mode 3, reference-to-video endpoint) — BRIDGE_CAPABILITIES routes
        // a2v to the bridge before this legacy entry is consulted; listed here so
        // getAvailableVideoCapabilities reports it truthfully under the fal key.
        capabilities: ['image-to-video', 'keyframed-start-end', 'audio-to-video'],
        maxDuration: 30,
        resolutions: ['480p', '720p'],
        priority: 2,
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            const endpoint = 'bytedance/seedance-2.5/image-to-video';
            const dur = Math.max(4, Math.min(30, Math.round(req.duration || 5)));
            const input: Record<string, unknown> = {
                prompt: req.prompt,
                image_url: req.image,                                  // first frame (data URI accepted)
                resolution: req.resolution === '480p' ? '480p' : '720p',
                duration: String(dur),
            };
            // First→last transition: Seedance morphs start image → end image natively.
            if (req.endFrameImage && req.capability === 'keyframed-start-end') {
                input.end_image_url = req.endFrameImage;
            }

            const submitRes = await fetch(`https://queue.fal.run/${endpoint}`, {
                method: 'POST',
                headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(input),
            });
            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(`Seedance 2.5 submit error (${submitRes.status}): ${err.slice(0, 300)}`);
            }
            const submitData = await submitRes.json();
            const request_id = submitData.request_id;
            const statusUrl = submitData.status_url || `https://queue.fal.run/${endpoint}/requests/${request_id}/status`;
            const resultUrl = submitData.response_url || `https://queue.fal.run/${endpoint}/requests/${request_id}`;

            interface FalStatus { status: string; error?: string }
            const statusResult = await pollUntilDone<FalStatus>(
                statusUrl,
                { Authorization: `Key ${apiKey}` },
                (d) => d.status === 'COMPLETED' || d.status === 'FAILED',
                (d) => d,
                { intervalMs: 4000, maxAttempts: 120, label: 'fal-seedance-2.5' },
            );
            if (statusResult.status === 'FAILED') throw new Error(`Seedance 2.5 generation failed: ${statusResult.error}`);

            let resultRes: Response | null = null;
            let lastResultErr = '';
            for (let attempt = 0; attempt < 3; attempt++) {
                if (attempt > 0) await new Promise(r => setTimeout(r, attempt * 2000));
                resultRes = await fetch(resultUrl, { headers: { Authorization: `Key ${apiKey}` } });
                if (resultRes.ok) break;
                const errBody = await resultRes.text().catch(() => '(unreadable)');
                lastResultErr = `HTTP ${resultRes.status}: ${errBody.slice(0, 300)}`;
                if (resultRes.status >= 400 && resultRes.status < 500 && resultRes.status !== 422 && resultRes.status !== 429) break;
            }
            if (!resultRes?.ok) throw new Error(`Seedance 2.5 result fetch failed: ${lastResultErr}`);
            const result = await resultRes.json() as { video?: { url: string } };
            if (!result.video?.url) throw new Error('Seedance 2.5 returned no video URL');

            return {
                provider: 'fal-seedance-2.5',
                capability: req.capability,
                videoUrl: result.video.url,
                durationSec: dur,
                resolution: req.resolution === '480p' ? '480p' : '720p',
                cost: +(dur * 0.473).toFixed(2),  // $0.473/s — 720p rate
            };
        },
    },
    'ltx-video-extend': {
        capabilities: ['extend-video'],
        maxDuration: 10,
        resolutions: ['480p', '720p', '1080p'],
        priority: 3,
        apiKeyEnvVar: 'FAL_KEY',
        execute: async () => {
            // LTX-2.5 has NO extend-video endpoint on fal.ai — fal only ever
            // shipped 'fal-ai/ltx-2.3/extend-video' and has not published a 2.5
            // equivalent (verified 2026-10-12 against https://fal.ai/ltx-2.5,
            // which lists only text/image/audio-to-video for 2.5). Per house
            // law (loud errors, never silent), we refuse rather than silently
            // falling back to the retired 2.3 model.
            throw new Error(
                'LTX extend-video is not available on LTX-2.5 via fal.ai — fal has not shipped a 2.5 extend endpoint ' +
                '(only the retired ltx-2.3/extend-video existed, and this bridge no longer calls 2.3). ' +
                'Use the direct LTX API (ltx-direct, model ltx-2-3-pro) if extend is required, or request a non-extend capability.'
            );
        },
    },
    // ─── Extend video: MiniMax H3 Max (fal) — t_4f84858e ───
    // The bridge manifest fal-minimax-h3-max-extend carries the live engine;
    // this legacy entry keeps VIDEO_PROVIDERS honest so `getAvailableVideoCapabilities`
    // reports 'extend-video' under the fal key (the manifest only routes via the
    // bridge, and the bridge intercept only covers t2v/i2v/v2v/a2v + keyframed).
    // execute() delegates to the same endpoint with the same body the manifest uses.
    'minimax-h3-max-extend': {
        capabilities: ['extend-video'],
        maxDuration: 15,
        resolutions: ['480p', '720p', '1080p'],
        priority: 2,
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            const source = req.extendVideoUrl || req.drivingVideo;
            if (!source) throw new Error('MiniMax H3 Max Extend needs a source video to continue.');
            if (!req.prompt) throw new Error('MiniMax H3 Max Extend needs a prompt: say what happens next.');
            const dur = Math.max(1, Math.min(15, Math.round(req.duration || 5)));
            const resolution = req.resolution === '1080p' ? '1080P' : req.resolution === '480p' ? '480P' : '768P';
            const body: Record<string, unknown> = {
                video_url: source,
                prompt: req.prompt,
                duration: dur,
                resolution,
                aspect_ratio: 'auto',
                enable_prompt_expansion: true,
                output: 'extended',
                enable_safety_checker: true,
            };

            const submitRes = await fetch('https://queue.fal.run/minimax/h3-max/extend-video', {
                method: 'POST',
                headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            if (!submitRes.ok) { const err = await submitRes.text(); throw new Error(`MiniMax H3 Max Extend submit error (${submitRes.status}): ${err.slice(0, 300)}`); }
            const { request_id } = await submitRes.json();

            interface FalStatus { status: string; error?: string }
            const statusResult = await pollUntilDone<FalStatus>(
                `https://queue.fal.run/minimax/h3-max/extend-video/requests/${request_id}/status`,
                { Authorization: `Key ${apiKey}` },
                (d) => d.status === 'COMPLETED' || d.status === 'FAILED',
                (d) => d,
                { intervalMs: 5000, maxAttempts: 120, label: 'minimax-h3-max-extend' },
            );
            if (statusResult.status === 'FAILED') throw new Error(`MiniMax H3 Max Extend failed: ${statusResult.error || 'unknown error'}`);

            const resultRes = await fetch(
                `https://queue.fal.run/minimax/h3-max/extend-video/requests/${request_id}`,
                { headers: { Authorization: `Key ${apiKey}` } },
            );
            if (!resultRes.ok) throw new Error(`MiniMax H3 Max Extend result fetch failed (${resultRes.status}).`);
            const result = await resultRes.json() as { video?: { url: string } };
            if (!result.video?.url) throw new Error('MiniMax H3 Max Extend returned no video URL.');

            const rate = resolution === '1080P' ? 0.16 : resolution === '480P' ? 0.05 : 0.08;
            return {
                provider: 'minimax-h3-max-extend',
                capability: req.capability,
                videoUrl: result.video.url,
                durationSec: dur,
                resolution: req.resolution || '720p',
                cost: +(dur * rate).toFixed(2),
            };
        },
    },
    // ─── Audio-to-video: LTX V2 (docs.ltx.io openapi AudioToVideoRequest, verified 2026-10-16) ───
    // A piece of sound → a shot whose picture follows it. Output length = the sound's length.
    // Caps (per docs): ltx-2-5-fast 20 s at 720p/1080p (10 s above), ltx-2-5-pro 10 s.
    // Billed per second of INPUT audio: 2-5-fast $0.09 (720p) / $0.13 (1080p).
    'ltx-direct-a2v': {
        capabilities: ['audio-to-video'],
        maxDuration: 20,
        resolutions: ['720p', '1080p'],
        priority: 1,
        apiKeyEnvVar: 'LTX_DIRECT_API_KEY',
        execute: async (req, apiKey) => {
            if (!req.audio) throw new Error('Sound-to-video needs a piece of sound.');
            const secs = req.audioDurationSec ?? req.duration ?? 0;
            if (secs > 20.05) throw new Error(`LTX makes at most 20 s from a sound (this piece is ${secs.toFixed(1)} s) — split the segment into shots.`);
            if (secs > 0 && secs < 1) throw new Error('Pick at least one second of sound.');
            const res720 = req.resolution === '720p';
            const portrait = req.aspectRatio === '9:16';
            const resolution = res720 ? (portrait ? '720x1280' : '1280x720') : (portrait ? '1080x1920' : '1920x1080');
            const { hostFrame, hostMedia } = await import('./host-frame');
            const body: Record<string, unknown> = {
                model: 'ltx-2-5-fast',
                audio_uri: await hostMedia(req.audio),
                prompt: req.prompt || '',
                resolution,
                fps: 24,
            };
            if (req.imageUrl) body.image_uri = req.imageUrl;
            else if (req.image) body.image_uri = await hostFrame(req.image);
            if (!body.prompt && !body.image_uri) throw new Error('Say what happens (or give a first frame) for this shot.');

            const base = 'https://api.ltx.io/v2';
            const submit = await fetch(`${base}/audio-to-video`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            if (!submit.ok) {
                const err = await submit.text();
                throw new Error(`LTX sound-to-video error (${submit.status}): ${err.slice(0, 300)}`);
            }
            const { id } = await submit.json() as { id?: string };
            if (!id) throw new Error('LTX sound-to-video returned no job id');
            interface Job { status: 'pending' | 'processing' | 'completed' | 'failed'; result?: { video_url?: string }; error?: { type?: string; message?: string } }
            const job = await pollUntilDone<Job>(
                `${base}/audio-to-video/${id}`,
                { Authorization: `Bearer ${apiKey}` },
                (d) => d.status === 'completed' || d.status === 'failed',
                (d) => d,
                { intervalMs: 5000, maxAttempts: 120, label: 'ltx-a2v' },
            );
            if (job.status === 'failed') throw new Error(`LTX sound-to-video failed: ${job.error?.message || job.error?.type || 'unknown error'}`);
            if (!job.result?.video_url) throw new Error('LTX sound-to-video finished but returned no video');
            const rate = res720 ? 0.09 : 0.13;
            return {
                provider: 'ltx-direct-a2v',
                capability: req.capability,
                videoUrl: job.result.video_url,
                durationSec: secs || req.duration || 0,
                resolution: res720 ? '720p' : '1080p',
                cost: +((secs || req.duration || 0) * rate).toFixed(2),
            };
        },
    },
    'ltx-direct': {
        capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
        maxDuration: 20,
        resolutions: ['720p', '1080p'],
        priority: 2,   // preferred over fal.ai when key is present
        apiKeyEnvVar: 'LTX_DIRECT_API_KEY',
        // t_4670ef5c — V1 → V2 migration (V1 shuts off 2026-10-26 23:59 UTC).
        // V2 is async-only: POST /v2/{endpoint} returns 202 + {id}; poll
        // GET /v2/{endpoint}/{id} until status is 'completed'/'failed'; read
        // result.video_url. Request body / model / pricing are unchanged
        // (docs.ltx.io/migrate-v1-to-v2.md). Base URL unchanged.
        execute: async (req, apiKey) => {
            const base = 'https://api.ltx.io/v2';
            const endpointName = req.image ? 'image-to-video' : 'text-to-video';
            const endpoint = `${base}/${endpointName}`;
            const body: Record<string, unknown> = {
                prompt: req.prompt,
                model: resolveModel('video', 'fast'),  // ltx-2-5-pro
                duration: req.duration || 6,
                // ltx-2-5-pro max resolution is 1080p (docs.ltx.io/models/ltx-2-5)
                resolution: '1920x1080',
                generate_audio: false,
            };
            // M3.2v-B: Host frames as publicly-fetchable URLs via hostFrame()
            // LTX-direct requires public URLs — no data URIs, no provider key needed
            if (req.imageUrl) {
                body.image_uri = req.imageUrl;
                console.log(`[ltx-direct] image_uri: public URL passthrough: ${req.imageUrl.slice(0, 80)}`);
            } else if (req.image) {
                const { hostFrame } = await import('./host-frame');
                body.image_uri = await hostFrame(req.image);
                console.log(`[ltx-direct] image_uri: hosted via Supabase: ${(body.image_uri as string).slice(0, 80)}`);
            }

            // M3.2v-B: end frame for keyframed-start-end (field = last_frame_uri)
            if (req.endFrameImage && req.capability === 'keyframed-start-end') {
                const { hostFrame } = await import('./host-frame');
                body.last_frame_uri = await hostFrame(req.endFrameImage);
                console.log(`[ltx-direct] last_frame_uri: hosted: ${(body.last_frame_uri as string).slice(0, 80)}`);
            }

            const bodyJson = JSON.stringify(body);
            console.log(`[ltx-direct] Request body size: ${Math.round(bodyJson.length / 1024)}KB`);

            const submitRes = await fetch(endpoint, {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                body: bodyJson,
            });
            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(`LTX direct V2 submit error (${submitRes.status}): ${err.slice(0, 300)}`);
            }

            // V2 always returns 202 + { id, created_at } — no more binary MP4,
            // no more inline JSON video_url. Poll for the result.
            const { id } = await submitRes.json() as { id: string };
            if (!id) throw new Error('LTX direct V2 submit returned no job id');
            console.log(`[ltx-direct] V2 job submitted: ${id}`);

            interface LtxV2Job {
                status: 'pending' | 'processing' | 'completed' | 'failed';
                result?: { video_url?: string };
                error?: { type: string; message: string };
            }
            const result = await pollUntilDone<LtxV2Job>(
                `${base}/${endpointName}/${id}`,
                { Authorization: `Bearer ${apiKey}` },
                (d) => d.status === 'completed' || d.status === 'failed',
                (d) => d,
                { intervalMs: 5000, maxAttempts: 90, label: 'ltx-direct' },
            );

            if (result.status === 'failed') {
                throw new Error(`LTX direct failed: ${result.error?.message || result.error?.type || 'Unknown error'}`);
            }
            if (!result.result?.video_url) throw new Error('LTX direct V2 job completed but returned no video_url');

            return {
                provider: 'ltx-direct',
                capability: req.capability,
                videoUrl: result.result.video_url,
                durationSec: req.duration || 6,
                resolution: req.resolution || '1080p',
                cost: (req.duration || 6) * 0.17,  // ltx-2-5-pro @ 1080p
            };
        },
    },
    'ltx-direct-extend': {
        capabilities: ['extend-video'],
        maxDuration: 20,
        resolutions: ['1080p'],
        priority: 2,
        apiKeyEnvVar: 'LTX_DIRECT_API_KEY',
        execute: async () => {
            // LTX-2.5 does not support the extend endpoint — only ltx-2-3-pro
            // does (docs.ltx.io/models — endpoint compatibility table: retake/
            // extend/reframe are ltx-2-3-pro-only). model-registry.ts no longer
            // resolves 'extend' to a 2.3 id, so rather than silently sending an
            // invalid 2.5 model to /v1/extend, refuse loudly.
            throw new Error(
                'LTX extend-video is not available on LTX-2.5 — only the retired ltx-2.3-pro model supports the ' +
                'extend endpoint (docs.ltx.io/models), and this bridge no longer calls 2.3. Request a non-extend ' +
                'capability, or use a provider whose extend path is still live.'
            );
        },
    },
    'runway-gen4': {
        capabilities: ['text-to-video', 'image-to-video', 'video-to-video', 'keyframed-start-end'],
        maxDuration: 30,
        resolutions: ['720p', '1080p'],
        priority: 2,
        apiKeyEnvVar: 'RUNWAY_API_KEY',
        execute: async (req, apiKey) => {
            const baseUrl = 'https://api.dev.runwayml.com/v1';
            let endpoint: string;
            const body: Record<string, unknown> = {
                model: 'gen4_turbo',
                duration: req.duration || 5,
                ratio: req.aspectRatio === '9:16' ? '720:1280' : req.aspectRatio === '1:1' ? '960:960' : '1280:720',
            };

            if (req.capability === 'text-to-video') {
                endpoint = '/text_to_video';
                body.text_prompt = req.prompt;
            } else if (req.capability === 'image-to-video' || req.capability === 'keyframed-start-end') {
                endpoint = '/image_to_video';
                body.text_prompt = req.prompt;
                body.image = req.image;
                // M3.2a: end frame conditioning for keyframed-start-end
                if (req.endFrameImage && req.capability === 'keyframed-start-end') {
                    body.lastFrame = req.endFrameImage;
                    console.log(`[runway-gen4] keyframed-start-end: lastFrame set`);
                }
            } else {
                endpoint = '/video_to_video';
                body.text_prompt = req.prompt;
                body.video = req.drivingVideo || req.image;
            }

            const startRes = await fetch(`${baseUrl}${endpoint}`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                    'X-Runway-Version': '2024-11-06',
                },
                body: JSON.stringify(body),
            });
            if (!startRes.ok) {
                const err = await startRes.text();
                throw new Error(`Runway API error (${startRes.status}): ${err.slice(0, 300)}`);
            }
            const { id: taskId } = await startRes.json();

            interface RunwayTask { status: string; output?: string[]; failure?: string }
            const result = await pollUntilDone<RunwayTask>(
                `${baseUrl}/tasks/${taskId}`,
                { Authorization: `Bearer ${apiKey}`, 'X-Runway-Version': '2024-11-06' },
                (d) => d.status === 'SUCCEEDED' || d.status === 'FAILED',
                (d) => d.output,
                { intervalMs: 5000, maxAttempts: 120, label: 'runway' },
            );

            if (result.status === 'FAILED') throw new Error(`Runway failed: ${result.failure}`);
            if (!result.output?.[0]) throw new Error('Runway returned no output');

            return {
                provider: 'runway-gen4',
                capability: req.capability,
                videoUrl: result.output[0],
                durationSec: req.duration || 5,
                resolution: req.resolution || '720p',
                cost: (req.duration || 5) * 0.05,
            };
        },
    },
    'kling': {
        capabilities: ['text-to-video', 'image-to-video', 'motion-control', 'keyframed-start-end'],
        maxDuration: 10,
        resolutions: ['720p', '1080p'],
        priority: 2,
        apiKeyEnvVar: 'KLING_API_KEY',
        execute: async (req, apiKey) => {
            const { accessKey, secretKey } = parseKlingKey(apiKey);
            const jwt = await generateKlingJwt(accessKey, secretKey);
            const baseUrl = 'https://api.klingai.com/v1';
            const endpoint = req.capability === 'text-to-video' ? '/videos/text2video' : '/videos/image2video';

            const body: Record<string, unknown> = {
                model_name: 'kling-v2-6',
                prompt: req.prompt,
                duration: String(req.duration || 5),
                aspect_ratio: req.aspectRatio || '16:9',
                mode: 'std',
            };
            if (req.image && req.capability !== 'text-to-video') body.image = req.image;
            if (req.capability === 'motion-control' && req.drivingVideo) {
                body.driving_video = req.drivingVideo;
                body.character_image = req.characterImage;
            }
            // M3.2a: end frame conditioning for keyframed-start-end
            if (req.endFrameImage && req.capability === 'keyframed-start-end') {
                body.tail_image = req.endFrameImage;
                console.log(`[kling] keyframed-start-end: tail_image set`);
            }

            const startRes = await fetch(`${baseUrl}${endpoint}`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            if (!startRes.ok) {
                const err = await startRes.text();
                throw new Error(`Kling API error (${startRes.status}): ${err.slice(0, 300)}`);
            }

            const startData = await startRes.json();
            const taskId = startData.data?.task_id;
            if (!taskId) throw new Error('Kling returned no task_id');

            interface KlingTask { data?: { task_status: string; task_result?: { videos?: { url: string; duration: string }[] }; task_status_msg?: string } }
            const result = await pollUntilDone<KlingTask>(
                `${baseUrl}/videos/${taskId}`,
                { Authorization: `Bearer ${jwt}` },
                (d) => d.data?.task_status === 'succeed' || d.data?.task_status === 'failed',
                (d) => d.data?.task_result,
                { intervalMs: 5000, maxAttempts: 120, label: 'kling' },
            );

            if (result.data?.task_status === 'failed') throw new Error(`Kling failed: ${result.data.task_status_msg}`);
            const videoUrl = result.data?.task_result?.videos?.[0]?.url;
            if (!videoUrl) throw new Error('Kling returned no video URL');

            return {
                provider: 'kling',
                capability: req.capability,
                videoUrl,
                durationSec: req.duration || 5,
                resolution: req.resolution || '720p',
                cost: (req.duration || 5) * 0.03,
            };
        },
    },
    'wan-replicate': {
        capabilities: ['text-to-video', 'image-to-video', 'video-to-video'],
        maxDuration: 10,
        resolutions: ['480p', '720p'],
        priority: 4,
        apiKeyEnvVar: 'REPLICATE_API_TOKEN',
        execute: async (req, apiKey) => {
            const model = req.capability === 'video-to-video' ? 'wan-video/wan-2.2-animate-replace' : 'wan-video/wan-2.1';
            const input: Record<string, unknown> = {
                prompt: req.prompt,
                num_frames: (req.duration || 5) * 16,
            };
            if (req.image) input.image = req.image;

            const startRes = await fetch('https://api.replicate.com/v1/predictions', {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ version: model, input }),
            });
            if (!startRes.ok) {
                const err = await startRes.text();
                throw new Error(`Replicate error (${startRes.status}): ${err.slice(0, 300)}`);
            }
            const { id: predictionId, urls } = await startRes.json();

            interface ReplicatePrediction { status: string; output?: string | string[]; error?: string }
            const result = await pollUntilDone<ReplicatePrediction>(
                urls.get || `https://api.replicate.com/v1/predictions/${predictionId}`,
                { Authorization: `Bearer ${apiKey}` },
                (d) => d.status === 'succeeded' || d.status === 'failed' || d.status === 'canceled',
                (d) => d.output,
                { intervalMs: 3000, maxAttempts: 120, label: 'replicate' },
            );

            if (result.status !== 'succeeded') throw new Error(`Replicate failed: ${result.error}`);
            const outputUrl = Array.isArray(result.output) ? result.output[0] : result.output;
            if (!outputUrl) throw new Error('Replicate returned no output');

            return {
                provider: 'wan-replicate',
                capability: req.capability,
                videoUrl: outputUrl,
                durationSec: req.duration || 5,
                resolution: req.resolution || '480p',
                cost: null,
            };
        },
    },
    'comfyui': {
        capabilities: ['text-to-video', 'image-to-video', 'video-to-video', 'motion-control', 'keyframed-start-end', 'keyframed-multi'],
        maxDuration: 30,
        resolutions: ['480p', '720p', '1080p'],
        priority: 10,
        apiKeyEnvVar: 'COMFYUI_URL',
        execute: createComfyUIExecute<VideoRequest, VideoResult>(
            (req) => req.capability,
            (req) => {
                // t_beecafca: the ltx-2.5-first-last-frame recipe's real last-frame
                // input is role "end_image" (node 2005) — this mapper sent "end_frame",
                // a key no manifest declares. submitWorkflowGraph's role→fieldName
                // fallback then quietly fed node 2005 the SAME value as the first-frame
                // "image" key, so the shot silently reused the first frame as its last
                // frame instead of honoring req.endFrameImage. Fail loudly instead of
                // shipping that wrong-but-not-crashing render until the mapping to
                // "end_image" is implemented and GPU-verified (renderdev lane).
                if (req.endFrameImage) {
                    throw new Error(
                        'Local ComfyUI first+last-frame keyframing is not wired correctly yet ' +
                        '(the last frame would silently be replaced by the first frame) — pick a ' +
                        'different engine for first+last frame shots.',
                    );
                }
                return {
                    text: req.prompt,
                    ...(req.image && { image: req.image }),
                    ...(req.drivingVideo && { driving_video: req.drivingVideo }),
                    ...(req.characterImage && { character_image: req.characterImage }),
                    ...(req.duration && { duration: req.duration }),
                    ...(req.midFrameImage && { mid_frame: req.midFrameImage }),
                };
            },
            (outputUrl, _outputType, req) => ({
                provider: 'comfyui',
                capability: req.capability,
                videoUrl: outputUrl,
                durationSec: req.duration ?? 5,
                resolution: req.resolution ?? '720p',
                cost: null,
            }),
        ),
    },
    'comfyui-ltx': {
        capabilities: ['text-to-video', 'image-to-video'],
        maxDuration: 10,
        resolutions: ['480p', '720p', '1080p'],
        priority: 0,         // highest priority — free, local, best quality with LTX-2
        apiKeyEnvVar: 'COMFYUI_URL',
        execute: createComfyUIExecute<VideoRequest, VideoResult>(
            // Draft → single-stage 720p (text-image-to-video); Final → two-stage 1080p.
            // Both graphs handle text→video (no image) and image→video (first frame).
            // LoRA, steps, fp8 and the fixed x2 upscale are baked into the graphs now, so
            // the app only sets text/image/frames/seed. (x4→4K = video-pixel-upscaler-4k.)
            (req) => (req.quality === 'final' ? 'video-two-stage-hires' : 'text-image-to-video'),
            (req) => ({
                text: req.prompt,                                    // node 2483
                ...(req.image && { image: req.image }),              // node 2004 (first frame; omit for pure text→video)
                ...(req.seed && { noise_seed: req.seed }),           // manifest fans this to both RandomNoise nodes
                ...(req.duration && { value: Math.round((req.duration || 5) * 24) + 1 }), // frames (node 4979 / 4988)
            }),
            (outputUrl, _outputType, req) => ({
                provider: 'comfyui-ltx',
                capability: req.capability,
                videoUrl: outputUrl,
                durationSec: req.duration ?? 5,
                resolution: req.quality === 'final' ? '1080p' : (req.resolution ?? '720p'),
                cost: null,       // local generation = free
            }),
        ),
    },
};

// ─── Router ───

/** The shot panel's choices as providerOptions — lives in the node-free video-provider-options.ts so the
 *  browser (cell-price) can price with it without bundling this server router. Re-exported for callers. */
export { shotProviderOptions } from './video-provider-options';

// #37: Per-provider allowlist for keyframed-start-end bridge routing.
// The intercept routes keyframed to the bridge ONLY IF the resolved/preferred
// provider is in this list; otherwise legacy path runs.
// Flip = append one id + commit. Empty list = current behavior (all keyframed stays legacy).
//
// Exported at module scope (not just a local const inside routeVideo) so tests
// — and /api/capabilities — can assert every id here advertises
// 'keyframed-start-end' in VIDEO_PROVIDER_CATALOG. t_1c449d9b: an explicit
// engine pick must match the bridge's provider id AND capability exactly, or
// Muybridge's "Make it" stops loudly; if the capabilities catalog doesn't
// advertise the capability a provider listed here actually supports, an
// explicit pick for that provider stops loudly even though the router can do it.
// google-veo / -fast / -lite are retired ids (Veo shut down 2026-10-22) that
// alias to google-omni (the ONE Google dispatcher). They stay listed so an old
// saved pick still routes through the bridge; google-omni is the live engine.
// t_beecafca: 'comfyui-ltx' removed — /api/capabilities' VIDEO_PROVIDER_CATALOG never
// advertised keyframed-start-end for it (correctly: the Studio Bridge comfyui manifest's
// buildRecipeInputs only reads vidReq.firstFrame, never lastFrame, so a last frame sent
// through the bridge silently never reaches the graph). Keeping the id here let an
// explicit comfyui-ltx pick for keyframed-start-end reach the bridge and lose the last
// frame with no warning — exactly the "stops loudly" invariant above says must not happen.
export const KEYFRAMED_BRIDGE_PROVIDERS: string[] = ['google-omni', 'google-veo', 'google-veo-fast', 'google-veo-lite', 'ltx-direct', 'ltx-video', 'fal-seedance', 'fal-seedance-2.5', 'fal-kling', 'fal-kling-v3', 'openrouter-video', 'fal-wan3', 'fal-minimax-h3', 'fal-minimax-h3-max', 'fal-flux-3-max'];

/* ─── Exact-model rule for video (Bridge S5, owner 2026-11-06) ─────────────────────────────────
   A PICKED engine runs exactly that model. Only the key DOOR may change — to another door that
   sells the SAME model (fal ↔ OpenRouter). No key reaches it, or it fails → a loud error naming
   the model; never a quiet run of a different one. "Best available" (no pick) still chooses by
   priority. Only truly identical models are listed (same maker model + tier).

   BRIDGE GRID 4c review fix (t_784b9eab, 2026-11-07): the table + its two cap lists and the
   display-name map now live in './same-model-doors' (a plain-data, node-free file) so
   studio-bridge/grid.ts can fold these doors into GRID as cells without importing this whole
   (node-dependent) router file. Re-exported here verbatim — ONE table, no copy; every existing
   `from '@/lib/ai/video-router'` import of these names keeps working unchanged. */
export type { VideoDoor } from '../studio-bridge/same-model-doors';
export { VIDEO_SAME_MODEL_DOORS, VIDEO_ENGINE_NAMES } from '../studio-bridge/same-model-doors';
import { VIDEO_SAME_MODEL_DOORS, VIDEO_ENGINE_NAMES, type VideoDoor } from '../studio-bridge/same-model-doors';
const CAP_LABELS: Record<string, string> = {
    'keyframed-multi': 'several-keyframes shots', 'keyframed-start-end': 'start + end frame shots',
};
const VIDEO_KEY_NAMES: Record<string, string> = {
    FAL_KEY: 'fal.ai', OPENROUTER_API_KEY: 'OpenRouter', GOOGLE_AI_API_KEY: 'Google', RUNWAY_API_KEY: 'Runway',
    KLING_API_KEY: 'Kling AI', LTX_DIRECT_API_KEY: 'LTX', REPLICATE_API_TOKEN: 'Replicate', COMFYUI_URL: 'ComfyUI',
};

/** Which door runs a picked bridge engine: its own key first, else a door selling the SAME model.
 *  Engines with no door row run as picked (the Bridge's own gate gives the loud no-key message). */
export function resolveVideoDoor(pickedBridgeId: string, keyBag: KeyBag, pickedModelId?: string, capability?: string): { provider: string; model?: string } {
    const modelRow = pickedModelId ? `${pickedBridgeId}:${pickedModelId}` : undefined;
    const rowKey = modelRow && VIDEO_SAME_MODEL_DOORS[modelRow] ? modelRow : pickedBridgeId;
    const rows = VIDEO_SAME_MODEL_DOORS[rowKey];
    if (!rows) return { provider: pickedBridgeId };
    const serves = (d: VideoDoor) => !capability || !d.caps || d.caps.includes(capability);
    const doors = rows.filter(serves);
    const hasKey = (d: VideoDoor) => { const m = getProviderById(d.provider); return !!(m && resolveKey(keyBag, m.auth.envVar)); };
    for (const d of doors) {
        if (hasKey(d)) return { provider: d.provider, ...(d.model ? { model: d.model } : {}) };
    }
    const keyName = (d: VideoDoor) => { const k = getProviderById(d.provider)?.auth.envVar; return k ? (VIDEO_KEY_NAMES[k] ?? k) : undefined; };
    const keys = [...new Set(doors.map(keyName).filter(Boolean) as string[])].join(' or ');
    const name = VIDEO_ENGINE_NAMES[rowKey] ?? VIDEO_ENGINE_NAMES[pickedBridgeId] ?? pickedBridgeId;
    const what = capability ? (CAP_LABELS[capability] ?? capability.replace(/-/g, ' ')) : '';
    // A key IS present, but its door doesn't sell this ability of the model (e.g. Flux 3 keyframes on OpenRouter).
    const partial = rows.filter(d => !serves(d) && hasKey(d)).map(keyName).filter(Boolean) as string[];
    const why = partial.length ? ` ${[...new Set(partial)].join(' and ')} sells ${name}, but not for ${what}.` : '';
    if (!keys) throw new Error(`${name} can't do ${what}. StoryTown won't swap in a different video model.`);
    throw new Error(`${name}${what && partial.length ? ` (${what})` : ''} needs ${/^[AEIOU]/.test(keys) ? "an" : "a"} ${keys} key.${why} Add one in Settings → Keys. StoryTown won't swap in a different video model.`);
}

export async function routeVideo(req: VideoRequest, keyBag?: KeyBag): Promise<VideoResult> {
    // BRIDGE-S5 (#2): retired picks with no identical door stop loudly, naming the model.
    if (req.preferredProvider) {
        const retired = retiredPickMessage(req.preferredProvider);
        if (retired) throw new Error(retired);
    }
    const resolve = (envVar: string) =>
        keyBag ? resolveKey(keyBag, envVar) : undefined;

    // ═══════════════════════════════════════════════════════════════
    // Studio Bridge Intercept (Phase 1 — expanded)
    //
    // For text-to-video, image-to-video, and video-to-video in AUTO
    // mode (no preferredProvider), use the Studio Bridge route()
    // dispatcher which handles:
    // - Priority-based provider selection across all video manifests
    // - Provider-specific auth injection (Bearer, Key, JWT)
    // - Automatic fallback chain on failure
    // - Structured error types (MissingKeyError, AllProvidersFailedError)
    // - Async lifecycle (submit/poll/cancel) for Veo, Runway, Kling, Wan
    // - Response type sniffing (binary/JSON/auto) for LTX-direct
    //
    // Specialized capabilities (extend-video, motion-control, keyframed-start-end)
    // still use the legacy path below until proven by the #36 matrix.
    // preferredProvider is forwarded to Bridge via RouteOptions.
    // ═══════════════════════════════════════════════════════════════
    // #37 (GATED): keyframed-start-end moves here AFTER matrix passes.
    // keyframed-multi (card KF-B/KF-3): a Keyframes shot (3+ pictures pinned to
    // moments) dispatches through the bridge to FLUX 3 / FLUX 3 Max now that both
    // manifests own a keyframes-to-video endpoint. The legacy ComfyUI-only path
    // for this capability stays reachable when a comfyui provider is picked.
    const BRIDGE_CAPABILITIES = ['text-to-video', 'image-to-video', 'video-to-video', 'audio-to-video', 'keyframed-multi'] as const;

    // #37.3: Legacy provider IDs (from capabilities route) → Bridge manifest IDs.
    // The capabilities API uses 'ltx-video'; the bridge manifest uses 'fal-ltx'.
    // AD's pickVideoEngine still emits 'runway-gen4' / 'kling' — remap them to the
    // reconciled bridge manifest ids ('runway' native, 'fal-kling' the AD-fireable path).
    // t_8afdb630 (P0, Klotho GPU 502): the rented-GPU id everywhere else in the app
    // (capabilities route, MuybridgePanel, segment-provider-pick) is 'comfyui-ltx';
    // the bridge manifest's own id is 'comfyui' (studio-bridge/manifests/comfyui.ts).
    // Without this row, "Make it" on text/image-to-video, video-to-video (reimagine/
    // union) and audio-to-video forwards 'comfyui-ltx' straight into the Bridge's
    // preferredProvider, which has no provider by that name → 502 "can't do this".
    const LEGACY_TO_BRIDGE_ID: Record<string, string> = {
        'ltx-video': 'fal-ltx',
        // BRIDGE-S5 (#3): keep the TIER. 'runway-gen4' = Gen-4 Turbo → runway manifest with
        // model gen4_turbo (forced below); 'kling' = Kling v2.6 on Kling AI's own key (std) →
        // the native 'kling' manifest, never fal-kling (v2.6 PRO, a different tier/price).
        'runway-gen4': 'runway',
        'kling': 'kling',
        'comfyui-ltx': 'comfyui',
        // BRIDGE-S5 (#2): 'google-veo' was Veo 3.1 (Standard). Google shut its own endpoint;
        // the SAME model runs on fal (fal-veo31) or OpenRouter (google/veo-3.1 door). Never
        // Gemini Omni Flash. google-veo-fast / -lite have no identical door → loud error above.
        'google-veo': 'fal-veo31',
        // FLUX 3 Max manifest id is 'fal-flux-3-max'; catalog uses the same id,
        // so no remap row is needed (kept identical on purpose).
        'fal-flux-3-max': 'fal-flux-3-max',
    };

    const useStudioBridge = (
        (
            BRIDGE_CAPABILITIES.includes(req.capability as typeof BRIDGE_CAPABILITIES[number]) ||
            (req.capability === 'keyframed-start-end' &&
             KEYFRAMED_BRIDGE_PROVIDERS.includes(req.preferredProvider || ''))
        ) &&
        keyBag
    );

    if (!useStudioBridge && req.referenceImages?.length) {
        throw new Error('This engine can\'t take reference pictures on this kind of shot. Nothing was sent.');
    }

    if (useStudioBridge) {
        const t0 = performance.now();
        const { route: studioBridgeRoute } = await import('../studio-bridge/routing');

        // Translate VideoRequest → StudioBridge VideoGenerationRequest
        //
        // #36.3: Shared frame preparation — one code path for production + test harness.
        // Resolves firstFrame/lastFrame to public URLs via hostFrame() (Supabase-backed).
        const { prepareFramesForBridge } = await import('./prepare-frames');
        const { firstFrame, lastFrame } = await prepareFramesForBridge({
            capability: req.capability,
            image: req.image,
            imageUrl: req.imageUrl,
            endFrameImage: req.endFrameImage,
        });

        // Sound rides on audio-to-video AND on a shot's reference / video mode (owner GO 2026-11-14: sound + refs).
        const soundRides = req.capability === 'audio-to-video' || req.capability === 'video-to-video';
        const sbReq = {
            type: 'video' as const,
            capability: req.capability as 'text-to-video' | 'image-to-video' | 'video-to-video' | 'keyframed-start-end' | 'audio-to-video',
            prompt: req.prompt,
            aspectRatio: req.aspectRatio,
            // Part B (2026-10-20): for audio-to-video, duration derives from
            // the audio clip's length, never the segment's cut span (takes may
            // exceed the cut — tails from Muybridge). No provider may assume
            // slice == span; a take longer than the cut is always legal on
            // the wire (no cap at span length anywhere).
            duration: req.capability === 'audio-to-video'
                ? (req.audioDurationSec ?? req.duration ?? 6)
                : (req.duration ?? 5),
            resolution: (req.resolution as '720p' | '1080p' | '4k') || '1080p',  // M3.3: pass user's resolution selection
            firstFrame,
            lastFrame,  // M3.3: keyframed-start-end
            // Keyframes (card KF-B/KF-3): the runner builds [{image_url, frame_index}]
            // and the FLUX 3 / FLUX 3 Max manifests read it verbatim. Only carried
            // for keyframed-multi so no other capability sees a stray field.
            keyframes: req.capability === 'keyframed-multi' ? req.keyframes : undefined,
            // video-to-video: source video from drivingVideo
            sourceVideo: req.capability === 'video-to-video'
                ? (req.drivingVideo || req.image)
                : undefined,
            // audio-to-video (Segments): LTX and fal both accept a base64 data
            // URI directly for audio_uri/audio_url (per their OpenAPI schemas —
            // "Must be publicly accessible or base64 data URI"), so no hostFrame()
            // round-trip is needed; pass through whichever the caller supplied.
            audio: soundRides ? req.audio : undefined,
            audioUrl: soundRides ? req.audioUrl : undefined,
            audioDurationSec: soundRides ? req.audioDurationSec : undefined,
            audioBase64: soundRides ? req.audioBase64 : undefined,
            audioMimeType: soundRides ? req.audioMimeType : undefined,
            // Shot settings (2026-10-18). Manifests read only what their model supports.
            cameraMotion: req.cameraMotion,
            fps: req.fps,
            providerOptions: req.refImageUrls?.length ? { ...(shotProviderOptions(req) ?? {}), refImageUrls: req.refImageUrls } : shotProviderOptions(req),
            referenceImages: undefined as import('../studio-bridge/types').VideoReferenceImage[] | undefined,
        };

        // Forward the user's provider preference to the Bridge router
        // #37.3: Translate legacy provider IDs to bridge manifest IDs
        const pickedBridgeId = req.preferredProvider
            ? (LEGACY_TO_BRIDGE_ID[req.preferredProvider] || req.preferredProvider)
            : undefined;
        // BRIDGE-S5 (#4): the picked engine's own key, else a door selling the SAME model.
        const door = pickedBridgeId ? resolveVideoDoor(pickedBridgeId, keyBag, req.modelId, req.capability) : undefined;
        let bridgeProviderId = door?.provider;
        if (door?.model) {
            sbReq.providerOptions = { ...(sbReq.providerOptions ?? {}), model: door.model };
            delete (sbReq.providerOptions as Record<string, unknown>).tier;
        }
        // BRIDGE-S5 (#3): legacy 'runway-gen4' = Gen-4 Turbo. Keep that tier unless the
        // user picked a specific Runway model.
        if (req.preferredProvider === 'runway-gen4') {
            const runwayModels = (getProviderById('runway')?.models ?? []).map(m => m.id);
            const asked = sbReq.providerOptions?.model as string | undefined;
            sbReq.providerOptions = {
                ...(sbReq.providerOptions ?? {}),
                model: asked && runwayModels.includes(asked) ? asked : 'gen4_turbo',
            };
        }
        // CHANGE-CARDS-SETTINGS: the card's engine settings ride to the manifest (media hosted first, loud on failure).
        if (req.cardSettings) { // `{}` too: a card run with none set = the maker's defaults (the manifest drops its own picks)
            const { hostCardSettingMedia } = await import('./prepare-frames');
            sbReq.providerOptions = { ...(sbReq.providerOptions ?? {}), cardSettings: await hostCardSettingMedia(req.cardSettings) };
        }
        // VIDEO REFS: ask the ONE plan (manifests + GRID) about the door that will REALLY run. It takes
        // them → host + attach (switching to the same model's reference door when the GRID says so).
        // It doesn't → stop loudly before anything is spent (never drop the pictures silently).
        if (req.referenceImages?.length) {
            // INGREDIENTS: your GPU's reference-taking recipe is known only after its recipes are read (async).
            if (bridgeProviderId === 'comfyui') await (await import('../studio-bridge/manifests/comfyui')).syncComfyUICapabilities();
            const { videoReferencePlan } = await import('../studio-bridge/reference-images');
            const names = [...new Set(req.referenceImages.map(r => r.label.replace(/\s+—\s+wardrobe$/, '')))];
            const plan = videoReferencePlan(bridgeProviderId, sbReq.providerOptions?.model as string | undefined, req.capability, names, req.referenceImages.length);
            if (!plan.takes) throw new Error(`${plan.line} Nothing was sent — the reference pictures can't go to this engine.`);
            // VIDEO-J2 (owner 2026-11-17): First frame and Ingredients are two tools — one request never carries both.
            if (firstFrame || lastFrame) throw new Error('This request has a first frame AND reference pictures — a shot starts from its First frame or from its Ingredients, never both. Nothing was sent.');
            if (req.referenceImages.length > plan.max) throw new Error(`This engine takes at most ${plan.max} reference pictures here (got ${req.referenceImages.length}). Nothing was sent.`);
            const { hostReferenceImages } = await import('./prepare-frames');
            sbReq.referenceImages = await hostReferenceImages(req.referenceImages);
            if (plan.via) {
                bridgeProviderId = plan.via.manifestId;
                sbReq.providerOptions = { ...(sbReq.providerOptions ?? {}), model: plan.via.modelId };
                if (plan.via.capability) sbReq.capability = plan.via.capability as typeof sbReq.capability;
            }
            console.log(`[VIDEO-ROUTER] reference pictures: ${req.referenceImages.length} → ${bridgeProviderId} (${plan.field})`);
        }
        // No size picked → the router's '1080p' default must be a size THIS door makes. A door whose
        // videoControls stop below 1080p (Higgsfield Cinema Studio 4.0: 480p/720p — it refused '1080p'
        // live 2026-11-09) gets its own largest size instead of a sure refusal.
        if (!req.resolution && bridgeProviderId) {
            const offered = getProviderById(bridgeProviderId)?.videoControls?.resolutions ?? [];
            if (offered.length && !offered.includes(sbReq.resolution)) sbReq.resolution = offered[offered.length - 1] as typeof sbReq.resolution;
        }
        // A picked engine (incl. its reference door) runs before its proof run — route() owns that rule.
        const routeOptions = bridgeProviderId ? { preferredProvider: bridgeProviderId } : undefined;

        console.log(`[VIDEO-ROUTER] Studio Bridge: ${req.capability} provider=${req.preferredProvider || 'auto'}${bridgeProviderId !== req.preferredProvider ? ` → bridge:${bridgeProviderId}` : ''}`);
        let sbResult;
        try {
            sbResult = await studioBridgeRoute(sbReq, keyBag, routeOptions);
        } catch (err) {
            // Lost-clip fix follow-up (t_2185e90a): a shot/segment video goes through
            // THIS translation layer (VideoRequest -> sbReq) before route() ever sees it.
            // JobStillRunningError carries route()'s own request shape in `.sent`, but the
            // pollToken's `req` field (what a later mode:'poll' hands back to the manifest's
            // responseTransformer) must be the SAME shape route() was actually called with —
            // sbReq, not the top-level VideoRequest. Attach it here, on the SAME error
            // instance (never wrap — the api route's `instanceof JobStillRunningError` check
            // must still see through), so the one caller that builds the pollToken
            // (app/api/generate-video/route.ts) has what it needs.
            if (err instanceof JobStillRunningError) {
                err.requestForResume = sbReq as unknown as import('../studio-bridge/types').GenerationRequest;
            }
            throw err;
        }

        // ── MONITORING: Studio Bridge success ──
        const durationMs = Math.round(performance.now() - t0);
        console.log(JSON.stringify({
            tag: 'STUDIO-BRIDGE-MONITOR',
            path: 'studio-bridge',
            capability: req.capability,
            provider: sbResult.provider,
            durationMs,
            fallback: false,
        }));

        // BYOK fix (key-in-URL leak): downloadAuthStyle 'append-key-query' used to put the
        // user's Google key in the video URL's ?key= query param, which then traveled to the
        // browser and got logged (Next dev log, Vercel request logs, browser history/network
        // panel). NEVER put a key in a URL that leaves the server. Instead: fetch the Veo
        // result bytes HERE, server-side, with the key in a header (x-goog-api-key — same auth
        // style the manifests already use for submit/poll), then re-host the bytes via the
        // existing hostVideo() Supabase pipeline so the browser gets a signed URL with no key
        // anywhere in it.
        let videoUrl = sbResult.outputUrl;
        if (sbResult.metadata?.downloadAuthStyle === 'append-key-query' && videoUrl) {
            const googleKey = keyBag.GOOGLE_AI_API_KEY;
            if (!googleKey) {
                throw new Error('[routeVideo] Veo result requires GOOGLE_AI_API_KEY to download, but none was provided');
            }
            const dlRes = await fetch(videoUrl, {
                headers: { 'x-goog-api-key': googleKey },
            });
            if (!dlRes.ok) {
                const body = await dlRes.text().catch(() => '');
                throw new Error(`[routeVideo] Veo download failed (${dlRes.status}): ${body.slice(0, 300)}`);
            }
            const buffer = Buffer.from(await dlRes.arrayBuffer());
            const contentType = dlRes.headers.get('content-type') || 'video/mp4';
            const { hostVideo } = await import('./host-frame');
            videoUrl = await hostVideo(buffer, contentType);
            console.log(`[routeVideo] Bridge: downloaded Veo result server-side (header auth, no key in URL) and re-hosted`);
        }

        // ── Inline-base64 video (Gemini Omni Flash) ──
        // The Interactions API returns the video as inline base64 (steps[].content[].data),
        // never a fetchable URL. Decode the bytes server-side and re-host via hostVideo()
        // → the browser gets a signed https URL. NEVER a data:/blob: as the saved value
        // (house law: durable media goes through putMediaToBin + MediaKey).
        if (sbResult.metadata?.responseMode === 'inline-base64') {
            const b64 = sbResult.outputBase64
                || (sbResult.outputUrl.startsWith('data:') ? sbResult.outputUrl.split(',')[1] : undefined);
            if (!b64) {
                throw new Error('[routeVideo] Provider returned no video bytes (inline-base64) — nothing to host.');
            }
            const contentType = (sbResult.metadata?.mimeType as string) || 'video/mp4';
            const { hostVideo } = await import('./host-frame');
            videoUrl = await hostVideo(Buffer.from(b64, 'base64'), contentType);
            console.log(`[routeVideo] Bridge: hosted inline-base64 video (${Math.round(b64.length / 1024)}KB b64, ${contentType}) → signed URL`);
        }

        // Translate StudioBridge GenerationResult → VideoResult
        return {
            provider: sbResult.provider,
            capability: req.capability,
            videoUrl,
            durationSec: req.capability === 'audio-to-video'
                ? (req.audioDurationSec ?? req.duration ?? 6)
                // Prefer the TRUE length the provider returned (Gemini Omni Flash decides
                // 3–10 s) over the request's wish — house law: record what actually came back.
                : (typeof sbResult.metadata?.durationSec === 'number'
                    ? (sbResult.metadata.durationSec as number)
                    : (req.duration ?? 5)),
            resolution: (sbResult.metadata?.resolution as string) || req.resolution || '1080p',
            cost: sbResult.cost,
            model: (sbResult.metadata?.model as string | undefined) || (sbReq.providerOptions?.model as string | undefined) || req.modelId,
            ...(sbResult.metadata?.madeWith ? { madeWith: sbResult.metadata.madeWith as VideoResult['madeWith'] } : {}),
            ...(sbResult.metadata?.makerDraft ? { makerDraft: sbResult.metadata.makerDraft as VideoResult['makerDraft'] } : {}),
        };
        // No catch — errors propagate directly. No silent legacy fallback.
        // Studio Bridge throws MissingKeyError or AllProvidersFailedError,
        // both handled by the API route's structured error responses.
    }

    // ═══════════════════════════════════════════════════════════════
    // Legacy Path (VIDEO_PROVIDERS)
    //
    // Handles:
    // - Explicit provider mode (preferredProvider set)
    // - text-to-video, video-to-video, extend-video, motion-control
    // - image-to-video when Studio Bridge is unavailable or fails
    // ═══════════════════════════════════════════════════════════════

    // 1. Find providers the user has keys for
    const available = Object.entries(VIDEO_PROVIDERS)
        .filter(([, p]) => {
            const key = resolve(p.apiKeyEnvVar);
            return key && key.length > 0;
        })
        // 2. Filter to providers that support the requested capability
        .filter(([, p]) => p.capabilities.includes(req.capability))
        // 3. Filter by duration constraint
        .filter(([, p]) => (req.duration ?? 5) <= p.maxDuration)
        // 4. Sort by priority
        .sort(([, a], [, b]) => a.priority - b.priority);

    // 4b. BRIDGE-S5 (#1): a PICKED engine runs alone. Before, it was only moved to the
    // front and a failure `continue`d into a different engine (a hidden model swap).
    if (req.preferredProvider) {
        const pickedId = legacyPickId(req.preferredProvider, req.capability);
        const def = VIDEO_PROVIDERS[pickedId];
        const name = VIDEO_ENGINE_NAMES[pickedId] ?? pickedId;
        if (!def || !def.capabilities.includes(req.capability)) {
            throw new Error(`The picked engine (${req.preferredProvider}) can't do ${req.capability.replace(/-/g, ' ')}. Pick another model. StoryTown won't swap in a different video model.`);
        }
        const key = resolve(def.apiKeyEnvVar);
        if (!key) {
            throw new Error(`${name} needs a ${VIDEO_KEY_NAMES[def.apiKeyEnvVar] ?? def.apiKeyEnvVar} key. Add one in Settings → Keys. StoryTown won't swap in a different video model.`);
        }
        if ((req.duration ?? 5) > def.maxDuration) {
            throw new Error(`${name} makes at most ${def.maxDuration}s per clip (asked ${req.duration}s). Shorten the shot or pick another model.`);
        }
        const resolvedFal = resolve('FAL_KEY');
        if (resolvedFal) (req as any)._resolvedFalKey = resolvedFal;
        try {
            const result = await def.execute(req, key);
            import('./host-frame').then(m => m.cleanupHostedFrames()).catch(() => {});
            return result;
        } catch (err) {
            import('./host-frame').then(m => m.cleanupHostedFrames(0)).catch(() => {});
            // Lost-clip fix follow-up (t_2185e90a): a JobStillRunningError means the
            // provider job is still running and ALREADY BILLED — wrapping it in a plain
            // Error below would lose the type and the clip (no pollToken reaches the
            // client). Rethrow it unwrapped so the api route's `instanceof` check still
            // sees it and can hand back a resumable pollToken instead of a dead error.
            if (err instanceof JobStillRunningError) throw err;
            // Loud: the picked model failed — nothing else runs.
            throw new Error(`${name} failed: ${(err as Error).message}`);
        }
    }

    // ── MONITORING: Legacy path entry ──
    // Distinguishes expected legacy usage from unexpected Studio Bridge fallback
    const legacyReason = req.preferredProvider ? 'explicit-provider'
        : req.capability !== 'image-to-video' ? 'non-i2v-capability'
        : !keyBag ? 'no-keybag'
        : 'studio-bridge-fallback';
    console.log(JSON.stringify({
        tag: 'STUDIO-BRIDGE-MONITOR',
        path: 'legacy',
        capability: req.capability,
        reason: legacyReason,
        preferredProvider: req.preferredProvider || null,
    }));

    console.log(`[routeVideo] capability=${req.capability} preferred=${req.preferredProvider || 'auto'} available=[${available.map(([id]) => id).join(', ')}]`);

    if (available.length === 0) {
        const needed = Object.entries(VIDEO_PROVIDERS)
            .filter(([, p]) => p.capabilities.includes(req.capability))
            .map(([, p]) => p.apiKeyEnvVar);
        throw new Error(
            `No video provider available for "${req.capability}". ` +
            `Set one of these API keys: ${needed.join(', ')}`
        );
    }

    // 5. Try best provider, fall back on failure
    // Pre-resolve cross-provider keys so individual execute() functions
    // can use them without needing the full keyBag (preserves execute(req, key) signature).
    // Fix for Finding #18: BYOK users whose FAL_KEY lives in localStorage
    // would miss CDN upload because ltx-direct read process.env directly.
    const resolvedFalKey = resolve('FAL_KEY');
    if (resolvedFalKey) {
        (req as any)._resolvedFalKey = resolvedFalKey;
    }

    const errors: string[] = [];
    for (const [id, provider] of available) {
        try {
            const key = resolve(provider.apiKeyEnvVar) || '';
            const result = await provider.execute(req, key);
            // M3.2v-B: Fire-and-forget cleanup of hosted frames
            import('./host-frame').then(m => m.cleanupHostedFrames()).catch(() => {});
            return result;
        } catch (err) {
            // Lost-clip fix follow-up (t_2185e90a, Hole #2): a JobStillRunningError means
            // THIS provider's job is still running and ALREADY BILLED by the maker — falling
            // through to `continue` below would start a SECOND paid job on the next provider
            // in `available` for the SAME shot. Rethrow it immediately; the caller (the picked-
            // engine path above has no fallback either, and the api route's `instanceof` check
            // turns this into a resumable pollToken instead of a dead error.
            if (err instanceof JobStillRunningError) throw err;
            const msg = (err as Error).message;
            console.warn(`[routeVideo] ❌ ${id} failed: ${msg}`);
            errors.push(`${id}: ${msg}`);
            continue;
        }
    }

    // M3.2v-B: Clean up even on total failure
    import('./host-frame').then(m => m.cleanupHostedFrames(0)).catch(() => {});

    throw new Error(
        `All video providers failed for "${req.capability}":\n${errors.join('\n')}`
    );
}

/** Legacy-table id for a pick: the id itself, or its '-extend' twin for extend-video
 *  (same maker model, the extend endpoint), or a bridge id's legacy twin. */
function legacyPickId(pick: string, capability: VideoCapability): string {
    if (VIDEO_PROVIDERS[pick]?.capabilities.includes(capability)) return pick;
    if (capability === 'extend-video' && VIDEO_PROVIDERS[`${pick}-extend`]) return `${pick}-extend`;
    const twins: Record<string, string> = { 'fal-minimax-h3-max-extend': 'minimax-h3-max-extend' };
    return twins[pick] ?? pick;
}

// ─── Capability Discovery ───

/** Tell the UI which video capabilities the user can access */
export function getAvailableVideoCapabilities(keyBag?: KeyBag): VideoCapability[] {
    const resolve = (envVar: string) =>
        keyBag ? resolveKey(keyBag, envVar) : undefined;

    const caps = new Set<VideoCapability>();
    for (const [, p] of Object.entries(VIDEO_PROVIDERS)) {
        const key = resolve(p.apiKeyEnvVar);
        if (key && key.length > 0) {
            p.capabilities.forEach(c => caps.add(c));
        }
    }
    return Array.from(caps);
}
