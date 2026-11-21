/* t_4b69e2f7 — "hover a cable = RED + scissors".
 *
 * Owner's words (2026-10-26): "once I connect a cable and I HOVER over it — blue or gold — the
 * cable becomes RED and the hover icon is the SCISSORS."
 *
 * The live board proved this was DEAD: the CSS arm (muybridge-nodes.css, the `.mb-cuttable:hover`
 * block) is right, but live cables carried NO `mb-cuttable` class — because the canvas held a
 * STALE DUPLICATE `function dressEdge` that never stamped it, and every canvas call site used that
 * copy while the correct one (muybridge-edges.tsx) was never called.
 *
 * This file locks all four halves of the fix:
 *   1. the canonical `dressEdge` stamps `mb-cuttable` on blue, green AND gold cables;
 *   2. the canvas SOURCE no longer shadows it (no duplicate `dressEdge`, no duplicate
 *      `KindConnectionLine`) — the same trap that bit KindConnectionLine before (t_db1fc890);
 *   3. the toolbar no longer carries the scissors button / its `cut-selected` command, and no
 *      ▼/▲ unicode glyph is left in its markup;
 *   4. the CSS arms are still in place AND nothing overrides the red with `!important`.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Edge } from '@xyflow/react';

import { dressEdge } from '../../components/vpb/muybridge-edges';
import { CanvasCornerControls } from '../../components/vpb/MuybridgeNodeGraph';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

const canvasSrc = read('components/vpb/MuybridgeNodeGraph.tsx');
/** The canvas with comments stripped — the CODE guards read this, so a comment explaining why a
 *  deleted door is gone (which may quote its old command token) can never fail the guard. */
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const canvasCode = stripComments(canvasSrc);
const css = read('components/vpb/muybridge-nodes.css');
const designCss = read('styles/st-design.css');

const bare = (sourceHandle: string, extra: Partial<Edge> = {}): Edge =>
    ({ id: 'e1', source: 'a', target: 'b', sourceHandle, targetHandle: 'in', ...extra }) as Edge;

describe('t_4b69e2f7 — every cable is cuttable on hover (dressEdge)', () => {
    // The three cable families the live board draws: blue (picture → shot), green (sound),
    // gold (the sequence/cut chain).
    const cases: Array<[string, string, string]> = [
        ['blue (picture cable)', 'image-out', 'muybridge-edge--editable'],
        ['green (sound cable)', 'audio-out', 'muybridge-edge--plain'],
        ['gold (sequence cable)', 'sequence-out', 'muybridge-edge--sequence'],
    ];

    for (const [name, handle, tierClass] of cases) {
        it(`${name} gets mb-cuttable + its own tier class`, () => {
            const dressed = dressEdge(bare(handle));
            expect(dressed.className).toContain('mb-cuttable');
            expect(dressed.className).toContain(tierClass);
        });
    }

    it('gold is a STRAIGHT wire (side-to-side), never a bezier loop over the pictures', () => {
        expect(dressEdge(bare('sequence-out')).type).toBe('straight');
        expect(dressEdge(bare('image-out')).type).toBe('smoothBezier');
    });

    it('dressEdge is idempotent — re-dressing a live edge keeps mb-cuttable (hydration path)', () => {
        const once = dressEdge(bare('sequence-out'));
        const twice = dressEdge(once);
        expect(twice.className).toContain('mb-cuttable');
        expect(twice.className).toContain('muybridge-edge--sequence');
    });
});

describe('t_4b69e2f7 — the canvas cannot shadow dressEdge again', () => {
    it('MuybridgeNodeGraph.tsx has no duplicate `function dressEdge`', () => {
        expect(canvasSrc).not.toMatch(/function\s+dressEdge/);
    });

    it('MuybridgeNodeGraph.tsx has no duplicate `function KindConnectionLine`', () => {
        expect(canvasSrc).not.toMatch(/function\s+KindConnectionLine/);
    });

    it('the canvas IMPORTS dressEdge from ./muybridge-edges', () => {
        expect(canvasSrc).toMatch(/import\s*\{[^}]*\bdressEdge\b[^}]*\}\s*from\s*'\.\/muybridge-edges'/);
    });
});

describe('t_4b69e2f7 — the toolbar scissors button is gone', () => {
    const html = renderToStaticMarkup(<CanvasCornerControls />);

    it('renders no cut button', () => {
        expect(html).not.toMatch(/cut/i);
    });

    it('keeps the buttons that stay (zoom in / zoom out / fit / arrange / send)', () => {
        for (const title of ['Zoom in', 'Zoom out', 'Fit', 'Arrange', 'Send']) {
            expect(html.toLowerCase()).toContain(title.toLowerCase());
        }
    });

    it('leaves no ▼/▲ unicode glyph in the markup (the direction arrow is Iconly)', () => {
        expect(html).not.toContain('▼');
        expect(html).not.toContain('▲');
    });

    it('the canvas CODE no longer defines the `cut-selected` command', () => {
        // Strip comments first: t_4b69e2f7 comments are allowed to say WHY the door is gone.
        expect(canvasCode).not.toContain('cut-selected');
    });

    it('the canvas CODE no longer defines `cutSelectedCables`', () => {
        expect(canvasCode).not.toContain('cutSelectedCables');
    });
});

describe('t_4b69e2f7 — the CSS arms really paint red + scissors, for every tier', () => {
    it('muybridge-nodes.css still has the mb-cuttable hover arm (stroke + cursor)', () => {
        expect(css).toContain('.react-flow__edge.mb-cuttable:hover');
        expect(css).toMatch(/stroke:\s*#ff4d4d\s*!important/);
        expect(css).toContain('/icons/cursors/cut-cable.png');
    });

    it('an !important stroke on any cable tier would kill the hover red — none may exist', () => {
        // The hover red is `stroke: #ff4d4d !important`; a tier rule with `stroke … !important`
        // that wins on specificity would silently cancel it. Grep them all.
        const offenders = css
            .split('\n')
            .filter((l) => /stroke\s*:/.test(l) && /!important/.test(l))
            .filter((l) => !/ff4d4d|#fff|white/i.test(l));
        expect(offenders).toEqual([]);
    });

    it('the direction arrow rotates via st-design.css data-dir rules (Iconly angle glyph)', () => {
        expect(designCss).toContain(".st-canvas-dir[data-dir='above']");
        expect(designCss).toContain(".st-canvas-dir[data-dir='below']");
        expect(designCss).not.toMatch(/\.st-canvas-dir\s*\{[^}]*content/);
    });
});
