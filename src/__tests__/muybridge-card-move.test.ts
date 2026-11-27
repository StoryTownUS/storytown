/* t_3eb9a950 — URGENT: the full-card cable target ate the mouse, so cards could not be MOVED.

   Owner, 2026-10-25: "I cannot move the card because the whole card now drags cable out."

   CAUSE (t_f326192d "whole card is the target"): the drop-target hub handle `id="in"` covers
   100% of every card. React Flow paints `.connectionindicator { pointer-events: all }` on a
   connectable TARGET handle EXACTLY when no cable is being dragged
   (`HandleComponent`: `connectionindicator: isConnectable && (!connectionInProcess …)`).
   The 100%-size hub was therefore the topmost hit target under a plain mouse-down → React Flow
   started a connection from it and the node could never be dragged. The base RF rule
   `.react-flow__handle { pointer-events: none }` did not save us because the hub rules carry no
   pointer-events of their own and `.connectionindicator` (0,2,0) won.

   FIX (CSS-first, both card families):
     · `html:not(.mb-connecting) …--in { pointer-events: none !important }` — never catch a
       plain mouse-down, so the card body drags it (MOVE).
     · `html.mb-connecting …--in { pointer-events: auto !important }` — while a cable is in
       flight the hub is live again, so a drop ANYWHERE on the card still connects.
   React Flow v12 puts NO `connecting` class on the pane (only `draggable`/`dragging`/
   `selection`), so `MuybridgeNodeGraph` tracks the gesture itself via onConnectStart/onConnectEnd
   and toggles `html.mb-connecting`. This test pins all three halves (2 CSS files + the wire). */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

const NODES_CSS = read('components/vpb/muybridge-nodes.css');
const CARD_CSS = read('components/vpb/segment-card.css');
const GRAPH = read('components/vpb/MuybridgeNodeGraph.tsx');
const SEGMENT_CARD = read('components/vpb/SegmentCard.tsx');
const CARD_NODE = read('components/vpb/MuybridgeCardNode.tsx');
const IMPORT_NODE = read('components/vpb/MuybridgeImportNode.tsx');

interface CssRule { selector: string; body: string; text: string }

/** Every rule whose SELECTOR contains the needle — returning the selector AND the body, so an
 *  assertion can check BOTH halves (a class lives in the selector, a declaration lives in the
 *  body; filtering bodies by a class name would never match). */
function rulesMatching(css: string, selectorNeedle: string): CssRule[] {
    const out: CssRule[] = [];
    // Strip comments FIRST: a prose comment mentioning `html.mb-connecting` sits directly before
    // the rule's `{`, so without this the comment text is parsed as part of the selector.
    const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
        if (m[1].includes(selectorNeedle)) out.push({ selector: m[1], body: m[2], text: m[1] + '{' + m[2] + '}' });
    }
    return out;
}

/** Rules whose SELECTOR names this hub class (the class is never in the body). */
function hubRules(rules: CssRule[], hubClass: string): CssRule[] {
    return rules.filter(r => r.selector.includes(hubClass));
}

/** The two CSS files and the hub class each card family uses for the whole-card `in` target. */
const FAMILIES: Array<[string, string, string]> = [
    ['muybridge-nodes.css', NODES_CSS, 'muybridge-rf-handle-hub--in'],
    ['segment-card.css', CARD_CSS, 'seg-port-hub--in'],
];

