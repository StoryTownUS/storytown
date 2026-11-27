/* ═══════════════════════════════════════════════════════════════
   luma-ray-video.ts — Luma Ray 3.2 VIDEO GENERATION (text-to-video +
   image-to-video) on the user's own Luma key, via the Luma Agents API.

   (luma-ray.ts is a separate manifest: the performance-transfer / video_edit
   stub. This one is generation only — type: "video".)

   Source: Luma Agents API docs (retrieved 2026-11-06)
     https://docs.agents.lumalabs.ai/              (quickstart, base URL, auth)
     https://docs.agents.lumalabs.ai/guides/model  (ray-3.2 capability matrix)
     https://docs.agents.lumalabs.ai/guides/videos/generation
     https://docs.agents.lumalabs.ai/guides/pricing
   Wire:
     POST https://agents.lumalabs.ai/v1/generations   Authorization: Bearer <key>
       { model: "ray-3.2", type: "video", prompt, aspect_ratio,
         video: { resolution, duration: "5s"|"10s", start_frame?, end_frame? } }
       start_frame / end_frame are ImageRef: { url } or { data, media_type }.
     GET  https://agents.lumalabs.ai/v1/generations/{id}  → state queued|…|completed|failed,
       output[].url (presigned MP4, expires in 1 h), failure_reason / failure_code.
   Specs: durations 5s, 10s · resolutions 540p, 720p (default), 1080p (+360p draft)
          · aspect ratios 9:16, 3:4, 1:1, 4:3, 16:9, 21:9.
   Abilities documented: text-to-video, image-to-video (start_frame), start+end
   frame (end_frame). Multi-keyframe / extend / HDR / loop exist but are NOT wired.

   Pricing (Luma pricing page, credits, standard dynamic range, type "video"):
       360p 20/60 · 540p 50/150 · 720p 100/300 · 1080p 400/1200   (credits per 5s / 10s)
   ⚠ UNVERIFIED dollar conversion: Luma bills in CREDITS. $0.003 per credit is
   derived from the app's existing ray-3.2 dollar table (lumalabs.ai/api:
   $0.30 per 5s 720p = 100 credits, $1.20 per 5s 1080p = 400 credits) — the
   docs' "default list rate" was not readable this pass. Confirm before relying.
   ⚠ KEY: assumes the owner's existing Luma key (lumaKey / LUMA_API_KEY) is a Luma
   Agents API key (docs: "luma-api-..."). Not live-run yet.

   wireVerified: FALSE — live-test-with-user-key gate flips it later.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
    Resolution,
    VideoControlsDescriptor,
} from '../types';
import { sizeText } from '../pixel-table';
import { ProviderJobFailedError } from '../provider-job-failed';

const LUMA_AGENTS_BASE = 'https://agents.lumalabs.ai/v1';
const MODEL = 'ray-3.2';
const NAME = 'Luma Ray 3.2';

type LumaRes = '360p' | '540p' | '720p' | '1080p';
const ASPECTS = ['9:16', '3:4', '1:1', '4:3', '16:9', '21:9'];

/** Credits per clip, standard dynamic range, type "video" (Luma pricing page). */
export const LUMA_RAY_VIDEO_CREDITS: Record<LumaRes, { 5: number; 10: number }> = {
    '360p': { 5: 20, 10: 60 },
    '540p': { 5: 50, 10: 150 },
    '720p': { 5: 100, 10: 300 },
    '1080p': { 5: 400, 10: 1200 },
};
/** ⚠ UNVERIFIED — see header. */
export const LUMA_USD_PER_CREDIT = 0.003;

