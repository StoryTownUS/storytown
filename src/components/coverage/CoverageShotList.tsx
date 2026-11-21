'use client';

/* Coverage C3 → C13 — the shot list in the side panel's SHOTS tab.

   C13: it LOOKS like the Writer's Room shot list — the same row markup and the same stylesheet
   (src/components/ShotListPanel.css: shot-list-panel, shot-scene-header, shot-timeline-item,
   shot-tl-left / -rail / -dot / -action). No second copy of those styles. Coverage extras:
     · the dot and rail take the line's size colour (--shot-rail-color, .shot-tl-rail.is-sized)
     · suggested = dashed rail + "suggested" in dim text; decided = solid rail
     · "not on the script yet" / "script changed" stays visible (Write's out-of-step badge)
   Hover both ways, like Write: the row under the pointer lights the script words; the row of the
   shot hovered in the script gets is-hover-linked and is scrolled into view (0.4 s, smooth, only
   if off-screen); a click selects it (is-selected-match) and the page scrolls the script to it.

   C6a — under the rows, one small "Placement" fold per setup (read-only placement words + Copy).
   C11 — under each shot, a small "On:" fold: who the shot is on (setSetupSubjects, same as the AD). */

import React, { useEffect, useRef } from 'react';
import type { ShotRow } from '@/lib/schema';
import { revealScrollTop, sizeColor, sizeLabel, type CameraSetup, type CoverageLineState, type PlacementWords } from '@/lib/coverage';
import type { SubjectChoice } from './coverage-actions';
import '@/components/ShotListPanel.css';

/** Write's settle delay before the shot list / script follows the pointer (ShotListPanel). */
export const HOVER_SETTLE_MS = 400;

interface Props {
    lines: CoverageLineState[];
    setups: CameraSetup[];
    shotRows: ShotRow[];
    /** The line lit by a hover right now (on the page or in this list) → is-hover-linked. */
    hoverLineId: string | null;
    /** The line clicked → is-selected-match. */
    selectedLineId: string | null;
    onHover: (line: CoverageLineState | null) => void;
    onSelect: (lineId: string) => void;
    /** Bring this line's words into view on the script (click now; hover after the settle). */
    onReveal?: (line: CoverageLineState) => void;
    /** Say nothing when there are no lines (under Write's shot list, C13). */
    hideEmpty?: boolean;
    /** Scene header, Write's "SC.1 + heading". */
    sceneNumber?: number | string;
    sceneHeading?: string;
    /** The words shown on a row, by coverage line id (else the shot's own words). */
    words?: Record<string, string>;
    /** C6a: placement words per setup id (or the Error that stopped them). */
    placements?: Record<string, PlacementWords | Error>;
    onCopyPlacement?: (setupId: string, text: string) => void;
    /** C11: everyone a shot can be on (scene cast first) + the one action that saves it. */
    subjectChoices?: SubjectChoice[];
    onSetSubjects?: (setupId: string, subjectIds: string[]) => void;
}

export type { SubjectChoice };

const bySetupOrder = (a: CameraSetup, b: CameraSetup) =>
    a.order - b.order || a.label.localeCompare(b.label, undefined, { numeric: true }) || (a.id < b.id ? -1 : 1);

