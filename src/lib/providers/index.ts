/* ─── Story Town — Provider Registry ─── */

import { ImageProviderConfig, ImageGenConfig, GeneratedImage, VisualStyle } from '../imageTypes';
import { generateImageOpenAI } from './openai';
import { generateImageSiliconFlow } from './siliconflow';
import { generateImageComfyUI, checkComfyUIConnection, ComfyUIConfig } from './comfyui';
import { isPublicComfyHost } from '../studio-bridge/comfy-auth';
import { generateImageGoogle } from './google';
import { generateImageNanoBanana } from './nano-banana';
import { generateImageKling } from './kling';
import { generateImageReplicate } from './replicate';
import { recordAICall, normalizeErrorCode } from '../llm/llmLogger';
import type { KeyBag } from '../ai/key-bag';
import { estimateImageCost } from '../llm/llmPricing';
import type { AITask } from '../llm/llmTypes';

// ─── Provider Catalog ───

export const PROVIDER_CATALOG: ImageProviderConfig[] = [
    {
        id: 'comfyui',
        name: 'ComfyUI (Local)',
        description: 'Self-hosted — FLUX.1 / SDXL with locked LoRAs. Runs on your PC or LAN.',
        envKey: 'COMFYUI_URL',
        available: false,
        isLocal: true,
        models: [
            {
                id: 'civic-standard-v1',
                name: 'ComfyUI',
                maxResolution: '1024x1024',
                supportedSizes: ['1024x576', '576x1024', '1024x1024', '1024x768', '1024x428'],
                supportsNegativePrompt: true,
                costPerImage: null, // free — runs locally
            },
        ],
    },
    {
        id: 'nano-banana',
        name: 'Nano Banana Pro',
        description: 'Nano Banana 2 / Nano Banana Pro — studio-quality composite generation, face-preserving character-to-location',
        envKey: 'GOOGLE_AI_API_KEY',
        available: false,
        models: [
            {
                // GA id — the -preview id was shut down 2026-06-25 (Google deprecations page).
                id: 'gemini-3.1-flash-image',
                name: 'Nano Banana 2 (Gemini 3.1 Flash Image)',
                maxResolution: '2048x2048',
                supportedSizes: ['1024x1024', '1792x1024', '1024x1792', '1024x768', '768x1024'],
                supportsNegativePrompt: false,
                costPerImage: 0.034,  // $0.034/1K image (ai.google.dev/gemini-api/docs/pricing)
            },
            {
                // GA id — highest-detail opt-in. Predecessor -preview shut down 2026-06-25.
                id: 'gemini-3-pro-image',
                name: 'Nano Banana Pro',
                maxResolution: '4096x4096',
                supportedSizes: ['1024x1024', '2048x2048', '4096x4096'],
                supportsNegativePrompt: false,
                costPerImage: 0.067,  // $0.067/1K image (ai.google.dev/gemini-api/docs/pricing)
            },
        ],
    },
    {
        id: 'fal-nano-banana',
        name: 'Nano Banana Pro (via fal.ai)',
        description: 'Same Nano Banana model via fal.ai — use your fal.ai key when Google AI key is unavailable',
        envKey: 'FAL_KEY',
        available: false,
        models: [
            {
                id: 'fal-ai/nano-banana-pro',
                name: 'Nano Banana Pro (fal.ai)',
                maxResolution: '2048x2048',
                supportedSizes: ['1024x1024', '1792x1024', '1024x1792', '1024x768', '768x1024'],
                supportsNegativePrompt: false,
                costPerImage: null,
            },
        ],
    },
    {
        id: 'flux-kontext',
        name: 'FLUX Kontext Pro',
        description: 'BFL — character-consistent compositing via dual-image reference, explicit face+location preservation',
        envKey: 'BFL_API_KEY',
        available: false,
        models: [
            {
                id: 'flux-kontext-pro',
                name: 'FLUX Kontext Pro',
                maxResolution: '2048x2048',
                supportedSizes: ['1024x1024', '1792x1024', '1024x1792', '1024x768', '768x1024'],
                supportsNegativePrompt: false,
                costPerImage: 0.04,
            },
        ],
    },
    {
        id: 'kling',
        name: 'Kling AI',
        description: 'Kling v2.1 / v3 — native character consistency via face reference',
        envKey: 'KLING_ACCESS_KEY',
        available: false,
        models: [
            {
                id: 'kling-v2-1',
                name: 'Kling v2.1',
                maxResolution: '1024x1024',
                supportedSizes: ['1024x1024', '1024x576', '576x1024', '1024x768', '768x1024'],
                supportsNegativePrompt: false,
                costPerImage: 0.04,
            },
        ],
    },
    {
        id: 'replicate',
        name: 'Replicate (Flux Face)',
        description: 'Flux + IP-Adapter Face — character consistency via face embedding, pay-as-you-go',
        envKey: 'REPLICATE_API_TOKEN',
        available: false,
        models: [
            {
                id: 'lucataco/flux-dev-ip-adapter-face',
                name: 'Flux IP-Adapter Face',
                maxResolution: '1344x768',
                supportedSizes: ['1024x1024', '1344x768', '768x1344', '1152x896', '896x1152'],
                supportsNegativePrompt: false,
                costPerImage: 0.025,
            },
        ],
    },
    {
        id: 'openai',
        name: 'OpenAI',
        description: 'GPT Image — high quality, follows detailed prompts well',
        envKey: 'OPENAI_API_KEY',
        available: false,
        models: [
            {
                // dall-e-2 / dall-e-3 (shut down 2026-05-12) and gpt-image-1 (2026-10-23) are
                // dead — removed. gpt-image-2.5-flare is OpenAI's current fast image model
                // (developers.openai.com/api/docs/deprecations + /models).
                id: 'gpt-image-2.5-flare',
                name: 'GPT Image 2.5 Flare',
                maxResolution: '1536x1024',
                supportedSizes: ['1024x1024', '1536x1024', '1024x1536'],
                supportsNegativePrompt: false,
                costPerImage: null,  // token-billed per quality tier; no flat per-image price
            },
        ],
    },
    {
        id: 'siliconflow',
        name: 'SiliconFlow',
        description: 'FLUX.1-schnell — fast, free/cheap, excellent prompt following',
        envKey: 'SILICONFLOW_API_KEY',
        available: false,
        models: [
            {
                id: 'black-forest-labs/FLUX.1-schnell',
                name: 'FLUX.1 Schnell',
                maxResolution: '1024x1024',
                supportedSizes: ['1024x1024', '1024x576', '576x1024', '1024x768'],
                supportsNegativePrompt: true,
                costPerImage: null,
            },
            {
                id: 'black-forest-labs/FLUX.1-dev',
                name: 'FLUX.1 Dev',
                maxResolution: '1024x1024',
                supportedSizes: ['1024x1024', '1024x576', '576x1024', '1024x768'],
                supportsNegativePrompt: true,
                costPerImage: 0.014,
            },
        ],
    },
    {
        id: 'google',
        name: 'Google AI',
        description: 'Imagen 3 — photorealistic, high-fidelity community imagery',
        envKey: 'GOOGLE_AI_API_KEY',
        available: false,
        models: [
            // imagen-3.0-generate-002 removed (t_8662ae18) — Google shut it down 2025-11-10
            // (ai.google.dev/gemini-api/docs/deprecations, footer 2026-10-09 UTC). The whole
            // Imagen line is superseded by the Gemini image models (Nano Banana), so this
            // picker no longer offers a dead id. See nano-banana above for the live path.
            {
                id: 'imagen-3.0-fast-generate-002',
                name: 'Imagen 3 Fast',
                maxResolution: '1024x1024',
                supportedSizes: ['1024x1024', '1024x576', '576x1024'],
                supportsNegativePrompt: false,
                costPerImage: null,
            },
        ],
    },
];

