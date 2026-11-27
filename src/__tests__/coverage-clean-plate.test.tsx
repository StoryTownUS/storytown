/* t_7cb3e3af — the CLEAN PLATE. After a 3D set background is cut, ONE image-model pass cleans it (legible signs, no
   scan damage); that cleaned plate is the background the Storyboard picture uses. The raw view is kept. A failed
   clean is LOUD: the raw view stays and the card / AD say "Clean-up didn't run: <reason>. Using the raw 3D set view."
   The image call (lib/image-make makePicture — the image tool's Studio Bridge request) is MOCKED: no paid calls. */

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

const CLEAN_PNG = 'data:image/png;base64,' + Buffer.from([9, 9, 9]).toString('base64');
type MakeIn = { prompt: string; references?: Array<{ type: string; label: string; dataUrl: string }>; aspectRatio?: string; resolution?: string; capability?: string };
const makePicture = vi.fn(async (_in: MakeIn) => ({ url: CLEAN_PNG, data: { metadata: { sent: { imageCount: 1, provider: 'google' } } } }));
const pickedImageEngine = vi.fn(() => ({ providerId: 'google', modelId: 'gemini-3-pro-image-preview', modelName: 'Nano Banana Pro', maxRes: '4K' }) as unknown);
vi.mock('@/lib/image-make', () => ({
    makePicture: (i: MakeIn) => makePicture(i),
    pickedImageEngine: () => pickedImageEngine(),
}));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import { rectSides, type SceneCoverage, type SetViewRequest } from '@/lib/coverage';
import type { LocationSet3D } from '@/lib/coverage/location-set';
import * as A from '@/components/coverage/background-crop-actions';
import { BackgroundCropRow } from '@/components/coverage/BackgroundCropStrip';
import * as T from '@/lib/assistant-director/ad-coverage-tools';
import { shotSentRefs } from '@/lib/coverage/shot-references';
import {
    cleanPlatePrompt, cleanPlateResolution, placeNameOf, periodOf, aspectRatioOf, RESOLUTION_PX, cleanFailedWords, KEEP_PLATE_TEXT_WORDS,
} from '@/lib/coverage/clean-plate';

const WORLD = 'bible-world:proj-c:loc-diner:splat-500k:w1';
const ROOM = { w: 8, d: 20, h: 3.3, camX: 3, camY: 15 };
const SET = (): LocationSet3D => ({ status: 'ready', worldId: 'w1', metricScaleFactor: 2.1, groundPlaneOffset: 1.36, builtFrom: 'main', startedAt: 0, room: ROOM } as LocationSet3D);

function fixture(description = 'A chrome roadside diner from the 1950s, red booths, a long counter.'): Project {
    const p = createProject('Clean');
    p.id = 'proj-c';
    const s = createScene("INT. ROSIE'S DINER - NIGHT", 0); s.id = 'scene-1';
    p.scenes = [s];
    p.bibleEntities = [{ id: 'loc-diner', name: "INT. ROSIE'S DINER", type: 'location', description, media: { worldRef: WORLD }, set3d: SET() }] as never;
    p.shotRows = [createShotRow('scene-1', 0, 'Medium on the counter', { id: 'shot-a', shotFraming: 'MS', focalLength: '35mm', locationId: 'loc-diner' })];
    const cov: SceneCoverage = {
        sceneId: 'scene-1',
        floorPlan: { id: 'plan', walls: rectSides({ minX: 0, minY: 0, maxX: 8, maxY: 20 }, 'interior'), actors: [], roomId: 'set:loc-diner' },
        setups: [{ id: 's1', label: '', x: 3, y: 15, aim: { x: 3, y: 5 }, subjectIds: [], lineIds: ['l1'], order: 1 }],
        lines: [{ id: 'l1', sceneId: 'scene-1', setupId: 's1', shotId: 'shot-a', start: { lineId: 'a', sentenceIndex: 0 }, end: { lineId: 'a', sentenceIndex: 0 }, status: 'approved' }],
        actorPositions: {},
    };
    p.coverage = { 'scene-1': cov };
    return p;
}
const setProject = (p: Project) => useProjectStore.setState({ project: p } as never);
const RAW = new Uint8Array([7, 7]);
const renderSet = vi.fn(async (_req: SetViewRequest) => new Blob([RAW], { type: 'image/png' }));