export default function CoverageShotList({ lines, setups, shotRows, hoverLineId, selectedLineId, onHover, onSelect, onReveal, hideEmpty, sceneNumber, sceneHeading, words, placements, onCopyPlacement, subjectChoices, onSetSubjects }: Props) {
    const nameOf = (id: string) => subjectChoices?.find((c) => c.id === id)?.name ?? 'someone';
    const setupOf = (id: string) => setups.find((s) => s.id === id);
    const sorted = [...lines].sort((a, b) => {
        const sa = setupOf(a.setupId), sb = setupOf(b.setupId);
        return (sa?.order ?? 0) - (sb?.order ?? 0) || (sa?.label ?? '').localeCompare(sb?.label ?? '', undefined, { numeric: true }) || (a.id < b.id ? -1 : 1);
    });

    // Script → shot: the row of the line hovered on the page scrolls into view (Write's 0.4 s
    // settle, smooth, only if off-screen). A hover that started in this list never scrolls it.
    const bodyRef = useRef<HTMLDivElement>(null);
    const ownHoverRef = useRef<string | null>(null);
    useEffect(() => {
        if (!hoverLineId || ownHoverRef.current === hoverLineId) return;
        const t = setTimeout(() => {
            const body = bodyRef.current;
            const row = body?.querySelector(`[data-shot-line="${CSS.escape(hoverLineId)}"]`) as HTMLElement | null;
            if (!body || !row) return;
            const v = body.getBoundingClientRect(), r = row.getBoundingClientRect();
            const top = revealScrollTop(r, { top: v.top, bottom: v.bottom, scrollTop: body.scrollTop }, 24);
            if (top !== null) body.scrollTo({ top, behavior: 'smooth' });
        }, HOVER_SETTLE_MS);
        return () => clearTimeout(t);
    }, [hoverLineId]);

    // Shot → script: hovering a row brings its words into view after the same settle (as Write).
    const revealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (revealTimerRef.current) clearTimeout(revealTimerRef.current); }, []);
    const enterRow = (l: CoverageLineState) => {
        ownHoverRef.current = l.id;
        onHover(l);
        if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
        if (onReveal) revealTimerRef.current = setTimeout(() => onReveal(l), HOVER_SETTLE_MS);
    };
    const leaveRow = () => { if (revealTimerRef.current) clearTimeout(revealTimerRef.current); };
    const clickRow = (l: CoverageLineState) => {
        if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
        onSelect(l.id);
        onReveal?.(l);
    };

    return (
        <div className="shot-list-panel" data-coverage-shots=""
            onMouseLeave={() => { ownHoverRef.current = null; leaveRow(); onHover(null); }}>
            <div className="shot-list-body" ref={bodyRef}>
                <div className="shot-scene-group">
                    {(sceneNumber !== undefined || sceneHeading) && (
                        <div className="shot-scene-header">
                            {sceneNumber !== undefined && <span className="shot-scene-number">Sc.{sceneNumber}</span>}
                            {sceneHeading && <span className="shot-scene-heading" title={sceneHeading}>{sceneHeading}</span>}
                        </div>
                    )}
                    {sorted.length === 0 && !hideEmpty && <div className="shot-tl-action" style={{ padding: '8px 4px' }}>No lines yet. Drag in the margin to add one.</div>}
                    <div className="shot-timeline">
                        {sorted.map((l) => {
                            const shot = l.shotId ? shotRows.find((r) => r.id === l.shotId) : undefined;
                            const decided = l.status === 'approved';
                            const off = l.unplaced || l.scriptChanged;
                            const color = sizeColor(l.size);
                            const text = words?.[l.id] || shot?.action || '—';
                            const cls = `shot-timeline-item${l.id === selectedLineId ? ' is-selected-match' : ''}${l.id === hoverLineId ? ' is-hover-linked' : ''}${off ? ' is-out-of-step' : ''}`;
                            return (
                                <div key={l.id} className={cls} data-shot-line={l.id} data-shot-id={l.shotId} data-status={l.status}
                                    role="button" tabIndex={0}
                                    title={`${setupOf(l.setupId)?.label ?? '?'} · ${sizeLabel(l.size)} · ${decided ? 'decided' : 'suggested — click, then Approve'}`}
                                    onMouseEnter={() => enterRow(l)} onMouseLeave={leaveRow} onClick={() => clickRow(l)}
                                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); clickRow(l); } }}>
                                    {off && <span className="shot-tl-oos">{l.unplaced ? 'not on the script yet' : 'script changed'}</span>}
                                    <div className="shot-tl-left">
                                        <span className="shot-tl-number">{setupOf(l.setupId)?.label ?? '?'}</span>
                                        <span className="shot-tl-type" style={{ color }}>{sizeLabel(l.size)}</span>
                                        {!decided && <span className="shot-tl-movement">suggested</span>}
                                    </div>
                                    <div className={`shot-tl-rail is-sized ${decided ? 'is-decided' : 'is-suggested'}`}
                                        style={{ '--shot-rail-color': color } as React.CSSProperties}>
                                        <div className="shot-tl-dot" style={{ background: color }} />
                                    </div>
                                    <div className="shot-tl-right">
                                        <div className="shot-tl-action">{text}</div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
                {subjectChoices && onSetSubjects && setups.length > 0 && (
                    <div className="mx-[14px] mt-3 border-t border-border/40 pt-2 text-xs" data-coverage-subjects="">
                        {[...setups].sort(bySetupOrder).map((s) => (
                            <details key={s.id} className="py-0.5" data-subjects-setup={s.id}>
                                <summary className="cursor-pointer select-none">
                                    <span className="tabular-nums" style={{ color: sizeColor(s.framing) }}>{s.label}</span>
                                    <span className="text-muted-foreground"> On: </span>
                                    <span>{s.subjectIds.length ? s.subjectIds.map(nameOf).join(', ') : 'nobody in particular'}</span>
                                </summary>
                                <div className="mt-1 flex flex-col gap-0.5 pl-2">
                                    {subjectChoices.length === 0 && <span className="text-muted-foreground">No characters in the Story Bible yet.</span>}
                                    {subjectChoices.map((c) => {
                                        const checked = s.subjectIds.includes(c.id);
                                        return (
                                            <label key={c.id} className="flex items-center gap-1.5" data-subject-choice={c.id}>
                                                <input type="checkbox" checked={checked}
                                                    onChange={() => onSetSubjects(s.id, checked ? s.subjectIds.filter((x) => x !== c.id) : [...s.subjectIds, c.id])} />
                                                <span className={c.inScene ? '' : 'text-muted-foreground'}>{c.name}</span>
                                                {c.background && <span className="text-muted-foreground">(background)</span>}
                                            </label>
                                        );
                                    })}
                                </div>
                            </details>
                        ))}
                    </div>
                )}
                {placements && setups.length > 0 && (
                    <div className="mx-[14px] mt-3 border-t border-border/40 pt-2 text-xs" data-coverage-placements="">
                        {[...setups].sort(bySetupOrder).map((s) => {
                            const p = placements[s.id];
                            if (!p) return null;
                            const failed = p instanceof Error;
                            return (
                                <details key={s.id} className="py-0.5" data-placement-setup={s.id}>
                                    <summary className="cursor-pointer select-none">
                                        <span className="tabular-nums" style={{ color: sizeColor(s.framing) }}>{s.label}</span>
                                        <span className="text-muted-foreground"> Placement</span>
                                        {!failed && p.parts.missing.length > 0 && <span className="text-amber-400"> · missing {p.parts.missing.join(', ')}</span>}
                                    </summary>
                                    {failed ? (
                                        <p className="mt-1 text-red-400">Could not describe {s.label}: {p.message}</p>
                                    ) : (
                                        <div className="mt-1">
                                            <p className="whitespace-pre-wrap leading-snug text-foreground/90">{p.text}</p>
                                            {onCopyPlacement && (
                                                <button type="button" className="mt-1 text-muted-foreground underline hover:text-foreground"
                                                    onClick={() => onCopyPlacement(s.id, p.text)}>Copy</button>
                                            )}
                                        </div>
                                    )}
                                </details>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}
