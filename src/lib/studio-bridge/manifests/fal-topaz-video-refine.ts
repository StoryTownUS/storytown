/* ═══════════════════════════════════════════════════════════════
   fal-topaz-video-refine.ts — Topaz "Upscale Video Generative" (Starlight
   family) as a detail-adding REFINE engine (Studio Bridge manifest, TOOLS-C2,
   2026-11-07).

   Provider:  fal.ai · Topaz Labs "Upscale Video Generative" (Starlight)
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: 'refine' (job 'refine') — clip in → clip out, REBUILDS detail
               that isn't in the source (diffusion-based), not just a plain
               resize — this is the "Refine Details" job, distinct from the
               existing plain upscalers already wired under 'upscale-video'
               (fal-topaz-upscale.ts/fal-seedvr.ts/fal-esrgan.ts are precision,
               non-generative). Grid door id `fal-topaz-video-refine`.

   Endpoint (fal's own llms.txt, checked 2026-11-07):
     https://fal.ai/models/topaz/upscale/video/generative/llms.txt
     - fal-run / queue id: `topaz/upscale/video/generative` (category video-to-video)
   Input:  video_url (required) · model? enum "Starlight Precise 2.6"|
           "Starlight HQ"|"Starlight Mini"|"Starlight Sharp"|"Starlight Fast 2"
           (default "Starlight Precise 2.6") · upscale_factor? 1–4 (default 2)
           · target_fps? 16–60 (frame interpolation when set) · softness? 1–5
           (Starlight Precise 2.6 only) · H264_output? (default false, H265) ·
           enable_safety_checker? (default true).
   Output: { video: { url } } ← CDN URL.

   PRICING (fal model page, checked 2026-11-07): at 30fps, 10 seconds of
   OUTPUT costs $1.20 up to 1080p / $2.60 at 4K with Starlight
   Precise/HQ/Mini/Sharp; Starlight Fast 2 is half that ($0.60/$1.30). 60fps
   doubles the price. Billed per 10-second block, rounded up. Cost is
   COMPUTED from the real duration/resolution/fps sent on the wire (never a
   flat per-second guess) — see refineCostFor below.

   Async queue lifecycle via fal-queue.ts (the ONE fal door) — no hand-written
   queue.fal.run fetches.
   wireVerified: FALSE — Axon proves it with one real ≤$0.40 run (a single
   Starlight Fast 2, ≤5s, 1080p-or-below clip), then flips it.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    Resolution,
} from '../types';
import { TOPAZ_FAL_AUTH, topazVideoErrorMapper, topazVideoQueue, topazDurationSec, topazWantsH264 } from './fal-topaz-video-door';

const ENDPOINT = 'topaz/upscale/video/generative';

const STARLIGHT_MODELS = ['Starlight Precise 2.6', 'Starlight HQ', 'Starlight Mini', 'Starlight Sharp', 'Starlight Fast 2'] as const;
type StarlightModel = (typeof STARLIGHT_MODELS)[number];
const DEFAULT_MODEL: StarlightModel = 'Starlight Precise 2.6';

/** $/10s-block rates (30fps; checked 2026-11-07) — Fast 2 is half the Precise/HQ/Mini/Sharp rate. */
const RATE_PER_10S_30FPS: Record<'quality' | 'fast', { upTo1080p: number; at4k: number }> = {
    quality: { upTo1080p: 1.20, at4k: 2.60 },
    fast: { upTo1080p: 0.60, at4k: 1.30 },
};


function toStarlightModel(v?: string): StarlightModel {
    return (STARLIGHT_MODELS as readonly string[]).includes(v ?? '') ? (v as StarlightModel) : DEFAULT_MODEL;
}


/** Cost = ceil(duration / 10s) blocks × the rate for (model tier, output resolution tier, fps
 *  tier). `outputIs4k` and `fps60` are read off the real wire values (upscale_factor × source
 *  resolution can cross the 1080p/4k line; the caller names its own target explicitly). */
function refineCostFor(model: StarlightModel, seconds: number, outputIs4k: boolean, fps60: boolean): number {
    const tier = model === 'Starlight Fast 2' ? 'fast' : 'quality';
    const base = outputIs4k ? RATE_PER_10S_30FPS[tier].at4k : RATE_PER_10S_30FPS[tier].upTo1080p;
    const rate = fps60 ? base * 2 : base;
    const blocks = Math.ceil(seconds / 10);
    return +(blocks * rate).toFixed(4);
}

