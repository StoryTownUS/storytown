/* ─── Story Town — API Route: /api/generate-video ─── */
/* Unified video generation — all providers route through routeVideo() */

import { aiErrorKind } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import { routeVideo } from '@/lib/ai/video-router';
import { buildKeyBag } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { recordAICall, normalizeErrorCode } from '@/lib/llm/llmLogger';
import { redactString } from '@/lib/redact-keys';
import { rateLimit } from '@/lib/rate-limit';
import { estimateVideoCost } from '@/lib/llm/llmPricing';
import { respondWithUsage } from '@/lib/respondWithUsage';
import { JobStillRunningError } from '@/lib/studio-bridge';
import { trimReqForPollToken, encodePollToken } from '@/lib/studio-bridge/poll-token';
import type { GenerationRequest } from '@/lib/studio-bridge/types';
import { capabilityOfBody } from '@/lib/ai/video-capability';
import '@/lib/studio-bridge/manifests/comfyui-server-wiring'; // side effect: the GPU recipes (GPU-APP-FIXES #4 — without it a GPU run throws "needs server hooks")
import { makerChoicesOf } from '@/lib/maker-readback';
import { guardedFetch } from '@/lib/net-guard';

interface GenerateVideoRequest {
    imageBase64: string;       // raw base64 (no data: prefix)
    imageMimeType: string;     // e.g. 'image/png'
    imageUrl?: string;         // original public URL of the image (for providers that fetch server-side)
    prompt: string;            // cinematic prompt for the video
    aspectRatio?: '16:9' | '9:16' | '1:1' | '4:3';
    resolution?: '480p' | '720p' | '1080p' | '4k';
    /** LTX-1: exact pixels for your GPU (the shot card's W×H). */
    width?: number;
    height?: number;
    durationSeconds?: number;
    // Provider selection — the user picks from the Muybridge UI
    provider?: string;         // provider ID: 'google-veo' | 'comfyui-ltx' | 'kling' | etc.
    // User-supplied API keys (override env vars)
    providerKeys?: Record<string, string>;
    // ComfyUI-specific generation settings
    quality?: 'draft' | 'final';
    fidelity?: number;
    steps?: number;
    seed?: number;
    loraStrength?: number;
    /** Your GPU: the shot's Style LoRA (a file in the GPU's models/loras) + its strength. */
    styleLora?: string;
    styleLoraStrength?: number;
    /** Motion Track: JSON splines of {x,y} px on the recipe's canvas (src/lib/motion-track-points.ts) + the track strength. */
    motionTracks?: string;
    motionTrackStrength?: number;
    /** Your GPU: maker-setting choices for the recipe ({ key: string | number | boolean }). */
    makerSettings?: Record<string, unknown>;
    upscale?: number;
    fp8?: boolean;
    // Extend video (LTX-2.3)
    extendVideoUrl?: string;  // source video URL for ltx-video-extend
    // Keyframe support (M3.2a)
    endFrameImage?: string;   // last frame — base64 data URI or public URL (start+end keyframing)
    midFrameImage?: string;   // mid frame — ComfyUI multi-keyframe only
    /**
     * Keyframes (card KF-B/KF-3, 2026-10-22): 3+ pictures pinned to moments → a
     * "Keyframes" shot (job `keyframes` → capability 'keyframed-multi'). Each entry
     * is { image_url, frame_index }; frame_index is a frame in the model's own fps
     * (FLUX 3 / FLUX 3 Max: 24 → at most duration*24, unique). Values may be public
     * URLs or data URIs — downscaled here like the single keyframes before hand-off.
     */
    keyframes?: { image_url: string; frame_index: number }[];
    // Audio-to-video (Segments: "make a shot for this sound")
    audioBase64?: string;      // raw base64 (no data: prefix) of the sound clip
    /** Video to Video: the clip to change (raw base64) + how far to change it (Luma mode). */
    sourceVideoBase64?: string;
    sourceVideoMimeType?: string;
    v2vMode?: string;
    /** Video to Video: the source file's own pixels + exact length (probed) — a source-sized engine makes/bills these. */
    sourceWidth?: number;
    sourceHeight?: number;
    sourceSeconds?: number;
    audioMimeType?: string;    // e.g. 'audio/mpeg', 'audio/wav'
    audioDurationSec?: number; // length of the clip, in seconds — required for the max-length check
    // Shot settings (Muybridge Properties, 2026-10-18): camera move, frame rate, synced sound,
    // negative prompt and the exact model the user picked (e.g. LTX 2.5 Fast vs Pro).
    cameraMotion?: string;
    fps?: number;
    generateAudio?: boolean;
    negativePrompt?: string;
    /** The model id from the user's pick (capability map "manifestId|modelId" → modelId). */
    modelId?: string;
    /** Seedance 2.5: encode quality — 'standard' (lower quality) or 'high' (default, owner take 2026-10-20). */
    bitrateMode?: 'standard' | 'high';
    /** UPRES LADDER: the shot's Draft row (the maker's own draft mode). */
    makerDraft?: boolean;
    /** VIDEO REFS: Story Bible reference pictures (data URIs from MediaKeys), picture then wardrobe. */
    referenceImages?: Array<{ label: string; dataUrl: string; entityId: string; role: 'picture' | 'wardrobe' }>;
    /** owner GO 2026-11-14: the shot's mode (its job) when it is the reference / video mode, + its own reference pictures (data URIs). */
    shotMode?: string;
    shotRefImages?: string[];
    // Legacy fields — IGNORED since BRIDGE-S5 (keys come only from providerKeys)
    userApiKey?: string;
    ltxApiKey?: string;
    veoModel?: string;
}

