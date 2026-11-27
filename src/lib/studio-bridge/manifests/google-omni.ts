/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: google-omni

   Provider: Google AI (Gemini Omni Flash)
   Model: gemini-omni-1.2-flash ONLY (1.1 retires 2026-12-03 — owner: 1.2 only)
   UI name: "Gemini Omni Flash" (Google's official name for the id)

   THE one Google video dispatcher. Retargeted 2026-10-22 from the
   three now-dead Veo preview ids — `veo-3.1-generate-preview`,
   `veo-3.1-fast-generate-preview`, `veo-3.1-lite-generate-preview`
   — which Google shut down that day (ai.google.dev/gemini-api/docs/
   deprecations, Veo table, retrieved 2026-10-22). `google-veo`,
   `google-veo-fast`, `google-veo-lite` are alias-only now (old saved
   projects resolve here; they keep NO dispatchable model id).

   ── WIRE SHAPE (verified 2026-10-22) ─────────────────────────────
   Docs: https://ai.google.dev/gemini-api/docs/omni
         https://ai.google.dev/gemini-api/docs/background-execution
         https://ai.google.dev/gemini-api/docs/interactions-overview
         https://ai.google.dev/gemini-api/docs/pricing

   This is NOT Veo's `:predictLongRunning` + operation poll. Omni runs
   on the **Interactions API**:
     create:  POST https://generativelanguage.googleapis.com/v1beta/interactions
              headers: x-goog-api-key, Api-Revision: 2026-05-20
              body: { model, input, background: true,
                      response_format: { type: 'video', aspect_ratio, resolution } }
              → immediate { id, status: 'in_progress', object: 'interaction' }
     poll:    GET  https://generativelanguage.googleapis.com/v1beta/interactions/{id}
              → status in_progress | requires_action | completed | failed | cancelled
     result:  status 'completed' → video bytes as INLINE BASE64 in
              steps[].content[] where { type: 'video', mime_type: 'video/mp4', data: '<b64>' }
              (the convenience `output_video` field is SDK-only; REST exposes `steps`).

   Options the API accepts (offer ONLY these — no invented menus):
     aspect_ratio: '16:9' (default) | '9:16'        — NO 1:1 on this API
     resolution:   '360p' | '720p' (default) | '1080p' | '4k'   (1080p/4k are upscaled)
     task (generation_config.video_config.task): text_to_video | image_to_video |
                  reference_to_video | edit | extend  (inferred from prompt when unset)
   There is NO duration parameter — output is 3–10 s, the model decides
   (model page: "output video 3s–10s (360p/720p/1080p/4K, 24 FPS)"). We do
   NOT fake a 4/6/8 s menu; the panel shows the info line and the result
   records the TRUE length of the returned file.

   Pricing (paid tier only — no free Google video exists):
     "Billing is based on total output token consumption, calculated at a rate
      of 5,792 tokens per second of 720p video. Under Standard pricing, this
      equates to an effective price of approximately $0.10 per second."
      — https://ai.google.dev/gemini-api/docs/pricing (retrieved 2026-10-22)
   We estimate pre-flight at $0.10/s (720p) and record the real cost from
   the response's usage (output tokens × $17.50/1M) when present.

   BYOK: key from the user's key bag only (auth.envVar GOOGLE_AI_API_KEY),
   never process.env, never logged.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    AsyncLifecycle,
    Resolution,
    VideoControlsDescriptor,
} from '../types';
import { refsOf } from '../reference-wire';
import {
    INTERACTIONS_URL,
    interactionsHeaders,
    frameToContentPart,
    buildInteractionsInput,
    extractStepMedia,
    validateGoogleAiKey,
    mapInteractionsError,
    type InteractionsContentPart,
} from './google-interactions';
import { ProviderJobFailedError } from '../provider-job-failed';

// ─── Constants ───

/** Owner (2026-11-06): Google retires Omni 1.1 on 2026-12-03 (it auto-routes 1.1 → 1.2), so
 *  StoryTown offers ONLY Gemini Omni 1.2 Flash. A saved 1.1 pick from an old project runs 1.2 —
 *  the model's own maker retired it, same as Google does. */
