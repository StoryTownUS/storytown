/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — First Manifest: fal-nano-banana
   
   Provider: fal.ai · Nano Banana Pro (Gemini 3 Pro Image) AND Nano Banana 2 (Gemini 3.1 Flash Image)
   Door name: 'Nano Banana (fal)' — the door serves BOTH models, so it never carries one model's name
   (model-names-1, 2026-11-26). No pick → DEFAULT_PICTURE_MODEL (../default-picture-model.ts).
   Capabilities: text-to-image, character-composite, instruct-edit
   Auth: API key (FAL_KEY)
   Pricing: $0.15/image (verified 2026-04-29 against fal.ai/models/fal-ai/nano-banana-pro)
            $0.30/image for 4K outputs (2x standard rate)
   
   Extracted from: src/lib/ai/image-router.ts lines 766-932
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
import { DEFAULT_PICTURE_MODEL } from '../default-picture-model';

// ─── Named-reference hosting (owner #15 / job 5) ───
// A `data:` URI carries NO name, so the model can never see "sal.jpg" from it.
// For every reference WITH a filename whose dataUrl is a data: URI, upload the
// bytes to fal's CDN under that name and swap the dataUrl for the returned URL
// (fal's image_urls are URLs only). Refs without a filename — or already-public
// URLs — pass through untouched. The key comes from the request's key bag (BYOK);
// an upload failure is LOUD and names the file — never silently drop the picture.
export async function hostNamedReferences(req: GenerationRequest, apiKey: string, keyBag: KeyBag): Promise<GenerationRequest> {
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

// ─── Shapes each fal model takes (sent as-is) ───
const PRO_SHAPES = ['1:1', '16:9', '9:16', '4:3', '3:4'];
/** Step 4d: fal's own schema for fal-ai/nano-banana-2 AND fal-ai/nano-banana-2/edit (NanoBanana2Input /
 *  NanoBanana2EditInput.aspect_ratio enum, https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/nano-banana-2,
 *  read 2026-11-16) — every shape ON. 'auto' (the model picks) is accepted on the wire but has no fixed size, so it is
 *  not offered as a shape. */
export const NB2_SHAPES = ['21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16', '4:1', '1:4', '8:1', '1:8'];

/** The shape on the wire: the asked one when this model takes it, else a LOUD stop — never a quiet 16:9 (Step 4d;
 *  callers send the engine's closest shape via picture-cell engineShape, so this only fires on a caller bug). */
function falShape(model: 'nano-banana-2' | 'nano-banana-pro', asked: string | undefined): string {
    const a = asked || '16:9';
    const ok = model === 'nano-banana-2' ? [...NB2_SHAPES, 'auto'] : PRO_SHAPES;
    if (!ok.includes(a)) throw new Error(`${falModelName(model)} on fal can't make ${a}. It makes ${ok.filter((x) => x !== 'auto').join(', ')}. Nothing was sent.`);
    return a;
}

// ─── Key Validation ───
// Extracted from SettingsPanel.tsx:187-216
// Uses flux/schnell as a lightweight auth-check endpoint.
// fal.ai keys are account-level (not model-restricted),
// so any valid fal key passes this check regardless of which models are enabled.
// ─── Error Mapping ───
export function mapFalError(status: number, body?: string): MappedError {
    const bodyLower = (body || '').toLowerCase();

    if (status === 401 || status === 403) {
        return {
            category: 'auth_failed',
            userMessage: 'fal.ai API key is invalid or expired. Check Settings.',
            retryable: false,
        };
    }
    if (status === 429) {
        return {
            category: 'rate_limited',
            userMessage: 'fal.ai rate limit reached. Wait a moment and try again.',
            retryable: true,
        };
    }
    if (status === 402 || bodyLower.includes('insufficient') || bodyLower.includes('credit')) {
        return {
            category: 'insufficient_credits',
            userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.',
            retryable: false,
        };
    }
    if (status === 413 || bodyLower.includes('too large') || bodyLower.includes('payload')) {
        return {
            category: 'payload_too_large',
            userMessage: 'Image payload too large for fal.ai. Try a smaller image.',
            retryable: false,
        };
    }
    if (bodyLower.includes('content') && (bodyLower.includes('filter') || bodyLower.includes('policy') || bodyLower.includes('safety'))) {
        return {
            category: 'content_filtered',
            userMessage: 'fal.ai content filter triggered. Revise the prompt.',
            retryable: false,
        };
    }
    return {
        category: 'unknown',
        userMessage: `fal.ai error (${status}): ${(body || 'Unknown error').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── The Manifest ───

/** The fal endpoint for the picked model (exact-model door, Bridge S3b). None picked → THE one default (DEFAULT_PICTURE_MODEL). */
export function falModelFor(req: GenerationRequest): 'nano-banana-2' | 'nano-banana-pro' {
    const picked = String((req.providerOptions as Record<string, unknown> | undefined)?.model ?? '');
    if (picked.startsWith('nano-banana-2')) return 'nano-banana-2';
    if (picked.startsWith('nano-banana-pro')) return 'nano-banana-pro';
    return DEFAULT_PICTURE_MODEL.byDoor['fal-nano-banana'];
}

/** The maker's name of the fal model this request runs (the models[] entry), never the door's. */
const falModelName = (m: 'nano-banana-2' | 'nano-banana-pro'): string => falNanoBananaManifest.models.find((x) => x.id === m)?.name ?? m;

/** Real fal price per picture. Pro $0.15 (4K ×2); NB2 $0.08 at 1K, 2K ×1.5, 4K ×2, 0.5K ×0.75. */
export function falPrice(model: string, resolution?: string): number {
    if (model === 'nano-banana-2') {
        const x = resolution === '4K' ? 2 : resolution === '2K' ? 1.5 : resolution === '512' || resolution === '0.5K' ? 0.75 : 1;
        return Math.round(0.08 * x * 1000) / 1000;
    }
    return resolution === '4K' ? 0.3 : 0.15;
}

export const falNanoBananaManifest: ProviderManifest = {
    id: 'fal-nano-banana',
    name: 'Nano Banana (fal)',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/nano-banana-2', 'fal-ai/nano-banana-2/edit', 'fal-ai/nano-banana-pro', 'fal-ai/nano-banana-pro/edit'],
    description: 'Google Nano Banana Pro (Gemini 3 Pro Image) and Nano Banana 2 (Gemini 3.1 Flash Image) via fal.ai.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    // Surface 1: Capabilities
    // 'instruct-edit' rides the SAME /edit endpoint as character-composite (the source
    // image goes in image_urls) — a location's four walls are edits of its main picture,
    // so they must come from the same model that made it (owner-approved 2026-10-30, t_b0b9246e).
    capabilities: ['text-to-image', 'character-composite', 'instruct-edit'],
    priority: 2, // Fallback behind nano-banana (Gemini direct)

    // M3.3: Resolution + Wire Verification
    resolutions: ['1080p'],
    aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    wireVerified: true,
    aggregator: true,

    // Surface 2: Auth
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

    // Surface 3: Models
    models: [
        {
            id: 'nano-banana-pro',
            name: 'Nano Banana Pro',
            sourceUrl: 'https://aistudio.google.com/docs/models/gemini-3-pro-image',
            checkedAt: '2026-11-24',
            technicalName: 'Gemini 3 Pro · via fal.ai',
            costPerUnit: 0.15,
            unit: 'per-image',
            supportedFeatures: ['text-rendering', 'character-consistency', 'web-search'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: ['1024x1024', '1792x1024', '1024x1792', '1024x768', '768x1024'],
        },
        {
            // Exact-model door (Bridge S3b): the REAL Nano Banana 2 on fal — never Pro in its place.
            // $0.08/image at 1K; 2K ×1.5, 4K ×2, 0.5K ×0.75 (fal.ai/models/fal-ai/nano-banana-2, 2026-11-06).
            id: 'nano-banana-2',
            name: 'Nano Banana 2',
            sourceUrl: 'https://aistudio.google.com/docs/models/gemini-3.1-flash-image',
            checkedAt: '2026-11-24',
            technicalName: 'Gemini 3.1 Flash Image · via fal.ai',
            costPerUnit: 0.08,
            unit: 'per-image',
            supportedFeatures: ['text-rendering', 'character-consistency', 'web-search', 'multi-reference', 'character-composite'],
            supportedAspectRatios: NB2_SHAPES,
            supportedSizes: ['1024x1024', '1792x1024', '1024x1792', '1024x768', '768x1024'],
        },
        {
            id: 'nano-banana-pro/edit',
            name: 'Nano Banana Pro Edit',
            sourceUrl: 'https://aistudio.google.com/docs/models/gemini-3-pro-image',
            checkedAt: '2026-11-24',
            technicalName: 'Gemini 3 Pro Edit · via fal.ai',
            costPerUnit: 0.15,
            unit: 'per-image',
            supportedFeatures: ['multi-reference', 'character-composite'],
            supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
            supportedSizes: ['1024x1024', '1792x1024', '1024x1792', '1024x768', '768x1024'],
        },
    ],

    // Hosts any NAMED data: reference on fal's CDN before the wire body is built,
    // so image_urls carries real URLs and the model can tell the files apart (#15).
    prepareRequest: (req: GenerationRequest, ctx) => hostNamedReferences(req, ctx.apiKey, ctx.keyBag),

    // Surface 4: Request Transformer
    requestTransformer: (req: GenerationRequest) => {
        // This manifest only handles image capabilities — narrow the union
        const imgReq = req as ImageGenerationRequest;
        // Which model: the one picked (providerOptions.model), DEFAULT_PICTURE_MODEL when none — never swapped.
        const falModel = falModelFor(req);
        const aspectRatio = falShape(falModel, req.aspectRatio);
        const resolution = imgReq.resolution || '2K';
        const isComposite = req.capability === 'character-composite';
        // 'instruct-edit' (a location's four walls) shares the composite send path: the
        // source image rides image_urls to /edit. Only the composite framing text differs.
        //
        // #38: a plain text-to-image request that carries REFERENCE PICTURES must ALSO go to
        // /edit — the text-to-image endpoint takes the prompt only, so refs sent there are
        // silently dropped. The picker (storyboard / image tool) sends the shot's background
        // crop + character pictures in `allReferenceImages`; those must reach the model. The
        // detection is by refs present, not by capability (a text-to-image call can carry refs).
        const hasReferences = (req as ImageGenerationRequest).allReferenceImages?.some(
            (r) => r.dataUrl && !r.dataUrl.startsWith('blob:'),
        ) ?? false;
        const isEdit = isComposite || req.capability === 'instruct-edit' || hasReferences;

        // Picture settings — built from the shared spec (lib/picture-settings), always
        // sent explicitly, keyed by the spec's `sendAs`; the AD's choice when valid,
        // otherwise the maker's default (system_prompt '', enable_web_search false,
        // safety_tolerance '4'). `seed` is the ONE field with no maker default: the
        // API's documented behavior for a blank seed is "random", so a blank seed is
        // OMITTED (never sent as '') and a filled seed must be a whole number —
        // anything else fails LOUDLY here, never silently.
        const po = (req.providerOptions ?? {}) as PictureValues;
        const settings = pictureApiFields('fal-nano-banana', po);
        if (!settings) throw new Error('fal-nano-banana has no picture-settings spec — refusing to send hidden maker defaults.');
        const settingsBody: Record<string, number | boolean | string> = { ...settings };
        delete settingsBody.seed;
        const seedText = String(settings.seed ?? '').trim();
        if (seedText !== '' && !/^-?\d+$/.test(seedText)) {
            throw new Error(`${falModelName(falModel)}'s Seed expects a whole number (blank = random), got "${seedText}".`);
        }
        const seedField = seedText === '' ? {} : { seed: parseInt(seedText, 10) };

        if (isEdit) {
            // Composite / instruct-edit path: use /edit endpoint with image_urls
            const imageUrls: string[] = [];

            if (imgReq.image && !imgReq.image.startsWith('blob:')) {
                imageUrls.push(imgReq.image);
            }
            if (imgReq.locationImage && !imgReq.locationImage.startsWith('blob:')) {
                imageUrls.push(imgReq.locationImage);
            }
            if (imgReq.allReferenceImages) {
                for (const ref of imgReq.allReferenceImages) {
                    if (ref.dataUrl && !ref.dataUrl.startsWith('blob:') && !imageUrls.includes(ref.dataUrl)) {
                        imageUrls.push(ref.dataUrl);
                    }
                }
            }

            // Build the prompt. Composite gets the reference-framing preamble; a plain
            // instruct-edit (location wall) sends the user's instruction straight through —
            // the source image is already in image_urls.
            const promptParts: string[] = [];
            if (isComposite) {
                if (imageUrls.length >= 2) {
                    promptParts.push(
                        'IMAGE 1 is the character reference. IMAGE 2 is the location reference.',
                        'Place the EXACT person from the character reference into the location from the location reference.',
                        'Match the character\'s face, age, skin tone, hairstyle, body type, and clothing EXACTLY.',
                        'Match the background/environment EXACTLY from the location reference.',
                    );
                } else if (imageUrls.length === 1) {
                    promptParts.push('Using the provided reference image, ');
                }
                promptParts.push(`SCENE: ${req.prompt}`);
                if (imgReq.characterDescription) {
                    promptParts.push(`The character is: ${imgReq.characterDescription}`);
                }
            } else {
                promptParts.push(req.prompt);
            }

            return {
                url: `https://fal.run/fal-ai/${falModel}/edit`,
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    // Authorization header is injected by the routing layer
                },
                body: {
                    prompt: promptParts.join('\n'),
                    image_urls: imageUrls,
                    aspect_ratio: aspectRatio,
                    num_images: 1,
                    resolution,
                    output_format: 'png',
                    ...settingsBody,
                    ...seedField,
                },
            };
        }

        // Text-to-image path
        return {
            url: `https://fal.run/fal-ai/${falModel}`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: {
                prompt: req.prompt,
                aspect_ratio: aspectRatio,
                num_images: 1,
                resolution,
                output_format: 'png',
                ...settingsBody,
                ...seedField,
            },
        };
    },

    // Surface 5: Response Transformer
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { images?: Array<{ url: string }> };
        const imageUrl = data?.images?.[0]?.url;

        const m = falModelFor(req);
        if (!imageUrl) {
            throw new Error(`fal.ai ${falModelName(m)} returned no image URL`);
        }

        return {
            provider: 'fal-nano-banana',
            capability: req.capability,
            outputUrl: imageUrl,
            // fal.ai always returns public HTTP CDN URLs (https://v3b.fal.media/...)
            cdnUrl: imageUrl.startsWith('http') ? imageUrl : undefined,
            cost: falPrice(m, (req as ImageGenerationRequest).resolution || '2K'),
            metadata: { model: m },
        };
    },

    // Surface 6: Async Lifecycle — omitted (fal.run is synchronous)
    // The routing dispatcher branches on `if (manifest.asyncLifecycle)`.

    // Surface 7: Cost Estimator
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const imgReq = req as ImageGenerationRequest;
        const is4K = imgReq.resolution === '4K';
        const cost = falPrice(falModelFor(req), imgReq.resolution || '2K'); // the wire sends 2K when unset

        return {
            min: cost,
            max: cost,
            unit: is4K ? 'per 4K image' : 'per image',
        };
    },

    // Surface 8: Error Mapper
    errorMapper: mapFalError,
};
