import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { applyPagePush, clearPagePush } from '@/hooks/screenplay/use-pagination';

/* ═══════════════════════════════════════════════════════════════
   Bug 2026-10-18 (96-scene test script): every scene heading that STARTED
   A NEW PAGE showed no scene number (19 of 96: scenes 6, 11, 16 … 91, 96).
   Cause: pagination pushes that line down with padding-top, but the number
   is pinned at top:32px of the line, so it stayed up in the pushed space,
   hidden under the grey gap between pages. The numbering itself was right.
   Fix: the push is published as --page-push and the number adds it.
   ═══════════════════════════════════════════════════════════════ */

function fakeLine() {
    const attrs = new Map<string, string>();
    const props = new Map<string, string>();
    return {
        attrs, props,
        style: {
            paddingTop: '',
            setProperty: (k: string, v: string) => { props.set(k, v); },
            removeProperty: (k: string) => { const v = props.get(k) ?? ''; props.delete(k); return v; },
        },
        setAttribute: (k: string, v: string) => { attrs.set(k, v); },
        removeAttribute: (k: string) => { attrs.delete(k); },
        hasAttribute: (k: string) => attrs.has(k),
    };
}

describe('page push carries the scene number with it', () => {
    it('a pushed line publishes --page-push equal to the push', () => {
        const line = fakeLine();
        applyPagePush(line as never, 32, 216); // the exact push measured on scene 91
        expect(line.style.paddingTop).toBe('248px');
        expect(line.props.get('--page-push')).toBe('216px');
        expect(line.attrs.get('data-page-push')).toBe('216');
    });

    it('clearing the push removes --page-push too (a re-flow must not leave the number low)', () => {
        const line = fakeLine();
        applyPagePush(line as never, 32, 216);
        clearPagePush(line as never);
        expect(line.style.paddingTop).toBe('');
        expect(line.props.has('--page-push')).toBe(false);
        expect(line.attrs.has('data-page-push')).toBe(false);
    });

    it('the scene number and Film Check flag positions add --page-push', () => {
        const root = process.cwd();
        const css = readFileSync(join(root, 'src/app/globals.css'), 'utf8');
        const num = css.match(/\.spe-scene-number\s*\{[^}]*\}/)?.[0] ?? '';
        expect(num).toMatch(/top:\s*calc\(32px \+ var\(--page-push, 0px\)\)/);
        const first = css.match(/\.spe-line--scene-heading:first-child \.spe-scene-number\s*\{[^}]*\}/)?.[0] ?? '';
        expect(first).toMatch(/var\(--page-push/);
        const fsc = readFileSync(join(root, 'src/styles/film-spell-check.css'), 'utf8');
        expect(fsc.match(/--page-push/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
    });
});
