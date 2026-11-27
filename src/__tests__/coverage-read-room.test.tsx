/* t_6e5c9cf8 "Read the room": readRoomFromSet (the ONE action), its two doors (the Room list item + the AD's readRoom),
   loud refusals, the ask-first replace card, every scene at the location in ONE undo step, the set camera moving with
   the re-origined room. No paid calls: the room reader (askRoomReader) is mocked with Axon's real Rosie's answer. */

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
import { stShownIn } from './st-select-helpers';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import {
    blockScene, pickRoom, readRoomFromSet, readSceneCoverage, RoomReplaceNeeded, sceneSetRoom,
} from '@/components/coverage/coverage-actions';
import { placePiece } from '@/components/coverage/dance-actions';
import type { LocationSet3D } from '@/lib/coverage/location-set';
import { parseRoomAnswer, landmarksToPlan } from '@/lib/set3d/room-landmarks';
import { undoCoverage } from '@/lib/undo/coverage-undo';
import { readRoom, READ_ROOM_ASK_RESTAGE, AD_COVERAGE_TOOLS } from '@/lib/assistant-director/ad-coverage-tools';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: "INT. ROSIE'S DINER - NIGHT" },
    { id: 'a1', type: 'action', text: 'Behind the counter, SAL works the grill.' },
    { id: 'h2', type: 'scene-heading', text: "INT. ROSIE'S DINER - LATER" },
    { id: 'a2', type: 'action', text: 'SAL wipes the counter.' },
];
const READY_SET: LocationSet3D = { status: 'ready', worldId: 'w-1', metricScaleFactor: 1.63, builtFrom: 'main', startedAt: 1, builtAt: 2 };
const ROOM = { w: 7.7, d: 20.2, h: 3.3, camX: 3, camY: 15.2 };

function fixture(set?: LocationSet3D): Project {
    const p = createProject('Rosie');
    p.id = 'proj-rosie';
    const s1 = createScene("INT. ROSIE'S DINER - NIGHT", 0); s1.id = 'scene-1';
    const s2 = createScene("INT. ROSIE'S DINER - LATER", 1); s2.id = 'scene-2';
    s1.characterIds = ['ent-sal']; s2.characterIds = ['ent-sal'];
    p.scenes = [s1, s2];
    p.bibleEntities = [
        { id: 'ent-sal', name: 'Sal', type: 'character' },
        { id: 'loc-rosie', name: "INT. ROSIE'S DINER", type: 'location', media: { imageRef: 'img', colliderRef: 'col', panoramaRef: 'pano' }, ...(set ? { set3d: set } : {}) },
    ] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide of the diner', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['h1', 'a1'], locationId: 'loc-rosie' }),
        createShotRow('scene-2', 0, 'Wide again', { id: 'shot-b', shotFraming: 'WS', sourceLineIds: ['h2', 'a2'], locationId: 'loc-rosie' }),
    ];
    return p;
}
const loc = () => useProjectStore.getState().project!.bibleEntities.find((e) => e.id === 'loc-rosie')!;
/** Both scenes on the set's room (the "From the 3D set" pick). */
function onSetRoom() {
    useProjectStore.setState({ project: fixture({ ...READY_SET, room: ROOM }) });
    for (const id of ['scene-1', 'scene-2']) { blockScene(id); pickRoom(id, 'set:loc-rosie'); }
}

