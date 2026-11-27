/* ═══════════════════════════════════════════════════════════════
   Story Town — Post-Processing Router (Routers 8–11)

   Router 8:  Image Upscaling
   Router 9:  Video Upscaling
   Router 10: Segmentation / Masking
   Router 11: Music / Score Generation

   Each includes cloud providers + ComfyUI as first-class provider.
   ═══════════════════════════════════════════════════════════════ */

import { KeyBag, resolveKey } from './key-bag';
import { createComfyUIExecute } from './comfyui-loader';
import { pollUntilDone } from './provider-utils';
import { videoCostUsd } from '../studio-bridge/video-pricing';

// ════════════════════════════════════════════════════════════════
//  ROUTER 8: IMAGE UPSCALING
// ════════════════════════════════════════════════════════════════

export type ImageUpscaleCapability = 'image-upscale';

export interface UpscaleImageRequest {
    capability?: ImageUpscaleCapability;
    imageUrl: string;
    scale: 2 | 4;
    face?: boolean;
    model?: string;    // e.g. "RealESRGAN_x4plus_anime_6B"
}

export interface UpscaleImageResult {
    provider: string;
    imageUrl: string;
    width: number;
    height: number;
    cost: number | null;
}

interface ImageUpscaleProviderDef {
    priority: number;
    apiKeyEnvVar: string;
    execute: (req: UpscaleImageRequest, apiKey: string) => Promise<UpscaleImageResult>;
}

const IMAGE_UPSCALE_PROVIDERS: Record<string, ImageUpscaleProviderDef> = {
    'esrgan-fal': {
        priority: 1,
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            const model = req.face ? 'RealESRGAN_x4plus_anime_6B'
                : req.scale === 4 ? 'RealESRGAN_x4plus' : 'RealESRGAN_x2plus';
            const res = await fetch('https://fal.run/fal-ai/esrgan', {
                method: 'POST',
                headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ image_url: req.imageUrl, scale: req.scale, model, face: req.face || false }),
            });
            if (!res.ok) throw new Error(`fal ESRGAN error: ${res.status}`);
            const data = await res.json();
            return { provider: 'esrgan-fal', imageUrl: data.image?.url || data.output?.url || '', width: data.image?.width || 0, height: data.image?.height || 0, cost: 0.005 };
        },
    },
    'esrgan-replicate': {
        priority: 2,
        apiKeyEnvVar: 'REPLICATE_API_TOKEN',
        execute: async (req, apiKey) => {
            const startRes = await fetch('https://api.replicate.com/v1/predictions', {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Prefer: 'wait' },
                body: JSON.stringify({ version: 'nightmareai/real-esrgan', input: { image: req.imageUrl, scale: req.scale, face_enhance: req.face || false } }),
            });
            if (!startRes.ok) throw new Error(`Replicate ESRGAN error: ${startRes.status}`);
            const data = await startRes.json();

            if (data.status !== 'succeeded' && data.urls?.get) {
                interface Pred { status: string; output?: string | string[] }
                const result = await pollUntilDone<Pred>(
                    data.urls.get, { Authorization: `Bearer ${apiKey}` },
                    (d) => d.status === 'succeeded' || d.status === 'failed', (d) => d.output,
                );
                const url = Array.isArray(result.output) ? result.output[0] : result.output;
                return { provider: 'esrgan-replicate', imageUrl: url || '', width: 0, height: 0, cost: 0.005 };
            }
            const outputUrl = typeof data.output === 'string' ? data.output : data.output?.[0];
            return { provider: 'esrgan-replicate', imageUrl: outputUrl || '', width: 0, height: 0, cost: 0.005 };
        },
    },
    'magic-refiner-replicate': {
        priority: 3,
        apiKeyEnvVar: 'REPLICATE_API_TOKEN',
        execute: async (req, apiKey) => {
            const startRes = await fetch('https://api.replicate.com/v1/predictions', {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Prefer: 'wait' },
                body: JSON.stringify({ version: 'batouresearch/magic-image-refiner', input: { image: req.imageUrl, upscale: req.scale } }),
            });
            if (!startRes.ok) throw new Error(`Replicate Magic Refiner error: ${startRes.status}`);
            const data = await startRes.json();

            if (data.status !== 'succeeded' && data.urls?.get) {
                interface Pred { status: string; output?: string | string[] }
                const result = await pollUntilDone<Pred>(
                    data.urls.get, { Authorization: `Bearer ${apiKey}` },
                    (d) => d.status === 'succeeded' || d.status === 'failed', (d) => d.output,
                );
                const url = Array.isArray(result.output) ? result.output[0] : result.output;
                return { provider: 'magic-refiner-replicate', imageUrl: url || '', width: 0, height: 0, cost: 0.01 };
            }
            const outputUrl = typeof data.output === 'string' ? data.output : data.output?.[0];
            return { provider: 'magic-refiner-replicate', imageUrl: outputUrl || '', width: 0, height: 0, cost: 0.01 };
        },
    },
    'comfyui': {
        priority: 10,
        apiKeyEnvVar: 'COMFYUI_URL',
        execute: createComfyUIExecute<UpscaleImageRequest, UpscaleImageResult>(
            'image-upscale',
            (req) => ({
                image: req.imageUrl,
                scale: req.scale,
                ...(req.face && { face_enhance: 'true' }),
            }),
            (outputUrl) => ({
                provider: 'comfyui',
                imageUrl: outputUrl,
                width: 0,
                height: 0,
                cost: null,
            }),
        ),
    },
};

