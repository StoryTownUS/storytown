/* ═══════════════════════════════════════════════════════════════
   t_db1fc890 — THE COMPASS CABLE.

   OWNER (the owner, 2026-10-26):
     "I can only drag a blue cable. I need to drag the GOLD cable — gold means
      sequence: one image after another, like a timeline, which makes a video.
      Grab the cable from either side of the card. Then think of a compass: if I
      move the mouse DOWN (or UP) it becomes BLUE. If I move SIDEWAYS it becomes
      GOLD. The colour changes live while I move. And where it connects: if I
      connect to the SIDE of a card it is gold, to the TOP or BOTTOM it is blue."

   Two pure rules, ONE module (`muybridge-connect.ts`), plus the one builder the
   canvas's connect path runs (`buildCompassConnection`):

     1. `cableKindForDrag(dx, dy)`  — the COMPASS paints the live line.
        |angle from horizontal| ≤ 35° → 'sequence' (gold); else 'belonging' (blue).
        Below 12 px of travel → 'belonging' (today's default — no flicker at birth).

     2. `cableKindForDrop(pointX, pointY, targetRect)` — where it LANDS decides
        the FINAL kind: the target card's LEFT or RIGHT quarter → 'sequence';
        top / bottom / centre → 'belonging'.

     3. `buildCompassConnection(source, target, kind, srcRect, tgtRect)` — turns
        that decision into the REAL handle pair, or a LOUD refusal. Direction:
        target on the RIGHT of the source → source NEXT; target on the LEFT →
        the target comes BEFORE (swap the two). A card that can't carry gold
        (prompt, sound, …) is REFUSED with one plain sentence — never silently
        downgraded to a blue cable.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    cableKindForDrag,
    cableKindForDrop,
    buildCompassConnection,
    COMPASS_GOLD_DEG,
    COMPASS_MIN_TRAVEL_PX,
    CONNECT_HANDLES,
    type ConnectNodeKind,
} from '@/components/vpb/muybridge-connect';

/* A card rect as the canvas sees it (flow coordinates): 480 × 270. */
const RECT = { x: 100, y: 100, width: 480, height: 270 };

/* A point INSIDE the left quarter of RECT. */
const leftQuarter = { x: RECT.x + RECT.width * 0.1, y: RECT.y + RECT.height * 0.5 };
/* …its right quarter… */
const rightQuarter = { x: RECT.x + RECT.width * 0.9, y: RECT.y + RECT.height * 0.5 };
/* …and its dead centre (belongs to neither side). */
const centre = { x: RECT.x + RECT.width * 0.5, y: RECT.y + RECT.height * 0.5 };
/* The top and bottom middle strips. */
const topMiddle = { x: RECT.x + RECT.width * 0.5, y: RECT.y + 2 };
const bottomMiddle = { x: RECT.x + RECT.width * 0.5, y: RECT.y + RECT.height - 2 };

describe('t_db1fc890 · cableKindForDrag — the compass (sideways = gold, up/down = blue)', () => {
    it('declares the owner’s thresholds', () => {
        expect(COMPASS_GOLD_DEG).toBe(35);
        expect(COMPASS_MIN_TRAVEL_PX).toBe(12);
    });

    it('a SIDEWAYS drag is GOLD (sequence)', () => {
        expect(cableKindForDrag(100, 0)).toBe('sequence');
        expect(cableKindForDrag(-100, 10)).toBe('sequence');
    });

    it('an UP or DOWN drag is BLUE (belonging)', () => {
        expect(cableKindForDrag(0, 100)).toBe('belonging');
        expect(cableKindForDrag(0, -100)).toBe('belonging');
    });

    it('a 45° drag is BLUE — outside the 35° cone', () => {
        expect(cableKindForDrag(100, 100)).toBe('belonging');
    });

    it('below 12 px of travel it stays BLUE (no flicker at the start)', () => {
        expect(cableKindForDrag(5, 0)).toBe('belonging');
        // …and exactly 12 px on the axis already counts.
        expect(cableKindForDrag(12, 0)).toBe('sequence');
        expect(cableKindForDrag(11, 0)).toBe('belonging');
    });

    it('the 35° boundary is inclusive', () => {
        // 35° → dy = dx * tan(35°) = 100 * 0.700207… = 70.02 → still inside.
        expect(cableKindForDrag(100, 70)).toBe('sequence');
        // 71 px puts it just outside.
        expect(cableKindForDrag(100, 71)).toBe('belonging');
    });

    it('reads the ANGLE, not the sign of dy — a shallow drag down is still gold', () => {
        expect(cableKindForDrag(100, -70)).toBe('sequence');
        expect(cableKindForDrag(-100, -70)).toBe('sequence');
    });
});

