/* t_b69416f6 — Muybridge cards: MOVE in the centre, CABLE on the sides — over the PICTURE only.

   OWNER (Alejandro, 2026-10-25): "MOVE in the centre, CABLE on the sides, inside the
   PICTURE only, one-word hover … the card's FRAME is untouchable."

   These tests read the real card sources + the shared zones helper + the CSS and pin:
     1. the zones are CHILDREN of each card's PICTURE box, NOT of the header/foot;
     2. the side strips carry a REAL React Flow `type="source"` handle, the centre has NONE;
     3. the overlay word is EXACTLY "Move" / "Cable" (one word — no sentence, no box);
     4. the shot card's cable strip is RIGHT only (its left side keeps the green sound plug);
     5. the retired long tooltips are gone;
     6. a strip drag reads as the SAME neutral hub source (one meaning rule). */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isCableStripHandle, isHubSourceHandle, CABLE_STRIP_LEFT, CABLE_STRIP_RIGHT, CONNECT_HUB_OUT } from '@/components/vpb/muybridge-connect';

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

const ZONES_TSX = read('components/vpb/muybridge-card-zones.tsx');
const ZONES_CSS = read('components/vpb/muybridge-card-zones.css');
const SEGMENT_CARD = read('components/vpb/SegmentCard.tsx');
const SEGMENT_CSS = read('components/vpb/segment-card.css');
const CARD_NODE = read('components/vpb/MuybridgeCardNode.tsx');
const CARD = read('components/vpb/MuybridgeCard.tsx');
const IMPORT_NODE = read('components/vpb/MuybridgeImportNode.tsx');
const SOUND_NODE = read('components/vpb/MuybridgeSoundNode.tsx');
const NODES_CSS = read('components/vpb/muybridge-nodes.css');
const GRAPH = read('components/vpb/MuybridgeNodeGraph.tsx');

/** The slice of `src` from `open` up to `close` (exclusive), or '' when either is missing. */
function between(src: string, open: string, close: string): string {
    const from = src.indexOf(open);
    if (from < 0) return '';
    const to = src.indexOf(close, from + open.length);
    return to < 0 ? src.slice(from) : src.slice(from, to);
}

/** Every CSS rule whose SELECTOR contains `needle`, as {selector, body}. Comments stripped
 *  first (prose before a rule's `{` would otherwise parse as part of the selector). */
function cssRules(css: string, needle: string): Array<{ selector: string; body: string }> {
    const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const out: Array<{ selector: string; body: string }> = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
        if (m[1].includes(needle)) out.push({ selector: m[1].trim(), body: m[2] });
    }
    return out;
}

/** True when any rule naming `needle` declares `position: relative` (the zones need a
 *  positioning context — a file may declare the same class twice). */
function hasRelativeContext(css: string, needle: string): boolean {
    const rules = cssRules(css, needle);
    return rules.length > 0 && rules.some(r => /position:\s*relative/.test(r.body));
}

/** The JSX of the element that opens at `openTagIndex`, balanced on <div>/</div>.
 *  Returns '' when the opening tag can't be found. Self-closing tags are skipped. */
function elementJsxAt(src: string, openTagIndex: number): string {
    if (openTagIndex < 0) return '';
    const tagEnd = src.indexOf('>', openTagIndex);
    if (tagEnd < 0) return '';
    // Self-closing opening tag (e.g. <div ... />) has no children.
    if (src[tagEnd - 1] === '/') return src.slice(openTagIndex, tagEnd + 1);
    // Walk forward counting <div …> opens against </div> closes until the element that
    // started at `openTagIndex` closes. A `<div … />` is SELF-CLOSING — it opens and
    // closes in one token, so it must NOT change the depth (the poster's take chips and
    // status dot are written that way; counting them unbalanced the scan and the header
    // block swallowed the whole card).
    // ONE CARD (2026-11-13): the box may be a component (<CardMedia>, <StCardHead>) — balance on ITS tag name.
    const tag = /^<([\w.]+)/.exec(src.slice(openTagIndex))?.[1] ?? 'div';
    const close = `</${tag}>`;
    let depth = 1;
    const re = new RegExp(`<${tag}\\b[^>]*?\\/?>|<\\/${tag}>`, 'g');
    re.lastIndex = tagEnd + 1;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
        if (m[0] === close) {
            depth -= 1;
            if (depth === 0) return src.slice(openTagIndex, m.index + close.length);
        } else if (!m[0].endsWith('/>')) {
            depth += 1;
        }
    }
    return src.slice(openTagIndex);
}

