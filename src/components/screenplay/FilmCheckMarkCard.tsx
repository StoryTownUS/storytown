'use client';

/* ═══════════════════════════════════════════════════════════════
   FilmCheckMarkCard — v1.21: click a Film Spell-Check mark in the script → this card,
   right where you clicked. Why a camera can't shoot it, the shootable version, and the
   writer's choice: Accept (writes it in the script) or Leave it (keep my words — never
   flagged again). Linter: nothing changes without the click.
   Reuses the house Radix Popover + the existing .fsc-popover look.
   ═══════════════════════════════════════════════════════════════ */

import React from 'react';
import { createPortal } from 'react-dom';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import type { FilmCheckFinding } from '@/app/api/film-spell-check/route';
import '@/styles/film-spell-check.css';

export function FilmCheckMarkCard({ open, rect, finding, onClose, onAccept, onLeave }: {
    open: boolean;
    rect: { top: number; left: number; width: number; height: number } | null;
    finding: FilmCheckFinding | null;
    onClose: () => void;
    onAccept: () => void;
    onLeave: () => void;
}) {
    // the card stays pinned to the words; scrolling the script closes it (it would float away)
    React.useEffect(() => {
        if (!open) return;
        const close = () => onClose();
        window.addEventListener('scroll', close, true);
        window.addEventListener('resize', close);
        return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
    }, [open, onClose]);

    if (!open || !rect || !finding || typeof document === 'undefined') return null;
    return (
        <Popover open onOpenChange={(o) => { if (!o) onClose(); }}>
            {createPortal(
                <PopoverAnchor asChild>
                    <div aria-hidden style={{ position: 'fixed', top: rect.top, left: rect.left, width: rect.width, height: rect.height, pointerEvents: 'none' }} />
                </PopoverAnchor>,
                document.body,
            )}
            <PopoverContent side="bottom" align="start" sideOffset={6} className="fsc-popover fsc-markcard"
                onOpenAutoFocus={(e) => e.preventDefault()}>
                <div className="fsc-popover__title">Film Spell-Check</div>
                <div className="fsc-markcard__quote">&ldquo;{finding.quote}&rdquo;</div>
                {finding.reason && <div className="fsc-popover__msg">{finding.reason}</div>}
                {finding.suggestion && (
                    <>
                        <div className="fsc-popover__hint">What the camera could shoot instead:</div>
                        <div className="fsc-markcard__suggestion">{finding.suggestion}</div>
                    </>
                )}
                <div className="fsc-markcard__actions">
                    {finding.suggestion && (
                        <button type="button" className="fsc-chip" onClick={onAccept} title="Write this in the script in place of the marked words">
                            Accept
                        </button>
                    )}
                    <button type="button" className="fsc-markcard__leave" onClick={onLeave} title="Keep my words — don't flag this again">
                        Leave it
                    </button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
