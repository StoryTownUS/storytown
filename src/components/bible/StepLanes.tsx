'use client';

/* previs-2c-steps (owner GO 2026-11-30) — the lanes under the set viewer's play bar: one thin lane per person in their
   colour (names only with Tab, like everywhere), their steps as small blocks with the plain movement name; a slate lane
   for the camera's middle keys; the scrub line crossing all lanes. Click a block = scrub there; drag a block = its new
   time (snapped 0.1 s, ONE Ctrl+Z on release); right-click a person block = the directing box (change / Remove); right-
   click a camera key = Remove (ui/context-menu). Collapsible with one chevron. Shows only: SetViewer passes the SAME
   step-actions functions the AD calls. */

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu';
import { STEP_SNAP_S, WALKS_FAST_WORDS } from '@/lib/set3d/steps';
import './step-lanes.css';

export interface LaneBlock { id: string; atS: number; label: string; fast?: boolean }
export interface PersonLane { id: string; name: string; colour: string; steps: LaneBlock[] }

export interface StepLanesProps {
    lengthS: number;
    t: number;
    people: PersonLane[];
    cameraKeys: { id: string; atS: number }[];
    /** Tab: names on the lanes. */
    names: boolean;
    onScrub: (tS: number) => void;
    onMoveStep: (personId: string, stepId: string, tS: number) => void;
    onStepMenu: (personId: string, stepId: string, at: { x: number; y: number }) => void;
    onMoveKey: (keyId: string, tS: number) => void;
    onRemoveKey: (keyId: string) => void;
}

const snap = (s: number) => Math.round(s / STEP_SNAP_S) * STEP_SNAP_S;

export default function StepLanes(p: StepLanesProps) {
    const [open, setOpen] = useState(true);
    const [drag, setDrag] = useState<{ key: string; t: number } | null>(null);
    const areaRef = useRef<HTMLDivElement>(null);
    const T = p.lengthS > 0 ? p.lengthS : 1;
    const pct = (s: number) => `${(Math.max(0, Math.min(T, s)) / T) * 100}%`;
    const timeAt = (clientX: number) => {
        const r = areaRef.current?.getBoundingClientRect();
        return r && r.width > 0 ? Math.max(0, Math.min(T, ((clientX - r.left) / r.width) * T)) : 0;
    };
    /** A block press: no move = scrub to it; a move = its new time on release (step 1 never moves). */
    const press = (key: string, atS: number, movable: boolean, done: (t: number) => void) => (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        const x0 = e.clientX;
        let moved = false, at = atS;
        const move = (ev: PointerEvent) => {
            if (!movable) return;
            if (Math.abs(ev.clientX - x0) > 3) moved = true;
            if (moved) { at = snap(timeAt(ev.clientX)); setDrag({ key, t: at }); }
        };
        const up = () => {
            window.removeEventListener('pointermove', move);
            setDrag(null);
            if (moved && Math.abs(at - atS) > 1e-6) done(at); else p.onScrub(atS);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up, { once: true });
    };
    const fastAny = p.people.some((l) => l.steps.some((s) => s.fast));
    return (
        <div className={`st-lanes${open ? '' : ' is-shut'}`} data-step-lanes="">
            <Button variant="ghost" size="icon" className="st-lanes__chev" onClick={() => setOpen((v) => !v)} aria-expanded={open}
                aria-label={open ? 'Hide the steps' : 'Show the steps'} title={open ? 'Hide the steps' : 'Show the steps (each person\'s actions over time)'} data-step-lanes-toggle="">
                {open ? '▾' : '▸'}
            </Button>
            {open && (
                <div className="st-lanes__area" ref={areaRef} onPointerDown={(e) => { if (e.button === 0) p.onScrub(snap(timeAt(e.clientX))); }}>
                    {p.people.map((l) => (
                        <div key={l.id} className="st-lanes__lane" style={{ '--lane-c': l.colour } as React.CSSProperties} data-step-lane={l.id} title={l.name}>
                            {p.names && <span className="st-lanes__name">{l.name}</span>}
                            {l.steps.map((s, i) => {
                                const key = `${l.id}|${s.id}`;
                                const at = drag?.key === key ? drag.t : s.atS;
                                const next = l.steps[i + 1]?.atS ?? T;
                                return (
                                    <span key={s.id} className={`st-lanes__block${s.fast ? ' is-fast' : ''}${drag?.key === key ? ' is-drag' : ''}`}
                                        style={{ left: pct(at), width: `calc(${pct(next - at)} - 1px)` }}
                                        title={`${l.name} · ${s.label} · ${s.atS.toFixed(1)} s${s.fast ? ` · ${WALKS_FAST_WORDS}` : ''}${i ? ' (drag = move it; right-click = change / remove)' : ' (right-click = change)'}`}
                                        onPointerDown={press(key, s.atS, i > 0, (t) => p.onMoveStep(l.id, s.id, t))}
                                        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); p.onStepMenu(l.id, s.id, { x: e.clientX, y: e.clientY }); }}
                                        data-step-block={s.id} data-step-at={s.atS}>
                                        {s.fast ? '⚠ ' : ''}{s.label}
                                    </span>
                                );
                            })}
                        </div>
                    ))}
                    <div className="st-lanes__lane is-camera" data-step-lane="camera" title="Camera keys (K adds one at the scrubbed second)">
                        {p.names && <span className="st-lanes__name">camera</span>}
                        {p.cameraKeys.map((k) => {
                            const key = `camera|${k.id}`;
                            return (
                                <ContextMenu key={k.id}>
                                    <ContextMenuTrigger asChild>
                                        <span className={`st-lanes__key${drag?.key === key ? ' is-drag' : ''}`} style={{ left: pct(drag?.key === key ? drag.t : k.atS) }}
                                            title={`Camera key · ${k.atS.toFixed(1)} s (drag = move it; right-click = remove)`}
                                            onPointerDown={press(key, k.atS, true, (t) => p.onMoveKey(k.id, t))} data-camera-key={k.id}>◆</span>
                                    </ContextMenuTrigger>
                                    <ContextMenuContent>
                                        <ContextMenuItem onSelect={() => p.onRemoveKey(k.id)} data-camera-key-remove={k.id}>Remove</ContextMenuItem>
                                    </ContextMenuContent>
                                </ContextMenu>
                            );
                        })}
                    </div>
                    <span className="st-lanes__now" style={{ left: pct(p.t) }} aria-hidden="true" />
                </div>
            )}
            {open && fastAny && <span className="st-lanes__warn" data-step-fast="">⚠ {WALKS_FAST_WORDS}</span>}
        </div>
    );
}
