/* set-viewer lock (owner go 2026-11-29) — LOCKS.md row "Set viewer".
   1 pure: the engine-neutral files (splat + 360 + room shape) from the location, the pose maths (yaw 0 = North = the Main
     picture, 90 = East), the picture size from the project's shape, the pose kept for the floor plan job, loud refusals.
   2 the lens list IS Blocking / Coverage's (LENS_CHOICES), not a new one.
   3 takeSetPicture (button AND AD) → putMediaToBin with a MediaKey, pose in the recipe, the location's reference pictures.
   4 the AD's takeSetPicture / openLocationSet run the SAME functions as the buttons, and the read-back confirms.
   5 ONE Spark setup: `new SplatMesh(` lives only in lib/set3d/set-scene.ts. No paid calls; the Bin is mocked.
   6 polish (owner 2026-11-29): under the app header (offset READ from the DOM), [ / ] step Blocking's lenses, the key guide
     shown the first time then remembered, the 360 opens wide, one ✕, the soft-side line, the plain ready line. */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({ saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [] }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/bible' }));
const saved: { blob: Blob; meta: Record<string, unknown> }[] = [];
vi.mock('@/lib/bin-media', async () => {
    const { useProjectStore } = await import('@/stores/project-store');
    return {
        putMediaToBin: async (blob: Blob, meta: { mediaKey: string } & Record<string, unknown>) => {
            saved.push({ blob, meta });
            const p = useProjectStore.getState().project!;
            useProjectStore.setState({ project: { ...p, binAssets: [...(p.binAssets ?? []), { id: `ba-${saved.length}`, ...meta } as never] } });
            return `ba-${saved.length}`;
        },
    };
});
const toasts: string[] = [];
vi.mock('@/hooks/use-app-toast', () => ({ appToast: { success: (t: string) => void toasts.push(t), error: (t: string) => void toasts.push(`ERR ${t}`) } }));

import {
    SET_LENSES, checkPose, compassWord, lookDir, setFilesOf, setPictureMeta, setPictureSize, startPose, yawPitchOf, type SetPose,
} from '@/lib/set3d/set-files';
import { LENS_CHOICES } from '@/lib/coverage/lens';
import { lensMm } from '@/lib/coverage/geometry';
import { useProjectStore } from '@/stores/project-store';
import { useSetViewer, type SetViewerDoor } from '@/stores/set-viewer-store';
import { takeSetPicture, openLocationSetViewer, MAX_SET_REFS } from '@/components/coverage/set-viewer-actions';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import type { BibleEntity } from '@/lib/schema';
import {
    KEYS_PREF, PANO_OPEN_LENS_MM, facingAwayFromMain, readHeaderBottom, readKeysShown, saveKeysShown, stepLens,
} from '@/components/bible/set-viewer-ui';

const DINER = {
    id: 'loc-diner', type: 'location', name: "INT. ROSIE'S DINER - NIGHT",
    media: { worldRef: 'bible-world:p1:loc-diner:splat-500k:t1', panoramaRef: 'bible-world:p1:loc-diner:pano:t1', colliderRef: 'bible-world:p1:loc-diner:collider:t1' },
    set3d: { status: 'ready', builtFrom: 'main', startedAt: 1, metricScaleFactor: 1.4, groundPlaneOffset: 1.5, room: { w: 7.8, d: 20.3, h: 3.3, camX: 3.9, camY: 12, bounds: {} } },
} as unknown as BibleEntity;
const PANO_ONLY = { id: 'loc-pano', type: 'location', name: 'Rooftop', media: { panoramaRef: 'bible-world:p1:loc-pano:pano:t1' }, set3d: { status: 'ready', builtFrom: 'main', startedAt: 1 } } as unknown as BibleEntity;

const setProject = (ents: BibleEntity[], outputAspect: string | null = '2.39:1') =>
    useProjectStore.setState({ project: { id: 'p1', name: 'T', bibleEntities: ents, binAssets: [], shotRows: [], scenes: [], outputAspect } as never });

describe('1 · pure: files, pose, size', () => {
    it('the three engine-neutral files come from the location, numbers default safely, no set = loud', () => {
        const f = setFilesOf(DINER);
        expect(f).toMatchObject({ splatKey: DINER.media!.worldRef, panoramaKey: DINER.media!.panoramaRef, roomShapeKey: DINER.media!.colliderRef, metricScaleFactor: 1.4, groundPlaneOffset: 1.5, planCam: { x: 3.9, y: 12 } });
        expect(setFilesOf(PANO_ONLY)).toMatchObject({ panoramaKey: 'bible-world:p1:loc-pano:pano:t1', metricScaleFactor: 1, groundPlaneOffset: 0 });
        expect(() => setFilesOf({ id: 'x', name: 'Barn', media: {} } as BibleEntity)).toThrow(/Barn has no 3D set saved yet/);
    });
    it('yaw 0 = North (−z) = the Main picture, 90 = East (+x); round trip', () => {
        expect(lookDir(0, 0).map((v) => Math.round(v) + 0)).toEqual([0, 0, -1]);
        expect(lookDir(90, 0).map((v) => Math.round(v) + 0)).toEqual([1, 0, 0]);
        for (const [y, p] of [[0, 0], [45, 10], [-120, -20], [180, 5]]) expect(yawPitchOf(lookDir(y, p))).toEqual({ yawDeg: y, pitchDeg: p });
        expect([0, 45, 90, 180, -90].map(compassWord)).toEqual(['North', 'North-east', 'East', 'South', 'West']);
    });
    it('the picture is the project\'s frame shape, 1920 on the long side', () => {
        expect(setPictureSize('16:9')).toEqual({ width: 1920, height: 1080 });
        expect(setPictureSize('9:16')).toEqual({ width: 1080, height: 1920 });
        expect(setPictureSize('2.39:1')).toEqual({ width: 1920, height: 804 });
        expect(setPictureSize(null)).toEqual({ width: 1920, height: 1080 });
        expect(setPictureSize('auto')).toEqual({ width: 1920, height: 1080 });
    });
    it('the kept pose = position, direction, lens, height + where it stands on the floor plan', () => {
        const pose: SetPose = { mode: 'walk', position: [1, 1.2, -2], yawDeg: 90, pitchDeg: 0, lensMm: 50 };
        const m = setPictureMeta(setFilesOf(DINER), pose, { width: 1920, height: 804 });
        expect(m).toEqual({ locationId: 'loc-diner', mode: 'walk', position: [1, 1.2, -2], yawDeg: 90, pitchDeg: 0, lensMm: 50, heightM: 1.2, look: [1, 0, 0], plan: { x: 4.9, y: 10 }, width: 1920, height: 804 });
    });
    it('starts at the set camera spot looking North; refusals are loud', () => {
        expect(startPose(setFilesOf(DINER))).toEqual({ mode: 'walk', position: [0, 1.5, 0], yawDeg: 0, pitchDeg: 0, lensMm: 35 });
        expect(startPose(setFilesOf(PANO_ONLY)).mode).toBe('360');
        const pano = setFilesOf(PANO_ONLY);
        expect(() => checkPose(pano, { mode: 'walk', position: [0, 0, 0], yawDeg: 0, pitchDeg: 0, lensMm: 35 })).toThrow(/only its 360° picture/);
        expect(() => checkPose(pano, { mode: '360', position: [2, 0, 0], yawDeg: 0, pitchDeg: 0, lensMm: 35 })).toThrow(/set camera spot only/);
        expect(() => checkPose(pano, { mode: '360', position: [0, 0, 0], yawDeg: 0, pitchDeg: 0, lensMm: 0 })).toThrow(/millimetres/);
        expect(() => checkPose(pano, { mode: '360', position: [0, 0, 0], yawDeg: 30, pitchDeg: 0, lensMm: 35 })).not.toThrow();
    });
});

describe('2 · the lens list is Blocking / Coverage\'s', () => {
    it('SET_LENSES = LENS_CHOICES, same order, same words', () => {
        expect(SET_LENSES.map((l) => [l.id, l.mm, l.label])).toEqual(LENS_CHOICES.map((c) => [c.value, lensMm(c.value), c.label]));
    });
});

/** A fake open viewer: records goTo + the asked size, returns a JPEG blob. */
function fakeDoor(locationId: string, now: SetPose) {
    const calls: { goTo: SetPose[]; render: [SetPose, number, number][] } = { goTo: [], render: [] };
    const door: SetViewerDoor = {
        locationId, pose: () => now,
        goTo: (p) => void calls.goTo.push(p),
        renderPicture: async (p, w, h) => { calls.render.push([p, w, h]); return new Blob([new Uint8Array([255, 216, 255, 1])], { type: 'image/jpeg' }); },
    };
    useSetViewer.getState().open(locationId);
    useSetViewer.getState().setDoor(door);
    return calls;
}

describe('3 · takeSetPicture: Bin + MediaKey + pose + reference pictures', () => {
    beforeEach(() => { saved.length = 0; toasts.length = 0; useSetViewer.getState().close(); setProject([DINER, PANO_ONLY]); });

    it('the button (no pose) saves the viewer\'s current view at the frame size, tagged, pose kept, on the refs', async () => {
        const now: SetPose = { mode: 'walk', position: [0.5, 1.6, -1], yawDeg: 45, pitchDeg: -5, lensMm: 35 };
        const calls = fakeDoor('loc-diner', now);
        const r = await takeSetPicture({ location: 'loc-diner' });
        expect(calls.goTo).toEqual([]);
        expect(calls.render).toEqual([[now, 1920, 804]]);
        expect(r.mediaKey).toMatch(/^bible-set-img:p1:loc-diner:/);
        expect(saved).toHaveLength(1);
        const meta = saved[0].meta as { mediaKey: string; type: string; entityId: string; tags: string[]; lineage: { recipe: { params: { pose: unknown } } } };
        expect(meta).toMatchObject({ mediaKey: r.mediaKey, type: 'bible', entityId: 'loc-diner' });
        expect(meta.tags).toContain('set-picture');
        expect(meta.lineage.recipe.params.pose).toEqual(r.meta);
        expect(r.meta).toMatchObject({ position: [0.5, 1.6, -1], yawDeg: 45, lensMm: 35, heightM: 1.6, plan: { x: 4.4, y: 11 } });
        const loc = useProjectStore.getState().project!.bibleEntities.find((e) => e.id === 'loc-diner')!;
        expect(loc.media?.locationRefs).toEqual([r.mediaKey]);
        expect(r.onRefs).toBe(true);
        expect(toasts).toEqual(['Set picture saved']);
        expect(JSON.stringify(saved[0].meta)).not.toMatch(/blob:|https?:/);
    });

    it('a full reference list is SAID, the picture still lands in the Bin', async () => {
        setProject([{ ...DINER, media: { ...DINER.media, locationRefs: ['a', 'b', 'c', 'd', 'e'] } } as BibleEntity]);
        fakeDoor('loc-diner', startPose(setFilesOf(DINER)));
        const r = await takeSetPicture({ location: "INT. ROSIE'S DINER - NIGHT" });
        expect(r.onRefs).toBe(false);
        expect(r.words).toMatch(new RegExp(`already has ${MAX_SET_REFS} reference pictures`));
        expect(saved).toHaveLength(1);
    });

    it('no set = loud, nothing opened, nothing saved', () => {
        setProject([{ id: 'loc-barn', type: 'location', name: 'Barn', media: {} } as BibleEntity]);
        expect(() => openLocationSetViewer('Barn')).toThrow(/Barn has no 3D set saved yet/);
        expect(useSetViewer.getState().locationId).toBeNull();
    });
});

describe('4 · the AD doors = the same functions; honesty', () => {
    beforeEach(() => { saved.length = 0; useSetViewer.getState().close(); setProject([DINER, PANO_ONLY]); });

    it('takeSetPicture (AD) moves the viewer to the asked pose and saves through the same takeSetPicture; the read-back confirms', async () => {
        const calls = fakeDoor('loc-diner', startPose(setFilesOf(DINER)));
        const tool = getADTool('takeSetPicture')!;
        const res = await tool.run({ location: "Rosie's Diner", x: 2, z: -3, height: 1.2, facing: 90, lens: 50 });
        expect(res.ok, res.message).toBe(true);
        const asked: SetPose = { mode: 'walk', position: [2, 1.2, -3], yawDeg: 90, pitchDeg: 0, lensMm: 50 };
        expect(calls.goTo).toEqual([asked]);
        expect(calls.render).toEqual([[asked, 1920, 804]]);
        expect(saved).toHaveLength(1);
        const verdict = await CONFIRMS.takeSetPicture!(({ location: "Rosie's Diner" }), res as never, undefined as never);
        expect(verdict.ok, verdict.what).toBe(true);
    });

    it('the AD refuses walking in a 360-only set, loudly, nothing saved', async () => {
        fakeDoor('loc-pano', startPose(setFilesOf(PANO_ONLY)));
        const res = await getADTool('takeSetPicture')!.run({ location: 'Rooftop', x: 1, view: 'walk' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/only its 360° picture/);
        expect(saved).toHaveLength(0);
    });

    it('openLocationSet opens the SAME viewer and only says open once it has drawn (door registered); look-only', async () => {
        const tool = getADTool('openLocationSet')!;
        const run = tool.run({ location: 'Rooftop' });
        await vi.waitFor(() => expect(useSetViewer.getState().locationId).toBe('loc-pano'));
        fakeDoor('loc-pano', startPose(setFilesOf(PANO_ONLY)));
        const res = await run;
        expect(res.ok, res.message).toBe(true);
        expect(res.message).toMatch(/Rooftop is open \(360\)/);
        expect(LOOK_ONLY_TOOLS.has('openLocationSet')).toBe(true);
        expect(tool.area).toBe('bible');
        expect(getADTool('takeSetPicture')!.classification).toBe('reversible');
    });

    it('a viewer that fails to draw → the AD gets its red line', async () => {
        const run = getADTool('openLocationSet')!.run({ location: 'Rooftop' });
        await vi.waitFor(() => expect(useSetViewer.getState().locationId).toBe('loc-pano'));
        useSetViewer.getState().setError('The 360° picture file of Rooftop is not in the Bin.');
        const res = await run;
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/not in the Bin/);
    });

    it('every door calls the one function (source)', () => {
        const src = (p: string) => readFileSync(p, 'utf8');
        expect(src('src/lib/assistant-director/ad-set-viewer-tools.ts')).toMatch(/a\.openLocationSetViewer\(/);
        expect(src('src/lib/assistant-director/ad-set-viewer-tools.ts')).toMatch(/a\.takeSetPicture\(/);
        expect(src('src/components/bible/LocationSetLine.tsx')).toMatch(/openLocationSetViewer\(locationId\)/);
        expect(src('src/components/vpb/LocationSteps.tsx')).toMatch(/openLocationSetViewer\(locationId\)/);
        expect(src('src/components/bible/SetViewer.tsx')).toMatch(/takeSetPicture\(\{ location: locationId \}\)/);
    });
});

describe('5 · ONE Spark setup', () => {
    it('`new SplatMesh(` only in lib/set3d/set-scene.ts; StepInside + render-set-view + the viewer use it', () => {
        const walk = (d: string): string[] => readdirSync(d).flatMap((f) => {
            const p = join(d, f);
            return statSync(p).isDirectory() ? (f === '__tests__' ? [] : walk(p)) : /\.(ts|tsx)$/.test(f) ? [p] : [];
        });
        const hits = walk('src').filter((p) => /new SplatMesh\(/.test(readFileSync(p, 'utf8')));
        expect(hits).toEqual(['src/lib/set3d/set-scene.ts']);
        for (const p of ['src/components/vpb/StepInside.tsx', 'src/lib/set3d/render-set-view.ts', 'src/components/bible/SetViewer.tsx']) {
            expect(readFileSync(p, 'utf8'), p).toMatch(/set3d\/set-scene'|'\.\/set-scene'/);
        }
    });
});

describe('6 · polish: header, lenses, key guide', () => {
    const viewer = () => readFileSync('src/components/bible/SetViewer.tsx', 'utf8');
    it('the viewer sits under the app header: its bottom is READ from .app-header-bar, never a guessed number', () => {
        const asked: string[] = [];
        const doc = { querySelector: (q: string) => { asked.push(q); return { getBoundingClientRect: () => ({ bottom: 38.4 }) }; } } as unknown as Document;
        expect(readHeaderBottom(doc)).toBe(38);
        expect(asked).toEqual(['.app-header-bar']);
        expect(readHeaderBottom({ querySelector: () => null } as unknown as Document)).toBe(0);
        expect(viewer()).toMatch(/setTop\(readHeaderBottom\(\)\)/);
        expect(viewer()).toMatch(/style=\{\{ top \}\}/);
    });
    it('[ / ] step along Blocking\'s own lens list and stop at the ends; the 360 opens on the widest ≥ 18mm', () => {
        const mms = SET_LENSES.map((l) => l.mm);
        expect(stepLens(35, 1)).toBe(mms[mms.indexOf(35) + 1]);
        expect(stepLens(35, -1)).toBe(mms[mms.indexOf(35) - 1]);
        expect(stepLens(mms[0], -1)).toBe(mms[0]);
        expect(stepLens(mms[mms.length - 1], 1)).toBe(mms[mms.length - 1]);
        expect(PANO_OPEN_LENS_MM).toBe(Math.min(...mms.filter((m) => m >= 18)));
        expect(viewer()).toMatch(/BracketLeft/);
        expect(viewer()).toMatch(/SET_LENSES\.map\(/);
        expect(viewer()).not.toMatch(/StSelect/);
    });
    it('the key guide shows the first time, then as it was left (localStorage storytown-set-viewer-keys)', () => {
        const m = new Map<string, string>();
        const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
        expect(KEYS_PREF).toBe('storytown-set-viewer-keys');
        expect(readKeysShown(store)).toBe(true);
        saveKeysShown(false, store);
        expect(readKeysShown(store)).toBe(false);
        saveKeysShown(true, store);
        expect(readKeysShown(store)).toBe(true);
        expect(viewer()).toMatch(/data-set-guide=/);
        expect(viewer()).toMatch(/data-set-keys-toggle=/);
    });
    it('one ✕ (aria-label Close); Esc is a capture listener that skips typing; sharper 360 texture', () => {
        expect(viewer().match(/aria-label="Close"/g)).toHaveLength(1);
        expect(viewer()).toMatch(/addEventListener\('keydown', down, true\)/);
        expect(viewer()).toMatch(/isTypingTarget/);
        expect(viewer()).toMatch(/getMaxAnisotropy\(\)/);
        expect(viewer()).toMatch(/LinearMipmapLinearFilter/);
        expect(viewer()).toMatch(/setPixelRatio\(Math\.min\(window\.devicePixelRatio, 2\)\)/);
    });
    it('the soft-side line shows only facing more than 100° off North', () => {
        expect([0, 90, -100, 100].map(facingAwayFromMain)).toEqual([false, false, false, false]);
        expect([101, -101, 180, 540].map(facingAwayFromMain)).toEqual([true, true, true, true]);
    });
});