// ─── Keyframe downscale (SERVER-ONLY) ───
// EVERY cloud provider that inlines a keyframe as base64 (Veo, Seedance, Kling, Runway,
// LTX-fal...) hits a request-body cap. Google's :predictLongRunning, for example, accepts
// ONLY inline base64 bytes or gs:// URIs (not arbitrary HTTPS), and two full-resolution
// 1080p frames encoded as base64 push the request JSON past its ~10MB cap; the body
// truncates mid-string and generation fails with "Unterminated string in JSON at position
// ~10482633". A keyframe is only a conditioning reference (the model rescales it
// internally), so we shrink each frame to FRAME_MAX_INPUT_PX long-edge + JPEG q90 here, in
// the SERVER route, before it is handed to the bridge — at the quality-per-byte sweet spot,
// for ALL providers, not just Veo. sharp is Node-only and lives ONLY in this server route —
// it must never enter a client import graph (the manifest stays browser-safe).
const FRAME_MAX_INPUT_PX = 1920;       // default long-edge cap for inlined keyframe inputs (matches 1080p)
const FRAME_MAX_INPUT_PX_4K = 2560;    // long-edge cap when the target output is 4K
const FRAME_INPUT_JPEG_QUALITY = 90;   // high quality — keyframes are conditioning references

/** SHIP R-6 (2026-11-13): a picture the server can't read is the CALLER's bad input — a plain
 *  400 with a plain sentence, never a 502 "upstream failed" (nothing was sent to the maker). */
class BadKeyframeError extends Error {}