export async function routeImageUpscale(req: UpscaleImageRequest, keyBag?: KeyBag): Promise<UpscaleImageResult> {
    const resolve = (envVar: string) =>
        keyBag ? resolveKey(keyBag, envVar) : undefined;

    const available = Object.entries(IMAGE_UPSCALE_PROVIDERS)
        .filter(([, p]) => resolve(p.apiKeyEnvVar)?.length)
        .sort(([, a], [, b]) => a.priority - b.priority);

    if (available.length === 0) {
        throw new Error(
            'No image upscaling provider available. Set FAL_KEY, REPLICATE_API_TOKEN, or COMFYUI_URL.',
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
    throw new Error(`All image upscaling providers failed:\n${errors.join('\n')}`);
}

// ════════════════════════════════════════════════════════════════
//  ROUTER 9: VIDEO UPSCALING
// ════════════════════════════════════════════════════════════════

export type VideoUpscaleCapability = 'video-upscale';

export interface UpscaleVideoRequest {
    capability?: VideoUpscaleCapability;
    videoUrl: string;
    targetResolution: '720p' | '1080p' | '4k';
    fps?: 30 | 60;
    /** VIDEO-GRID: the source clip's real length — Topaz on fal bills per second of it (the ledger's real cost). */
    durationSec?: number;
}

export interface UpscaleVideoResult {
    provider: string;
    videoUrl: string;
    resolution: string;
    fps?: number;
    cost: number | null;
}

interface VideoUpscaleProviderDef {
    priority: number;
    apiKeyEnvVar: string;
    execute: (req: UpscaleVideoRequest, apiKey: string) => Promise<UpscaleVideoResult>;
}

const VIDEO_UPSCALE_PROVIDERS: Record<string, VideoUpscaleProviderDef> = {
    'topaz-fal': {
        priority: 1,
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            const submitRes = await fetch('https://queue.fal.run/fal-ai/topaz/upscale/video', {
                method: 'POST',
                headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ input: { video_url: req.videoUrl, target_resolution: req.targetResolution || '1080p', fps: req.fps || 30 } }),
            });
            if (!submitRes.ok) throw new Error(`Topaz fal error: ${submitRes.status}`);
            const { request_id } = await submitRes.json();

            interface FalResult { status: string; video?: { url: string }; error?: string }
            const result = await pollUntilDone<FalResult>(
                `https://queue.fal.run/fal-ai/topaz/upscale/video/requests/${request_id}`,
                { Authorization: `Key ${apiKey}` },
                (d) => d.status === 'COMPLETED' || d.status === 'FAILED',
                (d) => d.video,
                { intervalMs: 5000, maxAttempts: 120 },
            );
            if (result.status === 'FAILED') throw new Error(`Topaz failed: ${result.error}`);
            // VIDEO-GRID: fal's own per-second rate × the clip's real length (×2 at 60 fps) — was always null → $0 in Usage.
            const cost = req.durationSec && req.durationSec > 0
                ? +(videoCostUsd('fal-ai/topaz/upscale/video', req.durationSec, req.targetResolution || '1080p') * (req.fps === 60 ? 2 : 1)).toFixed(4)
                : null;
            return { provider: 'topaz-fal', videoUrl: result.video?.url || '', resolution: req.targetResolution || '1080p', fps: req.fps ?? 30, cost };
        },
    },
    'topaz-replicate': {
        priority: 2,
        apiKeyEnvVar: 'REPLICATE_API_TOKEN',
        execute: async (req, apiKey) => {
            const startRes = await fetch('https://api.replicate.com/v1/predictions', {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ version: 'topazlabs/video-upscale', input: { video: req.videoUrl, target_resolution: req.targetResolution || '1080p', fps: req.fps || 30 } }),
            });
            if (!startRes.ok) throw new Error(`Replicate Topaz error: ${startRes.status}`);
            const { urls } = await startRes.json();

            interface Pred { status: string; output?: string | string[] }
            const result = await pollUntilDone<Pred>(
                urls.get, { Authorization: `Bearer ${apiKey}` },
                (d) => d.status === 'succeeded' || d.status === 'failed',
                (d) => d.output,
                { intervalMs: 5000, maxAttempts: 120 },
            );
            const outputUrl = Array.isArray(result.output) ? result.output[0] : result.output;
            return { provider: 'topaz-replicate', videoUrl: outputUrl || '', resolution: req.targetResolution || '1080p', fps: req.fps ?? 30, cost: null };
        },
    },
    'comfyui': {
        priority: 10,
        apiKeyEnvVar: 'COMFYUI_URL',
        execute: createComfyUIExecute<UpscaleVideoRequest, UpscaleVideoResult>(
            'video-upscale',
            (req) => ({
                video: req.videoUrl,
                target_resolution: req.targetResolution,
                ...(req.fps && { fps: req.fps }),
            }),
            (outputUrl, _type, req) => ({
                provider: 'comfyui',
                videoUrl: outputUrl,
                resolution: req.targetResolution,
                fps: req.fps ?? 30,
                cost: null,
            }),
        ),
    },
};

