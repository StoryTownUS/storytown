'use client';

/* ═══════════════════════════════════════════════════════════════
   STEP 2 item 8 — the right-click menu on every shot row (Write's shot list AND Coverage's: the same
   ShotListPanel row). The app's own menu look (vpb/ltx/menu-rows — the rows StoryTownMenuItems uses, in
   `.st-menu`); never the browser's menu. Items: Size ▸, In frame ▸, Move ▸, Link to next shot, Show on
   script, Duplicate, Delete. Every item calls the SAME function as its button and its AD tool:
     Size / In frame / Move → setShotCamera (the camera card's pull-downs, AD setShotCamera)
     Link to next shot      → linkShotRowToNext (AD linkShotToNextShot uses linkShotToNext, same step)
     Duplicate / Delete     → duplicateShot / deleteShot (the row ×, the Delete key, AD duplicateShot/deleteShot)
     Show on script         → the row's own click (scroll the script to its words)
   A ▸ item opens its choices in place, one at a time (a fly-out gets clipped on a laptop screen).
   ═══════════════════════════════════════════════════════════════ */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ShotRow } from '@/lib/schema';
import { cameraRows, chosenValue, rowChoices, type CameraRowId } from '@/lib/coverage/camera-card';
import { Row, Line } from '@/components/vpb/ltx/menu-rows';
import { iconly } from '@/components/icons/iconly-component';
import { setShotCamera } from './camera-actions';
import { deleteShot, duplicateShot, linkShotRowToNext } from './shot-row-actions';

const CameraIcon = iconly('camera'), FrameIcon = iconly('characters'), MoveIcon = iconly('motion');
const LinkIcon = iconly('link'), RevealIcon = iconly('reveal'), DupIcon = iconly('menuDuplicate'), TrashIcon = iconly('trash');

export interface ShotMenuChoice { value: string; label: string; on: boolean }
export interface ShotMenuItem {
    id: 'lens' | 'size' | 'inFrame' | 'move' | 'linkNext' | 'blockTogether' | 'showOnScript' | 'duplicate' | 'delete';
    label: string;
    danger?: boolean;
    /** ▸ items: the choices (pick one = run(value)). */
    choices?: ShotMenuChoice[];
    run: (value?: string) => unknown;
}

export interface ShotMenuDoors {
    /** Scroll the script to this shot's words (the row's click). */
    showOnScript: () => void;
    /** Delete through the list's own door (the row × uses the same). Default deleteShot. */
    remove?: (shotId: string) => unknown;
    /** STEP 6 (Coverage only): several shots on one blocking diagram — sequence-actions blockTogetherFromMenu
     *  (the AD's blockShotsTogether calls the same module). Absent = the item is not shown (Write). */
    blockTogether?: () => unknown;
}

/** The menu's items for one shot — pure list, each `run` = the same function as the button / AD door. */
export function shotRowMenuItems(shot: ShotRow, doors: ShotMenuDoors): ShotMenuItem[] {
    const rows = cameraRows('advanced');   // t_0f8c7b74: no Simple/Advanced — every row
    const sub = (id: CameraRowId, label: string): ShotMenuItem => {
        const row = rows.find((r) => r.id === id)!;
        const on = chosenValue(shot, id, 'advanced');
        return {
            id: id as ShotMenuItem['id'], label: `${label} ▸`,
            choices: rowChoices(row, shot).map((c) => ({ value: c.value, label: c.label, on: c.value === on })),
            run: (value?: string) => {
                if (!value) throw new Error(`Pick a ${label.toLowerCase()}.`);
                return setShotCamera(shot.id, { [id]: value });
            },
        };
    };
    // t_d80c22d5: the card's order — Lens first (t_0f8c7b74: In frame always, no Simple/Advanced)
    return [
        sub('lens', 'Lens'),
        sub('size', 'Size'),
        sub('inFrame', 'In frame'),
        sub('move', 'Move'),
        { id: 'linkNext', label: 'Link to next shot', run: () => linkShotRowToNext(shot.id) },
        ...(doors.blockTogether ? [{ id: 'blockTogether' as const, label: 'Block together', run: () => doors.blockTogether!() }] : []),
        { id: 'showOnScript', label: 'Show on script', run: () => doors.showOnScript() },
        { id: 'duplicate', label: 'Duplicate', run: () => duplicateShot(shot.id) },
        { id: 'delete', label: 'Delete', danger: true, run: () => (doors.remove ? doors.remove(shot.id) : deleteShot(shot.id)) },
    ];
}

