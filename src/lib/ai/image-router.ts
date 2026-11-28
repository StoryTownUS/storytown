/* ═══════════════════════════════════════════════════════════════
   Story Town — Image Router
   Provider-agnostic image generation routing.
   Follows the same architecture as the VideoRouter.
   ═══════════════════════════════════════════════════════════════ */

import { KeyBag, resolveKey } from './key-bag';
import { urlToBase64 } from './provider-utils';
import { guardedFetch } from '@/lib/net-guard'; // SSRF: URL fetches never reach a private address on Vercel
import { generateImage as legacyGenerateImage } from '../providers';
import { resolveModel, migrateModel } from './model-registry';

// ── BFL payload compression ──
// Reference images are often 5-15MB as base64. BFL drops connections (ECONNRESET)
// when the JSON payload is too large. This resizes to max 1024px and JPEG 80%.
async function compressImageForAPI(base64OrDataUri: string, maxDim = 1024, quality = 80): Promise<string> {
    try {
        const sharp = (await import('sharp')).default;
        // Strip data URI prefix if present
        const raw = base64OrDataUri.includes(',')
            ? base64OrDataUri.split(',')[1]
            : base64OrDataUri;
        const inputBuf = Buffer.from(raw, 'base64');
        const compressed = await sharp(inputBuf)
            .resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality })
            .toBuffer();
        const out = compressed.toString('base64');
        console.log(`[COMPRESS] ${Math.round(inputBuf.length/1024)}KB → ${Math.round(compressed.length/1024)}KB (${maxDim}px, q${quality})`);
        return out;
    } catch (err) {
        console.warn(`[COMPRESS] sharp compression failed, using raw base64:`, (err as Error).message);
        // Fallback: strip data URI prefix and return raw
        return base64OrDataUri.includes(',')
            ? base64OrDataUri.split(',')[1]
            : base64OrDataUri;
    }
}

// ─── Capability Types ───

export type ImageCapability =
    | 'text-to-image'         // Standard prompt → image
    | 'character-angle'       // Hero image + angle → new perspective
    | 'character-composite'   // Character image + Location image → composite
    | 'inpaint';              // Image + Mask + Prompt → edited image

// ─── Request / Result Shapes ───

export interface ImageRequest {
    capability: ImageCapability;
    prompt: string;
    
    // For character-angle / inpaint
    image?: string;           // Base64 or URL (Reference Hero Image)
    
    // For character-angle
    horizontalAngle?: number; // 0=front, 90=right, 180=back, 270=left
    verticalAngle?: number;   // -30=low, 0=eye, 30=high, 90=overhead
    zoom?: number;            // 0=wide, 5=medium, 10=close
    angleName?: string;       // Explicit semantic name (e.g. 'wide-establishing', 'exterior'), used by Gemini
    
    // For character-composite
    locationImage?: string;   // Reference Background Image (Base64 or URL)
    characterDescription?: string;

    // All available refs — passed for fusion/text-to-image paths so nano-banana can use them
    allReferenceImages?: Array<{ type: string; label: string; dataUrl: string; filename?: string }>;

    // For inpaint
    maskImage?: string;       // Base64 or URL
    
    aspectRatio?: '16:9' | '9:16' | '1:1' | '4:3' | '3:4';
    
    // ── Resolution (fal.ai: '1K' | '2K' | '4K') ──
    resolution?: '1K' | '2K' | '4K';
    
    // ── Provider preference ──
    preferredProvider?: string; // e.g. 'gemini-angles', 'fal-perspective', 'flux-kontext'
    
    // ── Legacy passthrough for text-to-image ──
    visualStyle?: any;
    config?: any;

    // ── Visual DNA — persistent aesthetic memory ──
    visualDna?: {
        loraUrl: string;
        triggerWord: string;
        loraStrength: number;
    };
}

export interface ImageResult {
    provider: string;
    capability: ImageCapability;
    imageUrl: string;
    imageBase64: string;
    cost: number | null;
    /**
     * Original public CDN URL from the provider (e.g. https://v3b.fal.media/...).
     * Downstream consumers (LTX-direct image_uri, Muybridge) need a publicly-accessible
     * HTTP URL — not a blob: or data: URI. Only set when the provider returns an HTTP URL.
     */
    cdnUrl?: string;
}

// ─── Provider Definitions ───

interface ImageProviderDef {
    capabilities: ImageCapability[];
    priority: number;        // lower = preferred
    apiKeyEnvVar: string;    // env var name to check
    execute: (req: ImageRequest, apiKey: string) => Promise<ImageResult>;
}

// Angle Presets for Gemini
const GEMINI_ANGLE_PROMPTS: Record<string, string> = {
    'wide-establishing':
        'Using this image as a reference for the exact same location: Pull the camera FAR BACK to show the widest possible view of this entire environment. ' +
        'Use an ultra-wide 14mm lens perspective with deep focus. Show the full extent of the space. Photorealistic. ABSOLUTELY NO PEOPLE OR FIGURES.',
    'corner-perspective':
        'Using this image as a reference for the exact same location: ROTATE THE CAMERA 180 DEGREES — show the REVERSE VIEW. ' +
        'Everything that was behind the camera is now in front. Same environment and lighting. Photorealistic. ABSOLUTELY NO PEOPLE OR FIGURES.',
    'exterior':
        'Using this image as a reference for this location: Show what surrounds this place — the WIDER CONTEXT. ' +
        'If interior, show the building from outside. If outdoors, pull back further. Photorealistic. ABSOLUTELY NO PEOPLE OR FIGURES.',
    'overhead':
        'Using this image as a reference for the exact same location: BIRD\'S EYE VIEW — camera directly above looking STRAIGHT DOWN. ' +
        'Photorealistic aerial photography. ABSOLUTELY NO PEOPLE OR FIGURES.',
    'low-angle':
        'Using this image as a reference for the exact same location: THE CAMERA IS ON THE GROUND, tilted upward at 30 degrees. ' +
        'Foreground textures dominate. Photorealistic. ABSOLUTELY NO PEOPLE OR FIGURES.',
    'custom':
        'Using this image as a reference for the exact same location: {PROMPT}. Same materials, lighting, color palette. Photorealistic. ABSOLUTELY NO PEOPLE OR FIGURES.'
};