export async function routeVideoUpscale(req: UpscaleVideoRequest, keyBag?: KeyBag): Promise<UpscaleVideoResult> {
    const resolve = (envVar: string) =>
        keyBag ? resolveKey(keyBag, envVar) : undefined;

    const available = Object.entries(VIDEO_UPSCALE_PROVIDERS)
        .filter(([, p]) => resolve(p.apiKeyEnvVar)?.length)
        .sort(([, a], [, b]) => a.priority - b.priority);

    if (available.length === 0) {
        throw new Error(
            'No video upscaling provider available. Set FAL_KEY, REPLICATE_API_TOKEN, or COMFYUI_URL.',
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
    throw new Error(`All video upscaling providers failed:\n${errors.join('\n')}`);
}

// ════════════════════════════════════════════════════════════════
//  ROUTER 10: SEGMENTATION / MASKING
// ════════════════════════════════════════════════════════════════

export type SegmentCapability = 'segmentation' | 'background-removal';

export interface SegmentRequest {
    capability?: SegmentCapability;
    imageUrl: string;
    prompt?: string;
    point?: { x: number; y: number };
    box?: { x1: number; y1: number; x2: number; y2: number };
    returnMultipleMasks?: boolean;
    maxMasks?: number;
    backgroundType?: 'rgba' | 'green' | 'white' | 'blur';
}

export interface SegmentResult {
    provider: string;
    capability?: SegmentCapability;
    masks: Array<{
        maskUrl: string;
        score?: number;
        label?: string;
        bbox?: { x1: number; y1: number; x2: number; y2: number };
    }>;
    resultImageUrl?: string;
    cost: number | null;
}

interface SegmentProviderDef {
    capabilities: SegmentCapability[];
    priority: number;
    apiKeyEnvVar: string;
    execute: (req: SegmentRequest, apiKey: string) => Promise<SegmentResult>;
}

const SEGMENT_PROVIDERS: Record<string, SegmentProviderDef> = {
    'sam3-fal': {
        capabilities: ['segmentation'],
        priority: 1,
        apiKeyEnvVar: 'FAL_KEY',
        execute: async (req, apiKey) => {
            const input: Record<string, unknown> = { image_url: req.imageUrl };
            if (req.prompt) input.text_prompt = req.prompt;
            if (req.point) input.point_prompt = [[req.point.x, req.point.y]];

            const res = await fetch('https://fal.run/fal-ai/sam-3/image', {
                method: 'POST',
                headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(input),
            });
            if (!res.ok) throw new Error(`SAM3 error: ${res.status}`);
            const data = await res.json();
            const masks = (data.masks || data.images || []).map((m: { url: string; score?: number; label?: string }) => ({
                maskUrl: m.url, score: m.score, label: m.label,
            }));
            return { provider: 'sam3-fal', capability: 'segmentation' as const, masks, cost: 0.005 };
        },
    },
    'bg-remover-replicate': {
        capabilities: ['background-removal'],
        priority: 1,
        apiKeyEnvVar: 'REPLICATE_API_TOKEN',
        execute: async (req, apiKey) => {
            const startRes = await fetch('https://api.replicate.com/v1/predictions', {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Prefer: 'wait' },
                body: JSON.stringify({ version: '851-labs/background-remover', input: { image: req.imageUrl, background_type: 'rgba' } }),
            });
            if (!startRes.ok) throw new Error(`BG Remover error: ${startRes.status}`);
            const data = await startRes.json();
            const outputUrl = typeof data.output === 'string' ? data.output : data.output?.[0];
            return { provider: 'bg-remover-replicate', capability: 'background-removal' as const, masks: [{ maskUrl: outputUrl || '' }], resultImageUrl: outputUrl, cost: 0.001 };
        },
    },
    'comfyui': {
        capabilities: ['segmentation', 'background-removal'],
        priority: 10,
        apiKeyEnvVar: 'COMFYUI_URL',
        execute: createComfyUIExecute<SegmentRequest, SegmentResult>(
            (req) => req.capability ?? 'segmentation',
            (req) => ({
                image: req.imageUrl,
                ...(req.prompt && { text_prompt: req.prompt }),
                ...(req.backgroundType && { background_type: req.backgroundType }),
            }),
            (outputUrl, _type, req) => ({
                provider: 'comfyui',
                capability: req.capability ?? 'segmentation',
                masks: [{ maskUrl: outputUrl }],
                resultImageUrl: outputUrl,
                cost: null,
            }),
        ),
    },
};

export async function routeSegment(req: SegmentRequest, keyBag?: KeyBag): Promise<SegmentResult> {
    const resolve = (envVar: string) =>
        keyBag ? resolveKey(keyBag, envVar) : undefined;

    const capability = req.capability ?? 'segmentation';

    const available = Object.entries(SEGMENT_PROVIDERS)
        .filter(([, p]) => resolve(p.apiKeyEnvVar)?.length)
        .filter(([, p]) => p.capabilities.includes(capability))
        .sort(([, a], [, b]) => a.priority - b.priority);

    if (available.length === 0) {
        const needed = Object.entries(SEGMENT_PROVIDERS)
            .filter(([, p]) => p.capabilities.includes(capability))
            .map(([, p]) => p.apiKeyEnvVar);
        throw new Error(
            `No segmentation provider available for "${capability}". ` +
            `Set one of: ${[...new Set(needed)].join(', ')}`,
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
    throw new Error(`All segmentation providers failed:\n${errors.join('\n')}`);
}

// ════════════════════════════════════════════════════════════════
//  COMBINED CAPABILITIES HELPER
// ════════════════════════════════════════════════════════════════

export function getAvailablePostProcessingCapabilities(keyBag?: KeyBag): {
    imageUpscale: boolean;
    videoUpscale: boolean;
    segmentation: SegmentCapability[];
} {
    const resolve = (envVar: string) =>
        keyBag ? resolveKey(keyBag, envVar) : undefined;
    const hasKey = (key: string) => !!(resolve(key)?.length);

    const segCaps = new Set<SegmentCapability>();
    for (const p of Object.values(SEGMENT_PROVIDERS)) {
        if (hasKey(p.apiKeyEnvVar)) {
            p.capabilities.forEach(c => segCaps.add(c));
        }
    }

    return {
        imageUpscale: Object.values(IMAGE_UPSCALE_PROVIDERS).some(p => hasKey(p.apiKeyEnvVar)),
        videoUpscale: Object.values(VIDEO_UPSCALE_PROVIDERS).some(p => hasKey(p.apiKeyEnvVar)),
        segmentation: Array.from(segCaps),
    };
}
