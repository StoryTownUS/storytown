'use client';

import { SubShot, ShotGrammarLock } from '@/lib/types';

interface VpbSubShotCardProps {
    sub: SubShot;
    parentShotNumber: string | number;
    subIndex: number;
    cssAspect: string;
    hasActiveProvider: boolean;
    onGenerate: () => void;
    onOpenLightbox?: (url: string) => void;
    onUpdateGrammar?: (grammar: ShotGrammarLock) => void;
    onApprove?: () => void;
    onRegenerate?: () => void;
    onDelete?: () => void;
}

const SHOT_TYPE_LABELS: Record<string, string> = {
    hero: 'HERO',
    cutaway: 'CUT',
    insert: 'INSERT',
    reaction: 'REACT',
    establishing: 'ESTAB',
    ots: 'OTS',
    pov: 'POV',
};

const FRAMING_OPTIONS = [
    'wide', 'full-shot', 'medium', 'medium-close-up', 'close-up', 'extreme-close-up'
] as const;

const ANGLE_OPTIONS = [
    'high-angle', 'eye-level', 'low-angle'
] as const;

export default function VpbSubShotCard({
    sub, parentShotNumber, subIndex, cssAspect, onGenerate, onOpenLightbox, onUpdateGrammar,
    onApprove, onRegenerate, onDelete,
}: VpbSubShotCardProps) {
    const label = `${parentShotNumber}${String.fromCharCode(97 + subIndex)}`;
    const isGenerating = sub.imageStatus === 'generating';
    const hasImage = !!sub.imageUrl;
    const isApproved = sub.imageStatus === 'approved';
    const typeLabel = sub.shotType ? SHOT_TYPE_LABELS[sub.shotType] || sub.shotType.toUpperCase() : null;

    const currentFraming = sub.grammarLock?.framing || 'close-up';
    const currentAngle = sub.grammarLock?.angle || 'eye-level';

    const cycleFraming = () => {
        if (!onUpdateGrammar) return;
        const idx = FRAMING_OPTIONS.indexOf(currentFraming as typeof FRAMING_OPTIONS[number]);
        const next = FRAMING_OPTIONS[(idx + 1) % FRAMING_OPTIONS.length];
        onUpdateGrammar({ framing: next, angle: currentAngle, locked: true });
    };

    const cycleAngle = () => {
        if (!onUpdateGrammar) return;
        const idx = ANGLE_OPTIONS.indexOf(currentAngle as typeof ANGLE_OPTIONS[number]);
        const next = ANGLE_OPTIONS[(idx + 1) % ANGLE_OPTIONS.length];
        onUpdateGrammar({ framing: currentFraming, angle: next, locked: true });
    };

    return (
        <div className={`vpb-subshot-independent ${hasImage ? 'has-image' : ''} ${isApproved ? 'is-approved' : ''}`}>
            {/* Image area */}
            <div
                className="vpb-subshot-image-area"
                style={{ aspectRatio: cssAspect }}
                onClick={() => hasImage && onOpenLightbox?.(sub.imageUrl!)}
            >
                {hasImage ? (
                    <img src={sub.imageUrl} alt={`Sub-shot ${label}`} className="vpb-subshot-img" />
                ) : isGenerating ? (
                    <div className="vpb-subshot-generating">
                        <span className="vpb-spinner-sm" />
                        <span>Generating…</span>
                    </div>
                ) : (
                    <div className="vpb-subshot-empty">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.3">
                            <rect x="3" y="3" width="18" height="18" rx="2" />
                            <circle cx="8.5" cy="8.5" r="1.5" />
                            <path d="M21 15l-5-5L5 21" />
                        </svg>
                    </div>
                )}

                {/* Approved badge overlay */}
                {isApproved && (
                    <div className="vpb-subshot-approved-badge">
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="20 6 9 17 4 12" />
                        </svg>
                    </div>
                )}
            </div>

            {/* Header: index + type + duration + delete */}
            <div className="vpb-subshot-ind-header">
                <span className="vpb-subshot-ind-label">{label}</span>
                {typeLabel && <span className="vpb-subshot-ind-type">{typeLabel}</span>}
                <span className="vpb-subshot-ind-duration">{sub.durationSeconds}s</span>
                {onDelete && (
                    <button
                        className="vpb-subshot-delete-btn"
                        onClick={(e) => { e.stopPropagation(); onDelete(); }}
                        title="Delete this sub-shot"
                    >
                        ×
                    </button>
                )}
            </div>

            {/* Body: subject + action */}
            <div className="vpb-subshot-ind-body">
                <p className="vpb-subshot-ind-subject">{sub.subjectDescription}</p>
                <p className="vpb-subshot-ind-action">{sub.action}</p>
            </div>

            {/* Camera controls — clickable to cycle */}
            <div className="vpb-subshot-ind-camera-controls">
                <button className="vpb-subshot-cam-btn" onClick={cycleFraming} title="Click to change framing">
                    {currentFraming}
                </button>
                <span className="vpb-subshot-cam-sep">·</span>
                <button className="vpb-subshot-cam-btn" onClick={cycleAngle} title="Click to change angle">
                    {currentAngle}
                </button>
            </div>

            {/* Action buttons */}
            <div className="vpb-subshot-ind-actions">
                {!hasImage && !isGenerating && (
                    <button
                        className="vpb-subshot-ind-generate"
                        onClick={onGenerate}
                        title="Generate image for this sub-shot"
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                        </svg>
                        Generate
                    </button>
                )}

                {hasImage && !isApproved && (
                    <div className="vpb-subshot-ind-btn-row">
                        <button
                            className="vpb-subshot-ind-approve"
                            onClick={onApprove}
                            title="Approve this sub-shot"
                        >
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                            </svg>
                        </button>
                        <button
                            className="vpb-subshot-ind-regen"
                            onClick={onRegenerate}
                            disabled={isGenerating}
                            title="Regenerate image"
                        >
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" />
                                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                            </svg>
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}
