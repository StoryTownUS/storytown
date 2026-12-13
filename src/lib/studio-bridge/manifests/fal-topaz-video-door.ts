/* ═══════════════════════════════════════════════════════════════
   fal-topaz-video-door.ts — the ONE copy of what every fal Topaz VIDEO door
   shares (TOPAZ-TRIO, owner GO 2026-11-23: "if two copies would be identical,
   move it to one shared place"). Moved VERBATIM out of fal-topaz-video-refine.ts
   (TOOLS-C2) — only the engine name / log id became parameters:
     • the fal key auth block, the error mapper, the fal queue submit/poll/cancel
       (fal-queue.ts, the ONE fal door), the clip-length estimate, the H.264 pick.
   Plus the two rules the three new doors (Precision / Creative / SDR→HDR) share:
     • `topazUpscalePlan` — the card's real pixels → Topaz's `upscale_factor`, and
       the plain words when the factor can't hit them exactly (owner: "never
       silently a different size");
     • `topazJobUsd` — fal's Topaz price rule: a per-second rate, credits rounded
       ONCE per job (see the function for the page sentence it reads).
   Used by: fal-topaz-video-refine.ts, fal-topaz-video-denoise.ts,
   fal-topaz-colorize-video.ts (queue), fal-topaz-video-precision.ts,
   fal-topaz-video-creative.ts, fal-topaz-sdr-to-hdr.ts.
   ═══════════════════════════════════════════════════════════════ */
import type { ProviderManifest, GenerationRequest, VideoGenerationRequest, MappedError } from '../types';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';
import { upscaledPx, factorFor, type UpscaleRound } from '../pixel-table';

/** The fal key from the user's key bag (BYOK) — the auth block every fal Topaz door had verbatim. */
export const TOPAZ_FAL_AUTH: ProviderManifest['auth'] = {
    type: 'apiKey',
    envVar: 'FAL_KEY',
    clientField: 'falKey',
    signupUrl: 'https://fal.ai/dashboard/keys',
    validate: validateFalKey,
    injectAuth: (url, headers, key) => ({
        url,
        headers: { ...headers, 'Authorization': `Key ${key}` },
    }),
};

/** The error mapper fal-topaz-video-refine.ts / -denoise.ts had verbatim, engine name as a parameter. */
export function topazVideoErrorMapper(name: string): (status: number, body?: string) => MappedError {
    return (status, body) => {
        const blocked = falContentBlockMapping(status, body, name);
        if (blocked) return blocked;
        const b = (body || '').toLowerCase();
        if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
        if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
        if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
        if (status === 413 || b.includes('too large')) return { category: 'payload_too_large', userMessage: `This clip is too large for ${name}. Try a shorter/smaller clip.`, retryable: false };
        return { category: 'unknown', userMessage: `${name} error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
    };
}

/** The fal queue lifecycle every Topaz video door had verbatim (submit hosts a data: clip first). */
export function topazVideoQueue(endpoint: string, logId: string, name: string): NonNullable<ProviderManifest['asyncLifecycle']> {
    return {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const ep = takeEndpointMarker(reqBody) || endpoint;
            if (typeof reqBody.video_url === 'string' && reqBody.video_url.startsWith('data:')) {
                const { hostMedia } = await import('@/lib/ai/host-frame');
                reqBody.video_url = await hostMedia(reqBody.video_url);
            }
            const handle = await falQueue(key, ep).submit(reqBody);
            return {
                jobId: `${handle.requestId}|${handle.registeredEndpoint}`,
                pollUrl: `${handle.requestId}|||${handle.registeredEndpoint}|||${handle.statusUrl}|||${handle.responseUrl}`,
            };
        },
        poll: async (pollUrl: string, key: string) => {
            const [requestId, ep] = pollUrl.split('|||');
            const queue = falQueue(key, ep);
            let data: Awaited<ReturnType<typeof queue.status>>;
            try {
                data = await queue.status(requestId);
            } catch (e) {
                console.warn(`[${logId}] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`${name} failed: ${data.errorDetail || 'Unknown'}`);
            if (data.status === 'COMPLETED') return { done: true, result: await queue.result(requestId) };
            return { done: false };
        },
        cancel: async (jobId: string, key: string) => {
            const [requestId, ep] = jobId.split('|');
            if (!requestId || !ep) return;
            await falQueue(key, ep).cancel(requestId);
        },
    };
}

/** Duration estimate for pricing: req.duration, else providerOptions.durationSec, else 5s. */
export function topazDurationSec(req: GenerationRequest): number {
    const vid = req as VideoGenerationRequest;
    const opts = (req.providerOptions ?? {}) as { durationSec?: number };
    const secs = typeof vid.duration === 'number' ? vid.duration : (typeof opts.durationSec === 'number' ? opts.durationSec : 5);
    return Math.max(1, secs);
}

/** The two format words every H264_output Topaz door offers (page: "Whether to use H264 codec for output video. Default is H265."). */
export const TOPAZ_H26X_FORMATS = ['H.265 (default)', 'H.264 (H264_output:true)'];

