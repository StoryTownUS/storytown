/* t_df616d6f — Muybridge cards: the GOLD story dots are BACK and the little BLUE bottom
   dot is GONE (v1.98 Job 1, items 4 + 3).

   OWNER (Alejandro, 2026-10-26):
     · "The GOLD direction cable is gone. v1.97 had gold chain dots on the side for
        direction. Bring it back."          → item 4
     · "Remove the little blue dot at the bottom of cards. The side plug/cable replaces it."
                                            → item 3

   ROOT CAUSE (item 4): commit 49a5ec28 (t_f326192d, whole-card cables) added the blanket
   hide `.react-flow__node .muybridge-rf-handle { opacity: 0 !important; pointer-events: none
   !important }`, which hid EVERY role dot — including the gold story-order `sequence-in`
   (Position.Left) / `sequence-out` (Position.Right) dots and the modifier `--transition`
   pair. Live DOM showed sequence-in/out at 2×2 px, opacity 0.

   These tests read the REAL CSS and the REAL card sources as text (the project's established
   source-contract style — see muybridge-card-cursors.test.ts / muybridge-card-move.test.ts)
   and fail if:
     (a) the blanket hide can match a sequence handle again,
     (b) the sequence dots lose their visible GOLD colour,
     (c) the sequence dots are forced to `pointer-events: auto` at rest (cards would lose
         the MOVE grab to a dot),
     (d) the `out` hub pip regains a visible rest/hover background on any card family,
     (e) the `out` Handle disappears from a card (React Flow error 008 — see t_ae17bfe7). */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

const NODES_CSS = read('components/vpb/muybridge-nodes.css');
const SEGMENT_CSS = read('components/vpb/segment-card.css');

const CARD_NODE = read('components/vpb/MuybridgeCardNode.tsx');
const IMPORT_NODE = read('components/vpb/MuybridgeImportNode.tsx');
const SEGMENT_CARD = read('components/vpb/SegmentCard.tsx');
const MODIFIER_NODE = read('components/vpb/MuybridgeModifierNode.tsx');

interface CssRule { selector: string; body: string }

/** Every CSS rule as {selector, body}, comments stripped first so a prose comment sitting
 *  right before a rule's `{` (and these files are FULL of them) is not read as a selector. */
function cssRules(css: string): CssRule[] {
    const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const out: CssRule[] = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) out.push({ selector: m[1].trim(), body: m[2] });
    return out;
}

const rulesMatching = (css: string, needle: string) =>
    cssRules(css).filter(r => r.selector.includes(needle));

/* ── A STORY-ORDER dot is identified by the HANDLE ID React Flow stamps on it:
      `data-handleid="sequence-in"` (LEFT) / `data-handleid="sequence-out"` (RIGHT).
      The modifier card's `--transition` pair carries the SAME two ids, so these two
      selectors cover all three sequence-carrying card types.
      ⚠️ NEVER key this on the `--input` / `--output` CLASSES: they are shared by the
      hidden per-role dots (`--audio` on the import / sound / scene-audio cards, and the
      TOP/BOTTOM `--frame-in` / `--prompt` ports). A class-based exemption resurrects them. ── */
const SEQ_SELECTORS = ['[data-handleid="sequence-in"]', '[data-handleid="sequence-out"]'];
const isSequenceRule = (selector: string) => SEQ_SELECTORS.some(s => selector.includes(s));

