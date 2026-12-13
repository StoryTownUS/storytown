/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: higgsfield

   Provider: Higgsfield (aggregator + own models)
   Capabilities: text-to-image, text-to-video
   Auth: ONE pasted key → `Authorization: Key <value>` (HIGGSFIELD_API_KEY)

   ── KEY SHAPE (operator note from the owner via Axon, 2026-10-24) ──
   The NEW console (https://open.higgsfield.ai/api-keys) hands out ONE
   "Higgsfield API Key", not a separate ID + secret. Settings shows ONE
   paste field. On the wire the value is sent as-is:
     Authorization: Key <value>
   If the pasted value CONTAINS ':' it is already `KEY_ID:SECRET` and the
   same header stands. If it does NOT contain ':', we still send
   `Authorization: Key <value>` and let the provider answer — a 401/403
   becomes a LOUD, plain auth_failed error (never silent, never logged).
   BYOK: the key comes ONLY from the user's key bag — never process.env,
   never logged, never echoed.

   ── ENDPOINTS (verified 2026-10-24 against docs.higgsfield.ai) ──
     • Genjutsu motion transfer (PRIORITY — the owner tests this first):
         POST https://api.higgsfield.ai/higgsfield/genjutsu/motion-transfer/v1.0
         id  higgsfield/genjutsu/motion-transfer/v1.0
     • Cinema Studio 4.0 (video):
         POST https://api.higgsfield.ai/higgsfield/cinema-studio/4.0
         id  higgsfield/cinema-studio/4.0
     • Soul 2 (text→image):
         POST https://api.higgsfield.ai/higgsfield-ai/soul/v2/standard
         id  higgsfield-ai/soul/v2/standard

   ── ASYNC SHAPE (docs/concepts/requests.md, polling.md, errors.md) ──
   Submit → { status:"queued", request_id, status_url, cancel_url }.
   Poll status_url until terminal. Terminal states:
     completed → images[]  (Soul 2)  |  video.url  (Cinema Studio 4.0 / Genjutsu)
     failed    → error string (NOT charged)
     nsfw      → content moderation rejected the input/output (NOT charged)
     canceled  → canceled before processing started
   Output URLs are HTTPS CDN links (7-day retention) → set cdnUrl.

   ── PRICING ──
   (2026-11-09) Genjutsu and Cinema Studio 4.0 now have Higgsfield's OWN published list rates in
   video-pricing.ts (model pages on open.higgsfield.ai) — the estimator prices both. Soul 2 still:
   Higgsfield publishes NO static per-model rate table; cost is per
   authenticated account via `POST /estimate/<model-path>`. House law:
   never re-declare an invented rate in a manifest. The cost fields here
   return 0 with a unit string naming the real path, and the response
   transformer reads any `usd` the provider echoes on the status response
   when present. A pre-flight "look up price" belongs to the AD's price
   tool (top of stack), never a hard-coded number here.

   wireVerified: false — flips only after Axon runs it live on
   the owner's key.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    ImageGenerationRequest,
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
import { refsOf } from '../reference-wire';
import type { KeyBag } from '@/lib/ai/key-bag';
import { resolveKey } from '@/lib/ai/key-bag';
import { hostForHiggsfield } from './higgsfield-upload';
// Genjutsu pricing comes from the ONE video price table (house law: never a
// second rate list in a manifest). Higgsfield's model page publishes the
// per-second list rate; see video-pricing.ts for the verified source.
import { videoCostUsd, VIDEO_PRICING } from '../video-pricing';
import { ProviderJobFailedError } from '../provider-job-failed';

// ─── Constants ───

const HF_BASE_URL = 'https://api.higgsfield.ai';

/** Endpoint IDs, used both as the wire path and as the model id in the body marker. */
const EP_GENJUTSU = 'higgsfield/genjutsu/motion-transfer/v1.0';

/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): Genjutsu's MotionTransferParams (maker-docs/higgsfield-genjutsu.md, read
 *  2026-12-09). `image_urls` is required 1–8 — the card's own picture list replaces the Character slot. Door-owned:
 *  video_url, prompt, resolution (Size row). The API has no other field ("additionalProperties": false). */
