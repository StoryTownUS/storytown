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
   GUIDE-FRAMES leftover (owner 2026-12-09): 580p is offered too — the card's Size row is fal's own `resolution` enum
   (480p / 580p / 720p, default 480p). fal publishes no pixel size for them (llms.txt + openapi, read 2026-12-09), so the
   maker's words are shown, never invented pixels.
   wireVerified: true — proven by a live paid run 2026-12-10 (proofs.ts).
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderManifest, GenerationRequest, VideoGenerationRequest, GenerationResult, MappedError, CostEstimate, CardSetting } from '../types';
import { applyCardSettings } from '../card-settings';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';

export const FAL_WAN_REPLACE_ENDPOINT = 'fal-ai/wan/v2.2-14b/animate/replace';
const ENDPOINT = FAL_WAN_REPLACE_ENDPOINT;
/** fal's $ per 16-frame "video second" by size (llms.txt above). */
type WanSize = '480p' | '580p' | '720p';
const RATE: Record<WanSize, number> = { '480p': 0.04, '580p': 0.06, '720p': 0.08 };
const FPS = 24;

/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): every field of fal's schema (fal-schemas/fal-ai__wan__v2.2-14b__animate__replace.json,
 *  read 2026-12-09), maker's names / ranges / defaults verbatim. The door owns `video_url`, `image_url` (the card's
 *  Character picture) and `return_frames_zip` (StoryTown keeps the clip only). `resolution` = the card's Size row (fal's
 *  own words — no pixel size published). */
const WAN_SETTINGS: CardSetting[] = [
    { kind: 'choice', key: 'resolution', label: 'Size', sendAs: 'resolution', def: '480p', size: true,
        choices: [{ value: '480p', label: '480p' }, { value: '580p', label: '580p' }, { value: '720p', label: '720p' }] },
    { kind: 'switch', key: 'use_turbo', label: 'Turbo', sendAs: 'use_turbo', def: false },
    { kind: 'slider', key: 'guidance_scale', label: 'Guidance', sendAs: 'guidance_scale', min: 1, max: 10, step: 0.1, def: 1, advanced: true },
    { kind: 'slider', key: 'shift', label: 'Shift', sendAs: 'shift', min: 1, max: 10, step: 0.1, def: 5, advanced: true },
    { kind: 'slider', key: 'num_inference_steps', label: 'Steps', sendAs: 'num_inference_steps', min: 2, max: 40, step: 1, def: 20, advanced: true },
    { kind: 'number', key: 'seed', label: 'Seed', sendAs: 'seed', integer: true, advanced: true },
    { kind: 'choice', key: 'video_quality', label: 'File quality', sendAs: 'video_quality', def: 'high', advanced: true,
        choices: ['low', 'medium', 'high', 'maximum'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })) },
    { kind: 'choice', key: 'video_write_mode', label: 'File write', sendAs: 'video_write_mode', def: 'balanced', advanced: true,
        choices: [{ value: 'fast', label: 'Fast' }, { value: 'balanced', label: 'Balanced' }, { value: 'small', label: 'Small' }] },
    { kind: 'switch', key: 'enable_safety_checker', label: 'Safety check (inputs)', sendAs: 'enable_safety_checker', def: false, advanced: true },
    { kind: 'switch', key: 'enable_output_safety_checker', label: 'Safety check (result)', sendAs: 'enable_output_safety_checker', def: false, advanced: true },
];

/** The size sent: the card's Size row; a Change it card run with it untouched sends nothing (fal's default 480p);
 *  an older caller (no card settings) keeps its 480p / 720p rule. */
const sizeOf = (req: GenerationRequest): WanSize => {
    const card = req.providerOptions?.cardSettings as Record<string, unknown> | undefined;
    const picked = card?.resolution;
    if (picked === '480p' || picked === '580p' || picked === '720p') return picked;
    if (card) return '480p';
    return (req as VideoGenerationRequest).resolution === '480p' ? '480p' : '720p';
};
/** $ of one send: seconds × fps ÷ 16 billed video seconds × the size's rate. */
export function falWanReplaceUsd(seconds: number, size: WanSize, fps = FPS): number {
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
    falEndpoints: ['fal-ai/wan/v2.2-14b/animate/replace'],
    description: 'Wan 2.2 Animate Replace (via fal.ai) — put a new character into a clip, keeping its performance.',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(25, 70%, 50%)',
    capabilities: ['performance-transfer'],
    priority: 7,
    resolutions: ['480p', '720p'], // the shared Resolution union has no 580p — the card's Size row (WAN_SETTINGS) offers it
    wireVerified: true, // PROVEN 2026-12-10: Replace Character, 832×480 (proofs.ts)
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
            capabilities: ['performance-transfer', 'reimagine-performance'],
            cardSettings: WAN_SETTINGS,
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
        const body = applyCardSettings({ video_url: vid.sourceVideo, image_url: vid.firstFrame, resolution: sizeOf(req), _endpoint: ENDPOINT } as Record<string, unknown>,
            'Wan 2.2 Animate Replace', WAN_SETTINGS, req.providerOptions?.cardSettings);
        return { url: `https://queue.fal.run/${ENDPOINT}`, method: 'POST', headers: { 'Content-Type': 'application/json' }, body };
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
