/* LOCK — CARD BODY HUGS ITS MEDIA (owner 2026-11-13, screenshot: an empty dark band under every shot's picture and
   every sound shot's player). See LOCKS.md.
   Live cause: the shot card's two faces share ONE grid cell, so the hidden back (prompt + settings + foot ≈ 290px)
   set the height and the front's 16:9 picture (head 35 + 191) sat over ~68px of nothing. jsdom has no layout, so
   this locks the CSS contract that makes the card end right after its media (measured live on :3100: shot 226px =
   head 35 + picture 191; sound 105px = head 35 + 8 + player 54 + 8):
     1. the face you DON'T see takes no height (height 0, fills the cell) — on BOTH flip states;
     2. nothing on the card / faces / media box forces a height (no fixed height, no min-height > 0);
     3. a sound shot's media row is NOT picture-shaped: aspect-ratio auto, the header's own padding, player full width;
     4. the front face is head + media only — no footer row under the media. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const CSS = read('components/vpb/segment-card.css').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every `selector { body }` rule (flat — this file has no nesting outside @media we care about). */
const rules = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim().replace(/\s+/g, ' '), body: m[2] }));
const decl = (body: string, prop: string) => body.match(new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+)`))?.[1].trim();
const bodiesFor = (selector: string) => rules.filter(r => r.sel.split(',').map(s => s.trim()).includes(selector)).map(r => r.body);

describe('card body hugs its media', () => {
    it('1. the hidden face takes no height and fills the cell (both flip states)', () => {
        for (const sel of ['.segment-card:not(.is-flipped) .segment-back', '.segment-card.is-flipped .segment-front']) {
            const b = bodiesFor(sel).join(';');
            expect(decl(b, 'height'), sel).toBe('0');
            expect(decl(b, 'min-height'), sel).toBe('100%');
        }
    });

    it('2. no fixed height / min-height on the card, its faces or the media box', () => {
        const SIZERS = /^\.segment-(card|flip|face|front|front__media)$/;
        for (const r of rules) {
            for (const s of r.sel.split(',').map(x => x.trim())) {
                const last = s.split(' ').pop()!;
                if (!SIZERS.test(last)) continue;
                const h = decl(r.body, 'height'); const mh = decl(r.body, 'min-height');
                expect(h === undefined || h === 'auto' || h === '100%' || (h === '0' && s.includes('flipped')), `${s} height: ${h}`).toBe(true);
                expect(mh === undefined || mh === '0' || (mh === '100%' && s.includes('flipped')), `${s} min-height: ${mh}`).toBe(true);
            }
        }
    });

    it('3. a sound shot hugs its player with the header padding', () => {
        const media = bodiesFor('.segment-card.is-sound .segment-front__media').join(';');
        expect(decl(media, 'aspect-ratio')).toBe('auto');
        const head = bodiesFor('.segment-front .segment-card__head').join(';');
        expect(decl(media, 'padding')).toBe(decl(head, 'padding'));
        expect(decl(bodiesFor('.segment-card.is-sound .segment-front__audio').join(';'), 'width')).toBe('100%');
    });

    it('4. the front face is head + media — no row under the media', () => {
        const tsx = read('components/vpb/SegmentCard.tsx');
        const front = tsx.slice(tsx.indexOf('"segment-face segment-front"'), tsx.indexOf('<div className="segment-face segment-back"'));
        const afterMedia = front.slice(front.lastIndexOf('</div>', front.lastIndexOf('</div>') - 1));
        expect(afterMedia.replace(/\{\/\*[\s\S]*?\*\/\}/g, '')).not.toMatch(/className=/);
    });
});