const DEFAULT_MODEL = 'gemini-omni-1.2-flash';
const OMNI_MODELS = ['gemini-omni-1.2-flash'] as const;
type OmniModel = typeof OMNI_MODELS[number];
const OMNI_DISPLAY: Record<OmniModel, string> = {
    'gemini-omni-1.2-flash': 'Gemini Omni Flash', // Google's name (aistudio.google.com/docs/models/gemini-omni-flash); 1.2 is only in the id
};
/** The one Omni model. (Legacy ids — gemini-omni-1.1-flash, old Veo ids — all mean 1.2 now.) */
function omniModel(_req: GenerationRequest): OmniModel {
    return DEFAULT_MODEL;
}
const WHAT = 'Gemini Omni Flash';

// ─── Key Validation ───
// (delegated to the shared Interactions helper)
const validateOmniKey = validateGoogleAiKey;

// ─── Error Mapping ───
function mapOmniError(status: number, body?: string) {
    return mapInteractionsError(status, WHAT, body);
}

// ─── Resolution / Aspect mapping ───
// Omni accepts 360p, 720p, 1080p, 4k. Default 720p.

function formatOmniResolution(r: Resolution | string): string {
    switch (r) {
        case '4k': return '4k';
        case '1080p': return '1080p';
        case '720p': return '720p';
        case '480p': return '360p'; // nearest tier below 720p
        default: return '720p';
    }
}

/** Omni supports 16:9 (default) and 9:16 only — no 1:1/4:3 on this API. */
function formatOmniAspect(a?: string): string {
    return a === '9:16' ? '9:16' : '16:9';
}

// ─── Pricing ───
// Token-billed; Google states "≈ $0.10 per second" at 720p (Standard, paid).
// Verified 2026-10-22 against https://ai.google.dev/gemini-api/docs/pricing.
const OMNI_USD_PER_SEC_720P = 0.07; // Omni 1.2 (1.1 retired)
// Real cost = output tokens × $17.50/1M; 5,792 tokens per second of 720p.
// Gemini Omni 1.2 Flash (pricing page 2026-11-06): $12.00 / 1M video output tokens,
// same 5,792 tokens/s at 720p → "approximately $0.07 per second".
const OMNI_RATES: Record<OmniModel, { perSec720p: number; perToken: number }> = {
    'gemini-omni-1.2-flash': { perSec720p: 0.07, perToken: 12.00 / 1_000_000 },
};
const OMNI_TOKENS_PER_SEC_720P = 5792;

/** Pre-flight estimate; result cost is re-derived from the response's usage. */
function omniEstimateUsd(durationSec?: number, model: OmniModel = DEFAULT_MODEL): number {
    // No duration param exists — the model decides (3–10 s). Estimate on a
    // mid-length 8 s clip so the number is honest, never a fake menu value.
    const secs = durationSec && durationSec > 0 ? durationSec : 8;
    return +(OMNI_RATES[model].perSec720p * secs).toFixed(2);
}

