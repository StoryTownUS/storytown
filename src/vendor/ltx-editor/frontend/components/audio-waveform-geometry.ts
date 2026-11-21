/* ═══════════════════════════════════════════════════════════════
   Story Town — the one source of truth for a TIMELINE waveform's
   geometry, pinned to SOURCE TIME (task t_1f5d5511).

   A timeline waveform must never be stretched to its clip box: the
   picture has to hold still while you trim (you cannot judge a cut if
   the sound squishes) and it has to follow the ruler on the same
   frame you zoom.

   THE RULE, for a clip whose source in-point is `trimStart` seconds
   and whose `speed` is the playback rate, at a timeline scale of
   `pixelsPerSecond`:

     layer.left  = −trimStart / speed × pixelsPerSecond
     layer.width =  sourceDuration / speed × pixelsPerSecond

   The layer covers the WHOLE source file; the clip box (overflow:
   hidden) merely reveals the part the clip plays. Trimming changes
   only the box + `left`, so the peaks do not move or rescale.

   Pure module — no React, no DOM. Both `AudioWaveform.tsx`
   (ClipWaveform) and `useTimelineDrag.ts` (the trim preview) import
   it, so the live layer and the in-gesture preview can never drift
   apart (a drift = the sound sliding out from under the mouse).
   ═══════════════════════════════════════════════════════════════ */

/** A clip's playback rate, safe against 0 / undefined. Always positive. */
export function waveformRate(speed: number | undefined): number {
  return Math.abs(speed || 1)
}

/** `left` for a source-time-pinned waveform layer (seconds → px). */
export function waveformLayerLeftPx(
  trimStart: number,
  speed: number | undefined,
  pixelsPerSecond: number,
): number {
  return -(Math.max(0, trimStart) / waveformRate(speed)) * pixelsPerSecond
}

/** `width` for a source-time-pinned waveform layer: the WHOLE source file (seconds → px). */
export function waveformLayerWidthPx(
  sourceDuration: number,
  speed: number | undefined,
  pixelsPerSecond: number,
): number {
  return Math.max(1, (sourceDuration / waveformRate(speed)) * pixelsPerSecond)
}

/**
 * The SOURCE time shown at `xInLayerPx` px inside the pinned layer.
 *
 * The layer's own origin is source time 0, so this is just px → seconds — and it is
 * deliberately free of `trimStart`, because that is the whole point of pinning: the
 * picture's timeline is the source's timeline, however far the clip is trimmed.
 */
export function waveformSourceTimeAtX(xInLayerPx: number, pixelsPerSecond: number): number {
  if (pixelsPerSecond <= 0) return 0
  return xInLayerPx / pixelsPerSecond
}