// ─── Runtime Helpers ───

/**
 * Get available providers — "available" = the USER's key bag can run it (BYOK, ai-switch-offer 2026-11-29; was the
 * SERVER's env, so the live site said "available" for the owner's own keys). ComfyUI: its URL is in the bag only when
 * the user picked local (buildKeyBag); reachability is checked separately. No bag → nothing available.
 */
export function getAvailableProviders(keyBag: KeyBag = {}): ImageProviderConfig[] {
    return PROVIDER_CATALOG.map((p) => ({
        ...p,
        available: !!keyBag[p.envKey],
    }));
}

/**
 * Check ComfyUI connection status (separate from availability).
 * Call from the /api/providers endpoint.
 */
export async function checkComfyAvailability(urlOverride?: string, token?: string): Promise<{
    connected: boolean;
    url: string;
    error?: string;
}> {
    // Directive #68: user-configured URL (passed by the client) wins over env.
    const url = urlOverride || process.env.COMFYUI_URL || 'http://localhost:8188';
    // GPU-APP-FIXES: the user's token rides on /system_stats — a gated pod answers 401 without it.
    // A public address with no token is never probed (and never "connected").
    if (isPublicComfyHost(url) && !token) {
        return { connected: false, url, error: 'This GPU address is public — add its access token in Settings → Run Locally.' };
    }
    const result = await checkComfyUIConnection(url, token);
    return { connected: result.connected, url, error: result.error };
}

