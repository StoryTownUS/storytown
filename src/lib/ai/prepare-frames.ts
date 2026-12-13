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

/**
 * CHANGE-CARDS-SETTINGS (2026-12-09): a Change it card's engine settings (`providerOptions.cardSettings`) may carry Bin
 * media read in the browser as data: URIs (a Relight lighting picture, Seedance's extra clips / sounds). Each one is
 * hosted on a short-lived signed URL (hostMedia — any media type) so the maker can fetch it. A hosting failure is LOUD
 * (nothing is sent) — never a silent drop.
 */
export async function hostCardSettingMedia(values: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { hostMedia } = await import('./host-frame');
    const one = async (v: unknown, key: string): Promise<unknown> => {
        if (typeof v !== 'string' || !v.startsWith('data:')) return v;
        try { return await hostMedia(v); }
        catch (err) { throw new Error(`Couldn't send the card's "${key}" media to the engine: ${(err as Error).message}. Nothing was spent.`); }
    };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(values)) out[k] = Array.isArray(v) ? await Promise.all(v.map((x) => one(x, k))) : await one(v, k);
    return out;
}
