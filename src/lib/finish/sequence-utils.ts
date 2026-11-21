/* ═══════════════════════════════════════════════════════════════
   Finish — Sequence Utilities
   
   Navigation and query functions for FinishSequence.
   All consumers of the sequence (player, strip, scrub bar, export)
   use these instead of rolling their own math.
   ═══════════════════════════════════════════════════════════════ */

import type { FinishClipData, FinishSequence } from './sequence-engine';

/** Result of looking up a clip by global time */
export interface ClipAtTime {
    clip: FinishClipData;
    clipIndex: number;
    /** Time within this clip, relative to trimIn (seconds) */
    localTime: number;
    /** Time within this clip, relative to video start (seconds) — for <video>.currentTime */
    videoTime: number;
}

/** Clip boundary marker for the scrub bar */
export interface ClipBoundary {
    /** Global time where this clip starts (seconds) */
    time: number;
    shotId: string;
    label: string;
    sceneHeading: string;
    isSceneStart: boolean;
}

/**
 * Find which clip is active at a given global time.
 * Returns the clip, its index, and the local time within it.
 */
export function getClipAtTime(seq: FinishSequence, globalTime: number): ClipAtTime | null {
    if (seq.clips.length === 0) return null;

    // Clamp to valid range
    const t = Math.max(0, Math.min(globalTime, seq.totalDurationSec));

    for (let i = 0; i < seq.clips.length; i++) {
        const clip = seq.clips[i];
        const clipEnd = clip.globalStart + clip.effectiveDuration;

        if (t < clipEnd || i === seq.clips.length - 1) {
            const localTime = t - clip.globalStart;
            return {
                clip,
                clipIndex: i,
                localTime,
                videoTime: clip.trimIn + localTime,
            };
        }
    }

    // Fallback: last clip
    const last = seq.clips[seq.clips.length - 1];
    return {
        clip: last,
        clipIndex: seq.clips.length - 1,
        localTime: last.effectiveDuration,
        videoTime: last.trimOut,
    };
}

/**
 * Get all clip boundary markers for the scrub bar.
 */
export function getClipBoundaries(seq: FinishSequence): ClipBoundary[] {
    return seq.clips.map((clip) => ({
        time: clip.globalStart,
        shotId: clip.shotId,
        label: clip.beatLabel || `Shot`,
        sceneHeading: clip.sceneHeading,
        isSceneStart: clip.isFirstInScene,
    }));
}

/**
 * Find the clip index by shot ID.
 */
export function findClipIndex(seq: FinishSequence, shotId: string): number {
    return seq.clips.findIndex((c) => c.shotId === shotId);
}

/**
 * Get the global time for the start of a clip.
 */
export function getClipStartTime(seq: FinishSequence, shotId: string): number {
    const clip = seq.clips.find((c) => c.shotId === shotId);
    return clip?.globalStart ?? 0;
}

/**
 * Get the next clip after the given index, or null if at end.
 */
export function getNextClip(seq: FinishSequence, currentIndex: number): FinishClipData | null {
    if (currentIndex + 1 >= seq.clips.length) return null;
    return seq.clips[currentIndex + 1];
}

/**
 * Get the previous clip before the given index, or null if at start.
 */
export function getPrevClip(seq: FinishSequence, currentIndex: number): FinishClipData | null {
    if (currentIndex <= 0) return null;
    return seq.clips[currentIndex - 1];
}

/**
 * Format seconds as MM:SS.f (1 decimal place).
 */
export function formatTime(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toFixed(1).padStart(4, '0')}`;
}

/**
 * Format seconds as MM:SS (no decimals, for compact display).
 */
export function formatTimeCompact(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}
