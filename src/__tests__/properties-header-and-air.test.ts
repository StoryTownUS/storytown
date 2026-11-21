import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* ─── Properties v1.99 (t_264f7b09): no "Properties" word, room for the shot, air in Inputs ─
   Alejandro:
     1. "Drop the word 'Properties' at the top. The header line is just the shot: job · length
        (the same header the card has, plain text). It must not truncate to 'KEYFRAMES TO VIDEO
        0:07… E' — give it the room the word 'Properties' was taking."
     5. "Inputs tab: give it air. Spacing between rows like Direction; frames big enough to see
        the picture."

   This file pins the SOURCE + STYLESHEET shape of both (the DOM behaviour is pinned by
   properties-help-notes-end-to-end.test.tsx).
   ─────────────────────────────────────────────────────────────────────────────────────── */

const ROOT = resolve(__dirname, '..');
const TSX = readFileSync(resolve(ROOT, 'components/vpb/SegmentSettings.tsx'), 'utf8');
/* CSS comments are stripped before parsing: the rules here are preceded by long comment blocks,
   and a selector-list regex would otherwise swallow a comment into the selector text. */
const CSS = readFileSync(resolve(ROOT, 'components/vpb/segment-card.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');

/** The `seg-settings__head` JSX block. */
const head = (() => {
    const from = TSX.indexOf('className="seg-settings__head"');
    return TSX.slice(from, TSX.indexOf('</div>', from));
})();

/** Every rule block whose selector list has one branch matching `sel`, in file order. */
function rulesFor(sel: RegExp): string[] {
    const out: string[] = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(CSS))) {
        const selectors = m[1].split(',').map(s => s.trim());
        if (selectors.some(s => sel.test(s))) out.push(m[2]);
    }
    return out;
}

describe('t_264f7b09 / t_1545ba5e — the panel header is the shot NAME only', () => {
    it('renders NO "Properties" title (the word is gone from the source)', () => {
        expect(TSX).not.toContain('>Properties<');
        expect(head).not.toContain('Properties');
        // the retired title class is not referenced by any rule that still shows a label
        expect(CSS).not.toMatch(/\.seg-settings__title\s*\{[^}]*font-size/);
    });

    it('t_1545ba5e: the header is the shot NAME only — no job, no time range, no close ×', () => {
        // The name (`.segment-card__num`, `wired.label ?? wired.number`) is the whole header.
        expect(head).toContain('segment-card__num');
        // The job ('KEYFRAMES TO VIDEO') and the time range are GONE from the header.
        expect(head).not.toContain('segment-card__k');
        expect(head).not.toContain('segment-card__range');
        expect(head).not.toContain('fmtTime');
        // The close × is GONE (the panel is a fixed docked drawer — closing it would leave a hole).
        expect(head).not.toContain('segment-card__flipbtn');
        expect(head).not.toContain('open(null)');
        expect(TSX).not.toContain('className="segment-card__flipbtn"');
    });

    it('the shot name cannot truncate (flex: none)', () => {
        const num = rulesFor(/\.seg-settings__head\s+\.segment-card__num/).join('\n');
        expect(num).toMatch(/flex\s*:\s*none/);
    });
});

describe('t_264f7b09 — the Inputs tab has air', () => {
    /* SUPERSEDED 2026-11-13 (owner: "blocky… the spaces are wrong… one grid"): an input row is no
       longer a tall padded block with its picker underneath — it is the panel's ONE label/value grid
       row (SegmentSettings.css), same label column and row height as every settings row. */
    const POLISH = readFileSync(resolve(ROOT, 'components/vpb/SegmentSettings.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    it('an input row is the SAME grid row as a settings row (one label column, one row height)', () => {
        const grid = POLISH.match(/([^{}]+)\{([^{}]*grid-template-columns[^{}]*)\}/);
        expect(grid, 'no grid rule in SegmentSettings.css').toBeTruthy();
        const sel = grid![1];
        expect(sel).toMatch(/\.dv-row/);
        expect(sel).toMatch(/\.seg-asset/);
        expect(sel).toMatch(/\.take-settings__row/);
        expect(grid![2]).toMatch(/grid-template-columns\s*:\s*var\(--sp-label\)/);
        expect(grid![2]).toMatch(/min-height\s*:\s*var\(--sp-row\)/);
    });

    it('the picker sits in the value column, not in a block under the row', () => {
        expect(POLISH).toMatch(/\.seg-settings \.seg-asset__ctl[\s\S]*?padding\s*:\s*0\s*!important/);
    });

    it('the frames are big enough to see the picture (no longer a 64×36 stamp)', () => {
        // the LAST `.dv-frame` rule wins (it is the !important override)
        const frames = rulesFor(/^\.dv-frame$/).join('\n');
        const w = frames.match(/width\s*:\s*(\d+)px\s*!important/);
        const h = frames.match(/height\s*:\s*(\d+)px\s*!important/);
        expect(w, 'no `.dv-frame` width override').toBeTruthy();
        expect(h, 'no `.dv-frame` height override').toBeTruthy();
        expect(Number(w![1])).toBeGreaterThanOrEqual(88);
        expect(Number(h![1])).toBeGreaterThanOrEqual(50);
    });
});