/** The JSX of an element whose opening tag contains `classNeedle`. */
function elementByClass(src: string, classNeedle: string): string {
    const at = src.indexOf(classNeedle);
    if (at < 0) return '';
    // Walk back to the element's `<` so the balance scan starts on the tag itself.
    const lt = src.lastIndexOf('<', at);
    return elementJsxAt(src, lt);
}

describe('t_b69416f6 · the zones helper is ONE component, reused by every card', () => {
    it('renders exactly one MOVE zone and the cable strips', () => {
        expect(ZONES_TSX).toContain('mb-zone--move');
        expect(ZONES_TSX).toContain('mb-zone--cable');
        expect(ZONES_TSX).toContain('mb-zone--left');
        expect(ZONES_TSX).toContain('mb-zone--right');
    });

    it('the CENTRE zone has NO <Handle> — a plain drag moves the card', () => {
        const moveBlock = between(ZONES_TSX, 'mb-zone--move', '</div>');
        expect(moveBlock, 'the move zone block must exist').not.toBe('');
        expect(moveBlock, 'the MOVE zone must carry NO handle').not.toMatch(/<Handle\b/);
    });

    it('each side strip carries a REAL React Flow source handle', () => {
        const sourceHandles = ZONES_TSX.match(/type="source"/g) ?? [];
        // exactly two: cable-left + cable-right
        expect(sourceHandles.length, 'one source handle per cable strip').toBe(2);
        expect(ZONES_TSX).toContain('id="cable-left"');
        expect(ZONES_TSX).toContain('id="cable-right"');
        // NEVER a target handle on a strip — a strip STARTS a cable.
        expect(ZONES_TSX, 'a cable strip is a source, never a target').not.toMatch(/type="target"/);
    });

    it('the one-word overlay is EXACTLY "Move" / "Cable" (no sentence, no box)', () => {
        // The literal words, as the owner wrote them, between the span tags.
        expect(ZONES_TSX).toMatch(/<span className="mb-zone__word">[\s\S]*?Move\s*<\/span>/);
        expect(ZONES_TSX).toMatch(/<span className="mb-zone__word">[\s\S]*?Cable\s*<\/span>/);
        // No sentence ever rides the overlay: the rendered zone text is one word.
        const words = [...ZONES_TSX.matchAll(/<span className="mb-zone__word">([\s\S]*?)<\/span>/g)]
            .map(m => m[1].replace(/<[^>]+>/g, '').trim());
        expect(words.length, 'one word per zone').toBeGreaterThanOrEqual(3);
        for (const w of words) {
            expect(['Move', 'Cable'], `overlay word must be one word, got "${w}"`).toContain(w);
        }
    });

    it('the strips are the SAME neutral hub source as the `out` pip (one meaning rule)', () => {
        expect(isCableStripHandle(CABLE_STRIP_LEFT)).toBe(true);
        expect(isCableStripHandle(CABLE_STRIP_RIGHT)).toBe(true);
        expect(isCableStripHandle(CONNECT_HUB_OUT)).toBe(false);
        expect(isCableStripHandle(null)).toBe(false);
        expect(isHubSourceHandle(CONNECT_HUB_OUT)).toBe(true);
        expect(isHubSourceHandle(CABLE_STRIP_LEFT)).toBe(true);
        expect(isHubSourceHandle('image-out')).toBe(false);
        // The canvas reads a strip drag through the hub rule (never a string literal).
        expect(GRAPH).toContain('isHubSourceHandle(');
    });
});

