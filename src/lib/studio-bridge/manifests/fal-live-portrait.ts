/* ═══════════════════════════════════════════════════════════════
   fal-live-portrait.ts — LivePortrait (fal) as a performance-transfer cell.

   VIDEO-GRID (owner 2026-11-11: "video and sound go through the grid"): LivePortrait's expression transfer
   (a driving face video → a portrait picture) was reachable only through perf-transfer-router.ts's own fal
   queue call. Now a Bridge door, sent through route() on its grid cell 'fal-live-portrait|fal-ai/live-portrait'.
   (The lip-sync door 'lipsync-router:liveportrait' is a different job and a different file.)

   SOURCE OF TRUTH (fal.ai/models/fal-ai/live-portrait/llms.txt, read 2026-11-11): inputs video_url (required,
   the driving face video) + image_url (required, the portrait to animate); output { video: File }.
   PRICE: the page says "$0 per compute seconds" — fal bills this endpoint by GPU compute time and publishes no
   per-second / per-video money price for it. So the cell carries `priceNote` ("price not published by fal.ai"):
   the card says so, the run needs the click, the ledger never records a guessed $ (the router's old $0.02 was
   invented).
   wireVerified: false — the first real run proves it.
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderManifest, GenerationRequest, VideoGenerationRequest, GenerationResult, MappedError, CardSetting } from '../types';
import { applyCardSettings } from '../card-settings';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';

const ENDPOINT = 'fal-ai/live-portrait';

/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): every field of fal's schema (fal-schemas/fal-ai__live-portrait.json, read
 *  2026-12-09), maker's names / ranges / defaults verbatim. The door owns `video_url` (the driving face clip) and
 *  `image_url` (the portrait). Face-only engine: it sits on Replace Character only. */
const face = (key: string, label: string, min: number, max: number, advanced?: true): CardSetting =>
    ({ kind: 'slider', key, label, sendAs: key, min, max, step: 1, def: 0, ...(advanced ? { advanced } : {}) });
const flag = (key: string, label: string, def: boolean): CardSetting => ({ kind: 'switch', key, label, sendAs: key, def, advanced: true });
const num = (key: string, label: string, def: number, integer?: true): CardSetting =>
    ({ kind: 'number', key, label, sendAs: key, def, ...(integer ? { integer } : {}), advanced: true });
const LIVE_PORTRAIT_SETTINGS: CardSetting[] = [
    { kind: 'slider', key: 'smile', label: 'Smile', sendAs: 'smile', min: -2, max: 2, step: 0.1, def: 0 },
    face('blink', 'Blink', -30, 30), face('wink', 'Wink', 0, 25), face('eyebrow', 'Eyebrow', -30, 30),
    face('pupil_x', 'Eyes left / right', -45, 45), face('pupil_y', 'Eyes up / down', -45, 45),
    face('rotate_yaw', 'Turn (yaw)', -45, 45), face('rotate_pitch', 'Tilt (pitch)', -45, 45), face('rotate_roll', 'Roll', -45, 45),
    face('aaa', "Mouth 'aaa'", -200, 200, true), face('eee', "Mouth 'eee'", -40, 40, true), face('woo', "Mouth 'woo'", -100, 100, true),
    num('scale', 'Face crop scale', 2.3), num('vx_ratio', 'Face crop left / right', 0), num('vy_ratio', 'Face crop up / down', -0.125),
    num('dsize', 'Face crop size (pixels)', 512, true), num('batch_size', 'Batch size', 32, true),
    flag('flag_do_crop', 'Crop to the face', true), flag('flag_do_rot', 'Rotate with the crop', true),
    flag('flag_pasteback', 'Paste the face back', true), flag('flag_stitching', 'Stitching', true),
    flag('flag_relative', 'Relative motion', true), flag('flag_lip_zero', 'Close lips first', true),
    flag('flag_eye_retargeting', 'Eye retargeting', false), flag('flag_lip_retargeting', 'Lip retargeting', false),
    flag('enable_safety_checker', 'Safety check', false),
];