// ─── Async Lifecycle (background create → GET poll) ───
// Correct project shape: submit returns the interaction id, poll reads GET
// /interactions/{id} until status is terminal, `result` = the full interaction
// JSON for responseTransformer to pull the inline base64 video out of.
const omniAsyncLifecycle: AsyncLifecycle = {
    submit: async (reqBody: Record<string, unknown>, key: string) => {
        const { _model: _, ...cleanBody } = reqBody;
        const model = (reqBody._model as string) || DEFAULT_MODEL;

        const res = await fetch(INTERACTIONS_URL, {
            method: 'POST',
            headers: interactionsHeaders(key),
            body: JSON.stringify({ ...cleanBody, model, background: true }),
        });

        if (!res.ok) {
            const err = await res.text();
            throw new Error(mapOmniError(res.status, err).userMessage);
        }

        const data = await res.json() as { id?: string; status?: string };
        if (!data.id) throw new Error('Gemini Omni Flash returned no interaction id');

        return {
            jobId: data.id,
            pollUrl: `${INTERACTIONS_URL}/${data.id}`,
        };
    },

    poll: async (pollUrl: string, key: string) => {
        let res: Response;
        try {
            res = await fetch(pollUrl, {
                headers: interactionsHeaders(key, false),
            });
        } catch {
            // Transient network error — let the dispatcher retry.
            return { done: false };
        }

        if (!res.ok) {
            // 400/401/403/404 = the key or the interaction is gone. Retrying can
            // never fix that, and a silent {done:false} would hide a dead key
            // forever. Only 429/5xx are worth another poll.
            if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) {
                const err = await res.text();
                throw new Error(mapOmniError(res.status, err).userMessage);
            }
            return { done: false };
        }

        const data = await res.json() as { status?: string; error?: { message?: string } };

        if (data.status === 'failed' || data.status === 'cancelled') {
            const why = data.error?.message || `interaction ${data.status}`;
            throw new ProviderJobFailedError(`Gemini Omni Flash generation ${data.status}: ${why}`);
        }
        if (data.status === 'completed') {
            return { done: true, result: data };
        }
        // in_progress / requires_action → keep polling.
        return { done: false };
    },

    // POST /interactions/{id}/cancel — status → cancelled.
    cancel: async (jobId: string, key: string) => {
        const res = await fetch(`${INTERACTIONS_URL}/${jobId}/cancel`, {
            method: 'POST',
            headers: interactionsHeaders(key, false),
        });
        if (!res.ok) {
            throw new Error(`Gemini Omni Flash cancel failed (${res.status})`);
        }
    },
};

/** Best-effort true length (seconds) of the returned clip from usage metadata. */
function trueDurationSec(interaction: unknown): number | undefined {
    const usage = (interaction as {
        usage?: { output_tokens?: number; total_output_tokens?: number; video_seconds?: number };
    })?.usage;
    if (!usage) return undefined;
    if (typeof usage.video_seconds === 'number' && usage.video_seconds > 0) return usage.video_seconds;
    const tokens = usage.output_tokens ?? usage.total_output_tokens;
    if (typeof tokens === 'number' && tokens > 0) {
        return +(tokens / OMNI_TOKENS_PER_SEC_720P).toFixed(1);
    }
    return undefined;
}

/** Real cost from the response's output-token usage, when present. */
function omniRealCostUsd(interaction: unknown, model: OmniModel = DEFAULT_MODEL): number | null {
    const usage = (interaction as {
        usage?: { output_tokens?: number; total_output_tokens?: number };
    })?.usage;
    const tokens = usage?.output_tokens ?? usage?.total_output_tokens;
    if (typeof tokens === 'number' && tokens > 0) {
        return +(tokens * OMNI_RATES[model].perToken).toFixed(4);
    }
    return null;
}

// ─── Video Controls Descriptor (UI-facing, DECLARATIVE) ───
// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  VIDEO CONTROLS — Gemini Omni Flash (gemini-omni-1.1-flash).               ║
// ║  Values verified 2026-10-22 against ai.google.dev/gemini-api/docs/omni.    ║
// ║  Read-only summary; changes NO wire behaviour (requestTransformer = truth).║
// ╚══════════════════════════════════════════════════════════════════════════╝
const omniVideoControls: VideoControlsDescriptor = {
    // NO duration parameter exists on the Interactions API — output is 3–10 s and
    // the model decides. 'auto' is the honest description (the panel shows the
    // info line, not a fake 4/6/8 menu); the TRUE length is recorded from the result.
    durationsSec: ['auto'],

    // Verified: 360p, 720p (default), 1080p, 4k (1080p/4k upscaled).
    resolutions: ['720p', '1080p', '4k'] as Resolution[],

    // Verified: 16:9 (default) and 9:16 only — NO 1:1 on this API.
    aspectRatios: ['16:9', '9:16'],

    // Verified: 24 FPS fixed.
    fps: [24],

    // Verified: first+last frame interpolation IS supported (two images + prompt).
    supportsLastFrame: true,

    // Verified: no camera-motion API param (prompt text only) → HIDE the row.
    supportsCameraMotion: false,

    // Verified: Omni generates a video WITH audio (text-to-video "generates a video
    // with audio"); there is no documented off-switch → treat as forced-on.
    audioMode: 'forced-on',

    // Verified: one model id only — no distinct fast/lite tiers on the Gemini API.
    tiers: undefined,

    notes: 'Gemini Omni Flash: 3–10 s (the model decides), 360p/720p/1080p/4K, 24fps, 16:9 or 9:16, audio always on. No duration or camera-motion parameter.',
};

