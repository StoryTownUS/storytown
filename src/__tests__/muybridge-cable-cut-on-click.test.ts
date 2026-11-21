/* t_942a0de1 — Muybridge: a plain CLICK on a cable CUTS it; hover warns; the video
   frame choice moved to RIGHT-click.

   OWNER (Alejandro, 2026-10-25):
     · "if I click the cable, that should cut the cable… Shift-click is an extra step that
       makes no sense."
     · "hovering a cable should turn it red and show the cut pointer."
     · double-click opens NOTHING. A VIDEO cable's frame choice (First / Mid / Last / custom
       grab-scrubber) opens on RIGHT-click, in a box titled "Which frame".
     · a small ALWAYS-VISIBLE label at the cable's middle shows the current choice — plain
       text, no box, `pointer-events: none` so clicking the label still cuts.

   What this pins (the RULES, not the pixels):
     1. the click door is NOT gated on Shift/Alt, and hands the id to the ONE shared
        `handleEdgesChange` (never a private `setEdges` filter — the AD's disconnect door and
        the gold ask-first box both live behind that one call);
     2. the CUT is ONE undo step: the shared path snapshots on ANY removal batch, so the
        keyboard-delete test's harness (real `useUndoRedo`) proves cut → ONE undo → cable back
        with its own id;
     3. the menu is on `onEdgeContextMenu`, titled "Which frame", opens ONLY for a video;
     4. the still-image "…→ Image" box and the double-click door are GONE;
     5. the always-visible label reads the SAME `frame` key the menu writes;
     6. CSS: hover-red + the owner's cut cursor on `.mb-cuttable`, `!important` (the base
        `cursor: default !important` would otherwise win), armed on the interaction path too,
        suppressed while a cable is in flight, and the retired `--alt-held` arm is gone.

   ⚠️ TRAP — the COLOUR and the CURSOR must stay in ONE rule that also names
   `.react-flow__edge-interaction`. `SmoothBezierEdge` draws an 18px TRANSPARENT hit path;
   styling only `.react-flow__edge-path` leaves the fat clickable path with no warning at all. */

// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { applyEdgeChanges, type Edge, type EdgeChange } from '@xyflow/react';
import { useUndoRedo } from '../components/vpb/useUndoRedo';
import { dressEdge, frameChoiceLabel } from '../components/vpb/muybridge-edges';

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

const GRAPH = read('components/vpb/MuybridgeNodeGraph.tsx');
const EDGES_TSX = read('components/vpb/muybridge-edges.tsx');
const EDGE_TSX = read('components/vpb/SmoothBezierEdge.tsx');
const NODES_CSS = read('components/vpb/muybridge-nodes.css');

interface CssRule { selector: string; body: string }
function cssRules(css: string, needle?: string): CssRule[] {
    // Comments stripped first — prose before a rule's `{` otherwise parses as the selector.
    const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const out: CssRule[] = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
        const selector = m[1].trim();
        if (!needle || selector.includes(needle)) out.push({ selector, body: m[2] });
    }
    return out;
}

/** The two JSX doors on <ReactFlow>: onEdgeClick … onEdgeContextMenu … onEdgeDoubleClick.
 *  Comments are stripped so a TRAP that QUOTES the forbidden shape (the click door explains
 *  why "a private `setEdges(filter)`" is wrong) is not read as the bug itself. */
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const clickDoor = stripComments(GRAPH.slice(GRAPH.indexOf('onEdgeClick='), GRAPH.indexOf('onEdgeContextMenu=')));
const menuDoor = GRAPH.slice(GRAPH.indexOf('onEdgeContextMenu='), GRAPH.indexOf('onEdgeDoubleClick='));
const dblDoor = GRAPH.slice(GRAPH.indexOf('onEdgeDoubleClick='), GRAPH.indexOf('nodeTypes={'));

