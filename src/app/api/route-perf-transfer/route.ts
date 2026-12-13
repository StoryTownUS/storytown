import { NextRequest } from 'next/server';
import { keyBagFromRequest } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { runPerfTransferCell, PerfTransferRequest } from '@/lib/ai/perf-transfer-router';
import { apiError } from '@/lib/apiResponse';
import { respondWithUsage } from '@/lib/respondWithUsage';
import '@/lib/studio-bridge/manifests/comfyui-server-wiring'; // side effect: the GPU recipes (GPU-APP-FIXES #4 — without it a GPU run throws "needs server hooks")

/* VIDEO-GRID (owner 2026-11-11): ONE door for every performance transfer. The body must name the grid cell the card
   showed (`cell`); runPerfTransferCell re-decides it with this request's key bag (grid truth + runGate), runs ONLY
   that cell through the Studio Bridge's route(), and the ledger records that cell's real model + price. */
export async function POST(request: NextRequest) {
    const startTime = Date.now();
    try {
        const body = await request.json();
        if (typeof body.cell !== 'string' || !body.cell.trim()) {
            return apiError(new Error('A performance transfer must name the engine cell the card showed ("cell"). Nothing was spent.'), 'No engine cell', 400);
        }
        const keyBag = await resolveKeyBag(request, keyBagFromRequest(body)); // KEY-G1 guest pass

        const req: PerfTransferRequest = {
            cell: body.cell,
            drivingVideoUrl: body.drivingVideoUrl,
            characterImageUrl: body.characterImageUrl,
            referenceImageUrls: body.referenceImageUrls,
            prompt: body.prompt,
            duration: body.duration,
            resolution: body.resolution,
            gestureControl: body.gestureControl,
            sourceData: body.sourceData,
            sourceMediaType: body.sourceMediaType,
            preservationMode: body.preservationMode,
            strength: body.strength,
            controls: body.controls,
            keyframes: body.keyframes,
            hdr: body.hdr,
            exr: body.exr,
            // CHANGE-CARDS-SETTINGS: the picked engine's own card settings (ModelSpec.cardSettings) → the manifest.
            ...(body.cardSettings && typeof body.cardSettings === 'object' && !Array.isArray(body.cardSettings) ? { cardSettings: body.cardSettings } : {}),
        };

        const result = await runPerfTransferCell(req, keyBag);

        return respondWithUsage(result, {
            channel: 'video',
            task: body.task || 'general',
            provider: result.providerId,
            model: result.model,
            latencyMs: Date.now() - startTime,
            // ponytail: the ledger holds a number — a maker with no published price (priceNote) records 0 and the
            // response carries priceNote; a nullable ledger cost is the upgrade.
            estimatedCost: result.cost ?? 0,
        }, request);
    } catch (error) {
        const g = guestErrorResponse(error);
        if (g) return g;
        return apiError(error, 'Performance transfer failed');
    }
}
