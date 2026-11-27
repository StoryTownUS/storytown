/* ═══════════════════════════════════════════════════════════════
   fal-luma-modify.ts — Video to Video (Restyle / Reimagine) on fal.ai.
   2026-11-07 — door fault fix (t_9c98794d): the old endpoints this file
   called (fal-ai/luma-dream-machine/ray-2/modify, ray-2-flash/modify) are
   PAST fal's own retirement date (retires_at 2026-11-05, already passed).
   fal's own replacement, named on the retiring endpoint's catalogue entry,
   is `luma/agent/ray/v3.2/video-to-video` — official maker name "Luma Ray 3.2"
   (Luma AI). This file now calls ONLY that endpoint. The id/door stays
   `fal-luma-modify` so the Video-to-video tool's existing wiring (menu,
   priority, video-to-video capability) needs no caller-side change, but
   the MODEL id is new (`ray-3.2-video-to-video`) → wireVerified:false until
   Axon proves it live (house rule: any new id starts unverified).

   Provider:  fal.ai · Luma Ray 3.2 Video to Video
   Key:       FAL_KEY (the user's key bag — BYOK)
   Capability: video-to-video

   Endpoint (queue.fal.run), schema read from fal's own llms.txt (2026-11-07):
     https://fal.ai/models/luma/agent/ray/v3.2/video-to-video/llms.txt
     - luma/agent/ray/v3.2/video-to-video
   Input:  { prompt (required), video_url (required), start_image_url?,
             resolution: '540p'|'720p'|'1080p' (default 540p),
             duration: '5s'|'10s' (default 5s),
             edit_strength?: adhere_1..3 | flex_1..3 | reimagine_1..3
               (mutually exclusive with auto_controls),
             auto_controls?: boolean (default false),
             hdr?: boolean (default false, needs 720p/1080p + HDR account access),
             exr_export?: boolean (default false, needs hdr:true) }
   Output: { video: { url } } (same fal video-file shape as the retired endpoints).

   Pricing (fal's own llms.txt, verified 2026-11-07 — no "tentative" language):
     5s:  540p $0.72 · 720p $1.08 · 1080p $2.16
     10s: 540p $1.44 · 720p $2.16 · 1080p $4.32
     HDR (720p/1080p only) is exactly 2× the base rate; HDR+EXR is exactly 3×.
     540p has no HDR tier — reject loudly rather than silently drop the flag.

   Restyle  = same shot and motion, a new look  → edit_strength adhere_2 (default here)
   Reimagine = keep the movement, change the world/character → edit_strength flex_2
   (providerOptions.mode overrides, same field name as the old endpoint for a
   smaller caller-side diff.) The source video/start-frame arrive as data URIs;
   at submit they are put on our own short-lived signed link (host-frame hostMedia)
   because fal needs a URL.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    Resolution,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { ProviderJobFailedError } from '../provider-job-failed';

const ENDPOINT = 'luma/agent/ray/v3.2/video-to-video';
const MODES = ['adhere_1', 'adhere_2', 'adhere_3', 'flex_1', 'flex_2', 'flex_3', 'reimagine_1', 'reimagine_2', 'reimagine_3'] as const;
type LumaModifyRes = '540p' | '720p' | '1080p';
type LumaModifyDur = '5s' | '10s';

// Base (non-HDR) per-clip price, fal's own llms.txt (verified 2026-11-07).
const BASE_PRICE: Record<LumaModifyRes, Record<LumaModifyDur, number>> = {
    '540p': { '5s': 0.72, '10s': 1.44 },
    '720p': { '5s': 1.08, '10s': 2.16 },
    '1080p': { '5s': 2.16, '10s': 4.32 },
};

function priceFor(resolution: LumaModifyRes, duration: LumaModifyDur, hdr: boolean, exrExport: boolean): number {
    const base = BASE_PRICE[resolution][duration];
    if (exrExport) return +(base * 3).toFixed(2);
    if (hdr) return +(base * 2).toFixed(2);
    return base;
}

function mapError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'Your fal.ai key was rejected. Re-enter it in Settings → API keys.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('balance') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Your fal.ai balance is empty. Top up at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large')) return { category: 'payload_too_large', userMessage: 'This clip is too big to send. Try a shorter clip.', retryable: false };
    return { category: 'unknown', userMessage: `Ray3.2 (Video to Video) error (${status}): ${(body || 'Unknown error').slice(0, 220)}`, retryable: status >= 500 };
}

function resolutionOf(req: GenerationRequest): LumaModifyRes {
    const r = (req as VideoGenerationRequest).resolution as string | undefined;
    if (r === '540p' || r === '720p' || r === '1080p') return r;
    return '540p'; // fal's own default
}

function durationOf(req: GenerationRequest): LumaModifyDur {
    const secs = (req as VideoGenerationRequest).duration ?? 5;
    return secs > 7 ? '10s' : '5s';
}

export const falLumaModifyManifest: ProviderManifest = {
    id: 'fal-luma-modify',
    name: 'Ray 3.2 (Video to Video) · fal.ai',
    organization: 'fal.ai',
    description: 'Video to Video — restyle or reimagine a clip, keeping its motion (Luma Ray 3.2 via fal.ai; replaces the retired Ray 2 Modify endpoints).',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(265, 60%, 60%)',

    capabilities: ['video-to-video'],
    priority: 2,
    resolutions: ['720p', '1080p'] as Resolution[], // 540p also exists wire-side (fal's own default) but isn't in the shared Resolution union
    wireVerified: false, // NEW id/endpoint (t_9c98794d door-fault fix) — Axon proves it with one real run before this flips true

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
            id: 'ray-3.2-video-to-video',
            name: 'Ray3.2 (Video to Video)',
            sourceUrl: 'https://lumalabs.ai/ray3-2',
            checkedAt: '2026-11-24',
            technicalName: 'luma/agent/ray/v3.2/video-to-video',
            costPerUnit: 1.08, // 720p/5s base rate — the real cost is resolution+duration+HDR dependent (see costEstimator/responseTransformer)
            unit: 'per-generation',
            capabilities: ['video-to-video', 'color-grade'], // TOOLS-C3 (2026-11-07): also the 'grade' job — prompt-driven re-look re-creates the picture, reuses this cell
            supportedFeatures: ['video-to-video', 'restyle', 'reimagine', 'hdr'],
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        if (!vid.sourceVideo) throw new Error('Video to Video needs the clip to change (no source video was sent).');
        const resolution = resolutionOf(req);
        const duration = durationOf(req);
        const hdr = (req.providerOptions?.hdr as boolean | undefined) === true;
        const exrExport = (req.providerOptions?.exrExport as boolean | undefined) === true;
        if (resolution === '540p' && (hdr || exrExport)) {
            throw new Error('Ray3.2 has no HDR tier at 540p (no silent drop) — pick 720p or 1080p for HDR/EXR, or turn HDR off.');
        }
        if (exrExport && !hdr) {
            throw new Error('Ray3.2 EXR export requires HDR to also be on — turn HDR on, or turn EXR off.');
        }

        const asked = req.providerOptions?.mode as string | undefined;
        const autoControls = (req.providerOptions?.autoControls as boolean | undefined) === true;
        const editStrength = asked && (MODES as readonly string[]).includes(asked) ? asked : (autoControls ? undefined : 'adhere_2');

        const body: Record<string, unknown> = {
            video_url: vid.sourceVideo,
            resolution,
            duration,
            _endpoint: ENDPOINT,
        };
        if (req.prompt && req.prompt.trim().length >= 3) body.prompt = req.prompt.trim().slice(0, 5000);
        else body.prompt = ''; // required field by the maker schema
        if (vid.firstFrame) body.start_image_url = vid.firstFrame;
        if (autoControls) body.auto_controls = true;
        else if (editStrength) body.edit_strength = editStrength;
        if (hdr) body.hdr = true;
        if (exrExport) body.exr_export = true;

        return { url: `https://queue.fal.run/${ENDPOINT}`, method: 'POST', headers: { 'Content-Type': 'application/json' }, body };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { video?: { url?: string } };
        const url = data?.video?.url;
        if (!url) throw new Error('Ray3.2 returned no video.');
        const resolution = resolutionOf(req);
        const duration = durationOf(req);
        const hdr = (req.providerOptions?.hdr as boolean | undefined) === true;
        const exrExport = (req.providerOptions?.exrExport as boolean | undefined) === true;
        return {
            provider: 'fal-luma-modify',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: priceFor(resolution, duration, hdr, exrExport),
            metadata: {
                model: 'ray-3.2-video-to-video',
                resolution,
                duration,
                hdr,
                exrExport,
                mode: (req.providerOptions?.mode as string | undefined) ?? 'adhere_2',
                responseMode: 'async-queue',
            },
        };
    },
    responseType: 'json',

    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = (reqBody._endpoint as string) || ENDPOINT;
            delete reqBody._endpoint;
            // fal needs a URL: a data-URI clip/frame is put on our own short-lived signed link
            // (the same hosting the keyframes and sound slices use). fal's file store refuses
            // keys without upload permission (seen live on the retired endpoint, 2026-10-18:
            // "This API key is not permitted to perform this action").
            if (typeof reqBody.video_url === 'string' && reqBody.video_url.startsWith('data:')) {
                const { hostMedia } = await import('@/lib/ai/host-frame');
                reqBody.video_url = await hostMedia(reqBody.video_url);
            }
            if (typeof reqBody.start_image_url === 'string' && reqBody.start_image_url.startsWith('data:')) {
                const { hostMedia } = await import('@/lib/ai/host-frame');
                reqBody.start_image_url = await hostMedia(reqBody.start_image_url);
            }
            const res = await fetch(`https://queue.fal.run/${endpoint}`, {
                method: 'POST',
                headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(reqBody),
            });
            if (!res.ok) throw new Error(`Ray3.2 submit error (${res.status}): ${(await res.text()).slice(0, 300)}`);
            const d = await res.json() as { request_id: string; status_url?: string; response_url?: string };
            const statusUrl = d.status_url || `https://queue.fal.run/${endpoint}/requests/${d.request_id}/status`;
            const responseUrl = d.response_url || `https://queue.fal.run/${endpoint}/requests/${d.request_id}`;
            console.log(`[fal-luma-modify] Submit OK — request_id=${d.request_id}, endpoint=${endpoint}, mode=${String(reqBody.edit_strength ?? (reqBody.auto_controls ? 'auto_controls' : 'default'))}`);
            return { jobId: `${d.request_id}|${endpoint}`, pollUrl: `${statusUrl}|||${responseUrl}` };
        },
        poll: async (pollUrl: string, key: string) => {
            const [statusUrl, responseUrl] = pollUrl.split('|||');
            const res = await fetch(statusUrl, { headers: { Authorization: `Key ${key}` } });
            if (!res.ok) {
                console.warn(`[fal-luma-modify] Poll non-ok: HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
                return { done: false };
            }
            const d = await res.json() as { status: string; error?: unknown; response_url?: string };
            if (d.status === 'FAILED') throw new ProviderJobFailedError(`Ray3.2 failed: ${typeof d.error === 'string' ? d.error : JSON.stringify(d.error ?? 'unknown')}`);
            if (d.status !== 'COMPLETED') return { done: false };
            let last = '';
            for (let i = 0; i < 3; i++) {
                if (i) await new Promise(r => setTimeout(r, i * 2000));
                const r = await fetch(d.response_url || responseUrl, { headers: { Authorization: `Key ${key}` } });
                if (r.ok) return { done: true, result: await r.json() };
                last = `HTTP ${r.status}: ${(await r.text().catch(() => '')).slice(0, 300)}`;
            }
            throw new Error(`Ray3.2 result fetch failed: ${last}`);
        },
        cancel: async (jobId: string, key: string) => {
            const [requestId, endpoint] = jobId.split('|');
            try { await fetch(`https://queue.fal.run/${endpoint}/requests/${requestId}/cancel`, { method: 'PUT', headers: { Authorization: `Key ${key}` } }); } catch { /* best-effort */ }
        },
    },

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const resolution = resolutionOf(req);
        const duration = durationOf(req);
        const hdr = (req.providerOptions?.hdr as boolean | undefined) === true;
        const exrExport = (req.providerOptions?.exrExport as boolean | undefined) === true;
        const cost = priceFor(resolution, duration, hdr, exrExport);
        return { min: cost, max: cost, unit: `${duration} ${resolution}${hdr ? (exrExport ? ' HDR+EXR' : ' HDR') : ''} (fal page price, luma/agent/ray/v3.2/video-to-video)` };
    },

    errorMapper: mapError,
};

export default falLumaModifyManifest;
