/* ═══════════════════════════════════════════════════════════════
   fal-marey.ts — Moonvalley's Marey Realism V1.5 on fal.ai (owner GO 2026-11-29, Job B). A video model trained
   only on fully licensed footage. Every endpoint fal sells for it, every option each one takes:

     fal-marey           text-to-video   moonvalley/marey/t2v
                         image-to-video  moonvalley/marey/i2v              (image_url = the first frame)
     fal-marey-transfer  performance-transfer (Recast / Replace Character):
                         moonvalley/marey/motion-transfer  (video_url control clip + optional picture)
                         moonvalley/marey/pose-transfer    (video_url control clip + optional picture)
   fal lists no other moonvalley/marey endpoint (checked 2026-11-29: the t2v page links only these; camera-control,
   keyframe, t2v-pro … llms.txt → 404).

   COPIED: the queue code (submit/poll/cancel through fal-queue.ts) and the error mapper verbatim from
   fal-wan-animate-replace.ts; the t2v/i2v endpoint pick + loud size/shape errors from fal-kling-v4.ts. Field names,
   enums and fal's default negative prompt are copied verbatim from fal's queue openapi (below).

   SOURCE OF TRUTH (read 2026-11-29):
     https://fal.ai/models/moonvalley/marey/{t2v,i2v,motion-transfer,pose-transfer}/llms.txt
     https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=moonvalley/marey/<endpoint>
     t2v  { prompt*, duration '5s'|'10s', dimensions '1920x1080'|'1152x1152'|'1536x1152'|'1152x1536',
            guidance_scale 0–20 (no default published), seed (-1 = random), negative_prompt (default below) }
     i2v  same + image_url* (first frame) and dimensions also '1080x1920'
     motion-transfer / pose-transfer { prompt*, video_url*, seed, negative_prompt, reference_image_url,
            first_frame_image_url } — no size / length: the clip follows its control video.
     output { video: File } → video.url
   PRICE (each llms.txt): t2v / i2v "$1.50 for a 5s video or $3.00 for a 10s video"; motion / pose transfer
     "$2.00 per video".
   SIZES: the size string IS the real pixel size (fal's own words: "width x height") — the shot's shape picks one,
     and exactly that string is sent. 9:16 (1080×1920) exists on image-to-video only: a words-only 9:16 shot is
     refused out loud, never a quiet 16:9.
   wireVerified: false — Axon's first real run proves it (proofs.ts).
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderManifest, GenerationRequest, VideoGenerationRequest, GenerationResult, MappedError, CostEstimate, VideoControlsDescriptor } from '../types';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';
import { videoCostUsd } from '../video-pricing';

export const MAREY_NAME = 'Marey Realism V1.5';
export const MAREY_MODEL_ID = 'marey-realism-v1.5';
export const MAREY_T2V = 'moonvalley/marey/t2v';
export const MAREY_I2V = 'moonvalley/marey/i2v';
export const MAREY_MOTION = 'moonvalley/marey/motion-transfer';
export const MAREY_POSE = 'moonvalley/marey/pose-transfer';
const DOCS = (e: string) => `https://fal.ai/models/${e}/llms.txt`;

/** fal's default negative_prompt, verbatim from the openapi (all four endpoints) — our default too. */
export const MAREY_DEFAULT_NEGATIVE = '<synthetic> <scene cut> low-poly, flat shader, bad rigging, stiff animation, uncanny eyes, low-quality textures, looping glitch, cheap effect, overbloom, bloom spam, default lighting, game asset, stiff face, ugly specular, AI artifacts';

/** Shot shape → fal's `dimensions` string (the enum, verbatim). 9:16 = i2v only. */
export const MAREY_DIMENSIONS: Readonly<Record<string, string>> = {
    '16:9': '1920x1080', '9:16': '1080x1920', '1:1': '1152x1152', '4:3': '1536x1152', '3:4': '1152x1536',
};
const T2V_ASPECTS = ['16:9', '1:1', '4:3', '3:4'];
const I2V_ASPECTS = ['16:9', '9:16', '1:1', '4:3', '3:4'];
/** "$2.00 per video" (motion-transfer / pose-transfer llms.txt). */
export const MAREY_TRANSFER_USD = 2.0;

const px = (d: string) => d.replace('x', '×');
const sizesSaid = (aspects: string[]) => aspects.map(a => `${px(MAREY_DIMENSIONS[a])} (${a})`).join(', ');

