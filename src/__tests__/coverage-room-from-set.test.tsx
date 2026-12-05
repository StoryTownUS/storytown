// @vitest-environment jsdom
/* t_49edd6c1: the floor plan FROM the 3D set. When a location's set becomes ready its room is measured from the
   collider (set3d.room, loud set3d.roomError on failure); the Ready room list shows "From the 3D set (w × d m)" first
   only when there is a room; opening a scene lays it only on a plan with no room yet; a director's room is never
   replaced without the existing replace question; the AD's pickRoom goes through the same door.
   No paid calls: the route, the downloads and the Bin are mocked; the collider is a GLB built here. */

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

// ── the collider: a box room, OpenCV axes ÷ scale (what World Labs ships) ──
type P = [number, number, number];
const SCALE = 1.63;
function glbOf(points: readonly P[]): ArrayBuffer {
    const floats = new Float32Array(points.length * 3);
    points.forEach((p, i) => floats.set(p, i * 3));
    const json = {
        asset: { version: '2.0' }, buffers: [{ byteLength: floats.byteLength }],
        bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: floats.byteLength }],
        accessors: [{ bufferView: 0, componentType: 5126, count: points.length, type: 'VEC3' }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    };
    let j = new TextEncoder().encode(JSON.stringify(json));
    const pad = (4 - (j.length % 4)) % 4;
    if (pad) { const k = new Uint8Array(j.length + pad).fill(0x20); k.set(j); j = k; }
    const bin = new Uint8Array(floats.buffer);
    const total = 12 + 8 + j.length + 8 + bin.length;
    const out = new ArrayBuffer(total), dv = new DataView(out), u8 = new Uint8Array(out);
    dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
    dv.setUint32(12, j.length, true); dv.setUint32(16, 0x4e4f534a, true); u8.set(j, 20);
    const b = 20 + j.length;
    dv.setUint32(b, bin.length, true); dv.setUint32(b + 4, 0x004e4942, true); u8.set(bin, b + 8);
    return out;
}
/** 7.7 m wide (x −3..4.7), 20.2 m deep (z −15.2..5), 3.3 m high — Rosie's numbers. */
function rosiesCollider(): ArrayBuffer {
    const o = { x0: -3, x1: 4.7, z0: -15.2, z1: 5, f: -1.6, c: 1.7 };
    const pts: P[] = [];
    const step = (a: number, b: number, s: number) => { const r: number[] = []; for (let v = a; v <= b + 1e-9; v += s) r.push(v); return r; };
    for (const x of step(o.x0, o.x1, 0.1)) for (const z of step(o.z0, o.z1, 0.1)) { pts.push([x, o.f, z]); pts.push([x, o.c, z]); }
    for (const y of step(o.f, o.c, 0.1)) {
        for (const z of step(o.z0, o.z1, 0.1)) { pts.push([o.x0, y, z]); pts.push([o.x1, y, z]); }
        for (const x of step(o.x0, o.x1, 0.1)) { pts.push([x, y, o.z0]); pts.push([x, y, o.z1]); }
    }
    return glbOf(pts.map(([x, y, z]) => [x / SCALE, -y / SCALE, -z / SCALE]));
}

let collider: ArrayBuffer | null = null;
const getMedia = vi.fn(async (key: string) => (key.includes('collider') && collider ? new Blob([collider]) : null));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: (k: string) => getMedia(k) }));
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: async () => 'bin-1' }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ worldlabsKey: 'wl-test-key' }) }));
const bells: { msg: string; kind: string }[] = [];
vi.mock('@/stores/error-log-store', async (orig) => ({ ...(await orig<object>()), bell: (msg: string, kind: string) => void bells.push({ msg, kind }) }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
const READY = {
    worldStatus: 'ready', worldId: 'w-1', worldUrl: 'https://marble.worldlabs.ai/world/w-1',
    spzUrls: { '500k': 'https://storage.googleapis.com/wlt/world-500k.spz?X-Goog-Signature=abc' },
    panoUrl: 'https://storage.googleapis.com/wlt/pano.png?X-Goog-Signature=p',
    colliderUrl: 'https://storage.googleapis.com/wlt/collider.glb?X-Goog-Signature=c',
    metricScaleFactor: SCALE, groundPlaneOffset: 1.39, model: 'marble-1.1', creditsUsed: 1580,
};
vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/worldlabs-generate') return { ok: true, status: 200, json: async () => READY } as unknown as Response;
    if (url.startsWith('/api/proxy-media?url=')) return { ok: true, status: 200, blob: async () => new Blob([new Uint8Array([9])]) } as unknown as Response;
    throw new Error(`unexpected fetch ${url}`);
}));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { stShownIn, mountForMenus, stOptions, stPick } from './st-select-helpers';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import {
    blockScene, laySetRoomIfWaiting, openSceneSetRoom, pickRoom, readSceneCoverage, RoomReplaceNeeded, sceneSetRoom, setRoomSize,
    openSceneCoverage, sceneCharacters } from '@/components/coverage/coverage-actions';