function po(req: GenerationRequest): Record<string, unknown> | undefined {
    return (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
}

/** Ray 3.2 renders 5 s or 10 s only: ≤7 s → 5 s, longer → 10 s. */
function lumaDuration(req: GenerationRequest): 5 | 10 {
    const v = req as VideoGenerationRequest;
    const raw = v.duration ?? (po(req)?.durationSec as number | undefined) ?? 5;
    return raw > 7 ? 10 : 5;
}

/** Resolution pick → wire, or a LOUD error (no silent change). */
function lumaResolution(req: GenerationRequest): LumaRes {
    const r = ((req as VideoGenerationRequest).resolution as string | undefined) ?? (po(req)?.lumaResolution as string | undefined);
    if (!r) return '720p';
    if (r === '360p' || r === '540p' || r === '720p' || r === '1080p') return r;
    throw new Error(`${NAME} can't make the size you picked (no silent change). At 16:9 it makes ${sizeText('luma-ray-video', 'ray-3.2', '720p', '16:9')}, or its larger size (${sizeText('luma-ray-video', 'ray-3.2', '1080p', '16:9')}).`);
}

export function lumaRayVideoCostUsd(res: LumaRes, secs: 5 | 10): number {
    return +(LUMA_RAY_VIDEO_CREDITS[res][secs] * LUMA_USD_PER_CREDIT).toFixed(4);
}

/** ImageRef: a data: URI goes inline ({ data, media_type }); anything else is a URL. */
function imageRef(frame: string): Record<string, string> {
    const m = /^data:([^;]+);base64,([\s\S]*)$/.exec(frame);
    return m ? { data: m[2], media_type: m[1] } : { url: frame };
}

function authHeaders(key: string): Record<string, string> {
    return { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json', 'Accept': 'application/json' };
}

const validate = async (key: string): Promise<ValidationResult> => {
    if (!key || key.length < 10) return { ok: false, reason: 'Key too short' };
    try {
        // Read-only, no spend: credit balance.
        const res = await fetch(`${LUMA_AGENTS_BASE}/credits`, { headers: authHeaders(key) });
        if (res.status === 401 || res.status === 403) return { ok: false, reason: 'Invalid Luma API key' };
        return { ok: true };
    } catch {
        return { ok: true, reason: 'Could not reach Luma API — saved optimistically' };
    }
};

const errorMapper = (status: number, body?: string): MappedError => {
    const bl = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'Invalid Luma API key — check Settings → Keys.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'Luma rate limit — try again in a moment.', retryable: true };
    if (status === 402 || bl.includes('credit') || bl.includes('budget')) {
        return { category: 'insufficient_credits', userMessage: 'Not enough Luma credits.', retryable: false };
    }
    return { category: 'unknown', userMessage: `${NAME} error (${status}): ${(body || '').slice(0, 200)}`, retryable: status >= 500 };
};

const controls: VideoControlsDescriptor = {
    durationsSec: [5, 10],
    resolutions: ['720p', '1080p'] as Resolution[],
    aspectRatios: ASPECTS,
    supportsLastFrame: true,
    supportsCameraMotion: false,
    audioMode: 'none',
    tiers: undefined,
    constraints: [],
    notes: 'Luma Ray 3.2 (Luma key): 5s or 10s, 720p/1080p (540p/360p drafts via providerOptions), start and/or end frame.',
};

export const lumaRayVideoManifest: ProviderManifest = {
    id: 'luma-ray-video',
    name: 'Luma Ray 3.2',
    organization: 'Luma',
    description: 'Luma Ray 3.2 text-to-video and image-to-video (start/end frames) on your own Luma key.',
    billingUrl: 'https://platform.lumalabs.ai/',
    brandColor: 'hsl(275, 60%, 55%)',
    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
    priority: 2,
    resolutions: ['720p', '1080p'] as Resolution[],
    wireVerified: true, // PROVEN 2026-11-06 (Axon S5b): Luma key only — Ray 3.2, real 5s 720p video, 47s (dollar rate per credit still UNVERIFIED)
    videoControls: controls,
    auth: {
        type: 'apiKey',
        envVar: 'LUMA_API_KEY',
        clientField: 'lumaKey',
        signupUrl: 'https://platform.lumalabs.ai/',
        validate,
        injectAuth: (url, headers, key) => ({ url, headers: { ...headers, Authorization: `Bearer ${key}` } }),
    },
    models: [
        {
            id: MODEL,
            name: 'Ray3.2',
            sourceUrl: 'https://lumalabs.ai/ray3-2',
            checkedAt: '2026-11-24',
            technicalName: 'ray-3.2 (Luma Agents API, type "video")',
            costPerUnit: lumaRayVideoCostUsd('720p', 5),
            unit: 'per-generation',
            supportedFeatures: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
            supportedAspectRatios: ASPECTS,
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const v = req as VideoGenerationRequest;
        const ar = v.aspectRatio || (po(req)?.aspectRatio as string | undefined) || '16:9';
        if (!ASPECTS.includes(ar)) throw new Error(`${NAME} supports ${ASPECTS.join(', ')} — "${ar}" is not available.`);
        const video: Record<string, unknown> = { resolution: lumaResolution(req), duration: `${lumaDuration(req)}s` };
        if (req.capability !== 'text-to-video') {
            if (!v.firstFrame && !v.lastFrame) throw new Error(`${NAME} image-to-video needs a start (or end) frame image.`);
            if (v.firstFrame) video.start_frame = imageRef(v.firstFrame);
            if (v.lastFrame) video.end_frame = imageRef(v.lastFrame);
        }
        return {
            url: `${LUMA_AGENTS_BASE}/generations`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: { model: MODEL, type: 'video', prompt: req.prompt || '', aspect_ratio: ar, video },
        };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const g = raw as { id?: string; output?: Array<{ url?: string; type?: string }> };
        const out = (g.output ?? []).find(o => typeof o?.url === 'string' && (!o.type || /video/i.test(o.type)));
        if (!out?.url) throw new Error(`${NAME} completed but returned no video URL.`);
        const res = lumaResolution(req);
        const secs = lumaDuration(req);
        return {
            provider: 'luma-ray-video',
            capability: req.capability,
            outputUrl: out.url,   // presigned, expires in 1 h — the route re-hosts it
            cdnUrl: out.url,
            cost: lumaRayVideoCostUsd(res, secs),
            metadata: { model: MODEL, durationSec: secs, resolution: res, generationId: g.id, responseMode: 'async-poll' },
        };
    },
    responseType: 'json',

    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const res = await fetch(`${LUMA_AGENTS_BASE}/generations`, {
                method: 'POST', headers: authHeaders(key), body: JSON.stringify(reqBody),
            });
            const text = await res.text();
            if (!res.ok) {
                const mapped = errorMapper(res.status, text);
                throw new Error(mapped.userMessage);
            }
            const id = (JSON.parse(text) as { id?: string }).id;
            if (!id) throw new Error(`${NAME} submit returned no generation id: ${text.slice(0, 200)}`);
            return { jobId: id, pollUrl: `${LUMA_AGENTS_BASE}/generations/${id}` };
        },
        poll: async (pollUrl: string, key: string) => {
            const res = await fetch(pollUrl, { headers: authHeaders(key) });
            if (!res.ok) {
                if (res.status >= 500 || res.status === 429) return { done: false };
                throw new Error(errorMapper(res.status, await res.text()).userMessage);
            }
            const g = await res.json() as { state?: string; failure_reason?: string; failure_code?: string };
            if (g.state === 'failed') throw new ProviderJobFailedError(`${NAME} generation failed: ${g.failure_reason || g.failure_code || 'Unknown'}`);
            if (g.state === 'completed') return { done: true, result: g };
            return { done: false };
        },
    },

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const res = lumaResolution(req);
        const secs = lumaDuration(req);
        const cost = lumaRayVideoCostUsd(res, secs);
        return { min: cost, max: cost, unit: `${secs}s ${res} = ${LUMA_RAY_VIDEO_CREDITS[res][secs]} Luma credits (~$${LUMA_USD_PER_CREDIT}/credit, unverified rate)` };
    },
    errorMapper,
};

export default lumaRayVideoManifest;