beforeEach(() => {
    askSpy.mockReset();
    askSpy.mockImplementation(async () => ({ answer: parseRoomAnswer(JSON.stringify(ROSIES)), room: loc().set3d!.room! }));
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Rosie', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

describe('readRoomFromSet refuses loudly, in plain words, and asks nothing', () => {
    it('no ready set / not on the set\'s room → plain error, no reader call', async () => {
        blockScene('scene-1');
        await expect(readRoomFromSet('scene-1')).rejects.toThrow(/3D set of INT\. ROSIE'S DINER is not ready/);
        useProjectStore.setState({ project: fixture({ ...READY_SET, room: ROOM }) });
        blockScene('scene-1');
        pickRoom('scene-1', 'office');
        await expect(readRoomFromSet('scene-1')).rejects.toThrow(/not the room from the 3D set — pick "From the 3D set"/);
        expect(askSpy).not.toHaveBeenCalled();
    });

    it('the reader failing → its words, the plan stays as it was', async () => {
        onSetRoom();
        const before = JSON.stringify(readSceneCoverage('scene-1'));
        askSpy.mockRejectedValueOnce(new Error('The room of INT. ROSIE\'S DINER could not be read: quota exceeded'));
        await expect(readRoomFromSet('scene-1')).rejects.toThrow(/quota exceeded/);
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);
        expect(loc().set3d!.room!.read).toBeUndefined();
    });
});

describe('readRoomFromSet lays the room on EVERY scene at the location, in ONE undo step', () => {
    it('walls, pieces, doors, windows on both scenes; the set camera moves with the room; the toast counts them', async () => {
        onSetRoom();
        const got = await readRoomFromSet('scene-1');
        const want = landmarksToPlan(parseRoomAnswer(JSON.stringify(ROSIES)), ROOM);
        expect(askSpy).toHaveBeenCalledWith('loc-rosie');
        expect(got.sceneIds).toEqual(['scene-1', 'scene-2']);
        expect(got.words).toMatch(/^Read the room: 10 booths, 21 stools, counter, kitchen, 2 doors, 6 windows — check them on the Floor plan\./);
        for (const id of got.sceneIds) {
            const plan = readSceneCoverage(id)!.floorPlan;
            expect(plan.roomId).toBe('set:loc-rosie');
            expect(plan.pieces).toHaveLength(33);
            expect(plan.openings).toHaveLength(8);
            expect(plan.pieces!.map((p) => p.name)).toContain('counter');
        }
        const r = loc().set3d!.room!;
        expect(r.camX).toBeCloseTo(ROOM.camX - want.shift.x, 6);
        expect(r.camY).toBeCloseTo(ROOM.camY - want.shift.y, 6);
        expect(r.w).toBeCloseTo(want.walls.w, 6);
        expect(r.read?.pieces).toHaveLength(33);
        expect(sceneSetRoom('scene-1')).toMatchObject({ w: want.walls.w, d: want.walls.d });
        // ONE undo step brings back both plans AND the set's camera spot
        expect(undoCoverage().ok).toBe(true);
        for (const id of got.sceneIds) expect(readSceneCoverage(id)!.floorPlan.pieces ?? []).toEqual([]);
        expect(loc().set3d!.room).toMatchObject({ camX: 3, camY: 15.2, w: 7.7, d: 20.2 });
        expect(loc().set3d!.room!.read).toBeUndefined();
    });

    it('pieces the director placed → the SAME ask-first question as picking a room; replace=true goes ahead', async () => {
        onSetRoom();
        placePiece('scene-2', { id: 'pc-mine', name: 'jukebox', x: 2, y: 2 });
        const before = JSON.stringify(readSceneCoverage('scene-2'));
        let err: unknown = null;
        try { await readRoomFromSet('scene-1'); } catch (e) { err = e; }
        expect(err).toBeInstanceOf(RoomReplaceNeeded);
        expect((err as RoomReplaceNeeded).question).toBe('Reading the room replaces the piece you placed (jukebox). Replace it?');
        expect(askSpy).not.toHaveBeenCalled();
        expect(JSON.stringify(readSceneCoverage('scene-2'))).toBe(before);
        const got = await readRoomFromSet('scene-1', { replace: true });
        expect(readSceneCoverage('scene-2')!.floorPlan.pieces!.some((p) => p.name === 'jukebox')).toBe(false);
        expect(got.sceneIds).toContain('scene-2');
    });
});

describe('two doors, one action', () => {
    it('the Room list shows "Read the room" right under "From the 3D set" — only while the plan IS the set\'s room', () => {
        useProjectStore.setState({ project: fixture({ ...READY_SET, room: ROOM }) });
        blockScene('scene-1');
        const panel = () => renderToStaticMarkup(
            <FloorPlanPanel coverage={readSceneCoverage('scene-1')!} selectedSetupId={null} onSelectSetup={() => {}}
                onMoveCamera={() => {}} onAimCamera={() => {}} onMoveActor={() => {}} onTurnActor={() => {}} onPickRoom={() => {}}
                setRoom={sceneSetRoom('scene-1')} onReadRoom={() => {}} />,
        );
        expect(panel()).not.toContain('Read the room');
        pickRoom('scene-1', 'set:loc-rosie');
        expect(stShownIn(panel(), 'set:loc-rosie', 'From the 3D set (7.7 × 20.2 m)')).toBe(true);
        // the row order inside the opened list (Read the room right under From the 3D set): coverage-room-from-set.test.tsx (jsdom)
        expect(panel()).toMatch(/<button[^>]*aria-label="Ready room"/);
    });

    it('the AD\'s readRoom calls the same action, offers to re-stage from the script, and refuses with the replace question', async () => {
        expect(AD_COVERAGE_TOOLS).toContain(readRoom);
        onSetRoom();
        const res = await readRoom.run({ scene: '1' });
        expect(res.ok).toBe(true);
        expect(res.message).toMatch(/^Read the room: 10 booths, 21 stools, counter, kitchen, 2 doors, 6 windows/);
        expect(res.message.endsWith(READ_ROOM_ASK_RESTAGE)).toBe(true);
        expect(READ_ROOM_ASK_RESTAGE).toBe('Room read. Re-stage the scene from the script now?');
        expect(readSceneCoverage('scene-2')!.floorPlan.pieces).toHaveLength(33);

        placePiece('scene-1', { id: 'pc-mine', name: 'jukebox', x: 2, y: 2 });
        const no = await readRoom.run({ scene: '1' });
        expect(no.ok).toBe(false);
        expect(no.message).toMatch(/Replace them\?|Replace it\?/);
        expect(no.message).toMatch(/call readRoom again with replace=true/);
        expect(readRoom.destroys?.({ scene: '1', replace: true })).toMatch(/^Replace the pieces and doors you placed/);
    });
});
