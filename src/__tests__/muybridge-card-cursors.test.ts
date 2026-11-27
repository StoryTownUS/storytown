/* t_1750490c — Muybridge cards: the mouse pointer tells you what a spot does — SAME on
   every card type.

   OWNER (the owner, 2026-10-25): "the mouse pointer IS part of the behaviour":
     · card body / centre of the picture (the MOVE zone) → OPEN HAND      `grab`
     · while moving a card (mouse held)                  → CLOSED HAND    `grabbing`
     · a REAL button / menu / picker (Take ▾, engine, model, Make-it…) → FINGER `pointer`
       — the finger is for BUTTONS ONLY, never for a whole card
     · cable zones (sides of the picture) + the `out` pip + any port → `crosshair`
     · a disabled control                                → `not-allowed` / `default`

   Bugs this pins shut:
     (1) shot/picture cards showed the POINTING FINGER over the WHOLE card
         (`.mv2-poster { cursor: pointer }` — a full-size picture box, `onClick` wrapper);
     (2) the picture / import card did NOT behave like the video (shot) card.

   The fix is ONE shared CSS block in `muybridge-nodes.css`, keyed on `.react-flow__node`,
   `.react-flow__node.dragging`, the real-button selectors and the zone classes — so every
   card type (shot / picture / import / sound / output / modifier / sticky) gets the same
   pointer rules from ONE place. These tests read the real CSS + card sources and fail if a
   card re-grows a `cursor: pointer` on its body, or the shared block loses an arm. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

const NODES_CSS = read('components/vpb/muybridge-nodes.css');
const SEGMENT_CSS = read('components/vpb/segment-card.css');
const FAMILY_CSS = read('components/vpb/muybridge-card-family.css');
const ZONES_CSS = read('components/vpb/muybridge-card-zones.css');
const APP_CSS = read('styles/muybridge.css');

const ZONES_TSX = read('components/vpb/muybridge-card-zones.tsx');

const SEGMENT_CARD = read('components/vpb/SegmentCard.tsx');
const CARD = read('components/vpb/MuybridgeCard.tsx');
const CARD_NODE = read('components/vpb/MuybridgeCardNode.tsx');
const IMPORT_NODE = read('components/vpb/MuybridgeImportNode.tsx');
const SOUND_NODE = read('components/vpb/MuybridgeSoundNode.tsx');

interface CssRule { selector: string; body: string }

/** Every CSS rule as {selector, body}, comments stripped first so a prose comment sitting
 *  right before a rule's `{` is not parsed as part of the selector. */
function cssRules(css: string): CssRule[] {
    const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const out: CssRule[] = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) out.push({ selector: m[1].trim(), body: m[2] });
    return out;
}

/** Rules whose SELECTOR contains `needle`. */
function rulesMatching(css: string, needle: string): CssRule[] {
    return cssRules(css).filter(r => r.selector.includes(needle));
}

/** The LAST rule (source order) whose selector contains `needle` — the one whose cursor wins
 *  a same-specificity tie. Returns undefined when there is none. */
function lastRuleFor(css: string, needle: string): CssRule | undefined {
    const hit = rulesMatching(css, needle);
    return hit[hit.length - 1];
}

// ── The whole-card / picture-box classes whose OWN cursor would read as "this whole thing
//    is a button". A `cursor: pointer` on one of these is exactly the bug (finger = buttons
//    only). Card ROOTS (grab) and genuine controls are not in this list. ──────────────────
const FULL_CARD_POINTER_CLASSES = [
    'mv2-poster',                     // picture card's whole picture box (the bug — bug 1)
    'mv2-card',                       // picture card root
    'segment-card',                   // shot card root
    'segment-front__media',           // shot card's picture box
    'muybridge-import-card__body',    // import card's picture box
    'muybridge-import-card',          // import card root
    'muybridge-sound-node__wave',     // sound card's picture box (the bug — bug 2)
    'muybridge-sound-node',           // sound card root
    'muybridge-card-node',            // picture/shots node wrapper
    'muybridge-rf-node',              // legacy node wrapper
    'muybridge-output-node',          // output card
    'muybridge-modifier-shell',       // modifier card
];

