/* ─── Story Town — Nano Banana Pro Provider (Gemini 3 Pro Image) ─── */
/* Google's Gemini 3 Pro Image model — uses generateContent endpoint */

import { ImageGenConfig, GeneratedImage, VisualStyle, buildVisualStylePrompt } from '../imageTypes';
import { resolveModel, migrateModel } from '../ai/model-registry';

/**
 * Nano Banana Pro — Gemini 3 Pro Image.
 * Uses the Gemini generateContent API with responseModalities including "image".
 */
export async function generateImageNanoBanana(
    shotPrompt: string,
    visualStyle: VisualStyle,
    config: ImageGenConfig,
    apiKey: string,
    referenceImages?: Array<{ type: string; label: string; dataUrl: string }>,
): Promise<GeneratedImage> {
    // Build the full prompt — camera/shot first (position bias: first tokens weighted most)
    const stylePrompt = buildVisualStylePrompt(visualStyle);

    // Build reference instructions based on types
    const refInstructions: string[] = [];
    if (referenceImages && referenceImages.length > 0) {
        for (const ref of referenceImages) {
            if (ref.type === 'character') {
                refInstructions.push(
                    `CRITICAL — CHARACTER REFERENCE ("${ref.label}"): You MUST reproduce the EXACT same person shown in the reference photo. ` +
                    `Match their face, skin tone, age, hairstyle, hair color, body type, and clothing EXACTLY. ` +
                    `The clothing — fabric, color, pattern, fit — must be IDENTICAL to the reference. ` +
                    `Do NOT change, reinterpret, or "improve" any aspect of their appearance. Treat the reference as a photograph of a real person.`
                );
            } else if (ref.type === 'scene') {
                refInstructions.push(
                    `CRITICAL — SCENE REFERENCE ("${ref.label}"): The reference image shows the EXACT scene to reproduce. ` +
                    `You MUST preserve: (1) every person's EXACT clothing, face, hairstyle, age, skin tone, and body position, ` +
                    `(2) the same background, setting, lighting, and color palette, ` +
                    `(3) all objects and their positions. ` +
                    `The ONLY thing that changes is the camera angle/position. Everything else must be pixel-level faithful to the reference.`
                );
            } else if (ref.type === 'location') {
                refInstructions.push(
                    `LOCATION REFERENCE ("${ref.label}"): Match the real-world architecture, setting, colors, and environmental details shown in the reference photo EXACTLY.`
                );
            } else if (ref.type === 'object') {
                refInstructions.push(
                    `OBJECT REFERENCE ("${ref.label}"): Match the featured object/item's design, colors, shape, and details shown in the reference photo EXACTLY.`
                );
            }
        }
    }

    // Shot prompt FIRST (starts with camera framing), then style, then references
    const fullPrompt = [shotPrompt, stylePrompt, ...refInstructions].filter(Boolean).join('. ');

    let modelId = config.model ? migrateModel(config.model) : resolveModel('image', 'composite');
    const GEMINI_API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`;
    // Key in a header, NEVER in the URL (a ?key= leaks into any logged/echoed URL — security t_c1b4d0eb).


    // Build content parts — reference images + text
    const parts: Array<{ text: string } | { inline_data: { mime_type: string; data: string } }> = [];

    // Add reference images first if provided
    if (referenceImages) {
        for (const ref of referenceImages) {
            const match = ref.dataUrl.match(/^data:(image\/[^;]+);base64,(.+)$/);
            if (match) {
                parts.push({
                    inline_data: {
                        mime_type: match[1],
                        data: match[2],
                    },
                });
            }
        }
    }

    // Add text prompt
    parts.push({ text: fullPrompt });

    const body = {
        contents: [
            {
                parts,
            },
        ],
        generationConfig: {
            responseModalities: ['TEXT', 'IMAGE'],
            imageConfig: {
                aspectRatio: config.size || '16:9',
                imageSize: '2K',
            },
        },
    };

    const MAX_RETRIES = 3;
    let response: Response | null = null;

    try {
        for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
            response = await fetch(GEMINI_API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey,
                },
                body: JSON.stringify(body),
            });

            // Retry on 503 (high demand) with exponential backoff
            if (response.status === 503 && attempt < MAX_RETRIES) {
                const delay = Math.pow(2, attempt + 1) * 1000; // 2s, 4s, 8s
                console.log(`[NANO-BANANA] 503 — retrying in ${delay}ms (attempt ${attempt + 1}/${MAX_RETRIES})`);
                await new Promise((r) => setTimeout(r, delay));
                continue;
            }
            break;
        }
    } catch (networkError: unknown) {
        // Expose the actual Node.js network error (DNS, TLS, timeout, etc.)
        const msg = networkError instanceof Error ? networkError.message : String(networkError);
        const cause = networkError instanceof Error && (networkError as NodeJS.ErrnoException).cause
            ? ` — cause: ${JSON.stringify((networkError as NodeJS.ErrnoException).cause)}`
            : '';
        console.error(`[NANO-BANANA] Network fetch failed: ${msg}${cause}`);
        console.error(`[NANO-BANANA] URL was: ${GEMINI_API_URL}`);
        throw new Error(`Nano Banana network error: ${msg}${cause}`);
    }

    if (!response || !response.ok) {
        const errorData = await response?.json().catch(() => ({}));
        throw new Error(
            `Nano Banana Pro error: ${response?.status} — ${(errorData as { error?: { message?: string } })?.error?.message || response?.statusText}`
        );
    }

    const data = await response.json();

    // Gemini generateContent returns candidates[0].content.parts[]
    // Image data is in a part with inlineData { mimeType, data (base64) }
    const responseParts = data?.candidates?.[0]?.content?.parts;
    if (!responseParts || responseParts.length === 0) {
        throw new Error('Nano Banana Pro returned an empty response.');
    }

    // Find the image part
    const imagePart = responseParts.find(
        (p: { inlineData?: { mimeType: string; data: string } }) => p.inlineData?.mimeType?.startsWith('image/')
    );

    if (!imagePart?.inlineData) {
        // Check if we got text instead (model might have refused)
        const textPart = responseParts.find((p: { text?: string }) => p.text);
        throw new Error(
            textPart?.text
                ? `Nano Banana Pro refused image generation: ${textPart.text.slice(0, 200)}`
                : 'Nano Banana Pro returned no image data.'
        );
    }

    const mimeType = imagePart.inlineData.mimeType || 'image/png';
    const base64Data = imagePart.inlineData.data;

    return {
        url: `data:${mimeType};base64,${base64Data}`,
        provider: 'nano-banana',
        model: modelId,
        promptUsed: fullPrompt,
        timestamp: Date.now(),
    };
}
