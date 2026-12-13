/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: runway

   Provider: Runway ML
   Capabilities: text-to-video, image-to-video, video-to-video
   Auth: API key (RUNWAY_API_KEY)
   Pricing (credits-based, $0.01/credit) — verified 2026-07-14 vs docs.dev.runwayml.com:
     - gen4_turbo:  5 credits/sec = $0.05/sec (speed)
     - gen4.5:     12 credits/sec = $0.12/sec (standard/quality)
     - aleph2:     28 credits/sec = $0.28/sec, 56-credit ($0.56) minimum per
                   generation — Reimagine: in-context video EDIT (keep the
                   performance/motion, change actor/set/environment). Verified
                   2026-10-19 vs docs.dev.runwayml.com/guides/pricing/. Model id
                   `gen4_aleph` was retired 2026-07-30 in favor of `aleph2`.
   gen3a_turbo removed — deprecated, sunset 2026-07-30.

   First manifest to use asyncLifecycle (submit → poll → cancel).
   Runway always returns JSON, never binary.

   Extracted from: src/lib/ai/video-router.ts lines 444-508 ('runway-gen4')
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
    AsyncLifecycle,
    Resolution,
    VideoControlsDescriptor,
    CardSetting,
} from '../types';
import { applyCardSettings } from '../card-settings';
import { ProviderJobFailedError } from '../provider-job-failed';

// ─── Constants ───

const RUNWAY_BASE_URL = 'https://api.dev.runwayml.com/v1';
const RUNWAY_API_VERSION = '2024-11-06';

// ─── Size Mapping ───
// Runway uses pixel ratio strings, not named resolutions
function mapRatio(aspectRatio?: string): string {
    switch (aspectRatio) {
        case '9:16': return '720:1280';
        case '1:1':  return '960:960';
        case '4:3':  return '960:720';
        case '16:9':
        default:     return '1280:720';
    }
}

// ─── Card settings (CHANGE-CARDS-SETTINGS, owner GO 2026-12-09) ───
// Runway's own fields, names / values verbatim (research/change-cards-mockup/maker-docs/runway-aleph-2.md and
// runway-act-two.md, read 2026-12-09 from docs.dev.runwayml.com/api.md). Door-owned: the clip / character / prompt,
// Aleph's timed `keyframes` (Guide Frames, providerOptions.keyframes), the deprecated `ratio`, and Aleph's
// `outputFormat` / `proresProfile` (mp4 only: a card shows a playable clip and the non-mp4 surcharge isn't priced).
const PUBLIC_FIGURES: CardSetting = {
    kind: 'choice', key: 'publicFigureThreshold', label: 'Public figures', sendAs: 'contentModeration.publicFigureThreshold', advanced: true,
    choices: [{ value: 'auto', label: 'Model decides' }, { value: 'low', label: 'Less strict' }],
};
const RUNWAY_SEED: CardSetting = { kind: 'number', key: 'seed', label: 'Seed', sendAs: 'seed', integer: true, advanced: true };
const ALEPH2_SETTINGS: CardSetting[] = [
    { kind: 'choice', key: 'targetAspectRatio', label: 'Expand to shape', sendAs: 'targetAspectRatio',
        choices: ['16:9', '4:3', '3:2', '1:1', '2:3', '3:4', '9:16', '21:9'].map((v) => ({ value: v, label: v })) },
    RUNWAY_SEED, PUBLIC_FIGURES,
];
const ACT_TWO_SETTINGS: CardSetting[] = [
    { kind: 'choice', key: 'bodyControl', label: 'Body moves too', sendAs: 'bodyControl',
        choices: [{ value: true, label: 'On' }, { value: false, label: 'Off (face only)' }] },
    { kind: 'slider', key: 'expressionIntensity', label: 'Expression strength', sendAs: 'expressionIntensity', min: 1, max: 5, step: 1, def: 3 },
    { kind: 'choice', key: 'ratio', label: 'Size', sendAs: 'ratio',
        choices: ['1280:720', '720:1280', '960:960', '1104:832', '832:1104', '1584:672'].map((v) => ({ value: v, label: v.replace(':', ' × ') })) },
    RUNWAY_SEED, PUBLIC_FIGURES,
];

