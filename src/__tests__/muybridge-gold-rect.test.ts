/**
 * REPAIR #3 (t_0abff331) — the gold sideways drop reads a LIVE node rect.
 *
 * THE BUG: `nodeRectRef` (MuybridgeNodeGraph.tsx) read `n.internals?.positionAbsolute` off
 * `nodesRef.current`. Those are the APP's user nodes — the live shape is
 * `{id, type, position, data, measured}` and there is NO `internals` on them (only React
 * Flow's nodeLookup, behind `getInternalNode()`, has it). So the rect was ALWAYS null live:
 * `dropFromPointer` never ran, the drop `kind` was undefined, and `resolveSideDrop` returned
 * 'cancel' — every sideways gold drop silently connected nothing. The unit fixtures stayed
 * green because they FAKED `internals` on a user node: a shape the live app never has.
 *
 * These tests pin the LIVE shape (no `internals` on the user node) and the new 'unreadable'
 * decision, so a silent cancelling drop can never come back.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cardRectFrom, resolveSideDrop, dropFromPointer, UNREADABLE_DROP_MESSAGE } from '../components/vpb/muybridge-connect';

const __dirname = dirname(fileURLToPath(import.meta.url));
const GRAPH = readFileSync(resolve(__dirname, '../components/vpb/MuybridgeNodeGraph.tsx'), 'utf8');

/** The live shape Axon dumped: user keys are exactly id/type/position/data/measured. */
const LIVE_SHOT_16 = {
    id: 'shot-16',
    type: 'cardNode',
    position: { x: 5100, y: 60 },
    measured: { width: 480, height: 270 },
    data: {},
} as const;

describe('cardRectFrom — reads a rect from what a LIVE user node actually carries', () => {
    it('returns the absolute box from the user node alone (NO internals), size from measured', () => {
        const rect = cardRectFrom(LIVE_SHOT_16, undefined);
        expect(rect).toEqual({ x: 5100, y: 60, width: 480, height: 270 });
    });

    it('the LIVE rect makes a sideways release on shot-16 judge as a SEQUENCE drop', () => {
        const rect = cardRectFrom(LIVE_SHOT_16, undefined)!;
        // screenToFlow maps the released pointer to flow (5110,195) — inside the left strip.
        const screenToFlow = () => ({ x: 5110, y: 195 });
        const drop = dropFromPointer({ x: 761, y: 127 }, screenToFlow, rect);
        expect(drop).not.toBeNull();
        expect(drop!.kind).toBe('sequence');
        expect(drop!.px).toBe(10);
        expect(drop!.py).toBe(135);
    });

    it('prefers React Flow\'s internal node when the canvas supplies one', () => {
        // Internal abs is parent-aware and authoritative; measured wins from the internal node.
        const rect = cardRectFrom(
            { position: { x: 0, y: 0 }, measured: { width: 10, height: 10 } },
            { internals: { positionAbsolute: { x: 5100, y: 60 } }, measured: { width: 480, height: 270 } },
        );
        expect(rect).toEqual({ x: 5100, y: 60, width: 480, height: 270 });
    });

    it('refuses a parent-relative position as an absolute box (child card, no internal node)', () => {
        const rect = cardRectFrom({ position: { x: 40, y: 40 }, parentId: 'group-1', measured: { width: 480, height: 270 } }, undefined);
        expect(rect).toBeNull();
    });

    it('returns null when there is no node or no measurement', () => {
        expect(cardRectFrom(undefined, undefined)).toBeNull();
        expect(cardRectFrom({ position: { x: 1, y: 2 } }, undefined)).toBeNull();
    });
});

describe('resolveSideDrop — a release ON a card that cannot be judged SHOUTS, never a silent cancel', () => {
    it('overNodeId set + kind missing → unreadable (the old nodeRectRef shape)', () => {
        expect(resolveSideDrop({ fromHub: true, madeEdge: false, overNodeId: 'shot-16', kind: undefined })).toBe('unreadable');
    });

    it('overNodeId set + kind null → unreadable', () => {
        expect(resolveSideDrop({ fromHub: true, madeEdge: false, overNodeId: 'shot-16', kind: null })).toBe('unreadable');
    });

    it('unreadable is DISTINCT from cancel: released over EMPTY canvas stays a silent cancel', () => {
        expect(resolveSideDrop({ fromHub: true, madeEdge: false, overNodeId: null, kind: undefined })).toBe('cancel');
    });

    it('the judged cases are unchanged', () => {
        expect(resolveSideDrop({ fromHub: true, madeEdge: false, overNodeId: 'shot-16', kind: 'sequence' })).toBe('gold');
        expect(resolveSideDrop({ fromHub: true, madeEdge: false, overNodeId: 'shot-16', kind: 'belonging' })).toBe('blue');
        expect(resolveSideDrop({ fromHub: true, madeEdge: true, overNodeId: 'shot-16', kind: undefined })).toBe('none');
        expect(resolveSideDrop({ fromHub: false, madeEdge: false, overNodeId: 'shot-16', kind: undefined })).toBe('none');
    });
});

describe('wiring — the canvas reads the rect from React Flow, and toasts an unreadable drop', () => {
    it('nodeRectRef consults getInternalNode and delegates to the pure cardRectFrom', () => {
        expect(GRAPH).toMatch(/nodeRectRef[\s\S]{0,400}getInternalNode/);
        expect(GRAPH).toMatch(/return cardRectFrom\(n, internal\)/);
    });

    it('does NOT read internals off the app user nodes any more', () => {
        expect(GRAPH).not.toMatch(/n\.internals\?\.positionAbsolute/);
        expect(GRAPH).not.toMatch(/as unknown as \{ internals/);
    });

    it('imports the pure helper and the one unreadable sentence from muybridge-connect', () => {
        expect(GRAPH).toMatch(/cardRectFrom, UNREADABLE_DROP_MESSAGE/);
    });

    it('handleConnectEnd has the unreadable arm and toasts it', () => {
        expect(GRAPH).toMatch(/decision === 'unreadable'[\s\S]{0,600}UNREADABLE_DROP_MESSAGE/);
    });

    it('the shipped sentence is the one Axon asked for', () => {
        expect(UNREADABLE_DROP_MESSAGE).toBe("Couldn't read where the cable landed — try again");
    });
});
