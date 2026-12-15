/* ═══════════════════════════════════════════════════════════════
   Story Town — Media URL Cache (Runtime Only)
   
   In-memory map: mediaRef → blob: URL
   
   Rules:
     - NEVER persisted (dies on refresh, rebuilt from media-store)
     - UI components read from here, not from ShotRow
     - Automatic Object URL revocation on evict/clear
     - Failed refs are negatively cached to prevent retry storms.
       Bonded clearing: setCachedMediaUrl and putMedia both evict
       from the negative cache so new successful writes are visible.
   ═══════════════════════════════════════════════════════════════ */

import { getMedia, onMediaWritten, putMedia } from './media-store';
import { thumbKeyOf } from './bin-set3d';

const _cache = new Map<string, string>();
/** Parallel cache: mediaRef → MIME type (e.g. 'video/mp4', 'image/jpeg') */
const _mimeCache = new Map<string, string>();
/** Parallel cache: mediaRef → blob bytes pinned by its object URL (diagnostics) */
const _sizeCache = new Map<string, number>();

/* ─── Negative Cache ──────────────────────────────────────────
   Tracks refs that failed IDB + cloud resolution.
   Prevents repeated expensive lookups on every render cycle.
   Bounded at FAILED_REFS_MAX via FIFO eviction (Set iteration order).
   ────────────────────────────────────────────────────────────── */
const _failedRefs = new Set<string>();
const FAILED_REFS_MAX = 5000;

// Register bonded clearing: when putMedia writes a new blob,
// clear any negative-cache entry so resolveMediaUrl sees it,
// and evict the (now stale) cached thumbnail URL for that key.
onMediaWritten((key) => {
    _failedRefs.delete(key);
    const tKey = thumbKeyOf(key);
    const staleThumb = _cache.get(tKey);
    if (staleThumb) {
        URL.revokeObjectURL(staleThumb);
        _cache.delete(tKey);
        _sizeCache.delete(tKey);
    }
});


/**
 * Resolve a media ref to a blob: URL.
 * Checks negative cache → positive cache → media-store (IndexedDB/cloud).
 * Returns null if the ref doesn't exist or previously failed.
 */
export async function resolveMediaUrl(ref: string): Promise<string | null> {
    if (!ref) return null;
    // a linked drive file plays from its own session URL (local-footage) — never negative-cached: the director may give
    // Chrome its OK a moment later.
    if (ref.startsWith('local:')) return (await import('./local-footage')).urlForLocal(ref.slice('local:'.length)).catch(() => null);

    // Negative cache hit — known-bad ref, instant bail
    if (_failedRefs.has(ref)) return null;

    // Positive cache hit
    const cached = _cache.get(ref);
    if (cached) return cached;

    // Cache miss → fetch from IndexedDB (+ cloud fallback)
    const blob = await getMedia(ref);
    if (blob) {
        const url = URL.createObjectURL(blob);
        _cache.set(ref, url);
        _sizeCache.set(ref, blob.size);
        if (blob.type) _mimeCache.set(ref, blob.type);
        return url;
    } else {
        // Remember the failure — bounded FIFO eviction
        if (_failedRefs.size >= FAILED_REFS_MAX) {
            const first = _failedRefs.values().next().value;
            if (first) _failedRefs.delete(first);
        }
        _failedRefs.add(ref);
    }
    return null;
}

/**
 * Resolve multiple refs in parallel.
 * Returns a Map of ref → blob: URL (only successful resolutions).
 * Respects negative cache — known-bad refs are skipped without IDB lookup.
 */
const _urlInFlight = new Map<string, Promise<{ ref: string; url: string | null; mime: string | null; size: number }>>();
export async function resolveMediaUrls(refs: string[]): Promise<Map<string, string>> {
    const results = new Map<string, string>();
    // a linked drive file (`local:`) → its own session URL (resolveMediaUrl), never the vault read / negative cache
    for (const r of new Set(refs.filter(x => x.startsWith('local:')))) { const u = await resolveMediaUrl(r); if (u) results.set(r, u); }
    const unresolved = refs.filter(r => {
        if (r.startsWith('local:')) return false;
        // Skip negatively cached refs
        if (_failedRefs.has(r)) return false;
        // Use positive cache if available
        const cached = _cache.get(r);
        if (cached) { results.set(r, cached); return false; }
        return true;
    });

    if (unresolved.length > 0) {
        // Canvas SPEED (2026-11-13): a board of cards asks for the SAME few keys at once — one IDB read and ONE
        // object URL per ref (duplicates used to each mint a URL, the losers never revoked).
        const resolved = await Promise.all(
            [...new Set(unresolved)].map((ref) => {
                let p = _urlInFlight.get(ref);
                if (!p) {
                    p = getMedia(ref).then((blob) => ({ ref, url: blob ? URL.createObjectURL(blob) : null, mime: blob?.type || null, size: blob?.size ?? 0 }))
                        .finally(() => _urlInFlight.delete(ref));
                    _urlInFlight.set(ref, p);
                }
                return p;
            })
        );
        for (const { ref, url, mime, size } of resolved) {
            const known = _cache.get(ref);   // another caller of the same in-flight read already stored it
            if (known) { results.set(ref, known); continue; }
            if (url) {
                _cache.set(ref, url);
                _sizeCache.set(ref, size);
                if (mime) _mimeCache.set(ref, mime);
                results.set(ref, url);
            } else {
                // Negative cache — bounded FIFO
                if (_failedRefs.size >= FAILED_REFS_MAX) {
                    const first = _failedRefs.values().next().value;
                    if (first) _failedRefs.delete(first);
                }
                _failedRefs.add(ref);
            }
        }
    }

    return results;
}

