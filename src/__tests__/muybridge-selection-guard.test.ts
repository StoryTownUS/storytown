// 2026-10-24 — Shift on the Muybridge canvas = React Flow multi-select. The browser used to
// ALSO start a native text selection, so the take panel / timeline / toolbar turned blue.
// Rule: while Shift is down over the canvas the browser must not select text — but a card's
// own prompt/name field stays selectable. Shift still adds nodes to the node selection:
// NOTHING in the guard touches React Flow state.
import { describe, it, expect } from 'vitest';
import {
    guardCanvasTextSelection,
    isTextEntryTarget,
    clearCanvasTextSelection,
    SELECTABLE_FIELD_SELECTOR,
} from '@/components/vpb/muybridge-selection-guard';

/**
 * Minimal duck-typed Element stand-in (keeps this test in the default node env).
 * `closest` answers truthy for ANY selector it was built with — the real
 * SELECTABLE_FIELD_SELECTOR is a comma list, and matching it literally here would
 * only re-test the selector string instead of the guard's behaviour.
 */
function fakeEl(opts: { isField?: boolean; isContentEditable?: boolean } = {}) {
    const isField = opts.isField ?? false;
    return {
        closest: (_sel: string) => (isField ? ({} as Element) : null),
        isContentEditable: opts.isContentEditable ?? false,
    } as unknown as Element;
}

/** A fake React-ish event that records whether the default was killed. */
function fakeEvent(target: Element | null, shiftKey: boolean) {
    let prevented = false;
    return {
        ev: {
            shiftKey,
            target,
            preventDefault: () => { prevented = true; },
            defaultPrevented: false,
            nativeEvent: { target, preventDefault: () => { prevented = true; } },
        },
        wasPrevented: () => prevented,
    };
}

describe('Shift-down on the canvas stops browser text selection', () => {
    it('kills the default for a Shift pointerdown on bare canvas', () => {
        const { ev, wasPrevented } = fakeEvent(fakeEl(), true);
        expect(guardCanvasTextSelection(ev)).toBe(true);
        expect(wasPrevented()).toBe(true);
    });

    it('kills the default for a Shift pointerdown on a card body', () => {
        const { ev, wasPrevented } = fakeEvent(fakeEl(), true);
        expect(guardCanvasTextSelection(ev)).toBe(true);
        expect(wasPrevented()).toBe(true);
    });

    it('does nothing without Shift — plain drags and clicks are untouched', () => {
        const { ev, wasPrevented } = fakeEvent(fakeEl(), false);
        expect(guardCanvasTextSelection(ev)).toBe(false);
        expect(wasPrevented()).toBe(false);
    });

    it('does nothing when something else already handled the event', () => {
        const { ev, wasPrevented } = fakeEvent(fakeEl(), true);
        ev.defaultPrevented = true;
        expect(guardCanvasTextSelection(ev)).toBe(false);
        expect(wasPrevented()).toBe(false);
    });
});

describe('text fields inside a card stay selectable', () => {
    it('lets Shift through for input / textarea / contenteditable / textbox', () => {
        // The selector the guard asks about must NAME all four (the fake matches it wholesale).
        expect(SELECTABLE_FIELD_SELECTOR).toMatch(/\binput\b/);
        expect(SELECTABLE_FIELD_SELECTOR).toMatch(/\btextarea\b/);
        expect(SELECTABLE_FIELD_SELECTOR).toMatch(/\[contenteditable\]/);
        expect(SELECTABLE_FIELD_SELECTOR).toMatch(/\[role="textbox"\]/);
        const { ev, wasPrevented } = fakeEvent(fakeEl({ isField: true }), true);
        expect(guardCanvasTextSelection(ev)).toBe(false);
        expect(wasPrevented()).toBe(false);
    });

    it('reads the contentEditable PROPERTY, not just the attribute', () => {
        // React sets `contentEditable` without always writing the attribute.
        expect(isTextEntryTarget(fakeEl({ isContentEditable: true }))).toBe(true);
        expect(isTextEntryTarget(fakeEl())).toBe(false);
    });

    it('survives a target with no closest() (text node, window, null)', () => {
        expect(isTextEntryTarget(null)).toBe(false);
        expect(isTextEntryTarget({} as unknown as EventTarget)).toBe(false);
    });
});

describe('the existing app-wide highlight is cleared — but only inside the canvas', () => {
    it('is a no-op outside a browser (node env) instead of throwing', () => {
        expect(clearCanvasTextSelection()).toBe(false);
    });

    it('never touches a selection that lives outside the canvas', () => {
        const doc = {
            querySelectorAll: () => [{ classList: { contains: (c: string) => c === 'muybridge-rf-canvas' } }],
            getSelection: () => ({
                rangeCount: 1,
                getRangeAt: () => ({ commonAncestorContainer: { parentNode: null } }),
                removeAllRanges: () => { throw new Error('must not be called'); },
            }),
        };
        // The range lives outside any .muybridge-rf-canvas ancestor → left alone.
        expect(() => clearCanvasTextSelection(doc as unknown as Document)).not.toThrow();
    });

    it('does clear a selection that started inside the canvas', () => {
        let removed = 0;
        const canvas = { classList: { contains: (c: string) => c === 'muybridge-rf-canvas' }, parentNode: null };
        const doc = {
            querySelectorAll: () => [canvas],
            getSelection: () => ({
                rangeCount: 1,
                getRangeAt: () => ({ commonAncestorContainer: { parentNode: canvas } }),
                removeAllRanges: () => { removed++; },
            }),
        };
        expect(clearCanvasTextSelection(doc as unknown as Document)).toBe(true);
        expect(removed).toBe(1);
    });
});

describe('the canvas actually wires the guard up', () => {
    it('muybridge-nodes.css turns text selection off on the canvas and back on for fields', async () => {
        const { readFileSync } = await import('node:fs');
        const { resolve } = await import('node:path');
        const css = readFileSync(resolve(__dirname, '../components/vpb/muybridge-nodes.css'), 'utf8');
        expect(css).toMatch(/\.muybridge-rf-canvas\s*\{[^}]*user-select:\s*none/s);
        expect(css).toMatch(/\.muybridge-rf-canvas\s+textarea[^{]*\{[^}]*user-select:\s*text/s);
        expect(css).toMatch(/\[contenteditable\]/);
    });

    it('MuybridgeNodeGraph.tsx attaches the guard to the canvas wrapper', async () => {
        const { readFileSync } = await import('node:fs');
        const { resolve } = await import('node:path');
        const src = readFileSync(resolve(__dirname, '../components/vpb/MuybridgeNodeGraph.tsx'), 'utf8');
        expect(src).toContain('onPointerDownCapture={guardCanvasTextSelection}');
        expect(src).toContain('onMouseDownCapture={guardCanvasTextSelection}');
        // Selection logic itself must be untouched (#the card says so).
        expect(src).toContain('multiSelectionKeyCode="Shift"');
    });
});
