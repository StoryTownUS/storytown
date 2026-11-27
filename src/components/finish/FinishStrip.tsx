'use client';

import { useMemo, useState, useCallback } from 'react';
import type { FinishSequence } from '@/lib/finish/sequence-engine';
import { FinishClip } from './FinishClip';

interface FinishStripProps {
    sequence: FinishSequence;
    selectedShotId: string | null;
    playingClipIndex: number;
    onClipClick: (shotId: string) => void;
    onReorder: (fromIndex: number, toIndex: number) => void;
    onTrimChange: (shotId: string, trimIn: number, trimOut: number) => void;
}

export function FinishStrip({
    sequence,
    selectedShotId,
    playingClipIndex,
    onClipClick,
    onReorder,
    onTrimChange,
}: FinishStripProps) {
    const [dragSourceIndex, setDragSourceIndex] = useState<number | null>(null);
    const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

    // Build interleaved list: scene dividers + clips
    const elements = useMemo(() => {
        const items: Array<
            | { type: 'divider'; sceneId: string; heading: string; color?: string }
            | { type: 'clip'; clipIndex: number }
        > = [];

        // Insert scene dividers at correct positions
        const breakMap = new Map(
            sequence.sceneBreaks.map((b) => [b.insertBeforeClipIndex, b])
        );

        for (let i = 0; i < sequence.clips.length; i++) {
            const sceneBreak = breakMap.get(i);
            if (sceneBreak) {
                items.push({
                    type: 'divider',
                    sceneId: sceneBreak.sceneId,
                    heading: sceneBreak.heading,
                    color: sceneBreak.color,
                });
            }
            items.push({ type: 'clip', clipIndex: i });
        }

        return items;
    }, [sequence]);

    /* ─── DnD Handlers ─── */

    const handleDragStart = useCallback((clipIndex: number) => {
        setDragSourceIndex(clipIndex);
    }, []);

    const handleDragOver = useCallback((clipIndex: number) => {
        setDragOverIndex(clipIndex);
    }, []);

    const handleDragEnd = useCallback(() => {
        setDragSourceIndex(null);
        setDragOverIndex(null);
    }, []);

    const handleDrop = useCallback(
        (targetIndex: number) => {
            if (dragSourceIndex !== null && dragSourceIndex !== targetIndex) {
                onReorder(dragSourceIndex, targetIndex);
            }
            setDragSourceIndex(null);
            setDragOverIndex(null);
        },
        [dragSourceIndex, onReorder],
    );

    if (sequence.clips.length === 0) {
        return null; // Empty state handled by FinishPage
    }

    return (
        <div
            className={`finish-strip ${dragSourceIndex !== null ? 'finish-strip--dragging' : ''}`}
        >
            <div className="finish-strip__content">
                {elements.map((item) => {
                    if (item.type === 'divider') {
                        return (
                            <div
                                key={`divider-${item.sceneId}`}
                                className="finish-scene-divider"
                            >
                                <div
                                    className="finish-scene-divider__accent"
                                    style={item.color ? { background: item.color } : undefined}
                                />
                                <span className="finish-scene-divider__label">
                                    {item.heading}
                                </span>
                            </div>
                        );
                    }

                    const clip = sequence.clips[item.clipIndex];
                    return (
                        <FinishClip
                            key={clip.shotId}
                            clip={clip}
                            clipIndex={item.clipIndex}
                            isSelected={clip.shotId === selectedShotId}
                            isPlaying={item.clipIndex === playingClipIndex}
                            isDragOver={dragOverIndex === item.clipIndex && dragSourceIndex !== item.clipIndex}
                            onClick={onClipClick}
                            onDragStart={handleDragStart}
                            onDragOver={handleDragOver}
                            onDragEnd={handleDragEnd}
                            onDrop={handleDrop}
                            onTrimChange={onTrimChange}
                        />
                    );
                })}
            </div>
        </div>
    );
}
