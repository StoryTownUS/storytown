import { NextRequest } from 'next/server';
import { keyBagFromRequest } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { routeSegment, SegmentRequest } from '@/lib/ai/post-processing-router';
import { apiError } from '@/lib/apiResponse';
import { respondWithUsage } from '@/lib/respondWithUsage';

export async function POST(request: NextRequest) {
    const startTime = Date.now();
    try {
        const body = await request.json();
        const keyBag = await resolveKeyBag(request, keyBagFromRequest(body)); // KEY-G1 guest pass

        const req: SegmentRequest = {
            imageUrl: body.imageUrl,
            prompt: body.prompt,
            point: body.point,
            returnMultipleMasks: body.returnMultipleMasks,
        };

        const result = await routeSegment(req, keyBag);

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
        return apiError(error, 'Segmentation routing failed');
    }
}
