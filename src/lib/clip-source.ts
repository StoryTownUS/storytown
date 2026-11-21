/* ═══════════════════════════════════════════════════════════════
   #58 — Shared Clip-Source Resolver
   
   One function, one truth: resolveClipSource({ mediaKey, cdnUrl?, sessionUrl? })
   
   Resolution order (fastest-durable first):
     1. mediaKey → IDB blob URL (via media-url-cache)
     2. cdnUrl   → remote fallback (publicly routable)
     3. sessionUrl → last resort (blob: minted at generation time, dies on reload)
   
   Consumers:
     - MuybridgeFocusOverlay (canvas card → overlay player)
     - GalleryShotVideoCard (gallery shot video)
     - GalleryTransitionCard (gallery transition clip)
   ═══════════════════════════════════════════════════════════════ */

import { resolveMediaUrl } from './media-url-cache';

export interface ClipSourceInput {
    /** Durable IDB key (e.g. MediaKey.shotVideoVersion(...)) — highest priority */
    mediaKey?: string;
    /** Public CDN URL (cross-device, survives clear) — second priority */
    cdnUrl?: string;
    /** Session blob URL (URL.createObjectURL) — last resort, dies on reload */
    sessionUrl?: string;
}

/**
 * Resolve the best available playable URL for a clip.
 * Returns fast when IDB has it (positive cache hit is sync-fast).
 * Returns null if no source resolves.
 */
export async function resolveClipSource(input: ClipSourceInput): Promise<string | null> {
    // 1. Durable key → IDB blob URL (fastest local path)
    if (input.mediaKey) {
        const idbUrl = await resolveMediaUrl(input.mediaKey);
        if (idbUrl) return idbUrl;
    }

    // 2. CDN URL — publicly routable, no local storage needed
    if (input.cdnUrl) return input.cdnUrl;

    // 3. Session blob — ephemeral, only valid in the tab that created it
    if (input.sessionUrl) return input.sessionUrl;

    return null;
}