const IMAGE_SIZE_MAP_FAL: Record<string, string> = {
    '16:9': 'landscape_16_9',
    '4:3': 'landscape_4_3',
    '3:4': 'portrait_4_3',
    '9:16': 'portrait_16_9',
    '1:1': 'square_hd',
};

export const IMAGE_PROVIDERS: Record<string, ImageProviderDef> = {
    // Studio Bridge canary (Phase 1 Sprint 2, 2026-04-29):
    // This provider has a manifest at @/lib/studio-bridge/manifests/nano-banana
    // See docs/STUDIO_BRIDGE_SCOPE.md Phase 1 Sprint 4 for removal trigger.
    'nano-banana': {
        // BRIDGE-S3 (2026-11-06): character-composite/character-angle/inpaint moved OUT —
        // they duplicated the proven bridge manifest @/lib/studio-bridge/manifests/nano-banana.ts
        // (capabilities: text-to-image, character-composite, inpaint, relight, instruct-edit;
        // wireVerified:true). routeImage() now sends those capabilities through the Bridge
        // whenever a keyBag is present; this entry only remains reachable for plain
        // text-to-image with no keyBag (tests) — never silently run a stale duplicate.
        capabilities: ['text-to-image'],
        priority: 1,
        apiKeyEnvVar: 'GOOGLE_AI_API_KEY',
        execute: async (req, apiKey) => {
            // Text-to-Image — use reference images if available (bible-guided generation)
            const result = await legacyGenerateImage(
                req.prompt,
                req.visualStyle || { filmStock: 'none', colorGrade: 'none', aspectRatio: req.aspectRatio || '16:9', grain: 'none', era: 'none' },
                req.config || { provider: 'nano-banana', model: '', size: req.aspectRatio || '16:9' },
                apiKey,
                (req.allReferenceImages && req.allReferenceImages.length > 0) ? req.allReferenceImages : undefined,
            );
            return {
                provider: 'nano-banana',
                capability: 'text-to-image',
                imageUrl: result.url,
                imageBase64: result.url.startsWith('data:') ? result.url.split(',')[1] : '',
                cost: 0.134,
            };
        },
    },
    'gemini-angles': {
        capabilities: ['character-angle'],
        priority: 1, // Gemini is preferred for angles due to semantic understanding
        apiKeyEnvVar: 'GOOGLE_AI_API_KEY',
        execute: async (req, apiKey) => {
            if (!req.image) throw new Error('gemini-angles requires reference image');
            
            let anglePrompt = GEMINI_ANGLE_PROMPTS[req.angleName || 'custom'] || GEMINI_ANGLE_PROMPTS['custom'];
            if (anglePrompt.includes('{PROMPT}')) {
                anglePrompt = anglePrompt.replace('{PROMPT}', req.prompt);
            }

            const isDataUri = req.image.startsWith('data:');
            const b64 = isDataUri ? req.image.split(',')[1] : (await urlToBase64(req.image)).split(',')[1];
            
            const modelId = resolveModel('image', 'composite');
            // Key travels in the x-goog-api-key header, never the URL.
            const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`;

            const body = {
                contents: [{
                    parts: [
                        { inline_data: { mime_type: 'image/png', data: b64 } },
                        { text: anglePrompt }
                    ]
                }],
                generationConfig: {
                    responseModalities: ['TEXT', 'IMAGE'],
                    temperature: 0.7,
                    imageConfig: { aspectRatio: req.aspectRatio || '16:9' },
                },
            };

            const response = await fetch(GEMINI_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
                body: JSON.stringify(body),
            });

            if (!response.ok) {
                const err = await response.text();
                throw new Error(`Gemini Angle error (${response.status}): ${err.slice(0, 300)}`);
            }

            const data = await response.json();
            const parts = data?.candidates?.[0]?.content?.parts || [];
            const imagePart = parts.find((p: any) => p.inlineData?.mimeType?.startsWith('image/'));
            
            if (!imagePart) throw new Error('Gemini return no image part');
            
            const base64Out = imagePart.inlineData.data;
            return {
                provider: 'gemini-angles',
                capability: 'character-angle',
                imageBase64: base64Out,
                imageUrl: `data:${imagePart.inlineData.mimeType};base64,${base64Out}`,
                cost: 0.134,
            };
        }
    },
    'fal-perspective': {
        capabilities: ['character-angle'],
        priority: 2, // Fallback if Gemini fails/unavailable
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            if (!req.image) throw new Error('fal-perspective requires reference image');
            
            // Convert to data URI if it's purely base64 or URL
            let imageUri = req.image;
            if (!imageUri.startsWith('http') && !imageUri.startsWith('data:')) {
                imageUri = `data:image/png;base64,${imageUri}`;
            } else if (imageUri.startsWith('http')) {
                const b64 = await urlToBase64(imageUri);
                imageUri = `data:image/png;base64,${b64.split(',')[1]}`;
            }

            const imageSize = IMAGE_SIZE_MAP_FAL[req.aspectRatio || '16:9'] || 'landscape_16_9';

            const res = await fetch('https://fal.run/fal-ai/flux-2-lora-gallery/multiple-angles', {
                method: 'POST',
                headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    image_urls: [imageUri],
                    horizontal_angle: req.horizontalAngle ?? 0,
                    vertical_angle: req.verticalAngle ?? 0,
                    zoom: req.zoom ?? 5,
                    image_size: imageSize,
                    num_images: 1,
                    output_format: 'png',
                    guidance_scale: 2.5,
                    num_inference_steps: 40,
                    lora_scale: 1,
                }),
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`fal.ai Flux error (${res.status}): ${errText.slice(0, 300)}`);
            }

            const result = await res.json();
            const resultImageUrl = Array.isArray(result.images) ? result.images[0]?.url : null;
            if (!resultImageUrl) throw new Error('No image in fal.ai result');

            const imgRes = await guardedFetch(resultImageUrl);
            const buffer = await imgRes.arrayBuffer();
            const base64Out = Buffer.from(buffer).toString('base64');

            return {
                provider: 'fal-perspective',
                capability: 'character-angle',
                imageUrl: resultImageUrl,
                imageBase64: base64Out,
                cost: 0.05,
                cdnUrl: resultImageUrl.startsWith('http') ? resultImageUrl : undefined,
            };
        }
    },
    // BRIDGE-S3: legacy until Axon proves bfl-flux-2-max (src/lib/studio-bridge/manifests/bfl-flux-2-max.ts,
    // wireVerified:false) — kept reachable only via explicit preferredProvider:'flux-kontext'.
    'flux-kontext': {
        capabilities: ['character-composite'],
        priority: 1,
        apiKeyEnvVar: 'BFL_API_KEY',
        execute: async (req, apiKey) => {
            // ── COMPOSITE path (character + location) ──
            if (!req.image || !req.locationImage) {
                throw new Error('FLUX.2 requires both character image (req.image) and location image (req.locationImage)');
            }

            // ── Resolve & compress reference images ──
            // Hero images can be 5-15MB — BFL drops connections (ECONNRESET) if payload > ~10MB
            const charRaw = req.image.startsWith('data:') ? req.image : await urlToBase64(req.image);
            const charB64 = await compressImageForAPI(charRaw);

            const locRaw = req.locationImage.startsWith('data:') ? req.locationImage : await urlToBase64(req.locationImage);
            const locB64 = await compressImageForAPI(locRaw);

            // Build prompt with numbered image references (FLUX.2 multi-reference style)
            const promptParts: string[] = [
                `IMAGE 1 is the character reference. IMAGE 2 is the location reference.`,
            ];

            // Optional: prop/object refs (input_image_3 through input_image_8)
            const extraRefs: Record<string, string> = {};
            const propRefs = (req.allReferenceImages || []).filter(r =>
                r.type !== 'character' && r.type !== 'location'
            );
            let imgIdx = 3;
            for (const propRef of propRefs.slice(0, 6)) { // FLUX.2 supports up to 8 total
                const propB64 = await compressImageForAPI(propRef.dataUrl);
                extraRefs[`input_image_${imgIdx}`] = propB64;
                promptParts.push(`IMAGE ${imgIdx} is the ${propRef.label || propRef.type} reference.`);
                imgIdx++;
            }

            promptParts.push(
                `\n${req.prompt}\n\nGenerate a cinematic composition combining the character from IMAGE 1 into the environment of IMAGE 2.`
            );
            if (req.characterDescription) {
                promptParts.push(`The character is: ${req.characterDescription}`);
            }

            const systemPrompt = promptParts.join('\n');

            // ── Aspect ratio → explicit dimensions (per BFL docs, up to 4MP but 2MP recommended) ──
            const DIMS: Record<string, { width: number; height: number }> = {
                '16:9': { width: 1920, height: 1080 },
                '9:16': { width: 1080, height: 1920 },
                '1:1':  { width: 1024, height: 1024 },
                '4:3':  { width: 1440, height: 1080 },
                '3:2':  { width: 1620, height: 1080 },
            };
            const dims = DIMS[req.aspectRatio || '16:9'] || DIMS['16:9'];

            console.log(`[FLUX.2] Submitting to flux-2-max | refs: 2 + ${propRefs.length} props | ${dims.width}x${dims.height}`);
            console.log(`[FLUX.2] Prompt: ${systemPrompt.slice(0, 200)}...`);
            console.log(`[FLUX.2] Payload size estimate: char=${Math.round(charB64.length/1024)}KB loc=${Math.round(locB64.length/1024)}KB`);

            const requestBody: Record<string, unknown> = {
                prompt: systemPrompt,
                input_image: charB64,
                input_image_2: locB64,
                ...extraRefs,
                width: dims.width,
                height: dims.height,
                output_format: 'jpeg',
                guidance: 4.5,
                steps: 50,
            };

            // ── PAYLOAD DIAGNOSTICS ──
            const imageKeys = Object.keys(requestBody).filter(k => k.startsWith('input_image'));
            const totalPayloadSize = JSON.stringify(requestBody).length;
            console.log(`[FLUX.2] ═══ PAYLOAD DIAGNOSTICS ═══`);
            console.log(`[FLUX.2]   Image keys: ${imageKeys.join(', ')} (${imageKeys.length} total)`);
            console.log(`[FLUX.2]   char: ${Math.round(charB64.length/1024)}KB | loc: ${Math.round(locB64.length/1024)}KB`);
            for (const [k, v] of Object.entries(extraRefs)) {
                console.log(`[FLUX.2]   ${k}: ${Math.round((v as string).length/1024)}KB`);
            }
            console.log(`[FLUX.2]   Prompt: ${systemPrompt.length} chars`);
            console.log(`[FLUX.2]   Total JSON payload: ${Math.round(totalPayloadSize/1024)}KB (${(totalPayloadSize/1024/1024).toFixed(1)}MB)`);
            console.log(`[FLUX.2] ════════════════════════════`);

            // ── PAYLOAD SAFEGUARD ──
            // BFL drops connections (ECONNRESET) when payload exceeds ~8MB
            const MAX_PAYLOAD_MB = 8;
            if (totalPayloadSize > MAX_PAYLOAD_MB * 1024 * 1024) {
                console.warn(`[FLUX.2] ⚠️ Payload too large (${(totalPayloadSize/1024/1024).toFixed(1)}MB > ${MAX_PAYLOAD_MB}MB). Dropping prop refs and recompressing...`);
                // Drop prop refs first
                for (const k of Object.keys(requestBody)) {
                    if (k.startsWith('input_image_') && k !== 'input_image' && k !== 'input_image_2') {
                        delete requestBody[k];
                    }
                }
                // If still too big, recompress with more aggressive settings
                const reducedSize = JSON.stringify(requestBody).length;
                if (reducedSize > MAX_PAYLOAD_MB * 1024 * 1024) {
                    console.warn(`[FLUX.2] Still too large (${(reducedSize/1024/1024).toFixed(1)}MB). Recompressing at 512px/60%...`);
                    requestBody.input_image = await compressImageForAPI(charB64, 512, 60);
                    requestBody.input_image_2 = await compressImageForAPI(locB64, 512, 60);
                }
                const finalSize = JSON.stringify(requestBody).length;
                console.log(`[FLUX.2] Final payload: ${(finalSize/1024/1024).toFixed(1)}MB`);
            }

            let submitRes: Response;
            try {
                submitRes = await fetch('https://api.bfl.ai/v1/flux-2-max', {
                    method: 'POST',
                    headers: {
                        'accept': 'application/json',
                        'Content-Type': 'application/json',
                        'x-key': apiKey,
                    },
                    body: JSON.stringify(requestBody),
                });
            } catch (fetchErr) {
                const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
                const cause = (fetchErr as any)?.cause;
                const causeMsg = cause
                    ? (cause instanceof Error ? `${cause.message} (code=${(cause as any).code || 'none'})` : String(cause))
                    : 'no-cause-attached';
                console.error(`[FLUX.2] Network fetch failed: ${msg} | cause: ${causeMsg}`);
                console.error(`[FLUX.2] Full error:`, fetchErr);
                throw new Error(`FLUX.2 network error: ${msg} [cause: ${causeMsg}]. Payload sizes: char=${Math.round(charB64.length/1024)}KB, loc=${Math.round(locB64.length/1024)}KB`);
            }

            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(`FLUX.2 Pro error (${submitRes.status}): ${err.slice(0, 300)}`);
            }

            const submitData = await submitRes.json();
            const pollingUrl = submitData.polling_url;
            console.log(`[FLUX.2] Task submitted, cost: ${submitData.cost} credits, polling: ${pollingUrl}`);

            // Poll for completion (max 180s — FLUX.2 Max can take 60-90s at higher res)
            for (let i = 0; i < 180; i++) {
                await new Promise(r => setTimeout(r, 1000));

                // Retry-resilient poll fetch (transient ECONNRESET protection)
                let data: any;
                for (let attempt = 0; attempt < 3; attempt++) {
                    try {
                        const pollRes = await guardedFetch(pollingUrl, { headers: { 'x-key': apiKey } });
                        data = await pollRes.json();
                        break;
                    } catch (pollErr: any) {
                        const code = pollErr?.cause?.code || pollErr?.code || '';
                        console.warn(`[FLUX.2] Poll attempt ${attempt + 1}/3 failed: ${code || pollErr.message}`);
                        if (attempt === 2) throw new Error(`FLUX.2 polling failed after 3 retries: ${pollErr.message}`);
                        await new Promise(r => setTimeout(r, 2000)); // backoff before retry
                    }
                }

                if (data.status === 'Ready') {
                    const sampleUrl = data.result?.sample;
                    if (!sampleUrl) throw new Error('No image in FLUX.2 result');
                    console.log(`[FLUX.2] Generation complete in ${i + 1}s | URL: ${sampleUrl.slice(0, 80)}`);

                    // Retry-resilient image download
                    let buffer: ArrayBuffer;
                    for (let dl = 0; dl < 3; dl++) {
                        try {
                            const imgRes = await guardedFetch(sampleUrl);
                            buffer = await imgRes.arrayBuffer();
                            break;
                        } catch (dlErr: any) {
                            console.warn(`[FLUX.2] Image download attempt ${dl + 1}/3 failed: ${dlErr.message}`);
                            if (dl === 2) throw new Error(`FLUX.2 image download failed after 3 retries: ${dlErr.message}`);
                            await new Promise(r => setTimeout(r, 2000));
                        }
                    }
                    const base64Out = Buffer.from(buffer!).toString('base64');

                    return {
                        provider: 'flux-kontext',
                        capability: 'character-composite',
                        imageUrl: sampleUrl,
                        imageBase64: base64Out,
                        cost: submitData.cost ?? 0.2,
                    };
                }
                if (data.status === 'Error' || data.status === 'Failed') {
                    throw new Error(`FLUX.2 generation failed: ${JSON.stringify(data)}`);
                }
            }
            throw new Error('FLUX.2 generation timed out (180s)');
        }
    },

    // ─── FLUX.2 Inpaint — Image editing via prompt ───
    // Separate from composite so each can evolve independently.
    // Uses the same BFL API key and compression utilities.
    // BRIDGE-S3: legacy until Axon proves bfl-flux-2-max (src/lib/studio-bridge/manifests/bfl-flux-2-max.ts,
    // wireVerified:false) — kept reachable only via explicit preferredProvider:'flux-inpaint'.
    'flux-inpaint': {
        capabilities: ['inpaint'],
        priority: 1,
        apiKeyEnvVar: 'BFL_API_KEY',
        execute: async (req, apiKey) => {
            if (!req.image) throw new Error('FLUX.2 inpaint requires an image (req.image)');
            const imgRaw = req.image.startsWith('data:') ? req.image : await urlToBase64(req.image);
            const imgB64 = await compressImageForAPI(imgRaw);

            const editPrompt = req.prompt || 'Edit this image';
            console.log(`[FLUX.2 Inpaint] Edit | prompt: ${editPrompt.slice(0, 100)}`);

            const requestBody: Record<string, unknown> = {
                prompt: editPrompt,
                input_image: imgB64,
                width: 1920,
                height: 1080,
                guidance: 30,
                steps: 50,
            };

            let submitRes: Response;
            try {
                submitRes = await fetch('https://api.bfl.ai/v1/flux-2-max', {
                    method: 'POST',
                    headers: {
                        'accept': 'application/json',
                        'content-type': 'application/json',
                        'x-key': apiKey,
                    },
                    body: JSON.stringify(requestBody),
                });
            } catch (fetchErr) {
                const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
                const cause = (fetchErr as any)?.cause;
                const causeMsg = cause
                    ? (cause instanceof Error ? `${cause.message} (code=${(cause as any).code || 'none'})` : String(cause))
                    : 'no-cause-attached';
                console.error(`[FLUX.2 Inpaint] Network error: ${msg} | cause: ${causeMsg}`);
                throw new Error(`FLUX.2 inpaint network error: ${msg} [cause: ${causeMsg}]`);
            }

            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(`FLUX.2 inpaint error (${submitRes.status}): ${err.slice(0, 300)}`);
            }

            const submitData = await submitRes.json();
            const pollingUrl = submitData.polling_url;
            console.log(`[FLUX.2 Inpaint] Task submitted, cost: ${submitData.cost} credits`);

            for (let i = 0; i < 180; i++) {
                await new Promise(r => setTimeout(r, 1000));

                // Retry-resilient poll fetch
                let data: any;
                for (let attempt = 0; attempt < 3; attempt++) {
                    try {
                        const pollRes = await guardedFetch(pollingUrl, { headers: { 'x-key': apiKey } });
                        data = await pollRes.json();
                        break;
                    } catch (pollErr: any) {
                        const code = pollErr?.cause?.code || pollErr?.code || '';
                        console.warn(`[FLUX.2 Inpaint] Poll attempt ${attempt + 1}/3 failed: ${code || pollErr.message}`);
                        if (attempt === 2) throw new Error(`FLUX.2 inpaint polling failed after 3 retries: ${pollErr.message}`);
                        await new Promise(r => setTimeout(r, 2000));
                    }
                }

                if (data.status === 'Ready') {
                    const sampleUrl = data.result?.sample;
                    if (!sampleUrl) throw new Error('No image in FLUX.2 inpaint result');
                    console.log(`[FLUX.2 Inpaint] Complete in ${i + 1}s`);

                    let buffer: ArrayBuffer;
                    for (let dl = 0; dl < 3; dl++) {
                        try {
                            const imgRes = await guardedFetch(sampleUrl);
                            buffer = await imgRes.arrayBuffer();
                            break;
                        } catch (dlErr: any) {
                            console.warn(`[FLUX.2 Inpaint] Download attempt ${dl + 1}/3 failed: ${dlErr.message}`);
                            if (dl === 2) throw new Error(`FLUX.2 inpaint download failed after 3 retries: ${dlErr.message}`);
                            await new Promise(r => setTimeout(r, 2000));
                        }
                    }
                    const base64Out = Buffer.from(buffer!).toString('base64');
                    return {
                        provider: 'flux-inpaint',
                        capability: 'inpaint',
                        imageUrl: sampleUrl,
                        imageBase64: base64Out,
                        cost: submitData.cost ?? 0.2,
                    };
                }
                if (data.status === 'Error' || data.status === 'Failed') {
                    throw new Error(`FLUX.2 inpaint failed: ${JSON.stringify(data)}`);
                }
            }
            throw new Error('FLUX.2 inpaint timed out (180s)');
        }
    },

    // ─── fal-nano-banana — text-to-image + composite via fal.ai (Nano Banana Pro) ───
    // Uses fal-ai/nano-banana-pro for text-to-image and
    // fal-ai/nano-banana-pro/edit for composite (accepts image_urls references).
    //
    // Studio Bridge canary (Phase 1 Sprint 1, 2026-04-29):
    // This provider has a manifest at @/lib/studio-bridge/manifests/fal-nano-banana
    // See docs/STUDIO_BRIDGE_SCOPE.md Phase 1 Sprint 4 for removal trigger.
    // When all 6 priority providers are migrated and routers flip to registry-driven,
    // remove this entry and the IMAGE_PROVIDERS object becomes registry-derived.
    'fal-nano-banana': {
        // BRIDGE-S3 (2026-11-06): character-composite moved OUT — it duplicated the
        // proven bridge manifest @/lib/studio-bridge/manifests/fal-nano-banana.ts
        // (capabilities: text-to-image, character-composite, instruct-edit; wireVerified:true).
        // routeImage() now sends character-composite through the Bridge whenever a
        // keyBag is present; this entry only remains reachable for plain text-to-image
        // with no keyBag (tests) — never silently run a stale duplicate.
        capabilities: ['text-to-image'],
        priority: 2,  // Fallback behind nano-banana (Gemini direct)
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            const ASPECT_MAP: Record<string, string> = {
                '16:9': '16:9', '9:16': '9:16', '1:1': '1:1',
                '4:3': '4:3', '3:4': '3:4',
            };
            const aspectRatio = ASPECT_MAP[req.aspectRatio || '16:9'] || '16:9';
            const resolution = req.resolution || '2K'; // fal.ai: 1K, 2K (default), 4K (2x cost)

            // ── TEXT-TO-IMAGE PATH ──
            console.log(`[FAL-IMAGEN] Generating via fal-ai/gemini-3-pro-image-preview | aspect: ${aspectRatio}`);

            const url = 'https://fal.run/fal-ai/nano-banana-pro';
            console.log(`[fal-nano-banana] About to fetch: ${url} | capability=${req.capability}`);
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Authorization': `Key ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    prompt: req.prompt,
                    aspect_ratio: aspectRatio,
                    num_images: 1,
                    resolution,
                    output_format: 'png',
                }),
            });

            if (!response.ok) {
                const errText = await response.text();
                throw new Error(`fal.ai Nano Banana Pro error (${response.status}): ${errText.slice(0, 300)}`);
            }

            const data = await response.json();
            const imageUrl = data?.images?.[0]?.url;
            if (!imageUrl) throw new Error('fal.ai Nano Banana Pro returned no image URL');

            // Download and encode as base64 for the response
            const imgRes = await guardedFetch(imageUrl);
            const buffer = await imgRes.arrayBuffer();
            const base64Out = Buffer.from(buffer).toString('base64');

            return {
                provider: 'fal-nano-banana',
                capability: 'text-to-image',
                imageUrl,
                imageBase64: base64Out,
                cost: 0.04,
                cdnUrl: imageUrl.startsWith('http') ? imageUrl : undefined,
            };
        }
    },

    'comfyui': {
        capabilities: ['text-to-image','character-composite','character-angle','inpaint'],
        priority: 0,
        apiKeyEnvVar: 'COMFYUI_URL',
        execute: async (req, _apiKey) => {
            // Resolve ComfyUI URL: key bag → env → default
            const comfyUrl = req.config?.comfyUrl || process.env.COMFYUI_URL || 'http://localhost:8188';
            // Ensure config is in comfyui mode
            const cfg = { ...(req.config || {}), provider: 'comfyui', comfyUrl };
            // Visual style fallback for legacyGenerateImage
            const visualStyle = req.visualStyle || { filmStock: 'none', colorGrade: 'none', aspectRatio: req.aspectRatio || '16:9', grain: 'none', era: 'none' };
            // ComfyUI civic-standard-v1 does not consume reference images; log loudly if refs were supplied
            if ((req.capability === 'character-composite' || req.capability === 'character-angle') && (req.image || req.locationImage)) {
                console.warn('[comfyui] Refs provided but ComfyUI civic-standard-v1 workflow does not consume refs; rendering from prompt only. Refs will be dropped.');
            }
            // Delegate to existing legacy ComfyUI path (src/lib/providers/index.ts generateImage case 'comfyui')
            const result = await legacyGenerateImage(req.prompt, visualStyle, cfg, undefined, req.allReferenceImages);
            // Map GeneratedImage → ImageResult
            return {
                provider: 'comfyui',
                capability: req.capability,
                imageUrl: result.url,
                imageBase64: result.url.startsWith('data:') ? result.url.split(',')[1] : '',
                cost: 0,
            };
        }
    },
};