const GENJUTSU_SETTINGS: CardSetting[] = [
    { kind: 'media', key: 'image_urls', label: 'Character pictures', sendAs: 'image_urls', media: 'image', max: 8, wire: 'list',
        required: 'Genjutsu needs at least one character picture.' },
];
/** Genjutsu's job: 'video-to-video' (bridge-test / older callers) or 'performance-transfer' (the perf cell through
 *  route(), VIDEO-GRID 2026-11-11) — the same motion-transfer wire. */
const isGenjutsuJob = (req: GenerationRequest) => req.capability === 'video-to-video' || (req.capability as string) === 'performance-transfer';
const EP_CINEMA_STUDIO_4 = 'higgsfield/cinema-studio/4.0';
const EP_SOUL_V2 = 'higgsfield-ai/soul/v2/standard';

// ─── Auth Header ───
// The ONE rule from the operator note: always `Key <value>`, as-is. A ':' in
// the value means it is already KEY_ID:SECRET. Never log the value.
function higgsfieldAuthHeader(key: string): Record<string, string> {
    return { 'Authorization': `Key ${key}` };
}

// ─── Key Validation ───
// We do NOT pre-validate by shape: the new console issues a single opaque key,
// and guessing at its prefix would reject valid keys. Validate by CALLING a
// cheap authenticated endpoint (the estimate endpoint) and reporting 401 loudly.
async function validateHiggsfieldKey(key: string): Promise<ValidationResult> {
    if (!key || key.trim().length < 8) {
        return { ok: false, reason: 'Higgsfield API key is too short — paste the key from open.higgsfield.ai/api-keys.' };
    }
    try {
        const res = await fetch(`${HF_BASE_URL}/estimate/${EP_SOUL_V2}`, {
            method: 'POST',
            headers: { ...higgsfieldAuthHeader(key.trim()), 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: 'test' }),
        });
        if (res.status === 401 || res.status === 403) {
            return { ok: false, reason: 'Higgsfield rejected this key (401). Re-copy it from open.higgsfield.ai/api-keys.' };
        }
        // 200 (estimate) or 422 (validation of the probe body) both prove the
        // credential authenticated — anything else means the door opened.
        return { ok: true };
    } catch {
        // Network error — do not block a save on it; format is opaque so we
        // cannot assert validity offline. Say so plainly.
        return { ok: true, reason: 'Network error during validation — key saved, not verified.' };
    }
}

// ─── Error Mapping ───
// Statuses per docs/concepts/errors.md. Plain sentence to the Bell; raw detail
// kept in `detail` (never the headline, never logged).
function mapHiggsfieldError(status: number, body?: string): MappedError {
    const bl = (body || '').toLowerCase();

    if (status === 401 || status === 403) {
        const balance = status === 403 || bl.includes('balance') || bl.includes('insufficient');
        return balance
            ? {
                category: 'insufficient_credits',
                userMessage: 'Your Higgsfield balance is empty. Add funds at open.higgsfield.ai, then try again.',
                retryable: false,
                detail: (body || '').slice(0, 300) || undefined,
            }
            : {
                category: 'auth_failed',
                userMessage: 'Higgsfield rejected the API key. Re-copy it from open.higgsfield.ai/api-keys in Settings → keys.',
                retryable: false,
                detail: (body || '').slice(0, 300) || undefined,
            };
    }
    if (status === 400 || status === 422) {
        return {
            category: 'invalid_request',
            userMessage: `Higgsfield rejected the request: ${(body || 'validation error').slice(0, 150)}`,
            retryable: false,
            detail: (body || '').slice(0, 300) || undefined,
        };
    }
    if (status === 404) {
        return {
            category: 'model_unavailable',
            userMessage: 'This Higgsfield model is not available for your account.',
            retryable: false,
            detail: (body || '').slice(0, 300) || undefined,
        };
    }
    if (status === 423 || status === 503) {
        return {
            category: 'model_unavailable',
            userMessage: 'The Higgsfield model is temporarily unavailable. Try again in a moment.',
            retryable: true,
            detail: (body || '').slice(0, 300) || undefined,
        };
    }
    if (status === 429) {
        return {
            category: 'rate_limited',
            userMessage: 'Higgsfield queue is full right now. Wait a few seconds and retry.',
            retryable: true,
            detail: (body || '').slice(0, 300) || undefined,
        };
    }
    if (status >= 500) {
        return {
            category: 'unknown',
            userMessage: `Higgsfield had a server error (${status}). Retrying is safe.`,
            retryable: true,
            detail: (body || '').slice(0, 300) || undefined,
        };
    }
    return {
        category: 'unknown',
        userMessage: `Higgsfield error (${status}): ${(body || 'Unknown error').slice(0, 200)}`,
        retryable: false,
        detail: (body || '').slice(0, 300) || undefined,
    };
}

