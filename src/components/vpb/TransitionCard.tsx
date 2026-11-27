'use client';

import { useState, useRef, useEffect } from 'react';
import type { TransitionState, TransitionType } from '@/lib/imageTypes';

import { StSelect } from '@/components/ui/select';
interface TransitionCardProps {
    fromIndex: number;
    toIndex: number;
    fromImageUrl: string;
    toImageUrl: string;
    state: TransitionState;
    onChange: (updates: Partial<TransitionState>) => void;
    onGenerate: () => void;
}

const TRANSITION_UI_OPTIONS: { value: TransitionType; label: string; icon: string }[] = [
    { value: 'cut', label: 'Hard Cut', icon: '✂️' },
    { value: 'dissolve', label: 'Dissolve', icon: '🌫️' },
    { value: 'morph', label: 'Morph', icon: '🔄' },
    { value: 'whip-pan', label: 'Whip Pan', icon: '💨' },
    { value: 'flash', label: 'Flash', icon: '⚡' },
    { value: 'custom', label: 'Custom FX', icon: '✨' },
];

export default function TransitionCard({
    fromIndex, toIndex,
    fromImageUrl, toImageUrl,
    state, onChange, onGenerate,
}: TransitionCardProps) {
    const [expanded, setExpanded] = useState(false);
    const formRef = useRef<HTMLDivElement>(null);

    // Close on click outside
    useEffect(() => {
        if (!expanded) return;
        const handleClickOutside = (e: MouseEvent) => {
            if (formRef.current && !formRef.current.contains(e.target as Node)) {
                setExpanded(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [expanded]);

    const isGenerating = state.status === 'generating';
    const isDone = state.status === 'done';

    // Collapsed: plus icon (same as storyboard insert button)
    if (!expanded) {
        return (
            <div className="vpb-insert-zone">
                <button
                    className={`vpb-insert-btn${isDone ? ' vpb-insert-btn--done' : ''}`}
                    onClick={() => setExpanded(true)}
                    title={isDone ? 'Transition ready — click to edit' : `Add transition ${fromIndex + 1} → ${toIndex + 1}`}
                >
                    {isDone ? (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                            <polyline points="20 6 9 17 4 12" />
                        </svg>
                    ) : (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                            <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                        </svg>
                    )}
                </button>
            </div>
        );
    }

    // Expanded: transition editor (same form pattern as storyboard insert)
    return (
        <div className="vpb-insert-form-wrapper" ref={formRef}>
            <div className="vpb-insert-form">
                <div className="vpb-insert-form-header">
                    <span className="vpb-insert-form-title">
                        Transition {fromIndex + 1} → {toIndex + 1}
                    </span>
                    <button className="vpb-insert-form-close" onClick={() => setExpanded(false)}>✕</button>
                </div>

                {/* Frame Pair Preview */}
                <div className="transition-frame-pair">
                    <div className="transition-frame">
                        <img src={fromImageUrl} alt={`Shot ${fromIndex + 1}`} />
                        <span className="transition-frame-label">Shot {fromIndex + 1}</span>
                    </div>
                    <div className="transition-arrow">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                            <line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" />
                        </svg>
                    </div>
                    <div className="transition-frame">
                        <img src={toImageUrl} alt={`Shot ${toIndex + 1}`} />
                        <span className="transition-frame-label">Shot {toIndex + 1}</span>
                    </div>
                </div>

                {/* Transition Type Select */}
                <div className="vpb-insert-form-grid">
                    <div className="vpb-insert-field">
                        <label>Type</label>
                        <StSelect
                            value={state.type}
                            onChange={(e) => onChange({ type: e.target.value as TransitionType })}
                        >
                            {TRANSITION_UI_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.icon} {opt.label}
                                </option>
                            ))}
                        </StSelect>
                    </div>

                    {/* Duration */}
                    <div className="vpb-insert-field">
                        <label>Duration ({state.duration.toFixed(1)}s)</label>
                        <input
                            type="range"
                            min={0.5} max={8} step={0.5}
                            value={state.duration}
                            onChange={(e) => onChange({ duration: Number(e.target.value) })}
                            style={{ width: '100%' }}
                        />
                    </div>

                    {/* Custom FX prompt — only for custom-fx */}
                    {state.type === 'custom' && (
                        <div className="vpb-insert-field">
                            <label>FX Description</label>
                            <input
                                type="text"
                                placeholder="Describe the transition effect..."
                                value={state.customPrompt}
                                onChange={(e) => onChange({ customPrompt: e.target.value })}
                            />
                        </div>
                    )}
                </div>

                {/* Actions */}
                <div className="vpb-insert-form-actions">
                    <button className="vpb-insert-cancel" onClick={() => setExpanded(false)}>Close</button>
                    <button
                        className="vpb-insert-confirm"
                        onClick={onGenerate}
                        disabled={isGenerating}
                    >
                        {isGenerating ? (
                            <><div className="vpb-spinner-sm" /> Generating...</>
                        ) : (
                            <>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
                                Generate Transition
                            </>
                        )}
                    </button>
                </div>

                {/* Error display */}
                {state.status === 'error' && (
                    <div className="vpb-shot-error" style={{ marginTop: '6px', fontSize: '10px' }}>
                        {state.errorMessage}
                    </div>
                )}
            </div>
        </div>
    );
}
