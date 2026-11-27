'use client';

import React from 'react';
import { useI18n } from '@/lib/i18n';

export type PipelinePhase = 'generate' | 'review' | 'edit';

interface PhaseBarProps {
    currentPhase: PipelinePhase;
    completedPhases: PipelinePhase[];
    onPhaseClick: (phase: PipelinePhase) => void;
    /** Phases the user can navigate to */
    unlockedPhases: PipelinePhase[];
}

const PHASES: { id: PipelinePhase; labelKey: string; number: number; color: string }[] = [
    { id: 'generate', labelKey: 'phase.generate', number: 1, color: 'var(--phase-generate, #0455BF)' },
    { id: 'review', labelKey: 'phase.review', number: 2, color: 'var(--phase-review, #BF5934)' },
    { id: 'edit', labelKey: 'phase.edit', number: 3, color: 'var(--phase-edit, #735A51)' },
];

export default function PhaseBar({ currentPhase, completedPhases, onPhaseClick, unlockedPhases }: PhaseBarProps) {
    const { t } = useI18n();
    return (
        <div className="phase-bar">
            {PHASES.map((phase, i) => {
                const isActive = currentPhase === phase.id;
                const isComplete = completedPhases.includes(phase.id);
                const isUnlocked = unlockedPhases.includes(phase.id);
                const isLast = i === PHASES.length - 1;

                return (
                    <React.Fragment key={phase.id}>
                        <button
                            className={`phase-tab ${isActive ? 'active' : ''} ${isComplete ? 'complete' : ''} ${(!isUnlocked && phase.id !== 'edit') ? 'locked' : ''}`}
                            onClick={() => {
                                if (phase.id === 'edit') {
                                    // Was the Studio (deleted 2026-11-08) — the finishing room is Muybridge now.
                                    window.location.href = '/muybridge';
                                    return;
                                }
                                if (isUnlocked) onPhaseClick(phase.id);
                            }}
                            disabled={phase.id === 'edit' ? false : !isUnlocked}
                            style={{ '--phase-color': phase.color } as React.CSSProperties}
                            aria-current={isActive ? 'step' : undefined}
                        >
                            <span className="phase-number">
                                {isComplete ? (
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="20 6 9 17 4 12" />
                                    </svg>
                                ) : (
                                    phase.number
                                )}
                            </span>
                            <span className="phase-label">{t(phase.labelKey)}</span>
                        </button>
                        {!isLast && <div className={`phase-connector ${isComplete ? 'complete' : ''}`} />}
                    </React.Fragment>
                );
            })}
        </div>
    );
}