/** Output pick → H264_output. Only the H.264 word flips it; 'H.265 (default)' keeps the maker default.
 *  S3-11 (owner ship bar 2026-11-13): untouched = H.264 — fal's own default (H.265) does not play in
 *  Chromium (a 0×0 video element, the AD's check reads no size). H.265 only when picked by name. */
export function topazWantsH264(opts: { outputFormat?: string; h264Output?: boolean }): boolean {
    return opts.outputFormat === 'H.264 (H264_output:true)'
        ? true
        : opts.outputFormat === 'H.265 (default)'
            ? false
            : opts.h264Output !== false;
}

/** The clip the door works on, or a loud error naming the engine. */
export function topazSourceVideo(req: GenerationRequest, name: string): string {
    const vid = req as VideoGenerationRequest;
    const url = vid.sourceVideo || vid.firstFrame || '';
    if (!url) throw new Error(`${name} needs the clip to work on (no source video was sent).`);
    return url;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);

export interface TopazUpscalePlan {
    /** What goes in `upscale_factor` (1–4, the maker's range). */
    factor: number;
    /** The size asked for on the card (width × height), when one was. */
    want?: { w: number; h: number };
    /** The size Topaz makes = the clip × factor, when the clip's size is known. */
    makes?: { w: number; h: number };
    /** Set when the asked size can't reach the model: the card says it before the click. */
    note?: string;
    /** true = a size was asked but the clip's own size is unknown, so no factor can be worked out (the run refuses). */
    unknownSource?: boolean;
}

/** The card's real pixels (providerOptions.width/height) → Topaz's `upscale_factor` (page: "Factor to upscale
 *  the video by (e.g. 2.0 doubles width and height)", range 1 to 4). Topaz keeps the clip's shape, so the
 *  factor is the one that FITS inside the asked size; when that isn't exactly the asked size (another shape,
 *  above ×4, or smaller than the clip) the plan says so in plain words. No size asked = the card's
 *  `upscaleFactor`, else the maker default 2. */
/** `round` = the engine's measured rounding (pixel-table UPSCALE ROUNDING); absent = the plain rounded product. */
export function topazUpscalePlan(opts: Record<string, unknown>, name: string, round?: UpscaleRound): TopazUpscalePlan {
    const tw = num(opts.width), th = num(opts.height);
    const sw = num(opts.sourceWidth), sh = num(opts.sourceHeight);
    if (!tw || !th) {
        const factor = Math.min(4, Math.max(1, num(opts.upscaleFactor) ?? 2));
        return { factor, ...(sw && sh ? { makes: upscaledPx({ w: sw, h: sh }, factor, round) } : {}) };
    }
    const want = { w: tw, h: th };
    if (!sw || !sh) {
        return { factor: 2, want, unknownSource: true, note: `${name} scales the clip by a factor and this clip's size couldn't be read, so it can't be told to make ${tw} × ${th}.` };
    }
    const fit = Math.min(tw / sw, th / sh);
    const factor = factorFor({ w: sw, h: sh }, want, 1, 4, round);
    const makes = upscaledPx({ w: sw, h: sh }, factor, round);
    if (makes.w === tw && makes.h === th) return { factor, want, makes };
    const why = fit > 4 ? `${name} goes up to ×4` : fit < 1 ? `${name} doesn't make a clip smaller` : `${name} keeps the clip's own shape (${sw} × ${sh})`;
    return { factor, want, makes, note: `${name} makes ${makes.w} × ${makes.h}, not ${tw} × ${th} — ${why}.` };
}

/** Which of fal's three Topaz price sizes a picture of this size falls in (short side: ≤720 / ≤1080 / above = "4K"). */
export function topazPriceSize(size: { w: number; h: number } | undefined): '720p' | '1080p' | '4k' | undefined {
    if (!size) return undefined;
    const short = Math.min(size.w, size.h);
    return short <= 720 ? '720p' : short <= 1080 ? '1080p' : '4k';
}

/** The output frame rate the price is read at: target_fps when set, else the clip's own, else fal's 30 fps baseline. */
export function topazOutputFps(req: GenerationRequest): number {
    const opts = (req.providerOptions ?? {}) as { targetFps?: number; sourceFps?: number };
    return num(opts.targetFps) ?? num(opts.sourceFps) ?? num((req as VideoGenerationRequest).fps) ?? 30;
}

/** fal's Topaz price rule — the pages say "credits rounded once per job" and "The per-10-second amounts are
 *  rounded examples" (topaz/upscale/video/precision page, 2026-11-23): the bill is a per-second rate ×
 *  seconds, rounded UP once to the next $0.10 (that is exactly what makes the page's 10 s and 1 min examples
 *  agree: 1080p 1 min $0.80 → 10 s $0.13 → shown $0.20). "These examples assume 30 fps": a faster output is
 *  priced by fps/30 (60 fps = double, as the Creative page says); a slower one is never quoted under 30 fps. */
export function topazJobUsd(usdPerSecond: number, seconds: number, fps: number): number {
    const raw = usdPerSecond * seconds * Math.max(1, fps / 30);
    return Math.ceil(raw * 10 - 1e-6) / 10;
}
