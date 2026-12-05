// @vitest-environment jsdom
/* Coverage room library (t_539e271a, §23/§24): pick one of the 20 ready rooms on the floor plan.
   applyRoom (PURE) for every room; typed side words win; actors + cameras keep id and place (clamped = said);
   old plans load and render as before; the panel's Room list and the AD's pickRoom give the identical saved plan. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {},
        listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mountForMenus, stOptions, stPick } from './st-select-helpers';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import {
    blockScene, describeSide, pickRoom, readSceneCoverage, RoomReplaceNeeded,
    openSceneCoverage, sceneCharacters } from '@/components/coverage/coverage-actions';
import { placePiece } from '@/components/coverage/dance-actions';
import { undoCoverage } from '@/lib/undo/coverage-undo';
import {
    applyRoom, applyRoomReport, defaultFloorPlan, describePlacement, emptySceneCoverage, libraryRoom,
    openingEnds, resizeRoom, roomBounds, roomChoices, sideLabel, ROOM_LIBRARY, ROOM_SHELF,
    type CameraSetup, type FloorPlan, type SceneCoverage,
} from '@/lib/coverage';

const IDS = ['bar', 'beach', 'bedroom', 'car-interior', 'church', 'classroom', 'concert-hall', 'diner', 'forest', 'hallway',
    'hospital-room', 'kitchen', 'living-room', 'office', 'parking-lot', 'park', 'restaurant', 'street-night', 'theatre', 'warehouse'];

const cam = (id: string, label: string, x: number, y: number, aim: { x: number; y: number }): CameraSetup => ({
    id, label, framing: 'MS' as never, lens: '24mm' as never, x, y, aim, subjectIds: [], lineIds: [], order: 0,
});

/** The plain room of a scene whose heading means no ready room (shot plan Step 5 lays the heading's room; these tests are not about it). */
const plainRoom = () => { openSceneCoverage('scene-1'); useProjectStore.getState().blockSceneCoverage('scene-1', sceneCharacters('scene-1')); };

describe('the library: 20 ready rooms, typed, copied from the room files', () => {
    it('has exactly the 20 rooms, each with 4 side words, inside the room, pieces sized on the shelf', () => {
        expect(ROOM_LIBRARY.map((r) => r.id).sort()).toEqual([...IDS].sort());
        for (const r of ROOM_LIBRARY) {
            expect(Object.keys(r.walls).sort()).toEqual(['East', 'North', 'South', 'West']);
            for (const p of r.pieces) expect(ROOM_SHELF.pieces[p.kind], `${r.id}: ${p.kind}`).toBeTruthy();
            for (const o of r.openings) expect(ROOM_SHELF.openings[o.kind], `${r.id}: ${o.kind}`).toBeTruthy();
        }
    });
    it('the pick-list: all 20, the scene\'s kind first', () => {
        const inside = roomChoices('interior'), outside = roomChoices('exterior');
        expect(inside).toHaveLength(20);
        expect(new Set(inside.map((c) => c.id))).toEqual(new Set(IDS));
        expect(inside[0].setting).toBe('interior');
        expect(outside[0].setting).toBe('exterior');
    });
});

