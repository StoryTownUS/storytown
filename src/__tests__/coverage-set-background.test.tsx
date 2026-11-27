/* t_c78696a0 → t_673ac818: the shot background is ALWAYS the location's 3D set — the SAME makeShotBackgroundCrop
   (button + AD door). The 4 side pictures are retired: no set → loud "Build the 3D set for <location> first" + the same
   Build 3D set line; nothing saved. The set camera's spot on the plan is set3d.room.camX/camY. Plan not the set's
   room → loud. Cache by poseKey (+ set:<worldId>); renderer errors are loud.
   No WebGL in node: the renderer is injected; the Bin is mocked. */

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
const putMediaToBin = vi.fn(async (_blob: Blob, _meta: { mediaKey: string; type: string; shotRowId?: string; tags?: string[] }) => 'bin-1');
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: (b: Blob, m: { mediaKey: string; type: string }) => putMediaToBin(b, m) }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import { rectSides, setCameraFor, PLAN_NOT_SET_ROOM_WORDS, type SceneCoverage, type SetViewRequest } from '@/lib/coverage';
import type { LocationSet3D } from '@/lib/coverage/location-set';
import * as A from '@/components/coverage/background-crop-actions';
import BackgroundCropStrip, { BackgroundCropRow } from '@/components/coverage/BackgroundCropStrip';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { cropForShot, shortHash, currentBackgroundCrop } from '@/lib/coverage/background-crop';
import * as T from '@/lib/assistant-director/ad-coverage-tools';
import { renderSetViewInBrowser, BLANK_SET_VIEW_WORDS } from '@/lib/set3d/render-set-view';

const WORLD = 'bible-world:proj-c:loc-hall:splat-500k:w1';
const ROOM = { w: 8, d: 20, h: 3.3, camX: 3, camY: 15 };
const SET = (over: Partial<LocationSet3D> = {}): LocationSet3D => ({
    status: 'ready', worldId: 'w1', metricScaleFactor: 2.1, groundPlaneOffset: 1.36, builtFrom: 'main', startedAt: 0, room: ROOM, ...over,
} as LocationSet3D);

function fixture(set?: LocationSet3D, worldRef: string | null = WORLD, roomId = 'set:loc-hall'): Project {
    const p = createProject('Crop');
    p.id = 'proj-c';
    const s = createScene('INT. CONCERT HALL - NIGHT', 0); s.id = 'scene-1';
    p.scenes = [s];
    p.bibleEntities = [{
        id: 'loc-hall', name: 'INT. CONCERT HALL', type: 'location',
        // an OLD project's side picture stays saved (never deleted) — and is never used
        media: { sideRefs: { north: 'bible-side:proj-c:loc-hall:north:1' }, ...(worldRef ? { worldRef } : {}) }, ...(set ? { set3d: set } : {}),
    }] as never;
    p.shotRows = [createShotRow('scene-1', 0, 'Medium on the podium', { id: 'shot-a', shotFraming: 'MS', focalLength: '35mm', locationId: 'loc-hall' })];
    const cov: SceneCoverage = {
        sceneId: 'scene-1',
        floorPlan: { id: 'plan', walls: rectSides({ minX: 0, minY: 0, maxX: 8, maxY: 20 }, 'interior'), actors: [], roomId },
        // the camera stands on the set camera's spot (camX 3, camY 15) aiming North
        setups: [{ id: 's1', label: '', x: 3, y: 15, aim: { x: 3, y: 5 }, subjectIds: [], lineIds: ['l1'], order: 1 }],
        lines: [{ id: 'l1', sceneId: 'scene-1', setupId: 's1', shotId: 'shot-a', start: { lineId: 'a', sentenceIndex: 0 }, end: { lineId: 'a', sentenceIndex: 0 }, status: 'approved' }],
        actorPositions: {},
    };
    p.coverage = { 'scene-1': cov };
    return p;
}
const setProject = (p: Project) => useProjectStore.setState({ project: p } as never);
const withLoc = (patch: (loc: Record<string, unknown>) => Record<string, unknown>) => {
    const p = useProjectStore.getState().project!;
    setProject({ ...p, bibleEntities: p.bibleEntities.map((e) => (e.id === 'loc-hall' ? patch(e as never) : e)) as never });
};