// ─── Router ───

/** The composite instruction (moved from the old Gemini-only path, Bridge S3): with a location
 *  picture → place the exact person there; character only → same person in a new scene. */
export function buildCompositePrompt(prompt: string, hasCharacter: boolean, hasLocation: boolean): string {
    if (hasCharacter && hasLocation) {
        return [
            'IMAGE 1 is the character reference. IMAGE 2 is the location reference.',
            'Place the EXACT person from the character reference at the location from the location reference.',
            "You MUST match the character's face, age, skin tone, hairstyle, hair color, body type, and clothing EXACTLY from the character reference photo.",
            'Match the background/environment EXACTLY from the location reference photo.',
            `SCENE DESCRIPTION: ${prompt}`,
        ].join(' ');
    }
    if (hasCharacter) return `Show this exact character (same face, clothing, hair) in a new scene. ${prompt}`;
    return prompt;
}

/** Official model name, without the door: "Nano Banana 2 (via OpenRouter)" → "nano banana 2". */
function modelIdentity(name: string): string {
    return name.toLowerCase().replace(/\(via [^)]*\)/g, '').replace(/\bedit\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Exact-model door (Bridge S3b, owner rule: "we can't change it randomly"). The picked MODEL
 *  (not the family) on a door the user's keys open: the picked door if it runs, else another door
 *  selling the SAME model (Nano Banana 2 on Google → on fal → on OpenRouter). No door → a loud
 *  error naming the model and its doors. Never a different model. */
export async function sameModelDoor(
    pick: string | undefined, pickedModel: string | undefined, capability: string, bag: KeyBag,
): Promise<{ provider: string; model?: string } | undefined> {
    if (!pick) return undefined;
    const { getVerifiedProvidersForCapability } = await import('../studio-bridge/registry');
    const all = getVerifiedProvidersForCapability(capability as never);
    const picked = all.find((m) => m.id === pick);
    if (!picked) return { provider: pick, model: pickedModel };
    const migrated = pickedModel ? migrateModel(pickedModel) : undefined;
    const model = picked.models.find((m) => m.id === migrated || m.id === pickedModel) ?? picked.models[0];
    if (!model) return { provider: pick, model: pickedModel };
    const ready = getVerifiedProvidersForCapability(capability as never, bag);
    if (ready.some((m) => m.id === pick)) return { provider: pick, model: model.id };
    const want = modelIdentity(model.name);
    for (const door of ready) {
        const same = door.models.filter((m) => modelIdentity(m.name) === want);
        const best = same.find((m) => !/edit/i.test(m.id)) ?? same[0];
        if (best) return { provider: door.id, model: best.id };
    }
    const doors = all.filter((d) => d.models.some((m) => modelIdentity(m.name) === want)).map((d) => d.name).join(', ');
    throw new Error(`${model.name.replace(/\s*\(via [^)]*\)/, '')} needs a key that reaches it (${doors}). Add one in Settings → Access, or pick another model.`);
}

export async function routeImage(req: ImageRequest, keyBag?: KeyBag): Promise<ImageResult> {
    const resolve = (envVar: string) =>
        keyBag ? resolveKey(keyBag, envVar) : undefined;

    // ── VISUAL DNA INJECTION ──
    // If the project has a trained style, inject it into the prompt
    // (LoRA weights are handled by the Lab pipeline directly via fal.ai;
    //  for standard generation, we append the trigger word to guide the model)
    if (req.visualDna?.triggerWord) {
        const tw = req.visualDna.triggerWord;
        if (!req.prompt.includes(tw)) {
            req = { ...req, prompt: `${tw}, ${req.prompt}` };
            console.log(`[IMAGE-ROUTER] Visual DNA active: prepended trigger word "${tw}" to prompt`);
        }
    }

    // ═══════════════════════════════════════════════════════════════
    // Studio Bridge Intercept (BRIDGE-S3, 2026-11-06)
    //
    // EVERY image capability now goes through route() whenever a keyBag is
    // present — text-to-image, character-composite, character-angle, and
    // inpaint ALL have proven (wireVerified) bridge manifests. A Bridge
    // failure for one of these must surface LOUDLY: no silent retry on the
    // legacy IMAGE_PROVIDERS table.
    //
    // The ONLY escape hatch is an explicit preferredProvider naming a
    // provider the Bridge does not know (gemini-angles, fal-perspective —
    // no manifest at all — or flux-kontext/flux-inpaint — manifested as
    // bfl-flux-2-max but wireVerified:false until Axon proves it with a
    // real run). Those four ids fall through to the legacy table below.
    // ═══════════════════════════════════════════════════════════════
    const LEGACY_ONLY_PROVIDERS = new Set(['gemini-angles', 'fal-perspective', 'flux-kontext', 'flux-inpaint']);
    // An explicit legacy-only pick never touches the Bridge (it can't run it — no proven manifest).
    const useStudioBridge = !!keyBag && !(req.preferredProvider && LEGACY_ONLY_PROVIDERS.has(req.preferredProvider));

    if (useStudioBridge) {
        const t0 = performance.now();
        try {
            const { route: studioBridgeRoute } = await import('../studio-bridge/routing');

            // Same inputs every engine gets (Axon review, Bridge S3): pictures as data URIs
            // (manifests inline data: only — a stored http picture used to be silently dropped)
            // and the composite instruction the old Gemini path wrote, now for EVERY engine.
            const asData = async (v?: string) => (v && v.startsWith('http') ? await urlToBase64(v) : v);
            const sbImage = await asData(req.image);
            const sbLocation = await asData(req.locationImage);
            const sbMask = await asData(req.maskImage);
            const sbPrompt = req.capability === 'character-composite'
                ? buildCompositePrompt(req.prompt, !!sbImage, !!sbLocation)
                : req.prompt;
            // Translate ImageRequest → StudioBridge ImageGenerationRequest
            const sbReq = {
                type: 'image' as const,
                capability: req.capability,
                prompt: sbPrompt,
                aspectRatio: req.aspectRatio,
                resolution: req.resolution,
                allReferenceImages: req.allReferenceImages,
                image: sbImage,
                mask: sbMask,
                locationImage: sbLocation,
                characterDescription: req.characterDescription,
            };
            // #36: Forward preferredProvider to Bridge (was previously bypassed to legacy)
            // Same model, other door (Bridge S3): the pick names a model's maker door (Nano
            // Banana on Google); if the user's keys can't open that door but CAN open another
            // door to the SAME model (Nano Banana on fal), use it. Never swaps to a different model.
            const pickedModel = (req.config as { model?: string } | undefined)?.model;
            const door = await sameModelDoor(req.preferredProvider, pickedModel, req.capability, keyBag!);
            if (door && door.provider !== req.preferredProvider) {
                console.log(`[IMAGE-ROUTER] ${req.preferredProvider} not on the user's keys → the same model (${door.model}) via ${door.provider}`);
            }
            // The picked model rides to the engine (it used to be dropped here, so Pro on Google ran NB2).
            if (door?.model) (sbReq as Record<string, unknown>).providerOptions = { model: door.model };
            const routeOptions = door ? { preferredProvider: door.provider } : undefined;

            console.log(`[IMAGE-ROUTER] Studio Bridge: ${req.capability} provider=${req.preferredProvider || 'auto'}`);
            const sbResult = await studioBridgeRoute(sbReq, keyBag, routeOptions);

            // ── MONITORING: Studio Bridge success ──
            const durationMs = Math.round(performance.now() - t0);
            console.log(JSON.stringify({
                tag: 'STUDIO-BRIDGE-MONITOR',
                path: 'studio-bridge',
                capability: req.capability,
                provider: sbResult.provider,
                durationMs,
                fallback: false,
            }));

            // Translate StudioBridge GenerationResult → ImageResult
            return {
                provider: sbResult.provider,
                capability: req.capability,
                imageUrl: sbResult.outputUrl,
                imageBase64: sbResult.outputBase64 || (sbResult.outputUrl.startsWith('data:') ? sbResult.outputUrl.split(',')[1] : ''),
                cost: sbResult.cost,
                // Pass through the public CDN URL for downstream consumers (Muybridge, LTX-direct)
                cdnUrl: sbResult.cdnUrl,
            };
        } catch (err) {
            const durationMs = Math.round(performance.now() - t0);
            // Legacy-only engines (no bridge manifest, or manifested but not yet
            // proven) stay reachable ONLY via an explicit matching preferredProvider.
            if (req.preferredProvider && LEGACY_ONLY_PROVIDERS.has(req.preferredProvider)) {
                console.warn(`[IMAGE-ROUTER] Studio Bridge declined legacy-only provider "${req.preferredProvider}", falling through:`, (err as Error).message);
                console.log(JSON.stringify({
                    tag: 'STUDIO-BRIDGE-MONITOR',
                    path: 'studio-bridge-legacy-only-fallback',
                    capability: req.capability,
                    preferredProvider: req.preferredProvider,
                    error: (err as Error).message,
                    durationMs,
                    fallback: true,
                }));
            } else {
                // Every image capability has a proven Bridge manifest now — loud, no fallback.
                console.log(JSON.stringify({
                    tag: 'STUDIO-BRIDGE-MONITOR',
                    path: 'studio-bridge-error',
                    capability: req.capability,
                    error: (err as Error).message,
                    durationMs,
                    fallback: false,
                }));
                throw err;
            }
        }
    }

    // ═══════════════════════════════════════════════════════════════
    // Legacy Path (IMAGE_PROVIDERS)
    //
    // Reachable only when: no keyBag (tests), OR an explicit preferredProvider
    // naming one of the LEGACY_ONLY_PROVIDERS above fell through from the Bridge.
    // ═══════════════════════════════════════════════════════════════

    const available = Object.entries(IMAGE_PROVIDERS)
        .filter(([, p]) => {
             const key = resolve(p.apiKeyEnvVar);
             return key && key.length > 0;
        })
        .filter(([, p]) => p.capabilities.includes(req.capability))
        .sort(([, a], [, b]) => a.priority - b.priority);

    // ── MONITORING: Legacy path entry ──
    // Distinguishes expected legacy usage from unexpected Studio Bridge fallback
    const legacyReason = req.preferredProvider ? 'explicit-provider'
        : req.capability !== 'text-to-image' ? 'non-t2i-capability'
        : !keyBag ? 'no-keybag'
        : 'studio-bridge-fallback';
    console.log(JSON.stringify({
        tag: 'STUDIO-BRIDGE-MONITOR',
        path: 'legacy',
        capability: req.capability,
        reason: legacyReason,
        preferredProvider: req.preferredProvider || null,
    }));

    // ── EXPLICIT PROVIDER MODE (no fallback) ──
    // When user selects a specific provider, ONLY that provider runs.
    // If it fails → error. No silent fallback to another provider.
    if (req.preferredProvider) {
        const match = available.find(([id]) => id === req.preferredProvider);
        if (!match) {
            const providerDef = IMAGE_PROVIDERS[req.preferredProvider];
            if (!providerDef) {
                throw new Error(
                    `Provider "${req.preferredProvider}" is not registered in the image router. ` +
                    `Available providers: ${Object.keys(IMAGE_PROVIDERS).join(', ')}`
                );
            }
            if (!providerDef.capabilities.includes(req.capability)) {
                throw new Error(
                    `Provider "${req.preferredProvider}" does not support "${req.capability}". ` +
                    `It supports: ${providerDef.capabilities.join(', ')}`
                );
            }
            throw new Error(
                `Provider "${req.preferredProvider}" requires API key "${providerDef.apiKeyEnvVar}" but none was found. ` +
                `Add it in Settings → Provider Keys.`
            );
        }
        const [id, provider] = match;
        const key = resolve(provider.apiKeyEnvVar) || '';
        console.log(`[IMAGE-ROUTER] Explicit provider: ${id} | capability: ${req.capability} | key present: ${!!key}`);
        return await provider.execute(req, key);
    }

    // ── AUTO MODE (fallback allowed) ──
    if (available.length === 0) {
        const needed = Object.entries(IMAGE_PROVIDERS)
            .filter(([, p]) => p.capabilities.includes(req.capability))
            .map(([, p]) => p.apiKeyEnvVar);
        throw new Error(
            `No image provider available for "${req.capability}". ` +
            `Set one of these API keys: ${needed.join(', ')}`
        );
    }

    const errors: string[] = [];
    for (const [id, provider] of available) {
        try {
            const key = resolve(provider.apiKeyEnvVar) || '';
            return await provider.execute(req, key);
        } catch (err) {
            errors.push(`${id}: ${(err as Error).message}`);
            continue;
        }
    }

    throw new Error(
        `All image providers failed for "${req.capability}":\n${errors.join('\n')}`
    );
}

// ─── Capability Discovery ───

export function getAvailableImageCapabilities(keyBag?: KeyBag): ImageCapability[] {
    const resolve = (envVar: string) =>
        keyBag ? resolveKey(keyBag, envVar) : undefined;

    const caps = new Set<ImageCapability>();
    for (const [, p] of Object.entries(IMAGE_PROVIDERS)) {
        const key = resolve(p.apiKeyEnvVar);
        if (key && key.length > 0) {
            p.capabilities.forEach(c => caps.add(c));
        }
    }
    return Array.from(caps);
}
