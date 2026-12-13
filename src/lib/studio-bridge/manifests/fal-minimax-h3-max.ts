/* ═══════════════════════════════════════════════════════════════
   fal-minimax-h3-max.ts — MiniMax H3 Max Studio Bridge manifest.

   Provider:  fal.ai (MiniMax H3 Max via fal)
   Key:       FAL_KEY
   Capabilities: text-to-video, image-to-video, keyframed-start-end

   Structural base copied from fal-minimax-h3.ts (same fal queue
   submit/poll/response lifecycle, FAL_KEY injectAuth, _endpoint marker).

   Endpoints (queue.fal.run):
     - minimax/h3-max/text-to-video
     - minimax/h3-max/image-to-video   (image_url + optional end_image_url)

   VERIFIED SPECS (fal.ai/models/minimax/h3-max/<endpoint>/llms.txt, 2026-10-21):
     - duration integer 5..15 (default 5).
     - resolution enum EXACTLY '480P' | '768P' | '1080P' (default '768P').
       NOTE: unlike h3 (480P/768P/2K/4K), h3-max tops out at 1080P and has a
       lowercase-p-free 3-value enum. '480P' is not expressible in the shared
       Resolution type; we expose '720p' as the 768P floor.
     - aspect_ratio 21:9 | 16:9 | 4:3 | 1:1 | 3:4 | 9:16 (default 16:9).
     - seed integer.
     - prompt_expansion_mode 'disabled' | 'balanced' | 'quality' (default balanced).
       (t2v llms.txt lists disabled as an option via the examples line.)
     - enable_safety_checker boolean (default true).
     - sync_mode boolean — return base64 instead of a CDN URL (default false).
     - i2v only: target_audio_url — pin an audio clip (≥2s, ≤15MB) to the soundtrack.
       Accepts an HTTP(S) URL or a base64 data URI. This is NOT audio-to-video —
       the video length is still driven by `duration`.
     - Pricing (t2v): promo 480p $0.0125/s, 768p $0.02/s, 1080p $0.04/s.
       Standard (post-promo): 480p $0.05/s, 768p $0.08/s, 1080p $0.16/s.
       (i2v promo: 480p $0.025/s, 768p $0.04/s, 1080p $0.08/s.)

   ⚠ H3 Max shares the h3 host BUT is a distinct model with its own wire enum
   (1080P, not '2K'/'4K') — do NOT fold it into the fal-minimax-h3 manifest.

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
import { validateFalKey } from '../fal-key-check';
import { videoCostUsd } from '../video-pricing';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { sizeText } from '../pixel-table';
import { ProviderJobFailedError } from '../provider-job-failed';
// senders/aisdk-fal.ts (and its ai7 + @ai-sdk/fal deps) must NOT ship in the browser bundle:
// this manifest file is reachable from registry.ts, which the client BrainPicker component
// imports. A static top-level import here puts the whole AI SDK dependency chain in the
// client build. Load it lazily, only inside the server-only submit()/poll() lifecycle
// functions below, so bundlers never trace a client-reachable path to it.
type AisdkFalSender = typeof import('../senders/aisdk-fal');
let _aisdkFal: AisdkFalSender | null = null;
async function loadAisdkFal(): Promise<AisdkFalSender> {
    if (!_aisdkFal) _aisdkFal = await import('../senders/aisdk-fal');
    return _aisdkFal;
}

// AI SDK spike (t_12dcc91b) — REVIEW FIX (t_96e9e549): text-to-video CAN go
// through the ai7 + @ai-sdk/fal official `fetch`-override sender (see
// senders/aisdk-fal.ts), but only when AISDK_T2V_ENABLED is true. Axon's
// review of the spike found 3 holes (shared jobId breaking lost-clip
// resume, cancel as a no-op, and no proof gate for the changed wire path)
// — fixed below, but the lane stays OFF until Axon flips this after one
// real run, so the live default model (wireVerified: true) keeps running
// the proven falQueue lane unconditionally. image-to-video is NEVER part
// of this lane — its wire shape (image_url/end_image_url/target_audio_url)
// is untouched either way. Marker prefix on pollUrl distinguishes which
// lane an in-flight job is on so poll() routes correctly.
const AISDK_T2V_ENDPOINT = 'minimax/h3-max/text-to-video';
const AISDK_POLL_PREFIX = 'aisdk|||';
export let AISDK_T2V_ENABLED = true; // 2026-11-07 Axon: ON for the one proof run (owner OK ≈$0.40); revert if the proof fails.

/**
 * Test-only escape hatch — ES module `let` exports are live bindings an
 * importer can read but never assign directly (`import {x}; x = true`
 * is a syntax error), so tests need this setter to force the flag true
 * for the byte-identical-body proof. Production code (and Axon's flip
 * after one real run) only ever edits the literal default above.
 */
