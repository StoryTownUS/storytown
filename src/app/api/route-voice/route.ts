import { NextRequest } from 'next/server';
import { keyBagFromRequest } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { routeVoice, VoiceRequest } from '@/lib/ai/audio-router';
import { apiError } from '@/lib/apiResponse';
import { respondWithUsage } from '@/lib/respondWithUsage';
import { makerChoicesOf } from '@/lib/maker-readback';
import '@/lib/studio-bridge/manifests/comfyui-server-wiring'; // side effect: the GPU recipes (GPU-APP-FIXES #4 — without it a GPU run throws "needs server hooks")

export async function POST(request: NextRequest) {
    const startTime = Date.now();
    try {
        const body = await request.json();
        const keyBag = await resolveKeyBag(request, keyBagFromRequest(body)); // KEY-G1 guest pass

        const req: VoiceRequest = {
            makerSettings: makerChoicesOf(body.makerSettings), // GPU cells: the maker-setting choices (plain values only)
            capability: body.capability,
            text: body.text,
            voiceId: body.voiceId,
            referenceAudio: body.referenceAudio,
            speed: body.speed,
            language: body.language,
            cellId: typeof body.cellId === 'string' && body.cellId ? body.cellId : undefined,
            preferredProvider: body.preferredProvider,
            stability: body.stability,
            model: body.model,
        };

        const result = await routeVoice(req, keyBag);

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
        return apiError(error, 'Voice routing failed');
    }
}
