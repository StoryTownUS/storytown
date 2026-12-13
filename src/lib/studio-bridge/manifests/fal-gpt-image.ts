/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-gpt-image (owner 2026-12-11: "we don't have the ChatGPT image model on fal")

   Provider: fal.ai · OpenAI GPT Image 2.6 Sunburst + GPT Image 2.6 Flare — the SAME models the OpenAI-key door
   (./openai.ts) runs; one action, two doors: the grid puts these cells on the same "GPT-Image-2.6 …" rows.
   Endpoints (fal model page https://fal.ai/gpt-image-2.6; schemas read 2026-12-11 from
   https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=<id>):
     openai/gpt-image-2.6/sunburst/text-to-image   openai/gpt-image-2.6/sunburst/edit
     openai/gpt-image-2.6/flare/text-to-image      openai/gpt-image-2.6/flare/edit
   Input  (t2i): { prompt, image_size, quality, reasoning_effort, background, output_format, output_compression,
                   enable_safety_checker, num_images, … }
   Input (edit): the same + image_urls (required, ≤16) + mask_url ("White marks regions to edit and black marks
                 regions to keep") + markup_image_url (not sent: no markup tool in the app). No input_fidelity field.
   image_size: a preset, 'auto', or { width, height } (multiples of 16, max edge 3840, ratio ≤3:1,
               655,360–8,294,400 px). We send the exact real size for the asked shape + size (pixel-table
               FAL_GPT_TABLE: 1K / 2K / 4K × 16:9, 9:16, 1:1, 4:3, 3:4, 3:2, 2:3, 2.39:1 — every entry legal, locked);
               a mask edit sends 'auto' (the mask matches the source). Axon review 2026-12-11: the first cut sent
               OpenAI's 1536×1024 (3:2) for 16:9 — fixed.
   num_images: sent as 1 — the app keeps ONE picture per run (GenerationResult.outputUrl); asking more would bill
               pictures nobody sees. gif / svg output: not wired (a still picture only).
   Output: { images: [{ url, width, height, content_type, … }] }
   Price: token-billed (text $5 in / $10 out, image $8 in / $30 out per 1M — fal llms.txt, same as OpenAI). fal's own
          launch figure: "real Flare text-to-image requests at high quality and low reasoning effort billed about
          $0.053 for a 1024 x 1024 image, $0.041 for 1536 x 1024 … Flare and Sunburst bill at the same rates"
          (https://fal.ai/gpt-image-2.6 FAQ). costPerUnit = $0.053 (that figure); more reasoning costs more.
   Picture settings: ../../picture-settings/fal-gpt-image.ts (copied from the same schemas).
   Synchronous fal.run, same as fal-nano-banana (whose key check / error map / named-ref hosting this reuses).
   wireVerified: FALSE — no real run yet; a picked run is how it gets proven.
   ═══════════════════════════════════════════════════════════════ */

import { pictureApiFields, type PictureValues } from '@/lib/picture-settings';
import type { ProviderManifest, GenerationRequest, ImageGenerationRequest, GenerationResult, CostEstimate } from '../types';
import { validateFalKey } from '../fal-key-check';
import { FAL_GPT_TABLE } from '../pixel-table';
import { hostNamedReferences, mapFalError } from './fal-nano-banana';

type FalGptModel = 'gpt-image-2.6-sunburst' | 'gpt-image-2.6-flare';
const FAL_PATH: Record<FalGptModel, string> = {
    'gpt-image-2.6-sunburst': 'openai/gpt-image-2.6/sunburst',
    'gpt-image-2.6-flare': 'openai/gpt-image-2.6/flare',
};
const DEFAULT_MODEL: FalGptModel = 'gpt-image-2.6-sunburst'; // same default as the OpenAI door (openai.ts DEFAULT_MODEL)
/** fal's published 1024² example (high quality, low reasoning) — https://fal.ai/gpt-image-2.6 FAQ. fal publishes no
 *  per-size / per-quality table (token-billed; llms.txt gives token rates only), so the figure is shown "at 1024×1024". */
const FAL_GPT_PRICE = 0.053;
const FAL_GPT_PRICE_AT = '1024×1024 · high quality · low reasoning (fal\'s example; token-billed)';
const MAX_REFS = 16; // edit schema: "A maximum of 16 images are allowed."


/** The picked model; none picked → Sunburst. Anything else is a loud stop — never a quiet swap. */
export function falGptModelFor(req: GenerationRequest): FalGptModel {
    const picked = String((req.providerOptions as Record<string, unknown> | undefined)?.model ?? '');
    if (!picked) return DEFAULT_MODEL;
    if (picked in FAL_PATH) return picked as FalGptModel;
    throw new Error(`GPT Image on fal runs GPT-Image-2.6 Sunburst or Flare, not "${picked}". Nothing was sent.`);
}

const SETTINGS = Object.keys(FAL_GPT_TABLE) as Array<keyof typeof FAL_GPT_TABLE>;
const SHAPES = Object.keys(FAL_GPT_TABLE['1K']);

/** The exact { width, height } for the asked shape + size (pixel-table FAL_GPT_TABLE — the same numbers the menus show).
 *  No size asked → the first (smallest) one, the size `sendPixels` shows for an unsized send. Unknown = loud. */
export function falGptSize(aspect: string | undefined, resolution: string | undefined): { width: number; height: number } {
    const setting = (resolution || SETTINGS[0]) as keyof typeof FAL_GPT_TABLE;
    const sz = FAL_GPT_TABLE[setting]?.[aspect || '16:9'];
    if (!sz) throw new Error(`GPT Image on fal makes ${SHAPES.join(', ')} at ${SETTINGS.join(' / ')} sizes, not ${aspect || '16:9'} at ${resolution}. Nothing was sent.`);
    const [width, height] = sz.split('x').map(Number);
    return { width, height };
}

/** Picture settings from the shared spec; blank compression is omitted (no maker default), a filled one must be 0–100. */
function settingsBody(req: GenerationRequest): Record<string, unknown> {
    const s = pictureApiFields('fal-gpt-image', (req.providerOptions ?? {}) as PictureValues);
    if (!s) throw new Error('fal-gpt-image has no picture-settings spec — refusing to send hidden maker defaults.');
    const body: Record<string, unknown> = { ...s };
    const c = String(s.output_compression ?? '').trim();
    delete body.output_compression;
    if (c !== '') {
        if (!/^\d+$/.test(c) || +c > 100) throw new Error(`GPT Image's Compression expects a whole number 0–100 (blank = none), got "${c}".`);
        body.output_compression = +c;
    }
    return body;
}

const modelSpec = (id: FalGptModel, name: string) => ({
    id,
    name,
    sourceUrl: `https://developers.openai.com/api/docs/models/${id}`, // the maker's own name page (same as openai.ts)
    checkedAt: '2026-12-11',
    technicalName: `${FAL_PATH[id]} · via fal.ai`,
    costPerUnit: FAL_GPT_PRICE,
    priceAt: FAL_GPT_PRICE_AT,
    unit: 'per-image' as const,
    // 'mask' = the editor's mask brush lights up (edit endpoint's mask_url).
    supportedFeatures: ['high-quality', 'png-output', 'quality-tiers', 'typography', 'image-edit', 'multi-reference', 'inpaint', 'mask'],
    supportedAspectRatios: SHAPES,
    supportedSizes: SETTINGS.flatMap((k) => Object.values(FAL_GPT_TABLE[k])),
});

export const falGptImageManifest: ProviderManifest = {
    id: 'fal-gpt-image',
    name: 'GPT Image (fal)',
    organization: 'fal.ai',
    falEndpoints: Object.values(FAL_PATH).flatMap((p) => [`${p}/text-to-image`, `${p}/edit`]),
    description: 'OpenAI GPT Image 2.6 (Sunburst + Flare) via fal.ai — make a picture, edit by words, or edit inside a mask.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(170, 55%, 42%)',

    capabilities: ['text-to-image', 'instruct-edit', 'inpaint'],
    priority: 4, // behind the OpenAI door (3) for the same model

    resolutions: ['1080p'],
    aspectRatios: SHAPES,
    wireVerified: false,
    aggregator: true,

    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai/dashboard/keys',
        validate: validateFalKey,
        injectAuth: (url, headers, key) => ({ url, headers: { ...headers, Authorization: `Key ${key}` } }),
    },

    models: [
        modelSpec('gpt-image-2.6-sunburst', 'GPT-Image-2.6 Sunburst (via fal.ai)'),
        modelSpec('gpt-image-2.6-flare', 'GPT-Image-2.6 Flare (via fal.ai)'),
    ],

    prepareRequest: (req, ctx) => hostNamedReferences(req, ctx.apiKey, ctx.keyBag),

    requestTransformer: (req: GenerationRequest) => {
        const imgReq = req as ImageGenerationRequest;
        const path = FAL_PATH[falGptModelFor(req)];
        const settings = settingsBody(req);

        // #38 (copied from fal-nano-banana): reference pictures on a plain make must reach the model → /edit.
        const imageUrls: string[] = [];
        const add = (u?: string) => { if (u && !u.startsWith('blob:') && !imageUrls.includes(u)) imageUrls.push(u); };
        add(imgReq.image);
        add(imgReq.locationImage);
        for (const r of imgReq.allReferenceImages ?? []) add(r.dataUrl);
        const isInpaint = req.capability === 'inpaint';
        const isEdit = isInpaint || req.capability === 'instruct-edit' || imageUrls.length > 0;

        if (!isEdit) {
            return {
                url: `https://fal.run/${path}/text-to-image`,
                method: 'POST' as const,
                headers: { 'Content-Type': 'application/json' },
                body: { prompt: req.prompt, image_size: falGptSize(req.aspectRatio, imgReq.resolution), num_images: 1, ...settings },
            };
        }

        if (imageUrls.length === 0) throw new Error('GPT Image edit on fal needs the picture to edit. Nothing was sent.');
        if (imageUrls.length > MAX_REFS) throw new Error(`GPT Image on fal takes at most ${MAX_REFS} pictures; this edit has ${imageUrls.length}. Nothing was sent.`);
        const mask = imgReq.maskUrl || imgReq.mask || '';
        if (isInpaint && !mask) throw new Error('GPT Image mask edit needs a mask (white = change, black = keep). Nothing was sent.');

        return {
            url: `https://fal.run/${path}/edit`,
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                prompt: req.prompt,
                image_urls: imageUrls,
                // A mask edit keeps the source's own size (the mask matches it); otherwise the asked shape, else follow the source.
                image_size: !isInpaint && req.aspectRatio ? falGptSize(req.aspectRatio, imgReq.resolution) : 'auto',
                ...(mask ? { mask_url: mask } : {}),
                num_images: 1,
                ...settings,
            },
        };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const url = (raw as { images?: Array<{ url?: string }> })?.images?.[0]?.url;
        if (!url) throw new Error(`fal.ai ${falGptModelFor(req)} returned no image URL`);
        return {
            provider: 'fal-gpt-image',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url.startsWith('http') ? url : undefined,
            cost: FAL_GPT_PRICE,
            metadata: { model: falGptModelFor(req) },
        };
    },

    costEstimator: (): CostEstimate => ({ min: FAL_GPT_PRICE, max: FAL_GPT_PRICE, unit: `per image at ${FAL_GPT_PRICE_AT}` }),

    errorMapper: mapFalError,
};
