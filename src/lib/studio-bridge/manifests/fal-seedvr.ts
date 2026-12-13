/* ═══════════════════════════════════════════════════════════════
   fal-seedvr.ts — SeedVR2 video upscaler (Studio Bridge manifest).

   Provider:  fal.ai · SeedVR2 "Upscale Video" (ByteDance SeedVR2, Apache 2.0)
   Key:       FAL_KEY (the user's key bag — BYOK, house law 1)
   Capability: video-to-video  (the fal endpoint's own category is
              `video-to-video`; there is no `video-upscale` Capability in the
              bridge enum, and this is a clip-in / clip-out op — t_1c7d465c.)

   WHY THIS EXISTS (t_1c7d465c / Axon 2026-10-26):
     SeedVR2 is the free, open video upscaler meant to REPLACE the gated
     "4K video upscale" recipe that is stuck behind the HF login. This wires
     it on fal so it runs on the owner's key with no local GPU, no Tailscale.

   Endpoint (queue.fal.run) — schema read from fal's queue OpenAPI
   (2026-10-26, ?endpoint_id=fal-ai/seedvr/upscale/video):
     - fal-ai/seedvr/upscale/video      (category video-to-video)
   Input (SeedvrUpscaleVideoInput):
     video_url (required) · target_resolution '720p'|'1080p'|'1440p'|'2160p'
     (default 1080p) · upscale_mode 'target'|'factor' (default 'factor')
     · upscale_factor 1–10 (default 2) · output_quality low|medium|high|maximum
     (default high) · output_format 'X264 (.mp4)'|'VP9 (.webm)'|'PRORES4444 (.mov)'
     |'GIF (.gif)' (default 'X264 (.mp4)') · output_write_mode fast|balanced|small
     (default balanced) · noise_scale (default 0.1) · seed (default random)
     · enable_safety_checker (default true) · sync_mode (default false)
   Output (SeedvrUpscaleVideoOutput): { video: { url }, seed }   ← CDN URL.

   PRICING (fal's page, re-read 2026-11-11, https://fal.ai/models/fal-ai/seedvr/upscale/video/llms.txt:
     "Your request will cost $0.001 per megapixel of video data (width × height × frames)"):
     the page no longer states the $0.25 job minimum; it is KEPT so a quote is never under the bill
     (review fix t_fba68122). Per second that is
     W×H×fps/1e6 × $0.001 — 3840×2160 at 24 fps = $0.199/s. Cost = the target size × the clip's
     frames, the SAME function for the pay card (`costEstimator`) and the ledger (responseTransformer).
   SIZE (H-RUN-98, "the Upscale card setting did not hold"): the card's Size row writes
     settings.width/height; this manifest only read `targetResolution` and so always made 4K.
     `seedvrTarget` now reads the card's size (its short side) too.

   Async queue lifecycle via fal-queue.ts (the ONE fal door) — no hand-written
   queue.fal.run fetches. wireVerified flips true only after a live run.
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
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';

const ENDPOINT = 'fal-ai/seedvr/upscale/video';

/** SeedVR2's own target-resolution enum → our Resolution. */
const WIRE_RESOLUTIONS = ['720p', '1080p', '1440p', '2160p'] as const;
type WireResolution = (typeof WIRE_RESOLUTIONS)[number];

/** $0.001 / megapixel of video data (w×h×frames) — fal's page 2026-11-11; $0.25 floor kept (never under-quote). */
const USD_PER_MEGAPIXEL = 0.001;
const MIN_JOB_USD = 0.25;

/** Target-resolution dimensions used to price a job (w×h per frame). */
const DIMS: Record<WireResolution, { w: number; h: number }> = {
    '720p': { w: 1280, h: 720 },
    '1080p': { w: 1920, h: 1080 },
    '1440p': { w: 2560, h: 1440 },
    '2160p': { w: 3840, h: 2160 },
};

