/* ─── Story Town — Kling AI Provider (Character-Consistent Image Generation) ─── */
/* Kling AI API — uses JWT auth, supports face reference for character consistency */

import { ImageGenConfig, GeneratedImage, VisualStyle, buildVisualStylePrompt } from '../imageTypes';

/**
 * Generate a JWT token for Kling API authentication.
 * Uses HS256 algorithm with Access Key as issuer and Secret Key as signing key.
 */
function generateKlingJWT(accessKey: string, secretKey: string): string {
    // Base64url encode helper
    const base64url = (str: string) =>
        Buffer.from(str).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

    const now = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = base64url(JSON.stringify({
        iss: accessKey,
        exp: now + 1800, // 30 min expiry
        nbf: now - 5,    // valid from 5s ago (clock skew tolerance)
    }));

    // HMAC-SHA256 signature
    const crypto = require('crypto');
    const signature = crypto
        .createHmac('sha256', secretKey)
        .update(`${header}.${payload}`)
        .digest('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=/g, '');

    return `${header}.${payload}.${signature}`;
}

/**
 * Kling AI — image generation with native character reference.
 * Sends the character hero portrait as a face reference for identity locking.
 */
export async function generateImageKling(
    shotPrompt: string,
    visualStyle: VisualStyle,
    config: ImageGenConfig,
    accessKey: string,
    secretKey: string,
    referenceImages?: Array<{ type: string; label: string; dataUrl: string }>,
): Promise<GeneratedImage> {
    const stylePrompt = buildVisualStylePrompt(visualStyle);
    const fullPrompt = [shotPrompt, stylePrompt].filter(Boolean).join('. ');

    const modelName = config.model || 'kling-v2-1';
    const jwt = generateKlingJWT(accessKey, secretKey);

    // Map aspect ratio
    function mapAspectRatio(size?: string): string {
        switch (size) {
            case '16:9': return '16:9';
            case '9:16': return '9:16';
            case '1:1': return '1:1';
            case '4:3': return '4:3';
            case '3:4': return '3:4';
            case '2.39:1': return '16:9'; // closest supported
            default: return '16:9';
        }
    }

    // Build request body
    const body: Record<string, unknown> = {
        model_name: modelName,
        prompt: fullPrompt,
        aspect_ratio: mapAspectRatio(config.size),
        n: 1,
    };

    // Add face reference if character portrait is provided
    const charRef = referenceImages?.find(r => r.type === 'character');
    if (charRef) {
        // Kling accepts base64 data URL for face reference
        body.image = charRef.dataUrl;
        body.image_reference = 'face';
        body.human_fidelity = 0.75; // Strong face matching (range 0-1, default 0.45)
    }

    const KLING_API_URL = 'https://api.klingai.com/v1/images/generations';

    // Submit generation task
    const submitRes = await fetch(KLING_API_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${jwt}`,
        },
        body: JSON.stringify(body),
    });

    if (!submitRes.ok) {
        const errorData = await submitRes.json().catch(() => ({}));
        throw new Error(
            `Kling API error: ${submitRes.status} — ${(errorData as any)?.message || (errorData as any)?.error?.message || submitRes.statusText}`
        );
    }

    const submitData = await submitRes.json();
    const taskId = submitData?.data?.task_id;

    if (!taskId) {
        throw new Error('Kling API returned no task_id. Response: ' + JSON.stringify(submitData).slice(0, 200));
    }

    // Poll for completion (Kling is async — submit then poll)
    const POLL_URL = `https://api.klingai.com/v1/images/generations/${taskId}`;
    const MAX_POLLS = 60;
    const POLL_INTERVAL_MS = 3000;

    for (let i = 0; i < MAX_POLLS; i++) {
        await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));

        const pollRes = await fetch(POLL_URL, {
            headers: { 'Authorization': `Bearer ${jwt}` },
        });

        if (!pollRes.ok) {
            console.warn(`[KLING] Poll ${i + 1} got ${pollRes.status}, retrying...`);
            continue;
        }

        const pollData = await pollRes.json();
        const status = pollData?.data?.task_status;

        if (status === 'succeed') {
            const images = pollData?.data?.task_result?.images;
            if (images && images.length > 0) {
                const imageUrl = images[0].url;

                // Fetch the image and convert to base64 data URL for consistency
                const imgRes = await fetch(imageUrl);
                const imgBuffer = await imgRes.arrayBuffer();
                const base64 = Buffer.from(imgBuffer).toString('base64');
                const mimeType = imgRes.headers.get('content-type') || 'image/png';

                return {
                    url: `data:${mimeType};base64,${base64}`,
                    provider: 'kling',
                    model: modelName,
                    promptUsed: fullPrompt,
                    timestamp: Date.now(),
                };
            }
            throw new Error('Kling returned success but no image data.');
        }

        if (status === 'failed') {
            const reason = pollData?.data?.task_status_msg || 'Unknown error';
            throw new Error(`Kling generation failed: ${reason}`);
        }

        // Still processing — continue polling
        console.log(`[KLING] Poll ${i + 1}/${MAX_POLLS} — status: ${status}`);
    }

    throw new Error('Kling generation timed out after 3 minutes.');
}