export function __setAisdkT2vEnabledForTest(v: boolean): void {
    AISDK_T2V_ENABLED = v;
}

/**
 * AISDK-2 (owner 2026-11-08): names which doorModelIds send through the aisdk sender RIGHT
 * NOW, for the grid's `sender` fact. Reads the SAME live `AISDK_T2V_ENABLED` binding the
 * submit() lane itself checks — never a frozen snapshot. NOTE this is model-grain, not
 * endpoint-grain: 'minimax-h3-max' carries BOTH t2v (aisdk when the flag is on) and i2v
 * (always native — see submit(), i2v never hits this branch) on the one modelId the grid
 * has. The grid cell is reported 'aisdk' whenever ANY of its jobs sends that way today —
 * exact per-job sender detail is a MAP.md note, not a second GridCell field.
 */
export function aisdkSenderModelIds(): string[] {
    return AISDK_T2V_ENABLED ? ['minimax-h3-max'] : [];
}

// ─── Key Validation (same format as other fal.ai manifests) ───
// ─── Error Mapping ───
function mapMinimaxH3MaxError(status: number, body?: string): MappedError {
    // FIRST: fal's content check refusing the shot is NOT a broken key/engine
    // (card AD-13) — plain sentence + kind:'content-blocked' + the raw detail.
    const blocked = falContentBlockMapping(status, body, 'MiniMax H3 Max');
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
    return {
        category: 'unknown',
        userMessage: `MiniMax H3 Max error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Endpoint Resolution ───
// i2v when a first OR last frame is supplied (h3-max i2v allows end-only); else t2v.
function resolveEndpoint(req: GenerationRequest): string {
    const vidReq = req as VideoGenerationRequest;
    if (vidReq.firstFrame || vidReq.lastFrame) {
        return 'minimax/h3-max/image-to-video';
    }
    return 'minimax/h3-max/text-to-video';
}

// ─── Resolution mapping (shared Resolution type → h3-max wire enum) ───
// VERIFIED enum: EXACTLY '480P' | '768P' | '1080P' (default 768P). '480P' is
// not expressible in the shared Resolution type. '1080p' → '1080P' (native
// top tier; unlike plain h3 whose top is 2K/4K). Anything above 1080p is loud.
function toWireResolution(res?: string): '480P' | '768P' | '1080P' {
    if (!res) return '768P';
    if (res === '480p') return '480P';
    if (res === '720p') return '768P';     // 768P is the real 720-class tier (shown as "768p" — shot-choices)
    if (res === '1080p') return '1080P';
    if (res === '1440p' || res === '4k') {
        throw new Error(
            `MiniMax H3 Max can't make sizes above its largest setting (${sizeText('fal-minimax-h3-max', 'minimax-h3-max', '1080p', '16:9')}) — the size you picked is not available. ` +
            `Pick one of its three smaller sizes (no silent downscale).`,
        );
    }
    return '768P';
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ╚══════════════════════════════════════════════════════════════════════════╝
const minimaxH3MaxVideoControls: VideoControlsDescriptor = {
    durationsSec: [5, 6, 8, 10, 12, 15],
    // Real tiers 480P/768P/1080P → shared '480p'/'720p'/'1080p'. All three ARE
    // expressible in the shared Resolution type (480p added 2026-10) — toWireResolution()
    // above already maps '480p'→'480P' correctly; this list was just never updated to
    // offer it (owner AD-check bug, 2026-11-07: 480p missing from H3 Max's sizes, and the
    // smallest size was wrongly treated as 720p/1344×768 instead of the real floor).
    resolutions: ['480p', '720p', '1080p'] as Resolution[],
    aspectRatios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
    // SHIP R-2: the image-to-video endpoint has NO aspect_ratio — a picture-started shot is the picture's shape
    // (https://fal.ai/models/minimax/h3-max/image-to-video/llms.txt, …/h3-max-turbo/image-to-video/llms.txt, 2026-11-13).
    pictureSetsShape: true,
    supportsLastFrame: true,
    supportsCameraMotion: false,
    // fal's h3-max has NO sound-off field: it always renders a native soundtrack.
    // Verified against https://fal.ai/models/minimax/h3-max/text-to-video/llms.txt
    // (input schema = prompt/duration/resolution/seed/safety/prompt_expansion_mode/
    // aspect_ratio/target_audio_url — no generate_audio). Live: sound set Off still
    // returned a clip WITH sound. So the UI must not offer an off-switch.
    audioMode: 'forced-on',
    tiers: undefined,
    constraints: [],
    notes: 'MiniMax H3 Max (fal): 5–15s, up to 1080P, first+last frame, prompt_expansion_mode (disabled|balanced|quality), optional target_audio_url (pin a soundtrack). ALWAYS makes sound — fal exposes no off-switch. Wire enum is 480P/768P/1080P.',
};

