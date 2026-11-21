/* t_0683287c Blocking after "Read the room":
   - one shared piece rectangle (lib/coverage/piece-rect.ts) drawn by BOTH diagrams — a 13 m counter is 13 m long;
   - script staging on Rosie's (Axon's real read): Sal behind the counter on the kitchen side, Deke on a stool, Walt +
     June across ONE window booth facing each other, Maya on the open floor facing the front door; nobody inside a
     piece that is not a seat the script names; nobody within 0.6 m of anyone;
   - reblockFromScript (the ONE action, button in the Room list + the AD's reblockFromScript): re-stages an already
     blocked scene, asks first when the director moved someone by hand, ONE undo step, hand cameras never move.
   No paid calls: the room reader is mocked with the real Rosie's answer. */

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

import ROSIES from './fixtures/read-room-rosies.json';
const askSpy = vi.fn();
vi.mock('@/components/coverage/location-set-actions', async (orig) => ({
    ...(await orig<object>()),
    askRoomReader: (id: string) => askSpy(id),
}));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import {
    blockScene, moveActor, moveCamera, pickRoom, readRoomFromSet, readSceneCoverage, reblockFromScript, RoomReplaceNeeded,
    scriptSpotsOf, sceneSetRoom,
} from '@/components/coverage/coverage-actions';
import type { LocationSet3D } from '@/lib/coverage/location-set';
import { parseRoomAnswer } from '@/lib/set3d/room-landmarks';
import { undoCoverage } from '@/lib/undo/coverage-undo';
import { pieceRect, insidePiece } from '@/lib/coverage/piece-rect';
import { hasSpot, type SceneCoverage, type RoomPiece } from '@/lib/coverage';
import { reblockFromScript as reblockTool, readRoom, AD_COVERAGE_TOOLS } from '@/lib/assistant-director/ad-coverage-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';

const SCENE1 = [
    'A 1950s diner. Red vinyl booths under big windows to the street. A long chrome counter with red-topped stools. Black-and-white checkered floor.',
    'Behind the counter, SAL (50s), the cook, works the grill.',
    'On a counter stool, DEKE (40s), a trucker, reads a newspaper.',
    'In a red booth by the window, WALT (70s) and JUNE (70s) share a plate of pancakes.',
    'MAYA (30s) stands in the middle of the diner, holding a cup of coffee. She watches the front door.',
    'She lifts the cup and sips.',
    'Maya walks from the middle of the diner to the empty booth by the window.',
];
const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: "INT. ROSIE'S DINER - NIGHT" },
    ...SCENE1.map((text, i) => ({ id: `a${i + 1}`, type: 'action' as const, text })),
];
const READY_SET: LocationSet3D = { status: 'ready', worldId: 'w-1', metricScaleFactor: 1.63, builtFrom: 'main', startedAt: 1, builtAt: 2, room: { w: 7.7, d: 20.2, h: 3.3, camX: 3, camY: 15.2 } };
const CAST = ['Sal', 'Deke', 'Walt', 'June', 'Maya'];

function fixture(): Project {
    const p = createProject('Rosie');
    p.id = 'proj-rosie';
    const s1 = createScene("INT. ROSIE'S DINER - NIGHT", 0); s1.id = 'scene-1';
    s1.characterIds = CAST.map((n) => `ent-${n.toLowerCase()}`);
    p.scenes = [s1];
    p.bibleEntities = [
        ...CAST.map((n) => ({ id: `ent-${n.toLowerCase()}`, name: n, type: 'character' })),
        { id: 'loc-rosie', name: "INT. ROSIE'S DINER", type: 'location', media: { imageRef: 'img', colliderRef: 'col', panoramaRef: 'pano' }, set3d: READY_SET },
    ] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide of the diner', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['h1', 'a1', 'a2'], locationId: 'loc-rosie' }),
        createShotRow('scene-1', 1, 'Maya', { id: 'shot-b', shotFraming: 'MS', sourceLineIds: ['a5', 'a6'], locationId: 'loc-rosie' }),
    ];
    return p;
}