describe('t_db1fc890 · cableKindForDrop — where it lands decides the FINAL kind', () => {
    it('the LEFT quarter of the card is GOLD (sequence)', () => {
        expect(cableKindForDrop(leftQuarter.x, leftQuarter.y, RECT)).toBe('sequence');
    });

    it('the RIGHT quarter of the card is GOLD (sequence)', () => {
        expect(cableKindForDrop(rightQuarter.x, rightQuarter.y, RECT)).toBe('sequence');
    });

    it('the TOP middle is BLUE (belonging)', () => {
        expect(cableKindForDrop(topMiddle.x, topMiddle.y, RECT)).toBe('belonging');
    });

    it('the BOTTOM middle is BLUE (belonging)', () => {
        expect(cableKindForDrop(bottomMiddle.x, bottomMiddle.y, RECT)).toBe('belonging');
    });

    it('the CENTRE is BLUE (belonging) — never a gold guess', () => {
        expect(cableKindForDrop(centre.x, centre.y, RECT)).toBe('belonging');
    });

    it('exactly on the 25% line is the side; just inside is the middle', () => {
        const quarterX = RECT.x + RECT.width * 0.25;
        expect(cableKindForDrop(quarterX, RECT.y + RECT.height / 2, RECT)).toBe('sequence');
        expect(cableKindForDrop(quarterX + 1, RECT.y + RECT.height / 2, RECT)).toBe('belonging');
        const threeQuarterX = RECT.x + RECT.width * 0.75;
        expect(cableKindForDrop(threeQuarterX, RECT.y + RECT.height / 2, RECT)).toBe('sequence');
        expect(cableKindForDrop(threeQuarterX - 1, RECT.y + RECT.height / 2, RECT)).toBe('belonging');
    });

    it('a point far outside the card is never gold', () => {
        expect(cableKindForDrop(RECT.x - 400, RECT.y + RECT.height / 2, RECT)).toBe('belonging');
        expect(cableKindForDrop(RECT.x + RECT.width + 400, RECT.y + RECT.height / 2, RECT)).toBe('belonging');
    });
});

describe('t_db1fc890 · buildCompassConnection — the REAL handle pair, or a LOUD refusal', () => {
    /* A and B are two STORYBOARD cards (`cardNode`), side by side. On the canvas these
       are the `shot-N` cards — kind `picture`, but each sits at a REAL timeline position,
       which is exactly what makes them orderable by `runGoldCable`. */
    const A = { x: 0,   y: 0, width: 480, height: 270 };
    const B = { x: 600, y: 0, width: 480, height: 270 };

    const SHOT: ConnectNodeKind = 'shot';
    const PICTURE: ConnectNodeKind = 'picture';

    it('gold joins sequence-out → sequence-in when B sits on the RIGHT of A', () => {
        const r = buildCompassConnection('shot-3', 'shot-7', 'sequence', SHOT, SHOT, A, B);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.meaning).toBe('timeline');
        expect(r.source).toBe('shot-3');
        expect(r.target).toBe('shot-7');
        expect(r.sourceHandle).toBe(CONNECT_HANDLES.sequenceOut);
        expect(r.targetHandle).toBe(CONNECT_HANDLES.sequenceIn);
    });

    it('when B sits on the LEFT of A the target comes BEFORE — the pair is swapped', () => {
        // Same two cards, but the DRAG started at B (right) and landed on A's side.
        const r = buildCompassConnection('shot-7', 'shot-3', 'sequence', SHOT, SHOT, B, A);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        // shot-3 is to the LEFT of shot-7 → shot-3 plays first → the wire runs 3 → 7,
        // whatever direction the hand dragged.
        expect(r.source).toBe('shot-3');
        expect(r.target).toBe('shot-7');
        expect(r.sourceHandle).toBe(CONNECT_HANDLES.sequenceOut);
        expect(r.targetHandle).toBe(CONNECT_HANDLES.sequenceIn);
    });

    it('a card that cannot carry gold REFUSES with one plain sentence', () => {
        const r = buildCompassConnection('prompt-1', 'shot-7', 'sequence', 'prompt', SHOT, A, B);
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.message).toBe('Gold cables join pictures and shots in order.');
    });

    it('a SOUND card cannot carry gold either', () => {
        const r = buildCompassConnection('sound-1', 'shot-7', 'sequence', 'sound', SHOT, A, B);
        expect(r.ok).toBe(false);
    });

    it('a STORYBOARD picture card (a `shot-N` card) CAN carry gold — it is ordered too', () => {
        const r = buildCompassConnection('shot-3', 'shot-7', 'sequence', PICTURE, PICTURE, A, B);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.sourceHandle).toBe(CONNECT_HANDLES.sequenceOut);
        expect(r.targetHandle).toBe(CONNECT_HANDLES.sequenceIn);
    });

    it('a LOOSE import (`pic-N`, no timeline position) refuses with the ONE sentence', () => {
        // `runGoldCable` can only order `shot-N` ids, so passing an import through would
        // fail later with a SECOND, different sentence — the builder refuses here instead.
        const r = buildCompassConnection('pic-1', 'shot-7', 'sequence', PICTURE, SHOT, A, B);
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.message).toBe('Gold cables join pictures and shots in order.');
    });

    it('“belonging” is not this builder’s job — it refuses so the caller falls back to the blue rule', () => {
        const r = buildCompassConnection('shot-3', 'shot-7', 'belonging', SHOT, SHOT, A, B);
        expect(r.ok).toBe(false);
    });
});