describe('t_3eb9a950 · the full-card `in` hub is a DROP ZONE, never a mouse trap', () => {
    for (const [file, css, hubClass] of FAMILIES) {
        it(`${file}: the ${hubClass} hub is pointer-events:none OUTSIDE the connecting state`, () => {
            const hit = hubRules(rulesMatching(css, 'html:not(.mb-connecting)'), hubClass);
            expect(hit.length, `no \`html:not(.mb-connecting) …${hubClass}\` rule in ${file}`).toBeGreaterThan(0);
            for (const r of hit) {
                expect(r.body, `${file}: ${r.selector.trim()}`).toMatch(/pointer-events:\s*none\s*!important/);
            }
        });

        it(`${file}: the ${hubClass} hub turns back ON only under html.mb-connecting`, () => {
            const hit = hubRules(rulesMatching(css, 'html.mb-connecting'), hubClass);
            expect(hit.length, `no \`html.mb-connecting …${hubClass}\` rule in ${file}`).toBeGreaterThan(0);
            for (const r of hit) {
                expect(r.body, `${file}: ${r.selector.trim()}`).toMatch(/pointer-events:\s*auto\s*!important/);
            }
        });

        it(`${file}: !important is REQUIRED — RF's .react-flow__handle.connectionindicator wins otherwise`, () => {
            // Pin the reason the fix uses !important on both arms, so nobody "tidies" it away.
            for (const arm of ['html:not(.mb-connecting)', 'html.mb-connecting']) {
                for (const r of hubRules(rulesMatching(css, arm), hubClass)) {
                    expect(r.body, `${file}: ${r.selector.trim()}`).toContain('!important');
                }
            }
        });

        it(`${file}: the connecting-state rules NEVER switch OFF the small \`out\` pip (cables still start)`, () => {
            // A `pointer-events:none` on `--out` in the non-connecting state (or an auto/off flip)
            // would break STARTING a cable — the exact opposite bug. `cursor`/`background` are
            // fine: t_db1fc890 adds `html.mb-connecting--gold … hub--out { cursor: … }` for the
            // gold compass pointer, which leaves the pip fully grabbable.
            for (const arm of ['html:not(.mb-connecting)', 'html.mb-connecting']) {
                for (const r of hubRules(rulesMatching(css, arm), 'hub--out')) {
                    if (/pointer-events:\s*none/.test(r.body)) {
                        throw new Error(`${file}: connecting-state rule switched the out pip off: ${r.selector.trim()}`);
                    }
                }
            }
        });
    }

    it('all THREE card files still MOUNT the whole-card `in` hub (the drop-anywhere feature survives)', () => {
        // The fix is CSS-only for the cards: no card may stop rendering the hub, or the
        // "drop a cable anywhere" promise breaks.
        const cards: Array<[string, string]> = [
            ['SegmentCard.tsx', SEGMENT_CARD],
            ['MuybridgeCardNode.tsx', CARD_NODE],
            ['MuybridgeImportNode.tsx', IMPORT_NODE],
        ];
        for (const [name, src] of cards) {
            expect(src, `${name} must mount the whole-card 'in' hub`).toMatch(/id="in"/);
            expect(src, `${name} must mount the one 'out' grab pip`).toMatch(/id="out"/);
        }
    });

    it('the `out` pip keeps its own grab affordance on both card families', () => {
        for (const [file, css] of FAMILIES) {
            const outRules = rulesMatching(css, 'hub--out');
            expect(outRules.length, `${file}: no hub--out rule`).toBeGreaterThan(0);
            // t_9375a8e2 — the pip now draws the owner's Iconly cable cursor, but the
            // crosshair FALLBACK must stay (`cursor: url(…cable.png) 16 16, crosshair`).
            expect(
                outRules.some(r => /cursor:\s*crosshair/.test(r.body)
                    || /cursor:\s*url\([^)]*cable\.png[^)]*\)[^;]*crosshair/.test(r.body)),
                `${file}: the out pip keeps its crosshair (or the cable cursor with crosshair fallback)`,
            ).toBe(true);
        }
    });
});

describe('t_3eb9a950 · the canvas tracks the connect gesture and puts the class on the ROOT', () => {
    it('the root class is documented in the graph source', () => {
        // React Flow v12 puts no `connecting` class on the pane (only draggable/dragging/
        // selection — see @xyflow/react dist), which is WHY we track it ourselves.
        expect(GRAPH).toContain('mb-connecting');
    });

    it('onConnectStart/onConnectEnd are wired into <ReactFlow>', () => {
        expect(GRAPH).toMatch(/onConnectStart=\{handleConnectStart\}/);
        expect(GRAPH).toMatch(/onConnectEnd=\{handleConnectEnd\}/);
    });

    it('the handlers add/remove the class on the ROOT element, and the effect cleans up', () => {
        // Anchor on the mount effect's own body — the comment above it also mentions
        // `mb-connecting`, so a naive first-indexOf would slice the comment, not the code.
        // (t_db1fc890 added the `gold` hook to this ref, so the literal changed.)
        const from = GRAPH.indexOf('connectGestureRef.current = { start: onStart, end: onEnd, gold: onGold };');
        expect(from, 'connect-gesture effect not found').toBeGreaterThan(-1);
        const upTo = GRAPH.indexOf('const isValidConnection = useCallback');
        expect(upTo, 'isValidConnection not found after the effect').toBeGreaterThan(from);
        // Prepend the declaration lines: the anchor sits just after them.
        const effect = GRAPH.slice(GRAPH.lastIndexOf('useEffect(', from), upTo);
        expect(effect, 'adds the class on start').toMatch(/classList\.add\('mb-connecting'\)/);
        expect(effect, 'removes the class on end').toMatch(/classList\.remove\('mb-connecting'\)/);
        expect(effect, 'targets document.documentElement (the ROOT, an ancestor of every card)').toContain('document.documentElement');
        // The unmount cleanup must drop a stuck class, or the hub would stay live forever.
        const cleanup = effect.slice(effect.indexOf('return () =>'));
        expect(cleanup).toMatch(/classList\.remove\('mb-connecting'\)/);
    });

    it('a card MOVE is not a connect gesture — the class only flips on connect start/end', () => {
        // onNodeDragStart must NOT set the class (a drag is a MOVE); only the connect handlers do.
        const dragStartBlock = GRAPH.slice(
            GRAPH.indexOf('const onNodeDragStart'),
            GRAPH.indexOf('const onNodeDragStart') + 600,
        );
        expect(dragStartBlock).not.toContain('mb-connecting');
    });
});
