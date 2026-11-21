'use client';
/* ═══════════════════════════════════════════════════════════════
   CARD SHAPE = PICTURE SHAPE (owner 2026-11-13: "if an image is 16:9 the card is 16:9; 9:16 → 9:16;
   4:3 → 4:3 — be honest, the user sees what they have").

   A card's media frame wears the REAL shape of what it shows: the loaded picture's / video's own
   W×H (naturalWidth/Height, videoWidth/Height), never the project's shape. Nothing loaded yet →
   the shape the card ASKS for (its Aspect setting). The frame CSS uses the ratio as
   `aspect-ratio: var(--card-ar)` + `width: min(100%, calc(<max-h> * (var(--card-ar))))`, so a tall
   picture narrows instead of growing past the cap — never cropped, never stretched.
   ═══════════════════════════════════════════════════════════════ */

import { useCallback, useState, type SyntheticEvent } from 'react';
import { saveMediaShape, shapeOfKey, useShapeOfKey } from '@/lib/media-shape';
import { mediaRole } from '@/lib/bin-grouping';

/** The real ratio of every media URL already measured (a re-mount, a light↔full flip or a take
 *  switched back knows its shape at once). ponytail: unbounded, one short string per URL seen. */
const arByUrl = new Map<string, string>();

/** "W / H" for CSS from pixel sizes; undefined when unknown. */
export function cssAspect(w: number, h: number): string | undefined {
    return w > 0 && h > 0 ? `${w} / ${h}` : undefined;
}

/** "16:9" / "16 / 9" / "2.39:1" → "16 / 9" (CSS). Fallback when unparseable. */
export function askedAspect(aspect: string | undefined, fallback = '16 / 9'): string {
    const m = String(aspect ?? '').match(/^\s*(\d+(?:\.\d+)?)\s*[:/x×]\s*(\d+(?:\.\d+)?)\s*$/);
    return m && Number(m[1]) > 0 && Number(m[2]) > 0 ? `${m[1]} / ${m[2]}` : fallback;
}

/** "W / H" → W/H as a number (tests + the light card). */
export function aspectNumber(css: string): number {
    const [w, h] = css.split('/').map(Number);
    return w / h;
}

/** Read the real W×H off a loaded <img> or <video>. */
export function mediaPixels(el: HTMLImageElement | HTMLVideoElement): { w: number; h: number } {
    return el instanceof HTMLVideoElement ? { w: el.videoWidth, h: el.videoHeight } : { w: el.naturalWidth, h: el.naturalHeight };
}

/**
 * The frame's CSS aspect: the media's KNOWN shape first (its MediaKey's W×H on the record — lib/media-shape.ts, saved
 * the moment it landed), else the measured real shape once its media loaded, else `asked`. Wire `onMedia` to the
 * <img onLoad> / <video onLoadedMetadata>: measuring is the last resort, and a key not on the record yet gets what
 * was measured SAVED on it. A new URL (take switch, retake) follows its OWN shape at once.
 */
export function useMediaAspect(url: string | undefined | null, asked: string, key?: string | null): { aspect: string; onMedia: (e: SyntheticEvent<HTMLImageElement | HTMLVideoElement>) => void } {
    const [, bump] = useState(0);
    const known = useShapeOfKey(key);
    const onMedia = useCallback((e: SyntheticEvent<HTMLImageElement | HTMLVideoElement>) => {
        const { w, h } = mediaPixels(e.currentTarget);
        const ar = cssAspect(w, h);
        if (!ar) return;
        // A still of a VIDEO key (poster/thumb) has the video's shape but not its resolution: save only off the real media
        // (ponytail: by key prefix — a video under an image-looking key would save its poster's size; the ratio is still right).
        if (key && !known && (e.currentTarget instanceof HTMLVideoElement || mediaRole(key) === 'image')) saveMediaShape(key, { w, h });
        const src = e.currentTarget.currentSrc || e.currentTarget.getAttribute('src') || '';
        const k = url || src;
        if (!k || arByUrl.get(k) === ar) return;
        arByUrl.set(k, ar);
        bump(n => n + 1);
    }, [url, key, known]);
    return { aspect: known || (url && arByUrl.get(url)) || asked, onMedia };
}

/** `useMediaAspect`'s answer without a hook (Arrange, outside React): record → measured → asked. */
export function knownAspect(url: string | undefined | null, asked: string, key?: string | null): string {
    return shapeOfKey(key) || (url && arByUrl.get(url)) || asked;
}
