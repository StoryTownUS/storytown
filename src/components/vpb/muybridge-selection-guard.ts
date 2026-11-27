/**
 * muybridge-selection-guard.ts — keep the browser's TEXT selection out of canvas drags.
 *
 * The bug: holding Shift on the Muybridge canvas starts a React Flow marquee selection
 * (`selectionKeyCode` defaults to `'Shift'`), but the browser ALSO starts a native text
 * selection — so the left take panel, the timeline and the toolbar turn blue.
 *
 * The rule: while Shift is down over the canvas, the browser must not select text.
 *  - Anything that is genuinely a text field stays selectable (a card prompt, a name field).
 *  - Everything else: kill the default and drop whatever the browser already selected,
 *    INSIDE the canvas subtree only — never `window.getSelection()` across the whole app.
 *
 * This module holds the pure predicate + the handler; the CSS half (`user-select: none`
 * on the graph area, `user-select: text` back on the fields) lives in `muybridge-nodes.css`
 * under "Canvas: no browser text selection". Proof: `src/__tests__/muybridge-selection-guard.test.ts`.
 */

/** Closest-ancestor selector for the one thing that must stay text-selectable in a card. */
export const SELECTABLE_FIELD_SELECTOR =
    'input, textarea, [contenteditable], [contenteditable="true"], [contenteditable=""], [role="textbox"]';

/** The Shift+drag text-selection guard applies to pointerdown AND mousedown. */
export const SELECTION_GUARD_EVENTS = ['pointerdown', 'mousedown'] as const;

/**
 * Is this node a real text field the user may still select inside?
 * `contentEditable` resolves to `'inherit'` on every non-editable element, so we read the
 * PROPERTY too (a `contenteditable` attribute selector alone misses React-set editors).
 */
export function isTextEntryTarget(target: EventTarget | null | undefined): boolean {
    if (!target || typeof target !== 'object') return false;
    const el = target as Element;
    if (typeof (el as { closest?: unknown }).closest !== 'function') return false;
    try {
        if (el.closest(SELECTABLE_FIELD_SELECTOR)) return true;
    } catch {
        /* detached node — fall through to the property check */
    }
    return (el as unknown as { isContentEditable?: boolean }).isContentEditable === true;
}

/**
 * The shape the guard actually needs. Deliberately loose about `target` (`EventTarget |
 * null | undefined`) so a React synthetic event, its `nativeEvent`, and a plain DOM event
 * all satisfy it without a cast at the call site.
 */
export interface SelectionGuardLikeEvent {
    shiftKey?: boolean;
    target?: EventTarget | null | undefined;
    preventDefault?: () => void;
    defaultPrevented?: boolean;
    nativeEvent?: { target?: EventTarget | null | undefined; preventDefault?: () => void } | null;
}

/** The handler is wired on BOTH pointerdown and mousedown, so accept either event shape. */
export type SelectionGuardHandler = (event: SelectionGuardLikeEvent) => void;

/**
 * Stop the browser text selection when Shift is held on the canvas, and clear whatever
 * was already highlighted inside the canvas. Returns true when the guard fired.
 *
 * Deliberately: NOTHING here reads or writes React Flow state — Shift still adds nodes to
 * the node selection, that is React Flow's own `selectionKeyCode`/`multiSelectionKeyCode`
 * behaviour and is untouched. Only the browser's text selection is stopped.
 */
export function guardCanvasTextSelection(event: SelectionGuardLikeEvent): boolean {
    if (!event.shiftKey || event.defaultPrevented) return false;
    if (isTextEntryTarget(event.target)) return false;

    const native = event.nativeEvent;
    if (native && typeof native.preventDefault === 'function') native.preventDefault();
    else if (typeof event.preventDefault === 'function') event.preventDefault();

    clearCanvasTextSelection();
    return true;
}

/**
 * Drop the existing text selection, but ONLY when it lives inside a canvas.
 * We never call a bare `window.getSelection().removeAllRanges()` here: that would wipe a
 * highlight the user made in the screenplay editor or the take panel elsewhere on the page.
 */
export function clearCanvasTextSelection(root?: Element | Document | null): boolean {
    // A passed-in document WINS (that is the caller's context); otherwise fall back to the
    // ambient one. Note `??` here would be wrong — plausible-but-useless ambient objects
    // (e.g. a bare node-env `document`) are truthy and would shadow the real root.
    const doc = (root as Document | undefined) ??
        (typeof document !== 'undefined' ? document : null);
    if (!doc || typeof doc.querySelectorAll !== 'function') return false;

    const canvases = doc.querySelectorAll('.muybridge-rf-canvas');
    if (canvases.length === 0) return false;

    const insideCanvas = (node: Node | null): boolean => {
        let cur: Node | null = node;
        while (cur) {
            if ((cur as Element).classList?.contains?.('muybridge-rf-canvas')) return true;
            cur = cur.parentNode ?? null;
        }
        return false;
    };

    let sel: Selection | null;
    try {
        sel = doc.getSelection?.() ?? null;
    } catch {
        return false;
    }
    if (!sel || sel.rangeCount === 0) return false;

    let touched = false;
    for (let i = 0; i < sel.rangeCount; i++) {
        const range = sel.getRangeAt(i);
        if (insideCanvas(range.commonAncestorContainer)) touched = true;
    }
    if (!touched) return false;

    try {
        sel.removeAllRanges?.();
    } catch {
        return false;
    }
    return true;
}
