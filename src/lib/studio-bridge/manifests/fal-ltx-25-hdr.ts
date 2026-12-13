/* ═══════════════════════════════════════════════════════════════
   fal-ltx-25-hdr.ts — "LTX 2.5 SDR to HDR" on fal (LTX-LATEST, owner 2026-12-10: the latest LTX on the HDR card).
   COPIED from fal-ltx-hdr.ts (same fal queue door, same { video, exr_frames } answer → the EXR zip is filed beside the
   take by finishing-tool.ts) and fal-topaz-sdr-to-hdr.ts (same 'hdr-look' job, priced per second by the input size).
   Status: NOT TESTED.

   Maker page: https://fal.ai/models/lightricks/ltx-2.5/hdr/llms.txt (title "LTX 2.5 SDR to HDR"); schema
   (no key) https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=lightricks/ltx-2.5/hdr, read 2026-12-10:
   Input: video_url (required) · output_colorspace acescg (default) | acescct | srgb_linear | aces2065-1 ("Color space
          of the OpenEXR frames") · enable_safety_checker (default true). No size field — the clip keeps its size.
   Output: { video (processed), exr_frames ("ZIP archive of 16-bit half-float OpenEXR frames") }.
   PRICE (llms.txt): "per second of input video, based on its resolution: $0.20 at 1080p, $0.40 at 1440p, and $0.80 at
   2160p … up to 1920 × 1080, up to 2560 × 1440, or above that threshold."
   ═══════════════════════════════════════════════════════════════ */
import type { ProviderManifest, GenerationRequest, GenerationResult, CostEstimate, MappedError, VideoGenerationRequest, CardSetting } from '../types';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';
import { applyCardSettings } from '../card-settings';

const ENDPOINT = 'lightricks/ltx-2.5/hdr';
const NAME = 'LTX 2.5 SDR to HDR';
const MODEL_ID = 'ltx-2-5-sdr-to-hdr';

const SETTINGS: CardSetting[] = [
    { kind: 'choice', key: 'output_colorspace', label: 'EXR colour space', sendAs: 'output_colorspace', def: 'acescg',
        choices: [{ value: 'acescg', label: 'ACEScg' }, { value: 'acescct', label: 'ACEScct' }, { value: 'srgb_linear', label: 'sRGB linear' }, { value: 'aces2065-1', label: 'ACES2065-1' }] },
    { kind: 'switch', key: 'enable_safety_checker', label: 'Safety check', sendAs: 'enable_safety_checker', def: true, advanced: true },
];

/** The bill: input seconds × the input size's tier (≤1920×1080 $0.20/s, ≤2560×1440 $0.40/s, above $0.80/s). */
export function ltx25HdrPrice(req: GenerationRequest): { usd: number; perSec: number; seconds: number; assumed: boolean } {
    const o = (req.providerOptions ?? {}) as { sourceWidth?: unknown; sourceHeight?: unknown; sourceSeconds?: unknown };
    const px = Number(o.sourceWidth) * Number(o.sourceHeight);
    const assumed = !(px > 0);
    const perSec = assumed || px > 2560 * 1440 ? 0.80 : px > 1920 * 1080 ? 0.40 : 0.20; // size unknown → the top tier, never an under-quote
    const seconds = Number(o.sourceSeconds) > 0 ? Number(o.sourceSeconds) : ((req as VideoGenerationRequest).duration || 5);
    return { usd: +(seconds * perSec).toFixed(4), perSec, seconds, assumed };
}

