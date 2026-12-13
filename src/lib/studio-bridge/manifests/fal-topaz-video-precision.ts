/* ═══════════════════════════════════════════════════════════════
   fal-topaz-video-precision.ts — "Topaz Upscale Video Precision" on fal
   (TOPAZ-TRIO, owner GO 2026-11-23). Copied from fal-topaz-video-refine.ts
   (same fal queue, same upload/submit/poll/result — shared in
   fal-topaz-video-door.ts); only what the maker's page says differs.

   Maker page (fal llms.txt, fetched 2026-11-23):
     https://fal.ai/models/topaz/upscale/video/precision/llms.txt
     queue id `topaz/upscale/video/precision` (category video-to-video)
   "Precision models (Proteus, Artemis, Iris, Dione, Theia, Gaia, Rhea) enhance footage up to 4x while
    staying faithful to the source. Best for clean, natural upscales of real-world footage."
   Input: video_url · model (21 options, default "Proteus") · upscale_factor 1–4 (default 2) ·
          target_fps 16–60 · compression/noise/halo 0–1 ("Default varies by model") · grain 0–0.1
          ("Default varies by model") · recover_detail 0–1 · H264_output (default false = H265) ·
          enable_safety_checker (default true).
   Output: { video: { url } }.

   Grid job 'upscale-video' (the Upscale card) — NOT also 'refine': the page presents it as a faithful,
   non-generative upscale ("Precision (non-generative) enhancement model"); recover_detail is one of its
   dials, not what it is. Sizes: the card's real pixels → upscale_factor via `topazUpscalePlan`.
   wireVerified: false — Axon's one real paid run proves it (supported = ON: a named pick runs today).
   ═══════════════════════════════════════════════════════════════ */
import type { ProviderManifest, GenerationRequest, GenerationResult, CostEstimate, CardSetting } from '../types';
import {
    TOPAZ_FAL_AUTH, TOPAZ_H26X_FORMATS, topazVideoErrorMapper, topazVideoQueue, topazDurationSec, topazWantsH264,
    topazSourceVideo, topazUpscalePlan, topazPriceSize, topazOutputFps, topazJobUsd,
} from './fal-topaz-video-door';
import { cardSettingsWire } from '../card-settings';

const ENDPOINT = 'topaz/upscale/video/precision';
const NAME = 'Topaz Precision';

/** The page's `model` options, verbatim. */
export const PRECISION_MODELS = [
    'Proteus', 'Proteus Natural', 'Iris', 'Iris Low Quality', 'Dione DV', 'Dione TV', 'Dione Robust', 'Dione Dehalo',
    'Dione Robust Dehalo', 'Artemis High Quality', 'Artemis Medium Quality', 'Artemis Low Quality', 'Artemis Strong Halo',
    'Artemis Medium Halo', 'Artemis Aliasing & Moire', 'Gaia HQ', 'Gaia CG', 'Gaia 2', 'Rhea', 'Theia Fine Tune Detail',
    'Theia Fine Tune Fidelity',
] as const;
type PrecisionModel = (typeof PRECISION_MODELS)[number];
const DEFAULT_MODEL: PrecisionModel = 'Proteus';

function toModel(v?: unknown): PrecisionModel {
    return (PRECISION_MODELS as readonly string[]).includes(v as string) ? (v as PrecisionModel) : DEFAULT_MODEL;
}

/* PRICE — the page, verbatim (2026-11-23): "Your request will cost $0.10 per 10 seconds of output at 720p,
   $0.20 at 1080p, and $0.60 at 4K with the precision models (Proteus, Artemis, Iris, Dione, Theia, Gaia HQ/CG,
   and Rhea). Proteus Natural (2x only) costs $0.10 per 10 seconds at 720p, $0.20 at 1080p, and $0.50 at 4K.
   Gaia 2 (2x, animation) costs $0.10 at 720p or 1080p and $0.30 at 4K. Longer clips scale with duration, with
   credits rounded once per job: a 1-minute upscale with the standard precision models costs $0.40 at 720p,
   $0.80 at 1080p, and $3.10 at 4K. The per-10-second amounts are rounded examples. These examples assume 30 fps."
   Standard models: the per-second rate is the 1-minute line ÷ 60 (the exact one). Proteus Natural / Gaia 2 have
   only the rounded 10 s line, so their rate is that ÷ 10 — never under the page's own number. */
const USD_PER_SECOND: Record<'standard' | 'natural' | 'gaia2', Record<'720p' | '1080p' | '4k', number>> = {
    standard: { '720p': 0.40 / 60, '1080p': 0.80 / 60, '4k': 3.10 / 60 },
    natural: { '720p': 0.40 / 60, '1080p': 0.80 / 60, '4k': 0.50 / 10 },
    gaia2: { '720p': 0.10 / 10, '1080p': 0.10 / 10, '4k': 0.30 / 10 },
};
const rateGroup = (m: PrecisionModel) => (m === 'Proteus Natural' ? 'natural' : m === 'Gaia 2' ? 'gaia2' : 'standard');