// ─── Model Pricing ───
// Credits-based: 1 credit = $0.01. Verified 2026-07-14 against docs.dev.runwayml.com.
// BYOK: user's own-key cost at zero margin — keep exact.
const MODEL_COST_PER_SEC: Record<string, number> = {
    'gen4_turbo': 0.05,   // 5 credits/sec  (speed)
    'gen4.5':     0.12,   // 12 credits/sec (standard/quality)
    // Aleph 2.0 — in-context video EDIT model (Reimagine: keep performance, change
    // actor/set/environment while preserving untouched motion). 28 credits/sec,
    // 56-credit ($0.56) minimum per generation. Verified 2026-10-19 vs
    // docs.dev.runwayml.com/guides/pricing/ + docs.dev.runwayml.com/guides/models/.
    // model id on the wire is 'aleph2' (gen4_aleph was retired 2026-07-30).
    'aleph2':     0.28,
    // Act-Two (character performance): "act_two: 5 credits per second" — docs.dev.runwayml.com/guides/pricing/
    // (read 2026-11-11), billed on the reference (driving) clip's seconds.
    'act-two':    0.05,
};

// Aleph 2.0 charges a 56-credit ($0.56) floor per generation regardless of duration.
const ALEPH2_MIN_COST_USD = 0.56;

function costPerSec(modelId: string): number {
    return MODEL_COST_PER_SEC[modelId] ?? 0.12;
}

// ─── Key Validation ───
async function validateRunwayKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 8) {
        return { ok: false, reason: 'Key too short' };
    }
    try {
        // Runway doesn't have a lightweight validation endpoint.
        // Hit the tasks list with a limit of 1.
        const res = await fetch(`${RUNWAY_BASE_URL}/tasks?limit=1`, {
            headers: {
                'Authorization': `Bearer ${key}`,
                'X-Runway-Version': RUNWAY_API_VERSION,
            },
        });
        if (res.status === 401 || res.status === 403) {
            return { ok: false, reason: 'Invalid or expired Runway API key' };
        }
        return { ok: true };
    } catch {
        if (key.length > 20) {
            return { ok: true, reason: 'Network error during validation, accepted by format' };
        }
        return { ok: false, reason: 'Network error during validation' };
    }
}

