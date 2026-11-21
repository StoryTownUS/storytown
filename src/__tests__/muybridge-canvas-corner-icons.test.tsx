// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { CanvasCornerControls } from '../components/vpb/MuybridgeNodeGraph';
import { ICONLY_PICKS } from '../components/icons/iconly-picks-data';

/* ─── CanvasCornerControls — EVERY toolbar icon is Iconly (t_d986f070, scissors REMOVED t_4b69e2f7) ───
   Owner, 2026-10-26:
     · "Arrange icon: you pick the icon, something that matches arrange." → the 2×2 grid pick.
     · House rule: toolbar icons are Iconly, NEVER a unicode glyph (+ − ⊡ ⊠ ▶ today).
   Owner, 2026-10-26 (LATER, t_4b69e2f7):
     · "We don't need a button that says cut the cables for the selected cards. What we need: once I
       connect a cable and I HOVER over it — blue or gold — the cable becomes RED and the hover icon
       is the SCISSORS." → the scissors BUTTON is GONE (its `cut-selected` command with it); the cut
       is the plain click on a hovered cable. Its hover-red + cursor proof lives in
       `src/__tests__/muybridge/cable-hover-cut.test.tsx`; the direction arrow is now an Iconly
       glyph, so the ▲/▼ unicode exemption below no longer applies.

   NOTE ON THE RENDER PATH: `@testing-library/react` is NOT installed (Axon, 2026-10-26), so this
   test renders with `react-dom/server`'s `renderToStaticMarkup` and asserts on the HTML string.
   `CanvasCornerControls` is presentational (it dispatches on a window event and reads no canvas
   store), so it renders with no React Flow provider.
   ──────────────────────────────────────────────────────────────────────────────────────── */

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const GRAPH = read('components/vpb/MuybridgeNodeGraph.tsx');

/** The toolbar as static HTML. */
const html = renderToStaticMarkup(<CanvasCornerControls />);

interface Btn { html: string; title: string; disabled: boolean }
/** Every <button> in a static markup string, with its title + disabled flag (never by position). */
function buttons(markup: string): Btn[] {
    const out: Btn[] = [];
    for (const m of markup.matchAll(/<button\b[^>]*>.*?<\/button>/gs)) {
        const title = /title="([^"]*)"/.exec(m[0])?.[1] ?? '';
        out.push({ html: m[0], title, disabled: /\bdisabled(="")?/.test(m[0]) });
    }
    return out;
}
const byTitle = (markup: string, title: string) => buttons(markup).find(b => b.title === title);

const IMG = /<img\b[^>]*>/;
const srcOf = (s: string) => /src="([^"]+)"/.exec(s)?.[1];

describe('t_d986f070 · the toolbar paints Iconly, never a unicode glyph', () => {
    it('zoom in / zoom out / fit / arrange each hold an Iconly <img>', () => {
        const want: Array<[string, string]> = [
            ['Zoom in', '/icons/iconly/zoomIn.png'],
            ['Zoom out', '/icons/iconly/zoomOut.png'],
            ['Fit view', '/icons/iconly/fullScreen.png'],
            ['Arrange cards (storyboard wall)', '/icons/iconly/arrange.png'],
        ];
        for (const [title, src] of want) {
            const btn = byTitle(html, title);
            expect(btn, `no button titled "${title}"`).toBeTruthy();
            const img = IMG.exec(btn!.html);
            expect(img, `"${title}" holds no <img>`).not.toBeNull();
            expect(srcOf(img![0]), `"${title}" must be the Iconly pick ${src}`).toBe(src);
            // The house size — the iconly <img> carries inline width/height.
            expect(img![0]).toContain('width="14"');
            expect(img![0]).toContain('height="14"');
        }
    });

    it('the direction toggle is an Iconly glyph too (the last unicode in the toolbar is gone)', () => {
        const btn = buttons(html).find(b => /direction|above|below/i.test(b.title));
        expect(btn, 'the direction button must exist').toBeTruthy();
        const img = IMG.exec(btn!.html);
        expect(img, 'the direction button holds no <img>').not.toBeNull();
        expect(srcOf(img![0])).toMatch(/^\/icons\/iconly\//);
    });

    it('the send-to-timeline button keeps its Iconly (menuAddTimeline, not a ▶)', () => {
        const btn = byTitle(html, 'Send the selected shot cards to the timeline (after the last clip)');
        expect(btn, 'the send button must exist').toBeTruthy();
        expect(srcOf(IMG.exec(btn!.html)![0])).toBe('/icons/iconly/menuAddTimeline.png');
    });

    it('NO toolbar button text carries a unicode glyph (+, −, ⊡, ⊠, ▶, ▲, ▼)', () => {
        // The button TEXT (the visible label) — strip tags, then look for the retired glyphs.
        for (const b of buttons(html)) {
            const text = b.html.replace(/<[^>]*>/g, '');
            for (const glyph of ['\u002B', '\u2212', '\u22A1', '\u22A0', '\u25B6', '\u25B2', '\u25BC']) {
                expect(text, `"${b.title}" still shows ${JSON.stringify(glyph)}`).not.toContain(glyph);
            }
        }
        // …and the glyphs are gone from the whole toolbar's markup too (t_4b69e2f7 removed the last
        // exemption: the ▲/▼ DIRECTION arrows are now the Iconly `angle` glyph).
        for (const gone of ['\u2212', '\u22A1', '\u22A0', '\u25B6', '\u25B2', '\u25BC']) {
            expect(html, `${JSON.stringify(gone)} must not survive anywhere in the toolbar`).not.toContain(gone);
        }
    });

    it('every Iconly key used exists in ICONLY_PICKS (an unknown key crashed the editor, v1.73)', () => {
        expect(ICONLY_PICKS.arrange).toBeDefined();
        expect(ICONLY_PICKS.arrange.png).toBe('/icons/iconly/arrange.png');
        expect(ICONLY_PICKS.zoomIn).toBeDefined();
        expect(ICONLY_PICKS.zoomOut).toBeDefined();
        expect(ICONLY_PICKS.fullScreen).toBeDefined();
        expect(ICONLY_PICKS.menuAddTimeline).toBeDefined();
    });
});

describe('t_4b69e2f7 · the toolbar NO LONGER carries a scissors button', () => {
    it('no button is titled about cutting the selected cards', () => {
        for (const b of buttons(html)) {
            expect(b.title, `"${b.title}" is a cut button — the owner retired it`).not.toMatch(/cut/i);
        }
    });

    it('nothing in the toolbar markup mentions cut / scissors', () => {
        expect(html).not.toMatch(/cut/i);
        expect(html).not.toMatch(/scissors/i);
    });

    it('the canvas graph no longer defines the cut door (command, handler or enable state)', () => {
        // Comments are allowed to say WHY it is gone; the CODE must not define it.
        const code = GRAPH.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
        expect(code).not.toContain('cut-selected');
        expect(code).not.toContain('cutSelectedCables');
        expect(code).not.toContain('canCut');
    });
});

/* ── `edgesTouching` / `selectedNodeIds` (t_d986f070) were DELETED with the toolbar scissors button ──
   t_4b69e2f7: they existed only to feed the selection-wide cut enable state. The cut is per-cable
   now (hover a cable → click), so the canvas carries no such helper and no test may import one.
   Do not re-add a test against it; if a future feature needs "which cables touch this selection",
   build it fresh alongside that feature. */

