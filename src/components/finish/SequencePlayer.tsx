'use client';

import React, { useRef, useEffect, useCallback, useState, useImperativeHandle, forwardRef } from 'react';
import type { FinishSequence, FinishClipData } from '@/lib/finish/sequence-engine';
import { getClipBoundaries } from '@/lib/finish/sequence-utils';
import { createVideoPool, type VideoPool } from '@/lib/finish/video-pool';
import { createAudioMixer, type AudioMixer } from '@/lib/finish/audio-mixer';
import { FinishOverlay } from './FinishOverlay';

interface SequencePlayerProps {
    sequence: FinishSequence;
    currentTime: number;
    isPlaying: boolean;
    onTimeUpdate: (time: number) => void;
    onClipChange: (clipIndex: number) => void;
    onPlayStateChange: (playing: boolean) => void;
    onEnded: () => void;
    selectedClip: FinishClipData | null;
    showOverlays: boolean;
}

/** Imperative handle exposed to parent for live audio control */
export interface SequencePlayerHandle {
    setGain: (channel: 'dialogue' | 'ambient' | 'music', value: number) => void;
}

export const SequencePlayer = forwardRef<SequencePlayerHandle, SequencePlayerProps>(function SequencePlayer({
    sequence,
    currentTime,
    isPlaying,
    onTimeUpdate,
    onClipChange,
    onEnded,
    selectedClip,
    showOverlays,
}, ref) {
    const viewportRef = useRef<HTMLDivElement>(null);
    const poolRef = useRef<VideoPool | null>(null);
    const mixerRef = useRef<AudioMixer | null>(null);
    const scrubRef = useRef<HTMLDivElement>(null);
    const [, setIsDraggingScrub] = useState(false);

    // Expose setGain to parent so inspector sliders update live audio
    useImperativeHandle(ref, () => ({
        setGain: (channel: 'dialogue' | 'ambient' | 'music', value: number) => {
            mixerRef.current?.setGain(channel, value);
        },
    }));

    // Initialize video pool
    useEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport) return;

        // Clear previous pool
        if (poolRef.current) {
            poolRef.current.destroy();
            poolRef.current = null;
        }

        if (sequence.clips.length === 0) return;

        // Create audio mixer
        const mixer = createAudioMixer();
        mixerRef.current = mixer;

        const pool = createVideoPool(viewport, {
            onTimeUpdate,
            onClipChange: (clipIndex: number) => {
                onClipChange(clipIndex);
                // Load audio for the new clip and sync to video
                const clip = sequence.clips[clipIndex];
                if (clip) {
                    mixer.loadClip(clip);
                    mixer.syncToVideo(pool.getCurrentVideoElement());
                }
            },
            onEnded: () => {
                mixer.stopSync();
                onEnded();
            },
            onError: (err) => console.warn('[SequencePlayer]', err),
        });

        pool.loadSequence(sequence.clips);
        poolRef.current = pool;

        // Load audio for first clip
        if (sequence.clips.length > 0) {
            mixer.loadClip(sequence.clips[0]);
        }

        return () => {
            mixer.destroy();
            mixerRef.current = null;
            pool.destroy();
            poolRef.current = null;
        };
        // Only rebuild pool when sequence identity changes
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sequence]);

    // Sync play/pause state (video + audio)
    useEffect(() => {
        const pool = poolRef.current;
        const mixer = mixerRef.current;
        if (!pool) return;

        if (isPlaying) {
            pool.play();
            if (mixer) {
                mixer.playAll();
                mixer.syncToVideo(pool.getCurrentVideoElement());
            }
        } else {
            pool.pause();
            mixer?.stopSync();
        }
    }, [isPlaying]);

    // Scrub bar interaction
    const handleScrubInteraction = useCallback(
        (clientX: number) => {
            const scrub = scrubRef.current;
            const pool = poolRef.current;
            if (!scrub || !pool || sequence.totalDurationSec === 0) return;

            const rect = scrub.getBoundingClientRect();
            const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
            const time = pct * sequence.totalDurationSec;
            pool.seekToTime(time);
        },
        [sequence.totalDurationSec],
    );

    const handleScrubMouseDown = useCallback(
        (e: React.MouseEvent) => {
            setIsDraggingScrub(true);
            handleScrubInteraction(e.clientX);

            const onMove = (me: MouseEvent) => handleScrubInteraction(me.clientX);
            const onUp = () => {
                setIsDraggingScrub(false);
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
            };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
        },
        [handleScrubInteraction],
    );

    // Compute progress
    const progress = sequence.totalDurationSec > 0
        ? (currentTime / sequence.totalDurationSec) * 100
        : 0;

    // Clip boundary markers
    const boundaries = sequence.clips.length > 0 ? getClipBoundaries(sequence) : [];

    // Expose seekToClip for parent
    useEffect(() => {
        // Store pool ref in a stable location the parent can call
        (viewportRef.current as any)?.__pool && delete (viewportRef.current as any).__pool;
        if (viewportRef.current && poolRef.current) {
            (viewportRef.current as any).__pool = poolRef.current;
        }
    });

    const isEmpty = sequence.clips.length === 0;

    return (
        <div className="finish-player">
            {/* Video Viewport */}
            <div
                ref={viewportRef}
                className={`finish-player__viewport ${isEmpty ? 'finish-player__viewport--empty' : ''}`}
            >
                {isEmpty && (
                    <div className="finish-player__empty-state">
                        <div className="finish-player__empty-icon">🎬</div>
                        <div className="finish-player__empty-text">
                            No approved clips yet. Generate and approve shots in Muybridge to see them here.
                        </div>
                    </div>
                )}

                {/* DOM Overlays */}
                <FinishOverlay
                    clip={selectedClip}
                    currentTime={currentTime}
                    isPlaying={isPlaying}
                    showOverlays={showOverlays}
                />
            </div>

            {/* Scrub Bar */}
            {!isEmpty && (
                <div
                    ref={scrubRef}
                    className="finish-scrub"
                    onMouseDown={handleScrubMouseDown}
                >
                    <div className="finish-scrub__track">
                        <div
                            className="finish-scrub__progress"
                            style={{ width: `${progress}%` }}
                        />
                    </div>

                    {/* Clip boundary markers */}
                    {boundaries.map((b) => {
                        const pct = (b.time / sequence.totalDurationSec) * 100;
                        if (pct < 0.5) return null; // skip marker at 0
                        return (
                            <div
                                key={b.shotId}
                                className={`finish-scrub__marker ${b.isSceneStart ? 'finish-scrub__marker--scene' : ''}`}
                                style={{ left: `${pct}%` }}
                                title={`${b.sceneHeading} — ${b.label}`}
                            />
                        );
                    })}

                    {/* Thumb */}
                    <div
                        className="finish-scrub__thumb"
                        style={{ left: `${progress}%` }}
                    />
                </div>
            )}
        </div>
    );
});

/**
 * Imperative handle: seek video pool to a specific clip.
 * Call from parent via the viewport ref.
 */
export function seekPoolToClip(viewportEl: HTMLDivElement | null, clipIndex: number) {
    const pool = (viewportEl as any)?.__pool as VideoPool | undefined;
    if (pool) {
        pool.seekToClip(clipIndex);
    }
}

export function seekPoolToTime(viewportEl: HTMLDivElement | null, time: number) {
    const pool = (viewportEl as any)?.__pool as VideoPool | undefined;
    if (pool) {
        pool.seekToTime(time);
    }
}
