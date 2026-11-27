/* GROUPS REMEMBER CARDS BY ID (house law: identity by id, never array position).
   - save: shot-N → shotrow-{id}; load: back to today's card, even after the pictures were reordered
   - old saves (shot-N): kept only when unambiguous, else dropped (counted for the toast)
   - a group saved collapsed comes back collapsed (cards hidden, outside cables on the chip)
   - Arrange: frames are occupied space. Pure functions only — no React, no network. */
import { describe, it, expect } from 'vitest';
import { persistGroupMembers, restoreGroupMembers, collapseGroupsOnLoad, unrerouteForSave } from '@/components/vpb/muybridge-wiring';
import { dropBelowFrames } from '@/components/vpb/muybridge-row-layout';

const FRAME = { x: 0, y: 0, w: 1000, h: 400 };

describe('a group saves and loads its cards by lasting id', () => {
    it('round-trips through a reorder: the same pictures come back, at their NEW list positions', () => {
        // Session 1: picture A is shot-5, B is shot-6.
        const saved = persistGroupMembers(['shot-5', 'shot-6', 'segment-s1'], new Map([['shot-5', 'shotrow-A'], ['shot-6', 'shotrow-B']]));
        expect(saved).toEqual(['shotrow-A', 'shotrow-B', 'segment-s1']);
        // Session 2: shots reordered — A is now shot-1, B is shot-0, and shot-5 is some other picture.
        const r = restoreGroupMembers(saved, {
            rowToIdx: new Map([['shotrow-A', 'shot-1'], ['shotrow-B', 'shot-0'], ['shotrow-Z', 'shot-5']]),
            idxToRow: new Map([['shot-1', 'shotrow-A'], ['shot-0', 'shotrow-B'], ['shot-5', 'shotrow-Z']]),
            liveShotIds: new Set(['shot-0', 'shot-1', 'shot-5']), positions: {}, frame: FRAME,
        });
        expect(r).toEqual({ ids: ['shot-1', 'shot-0', 'segment-s1'], dropped: 0 });
    });

    it('a deleted picture is dropped (counted), never re-attached to whoever took its spot', () => {
        const r = restoreGroupMembers(['shotrow-GONE', 'shotrow-A'], {
            rowToIdx: new Map([['shotrow-A', 'shot-0']]), idxToRow: new Map([['shot-0', 'shotrow-A']]),
            liveShotIds: new Set(['shot-0']), positions: {}, frame: FRAME,
        });
        expect(r).toEqual({ ids: ['shot-0'], dropped: 1 });
    });
});

describe('old saves (shot-N list positions) migrate only when unambiguous', () => {
    const maps = {
        rowToIdx: new Map([['shotrow-A', 'shot-0'], ['shotrow-B', 'shot-1']]),
        idxToRow: new Map([['shot-0', 'shotrow-A'], ['shot-1', 'shotrow-B']]),
        liveShotIds: new Set(['shot-0', 'shot-1', 'shot-2']),
        frame: FRAME,
    };
    it("kept when today's card at that position sits inside the group's frame", () => {
        expect(restoreGroupMembers(['shot-0'], { ...maps, positions: { 'shot-0': { x: 40, y: 40 } } })).toEqual({ ids: ['shot-0'], dropped: 0 });
    });
    it("dropped when today's card at that position is somewhere else (the pictures moved)", () => {
        expect(restoreGroupMembers(['shot-1'], { ...maps, positions: { 'shot-1': { x: 4000, y: 40 } } })).toEqual({ ids: [], dropped: 1 });
    });
    it('a picture with no lasting id keeps shot-N (that IS its id); a vanished one is dropped', () => {
        expect(restoreGroupMembers(['shot-2', 'shot-9'], { ...maps, positions: null })).toEqual({ ids: ['shot-2'], dropped: 1 });
    });
});

describe('a group saved COLLAPSED comes back collapsed', () => {
    const nodes = [
        { id: 'g1', type: 'groupNode', data: { collapsed: true, childNodeIds: ['shot-0', 'segment-s1'] } },
        { id: 'g2', type: 'groupNode', data: { collapsed: false, childNodeIds: ['shot-3'] } },
        { id: 'shot-0', type: 'shotCard', data: {} },
        { id: 'segment-s1', type: 'segmentNode', data: {} },
        { id: 'shot-3', type: 'shotCard', data: {} },
    ];
    const edges = [
        { id: 'in', source: 'shot-0', target: 'segment-s1' },                     // inside — untouched
        { id: 'out', source: 'segment-s1', target: 'shot-9', sourceHandle: 'sequence-out' },
        { id: 'feed', source: 'shot-7', target: 'shot-0', targetHandle: 'pictures' },
    ];
    it('its cards are hidden; the other group is untouched', () => {
        const { nodes: n } = collapseGroupsOnLoad(nodes, []);
        expect(n.filter(x => x.hidden).map(x => x.id)).toEqual(['shot-0', 'segment-s1']);
    });
    it('outside cables go on the chip with their real ends kept — and save back by their real ends', () => {
        const { edges: e } = collapseGroupsOnLoad(nodes, edges);
        expect(e[0]).toBe(edges[0]);
        expect(e[1]).toMatchObject({ source: 'g1', sourceHandle: 'group-source', target: 'shot-9' });
        expect(e[2]).toMatchObject({ source: 'shot-7', target: 'g1', targetHandle: 'group-target' });
        expect(unrerouteForSave(e[1])).toMatchObject({ source: 'segment-s1', sourceHandle: 'sequence-out', target: 'shot-9' });
        expect(unrerouteForSave(e[2])).toMatchObject({ source: 'shot-7', target: 'shot-0', targetHandle: 'pictures' });
    });
});

describe('Arrange: a group frame is occupied space', () => {
    const card = (id: string, x: number, y: number) => ({ id, x, y, w: 480, h: 270 });
    it('cards clear of every frame do not move', () => {
        expect(dropBelowFrames([card('a', 0, 0)], [{ id: 'g', x: 0, y: 1000, w: 600, h: 300 }], 60)).toBe(0);
    });
    it('a card that would land on a frame moves the whole band below it (with the gap)', () => {
        expect(dropBelowFrames([card('a', 0, 0), card('b', 540, 0)], [{ id: 'g', x: 500, y: -50, w: 600, h: 300 }], 60)).toBe(310);
    });
    it('keeps going past a second frame the first move ran into', () => {
        const dy = dropBelowFrames([card('a', 0, 0)], [{ id: 'g1', x: 0, y: 0, w: 600, h: 300 }, { id: 'g2', x: 0, y: 400, w: 600, h: 300 }], 60);
        expect(dy).toBe(760);
    });
});
