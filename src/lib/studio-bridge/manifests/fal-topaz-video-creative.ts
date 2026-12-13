/* ═══════════════════════════════════════════════════════════════
   fal-topaz-video-creative.ts — "Topaz Upscale Video Creative" (Astra 2) on fal
   (TOPAZ-TRIO, owner GO 2026-11-23). Copied from fal-topaz-video-refine.ts
   (same fal queue, same upload/submit/poll/result — shared in
   fal-topaz-video-door.ts); only what the maker's page says differs.

   Maker page (fal llms.txt, fetched 2026-11-23):
     https://fal.ai/models/topaz/upscale/video/creative/llms.txt
     queue id `topaz/upscale/video/creative` (category video-to-video)
   "Astra 2 reimagines fine detail and typically delivers 4K output. Best for cinematic shots that need
    maximum visual impact."
   Input: video_url · prompt ("When set, the input video is limited to 450 frames") · creativity 0–1
          (default 0.5) · realism 0–1 · sharp 0–1 ("Defaults to Topaz's neutral 0.5") · upscale_factor 1–4
          (default 2; "Astra 2 snaps to its own supported output resolutions (typically 4K when upscaling)
          and may override the requested target. Billing is based on the delivered resolution.") ·
          target_fps 16–60 · H264_output (default false = H265) · enable_safety_checker.
   Output: { video: { url } }.
   Grid job 'upscale-video' (the Upscale card). wireVerified: false — a named pick runs today.
   ═══════════════════════════════════════════════════════════════ */
import type { ProviderManifest, GenerationRequest, GenerationResult, CostEstimate, CardSetting } from '../types';
import {
    TOPAZ_FAL_AUTH, TOPAZ_H26X_FORMATS, topazVideoErrorMapper, topazVideoQueue, topazDurationSec, topazWantsH264,
    topazSourceVideo, topazUpscalePlan, topazPriceSize, topazOutputFps, topazJobUsd,
} from './fal-topaz-video-door';
import { cardSettingsWire } from '../card-settings';

const ENDPOINT = 'topaz/upscale/video/creative';
const NAME = 'Topaz Creative (Astra 2)';

/* PRICE — the page, verbatim (2026-11-23): "Pricing uses the output resolution, frame rate, and duration. With
   Astra 2 at 30 fps, 10 seconds costs $3.00 up to 1080p or $5.00 at 4K. At 60 fps, the same job costs $6.00 or
   $10.00." → $0.30/s up to 1080p, $0.50/s at 4K, fps/30 (topazJobUsd), rounded once per job. */
const USD_PER_SECOND = { upTo1080p: 0.30, at4k: 0.50 };

const CARD_SETTINGS: CardSetting[] = [
    { kind: 'text', key: 'prompt', label: 'Prompt', sendAs: 'prompt', placeholder: 'fine film grain, crisp (limits the clip to 450 frames)' },
    { kind: 'slider', key: 'creativity', label: 'Creativity', sendAs: 'creativity', min: 0, max: 1, step: 0.05, def: 0.5 },
    { kind: 'slider', key: 'realism', label: 'Realism', sendAs: 'realism', min: 0, max: 1, step: 0.05 },
    { kind: 'slider', key: 'sharp', label: 'Sharp', sendAs: 'sharp', min: 0, max: 1, step: 0.05, def: 0.5 },
];

/** "typically delivers 4K output … Billing is based on the delivered resolution": any upscale is quoted at the
 *  4K price; only a ×1 job on a clip of known size ≤1080p gets the lower one. */
function priceFor(req: GenerationRequest): { usd: number; at4k: boolean; seconds: number; fps: number } {
    const opts = (req.providerOptions ?? {}) as Record<string, unknown>;
    const plan = topazUpscalePlan(opts, NAME);
    const size = plan.factor === 1 ? topazPriceSize(plan.makes) : undefined;
    const at4k = size !== '720p' && size !== '1080p';
    const seconds = topazDurationSec(req);
    const fps = topazOutputFps(req);
    return { usd: topazJobUsd(at4k ? USD_PER_SECOND.at4k : USD_PER_SECOND.upTo1080p, seconds, fps), at4k, seconds, fps };
}

