/* ═══════════════════════════════════════════════════════════════
   fal-topaz-sdr-to-hdr.ts — "Topaz SDR to HDR Video" (Hyperion 2.5) on fal
   (TOPAZ-TRIO, owner GO 2026-11-23). Copied from fal-topaz-video-refine.ts
   (same fal queue, same upload/submit/poll/result — shared in
   fal-topaz-video-door.ts); only what the maker's page says differs.

   Maker page (fal llms.txt, fetched 2026-11-23):
     https://fal.ai/models/topaz/sdr-to-hdr/video/llms.txt
     queue id `topaz/sdr-to-hdr/video` (category video-to-video)
   "Hyperion 2.5 redistributes luminance and color while preserving detail in text, faces and motion. Best for
    giving flat SDR footage a true HDR look."
   Input: video_url · output_format "mp4" (default) | "prores" — "mp4 delivers 10-bit H265 HDR10; prores
          delivers 10-bit ProRes 422 HQ in a .mov, Topaz's recommended format for grading and mastering
          workflows (much larger files)" · enable_safety_checker (default true). No size / fps field: the
          clip keeps its own size.
   Output: { video: { url } }.
   Capability 'hdr-look' = the SAME grid job LTX 2.3 HDR (fal-ltx-hdr.ts) uses ('grade'), so it sits beside it
   on the Grade card. mp4|prores through the card's Output section. wireVerified: false — a named pick runs today.
   ═══════════════════════════════════════════════════════════════ */
import type { ProviderManifest, GenerationRequest, GenerationResult, CostEstimate } from '../types';
import {
    TOPAZ_FAL_AUTH, topazVideoErrorMapper, topazVideoQueue, topazDurationSec, topazSourceVideo,
    topazPriceSize, topazOutputFps, topazJobUsd,
} from './fal-topaz-video-door';

const ENDPOINT = 'topaz/sdr-to-hdr/video';
const NAME = 'Topaz SDR to HDR (Hyperion 2.5)';

/** The page's `output_format` options, in its own words (Output section label → wire value). */
const FORMAT_TO_WIRE: Record<string, 'mp4' | 'prores'> = {
    'mp4 (10-bit H.265 HDR10, default)': 'mp4',
    'prores (10-bit ProRes 422 HQ .mov)': 'prores',
};

/* PRICE — the page, verbatim (2026-11-23): "Pricing uses the output resolution, frame rate, and duration. With
   Hyperion 2.5 at 30 fps, 10 seconds costs $2.40 up to 1080p or $5.10 at 4K; one minute costs $13.90 or $30.60.
   MP4 and ProRes have the same price." → the 1-minute line ÷ 60 per second, rounded once per job (topazJobUsd):
   10 s = $2.32 → $2.40 and $5.10, exactly the page's 10 s line. */
const USD_PER_SECOND = { upTo1080p: 13.90 / 60, at4k: 30.60 / 60 };

function priceFor(req: GenerationRequest): { usd: number; at4k: boolean; assumed: boolean; seconds: number; fps: number } {
    const opts = (req.providerOptions ?? {}) as { sourceWidth?: number; sourceHeight?: number };
    const size = opts.sourceWidth && opts.sourceHeight ? topazPriceSize({ w: opts.sourceWidth, h: opts.sourceHeight }) : undefined;
    const at4k = size === undefined || size === '4k'; // size unknown → the 4K price, never an under-quote
    const seconds = topazDurationSec(req);
    const fps = topazOutputFps(req);
    return { usd: topazJobUsd(at4k ? USD_PER_SECOND.at4k : USD_PER_SECOND.upTo1080p, seconds, fps), at4k, assumed: size === undefined, seconds, fps };
}

export const falTopazSdrToHdrManifest: ProviderManifest = {
    id: 'fal-topaz-sdr-to-hdr',
    name: 'Topaz SDR to HDR Video',
    organization: 'fal.ai',
    falEndpoints: ['topaz/sdr-to-hdr/video'],
    description: 'True HDR from an SDR clip at its own size, 10-bit HDR10 mp4 or ProRes 422 HQ (Hyperion 2.5) — Topaz Labs, via fal.ai. $2.40/10s up to 1080p, $5.10 at 4K.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['hdr-look'],
    priority: 2,

    resolutions: [],
    wireVerified: false, // Axon's one real paid run proves it — a named pick runs today (supported = ON)
    aggregator: true,

    auth: TOPAZ_FAL_AUTH,

    models: [
        {
            id: 'topaz-sdr-to-hdr-video',
            name: 'Topaz SDR to HDR (Hyperion 2.5)',
            sourceUrl: 'https://developer.topazlabs.com/video-models/other-utilities/hyperion-2.5.md',
            checkedAt: '2026-11-24',
            technicalName: 'topaz/sdr-to-hdr/video (via fal.ai)',
            costPerUnit: 2.40,
            unit: 'per-generation',
            supportedFeatures: ['hdr-look', 'sdr-to-hdr'],
            supportedSizes: [],
            outputOptions: {
                manifestId: 'fal-topaz-sdr-to-hdr',
                modelId: 'topaz-sdr-to-hdr-video',
                formats: Object.keys(FORMAT_TO_WIRE),
                bitDepth: ['10-bit'],
                sourceUrl: 'https://fal.ai/models/topaz/sdr-to-hdr/video/llms.txt',
                checkedAt: '2026-11-23',
            },
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const opts = (req.providerOptions ?? {}) as { outputFormat?: string };
        const body: Record<string, unknown> = {
            video_url: topazSourceVideo(req, NAME),
            output_format: FORMAT_TO_WIRE[opts.outputFormat ?? ''] ?? 'mp4',
            enable_safety_checker: true,
        };
        body._endpoint = ENDPOINT;
        return { url: `https://queue.fal.run/${ENDPOINT}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const url = (raw as { video?: { url?: string } })?.video?.url;
        if (!url) throw new Error(`${NAME} returned no video URL.`);
        return {
            provider: 'fal-topaz-sdr-to-hdr',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: priceFor(req).usd,
            metadata: { model: 'topaz-sdr-to-hdr-video', responseMode: 'async-queue' },
        };
    },

    responseType: 'json',
    asyncLifecycle: topazVideoQueue(ENDPOINT, 'fal-topaz-sdr-to-hdr', NAME),

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const p = priceFor(req);
        return { min: p.usd, max: p.usd, unit: `${p.seconds}s Hyperion 2.5 ${p.at4k ? '@4K' : '@≤1080p'}${p.assumed ? ' (size unknown — 4K price)' : ''}${p.fps > 30 ? ` @${p.fps}fps` : ''}, rounded once per job` };
    },

    errorMapper: topazVideoErrorMapper(NAME),
};

export default falTopazSdrToHdrManifest;