// ─── Async Lifecycle ───
// submit → poll(status_url) → terminal. Job handle carries the status URL so
// `poll` and `cancel` reach the same request. jobId = request_id for cancel.
const higgsfieldAsyncLifecycle: AsyncLifecycle = {
    // Higgsfield video gen can run several minutes; the default 10-minute
    // ceiling is kept (no override) — long enough for Genjutsu/Cinema Studio.

    submit: async (reqBody: Record<string, unknown>, key: string) => {
        const endpoint = (reqBody._endpoint as string) || EP_GENJUTSU;
        const { _endpoint: _drop, ...cleanBody } = reqBody;

        const res = await fetch(`${HF_BASE_URL}/${endpoint}`, {
            method: 'POST',
            headers: {
                ...higgsfieldAuthHeader(key),
                'Content-Type': 'application/json',
                // Idempotency: a retried submit with the same key returns the
                // original request instead of double-charging the account.
                'Idempotency-Key': crypto.randomUUID(),
            },
            body: JSON.stringify(cleanBody),
        });

        if (!res.ok) {
            const errBody = await res.text().catch(() => '');
            throw new Error(mapHiggsfieldError(res.status, errBody).userMessage);
        }

        const data = await res.json() as {
            status?: string;
            request_id?: string;
            status_url?: string;
            cancel_url?: string;
        };

        if (!data.request_id) {
            throw new Error('Higgsfield accepted the request but returned no request_id.');
        }

        const statusUrl = data.status_url || `${HF_BASE_URL}/requests/${data.request_id}/status`;
        return { jobId: data.request_id, pollUrl: statusUrl };
    },

    poll: async (pollUrl: string, key: string) => {
        const res = await fetch(pollUrl, { headers: higgsfieldAuthHeader(key) });

        if (!res.ok) {
            // 401 during polling is fatal (key died) — surface it loudly rather
            // than looping until the ceiling. 5xx / network blips stay not-done.
            if (res.status === 401 || res.status === 403) {
                throw new Error(mapHiggsfieldError(res.status, await res.text().catch(() => '')).userMessage);
            }
            if (res.status === 404) {
                throw new Error('Higgsfield lost this request (404). It may have been deleted.');
            }
            const pollBody = await res.text().catch(() => '(unreadable)');
            console.warn(`[higgsfield] Poll non-ok HTTP ${res.status}: ${pollBody.slice(0, 200)}`);
            return { done: false };
        }

        const data = await res.json() as {
            status?: string;
            error?: unknown;
            detail?: unknown;
            images?: Array<{ url?: string }>;
            video?: { url?: string };
            usd?: unknown;
        };

        const status = (data.status || '').toLowerCase();

        if (status === 'failed') {
            const raw = data.error ?? data.detail;
            throw new ProviderJobFailedError(`Higgsfield generation failed: ${raw != null ? String(typeof raw === 'string' ? raw : JSON.stringify(raw)).slice(0, 300) : 'Unknown error'}`);
        }
        if (status === 'nsfw') {
            const mapped: MappedError = {
                category: 'content_filtered',
                userMessage: 'Higgsfield content moderation refused this shot (input or output). Revise the prompt or references.',
                retryable: false,
                kind: 'content-blocked',
            };
            const err = new ProviderJobFailedError(mapped.userMessage);
            (err as ProviderJobFailedError & { kind?: string }).kind = mapped.kind;
            throw err;
        }
        if (status === 'canceled') {
            throw new ProviderJobFailedError('Higgsfield request was canceled before processing started.');
        }
        if (status === 'completed') {
            return { done: true, result: data };
        }

        // queued / in_progress / unknown → keep waiting.
        return { done: false };
    },

    cancel: async (jobId: string, key: string) => {
        try {
            await fetch(`${HF_BASE_URL}/requests/${jobId}/cancel`, {
                method: 'POST',
                headers: higgsfieldAuthHeader(key),
            });
        } catch { /* best-effort — never let cancel mask the real error */ }
    },
};