describe('applyRoom on an empty scene — every room', () => {
    it.each(IDS)('%s → 4 sides North/East/South/West, size = w × d, pieces + openings inside, lights saved', (id) => {
        const room = libraryRoom(id)!;
        const empty = emptySceneCoverage('s1');
        const frozen = JSON.stringify(empty);
        const cov = applyRoom(empty, id);
        expect(JSON.stringify(empty)).toBe(frozen);          // a new object; the input is untouched
        const plan = cov.floorPlan;
        expect(plan.walls).toHaveLength(4);
        expect(plan.walls.map((w) => sideLabel(plan, w.id))).toEqual(['North', 'East', 'South', 'West']);
        expect(plan.setting).toBe(room.setting);
        expect(plan.northDeg).toBe(0);
        expect(plan.roomId).toBe(id);
        const b = roomBounds(plan);
        expect(b.maxX - b.minX).toBeCloseTo(room.w, 6);
        expect(b.maxY - b.minY).toBeCloseTo(room.d, 6);
        plan.walls.forEach((w) => expect(w.description).toBe(room.walls[sideLabel(plan, w.id) as 'North']));
        expect(plan.pieces).toHaveLength(room.pieces.length);
        for (const p of plan.pieces!) {
            expect(p.id.startsWith('room-')).toBe(true);
            expect(p.w! > 0 && p.d! > 0).toBe(true);
            expect(p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY, `${id}: ${p.name}`).toBe(true);
        }
        expect(new Set(plan.pieces!.map((p) => p.id)).size).toBe(plan.pieces!.length);
        expect(plan.openings).toHaveLength(room.openings.length);
        for (const o of plan.openings!) {
            const [a, z] = openingEnds(b, o);
            for (const pt of [a, z]) {
                expect(pt.x >= b.minX - 1e-6 && pt.x <= b.maxX + 1e-6 && pt.y >= b.minY - 1e-6 && pt.y <= b.maxY + 1e-6, `${id}: ${o.name}`).toBe(true);
            }
        }
        expect(plan.lights).toHaveLength(room.lights.filter((l) => l.on).length);
        for (const l of plan.lights!) expect(l.x >= b.minX && l.x <= b.maxX && l.y >= b.minY && l.y <= b.maxY, `${id}: ${l.name}`).toBe(true);
        // same input = same answer
        expect(JSON.stringify(applyRoom(emptySceneCoverage('s1'), id))).toBe(JSON.stringify(cov));
    });

    it('an unknown room throws in plain words', () => {
        expect(() => applyRoom(emptySceneCoverage('s1'), 'moon-base')).toThrow(/no ready room "moon-base"/);
    });

    it('resizing the room keeps each door on its side, the same distance from the side\'s middle', () => {
        const cov = applyRoom(emptySceneCoverage('s1'), 'diner');
        const room = libraryRoom('diner')!;
        const big = resizeRoom(cov, room.w + 2, room.d + 2);
        big.floorPlan.openings!.forEach((o, i) => {
            const was = cov.floorPlan.openings![i];
            expect(o.id).toBe(was.id);
            expect(o.side).toBe(was.side);
            expect(o.at).toBeCloseTo(was.at + 1, 6);
        });
    });
});

describe('the director\'s things survive', () => {
    const base = (): SceneCoverage => {
        const c = emptySceneCoverage('s1', defaultFloorPlan({ id: 's1', heading: 'INT. DINER - NIGHT' }));
        c.floorPlan.walls = c.floorPlan.walls.map((w) => (w.id === 'wall-1' ? { ...w, description: 'my own neon wall' } : w));
        c.actorPositions = { 'ent-a': { id: 'ent-a', name: 'Maya', x: 2, y: 2, facingDeg: 0 } as never, 'ent-b': { id: 'ent-b', name: 'Leo', x: 7.5, y: 5.5, facingDeg: 90 } as never };
        c.setups = [cam('set-1', '1A', 1, 1, { x: 4, y: 3 }), cam('set-2', '1B', 7.8, 5.8, { x: 2, y: 2 })];
        return c;
    };

    it('typed side words win; every other side gets the room\'s words; a second room replaces only room words', () => {
        const once = applyRoomReport(base(), 'diner');
        const north = once.next.floorPlan.walls.find((w) => sideLabel(once.next.floorPlan, w.id) === 'North')!;
        expect(north.description).toBe('my own neon wall');
        expect(once.keptSideWords).toEqual(['North']);
        const east = once.next.floorPlan.walls.find((w) => sideLabel(once.next.floorPlan, w.id) === 'East')!;
        expect(east.description).toBe(libraryRoom('diner')!.walls.East);
        const twice = applyRoom(once.next, 'office').floorPlan;
        expect(twice.walls.find((w) => sideLabel(twice, w.id) === 'North')!.description).toBe('my own neon wall');
        expect(twice.walls.find((w) => sideLabel(twice, w.id) === 'East')!.description).toBe(libraryRoom('office')!.walls.East);
    });

    it('a bigger room: actors and cameras keep ids AND places, nothing reported', () => {
        const c = base();
        const big = ROOM_LIBRARY.find((r) => r.w >= 9 && r.d >= 7 && r.setting === 'interior')!;
        const got = applyRoomReport(c, big.id);
        expect(got.clamped).toEqual([]);
        expect(got.next.actorPositions).toEqual(c.actorPositions);
        expect(got.next.setups).toEqual(c.setups);
    });

    it('a smaller room: ids kept, the ones outside are moved inside the walls and NAMED', () => {
        const c = base();
        const small = libraryRoom('car-interior')!;
        const got = applyRoomReport(c, small.id);
        expect(Object.keys(got.next.actorPositions).sort()).toEqual(['ent-a', 'ent-b']);
        expect(got.next.setups.map((s) => s.id)).toEqual(['set-1', 'set-2']);
        expect(got.clamped.length).toBeGreaterThan(0);
        expect(got.clamped).toContain('Leo');
        expect(got.clamped).toContain('camera 1B');
        const b = roomBounds(got.next.floorPlan);
        for (const a of Object.values(got.next.actorPositions)) expect(a.x <= b.maxX && a.y <= b.maxY && a.x >= b.minX && a.y >= b.minY).toBe(true);
        for (const s of got.next.setups) expect(s.x! <= b.maxX && s.y! <= b.maxY).toBe(true);
    });
});