/** Astra 2 picks its own size (the page) — so the card always says the asked size may not be what comes back. */
function creativeSizeNote(opts: Record<string, unknown>): string | null {
    const plan = topazUpscalePlan(opts, NAME);
    if (plan.unknownSource) return plan.note ?? null;
    if (!plan.want) return null;
    return `${NAME} picks its own output size (fal: "typically 4K when upscaling") and may not make exactly ${plan.want.w} × ${plan.want.h}${plan.note ? ` — ${plan.note.replace(/\.$/, '')}` : ''}.`;
}

export const falTopazVideoCreativeManifest: ProviderManifest = {
    id: 'fal-topaz-video-creative',
    name: 'Topaz Upscale Video Creative',
    organization: 'fal.ai',
    falEndpoints: ['topaz/upscale/video/creative'],
    description: 'Creative clip upscale that reimagines fine detail, typically to 4K (Astra 2) — Topaz Labs, via fal.ai. $3.00/10s up to 1080p, $5.00 at 4K.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['video-to-video'],
    priority: 4,

    resolutions: [],
    wireVerified: false, // Axon's one real paid run proves it — a named pick runs today (supported = ON)
    aggregator: true,

    auth: TOPAZ_FAL_AUTH,

    models: [
        {
            id: 'topaz-upscale-video-creative',
            name: 'Topaz Creative (Astra 2)',
            sourceUrl: 'https://developer.topazlabs.com/video-models/upscaling-and-enhancement/creative/astra-2.md',
            checkedAt: '2026-11-24',
            technicalName: 'topaz/upscale/video/creative (via fal.ai)',
            costPerUnit: 3.00,
            unit: 'per-generation',
            capabilities: ['upscale-video'],
            supportedFeatures: ['video-upscale', 'generative-upscale'],
            supportedSizes: [],
            outputOptions: {
                manifestId: 'fal-topaz-video-creative',
                modelId: 'topaz-upscale-video-creative',
                formats: TOPAZ_H26X_FORMATS,
                sourceUrl: 'https://fal.ai/models/topaz/upscale/video/creative/llms.txt',
                checkedAt: '2026-11-23',
            },
            cardSettings: CARD_SETTINGS,
            sizeNote: creativeSizeNote,
            // UPRES LADDER (2026-12-08): page — "Astra 2 … typically delivers 4K output"; priced "up to 1080p or … at 4K".
            upscaleMaxShortEdge: 2160,
            // "Astra 2 snaps to its own supported output resolutions (typically 4K when upscaling) and may override the requested target"
            upscaleRule: { kind: 'range', field: 'upscale_factor', min: 1, max: 4, snaps: true },
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const opts = (req.providerOptions ?? {}) as Record<string, unknown>;
        const videoUrl = topazSourceVideo(req, NAME);
        const plan = topazUpscalePlan(opts, NAME);
        if (plan.unknownSource) throw new Error(plan.note);
        const body: Record<string, unknown> = {
            video_url: videoUrl,
            upscale_factor: plan.factor,
            enable_safety_checker: true,
            ...cardSettingsWire(NAME, CARD_SETTINGS, opts),
            ...(typeof opts.targetFps === 'number' ? { target_fps: Math.min(60, Math.max(16, opts.targetFps)) } : {}),
            ...(topazWantsH264(opts) ? { H264_output: true } : {}),
        };
        body._endpoint = ENDPOINT;
        return { url: `https://queue.fal.run/${ENDPOINT}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const url = (raw as { video?: { url?: string } })?.video?.url;
        if (!url) throw new Error(`${NAME} returned no video URL.`);
        return {
            provider: 'fal-topaz-video-creative',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: priceFor(req).usd,
            metadata: { model: 'topaz-upscale-video-creative', responseMode: 'async-queue' },
        };
    },

    responseType: 'json',
    asyncLifecycle: topazVideoQueue(ENDPOINT, 'fal-topaz-video-creative', NAME),

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const p = priceFor(req);
        return { min: p.usd, max: p.usd, unit: `${p.seconds}s Astra 2 ${p.at4k ? '@4K (delivered size, typically 4K)' : '@≤1080p'}${p.fps > 30 ? ` @${p.fps}fps` : ''}, rounded once per job` };
    },

    errorMapper: topazVideoErrorMapper(NAME),
};

export default falTopazVideoCreativeManifest;
