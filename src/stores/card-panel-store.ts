import { create } from 'zustand';

/* PROPERTIES = ONE place for EVERY card (owner GO 2026-11-14). WHICH canvas card the Properties bar shows.
   - single click selects a card → `show(node)`: the panel FOLLOWS (never opens by itself);
   - double-click on any card / the shot's own doors (job list, timeline, the AD's showShot) → `show(node, true)`:
     the panel follows AND opens (`openSeq` bumps; VideoEditor opens the bar on each bump).
   Shots/sounds keep using `useSegments.openId` for their SegmentSettings (the AD reads it as the open shot);
   every other kind is drawn by `CardPanelHost` (vpb/CardPanel.tsx) into `slot`. Identity by node id. */
export interface PanelNode { id: string; type: string }

interface CardPanelState {
    node: PanelNode | null;
    /** bumps on every "open the panel" ask */
    openSeq: number;
    /** the Properties bar's body element (VideoEditor) — CardPanelHost portals into it */
    slot: HTMLElement | null;
    show: (node: PanelNode | null, open?: boolean) => void;
    setSlot: (el: HTMLElement | null) => void;
}

export const useCardPanel = create<CardPanelState>((set) => ({
    node: null,
    openSeq: 0,
    slot: null,
    show: (node, open) => set((s) => ({
        node: node && s.node?.id === node.id && s.node.type === node.type ? s.node : node,
        openSeq: open ? s.openSeq + 1 : s.openSeq,
    })),
    setSlot: (el) => set((s) => (s.slot === el ? s : { slot: el })),
}));

/** Shift+5 toggles the Properties bar (Premiere's own key for Effect Controls; free in our keymap). */
export const PROPERTIES_KEY_LABEL = 'Shift+5';
export function isPropertiesKey(e: Pick<KeyboardEvent, 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey' | 'code'>): boolean {
    return e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'Digit5';
}