describe('t_942a0de1 · CLICK = CUT (the same door, no key held)', () => {
    it('the click door carries NO Shift/Alt gate', () => {
        expect(clickDoor, 'the click door must exist').not.toBe('');
        expect(clickDoor, 'a plain click must not be gated on a modifier key').not.toMatch(/shiftKey|altKey/);
        expect(clickDoor, 'Shift/Alt-click is retired, not a second branch').not.toMatch(/event\.shiftKey/);
    });

    it('it calls the ONE shared removal — never a private setEdges/filter', () => {
        expect(clickDoor).toMatch(/handleEdgesChange\(\[\{ type: 'remove', id: edge\.id \}\]/);
        // The assertion is on the ACTUAL call, not on the prose above it — the door's own
        // comment quotes the forbidden shape ("a private `setEdges(filter)` would…") to
        // explain WHY, and a whole-block grep would read that comment as the bug.
        const call = clickDoor.slice(clickDoor.indexOf('handleEdgesChange('));
        expect(call, 'a copy of the removal would skip the gold ask + the sound un-link')
            .not.toMatch(/setEdges\s*\(|\.filter\(/);
    });

    it('the shared removal still asks first for GOLD and still un-links a GREEN cable', () => {
        // The one door inherits both behaviours; the click must not have bypassed them.
        expect(GRAPH).toContain('Take shot ${label} off the timeline?');
        expect(GRAPH).toContain('unlinkShots(victims, Date.now(), facts)');
    });

    it('the Alt tracker + the `--alt-held` canvas class are GONE (no key tiers a cable)', () => {
        expect(GRAPH, 'no Alt keydown/keyup tracker may come back').not.toMatch(/setAltHeld/);
        expect(GRAPH).not.toMatch(/muybridge-rf-canvas--alt-held/);
        // The class name may still be NAMED in prose (the CSS TRAP explains what replaced it),
        // so the assertion is on the real selector, not on the string.
        expect(cssRules(NODES_CSS).map(r => r.selector).join(' '), 'no rule may key on the retired class')
            .not.toMatch(/alt-held/);
    });
});

/* ── Cut → Ctrl+Z, through the REAL undo primitive and React Flow's own edge reducer ── */
interface Harness {
    cut: (id: string) => void;
    undo: () => void;
    canUndo: () => boolean;
    edges: () => Edge[];
    unmount: () => void;
}

function mountEdges(initial: Edge[]): Harness {
    let edges = initial;
    const setEdges = (u: (e: Edge[]) => Edge[]) => { edges = u(edges); };
    const setNodes = (_u: (n: never[]) => never[]) => { /* no nodes in this graph */ };
    const api: { takeSnapshot: () => void; undo: () => void; canUndo: () => boolean } = {
        takeSnapshot: () => {}, undo: () => {}, canUndo: () => false,
    };
    function H() {
        const u = useUndoRedo(setNodes as never, setEdges, () => [] as never[], () => edges);
        api.takeSnapshot = u.takeSnapshot; api.undo = u.undo; api.canUndo = u.canUndo;
        return null;
    }
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    act(() => { root.render(React.createElement(H)); });

    // The component's removal path for a NON-gold batch, reproduced in lockstep with
    // `handleEdgesChange` (~:2586): ONE takeSnapshot before applying, then the change batch
    // into React Flow's own reducer. (The gold branch is covered by
    // `muybridge-canvas-disconnector.test.ts`; this is the plain cable a click cuts.)
    const cut = (id: string) => {
        const changes: EdgeChange[] = [{ type: 'remove', id }];
        api.takeSnapshot();
        setEdges(prev => applyEdgeChanges(changes, prev));
    };
    return {
        cut,
        undo: () => act(() => { api.undo(); }),
        canUndo: () => api.canUndo(),
        edges: () => edges,
        unmount: () => { act(() => { root.unmount(); }); container.remove(); },
    };
}

const mounted: Harness[] = [];
afterEach(() => { mounted.splice(0).forEach(h => h.unmount()); });

describe('t_942a0de1 · click-cut is ONE Ctrl+Z', () => {
    const pictureCable = (id: string): Edge => dressEdge({
        id, source: 'shot-3', target: 'segment-sA', sourceHandle: 'image-out', targetHandle: 'pictures', type: 'smoothBezier',
    } as Edge);

    it('click → cable gone → ONE undo → the SAME cable id is back', () => {
        const cable = pictureCable('edge-pic-1');
        const h = mountEdges([cable, pictureCable('edge-pic-2')]);
        mounted.push(h);
        expect(h.canUndo()).toBe(false);

        h.cut(cable.id);                       // the plain click
        expect(h.edges().map(e => e.id)).toEqual(['edge-pic-2']);
        expect(h.canUndo(), 'a cut must be undoable').toBe(true);

        h.undo();
        expect(h.canUndo(), 'ONE press consumed the whole step').toBe(false);
        const back = h.edges();
        expect(back.map(e => e.id).sort()).toEqual(['edge-pic-1', 'edge-pic-2']);
        // Identity by id — the restored cable is the very same one, not a rebuilt edge.
        expect(back.find(e => e.id === cable.id)).toMatchObject({ source: 'shot-3', target: 'segment-sA' });
    });
});

describe('t_942a0de1 · the frame choice: RIGHT-click on a VIDEO cable, nothing on a still', () => {
    it('the menu door lives on onEdgeContextMenu and preventDefaults', () => {
        expect(menuDoor, 'the right-click door must exist').not.toBe('');
        expect(menuDoor).toMatch(/event\.preventDefault\(\)/);
    });

    it('the menu opens ONLY when the source is a video — a still cable opens nothing', () => {
        expect(menuDoor).toMatch(/const isVideo = !!ms\?\.videoUrl \|\| \(isImport && sd\.mediaType === 'video'\)/);
        expect(menuDoor).toMatch(/if \(!isVideo\) return;/);
    });

    it('the pane "Add node" menu is CLOSED first — never two boxes on top of each other', () => {
        // React Flow's pane context menu fires on the CAPTURE phase, before this per-edge
        // handler, so preventDefault alone leaves the Add-node menu open underneath.
        expect(menuDoor).toMatch(/setContextMenu\(null\);\s*\n\s*event\.preventDefault\(\)/);
    });

    it('the box is titled "Which frame" and the old "What flows through this wire" is gone', () => {
        expect(GRAPH).toContain('<div className="muybridge-wire-frame-menu__title">Which frame</div>');
        expect(GRAPH).not.toMatch(/What flows through this wire/);
    });

    it('the still-image branch is REMOVED — no "→ Image" row, the menu is video-only', () => {
        expect(GRAPH).not.toMatch(/frameMenu\.isVideo && \[/);
        expect(GRAPH, 'the still row must be gone').not.toMatch(/frameMenu\.still \? <img/);
        expect(GRAPH, 'the box only exists for a video').toMatch(/<div className="muybridge-wire-frame-menu__title">Which frame<\/div>\s*\n\s*\{\[/);
    });

    it('keeping the frame-choice logic: First / Mid / Last / custom + the grab-scrubber', () => {
        for (const label of ['First frame', 'Mid frame', 'Last frame', 'Custom frame']) {
            expect(GRAPH, `the ${label} row must survive`).toContain(label);
        }
        // "Pick a frame" = the custom row still opens the grab-scrubber overlay.
        expect(GRAPH).toContain('setCustomPicker({ edgeId: frameMenu.edgeId, sourceNodeId: edge.source, videoUrl })');
        expect(GRAPH).toMatch(/<CustomFramePickerOverlay/);
    });

    it('double-click opens NOTHING', () => {
        expect(dblDoor, 'the double-click door must exist').not.toBe('');
        // An empty body: no setFrameMenu, no preview, no setShowPlayer.
        expect(dblDoor).not.toMatch(/setFrameMenu|setShowPlayer|setCustomPicker/);
        expect(dblDoor).toMatch(/onEdgeDoubleClick=\{\(_event, _edge\) => \{/);
    });
});

describe('t_942a0de1 · the always-visible frame label', () => {
    it('dressEdge stamps the video hint the label reads (and carries `mb-cuttable`)', () => {
        const video = dressEdge({ id: 'e1', source: 's', target: 't', sourceHandle: 'image-out', data: { videoSource: true } } as Edge);
        expect(video.className, 'every cable carries the hover-cut arm').toContain('mb-cuttable');
        expect((video.data as { videoSource?: boolean }).videoSource).toBe(true);
        // A STILL cable keeps its tier class and simply has no video hint.
        const still = dressEdge({ id: 'e2', source: 's', target: 't', sourceHandle: 'image-out' } as Edge);
        expect(still.className).toContain('muybridge-edge--editable');
        expect(still.className).toContain('mb-cuttable');
        expect((still.data as { videoSource?: boolean }).videoSource).toBeUndefined();
    });

    it('the label text is the owner’s words for the SAME `frame` key the menu writes', () => {
        expect(frameChoiceLabel(undefined)).toBe('First frame');
        expect(frameChoiceLabel('first')).toBe('First frame');
        expect(frameChoiceLabel('mid')).toBe('Mid frame');
        expect(frameChoiceLabel('last')).toBe('Last frame');
        expect(frameChoiceLabel('custom')).toBe('Picked frame');
    });

    it('the label is drawn by SmoothBezierEdge from that hint, via EdgeLabelRenderer', () => {
        expect(EDGE_TSX).toMatch(/import \{[^}]*EdgeLabelRenderer[^}]*\} from '@xyflow\/react'/);
        expect(EDGE_TSX).toMatch(/const isVideoCable = sourceHandleId === 'image-out'[\s\S]{0,80}videoSource/);
        expect(EDGE_TSX).toMatch(/<EdgeLabelRenderer>/);
        expect(EDGE_TSX).toContain('mb-edge-frame-label');
        expect(EDGE_TSX, 'the label reads the frame key').toMatch(/frameChoiceLabel\(\(data as \{ frame\?: string \}/);
        // The midpoint of the drawn cubic — the label must ride the cable, not a corner.
        expect(EDGE_TSX).toMatch(/3 \* \(sx \+ cpX\)[\s\S]{0,160}3 \* \(sy \+ cpY\)/);
    });

    it('CSS: plain small text, NO box, and pointer-events:none so a click still cuts', () => {
        const label = cssRules(NODES_CSS, '.mb-edge-frame-label')
            .find(r => r.selector.trim() === '.mb-edge-frame-label');
        expect(label, '.mb-edge-frame-label rule not found').toBeTruthy();
        expect(label!.body, 'the label must not eat the cable’s click').toMatch(/pointer-events:\s*none/);
        expect(label!.body, 'plain text — never a box behind the word').toMatch(/background:\s*none/);
        expect(label!.body, 'plain text — never a border around the word').toMatch(/border:\s*none/);
        expect(label!.body, 'plain small text').toMatch(/font-size:\s*11px/);
        // And the component asserts it inline too, so the meaning survives a CSS reload race.
        expect(EDGE_TSX).toMatch(/pointerEvents: 'none'/);
    });
});

describe('t_942a0de1 · CSS: hovering a cable says "this click cuts"', () => {
    const CUTCABLE_URL = /cursor:\s*url\(\s*['"]?\/icons\/cursors\/cut-cable\.png['"]?\s*\)/;

    it('the hover arm is keyed on `.mb-cuttable:hover`, not on a held key', () => {
        const cut = cssRules(NODES_CSS, 'mb-cuttable');
        expect(cut.length, 'no `.mb-cuttable` hover arm in muybridge-nodes.css').toBeGreaterThan(0);
        for (const r of cut) {
            expect(r.selector, `${r.selector} must be a :hover arm`).toMatch(/\.mb-cuttable:hover/);
        }
    });

    it('it reddens the cable AND arms the cursor, with `!important` (the base rule wins otherwise)', () => {
        const cut = cssRules(NODES_CSS, 'mb-cuttable');
        const red = cut.find(r => /stroke:\s*#ff4d4d/.test(r.body));
        expect(red, 'the hovered cable must turn red').toBeTruthy();
        expect(red!.body, 'without !important the base cursor rule beats it').toContain('!important');
        const cursor = cut.filter(r => CUTCABLE_URL.test(r.body));
        expect(cursor.length, 'the cut cursor must ride the hover arm').toBeGreaterThan(0);
        for (const r of cursor) {
            expect(r.body, `the cut cursor keeps !important + its not-allowed fallback: ${r.selector}`).toMatch(/,\s*not-allowed\s*!important/);
        }
    });

    it('the arm covers BOTH the drawn path and the 18px interaction path', () => {
        // SmoothBezierEdge draws a transparent strokeWidth:18 hit path — styling only the
        // visible hairline leaves the fat clickable cable with no warning and no cursor.
        const all = cssRules(NODES_CSS, 'mb-cuttable').map(r => r.selector).join(' ');
        expect(all, 'the visible path must be armed').toMatch(/\.react-flow__edge-path/);
        expect(all, 'the interaction path must be armed too').toMatch(/\.react-flow__edge-interaction/);
    });

    it('never while a cable is being dragged out of a port (html.mb-connecting)', () => {
        const cut = cssRules(NODES_CSS, 'mb-cuttable');
        for (const r of cut) {
            expect(r.selector, `${r.selector} must be suppressed mid-connect`).toMatch(/html:not\(\.mb-connecting\)/);
        }
        // The always-visible label hides mid-connect as well.
        expect(NODES_CSS).toMatch(/html\.mb-connecting\s+\.mb-edge-frame-label/);
    });

    it('the retired `--alt-held` arm is gone from the stylesheet', () => {
        expect(NODES_CSS).not.toMatch(/muybridge-rf-canvas--alt-held/);
    });

    it('the shortcut panel advertises the new gesture, not Alt+Click', () => {
        expect(GRAPH).toContain('<kbd>Click a cable</kbd>');
        expect(GRAPH).not.toMatch(/<kbd>Alt\+Click<\/kbd>/);
    });

    it('the hover TRAP is documented in the stylesheet (why !important + both paths)', () => {
        expect(NODES_CSS).toMatch(/TRAP[\s\S]{0,1200}\.react-flow__edge-interaction/);
        expect(NODES_CSS).toMatch(/TRAP[\s\S]{0,900}!important/);
    });
});
