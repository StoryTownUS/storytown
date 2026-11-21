import { NextRequest } from 'next/server';
import { keyBagFromRequest } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { routeImageUpscale, UpscaleImageRequest } from '@/lib/ai/post-processing-router';
import { apiError } from '@/lib/apiResponse';
import { respondWithUsage } from '@/lib/respondWithUsage';
import '@/lib/studio-bridge/manifests/comfyui-server-wiring'; // side effect: the GPU recipes (GPU-APP-FIXES #4 — without it a GPU run throws "needs server hooks")

export async function POST(request: NextRequest) {
    const startTime = Date.now();
    try {
        const body = await request.json();
        const keyBag = await resolveKeyBag(request, keyBagFromRequest(body)); // KEY-G1 guest pass

        const req: UpscaleImageRequest = {
            imageUrl: body.imageUrl,
            scale: body.scale,
            face: body.face,
        };

        const result = await routeImageUpscale(req, keyBag);

        return respondWithUsage(result, {
            channel: 'image',
            task: body.task || 'general',
            provider: result.provider,
            model: result.provider,
            latencyMs: Date.now() - startTime,
            estimatedCost: result.cost ?? 0,
        }, request);
    } catch (error) {
        const g = guestErrorResponse(error);
        if (g) return g;
        return apiError(error, 'Image upscaling routing failed');
    }
}
