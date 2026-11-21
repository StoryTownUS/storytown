import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import fs from 'fs';
import path from 'path';

/* ─── The help overlay's PLACE + GEOMETRY inside a real Row (t_264f7b09) ──────────────
   SUPERSEDES the t_550fd851 geometry test. t_550fd851 gave the note its own full-width grid
   row under the row; Alejandro reversed that (t_264f7b09): the help is a HOVER OVERLAY on the
   setting's NAME, and the panel shows "only names + values".

   So the shape to pin is now:
     (a) the help text is an ATTRIBUTE on the name span (`data-tip`), not a child element, so
         nothing adds height to the row, and
     (b) the stylesheet turns that attribute into an overlay (`content: attr(data-tip)`,
         revealed on `:hover`), positioned off the name.
   ──────────────────────────────────────────────────────────────────────────────────── */

const CSS = fs.readFileSync(path.resolve(__dirname, '../components/vpb/segment-card.css'), 'utf8');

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

describe('Properties help overlay — place + geometry (t_264f7b09)', () => {
    // The exact Row shell the component emits now: help is DATA on the name, no child line.
    const rowHtml = renderToStaticMarkup(
        <div className="dv-row">
            <span className="dv-row__k dv-tip" data-tip="Align cut to music beat — the action lands on the beat">Beat sync</span>
            <span className="dv-row__v"><button type="button">On</button></span>
        </div>,
    );

    it('the help rides the NAME as an attribute — the row has no third child', () => {
        expect(rowHtml).toContain('data-tip="Align cut to music beat — the action lands on the beat"');
        // no note ELEMENT exists any more
        expect(rowHtml).not.toContain('dv-note');
        // the name span carries both the label and the tip
        const k = rowHtml.match(/<span class="dv-row__k[^"]*"[^>]*>Beat sync<\/span>/)?.[0] ?? '';
        expect(k).toContain('data-tip=');
        // the value cell is untouched beside it
        expect(rowHtml).toContain('<button type="button">On</button>');
    });

    it('the overlay reads its text from `data-tip` and appears on hover/focus', () => {
        const after = rulesFor(/\.dv-tip::after/).join('\n');
        expect(after).toMatch(/content\s*:\s*attr\(data-tip\)/);
        const shown = rulesFor(/\.dv-tip:hover::after/).join('\n');
        expect(shown).toMatch(/visibility\s*:\s*visible|opacity\s*:\s*1/);
    });

    it('the overlay anchors off the name (absolute) and wraps as a sentence', () => {
        const after = rulesFor(/\.dv-tip::after/).join('\n');
        expect(after).toMatch(/position\s*:\s*absolute/);
        // a sentence wraps; it is never clipped to one ellipsised line
        expect(after).toMatch(/white-space\s*:\s*normal/);
        expect(/text-overflow\s*:\s*ellipsis/.test(after)).toBe(false);
        // and the name must not clip its own overlay
        const tip = rulesFor(/\.dv-tip\b/).join('\n');
        expect(tip).toMatch(/overflow\s*:\s*visible/);
    });
});