/* ─── Manifest ─── */

export const FAL_MINIMAX_H3_MAX_MANIFEST: ProviderManifest = {
    // ── Identity ──
    id: 'fal-minimax-h3-max',
    // House law: display name = the maker's official name, exactly.
    name: 'MiniMax H3 Max',
    organization: 'fal.ai',
    falEndpoints: ['minimax/h3-max/image-to-video', 'minimax/h3-max/text-to-video'],
    description: 'MiniMax H3 Max (by MiniMax) — post-trained H3, stronger prompt adherence/aesthetics, up to 1080P/15s, first+last frame, via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(340, 60%, 55%)',

    // ── Capabilities ──
    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
    priority: 2,

    // ── Resolution + Wire Verification ──
    resolutions: ['720p', '1080p'] as Resolution[],
    wireVerified: true,    // proven 2026-10-22: real in-app clip on the owner key (Klotho First)
    aggregator: true,
    aisdkSenderModelIds,

    // ── Video Controls Descriptor (UI-facing, declarative) ──
    videoControls: minimaxH3MaxVideoControls,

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
            id: 'minimax-h3-max',
            i2vShapeFromImage: true,   // i2v takes no aspect_ratio — the first frame sets the shape (fal openapi 2026-11-16)
            name: 'MiniMax H3 Max',
            sourceUrl: 'https://fal.ai/minimax-h3-max',
            checkedAt: '2026-11-24',
            technicalName: 'MiniMax H3 Max (via fal.ai)',
            costPerUnit: 0.08,   // post-promo 768p rate; promo is $0.02/s
            unit: 'per-second',
            supportedFeatures: [
                'text-to-video', 'image-to-video', 'keyframed-start-end',
                'native-audio', 'prompt-expansion', 'seed',
            ],
            supportedAspectRatios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
            // VIDEO REFS: this endpoint has no reference field; the same model takes them on its
            // Reference door (minimax/h3-max/reference-to-video) — picked through the GRID.
            referenceDoor: 'fal-minimax-h3-max-ref|minimax-h3-max',
        },
    ],

    // ── Request Transformer ──
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;

        const endpoint = resolveEndpoint(req);
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const dur = Math.max(5, Math.min(15, Math.round(durationSec)));
        const aspectRatio = vidReq.aspectRatio || (providerOptions?.aspectRatio as string | undefined) || '16:9';
        const resolution = toWireResolution(vidReq.resolution as string | undefined);

        // Every llms.txt input is a real, overridable setting:
        //  - prompt_expansion_mode: default 'balanced'; providerOptions.promptExpansionMode.
        //  - enable_safety_checker: default true; providerOptions.enableSafetyChecker.
        //  - sync_mode: default false; providerOptions.syncMode.
        //  - seed: providerOptions.seed, else random.
        // Visible choice, default OFF (owner rule 2026-10-22): promptRewrite comes from the panel.
        // Unset / 'off' / anything unknown → 'disabled' (fal's own default is balanced — leaving it
        // unset would silently rewrite). Only 'balanced' | 'quality' ask for a real rewrite.
        const pemRaw = (providerOptions?.promptRewrite ?? providerOptions?.promptExpansionMode) as string | undefined;
        const promptExpansionMode = pemRaw === 'balanced' || pemRaw === 'quality' ? pemRaw : 'disabled';

        const safety = typeof providerOptions?.enableSafetyChecker === 'boolean'
            ? providerOptions.enableSafetyChecker as boolean
            : true;

        const syncMode = typeof providerOptions?.syncMode === 'boolean'
            ? providerOptions.syncMode as boolean
            : false;

        const seed = typeof providerOptions?.seed === 'number'
            ? Math.floor(providerOptions.seed as number)
            : Math.floor(Math.random() * 2147483647);

        const body: Record<string, unknown> = {
            prompt: req.prompt || '',
            duration: dur,
            resolution,
            aspect_ratio: aspectRatio,
            prompt_expansion_mode: promptExpansionMode,
            enable_safety_checker: safety,
            sync_mode: syncMode,
            seed,
        };

        if (endpoint.endsWith('image-to-video')) {
            // i2v: first frame → image_url; optional last frame → end_image_url.
            // h3-max i2v allows an end-only (no image_url) request too.
            delete body.aspect_ratio;   // no aspect_ratio on i2v (openapi 2026-11-16) — the picture sets the shape
            if (vidReq.firstFrame) body.image_url = vidReq.firstFrame;
            if (vidReq.lastFrame) body.end_image_url = vidReq.lastFrame;
            if (!vidReq.firstFrame && !vidReq.lastFrame) {
                throw new Error('MiniMax H3 Max image-to-video needs a first or last frame image.');
            }
            // target_audio_url (i2v only): pin a soundtrack clip. Length still
            // comes from `duration` — this is not audio-to-video.
            const targetAudio = (providerOptions?.targetAudioUrl as string | undefined)
                || vidReq.audioUrl
                || vidReq.audio;
            if (targetAudio) body.target_audio_url = targetAudio;
        }

        body._endpoint = endpoint;

        return {
            url: `https://queue.fal.run/${endpoint}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    // ── Response Transformer ──
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;
        const result = raw as { video?: { url: string } };
        if (!result?.video?.url) {
            throw new Error('MiniMax H3 Max returned no video URL.');
        }
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        return {
            provider: 'fal-minimax-h3-max',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: videoCostUsd('minimax-h3-max', durationSec, resolution),
            metadata: { model: 'minimax-h3-max', durationSec, responseMode: 'async-queue' },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle ──
    // All fal queue traffic goes through fal-queue.ts (the ONE fal door) —
    // no hand-written queue.fal.run fetches here.
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = takeEndpointMarker(reqBody) || 'minimax/h3-max/text-to-video';

            if (AISDK_T2V_ENABLED && endpoint === AISDK_T2V_ENDPOINT) {
                // Spike lane (gated by AISDK_T2V_ENABLED — see comment above):
                // reqBody IS the exact wire body today's direct-fetch path
                // would POST (prompt, integer duration, resolution,
                // aspect_ratio, prompt_expansion_mode, enable_safety_checker,
                // sync_mode, seed) — forward it verbatim as providerOptions.fal
                // so @ai-sdk/fal's own passthrough (which runs LAST, after its
                // built-in field mapping — see fal-video-model.ts buildRequestBody)
                // overwrites every field it would otherwise compute itself
                // (notably `duration`, which the SDK's own top-level option
                // stringifies to "5s" — a byte mismatch we avoid entirely by
                // never setting the top-level option). Body is byte-identical.
                const prompt = typeof reqBody.prompt === 'string' ? reqBody.prompt : '';
                const { startJob: aisdkStartJob } = await loadAisdkFal();
                const { jobId: requestId, pollUrl } = await aisdkStartJob(endpoint, key, {
                    prompt,
                    providerOptions: { fal: reqBody as Record<string, string | number | boolean | null> },
                });
                console.log(`[fal-minimax-h3-max] (aisdk) Submit OK — endpoint=${endpoint}, request_id=${requestId}`);
                // IDENTITY BY ID (house law): jobId carries fal's real request id,
                // in the SAME `${requestId}|${endpoint}` shape falQueue.ts's lane
                // uses, so the existing cancel() below (which splits on '|') routes
                // an aisdk-lane cancel through the exact same falQueue door — no
                // new hand-written cancel URL/path.
                return { jobId: `${requestId}|${endpoint}`, pollUrl: `${AISDK_POLL_PREFIX}${pollUrl}` };
            }

            const queue = falQueue(key, endpoint);
            const handle = await queue.submit(reqBody);

            console.log(`[fal-minimax-h3-max] Submit OK — request_id=${handle.requestId}, endpoint=${endpoint}`);

            return {
                jobId: `${handle.requestId}|${handle.registeredEndpoint}`,
                pollUrl: `${handle.requestId}|||${handle.registeredEndpoint}|||${handle.statusUrl}|||${handle.responseUrl}`,
            };
        },

        poll: async (pollUrl: string, key: string) => {
            if (pollUrl.startsWith(AISDK_POLL_PREFIX)) {
                // Spike lane: status/result come from fal's own response_url,
                // echoed back by ai7's opaque `operation` handle — no URL
                // reconstruction needed here at all (see senders/aisdk-fal.ts).
                const inner = pollUrl.slice(AISDK_POLL_PREFIX.length);
                try {
                    const { jobStatus: aisdkJobStatus } = await loadAisdkFal();
                    return await aisdkJobStatus(inner, key);
                } catch (e) {
                    // A terminal 'error' status from jobStatus() throws loudly —
                    // this IS that failure, not a transient poll blip.
                    throw new Error(`MiniMax H3 Max (aisdk) generation failed: ${(e as Error).message}`);
                }
            }

            const [requestId, endpoint, , responseUrlFromToken] = pollUrl.split('|||');

            const queue = falQueue(key, endpoint);
            let data: Awaited<ReturnType<typeof queue.status>>;
            try {
                data = await queue.status(requestId);
            } catch (e) {
                // Transient poll blips are normal — stay not-done so the job
                // survives, but surface a persistent failure so it's observable.
                console.warn(`[fal-minimax-h3-max] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }

            const resolvedResponseUrl = data.responseUrl || responseUrlFromToken;

            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(`MiniMax H3 Max generation failed: ${data.errorDetail || 'Unknown'}`);
            }

            if (data.status === 'COMPLETED') {
                const resultUrl = data.responseUrl || resolvedResponseUrl;

                let lastErr = '';
                for (let attempt = 0; attempt < 3; attempt++) {
                    if (attempt > 0) {
                        await new Promise(r => setTimeout(r, attempt * 2000));
                    }
                    try {
                        return { done: true, result: await queue.result(requestId) };
                    } catch (e) {
                        if (e instanceof ProviderJobFailedError) throw e; // SHIP R-8: fal refused the job for good — never retried
                        lastErr = (e as Error).message;
                        console.warn(`[fal-minimax-h3-max] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                    }
                }

                throw new Error(`MiniMax H3 Max result fetch failed: ${lastErr} (url: ${resultUrl})`);
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            // jobId = `<requestId>|<endpoint registered on submit>` — cancel on
            // that SAME endpoint (the old code hardcoded text-to-video).
            const [requestId, endpoint] = jobId.split('|');
            if (!requestId || !endpoint) return;
            await falQueue(key, endpoint).cancel(requestId);
        },
    },

    // ── Cost Estimator ──
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const providerOptions = (req as unknown as Record<string, unknown>).providerOptions as Record<string, unknown> | undefined;
        const durationSec = vidReq.duration ?? (providerOptions?.durationSec as number | undefined) ?? 5;
        const resolution = vidReq.resolution as Resolution | undefined;
        const cost = videoCostUsd('minimax-h3-max', durationSec, resolution);
        return {
            min: cost,
            max: cost,
            unit: `${durationSec}s × $0.08/sec (minimax-h3-max, 768p base)`,
        };
    },

    // ── Error Mapper ──
    errorMapper: mapMinimaxH3MaxError,
};

export default FAL_MINIMAX_H3_MAX_MANIFEST;
