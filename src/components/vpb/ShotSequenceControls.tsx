'use client';

import { useState } from 'react';
import type { SubShot } from '@/lib/types';
import type { ShotDisplayInput } from '@/lib/shot-display';

interface ShotSequenceControlsProps {
    shot: ShotDisplayInput;
    index: number;
    onSplitSequence?: (shotIndex: number, direction?: string) => Promise<SubShot[] | null>;
    onUpdateShot?: (shotIndex: number, updates: Partial<ShotDisplayInput>) => void;
}

export default function ShotSequenceControls({
    shot, index: i,
    onSplitSequence, onUpdateShot,
}: ShotSequenceControlsProps) {
    const [splitLoading, setSplitLoading] = useState(false);
    const [sequenceExpanded, setSequenceExpanded] = useState(true);
    const [editingDirection, setEditingDirection] = useState(shot.sequenceDirection || '');
    const hasSequence = !!(shot.sequence && shot.sequence.length > 0);

    const handleSplit = async (direction?: string) => {
        if (!onSplitSequence) return;
        setSplitLoading(true);
        const result = await onSplitSequence(i, direction);
        if (result && onUpdateShot) {
            onUpdateShot(i, { sequence: result, sequenceDirection: direction || '' });
            if (!hasSequence) setSequenceExpanded(true);
        }
        setSplitLoading(false);
    };

    if (!hasSequence && !onSplitSequence) return null;

    return (
        <>
            {/* Existing sequence controls */}
            {hasSequence && (
                <div className="vpb-sequence-section">
                    <button
                        className="vpb-sequence-toggle"
                        onClick={() => setSequenceExpanded(!sequenceExpanded)}
                    >
                        <span className="vpb-sequence-icon">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="2" y="6" width="14" height="14" rx="2" />
                                <rect x="5" y="3" width="14" height="14" rx="2" opacity="0.5" />
                                <rect x="8" y="0" width="14" height="14" rx="2" opacity="0.25" />
                            </svg>
                        </span>
                        <span>{shot.sequence!.length} shots · {(shot.sequence as Array<{ durationSeconds: number }>).reduce<number>((sum, s) => sum + (s.durationSeconds || 0), 0).toFixed(1)}s</span>
                        <span className={`vpb-controls-chevron ${sequenceExpanded ? 'expanded' : ''}`}>▾</span>
                    </button>

                    {sequenceExpanded && (
                        <div className="vpb-sequence-expanded">
                            <div className="vpb-sequence-direction">
                                <input
                                    type="text"
                                    className="vpb-sequence-direction-input"
                                    placeholder="Sequence direction (e.g. 'different ages biting the pastelito')"
                                    value={editingDirection}
                                    onChange={(e) => setEditingDirection(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') handleSplit(editingDirection);
                                    }}
                                />
                                <button
                                    className="vpb-sequence-regen-btn"
                                    disabled={splitLoading}
                                    onClick={() => handleSplit(editingDirection || undefined)}
                                    title="Regenerate sequence"
                                >
                                    {splitLoading ? (
                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="vpb-spin"><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>
                                    ) : (
                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" /><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" /></svg>
                                    )}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Split button — shown in footer when no sequence exists */}
            {!hasSequence && onSplitSequence && (
                <button
                    className="vpb-split-btn"
                    disabled={splitLoading}
                    onClick={() => handleSplit()}
                >
                    {splitLoading ? (
                        <><span className="vpb-spinner-sm" /> Splitting...</>
                    ) : (
                        <>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="2" y="6" width="14" height="14" rx="2" />
                                <rect x="5" y="3" width="14" height="14" rx="2" opacity="0.5" />
                                <rect x="8" y="0" width="14" height="14" rx="2" opacity="0.25" />
                            </svg>
                            Split into Sequence
                        </>
                    )}
                </button>
            )}
        </>
    );
}
