import { NextRequest } from 'next/server';
import { keyBagFromRequest } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { routeLipsync, LipsyncRequest } from '@/lib/ai/lipsync-router';
import { apiError } from '@/lib/apiResponse';
import { respondWithUsage } from '@/lib/respondWithUsage';
import { makerChoicesOf } from '@/lib/maker-readback';
import '@/lib/studio-bridge/manifests/comfyui-server-wiring'; // side effect: the GPU recipes (GPU-APP-FIXES #4 — without it a GPU run throws "needs server hooks")

export async function POST(request: NextRequest) {
    const startTime = Date.now();
    try {
        const body = await request.json();
        const keyBag = await resolveKeyBag(request, keyBagFromRequest(body)); // KEY-G1 guest pass

        const req: LipsyncRequest = {
            makerSettings: makerChoicesOf(body.makerSettings), // GPU cells: the maker-setting choices (plain values only)
            capability: body.capability,
            audioUrl: body.audioUrl,
            imageUrl: body.imageUrl,
            videoUrl: body.videoUrl,
            duration: body.duration,
            resolution: body.resolution,
            // Bridge S6: the picked engine runs exactly — no quiet swap to another model.
            cellId: typeof body.cellId === 'string' && body.cellId ? body.cellId : undefined,
            preferredProvider: typeof body.preferredProvider === 'string' && body.preferredProvider ? body.preferredProvider : undefined,
        };

        const result = await routeLipsync(req, keyBag);

        return respondWithUsage(result, {
            channel: 'video',
            task: body.task || 'general',
            // SOUND-GRID: the ledger records the cell that ran (its door + model) and the price of the send.
            provider: result.providerId ?? result.provider,
            // GRID-GAPS: a cell with no published price records its words on the row — the ledger's 0 is not a price.
            model: `${result.model ?? result.provider}${result.priceNote ? ` (${result.priceNote})` : ''}`,
            latencyMs: Date.now() - startTime,
            estimatedCost: result.cost ?? 0,
        }, request);
    } catch (error) {
        const g = guestErrorResponse(error);
        if (g) return g;
        return apiError(error, 'Lipsync routing failed');
    }
}