function mapErr(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, MAREY_NAME);
    if (blocked) return blocked;
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired.', retryable: false };
    if (status === 402 || /balance|credits|billing/i.test(body || '')) return { category: 'insufficient_credits', userMessage: 'fal.ai is out of credits — add credits at fal.ai.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit. Wait and retry.', retryable: true };
    return { category: 'unknown', userMessage: `${MAREY_NAME} error (${status}): ${(body || '').slice(0, 200)}`, retryable: status >= 500 };
}

const po = (req: GenerationRequest) => ((req as unknown as { providerOptions?: Record<string, unknown> }).providerOptions ?? {});

/** The options every Marey endpoint takes: seed (only when the shot pins one; fal's -1 = random otherwise) and the
 *  negative prompt (the shot's "Avoid", else fal's default text). */
function sharedOptions(req: GenerationRequest): Record<string, unknown> {
    const o = po(req);
    const neg = typeof o.negativePrompt === 'string' && o.negativePrompt.trim() ? o.negativePrompt.trim() : MAREY_DEFAULT_NEGATIVE;
    const body: Record<string, unknown> = { negative_prompt: neg };
    if (typeof o.seed === 'number' && Number.isInteger(o.seed)) body.seed = o.seed;
    return body;
}

function needPrompt(req: GenerationRequest): string {
    const p = (req.prompt || '').trim();
    if (!p) throw new Error(`${MAREY_NAME} needs words describing the video. Nothing was sent.`);
    return p;
}

/** '5s' | '10s' — the only lengths Marey makes. Any other length is refused out loud (never a quiet change). */
export function mareyDuration(req: GenerationRequest): '5s' | '10s' {
    const raw = (req as VideoGenerationRequest).duration ?? 5;
    const s = Math.round(raw);
    if (s === 5 || s === 10) return `${s}s` as '5s' | '10s';
    throw new Error(`${MAREY_NAME} makes 5 s or 10 s clips only — ${raw} s is not one of them. Nothing was sent.`);
}

/** The exact `dimensions` string for this shot's shape, or a plain refusal naming the real sizes. */
export function mareyDimensions(req: GenerationRequest): string {
    const v = req as VideoGenerationRequest;
    if (v.resolution && v.resolution !== '1080p') {
        throw new Error(`${MAREY_NAME} has one size per shape (${sizesSaid(I2V_ASPECTS)}) — the size you picked is not one of them. Nothing was sent.`);
    }
    const fromPicture = req.capability === 'image-to-video';
    const aspects = fromPicture ? I2V_ASPECTS : T2V_ASPECTS;
    const ar = v.aspectRatio || '16:9';
    if (!aspects.includes(ar)) {
        const why = ar === '9:16' ? ' (1080×1920 only from a first frame)' : '';
        throw new Error(`${MAREY_NAME} makes ${sizesSaid(aspects)}${fromPicture ? '' : ' from words'} — not a ${ar} shot${why}. Nothing was sent.`);
    }
    return MAREY_DIMENSIONS[ar];
}

// ─── fal queue lifecycle (copied from fal-wan-animate-replace.ts) ───
const lifecycle = (name: string): ProviderManifest['asyncLifecycle'] => ({
    submit: async (body, key) => {
        const endpoint = takeEndpointMarker(body);
        if (!endpoint) throw new Error(`${name}: request is missing its endpoint marker.`);
        const h = await falQueue(key, endpoint).submit(body);
        return { jobId: `${h.requestId}|${h.registeredEndpoint}`, pollUrl: `${h.requestId}|||${h.registeredEndpoint}|||${h.statusUrl}|||${h.responseUrl}` };
    },
    poll: async (pollUrl, key) => {
        const [requestId, endpoint] = pollUrl.split('|||');
        const q = falQueue(key, endpoint);
        const s = await q.status(requestId).catch(() => null);
        if (!s) return { done: false };
        if (s.status === 'FAILED') throw new ProviderJobFailedError(`${name} failed: ${s.errorDetail || 'Unknown'}`);
        return s.status === 'COMPLETED' ? { done: true, result: await q.result(requestId) } : { done: false };
    },
    cancel: async (jobId, key) => {
        const [requestId, endpoint] = jobId.split('|');
        if (requestId && endpoint) await falQueue(key, endpoint).cancel(requestId);
    },
});

const AUTH: ProviderManifest['auth'] = {
    type: 'apiKey',
    envVar: 'FAL_KEY',
    clientField: 'falKey',
    signupUrl: 'https://fal.ai/dashboard/keys',
    validate: validateFalKey,
    injectAuth: (url, headers, key) => ({ url, headers: { ...headers, Authorization: `Key ${key}` } }),
};

