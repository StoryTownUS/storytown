import { NextRequest } from 'next/server';
import { keyBagFromRequest } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { routeMusic, MusicRequest } from '@/lib/ai/audio-router';
import { apiError } from '@/lib/apiResponse';
import { respondWithUsage } from '@/lib/respondWithUsage';
import { makerChoicesOf } from '@/lib/maker-readback';
import '@/lib/studio-bridge/manifests/comfyui-server-wiring'; // side effect: the GPU recipes (GPU-APP-FIXES #4 — without it a GPU run throws "needs server hooks")

export async function POST(request: NextRequest) {
    const startTime = Date.now();
    try {
        const body = await request.json();
        const keyBag = await resolveKeyBag(request, keyBagFromRequest(body)); // KEY-G1 guest pass

        const req: MusicRequest = {
            makerSettings: makerChoicesOf(body.makerSettings), // GPU cells: the maker-setting choices (plain values only)
            capability: body.capability,
            prompt: body.prompt,
            genre: body.genre,
            durationSec: body.durationSec,
            instrumental: body.instrumental,
            cellId: typeof body.cellId === 'string' && body.cellId ? body.cellId : undefined,
            preferredProvider: body.preferredProvider, // Bridge S4: exact-model pick
        };

        const result = await routeMusic(req, keyBag);

        return respondWithUsage(result, {
            channel: 'audio',
            task: body.task || 'general',
            // SOUND-GRID: the ledger records the cell that ran (its door + model) and the price of the send.
            provider: result.providerId ?? result.provider,
            model: result.model ?? result.provider,
            latencyMs: Date.now() - startTime,
            estimatedCost: result.cost ?? 0,
        }, request);
    } catch (error) {
        const g = guestErrorResponse(error);
        if (g) return g;
        return apiError(error, 'Music routing failed');
    }
}
