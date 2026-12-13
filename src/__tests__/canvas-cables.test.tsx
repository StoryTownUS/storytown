// @vitest-environment jsdom
/* Job 4 (2026-11-09) — cables OUT of the Story Bible + Coverage & Blocking cards, "Attach to scene", the AD's cards in view.
   Proves: (1) a wired Bible card = the SAME refs + words as an @mention (one list, no duplicate); (2) a camera cable brings
   its framing words + who it sees + the place, read at RUN time (re-blocking followed); (3) a rename follows, a removed
   entry / camera is a plain warning; (4) Attach to scene moves the blocking + shots, Ctrl+Z restores the loose scene, the
   card follows; the AD's attachCoverageToScene = the same function; (5) the AD's put-on-canvas doors land in view.
   No paid calls: fetch throws. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock('@/hooks/use-app-toast', () => ({ appToast: toast }));
vi.mock('@/lib/media-url-cache', () => ({
    resolveMediaUrls: async (keys: string[]) => new Map(keys.map((k) => [k, `https://pics.test/${k}.png`])),
    resolveMediaUrl: async (k: string) => `https://pics.test/${k}.png`,
    getCachedMediaUrl: () => undefined,
    setCachedMediaUrl: () => undefined,
}));
vi.mock('@/lib/image-utils', () => ({ imageUrlToDataUrlForApi: async (u: string) => `data:image/png;base64,${btoa(u)}`, imageUrlToDataUrl: async (u: string) => u }));
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network in this test'); }));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { createProject, createScene, createShotRow, type BibleEntity, type Project } from '@/lib/schema';
import * as C from '@/components/coverage/coverage-actions';
import { setShotCamera } from '@/components/coverage/camera-actions';
import { mentionReferenceImages, WIRED_GONE_WARNING } from '@/lib/bible-mentions';
import { applyCables, BIBLE_OUT, CABLE_IN, CAMERA_GONE_WARNING, cableTargetRefusal, cablesInto, cameraOut, segmentWithCables } from '@/components/vpb/canvas-cables';
import { addCoverageCamera, addCoveragePeople, attachChoices, attachCoverageToScene, coverageCardState, coverageSceneFor } from '@/components/vpb/coverage-card';
import { visibleSpot } from '@/components/vpb/new-picture';
import { undoCoverage, redoCoverage, __resetCoverageUndo } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { registerCanvasCardDoors, type CanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';

const ent = (id: string, type: BibleEntity['type'], name: string, extra: Partial<BibleEntity> = {}): BibleEntity =>
    ({ id, type, name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, ...extra } as BibleEntity);
const LOC = 'loc-bar';

function seed(): Project {
    const p = createProject('Film');
    p.id = 'proj-1';
    const kitchen = createScene('INT. KITCHEN - DAY', 0); kitchen.id = 'sc-kitchen';
    p.scenes = [kitchen];
    p.shotRows = [createShotRow('sc-kitchen', 0, 'Sal cooks', { id: 'sr-k1', sourceLineIds: ['a1'] })];
    p.bibleEntities = [
        ent(LOC, 'location', 'The Bar', { description: 'dim, brass rail', media: { imageRef: 'bible-img:p1:loc-bar' } as never }),
        ent('ch-maya', 'character', 'Maya', { physicalDescription: 'red coat', media: { imageRef: 'bible-img:p1:ch-maya' } as never }),
        ent('ch-deke', 'character', 'Deke'),
    ];
    useScreenplayStore.setState({ document: { lines: [
        { id: 'h1', type: 'scene-heading', text: 'INT. KITCHEN - DAY' },
        { id: 'a1', type: 'action', text: 'Sal cooks eggs.' },
    ] } } as never);
    useProjectStore.setState({ project: p } as never);
    return p;
}
const proj = () => useProjectStore.getState().project!;
function blockTheBar() {
    const { sceneId } = coverageSceneFor(LOC);
    C.pickRoom(sceneId, 'bar');
    addCoveragePeople(sceneId, ['ch-maya']);
    const cam = addCoverageCamera(sceneId);
    return { sceneId, ...cam };
}

beforeEach(() => {
    seed();
    __resetCoverageUndo(); __resetUndoOrder();
    Object.values(toast).forEach((f) => f.mockReset());
    useSegmentWired.setState({ byId: {} });
});
afterEach(() => registerCanvasCardDoors(null));

describe('1. a wired Bible card = the SAME list as an @mention', () => {
    it('cablesInto reads the Bible card\'s entry id off the cable; only the bible-in point counts', () => {
        const nodes = [{ id: 'b1', type: 'bibleNode', data: { kind: 'character', entityId: 'ch-maya' } }, { id: 'segment-s1', type: 'segmentNode', data: {} }];
        const edges = [
            { source: 'b1', sourceHandle: BIBLE_OUT, target: 'segment-s1', targetHandle: CABLE_IN },
            { source: 'b1', sourceHandle: BIBLE_OUT, target: 'segment-s1', targetHandle: CABLE_IN },   // twice → once
            { source: 'b1', sourceHandle: BIBLE_OUT, target: 'segment-s1', targetHandle: 'prompt' },   // another point → no
        ];
        expect(cablesInto('segment-s1', nodes, edges)).toEqual([{ kind: 'bible', entityId: 'ch-maya' }]);
    });
    it('wired → the same words + reference pictures as typing @Maya (mentionReferenceImages, ONE function)', async () => {
        const wired = applyCables('walks to the door', [], [{ kind: 'bible', entityId: 'ch-maya' }], proj());
        const viaWire = await mentionReferenceImages(wired.text, wired.links);
        const viaAt = await mentionReferenceImages('walks to the door @Maya', [{ id: 'ch-maya', text: 'Maya' }]);
        expect(viaWire.refs).toEqual(viaAt.refs);
        expect(viaWire.words).toBe(viaAt.words);
        expect(viaWire.words).toBe('walks to the door Maya (red coat)');
    });
    it('both @-mentioned AND wired → sent once (no duplicate reference, no second link)', async () => {
        const w = applyCables('@Maya runs', [{ id: 'ch-maya', text: 'Maya' }], [{ kind: 'bible', entityId: 'ch-maya' }], proj());
        expect(w.text).toBe('@Maya runs');
        expect(w.links).toHaveLength(1);
        expect((await mentionReferenceImages(w.text, w.links)).refs.filter((r) => r.entityId === 'ch-maya')).toHaveLength(1);
    });
    it('a rename follows (read by id at run time); a removed entry = a plain warning, nothing sent', () => {
        useProjectStore.setState({ project: { ...proj(), bibleEntities: proj().bibleEntities.map((e) => (e.id === 'ch-maya' ? { ...e, name: 'Mae' } : e)) } } as never);
        expect(applyCables('', [], [{ kind: 'bible', entityId: 'ch-maya' }], proj()).text).toBe('@Mae');
        useProjectStore.setState({ project: { ...proj(), bibleEntities: proj().bibleEntities.filter((e) => e.id !== 'ch-maya') } } as never);
        const gone = applyCables('runs', [], [{ kind: 'bible', entityId: 'ch-maya' }], proj());
        expect(gone.text).toBe('runs');
        expect(gone.warnings).toEqual([WIRED_GONE_WARNING]);
    });
    it('the shot runner\'s read (segmentWithCables) adds the cables from the wiring store; the saved words are untouched', () => {
        useSegmentWired.getState().set('s1', { cables: [{ kind: 'bible', entityId: 'ch-maya' }] });
        const seg = { id: 's1', prompt: 'waits', job: 'text-to-video' };
        expect(segmentWithCables(seg).seg).toMatchObject({ prompt: 'waits @Maya', mentions: [{ id: 'ch-maya', text: 'Maya' }] });
        expect(seg.prompt).toBe('waits');
        expect(segmentWithCables({ ...seg, job: 'text-to-music' }).seg.prompt).toBe('waits');   // a sound takes no cable
    });
    it('targets: a picture shot or an Edit card; a sound or anything else is refused in plain words', () => {
        expect(cableTargetRefusal({ id: 'segment-1', type: 'segmentNode' }, false)).toBeNull();
        expect(cableTargetRefusal({ id: 'm1', type: 'reframeNode', data: { toolKey: 'edit' } }, false)).toBeNull();
        expect(cableTargetRefusal({ id: 'segment-1', type: 'segmentNode' }, true)).toMatch(/sound takes no/);
        expect(cableTargetRefusal({ id: 'p1', type: 'importNode' }, false)).toMatch(/shot card or an Edit card/);
    });
});

describe('2. a camera cable: framing words + who is in frame + the place, read at run time', () => {
    it('brings lens / size / in frame / angle / move, the people it sees and the location — same @ path', async () => {
        const { shotId } = blockTheBar();
        setShotCamera(shotId, { lens: '50mm' } as never);   // the size follows lens + distance (shot-size.ts)
        const ref = { kind: 'camera' as const, shotId, locationId: LOC };
        const w = applyCables('', [], [ref], proj());
        expect(w.text).toMatch(/^50mm [\w-]+ lens, [A-Z][\w -]+ single( shot)?, eye level, static\./);
        expect(w.links.map((l) => l.id)).toEqual(expect.arrayContaining(['ch-maya', LOC]));
        expect(w.adds[0]).toMatch(/^Camera 1 adds: 50mm .* Maya in frame\. At The Bar\.$/);
        const sent = await mentionReferenceImages(w.text, w.links);
        expect(sent.refs.map((r) => r.entityId)).toEqual(expect.arrayContaining(['ch-maya', LOC]));
        // re-blocked after wiring → the new values (nothing was copied at wire time)
        setShotCamera(shotId, { lens: '85mm' } as never);
        expect(applyCables('', [], [ref], proj()).text).toMatch(/^85mm /);
    });
    it('the coverage card\'s camera points: cablesInto reads the shot id off camera:<id>', () => {
        const { shotId } = blockTheBar();
        const nodes = [{ id: 'cov1', type: 'coverageNode', data: { sceneId: 'x', locationId: LOC } }];
        expect(cablesInto('t', nodes, [{ source: 'cov1', sourceHandle: cameraOut(shotId), target: 't', targetHandle: CABLE_IN }]))
            .toEqual([{ kind: 'camera', shotId, locationId: LOC }]);
    });
    it('a removed camera = a plain warning on the target', () => {
        const w = applyCables('x', [], [{ kind: 'camera', shotId: 'gone', locationId: null }], proj());
        expect(w.warnings).toEqual([CAMERA_GONE_WARNING]);
        expect(w.text).toBe('x');
    });
});

describe('3. Attach to scene — honest undo, the card follows, the AD = the same function', () => {
    it('lists the screenplay\'s real scenes only (never the loose one)', () => {
        blockTheBar();
        expect(attachChoices()).toEqual([{ sceneId: 'sc-kitchen', label: '1. INT. KITCHEN - DAY' }]);
    });
    it('moves the blocking + shots; Ctrl+Z puts them back in the loose scene; redo again', () => {
        const { sceneId, shotId } = blockTheBar();
        const card = { sceneId, locationId: LOC };
        const r = attachCoverageToScene(sceneId, 'sc-kitchen');
        expect(r.words).toMatch(/Attached to 1\. INT\. KITCHEN - DAY/);
        expect(proj().shotRows.find((x) => x.id === shotId)!.sceneId).toBe('sc-kitchen');
        expect(proj().coverage?.[sceneId]).toBeUndefined();
        expect(proj().coverage?.['sc-kitchen']?.lines.some((l) => l.shotId === shotId)).toBe(true);
        expect(proj().shotRows.find((x) => x.id === 'sr-k1')!.sceneId).toBe('sc-kitchen');   // the scene's own shot stays
        let st = coverageCardState(proj(), card)!;
        expect(st.sceneId).toBe('sc-kitchen');
        expect(st.attachedHeading).toBe('INT. KITCHEN - DAY');
        expect(undoCoverage().ok).toBe(true);
        expect(proj().shotRows.find((x) => x.id === shotId)!.sceneId).toBe(sceneId);
        expect(proj().coverage?.[sceneId]?.lines.some((l) => l.shotId === shotId)).toBe(true);
        expect(proj().scenes.find((s) => s.id === sceneId)!.loose).toBe(true);
        st = coverageCardState(proj(), card)!;
        expect(st.sceneId).toBe(sceneId);
        expect(st.attachedHeading).toBeUndefined();
        expect(redoCoverage().ok).toBe(true);
        expect(coverageCardState(proj(), card)!.sceneId).toBe('sc-kitchen');
    });
    it('refuses in plain words: not a screenplay scene / nothing to attach', () => {
        const { sceneId } = coverageSceneFor(LOC);
        expect(() => attachCoverageToScene(sceneId, sceneId)).toThrow(/Pick one of the screenplay's scenes/);
        expect(() => attachCoverageToScene(sceneId, 'sc-kitchen')).toThrow(/Nothing to attach yet/);
    });
    it('AD attachCoverageToScene (the end of AD_TOOLS) = the same function; the change check reads the project', async () => {
        const { sceneId } = blockTheBar();
        const tool = AD_TOOLS.at(-93)!; // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); previs-1 +1 2026-11-30 (setPersonAction); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; ; muybridge-holes deleteBinItem +1 (openSettings removed by owner); clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture)
        expect(tool.key).toBe('attachCoverageToScene');
        const r = await tool.run({ scene: sceneId, to: '1' });
        expect(r.ok).toBe(true);
        expect((await CONFIRMS.attachCoverageToScene!({ scene: sceneId, to: '1' }, r)).ok).toBe(true);
        expect((await tool.run({ scene: sceneId, to: '9' })).message).toMatch(/There is no scene "9"/);
    });
});

describe('3b. after Attach to scene the SAME card keeps its cameras (2026-11-09 live: the diner card lost them)', () => {
    const outs = (card: { sceneId: string; locationId: string }) =>
        coverageCardState(proj(), card)!.cameras.filter((c) => c.lineId).map((c) => cameraOut(c.shotId));
    it('re-opening the loose scene (Location card floor plan / AD coverage tool) no longer flips the card to an empty scene', () => {
        const { sceneId, shotId } = blockTheBar();
        const card = { sceneId, locationId: LOC };
        attachCoverageToScene(sceneId, 'sc-kitchen');
        C.openSceneCoverage(sceneId);   // re-seeds an EMPTY coverage on the loose scene — the live bug
        expect(proj().coverage?.[sceneId]).toBeDefined();
        const st = coverageCardState(proj(), card)!;
        expect(st.sceneId).toBe('sc-kitchen');
        expect(outs(card)).toEqual([cameraOut(shotId)]);
        // a cable wired before the attach (handle = camera id) still reads its camera
        const nodes = [{ id: 'cov', type: 'coverageNode', data: card }, { id: 'shot', type: 'segmentNode', data: {} }];
        const edges = [{ source: 'cov', target: 'shot', sourceHandle: cameraOut(shotId), targetHandle: CABLE_IN }];
        expect(applyCables('', [], cablesInto('shot', nodes, edges), proj()).warnings).toEqual([]);
        expect(undoCoverage().ok).toBe(true);   // un-attach: the camera is back on the loose scene, same out point
        expect(outs(card)).toEqual([cameraOut(shotId)]);
    });
    it('a camera can be added on an attached card — the hand and the AD, same function, into the screenplay scene', async () => {
        const { sceneId, shotId } = blockTheBar();
        const card = { sceneId, locationId: LOC };
        attachCoverageToScene(sceneId, 'sc-kitchen');
        const cam2 = addCoverageCamera(sceneId);
        expect(cam2).toMatchObject({ name: 'Camera 2', sceneId: 'sc-kitchen' });
        expect(proj().shotRows.find((r) => r.id === cam2.shotId)!.sceneId).toBe('sc-kitchen');
        const tool = AD_TOOLS.find((t) => t.key === 'addCoverageCamera')!;
        const r = await tool.run({ scene: 'sc-kitchen' });   // the screenplay scene's id finds the attached card
        expect(r.ok).toBe(true);
        expect((await CONFIRMS.addCoverageCamera!({ scene: 'sc-kitchen' }, r)).ok).toBe(true);
        expect(outs(card)).toHaveLength(3);
        expect(outs(card)[0]).toBe(cameraOut(shotId));
        expect(undoCoverage().ok).toBe(true);
        expect(outs(card)).toHaveLength(2);
    });
    it('a screenplay scene with no card attached: the plain rule, nothing made', () => {
        expect(() => addCoverageCamera('sc-kitchen')).toThrow(/no Coverage & Blocking card attached — give its shots a camera on the Coverage page/);
    });
    it('AD putCoverageCardOnCanvas twice for one place → the card already there (existing), no duplicate', async () => {
        const { sceneId } = coverageSceneFor(LOC);
        const cards: { id: string; data: Record<string, unknown> }[] = [{ id: 'cov-1', data: { sceneId, locationId: LOC } }];
        const put = vi.fn((data: Record<string, unknown>) => {
            const have = cards.find((c) => c.data.sceneId === data.sceneId);
            if (have) return { ok: true as const, cardId: have.id, existing: true };
            cards.push({ id: `cov-${cards.length + 1}`, data }); return { ok: true as const, cardId: cards.at(-1)!.id };
        });
        registerCanvasCardDoors({ putCoverageCard: put, reveal: vi.fn(), read: (id: string) => cards.find((c) => c.id === id) ?? null } as unknown as CanvasCardDoors);
        const r = await AD_TOOLS.find((t) => t.key === 'putCoverageCardOnCanvas')!.run({ location: 'The Bar' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/already on the canvas — I showed that one, no second card/);
        expect(cards).toHaveLength(1);
    });
});

describe('4. the AD\'s cards land in view', () => {
    function doors(over: Partial<CanvasCardDoors>): CanvasCardDoors {
        return { read: (id: string) => ({ id, data: {} }), reveal: vi.fn(), ...over } as unknown as CanvasCardDoors;
    }
    it('putCoverageCardOnCanvas: an on-screen free spot (visibleSpot) + reveal once read back', async () => {
        const { sceneId } = coverageSceneFor(LOC);
        const put = vi.fn(() => ({ ok: true as const, cardId: 'cov-1' }));
        const d = doors({ putCoverageCard: put, read: (id: string) => ({ id, data: { sceneId } }) });
        registerCanvasCardDoors(d);
        const r = await AD_TOOLS.find((t) => t.key === 'putCoverageCardOnCanvas')!.run({ location: 'The Bar' });
        expect(r.ok).toBe(true);
        expect((put.mock.calls[0] as unknown[])[1]).toMatchObject({ free: true });
        expect(d.reveal).toHaveBeenCalledWith('cov-1');
    });
    it('putOnCanvas (a Bin item) now asks for the same free spot', async () => {
        useProjectStore.setState({ project: { ...proj(), binAssets: [{ id: 'a1', mediaKey: 'k', label: 'Pic' }] } } as never);
        const putBinAsset = vi.fn(() => ({ ok: true as const, cardId: 'pic-1' }));
        registerCanvasCardDoors(doors({ putBinAsset, read: (id: string) => ({ id, data: { label: 'Pic' } }) }));
        await AD_TOOLS.find((t) => t.key === 'putOnCanvas')!.run({ binItemId: 'a1' });
        expect((putBinAsset.mock.calls[0] as unknown[])[1]).toMatchObject({ free: true });
    });
    it('visibleSpot: a spot asked above the view lands inside it', () => {
        const view = { x: 0, y: 1000, w: 1200, h: 800 };
        const at = visibleSpot({ x: 100, y: 200 }, { x: 460, y: 1280 }, [], 280, 240, view);
        expect(at.y).toBeGreaterThanOrEqual(view.y);
        expect(at.y + 240).toBeLessThanOrEqual(view.y + view.h);
    });
});