async function downscaleFrameToDataUri(frame: string | undefined, maxPx: number): Promise<string | undefined> {
    if (!frame) return undefined;

    // 1. Obtain the raw image bytes — from a data: URI, an HTTP(S) URL, or bare base64.
    let rawBuf: Buffer;
    if (frame.startsWith('data:')) {
        const b64 = frame.split(',')[1] || '';
        rawBuf = Buffer.from(b64, 'base64');
    } else if (/^https?:\/\//i.test(frame)) {
        const res = await guardedFetch(frame); // SSRF: live site never fetches a private address (net-guard.ts)
        if (!res.ok) {
            // Loud failure — never silently drop a keyframe (house law). Never the URL in the text (it reaches the client).
            throw new Error(`[generate-video] Failed to fetch keyframe (HTTP ${res.status})`);
        }
        rawBuf = Buffer.from(await res.arrayBuffer());
    } else {
        rawBuf = Buffer.from(frame, 'base64');
    }

    // 2. Downscale + JPEG-encode so first+end(+mid) frames together stay under provider caps.
    try {
        const sharp = (await import('sharp')).default;
        const jpeg = await sharp(rawBuf)
            .rotate()  // honour EXIF orientation before resizing
            .resize(maxPx, maxPx, { fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality: FRAME_INPUT_JPEG_QUALITY })
            .toBuffer();
        console.log(`[generate-video] keyframe downscaled: ${Math.round(rawBuf.length / 1024)}KB raw → ${Math.round(jpeg.length / 1024)}KB JPEG (${maxPx}px long-edge, q${FRAME_INPUT_JPEG_QUALITY})`);
        return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
    } catch (err) {
        // Loud failure — do NOT fall back to the full-size frame; that is the ~10MB bug this fixes.
        console.error(`[generate-video] Failed to downscale/encode keyframe: ${(err as Error).message}`);
        throw new BadKeyframeError(`The start picture sent with this shot isn't a picture the app can read (${(err as Error).message}). Nothing was sent to the maker and nothing was spent — pick another picture (PNG, JPEG or WebP).`);
    }
}