const renderSet = vi.fn(async (_req: SetViewRequest) => new Blob([new Uint8Array([7])], { type: 'image/png' }));

beforeEach(() => {
    setProject(fixture(SET()));
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Crop', lines: [{ id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' }, { id: 'a', type: 'action', text: 'The conductor steps up.' }], lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    putMediaToBin.mockClear(); renderSet.mockClear();
});

describe('background from the 3D set (same makeShotBackgroundCrop)', () => {
    it('set ready → rendered from the room\'s camX/camY spot (world 0,1.6,0 looking −z = North); saved as from: set', async () => {
        const v = A.readShotBackgroundCrop('scene-1', 'l1', 'start');
        expect(v.crop.from).toBe('set');
        expect(v.crop.missing).toEqual([]);
        expect(v.words).toBe('3D set view (35mm)');
        expect(v.crop.poseKey).toContain('set:w1@');
        const r = await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        expect(renderSet).toHaveBeenCalledTimes(1);
        const req = renderSet.mock.calls[0][0];
        const cov = useProjectStore.getState().project!.coverage!['scene-1'];
        expect(req.camera).toEqual(setCameraFor(v.crop, cov.floorPlan, SET(), 'loc-hall'));
        expect(req.camera.vFovDeg).toBeCloseTo(37.8493, 3);
        req.camera.position.forEach((n, i) => expect(n).toBeCloseTo([0, 1.6, 0][i], 4));
        req.camera.look.forEach((n, i) => expect(n).toBeCloseTo([0, 1.6, -10][i], 4));
        expect(req).toMatchObject({ worldRef: WORLD, width: 1536, height: 1024, set: { metricScaleFactor: 2.1, groundPlaneOffset: 1.36 } });
        expect(putMediaToBin.mock.calls[0][1]).toMatchObject({ type: 'shot', shotRowId: 'shot-a', tags: ['background', 'set'] });
        expect(putMediaToBin.mock.calls[0][1].mediaKey).toMatch(/^shot-bg:proj-c:scene-1:l1:start:[0-9a-f]{8}$/);
        expect(r.made).toMatchObject({ from: 'set', words: '3D set view (35mm)' });
        expect(r.reused).toBe(false);
    });

    it('no set → loud "Build the 3D set for <location> first", nothing rendered, nothing saved (the old side picture is NOT used)', async () => {
        setProject(fixture(undefined, null));
        const v = A.readShotBackgroundCrop('scene-1', 'l1', 'start');
        expect(v.crop.missing).toEqual(['Build the 3D set for INT. CONCERT HALL first.']);
        await expect(A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet)).rejects.toThrow('Build the 3D set for INT. CONCERT HALL first');
        expect(renderSet).not.toHaveBeenCalled();
        expect(putMediaToBin).not.toHaveBeenCalled();
        expect(A.readShotBackgroundCrop('scene-1', 'l1', 'start').made).toBeNull();
    });

    it('no set → the card says "No 3D set yet" + shows the same Build 3D set line; the AD says the same words', async () => {
        setProject(fixture(undefined, null));
        const v = A.readShotBackgroundCrop('scene-1', 'l1', 'start');
        const html = renderToStaticMarkup(React.createElement(BackgroundCropRow, { frameName: null, view: v }));
        expect(html).toContain('No 3D set yet');
        expect(html).toContain('data-bg-crop-build-set');
        expect(html).not.toMatch(/North|picture/);
        const read = await T.readShotBackgroundCrop.run({ scene: '1', shot: 'l1' });
        expect(read.message).toContain('Build the 3D set for INT. CONCERT HALL first.');
        const made = await T.makeShotBackgroundCrop.run({ scene: '1', shot: 'l1' });
        expect(made.ok).toBe(false);
        expect(made.message).toContain('Build the 3D set for INT. CONCERT HALL first');
    });

    it('the director picked another room → loud "not the 3D set\'s room", nothing saved (no silent guess)', async () => {
        setProject(fixture(SET(), WORLD, 'diner'));
        expect(A.readShotBackgroundCrop('scene-1', 'l1', 'start').crop.missing).toEqual([PLAN_NOT_SET_ROOM_WORDS]);
        await expect(A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet)).rejects.toThrow("pick 'From the 3D set'");
        expect(renderSet).not.toHaveBeenCalled();
        expect(putMediaToBin).not.toHaveBeenCalled();
    });

    it('set still building / no file / no measured room → each loud, nothing saved', async () => {
        for (const [p, words] of [
            [fixture(SET({ status: 'building', worldId: undefined }), null), 'still building'],
            [fixture(SET(), null), 'missing its file'],
            [fixture(SET({ room: undefined, roomError: 'no clear ceiling' }), WORLD), 'no measured floor plan (no clear ceiling)'],
        ] as const) {
            setProject(p);
            await expect(A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet)).rejects.toThrow(words);
        }
        expect(renderSet).not.toHaveBeenCalled();
        expect(putMediaToBin).not.toHaveBeenCalled();
    });

    it('cache hit when nothing changed: the second call renders nothing', async () => {
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        const again = await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        expect(again.reused).toBe(true);
        expect(renderSet).toHaveBeenCalledTimes(1);
        expect(putMediaToBin).toHaveBeenCalledTimes(1);
    });

    it('fresh (remake): renders again for the SAME pose and replaces the stored cut under the same key', async () => {
        const first = await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        const again = await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet, { fresh: true });
        expect(again.reused).toBe(false);
        expect(renderSet).toHaveBeenCalledTimes(2);
        expect(putMediaToBin).toHaveBeenCalledTimes(2);
        expect(putMediaToBin.mock.calls[1][1].mediaKey).toBe(first.made!.mediaKey);
        expect(again.made!.mediaKey).toBe(first.made!.mediaKey);
        // default (no fresh) still reuses
        const third = await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        expect(third.reused).toBe(true);
        expect(renderSet).toHaveBeenCalledTimes(2);
    });

    it('a blank render (WebGL off) → loud error, nothing saved, no picture on the shot', async () => {
        const blank = vi.fn(async () => { throw new Error(BLANK_SET_VIEW_WORDS); });
        await expect(A.makeShotBackgroundCrop('scene-1', 'l1', 'start', blank)).rejects.toThrow(BLANK_SET_VIEW_WORDS);
        expect(putMediaToBin).not.toHaveBeenCalled();
        expect(A.readShotBackgroundCrop('scene-1', 'l1', 'start').made).toBeNull();
    });

    it('fresh + a blank render → error, the old cut stays, nothing saved', async () => {
        const first = await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        putMediaToBin.mockClear();
        const blank = vi.fn(async () => { throw new Error(BLANK_SET_VIEW_WORDS); });
        await expect(A.makeShotBackgroundCrop('scene-1', 'l1', 'start', blank, { fresh: true })).rejects.toThrow('came out blank');
        expect(putMediaToBin).not.toHaveBeenCalled();
        expect(A.readShotBackgroundCrop('scene-1', 'l1', 'start').made!.mediaKey).toBe(first.made!.mediaKey);
    });

    it('the AD door: fresh=true skips the same-pose reuse and renders again; without it, reuse', async () => {
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        const reuse = await T.makeShotBackgroundCrop.run({ scene: '1', shot: 'l1' });
        expect(reuse.ok).toBe(true);
        expect(reuse.message).toContain('Already made');
        // fresh reaches the (node: refusing) default renderer → proves it did not reuse; still loud, nothing saved
        putMediaToBin.mockClear();
        const fresh = await T.makeShotBackgroundCrop.run({ scene: '1', shot: 'l1', fresh: true });
        expect(fresh.ok).toBe(false);
        expect(fresh.message).toContain('only be rendered in the app');
        expect(putMediaToBin).not.toHaveBeenCalled();
    });

    it('a rebuilt set (new worldId) → a new picture under a new key', async () => {
        const first = await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        withLoc((loc) => ({ ...loc, set3d: SET({ worldId: 'w2' }) }));
        expect(A.readShotBackgroundCrop('scene-1', 'l1', 'start').made).toBeNull();
        const second = await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        expect(second.reused).toBe(false);
        expect(renderSet).toHaveBeenCalledTimes(2);
        expect(second.made!.mediaKey).not.toBe(first.made!.mediaKey);
    });

    it('a renderer error reaches the caller; nothing is saved (never a green success)', async () => {
        const broken = vi.fn(async () => { throw new Error('The 3D set file is not in the Bin any more — build the 3D set again in the Story Bible.'); });
        await expect(A.makeShotBackgroundCrop('scene-1', 'l1', 'start', broken)).rejects.toThrow('3D set file is not in the Bin');
        expect(putMediaToBin).not.toHaveBeenCalled();
        expect(A.readShotBackgroundCrop('scene-1', 'l1', 'start').made).toBeNull();
    });

    it('the browser renderer in node (no canvas) fails loudly', async () => {
        await expect(renderSetViewInBrowser({ worldRef: WORLD, set: SET(), camera: { position: [0, 1.6, 0], look: [0, 1.6, -1], vFovDeg: 25 }, width: 1536, height: 1024 }))
            .rejects.toThrow('only be rendered in the app');
    });

    it('the card + AD read-back say "3D set view (35mm)"; no compass-side words anywhere', async () => {
        const v = A.readShotBackgroundCrop('scene-1', 'l1', 'start');
        const html = renderToStaticMarkup(React.createElement(BackgroundCropRow, { frameName: null, view: v }));
        expect(html).toContain('data-bg-crop-words="3D set view (35mm)"');
        expect(html).not.toMatch(/(North|South|East|West) picture|crop\)/);
        const read = await T.readShotBackgroundCrop.run({ scene: '1', shot: 'l1' });
        expect(read.message).toContain('Behind the subject: 3D set view (35mm).');
    });

    it('the AD makeShotBackgroundCrop door is the same function (renders, saves, reads back)', async () => {
        const made = await T.makeShotBackgroundCrop.run({ scene: '1', shot: 'l1' });
        // in node the default renderer refuses loudly — never a green success
        expect(made.ok).toBe(false);
        expect(made.message).toContain('only be rendered in the app');
        expect(putMediaToBin).not.toHaveBeenCalled();
    });
});