/* ─── Thumbnails ──────────────────────────────────────────────
   Cards and canvas nodes display media at ~100–300px, but were
   decoding full-resolution originals (a 2K image ≈ 16 MB of RAM
   decoded). resolveThumbUrl returns a ≤320px JPEG instead:

     - persisted in IDB under `thumb:{ref}` (local-only, never cloud)
     - generated once from the full-res blob; the full decode is
       transient — only the small thumb stays in memory
     - videos/audio/tiny images fall back to resolveMediaUrl (full)

   Use for DISPLAY ONLY. Anything sent to a generation API or shown
   in a lightbox must keep using resolveMediaUrl.
   ────────────────────────────────────────────────────────────── */
const THUMB_MAX_PX = 320;
const THUMB_QUALITY = 0.8;

async function makeThumb(blob: Blob): Promise<Blob | null> {
    try {
        const bmp = await createImageBitmap(blob);
        const scale = Math.min(1, THUMB_MAX_PX / Math.max(bmp.width, bmp.height));
        if (scale >= 1) { bmp.close(); return null; } // already small — original is fine
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bmp.width * scale));
        canvas.height = Math.max(1, Math.round(bmp.height * scale));
        canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
        bmp.close();
        return await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', THUMB_QUALITY));
    } catch {
        return null;
    }
}

/** A 3D set's 360° picture → its straight Main-picture slice (bin-set3d-thumb). Can't draw (no WebGL) → said in the
 *  console and null: the card shows the whole picture this time, NOTHING is saved, so the next open tries again. */
async function makeSetSliceThumb(blob: Blob): Promise<Blob | null> {
    try {
        return await (await import('./bin-set3d-thumb')).panoSliceThumb(blob);
    } catch (e) {
        console.warn('[bin] 3D set card picture: straight slice failed, showing the whole 360 —', e instanceof Error ? e.message : e);
        return null;
    }
}

/** Extract a small poster frame from a video blob. The video element and
 *  its object URL are transient — only the ≤320px JPEG survives. */
/* open-speed (2026-11-13): at most 2 video decodes for thumbs at a time — a timeline/board opening asks for many
   at once and each one is a <video> load + seek on the main thread. ponytail: fixed 2, raise if grabs queue visibly. */
