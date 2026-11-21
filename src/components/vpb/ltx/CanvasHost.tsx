'use client';
/* Story Town — the Muybridge canvas's home in the editor's centre pane (VideoEditor).
   The canvas is NEVER unmounted by Canvas|Preview: it owns every AD door on window.__stMuybridgeHandle
   (MuybridgeCanvasBridge) and MuybridgeAutosave. Preview only HIDES it — opacity 0 + clip-path (HIDDEN_STYLE), same size (React Flow
   keeps its measure + viewport, so nothing re-fits), inert (no focus / clicks), card media paused (no sound
   under the monitors). Its document-wide shortcuts (Delete, Ctrl+Z, L, E…) read useCanvasHidden() and stand down. */
import React, { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';

const CanvasHiddenContext = createContext(false);
/** True while Preview is showing and the canvas is kept mounted behind it. */
export const useCanvasHidden = () => useContext(CanvasHiddenContext);

/** THE one rule for a card pop-up / menu portaled to <body> (the portal escapes this hidden box, so it would stay
 *  on screen over Preview): it closes the moment Preview hides the canvas. Context follows the React tree through
 *  portals, so a pop-up rendered by any card reads it; outside a CanvasHost it never fires.
 *  Editors holding UNSAVED work (inpaint mask, motion track, Edit picture, Step inside, 3D Blocking) do NOT call
 *  this: they are full-screen with their own close, so they stay open over Preview and nothing is thrown away. */
export function useCloseWhenCanvasHidden(open: boolean, close: () => void) {
    const hidden = useCanvasHidden();
    useEffect(() => { if (hidden && open) close(); }, [hidden, open, close]);
}

/** Hidden = paints NOTHING, yet keeps its full size (React Flow measure survives). NOT `visibility:hidden`: any card
 *  with `visibility:visible` paints straight through it (2026-11-10: Upscale/Grade cards over the transport row).
 *  opacity + clip-path apply to the whole subtree (even position:fixed) and no descendant can undo them. */
export const HIDDEN_STYLE = {
    opacity: 0, pointerEvents: 'none', overflow: 'hidden', clipPath: 'inset(50%)', zIndex: -1,   // below the monitors; clip-path also clips hit-testing
} as const satisfies React.CSSProperties;

export default function CanvasHost({ hidden, children }: { hidden: boolean; children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (hidden) ref.current?.querySelectorAll('video, audio').forEach((m) => (m as HTMLMediaElement).pause());
    }, [hidden]);
    return (
        <div ref={ref} inert={hidden} aria-hidden={hidden || undefined} data-canvas-host=""
            className={hidden ? 'absolute inset-0 min-h-0 min-w-0' : 'relative h-full min-h-0 min-w-0'}
            style={hidden ? HIDDEN_STYLE : undefined}>
            <CanvasHiddenContext.Provider value={hidden}>{children}</CanvasHiddenContext.Provider>
        </div>
    );
}
