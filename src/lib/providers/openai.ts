/* ─── Story Town — OpenAI Image Provider ─── */

import { ImageGenConfig, GeneratedImage, VisualStyle, buildVisualStylePrompt } from '../imageTypes';

const OPENAI_IMAGE_URL = 'https://api.openai.com/v1/images/generations';

export async function generateImageOpenAI(
    shotPrompt: string,
    visualStyle: VisualStyle,
    config: ImageGenConfig,
    apiKey: string,
): Promise<GeneratedImage> {
    // Build the full prompt — camera/shot first (position bias: first tokens weighted most)
    const stylePrompt = buildVisualStylePrompt(visualStyle);
    const fullPrompt = [shotPrompt, stylePrompt].filter(Boolean).join('. ');

    // Default is GPT Image (gpt-image-2.5-flare) — OpenAI's current image model.
    // dall-e-3 (shut down 2026-05-12) was the old default and is dead; using it here would
    // error on every keyless OpenAI image call (developers.openai.com/api/docs/deprecations).
    const modelId = config.model || 'gpt-image-2.5-flare';
    const isGptImage = modelId.startsWith('gpt-image');

    /** Map aspect ratio strings to supported sizes per model */
    function mapSize(size?: string): string {
        if (isGptImage) {
            // GPT Image sizes: 1024x1024, 1536x1024, 1024x1536
            switch (size) {
                case '9:16': return '1024x1536';
                case '16:9': return '1536x1024';
                case '1:1': return '1024x1024';
                default:
                    if (size && /^\d+x\d+$/.test(size)) return size;
                    return '1536x1024';
            }
        }
        // Legacy DALL-E 3 sizes: 1024x1024, 1792x1024, 1024x1792
        switch (size) {
            case '9:16': return '1024x1792';
            case '16:9': return '1792x1024';
            case '1:1': return '1024x1024';
            default:
                if (size && /^\d+x\d+$/.test(size)) return size;
                return '1792x1024';
        }
    }

    const body: Record<string, unknown> = {
        model: modelId,
        prompt: fullPrompt,
        n: 1,
        size: mapSize(config.size),
    };
    if (isGptImage) {
        // GPT Image models use 'output_format' instead of 'response_format'
        body.quality = 'high';
        body.output_format = 'png';
    } else {
        // Legacy DALL-E 3 uses response_format for base64
        body.quality = 'hd';
        body.response_format = 'b64_json';
    }

    const response = await fetch(OPENAI_IMAGE_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
            `OpenAI ${modelId} error: ${response.status} — ${(errorData as { error?: { message?: string } })?.error?.message || response.statusText}`
        );
    }

    const data = await response.json();
    const resultArr = (data as { data: Array<{ b64_json?: string; url?: string; revised_prompt?: string }> }).data;
    const result = resultArr[0];

    // GPT Image returns b64_json directly; legacy dall-e-3 also returns b64_json when requested
    const imageUrl = result.b64_json
        ? `data:image/png;base64,${result.b64_json}`
        : result.url || '';

    return {
        url: imageUrl,
        provider: 'openai',
        model: modelId,
        promptUsed: fullPrompt,
        timestamp: Date.now(),
        revisedPrompt: result.revised_prompt,
    };
}
