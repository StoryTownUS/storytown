'use client';
import Link from 'next/link';
import { beginPageSwitch } from '@/components/ui/page-loader-store';

/* ═══════════════════════════════════════════════════════════════
   STEP 3 (owner 2026-11-16) — Coverage's script column = the scene's TECHNICAL SCRIPT, not the screenplay.
   "A more simplified, more direct director's technical script… each line as a possibility of coverage."
     · numbered lines 1…n, one idea each (dividers = a quiet unnumbered row, never a shot); dialogue = SPEAKER (the
       Bible name, a link to the card) + the words; a quiet "who's here" strip ONLY where presence changes
     · the coverage lines stay in the margin: each shot draws its line down the lines it covers (colour = size,
       always solid); hover a line ↔ its shot lights (coverage-hover.ts); click a margin line = pick the shot
     · select lines (click / Shift+click / drag — whole lines only) → right-click: New shot over these lines ·
       Add an insert on this line · Split / Merge a shot · Edit / Split / Join / Who's here / Remove the line
     · double-click a line = edit its words (Enter saves, Esc cancels, ONE Ctrl+Z)
     · S24: each dialogue line has "Read" + its read takes (LineReadControl); "Read the whole scene" on top
   Every change calls tech-line-actions.ts — the SAME functions as the AD tools. Same frame/classes as Write's page.
   ═══════════════════════════════════════════════════════════════ */

import React, { useMemo, useRef, useState } from 'react';
import type { BibleEntity, PlaceRelation, ShotRow, TechLine, TechPresence, TechStaging } from '@/lib/schema';
import {
    ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem, ContextMenuSeparator,
    ContextMenuSub, ContextMenuSubTrigger, ContextMenuSubContent,
} from '@/components/ui/context-menu';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { askConfirm } from '@/components/ui/confirm-host';
import { useBibleViewStore } from '@/stores/bible-view-store';
import {
    PRESENCE_CHOICES, castOfLines, linesOfShot, nameOfIn, presenceStrip, techMargin, techNumbers, techRange,
} from '@/lib/technical-script/tech-lines';
import { DOES_CHOICES, placeWordsOf } from '@/lib/technical-script/staging';
import { techLinesFromDom, linePointOf } from './script-selection';
import {
    addInsertOnLine, editTechLine, joinTechLineWithNext, mergeShotWithNext, newShotOverLines, removeTechLine,
    setStagingOnLine, setWhoIsOnLine, splitShotAtLine, splitTechLine,
} from './tech-line-actions';
import { readSceneCoverage } from './coverage-actions';
import { LineReadControl, SceneReadsButton } from './LineReadControl';

/* The same margin geometry as the screenplay page (CoveragePage): lines live in .spe-page's 144px left padding. */
const LEFT = 144;
const MARGIN_GAP = 18;
const MARGIN_ROOM = LEFT - MARGIN_GAP - 14;

export interface TechScriptProps {
    sceneId: string;
    techLines: TechLine[];
    /** This scene's shot rows. */
    rows: ShotRow[];
    bible: BibleEntity[];
    /** Step 3b: id → the name the read gave (a card missing from the Bible still shows its name). */
    techNames?: Record<string, string>;
    shotNames: ReadonlyMap<string, string>;
    /** Per shot: its size colour — the shot list's own marks. */
    marks: Readonly<Record<string, { color: string }>>;
    /** The shot whose lines light up (hovered, else picked). */
    litShotId: string | null;
    selectedShotId: string | null;
    /** Lines whose screenplay words changed since the read. */
    changed: readonly string[];
    zoom?: number;
    onHoverLine: (techLineId: string | null) => void;
    onHoverShot: (shotId: string | null) => void;
    onPickShot: (shotId: string) => void;
    /** Every change goes through the page's run (error on the page + the Bell). */
    run: (what: string, fn: () => void) => void;
    onReread: () => void;
    /** Tests: open with these lines selected. */
    initialSelection?: string[];
}