describe('t_df616d6f · the blanket hide rule EXEMPTS the gold story dots (item 4)', () => {
    it('the rule that sets `opacity: 0` on .muybridge-rf-handle carries a :not() exemption for the sequence HANDLE IDS', () => {
        // Find EVERY rule that hides the GENERIC `.muybridge-rf-handle` class with opacity 0.
        // "Generic" = the class name is not immediately followed by a `-` (so `--input`,
        // `--output`, `--ghost` … are NOT the generic class). Each hit must exempt the
        // sequence handle ids, or a gold dot vanishes again (the t_f326192d regression).
        const hiders = cssRules(NODES_CSS).filter(r =>
            /\.muybridge-rf-handle(?![\w-])/.test(r.selector)
            && /opacity:\s*0(?![\d.])/.test(r.body));

        // There is still a hide rule (the per-role dots ARE hidden — that part is wanted).
        expect(hiders.length, 'no blanket `.muybridge-rf-handle { opacity: 0 }` rule left — the per-role dots would show').toBeGreaterThan(0);

        for (const r of hiders) {
            for (const sel of SEQ_SELECTORS) {
                expect(
                    r.selector,
                    `the hide rule must exempt ${sel} (add :not(${sel})) — got: ${r.selector.trim()}`,
                ).toContain(`:not(${sel})`);
            }
        }
    });

    it('the exemption is keyed on the HANDLE ID, never on the `--input` / `--output` CLASSES', () => {
        // The class route would also un-hide the green `--audio` dots (import card audio-out,
        // sound card audio-out, scene-audio in/out) and the TOP/BOTTOM frame/prompt ports —
        // all per-role dots the whole-card-cables law keeps HIDDEN. Pin the id choice.
        const hiders = cssRules(NODES_CSS).filter(r =>
            /\.muybridge-rf-handle(?![\w-])/.test(r.selector)
            && /opacity:\s*0(?![\d.])/.test(r.body));
        for (const r of hiders) {
            expect(r.selector, `the hide rule must not exempt by class (resurrects the audio/frame dots): ${r.selector.trim()}`)
                .not.toMatch(/:not\(\.muybridge-rf-handle--(input|output|transition)\)/);
        }
        // …and every style/pointer rule that deals in story-order dots does so by id.
        // The `--input`/`--output`/`--transition` classes are used by LEGACY dot styling
        // (the v1.97 gold rules further down the file) — that is fine; the trap is only a
        // rule that flips VISIBILITY or POINTER-EVENTS on those shared classes.
        const classOnly = cssRules(NODES_CSS).filter(r =>
            /\.muybridge-rf-handle--(input|output|transition)(?![\w-])/.test(r.selector)
            && /(opacity:\s*1\s*!important|pointer-events:\s*(auto|none)\s*!important)/.test(r.body)
            && !isSequenceRule(r.selector));
        expect(classOnly.map(r => r.selector.trim()),
            'a visibility/pointer rule keys on the shared --input/--output/--transition CLASSES — use the handle id').toEqual([]);
    });

    it('the plain `.react-flow__node .muybridge-rf-handle` selector no longer EXISTS (it hid the gold dots)', () => {
        // The exact selector that caused the regression. A rule whose selector is EXACTLY
        // `.react-flow__node .muybridge-rf-handle` matches the sequence handles too.
        const plain = cssRules(NODES_CSS).filter(r => r.selector.trim() === '.react-flow__node .muybridge-rf-handle');
        expect(plain.length, 'the old catch-all `.react-flow__node .muybridge-rf-handle` rule is back — it hides the gold dots').toBe(0);
    });

    it('all three sequence classes are actually MOUNTED by the cards (the rule names a live port)', () => {
        // t_50fc8b6f class of trap: a selector naming a port no card renders is a promise
        // the canvas silently breaks. The sequence dots must exist in the sources.
        expect(CARD_NODE, 'MuybridgeCardNode must mount sequence-in').toContain('id="sequence-in"');
        expect(CARD_NODE, 'MuybridgeCardNode must mount sequence-out').toContain('id="sequence-out"');
        expect(CARD_NODE, 'the sequence-in dot wears --input').toMatch(/muybridge-rf-handle--input/);
        expect(CARD_NODE, 'the sequence-out dot wears --output').toMatch(/muybridge-rf-handle--output/);
        expect(IMPORT_NODE, 'MuybridgeImportNode must mount sequence-in').toContain('id="sequence-in"');
        expect(IMPORT_NODE, 'MuybridgeImportNode must mount sequence-out').toContain('id="sequence-out"');
        expect(MODIFIER_NODE, 'the modifier transition pair wears --transition').toMatch(/muybridge-rf-handle--transition/);
    });

    it('the sequence dot classes are NOT gated on showMedia (ports mount from mount — t_ae17bfe7)', () => {
        // The import card renders its handles unconditionally; a gated sequence dot would
        // make React Flow error 008 the moment a saved gold wire re-hydrates.
        const seqBlock = IMPORT_NODE.slice(IMPORT_NODE.indexOf('id="sequence-in"') - 400, IMPORT_NODE.indexOf('id="sequence-out"') + 400);
        expect(seqBlock, 'the import sequence dots must not sit behind a showMedia gate')
            .not.toMatch(/\{\s*showMedia\s*&&/);
    });
});

describe('t_df616d6f · the gold story dots are VISIBLE and GOLD again (item 4)', () => {
    it('a rule gives the sequence dots a visible gold fill (border + radial-gradient on the pearl)', () => {
        // The modifier's `--transition` dot is exempt: it stays VISIBLE but keeps its own
        // compact amber (out of scope for this restyle), so exclude it from the gold check.
        const visible = cssRules(NODES_CSS).filter(r =>
            isSequenceRule(r.selector)
            && /opacity:\s*1/.test(r.body)
            // exclude the modifier ONLY: a rule whose SUBJECT class is `--transition`
            // (`--transition[data-handleid=…]`), not the exemption `:not(.…--transition)`.
            && !/\.muybridge-rf-handle--transition\[data-handleid/.test(r.selector));
        expect(visible.length, 'no rule restores `opacity: 1` on the sequence dots').toBeGreaterThan(0);
        for (const r of visible) {
            expect(r.body, `the visible sequence-dot rule must paint GOLD: ${r.selector.trim()}`)
                .toMatch(/--cascade-gold-(core|body|rim)/);
        }
        // …and the modifier's transition dots DO come back visible (their own amber look).
        const transitionVisible = cssRules(NODES_CSS).filter(r =>
            /\.muybridge-rf-handle--transition\[data-handleid/.test(r.selector)
            && /opacity:\s*1/.test(r.body));
        expect(transitionVisible.length, 'the modifier transition dots must be visible again').toBeGreaterThan(0);
    });

    it('the sequence dots keep the v1.97 gold radial-gradient pearl', () => {
        const goldRules = cssRules(NODES_CSS).filter(r =>
            isSequenceRule(r.selector)
            && /radial-gradient/.test(r.body)
            && /--cascade-gold-core/.test(r.body));
        expect(goldRules.length, 'the sequence dots lost the v1.97 gold radial-gradient').toBeGreaterThan(0);
    });

    it('a gold-coloured rule covers BOTH the sequence-in and sequence-out dots — none left colourless', () => {
        for (const sel of SEQ_SELECTORS) {
            const gold = cssRules(NODES_CSS).filter(r =>
                r.selector.includes(sel)
                && /--cascade-gold-(core|body|rim)/.test(r.body));
            expect(gold.length, `${sel} has no gold colour rule — that dot would render as a bare port`).toBeGreaterThan(0);
        }
    });

    it('the gold colours resolve to the real cascade palette vars (defined in the same file)', () => {
        // The gold dots read `--cascade-gold-*`; if those vars are missing the dot paints
        // transparent and the owner sees "the gold cable is gone" again.
        for (const v of ['--cascade-gold-core', '--cascade-gold-body', '--cascade-gold-rim']) {
            expect(NODES_CSS, `${v} is not defined in muybridge-nodes.css`).toMatch(new RegExp(`${v}\\s*:`));
        }
    });
});

describe('t_df616d6f · the visible gold dot does NOT steal the card MOVE (item 4)', () => {
    it('the sequence dots are `pointer-events: none !important` AT REST', () => {
        // Cards must keep moving: a plain mouse-down on a dot must not be swallowed by a
        // resting handle. The rest-state rule (no `html.mb-connecting`, no `:hover`) must
        // say none. RF's own `.connectionindicator` would otherwise turn it on.
        const rest = cssRules(NODES_CSS).filter(r =>
            isSequenceRule(r.selector)
            && /pointer-events:\s*none/.test(r.body)
            && !r.selector.includes('mb-connecting')
            && !r.selector.includes(':hover'));
        expect(rest.length, 'no rest-state `pointer-events: none` arm for the sequence dots').toBeGreaterThan(0);
        for (const r of rest) {
            expect(r.body, `the rest arm must use !important (RF's .connectionindicator wins a tie): ${r.selector.trim()}`)
                .toMatch(/pointer-events:\s*none\s*!important/);
        }
    });

    it('the dots turn grabbable ONLY while a cable is in flight (html.mb-connecting)', () => {
        const armed = rulesMatching(NODES_CSS, 'html.mb-connecting').filter(r =>
            isSequenceRule(r.selector));
        expect(armed.length, 'no `html.mb-connecting … sequence dot` arm — the dots could never start a cable')
            .toBeGreaterThan(0);
        for (const r of armed) {
            expect(r.body, `the in-flight arm must be pointer-events: auto !important: ${r.selector.trim()}`)
                .toMatch(/pointer-events:\s*auto\s*!important/);
        }
    });

    it('unconnected (ghost) sequence dots keep the v1.97 faint-at-rest look', () => {
        // v1.97: `--ghost` = opacity .3 / saturate .3, restored on hover. The restore must
        // beat the plain `opacity: 1` the sequence-dot rule sets, or ghosts stop reading
        // as "nothing wired here yet".
        const ghost = cssRules(NODES_CSS).filter(r =>
            isSequenceRule(r.selector)
            && r.selector.includes('--ghost'));
        expect(ghost.length, 'the sequence dots lost their ghost (unconnected) state').toBeGreaterThan(0);
        expect(
            ghost.some(r => /opacity:\s*0?\.3/.test(r.body)),
            'the sequence-dot ghost rule must fade to ~.3',
        ).toBe(true);
    });
});

describe('t_df616d6f · the little BLUE bottom dot is GONE (item 3)', () => {
    // The GEOMETRY rule of a pip is the one that places it (`bottom:`); other rules that
    // merely list `hub--out` (the shared cable-cursor group) say nothing about visibility.
    const pipRule = (css: string, cls: string) =>
        cssRules(css).filter(r =>
            r.selector.includes(cls)
            && /bottom:/.test(r.body)
            && !r.selector.includes(':hover')
            && !r.selector.includes('.connecting'));

    it('muybridge-nodes.css: the `out` hub pip has NO visible background at rest', () => {
        const rest = pipRule(NODES_CSS, 'muybridge-rf-handle-hub--out');
        expect(rest.length, 'no rest-state `.muybridge-rf-handle-hub--out` rule').toBeGreaterThan(0);
        for (const r of rest) {
            expect(r.body, `the out pip must be invisible at rest: ${r.selector.trim()}`)
                .toMatch(/(background:\s*transparent|opacity:\s*0)/);
            expect(r.body, `the out pip must not paint a blue background: ${r.selector.trim()}`)
                .not.toMatch(/background:\s*rgba\(79,\s*142,\s*247/);
        }
    });

    it('muybridge-nodes.css: the pip stays invisible on hover / in-flight too (the dot is retired)', () => {
        const hover = cssRules(NODES_CSS).filter(r =>
            r.selector.includes('muybridge-rf-handle-hub--out')
            && (r.selector.includes(':hover') || r.selector.includes('.connecting')));
        expect(hover.length, 'no hover/connecting arm for the out pip').toBeGreaterThan(0);
        for (const r of hover) {
            expect(r.body, `the out pip must not come back on hover/in-flight: ${r.selector.trim()}`)
                .toMatch(/(background:\s*transparent|opacity:\s*0)/);
        }
    });

    it('segment-card.css: the shot card\'s `seg-port-hub--out` is invisible at rest TOO', () => {
        const rest = pipRule(SEGMENT_CSS, 'seg-port-hub--out');
        expect(rest.length, 'no rest-state `.seg-port-hub--out` rule in segment-card.css').toBeGreaterThan(0);
        for (const r of rest) {
            expect(r.body, `the shot card's out pip must be invisible at rest: ${r.selector.trim()}`)
                .toMatch(/(background:\s*transparent|opacity:\s*0)/);
            expect(r.body, `the shot card's out pip must not paint a blue background: ${r.selector.trim()}`)
                .not.toMatch(/background:\s*rgba\(79,\s*142,\s*247/);
        }
    });

    it('segment-card.css: the shot card\'s pip stays invisible on hover / in-flight', () => {
        const hover = cssRules(SEGMENT_CSS).filter(r =>
            r.selector.includes('seg-port-hub--out')
            && (r.selector.includes(':hover') || r.selector.includes('.connecting')));
        expect(hover.length, 'no hover/connecting arm for the shot card out pip').toBeGreaterThan(0);
        for (const r of hover) {
            expect(r.body, `the shot card's out pip must not come back: ${r.selector.trim()}`)
                .toMatch(/(background:\s*transparent|opacity:\s*0)/);
        }
    });

    it('the `out` Handle is NOT deleted from any card (React Flow error 008 if a wired port vanishes)', () => {
        for (const [name, src] of [
            ['MuybridgeCardNode.tsx', CARD_NODE],
            ['MuybridgeImportNode.tsx', IMPORT_NODE],
            ['SegmentCard.tsx', SEGMENT_CARD],
        ] as const) {
            expect(src, `${name} must still mount the 'out' handle — cables attach to it`).toMatch(/id="out"/);
        }
    });

    it('the `out` pip KEEPS its grab affordance (invisible, but still starts a cable)', () => {
        // Only the VISIBLE dot goes. The element keeps its size + the cable cursor, or
        // there is no longer any way to start a cable from it (and the existing
        // crosshair/cable-cursor contracts in muybridge-card-move/muybridge-card-cursors break).
        for (const [file, css, cls] of [
            ['muybridge-nodes.css', NODES_CSS, 'muybridge-rf-handle-hub--out'],
            ['segment-card.css', SEGMENT_CSS, 'seg-port-hub--out'],
        ] as const) {
            const rules = rulesMatching(css, cls);
            expect(
                rules.some(r => /cursor:\s*(crosshair|url\([^)]*cable\.png[^)]*\)[^;]*crosshair)/.test(r.body)),
                `${file}: the invisible out pip lost its cable/crosshair cursor`,
            ).toBe(true);
            // The pip is never told to stop listening — RF's own `.connectionindicator`
            // gives it `pointer-events: all`, so a mousedown there still starts a cable.
            // (The segment-card half never declared `pointer-events` at all; the nodes.css
            //  half declares `auto`. Both are fine — `none` is the regression.)
            expect(rules.some(r => /pointer-events:\s*none/.test(r.body)),
                `${file}: the out pip was forced to pointer-events: none — the cable could not start`).toBe(false);
            // The whole-card `in` hub's connecting arms must NOT turn the `out` pip OFF
            // (muybridge-card-move.test.ts pins this too — kept here so the intent is local).
            // Only `pointer-events` is the regression here: t_db1fc890 legitimately adds a
            // `cursor` rule under `html.mb-connecting--gold` (the gold compass pointer), which
            // leaves the pip fully grabbable — a `pointer-events: none` never does.
            for (const arm of ['html:not(.mb-connecting)', 'html.mb-connecting']) {
                for (const r of rulesMatching(css, arm).filter(r => r.selector.includes(cls))) {
                    if (/pointer-events:\s*none/.test(r.body)) {
                        throw new Error(`${file}: connecting-state rule turned the out pip off: ${r.selector.trim()}`);
                    }
                }
            }
        }
    });
});