const videoUrlOf = (raw: unknown): string => {
    const url = (raw as { video?: { url?: string } })?.video?.url;
    if (!url) throw new Error(`${MAREY_NAME} returned no video URL.`);
    return url;
};

// ─── Text / image to video ───

const mareyControls: VideoControlsDescriptor = {
    durationsSec: [5, 10],
    resolutions: ['1080p'],          // internal word only — the real pixels are in pixel-table.ts
    aspectRatios: I2V_ASPECTS,       // 9:16 only from a first frame (refused out loud from words)
    supportsLastFrame: false,
    supportsCameraMotion: false,
    audioMode: 'none',
    tiers: undefined,
    constraints: [],
    notes: `${MAREY_NAME} (Moonvalley, via fal.ai): 5 s or 10 s, silent; ${sizesSaid(I2V_ASPECTS)} — 1080×1920 from a first frame only. Negative prompt, seed and guidance scale (0–20).`,
};

export const FAL_MAREY_MANIFEST: ProviderManifest = {
    id: 'fal-marey',
    name: MAREY_NAME,
    organization: 'fal.ai',
    description: `${MAREY_NAME} by Moonvalley (via fal.ai) — a video model trained only on fully licensed footage. Words or a first frame to video.`,
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(230, 45%, 55%)',
    capabilities: ['text-to-video', 'image-to-video'],
    priority: 7,
    resolutions: ['1080p'],
    wireVerified: false,
    aggregator: true,
    videoControls: mareyControls,
    auth: AUTH,
    models: [
        {
            id: MAREY_MODEL_ID,
            name: MAREY_NAME,
            sourceUrl: DOCS(MAREY_T2V),
            checkedAt: '2026-11-29',
            technicalName: `Moonvalley ${MAREY_NAME} (via fal.ai: ${MAREY_T2V}, ${MAREY_I2V})`,
            i2vShapeFromImage: false,   // i2v takes `dimensions` — the picked size is sent with the first frame
            costPerUnit: videoCostUsd(MAREY_MODEL_ID, 1, '1080p'),
            unit: 'per-second',
            supportedFeatures: ['text-to-video', 'image-to-video', 'negative-prompt', 'seed', 'guidance-scale'],
            supportedAspectRatios: I2V_ASPECTS,
            ownProofOnly: true,
        },
    ],
    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const fromPicture = req.capability === 'image-to-video';
        if (req.capability !== 'text-to-video' && !fromPicture) throw new Error(`${MAREY_NAME} makes a clip from words or from a first frame only. Nothing was sent.`);
        if (fromPicture && !vid.firstFrame) throw new Error(`${MAREY_NAME} image-to-video needs a first frame picture. Nothing was sent.`);
        if (vid.lastFrame) throw new Error(`${MAREY_NAME} does not take a last frame. Remove it or pick a model that takes start + end frames. Nothing was sent.`);
        const endpoint = fromPicture ? MAREY_I2V : MAREY_T2V;
        const body: Record<string, unknown> = {
            prompt: needPrompt(req),
            duration: mareyDuration(req),
            dimensions: mareyDimensions(req),
            ...sharedOptions(req),
        };
        if (fromPicture) body.image_url = vid.firstFrame;
        const g = po(req).guidanceScale;
        if (typeof g === 'number' && Number.isFinite(g)) body.guidance_scale = Math.max(0, Math.min(20, g));
        body._endpoint = endpoint;
        return { url: `https://queue.fal.run/${endpoint}`, method: 'POST', headers: { 'Content-Type': 'application/json' }, body };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const url = videoUrlOf(raw);
        const secs = Number.parseInt(mareyDuration(req), 10);
        return { provider: 'fal-marey', capability: req.capability, outputUrl: url, cdnUrl: url, cost: videoCostUsd(MAREY_MODEL_ID, secs, '1080p'),
            metadata: { model: MAREY_MODEL_ID, durationSec: secs, resolution: '1080p', dimensions: mareyDimensions(req), responseMode: 'async-queue' } };
    },
    responseType: 'json',
    asyncLifecycle: lifecycle(MAREY_NAME),
    // Priced per second ($1.50 / 5 s) at any asked length: the grid prices an 8 s example; the run itself only sends 5 / 10 s.
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const secs = (req as VideoGenerationRequest).duration ?? 5;
        const c = videoCostUsd(MAREY_MODEL_ID, secs, '1080p');
        return { min: c, max: c, unit: `${secs}s at fal.ai's ${MAREY_NAME} rate ($1.50 per 5 s)` };
    },
    errorMapper: mapErr,
};

