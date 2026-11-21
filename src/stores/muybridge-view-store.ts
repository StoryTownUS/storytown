'use client';
/* What Muybridge's top area shows (owner 2026-11-12, Make box phase 1): "Preview + timeline" (the DEFAULT) or
   "Canvas (advanced)". ONE state: the bottom-left Canvas|Preview icons / Tab key in VideoEditor (owner
   2026-11-13: NO top-bar switch — it duplicated those icons). Not saved: every visit starts on Preview (`arrivalView`). "Show this shot's card"
   (storytown:open-segment) still lands on the canvas. The canvas NEVER unmounts in Preview (CanvasHost hides it). */
import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { create } from 'zustand';

export type MuybridgeView = 'preview' | 'canvas';

interface ViewState {
    view: MuybridgeView;
    setView: (v: MuybridgeView | ((v: MuybridgeView) => MuybridgeView)) => void;
}

export const useMuybridgeView = create<ViewState>((set) => ({
    view: 'preview',
    setView: (v) => set((s) => ({ view: typeof v === 'function' ? v(s.view) : v })),
}));

/** Pure: the view Muybridge opens on. Owner 2026-11-13: ALWAYS Preview + timeline, from any page ("so people don't get
 *  scared about the canvas"); the canvas is one click away on the bottom-left icons / Tab. `from` kept for callers. */
export function arrivalView(_from?: string | null): MuybridgeView {
    return 'preview';
}

/** Mounted once by AppHeader on every page: each arrival on /muybridge opens on Preview + timeline. */
export function useMuybridgeArrival(): void {
    const pathname = usePathname();
    const prev = useRef<string | null>(null);
    useEffect(() => {
        if (pathname?.startsWith('/muybridge') && !prev.current?.startsWith('/muybridge')) {
            useMuybridgeView.getState().setView(arrivalView(prev.current));
        }
        prev.current = pathname ?? null;
    }, [pathname]);
}
