import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* ─── Properties help = a HOVER OVERLAY on the setting's name (t_264f7b09) ─────────────────
   SUPERSEDES t_550fd851. That card moved each help note onto its own full-width line under
   its row (`grid-column: 1 / -1`). Alejandro then asked for the opposite (v1.99, t_264f7b09):

     "ALL explanation lines baked into the panel go away and become a hover overlay (tooltip
      on the setting's name): 'how hard the model rewrites your words…' (Prompt rewrite),
      'how strictly the model follows your words…' (Prompt strength), 'Align cut to music
      beat…' (Beat sync), and any other help sentence sitting under a row. The panel shows
      only names + values."

   So the note is no longer a LINE — it is `data-tip` on `.dv-row__k` (the name), and the
   stylesheet draws the overlay on hover. These tests pin the new shape; the old
   `grid-column: 1 / -1` line is a LIAR now and must not come back.
   ─────────────────────────────────────────────────────────────────────────────────────── */

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

const css = read('components/vpb/segment-card.css');
const tsx = read('components/vpb/SegmentSettings.tsx');

/** Opening tag text of the JSX element whose first attribute is exactly `k="NAME"`.
 *  Scans to the matching `>` at brace/paren depth 0 (tags here span two lines). */
function openingTag(k: string): string {
    const start = tsx.indexOf(`<Row k="${k}"`);
    expect(start, `${k} row must exist`).toBeGreaterThan(-1);
    let depth = 0;
    for (let i = start; i < tsx.length; i++) {
        const c = tsx[i];
        if (c === '{' || c === '(') depth++;
        else if (c === '}' || c === ')') depth--;
        else if (c === '>' && depth === 0) return tsx.slice(start, i + 1);
    }
    throw new Error(`unterminated tag for ${k}`);
}

describe('Properties help: hover overlay on the name, never a line in the panel', () => {
    it('Row puts the help on the NAME as `data-tip` — no note line is rendered', () => {
        const row = tsx.slice(tsx.indexOf('function Row('), tsx.indexOf('function Sect('));
        expect(row).toContain('note?: string');
        // the overlay rides the name span…
        expect(row).toContain('data-tip={tip}');
        expect(row).toContain('dv-row__k');
        // …and NOTHING renders a `.dv-note` line under the row any more.
        expect(row).not.toContain('dv-note');
        // the greyed reason is also an overlay now, so no `title` bar on the whole row.
        expect(row).not.toContain('title={off ? why : undefined}');
    });

    it('NO visible help line survives anywhere in the panel — the `--in` literal is gone', () => {
        // The bug shape was `<div className="dv-note dv-note--in">…</div>` under a row.
        expect((tsx.match(/className="dv-note dv-note--in"/g) ?? []).length).toBe(0);
    });

    it('every reported row carries its help via the note prop', () => {
        // Take length is gone (t_a1017946, owner v1.98) — no take length anywhere.
        for (const k of ['Beat sync', 'Prompt rewrite', 'Prompt strength']) {
            expect(openingTag(k), `${k} must carry note=`).toContain('note=');
        }
        expect(tsx).not.toContain('Take length');
    });

    it('the CSS draws the overlay from `data-tip` and the old grid-span rule is gone', () => {
        // the overlay exists and reads its text from the attribute
        expect(css).toMatch(/\.dv-tip::after\s*\{[^}]*content:\s*attr\(data-tip\)/);
        expect(css).toMatch(/\.dv-tip:hover::after/);
        // the superseded full-width LINE rule must not come back
        expect(css).not.toMatch(/\.dv-row\s*>\s*\.dv-note\s*\{[^}]*grid-column/);
    });
});