beforeEach(() => {
    setProject(fixture());
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Clean', lines: [{ id: 'h1', type: 'scene-heading', text: "INT. ROSIE'S DINER - NIGHT" }, { id: 'a', type: 'action', text: 'Rosie wipes the counter.' }], lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    putMediaToBin.mockClear(); renderSet.mockClear(); makePicture.mockClear(); pickedImageEngine.mockClear();
    makePicture.mockImplementation(async () => ({ url: CLEAN_PNG, data: { metadata: { sent: { imageCount: 1, provider: 'google' } } } }));
});

describe('the clean-plate prompt (pure, clean2.py word for word)', () => {
    it('names the place, keeps the layout, no people, full clean-up, the text rule', () => {
        const p = cleanPlatePrompt({ placeName: "ROSIE'S DINER" });
        expect(p).toContain('A sign naming the place reads "ROSIE\'S DINER".');
        expect(p).toContain('Do not add, remove or move anything.');
        expect(p).toContain('No people.');
        expect(p).toContain('FIX ALL scan damage everywhere in the frame');
        expect(p).toContain('TEXT: every piece of text (signs, menus, boards, labels, posters, screens) is crisp, correctly spelled, real words');
        expect(p).toContain('Never gibberish, never invented letters.');
        expect(p).toContain('fit this place and its period.');
    });
    it('the period goes in only when stated', () => {
        expect(cleanPlatePrompt({ placeName: 'X', period: '1950s' })).toContain('this place and its period (1950s).');
        expect(periodOf(['A diner from the 1950s.'])).toBe('1950s');
        expect(periodOf(['Built in 1962, chrome everywhere.'])).toBe('1962');
        expect(periodOf(['Feels like the Fifties.'])).toBe('the fifties');
        expect(periodOf(['A greasy spoon with red booths.', undefined])).toBeNull();
    });
    it('place name from the Bible entry: no INT./EXT., no time of day', () => {
        expect(placeNameOf("INT. ROSIE'S DINER - NIGHT")).toBe("ROSIE'S DINER");
        expect(placeNameOf('EXT. CONCERT HALL')).toBe('CONCERT HALL');
        expect(placeNameOf('The Old Mill')).toBe('The Old Mill');
    });
    it('size: the LARGEST the model offers, never smaller than the raw view', () => {
        for (const max of ['4K', '2K', '2K+', '1.5K', '1K', undefined, null, '']) {
            const r = cleanPlateResolution(max, 1536, 1024);
            expect(RESOLUTION_PX[r]).toBeGreaterThanOrEqual(1536);
        }
        expect(cleanPlateResolution('4K', 1536, 1024)).toBe('4K');
        expect(cleanPlateResolution('2K', 1536, 1024)).toBe('2K');
        expect(aspectRatioOf(1536, 1024)).toBe('3:2');
    });
});

