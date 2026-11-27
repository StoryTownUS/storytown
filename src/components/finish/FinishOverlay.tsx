'use client';

import type { FinishClipData } from '@/lib/finish/sequence-engine';
import { formatTimeCompact } from '@/lib/finish/sequence-utils';

interface FinishOverlayProps {
    clip: FinishClipData | null;
    currentTime: number;
    isPlaying: boolean;
    showOverlays: boolean;
}

/**
 * DOM overlay rendered on top of the video viewport.
 * Shows scene heading, beat label, and action text.
 * 
 * This is for PREVIEW only — export will use FFmpeg drawtext
 * (or the user can disable overlays for a clean preview).
 */
export function FinishOverlay({ clip, currentTime, showOverlays }: FinishOverlayProps) {
    if (!clip || !showOverlays) return null;

    // Show scene heading only for the first 2.5 seconds of each scene's first clip
    const localTime = currentTime - clip.globalStart;
    const showSceneHeading = clip.isFirstInScene && localTime < 2.5;

    return (
        <div className="finish-overlay" aria-hidden="true">
            {/* Scene Heading (fades in/out) */}
            {showSceneHeading && (
                <div
                    className="finish-overlay__scene-heading"
                    style={{
                        opacity: localTime < 0.3 ? localTime / 0.3 : localTime > 2.0 ? (2.5 - localTime) / 0.5 : 1,
                    }}
                >
                    {clip.sceneHeading}
                </div>
            )}

            {/* Beat Label Badge (always visible) */}
            {clip.beatLabel && (
                <div className="finish-overlay__beat">
                    {clip.beatLabel}
                </div>
            )}

            {/* Timecode (bottom-right) */}
            <div className="finish-overlay__timecode">
                {formatTimeCompact(currentTime)}
            </div>
        </div>
    );
}
