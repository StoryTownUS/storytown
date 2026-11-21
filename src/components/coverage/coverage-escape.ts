/* ═══════════════════════════════════════════════════════════════
   Coverage C14: Esc ALWAYS gets out, and NEVER deletes. One handler for the whole Coverage page
   (and the same one for a click on the empty page): closes any menu, ends a drawing, clears the
   selected line and the browser's text selection (the "whole page stuck blue" bug).
   Nothing in the project is touched — no store call lives here.
   ═══════════════════════════════════════════════════════════════ */

export interface EscapeTargets {
    /** End drawing / close the size menu (the pen goes back to idle). */
    endPen: () => void;
    /** Drop the selected line and the camera picked on the plan. */
    clearSelection: () => void;
    /** The browser's text selection (window.getSelection()), when there is one. */
    textSelection: { removeAllRanges: () => void } | null;
}

/** Get out of whatever is going on. Changes no project data. */
export function escapeCoverage(t: EscapeTargets): void {
    t.endPen();
    t.clearSelection();
    t.textSelection?.removeAllRanges();
}

/** Is this key press "get out"? (Esc; never with Ctrl/Cmd/Alt, which belong to other shortcuts.) */
export const isEscapeKey = (e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean =>
    e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey;

/** Blocking v2 (a): the Blocking diagram takes Esc FIRST — an open menu / card / key sheet anywhere, or a pick while
 *  the focus is in the diagram (Esc there clears the pick, one step at a time). Only then does the page get out. */
export function blockingOwnsEscape(target: EventTarget | null, doc: Pick<Document, 'querySelector'> | null): boolean {
    if (doc?.querySelector('[data-blocking-diagram][data-esc-open]')) return true;
    const el = target && typeof (target as Element).closest === 'function' ? (target as Element) : null;
    return !!el?.closest('[data-blocking-diagram][data-esc-picked]');
}
