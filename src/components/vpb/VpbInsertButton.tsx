'use client';

import { useState, useRef, useEffect } from 'react';
import type { Shot } from '@/lib/types';
import { FRAMING_SCALE, ANGLE_SCALE } from '@/lib/imageTypes';

import { StSelect } from '@/components/ui/select';
interface VpbInsertButtonProps {
    atIndex: number;
    neighborBefore?: Shot;
    neighborAfter?: Shot;
    /** URL of the generated image from the neighbor before (if any) */
    neighborBeforeImageUrl?: string | null;
    onInsert: (atIndex: number, shot: Shot, referenceImageUrl?: string, framing?: number, angle?: number) => void;
}

const BEAT_TYPES = [
    { value: 'setup', label: 'Setup' },
    { value: 'rising', label: 'Rising' },
    { value: 'body', label: 'Body' },
    { value: 'hook', label: 'Hook' },
    { value: 'turn', label: 'Turn' },
    { value: 'falling', label: 'Falling' },
    { value: 'resolution', label: 'Resolution' },
    { value: 'cta', label: 'CTA' },
];

export default function VpbInsertButton({ atIndex, neighborBefore, neighborAfter, neighborBeforeImageUrl, onInsert }: VpbInsertButtonProps) {
    const [expanded, setExpanded] = useState(false);
    const [action, setAction] = useState('');
    const [subject, setSubject] = useState('');
    const [setting, setSetting] = useState('');
    const [beatType, setBeatType] = useState('body');
    const [duration, setDuration] = useState(3);
    const [framing, setFraming] = useState(3); // default: 50mm Medium
    const [angle, setAngle] = useState(2);      // default: Eye Level
    const [useReference, setUseReference] = useState(true);
    const formRef = useRef<HTMLDivElement>(null);

    const hasNeighborImage = !!neighborBeforeImageUrl;

    // Pre-fill from neighbors when expanding
    useEffect(() => {
        if (expanded) {
            const ref = neighborBefore || neighborAfter;
            if (ref) {
                setSubject(ref.subjectDescription || '');
                setSetting(ref.setting || '');
            }
            setUseReference(hasNeighborImage); // default on when image exists
        }
    }, [expanded, neighborBefore, neighborAfter, hasNeighborImage]);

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

    const handleSubmit = () => {
        if (!action.trim()) return;

        const newShot: Shot = {
            shotNumber: atIndex + 1,
            beatLabel: action.trim().slice(0, 40),
            beatType,
            scriptText: '',
            voiceover: '',
            action: action.trim(),
            subjectDescription: subject.trim(),
            setting: setting.trim(),
            emotion: neighborBefore?.emotion || neighborAfter?.emotion || 'neutral',
            visualPrompt: `${action.trim()}. ${subject.trim()} in ${setting.trim()}.`,
            durationSeconds: duration,
            // Inherit sceneId from the shot before so new shots land in the correct scene
            ...(neighborBefore?.sceneId ? { sceneId: neighborBefore.sceneId } : {}),
        };

        const refUrl = (useReference && hasNeighborImage) ? neighborBeforeImageUrl! : undefined;
        onInsert(atIndex, newShot, refUrl, framing, angle);
        // Reset form
        setAction('');
        setSubject('');
        setSetting('');
        setBeatType('body');
        setDuration(3);
        setFraming(3);
        setAngle(2);
        setExpanded(false);
    };

    if (!expanded) {
        return (
            <div className="vpb-insert-zone">
                <button
                    className="vpb-insert-btn"
                    onClick={() => setExpanded(true)}
                    title="Insert a new shot here"
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                        <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                    </svg>
                </button>
            </div>
        );
    }

    return (
        <div className="vpb-insert-form-wrapper" ref={formRef}>
            <div className="vpb-insert-form">
                <div className="vpb-insert-form-header">
                    <span className="vpb-insert-form-title">Insert Shot at Position {atIndex + 1}</span>
                    <button className="vpb-insert-form-close" onClick={() => setExpanded(false)}>✕</button>
                </div>

                {/* Reference toggle — only when neighbor has a generated image */}
                {hasNeighborImage && (
                    <label className="vpb-insert-ref-toggle">
                        <input
                            type="checkbox"
                            checked={useReference}
                            onChange={(e) => setUseReference(e.target.checked)}
                        />
                        <img
                            src={neighborBeforeImageUrl!}
                            alt="Reference"
                            className="vpb-insert-ref-thumb"
                        />
                        <span>Use Shot {atIndex}'s image as reference</span>
                    </label>
                )}

                <div className="vpb-insert-form-grid">
                    <div className="vpb-insert-field">
                        <label>Action *</label>
                        <input
                            type="text"
                            placeholder="What happens in this shot..."
                            value={action}
                            onChange={(e) => setAction(e.target.value)}
                            autoFocus
                            onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
                        />
                    </div>

                    <div className="vpb-insert-field">
                        <label>Subject</label>
                        <input
                            type="text"
                            placeholder="Who or what is on screen..."
                            value={subject}
                            onChange={(e) => setSubject(e.target.value)}
                        />
                    </div>

                    <div className="vpb-insert-field">
                        <label>Setting</label>
                        <input
                            type="text"
                            placeholder="Where this takes place..."
                            value={setting}
                            onChange={(e) => setSetting(e.target.value)}
                        />
                    </div>

                    <div className="vpb-insert-field-row">
                        <div className="vpb-insert-field vpb-insert-field--half">
                            <label>Beat Type</label>
                            <StSelect value={beatType} onChange={(e) => setBeatType(e.target.value)}>
                                {BEAT_TYPES.map((bt) => (
                                    <option key={bt.value} value={bt.value}>{bt.label}</option>
                                ))}
                            </StSelect>
                        </div>

                        <div className="vpb-insert-field vpb-insert-field--half">
                            <label>Duration</label>
                            <div className="vpb-insert-duration">
                                <input
                                    type="number"
                                    min={1}
                                    max={30}
                                    value={duration}
                                    onChange={(e) => setDuration(Number(e.target.value))}
                                />
                                <span>sec</span>
                            </div>
                        </div>
                    </div>

                    <div className="vpb-insert-field-row">
                        <div className="vpb-insert-field vpb-insert-field--half">
                            <label>Framing</label>
                            <StSelect value={framing} onChange={(e) => setFraming(Number(e.target.value))}>
                                {FRAMING_SCALE.map((stop) => (
                                    <option key={stop.value} value={stop.value}>
                                        {stop.focalLength} — {stop.labelKey.split('.').pop()}
                                    </option>
                                ))}
                            </StSelect>
                        </div>

                        <div className="vpb-insert-field vpb-insert-field--half">
                            <label>Angle</label>
                            <StSelect value={angle} onChange={(e) => setAngle(Number(e.target.value))}>
                                {ANGLE_SCALE.map((stop) => (
                                    <option key={stop.value} value={stop.value}>
                                        {stop.focalLength} — {stop.labelKey.split('.').pop()}
                                    </option>
                                ))}
                            </StSelect>
                        </div>
                    </div>
                </div>

                <div className="vpb-insert-form-actions">
                    <button className="vpb-insert-cancel" onClick={() => setExpanded(false)}>Cancel</button>
                    <button
                        className="vpb-insert-confirm"
                        onClick={handleSubmit}
                        disabled={!action.trim()}
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                            <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                        </svg>
                        Add Shot
                    </button>
                </div>
            </div>
        </div>
    );
}
