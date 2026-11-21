'use client';
/* Job 26 — one folded section on the storyboard shot card ("Blocking", "Sent / Not sent",
   "Ingredients", "Prompt Composer", "Prompt sent"). Closed by default: one plain line with a ▸.
   Open/closed is remembered per card + section while the page is open (module Map, not saved).
   A loud warning (orange: "out of date — press Make background view", "run it again") stays VISIBLE
   when closed, as one short orange line on the folded row. */

import React, { useState } from 'react';

const openFolds = new Map<string, boolean>();

/** Test/debug: is this fold open right now (default closed). */
export function isFoldOpen(foldKey: string): boolean {
    return openFolds.get(foldKey) ?? false;
}
/** Test helper: forget every remembered fold. */
export function resetFolds(): void {
    openFolds.clear();
}

export default function CardFold({ foldKey, title, warning, children }: {
    /** `${shotId}:${section}` — the per-card memory key. */
    foldKey: string;
    title: React.ReactNode;
    /** Shown on the folded row in orange (closed only — open, the body shows it in full). */
    warning?: string | null;
    children: React.ReactNode;
}) {
    const [open, setOpen] = useState(() => isFoldOpen(foldKey));
    const toggle = () => setOpen((was) => {
        const next = !was;
        openFolds.set(foldKey, next);
        return next;
    });
    return (
        <div className="vpb-fold" data-fold={foldKey} data-open={open ? 'true' : 'false'}>
            <button type="button" className="vpb-fold__row" aria-expanded={open} onClick={toggle} title={open ? 'Hide' : 'Show'}>
                <span className="vpb-fold__tri" aria-hidden>{open ? '▾' : '▸'}</span>
                <span className="vpb-fold__title">{title}</span>
                {!open && warning && <span className="vpb-fold__warn" data-fold-warning="" title={warning}>{warning}</span>}
            </button>
            {open && <div className="vpb-fold__body">{children}</div>}
        </div>
    );
}
