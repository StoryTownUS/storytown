/* ═══════════════════════════════════════════════════════════════
   fal-kling-o3-edit.ts — Kling O3 Edit (video-to-video) Studio Bridge manifest.

   Provider:  fal.ai (Kuaishou Kling O3 video edit, 3 tiers)
   Key:       FAL_KEY
   Capability: video-to-video (Reimagine — keep the source performance/motion,
   change actor/set/environment via prompt + optional reference images).

   AXON-NOTE: this is the "Kling O3 edit" engine from t_2ff49b9b. It is a
   SEPARATE model family from fal-kling.ts (Kling v2.6 Pro t2v/i2v/keyframed) —
   do not merge; the wire shapes, pricing and capability are unrelated.

   Reuses the proven fal async-queue submit/poll lifecycle and the
   'Authorization: Key ***' injectAuth shared by all fal manifests.
   Structural template: fal-kling.ts.

   Three tiers (queue.fal.run), schema fetched live 2026-10-19 via:
     https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/kling-video/o3/<tier>/video-to-video/edit
   (zero-cost schema fetch — no generation was run):
     1. fal-ai/kling-video/o3/standard/video-to-video/edit — $0.126/sec
     2. fal-ai/kling-video/o3/pro/video-to-video/edit      — $0.168/sec
     3. fal-ai/kling-video/o3/4k/video-to-video/edit       — $0.42/sec

   AXON-VERIFIED SPECS (official fal.ai OpenAPI schema + model pages, 2026-10-19):
     - Required: prompt (string, maxLength 2500), video_url.
     - video_url: .mp4/.mov only, 3–15.05s duration, 720–3840px resolution,
       max 200MB, 23–60 FPS. ⚠ Shorter/longer source clips WILL be rejected by
       fal — this is the real wire limit (the task body's "2–30s" range is
       Kling 4.0's number, not O3's; see fal-kling-video-edit NOTE below).
     - image_urls: optional reference images for style/appearance, @Image1 etc.
     - elements: optional array of {frontal_image_url, reference_image_urls}
       character/object refs, @Element1 etc. Max 4 total (elements + images)
       when video is present.
     - keep_audio: boolean, DEFAULT TRUE — keeps the original audio from the
       reference video unless explicitly disabled. This is the "keeps the
       audio?" answer for Kling O3 Edit: ✅ yes, by default.
     - shot_type: const 'customize' (always sent, not user-configurable).
     - Output: { video: { url, content_type, file_size, file_name } }.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
    VideoControlsDescriptor,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { videoCostUsd } from '../video-pricing';
import { ProviderJobFailedError } from '../provider-job-failed';
import { refsOf } from '../reference-wire';
import type { ReferenceImageSpec, Capability, CardSetting } from '../types';
import { applyCardSettings } from '../card-settings';

/** VIDEO REFS: image_urls, at most 4 total (elements + images) when a source video is present. */
const O3_REFS: ReferenceImageSpec = {
    field: 'image_urls',
    max: 4,
    jobs: ['video-to-video'],
    sourceUrl: 'https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/kling-video/o3/pro/video-to-video/edit',
};

/** CHANGE-CARDS-SETTINGS (2026-12-09): the edit tiers' OWN jobs = the door's ('video-to-video', 'color-grade') + the
 *  Change it cards fal's page shows it doing ("Change environment to be fully snow as @Image1. Replace animal with
 *  @Element1", https://fal.ai/models/fal-ai/kling-video/o3/pro/video-to-video/edit/llms.txt). */
const O3_EDIT_ABILITIES: Capability[] = ['video-to-video', 'color-grade', 'restyle-video', 'relight-video', 'background-video', 'region-edit-video', 'vfx-video'];

/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): every request field fal's schema gives the edit endpoints
 *  (fal-schemas/fal-ai__kling-video__o3__*__video-to-video__edit.json, read 2026-12-09), maker's names verbatim. The
 *  door owns `prompt`, `video_url` and `shot_type` (const "customize"). "Maximum 4 total (elements + reference images)". */
const O3_EDIT_SETTINGS: CardSetting[] = [
    { kind: 'media', key: 'image_urls', label: 'Reference pictures (@Image1…)', sendAs: 'image_urls', media: 'image', max: 4, wire: 'list' },
    { kind: 'media', key: 'elements', label: 'Characters / objects (@Element1…)', sendAs: 'elements', media: 'image', max: 4, wire: 'kling-elements' },
    { kind: 'switch', key: 'keep_audio', label: 'Keep sound', sendAs: 'keep_audio', def: true },
    { kind: 'switch', key: 'enable_safety_checker', label: 'Safety check', sendAs: 'enable_safety_checker', def: true, advanced: true },
];