describe('t_1750490c · ONE shared pointer block, keyed on .react-flow__node', () => {
    it('the shared block lives in muybridge-nodes.css (the canvas loads it)', () => {
        // The block is documented by its own banner + the trap sentence.
        expect(NODES_CSS).toContain('THE POINTER RULES');
        expect(NODES_CSS).toMatch(/FINGER\s*=\s*BUTTONS ONLY/);
    });

    it('the card BODY is the OPEN HAND (grab) — on .react-flow__node itself', () => {
        const body = lastRuleFor(NODES_CSS, '.react-flow__node');
        expect(body, 'no `.react-flow__node` rule').toBeTruthy();
        // The node wrapper (0,1,0) is the base every card inherits its cursor from.
        const grabRule = cssRules(NODES_CSS)
            .find(r => r.selector === '.react-flow__node' && /cursor:\s*grab/.test(r.body));
        expect(grabRule, '.react-flow__node must set cursor: grab (the MOVE zone)').toBeTruthy();
    });

    it('EVERY card root gets grab from the shared block (one list, every card type)', () => {
        const roots = [
            'muybridge-card-node', 'mv2-card', 'segment-card', 'muybridge-import-card',
            'muybridge-sound-node', 'muybridge-output-node', 'muybridge-modifier-shell',
            'muybridge-sticky-note',
        ];
        for (const cls of roots) {
            const hit = cssRules(NODES_CSS)
                .find(r => r.selector.includes(`.react-flow__node .${cls}`) && /cursor:\s*grab/.test(r.body));
            expect(hit, `the shared block must give .${cls} cursor: grab`).toBeTruthy();
        }
    });

    it('MOVING a card = the CLOSED HAND — `.react-flow__node.dragging`', () => {
        const dragging = rulesMatching(NODES_CSS, '.react-flow__node.dragging');
        expect(dragging.length, 'no `.react-flow__node.dragging` rule').toBeGreaterThan(0);
        // At least one arm sets grabbing, and it must be !important so a nested
        // `pointer`/`grab` cannot flash a different cursor mid-drag.
        const grabbing = dragging.filter(r => /cursor:\s*grabbing\s*!important/.test(r.body));
        expect(grabbing.length, 'the dragging state must set cursor: grabbing !important').toBeGreaterThan(0);
        // It must cover the CARD ROOTS too (not just the wrapper), or a child rule wins.
        for (const cls of ['muybridge-card-node', 'mv2-card', 'segment-card']) {
            const hit = dragging.find(r => r.selector.includes(`.${cls}`) && /grabbing/.test(r.body));
            expect(hit, `dragging must hold grabbing over .${cls}`).toBeTruthy();
        }
    });

    it('a REAL button / menu / picker = the FINGER — and ONLY there', () => {
        // The button arm names a plain <button> AND `.nodrag button` (every in-card control
        // carries `nodrag`), plus the real ARIA roles a control can take.
        const buttonRules = cssRules(NODES_CSS)
            .filter(r => /cursor:\s*pointer/.test(r.body) && r.selector.includes('.react-flow__node'));
        expect(buttonRules.length, 'no `.react-flow__node ...` pointer rule').toBeGreaterThan(0);
        const selectors = buttonRules.map(r => r.selector).join(' ');
        expect(selectors).toMatch(/\.react-flow__node button/);
        expect(selectors).toMatch(/\.nodrag button/);
        expect(selectors).toMatch(/\[role="button"\]/);
        expect(selectors).toMatch(/\[role="menuitem"\]/);
    });

    it('a DISABLED control answers not-allowed, never the finger', () => {
        const disabled = cssRules(NODES_CSS)
            .filter(r => r.selector.includes('.react-flow__node') && r.selector.includes('disabled') && /cursor:\s*not-allowed/.test(r.body));
        expect(disabled.length, 'no `.react-flow__node …:disabled { cursor: not-allowed }` rule').toBeGreaterThan(0);
    });

    it('the CABLE zones + the `out` pip + every port = crosshair (or the cable cursor)', () => {
        // t_9375a8e2 — the cable SPOTS now carry the owner's Iconly "link" cursor image
        // (`url('/icons/cursors/cable.png') 16 16, crosshair`). The FALLBACK is still
        // crosshair; both forms count here.
        const crosshair = cssRules(NODES_CSS)
            .filter(r => r.selector.includes('.react-flow__node')
                && (/cursor:\s*crosshair/.test(r.body)
                    || /cursor:\s*url\(\s*['"]?\/icons\/cursors\/cable\.png['"]?\s*\)[^;]*crosshair/.test(r.body)));
        const all = crosshair.map(r => r.selector).join(' ');
        expect(all, 'the cable strips must be crosshair').toMatch(/\.mb-zone--cable/);
        expect(all, 'the out pip must be crosshair').toMatch(/hub--out/);
        expect(all, 'a port must be crosshair').toMatch(/\.react-flow__handle/);
    });

    it('text fields keep the CARET (never the hand)', () => {
        const text = cssRules(NODES_CSS)
            .filter(r => r.selector.includes('.react-flow__node') && /cursor:\s*text/.test(r.body));
        const all = text.map(r => r.selector).join(' ');
        expect(all).toMatch(/textarea/);
        expect(all).toMatch(/input/);
    });
});

describe('t_1750490c · NO whole-card element carries `cursor: pointer` (finger = buttons only)', () => {
    const FILES: Array<[string, string]> = [
        ['muybridge-nodes.css', NODES_CSS],
        ['segment-card.css', SEGMENT_CSS],
        ['muybridge-card-family.css', FAMILY_CSS],
        ['muybridge-card-zones.css', ZONES_CSS],
        ['styles/muybridge.css', APP_CSS],
    ];

    for (const cls of FULL_CARD_POINTER_CLASSES) {
        it(`no rule puts \`cursor: pointer\` on .${cls}`, () => {
            for (const [file, css] of FILES) {
                // A rule whose selector is EXACTLY this class (optionally with a state like
                // `.has-media`), never a rule that merely has it as an ancestor before a real
                // control (e.g. `.react-flow__node .mv2-card button`).
                for (const r of rulesMatching(css, cls)) {
                    const selectorNamesThisClassDirectly = new RegExp(`(^|[\\s,>+~])\\.${cls.replace(/[-]/g, '\\-')}(?![-\\w])`).test(r.selector)
                        // ...as the LAST compound (its own element), not an ancestor of a control.
                        && !/button|\[role=|:disabled|select|input|a\[/.test(r.selector);
                    if (selectorNamesThisClassDirectly && /cursor:\s*pointer/.test(r.body)) {
                        throw new Error(`${file}: .${cls} must NOT be cursor:pointer — ${r.selector.trim()}`);
                    }
                }
            }
            expect(true).toBe(true);
        });
    }

    it('the picture card poster is the MOVE zone — `.mv2-poster` is NOT pointer', () => {
        const poster = cssRules(APP_CSS).filter(r => /(^|[\s,])\.mv2-poster(?![-_\w])/.test(r.selector));
        expect(poster.length, '.mv2-poster rule not found').toBeGreaterThan(0);
        for (const r of poster) {
            expect(r.body, `.mv2-poster must not be cursor:pointer: ${r.selector.trim()}`)
                .not.toMatch(/cursor:\s*pointer/);
        }
    });

    it('the empty import body keeps its finger on the DROP control, never the full body', () => {
        // The body is the Move zone (grab); the small "click to browse" block carries the finger.
        const body = cssRules(NODES_CSS).find(r => r.selector.trim() === '.muybridge-import-card__body');
        expect(body, '.muybridge-import-card__body rule not found').toBeTruthy();
        expect(body!.body, 'the import body is the Move zone').toMatch(/cursor:\s*grab/);
        expect(body!.body, 'the import body must not be a full-size pointer').not.toMatch(/cursor:\s*pointer/);
        const drop = cssRules(NODES_CSS).find(r => r.selector.trim() === '.muybridge-import-card__drop');
        expect(drop, '.muybridge-import-card__drop rule not found').toBeTruthy();
        expect(drop!.body, 'the empty-state drop control carries the finger').toMatch(/cursor:\s*pointer/);
    });
});

describe('t_1750490c · the cable hint is an OVERLAY WORD, never a tooltip bubble', () => {
    it('no "Drag from here" / "Drop a cable anywhere" title remains on any card', () => {
        for (const [name, src] of [
            ['SegmentCard.tsx', SEGMENT_CARD],
            ['MuybridgeCard.tsx', CARD],
            ['MuybridgeCardNode.tsx', CARD_NODE],
            ['MuybridgeImportNode.tsx', IMPORT_NODE],
            ['MuybridgeSoundNode.tsx', SOUND_NODE],
        ] as const) {
            // A `title="…"` bubble — never any more for the cable hint.
            expect(src, `${name} still carries "Drag from here…" as a title`)
                .not.toMatch(/title="[^"]*Drag from here/i);
            expect(src, `${name} still carries "Drop a cable anywhere…" as a title`)
                .not.toMatch(/title="[^"]*Drop a cable anywhere/i);
        }
    });

    it('the Cable hint is an in-picture overlay: one word + soft tint + icon, no box', () => {
        // The overlay component is the zones helper: the word is plain ("Cable"),
        // the tint is a soft background, and there is NO border/pill around the word.
        expect(ZONES_CSS).toMatch(/\.mb-zone--cable:hover\s*\{\s*background:\s*rgba\(/);
        expect(ZONES_CSS).toMatch(/\.mb-zone:hover\s+\.mb-zone__word\s*\{\s*opacity:\s*1/);
        const word = cssRules(ZONES_CSS).find(r => r.selector.trim() === '.mb-zone__word');
        expect(word, '.mb-zone__word rule not found').toBeTruthy();
        expect(word!.body, 'the word is plain text — never a box/border').not.toMatch(/border\s*:\s*[^0]/);
    });
});

describe('t_9375a8e2 · the owner\'s Iconly art drives the cable pointer + the Cable overlay', () => {
    // Axon committed 32px cursor bitmaps (Iconly "link"/"unlink") on main:
    //   public/icons/cursors/cable.png      → the "start / drop a cable" pointer
    //   public/icons/cursors/cut-cable.png  → the Alt/Shift "cut this cable" pointer
    const CABLE_URL = /cursor:\s*url\(\s*['"]?\/icons\/cursors\/cable\.png['"]?\s*\)/;
    const CUTCABLE_URL = /cursor:\s*url\(\s*['"]?\/icons\/cursors\/cut-cable\.png['"]?\s*\)/;

    it('the cable spots use the Iconly cable cursor with the hotspot at 16 16 and crosshair kept as fallback', () => {
        // `url(<img>) <x> <y>, <fallback>` — the hotspot is the bitmap centre (32/2 = 16)
        // and crosshair stays the fallback so the rule degrades if the image is missing.
        const cable = cssRules(NODES_CSS).filter(r => CABLE_URL.test(r.body));
        expect(cable.length, 'no `cursor: url(/icons/cursors/cable.png)` rule in muybridge-nodes.css').toBeGreaterThan(0);
        for (const r of cable) {
            expect(r.body, `cable cursor must keep the 16 16 hotspot: ${r.selector.trim()}`).toMatch(/\/icons\/cursors\/cable\.png['"]?\s*\)\s+16\s+16/);
            expect(r.body, `cable cursor must keep crosshair as the fallback: ${r.selector.trim()}`).toMatch(/,\s*crosshair/);
        }
        // Every arm that meant "start a cable" — the out pip, a port, the shared group.
        const all = cable.map(r => r.selector).join(' ');
        expect(all, 'the out pip must use the cable cursor').toMatch(/hub--out/);
        expect(all, 'a port must use the cable cursor').toMatch(/\.react-flow__handle/);
    });

    it('the centre picture zones use the cable cursor too (muybridge-card-zones.css)', () => {
        const cable = cssRules(ZONES_CSS).filter(r => CABLE_URL.test(r.body));
        expect(cable.length, 'no cable-cursor rule in muybridge-card-zones.css').toBeGreaterThan(0);
        for (const r of cable) {
            expect(r.body, 'the zone cable cursor keeps crosshair as the fallback').toMatch(/,\s*crosshair/);
        }
        expect(cable.map(r => r.selector).join(' '), 'the cable STRIPS must carry it').toMatch(/\.mb-zone--cable/);
    });

    it('the "cut this cable" pointer uses the Iconly unlink cursor + its not-allowed fallback', () => {
        // t_942a0de1 SUPERSEDES the old `--alt-held` canvas arm: cutting is now a PLAIN click,
        // so the cut pointer is the HOVER arm (no key held) and the class it keys on is
        // `mb-cuttable` (stamped by `dressEdge`) — never the retired `muybridge-rf-canvas--alt-held`.
        const cut = cssRules(NODES_CSS)
            .filter(r => CUTCABLE_URL.test(r.body) && r.selector.includes('.react-flow__edge'));
        expect(cut.length, 'an edge rule must use the cut-cable cursor').toBeGreaterThan(0);
        expect(cut.map(r => r.selector).join(' '), 'the cut pointer hangs off the hover state')
            .toMatch(/\.mb-cuttable:hover/);
        expect(cut.map(r => r.selector).join(' '), 'the retired alt-held canvas class is gone')
            .not.toMatch(/alt-held/);
        for (const r of cut) {
            expect(r.body, 'the cut cursor keeps its 16 16 hotspot').toMatch(/\)\s+16\s+16/);
            expect(r.body, 'the cut cursor keeps not-allowed as the fallback').toMatch(/,\s*not-allowed/);
        }
    });

    it('the CABLE overlay word uses the Iconly `link` icon (white like the menus), not the Hugeicons wire', () => {
        // The overlay swapped `ElectricWireIcon` for `iconly('link')` — still PNG, no animation.
        expect(ZONES_TSX, 'the zone overlay must render the Iconly plug icon').toMatch(/iconly\(\s*['"]plug['"]\s*\)/);
        expect(ZONES_TSX, 'the Hugeicons cable wire icon must be gone from the overlay').not.toMatch(/ElectricWireIcon/);
        // "Move" keeps the Hugeicons cursor-move icon (no Iconly move art yet).
        expect(ZONES_TSX, 'the Move word keeps its CursorMoveIcon').toMatch(/CursorMoveIcon/);
    });

    it('the iconly-cursor TRAP is documented: cursor bitmaps must stay ≤32px', () => {
        // Browsers silently ignore a cursor image larger than 32px in either axis.
        expect(NODES_CSS + ZONES_CSS).toMatch(/32px/);
    });
});