describe('makeShotBackgroundCrop cleans the 3D set view once (the image tool\'s own call)', () => {
    it('clean runs once per crop; the raw view is the only image; raw shape + largest size; cleaned key is THE background, raw kept', async () => {
        const r = await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        expect(makePicture).toHaveBeenCalledTimes(1);
        const call = makePicture.mock.calls[0][0];
        expect(call.prompt).toBe(cleanPlatePrompt({ placeName: "ROSIE'S DINER", period: '1950s' }));
        expect(call.references).toHaveLength(1);
        expect(call.references![0].dataUrl).toBe('data:image/png;base64,' + Buffer.from(RAW).toString('base64'));
        expect(call.aspectRatio).toBe('3:2');
        expect(call.resolution).toBe('4K');
        expect(RESOLUTION_PX[call.resolution as '4K']).toBeGreaterThanOrEqual(1536);
        // two Bin saves: raw then cleaned
        expect(putMediaToBin).toHaveBeenCalledTimes(2);
        const rawKey = putMediaToBin.mock.calls[0][1].mediaKey, cleanKey = putMediaToBin.mock.calls[1][1].mediaKey;
        expect(cleanKey).not.toBe(rawKey);
        expect(putMediaToBin.mock.calls[1][1].tags).toContain('cleaned');
        expect(r.made).toMatchObject({ mediaKey: cleanKey, rawMediaKey: rawKey, cleaned: true, words: '3D set view (35mm), cleaned', from: 'set' });
        expect(r.words).toBe('3D set view (35mm), cleaned');
        expect(r.cleanNote).toBeUndefined();
        // the same pose again = reused, no second clean
        const again = await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        expect(again.reused).toBe(true);
        expect(makePicture).toHaveBeenCalledTimes(1);
    });

    it('the Storyboard picture sends the CLEANED plate first and says to keep its text', async () => {
        const r = await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        const sent = shotSentRefs('shot-a')!;
        expect(sent.refs[0]).toMatchObject({ kind: 'background', mediaKey: r.made!.mediaKey });
        expect(sent.refs[0].mediaKey).not.toBe(r.made!.rawMediaKey);
        expect(sent.promptLead).toContain(`the room behind them. ${KEEP_PLATE_TEXT_WORDS}`);
    });

    it('a remake (fresh) re-cleans', async () => {
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet, { fresh: true });
        expect(makePicture).toHaveBeenCalledTimes(2);
    });

    it('failure → the raw view stays the background + the loud line on the card, the toast and the AD', async () => {
        makePicture.mockImplementation(async () => { throw new Error('Google said the key is not valid'); });
        const r = await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        const line = cleanFailedWords('Google said the key is not valid');
        expect(line).toBe("Clean-up didn't run: Google said the key is not valid. Using the raw 3D set view.");
        expect(putMediaToBin).toHaveBeenCalledTimes(1);
        const rawKey = putMediaToBin.mock.calls[0][1].mediaKey;
        expect(r.made).toMatchObject({ mediaKey: rawKey, words: '3D set view (35mm)' });
        expect(r.made!.cleaned).toBeFalsy();
        expect(r.cleanNote).toBe(line);
        // the card shows it (persisted on the saved crop)
        const view = A.readShotBackgroundCrop('scene-1', 'l1', 'start');
        expect(view.cleanNote).toBe(line);
        const html = renderToStaticMarkup(React.createElement(BackgroundCropRow, { frameName: null, view }));
        expect(html).toContain('Clean-up didn&#x27;t run: Google said the key is not valid. Using the raw 3D set view.');
        // the picture uses the raw view, without the keep-text sentence
        const sent = shotSentRefs('shot-a')!;
        expect(sent.refs[0].mediaKey).toBe(rawKey);
        expect(sent.promptLead).not.toContain(KEEP_PLATE_TEXT_WORDS);
        // the AD says the same
        const reuse = await T.readShotBackgroundCrop.run({ scene: '1', shot: 'l1' });
        expect(reuse.message).toContain(line);
    });

    it('the AD make tool says the clean failure in its result', async () => {
        makePicture.mockImplementation(async () => { throw new Error('no picture model is set up'); });
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        const made = await T.makeShotBackgroundCrop.run({ scene: '1', shot: 'l1' });
        expect(made.ok).toBe(true);
        expect(made.message).toContain("Clean-up didn't run: no picture model is set up. Using the raw 3D set view.");
    });

    it('a model that ignores the picture → loud failure, raw kept', async () => {
        makePicture.mockImplementation(async () => ({ url: CLEAN_PNG, data: { metadata: { sent: { imageCount: 0, provider: 'some-model' } } } }));
        const r = await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', renderSet);
        expect(r.made!.cleaned).toBeFalsy();
        expect(r.cleanNote).toMatch(/^Clean-up didn't run: .*some-model.*Using the raw 3D set view\.$/);
    });

    it('non-set crops are never cleaned', async () => {
        expect(A.shouldCleanPlate('3D set view (35mm)')).toBe(true);
        expect(A.shouldCleanPlate('North (85mm crop)')).toBe(false);
        expect(A.shouldCleanPlate('')).toBe(false);
    });
});
