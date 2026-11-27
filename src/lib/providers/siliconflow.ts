/* ─── Story Town — SiliconFlow Provider (FLUX.1-schnell) ─── */

import { ImageGenConfig, GeneratedImage, VisualStyle, buildVisualStylePrompt } from '../imageTypes';

const SILICONFLOW_IMAGE_URL = 'https://api.siliconflow.com/v1/images/generations';

export async function generateImageSiliconFlow(
    shotPrompt: string,
    visualStyle: VisualStyle,
    config: ImageGenConfig,
    apiKey: string,
): Promise<GeneratedImage> {
    // Build the full prompt — camera/shot first (position bias: first tokens weighted most)
    const stylePrompt = buildVisualStylePrompt(visualStyle);
    const fullPrompt = [shotPrompt, stylePrompt].filter(Boolean).join('. ');

    // Map aspect ratio → SiliconFlow image_size
    const sizeMap: Record<string, string> = {
        '1024x1024': '1024x1024',
        '1792x1024': '1024x576',    // 16:9 approximation
        '1024x1792': '576x1024',    // 9:16 approximation
        '1024x768': '1024x768',    // 4:3
    };

    const body: Record<string, unknown> = {
        model: config.model || 'black-forest-labs/FLUX.1-schnell',
        prompt: fullPrompt,
        image_size: sizeMap[config.size] || '1024x1024',
        num_inference_steps: 4,  // FLUX.1-schnell is optimized for few steps
    };

    // Add negative prompt if provided (FLUX supports it)
    if (config.negativePrompt) {
        body.negative_prompt = config.negativePrompt;
    }

    const response = await fetch(SILICONFLOW_IMAGE_URL, {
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
            `SiliconFlow error: ${response.status} — ${JSON.stringify(errorData)}`
        );
    }

    const data = await response.json();
    const result = (data as { images: Array<{ url: string }> }).images[0];

    return {
        url: result.url,
        provider: 'siliconflow',
        model: config.model || 'black-forest-labs/FLUX.1-schnell',
        promptUsed: fullPrompt,
        timestamp: Date.now(),
    };
}
