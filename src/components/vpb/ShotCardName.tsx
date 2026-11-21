'use client';
/* Job 26 — the shot name in the card heading ("1A  Close-Up on Maya"). The name is the shot's
   subjectDescription (the text that used to sit in the "In frame" box under the picture).
   Click → edit inline; Enter / leaving the field saves through the card's `onCommit` (the SAME save
   the old box made: onUpdateShot subjectDescription + stampDesc); Escape cancels. Long names cut
   with "…" and show in full on hover. Controlled: the card owns the text (its @-mention menu edits it). */

import React, { useState } from 'react';

export default function ShotCardName({ value, onChange, onCommit, onCancel, onKeyDown, inputRef, placeholder = 'Name this shot…' }: {
    value: string;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onCommit: () => void;
    onCancel?: () => void;
    /** Extra keys (the card: Escape closes the @ menu, ⌘↵ = generate). Runs before Enter/Escape handling. */
    onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
    inputRef?: React.Ref<HTMLInputElement>;
    placeholder?: string;
}) {
    const [editing, setEditing] = useState(false);
    if (editing) {
        return (
            <input
                ref={inputRef}
                className="vpb-shot-name-input"
                aria-label="Shot name"
                value={value}
                placeholder={placeholder}
                autoFocus
                draggable={false}
                onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
                onChange={onChange}
                onKeyDown={(e) => {
                    onKeyDown?.(e);
                    if (e.defaultPrevented) return;
                    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); (e.currentTarget as HTMLInputElement).blur(); }
                    else if (e.key === 'Escape') { onCancel?.(); setEditing(false); }
                }}
                onBlur={() => { onCommit(); setEditing(false); }}
            />
        );
    }
    return (
        <button
            type="button"
            className={`vpb-shot-name${value ? '' : ' is-empty'}`}
            title={value ? `${value} — click to rename` : 'Click to name this shot'}
            onClick={() => setEditing(true)}
        >
            {value || placeholder}
        </button>
    );
}
