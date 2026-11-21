/* ═══════════════════════════════════════════════════════════════
   Film Spell-Check — the ⚠︎ flag + suggestion popover
   The UI surface for the shootability linter. A LINTER, never an
   autocorrect: it only flags + suggests. Clicking a chip is the USER
   choosing to apply — nothing is ever changed automatically.

   Reuses the house Radix Popover (@/components/ui/popover) — portaled,
   themed. No native controls.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React from 'react';
import type { LintFinding } from '@/lib/film-spell-check';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import '@/styles/film-spell-check.css';

export function FilmSpellCheckFlag({
    finding,
    onApply,
    action,
}: {
    finding: LintFinding;
    /** Called with the literal chip value the USER chose to apply. */
    onApply: (value: string) => void;
    /** v1.20 one bigger fix the user can start from here (e.g. "Break into scenes"). */
    action?: { label: string; onClick: () => void };
}) {
    const [open, setOpen] = React.useState(false);

    // Nothing to flag → render nothing (intent-driven; no control when clean).
    if (finding.ok) return null;

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    className="fsc-flag"
                    title="Film Spell-Check: this may not be shootable"
                    aria-label="Shootability warning — click for suggestions"
                    onClick={() => setOpen((o) => !o)}
                >
                    {/* Simple warning glyph — no icon dep needed */}
                    <span aria-hidden className="fsc-flag__glyph">!</span>
                </button>
            </PopoverTrigger>
            <PopoverContent align="end" sideOffset={6} className="fsc-popover">
                <div className="fsc-popover__title">Film Spell-Check</div>
                <div className="fsc-popover__msg">{finding.message}</div>
                {finding.chips.length > 0 && (
                    <>
                        <div className="fsc-popover__hint">Apply a filmable value:</div>
                        <div className="fsc-popover__chips">
                            {finding.chips.map((c) => (
                                <button
                                    key={c}
                                    type="button"
                                    className="fsc-chip"
                                    onClick={() => {
                                        onApply(c);
                                        setOpen(false);
                                    }}
                                >
                                    {c}
                                </button>
                            ))}
                        </div>
                    </>
                )}
                {action && (
                    <div className="fsc-popover__action">
                        <button type="button" className="fsc-chip" onClick={() => { setOpen(false); action.onClick(); }}>
                            {action.label}
                        </button>
                    </div>
                )}
                {finding.suggestions.length > finding.chips.length && (
                    <div className="fsc-popover__more">
                        Or type your own: {finding.suggestions.join(' · ')}
                    </div>
                )}
            </PopoverContent>
        </Popover>
    );
}