describe('old projects (no openings, no piece sizes, no room) load and read exactly as before', () => {
    const old = (): FloorPlan => {
        const p = defaultFloorPlan({ id: 's' });
        delete p.northDeg;
        p.pieces = [{ id: 'pc-1', name: 'podium', x: 4, y: 3 }];
        return p;
    };
    it('the words are unchanged', () => {
        expect(describePlacement(old(), cam('c', '1A', 4, 5, { x: 4, y: 0 }), [])).toBe('Behind the subject we see the North side.');
    });
    it('the floor plan draws the old piece as the plain 0.6 m mark, no openings, no Room list without the action', () => {
        const cov = emptySceneCoverage('s', old());
        const html = renderToStaticMarkup(
            <FloorPlanPanel coverage={cov} selectedSetupId={null} onSelectSetup={() => {}}
                onMoveCamera={() => {}} onAimCamera={() => {}} onMoveActor={() => {}} onTurnActor={() => {}} />,
        );
        expect(html).toMatch(/data-piece="pc-1"[^>]*><rect x="3.7" y="2.7" width="0.6" height="0.6"/);
        expect(html).not.toContain('data-opening');
        expect(html).not.toContain('data-plan-room-pick');
        expect(html).toContain('>podium</text>');
    });
    it('a picked room draws its openings on their sides and its pieces at their real size', async () => {
        const cov = applyRoom(emptySceneCoverage('s'), 'diner');
        const html = renderToStaticMarkup(
            <FloorPlanPanel coverage={cov} selectedSetupId={null} onSelectSetup={() => {}}
                onMoveCamera={() => {}} onAimCamera={() => {}} onMoveActor={() => {}} onTurnActor={() => {}} onPickRoom={() => {}} />,
        );
        expect((html.match(/data-opening="/g) ?? []).length).toBe(libraryRoom('diner')!.openings.length);
        const counter = cov.floorPlan.pieces!.find((p) => /counter$/.test(p.name))!;     // a booth is drawn as benches + table
        const turned = counter.rot === 90 || counter.rot === 270;
        expect(html).toContain(`width="${turned ? counter.d : counter.w}"`);
        expect(html).toContain('data-plan-room-pick');
        expect(html).toMatch(/<button[^>]*data-value="diner"/);
        const m = await mountForMenus(
            <FloorPlanPanel coverage={cov} selectedSetupId={null} onSelectSetup={() => {}}
                onMoveCamera={() => {}} onAimCamera={() => {}} onMoveActor={() => {}} onTurnActor={() => {}} onPickRoom={() => {}} />);
        const rows = await stOptions(stPick(m.host, 'Ready room')!);
        m.unmount();
        expect(rows.find(r => r.value === 'diner')?.text).toBe('Diner');
        expect(rows.filter(r => /^[a-z-]+$/.test(r.value)).length).toBe(20);
    });
});

/* ─── the two doors: the panel's action and the AD tool give the same saved plan ─── */

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. DINER - NIGHT' },
    { id: 'a1', type: 'action', text: 'MAYA waits in a booth.' },
];
function fixture(): Project {
    const p = createProject('Rooms');
    p.id = 'proj-rooms';
    const s1 = createScene('INT. DINER - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['ent-maya'];
    p.scenes = [s1];
    p.bibleEntities = [{ id: 'ent-maya', name: 'Maya', type: 'character' }] as never;
    p.shotRows = [createShotRow('scene-1', 0, 'Wide of the diner', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['h1', 'a1'] })];
    return p;
}
beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Rooms', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

describe('two doors, one action: pickRoom (panel) and the AD pickRoom', () => {
    it('give the identical saved plan; the words say only what was saved', async () => {
        blockScene('scene-1');
        describeSide('scene-1', 'wall-2', 'my east words');
        const before = JSON.stringify(readSceneCoverage('scene-1'));
        const panel = pickRoom('scene-1', 'diner');
        const viaPanel = JSON.stringify(readSceneCoverage('scene-1'));
        expect(panel.words).toMatch(/^Diner: /);
        expect(panel.words).toContain('Your words for East were kept');

        useProjectStore.setState({ project: fixture() });
        blockScene('scene-1');
        describeSide('scene-1', 'wall-2', 'my east words');
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);
        const T = await import('@/lib/assistant-director/ad-coverage-tools');
        const res = await T.pickRoom.run({ scene: '1', room: 'the Diner' });
        expect(res.ok).toBe(true);
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(viaPanel);
        expect(res.message).toBe(panel.words);
    });

    it('one change: Ctrl+Z puts the old plan back', () => {
        plainRoom();
        blockScene('scene-1');
        const before = JSON.stringify(readSceneCoverage('scene-1'));
        pickRoom('scene-1', 'office');
        expect(readSceneCoverage('scene-1')!.floorPlan.roomId).toBe('office');
        expect(undoCoverage().ok).toBe(true);
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);
    });

    it('asks before replacing pieces the director placed (panel: thrown question; AD: refuses until replace=true)', async () => {
        blockScene('scene-1');
        placePiece('scene-1', { id: 'pc-mine', name: 'jukebox', x: 2, y: 2 });
        const before = JSON.stringify(readSceneCoverage('scene-1'));
        let err: unknown = null;
        try { pickRoom('scene-1', 'diner'); } catch (e) { err = e; }
        expect(err).toBeInstanceOf(RoomReplaceNeeded);
        expect((err as RoomReplaceNeeded).question).toMatch(/replaces the piece you placed in this room \(jukebox\)/);
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);   // nothing changed

        const T = await import('@/lib/assistant-director/ad-coverage-tools');
        const no = await T.pickRoom.run({ scene: '1', room: 'diner' });
        expect(no.ok).toBe(false);
        expect(no.message).toMatch(/jukebox.*Nothing changed yet.*replace=true/);
        expect(T.pickRoom.destroys!({ scene: '1', room: 'diner' })).toBeNull();
        expect(T.pickRoom.destroys!({ scene: '1', room: 'diner', replace: true })).toMatch(/^Replace the pieces, lights and doors you placed/);
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);
        const yes = await T.pickRoom.run({ scene: '1', room: 'diner', replace: true });
        expect(yes.ok).toBe(true);
        expect(readSceneCoverage('scene-1')!.floorPlan.pieces!.some((p) => p.id === 'pc-mine')).toBe(false);
    });

    it('an unknown room: the AD says so and nothing changes', async () => {
        blockScene('scene-1');
        const before = JSON.stringify(readSceneCoverage('scene-1'));
        const T = await import('@/lib/assistant-director/ad-coverage-tools');
        const res = await T.pickRoom.run({ scene: '1', room: 'spaceship' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/no ready room "spaceship"/);
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);
    });
});