function mapErr(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'LivePortrait');
    if (blocked) return blocked;
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit. Wait and retry.', retryable: true };
    return { category: 'unknown', userMessage: `LivePortrait error (${status}): ${(body || '').slice(0, 200)}`, retryable: status >= 500 };
}

export const FAL_LIVE_PORTRAIT_MANIFEST: ProviderManifest = {
    id: 'fal-live-portrait',
    name: 'LivePortrait',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/live-portrait'],
    description: 'LivePortrait (via fal.ai) — move a portrait picture with the face performance of a driving video.',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(25, 70%, 50%)',
    capabilities: ['performance-transfer'],
    priority: 7,
    resolutions: [],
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
            name: 'LivePortrait',
            sourceUrl: 'https://github.com/KwaiVGI/LivePortrait',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/live-portrait (expression transfer)',
            // CHANGE-CARDS-SETTINGS: face only ("Transfer expression from a video to a portrait", fal) → Replace Character
            // only; never 'reimagine-performance' (Reimagine keeps the whole performance + world).
            capabilities: ['performance-transfer'],
            cardSettings: LIVE_PORTRAIT_SETTINGS,
            costPerUnit: 0,
            unit: 'per-second',
            priceNote: 'price not published by fal.ai (billed by GPU time)',
            supportedFeatures: ['performance-transfer', 'expression-transfer'],
            supportedAspectRatios: [],
        },
    ],
    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        if (!vid.sourceVideo) throw new Error('LivePortrait needs the driving face video.');
        if (!vid.firstFrame) throw new Error('LivePortrait needs the portrait picture to move.');
        const body = applyCardSettings({ video_url: vid.sourceVideo, image_url: vid.firstFrame, _endpoint: ENDPOINT } as Record<string, unknown>,
            'LivePortrait', LIVE_PORTRAIT_SETTINGS, req.providerOptions?.cardSettings);
        return { url: `https://queue.fal.run/${ENDPOINT}`, method: 'POST', headers: { 'Content-Type': 'application/json' }, body };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const url = (raw as { video?: { url?: string } })?.video?.url;
        if (!url) throw new Error('LivePortrait returned no video URL.');
        return { provider: 'fal-live-portrait', capability: req.capability, outputUrl: url, cdnUrl: url, cost: null,
            metadata: { model: ENDPOINT, durationSec: (req as VideoGenerationRequest).duration, responseMode: 'async-queue' } };
    },
    responseType: 'json',
    asyncLifecycle: {
        submit: async (body, key) => {
            const endpoint = takeEndpointMarker(body);
            if (!endpoint) throw new Error('LivePortrait: request is missing its endpoint marker.');
            const h = await falQueue(key, endpoint).submit(body);
            return { jobId: `${h.requestId}|${h.registeredEndpoint}`, pollUrl: `${h.requestId}|||${h.registeredEndpoint}|||${h.statusUrl}|||${h.responseUrl}` };
        },
        poll: async (pollUrl, key) => {
            const [requestId, endpoint] = pollUrl.split('|||');
            const q = falQueue(key, endpoint);
            const s = await q.status(requestId).catch(() => null);
            if (!s) return { done: false };
            if (s.status === 'FAILED') throw new ProviderJobFailedError(`LivePortrait failed: ${s.errorDetail || 'Unknown'}`);
            return s.status === 'COMPLETED' ? { done: true, result: await q.result(requestId) } : { done: false };
        },
        cancel: async (jobId, key) => {
            const [requestId, endpoint] = jobId.split('|');
            if (requestId && endpoint) await falQueue(key, endpoint).cancel(requestId);
        },
    },
    costEstimator: () => ({ min: 0, max: 0, unit: 'price not published by fal.ai (billed by GPU time)' }),
    errorMapper: mapErr,
};
