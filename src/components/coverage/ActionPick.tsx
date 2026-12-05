'use client';
/* ═══════════════════════════════════════════════════════════════
   previs-1-movements (owner GO 2026-11-29) — a person's ONE Action in a shot; previs-2b (owner GO 2026-11-30) made it
   the DIRECTING BOX: right-click a person (3D room AND 2D Blocking) → a small type-to-search box at the cursor
   ("Type an action… (sit, walk, eat, swim)"): every movement by name + screenplay words + group (lib/set3d/direct-rows,
   cmdk's own scorer), best first, ↑ ↓ Enter, click; Esc / a click outside closes; empty = the host's direction
   commands + the 8 common movements. Built on the shared ui/command (shadcn's, verbatim — cmdk, MIT).
     DirectBox     the box (portal, fixed at the cursor, the ONE MENU LOOK surface .st-ctx). A movement = setShotPersonAction
                   (the AD's setPersonAction door too), ONE Ctrl+Z step; a command row → the host's onCommand(id).
     ActionPick    the person card's Action row: the current pick as a word ▾ — a click opens the same box.
   Shows the plain name only (no prices, no new panel).
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useProjectStore } from '@/stores/project-store';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Button } from '@/components/ui/button';
import { appToast } from '@/hooks/use-app-toast';
import { personMovement } from '@/lib/set3d/movements';
import { directRows, rankDirectRows, type DirectCommand } from '@/lib/set3d/direct-rows';
import { setShotPersonAction, shotPersonAction } from './dance-actions';
import './direct-box.css';

export const DIRECT_BOX_PLACEHOLDER = 'Type an action… (sit, walk, eat, swim)';
const BOX_W = 260, BOX_H = 330;

export interface DirectBoxProps {
    sceneId: string; lineId: string; personId: string;
    /** Screen point (clientX / clientY) the box opens at; kept inside the window. */
    at: { x: number; y: number };
    /** The host's direction rows (shown at the top when empty, and when they match the typing). */
    commands?: readonly DirectCommand[];
    /** false = commands only (e.g. the walk shape step after "Walk to…"). */
    movements?: boolean;
    placeholder?: string;
    onCommand?: (id: string) => void;
    /** previs-2c-steps: a movement pick goes here instead (a step at the scrubbed second / a lane block's change). */
    onMovement?: (movementId: string) => void;
    /** previs-2c-steps: the ✓ row (a lane block's own movement); absent = the person's Action. */
    nowId?: string;
    onClose: () => void;
}

export function DirectBox({ sceneId, lineId, personId, at, commands = [], movements = true, placeholder = DIRECT_BOX_PLACEHOLDER, onCommand, onMovement, nowId, onClose }: DirectBoxProps) {
    const [q, setQ] = useState('');
    const boxRef = useRef<HTMLDivElement>(null);
    const cov = useProjectStore((s) => s.project?.coverage?.[sceneId]);
    const now = nowId ? { id: nowId } : cov ? shotPersonAction(sceneId, lineId, personId) : personMovement(undefined, false);
    const rows = useMemo(() => directRows(commands).filter((r) => movements || r.kind === 'command'), [commands, movements]);
    const shown = rankDirectRows(rows, q);
    const closeRef = useRef(onClose);
    closeRef.current = onClose;
    // a press anywhere outside closes (capture: the room's own press handlers never see it first)
    useEffect(() => {
        const down = (e: PointerEvent) => { if (!boxRef.current?.contains(e.target as Node)) closeRef.current(); };
        window.addEventListener('pointerdown', down, true);
        return () => window.removeEventListener('pointerdown', down, true);
    }, []);
    const pick = (key: string) => {
        const r = rows.find((x) => x.key.toLowerCase() === key.toLowerCase()); // cmdk hands back the item's value
        if (!r) return;
        onClose();
        if (r.kind === 'command') { onCommand?.(r.id); return; }
        if (onMovement) { onMovement(r.id); return; }
        pickAction(sceneId, lineId, personId, r.id);
    };
    if (typeof document === 'undefined') return null;
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280, h = typeof window !== 'undefined' ? window.innerHeight : 800;
    const left = Math.max(4, Math.min(at.x, w - BOX_W - 4)), top = Math.max(4, Math.min(at.y, h - BOX_H - 4));
    return createPortal(
        <div ref={boxRef} className="direct-box" style={{ left, top, width: BOX_W }} data-direct-box={personId}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}
            // a portal still bubbles through the React tree: the host's own press / click handlers must not see the box
            onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}>
            <Command shouldFilter={false} className="st-ctx" label="Direct this person">
                <CommandInput autoFocus placeholder={placeholder} value={q} onValueChange={setQ} data-direct-input="" />
                <CommandList>
                    <CommandEmpty>Nothing fits — try another word.</CommandEmpty>
                    {shown.map((r) => (
                        <CommandItem key={r.key} value={r.key} onSelect={pick} className="st-ctx-item" data-direct-row={r.key}>
                            <span className="direct-box__name">{r.label}{r.kind === 'movement' && r.id === now.id ? ' ✓' : ''}</span>
                            <span className="direct-box__group">{r.group}</span>
                        </CommandItem>
                    ))}
                </CommandList>
            </Command>
        </div>,
        document.body,
    );
}

/** THE pick (the box AND the card row): one Ctrl+Z step, loud on a refusal. */
function pickAction(sceneId: string, lineId: string, personId: string, id: string) {
    try { setShotPersonAction(sceneId, lineId, personId, id); } catch (err) {
        appToast.error('The action did not change.', err instanceof Error ? err.message : String(err), 'Blocking');
    }
}

/** The person card's Action row: the current pick as plain words ▾; a click opens the directing box (movements only). */
export default function ActionPick({ sceneId, lineId, personId }: { sceneId: string; lineId: string; personId: string }) {
    const [open, setOpen] = useState<{ x: number; y: number } | null>(null);
    const cov = useProjectStore((s) => s.project?.coverage?.[sceneId]);
    const now = cov ? shotPersonAction(sceneId, lineId, personId) : personMovement(undefined, false);
    return (
        <span className="flex items-center gap-1" data-action-pick={personId}>
            <Button variant="text" size="sm" className="h-5 px-1 text-[11px]" aria-label="Action" data-action-value={now.id}
                onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setOpen({ x: r.left, y: r.bottom + 2 }); }}>
                {now.name} ▾
            </Button>
            {open && <DirectBox sceneId={sceneId} lineId={lineId} personId={personId} at={open} onClose={() => setOpen(null)} />}
        </span>
    );
}