/**
 * Route a generation request to the correct provider.
 * userApiKey — user-supplied API key (from Settings/localStorage).
 * #32 BYOK: No process.env fallback — keys come ONLY from the user.
 * task/source/entityName — optional telemetry metadata.
 */
export async function generateImage(
    shotPrompt: string,
    visualStyle: VisualStyle,
    config: ImageGenConfig,
    userApiKey?: string,
    referenceImages?: Array<{ type: string; label: string; dataUrl: string }>,
    telemetry?: { task?: AITask; source?: string; entityName?: string },
): Promise<GeneratedImage> {
    const startTime = Date.now();
    const task = telemetry?.task || 'general';
    const source = telemetry?.source;

    try {
        let result: GeneratedImage;

        switch (config.provider) {
            case 'comfyui': {
                const comfyUrl = config.comfyUrl || process.env.COMFYUI_URL || 'http://localhost:8188';
                const comfyWorkflow = config.comfyWorkflow || process.env.COMFYUI_WORKFLOW || 'civic-standard-v1';
                const comfyConfig: ComfyUIConfig = {
                    baseUrl: comfyUrl,
                    workflow: comfyWorkflow,
                    token: config.comfyToken,
                };
                result = await generateImageComfyUI(shotPrompt, visualStyle, config, comfyConfig);
                break;
            }
            case 'openai': {
                const key = userApiKey;
                if (!key) throw new Error('OpenAI API key not configured. Add one in Settings → Image Providers.');
                result = await generateImageOpenAI(shotPrompt, visualStyle, config, key);
                break;
            }
            case 'siliconflow': {
                const key = userApiKey;
                if (!key) throw new Error('SiliconFlow API key not configured. Add one in Settings → Image Providers.');
                result = await generateImageSiliconFlow(shotPrompt, visualStyle, config, key);
                break;
            }
            case 'google': {
                const key = userApiKey;
                if (!key) throw new Error('Google AI API key not configured. Add one in Settings → Image Providers.');
                result = await generateImageGoogle(shotPrompt, visualStyle, config, key);
                break;
            }
            case 'nano-banana': {
                const key = userApiKey;
                if (!key) throw new Error('Google AI API key not configured. Nano Banana Pro uses the same key as Google AI. Add one in Settings → Image Providers.');
                result = await generateImageNanoBanana(shotPrompt, visualStyle, config, key, referenceImages);
                break;
            }
            case 'fal-nano-banana': {
                throw new Error('fal-nano-banana has been fully migrated to image-router. Do not use legacyGenerateImage for it.');
            }
            case 'kling': {
                // Kling uses Access Key + Secret Key — passed as 'accessKey:secretKey' in the key field
                const klingKey = userApiKey;
                if (!klingKey || !klingKey.includes(':')) throw new Error('Kling API key not configured. Enter as "access_key:secret_key" in Settings → Image Providers.');
                const [ak, sk] = klingKey.split(':', 2);
                result = await generateImageKling(shotPrompt, visualStyle, config, ak, sk, referenceImages);
                break;
            }
            case 'replicate': {
                const key = userApiKey;
                if (!key) throw new Error('Replicate API token not configured. Add one in Settings → Image Providers.');
                result = await generateImageReplicate(shotPrompt, visualStyle, config, key, referenceImages);
                break;
            }
            default:
                throw new Error(`Unknown provider: ${config.provider}`);
        }

        // Log success
        recordAICall({
            channel: 'image',
            task,
            source,
            provider: config.provider,
            model: config.model,
            latencyMs: Date.now() - startTime,
            estimatedCost: estimateImageCost(config.model),
            success: true,
            metadata: {
                imageSize: config.size,
                entityName: telemetry?.entityName,
            },
        });

        return result;
    } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);

        // Log failure
        recordAICall({
            channel: 'image',
            task,
            source,
            provider: config.provider,
            model: config.model,
            latencyMs: Date.now() - startTime,
            estimatedCost: 0,
            success: false,
            error: errMsg.slice(0, 200),
            errorCode: normalizeErrorCode(undefined, errMsg),
            metadata: {
                imageSize: config.size,
                entityName: telemetry?.entityName,
            },
        });

        throw error;
    }
}

