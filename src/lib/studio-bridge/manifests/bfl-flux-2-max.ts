/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — BFL FLUX.2 Max (Black Forest Labs, direct)

   Capabilities: character-composite (ref-composite), inpaint (prompt edit).
   Extracted from: src/lib/ai/image-router.ts 'flux-kontext' (~479) and
   'flux-inpaint' (~674) — SAME endpoint (api.bfl.ai/v1/flux-2-max), SAME
   params, SAME prices. BRIDGE-S3: this manifest is wireVerified:false —
   the legacy image-router entries stay as the fallback until Axon proves
   bfl-flux-2-max with one real run and flips wireVerified to true.

   Auth: x-key header (BFL's own scheme, never Authorization: Bearer).
   Async: BFL is submit (POST) → poll (GET polling_url) — no fal queue.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    ImageGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
} from '../types';
import type { KeyBag } from '@/lib/ai/key-bag';
import { urlToBase64 } from '@/lib/ai/provider-utils';
import { ProviderJobFailedError } from '../provider-job-failed';

const BFL_URL = 'https://api.bfl.ai/v1/flux-2-max';

// ── Payload compression (owner note from the legacy code: BFL drops the
//    connection, ECONNRESET, when the JSON payload is too large — resize to
//    max 1024px / JPEG 80% before sending). Runs in prepareRequest (async)
//    since requestTransformer is sync-only by contract. ──
async function compressImageForAPI(base64OrDataUri: string, maxDim = 1024, quality = 80): Promise<string> {
    try {
        // registry.ts is imported by client components, so a plain import('sharp') here pulls
        // sharp → detect-libc (fs/child_process) into the browser bundle and blanks the app.
        // The ignore comments keep the bundler out; this only ever runs server-side (prepareRequest).
        const sharp = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ 'sharp')).default;
        const raw = base64OrDataUri.includes(',') ? base64OrDataUri.split(',')[1] : base64OrDataUri;
        const inputBuf = Buffer.from(raw, 'base64');
        const compressed = await sharp(inputBuf)
            .resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality })
            .toBuffer();
        return compressed.toString('base64');
    } catch (err) {
        console.warn('[bfl-flux-2-max] sharp compression failed, using raw base64:', (err as Error).message);
        return base64OrDataUri.includes(',') ? base64OrDataUri.split(',')[1] : base64OrDataUri;
    }
}

async function toCompressedB64(src: string): Promise<string> {
    const raw = src.startsWith('data:') ? src : await urlToBase64(src);
    return compressImageForAPI(raw);
}

/** Resolves + compresses every image/locationImage/ref into plain base64 (no
 *  data: prefix) BEFORE requestTransformer runs, since requestTransformer is
 *  sync and sharp/urlToBase64 are not. Stashes the result back onto the
 *  request's own fields as data: URIs so requestTransformer can read them
 *  with the same `.startsWith('data:')` convention every other manifest uses. */
async function prepareBflImages(req: GenerationRequest, _ctx: { apiKey: string; keyBag: KeyBag }): Promise<GenerationRequest> {
    const imgReq = req as ImageGenerationRequest;
    const next: ImageGenerationRequest = { ...imgReq };
    if (imgReq.image) {
        next.image = `data:image/jpeg;base64,${await toCompressedB64(imgReq.image)}`;
    }
    if (imgReq.capability === 'character-composite' && imgReq.locationImage) {
        next.locationImage = `data:image/jpeg;base64,${await toCompressedB64(imgReq.locationImage)}`;
    }
    if (imgReq.capability === 'character-composite' && imgReq.allReferenceImages) {
        const propRefs = imgReq.allReferenceImages.filter(r => r.type !== 'character' && r.type !== 'location');
        const compressed = await Promise.all(
            propRefs.slice(0, 6).map(async (r) => ({ ...r, dataUrl: `data:image/jpeg;base64,${await toCompressedB64(r.dataUrl)}` })),
        );
        // Preserve order/identity of non-prop refs; swap only the compressed prop refs in.
        next.allReferenceImages = imgReq.allReferenceImages.map(r => {
            const match = compressed.find(c => c.label === r.label && c.type === r.type);
            return match ?? r;
        });
    }
    return next as GenerationRequest;
}

