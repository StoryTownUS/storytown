/* Coverage — the Blocking cast list is compact (Axon's check, 1536×864 with the AD open). t_acff128a: it waits
   behind ONE plain "Cast ▸ N" on the info line ABOVE the diagram; opened, the scene's people come first, everyone else
   under "Not in this scene". Nothing removed: every name is still there and still drags onto the diagram. */

import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { castFold } from '@/lib/coverage';
import BlockingDiagram, { CHARACTER_DRAG_TYPE, startCharacterDrag } from '@/components/coverage/BlockingDiagram';
import { HALL } from './coverage-fixture';
import type { SceneCoverage } from '@/lib/coverage';

const noop = () => {};
const COV: SceneCoverage = { sceneId: 'scene-1', setups: [], lines: [], actorPositions: {}, floorPlan: HALL } as unknown as SceneCoverage;

// 2 in the scene + 20 who are not, given in a shuffled order
const OTHERS = Array.from({ length: 20 }, (_, i) => ({ id: `x${String(i).padStart(2, '0')}`, name: `Extra ${i}`, inScene: false }));
const CAST = [OTHERS[3], { id: 'maya', name: 'Maya', inScene: true }, ...OTHERS.filter((_, i) => i !== 3), { id: 'conductor', name: 'Conductor', inScene: true }];

function diagram(extra: Record<string, unknown> = {}) {
    return renderToStaticMarkup(<BlockingDiagram coverage={COV} start={null} shot={null} modelGets={null} chainChoices={[]}
        fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop} onClearMove={noop}
        onChain={noop} onSetActorMove={noop} placeable={CAST} onPlaceCharacter={noop} onPlaceLight={noop} {...extra} />);
}

describe('castFold (pure)', () => {
    it('the scene\'s people first, in the order given; the rest folded; nobody lost or doubled', () => {
        const f = castFold(CAST);
        expect(f.here.map((c) => c.id)).toEqual(['maya', 'conductor']);
        expect(f.folded.length).toBe(20);
        expect(f.folded.every((c) => !c.inScene)).toBe(true);
        expect([...f.here, ...f.folded].map((c) => c.id).sort()).toEqual(CAST.map((c) => c.id).sort());
        expect(castFold(CAST)).toEqual(f);   // same input = same answer
    });
    it('the fold line counts them in plain words', () => {
        expect(castFold(CAST).foldWords).toBe('20 not in this scene');
        expect(castFold([{ id: 'a', name: 'A', inScene: false }]).foldWords).toBe('1 not in this scene');
        expect(castFold([{ id: 'a', name: 'A', inScene: true }]).foldWords).toBe('');
    });
});

describe('Blocking: the cast list (t_acff128a: behind "Cast ▸ N" on the info line above the diagram)', () => {
    it('closed: ONE plain "Cast ▸ 22" — no names, no "not in this scene" line under the diagram', () => {
        const h = diagram();
        expect(h).toContain('Cast ▸ 22');
        expect(h).not.toContain('data-place-character="maya"');
        expect(h).not.toContain('not in this scene');
        // plain text: no boxed chips
        expect(h).not.toMatch(/data-place-characters=""[^>]*rounded border/);
        // it sits on the same line as the lights, after them, above the diagram
        expect(h.indexOf('Cast ▸')).toBeGreaterThan(h.indexOf('data-blocking-lights'));
        expect(h.indexOf('Cast ▸')).toBeLessThan(h.indexOf('<svg'));
    });
    it('opened: every name is reachable and draggable — the scene\'s people first, the rest under "Not in this scene"', () => {
        const h = diagram({ initialCastOpen: true });
        expect(h).toContain('Cast ▾ 22');
        for (const c of CAST) {
            expect(h, c.id).toMatch(new RegExp(`<button[^>]*draggable="true"[^>]*data-place-character="${c.id}"`));
        }
        expect(h.indexOf('data-place-character="conductor"')).toBeLessThan(h.indexOf('Not in this scene'));
        expect(h.indexOf('Not in this scene')).toBeLessThan(h.indexOf('data-place-character="x03"'));
        expect(h).toMatch(/data-cast-list=""[^>]*>|class="st-menu[^"]*"[^>]*data-cast-list/);
    });
    it('nobody outside the scene → no "Not in this scene" heading', () => {
        const h = diagram({ placeable: [{ id: 'maya', name: 'Maya', inScene: true }], initialCastOpen: true });
        expect(h).toContain('data-place-character="maya"');
        expect(h).not.toContain('Not in this scene');
    });
    it('only people outside the scene → still reachable', () => {
        const h = diagram({ placeable: OTHERS.slice(0, 2), initialCastOpen: true });
        expect(h).toContain('Cast ▾ 2');
        expect(h).toContain('data-place-character="x00"');
        expect(h).toContain('Drag a name onto the diagram');
    });
});

describe('drag still works', () => {
    it('a name\'s drag carries the character id the diagram\'s drop reads', () => {
        const data = new Map<string, string>();
        const dt = { setData: (k: string, v: string) => void data.set(k, v), effectAllowed: 'none' };
        startCharacterDrag(dt as unknown as DataTransfer, 'x07');
        expect(data.get(CHARACTER_DRAG_TYPE)).toBe('x07');
        expect(dt.effectAllowed).toBe('copy');
    });
    it('the diagram still takes the drop', () => {
        expect(diagram()).toContain('data-blocking-drop=""');
    });
});