describe('t_b69416f6 · CSS: the zones live over the PICTURE, one word on hover', () => {
    it('the zone wrap is absolute INSIDE a picture box (positioning context)', () => {
        const wrap = between(ZONES_CSS, '.mb-zones {', '}');
        expect(wrap).toContain('position: absolute');
        expect(wrap).toContain('inset: 0');
    });

    it('the CENTRE zone lets a plain mouse-down through (MOVE works)', () => {
        const move = between(ZONES_CSS, '.mb-zone--move {', '}');
        expect(move, 'the move zone must not swallow the drag').toContain('pointer-events: none');
    });

    it('the side strips DO take the mouse (a drag starts a cable)', () => {
        const strip = between(ZONES_CSS, '.mb-zone--cable {', '}');
        expect(strip).toContain('pointer-events: auto');
        // ~20% of the picture width each, min 24px (owner).
        expect(strip).toMatch(/flex:\s*0 0 20%/);
        expect(strip).toMatch(/min-width:\s*24px/);
    });

    it('the word is hidden until the zone is hovered — plain text, no box/border', () => {
        const word = between(ZONES_CSS, '.mb-zone__word {', '}');
        expect(word, 'the word starts invisible').toMatch(/opacity:\s*0/);
        expect(ZONES_CSS, 'hover reveals it').toMatch(/\.mb-zone:hover\s+\.mb-zone__word\s*\{\s*opacity:\s*1/);
        expect(word, 'plain text — never a box/border around the word').not.toMatch(/border\s*:\s*[^0]/);
        expect(word, 'plain text — never a box behind the word').not.toMatch(/background\s*:/);
    });

    it('the picture box of every card is a positioning context the zones paint in', () => {
        expect(hasRelativeContext(SEGMENT_CSS, 'segment-front__media'), 'shot card picture box').toBe(true);
        expect(hasRelativeContext(NODES_CSS, 'muybridge-import-card__body'), 'import card picture box').toBe(true);
        expect(hasRelativeContext(NODES_CSS, 'muybridge-sound-node__wave-wrap'), 'sound card picture box').toBe(true);
        // The picture card's poster is the picture box — it must be a context too.
        // (Its rules live in the app stylesheet, read directly from the repo root.)
        const muybridgeCss = readFileSync(resolve(ROOT, 'styles/muybridge.css'), 'utf8');
        expect(hasRelativeContext(muybridgeCss, 'mv2-poster'), 'picture card poster box').toBe(true);
    });
});

describe('t_0e111b44 · the CENTRE "Move" word reads from the CARD hover, never its own', () => {
    /** Rule index of the first rule whose selector contains `needle`, or -1. */
    const indexOfSelector = (needle: string): number => {
        const src = ZONES_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
        const re = /([^{}]+)\{([^{}]*)\}/g;
        let i = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(src)) !== null) {
            if (m[1].includes(needle)) return i;
            i += 1;
        }
        return -1;
    };

    it('the TRAP is documented — the centre can never be revealed by its own :hover', () => {
        expect(ZONES_CSS, 'the next reader must not "fix" this by adding pointer-events')
            .toMatch(/TRAP[\s\S]{0,900}pointer-events: none/);
    });

    it('the reveal is keyed on `.react-flow__node:hover`', () => {
        expect(ZONES_CSS, 'the Move word must light up from the CARD hover')
            .toMatch(/\.react-flow__node:hover\s+\.mb-zone--move\s+\.mb-zone__word\s*\{\s*opacity:\s*1\s*;?\s*\}/);
        expect(ZONES_CSS, 'the soft tint follows the word').toMatch(/\.react-flow__node:hover\s+\.mb-zone--move\s*\{/);
    });

    it('the centre is STILL pointer-events: none (a plain drag moves the card)', () => {
        const move = between(ZONES_CSS, '.mb-zone--move {', '}');
        expect(move).toContain('pointer-events: none');
        // …which is exactly WHY the card-hover reveal exists: the zone's own :hover can't fire.
        expect(ZONES_CSS, 'a .mb-zone--move:hover reveal would be dead code')
            .not.toMatch(/\.mb-zone--move:hover\s+\.mb-zone__word/);
    });

    it('hidden while a CABLE strip is hovered (the strip owns that hover)', () => {
        expect(ZONES_CSS).toMatch(/\.mb-zones:has\(\.mb-zone--cable:hover\)\s+\.mb-zone--move\s+\.mb-zone__word\s*\{\s*opacity:\s*0/);
    });

    it('hidden while the card is being dragged', () => {
        expect(ZONES_CSS).toMatch(/\.react-flow__node\.dragging\s+\.mb-zone--move\s+\.mb-zone__word\s*\{\s*opacity:\s*0/);
    });

    it('hidden while a cable is in flight (html.mb-connecting)', () => {
        expect(ZONES_CSS).toMatch(/html\.mb-connecting\s+\.react-flow__node\s+\.mb-zone--move\s+\.mb-zone__word\s*\{\s*opacity:\s*0/);
    });

    it('the HIDE rules win on a specificity tie — they come AFTER the reveal in source order', () => {
        const reveal = indexOfSelector('.react-flow__node:hover .mb-zone--move .mb-zone__word');
        expect(reveal, 'the reveal rule must exist').toBeGreaterThan(-1);
        // Equal-specificity ties resolve to the LAST rule; the card-hover reveal is
        // `.react-flow__node:hover` (0,2,1) and the dragging cancel is
        // `.react-flow__node.dragging` (0,2,1) — so source order is the only thing
        // keeping the word off a card that is already moving.
        expect(indexOfSelector('.react-flow__node.dragging .mb-zone--move .mb-zone__word'), 'the dragging cancel must be after the reveal')
            .toBeGreaterThan(reveal);
        expect(indexOfSelector('html.mb-connecting .react-flow__node .mb-zone--move .mb-zone__word'), 'the in-flight cancel must be after the reveal')
            .toBeGreaterThan(reveal);
    });

    it('the CABLE strips keep their own zone hover (untouched by this fix)', () => {
        expect(ZONES_CSS).toMatch(/\.mb-zone:hover\s+\.mb-zone__word\s*\{\s*opacity:\s*1/);
        expect(ZONES_CSS).toMatch(/\.mb-zone--cable:hover\s*\{/);
    });
});

interface Case { name: string; src: string; pictureBoxClass: string; headerClass: string; footClass: string; sides: string }

const CARDS: Case[] = [
    {
        name: 'SegmentCard (shot card)',
        src: SEGMENT_CARD,
        pictureBoxClass: 'className="segment-front__media"',
        headerClass: 'segment-card__head',
        footClass: 'segment-card__foot',
        sides: 'right',           // its LEFT side keeps the green sound plug (audio-in)
    },
    {
        name: 'MuybridgeCard (picture card poster)',
        src: CARD,
        pictureBoxClass: 'className="mv2-poster"',
        headerClass: 'mv2-header',
        footClass: 'mv2-pills',
        sides: 'both',
    },
    {
        name: 'MuybridgeImportNode',
        src: IMPORT_NODE,
        pictureBoxClass: 'muybridge-import-card__body',
        headerClass: 'muybridge-import-card__header',
        footClass: 'muybridge-import-card__del',
        sides: 'both',
    },
    {
        name: 'MuybridgeSoundNode',
        src: SOUND_NODE,
        pictureBoxClass: 'className="muybridge-sound-node__wave-wrap"',
        headerClass: 'muybridge-sound-node__header',
        footClass: 'muybridge-sound-node__foot',
        sides: 'right',           // its audio-out rides the right edge
    },
];

describe('t_b69416f6 · every card mounts the zones INSIDE its PICTURE box', () => {
    for (const c of CARDS) {
        it(`${c.name}: <CardZones> is a child of the picture box (${c.sides} sides)`, () => {
            expect(c.src, `${c.name} must render <CardZones>`).toContain('<CardZones');
            const box = elementByClass(c.src, c.pictureBoxClass);
            expect(box, `${c.name}: picture box not found`).not.toBe('');
            expect(box, `${c.name}: <CardZones> must sit INSIDE the picture box`).toContain('<CardZones');
            // The strip mix the owner asked for: the shot + sound cards keep RIGHT only.
            if (c.sides === 'right') {
                expect(box, `${c.name}: cable strip must be RIGHT only`).toMatch(/<CardZones\s+sides="right"/);
            } else {
                expect(box, `${c.name}: both strips`).toMatch(/<CardZones\s*\/>/);
            }
        });

        it(`${c.name}: NO zone is mounted on the header or the foot (the frame is untouchable)`, () => {
            for (const [what, cls] of [['header', c.headerClass], ['foot', c.footClass]] as const) {
                const block = elementByClass(c.src, cls);
                expect(block, `${c.name}: ${what} block not found`).not.toBe('');
                expect(block, `${c.name}: a zone reached the ${what} — Take/engine/model live there`)
                    .not.toContain('<CardZones');
            }
        });
    }
});

describe('t_b69416f6 · the zones are never a child of a <button> (invalid HTML)', () => {
    for (const c of CARDS) {
        it(`${c.name}: <CardZones> is not rendered inside a button element`, () => {
            const at = c.src.indexOf('<CardZones');
            if (at < 0) return;
            // No `<button` opened after the last `</button>` before the zones.
            const before = c.src.slice(0, at);
            const lastOpen = before.lastIndexOf('<button');
            const lastClose = before.lastIndexOf('</button>');
            expect(lastOpen, `${c.name}: <CardZones> sits inside a <button>`).toBeLessThan(lastClose);
        });
    }
});

describe('t_b69416f6 · the retired long tooltips are gone; the hub/drop-anywhere path survives', () => {
    for (const [name, src] of [['SegmentCard', SEGMENT_CARD], ['MuybridgeImportNode', IMPORT_NODE], ['MuybridgeCardNode', CARD_NODE]] as const) {
        it(`${name}: no long tooltip sentence on a hub handle`, () => {
            expect(src, `${name} still carries the retired tooltip`).not.toMatch(/title="Drop a cable anywhere on this card"/);
            expect(src, `${name} still carries the retired tooltip`).not.toMatch(/title="Drag from here to cable this card to another"/);
        });

        it(`${name}: still mounts the whole-card drop target (drop-anywhere stays)`, () => {
            expect(src).toMatch(/id="in"/);
        });
    }
});