import { placePiece } from '@/components/coverage/dance-actions';
import * as A from '@/components/coverage/location-set-actions';
import { locationSetRoom, setStatusWords, type LocationSet3D } from '@/lib/coverage/location-set';
import { planWaitsForSetRoom, roomBounds, setLibraryRoom, setRoomLabel } from '@/lib/coverage';
import { undoCoverage } from '@/lib/undo/coverage-undo';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: "INT. ROSIE'S DINER - NIGHT" },
    { id: 'a1', type: 'action', text: 'MAYA waits in a booth.' },
];
const READY_SET: LocationSet3D = { status: 'ready', worldId: 'w-1', metricScaleFactor: SCALE, builtFrom: 'main', startedAt: 1, builtAt: 2 };
const ROOM = { w: 7.7, d: 20.2, h: 3.3, camX: 3, camY: 15.2 };

function fixture(set?: LocationSet3D): Project {
    const p = createProject('Rosie');
    p.id = 'proj-rosie';
    const s1 = createScene("INT. ROSIE'S DINER - NIGHT", 0); s1.id = 'scene-1';
    s1.characterIds = ['ent-maya'];
    p.scenes = [s1];
    p.bibleEntities = [
        { id: 'ent-maya', name: 'Maya', type: 'character' },
        { id: 'loc-rosie', name: "INT. ROSIE'S DINER", type: 'location', media: { imageRef: 'bible-img:proj-rosie:loc-rosie:1', colliderRef: 'set-collider:proj-rosie:loc-rosie:1' }, ...(set ? { set3d: set } : {}) },
    ] as never;
    p.shotRows = [createShotRow('scene-1', 0, 'Wide of the diner', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['h1', 'a1'], locationId: 'loc-rosie' })];
    return p;
}
const loc = () => useProjectStore.getState().project!.bibleEntities.find((e) => e.id === 'loc-rosie')!;
const size = () => { const b = roomBounds(readSceneCoverage('scene-1')!.floorPlan); return { w: +(b.maxX - b.minX).toFixed(2), d: +(b.maxY - b.minY).toFixed(2) }; };

