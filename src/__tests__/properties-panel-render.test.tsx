// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import {
    PropertyTabs, InputRow, PanelNote,
} from '../components/vpb/muybridge-properties-panel';

/* ─── The Properties panel's furniture, RENDERED (t_411ec85b) ─────────────────────────
   The unit test (`properties-panel-tabs.test.ts`) pins the DATA; this one pins the DOM
   the mockup asks for: tabs are real tabs (role=tab + aria-selected) and an unavailable
   input is GREYED (not hidden — the row is still there, its role reads "Not on this model", its
   picker is gone).
   (The Tools grid is the shared CLIP_TOOLS video list — pinned in properties-panel-tabs.test.ts,
   not by a second component here. The `Fold` component is GONE as of t_fee640cf: nothing folds
   any more, so there is no fold to render here.)
   ──────────────────────────────────────────────────────────────────────────────────── */

describe('Properties panel — rendered DOM', () => {
    it('renders four tabs, the picked one marked selected', () => {
        const html = renderToStaticMarkup(PropertyTabs({ value: 'Direction', onPick: () => {} }));
        expect(html.match(/role="tab"/g)?.length).toBe(4);
        expect(html).toContain('aria-selected="true"');
        expect(html).toContain('>Direction</button>');
        // exactly one selected
        expect(html.match(/aria-selected="true"/g)?.length).toBe(1);
    });

    it('greys an input the model cannot take — the row STAYS and says Not on this model', () => {
        const html = renderToStaticMarkup(InputRow({
            icon: null, name: 'Audio', role: 'Driving track', off: true,
            why: 'Veo 3.1 can\'t take an audio input', children: <button>connect</button>,
        }));
        expect(html).toContain('seg-asset is-off');   // greyed
        expect(html).toContain('Audio');              // never hidden
        expect(html).toContain('Not on this model');  // the role is replaced, not blank (owner 2026-11-13 short form)
        expect(html).not.toContain('Driving track');
        expect(html).not.toContain('connect');        // and the picker is gone
    });

    it('gives a live input its role line and its picker', () => {
        const html = renderToStaticMarkup(InputRow({
            icon: null, name: 'First frame', role: 'Opening frame', children: <button>Connect…</button>,
        }));
        expect(html).toContain('Opening frame');
        expect(html).toContain('Connect…');
        expect(html).not.toContain('is-off');
    });

    it('renders the required-input note in the amber warn style', () => {
        const html = renderToStaticMarkup(PanelNote({ kind: 'warn', children: 'Connect a first frame in Inputs' }));
        expect(html).toContain('seg-notice is-warn');
        expect(html).toContain('Connect a first frame in Inputs');
        expect(html).toContain('role="status"');
    });

    it('exports NO fold — every Advanced/Delivery row is a plain row of its tab', () => {
        // t_fee640cf: the Advanced + "Delivery & timeline" folds became the Advanced TAB.
        const src = fs.readFileSync(
            path.resolve(__dirname, '../components/vpb/muybridge-properties-panel.tsx'), 'utf8');
        expect(src).not.toMatch(/export function Fold/);
        expect(src).not.toMatch(/export const Fold\b/);
    });
});