function mapError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, NAME);
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    return { category: 'unknown', userMessage: `${NAME} error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

export const falLtx25HdrManifest: ProviderManifest = {
    id: 'fal-ltx-25-hdr',
    name: NAME,
    organization: 'fal.ai',
    falEndpoints: [ENDPOINT],
    description: 'LTX-2.5 SDR to HDR via fal.ai — an HDR take + 16-bit OpenEXR frames at the clip\'s own size. $0.20/s up to 1080p. NOT TESTED.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['hdr-look'],
    priority: 2,

    resolutions: [],
    wireVerified: false, // not tested — a named pick runs today; Axon's real run proves it
    aggregator: true,

    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai/dashboard/keys',
        validate: validateFalKey,
        injectAuth: (url, headers, key) => ({ url, headers: { ...headers, 'Authorization': `Key ${key}` } }),
    },

    models: [
        {
            id: MODEL_ID,
            name: NAME,
            sourceUrl: 'https://fal.ai/models/lightricks/ltx-2.5/hdr/llms.txt',
            checkedAt: '2026-12-10',
            technicalName: `${ENDPOINT} (via fal.ai)`,
            costPerUnit: 0.20, // $/s of input up to 1920×1080; $0.40 ≤2560×1440; $0.80 above
            unit: 'per-second',
            supportedFeatures: ['hdr-look', 'sdr-to-hdr', 'exr'],
            supportedSizes: [],
            cardSettings: SETTINGS,
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const videoUrl = vid.sourceVideo || '';
        if (!videoUrl) throw new Error(`${NAME} needs the SDR clip (no source video was sent). Nothing was spent.`);
        const body: Record<string, unknown> = { video_url: videoUrl };
        applyCardSettings(body, NAME, SETTINGS, vid.providerOptions?.cardSettings);
        body._endpoint = ENDPOINT;
        return { url: `https://queue.fal.run/${ENDPOINT}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        type FalFile = { url?: string } | string | undefined;
        const data = raw as { video?: FalFile; exr_frames?: FalFile };
        const urlOf = (f: FalFile) => (typeof f === 'string' ? f : f?.url);
        const url = urlOf(data?.video);
        if (!url) throw new Error(`${NAME} finished but its answer has no playable video (fields: ${Object.keys(data ?? {}).join(', ') || 'none'}).`);
        const exrZipUrl = urlOf(data?.exr_frames);
        return {
            provider: 'fal-ltx-25-hdr', capability: req.capability, outputUrl: url, cdnUrl: url,
            cost: ltx25HdrPrice(req).usd,
            metadata: { model: MODEL_ID, responseMode: 'async-queue', ...(exrZipUrl ? { exrZipUrl } : {}) },
        };
    },

    responseType: 'json',

    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = takeEndpointMarker(reqBody) || ENDPOINT;
            if (typeof reqBody.video_url === 'string' && reqBody.video_url.startsWith('data:')) {
                const { hostMedia } = await import('@/lib/ai/host-frame');
                reqBody.video_url = await hostMedia(reqBody.video_url);
            }
            const handle = await falQueue(key, endpoint).submit(reqBody);
            return {
                jobId: `${handle.requestId}|${handle.registeredEndpoint}`,
                pollUrl: `${handle.requestId}|||${handle.registeredEndpoint}|||${handle.statusUrl}|||${handle.responseUrl}`,
            };
        },
        poll: async (pollUrl: string, key: string) => {
            const [requestId, endpoint] = pollUrl.split('|||');
            const queue = falQueue(key, endpoint);
            let data: Awaited<ReturnType<typeof queue.status>>;
            try {
                data = await queue.status(requestId);
            } catch (e) {
                console.warn(`[fal-ltx-25-hdr] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`${NAME} failed: ${data.errorDetail || 'Unknown'}`);
            if (data.status === 'COMPLETED') return { done: true, result: await queue.result(requestId) };
            return { done: false };
        },
        cancel: async (jobId: string, key: string) => {
            const [requestId, endpoint] = jobId.split('|');
            if (!requestId || !endpoint) return;
            await falQueue(key, endpoint).cancel(requestId);
        },
    },

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const p = ltx25HdrPrice(req);
        return { min: p.usd, max: p.usd, unit: `${p.seconds.toFixed(1)} s of input × $${p.perSec}/s${p.assumed ? ' (size unknown — the 2160p tier)' : ''} (fal)` };
    },

    errorMapper: mapError,
};

export default falLtx25HdrManifest;