describe('kept from the retired side-cut tests (same doors, set-only)', () => {
    it('pure: same input = same answer; a rebuilt set = a new key; a bad shot id throws in words', () => {
        const cov = useProjectStore.getState().project!.coverage!['scene-1'];
        const ctx = { locationId: 'loc-hall', locationName: 'INT. CONCERT HALL', set3d: SET(), worldRef: WORLD, lens: '35mm' as const };
        const a = cropForShot(cov, 'l1', 'start', ctx), b = cropForShot(cov, 'l1', 'start', { ...ctx });
        expect(a).toEqual(b);
        expect(cropForShot(cov, 'l1', 'start', { ...ctx, set3d: SET({ worldId: 'w2' }) }).poseKey).not.toBe(a.poseKey);
        expect(shortHash(a.poseKey)).toMatch(/^[0-9a-f]{8}$/);
        expect(() => cropForShot(cov, 'nope', 'start', ctx)).toThrow(/not on this scene/);
    });

    it('Job 28: the frame size is in the key — a crop made on the old 27.99 mm sensor key (no frame part) reads out of date', () => {
        const cov = useProjectStore.getState().project!.coverage!['scene-1'];
        const ctx = { locationId: 'loc-hall', locationName: 'INT. CONCERT HALL', set3d: SET(), worldRef: WORLD, lens: '35mm' as const };
        const a = cropForShot(cov, 'l1', 'start', ctx);
        expect(a.poseKey).toContain('|ff36x24|');
        const oldKey = a.poseKey.replace('|ff36x24', '');
        const withOld: SceneCoverage = { ...cov, backgroundCrops: { l1: { start: { poseKey: oldKey, mediaKey: 'shot-bg:x', words: '3D set view (35mm)', from: 'set' } } } };
        expect(currentBackgroundCrop(withOld, a)).toBeNull();
        const withNew: SceneCoverage = { ...cov, backgroundCrops: { l1: { start: { poseKey: a.poseKey, mediaKey: 'shot-bg:x', words: '3D set view (35mm)', from: 'set' } } } };
        expect(currentBackgroundCrop(withNew, a)).not.toBeNull();
    });

    it('a blob: address can never be saved as the background', () => {
        expect(() => useProjectStore.getState().setCoverageBackgroundCrop('scene-1', 'l1', 'start', { poseKey: 'x', mediaKey: 'blob:http://x/1', words: 'w' })).toThrow(/Bin/);
    });

    it('the AD door: readShotBackgroundCrop is look-only; makeShotBackgroundCrop is registered; no side tools left', () => {
        expect(LOOK_ONLY_TOOLS.has('readShotBackgroundCrop')).toBe(true);
        const keys = T.AD_COVERAGE_TOOLS.map((t) => t.key);
        expect(keys).toContain('makeShotBackgroundCrop');
        for (const gone of ['readLocationSides', 'describeLocationSide', 'makeLocationSidePicture', 'editLocationSideArea', 'pickLocationSideTake', 'makeLocationSides']) {
            expect(keys).not.toContain(gone);
        }
    });

    it('the card: words + Make button, then the thumbnail of the made picture (never a blob:)', async () => {
        const before = A.readShotBackgroundCrop('scene-1', 'l1', 'start');
        let h = renderToStaticMarkup(<BackgroundCropStrip views={{ start: before, end: null }} onMake={async () => {}} />);
        expect(h).toContain('3D set view (35mm)');
        expect(h).toContain('data-bg-crop-make="start"');
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        const after = A.readShotBackgroundCrop('scene-1', 'l1', 'start');
        h = renderToStaticMarkup(<BackgroundCropStrip views={{ start: after, end: null }} onMake={async () => {}} />);
        expect(h).toContain(`data-bg-crop-thumb="${after.made!.mediaKey}"`);
        expect(h).not.toContain('data-bg-crop-make');
        expect(h).not.toContain('blob:');
    });

    it('no set: no Make button on the card', () => {
        setProject(fixture(undefined, null));
        const v = A.readShotBackgroundCrop('scene-1', 'l1', 'start');
        const h = renderToStaticMarkup(<BackgroundCropStrip views={{ start: v, end: null }} onMake={async () => {}} />);
        expect(h).not.toContain('data-bg-crop-make');
    });

    it('the Blocking diagram still marks the wall the lens sees (North, looking North from camX/camY)', () => {
        const cov = useProjectStore.getState().project!.coverage!['scene-1'];
        const v = A.readShotBackgroundCrop('scene-1', 'l1', 'start');
        const h = renderToStaticMarkup(
            <BlockingDiagram coverage={cov} start={null} shot={null} modelGets={null} chainChoices={[]} backgroundCrop={{ start: v, end: null }}
                fullScreen={false} onFullScreen={() => {}} onAimCamera={() => {}} onMoveCamera={() => {}} onSetMove={() => {}}
                onClearMove={() => {}} onChain={() => {}} onSetActorMove={() => {}} />,
        );
        expect(h).toContain('data-bg-crop-wall="start:North"');
    });
});