export async function POST(request: NextRequest) {
    const startTime = Date.now();
    // Hoisted so the catch block (JobStillRunningError resume-token path) can read
    // modelId/prompt even though `body` itself is scoped inside the try below.
    let bodyForCatch: GenerateVideoRequest | undefined;

    try {
        // ── Rate limit (IP-keyed — unauthenticated route) ──
        const rl = await rateLimit(request, 'generate-video');
        if (rl.limited) {
            return NextResponse.json({ error: 'Slow down.' }, { status: 429 });
        }

        const body: GenerateVideoRequest = await request.json();
        bodyForCatch = body;

        // audio-to-video ("make a shot for this sound") may have an empty
        // prompt when driven purely by an audio clip + optional first frame —
        // LTX's audio-to-video endpoint accepts prompt:'' as long as image_uri
        // or audio_uri is present. Every other capability still requires prompt.
        if (!body.prompt && !body.audioBase64) {
            return NextResponse.json(
                { error: 'Missing required field: prompt' },
                { status: 400 },
            );
        }

        // Build key bag — merge env vars + user-supplied keys from Settings panel
        // BRIDGE-S5 (#7): the old single-key overrides are gone. `ltxApiKey` used to be
        // written into FAL_KEY (wrong door — the ltx-direct manifest reads ltxDirectKey →
        // LTX_DIRECT_API_KEY) and `userApiKey` into the Google key. No client sends either
        // to this route any more: every key arrives in the whole bag (providerKeys), so the
        // right field is filled by buildKeyBag and a guest pass still overrides it.
        const keyBag = await resolveKeyBag(request, buildKeyBag(body.providerKeys));

        // Build image data URI if image was provided
        let imageDataUri = body.imageBase64
            ? `data:${body.imageMimeType || 'image/png'};base64,${body.imageBase64}`
            : undefined;
        let endFrameImage = body.endFrameImage;
        let midFrameImage = body.midFrameImage;
        let imageUrl = body.imageUrl;

        // ── Keyframe downscale (SERVER-ONLY, before handing to the bridge) ──
        // EVERY cloud provider inlines keyframes as base64 and enforces a request-body cap
        // (Veo ~10MB; others vary). Full-res 1080p/4K frames blow past it → truncated JSON or
        // rejected body. Shrink whatever base64 data URIs are present here so the manifests can
        // stay 100% browser-safe (no sharp). Cap is resolution-aware: 2560px long-edge for 4K
        // output, 1920px otherwise (1920 is plenty conditioning detail for ≤1080p).
        // NOTE: we only downscale base64 data URIs that actually exist. A request carrying ONLY
        // a public imageUrl and NO base64 (e.g. the LTX-direct fetch-by-URL path) is left
        // untouched — those providers fetch the URL server-side and have no inline cap.
        const maxPx = body.resolution === '4k' ? FRAME_MAX_INPUT_PX_4K : FRAME_MAX_INPUT_PX;
        const beforeKB = (s?: string) => (s ? Math.round((s.length * 3) / 4 / 1024) : 0);
        const inKB = beforeKB(imageDataUri) + beforeKB(endFrameImage) + beforeKB(midFrameImage);
        [imageDataUri, endFrameImage, midFrameImage] = await Promise.all([
            downscaleFrameToDataUri(imageDataUri, maxPx),
            downscaleFrameToDataUri(endFrameImage, maxPx),
            downscaleFrameToDataUri(midFrameImage, maxPx),
        ]);
        if (imageDataUri) {
            // A first-frame data URI exists → drop the original full-res public URL:
            // prepareFramesForBridge prefers imageUrl over image, which would bypass our
            // downscale and re-inline the full-res frame. Force the (downscaled) data URI to
            // be the firstFrame source instead. If there is no base64 first frame (URL-only
            // request), leave imageUrl untouched so fetch-by-URL providers still work.
            imageUrl = undefined;
        }
        if (inKB > 0) {
            const outKB = beforeKB(imageDataUri) + beforeKB(endFrameImage) + beforeKB(midFrameImage);
            console.log(`[generate-video] keyframes total base64: ~${inKB}KB → ~${outKB}KB (${maxPx}px long-edge cap)`);
        }

        // ── Keyframes array (card KF-B/KF-3, 2026-10-22) ──
        // A shot with 3+ pictures pinned to moments arrives as body.keyframes
        // [{ image_url, frame_index }]. Downscale any inline data URIs the same
        // way single keyframes are, so the provider's request-body cap is respected.
        let keyframes: { image_url: string; frame_index: number }[] | undefined;
        if (Array.isArray(body.keyframes) && body.keyframes.length > 0) {
            const cleaned = await Promise.all(
                body.keyframes
                    .filter(k => k && typeof k.image_url === 'string' && k.image_url)
                    .map(async k => ({
                        image_url: (await downscaleFrameToDataUri(k.image_url, maxPx)) || k.image_url,
                        frame_index: Math.max(0, Math.floor(Number(k.frame_index) || 0)),
                    })),
            );
            keyframes = cleaned.length > 0 ? cleaned : undefined;
        }

        // ── VIDEO REFS: reference pictures shrink like keyframes (same body caps) ──
        let referenceImages: Array<{ label: string; url: string; entityId: string; role: 'picture' | 'wardrobe' }> | undefined;
        if (Array.isArray(body.referenceImages) && body.referenceImages.length > 0) {
            referenceImages = await Promise.all(body.referenceImages.map(async (r, i) => {
                if (!r || typeof r.dataUrl !== 'string' || !r.dataUrl || typeof r.entityId !== 'string' || !r.entityId) {
                    throw new Error(`[generate-video] Reference picture ${i + 1} is missing its picture or its Story Bible id.`);
                }
                return {
                    label: String(r.label || 'reference'),
                    url: (await downscaleFrameToDataUri(r.dataUrl, maxPx))!,
                    entityId: r.entityId,
                    role: r.role === 'wardrobe' ? 'wardrobe' as const : 'picture' as const,
                };
            }));
        }

        // Determine capability
        // M3.2a: endFrameImage triggers keyframed capabilities
        // Audio-to-video (Segments) takes priority — it's a distinct capability
        // even when a first-frame image is also supplied (that becomes the
        // optional image_uri, not an image-to-video request).
        const capability = capabilityOfBody(body, { keyframes: keyframes?.length ?? 0, mid: !!midFrameImage, end: !!endFrameImage, image: !!imageDataUri });

        // owner GO 2026-11-14: a shot's OWN reference pictures (reference / video mode) shrink like keyframes.
        const refImageUrls = Array.isArray(body.shotRefImages) && body.shotRefImages.length
            ? await Promise.all(body.shotRefImages.map(async (u, i) => {
                if (typeof u !== 'string' || !u) throw new Error(`[generate-video] Reference picture ${i + 1} is empty.`);
                return (await downscaleFrameToDataUri(u, maxPx)) || u;
            }))
            : undefined;

        // Build the audio data URI (no downscale needed — audio isn't an image;
        // both LTX-direct and fal-ltx accept base64 data URIs for audio_uri/audio_url).
        const audioDataUri = body.audioBase64
            ? `data:${body.audioMimeType || 'audio/mpeg'};base64,${body.audioBase64}`
            : undefined;
        if (capability === 'audio-to-video' && typeof body.audioDurationSec !== 'number') {
            return NextResponse.json(
                { error: 'audio-to-video requires audioDurationSec so the max-length check can run before billing.' },
                { status: 400 },
            );
        }

        // Route through unified video router — handles all providers identically
        const result = await routeVideo({
            capability,
            prompt: body.prompt || '',
            image: imageDataUri,
            imageUrl: imageUrl,  // original public URL for fetch-by-URL providers (LTX-direct); cleared when a base64 first frame exists
            extendVideoUrl: body.extendVideoUrl,
            duration: body.durationSeconds || 5,
            aspectRatio: body.aspectRatio || '16:9',
            resolution: body.resolution || '720p',
            ...(Number(body.width) > 0 && Number(body.height) > 0 ? { width: Math.round(Number(body.width)), height: Math.round(Number(body.height)) } : {}),
            // Provider preference — user's UI selection
            preferredProvider: body.provider,
            // ComfyUI settings (router ignores these for cloud providers)
            quality: body.quality,
            fidelity: body.fidelity,
            steps: body.steps,
            seed: body.seed,
            loraStrength: body.loraStrength,
            upscale: body.upscale,
            fp8: body.fp8,
            // M3.2a: keyframe images
            endFrameImage: endFrameImage,
            midFrameImage: midFrameImage,
            // KF-3: 3+ pictures pinned to moments → the "Keyframes" shot.
            keyframes: keyframes,
            // Audio-to-video (Segments)
            audio: audioDataUri,
            audioBase64: body.audioBase64,
            audioMimeType: body.audioMimeType,
            audioDurationSec: body.audioDurationSec,
            drivingVideo: body.sourceVideoBase64 ? `data:${body.sourceVideoMimeType || 'video/mp4'};base64,${body.sourceVideoBase64}` : undefined,
            v2vMode: typeof body.v2vMode === 'string' ? body.v2vMode : undefined,
            ...(body.sourceVideoBase64 && Number(body.sourceWidth) > 0 && Number(body.sourceHeight) > 0
                ? { sourceWidth: Number(body.sourceWidth), sourceHeight: Number(body.sourceHeight), ...(Number(body.sourceSeconds) > 0 ? { sourceSeconds: Number(body.sourceSeconds) } : {}) }
                // previs-5-true-price: a shot's riding Movement sends its seconds alone (no probed pixels) — Usage bills them.
                : body.sourceVideoBase64 && Number(body.sourceSeconds) > 0 ? { sourceSeconds: Number(body.sourceSeconds) } : {}),
            // Shot settings → the bridge (each manifest uses what its model supports)
            cameraMotion: typeof body.cameraMotion === 'string' && body.cameraMotion ? body.cameraMotion : undefined,
            fps: typeof body.fps === 'number' ? body.fps : undefined,
            generateAudio: typeof body.generateAudio === 'boolean' ? body.generateAudio : undefined,
            negativePrompt: typeof body.negativePrompt === 'string' && body.negativePrompt.trim() ? body.negativePrompt.trim() : undefined,
            styleLora: typeof body.styleLora === 'string' && /^[\w./ -]+\.safetensors$/.test(body.styleLora) && !body.styleLora.includes('..') ? body.styleLora : undefined,
            styleLoraStrength: typeof body.styleLoraStrength === 'number' && Number.isFinite(body.styleLoraStrength) ? Math.min(2, Math.max(0, body.styleLoraStrength)) : undefined,
            // Motion Track's drawn paths (shotProviderOptions forwards them; only the Motion Track recipe declares motion_tracks).
            ...(typeof body.motionTracks === 'string' && body.motionTracks.startsWith('[')
                ? { motionTracks: body.motionTracks, ...(typeof body.motionTrackStrength === 'number' && Number.isFinite(body.motionTrackStrength) ? { motionTrackStrength: body.motionTrackStrength } : {}) }
                : {}),
            makerSettings: makerChoicesOf(body.makerSettings),
            modelId: typeof body.modelId === 'string' && body.modelId ? body.modelId : undefined,
            bitrateMode: body.bitrateMode === 'standard' || body.bitrateMode === 'high' ? body.bitrateMode : undefined,
            ...(body.makerDraft === true ? { makerDraft: true } : {}),
            referenceImages,
            refImageUrls,
        }, keyBag);

        // Log success
        recordAICall({
            channel: 'video',
            task: 'video-generation',
            source: 'generate-video-route',
            provider: result.provider,
            model: result.model ?? result.provider,
            latencyMs: Date.now() - startTime,
            estimatedCost: result.cost ?? estimateVideoCost(result.provider),
            success: true,
            metadata: {
                videoDuration: result.durationSec,
                videoResolution: result.resolution,
            },
        });

        return respondWithUsage(
            {
                videoUrl: result.videoUrl,
                provider: result.provider,
                ...(result.model ? { modelId: result.model } : {}),
                durationSec: result.durationSec,
                resolution: result.resolution,
                ...(result.madeWith ? { madeWith: result.madeWith } : {}),
                ...(result.makerDraft ? { makerDraft: result.makerDraft } : {}),
            },
            {
                channel: 'video',
                task: 'video-generation',
                provider: result.provider,
                model: result.model ?? result.provider,
                latencyMs: Date.now() - startTime,
                estimatedCost: result.cost ?? estimateVideoCost(result.provider),
            },
            request,
        );
    } catch (error) {
        if (error instanceof BadKeyframeError) return NextResponse.json({ error: error.message, errorType: 'bad_keyframe' }, { status: 400 });
        // Lost-clip fix follow-up (t_2185e90a, Hole #1): the shot video path
        // (/api/generate-video -> routeVideo() -> studioBridgeRoute()/legacy loop)
        // can throw JobStillRunningError too — same meaning as the direct
        // /api/studio-bridge path: our poll loop gave up, the provider job is
        // STILL RUNNING and already billed. Must be handled BEFORE guestErrorResponse
        // and the generic handler below, or the clip is silently lost (generic 502,
        // no pollToken, nothing to resume). Resume door: ONE door, not two — the
        // pollToken this builds is fed back into POST /api/studio-bridge mode:'poll'
        // (same shared encodePollToken/decodePollToken as that route uses for its own
        // submit/poll cycle), never a second generate-video-specific poll mode. See
        // src/lib/studio-bridge/MAP.md "Resume door" for the one-door rule.
        if (error instanceof JobStillRunningError) {
            const pending = error.toPendingJob();
            // requestForResume is set by video-router.ts's Studio Bridge intercept
            // (the common case — every BRIDGE_CAPABILITIES path). The legacy fallback
            // loop/picked-engine path (rare — only non-bridge capabilities) has no
            // translation layer, so the top-level GenerationRequest IS what was sent;
            // reconstruct the minimum a responseTransformer needs from `body`.
            const fallbackReq: GenerationRequest = {
                type: 'video',
                capability: 'text-to-video',
                prompt: bodyForCatch?.prompt ?? '',
            } as GenerationRequest;
            const resumeReq = error.requestForResume ?? fallbackReq;
            const pollToken = encodePollToken({
                manifestId: pending.manifestId,
                pollUrl: pending.pollUrl,
                sent: pending.sent,
                req: trimReqForPollToken(resumeReq),
                submittedAt: Date.now(),
                generationId: pending.generationId,
            });
            return NextResponse.json({
                pending: true,
                jobId: pending.jobId,
                pollToken,
                manifestId: pending.manifestId,
                modelId: bodyForCatch?.modelId,
                message: pending.message,
            });
        }

        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        // GPU TEST H3: a shot on your GPU that failed still used GPU time — its Usage row (failed, its time; the money
        // stays on the rental's own row), the SAME respondWithUsage door as a made take. Other makers: unchanged.
        const gpuFailed = (body: Record<string, unknown>, status: number) => /^comfyui/.test(String(bodyForCatch?.provider ?? ''))
            ? respondWithUsage(body, { channel: 'video', task: 'video-generation', provider: 'comfyui',
                model: `your GPU time · ${bodyForCatch?.modelId ?? 'GPU recipe'}`, latencyMs: Date.now() - startTime, estimatedCost: 0, success: false }, request, status)
            : NextResponse.json(body, { status });
        // ── Studio Bridge structured errors (Sprint 4.6) ──
        // Import lazily to avoid circular deps and keep backward-compatible
        try {
            const { MissingKeyError, AllProvidersFailedError } = await import('@/lib/studio-bridge/routing');

            if (error instanceof MissingKeyError) {
                console.log(JSON.stringify({
                    tag: 'STUDIO-BRIDGE-MONITOR',
                    path: 'api-error',
                    capability: 'video',
                    errorType: 'missing_key',
                }));

                recordAICall({
                    channel: 'video',
                    task: 'video-generation',
                    source: 'generate-video-route',
                    provider: 'unknown',
                    latencyMs: Date.now() - startTime,
                    estimatedCost: 0,
                    success: false,
                    error: error.message.slice(0, 200),
                    errorCode: 'auth_error',
                });

                return NextResponse.json(
                    {
                        error: error.message,
                        errorType: 'missing_key',
                        requiredEnvVars: error.requiredEnvVars,
                    },
                    { status: 422 },
                );
            }

            if (error instanceof AllProvidersFailedError) {
                const summary = error.errors.join('\n');
                console.error(`[generate-video] All Studio Bridge providers failed:\n${summary}`);
                console.log(JSON.stringify({
                    tag: 'STUDIO-BRIDGE-MONITOR',
                    path: 'api-error',
                    capability: 'video',
                    errorType: 'all_providers_failed',
                    providerCount: error.errors.length,
                }));

                recordAICall({
                    channel: 'video',
                    task: 'video-generation',
                    source: 'generate-video-route',
                    provider: 'unknown',
                    latencyMs: Date.now() - startTime,
                    estimatedCost: 0,
                    success: false,
                    error: summary.slice(0, 200),
                    errorCode: 'provider_error',
                });

                return gpuFailed(
                    {
                        error: error.message,
                        errorType: 'all_providers_failed',
                        providerErrors: error.errors,
                        ...aiErrorKind(error),
                    },
                    500,
                );
            }
        } catch {
            // Studio Bridge import failed — fall through to generic handler
        }

        // ── Generic error handler ──
        const requestId = crypto.randomUUID();
        const message = error instanceof Error ? error.message : String(error);
        const cause = (error as any)?.cause;
        const causeDetail = cause instanceof Error ? cause.message : cause ? String(cause) : undefined;
        const upstreamBody = (error as any)?.response?.body || (error as any)?.responseText;
        const fullMsg = causeDetail ? `${message} [cause: ${causeDetail}]` : message;

        console.error(`[generate-video] FAILED (requestId=${requestId}):`, fullMsg);
        if (upstreamBody) console.error(`[generate-video] Upstream body:`, redactString(String(upstreamBody).slice(0, 500)));
        if (error instanceof Error && error.stack) {
            console.error('[generate-video] Stack:', error.stack.split('\n').slice(0, 5).join('\n'));
        }

        // Log failure
        recordAICall({
            channel: 'video',
            task: 'video-generation',
            source: 'generate-video-route',
            provider: 'unknown',
            latencyMs: Date.now() - startTime,
            estimatedCost: 0,
            success: false,
            error: fullMsg.slice(0, 200),
            errorCode: normalizeErrorCode(undefined, fullMsg),
        });

        return gpuFailed(
            { error: fullMsg, requestId, ...aiErrorKind(error) },
            500,  // never 502: Cloudflare swaps a 502 body for its own HTML page
        );
    }
}