beforeEach(() => {
    askSpy.mockReset();
    askSpy.mockImplementation(async () => ({ answer: parseRoomAnswer(JSON.stringify(ROSIES)), room: useProjectStore.getState().project!.bibleEntities.find((e) => e.id === 'loc-rosie')!.set3d!.room! }));
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Rosie', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

/** Scene 1 blocked on the room read from Rosie's 3D set (Axon's real run). */
async function rosies(): Promise<SceneCoverage> {
    blockScene('scene-1');
    pickRoom('scene-1', 'set:loc-rosie', { replace: true });
    await readRoomFromSet('scene-1', { replace: true });
    return readSceneCoverage('scene-1')!;
}
const SEATS = /^(?:booth|stool|chair)$/;

describe('one shared piece rectangle (both diagrams)', () => {
    it('real size, 90°/270° swap w and d, old pieces = the 0.6 m mark', () => {
        expect(pieceRect({ id: 'c', name: 'counter', x: 3, y: 9, w: 0.5, d: 13 })).toEqual({ x: 2.75, y: 2.5, w: 0.5, d: 13, sized: true });
        expect(pieceRect({ id: 'c', name: 'counter', x: 3, y: 9, w: 0.5, d: 13, rot: 90 })).toMatchObject({ w: 13, d: 0.5 });
        expect(pieceRect({ id: 'c', name: 'counter', x: 3, y: 9, w: 0.5, d: 13, rot: 270 })).toMatchObject({ w: 13, d: 0.5 });
        expect(pieceRect({ id: 'p', name: 'podium', x: 1, y: 1 })).toEqual({ x: 0.7, y: 0.7, w: 0.6, d: 0.6, sized: false });
        expect(insidePiece({ id: 'c', name: 'counter', x: 3, y: 9, w: 0.5, d: 13 }, { x: 3.1, y: 14 })).toBe(true);
        expect(insidePiece({ id: 'c', name: 'counter', x: 3, y: 9, w: 0.5, d: 13 }, { x: 3.4, y: 14 })).toBe(false);
    });

    it('the Blocking diagram AND the Floor plan draw the saved 0.5 × 13 m counter 13 m long', async () => {
        const cov0 = await rosies();
        const counter: RoomPiece = { id: 'pc-counter', name: 'counter', x: 3.4, y: 9, w: 0.5, d: 13 };
        const cov: SceneCoverage = { ...cov0, floorPlan: { ...cov0.floorPlan, pieces: [counter] } };
        const blocking = renderToStaticMarkup(
            <BlockingDiagram coverage={cov} start={null} shot={null} modelGets={null} chainChoices={[]}
                fullScreen={false} onFullScreen={() => {}} onAimCamera={() => {}} onMoveCamera={() => {}} onSetMove={() => {}}
                onClearMove={() => {}} onChain={() => {}} onSetActorMove={() => {}} />);
        const plan = renderToStaticMarkup(<FloorPlanPanel coverage={cov} onSetSetting={() => {}} onRotateCompass={() => {}} onDescribeSide={() => {}} />);
        for (const h of [blocking, plan]) {
            const g = h.match(/<g[^>]*data-piece="pc-counter"[^>]*>\s*<rect([^>]*)>/);
            expect(g).not.toBeNull();
            expect(g![1]).toMatch(/ width="0\.5"/);
            expect(g![1]).toMatch(/ height="13"/);
            expect(g![1]).toMatch(/ x="3\.15"/);
            expect(g![1]).toMatch(/ y="2\.5"/);
        }
    });
});

describe('script staging on Rosie\'s (the room read from the 3D set)', () => {
    it('Sal behind the counter on the kitchen side · Deke on a stool · Walt + June across ONE window booth · Maya on open floor facing the front door', async () => {
        const cov = await rosies();
        const plan = cov.floorPlan;
        const pieces = plan.pieces ?? [];
        const counter = pieces.find((p) => p.name === 'counter')!;
        const spots = Object.fromEntries(scriptSpotsOf('scene-1').map((s) => [s.name.toLowerCase(), s]));
        for (const n of CAST) expect(spots[n.toLowerCase()]?.spot, n).toBeTruthy();
        const at = (n: string) => spots[n].spot!;
        const holds = (p: { x: number; y: number }) => pieces.filter((pc) => insidePiece(pc, p));

        // Sal: past the counter's far edge, the kitchen side (East); not inside the counter or the kitchen
        const cr = pieceRect(counter);
        // on the kitchen side of the counter: past its far edge (this read has the kitchen built against the counter, so the seam)
        expect(at('sal').x).toBeGreaterThanOrEqual(cr.x + cr.w - 1e-6);
        expect(at('sal').x).toBeLessThan(5);
        expect(spots.sal.where).toBe('behind the counter');
        // Deke: on ONE stool
        expect(holds(at('deke')).map((p) => p.name)).toEqual(['stool']);
        // Walt + June: the same booth, the one nearest the windows (West side), across the table, facing each other
        const wb = holds(at('walt')), jb = holds(at('june'));
        expect(wb.map((p) => p.name)).toEqual(['booth']);
        expect(jb.map((p) => p.id)).toEqual(wb.map((p) => p.id));
        expect(at('walt')).not.toEqual(at('june'));
        expect(Math.abs((spots.walt.facingDeg! - spots.june.facingDeg! + 360) % 360)).toBe(180);
        const towardJune = (Math.atan2(at('june').y - at('walt').y, at('june').x - at('walt').x) * 180) / Math.PI;
        expect(Math.round((towardJune + 360) % 360)).toBe(spots.walt.facingDeg);
        // Maya: open floor (inside no piece), near the room's middle, NOT on the stool row; facing the front door (North)
        expect(holds(at('maya'))).toEqual([]);
        const stoolX = pieces.find((p) => p.name === 'stool')!.x;
        expect(Math.abs(at('maya').x - stoolX)).toBeGreaterThan(0.4);
        expect(Math.abs(at('maya').y - 17.5 / 2)).toBeLessThan(1.5);
        expect(spots.maya.facingDeg).toBeGreaterThan(225);
        expect(spots.maya.facingDeg).toBeLessThan(315);
        expect(spots.maya.where).toBe('the middle of the room');
    });

    it('nobody inside a piece that is not a seat the script names; nobody within 0.6 m of anyone', async () => {
        const cov = await rosies();
        const spots = scriptSpotsOf('scene-1').filter((s) => s.spot);
        expect(spots).toHaveLength(5);
        for (const s of spots) {
            for (const pc of cov.floorPlan.pieces ?? []) if (insidePiece(pc, s.spot!)) expect(pc.name, s.name).toMatch(SEATS);
        }
        for (const a of spots) for (const b of spots) {
            if (a !== b) expect(Math.hypot(a.spot!.x - b.spot!.x, a.spot!.y - b.spot!.y), `${a.name}–${b.name}`).toBeGreaterThanOrEqual(0.6);
        }
    });
});

describe('reblockFromScript — re-stage an already blocked scene from the script, in one step', () => {
    it('re-runs the staging, ONE undo step; a camera placed by hand never moves, auto cameras re-place', async () => {
        await rosies();
        // the plan still holds the spots from before the room was read: re-block puts them where the script says
        const handCam = readSceneCoverage('scene-1')!.setups.find((s) => s.id === 'setup-shot-b')!;
        moveCamera('scene-1', handCam.id, { x: 2, y: 15 });
        const handNow = readSceneCoverage('scene-1')!.setups.find((s) => s.id === handCam.id)!;
        const before = readSceneCoverage('scene-1')!;
        const got = reblockFromScript('scene-1');
        const after = readSceneCoverage('scene-1')!;
        const script = Object.fromEntries(scriptSpotsOf('scene-1').map((s) => [s.id, s]));
        for (const n of CAST) {
            const id = `ent-${n.toLowerCase()}`;
            expect(after.actorPositions[id], n).toMatchObject({ x: script[id].spot!.x, y: script[id].spot!.y });
        }
        expect(after.setups.find((s) => s.id === handCam.id)).toMatchObject({ x: handNow.x, y: handNow.y, aim: handNow.aim });
        const auto = after.setups.find((s) => s.id === 'setup-shot-a')!;
        expect(hasSpot(auto)).toBe(true);
        expect(got.moved.sort()).toEqual(CAST.filter((n) => {
            const id = `ent-${n.toLowerCase()}`;
            const a = before.actorPositions[id];
            return !a || a.x !== after.actorPositions[id].x || a.y !== after.actorPositions[id].y || a.facingDeg !== after.actorPositions[id].facingDeg;
        }).sort());
        expect(got.words).toMatch(/^Re-blocked from the script/);
        expect(got.words).toMatch(/kept where you put it: /);
        // ONE undo step back to before
        expect(undoCoverage().ok).toBe(true);
        expect(JSON.stringify(readSceneCoverage('scene-1')!.actorPositions)).toBe(JSON.stringify(before.actorPositions));
        expect(JSON.stringify(readSceneCoverage('scene-1')!.setups)).toBe(JSON.stringify(before.setups));
    });

    it('someone moved by hand → the same ask-first card as picking a room; replace=true goes ahead', async () => {
        await rosies();
        reblockFromScript('scene-1');
        moveActor('scene-1', 'ent-maya', { x: 1, y: 16 });
        const before = JSON.stringify(readSceneCoverage('scene-1'));
        let err: unknown = null;
        try { reblockFromScript('scene-1'); } catch (e) { err = e; }
        expect(err).toBeInstanceOf(RoomReplaceNeeded);
        expect((err as RoomReplaceNeeded).question).toBe('Re-blocking from the script moves Maya, whom you placed by hand. Move them back to where the script says?');
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);
        reblockFromScript('scene-1', { replace: true });
        const maya = readSceneCoverage('scene-1')!.actorPositions['ent-maya'];
        const s = scriptSpotsOf('scene-1').find((x) => x.id === 'ent-maya')!;
        expect(maya).toMatchObject({ x: s.spot!.x, y: s.spot!.y });
        expect((maya as { byHand?: boolean }).byHand).toBeUndefined();
    });

    it('the Room list item and the AD tool are doors to the SAME action; readRoom points the AD at it', async () => {
        await rosies();
        const panel = renderToStaticMarkup(
            <FloorPlanPanel coverage={readSceneCoverage('scene-1')!} onSetSetting={() => {}} onRotateCompass={() => {}} onDescribeSide={() => {}}
                onPickRoom={() => {}} setRoom={sceneSetRoom('scene-1')} onReadRoom={() => {}} onReblock={() => {}} />);
        expect(panel).toContain('data-plan-reblock=""');
        expect(panel).toContain('Re-block from the script');

        expect(AD_COVERAGE_TOOLS).toContain(reblockTool);
        expect(CONFIRMS.reblockFromScript).toBeTruthy();
        expect(readRoom.description).toMatch(/reblockFromScript/);
        const res = await reblockTool.run({ scene: '1' });
        expect(res.ok).toBe(true);
        expect(res.message).toMatch(/^Re-blocked from the script/);
        moveActor('scene-1', 'ent-deke', { x: 1, y: 16.5 });
        const no = await reblockTool.run({ scene: '1' });
        expect(no.ok).toBe(false);
        expect(no.message).toMatch(/Deke, whom you placed by hand/);
        expect(no.message).toMatch(/call reblockFromScript again with replace=true/);
        expect(reblockTool.destroys?.({ scene: '1', replace: true })).toMatch(/^Move the people you placed by hand/);
        const yes = await reblockTool.run({ scene: '1', replace: true });
        expect(yes.ok).toBe(true);
    });
});