// ─── Error Mapping ───
function mapRunwayError(status: number, body?: string): MappedError {
    const bodyLower = (body || '').toLowerCase();

    if (status === 401 || status === 403) {
        return {
            category: 'auth_failed',
            userMessage: 'Runway API key is invalid or expired. Check Settings.',
            retryable: false,
        };
    }
    if (status === 429) {
        return {
            category: 'rate_limited',
            userMessage: 'Runway rate limit reached. Wait and retry.',
            retryable: true,
        };
    }
    if (status === 402 || bodyLower.includes('credit') || bodyLower.includes('insufficient') || bodyLower.includes('billing')) {
        return {
            category: 'insufficient_credits',
            userMessage: 'Insufficient Runway credits. Add credits at runway.com.',
            retryable: false,
        };
    }
    if (bodyLower.includes('content') && (bodyLower.includes('policy') || bodyLower.includes('safety') || bodyLower.includes('moderation'))) {
        return {
            category: 'content_filtered',
            userMessage: 'Runway content moderation triggered. Revise the prompt.',
            retryable: false,
        };
    }
    if (status === 422 || bodyLower.includes('invalid') || bodyLower.includes('validation')) {
        return {
            category: 'invalid_request',
            userMessage: `Runway rejected the request: ${(body || 'validation error').slice(0, 150)}`,
            retryable: false,
        };
    }
    return {
        category: 'unknown',
        userMessage: `Runway error (${status}): ${(body || 'Unknown error').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Async Lifecycle ───
// Runway uses a submit → poll → result pattern.
// Submit returns a task ID, poll checks task status.
const runwayAsyncLifecycle: AsyncLifecycle = {
    submit: async (reqBody: Record<string, unknown>, key: string) => {
        // Determine endpoint from the body shape
        // The requestTransformer marks the endpoint in the body
        const endpoint = (reqBody._endpoint as string) || '/text_to_video';
        // Remove internal marker before sending
        const { _endpoint: _, ...cleanBody } = reqBody;
        // CHANGE-CARDS-SEND-CLIP (live 2026-12-08): Runway fetches the clip by https — a data-URI clip is put on our own
        // short-lived signed link first, the SAME hosting fal-seedvr's submit uses (host-frame hostMedia).
        const host = async (v: unknown): Promise<unknown> => {
            if (typeof v !== 'string' || !v.startsWith('data:')) return v;
            try { return await (await import('@/lib/ai/host-frame')).hostMedia(v); } catch (e) {
                throw new Error(`Couldn't send the clip to Runway: ${e instanceof Error ? e.message : String(e)}. Nothing was spent.`);
            }
        };
        if (cleanBody.videoUri) cleanBody.videoUri = await host(cleanBody.videoUri);
        const ref = cleanBody.reference as { uri?: unknown } | undefined;
        if (ref?.uri) cleanBody.reference = { ...ref, uri: await host(ref.uri) };

        const res = await fetch(`${RUNWAY_BASE_URL}${endpoint}`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${key}`,
                'Content-Type': 'application/json',
                'X-Runway-Version': RUNWAY_API_VERSION,
            },
            body: JSON.stringify(cleanBody),
        });

        if (!res.ok) {
            const err = await res.text();
            const mapped = mapRunwayError(res.status, err);
            throw new Error(mapped.userMessage);
        }

        const data = await res.json() as { id: string };
        if (!data.id) throw new Error('Runway returned no task ID');

        return {
            jobId: data.id,
            pollUrl: `${RUNWAY_BASE_URL}/tasks/${data.id}`,
        };
    },

    poll: async (pollUrl: string, key: string) => {
        const res = await fetch(pollUrl, {
            headers: {
                'Authorization': `Bearer ${key}`,
                'X-Runway-Version': RUNWAY_API_VERSION,
            },
        });

        if (!res.ok) {
            // Don't throw on poll errors — let the dispatcher retry
            return { done: false };
        }

        const data = await res.json() as {
            status: string;
            output?: Record<string, string[]> | string[];
            failure?: string;
        };

        if (data.status === 'SUCCEEDED') {
            return { done: true, result: data };
        }
        if (data.status === 'FAILED') {
            throw new ProviderJobFailedError(`Runway generation failed: ${data.failure || 'Unknown error'}`);
        }

        // Still running (PENDING, THROTTLED, RUNNING)
        return { done: false };
    },

    cancel: async (jobId: string, key: string) => {
        await fetch(`${RUNWAY_BASE_URL}/tasks/${jobId}/cancel`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${key}`,
                'X-Runway-Version': RUNWAY_API_VERSION,
            },
        }).catch(() => {}); // Best-effort cancellation
    },
};

// ─── The Manifest ───

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ║  AXON-VERIFIED against dev.runwayml.com 2026-09.                           ║
// ║  Read-only summary; changes NO wire behaviour (requestTransformer = truth).║
// ╚══════════════════════════════════════════════════════════════════════════╝
const runwayVideoControls: VideoControlsDescriptor = {
    // gen4_turbo / gen4.5: 2–10 whole seconds. aleph2 (video edit): 2–30 whole
    // seconds — the requestTransformer does not clamp per-model, so the UI
    // should cap at the selected model's limit.
    durationsSec: [2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 25, 30],

    // Real pixels (owner rule 2026-11-06): the wire always sends 1280:720 / 720:1280 / 960:960, so a
    // "1080p" pick made 1280×720 — a lie. Only the size Runway really makes is offered.
    resolutions: ['720p'] as Resolution[],

    // Human labels; the requestTransformer maps these to fixed pixel dims via mapRatio().
    aspectRatios: ['16:9', '9:16', '1:1'],

    // gen4.5 exposes fps 24 or 25.
    fps: [24, 25],

    // Runway Gen-4 I2V is first-frame only (no end_image_url on the wire).
    supportsLastFrame: false,

    // No camera-motion API enum here (motion-brush is not an API param) → hide the row.
    supportsCameraMotion: false,

    // Runway output is SILENT — no native audio → UI must NOT show an audio toggle.
    audioMode: 'none',

    tiers: undefined,

    constraints: [],

    notes: 'Runway Gen-4 (native API): 2–10s, 720p/1080p, silent video (no native audio); aspect via fixed pixel dims; first-frame I2V. Aleph 2.0 (video edit, model=aleph2): 2–30s source clip in, up to 1080p out, silent (no audio pass-through), up to 5 timed keyframe images for image-level edit control.',
};