const ICON: Record<ShotMenuItem['id'], React.ComponentType<{ className?: string }>> = {
    lens: CameraIcon, size: CameraIcon, inFrame: FrameIcon, move: MoveIcon, linkNext: LinkIcon, blockTogether: FrameIcon, showOnScript: RevealIcon, duplicate: DupIcon, delete: TrashIcon,
};

interface Props {
    shot: ShotRow;
    x: number;
    y: number;
    doors: ShotMenuDoors;
    close: () => void;
    /** A failed item says why, in plain words (never a silent no-op). */
    onError: (message: string) => void;
}

/** Keep a menu of size w×h, opened at (x, y), inside a vw×vh window (4px margin). Pure. */
export function clampMenuPos(x: number, y: number, w: number, h: number, vw: number, vh: number): { left: number; top: number } {
    return { left: Math.max(4, Math.min(x, vw - w - 4)), top: Math.max(4, Math.min(y, vh - h - 4)) };
}

/** STEP 2b: the menu portals to <body>. The shot list sits in `.spe-navigator`, which has a CSS transform —
 *  a transformed ancestor is the containing block for `position: fixed`, so an in-place menu opened far off screen. */
export function menuPortalTarget(): HTMLElement | null {
    return typeof document !== 'undefined' ? document.body : null;
}

export default function ShotRowMenu({ shot, x, y, doors, close, onError }: Props) {
    const ref = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState<string | null>(null);
    const [pos, setPos] = useState({ left: x, top: y });
    // keep the menu on screen (1536×864)
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        setPos(clampMenuPos(x, y, r.width, r.height, window.innerWidth, window.innerHeight));
    }, [x, y, open]);
    // Esc / a press outside closes — never changes anything
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
        const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
        document.addEventListener('keydown', onKey, true);
        document.addEventListener('mousedown', onDown);
        return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('mousedown', onDown); };
    }, [close]);

    const fire = (item: ShotMenuItem, value?: string) => {
        close();
        try { item.run(value); }
        catch (err) { onError(err instanceof Error ? err.message : String(err)); }
    };
    const items = shotRowMenuItems(shot, doors);
    const menu = (
        <div ref={ref} className="st-menu st-ctx fixed py-1.5 z-[80] min-w-[200px] max-h-[80vh] overflow-y-auto"
            style={{ left: pos.left, top: pos.top }} data-shot-menu={shot.id} role="menu"
            onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}>
            {items.map((item) => (
                <React.Fragment key={item.id}>
                    {(item.id === 'linkNext' || item.id === 'delete') && <Line />}
                    <div data-shot-menu-item={item.id}>
                        <Row icon={ICON[item.id]} label={item.label} danger={item.danger}
                            onClick={() => (item.choices ? setOpen(open === item.id ? null : item.id) : fire(item))} />
                    </div>
                    {item.choices && open === item.id && (
                        <div className="pl-6" data-shot-menu-choices={item.id}>
                            {item.choices.map((c) => (
                                <button key={c.value} type="button" className={`w-full text-left px-3 py-1 ${c.on ? 'text-zinc-100' : 'text-zinc-400'}`}
                                    onClick={() => (c.on ? close() : fire(item, c.value))}>
                                    {c.on ? '✓ ' : ''}{c.label}
                                </button>
                            ))}
                        </div>
                    )}
                </React.Fragment>
            ))}
        </div>
    );
    const target = menuPortalTarget();
    return target ? createPortal(menu, target) : menu;
}