// ─── Key Validation (same lightweight format check as the other fal manifests) ───
// ─── Error Mapping ───
function mapSeedvrError(status: number, body?: string): MappedError {
    // fal's content check refusing a clip is not a broken key/engine (AD-13).
    const blocked = falContentBlockMapping(status, body, 'SeedVR2');
    if (blocked) return blocked;
    const bl = (body || '').toLowerCase();
    if (status === 401 || status === 403) {
        return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired.', retryable: false };
    }
    if (status === 429) {
        return { category: 'rate_limited', userMessage: 'fal.ai rate limit. Wait and retry.', retryable: true };
    }
    if (status === 402 || bl.includes('insufficient') || bl.includes('credit')) {
        return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits.', retryable: false };
    }
    if (status === 413 || bl.includes('too large')) {
        return { category: 'payload_too_large', userMessage: 'This clip is too large to send. Try a shorter clip.', retryable: false };
    }
    return {
        category: 'unknown',
        userMessage: `SeedVR2 upscale error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

/** Map an incoming Resolution to SeedVR2's wire enum, or throw LOUDLY. */
function toWireResolution(res?: string): WireResolution {
    if (!res) return '2160p';
    if (res === '4k') return '2160p';
    if ((WIRE_RESOLUTIONS as readonly string[]).includes(res)) return res as WireResolution;
    throw new Error(
        `SeedVR2 upscales to 720p / 1080p / 1440p / 4k only — "${res}" is not available.`,
    );
}

/** SeedVR2's own output_format wire enum (the exact strings documented above) — an Output
 *  pick (providerOptions.outputFormat) is sent VERBATIM only when it is one of these; any
 *  other value (stale pick from a different engine, or none) falls back to the maker
 *  default 'X264 (.mp4)' rather than silently keeping a hardcoded value (t_acc6dcdc). */
const SEEDVR_FORMATS = ['X264 (.mp4)', 'VP9 (.webm)', 'PRORES4444 (.mov)', 'GIF (.gif)'] as const;
function seedvrOutputFormat(v: unknown): string {
    return typeof v === 'string' && (SEEDVR_FORMATS as readonly string[]).includes(v) ? v : 'X264 (.mp4)';
}

/** H-RUN-98: the size this send makes — `targetResolution`, else the tool card's Size (width × height: its short
 *  side → the nearest wire size at or under it), else the request's resolution, else 4K. */
export function seedvrTarget(req: GenerationRequest): WireResolution {
    const opts = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
    if (typeof opts?.targetResolution === 'string') return toWireResolution(opts.targetResolution);
    const w = Number(opts?.width), h = Number(opts?.height);
    if (w > 0 && h > 0) {
        const short = Math.min(w, h);
        const fit = [...WIRE_RESOLUTIONS].reverse().find((r) => DIMS[r].h <= short);
        return fit ?? '720p';
    }
    return toWireResolution((req as VideoGenerationRequest).resolution ?? '4k');
}

/** rehearsal 3 G9 (2026-11-28, live: quoted ~$0.16, billed $1.0285 — 1536×672 at "1080p" came back 4368×1920):
 *  fal does NOT document what size `target` mode makes ("the upscale factor will be calculated based on the target
 *  resolution" — no rule; fal OpenAPI ?endpoint_id=fal-ai/seedvr/upscale/video, read 2026-11-28). `factor` mode IS
 *  documented: "Will multiply the dimensions with this factor". So when the card's Size AND the clip's real size are
 *  known we send factor = Size short side ÷ clip short side, and the output is the clip × factor — priced exactly by
 *  fal's rule "$0.001 per megapixel of video data (width × height × frames)". null = fall back to target mode. */
export function seedvrFactorPlan(req: GenerationRequest): { factor: number; out: { w: number; h: number } } | null {
    const opts = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
    if (typeof opts?.targetResolution === 'string') return null; // an explicit wire size keeps target mode
    const w = Number(opts?.width), h = Number(opts?.height), sw = Number(opts?.sourceWidth), sh = Number(opts?.sourceHeight);
    if (!(w > 0 && h > 0 && sw > 0 && sh > 0)) return null;
    const factor = Math.min(10, Math.max(1, Math.ceil(Math.min(w, h) / Math.min(sw, sh) * 10000) / 10000));
    return { factor, out: { w: Math.round(sw * factor), h: Math.round(sh * factor) } };
}

/** fal's rule on a real output size: $0.001 × W × H × frames / 1e6, the $0.25 job floor kept (never under-quote). */
export function seedvrCostForSize(out: { w: number; h: number }, frames: number): number {
    return Math.max(MIN_JOB_USD, +((out.w * out.h * frames) / 1_000_000 * USD_PER_MEGAPIXEL).toFixed(4));
}

/** The ONE price for a send (pay card = ledger): the factor plan's real output, else the target size. */
export function seedvrJobUsd(req: GenerationRequest): { usd: number; words: string } {
    const frames = frameCount(req);
    const plan = seedvrFactorPlan(req);
    if (plan) return { usd: seedvrCostForSize(plan.out, frames), words: `${frames} frames × ${plan.out.w}×${plan.out.h} (×${plan.factor}) @ $${USD_PER_MEGAPIXEL}/MP, $${MIN_JOB_USD} job minimum` };
    const target = seedvrTarget(req);
    return { usd: seedvrCostFor(target, frames), words: `${frames} frames × ${target} @ $${USD_PER_MEGAPIXEL}/MP, $${MIN_JOB_USD} job minimum` };
}

/** Estimate the number of output frames for a clip (fps × seconds). */
function frameCount(req: GenerationRequest): number {
    const vid = req as VideoGenerationRequest;
    const opts = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
    // ponytail: 24 fps when the clip's rate can't be read (browsers expose none) — the card's facts carry sourceFps when known.
    const fps = typeof vid.fps === 'number' ? vid.fps : (typeof opts?.fps === 'number' ? opts.fps : typeof opts?.sourceFps === 'number' ? opts.sourceFps : 24);
    const secs = typeof vid.duration === 'number' ? vid.duration : (typeof opts?.durationSec === 'number' ? opts.durationSec : 5);
    return Math.max(1, Math.round(fps * secs));
}

/** Cost for a job: $0.001/MP of video data, floored at $0.25. */
export function seedvrCostFor(target: WireResolution, frames: number): number {
    const { w, h } = DIMS[target];
    const megapixels = (w * h * frames) / 1_000_000;
    return Math.max(MIN_JOB_USD, +(megapixels * USD_PER_MEGAPIXEL).toFixed(4));
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ╚══════════════════════════════════════════════════════════════════════════╝
const seedvrVideoControls: VideoControlsDescriptor = {
    // This op takes a clip in and scales it — no duration/aspect surface.
    durationsSec: [],
    resolutions: ['720p', '1080p', '1440p', '4k'] as Resolution[],
    aspectRatios: [],
    supportsLastFrame: false,
    supportsCameraMotion: false,
    audioMode: 'none',
    tiers: undefined,
    constraints: [],
    notes: 'SeedVR2 (fal): upscales an existing clip to 720p/1080p/1440p/4K. $0.001/megapixel of video data (4K at 24 fps ≈ $0.20/s), min $0.25/job. Replaces the gated 4K-video-upscale recipe.',
};

/* ─── Manifest ─── */

export const falSeedvrManifest: ProviderManifest = {
    // ── Identity ──
    id: 'fal-seedvr',
    name: 'SeedVR2 Video Upscale',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/seedvr/upscale/video'],
    description: 'SeedVR2 — open, detail-preserving clip upscaler to 720p/1080p/1440p/4K (ByteDance SeedVR2 via fal.ai).',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(200, 60%, 50%)',

    // ── Capabilities ──
    // The fal endpoint's own category is video-to-video (clip in → clip out).
    capabilities: ['video-to-video'],
    priority: 4, // upscaler among the video providers — explicit picks only

    // ── Resolution + Wire Verification ──
    resolutions: ['720p', '1080p', '1440p', '4k'] as Resolution[],
    wireVerified: true, // live-verified 2026-10-26: real 1080p→4K upscale on the owner key (t_1c7d465c)
    aggregator: true,

    // ── Video Controls Descriptor ──
    videoControls: seedvrVideoControls,

    // ── Auth ──
    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai/dashboard/keys',
        validate: validateFalKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'Authorization': `Key ${key}` },
        }),
    },

    // ── Models ──
    models: [
        {
            id: 'seedvr2',
            name: 'SeedVR2',
            sourceUrl: 'https://github.com/ByteDance-Seed/SeedVR',
            checkedAt: '2026-11-24',
            technicalName: 'ByteDance SeedVR2 (via fal.ai)',
            // Per SECOND at 4K 24 fps ($0.001/MP × 3840×2160×24); the real price is the clip's frames (costEstimator).
            costPerUnit: +(DIMS['2160p'].w * DIMS['2160p'].h * 24 / 1_000_000 * USD_PER_MEGAPIXEL).toFixed(4),
            unit: 'per-second',
            // TOOLS-C4 (2026-11-08, owner card): SeedVR2 is a general restoration diffusion
            // model (ByteDance), not just an upscaler — it also detail-restores (job 'refine')
            // and removes compression artifacts (job 'decompress') on the SAME endpoint/wire,
            // no new request shape. Set on the MODEL (never the manifest's top-level
            // capabilities: ['video-to-video']), per the TOOLS-G2a ability-tag rule.
            capabilities: ['upscale-video', 'refine', 'decompress'],
            supportedFeatures: ['video-upscale', '720p', '1080p', '1440p', '4k', 'detail-reconstruction'],
            // UPRES LADDER (2026-12-08): fal's target_resolution enum tops out at "2160p" (fal-ai/seedvr/upscale/video/llms.txt).
            upscaleMaxShortEdge: 2160,
            // factor mode: "Will multiply the dimensions with this factor" (the card always sends factor mode — seedvrFactorPlan)
            upscaleRule: { kind: 'range', field: 'upscale_factor', min: 1, max: 10 },
            // GRID-OUT (2026-11-07): read verbatim from the endpoint's own input schema
            // (SeedvrUpscaleVideoInput) documented in the file header above.
            outputOptions: {
                manifestId: 'fal-seedvr',
                modelId: 'seedvr2',
                formats: ['X264 (.mp4)', 'VP9 (.webm)', 'PRORES4444 (.mov)', 'GIF (.gif)'],
                quality: ['low', 'medium', 'high', 'maximum'],
                writeMode: ['fast', 'balanced', 'small'],
                wireSizes: ['720p', '1080p', '1440p', '2160p'],
                sourceUrl: 'https://fal.ai/models/fal-ai/seedvr/upscale/video',
                checkedAt: '2026-10-26',
            },
        },
    ],

    // ── Request Transformer ──
    // Builds the INNER `input` object; asyncLifecycle.submit posts it.
    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const opts = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        if (!vid.sourceVideo && !vid.firstFrame) {
            throw new Error('SeedVR2 needs the clip to upscale (no source video was sent).');
        }

        // targetResolution, else the card's Size, else the requested resolution, else 4K (seedvrTarget).
        const target = seedvrTarget(req);

        // G9: the card's Size + the clip's real size → factor mode (documented output size); else target mode.
        const plan = seedvrFactorPlan(req);
        const mode = plan || (opts?.upscaleMode as string | undefined) === 'factor' ? 'factor' : 'target';

        const body: Record<string, unknown> = {
            video_url: vid.sourceVideo || vid.firstFrame || '',
            target_resolution: target,
            upscale_mode: mode,
            output_quality: (opts?.outputQuality as string | undefined) ?? 'high',
            output_format: seedvrOutputFormat(opts?.outputFormat),
            output_write_mode: (opts?.outputWriteMode as string | undefined) ?? 'balanced',
            enable_safety_checker: opts?.enableSafetyChecker !== false,
        };
        if (plan) body.upscale_factor = plan.factor;
        else if (mode === 'factor' && typeof opts?.upscaleFactor === 'number') {
            body.upscale_factor = Math.min(10, Math.max(1, opts.upscaleFactor as number));
        }
        if (typeof opts?.seed === 'number') {
            body.seed = Math.floor(opts.seed as number);
        }
        if (typeof opts?.noiseScale === 'number') {
            body.noise_scale = opts.noiseScale as number;
        }

        body._endpoint = ENDPOINT;

        return {
            url: `https://queue.fal.run/${ENDPOINT}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    // ── Response Transformer ──
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { video?: { url?: string }; seed?: number };
        const url = data?.video?.url;
        if (!url) throw new Error('SeedVR2 returned no video URL.');
        const target = seedvrTarget(req);
        return {
            provider: 'fal-seedvr',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: seedvrJobUsd(req).usd, // G9: the SAME price the pay card showed
            metadata: { model: 'seedvr2', targetResolution: target, responseMode: 'async-queue' },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle (via the ONE fal door) ──
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = takeEndpointMarker(reqBody) || ENDPOINT;

            // fal fetches the clip by URL; a data-URI clip is put on our own
            // short-lived signed link (same hosting the keyframes use).
            if (typeof reqBody.video_url === 'string' && reqBody.video_url.startsWith('data:')) {
                const { hostMedia } = await import('@/lib/ai/host-frame');
                reqBody.video_url = await hostMedia(reqBody.video_url);
            }

            const handle = await falQueue(key, endpoint).submit(reqBody);
            console.log(`[fal-seedvr] Submit OK — request_id=${handle.requestId}, endpoint=${endpoint}`);
            return {
                jobId: `${handle.requestId}|${handle.registeredEndpoint}`,
                pollUrl: `${handle.requestId}|||${handle.registeredEndpoint}|||${handle.statusUrl}|||${handle.responseUrl}`,
            };
        },

        poll: async (pollUrl: string, key: string) => {
            const [requestId, endpoint, , responseUrlFromToken] = pollUrl.split('|||');
            const queue = falQueue(key, endpoint);
            let data: Awaited<ReturnType<typeof queue.status>>;
            try {
                data = await queue.status(requestId);
            } catch (e) {
                console.warn(`[fal-seedvr] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            const resolvedResponseUrl = data.responseUrl || responseUrlFromToken;

            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(`SeedVR2 upscale failed: ${data.errorDetail || 'Unknown'}`);
            }
            if (data.status === 'COMPLETED') {
                let lastErr = '';
                for (let attempt = 0; attempt < 3; attempt++) {
                    if (attempt > 0) await new Promise(r => setTimeout(r, attempt * 2000));
                    try {
                        return { done: true, result: await queue.result(requestId) };
                    } catch (e) {
                        if (e instanceof ProviderJobFailedError) throw e; // SHIP R-8: fal refused the job for good — never retried
                        lastErr = (e as Error).message;
                        console.warn(`[fal-seedvr] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                    }
                }
                throw new Error(`SeedVR2 result fetch failed: ${lastErr} (url: ${resolvedResponseUrl})`);
            }
            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const [requestId, endpoint] = jobId.split('|');
            if (!requestId || !endpoint) return;
            await falQueue(key, endpoint).cancel(requestId);
        },
    },

    // ── Cost Estimator ──
    // Review fix (t_fba68122, 2026-11-07): the quote MUST equal the real bill — never
    // drop the $0.25 job minimum to make a $/s doubling check look clean. Owner rule:
    // under-quoting lets the budget gate pass a run that costs more than quoted. Uses
    // the SAME seedvrCostFor() the responseTransformer bills with (floor included).
    // A "$/s doubling" display check is the AD's problem to solve on the display side —
    // it must never read a lower, unfloored number here.
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const { usd, words } = seedvrJobUsd(req); // G9: the SAME price the ledger bills, on the REAL output size
        const out = seedvrFactorPlan(req)?.out; // rehearsal 4: the pay card shows the size SeedVR2 really makes (clip × factor)
        return { min: usd, max: usd, unit: words, ...(out ? { sizeText: `${out.w}×${out.h}` } : {}) };
    },

    // ── Error Mapper ──
    errorMapper: mapSeedvrError,
};

export default falSeedvrManifest;