// ─── Key Validation (same format as other fal.ai manifests) ───
// ─── Error Mapping ───
function mapKlingO3EditError(status: number, body?: string): MappedError {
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
    if (status === 422 || bl.includes('duration') || bl.includes('resolution') || bl.includes('validation')) {
        return {
            category: 'invalid_request',
            userMessage: `Kling O3 Edit rejected the source video: ${(body || 'validation error').slice(0, 200)} (needs 3–15.05s, 720–3840px, .mp4/.mov, ≤200MB).`,
            retryable: false,
        };
    }
    return {
        category: 'unknown',
        userMessage: `Kling O3 Edit error (${status}): ${(body || '').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── Tier → endpoint + pricing-model-id mapping ───
const TIER_ENDPOINT: Record<string, string> = {
    'kling-o3-edit-standard': 'fal-ai/kling-video/o3/standard/video-to-video/edit',
    'kling-o3-edit-pro': 'fal-ai/kling-video/o3/pro/video-to-video/edit',
    'kling-o3-edit-4k': 'fal-ai/kling-video/o3/4k/video-to-video/edit',
    // FINISH (owner GO 2026-12-08): Kling O3 4K "Reference" — same wire as edit (prompt, video_url, keep_audio,
    // shot_type, image_urls, elements), https://fal.ai/models/fal-ai/kling-video/o3/4k/video-to-video/reference/llms.txt
    'kling-o3-reference-4k': 'fal-ai/kling-video/o3/4k/video-to-video/reference',
};

/** FINISH (owner GO 2026-12-08): a take made by any Kling model is finished at 3840 × 2160 by Kling O3 4K —
 *  "Edit — keeps the shot" or "Reference — follows the shot". The ids the Finish row + the runner send. */
export const KLING_FINISH_MANIFEST = 'fal-kling-o3-edit';
export const KLING_FINISH_MODELS = { edit: 'kling-o3-edit-4k', reference: 'kling-o3-reference-4k' } as const;

/** The maker's source limits in plain words, or null. The maker's line, verbatim (field video_url,
 *  https://fal.ai/models/fal-ai/kling-video/o3/4k/video-to-video/edit/api):
 *    "Only .mp4/.mov formats, 3-15s duration, 720-3840px resolution, max 200MB."
 *  "720-3840px" is the LONG side: live proof 2026-12-08 — fal took Leo shot 1A Take 1 = 1472 × 624 (short side 624)
 *  and made the 4420 × 1872 take. So: long side under 720 or over 3840 = refused; the short side is not checked. */
export function klingFinishRefusal(c: { seconds?: number; width?: number; height?: number }): string | null {
    if (c.seconds !== undefined && (c.seconds < 3 || c.seconds > 15)) return `Kling needs a clip 3–15 s long — this one is ${+c.seconds.toFixed(1)} s.`;
    const long = c.width && c.height ? Math.max(c.width, c.height) : undefined;
    if (long !== undefined && (long < 720 || long > 3840)) return `Kling needs the long side between 720 and 3840 px — this one is ${long} px.`;
    return null;
}

function resolveTier(req: GenerationRequest): string {
    const tier = req.providerOptions?.model as string | undefined;
    return (tier && TIER_ENDPOINT[tier]) ? tier : 'kling-o3-edit-pro';
}

// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  Video Controls Descriptor (UI-facing, DECLARATIVE)                        ║
// ║  AXON-VERIFIED against the live fal OpenAPI schema, 2026-10-19.            ║
// ║  Read-only summary; changes NO wire behaviour (requestTransformer = truth).║
// ╚══════════════════════════════════════════════════════════════════════════╝
const klingO3EditVideoControls: VideoControlsDescriptor = {
    // Source video constraint from the schema: 3–15.05s. This is an INPUT
    // length limit (the clip you feed in), not an output duration selector —
    // Kling O3 Edit outputs a video the same length as the source.
    durationsSec: [3, 5, 8, 10, 15],

    resolutions: ['720p', '1080p', '4k'],

    aspectRatios: ['16:9', '9:16', '1:1'],

    supportsLastFrame: false,

    // No camera-motion API param — prompt-driven edit only.
    supportsCameraMotion: false,

    // keep_audio defaults true — original audio from the source video is kept.
    audioMode: 'optional',

    tiers: [
        { id: 'kling-o3-edit-standard', label: 'Standard ($0.126/s)' },
        { id: 'kling-o3-edit-pro', label: 'Pro ($0.168/s)' },
        { id: 'kling-o3-edit-4k', label: '4K ($0.42/s)' },
    ],

    constraints: [],

    notes: 'Kling O3 Edit (fal, Reimagine): source video in, performance/motion kept, actor/set changed via prompt + optional @Image/@Element refs. keep_audio defaults TRUE (original audio preserved). 3 tiers: standard $0.126/s, pro $0.168/s, 4k $0.42/s. Source video: .mp4/.mov only, 3–15.05s, 720–3840px, ≤200MB, 23–60 FPS. Max 4 total reference images+elements when a source video is present.',
};

/* ─── Manifest ─── */

export const falKlingO3EditManifest: ProviderManifest = {
    // Source 720–3840 px (header, fal docs) — a 544-px clip got fal 422 "Minimum height is 720 pixels" (S3-17); live 2026-12-10
    // (Change it, Take 1 1472×624): "Video dimensions are too small. Minimum height is 720 pixels. Found 624 pixels height."
    sourceMinPx: 720,
    // ── Identity ──
    id: 'fal-kling-o3-edit',
    name: 'Kling O3 Edit · fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/kling-video/o3/4k/video-to-video/reference', 'fal-ai/kling-video/o3/4k/video-to-video/edit', 'fal-ai/kling-video/o3/pro/video-to-video/edit', 'fal-ai/kling-video/o3/standard/video-to-video/edit'],
    description: 'Kuaishou Kling O3 video-to-video edit — Reimagine: keep the source performance/motion, swap actor/set/environment via prompt + reference images. Keeps original audio by default.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(340, 60%, 42%)',

    // ── Capabilities ──
    // TOOLS-C3 (2026-11-07): 'color-grade' adds the 'grade' job on top of 'video-to-video' —
    // a prompt-driven re-look re-creates the picture, all 3 tiers reuse this one door-wide list
    // (no per-model override exists on this manifest, so this is safe — see fal-luma-modify.ts
    // and runway.ts for the model-level pattern when sibling models would otherwise leak it).
    capabilities: ['video-to-video', 'color-grade'],
    priority: 2,

    // ── Resolution + Wire Verification ──
    resolutions: ['720p', '1080p', '4k'],
    wireVerified: true, // live paid runs 2026-12-10: Standard — Restyle / Relight / Edit Video, 1280×720 each (proofs.ts); Pro / 4K not run
    aggregator: true,

    videoControls: klingO3EditVideoControls,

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

    // ── Models (3 tiers, selected via providerOptions.model) ──
    models: [
        {
            id: 'kling-o3-edit-standard',
            name: 'Kling 3.0 Omni Edit (Standard)',
            sourceUrl: 'https://kling.ai/llms.txt',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/kling-video/o3/standard/video-to-video/edit',
            capabilities: O3_EDIT_ABILITIES,
            cardSettings: O3_EDIT_SETTINGS,
            costPerUnit: 0.126,
            unit: 'per-second',
            supportedFeatures: ['video-to-video', 'reimagine', 'keep-audio', 'reference-elements'],
            referenceImages: O3_REFS,
        },
        {
            id: 'kling-o3-edit-pro',
            name: 'Kling 3.0 Omni Edit (Pro)',
            sourceUrl: 'https://kling.ai/llms.txt',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/kling-video/o3/pro/video-to-video/edit',
            capabilities: O3_EDIT_ABILITIES,
            cardSettings: O3_EDIT_SETTINGS,
            costPerUnit: 0.168,
            unit: 'per-second',
            supportedFeatures: ['video-to-video', 'reimagine', 'keep-audio', 'reference-elements'],
            referenceImages: O3_REFS,
        },
        {
            id: 'kling-o3-edit-4k',
            name: 'Kling 3.0 Omni Edit (4K)',
            sourceUrl: 'https://kling.ai/document-api/updates/api.md',
            checkedAt: '2026-11-24',
            technicalName: 'fal-ai/kling-video/o3/4k/video-to-video/edit',
            capabilities: O3_EDIT_ABILITIES,
            cardSettings: O3_EDIT_SETTINGS,
            costPerUnit: 0.42,
            unit: 'per-second',
            supportedFeatures: ['video-to-video', 'reimagine', 'keep-audio', 'reference-elements', '4k'],
            referenceImages: O3_REFS,
        },
        {
            // FINISH (owner GO 2026-12-08): job 'finish-draft' only (model capabilities) — never a Reimagine /
            // Restyle / Grade engine; the Finish row of a Kling take sends it. Copied from the edit-4k entry.
            id: 'kling-o3-reference-4k',
            name: 'Kling 3.0 Omni Reference (4K)',
            sourceUrl: 'https://fal.ai/models/fal-ai/kling-video/o3/4k/video-to-video/reference/llms.txt',
            checkedAt: '2026-12-08',
            technicalName: 'fal-ai/kling-video/o3/4k/video-to-video/reference',
            costPerUnit: 0.42, // page: "For every second of video you generated, you will be charged $0.42"
            unit: 'per-second',
            capabilities: ['finish-draft'],
            supportedFeatures: ['finish-draft', 'keep-audio', 'reference-elements', '4k'],
            referenceImages: O3_REFS,
        },
    ],

    // ── Request Transformer ──
    // video-to-video only: prompt + video_url required. keep_audio defaults
    // TRUE unless providerOptions.keepAudio === false. Optional image_urls /
    // elements pass through verbatim when supplied.
    requestTransformer: (req: GenerationRequest) => {
        const vidReq = req as VideoGenerationRequest;

        if (!vidReq.sourceVideo) {
            throw new Error('Kling O3 Edit needs a source video to edit (no sourceVideo was sent).');
        }
        if (!req.prompt) {
            throw new Error('Kling O3 Edit needs a prompt describing the edit (empty prompt).');
        }

        const tier = resolveTier(req);
        const endpoint = TIER_ENDPOINT[tier];

        const keepAudio = req.providerOptions?.keepAudio;
        const imageUrls = req.providerOptions?.referenceImages as string[] | undefined;
        const elements = req.providerOptions?.elements as Array<{ frontal_image_url: string; reference_image_urls?: string[] }> | undefined;

        const body: Record<string, unknown> = {
            prompt: req.prompt,
            video_url: vidReq.sourceVideo,
            // Loud, explicit default — never silently drop the source audio.
            keep_audio: keepAudio === false ? false : true,
            shot_type: 'customize',
        };

        if (imageUrls?.length) body.image_urls = imageUrls;
        if (elements?.length) body.elements = elements;
        // VIDEO REFS: Story Bible pictures → image_urls after any caller images, named @ImageN in the words.
        const used = (imageUrls?.length ?? 0) + (elements?.length ?? 0);
        const refs = refsOf(vidReq, 'Kling O3 Edit', 4 - used);
        if (refs.length) {
            body.image_urls = [...(imageUrls ?? []), ...refs.map(r => r.url)];
            body.prompt = `${body.prompt} ${refs.map((r, i) => `${r.label} is @Image${(imageUrls?.length ?? 0) + i + 1}.`).join(' ')}`.trim();
        }

        // CHANGE-CARDS-SETTINGS: the card's settings, LAST — the maker's field carries exactly what the card set.
        if (tier !== 'kling-o3-reference-4k') {
            applyCardSettings(body, 'Kling O3 Edit', O3_EDIT_SETTINGS, req.providerOptions?.cardSettings);
            const total = ((body.image_urls as unknown[] | undefined)?.length ?? 0) + ((body.elements as unknown[] | undefined)?.length ?? 0);
            if (total > 4) throw new Error(`Kling O3 Edit takes at most 4 pictures in all (reference pictures + characters, fal: "Maximum 4 total") — got ${total}. Nothing was sent.`);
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
            throw new Error('Kling O3 Edit returned no video URL.');
        }
        const tier = resolveTier(req);
        const durationSec = vidReq.duration ?? 5;
        return {
            provider: 'fal-kling-o3-edit',
            capability: req.capability,
            outputUrl: result.video.url,
            cdnUrl: result.video.url,
            cost: videoCostUsd(tier, durationSec),
            metadata: { model: tier, durationSec, responseMode: 'async-queue' },
        };
    },

    responseType: 'json',

    // ── Async Lifecycle ── (identical fal queue pattern to fal-kling.ts)
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = (reqBody._endpoint as string) || TIER_ENDPOINT['kling-o3-edit-pro'];
            delete reqBody._endpoint;

            const submitRes = await fetch(`https://queue.fal.run/${endpoint}`, {
                method: 'POST',
                headers: {
                    'Authorization': `Key ${key}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(reqBody),
            });

            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(`Kling O3 Edit submit error (${submitRes.status}): ${err.slice(0, 300)}`);
            }

            const submitData = await submitRes.json() as {
                request_id: string;
                status_url?: string;
                response_url?: string;
            };

            const requestId = submitData.request_id;
            const statusUrl = submitData.status_url ||
                `https://queue.fal.run/${endpoint}/requests/${requestId}/status`;
            const responseUrl = submitData.response_url ||
                `https://queue.fal.run/${endpoint}/requests/${requestId}/response`;

            console.log(`[fal-kling-o3-edit] Submit OK — request_id=${requestId}, endpoint=${endpoint}`);

            return {
                jobId: `${requestId}|${endpoint}`,
                pollUrl: `${statusUrl}|||${responseUrl}`,
            };
        },

        poll: async (pollUrl: string, key: string) => {
            const [statusUrl, responseUrl] = pollUrl.split('|||');

            const res = await fetch(statusUrl, {
                headers: { 'Authorization': `Key ${key}` },
            });

            if (!res.ok) {
                const pollBody = await res.text().catch(() => '(unreadable)');
                console.warn(`[fal-kling-o3-edit] Poll status non-ok: HTTP ${res.status}: ${pollBody.slice(0, 300)}`);
                return { done: false };
            }

            const data = await res.json() as {
                status: string;
                error?: unknown;
                detail?: unknown;
                response_url?: string;
            };

            if (data.status === 'FAILED') {
                const failParts: string[] = [];
                if (data.error != null) failParts.push(typeof data.error === 'string' ? data.error : JSON.stringify(data.error));
                if (data.detail != null) failParts.push(typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail));
                const failDetail = failParts.join(' | ') || 'Unknown';
                throw new ProviderJobFailedError(`Kling O3 Edit generation failed: ${failDetail}`);
            }

            if (data.status === 'COMPLETED') {
                const resultUrl = data.response_url || responseUrl;

                let resultRes: Response | null = null;
                let lastErr = '';
                for (let attempt = 0; attempt < 3; attempt++) {
                    if (attempt > 0) {
                        await new Promise(r => setTimeout(r, attempt * 2000));
                    }
                    resultRes = await fetch(resultUrl, {
                        headers: { 'Authorization': `Key ${key}` },
                    });
                    if (resultRes.ok) break;
                    const errBody = await resultRes.text().catch(() => '(unreadable)');
                    lastErr = `HTTP ${resultRes.status}: ${errBody.slice(0, 300)}`;
                    console.warn(`[fal-kling-o3-edit] Result fetch attempt ${attempt + 1}/3 failed: ${lastErr}`);
                }

                if (!resultRes?.ok) {
                    throw new Error(`Kling O3 Edit result fetch failed: ${lastErr} (url: ${resultUrl})`);
                }

                return { done: true, result: await resultRes.json() };
            }

            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const [requestId, endpoint] = jobId.split('|');
            try {
                await fetch(`https://queue.fal.run/${endpoint || TIER_ENDPOINT['kling-o3-edit-pro']}/requests/${requestId}/cancel`, {
                    method: 'PUT',
                    headers: { 'Authorization': `Key ${key}` },
                });
            } catch { /* best-effort */ }
        },
    },

    // ── Cost Estimator ──
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const vidReq = req as VideoGenerationRequest;
        const tier = resolveTier(req);
        const durationSec = vidReq.duration ?? 5;
        const cost = videoCostUsd(tier, durationSec);
        const perSec = { 'kling-o3-edit-standard': 0.126, 'kling-o3-edit-pro': 0.168, 'kling-o3-edit-4k': 0.42, 'kling-o3-reference-4k': 0.42 }[tier] ?? 0.168;
        return {
            min: cost,
            max: cost,
            unit: `${durationSec}s × $${perSec.toFixed(3)}/sec (${tier})`,
        };
    },

    // ── Error Mapper ──
    errorMapper: mapKlingO3EditError,
};

export default falKlingO3EditManifest;