// ─── Multi-Domain API Keys ───

/** Required API keys by capability domain — for settings panel */
export const REQUIRED_API_KEYS = {
    image: ['GOOGLE_AI_API_KEY', 'FAL_KEY', 'REPLICATE_API_TOKEN', 'OPENAI_API_KEY', 'COMFYUI_URL'],
    video: ['GOOGLE_AI_API_KEY', 'RUNWAY_API_KEY', 'KLING_API_KEY', 'FAL_KEY', 'REPLICATE_API_TOKEN', 'COMFYUI_URL'],
    voice: ['OPENAI_API_KEY', 'ELEVENLABS_API_KEY', 'MINIMAX_API_KEY', 'COMFYUI_URL'],
    sfx: ['ELEVENLABS_API_KEY', 'STABILITY_API_KEY', 'COMFYUI_URL'],
    lipsync: ['HEDRA_API_KEY', 'SYNC_LABS_API_KEY', 'FAL_KEY', 'COMFYUI_URL'],
    perfTransfer: ['LUMA_API_KEY', 'GOOGLE_AI_API_KEY', 'RUNWAY_API_KEY', 'KLING_API_KEY', 'REPLICATE_API_TOKEN', 'AKOOL_API_KEY', 'FAL_KEY', 'COMFYUI_URL'],
    music: ['STABILITY_API_KEY', 'SUNO_API_KEY', 'COMFYUI_URL'],
    imageUpscale: ['FAL_KEY', 'REPLICATE_API_TOKEN', 'COMFYUI_URL'],
    videoUpscale: ['FAL_KEY', 'REPLICATE_API_TOKEN', 'COMFYUI_URL'],
    segmentation: ['FAL_KEY', 'REPLICATE_API_TOKEN', 'COMFYUI_URL'],
} as const;

/** Capability status checker — for settings UI. From the USER's key bag only (BYOK, never process.env). */
export function getCapabilityStatus(keyBag: KeyBag = {}): Record<string, {
    available: boolean;
    providers: string[];
    missingKeys: string[];
}> {
    const result: Record<string, { available: boolean; providers: string[]; missingKeys: string[] }> = {};

    for (const [domain, keys] of Object.entries(REQUIRED_API_KEYS)) {
        const available = keys.filter(k => !!keyBag[k]);
        const missing = keys.filter(k => !keyBag[k]);
        result[domain] = {
            available: available.length > 0,
            providers: available,
            missingKeys: missing,
        };
    }

    return result;
}