beforeEach(() => {
    collider = rosiesCollider();
    bells.length = 0;
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Rosie', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

/** The plain room of a scene whose heading means no ready room (shot plan Step 5 lays the heading's room; these tests are not about it). */
const plainRoom = () => { openSceneCoverage('scene-1'); useProjectStore.getState().blockSceneCoverage('scene-1', sceneCharacters('scene-1')); };

describe('set ready → the room is measured from the collider and saved on set3d.room', () => {
    it('a resumed build that finishes measures the room (Rosie\'s 7.7 × 20.2 m) and the line says it', async () => {
        useProjectStore.getState().updateBibleEntity('loc-rosie', { set3d: { status: 'building', operationId: 'op-1', startedAt: 1, builtFrom: 'main' } });
        expect(A.resumeLocationSetBuilds()).toEqual(['loc-rosie']);
        await vi.waitFor(() => expect(loc().set3d?.room).toBeTruthy(), { timeout: 5000 });
        const r = loc().set3d!.room!;
        expect(Math.abs(r.w - 7.7)).toBeLessThan(0.1);
        expect(Math.abs(r.d - 20.2)).toBeLessThan(0.1);
        expect(Math.abs(r.h - 3.3)).toBeLessThan(0.1);
        expect(loc().set3d?.status).toBe('ready');
        expect(setStatusWords(loc().set3d)).toMatch(/^3D set ready · floor plan 7\.7 × 20\.2 m$/);
    });

    it('no collider in the Bin → set3d.roomError, said loudly on the line and on the bell; the set stays ready', async () => {
        collider = null;
        useProjectStore.getState().updateBibleEntity('loc-rosie', { set3d: READY_SET });
        await expect(A.measureLocationSetRoom('loc-rosie')).rejects.toThrow(/could not be measured/);
        expect(loc().set3d?.status).toBe('ready');
        expect(loc().set3d?.room).toBeUndefined();
        expect(loc().set3d?.roomError).toMatch(/missing from this computer/);
        expect(setStatusWords(loc().set3d)).toMatch(/floor plan not measured/);
        expect(bells.some((b) => b.kind === 'error' && /floor plan could not be measured/.test(b.msg))).toBe(true);
    });

    it('an outside set (no ceiling) → the loud no-ceiling words, never a guessed size', async () => {
        const ground: P[] = [];
        for (let x = -20; x <= 20; x += 0.2) for (let z = -20; z <= 20; z += 0.2) ground.push([x / SCALE, 1.6 / SCALE, z / SCALE]);
        collider = glbOf(ground);
        useProjectStore.getState().updateBibleEntity('loc-rosie', { set3d: READY_SET });
        await expect(A.measureLocationSetRoom('loc-rosie')).rejects.toThrow(/no clear ceiling/);
        expect(loc().set3d?.room).toBeUndefined();
    });
});

describe('the room source: "From the 3D set"', () => {
    it('only a ready set with a room gives a room source; size only — no pieces, doors, windows, lights; side words empty', () => {
        expect(locationSetRoom({ id: 'l', name: 'INT. X' })).toBeNull();
        expect(locationSetRoom({ id: 'l', name: 'INT. X', set3d: READY_SET })).toBeNull();
        expect(locationSetRoom({ id: 'l', name: 'INT. X', set3d: { ...READY_SET, status: 'building', room: ROOM } })).toBeNull();
        const r = locationSetRoom({ id: 'l', name: 'EXT. YARD', set3d: { ...READY_SET, room: ROOM } })!;
        expect(r).toMatchObject({ id: 'set:l', name: 'From the 3D set', setting: 'exterior', w: 7.7, d: 20.2, pieces: [], openings: [], lights: [] });
        expect(Object.values(r.walls)).toEqual(['', '', '', '']);
        expect(setRoomLabel(r)).toBe('From the 3D set (7.7 × 20.2 m)');
        expect(() => setLibraryRoom({ locationId: 'l', w: 0, d: 3, setting: 'interior' })).toThrow(/size by hand/);
    });

    it('the Ready room list shows "From the 3D set (7.7 × 20.2 m)" FIRST only when the location has a room', async () => {
        plainRoom();
        blockScene('scene-1');
        const cov = readSceneCoverage('scene-1')!;
        const panel = (setRoom: ReturnType<typeof sceneSetRoom>) => renderToStaticMarkup(
            <FloorPlanPanel coverage={cov} selectedSetupId={null} onSelectSetup={() => {}}
                onMoveCamera={() => {}} onAimCamera={() => {}} onMoveActor={() => {}} onTurnActor={() => {}} onPickRoom={() => {}} setRoom={setRoom} />,
        );
        expect(sceneSetRoom('scene-1')).toBeNull();
        expect(panel(null)).not.toContain('From the 3D set');
        useProjectStore.getState().updateBibleEntity('loc-rosie', { set3d: { ...READY_SET, room: ROOM } });
        const html = panel(sceneSetRoom('scene-1'));
        expect(stShownIn(html, '', 'Pick a room…')).toBe(true);
        const m = await mountForMenus(
            <FloorPlanPanel coverage={cov} selectedSetupId={null} onSelectSetup={() => {}}
                onMoveCamera={() => {}} onAimCamera={() => {}} onMoveActor={() => {}} onTurnActor={() => {}} onPickRoom={() => {}} setRoom={sceneSetRoom('scene-1')} />);
        const rows = await stOptions(stPick(m.host, 'Ready room')!);
        m.unmount();
        expect(rows.slice(0, 2).map(r => [r.value, r.text])).toEqual([['', 'Pick a room…'], ['set:loc-rosie', 'From the 3D set (7.7 × 20.2 m)']]);
        expect('data-plan-room-from-set' in rows[1].attrs).toBe(true);
        expect(rows.length).toBeGreaterThan(2);   // the library rooms follow
        // read-room (t_6e5c9cf8): once the plan IS the set's room, "Read the room" sits right under it
        pickRoom('scene-1', 'set:loc-rosie');
        const m2 = await mountForMenus(
            <FloorPlanPanel coverage={readSceneCoverage('scene-1')!} selectedSetupId={null} onSelectSetup={() => {}}
                onMoveCamera={() => {}} onAimCamera={() => {}} onMoveActor={() => {}} onTurnActor={() => {}} onPickRoom={() => {}}
                setRoom={sceneSetRoom('scene-1')} onReadRoom={() => {}} />);
        const rows2 = await stOptions(stPick(m2.host, 'Ready room')!);
        expect(stPick(m2.host, 'Ready room')!.getAttribute('data-value')).toBe('set:loc-rosie');
        m2.unmount();
        const at = rows2.findIndex(r => 'data-plan-room-from-set' in r.attrs);
        expect(rows2[at].text).toBe('From the 3D set (7.7 × 20.2 m)');
        expect(rows2[at + 1]).toMatchObject({ value: '__read-room', text: 'Read the room (doors, windows, counter…)' });
        expect('data-plan-read-room' in rows2[at + 1].attrs).toBe(true);
    });
});

describe('opening a scene: auto-lay only on an empty plan', () => {
    it('a plan with no room yet → the set\'s room is laid in ONE change, with the toast words', async () => {
        useProjectStore.setState({ project: fixture({ ...READY_SET, room: ROOM }) });
        blockScene('scene-1');                                     // the untouched default room
        const got = await openSceneSetRoom('scene-1');
        expect(got?.words).toBe('Floor plan from the 3D set: 7.7 × 20.2 m.');
        expect(readSceneCoverage('scene-1')!.floorPlan.roomId).toBe('set:loc-rosie');
        expect(size()).toEqual({ w: 7.7, d: 20.2 });
        expect(readSceneCoverage('scene-1')!.floorPlan.pieces ?? []).toEqual([]);
        expect(undoCoverage().ok).toBe(true);                      // one change
        expect(readSceneCoverage('scene-1')!.floorPlan.roomId).toBeUndefined();
    });

    it('a set made before measuring existed: measured on open, then laid', async () => {
        useProjectStore.setState({ project: fixture(READY_SET) });
        blockScene('scene-1');
        const got = await openSceneSetRoom('scene-1');
        expect(got?.roomId).toBe('set:loc-rosie');
        expect(Math.abs(loc().set3d!.room!.w - 7.7)).toBeLessThan(0.1);
    });

    it('a room the director picked or sized is never laid over (no question, nothing changes)', async () => {
        useProjectStore.setState({ project: fixture({ ...READY_SET, room: ROOM }) });
        blockScene('scene-1');
        pickRoom('scene-1', 'office');
        let before = JSON.stringify(readSceneCoverage('scene-1'));
        expect(await openSceneSetRoom('scene-1')).toBeNull();
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);

        useProjectStore.setState({ project: fixture({ ...READY_SET, room: ROOM }) });
        blockScene('scene-1');
        setRoomSize('scene-1', 6, 9);
        before = JSON.stringify(readSceneCoverage('scene-1'));
        expect(laySetRoomIfWaiting('scene-1')).toBeNull();
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);
        expect(planWaitsForSetRoom(readSceneCoverage('scene-1')!.floorPlan, "INT. ROSIE'S DINER - NIGHT")).toBe(false);
    });

    it('no ready set → nothing happens', async () => {
        blockScene('scene-1');
        const before = JSON.stringify(readSceneCoverage('scene-1'));
        expect(await openSceneSetRoom('scene-1')).toBeNull();
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);
    });
});