const DIMS: Record<string, { width: number; height: number }> = {
    '16:9': { width: 1920, height: 1080 },
    '9:16': { width: 1080, height: 1920 },
    '1:1': { width: 1024, height: 1024 },
    '4:3': { width: 1440, height: 1080 },
    '3:2': { width: 1620, height: 1080 },
};

function stripDataPrefix(dataUrl: string): string {
    return dataUrl.startsWith('data:') ? dataUrl.split(',')[1] : dataUrl;
}

function mapBflError(status: number, body?: string): MappedError {
    const lower = (body || '').toLowerCase();
    if (status === 401 || status === 403) {
        return { category: 'auth_failed', userMessage: 'Black Forest Labs API key is invalid or expired. Check Settings.', retryable: false };
    }
    if (status === 429) {
        return { category: 'rate_limited', userMessage: 'Black Forest Labs rate limit reached. Wait a moment and try again.', retryable: true };
    }
    if (status === 402 || lower.includes('insufficient') || lower.includes('credit')) {
        return { category: 'insufficient_credits', userMessage: 'Insufficient Black Forest Labs credits.', retryable: false };
    }
    if (status === 413 || lower.includes('too large')) {
        return { category: 'payload_too_large', userMessage: 'Image payload too large for FLUX.2 Max. Try a smaller image.', retryable: false };
    }
    return {
        category: 'unknown',
        userMessage: `Black Forest Labs error (${status}): ${(body || 'Unknown error').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

async function validateBflKey(key: string): Promise<ValidationResult> {
    // BFL has no documented free key-check endpoint; a cheap GET against the
    // account-status-ish root at least proves the key is syntactically live.
    // Never a billable job (same house law as validateFalKey).
    try {
        const res = await fetch('https://api.bfl.ai/v1/flux-2-max', { method: 'GET', headers: { 'x-key': key } });
        if (res.status === 401 || res.status === 403) {
            const text = await res.text().catch(() => '');
            return { ok: false, reason: `BFL says: ${text.slice(0, 200) || 'key rejected'}` };
        }
        return { ok: true };
    } catch {
        return { ok: true, reason: "Couldn't check from here — network reachability only, not a verdict on your key." };
    }
}

export const bflFlux2MaxManifest: ProviderManifest = {
    id: 'bfl-flux-2-max',
    name: 'FLUX.2 Max',
    organization: 'Black Forest Labs',
    description: 'FLUX.2 Max direct from Black Forest Labs — multi-reference composite and prompt-driven edit.',

    billingUrl: 'https://api.bfl.ai/dashboard',
    brandColor: 'hsl(20, 70%, 50%)',

    capabilities: ['character-composite', 'inpaint'],
    priority: 3, // behind the proven composite/inpaint manifests (nano-banana, fal-nano-banana, fal-flux-fill)

    resolutions: ['1080p'],
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:2'],
    // BRIDGE-S3 (2026-11-06): unproven — stays off route()'s dispatch (resolveManifestForCapability
    // only selects wireVerified providers) until Axon runs it for real and flips this to true.
    wireVerified: false,
    aggregator: false,

    auth: {
        type: 'apiKey',
        envVar: 'BFL_API_KEY',
        clientField: 'bflKey',
        signupUrl: 'https://api.bfl.ai',
        validate: validateBflKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'x-key': key },
        }),
    },

    models: [
        {
            id: 'flux-2-max',
            name: 'FLUX.2 [max]',
            sourceUrl: 'https://docs.bfl.ml/api-reference/models/generate-or-edit-an-image-with-flux2-[max',
            checkedAt: '2026-11-24',
            technicalName: 'flux-2-max',
            costPerUnit: 0.2, // credits-based at BFL; matches the legacy fallback estimate
            unit: 'per-image',
            supportedFeatures: ['multi-reference', 'character-composite', 'prompt-edit'],
            supportedAspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:2'],
        },
    ],

    prepareRequest: (req, ctx) => prepareBflImages(req, ctx),

    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        const dims = DIMS[req.aspectRatio || '16:9'] || DIMS['16:9'];

        if (req.capability === 'character-composite') {
            if (!imgReq.image || !imgReq.locationImage) {
                throw new Error('bfl-flux-2-max composite requires both a character image and a location image.');
            }
            const promptParts: string[] = ['IMAGE 1 is the character reference. IMAGE 2 is the location reference.'];
            const extraRefs: Record<string, string> = {};
            const propRefs = (imgReq.allReferenceImages || []).filter(r => r.type !== 'character' && r.type !== 'location');
            let imgIdx = 3;
            for (const ref of propRefs.slice(0, 6)) {
                extraRefs[`input_image_${imgIdx}`] = stripDataPrefix(ref.dataUrl);
                promptParts.push(`IMAGE ${imgIdx} is the ${ref.label || ref.type} reference.`);
                imgIdx++;
            }
            promptParts.push(`\n${req.prompt}\n\nGenerate a cinematic composition combining the character from IMAGE 1 into the environment of IMAGE 2.`);
            if (imgReq.characterDescription) promptParts.push(`The character is: ${imgReq.characterDescription}`);

            return {
                url: BFL_URL,
                method: 'POST',
                headers: { accept: 'application/json', 'Content-Type': 'application/json' },
                body: {
                    prompt: promptParts.join('\n'),
                    input_image: stripDataPrefix(imgReq.image),
                    input_image_2: stripDataPrefix(imgReq.locationImage),
                    ...extraRefs,
                    width: dims.width,
                    height: dims.height,
                    output_format: 'jpeg',
                    guidance: 4.5,
                    steps: 50,
                },
            };
        }

        // inpaint
        if (!imgReq.image) throw new Error('bfl-flux-2-max inpaint requires an image.');
        return {
            url: BFL_URL,
            method: 'POST',
            headers: { accept: 'application/json', 'Content-Type': 'application/json' },
            body: {
                prompt: req.prompt || 'Edit this image',
                input_image: stripDataPrefix(imgReq.image),
                width: 1920,
                height: 1080,
                guidance: 30,
                steps: 50,
            },
        };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { sample?: string } | null;
        const sampleUrl = data?.sample;
        if (!sampleUrl) throw new Error('bfl-flux-2-max returned no image URL.');
        return {
            provider: 'bfl-flux-2-max',
            capability: req.capability,
            outputUrl: sampleUrl,
            cdnUrl: sampleUrl.startsWith('http') ? sampleUrl : undefined,
            cost: 0.2,
        };
    },

    asyncLifecycle: {
        pollTimeoutMs: 3 * 60 * 1000, // 180s, matching the legacy poll ceiling
        submit: async (body, key) => {
            const res = await fetch(BFL_URL, {
                method: 'POST',
                headers: { accept: 'application/json', 'content-type': 'application/json', 'x-key': key },
                body: JSON.stringify(body),
            });
            if (!res.ok) {
                const text = await res.text().catch(() => '');
                throw new Error(`FLUX.2 Max submit error (${res.status}): ${text.slice(0, 300)}`);
            }
            const data = await res.json() as { id?: string; polling_url?: string };
            if (!data.polling_url) throw new Error('FLUX.2 Max submit returned no polling_url.');
            return { jobId: data.id || data.polling_url, pollUrl: data.polling_url };
        },
        poll: async (pollUrl, key) => {
            const res = await fetch(pollUrl, { headers: { 'x-key': key } });
            const data = await res.json() as { status?: string; result?: { sample?: string } };
            if (data.status === 'Ready') return { done: true, result: data.result };
            if (data.status === 'Error' || data.status === 'Failed') {
                throw new ProviderJobFailedError(`FLUX.2 Max generation failed: ${JSON.stringify(data)}`);
            }
            return { done: false };
        },
        // No documented BFL cancel endpoint — omitted (cancelNote() in routing.ts
        // already says plainly "no cancel, may still run and bill" when absent).
    },

    costEstimator: (): CostEstimate => ({ min: 0.2, max: 0.2, unit: 'per image' }),

    errorMapper: mapBflError,
};
