'use client';
/* What is wired into each shot card on the Muybridge canvas, + its number in the film.
   Written by the canvas (MuybridgeNodeGraph resolves wires → pictures / words),
   read by the shot card AND the Properties panel (SegmentSettings), which share the controls.
   Not saved — it's rebuilt from the canvas wiring every time.
   NOTE: the CHAIN is gone (owner t_2f9dcdbe). A shot never starts on the previous shot's
   last frame. Old saved projects may still carry `chained` / `chainFrom` in their wiring —
   this store has no field for them, so they are simply ignored on load (no crash). Frames
   travel as PICTURE cards instead ("Export first/last frame"). */
import { create } from 'zustand';
import type { CableRef } from '@/components/vpb/canvas-cables';

export interface SegmentWiredInfo {
    number?: number;
    /** the shot's NAME (1A / 2C-2 / A, B…) — unique; shown on the card, Properties and the timeline box */
    label?: string;
    wiredStart?: string;
    wiredEnd?: string;
    wiredDirection?: string[];
    /** Job 4: Story Bible / camera cables into the shot — ids only, read at run time (canvas-cables applyCables). */
    cables?: CableRef[];
}

interface WiredState {
    byId: Record<string, SegmentWiredInfo>;
    set: (id: string, info: SegmentWiredInfo) => void;
    /** open-speed (2026-11-13): the canvas wiring pass — ALL shots in ONE store write, unchanged ones skipped
     *  (one `set` per shot copied `byId` and woke every card 1000× on a 1000-shot film). */
    setMany: (list: [string, SegmentWiredInfo][]) => void;
}

/**
 * Keep only the LIVE wiring fields, dropping anything else — notably the removed `chained` /
 * `chainFrom` that old saved projects may still carry in their stored extras. An old project
 * therefore loads cleanly (the dead fields are dropped, never crash, never read back).
 */
export function scrubWiredInfo(raw: unknown): SegmentWiredInfo {
    if (!raw || typeof raw !== 'object') return {};
    const o = raw as Record<string, unknown>;
    const out: SegmentWiredInfo = {};
    if (typeof o.number === 'number') out.number = o.number;
    if (typeof o.label === 'string') out.label = o.label;
    if (typeof o.wiredStart === 'string') out.wiredStart = o.wiredStart;
    if (typeof o.wiredEnd === 'string') out.wiredEnd = o.wiredEnd;
    if (Array.isArray(o.wiredDirection)) out.wiredDirection = o.wiredDirection.filter((d): d is string => typeof d === 'string');
    if (Array.isArray(o.cables)) out.cables = o.cables.filter((c): c is CableRef => !!c && typeof c === 'object' && ((c as CableRef).kind === 'bible' || (c as CableRef).kind === 'camera' || (c as CableRef).kind === 'previs'));
    return out;
}

export const useSegmentWired = create<WiredState>((set) => ({
    byId: {},
    set: (id, info) => set((s) => ({ byId: { ...s.byId, [id]: scrubWiredInfo(info) } })),
    setMany: (list) => set((s) => {
        let next: Record<string, SegmentWiredInfo> | null = null;
        for (const [id, info] of list) {
            const v = scrubWiredInfo(info);
            if (JSON.stringify(s.byId[id]) === JSON.stringify(v)) continue; // ponytail: tiny objects, key order fixed by scrub
            (next ??= { ...s.byId })[id] = v;
        }
        return next ? { byId: next } : s;
    }),
}));