/* ─────────────────────────────────────────────────────────────────────────────
   THE WIRING. A pure helper with no caller is a bug that SHIPS GREEN, so the
   three live touch-points are pinned to source. (The canvas is far too big to
   render here — `@testing-library/react` is not installed — so these read the
   files, like the neighbours in this suite.) Each assertion turns RED the moment
   a refactor quietly unhooks the compass, which is exactly the failure that
   would look fine in `tsc` and in every other test.
   ───────────────────────────────────────────────────────────────────────────── */
const VPB = resolve(__dirname, '../components/vpb');
const readVpb = (f: string) => readFileSync(resolve(VPB, f), 'utf8');

describe('t_db1fc890 · the wiring (a helper nobody calls would ship green)', () => {
    it('the canvas IMPORTS all three compass helpers', () => {
        const g = readVpb('MuybridgeNodeGraph.tsx');
        expect(g).toMatch(/cableKindForDrag/);
        // t_a3557818: the canvas reaches cableKindForDrop THROUGH dropFromPointer (which calls it),
        // so the direct import went unused and was removed — pin the helper the canvas really calls.
        expect(g).toMatch(/dropFromPointer/);
        expect(g).toMatch(/buildCompassConnection/);
        expect(g).toMatch(/from '\.\/muybridge-connect'/);
    });

    it('the live line paints GOLD from the compass — and the canvas no longer defines its own', () => {
        const edges = readVpb('muybridge-edges.tsx');
        // The compass is asked, from a HUB source only — a legacy dot drag keeps its own colour.
        expect(edges).toMatch(/isHubSourceHandle\(fromHandle\?\.id\)/);
        expect(edges).toMatch(/cableKindForDrag\(toX - fromX, toY - fromY\)/);
        // …and the gold it paints is the SAME gold `muybridge-edge--sequence` uses.
        expect(edges).toMatch(/GOLD\.body/);

        const g = readVpb('MuybridgeNodeGraph.tsx');
        // The DUPLICATE drag-line the canvas used to carry is gone…
        expect(g).not.toMatch(/function KindConnectionLine\s*\(/);
        // …and the ONE live line is imported (t_4b69e2f7 widened this import to carry dressEdge
        // too, so match the named binding, not the whole clause).
        expect(g).toMatch(/import \{[^}]*\bKindConnectionLine\b[^}]*\} from '\.\/muybridge-edges'/);
    });

    it('the canvas reads the DROP from the POINTER ref, never from onConnectEnd (t_a3557818)', () => {
        const g = readVpb('MuybridgeNodeGraph.tsx');
        // The gesture is still wired to onConnectEnd…
        expect(g).toMatch(/onConnectEnd=\{handleConnectEnd\}/);
        // …but the drop the gold branch asks comes from the POINTER tracked during the
        // drag, because React Flow fires `onConnect` BEFORE `onConnectEnd`.
        expect(g).toMatch(/lastPointerRef\.current = \{ x: event\.clientX, y: event\.clientY \}/);
        expect(g).toMatch(/dropFromPointer\(pointer, screenToFlowPositionRef\.current, tgtRect\)/);
        expect(g).toMatch(/drop\?\.kind === 'sequence'/);
        // The stale-order mechanism is GONE: nothing writes a `lastDropRef` and nothing
        // gates the gold door on `drop.nodeId === connection.target`.
        expect(g).not.toMatch(/lastDropRef/);
        expect(g).not.toMatch(/drop\.nodeId === connection\.target/);
        // …and writes it through the SAME door a gold cable uses today — never a raw addEdge.
        expect(g).toMatch(/buildCompassConnection\(/);
        expect(g).toMatch(/runGoldCableRef\.current\(built\.source, built\.target\)/);
        // The refusal is LOUD (a toast), never a silent blue downgrade.
        expect(g).toMatch(/props\.onToast\?\.\(built\.message, 'warning'\)/);
    });

    it('the canvas tints the plug pointer gold while the compass says gold', () => {
        const g = readVpb('MuybridgeNodeGraph.tsx');
        // The class is toggled on the ROOT element during the gesture…
        expect(g).toMatch(/root\.classList\.toggle\('mb-connecting--gold', on\)/);
        // …and is ALWAYS cleared with the gesture, so it can never stick.
        expect(g).toMatch(/root\.classList\.remove\('mb-connecting--gold'\)/);

        const css = readVpb('muybridge-nodes.css');
        expect(css).toMatch(/html\.mb-connecting--gold/);
        expect(css).toMatch(/icons\/cursors\/cable-gold\.png/);
        // The gold cursor is the SAME plug art, gold-tinted — and it exists on disk.
        expect(existsSync(resolve(__dirname, '../../public/icons/cursors/cable-gold.png'))).toBe(true);
    });
});