/** The engine's own settings rows (page ranges; "Default varies by model" = no default → sent only when moved). */
const CARD_SETTINGS: CardSetting[] = [
    { kind: 'slider', key: 'recoverDetail', label: 'Recover detail', sendAs: 'recover_detail', min: 0, max: 1, step: 0.05 },
    { kind: 'slider', key: 'compression', label: 'Compression', sendAs: 'compression', min: 0, max: 1, step: 0.05 },
    { kind: 'slider', key: 'noise', label: 'Noise', sendAs: 'noise', min: 0, max: 1, step: 0.05 },
    { kind: 'slider', key: 'halo', label: 'Halo', sendAs: 'halo', min: 0, max: 1, step: 0.05 },
    { kind: 'slider', key: 'grain', label: 'Grain', sendAs: 'grain', min: 0, max: 0.1, step: 0.01 },
];

function priceFor(req: GenerationRequest): { usd: number; model: PrecisionModel; size: '720p' | '1080p' | '4k'; assumed: boolean; seconds: number; fps: number } {
    const opts = (req.providerOptions ?? {}) as Record<string, unknown>;
    const model = toModel(opts.model);
    const plan = topazUpscalePlan(opts, NAME);
    const known = topazPriceSize(plan.makes ?? plan.want);
    const size = known ?? '4k'; // size unknown → the top price, never an under-quote
    const seconds = topazDurationSec(req);
    const fps = topazOutputFps(req);
    return { usd: topazJobUsd(USD_PER_SECOND[rateGroup(model)][size], seconds, fps), model, size, assumed: !known, seconds, fps };
}

export const falTopazVideoPrecisionManifest: ProviderManifest = {
    id: 'fal-topaz-video-precision',
    name: 'Topaz Upscale Video Precision',
    organization: 'fal.ai',
    falEndpoints: ['topaz/upscale/video/precision'],
    description: 'Faithful clip upscale up to 4x (Proteus, Artemis, Iris, Dione, Theia, Gaia, Rhea) — Topaz Labs, via fal.ai. $0.20/10s at 1080p.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    // Same as fal-bria-video-upscale.ts: the job 'upscale-video' is a MODEL ability tag; the wire capability is video-to-video.
    capabilities: ['video-to-video'],
    priority: 4,

    resolutions: [],
    wireVerified: false, // Axon's one real paid run proves it — a named pick runs today (supported = ON)
    aggregator: true,

    auth: TOPAZ_FAL_AUTH,

    models: [
        {
            id: 'topaz-upscale-video-precision',
            name: 'Topaz Precision',
            sourceUrl: 'https://developer.topazlabs.com/video-models/upscaling-and-enhancement/precision.md',
            checkedAt: '2026-11-24',
            technicalName: 'topaz/upscale/video/precision (via fal.ai)',
            costPerUnit: 0.20,
            unit: 'per-generation',
            capabilities: ['upscale-video'],
            supportedFeatures: ['video-upscale', 'precision-upscale'],
            supportedSizes: [],
            outputOptions: {
                manifestId: 'fal-topaz-video-precision',
                modelId: 'topaz-upscale-video-precision',
                formats: TOPAZ_H26X_FORMATS,
                tiers: [...PRECISION_MODELS],
                sourceUrl: 'https://fal.ai/models/topaz/upscale/video/precision/llms.txt',
                checkedAt: '2026-11-23',
            },
            cardSettings: CARD_SETTINGS,
            sizeNote: (opts) => topazUpscalePlan(opts, NAME).note ?? null,
            // UPRES LADDER (2026-12-08): the page prices output only "at 720p, … 1080p, and … 4K" — 4K is its top.
            upscaleMaxShortEdge: 2160,
            upscaleRule: { kind: 'range', field: 'upscale_factor', min: 1, max: 4 }, // "2.0 doubles width and height"
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const opts = (req.providerOptions ?? {}) as Record<string, unknown>;
        const videoUrl = topazSourceVideo(req, NAME);
        const plan = topazUpscalePlan(opts, NAME);
        if (plan.unknownSource) throw new Error(plan.note);
        const body: Record<string, unknown> = {
            video_url: videoUrl,
            model: toModel(opts.model),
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
        const p = priceFor(req);
        return {
            provider: 'fal-topaz-video-precision',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: p.usd,
            metadata: { model: 'topaz-upscale-video-precision', responseMode: 'async-queue', precisionModel: p.model },
        };
    },

    responseType: 'json',
    asyncLifecycle: topazVideoQueue(ENDPOINT, 'fal-topaz-video-precision', NAME),

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const p = priceFor(req);
        return { min: p.usd, max: p.usd, unit: `${p.seconds}s ${p.model} @${p.size}${p.assumed ? ' (size unknown — 4K price)' : ''}${p.fps > 30 ? ` @${p.fps}fps` : ''}, rounded once per job` };
    },

    errorMapper: topazVideoErrorMapper(NAME),
};

export default falTopazVideoPrecisionManifest;
