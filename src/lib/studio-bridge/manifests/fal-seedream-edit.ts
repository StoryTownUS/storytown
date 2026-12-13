/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-seedream-edit (unified edit + multi-image composite)

   Provider: fal.ai · Seedream 4.0 Edit (ByteDance)
   Capabilities: image-edit, character-composite (unified gen+edit; multi-image
                 composite — dress/place a subject, combine references)
   Auth: API key (FAL_KEY)  — BYOK, house law 1 (reuses the fal key)

   Endpoint verified against fal's official model page (2026-09-29) and docs
   (2026-10-12, https://fal.ai/docs/model-api-reference/image-generation-api/bytedance-seedream-v4):
     POST https://fal.run/fal-ai/bytedance/seedream/v4/edit
       (Endpoint ID: fal-ai/bytedance/seedream/v4/edit)
     https://fal.ai/models/fal-ai/bytedance/seedream/v4/edit/api
   Input:  { prompt, image_urls: [ ... ], image_size }  — one or more reference frames;
           prompt is the unified edit/composite instruction. image_size enum includes
           'auto' (per fal docs: output follows the input image's aspect) alongside the
           fixed-ratio enums (square_hd/square/portrait_4_3/portrait_16_9/landscape_4_3/
           landscape_16_9) or an explicit { width, height } object.
   Output: { images: [{ url, width, height, content_type }] }
   Cost:   $0.03 / image (fal.ai/models/fal-ai/bytedance/seedream/v4/edit, 2026-09-29).

   PROMPT REWRITE (owner rule 2026-10-22: any model-side rewrite is a VISIBLE choice,
   default OFF): Seedream 4.0 Edit exposes `enhance_prompt_mode` with NO off value —
   the enum is only 'standard' | 'fast' (maker default 'standard'). Verified against the fal
   llms.txt / model API page on 2026-10-22 (https://fal.ai/models/fal-ai/bytedance/seedream/v4/edit/api):
   no 'disabled'/'off'/'none' value exists. So the least-rewriting value 'fast' is sent by
   DEFAULT; the panel says "Seedream always rewrites your prompt; there is no Off".
   All three prompt-affecting settings (enhance_prompt_mode, enable_safety_checker, seed)
   come from the shared spec `src/lib/picture-settings/fal-seedream-edit.ts` via
   pictureApiFields — always sent explicitly, keyed by the spec's `sendAs`; `seed` is the
   ONE field with no maker default (blank = the documented "random", so blank is OMITTED,
   never sent as '').

   Synchronous (fal.run) — no asyncLifecycle, mirrors fal-nano-banana.
   wireVerified: TRUE — live-verified 2026-10-12 by headdev, real fal generation
   (coat recolored correctly; FOUND & FIXED here: a 2:1 source frame came back square —
   the wire sent no image_size so fal defaulted to square_hd. Fix: send image_size
   derived from req.aspectRatio when given, else 'auto' so fal matches the source frame).

   NODE-SAFE: no Node-only imports (no sharp/fs/child_process/process.env).
   ═══════════════════════════════════════════════════════════════ */

import { pictureApiFields, type PictureValues } from '@/lib/picture-settings';
import { uploadToFalCdn } from '@/lib/ai/provider-utils';
import type { KeyBag } from '@/lib/ai/key-bag';
import type {
    ProviderManifest,
    GenerationRequest,
    ImageGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
} from '../types';
import { validateFalKey } from '../fal-key-check';

// ─── Named-reference hosting (owner #15 / job 5) ───
// A `data:` URI carries NO name, so the model can never see "sal.jpg" from it.
// For every reference WITH a filename whose dataUrl is a data: URI, upload the
// bytes to fal's CDN under that name and swap the dataUrl for the returned URL
// (fal's image_urls are URLs only). Refs without a filename — or already-public
// URLs — pass through untouched. The key comes from the request's key bag (BYOK);
// an upload failure is LOUD and names the file — never silently drop the picture.
async function hostNamedReferences(req: GenerationRequest, apiKey: string, keyBag: KeyBag): Promise<GenerationRequest> {
    const imgReq = req as ImageGenerationRequest;
    const refs = imgReq.allReferenceImages;
    if (!refs || refs.length === 0) return req;

    const falKey = (apiKey || keyBag['FAL_KEY'] || '').trim();

    const next = await Promise.all(refs.map(async (ref) => {
        const isNamedDataUri = !!ref.filename && typeof ref.dataUrl === 'string' && ref.dataUrl.startsWith('data:');
        if (!isNamedDataUri) return ref;
        if (!falKey) {
            throw new Error(`Couldn't upload ${ref.filename} to fal: no fal key available on this request.`);
        }
        try {
            const url = await uploadToFalCdn(ref.dataUrl, falKey, ref.filename);
            return { ...ref, dataUrl: url };
        } catch (err) {
            const why = err instanceof Error ? err.message : String(err);
            throw new Error(`Couldn't upload ${ref.filename} to fal: ${why}`);
        }
    }));

    return { ...imgReq, allReferenceImages: next } as GenerationRequest;
}

// ─── Aspect ratio → Seedream v4 image_size enum (keeps the shot's aspect; fal
//     defaults to square_hd when image_size is omitted — the square-output bug
//     found in the 2026-10-12 live test, see header note) ───
const IMAGE_SIZE_MAP: Record<string, string> = {
    '1:1': 'square_hd',
    '16:9': 'landscape_16_9',
    '4:3': 'landscape_4_3',
    '9:16': 'portrait_16_9',
    '3:4': 'portrait_4_3',
};

// ─── Key Validation (same lightweight fal auth-check as the other fal manifests) ───
// ─── Error Mapping (fal) ───
function mapFalError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('payload')) return { category: 'payload_too_large', userMessage: 'Image payload too large for fal.ai. Try a smaller image.', retryable: false };
    if (b.includes('content') && (b.includes('filter') || b.includes('policy') || b.includes('safety'))) return { category: 'content_filtered', userMessage: 'fal.ai content filter triggered. Revise the prompt.', retryable: false };
    return { category: 'unknown', userMessage: `fal.ai Seedream 4 Edit error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

// ─── The Manifest ───
export const falSeedreamEditManifest: ProviderManifest = {
    id: 'fal-seedream-edit',
    name: 'Seedream 4.0 Edit',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/bytedance/seedream/v4/edit'],
    description: 'Unified image edit + multi-image composite (Seedream 4.0 Edit, ByteDance) via fal.ai — place/dress a subject or combine references from one instruction.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['instruct-edit', 'character-composite'],
    priority: 3, // behind nano-banana (1) and flux-kontext (2) for instruct-edit

    resolutions: ['1080p'],
    aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    wireVerified: true, // live-verified 2026-10-12 by headdev, real fal generation
    aggregator: true,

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

    models: [
        {
            id: 'seedream-v4-edit',
            name: 'Seedream 4.0 (edit)',
            sourceUrl: 'https://seed.bytedance.com/en/seedream4_0',
            checkedAt: '2026-11-24',
            technicalName: 'bytedance/seedream/v4/edit · via fal.ai',
            costPerUnit: 0.03,
            unit: 'per-image',
            supportedFeatures: ['unified-edit', 'multi-image', 'character-composite', 'prompt-rewrite'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: [],
        },
    ],

    // Hosts any NAMED data: reference on fal's CDN before the wire body is built,
    // so image_urls carries real URLs and the model can tell the files apart (#15).
    prepareRequest: (req: GenerationRequest, ctx) => hostNamedReferences(req, ctx.apiKey, ctx.keyBag),

    // Request: fal-ai/bytedance/seedream/v4/edit { prompt, image_urls: [...] }
    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;

        // Collect every usable reference frame (skip client-only blob: URLs, dedupe).
        const imageUrls: string[] = [];
        if (imgReq.image && !imgReq.image.startsWith('blob:')) imageUrls.push(imgReq.image);
        if (imgReq.locationImage && !imgReq.locationImage.startsWith('blob:') && !imageUrls.includes(imgReq.locationImage)) {
            imageUrls.push(imgReq.locationImage);
        }
        if (imgReq.allReferenceImages) {
            for (const ref of imgReq.allReferenceImages) {
                if (ref.dataUrl && !ref.dataUrl.startsWith('blob:') && !imageUrls.includes(ref.dataUrl)) {
                    imageUrls.push(ref.dataUrl);
                }
            }
        }

        // Loud error: an edit/composite with no reference frame is a bug, not a silent no-op.
        if (imageUrls.length === 0) {
            throw new Error(
                'Seedream 4.0 Edit requires at least one reference image. ' +
                'Provide req.image (or locationImage / allReferenceImages) for the edit/composite.',
            );
        }

        // Keep the shot's aspect: use the request's aspectRatio when given; otherwise
        // 'auto' tells fal to match the source image's own aspect (fal docs) rather
        // than silently defaulting to square_hd (the bug the live test found).
        const imageSize = req.aspectRatio
            ? (IMAGE_SIZE_MAP[req.aspectRatio] ?? 'auto')
            : 'auto';

        // Picture settings — built from the shared spec (lib/picture-settings/fal-seedream-edit),
        // always sent explicitly, keyed by the spec's `sendAs`; the AD's choice when valid,
        // otherwise the spec default. `enhance_prompt_mode` is ALWAYS sent — 'fast' (the
        // least rewriting) unless a fuller rewrite was chosen; there is NO off value on the
        // maker's enum. `seed` is the ONE field with no maker default: the API's documented
        // behavior for an unset seed is "random", so a blank seed is OMITTED (never sent as
        // '') and a filled seed must be a whole number — anything else fails LOUDLY here.
        const po = (req.providerOptions ?? {}) as PictureValues;
        const settings = pictureApiFields('fal-seedream-edit', po);
        if (!settings) throw new Error('fal-seedream-edit has no picture-settings spec — refusing to send hidden maker defaults.');
        const settingsBody: Record<string, number | boolean | string> = { ...settings };
        delete settingsBody.seed;
        const seedText = String(settings.seed ?? '').trim();
        if (seedText !== '' && !/^-?\d+$/.test(seedText)) {
            throw new Error(`Seedream 4.0 Edit's Seed expects a whole number (blank = random), got "${seedText}".`);
        }
        const seedField: Record<string, number> = seedText === '' ? {} : { seed: parseInt(seedText, 10) };

        return {
            url: 'https://fal.run/fal-ai/bytedance/seedream/v4/edit',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                prompt: req.prompt,
                image_urls: imageUrls,
                image_size: imageSize,
                num_images: 1,
                ...settingsBody,
                ...seedField,
            },
        };
    },

    // Response: { images: [{ url }] } (fallback image.url)
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { images?: Array<{ url?: string }>; image?: { url?: string } };
        const url = data?.images?.[0]?.url || data?.image?.url || '';
        if (!url) throw new Error('fal.ai Seedream 4.0 Edit returned no image URL');
        return {
            provider: 'fal-seedream-edit',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url.startsWith('http') ? url : undefined,
            cost: 0.03,
        };
    },

    // Synchronous (fal.run) — no asyncLifecycle.

    costEstimator: (): CostEstimate => ({ min: 0.03, max: 0.03, unit: 'per image' }),

    errorMapper: mapFalError,
};
