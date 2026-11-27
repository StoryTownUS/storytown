'use client';

import React, { useCallback } from 'react';
import type { FinishClipData } from '@/lib/finish/sequence-engine';

interface FinishInspectorProps {
    clip: FinishClipData | null;
    onGainChange: (shotId: string, channel: 'dialogue' | 'ambient' | 'music', value: number) => void;
    onTrimChange: (shotId: string, trimIn: number, trimOut: number) => void;
}

export function FinishInspector({ clip, onGainChange, onTrimChange }: FinishInspectorProps) {
    if (!clip) {
        return (
            <div className="finish-inspector">
                <div className="finish-inspector__empty">
                    Select a clip to inspect
                </div>
            </div>
        );
    }

    return (
        <div className="finish-inspector">
            {/* Shot Metadata */}
            <div className="finish-inspector__section">
                <div className="finish-inspector__section-title">Shot</div>
                <div className="finish-inspector__meta-grid">
                    <MetaRow label="Scene" value={clip.sceneHeading} />
                    <MetaRow label="Beat" value={clip.beatLabel || clip.beatType} accent />
                    <MetaRow label="Action" value={clip.action} />
                    {clip.shotFraming && <MetaRow label="Frame" value={clip.shotFraming} />}
                    {clip.movement && <MetaRow label="Move" value={clip.movement} />}
                    {clip.emotion && <MetaRow label="Emotion" value={clip.emotion} />}
                </div>
            </div>

            {/* Trim Controls */}
            <div className="finish-inspector__section">
                <div className="finish-inspector__section-title">Trim</div>
                <div className="finish-inspector__trim-row">
                    <TrimInput
                        label="In"
                        value={clip.trimIn}
                        onChange={(v) => onTrimChange(clip.shotId, v, clip.trimOut)}
                        min={0}
                        max={clip.trimOut - 0.1}
                    />
                    <TrimInput
                        label="Out"
                        value={clip.trimOut}
                        onChange={(v) => onTrimChange(clip.shotId, clip.trimIn, v)}
                        min={clip.trimIn + 0.1}
                        max={clip.trimOut + 30}
                    />
                    <div className="finish-inspector__trim-duration">
                        {clip.effectiveDuration.toFixed(1)}s
                    </div>
                </div>
            </div>

            {/* Audio Gain Sliders */}
            <div className="finish-inspector__section">
                <div className="finish-inspector__section-title">Audio</div>
                <GainSlider
                    label="🎙 Dialogue"
                    value={clip.dialogueGain}
                    color="var(--gold)"
                    onChange={(v) => onGainChange(clip.shotId, 'dialogue', v)}
                    hasSrc={!!clip.dialogueSrc}
                />
                <GainSlider
                    label="🔊 Ambient"
                    value={clip.ambientGain}
                    color="var(--green)"
                    onChange={(v) => onGainChange(clip.shotId, 'ambient', v)}
                    hasSrc={!!clip.ambientSrc}
                />
                <GainSlider
                    label="🎵 Music"
                    value={clip.musicGain}
                    color="#818cf8"
                    onChange={(v) => onGainChange(clip.shotId, 'music', v)}
                    hasSrc={!!clip.musicSrc}
                />
            </div>
        </div>
    );
}

/* ─── Sub-components ─── */

function MetaRow({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
    return (
        <div className="finish-inspector__meta-row">
            <span className="finish-inspector__meta-label">{label}</span>
            <span
                className={`finish-inspector__meta-value ${accent ? 'finish-inspector__meta-value--accent' : ''}`}
            >
                {value}
            </span>
        </div>
    );
}

function GainSlider({
    label,
    value,
    color,
    onChange,
    hasSrc,
}: {
    label: string;
    value: number;
    color: string;
    onChange: (v: number) => void;
    hasSrc: boolean;
}) {
    const pct = Math.round(value * 100);

    const handleChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            onChange(Number(e.target.value) / 100);
        },
        [onChange],
    );

    return (
        <div className={`finish-inspector__gain ${!hasSrc ? 'finish-inspector__gain--disabled' : ''}`}>
            <span className="finish-inspector__gain-label">{label}</span>
            <input
                type="range"
                min={0}
                max={100}
                value={pct}
                onChange={handleChange}
                disabled={!hasSrc}
                className="finish-inspector__gain-slider"
                style={{ '--slider-fill': color, '--slider-pct': `${pct}%` } as React.CSSProperties}
            />
            <span className="finish-inspector__gain-value">{pct}</span>
        </div>
    );
}

function TrimInput({
    label,
    value,
    onChange,
    min,
    max,
}: {
    label: string;
    value: number;
    onChange: (v: number) => void;
    min: number;
    max: number;
}) {
    const handleChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            const v = parseFloat(e.target.value);
            if (!isNaN(v)) {
                onChange(Math.max(min, Math.min(max, v)));
            }
        },
        [onChange, min, max],
    );

    return (
        <div className="finish-inspector__trim-input">
            <label className="finish-inspector__trim-label">{label}</label>
            <input
                type="number"
                step={0.1}
                value={value.toFixed(1)}
                onChange={handleChange}
                className="finish-inspector__trim-field"
            />
        </div>
    );
}