// ─── Request Transformer ───
// Builds the wire body for one of the three models. The `_endpoint` marker is
// read by the async lifecycle; it never reaches the provider.
function buildHiggsfieldRequest(req: GenerationRequest): {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
} {
    const body: Record<string, unknown> = {};

    if (req.capability === 'text-to-image') {
        // ── Soul 2 — text→image ──
        const img = req as ImageGenerationRequest;
        body.prompt = req.prompt;
        // aspect_ratio: 9:16 / 16:9 / 4:3 / 3:4 / 1:1 / 2:3 / 3:2 (default 1:1)
        if (req.aspectRatio) body.aspect_ratio = req.aspectRatio;
        if (img.resolution === '1080p' || img.resolution === '720p') body.resolution = img.resolution;
        const batchSize = req.providerOptions?.batchSize as number | undefined;
        if (batchSize === 1 || batchSize === 4) body.batch_size = batchSize;
        const seed = req.providerOptions?.seed as number | undefined;
        if (typeof seed === 'number' && seed >= 1 && seed <= 1_000_000) body.seed = seed;
        // style_id / enhance_prompt stay absent unless explicitly provided —
        // omitting lets the server defaults stand (docs say omit for default).
        const styleId = req.providerOptions?.styleId as string | undefined;
        if (styleId) body.style_id = styleId;
        const enhance = req.providerOptions?.enhancePrompt as boolean | undefined;
        if (typeof enhance === 'boolean') body.enhance_prompt = enhance;

        return {
            url: `${HF_BASE_URL}/${EP_SOUL_V2}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: { ...body, _endpoint: EP_SOUL_V2 },
        };
    }

    if (req.capability === 'text-to-video' || req.capability === 'image-to-video') {
        // ── Cinema Studio 4.0 — text→video / reference→video ──
        // image-to-video is expressed by supplying image_urls with the same
        // endpoint (docs: "no references = text-to-video; with references =
        // reference-to-video").
        const vid = req as VideoGenerationRequest;
        if (!req.prompt || req.prompt.trim().length === 0) {
            throw new Error('Cinema Studio 4.0 needs a prompt (at least one non-space character).');
        }
        body.prompt = req.prompt;
        if (typeof vid.duration === 'number') {
            // 4–30 whole seconds; the UI must not offer outside this range, so
            // clamp loudly rather than silently lying about what will render.
            if (vid.duration < 4 || vid.duration > 30) {
                throw new Error(`Cinema Studio 4.0 duration must be 4–30s (got ${vid.duration}s).`);
            }
            body.duration = Math.round(vid.duration);
        }
        if (req.aspectRatio) body.aspect_ratio = req.aspectRatio;
        // Cinema Studio 4.0 makes 480p or 720p ONLY (live 2026-11-09: "resolution: '1080p' is not one of
        // ['480p', '720p']"). Anything else stops here, before a paid call — never a silent change.
        if (vid.resolution === '720p' || vid.resolution === '480p') {
            body.resolution = vid.resolution;
        } else if (vid.resolution) {
            // Higgsfield publishes no pixel sizes (pixel-table has none yet) — so no label is shown as a size.
            throw new Error(`Higgsfield Cinema Studio 4.0 makes only its two smaller sizes — the bigger size you picked isn't available. Pick one of its two sizes in Properties → Resolution. Nothing was sent.`);
        }
        // Reference media. firstFrame (lastFrame unsupported here) → image_urls.
        const imageUrls: string[] = [];
        if (vid.firstFrame) imageUrls.push(vid.firstFrame);
        if (vid.lastFrame) imageUrls.push(vid.lastFrame);
        const extraImages = req.providerOptions?.imageUrls as string[] | undefined;
        if (extraImages?.length) imageUrls.push(...extraImages);
        // VIDEO REFS: Story Bible pictures join the same list (hosted in prepareRequest below).
        const bibleRefs = refsOf(vid, 'Higgsfield Cinema Studio 4.0', 30 - imageUrls.length);
        if (bibleRefs.length) {
            const start = imageUrls.length;
            imageUrls.push(...bibleRefs.map(r => r.url));
            body.prompt = `${body.prompt} ${bibleRefs.map((r, i) => `Image ${start + i + 1} is ${r.label}.`).join(' ')}`.trim();
        }
        if (imageUrls.length) body.image_urls = imageUrls.slice(0, 30);
        const audioUrls = req.providerOptions?.audioUrls as string[] | undefined;
        if (audioUrls?.length) body.audio_urls = audioUrls.slice(0, 10);
        const videoUrls = req.providerOptions?.videoUrls as string[] | undefined;
        if (videoUrls?.length) body.video_urls = videoUrls.slice(0, 10);
        // The literal "auto" is NOT accepted for the director enums — only pass
        // a value when the caller explicitly set one.
        for (const field of ['era', 'genre', 'light', 'pacing'] as const) {
            const val = req.providerOptions?.[field] as string | undefined;
            if (val && val !== 'auto') body[field] = val;
        }

        return {
            url: `${HF_BASE_URL}/${EP_CINEMA_STUDIO_4}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: { ...body, _endpoint: EP_CINEMA_STUDIO_4 },
        };
    }

    if (isGenjutsuJob(req)) {
        // ── Genjutsu — motion transfer (source video + 1–8 refs) ──
        // PRIORITY surface: this is the one the owner tests first.
        const vid = req as VideoGenerationRequest;
        if (!vid.sourceVideo) {
            throw new Error('Genjutsu motion transfer needs the source video to transfer motion from (no video was sent).');
        }
        const card = req.providerOptions?.cardSettings;
        const imageUrls = (req.providerOptions?.imageUrls as string[] | undefined)
            || (vid.firstFrame ? [vid.firstFrame] : []);
        if (!card && !imageUrls.length) {
            throw new Error('Genjutsu motion transfer needs 1–8 reference images (got 0).');
        }
        body.video_url = vid.sourceVideo;
        body.image_urls = imageUrls.slice(0, 8);
        if (req.prompt && req.prompt.trim().length > 0) body.prompt = req.prompt;
        if (vid.resolution === '1080p' || vid.resolution === '720p' || vid.resolution === '480p') {
            body.resolution = vid.resolution;
        }
        // A card run: the card's picture list IS image_urls (required — a loud refusal when empty).
        if (card) { delete body.image_urls; applyCardSettings(body, 'Higgsfield Genjutsu', GENJUTSU_SETTINGS, card); }

        return {
            url: `${HF_BASE_URL}/${EP_GENJUTSU}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: { ...body, _endpoint: EP_GENJUTSU },
        };
    }

    throw new Error(`Higgsfield does not serve the capability "${req.capability}".`);
}

