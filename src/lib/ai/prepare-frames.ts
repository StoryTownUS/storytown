/* ═══════════════════════════════════════════════════════════════
   #36.3 — prepareFramesForBridge()

   Shared frame preparation for the Studio Bridge path.
   Extracted from video-router.ts L820-855 so both the production
   intercept and the bridge-test harness use one code path.

   Logic:
   1. firstFrame: imageUrl passthrough → else hostFrame() → else inline fallback
   2. lastFrame: hostFrame(endFrameImage) → else inline fallback

   "One code path, tested = shipped."
   ═══════════════════════════════════════════════════════════════ */

import { hostFrame } from './host-frame';

export interface PrepareFramesInput {
    capability: string;
    /** Raw first frame (data URI or base64) */
    image?: string;
    /** Already-public URL for first frame */
    imageUrl?: string;
    /** Raw last frame (data URI) for keyframed-start-end */
    endFrameImage?: string;
}

export interface PreparedFrames {
    firstFrame?: string;
    lastFrame?: string;
}

/**
 * Resolve firstFrame and lastFrame to publicly-accessible URLs
 * via hostFrame() (Supabase-backed), with inline fallback.
 *
 * Used by:
 * - video-router.ts Studio Bridge intercept (production)
 * - bridge-test route.ts (verification harness)
 */
export async function prepareFramesForBridge(
    opts: PrepareFramesInput,
): Promise<PreparedFrames> {
    let firstFrame: string | undefined;
    let lastFrame: string | undefined;

    // ── Resolve firstFrame ──
    const needsFirstFrame =
        opts.capability === 'image-to-video' ||
        opts.capability === 'keyframed-start-end' ||
        opts.capability === 'audio-to-video';   // optional first frame — only hosted if provided

    if (needsFirstFrame) {
        if (opts.imageUrl) {
            // Already a public URL — pass through
            firstFrame = opts.imageUrl;
            console.log(`[prepareFrames] firstFrame: public URL passthrough: ${opts.imageUrl.slice(0, 80)}`);
        } else if (opts.image) {
            // Host via Supabase → signed URL
            try {
                firstFrame = await hostFrame(opts.image);
                console.log(`[prepareFrames] firstFrame hosted: ${firstFrame.slice(0, 80)}`);
            } catch (hostErr) {
                // hostFrame failed — pass inline as last resort (Veo/fal can handle data URIs)
                console.warn(`[prepareFrames] hostFrame failed: ${(hostErr as Error).message}`);
                firstFrame = opts.image;
                console.warn(`[prepareFrames] WARNING: Falling back to inline base64 (${Math.round(opts.image.length / 1024)}KB).`);
            }
        }
    }

    // ── Resolve lastFrame (keyframed-start-end only) ──
    if (opts.capability === 'keyframed-start-end' && opts.endFrameImage) {
        try {
            lastFrame = await hostFrame(opts.endFrameImage);
            console.log(`[prepareFrames] lastFrame hosted: ${lastFrame.slice(0, 80)}`);
        } catch (hostErr) {
            // hostFrame failed — pass inline (Veo/fal can handle data URIs)
            console.warn(`[prepareFrames] hostFrame lastFrame failed: ${(hostErr as Error).message}`);
            lastFrame = opts.endFrameImage;
        }
    }

    return { firstFrame, lastFrame };
}

/**
 * VIDEO REFS: host each Story Bible reference picture the same way as a start frame (hostFrame →
 * signed URL; on a hosting failure the inline data URI goes, loudly logged — fal/Google take both).
 * Order is kept (picture, then wardrobe).
 */
export async function hostReferenceImages<T extends { url: string }>(refs: readonly T[]): Promise<T[]> {
    return Promise.all(refs.map(async (r, i) => {
        if (/^https?:\/\//i.test(r.url)) return r;
        try {
            return { ...r, url: await hostFrame(r.url) };
        } catch (err) {
            console.warn(`[prepareFrames] hostFrame failed for reference picture ${i + 1}: ${(err as Error).message} — sending it inline.`);
            return r;
        }
    }));
}
