'use client';

/* ═══════════════════════════════════════════════════════════════
   FloatingElementSelector — Element-type control for the editor.
   
   This is a CONTROL NODE, not passive UI.
   It changes writing mode and affects editor behavior.
   
   Receives state, emits intent via onChangeElement.
   Positioning is owned by the parent layout — this component
   must never compute its own position.
   
   Rule: Never add hooks or store connections here.
   ═══════════════════════════════════════════════════════════════ */

import React from 'react';
import type { ScreenplayElement } from '@/lib/screenplay-model';
import { ELEMENT_LABELS } from '@/lib/screenplay-model';

interface FloatingElementSelectorProps {
    currentElement: ScreenplayElement;
    elements: ScreenplayElement[];
    showDropdown: boolean;
    onToggleDropdown: () => void;
    onChangeElement: (element: ScreenplayElement) => void;
    dropdownRef: React.RefObject<HTMLDivElement | null>;
}

export default function FloatingElementSelector({
    currentElement,
    elements,
    showDropdown,
    onToggleDropdown,
    onChangeElement,
    dropdownRef,
}: FloatingElementSelectorProps) {
    return (
        <div className="ws-floating-element-selector" ref={dropdownRef}>
            <button
                className="spe-element-selector-btn"
                onClick={onToggleDropdown}
            >
                {ELEMENT_LABELS[currentElement]}
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <polyline points="6 9 12 15 18 9" />
                </svg>
            </button>
            {showDropdown && (
                <div className="spe-element-dropdown">
                    {elements.map((el) => (
                        <button
                            key={el}
                            className={`spe-element-option ${el === currentElement ? 'spe-element-option--active' : ''}`}
                            onClick={() => onChangeElement(el)}
                        >
                            {ELEMENT_LABELS[el]}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