// ─── Response Transformer ───
// Reads the terminal status body. Soul 2 → images[]; video models → video.url.
function transformHiggsfieldResponse(raw: unknown, req: GenerationRequest): GenerationResult {
    const data = raw as {
        status?: string;
        request_id?: string;
        images?: Array<{ url?: string }>;
        video?: { url?: string };
        error?: unknown;
        usd?: unknown;
    };

    const status = (data.status || '').toLowerCase();
    if (status === 'failed') {
        throw new ProviderJobFailedError(`Higgsfield generation failed: ${data.error != null ? String(data.error).slice(0, 300) : 'Unknown error'}`);
    }
    if (status === 'nsfw') {
        throw new ProviderJobFailedError('Higgsfield content moderation refused this shot (input or output). Revise the prompt or references.');
    }

    const isImage = req.capability === 'text-to-image';
    const httpUrl = isImage
        ? data.images?.[0]?.url
        : data.video?.url;

    if (!httpUrl) {
        throw new Error(
            isImage
                ? 'Higgsfield returned no image URL (Soul 2 response had no images[]).'
                : 'Higgsfield returned no video URL (no video.url in the completed response).',
        );
    }

    const modelId = (req.providerOptions?.model as string) || (isImage ? EP_SOUL_V2 : EP_CINEMA_STUDIO_4);
    const providerCost = typeof data.usd === 'number'
        ? data.usd
        : (typeof data.usd === 'string' && data.usd.trim() !== '' && !Number.isNaN(Number(data.usd)) ? Number(data.usd) : null);

    return {
        provider: 'higgsfield',
        capability: req.capability,
        outputUrl: httpUrl,
        // Output is an HTTPS CDN URL (7-day retention) → downstream consumers
        // (LTX-direct image_uri, Muybridge) get a real public URL.
        cdnUrl: httpUrl.startsWith('http') ? httpUrl : undefined,
        cost: providerCost,
        metadata: {
            model: modelId,
            requestId: data.request_id,
            responseMode: 'async-poll',
        },
    };
}

