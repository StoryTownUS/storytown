// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CanvasCornerControls } from '../components/vpb/MuybridgeNodeGraph';
import { ICONLY_PICKS } from '../components/icons/iconly-picks-data';

/* ─── CanvasCornerControls — the SEND-TO-TIMELINE button (t_d73b0009) ────────────────────
   Owner, 2026-10-26: "▶ 'Send the selected shot cards to the timeline (after the last clip)'
   looks like PLAY. It needs a send-to-timeline icon."

   House rule: icons are Iconly (`iconly(key)` / `IconlyHoverIcon`), NEVER a unicode glyph.

   NOTE ON THE RENDER PATH: `@testing-library/react` is NOT installed (Axon, 2026-10-26) — so
   this test renders with `react-dom/server`'s `renderToStaticMarkup` and asserts on the HTML
   string. No dependency is added.

   The component is a pure, self-contained toolbar (it only reads a per-project preference on
   mount and dispatches a `muybridge:menu` CustomEvent on click), so importing it from the
   5500-line canvas module is safe — importing does NOT mount the canvas or touch the DOM.
   ──────────────────────────────────────────────────────────────────────────────────────── */

const TITLE = 'Send the selected shot cards to the timeline (after the last clip)';

/** The toolbar as static HTML. */
const html = renderToStaticMarkup(<CanvasCornerControls />);

/** The ONE button whose title is the send-to-timeline title, or null (a title match, never
 *  a position — the button order may change and a position assertion would rot). */
function sendButton(markup: string): { html: string; title: string } | null {
    for (const m of markup.matchAll(/<button\b[^>]*>.*?<\/button>/gs)) {
        const title = /title="([^"]*)"/.exec(m[0])?.[1];
        if (title === TITLE) return { html: m[0], title };
    }
    return null;
}

describe('CanvasCornerControls — send to timeline is an Iconly icon, not a play triangle', () => {
    it('has a button carrying the exact send-to-timeline title', () => {
        const btn = sendButton(html);
        expect(btn).not.toBeNull();
        expect(btn!.title).toBe(TITLE);
    });

    it('the send button holds an Iconly <img> (menuAddTimeline — a film strip with a +)', () => {
        const btn = sendButton(html)!;
        const img = /<img\b[^>]*>/.exec(btn.html);
        expect(img).not.toBeNull();
        expect(img![0]).toContain('src="/icons/iconly/menuAddTimeline.png"');
        // The house icon size the button class pins (inline width/height on the iconly <img>).
        expect(img![0]).toContain('width="14"');
        expect(img![0]).toContain('height="14"');
    });

    it('the send button does NOT show a PLAY triangle (▶ / \u25B6), by text or otherwise', () => {
        const btn = sendButton(html)!;
        expect(btn.html).not.toContain('\u25B6');            // ▶ — the retired glyph
        expect(btn.html).not.toContain('&#9654;');           // the same, if ever HTML-escaped
        // and the glyph is gone from the whole toolbar (only the ▲/▼ DIRECTION arrows may remain)
        expect(html).not.toContain('\u25B6');
    });

    it('picks a REAL key: menuAddTimeline exists in ICONLY_PICKS (an unknown key crashed the editor, v1.73)', () => {
        expect(ICONLY_PICKS.menuAddTimeline).toBeDefined();
        expect(ICONLY_PICKS.menuAddTimeline.png).toBe('/icons/iconly/menuAddTimeline.png');
    });
});
