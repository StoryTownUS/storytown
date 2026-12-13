import { NextRequest } from 'next/server';
import { keyBagFromRequest } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { routeVideo, VideoRequest } from '@/lib/ai/video-router';
import { apiError } from '@/lib/apiResponse';
import { respondWithUsage } from '@/lib/respondWithUsage';
import '@/lib/studio-bridge/manifests/comfyui-server-wiring'; // side effect: the GPU recipes (GPU-APP-FIXES #4 — without it a GPU run throws "needs server hooks")

export async function POST(request: NextRequest) {
    const startTime = Date.now();
    try {
        const body = await request.json();
        // A blob: address lives only in the sender's browser — no engine can read it (live 2026-12-08, Runway). Loud, nothing spent.
        if (typeof body.drivingVideo === 'string' && body.drivingVideo.startsWith('blob:')) {
            return Response.json({ error: "Couldn't send the clip: it was a blob: address (it lives only in your browser). Nothing was spent." }, { status: 400 });
        }
        const keyBag = await resolveKeyBag(request, keyBagFromRequest(body)); // KEY-G1 guest pass

        const req: VideoRequest = {
            capability: body.capability,
            prompt: body.prompt,
            image: body.image,
            drivingVideo: body.drivingVideo,
            characterImage: body.characterImage,
            duration: body.duration,
            aspectRatio: body.aspectRatio,
            resolution: body.resolution,
            stageHint: body.stageHint,
            cameraLoRA: body.cameraLoRA,
            // ComfyUI generation settings
            quality: body.quality,
            fidelity: body.fidelity,
            steps: body.steps,
            seed: body.seed,
            loraStrength: body.loraStrength,
            // TOOLS-M2: the Modifier's grid-driven Engine row (Restyle) — a door id to try
            // first, same field video-router.ts already honours for every other tool.
            preferredProvider: body.preferredProvider,
            // TOOLS-M2 fix 1 (LANE GRANT from Axon): forward the exact model half of the
            // Engine pick — resolveVideoDoor(..., req.modelId, ...) already consumes this
            // and sets providerOptions.model; without it the door's own default model ran.
            modelId: body.modelId,
            // LTX-FIX (2026-12-10): the Change it clip's real length (frame-billed doors price it, as the card did).
            ...(Number(body.sourceSeconds) > 0 ? { sourceSeconds: Number(body.sourceSeconds) } : {}),
            // CHANGE-CARDS-ONE-FACE (2026-12-09): a Change it card's Draft (the maker's own draft, ModelSpec.draft) and
            // its extra picture (the router's ONE reference plan decides if the engine takes it, loud when it can't).
            ...(body.makerDraft === true ? { makerDraft: true } : {}),
            ...(Array.isArray(body.referenceImages) && body.referenceImages.length ? { referenceImages: body.referenceImages } : {}),
            // CHANGE-CARDS-SETTINGS: the picked engine's own card settings (ModelSpec.cardSettings) → the manifest.
            ...(body.cardSettings && typeof body.cardSettings === 'object' && !Array.isArray(body.cardSettings) ? { cardSettings: body.cardSettings } : {}),
        };

        const result = await routeVideo(req, keyBag);

        return respondWithUsage(result, {
            channel: 'video',
            task: body.task || 'general',
            provider: result.provider,
            model: result.provider,
            latencyMs: Date.now() - startTime,
            estimatedCost: result.cost ?? 0,
        }, request);
    } catch (error) {
        const g = guestErrorResponse(error);
        if (g) return g;
        return apiError(error, 'Video routing failed');
    }
}
