/* ═══════════════════════════════════════════════════════════════
   fal-wan-animate-replace.ts — Wan 2.2 Animate Replace on fal.ai (same-model-doors-tools, owner 2026-11-27:
   "one fails, ask for another through a different vendor"). The SAME model as wan-replicate's
   'wan-2.2-animate-replace' (Wan-AI/Wan2.2-Animate-14B, replacement mode) — the second door of its
   VIDEO_SAME_MODEL_DOORS row. Job: performance-transfer (Replace Character / Recast).

   COPIED: the queue code (submit/poll/cancel through fal-queue.ts) verbatim from fal-live-portrait.ts; the
   replace inputs (clip + character picture, 480/720) from wan-replicate.ts's animate-replace path.

   SOURCE OF TRUTH (fal.ai/models/fal-ai/wan/v2.2-14b/animate/replace/llms.txt, read 2026-11-27):
     endpoint fal-ai/wan/v2.2-14b/animate/replace · inputs video_url (required), image_url (required),
     resolution '480p'|'580p'|'720p' (default 480p), guidance_scale, seed, num_inference_steps, shift,
     video_quality, video_write_mode, use_turbo … · output { video: File, prompt, seed }.
   PRICE (same page): "billed based on the number of frames, at a rate of 16 frames per video second" —
     720p $0.08 · 580p $0.06 · 480p $0.04 per video second. Billed seconds = seconds × fps ÷ 16.
     ponytail: the source clip's fps isn't sent to the server, so the price uses 24 fps (StoryTown's clips);
     a 30/60 fps clip costs 1.25×/2.5× — send the clip's fps on the request if that misleads.
   580p is not a StoryTown size word → offered sizes 480p / 720p only.
   wireVerified: false — the first real run proves it (proofs.ts).
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderManifest, GenerationRequest, VideoGenerationRequest, GenerationResult, MappedError, CostEstimate } from '../types';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';

export const FAL_WAN_REPLACE_ENDPOINT = 'fal-ai/wan/v2.2-14b/animate/replace';
const ENDPOINT = FAL_WAN_REPLACE_ENDPOINT;
/** fal's $ per 16-frame "video second" by size (llms.txt above). */
const RATE: Record<'480p' | '720p', number> = { '480p': 0.04, '720p': 0.08 };
const FPS = 24;

const sizeOf = (req: GenerationRequest): '480p' | '720p' => ((req as VideoGenerationRequest).resolution === '480p' ? '480p' : '720p');
/** $ of one send: seconds × fps ÷ 16 billed video seconds × the size's rate. */
export function falWanReplaceUsd(seconds: number, size: '480p' | '720p', fps = FPS): number {
    return +((seconds * fps / 16) * RATE[size]).toFixed(4);
}

function mapErr(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'Wan 2.2 Animate Replace');
    if (blocked) return blocked;
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired.', retryable: false };
    if (status === 402 || /balance|credits|billing/i.test(body || '')) return { category: 'insufficient_credits', userMessage: 'fal.ai is out of credits — add credits at fal.ai.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit. Wait and retry.', retryable: true };
    return { category: 'unknown', userMessage: `Wan 2.2 Animate Replace error (${status}): ${(body || '').slice(0, 200)}`, retryable: status >= 500 };
}

export const FAL_WAN_ANIMATE_REPLACE_MANIFEST: ProviderManifest = {
    id: 'fal-wan-animate-replace',
    name: 'Wan 2.2 Animate Replace',
    organization: 'fal.ai',
    description: 'Wan 2.2 Animate Replace (via fal.ai) — put a new character into a clip, keeping its performance.',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(25, 70%, 50%)',
    capabilities: ['performance-transfer'],
    priority: 7,
    resolutions: ['480p', '720p'],
    wireVerified: false,
    aggregator: true,
    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai/dashboard/keys',
        validate: validateFalKey,
        injectAuth: (url, headers, key) => ({ url, headers: { ...headers, Authorization: `Key ${key}` } }),
    },
    models: [
        {
            id: ENDPOINT,
            // Same maker name as wan-replicate's door — one grid row (renamed "Wan 2.2 Animate Replace" by grid.ts).
            name: 'Wan2.2-Animate (replace)',
            sourceUrl: 'https://huggingface.co/Wan-AI/Wan2.2-Animate-14B',
            checkedAt: '2026-11-27',
            technicalName: 'fal-ai/wan/v2.2-14b/animate/replace',
            capabilities: ['performance-transfer'],
            costPerUnit: falWanReplaceUsd(1, '720p'), // $/s at 720p, 24 fps
            unit: 'per-second',
            supportedFeatures: ['performance-transfer'],
            supportedAspectRatios: [],
            ownProofOnly: true,
        },
    ],
    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        if (!vid.sourceVideo) throw new Error('Wan 2.2 Animate Replace needs the clip whose character is replaced.');
        if (!vid.firstFrame) throw new Error('Wan 2.2 Animate Replace needs the new character picture.');
        return {
            url: `https://queue.fal.run/${ENDPOINT}`, method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: { video_url: vid.sourceVideo, image_url: vid.firstFrame, resolution: sizeOf(req), _endpoint: ENDPOINT },
        };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const url = (raw as { video?: { url?: string } })?.video?.url;
        if (!url) throw new Error('Wan 2.2 Animate Replace returned no video URL.');
        const secs = (req as VideoGenerationRequest).duration || 5;
        const res = sizeOf(req);
        return { provider: 'fal-wan-animate-replace', capability: req.capability, outputUrl: url, cdnUrl: url, cost: falWanReplaceUsd(secs, res),
            metadata: { model: ENDPOINT, durationSec: secs, resolution: res, responseMode: 'async-queue' } };
    },
    responseType: 'json',
    asyncLifecycle: {
        submit: async (body, key) => {
            const endpoint = takeEndpointMarker(body);
            if (!endpoint) throw new Error('Wan 2.2 Animate Replace: request is missing its endpoint marker.');
            const h = await falQueue(key, endpoint).submit(body);
            return { jobId: `${h.requestId}|${h.registeredEndpoint}`, pollUrl: `${h.requestId}|||${h.registeredEndpoint}|||${h.statusUrl}|||${h.responseUrl}` };
        },
        poll: async (pollUrl, key) => {
            const [requestId, endpoint] = pollUrl.split('|||');
            const q = falQueue(key, endpoint);
            const s = await q.status(requestId).catch(() => null);
            if (!s) return { done: false };
            if (s.status === 'FAILED') throw new ProviderJobFailedError(`Wan 2.2 Animate Replace failed: ${s.errorDetail || 'Unknown'}`);
            return s.status === 'COMPLETED' ? { done: true, result: await q.result(requestId) } : { done: false };
        },
        cancel: async (jobId, key) => {
            const [requestId, endpoint] = jobId.split('|');
            if (requestId && endpoint) await falQueue(key, endpoint).cancel(requestId);
        },
    },
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const secs = (req as VideoGenerationRequest).duration || 5;
        const c = falWanReplaceUsd(secs, sizeOf(req));
        return { min: c, max: c, unit: `${secs}s × ${FPS} fps ÷ 16 × fal.ai's ${sizeOf(req)} rate (Wan 2.2 Animate Replace)` };
    },
    errorMapper: mapErr,
};
