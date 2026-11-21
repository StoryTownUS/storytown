'use client';
/* ═══════════════════════════════════════════════════════════════
   Story Town — timeline thumbnail at the clip's trim-in point.

   Displays the frame at `trimStart` seconds into the active take
   (offscreen <video> seek → canvas), cached per (take path +
   trimStart rounded to 0.1s). Falls back to the saved take/asset
   thumbnail while generating or on failure. Nothing persisted
   (no blob: in saved data).

   Frame grab is DEBOUNCED (300ms after trimStart stops changing)
   so it never fires on every drag frame — only when the user
   finishes adjusting the trim/slip handle.

   open-speed (2026-11-13): a clip whose take has a vault key grabs
   through `resolveFrameThumbUrl` (media-url-cache) — ≤320px, cached
   DURABLY by MediaKey + time (`thumb:{key}@{t}`, local IDB), one job
   per key, ≤2 decodes at once — so opening a film never re-grabs.
   Only clips the timeline draws (on screen) mount this at all.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useRef, useState } from 'react';
import { pathToFileUrl } from '@ltx-editor/lib/file-url';
import { resolveFrameThumbUrl } from '@/lib/media-url-cache';
import { liveMediaKeyFor } from './ltx-persist';

const DEBOUNCE_MS = 300;
const THUMB_MAX_PX = 320;

/** Session cache for clips with NO vault key: "videoUrl|trimRounded" → object URL (never stored). */
const frameCache = new Map<string, Promise<string | null>>();

/** Test seam: how many frame grabs this module started (guard test: visible clips only). */
export const thumbStats = { requests: 0 };

async function grabFrame(videoUrl: string, atSec: number): Promise<string | null> {
  const video = document.createElement('video');
  try {
    video.crossOrigin = 'anonymous';
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Failed to load video for frame grab'));
      video.src = videoUrl;
    });

    if (video.duration < atSec) {
      atSec = Math.max(0, video.duration - 0.1);
    }
    if (atSec < 0) atSec = 0;

    video.currentTime = atSec;
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Frame seek timed out')), 5000);
      video.onseeked = () => { clearTimeout(timeout); resolve(); };
      video.onerror = () => { clearTimeout(timeout); reject(new Error('Seek error')); };
    });

    // ≤320px: a timeline thumb is ~40–120px tall; encoding the full frame cost seconds on a big film.
    const w = video.videoWidth || 320, h = video.videoHeight || 180;
    const scale = Math.min(1, THUMB_MAX_PX / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    return new Promise<string>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) { reject(new Error('Canvas toBlob failed')); return; }
        resolve(URL.createObjectURL(blob));
      }, 'image/jpeg', 0.8);
    });
  } catch (e) {
    console.warn('[timeline-thumb] frame grab failed (the saved preview shows instead):', e);
    return null;
  } finally {
    // release the offscreen decoder
    video.removeAttribute('src');
    video.load();
  }
}

/** The picture at `atSec` of `videoUrl`: by vault key (durable) when the session knows it, else a session grab. */
function frameFor(videoUrl: string, atSec: number): Promise<string | null> {
  const key = liveMediaKeyFor(videoUrl, undefined, '');
  thumbStats.requests++;
  if (key) return resolveFrameThumbUrl(key, atSec);
  const cacheKey = `${videoUrl}|${atSec.toFixed(1)}`;
  let p = frameCache.get(cacheKey);
  if (!p) { p = grabFrame(videoUrl, atSec); frameCache.set(cacheKey, p); }
  return p;
}

export interface TimelineThumbProps {
  /** The video URL to grab a frame from. If empty, only fallback is shown. */
  videoUrl: string;
  /** Seconds into the video to grab (the clip's trimStart). */
  trimStart: number;
  /** Fallback image source while the frame grab is in progress or on failure. */
  fallbackSrc?: string;
  /** Display height in pixels. */
  height: number;
  /** Optional className for the <img>. */
  className?: string;
}

/**
 * Displays a frame from `videoUrl` at `trimStart` seconds.  The frame grab is
 * debounced — it fires only after `trimStart` has been stable for 300ms (so a
 * trim/slip drag doesn't trigger a frame grab on every tick).  Cached per
 * `(videoUrl, trimStart.toFixed(1))` across the session.
 */
export function TimelineThumb({ videoUrl, trimStart, fallbackSrc, height, className }: TimelineThumbProps) {
  const [src, setSrc] = useState<string | undefined>(fallbackSrc);
  const [loading, setLoading] = useState(false);
  const firstRef = useRef(true);

  // First show grabs at once (from the durable cache on a re-open); a trim CHANGE waits 300 ms to settle.
  useEffect(() => {
    if (!videoUrl) { setSrc(fallbackSrc); setLoading(false); return; }
    const trimRounded = Math.round(trimStart * 10) / 10;
    let live = true;
    const go = () => {
      setLoading(true);
      frameFor(videoUrl, trimRounded).then((url) => {
        if (!live) return;
        setSrc(url ?? fallbackSrc);
        setLoading(false);
      }, () => { if (live) { setSrc(fallbackSrc); setLoading(false); } });
    };
    const first = firstRef.current;
    firstRef.current = false;
    const t = first ? undefined : setTimeout(go, DEBOUNCE_MS);
    if (first) go();
    return () => { live = false; if (t) clearTimeout(t); };
  }, [videoUrl, trimStart, fallbackSrc]);

  if (!src) return null;

  return (
    <img
      src={pathToFileUrl(src)}
      alt=""
      // A picture is natively draggable: grabbing the clip by it dragged a ghost copy and swallowed
      // the clip's own mousedown/move/up. Off, so grabbing the picture moves the clip.
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      className={className}
      style={{ height, opacity: loading ? 0.5 : 1 }}
    />
  );
}