// ─── The Manifest ───

export const googleOmniManifest: ProviderManifest = {
    id: 'google-omni',
    name: 'Google AI · Gemini Omni Flash',
    organization: 'Google',
    description: 'Google Gemini Omni Flash video generation + editing via the Interactions API. Async background submit/poll lifecycle; video returned inline (base64).',

    billingUrl: 'https://console.cloud.google.com/billing',
    brandColor: 'hsl(210, 70%, 50%)',

    // Surface 1: Capabilities
    capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end'],
    priority: 1, // Highest priority cloud video provider (was the Veo manifests)
    freeTierFallback: null, // No free Google video exists — guide, don't downgrade

    // Verified 2026-10-22: 360p/720p/1080p/4k.
    resolutions: ['720p', '1080p', '4k'] as Resolution[],
    resolutionFormat: formatOmniResolution,
    wireVerified: true, // PROVEN 2026-11-06 (Axon S5): Google key only — Gemini Omni Flash, real 10s 720p video with audio, 48s // newly retargeted — unverified until a live generation proves it

    // Surface 1b: Video Controls Descriptor (UI-facing, declarative)
    videoControls: omniVideoControls,

    // Surface 2: Auth
    auth: {
        type: 'apiKey',
        envVar: 'GOOGLE_AI_API_KEY',
        clientField: 'googleKey',
        signupUrl: 'https://aistudio.google.com/app/apikey',
        validate: validateOmniKey,
        // Interactions API auth: x-goog-api-key header (NOT ?key= query param).
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'x-goog-api-key': key },
        }),
    },

    // Surface 3: Models
    models: [
        {
            // Same Interactions API + Google key; up to 15 s, native audio (pricing page 2026-11-06).
            id: 'gemini-omni-1.2-flash',
            name: 'Gemini Omni Flash',
            sourceUrl: 'https://aistudio.google.com/docs/models/gemini-omni-flash',
            checkedAt: '2026-11-24',
            technicalName: 'gemini-omni-1.2-flash',
            costPerUnit: 0.07,
            unit: 'per-second',
            supportedFeatures: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'editing', 'extension', '720p', '1080p', '4k'],
            // VIDEO REFS: "up to 6 reference images per request (up to 3 images per character for up to
            // 2 characters)" — extra image parts in `input`, roles said in plain words (docs: no control tags).
            // The start frame is counted in the 6 (framesCount) — the docs don't say it isn't.
            referenceImages: {
                field: 'input (image parts)',
                max: 6,
                framesCount: true,
                jobs: ['text-to-video', 'image-to-video'],
                sourceUrl: 'https://ai.google.dev/gemini-api/docs/omni#subject-reference',
            },
        },
    ],

    // Surface 4: Request Transformer
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;

        // No duration parameter exists — the model decides (3–10 s). We never
        // send a durationSeconds field (the API would reject/ignore it).
        const body: Record<string, unknown> = {
            // `input` is built in submit() once frames are inlined; keep the prompt
            // here as the text-only default.
            input: req.prompt,
            response_format: {
                type: 'video',
                aspect_ratio: formatOmniAspect(req.aspectRatio),
                resolution: formatOmniResolution(vidReq.resolution || '720p'),
            },
            // Internal markers for asyncLifecycle.submit (stripped there).
            _model: omniModel(req),   // the PICKED Omni model reaches the request body
        };
        if (vidReq.firstFrame) body._firstFrame = vidReq.firstFrame;
        if (vidReq.lastFrame) body._lastFrame = vidReq.lastFrame;
        // VIDEO REFS: pictures ride as image parts after the frames; the words say which is which.
        const frames = (vidReq.firstFrame ? 1 : 0) + (vidReq.lastFrame ? 1 : 0);
        const refs = refsOf(vidReq, 'Gemini Omni Flash', 6 - frames);
        if (refs.length) {
            body._refs = refs.map(r => r.url);
            const roles = refs.map((r, i) => `picture ${frames + i + 1} is ${r.role === 'wardrobe' ? `the wardrobe ${r.label.replace(/\s+—\s+wardrobe$/, '')} wears` : r.label}`);
            body.input = `${req.prompt} (Reference pictures${frames ? ', after the start frame' : ''}: ${roles.join('; ')}. Keep their faces and clothes the same.)`;
        }

        return {
            // Interactions API create endpoint (NOT Veo's :predictLongRunning).
            url: INTERACTIONS_URL,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        };
    },

    // Surface 5: Response Transformer — read the inline base64 video from steps[].
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;

        const video = extractStepMedia(raw, 'video');
        if (!video) {
            // Loud — never a silent success. Surface any error/refusal text if present.
            const errMsg = (raw as { error?: { message?: string } })?.error?.message;
            throw new Error(
                errMsg
                    ? `Gemini Omni Flash refused: ${errMsg}`
                    : 'Gemini Omni Flash completed but returned no video data',
            );
        }

        const dataUri = `data:${video.mime};base64,${video.b64}`;
        const model = omniModel(req);
        const realCost = omniRealCostUsd(raw, model);
        const trueSec = trueDurationSec(raw);

        return {
            provider: 'google-omni',
            capability: req.capability,
            // Inline base64 — no fetchable URL. The client (routeVideo) downloads
            // these bytes server-side and re-hosts via hostVideo → signed https URL;
            // never a blob: as the durable value.
            outputUrl: dataUri,
            outputBase64: video.b64,
            cdnUrl: undefined,
            cost: realCost ?? omniEstimateUsd(vidReq.duration, model),
            metadata: {
                model,
                modelDisplayName: OMNI_DISPLAY[model],
                // Records the TRUE length of the returned file (never the request's wish).
                durationSec: trueSec ?? undefined,
                resolution: formatOmniResolution(vidReq.resolution || '720p'),
                aspectRatio: formatOmniAspect(req.aspectRatio),
                responseMode: 'inline-base64',
                mimeType: video.mime,
            },
        };
    },

    // Surface 6: Async Lifecycle — background create → poll → inline result.
    asyncLifecycle: {
        ...omniAsyncLifecycle,
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            // Inline frames as content parts in order [first, last, text].
            const parts: InteractionsContentPart[] = [];

            const firstFrame = reqBody._firstFrame as string | undefined;
            if (firstFrame) {
                const part = await frameToContentPart(firstFrame, 'image/png', 'the start frame for Gemini Omni Flash');
                if (part) parts.push(part);
            }
            const lastFrame = reqBody._lastFrame as string | undefined;
            if (lastFrame) {
                const part = await frameToContentPart(lastFrame, 'image/png', 'the end frame for Gemini Omni Flash');
                if (part) parts.push(part);
            }

            const refs = (reqBody._refs as string[] | undefined) ?? [];
            for (const [i, ref] of refs.entries()) {
                const part = await frameToContentPart(ref, 'image/png', `reference picture ${i + 1} for Gemini Omni Flash`);
                if (part) parts.push(part);
            }

            const prompt = typeof reqBody.input === 'string' ? reqBody.input : '';
            reqBody.input = buildInteractionsInput(prompt, parts);
            delete reqBody._firstFrame;
            delete reqBody._lastFrame;
            delete reqBody._refs;

            return omniAsyncLifecycle.submit(reqBody, key);
        },
        poll: omniAsyncLifecycle.poll,
        cancel: omniAsyncLifecycle.cancel,
    },

    // Surface 7: Cost Estimator — token-billed; ≈$0.10/s at 720p (Standard, paid).
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const secs = vidReq.duration && vidReq.duration > 0 ? vidReq.duration : 8;
        const model = omniModel(req);
        const rate = OMNI_RATES[model].perSec720p;
        const cost = omniEstimateUsd(secs, model);
        return {
            min: cost,
            max: +(rate * (model === 'gemini-omni-1.2-flash' ? 15 : 10)).toFixed(2), // 1.1 up to 10 s, 1.2 up to 15 s
            unit: `≈$${rate.toFixed(2)}/sec × ${secs}s (${OMNI_DISPLAY[model]}, 720p)`,
        };
    },

    // Surface 8: Error Mapper
    errorMapper: mapOmniError,
};
