'use client';

/* Fold — one collapsible section of the Settings window (Job 48).
   Name · meta · (optional on/off switch NEXT TO THE NAME) · right-side note.
   A section with a switch that is OFF is folded away and can't open; turning it ON opens it.
   Closed by default unless `defaultOpen`. Plain button header (keyboard: Enter/Space). */

import React, { useState } from 'react';

export interface FoldProps {
    name: string;
    meta?: React.ReactNode;
    /** Right-hand text on the header line (e.g. "Paste a key → it saves and checks itself"). */
    aside?: React.ReactNode;
    /** Present = this section has an on/off switch. */
    on?: boolean;
    onToggle?: (next: boolean) => void;
    switchLabel?: string;
    defaultOpen?: boolean;
    children: React.ReactNode;
    testId?: string;
}

export default function Fold({ name, meta, aside, on, onToggle, switchLabel, defaultOpen = false, children, testId }: FoldProps) {
    const hasSwitch = typeof on === 'boolean';
    const [openPref, setOpenPref] = useState(defaultOpen);
    // off = folded away, whatever was open before
    const open = hasSwitch ? !!on && openPref : openPref;

    const toggleOpen = () => {
        if (hasSwitch && !on) return;
        setOpenPref(v => !v);
    };

    return (
        <div className={`stw-fold${open ? ' open' : ''}${hasSwitch && !on ? ' is-off' : ''}`} data-testid={testId}>
            <div
                className="stw-sum"
                role="button"
                tabIndex={0}
                aria-expanded={open}
                onClick={toggleOpen}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleOpen(); } }}
            >
                <span className="stw-ar" aria-hidden="true">▸</span>
                <span className="stw-nm">{name}</span>
                {hasSwitch && (
                    <button
                        type="button"
                        role="switch"
                        aria-checked={!!on}
                        aria-label={switchLabel ?? `${name}: ${on ? 'on' : 'off'}`}
                        className={`stw-tg${on ? ' on' : ''}`}
                        onClick={(e) => {
                            e.stopPropagation();
                            const next = !on;
                            onToggle?.(next);
                            setOpenPref(next); // on → opens, off → folds away
                        }}
                        onKeyDown={(e) => e.stopPropagation()}
                    />
                )}
                {meta !== undefined && <span className="stw-meta">{meta}</span>}
                <span className="stw-sp" />
                {aside !== undefined && <span className="stw-meta">{aside}</span>}
            </div>
            {open && <div className="stw-in">{children}</div>}
        </div>
    );
}