export const falTopazVideoRefineManifest: ProviderManifest = {
    id: 'fal-topaz-video-refine',
    name: 'Topaz Upscale Video Generative',
    organization: 'fal.ai',
    falEndpoints: ['topaz/upscale/video/generative'],
    description: 'Diffusion-based detail rebuild for a clip (Starlight family) — Topaz Labs, via fal.ai. $1.20/10s up to 1080p (Fast 2: $0.60).',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['refine'],
    priority: 1,

    resolutions: ['1080p', '4k'],
    wireVerified: false, // Axon proves it with one real ≤$0.40 run (TOOLS-C2)
    aggregator: true,

    auth: TOPAZ_FAL_AUTH,

    models: [
        {
            id: 'topaz-upscale-video-generative',
            name: 'Topaz Upscale Video Generative (Starlight)',
            sourceUrl: 'https://developer.topazlabs.com/video-models/upscaling-and-enhancement/generative.md',
            checkedAt: '2026-11-24',
            technicalName: 'topaz/upscale/video/generative (via fal.ai)',
            costPerUnit: RATE_PER_10S_30FPS.quality.upTo1080p,
            unit: 'per-generation',
            capabilities: ['refine'],
            supportedFeatures: ['refine', 'detail-reconstruction', 'generative-upscale'],
            supportedSizes: [],
            // GRID-OUT (2026-11-07): the 5 Starlight variants are priced TIERS (Fast 2 is
            // half the Precise/HQ/Mini/Sharp rate — see RATE_PER_10S_30FPS above, the dated
            // price rule for this tier split) and H264_output is the one format choice
            // (default H265). No quality/write-mode dial published for this endpoint.
            outputOptions: {
                manifestId: 'fal-topaz-video-refine',
                modelId: 'topaz-upscale-video-generative',
                formats: ['H.265 (default)', 'H.264 (H264_output:true)'],
                tiers: ['Starlight Precise 2.6', 'Starlight HQ', 'Starlight Mini', 'Starlight Sharp', 'Starlight Fast 2'],
                wireSizes: ['1080p', '4k'],
                sourceUrl: 'https://fal.ai/models/topaz/upscale/video/generative/llms.txt',
                checkedAt: '2026-11-07',
            },
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as {
            model?: string;
            upscaleFactor?: number;
            targetFps?: number;
            softness?: number;
            h264Output?: boolean;
            outputFormat?: string;
        };
        const videoUrl = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUrl) throw new Error('Topaz Upscale Video Generative needs the clip to refine (no source video was sent).');

        const model = toStarlightModel(opts.model);
        // Output pick (TOOLS-B8/t_acc6dcdc + S3-11 untouched = H.264) — the ONE copy, fal-topaz-video-door.ts.
        const h264 = topazWantsH264(opts);
        const body: Record<string, unknown> = {
            video_url: videoUrl,
            model,
            upscale_factor: Math.min(4, Math.max(1, opts.upscaleFactor ?? 2)),
            enable_safety_checker: true,
            ...(typeof opts.targetFps === 'number' ? { target_fps: Math.min(60, Math.max(16, opts.targetFps)) } : {}),
            ...(model === 'Starlight Precise 2.6' && typeof opts.softness === 'number' ? { softness: Math.min(5, Math.max(1, opts.softness)) } : {}),
            ...(h264 ? { H264_output: true } : {}),
        };
        body._endpoint = ENDPOINT;

        return {
            url: `https://queue.fal.run/${ENDPOINT}`,
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { video?: { url?: string } };
        const url = data?.video?.url;
        if (!url) throw new Error('Topaz Upscale Video Generative returned no video URL.');
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as { model?: string; targetFps?: number };
        const model = toStarlightModel(opts.model);
        const outputIs4k = vid.resolution === '4k';
        const fps60 = (opts.targetFps ?? 0) >= 60 || (vid.fps ?? 0) >= 60;
        return {
            provider: 'fal-topaz-video-refine',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: refineCostFor(model, topazDurationSec(req), outputIs4k, fps60),
            metadata: { model: 'topaz-upscale-video-generative', responseMode: 'async-queue', starlightModel: model },
        };
    },

    responseType: 'json',

    asyncLifecycle: topazVideoQueue(ENDPOINT, 'fal-topaz-video-refine', 'Topaz Upscale Video Generative'),

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vid = req as VideoGenerationRequest;
        const opts = (req.providerOptions ?? {}) as { model?: string; targetFps?: number };
        const model = toStarlightModel(opts.model);
        const seconds = topazDurationSec(req);
        const outputIs4k = vid.resolution === '4k';
        const fps60 = (opts.targetFps ?? 0) >= 60 || (vid.fps ?? 0) >= 60;
        const cost = refineCostFor(model, seconds, outputIs4k, fps60);
        return { min: cost, max: cost, unit: `${Math.ceil(seconds / 10)}×10s block(s), ${model}${outputIs4k ? ' @4k' : ' @≤1080p'}` };
    },

    errorMapper: topazVideoErrorMapper('Topaz Upscale Video Generative'),
};

export default falTopazVideoRefineManifest;
