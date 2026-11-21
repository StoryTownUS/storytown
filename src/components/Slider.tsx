'use client';

import React from 'react';

interface SliderProps {
    label: string;
    leftLabel: string;
    rightLabel: string;
    value: number;
    onChange: (value: number) => void;
}

export default function Slider({
    label,
    leftLabel,
    rightLabel,
    value,
    onChange,
}: SliderProps) {
    // Map 0-100 to hue shift for visual feedback
    const thumbHue = 170 + (value / 100) * 30; // teal range shift

    return (
        <div className="slider-container">
            <div className="slider-header">
                <span className="slider-label">{label}</span>
                <span className="slider-value">{value}</span>
            </div>
            <div className="slider-track-wrapper">
                <span className="slider-endpoint left">{leftLabel}</span>
                <div className="slider-track-container">
                    <input
                        type="range"
                        min={0}
                        max={100}
                        value={value}
                        onChange={(e) => onChange(parseInt(e.target.value))}
                        className="slider-input"
                        style={
                            {
                                '--slider-progress': `${value}%`,
                                '--slider-hue': `${thumbHue}`,
                            } as React.CSSProperties
                        }
                    />
                    <div
                        className="slider-fill"
                        style={{ width: `${value}%` }}
                    />
                </div>
                <span className="slider-endpoint right">{rightLabel}</span>
            </div>
        </div>
    );
}
