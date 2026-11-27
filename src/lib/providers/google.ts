/* ─── Story Town — Google AI Provider (Imagen 3) ─── */

import { ImageGenConfig, GeneratedImage, VisualStyle, buildVisualStylePrompt } from '../imageTypes';

/**
 * Google AI Studio integration for Imagen 3.
 * Uses the Generative Language API v1beta with the :predict method.
 * Auth: x-goog-api-key header (NOT query param) per Google AI Studio docs.
 */
export async function generateImageGoogle(
    shotPrompt: string,
    visualStyle: VisualStyle,
    config: ImageGenConfig,
    apiKey: string,
): Promise<GeneratedImage> {
    // Build the full prompt — camera/shot first (position bias: first tokens weighted most)
    const stylePrompt = buildVisualStylePrompt(visualStyle);
    const fullPrompt = [shotPrompt, stylePrompt].filter(Boolean).join('. ');

    const modelId = config.model || 'imagen-3.0-generate-002';
    const GOOGLE_API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:predict`;

    const body = {
        instances: [
            {
                prompt: fullPrompt,
            },
        ],
        parameters: {
            sampleCount: 1,
            aspectRatio: config.size || '16:9',
            personGeneration: 'allow_all',
        },
    };

    const MAX_RETRIES = 3;
    let response: Response | null = null;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        response = await fetch(GOOGLE_API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey,
            },
            body: JSON.stringify(body),
        });

        // Retry on 503 (high demand) with exponential backoff
        if (response.status === 503 && attempt < MAX_RETRIES) {
            const delay = Math.pow(2, attempt + 1) * 1000;
            await new Promise((r) => setTimeout(r, delay));
            continue;
        }
        break;
    }

    if (!response || !response.ok) {
        const errorData = await response?.json().catch(() => ({}));
        throw new Error(
            `Google AI Error: ${response?.status} — ${(errorData as { error?: { message?: string } })?.error?.message || response?.statusText}`
        );
    }

    const data = await response.json();

    // Imagen 3 returns predictions[0].bytesBase64Encoded
    const prediction = data.predictions?.[0];
    if (!prediction || !prediction.bytesBase64Encoded) {
        throw new Error('Google AI returned an empty response (no image data).');
    }

    return {
        url: `data:image/png;base64,${prediction.bytesBase64Encoded}`,
        provider: 'google',
        model: modelId,
        promptUsed: fullPrompt,
        timestamp: Date.now(),
    };
}