describe('the director\'s room: the existing replace question; the AD goes through the same door', () => {
    it('picking "From the 3D set" over pieces the director placed asks first (panel throws the question; replace=true lays it)', () => {
        useProjectStore.setState({ project: fixture({ ...READY_SET, room: ROOM }) });
        blockScene('scene-1');
        placePiece('scene-1', { id: 'pc-mine', name: 'jukebox', x: 2, y: 2 });
        const before = JSON.stringify(readSceneCoverage('scene-1'));
        expect(laySetRoomIfWaiting('scene-1')).toBeNull();                   // never auto over the director's things
        let err: unknown = null;
        try { pickRoom('scene-1', 'set:loc-rosie'); } catch (e) { err = e; }
        expect(err).toBeInstanceOf(RoomReplaceNeeded);
        expect((err as RoomReplaceNeeded).question).toMatch(/^Picking the room from the 3D set replaces the piece you placed in this room \(jukebox\)\. Replace it\?$/);
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);
        expect(pickRoom('scene-1', 'set:loc-rosie', { replace: true }).roomId).toBe('set:loc-rosie');
    });

    it('the AD pickRoom "From the 3D set" = the panel\'s pick (identical saved plan, same words)', async () => {
        useProjectStore.setState({ project: fixture({ ...READY_SET, room: ROOM }) });
        blockScene('scene-1');
        const panel = pickRoom('scene-1', 'set:loc-rosie');
        const viaPanel = JSON.stringify(readSceneCoverage('scene-1'));

        useProjectStore.setState({ project: fixture({ ...READY_SET, room: ROOM }) });
        blockScene('scene-1');
        const T = await import('@/lib/assistant-director/ad-coverage-tools');
        const res = await T.pickRoom.run({ scene: '1', room: 'From the 3D set' });
        expect(res.ok).toBe(true);
        expect(res.message).toBe(panel.words);
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(viaPanel);
    });

    it('the AD asking for the 3D set room with no measured set says so and changes nothing', async () => {
        blockScene('scene-1');
        const before = JSON.stringify(readSceneCoverage('scene-1'));
        const T = await import('@/lib/assistant-director/ad-coverage-tools');
        const res = await T.pickRoom.run({ scene: '1', room: 'From the 3D set' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/no measured 3D set/);
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);
    });
});