// ─── Motion Transfer / Pose Transfer (performance-transfer: the clip as video_url, the picture optional) ───

export const MAREY_MOTION_NAME = `${MAREY_NAME} Motion Transfer`;
export const MAREY_POSE_NAME = `${MAREY_NAME} Pose Transfer`;

export const FAL_MAREY_TRANSFER_MANIFEST: ProviderManifest = {
    id: 'fal-marey-transfer',
    name: `${MAREY_NAME} Motion / Pose Transfer`,
    organization: 'fal.ai',
    description: `${MAREY_NAME} by Moonvalley (via fal.ai) — take the motion or the body poses of a clip into a new video (licensed-footage model).`,
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(230, 45%, 55%)',
    capabilities: ['performance-transfer'],
    priority: 7,
    resolutions: [],
    wireVerified: false,
    aggregator: true,
    auth: AUTH,
    models: [
        {
            id: MAREY_MOTION,
            name: MAREY_MOTION_NAME,
            sourceUrl: DOCS(MAREY_MOTION),
            checkedAt: '2026-11-29',
            technicalName: MAREY_MOTION,
            capabilities: ['performance-transfer'],
            costPerUnit: MAREY_TRANSFER_USD,
            unit: 'per-generation',
            supportedFeatures: ['performance-transfer', 'negative-prompt', 'seed', 'reference-image'],
            supportedAspectRatios: [],
            ownProofOnly: true,
            pricedPerRun: true,
        },
        {
            id: MAREY_POSE,
            name: MAREY_POSE_NAME,
            sourceUrl: DOCS(MAREY_POSE),
            checkedAt: '2026-11-29',
            technicalName: MAREY_POSE,
            capabilities: ['performance-transfer'],
            costPerUnit: MAREY_TRANSFER_USD,
            unit: 'per-generation',
            supportedFeatures: ['performance-transfer', 'negative-prompt', 'seed', 'reference-image'],
            supportedAspectRatios: [],
            ownProofOnly: true,
            pricedPerRun: true,
        },
    ],
    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const o = po(req);
        const endpoint = o.model === MAREY_POSE ? MAREY_POSE : o.model === MAREY_MOTION ? MAREY_MOTION : null;
        if (!endpoint) throw new Error(`${MAREY_NAME}: pick Motion Transfer or Pose Transfer. Nothing was sent.`);
        if (!vid.sourceVideo) throw new Error(`${MAREY_NAME} ${endpoint === MAREY_POSE ? 'Pose' : 'Motion'} Transfer needs the clip whose ${endpoint === MAREY_POSE ? 'poses' : 'motion'} it follows. Nothing was sent.`);
        const body: Record<string, unknown> = { prompt: needPrompt(req), video_url: vid.sourceVideo, ...sharedOptions(req) };
        // The picture (the card's character picture) = reference_image_url ("for pose control or as a starting frame").
        if (vid.firstFrame) body.reference_image_url = vid.firstFrame;
        // fal's motion-transfer schema defaults first_frame_image_url to an example picture on fal's S3 — sent as null
        // so a run never starts on someone else's picture.
        body.first_frame_image_url = typeof o.firstFrameImageUrl === 'string' && o.firstFrameImageUrl ? o.firstFrameImageUrl : null;
        body._endpoint = endpoint;
        return { url: `https://queue.fal.run/${endpoint}`, method: 'POST', headers: { 'Content-Type': 'application/json' }, body };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const url = videoUrlOf(raw);
        const model = po(req).model === MAREY_POSE ? MAREY_POSE : MAREY_MOTION;
        return { provider: 'fal-marey-transfer', capability: req.capability, outputUrl: url, cdnUrl: url, cost: MAREY_TRANSFER_USD,
            metadata: { model, durationSec: (req as VideoGenerationRequest).duration, responseMode: 'async-queue' } };
    },
    responseType: 'json',
    asyncLifecycle: lifecycle(MAREY_NAME),
    costEstimator: (): CostEstimate => ({ min: MAREY_TRANSFER_USD, max: MAREY_TRANSFER_USD, unit: `per video (fal.ai's ${MAREY_NAME} transfer price)` }),
    errorMapper: mapErr,
};
