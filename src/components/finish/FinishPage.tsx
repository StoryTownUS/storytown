'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { useNavigation } from '@/hooks/use-navigation';
import { resolveMediaUrls } from '@/lib/media-url-cache';
import {
    buildSequence,
    recomputeGlobalStarts,
    type FinishSequence,
    type FinishMeta,
} from '@/lib/finish/sequence-engine';
import { findClipIndex } from '@/lib/finish/sequence-utils';
import { FinishHeader } from './FinishHeader';
import { SequencePlayer, seekPoolToClip, type SequencePlayerHandle } from './SequencePlayer';
import { FinishStrip } from './FinishStrip';
import { FinishInspector } from './FinishInspector';
import '@/styles/finish.css';

/**
 * FinishPage — The assembly tool.
 * 
 * Reads ShotRows from project-store, resolves media URLs,
 * builds a FinishSequence, and renders the strip + player.
 * 
 * Rules:
 *   - Only approved/selected media (ShotRows with media.videoRef)
 *   - Finish does NOT create new versions
 *   - Same plate, all along: Shot List → Muybridge → Finish
 */
export default function FinishPage() {
    const project = useProjectStore((s) => s.project);
    const updateShotRow = useProjectStore((s) => s.updateShotRow);
    const { navigateTo } = useNavigation();

    // Sequence state
    const [sequence, setSequence] = useState<FinishSequence>({
        clips: [],
        totalDurationSec: 0,
        fps: 30,
        sceneBreaks: [],
        sceneAudio: [],
    });
    const [isLoading, setIsLoading] = useState(true);

    // Playback state
    const [currentTime, setCurrentTime] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);
    const [playingClipIndex, setPlayingClipIndex] = useState(0);
    const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
    const [showOverlays, setShowOverlays] = useState(true);

    // Ref for imperative pool access
    // Ref for imperative audio mixer control
    const playerRef = useRef<SequencePlayerHandle>(null);

    // Build sequence from project data
    useEffect(() => {
        if (!project) {
            setIsLoading(false);
            return;
        }

        let cancelled = false;

        async function build() {
            setIsLoading(true);

            const { scenes, shotRows } = project!;

            // Collect all media refs that need resolving
            const mediaRefs: string[] = [];
            for (const sr of shotRows) {
                if (sr.media?.videoRef) mediaRefs.push(sr.media.videoRef);
                if (sr.media?.thumbnailRef) mediaRefs.push(sr.media.thumbnailRef);
                if (sr.media?.audioRef) mediaRefs.push(sr.media.audioRef);
                if (sr.media?.sfxRef) mediaRefs.push(sr.media.sfxRef);
                if (sr.media?.musicRef) mediaRefs.push(sr.media.musicRef);
            }

            // Resolve all media refs to blob URLs
            const urlMap = await resolveMediaUrls(mediaRefs);
            if (cancelled) return;

            // Build the sequence
            const seq = buildSequence(scenes, shotRows, urlMap);
            setSequence(seq);
            setIsLoading(false);

            // Select first clip if any
            if (seq.clips.length > 0 && !selectedShotId) {
                setSelectedShotId(seq.clips[0].shotId);
            }
        }

        build();
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [project?.shotRows, project?.scenes]);

    // ──────────────────────────────
    //  Playback Handlers
    // ──────────────────────────────

    const handleTimeUpdate = useCallback((time: number) => {
        setCurrentTime(time);
    }, []);

    const handleClipChange = useCallback((clipIndex: number) => {
        setPlayingClipIndex(clipIndex);
        if (sequence.clips[clipIndex]) {
            setSelectedShotId(sequence.clips[clipIndex].shotId);
        }
    }, [sequence.clips]);

    const handlePlayStateChange = useCallback((playing: boolean) => {
        setIsPlaying(playing);
    }, []);

    const handleEnded = useCallback(() => {
        setIsPlaying(false);
    }, []);

    const handlePlay = useCallback(() => {
        setIsPlaying(true);
    }, []);

    const handlePause = useCallback(() => {
        setIsPlaying(false);
    }, []);

    const handleStop = useCallback(() => {
        setIsPlaying(false);
        setCurrentTime(0);
        setPlayingClipIndex(0);
        const viewport = document.querySelector('.finish-player__viewport') as HTMLDivElement;
        seekPoolToClip(viewport, 0);
    }, []);

    const handleClipClick = useCallback((shotId: string) => {
        setSelectedShotId(shotId);
        const clipIndex = findClipIndex(sequence, shotId);
        if (clipIndex >= 0) {
            setPlayingClipIndex(clipIndex);
            const viewport = document.querySelector('.finish-player__viewport') as HTMLDivElement;
            seekPoolToClip(viewport, clipIndex);
        }
    }, [sequence]);

    // ──────────────────────────────
    //  Reorder Handler
    // ──────────────────────────────

    const handleReorder = useCallback(
        (fromIndex: number, toIndex: number) => {
            if (fromIndex === toIndex) return;

            // Clone clips array
            const newClips = [...sequence.clips];
            const [moved] = newClips.splice(fromIndex, 1);
            newClips.splice(toIndex, 0, moved);

            // Recompute globalStarts
            const newTotal = recomputeGlobalStarts(newClips);

            // Write finishOrder to each ShotRow via project-store
            newClips.forEach((clip, i) => {
                const existingMeta = (project?.shotRows.find((sr) => sr.id === clip.shotId)?.meta || {}) as Partial<FinishMeta>;
                updateShotRow(clip.shotId, {
                    meta: {
                        ...existingMeta,
                        finishOrder: i,
                        globalStart: clip.globalStart,
                    },
                });
            });

            // Optimistic update: set new sequence immediately
            setSequence((prev) => ({
                ...prev,
                clips: newClips,
                totalDurationSec: newTotal,
            }));

            // Update selected clip index to follow the moved clip
            if (selectedShotId === moved.shotId) {
                setPlayingClipIndex(toIndex);
            }
        },
        [sequence.clips, project?.shotRows, updateShotRow, selectedShotId],
    );

    // ──────────────────────────────
    //  Trim Handler
    // ──────────────────────────────

    const handleTrimChange = useCallback(
        (shotId: string, trimIn: number, trimOut: number) => {
            // Update the clip in the local sequence (optimistic)
            setSequence((prev) => {
                const newClips = prev.clips.map((clip) => {
                    if (clip.shotId !== shotId) return clip;
                    const effectiveDuration = Math.max(0, trimOut - trimIn);
                    return { ...clip, trimIn, trimOut, effectiveDuration };
                });

                const newTotal = recomputeGlobalStarts(newClips);
                return { ...prev, clips: newClips, totalDurationSec: newTotal };
            });

            // Write trim values to project-store (debounced by project-store's save mechanism)
            const shot = project?.shotRows.find((sr) => sr.id === shotId);
            if (shot) {
                const existingMeta = (shot.meta || {}) as Partial<FinishMeta>;
                updateShotRow(shotId, {
                    meta: {
                        ...existingMeta,
                        trimIn,
                        trimOut,
                    },
                });
            }
        },
        [project?.shotRows, updateShotRow],
    );

    // ──────────────────────────────
    //  Keyboard Shortcuts
    // ──────────────────────────────

    useEffect(() => {
        function handleKeyDown(e: KeyboardEvent) {
            if (
                e.target instanceof HTMLInputElement ||
                e.target instanceof HTMLTextAreaElement
            ) return;

            switch (e.key) {
                case ' ':
                    e.preventDefault();
                    setIsPlaying((prev) => !prev);
                    break;
                case 'ArrowRight': {
                    e.preventDefault();
                    const next = Math.min(playingClipIndex + 1, sequence.clips.length - 1);
                    if (sequence.clips[next]) handleClipClick(sequence.clips[next].shotId);
                    break;
                }
                case 'ArrowLeft': {
                    e.preventDefault();
                    const prev = Math.max(playingClipIndex - 1, 0);
                    if (sequence.clips[prev]) handleClipClick(sequence.clips[prev].shotId);
                    break;
                }
                // J/K/L shuttle (Phase 2 enhancement)
                case 'j': {
                    e.preventDefault();
                    // Step back 1 second
                    const viewport = document.querySelector('.finish-player__viewport') as HTMLDivElement;
                    const pool = (viewport as any)?.__pool;
                    if (pool) pool.seekToTime(Math.max(0, currentTime - 1));
                    break;
                }
                case 'k': {
                    e.preventDefault();
                    setIsPlaying((prev) => !prev);
                    break;
                }
                case 'l': {
                    e.preventDefault();
                    // Step forward 1 second
                    const viewport = document.querySelector('.finish-player__viewport') as HTMLDivElement;
                    const pool = (viewport as any)?.__pool;
                    if (pool) pool.seekToTime(Math.min(sequence.totalDurationSec, currentTime + 1));
                    break;
                }
            }
        }

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [playingClipIndex, sequence.clips, sequence.totalDurationSec, currentTime, handleClipClick]);

    // ──────────────────────────────
    //  Render
    // ──────────────────────────────

    // Loading state
    if (isLoading) {
        return (
            <div className="finish-page">
                <div className="finish-empty">
                    <div className="vpb-spinner" />
                    <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                        Building sequence…
                    </div>
                </div>
            </div>
        );
    }

    // Empty state — no approved clips
    if (sequence.clips.length === 0) {
        return (
            <div className="finish-page">
                <FinishHeader
                    sequence={sequence}
                    currentTime={0}
                    isPlaying={false}
                    onPlay={handlePlay}
                    onPause={handlePause}
                    onStop={handleStop}
                    showOverlays={showOverlays}
                    onToggleOverlays={() => setShowOverlays((prev) => !prev)}
                />
                <div className="finish-empty">
                    <div className="finish-empty__icon">🎬</div>
                    <div className="finish-empty__title">No clips to assemble</div>
                    <div className="finish-empty__description">
                        Generate and approve video clips in Muybridge first. 
                        Once shots have approved video media, they'll appear here 
                        in story order — ready to arrange, trim, and export.
                    </div>
                    <button
                        className="finish-empty__action"
                        onClick={() => navigateTo('muybridge')}
                    >
                        Go to Muybridge
                    </button>
                </div>
            </div>
        );
    }

    // ──────────────────────────────
    //  Audio Gain Handler
    // ──────────────────────────────

    const handleGainChange = useCallback(
        (shotId: string, channel: 'dialogue' | 'ambient' | 'music', value: number) => {
            // Optimistic local update
            setSequence((prev) => {
                const newClips = prev.clips.map((clip) => {
                    if (clip.shotId !== shotId) return clip;
                    return {
                        ...clip,
                        [`${channel}Gain`]: value,
                    };
                });
                return { ...prev, clips: newClips };
            });

            // Live-update the Web Audio mixer
            playerRef.current?.setGain(channel, value);

            // Write to project-store
            const shot = project?.shotRows.find((sr) => sr.id === shotId);
            if (shot) {
                const existingMeta = (shot.meta || {}) as Partial<FinishMeta>;
                const gainKey = `${channel}Gain` as keyof FinishMeta;
                updateShotRow(shotId, {
                    meta: {
                        ...existingMeta,
                        [gainKey]: Math.round(value * 100),
                    },
                });
            }
        },
        [project?.shotRows, updateShotRow],
    );

    // Get the currently selected clip for the inspector
    const selectedClip = selectedShotId
        ? sequence.clips.find((c) => c.shotId === selectedShotId) ?? null
        : null;

    return (
        <div className="finish-page">
            <FinishHeader
                sequence={sequence}
                currentTime={currentTime}
                isPlaying={isPlaying}
                onPlay={handlePlay}
                onPause={handlePause}
                onStop={handleStop}
                showOverlays={showOverlays}
                onToggleOverlays={() => setShowOverlays((prev) => !prev)}
            />

            <div className="finish-main">
                <div className="finish-main__player-area">
                    <SequencePlayer
                        ref={playerRef}
                        sequence={sequence}
                        currentTime={currentTime}
                        isPlaying={isPlaying}
                        onTimeUpdate={handleTimeUpdate}
                        onClipChange={handleClipChange}
                        onPlayStateChange={handlePlayStateChange}
                        onEnded={handleEnded}
                        selectedClip={selectedClip}
                        showOverlays={showOverlays}
                    />
                </div>

                <FinishInspector
                    clip={selectedClip}
                    onGainChange={handleGainChange}
                    onTrimChange={handleTrimChange}
                />
            </div>

            <FinishStrip
                sequence={sequence}
                selectedShotId={selectedShotId}
                playingClipIndex={playingClipIndex}
                onClipClick={handleClipClick}
                onReorder={handleReorder}
                onTrimChange={handleTrimChange}
            />
        </div>
    );
}