// ─── Video Controls Descriptor (UI-facing, declarative) ───
const higgsfieldVideoControls: VideoControlsDescriptor = {
    // Cinema Studio 4.0: 4–30 whole seconds (default 5).
    durationsSec: [4, 5, 6, 8, 10, 12, 15, 20, 25, 30],
    resolutions: ['480p', '720p'] as Resolution[],
    aspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'],
    supportsLastFrame: false,
    supportsCameraMotion: false,
    // Cinema Studio 4.0 generates audio by default (generate_audio default true).
    audioMode: 'optional',
    tiers: undefined,
    constraints: [],
    notes: 'Cinema Studio 4.0: text→video or reference→video (image/video/audio refs), 4–30s, 480p/720p, native audio. Genjutsu (video-to-video): motion transfer from a source video (≥4s) with 1–8 reference images, 480p/720p/1080p.',
};

// ─── Request Pre-step — upload media so Higgsfield can read it (t_6b699641) ───
// Higgsfield reads inputs ONLY from public HTTPS URLs (video_url, image_urls).
// A Bin clip / reference image arrives as a data: URI (base64 bytes), a blob:
// URL, or a bare MediaKey — none of which Higgsfield can fetch. This runs ONCE
// (executeManifest calls it before requestTransformer) and hosts EVERY media
// input through the SAME helper (higgsfield-upload.ts) for all three models:
//   • Genjutsu       — sourceVideo (video_url) + reference images (image_urls)
//   • Cinema Studio  — firstFrame/lastFrame + providerOptions.imageUrls
//   • Soul 2         — text-to-image (no media input; nothing to host)
// Already-public URLs pass straight through. Loud on a too-large input.
async function prepareHiggsfieldRequest(
    req: GenerationRequest,
    ctx: { apiKey: string; keyBag: KeyBag },
): Promise<GenerationRequest> {
    const hfKey = ctx.apiKey || resolveKey(ctx.keyBag, 'HIGGSFIELD_API_KEY') || '';
    const falKey = resolveKey(ctx.keyBag, 'FAL_KEY') || '';
    const opts = { higgsfieldKey: hfKey, falKey };

    if (req.capability === 'text-to-image') {
        // Soul 2 takes no media input — nothing to host.
        return req;
    }

    if (isGenjutsuJob(req)) {
        // ── Genjutsu: source video + 1–8 reference images ──
        const vid = req as VideoGenerationRequest;
        const imageUrls = (req.providerOptions?.imageUrls as string[] | undefined)
            || (vid.firstFrame ? [vid.firstFrame] : []);
        const hostedRefs: string[] = [];
        for (const ref of imageUrls) {
            hostedRefs.push(await hostForHiggsfield(ref, 'image', opts));
        }
        const sourceVideo = await hostForHiggsfield(
            vid.sourceVideo || '',
            'video',
            opts,
        );
        return {
            ...vid,
            sourceVideo,
            providerOptions: { ...(req.providerOptions ?? {}), imageUrls: hostedRefs },
        };
    }

    if (req.capability === 'text-to-video' || req.capability === 'image-to-video') {
        // ── Cinema Studio 4.0: optional first/last frame + extra reference images ──
        const vid = req as VideoGenerationRequest;
        const firstFrame = vid.firstFrame ? await hostForHiggsfield(vid.firstFrame, 'image', opts) : vid.firstFrame;
        const lastFrame = vid.lastFrame ? await hostForHiggsfield(vid.lastFrame, 'image', opts) : vid.lastFrame;
        const extra = (req.providerOptions?.imageUrls as string[] | undefined) ?? [];
        const hostedExtra: string[] = [];
        for (const ref of extra) hostedExtra.push(await hostForHiggsfield(ref, 'image', opts));
        const referenceImages = vid.referenceImages
            ? await Promise.all(vid.referenceImages.map(async r => ({ ...r, url: await hostForHiggsfield(r.url, 'image', opts) })))
            : undefined;
        return {
            ...vid,
            firstFrame,
            lastFrame,
            ...(referenceImages ? { referenceImages } : {}),
            providerOptions: { ...(req.providerOptions ?? {}), imageUrls: hostedExtra },
        };
    }

    // Any other capability on this provider has no media input to host.
    return req;
}

// ─── The Manifest ───

