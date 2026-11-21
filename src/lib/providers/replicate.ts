/* ─── Story Town — Replicate Provider (Flux + IP-Adapter Face) ─── */
/* Character-consistent image generation via face reference embedding */

import { ImageGenConfig, GeneratedImage, VisualStyle, buildVisualStylePrompt } from '../imageTypes';

const REPLICATE_API_URL = 'https://api.replicate.com/v1/predictions';

// Flux IP-Adapter Face model — takes a face reference + prompt
const FLUX_IP_ADAPTER_FACE_VERSION = 'lucataco/flux-dev-ip-adapter-face';

/**
 * Replicate — Flux + IP-Adapter Face.
 * Sends the character hero portrait as face reference for identity-locked generation.
 */
export async function generateImageReplicate(
    shotPrompt: string,
    visualStyle: VisualStyle,
    config: ImageGenConfig,
    apiKey: string,
    referenceImages?: Array<{ type: string; label: string; dataUrl: string }>,
): Promise<GeneratedImage> {
    const stylePrompt = buildVisualStylePrompt(visualStyle);
    const fullPrompt = [shotPrompt, stylePrompt].filter(Boolean).join('. ');

    // Map aspect ratio to width/height
    function mapSize(size?: string): { width: number; height: number } {
        switch (size) {
            case '9:16': return { width: 768, height: 1344 };
            case '16:9': return { width: 1344, height: 768 };
            case '1:1': return { width: 1024, height: 1024 };
            case '4:3': return { width: 1152, height: 896 };
            case '3:4': return { width: 896, height: 1152 };
            case '2.39:1': return { width: 1344, height: 576 };
            default: return { width: 1344, height: 768 };
        }
    }

    const dims = mapSize(config.size);

    // Find character face reference if available
    const charRef = referenceImages?.find(r => r.type === 'character');

    // Build input for the model
    const input: Record<string, unknown> = {
        prompt: fullPrompt,
        width: dims.width,
        height: dims.height,
        num_outputs: 1,
        num_inference_steps: 28,
        guidance_scale: 3.5,
    };

    // Add face reference if character portrait is provided
    if (charRef) {
        input.face_image = charRef.dataUrl;
        input.ip_adapter_scale = 0.75; // Strong face matching (0-1)
    }

    // Submit prediction
    const submitRes = await fetch(REPLICATE_API_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`,
            'Prefer': 'wait',  // Try to get result synchronously (up to 60s)
        },
        body: JSON.stringify({
            model: FLUX_IP_ADAPTER_FACE_VERSION,
            input,
        }),
    });

    if (!submitRes.ok) {
        const errorData = await submitRes.json().catch(() => ({}));
        throw new Error(
            `Replicate API error: ${submitRes.status} — ${(errorData as any)?.detail || (errorData as any)?.error || submitRes.statusText}`
        );
    }

    let prediction = await submitRes.json();

    // If "Prefer: wait" returned a completed prediction, grab the output
    if (prediction.status === 'succeeded' && prediction.output) {
        return await fetchReplicateOutput(prediction, fullPrompt);
    }

    // Otherwise poll for completion
    const pollUrl = prediction.urls?.get || `${REPLICATE_API_URL}/${prediction.id}`;
    const MAX_POLLS = 120;
    const POLL_INTERVAL_MS = 2000;

    for (let i = 0; i < MAX_POLLS; i++) {
        await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));

        const pollRes = await fetch(pollUrl, {
            headers: { 'Authorization': `Bearer ${apiKey}` },
        });

        if (!pollRes.ok) {
            console.warn(`[REPLICATE] Poll ${i + 1} got ${pollRes.status}, retrying...`);
            continue;
        }

        prediction = await pollRes.json();

        if (prediction.status === 'succeeded') {
            return await fetchReplicateOutput(prediction, fullPrompt);
        }

        if (prediction.status === 'failed' || prediction.status === 'canceled') {
            throw new Error(`Replicate generation failed: ${prediction.error || 'Unknown error'}`);
        }

        console.log(`[REPLICATE] Poll ${i + 1}/${MAX_POLLS} — status: ${prediction.status}`);
    }

    throw new Error('Replicate generation timed out after 4 minutes.');
}

/**
 * Extract the image URL from a completed Replicate prediction and convert to base64.
 */
async function fetchReplicateOutput(
    prediction: { output: string | string[]; id: string },
    promptUsed: string,
): Promise<GeneratedImage> {
    // Output can be a string URL or array of URLs
    const imageUrl = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;

    if (!imageUrl) {
        throw new Error('Replicate returned success but no image URL.');
    }

    // Fetch the image and convert to base64 data URL
    const imgRes = await fetch(imageUrl);
    const imgBuffer = await imgRes.arrayBuffer();
    const base64 = Buffer.from(imgBuffer).toString('base64');
    const mimeType = imgRes.headers.get('content-type') || 'image/webp';

    return {
        url: `data:${mimeType};base64,${base64}`,
        provider: 'replicate',
        model: FLUX_IP_ADAPTER_FACE_VERSION,
        promptUsed,
        timestamp: Date.now(),
    };
}
