'use client';

/* ═══════════════════════════════════════════════════════════════
   Bin Auto-Indexer — the safety net for the house law:
   "ANY media created in this app must appear in the Bin."
   ───────────────────────────────────────────────────────────────
   The Bin is the app's Finder/Explorer. Every durable media write
   should land there. The normal path is putMediaToBin (write blob +
   mint BinAsset). But any code that calls putMedia() directly — or a
   handler whose BinAsset mint silently failed — would orphan a clip:
   playable from a blob URL, invisible in the Bin (the exact bug with
   local LTX renders).

   This module subscribes to EVERY media write and, as a DEFERRED
   backstop, guarantees a BinAsset exists for it. It runs AFTER the
   normal path so putMediaToBin's richer label wins (addBinAsset is
   idempotent by mediaKey); we only mint a fallback for keys that are
   still unindexed once the write settles. Nothing is ever a duplicate.
   ═══════════════════════════════════════════════════════════════ */

import { onMediaWritten } from './media-store';
import { mediaRole } from './bin-grouping';
import type { BinAssetType } from './schema';

let _installed = false;

/** Keys we never file in the Bin: device-local display caches. */
function isTransient(key: string): boolean {
    // cas: = the single stored copy of a file (names point at it) — never a Bin item itself.
    return key.startsWith('thumb:') || key.startsWith('export-') || key.startsWith('cas:');
}

/** Best-effort human label from a media key when the caller gave none. */
function fallbackLabel(key: string): string {
    const role = mediaRole(key);
    const noun = role === 'video' ? 'Video' : role === 'audio' ? 'Audio' : 'Image';
    return `${noun} (recovered)`;
}

/** Map a media role to a BinAsset type for orphans of unknown origin. */
function fallbackType(key: string): BinAssetType {
    const role = mediaRole(key);
    if (role === 'video') return 'transition'; // videos live under the video-ish types
    if (role === 'audio') return 'audio';
    return 'gen';
}

/**
 * Install the auto-indexer. Idempotent — safe to call from multiple
 * client entry points; only the first call wires the subscriber.
 */
export function installBinAutoIndexer(): void {
    if (_installed || typeof window === 'undefined') return;
    _installed = true;

    onMediaWritten((key) => {
        if (isTransient(key)) return;
        // Defer: let the normal putMediaToBin path (which mints a richer BinAsset
        // right after putMedia) win. We only backstop keys still unindexed after.
        setTimeout(() => {
            void backstopIndex(key);
        }, 400);
    });
}

async function backstopIndex(mediaKey: string): Promise<void> {
    try {
        const { useProjectStore } = await import('@/stores/project-store');
        const store = useProjectStore.getState();
        const project = store.project;
        if (!project?.id) return; // no project to file under
        // Only adopt media that belongs to THIS project. Keys like Look-space reference pictures
        // (u:<user>:st_look_ref_…) or timeline vault entries are not project media and must never
        // show up as "Image (recovered)" in someone's Bin.
        if (!mediaKey.includes(project.id)) return;

        // Already indexed by the proper path (or a prior backstop)? Done.
        const exists = (project.binAssets ?? []).some((a) => a.mediaKey === mediaKey);
        if (exists) return;

        // Confirm the blob actually persisted before minting an index entry — and that it is
        // real media. Never mint an empty placeholder (the "Image (recovered)" ghost).
        const { getMedia, getContentHash } = await import('./media-store');
        const blob = await getMedia(mediaKey);
        if (!blob || blob.size === 0) return;
        if (!/^(image|video|audio)\//.test(blob.type || '')) return;

        // Same file already in the Bin under another name? Then it is NOT an orphan.
        const hash = await getContentHash(mediaKey);
        if (hash && (store.project?.binAssets ?? []).some((a) => a.contentHash === hash)) return;

        // Mint a fallback BinAsset. putMediaToBin builds the same shape; we reuse
        // its idempotent addBinAsset so a late proper mint still can't duplicate.
        const genId = `ba-${(crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 12)}`;
        store.addBinAsset({
            id: genId,
            mediaKey,
            type: fallbackType(mediaKey),
            label: fallbackLabel(mediaKey),
            usedOnTimeline: false,
            createdAt: Date.now(),
            tags: ['auto-indexed'],
            ...(hash ? { contentHash: hash } : {}),
        });
        console.log(`[bin-auto-indexer] Backstopped orphaned media into the Bin: ${mediaKey}`);
    } catch (err) {
        // Loud but non-fatal: the blob is safe in the vault; log so it's visible.
        console.warn('[bin-auto-indexer] backstop failed (non-fatal):', err);
    }
}