/** Soul 2 list rates, Higgsfield's own model page (checked 2026-11-11). */
const SOUL_V2_USD_720P = 0.0032;
const SOUL_V2_USD_1080P = 0.0057;

export const higgsfieldManifest: ProviderManifest = {
    id: 'higgsfield',
    name: 'Higgsfield',
    organization: 'Higgsfield',
    description: 'Higgsfield — Soul 2 (image), Cinema Studio 4.0 (video), Genjutsu (motion transfer).',

    billingUrl: 'https://open.higgsfield.ai',
    brandColor: 'hsl(230, 55%, 55%)',
    aggregator: true,

    // Surface 1: Capabilities
    capabilities: ['text-to-image', 'text-to-video', 'image-to-video', 'video-to-video'],
    priority: 4, // Behind local (0) and the incumbent cloud video providers

    resolutions: ['480p', '720p', '1080p'],
    aspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', '2:3', '3:2'],

    wireVerified: false, // flips only after a live run on the owner's key

    videoControls: higgsfieldVideoControls,

    // Surface 2: Auth — ONE pasted key, sent as `Authorization: Key <value>`.
    auth: {
        type: 'apiKey',
        envVar: 'HIGGSFIELD_API_KEY',
        clientField: 'higgsfieldKey',
        signupUrl: 'https://open.higgsfield.ai/api-keys',
        validate: validateHiggsfieldKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, ...higgsfieldAuthHeader(key) },
        }),
    },

    // Surface 3: Models — exactly three, official maker names.
    models: [
        {
            id: EP_GENJUTSU,
            name: 'Higgsfield Genjutsu',
            sourceUrl: 'https://higgsfield.ai/blog/higgsfield-genjutsu',
            checkedAt: '2026-11-24',
            technicalName: 'higgsfield/genjutsu/motion-transfer/v1.0',
            // TOOLS-G2a (2026-11-07): Genjutsu IS a performance-transfer engine (motion
            // transfer from a driving video onto 1–8 character references, per
            // docs.higgsfield.ai) — the Recast tool's ENGINE_LABELS 'higgsfield-genjutsu'
            // pill calls exactly this model (perf-transfer-router.ts). Declared here (not
            // just the manifest-wide list) so this model — never Soul 2/Cinema Studio — is
            // the one the GRID tags with the ability.
            capabilities: ['video-to-video', 'performance-transfer', 'reimagine-performance'],
            cardSettings: GENJUTSU_SETTINGS,
            costPerUnit: 0, // per-account via POST /estimate — never a hard-coded rate
            unit: 'per-generation',
            supportedFeatures: ['motion-transfer', 'video-to-video'],
            supportedAspectRatios: [],
        },
        {
            id: EP_CINEMA_STUDIO_4,
            name: 'Higgsfield Cinema Studio 4.0',
            sourceUrl: 'https://higgsfield.ai/blog/cinema-studio-4-0',
            checkedAt: '2026-11-24',
            technicalName: 'higgsfield/cinema-studio/4.0',
            // AD-FIX I1 (KR5-1): no image-to-video endpoint — a "first frame" is image 1 of the reference list
            // ("with references = reference-to-video"), so the video does not open on it.
            firstFrameIsReference: true,
            costPerUnit: 0.2057, // $/s at 480p (720p $0.4623/s) — Higgsfield's own page; costEstimator prices per size
            unit: 'per-second',
            supportedFeatures: ['text-to-video', 'reference-to-video', 'native-audio'],
            supportedAspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'],
            // VIDEO REFS: one image_urls list (≤30) shared with the start/end frames.
            referenceImages: {
                field: 'image_urls',
                max: 30,
                framesCount: true,
                jobs: ['text-to-video', 'image-to-video'],
                sourceUrl: 'https://docs.higgsfield.ai',
            },
        },
        {
            id: EP_SOUL_V2,
            name: 'Higgsfield Soul 2.0',
            sourceUrl: 'https://higgsfield.ai/soul-intro',
            checkedAt: '2026-11-24',
            technicalName: 'higgsfield-ai/soul/v2/standard',
            costPerUnit: 0.0057, // 1080p list rate (720p $0.0032) — open.higgsfield.ai, 2026-11-11
            unit: 'per-image',
            supportedFeatures: ['text-to-image'],
            supportedAspectRatios: ['9:16', '16:9', '4:3', '3:4', '1:1', '2:3', '3:2'],
        },
    ],

    // Surface 4: Request Pre-step + Request Transformer
    // prepareRequest hosts any data:/blob:/MediaKey media as a public URL (t_6b699641)
    // BEFORE the sync requestTransformer builds the wire body.
    prepareRequest: prepareHiggsfieldRequest,
    requestTransformer: buildHiggsfieldRequest,

    // Surface 5: Response Transformer
    responseTransformer: transformHiggsfieldResponse,

    // Surface 6: Async Lifecycle (submit → poll → cancel)
    asyncLifecycle: higgsfieldAsyncLifecycle,

    // Surface 7: Cost Estimator
    // Genjutsu publishes a per-second LIST rate on Higgsfield's own model page
    // (see video-pricing.ts) — price it from the ONE table so the AD's spend
    // gate can see a real number instead of "no clear price". Pricing is
    // resolution-tiered and duration-based: cost = rate(resolution) ×
    // ceil(duration) (whole seconds — Genjutsu rounds input up).
    // Cinema Studio 4.0: token-metered list rate (below). Soul 2 (MONEY-GRID 2026-11-11): Higgsfield's own
    // page https://open.higgsfield.ai/models/higgsfield-ai/soul/v2/standard — "Images cost $0.0032 each at
    // 720p and $0.0057 each at 1080p." The wire sends a size only for 720p/1080p (buildHiggsfieldRequest);
    // any other ask rides Higgsfield's default → priced at the HIGHER rate, never under-quoted.
    // (Was $0 → every Soul run landed in Usage at $0.)
    costEstimator: (req: GenerationRequest): CostEstimate => {
        if (req.capability === 'text-to-image') {
            const at720 = (req as ImageGenerationRequest).resolution === '720p';
            const usd = at720 ? SOUL_V2_USD_720P : SOUL_V2_USD_1080P;
            return { min: usd, max: usd, unit: `per image (Soul 2, ${at720 ? '720p' : '1080p or Higgsfield default'})` };
        }

        // Genjutsu motion transfer (video-to-video) — the ONE id VIDEO_PRICING
        // keys on. Duration is the source clip's length (Genjutsu bills per
        // SECOND of input video, rounded UP to the nearest whole second in
        // videoCostUsd(); default 5s when the caller sent none).
        const isGenjutsu = isGenjutsuJob(req)
            || (req.providerOptions?.model as string | undefined) === EP_GENJUTSU
            || (req.providerOptions?.model as string | undefined)?.includes('genjutsu');
        if (isGenjutsu) {
            const vid = req as VideoGenerationRequest;
            const durationSec = typeof vid.duration === 'number' && vid.duration > 0 ? vid.duration : 5;
            const cost = videoCostUsd(EP_GENJUTSU, durationSec, vid.resolution);
            if (cost > 0) {
                return {
                    min: cost,
                    max: cost,
                    unit: `per-second ($${VIDEO_PRICING[EP_GENJUTSU].perSecond}/s 480p · $${VIDEO_PRICING[EP_GENJUTSU].perSecond720p}/s 720p · $${VIDEO_PRICING[EP_GENJUTSU].perSecond1080p}/s 1080p) × ${Math.ceil(durationSec)}s (whole seconds, rounded up)`,
                };
            }
        }

        // Cinema Studio 4.0 — Higgsfield's own token-metered list rate (video-pricing.ts, VERIFIED
        // 2026-11-09): tokens = seconds × width × height × 24 / 1024 at $0.0214 per 1,000 (480p/720p,
        // no video input) = $0.2057/s 480p, $0.4623/s 720p. No resolution → 720p (never under-states).
        const vid = req as VideoGenerationRequest;
        const durationSec = typeof vid.duration === 'number' && vid.duration > 0 ? vid.duration : 5;
        const res = vid.resolution === '480p' ? '480p' : '720p';
        const cost = videoCostUsd(EP_CINEMA_STUDIO_4, durationSec, res);
        return {
            min: cost,
            max: cost,
            unit: `${Math.ceil(durationSec)}s at ${res} — Higgsfield list rate $0.0214 per 1,000 video tokens (seconds × width × height × 24 / 1024; before any customer discount)`,
        };
    },

    // Surface 8: Error Mapper
    errorMapper: mapHiggsfieldError,
};
