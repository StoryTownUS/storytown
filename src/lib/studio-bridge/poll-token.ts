/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — pollToken helpers (t_2185e90a)

   ONE shared implementation of the opaque, key-free pollToken used by every
   server route that can hand a client a resumable async-job handle:
     - app/api/studio-bridge/route.ts   (mode:'submit' / mode:'poll', and the
       default path's JobStillRunningError catch)
     - app/api/generate-video/route.ts  (JobStillRunningError catch — the shot
       video path goes through routeVideo() -> studioBridgeRoute() first, but
       resumes through the SAME door: /api/studio-bridge mode:'poll'. See
       MAP.md "Resume door" for why there is exactly one, not two.)

   Never copy this logic into a second file — both routes import it from here.
   ═══════════════════════════════════════════════════════════════ */

import type { GenerationRequest } from './types';

/**
 * Fields a responseTransformer actually reads back out of `req` across every
 * asyncLifecycle manifest (capability/aspect/resolution/duration/fps/camera —
 * see google-veo.ts, runway.ts, fal-ltx.ts, fal-iclight.ts, comfyui.ts). Heavy
 * payload fields (image/mask/firstFrame/etc, allReferenceImages) are NEVER
 * carried in the pollToken — they can be megabytes of base64 and poll doesn't
 * need them (the provider already has the source image from submit).
 */
export function trimReqForPollToken(req: GenerationRequest): GenerationRequest {
    const trimmed = { ...req } as Record<string, unknown>;
    delete trimmed.image;
    delete trimmed.imageUrl;
    delete trimmed.mask;
    delete trimmed.maskUrl;
    delete trimmed.locationImage;
    delete trimmed.allReferenceImages;
    delete trimmed.characterDescription;
    delete trimmed.firstFrame;
    delete trimmed.lastFrame;
    delete trimmed.referenceImages; // VIDEO REFS: pictures (often inline data) never ride in a token
    delete trimmed.sourceVideo;
    delete trimmed.apiKey; // LLMGenerationRequest carries this — never persist it in a token
    return trimmed as unknown as GenerationRequest;
}

/** Opaque, key-free pollToken: base64 JSON of { manifestId, pollUrl, sent, req }. */
export function encodePollToken(payload: {
    manifestId: string;
    pollUrl: string;
    sent: unknown;
    req: GenerationRequest;
    /** when the job was submitted — Usage latency = submit → done, not the last poll */
    submittedAt?: number;
    /** The maker's own generation id, captured at submit time (authorship-ledger-v1 §3). */
    generationId?: string;
}): string {
    return Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
}

export function decodePollToken(token: string): {
    manifestId: string;
    pollUrl: string;
    sent: unknown;
    req: GenerationRequest;
    submittedAt?: number;
    generationId?: string;
} {
    const json = Buffer.from(token, 'base64url').toString('utf-8');
    const parsed = JSON.parse(json);
    if (!parsed?.manifestId || !parsed?.pollUrl || !parsed?.req) {
        throw new Error('Malformed pollToken — missing manifestId/pollUrl/req.');
    }
    return parsed;
}
