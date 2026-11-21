/* t_25da4972 — Story tab: beat/treatment boxes re-fit when the panel narrows; the Script/Freeform
   button that's ON looks ON.
   Node env: helper unit + source checks (no DOM layout in vitest). */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { autosizeTextarea } from '@/hooks/use-autosize-textarea';

const src = (p: string) => readFileSync(path.join(process.cwd(), p), 'utf8');

describe('autosizeTextarea', () => {
    it('sets height to the full scrollHeight (never clips)', () => {
        const heights: string[] = [];
        const el = {
            style: {
                set height(v: string) { heights.push(v); },
                get height() { return heights[heights.length - 1] ?? ''; },
            },
            scrollHeight: 94,
        } as unknown as HTMLTextAreaElement;
        autosizeTextarea(el);
        expect(heights).toEqual(['0', '94px']);
    });

    it('is a no-op on a missing element', () => {
        expect(() => autosizeTextarea(null)).not.toThrow();
    });

    it('the hook re-measures on value change and on width change', () => {
        const hook = src('src/hooks/use-autosize-textarea.ts');
        expect(hook).toMatch(/ResizeObserver/);
        expect(hook).toMatch(/clientWidth/);
        expect(hook).toMatch(/\[value\]/);
    });
});

describe('Story tab editors use the shared autosize', () => {
    for (const f of ['BeatSheetEditor.tsx', 'TreatmentEditor.tsx']) {
        it(`${f} renders its text box through AutosizeTextarea`, () => {
            const s = src(`src/components/screenplay/${f}`);
            expect(s).toMatch(/<AutosizeTextarea/);
            expect(s).not.toMatch(/<textarea/);
            expect(s).not.toMatch(/autoResize/);
        });
    }
});

describe('Script / Freeform switch shows which one is on', () => {
    it('buttons carry spe-format-btn + aria-pressed, no ✓/— marks (owner 2026-10-29)', () => {
        const s = src('src/components/screenplay/NavigatorPanel.tsx');
        expect((s.match(/spe-format-btn/g) ?? []).length).toBe(2);
        expect(s).toMatch(/aria-pressed=\{format === 'script'\}/);
        expect(s).toMatch(/aria-pressed=\{format === 'freeform'\}/);
        expect(s).not.toMatch(/'✓' : '—'/);
    });

    it('CSS has a distinct .active rule using the house selection', () => {
        const css = src('src/styles/writing-modes.css');
        const m = css.match(/\.spe-action-btn\.spe-format-btn\.active\s*\{([^}]*)\}/);
        expect(m).not.toBeNull();
        expect(m![1]).toMatch(/var\(--st-sel/);
        const base = css.match(/\.spe-action-btn\.spe-format-btn\s*\{([^}]*)\}/);
        expect(base![1]).toMatch(/color:\s*rgba\((255, 255, 255|var\(--tint-rgb\)), 0\.45\)/); // 2026-11-03 light theme: white washes became --tint-rgb (dark value identical)
    });
});