export const runwayManifest: ProviderManifest = {
    id: 'runway',
    name: 'Runway · Gen-3/4',
    organization: 'Runway',
    description: 'Runway Gen-4 Turbo and Gen-4.5 via the Runway API. Submit/poll async lifecycle.',

    billingUrl: 'https://app.runwayml.com/billing',
    brandColor: 'hsl(200, 60%, 50%)',

    // Surface 1: Capabilities
    capabilities: ['text-to-video', 'image-to-video', 'video-to-video'],
    priority: 3, // Behind local (0), Veo (1), LTX-direct (2)

    // M3.3: Resolution + Wire Verification
    resolutions: ['720p'],   // 1080p removed: it sent 1280:720 anyway (real pixels, 2026-11-06)
    wireVerified: true, // PROVEN 2026-11-06 (Axon S7b): Runway key only — Gen-4.5 4s 720p (77s) + Aleph 2.0 edit of a 2s clip (57s), real video

    // ── Video Controls Descriptor (UI-facing, declarative) ──
    videoControls: runwayVideoControls,

    // Surface 2: Auth
    auth: {
        type: 'apiKey',
        envVar: 'RUNWAY_API_KEY',
        clientField: 'runwayKey',
        signupUrl: 'https://runway.com',
        validate: validateRunwayKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: {
                ...headers,
                'Authorization': `Bearer ${key}`,
                'X-Runway-Version': RUNWAY_API_VERSION,
            },
        }),
    },

    // Surface 3: Models  (1 credit = $0.01 USD, verified 2026-07-14)
    models: [
        {
            id: 'gen4_turbo',
            capabilities: ['image-to-video'], // maker docs: docs.dev.runwayml.com/guides/models (checked 2026-11-07)
            name: 'Gen-4 Turbo',
            sourceUrl: 'https://docs.dev.runwayml.com/guides/models/',
            checkedAt: '2026-11-24',
            costPerUnit: 0.05,    // 5 credits/sec
            unit: 'per-second',
            supportedFeatures: ['fast-generation'],
        },
        {
            id: 'gen4.5',
            capabilities: ['text-to-video', 'image-to-video'], // maker docs: docs.dev.runwayml.com/guides/models (checked 2026-11-07)
            name: 'Gen-4.5',
            sourceUrl: 'https://docs.dev.runwayml.com/guides/models/',
            checkedAt: '2026-11-24',
            costPerUnit: 0.12,    // 12 credits/sec
            unit: 'per-second',
            supportedFeatures: ['latest', 'high-quality'],
        },
        {
            id: 'aleph2',
            // CHANGE-CARDS-SETTINGS (2026-12-09): + the Change it cards it does, per Runway's Aleph 2.0 docs (restyle, relight,
            // backgrounds, add/remove things, VFX — research/change-cards-mockup/maker-docs/runway-aleph-2.md).
            capabilities: ['video-to-video', 'color-grade', 'restyle-video', 'relight-video', 'background-video', 'region-edit-video', 'vfx-video'], // TOOLS-C3 (2026-11-07): also the 'grade' job — prompt-driven re-look re-creates the picture, reuses this cell (maker docs: docs.dev.runwayml.com/guides/models, checked 2026-11-07)
            name: 'Aleph 2.0 (video edit)',
            sourceUrl: 'https://docs.dev.runwayml.com/guides/models/',
            checkedAt: '2026-11-24',
            technicalName: 'aleph2 — POST /v1/video_to_video',
            costPerUnit: 0.28,    // 28 credits/sec, 56-credit ($0.56) minimum per generation
            unit: 'per-second',
            supportedFeatures: ['video-to-video', 'reimagine', 'keyframe-guided-edit', 'up-to-30s'],
            cardSettings: ALEPH2_SETTINGS,
        },
        // Act-Two — Runway's character-performance endpoint (driving video + character picture → the character
        // performs it), distinct from Aleph 2.0 (plain restyle). VIDEO-GRID (2026-11-11): sent by THIS manifest
        // (POST /v1/character_performance, model 'act_two') through route() — the perf router's old direct call
        // (POST /v1/act-two) is gone.
        {
            id: 'act-two',
            capabilities: ['performance-transfer', 'reimagine-performance'], // face + body (maker-docs/runway-act-two.md)
            name: 'Act-Two',
            sourceUrl: 'https://docs.dev.runwayml.com/guides/models/',
            checkedAt: '2026-11-24',
            technicalName: 'act_two — POST /v1/character_performance',
            // "act_two: 5 credits per second", $0.01/credit — docs.dev.runwayml.com/guides/pricing/ (read 2026-11-11).
            costPerUnit: 0.05,
            unit: 'per-second',
            supportedFeatures: ['performance-transfer', 'driving-video', 'character-image'],
            cardSettings: ACT_TWO_SETTINGS,
            ownProofOnly: true, // wire new 2026-11-11, never run — the door's wireVerified never covers it
        },
    ],

    // Surface 4: Request Transformer
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;
        const modelId = req.providerOptions?.model as string || 'gen4_turbo';

        // Act-Two (performance transfer): character picture + driving (reference) video. Fields per Runway's
        // "Control a character" API (POST /v1/character_performance): model act_two, character {type,uri},
        // reference {type:'video',uri}, bodyControl, expressionIntensity, ratio. As long as the driving clip.
        if (modelId === 'act-two' || (req.capability as string) === 'performance-transfer') {
            if (modelId !== 'act-two') throw new Error(`Runway ${modelId} can't do a performance transfer — only Act-Two can. Nothing was sent.`);
            if (!vidReq.sourceVideo) throw new Error('Runway Act-Two needs the performance (driving) video.');
            if (!vidReq.firstFrame) throw new Error('Runway Act-Two needs a character picture to perform it.');
            const ab: Record<string, unknown> = {
                model: 'act_two',
                character: { type: 'image', uri: vidReq.firstFrame },
                reference: { type: 'video', uri: vidReq.sourceVideo },
                bodyControl: req.providerOptions?.gestureControl !== false,
                expressionIntensity: 3,
                ratio: mapRatio(req.aspectRatio),
                _endpoint: '/character_performance',
            };
            // A card run: the card owns bodyControl / expressionIntensity / ratio (unset = Runway's own default).
            const card = req.providerOptions?.cardSettings;
            if (card) { delete ab.bodyControl; delete ab.expressionIntensity; delete ab.ratio; }
            applyCardSettings(ab, 'Runway Act-Two', ACT_TWO_SETTINGS, card);
            return { url: `${RUNWAY_BASE_URL}/character_performance`, method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Runway-Version': RUNWAY_API_VERSION }, body: ab };
        }

        let endpoint: string;
        const body: Record<string, unknown> = {
            model: modelId,
            ratio: mapRatio(req.aspectRatio),
        };
        // Real run 2026-11-06 (Axon): /video_to_video rejects `duration` ("Unrecognized key") —
        // an edit is as long as the source clip. Only generation takes a length.
        if (req.capability !== 'video-to-video') body.duration = Math.round(vidReq.duration || 5); // must be integer

        if (req.capability === 'text-to-video') {
            endpoint = '/text_to_video';
            body.promptText = req.prompt;
        } else if (req.capability === 'image-to-video') {
            endpoint = '/image_to_video';
            body.promptText = req.prompt;
            body.promptImage = vidReq.firstFrame;
        } else {
            // video-to-video
            if (!vidReq.sourceVideo) {
                throw new Error('Runway video-to-video needs the clip to edit (no source video was sent).');
            }
            endpoint = '/video_to_video';
            body.promptText = req.prompt;
            // Runway's field is `videoUri` on /v1/video_to_video, not `video`.
            body.videoUri = vidReq.sourceVideo;
            // Aleph 2.0 accepts up to 5 timed keyframe images for image-level edit
            // control. Optional — pass through only when the caller supplied one.
            const keyframes = req.providerOptions?.keyframes as Array<{ uri: string; seconds?: number }> | undefined;
            if (modelId === 'aleph2' && keyframes?.length) {
                body.keyframes = keyframes.slice(0, 5);
            }
            if (modelId === 'aleph2') applyCardSettings(body, 'Runway Aleph 2.0', ALEPH2_SETTINGS, req.providerOptions?.cardSettings);
        }

        // Internal marker: tells asyncLifecycle.submit which endpoint to hit
        body._endpoint = endpoint;

        return {
            // URL is used for sync path — async path extracts endpoint from body
            url: `${RUNWAY_BASE_URL}${endpoint}`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Runway-Version': RUNWAY_API_VERSION,
            },
            body,
        };
    },

    // Surface 5: Response Transformer
    // Runway returns JSON with { status, output: { "uuid": ["url"] } }
    // Output is a UUID-keyed map of arrays — extract the first URL from any node.
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const vidReq = req as VideoGenerationRequest;
        const data = raw as {
            status: string;
            output?: Record<string, string[]> | string[];
            failure?: string;
        };

        if (data.status === 'FAILED') {
            throw new ProviderJobFailedError(`Runway generation failed: ${data.failure || 'Unknown error'}`);
        }

        // Handle both old format (string[]) and new format (Record<uuid, string[]>)
        let videoUrl: string | undefined;
        if (Array.isArray(data.output)) {
            // Legacy: output: ["url1", "url2"]
            videoUrl = data.output[0];
        } else if (data.output && typeof data.output === 'object') {
            // Current: output: { "uuid": ["url1"] }
            const firstNodeUrls = Object.values(data.output)[0];
            videoUrl = firstNodeUrls?.[0];
        }

        if (!videoUrl) {
            throw new Error('Runway returned no output video URL');
        }

        const modelId = req.providerOptions?.model as string || 'gen4_turbo';
        const duration = vidReq.duration || 5;
        let cost = duration * costPerSec(modelId);
        if (modelId === 'aleph2' && cost < ALEPH2_MIN_COST_USD) cost = ALEPH2_MIN_COST_USD;

        return {
            provider: 'runway',
            capability: req.capability,
            outputUrl: videoUrl,
            cost,
            metadata: {
                model: modelId,
                durationSec: duration,
                resolution: '720p',
                responseMode: 'async-poll',
            },
        };
    },

    // Surface 5b: Response Type
    // Runway always returns JSON (no binary path)
    // responseType defaults to 'json' (omitted)

    // Surface 6: Async Lifecycle
    asyncLifecycle: runwayAsyncLifecycle,

    // Surface 7: Cost Estimator
    // Pricing: credits × $0.01/credit (verified 2026-04-29 against docs.dev.runwayml.com)
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const duration = vidReq.duration || 5;
        const modelId = req.providerOptions?.model as string || 'gen4_turbo';
        const perSec = costPerSec(modelId);
        let cost = duration * perSec;
        let unit = `${duration}s × $${perSec.toFixed(2)}/sec (${modelId})`;
        if (modelId === 'aleph2' && cost < ALEPH2_MIN_COST_USD) {
            cost = ALEPH2_MIN_COST_USD;
            unit = `${duration}s × $${perSec.toFixed(2)}/sec, $${ALEPH2_MIN_COST_USD.toFixed(2)} minimum (aleph2)`;
        }

        return {
            min: cost,
            max: cost,
            unit,
        };
    },

    // Surface 8: Error Mapper
    errorMapper: mapRunwayError,
};
