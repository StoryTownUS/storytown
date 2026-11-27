'use client';

import React, { useState, KeyboardEvent } from 'react';

interface ChipInputProps {
    label: string;
    sublabel?: string;
    chips: string[];
    onChange: (chips: string[]) => void;
    min?: number;
    max?: number;
    placeholder?: string;
    accentColor?: string;
}

export default function ChipInput({
    label,
    sublabel,
    chips,
    onChange,
    min = 0,
    max = 10,
    placeholder = 'Type and press Enter...',
    accentColor = 'var(--accent-teal)',
}: ChipInputProps) {
    const [inputValue, setInputValue] = useState('');

    const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter' && inputValue.trim()) {
            e.preventDefault();
            if (chips.length < max && !chips.includes(inputValue.trim().toLowerCase())) {
                onChange([...chips, inputValue.trim().toLowerCase()]);
                setInputValue('');
            }
        } else if (e.key === 'Backspace' && !inputValue && chips.length > 0) {
            onChange(chips.slice(0, -1));
        }
    };

    const removeChip = (index: number) => {
        onChange(chips.filter((_, i) => i !== index));
    };

    const isValid = chips.length >= min;
    const isFull = chips.length >= max;

    return (
        <div className="chip-input-container">
            <label className="chip-input-label">
                {label}
                {min > 0 && (
                    <span className={`chip-count ${isValid ? 'valid' : 'invalid'}`}>
                        {chips.length}/{min}–{max}
                    </span>
                )}
            </label>
            {sublabel && <span className="chip-input-sublabel">{sublabel}</span>}
            <div className="chip-input-field">
                <div className="chips-wrapper">
                    {chips.map((chip, i) => (
                        <span
                            key={i}
                            className="chip"
                            style={{ '--chip-color': accentColor } as React.CSSProperties}
                        >
                            {chip}
                            <button
                                type="button"
                                className="chip-remove"
                                onClick={() => removeChip(i)}
                                aria-label={`Remove ${chip}`}
                            >
                                ×
                            </button>
                        </span>
                    ))}
                    {!isFull && (
                        <input
                            type="text"
                            value={inputValue}
                            onChange={(e) => setInputValue(e.target.value)}
                            onKeyDown={handleKeyDown}
                            placeholder={chips.length === 0 ? placeholder : ''}
                            className="chip-text-input"
                        />
                    )}
                </div>
            </div>
        </div>
    );
}