let _videoThumbSlots = 2;
const _videoThumbWaiters: (() => void)[] = [];
async function makeVideoPosterThumb(blob: Blob, atSec = 0.1): Promise<Blob | null> {
    if (_videoThumbSlots === 0) await new Promise<void>(r => _videoThumbWaiters.push(r)); else _videoThumbSlots--;
    try { return await grabVideoThumb(blob, atSec); }
    finally { const next = _videoThumbWaiters.shift(); if (next) next(); else _videoThumbSlots++; }
}
async function grabVideoThumb(blob: Blob, atSec: number): Promise<Blob | null> {
    const url = URL.createObjectURL(blob);
    try {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.src = url;
        await new Promise<void>((res, rej) => {
            video.onloadeddata = () => res();
            video.onerror = () => rej(new Error('video load failed'));
        });
        // Seek a hair in so we don't grab a black leader frame (or to the asked time, held inside the file)
        if (Number.isFinite(video.duration) && video.duration > 0.2) {
            const t = Math.max(0.1, Math.min(atSec, video.duration - 0.1));
            await new Promise<void>(res => { video.onseeked = () => res(); video.currentTime = t; });
        }
        if (!video.videoWidth || !video.videoHeight) return null;
        const scale = Math.min(1, THUMB_MAX_PX / Math.max(video.videoWidth, video.videoHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
        return await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', THUMB_QUALITY));
    } catch {
        return null;
    } finally {
        URL.revokeObjectURL(url);
    }
}

/**
 * Resolve a media ref to a small thumbnail blob: URL for display.
 * Images are downscaled; videos get a poster frame extracted (once,
 * then cached). Falls back to the full-resolution URL for tiny images
 * or when thumbnail generation fails.
 */
/* Canvas SPEED (2026-11-13): many cards ask for the SAME thumb at once (a board of shots opening, takes
   sharing a clip) — one in-flight job per ref, not one video decode per asker. */
const _thumbInFlight = new Map<string, Promise<string | null>>();
export function resolveThumbUrl(ref: string): Promise<string | null> {
    if (!ref) return Promise.resolve(null);
    const cached = _cache.get(thumbKeyOf(ref));
    if (cached) return Promise.resolve(cached);
    let p = _thumbInFlight.get(ref);
    if (!p) {
        p = resolveThumbUrlOnce(ref).finally(() => _thumbInFlight.delete(ref));
        _thumbInFlight.set(ref, p);
    }
    return p;
}
async function resolveThumbUrlOnce(ref: string): Promise<string | null> {
    const tKey = thumbKeyOf(ref);

    // Persisted thumb from a previous session?
    let thumbBlob = await getMedia(tKey);

    if (!thumbBlob) {
        const full = await getMedia(ref);
        if (!full) return resolveMediaUrl(ref);
        if (tKey.endsWith('@slice')) thumbBlob = await makeSetSliceThumb(full);
        else if (full.type.startsWith('image/')) thumbBlob = await makeThumb(full);
        else if (full.type.startsWith('video/')) thumbBlob = await makeVideoPosterThumb(full);
        else return resolveMediaUrl(ref);
        if (!thumbBlob) return resolveMediaUrl(ref);
        putMedia(tKey, thumbBlob).catch(() => {}); // persist for next session (local-only)
    }

    const url = URL.createObjectURL(thumbBlob);
    _cache.set(tKey, url);
    _sizeCache.set(tKey, thumbBlob.size);
    _mimeCache.set(tKey, thumbBlob.type);
    return url;
}

/** open-speed (2026-11-13): the frame at `atSec` (0.1 s steps) of a video ref as a ≤320px still — the timeline's
 *  trimmed-in clip picture. Same durable local-only cache as the poster (`thumb:{ref}@{t}` in IDB, never cloud), so
 *  a film opened again never re-grabs. At ≤ 0.1 s it IS the poster (`resolveThumbUrl`, shared with canvas cards). */
export function resolveFrameThumbUrl(ref: string, atSec: number): Promise<string | null> {
    const t = Math.round(Math.max(0, atSec) * 10) / 10;
    if (t <= 0.1) return resolveThumbUrl(ref);
    const tKey = `thumb:${ref}@${t.toFixed(1)}`;
    const cached = _cache.get(tKey);
    if (cached) return Promise.resolve(cached);
    let p = _thumbInFlight.get(tKey);
    if (!p) {
        p = (async () => {
            let b = await getMedia(tKey);
            if (!b) {
                const full = await getMedia(ref);
                if (!full?.type.startsWith('video/')) return resolveThumbUrl(ref);
                b = await makeVideoPosterThumb(full, t);
                if (!b) return resolveThumbUrl(ref);
                putMedia(tKey, b).catch(() => {}); // local-only display cache (thumb: keys never upload)
            }
            const url = URL.createObjectURL(b);
            _cache.set(tKey, url); _sizeCache.set(tKey, b.size); _mimeCache.set(tKey, b.type);
            return url;
        })().finally(() => _thumbInFlight.delete(tKey));
        _thumbInFlight.set(tKey, p);
    }
    return p;
}

/** Evict a single entry and revoke its Object URL. */
export function evictMediaUrl(ref: string): void {
    const url = _cache.get(ref);
    if (url) {
        URL.revokeObjectURL(url);
        _cache.delete(ref);
        _sizeCache.delete(ref);
    }
}

/** Revoke ALL cached Object URLs and clear the cache. */
export function revokeAllMediaUrls(): void {
    for (const url of _cache.values()) {
        URL.revokeObjectURL(url);
    }
    _cache.clear();
    _mimeCache.clear();
    _sizeCache.clear();
    _failedRefs.clear();
}

/** Diagnostics for the memory HUD: how many object URLs are alive and how
 *  many blob bytes they pin, split full-res vs thumbnails. */
export function getMediaCacheStats() {
    let full = 0, thumbs = 0, fullBytes = 0, thumbBytes = 0;
    for (const [ref, bytes] of _sizeCache) {
        if (ref.startsWith('thumb:')) { thumbs++; thumbBytes += bytes; }
        else { full++; fullBytes += bytes; }
    }
    return { urls: _cache.size, full, thumbs, fullBytes, thumbBytes };
}

/** Get a cached URL without async resolution. Returns undefined if not cached. */
export function getCachedMediaUrl(ref: string): string | undefined {
    return _cache.get(ref);
}

/**
 * Manually set a URL in the cache (used at generation time when we already have the blob URL).
 * BONDED: also clears the negative cache for this ref — a successful write
 * must always be visible to subsequent resolveMediaUrl calls.
 */
export function setCachedMediaUrl(ref: string, url: string): void {
    // Revoke old if exists
    const old = _cache.get(ref);
    if (old && old !== url) URL.revokeObjectURL(old);
    _cache.set(ref, url);
    // Bonded clearing — negative cache must yield to successful write
    _failedRefs.delete(ref);
}

/**
 * Clear a ref from the negative cache (e.g., after putMedia succeeds).
 * Does NOT affect the positive cache.
 */
export function clearFailedRef(ref: string): void {
    _failedRefs.delete(ref);
}

/** Get the cached MIME type for a media ref. Returns undefined if not yet resolved. */
export function getCachedMimeType(ref: string): string | undefined {
    return _mimeCache.get(ref);
}