export default function TechScriptColumn(p: TechScriptProps) {
    const { techLines, rows } = p;
    const numbers = useMemo(() => techNumbers(techLines), [techLines]);
    const margin = useMemo(() => techMargin(rows, techLines), [rows, techLines]);
    const nameOf = useMemo(() => nameOfIn(p.bible, p.techNames), [p.bible, p.techNames]);
    const [sel, setSel] = useState<string[]>(p.initialSelection ?? []);
    const anchor = useRef<string | null>(null);
    const [editing, setEditing] = useState<string | null>(null);
    const [menuAt, setMenuAt] = useState<{ lineId: string; offset: number } | null>(null);
    const colW = Math.max(5, Math.min(12, Math.floor(MARGIN_ROOM / Math.max(1, margin.columnCount))));
    const lit = new Set(p.litShotId ? linesOfShot(rows.find((r) => r.id === p.litShotId) ?? {}) : []);

    const pickFromDom = () => {
        const ids = techLinesFromDom(typeof window === 'undefined' ? null : window.getSelection(), techLines);
        if (ids.length) { setSel(ids); anchor.current = ids[0]; }
        return ids.length > 0;
    };
    const clickLine = (id: string, shift: boolean) => {
        if (pickFromDom()) return;
        if (shift && anchor.current) { setSel(techRange(techLines, anchor.current, id)); return; }
        anchor.current = id;
        setSel(techRange(techLines, id, id));
    };
    const onMenuPoint = (e: React.MouseEvent) => {
        const doc = e.currentTarget.ownerDocument as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
        const cp = doc.caretPositionFromPoint?.(e.clientX, e.clientY);
        const id = (e.target as HTMLElement).closest?.('[data-line-id]')?.getAttribute('data-line-id') ?? null;
        const at = cp ? linePointOf(cp.offsetNode, cp.offset) : null;
        if (!id) { setMenuAt(null); return; }
        setMenuAt({ lineId: id, offset: at?.lineId === id ? at.offset : 0 });
        if (!pickFromDom() && !sel.includes(id)) { anchor.current = id; setSel(techRange(techLines, id, id)); }
    };

    const menuLine = menuAt ? techLines.find((t) => t.id === menuAt.lineId) ?? null : null;
    const shotsOnMenuLine = menuLine ? rows.filter((r) => linesOfShot(r).includes(menuLine.id)) : [];
    const shotName = (id: string) => p.shotNames.get(id) ?? 'this shot';
    const selWords = sel.length === 1 ? `line ${numbers.get(sel[0])}` : sel.length ? `lines ${numbers.get(sel[0])}–${numbers.get(sel[sel.length - 1])}` : '';
    const people = useMemo(() => {
        const inScene = new Set(techLines.flatMap((t) => [...Object.keys(t.presence), ...(t.speaker ? [t.speaker] : [])]));
        const chars = p.bible.filter((e) => e.type === 'character');
        return [...chars.filter((c) => inScene.has(c.id)), ...chars.filter((c) => !inScene.has(c.id))];
    }, [techLines, p.bible]);

    const removeLine = async (lineId: string) => {
        const n = numbers.get(lineId);
        const on = rows.filter((r) => linesOfShot(r).includes(lineId)).map((r) => shotName(r.id));
        const yes = await askConfirm({
            title: `Remove ${n ? `line ${n}` : 'the divider'}?`,
            message: `It leaves the technical script (the screenplay in Write is not changed).${on.length ? ` Its shots (${on.join(', ')}) move to the line before — no shot is deleted.` : ''}`,
            okLabel: 'Remove', danger: true,
        });
        if (yes) p.run('Could not remove the line', () => { removeTechLine(p.sceneId, lineId); setSel([]); });
    };

    const saveEdit = (lineId: string, text: string) => {
        p.run('Could not save the line', () => { editTechLine(p.sceneId, lineId, text); });
        setEditing(null);
    };

    let prev: TechLine | null = null;
    const page = (
        <div className="spe-pages-wrapper" style={p.zoom && p.zoom !== 1 ? { zoom: p.zoom } : undefined}>
            <div className="spe-page" data-tech-script="" style={{ position: 'relative', height: 'auto', overflow: 'visible' }}
                onMouseUp={() => { pickFromDom(); }} onMouseLeave={() => p.onHoverLine(null)}>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}><SceneReadsButton sceneId={p.sceneId} /></div>
                {p.changed.length > 0 && (
                    <div className="spe-tech-banner" data-tech-changed="">
                        <span>The script changed here since it was read.</span>
                        <Button variant="outline" size="sm" onClick={p.onReread}>Re-read this scene</Button>
                    </div>
                )}
                {techLines.map((t, row) => {
                    const n = numbers.get(t.id);
                    const lines = Object.entries(margin.span).filter(([, s]) => row >= s.from && row <= s.to).map(([id, s]) => {
                        const col = margin.column[id];
                        const mk = p.marks[id] ?? { color: '#9ca3af' };
                        const on = p.litShotId === id || p.selectedShotId === id;
                        return (
                            <div key={id} data-tech-shot={id}
                                title={`${shotName(id)} — click to pick this shot`}
                                onMouseEnter={(e) => { e.stopPropagation(); p.onHoverShot(id); }}
                                onClick={(e) => { e.stopPropagation(); p.onPickShot(id); }}
                                style={{ position: 'absolute', left: -MARGIN_GAP - (col + 1) * colW, width: colW, top: row === s.from ? 4 : 0, bottom: 0, cursor: 'pointer', zIndex: 1, userSelect: 'none' }}>
                                <div style={{ position: 'absolute', left: Math.floor(colW / 2) - 1, top: 0, bottom: 0, borderLeft: `${on ? 3 : 2}px solid ${mk.color}` }} />
                                {row === s.from && <span style={{ position: 'absolute', top: -12, left: 0, fontSize: 9, lineHeight: 1, color: mk.color, fontFamily: 'var(--font-sans)', whiteSpace: 'nowrap' }}>{shotName(id)}</span>}
                            </div>
                        );
                    });
                    if (t.kind === 'divider') {
                        return (
                            <div key={t.id} data-line-id={t.id} data-tech-divider="" className="spe-line spe-tech-divider">
                                {lines}<span className="spe-line-text">{t.text}</span>
                            </div>
                        );
                    }
                    const strip = presenceStrip(prev, t, nameOf);
                    prev = t;
                    const check = rows.filter((r) => r.screenplaySyncStatus === 'needs_review' && linesOfShot(r)[0] === t.id).map((r) => shotName(r.id));
                    return (
                        <div key={t.id} data-line-id={t.id} data-tech-line={n} data-kind={t.kind}
                            className={`spe-line spe-tech-line spe-tech-hang${sel.includes(t.id) ? ' is-selected' : ''}`}
                            onMouseEnter={() => p.onHoverLine(t.id)}
                            onClick={(e) => clickLine(t.id, e.shiftKey)}
                            onDoubleClick={() => { window.getSelection()?.removeAllRanges(); setEditing(t.id); }}>
                            {lines}
                            <span className="spe-tech-num">{n}</span>
                            {t.kind === 'dialogue' && t.speaker && (
                                <Link className="spe-tech-speaker" href="/bible" title={`Open ${nameOf(t.speaker)}'s card in the Story Bible`}
                                    onClick={() => { useBibleViewStore.getState().openCard(t.speaker!); beginPageSwitch('/bible'); }}>{nameOf(t.speaker)}</Link>
                            )}
                            {editing === t.id ? (
                                <Input size="xs" autoFocus defaultValue={t.text} aria-label={`Line ${n}`} data-tech-edit=""
                                    className="inline-flex w-[calc(100%-3em)]"
                                    onClick={(e) => e.stopPropagation()}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') { e.preventDefault(); saveEdit(t.id, (e.target as HTMLInputElement).value); }
                                        if (e.key === 'Escape') { e.preventDefault(); setEditing(null); }
                                    }}
                                    onBlur={() => setEditing(null)} />
                            ) : (
                                <span className={`spe-line-text${lit.has(t.id) ? ' spe-shot-words' : ''}`}>{t.text}</span>
                            )}
                            {t.kind === 'dialogue' && <LineReadControl line={t} />}
                            {strip && <div className="spe-tech-who" data-tech-who="">{strip}</div>}
                            {check.length > 0 && <div className="spe-tech-who" data-tech-check="">Check this shot: {check.join(', ')} (its line changed in the re-read)</div>}
                        </div>
                    );
                })}
            </div>
        </div>
    );

    const sc = p.sceneId;
    /** Step 5: "Where" (a thing of this room ▸ in / on / by it…) and "How", for someone in the room on this line. */
    const stagingMenus = (t: TechLine, personId: string) => {
        const now = t.staging?.find((s) => s.who === personId);
        const plan = readSceneCoverage(sc)?.floorPlan;
        const pieces = [...new Set((plan?.pieces ?? []).map((x) => x.name))], openings = [...new Set((plan?.openings ?? []).map((x) => x.name))];
        const things = [...new Set([...pieces, ...openings, ...(now?.place ? [now.place.noun] : [])])];
        const set = (next: Pick<TechStaging, 'does' | 'place'>) => p.run('Could not change where they are on the line', () => { setStagingOnLine(sc, t.id, personId, next); });
        const relations = (noun: string): PlaceRelation[] => (openings.includes(noun) ? ['at', 'beside', 'behind', 'through'] : ['in', 'on', 'at', 'beside', 'behind', 'under']);
        return (
            <>
                <ContextMenuSeparator />
                <ContextMenuSub>
                    <ContextMenuSubTrigger>{now?.place ? `Where · ${placeWordsOf(now.place)}` : 'Where'}</ContextMenuSubTrigger>
                    <ContextMenuSubContent className="w-48">
                        {things.map((noun) => (
                            <ContextMenuSub key={noun}>
                                <ContextMenuSubTrigger>{noun}</ContextMenuSubTrigger>
                                <ContextMenuSubContent className="w-48">
                                    {relations(noun).map((relation) => (
                                        <ContextMenuItem key={relation} disabled={now?.place?.noun === noun && now.place.relation === relation}
                                            onSelect={() => set({ ...(now?.does ? { does: now.does } : {}), place: { noun, relation } })}>{placeWordsOf({ noun, relation })}</ContextMenuItem>
                                    ))}
                                </ContextMenuSubContent>
                            </ContextMenuSub>
                        ))}
                        <ContextMenuItem disabled={!now?.place} onSelect={() => set(now?.does ? { does: now.does } : {})}>Not said</ContextMenuItem>
                    </ContextMenuSubContent>
                </ContextMenuSub>
                <ContextMenuSub>
                    <ContextMenuSubTrigger>{now?.does ? `How · ${DOES_CHOICES.find((x) => x.id === now.does)?.label}` : 'How'}</ContextMenuSubTrigger>
                    <ContextMenuSubContent className="w-48">
                        {[...DOES_CHOICES, { id: undefined, label: 'Not said' }].map((ch) => (
                            <ContextMenuItem key={ch.label} disabled={now?.does === ch.id}
                                onSelect={() => set({ ...(ch.id ? { does: ch.id } : {}), ...(now?.place ? { place: now.place } : {}) })}>{ch.label}</ContextMenuItem>
                        ))}
                    </ContextMenuSubContent>
                </ContextMenuSub>
            </>
        );
    };
    return (
        <ContextMenu>
            <ContextMenuTrigger asChild>
                <div data-tech-column="" onContextMenuCapture={onMenuPoint}>{page}</div>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-60" data-tech-menu="">
                <ContextMenuItem disabled={!sel.length} onSelect={() => p.run('Could not make the shot', () => { const { shot } = newShotOverLines(sc, sel); p.onPickShot(shot.id); })}>
                    New shot over {selWords || 'these lines'}
                </ContextMenuItem>
                <ContextMenuItem disabled={sel.length !== 1} title={sel.length !== 1 ? 'Pick one line for an insert' : undefined}
                    onSelect={() => p.run('Could not add the insert', () => { const { shot } = addInsertOnLine(sc, sel[0]); p.onPickShot(shot.id); })}>
                    Add an insert on this line
                </ContextMenuItem>
                {menuLine && menuLine.kind !== 'divider' && shotsOnMenuLine.map((r) => {
                    const own = linesOfShot(r);
                    return (
                        <React.Fragment key={r.id}>
                            {own.length > 1 && own[0] !== menuLine.id && (
                                <ContextMenuItem onSelect={() => p.run(`Could not split ${shotName(r.id)}`, () => { splitShotAtLine(r.id, menuLine.id); })}>
                                    Split {shotName(r.id)} at this line
                                </ContextMenuItem>
                            )}
                            <ContextMenuItem onSelect={() => p.run(`Could not merge ${shotName(r.id)}`, () => { mergeShotWithNext(r.id); })}>
                                Merge {shotName(r.id)} with the next shot
                            </ContextMenuItem>
                        </React.Fragment>
                    );
                })}
                {menuLine && menuLine.kind !== 'divider' && (
                    <>
                        <ContextMenuSeparator />
                        <ContextMenuItem onSelect={() => setEditing(menuLine.id)}>Edit this line</ContextMenuItem>
                        <ContextMenuItem onSelect={() => p.run('Could not split the line', () => { splitTechLine(sc, menuLine.id, menuAt?.offset ?? 0); })}>Split line here</ContextMenuItem>
                        <ContextMenuItem onSelect={() => p.run('Could not join the lines', () => { joinTechLineWithNext(sc, menuLine.id); })}>Join with next line</ContextMenuItem>
                        <ContextMenuSub>
                            <ContextMenuSubTrigger>Who&apos;s here</ContextMenuSubTrigger>
                            <ContextMenuSubContent className="w-56">
                                {people.map((c) => (
                                    <ContextMenuSub key={c.id}>
                                        <ContextMenuSubTrigger>{c.name}{menuLine.presence[c.id] ? ` · ${PRESENCE_CHOICES.find((x) => x.id === menuLine.presence[c.id])?.label}` : ''}</ContextMenuSubTrigger>
                                        <ContextMenuSubContent className="w-48">
                                            {[...PRESENCE_CHOICES, { id: null as TechPresence | null, label: 'Not on this line' }].map((ch) => (
                                                <ContextMenuItem key={String(ch.id)} disabled={(menuLine.presence[c.id] ?? null) === ch.id}
                                                    onSelect={() => p.run('Could not change who is on the line', () => { setWhoIsOnLine(sc, menuLine.id, c.id, ch.id); })}>
                                                    {ch.label}
                                                </ContextMenuItem>
                                            ))}
                                            {castOfLines([menuLine]).includes(c.id) && stagingMenus(menuLine, c.id)}
                                        </ContextMenuSubContent>
                                    </ContextMenuSub>
                                ))}
                            </ContextMenuSubContent>
                        </ContextMenuSub>
                    </>
                )}
                {menuLine && (
                    <>
                        <ContextMenuSeparator />
                        <ContextMenuItem variant="destructive" onSelect={() => { void removeLine(menuLine.id); }}>Remove this line…</ContextMenuItem>
                    </>
                )}
            </ContextMenuContent>
        </ContextMenu>
    );
}
