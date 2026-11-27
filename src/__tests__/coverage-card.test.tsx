// @vitest-environment jsdom
/* Job 3 (2026-11-09) — the COVERAGE & BLOCKING card on the Muybridge canvas, on a LOOSE scene (Scene.loose).
   Proves: (1) the loose flag hides the scene everywhere and script cleanup never removes it; (2) the card's steps run the
   Coverage page's own actions; (3) the script-line adapter: camera moves / walks reach the picture words, and the made-up
   line never leaks into the screenplay, Write, the rule checks' scene list, word counts or the AD's script readers;
   (4) the undo story: Coverage edits = 'coverage' steps in the ONE app undo order; (5) the window keeps keys off the canvas.
   No paid calls: fetch throws. */
import './helpers/rf-jsdom-shim';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock('@/hooks/use-app-toast', () => ({ appToast: toast }));
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network in this test'); }));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type BibleEntity, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import * as C from '@/components/coverage/coverage-actions';
import * as D from '@/components/coverage/dance-actions';
import { setShotCamera } from '@/components/coverage/camera-actions';
import { scriptSceneOrder } from '@/lib/script-scene-order';
import { sceneScripts } from '@/lib/coverage/lining';
import { assignHeadings } from '@/lib/coverage/reconnect';
import { foldStrandedShots } from '@/lib/coverage/fold-stranded';
import { shotListNames } from '@/lib/coverage/shot-truth';
import { materializeScenesFromScreenplay, sceneHoldsUserWork } from '@/lib/materialize-scenes';
import { buildScriptMap } from '@/lib/assistant-director/ad-script-reader';
import { readProject } from '@/lib/assistant-director/ad-script-tools';
import { readCoverage } from '@/lib/assistant-director/ad-coverage-tools';
import { addCoverageCamera as adAddCamera } from '@/lib/assistant-director/ad-bible-canvas-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { handleCoverageUndoKey, __resetCoverageUndo } from '@/lib/undo/coverage-undo';
import { markUndoable, mayUndo, rivalsOf, __resetUndoOrder } from '@/lib/undo/undo-order';
import { addCoverageCamera, addCoveragePeople, coverageCardState, coverageSceneFor, coverageSummary } from '@/components/vpb/coverage-card';
import { locationPlanScene } from '@/components/vpb/location-steps';
import { windowKey } from '@/components/vpb/CoverageBlockingWindow';

const LOC = 'loc-bar';
const SCRIPT: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KITCHEN - DAY' },
    { id: 'a1', type: 'action', text: 'Sal cooks eggs.' },
];
function seed(): Project {
    const p = createProject('Film');
    p.id = 'proj-1';
    const kitchen = createScene('INT. KITCHEN - DAY', 0); kitchen.id = 'sc-kitchen';
    p.scenes = [kitchen];
    p.shotRows = [createShotRow('sc-kitchen', 0, 'Sal cooks', { id: 'sr-k1', sourceLineIds: ['a1'] })];
    p.bibleEntities = [
        { id: LOC, type: 'location', name: 'The Bar', description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0 },
        { id: 'ch-maya', type: 'character', name: 'Maya', description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0 },
        { id: 'ch-deke', type: 'character', name: 'Deke', description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0 },
    ] as BibleEntity[];
    useScreenplayStore.setState({ document: { lines: SCRIPT.map((l) => ({ ...l })) } } as never);
    useProjectStore.setState({ project: p } as never);
    return p;
}
const proj = () => useProjectStore.getState().project!;
const scriptLines = () => useScreenplayStore.getState().document!.lines as ScreenplayLine[];

/** A card's full path: location → people → a camera, all with the real actions. */
function blockTheBar() {
    const { sceneId } = coverageSceneFor(LOC);
    C.pickRoom(sceneId, 'bar');
    addCoveragePeople(sceneId, ['ch-maya', 'ch-deke']);
    const cam = addCoverageCamera(sceneId);
    return { sceneId, ...cam };
}

beforeEach(() => {
    seed();
    __resetCoverageUndo(); __resetUndoOrder();
    Object.values(toast).forEach((f) => f.mockReset());
});

describe('1. Scene.loose — hidden everywhere, never cleaned up', () => {
    it('the card\'s scene is loose and the SAME one the Location card\'s floor plan uses', () => {
        const { sceneId, made } = coverageSceneFor(LOC);
        expect(made).toBe(true);
        expect(proj().scenes.find((s) => s.id === sceneId)).toMatchObject({ loose: true, heading: 'The Bar' });
        expect(locationPlanScene(LOC)!.sceneId).toBe(sceneId);            // one plan, two doors
        expect(coverageSceneFor(LOC)).toEqual({ sceneId, made: false });  // found again, never a second scene
    });
    it('a place only in a screenplay scene gets its OWN loose scene with that scene\'s room (never the screenplay scene)', () => {
        useProjectStore.getState().updateScene('sc-kitchen', { location: 'The Bar' });
        C.pickRoom('sc-kitchen', 'diner');
        const { sceneId, made } = coverageSceneFor(LOC);
        expect(made).toBe(true);
        expect(sceneId).not.toBe('sc-kitchen');
        expect(C.readSceneCoverage(sceneId)!.floorPlan.roomId).toBe('diner');
    });
    it('Storyboard / shot list order, shot names, scene scripts and reconnect never see it — even with a script heading', () => {
        const { sceneId, shotId } = blockTheBar();
        useProjectStore.getState().updateScene(sceneId, { heading: 'INT. KITCHEN - DAY' });   // worst case: same heading as the script
        const p = proj();
        const order = scriptSceneOrder(p.scenes, scriptLines());
        expect(order.ordered.map((o) => o.scene.id)).toEqual(['sc-kitchen']);
        expect(order.orphans.map((s) => s.id)).toEqual([]);
        expect(sceneScripts(p.scenes, scriptLines()).map((s) => s.sceneId)).toEqual(['sc-kitchen']);
        expect(assignHeadings(p.scenes, p.shotRows, ['INT. KITCHEN - DAY'])).toEqual(['sc-kitchen']);
        expect(shotListNames(p.scenes, p.shotRows, scriptLines()).get('sr-k1')).toBe('1A');
        expect(foldStrandedShots(p, scriptLines()).report.folded).toEqual([]);
        expect(p.shotRows.find((r) => r.id === shotId)!.sceneId).toBe(sceneId);
    });
    it('script cleanup never removes it (materialize runs, the loose scene + its shot stay; heading not renamed)', () => {
        const { sceneId, shotId } = blockTheBar();
        expect(sceneHoldsUserWork(proj(), sceneId)).toBe(true);
        materializeScenesFromScreenplay(scriptLines());
        const s = proj().scenes.find((x) => x.id === sceneId);
        expect(s).toMatchObject({ loose: true, heading: 'The Bar' });
        expect(proj().shotRows.some((r) => r.id === shotId)).toBe(true);
    });
    it('the AD\'s project reader does not list it', async () => {
        const { sceneId } = blockTheBar();
        const r = await readProject.run({});
        const listed = (r.data as { project: { scenes: { id: string }[] } }).project.scenes.map((s) => s.id);
        expect(listed).toContain('sc-kitchen');
        expect(listed).not.toContain(sceneId);
    });
    it('absent flag = a normal scene (migration-safe)', () => {
        const p = proj();
        expect(p.scenes[0].loose).toBeUndefined();
        expect(scriptSceneOrder(p.scenes, scriptLines()).ordered).toHaveLength(1);
    });
});

describe('2. the card\'s steps = the Coverage page\'s own actions', () => {
    it('location → people → camera; the summary line', () => {
        const { sceneId, shotId, lineId } = blockTheBar();
        const st = coverageCardState(proj(), { sceneId, locationId: LOC })!;
        expect(st.locationName).toBe('The Bar');
        expect(st.plan?.roomId).toBe('bar');
        expect(st.people.map((x) => x.name).sort()).toEqual(['Deke', 'Maya']);
        expect(st.cameras).toEqual([{ shotId, name: 'Camera 1', lineId }]);
        expect(coverageSummary(st)).toBe('2 people · 1 camera');
        expect(proj().scenes.find((s) => s.id === sceneId)!.characterIds).toEqual(['ch-maya', 'ch-deke']);
        const row = proj().shotRows.find((r) => r.id === shotId)!;
        expect(row).toMatchObject({ source: 'user', sourceLineIds: [C.looseLineId(sceneId)], locationId: LOC });
        addCoverageCamera(sceneId);
        expect(coverageSummary(coverageCardState(proj(), { sceneId, locationId: LOC })!)).toBe('2 people · 2 cameras');
    });
    it('a camera on a screenplay scene is refused in plain words', () => {
        expect(() => addCoverageCamera('sc-kitchen')).toThrow(/screenplay scene/);
    });
    it('AD doors: addCoverageCamera + the existing coverage tools work on the loose scene by its id', async () => {
        const { sceneId } = blockTheBar();
        const r = await adAddCamera.run({ scene: sceneId });
        expect(r.ok).toBe(true);
        expect((await CONFIRMS.addCoverageCamera!({ scene: sceneId }, r)).ok).toBe(true);
        const read = await readCoverage.run({ scene: sceneId });
        expect(read.ok).toBe(true);
        // never found by a number or heading (hidden)
        const byName = await readCoverage.run({ scene: 'The Bar' });
        expect(byName.ok).toBe(false);
        expect(byName.message).not.toContain(sceneId);
    });
});

describe('3. the script-line adapter (spike §3)', () => {
    it('camera move + walk reach the picture words and the end frame', () => {
        const { sceneId, shotId, lineId } = blockTheBar();
        const before = C.shotPictureWords(shotId)!;
        expect(before.promptText).toMatch(/Maya|Deke/);
        expect(before.endFrameText).toBe('');
        D.setShotCameraMove(sceneId, lineId, { start: { x: 6, y: 7, aim: { x: 6, y: 3 } }, end: { x: 3, y: 7, aim: { x: 6, y: 3 } }, path: 'straight' } as never);
        D.setShotActorMove(sceneId, lineId, 'ch-maya', { x: 8, y: 3, facingDeg: 0 });
        const after = C.shotPictureWords(shotId)!;
        expect(after.promptText).not.toBe(before.promptText);
        expect(after.endFrameText).not.toBe('');
        expect(D.modelGetsOf(sceneId, lineId)).toBeTruthy();
        setShotCamera(shotId, { lens: '50mm' } as never);
        expect(C.shotPictureWords(shotId)!.promptText).toMatch(/50/);
    });
    it('NO LEAK: the made-up line is never in the screenplay, Write\'s scenes, the rule-check scene list, word counts or the AD readers', () => {
        const words0 = buildScriptMap(scriptLines()).totalWords;
        const lines0 = JSON.stringify(scriptLines());
        const { sceneId, lineId } = blockTheBar();
        D.setShotCameraMove(sceneId, lineId, { start: { x: 6, y: 7, aim: { x: 6, y: 3 } }, end: { x: 3, y: 7, aim: { x: 6, y: 3 } }, path: 'straight' } as never);
        C.coverScene(sceneId);
        // the ONE screenplay (Write, exports, word counts read it) is untouched
        expect(JSON.stringify(scriptLines())).toBe(lines0);
        expect(scriptLines().some((l) => C.isLooseLineId(l.id))).toBe(false);
        expect(buildScriptMap(scriptLines()).totalWords).toBe(words0);
        // the list Write / the Coverage page's scene list / its rule checks / the AD read: screenplay scenes only
        expect(C.currentSceneScripts().map((s) => s.sceneId)).toEqual(['sc-kitchen']);
        expect(C.currentSceneScripts().flatMap((s) => s.lines).some((l) => C.isLooseLineId(l.id))).toBe(false);
        // the made-up line exists only per scene, in memory
        expect(C.sceneScriptOf(sceneId).lines.map((l) => l.id)).toEqual([C.looseLineId(sceneId)]);
        // a screenplay scene's own rule check is unchanged by the loose scene
        expect(() => C.checkCoverage('sc-kitchen')).not.toThrow();
    });
});

describe('4. undo: ONE app order — Coverage edits are coverage steps, the canvas keeps its own', () => {
    it('a camera added after a canvas step → Ctrl+Z belongs to Coverage and removes the camera AND its shot', () => {
        const { sceneId } = coverageSceneFor(LOC);
        C.pickRoom(sceneId, 'bar');
        markUndoable('canvas');                     // e.g. the card was just moved on the canvas
        const cam = addCoverageCamera(sceneId);
        expect(mayUndo('coverage', rivalsOf('coverage'))).toBe(true);
        expect(mayUndo('canvas', rivalsOf('canvas'))).toBe(false);
        const ev = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true });
        const notify = vi.fn();
        expect(handleCoverageUndoKey(ev, notify)).toBe(true);
        expect(notify).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
        expect(proj().shotRows.some((r) => r.id === cam.shotId)).toBe(false);
        expect(C.readSceneCoverage(sceneId)!.lines.some((l) => l.shotId === cam.shotId)).toBe(false);
        // next Ctrl+Z: the canvas's turn again (its step is now the newest); the room pick before it waits its turn
        expect(mayUndo('canvas', rivalsOf('canvas'))).toBe(true);
        expect(mayUndo('coverage', rivalsOf('coverage'))).toBe(false);
    });
});

describe('5. the window keeps keys off the canvas', () => {
    const key = (k: string, mods: { ctrlKey?: boolean } = {}, escOpen = false) => {
        const host = document.createElement('div');
        if (escOpen) { const d = document.createElement('div'); d.setAttribute('data-esc-open', 'true'); host.appendChild(d); }
        const native = { stopImmediatePropagation: vi.fn() };
        const ev = { key: k, ctrlKey: !!mods.ctrlKey, metaKey: false, currentTarget: host, stopPropagation: vi.fn(), nativeEvent: native };
        const onClose = vi.fn();
        windowKey(ev as never, onClose);
        return { ev, native, onClose };
    };
    it('Delete never reaches React Flow (document listener) nor the window shortcuts', () => {
        const { ev, native, onClose } = key('Delete');
        expect(ev.stopPropagation).toHaveBeenCalled();
        expect(native.stopImmediatePropagation).toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
    });
    it('Ctrl+Z passes on to the ONE undo order', () => {
        const { native } = key('z', { ctrlKey: true });
        expect(native.stopImmediatePropagation).not.toHaveBeenCalled();
    });
    it('Esc closes the window only — a diagram menu / camera card open closes first', () => {
        expect(key('Escape').onClose).toHaveBeenCalledTimes(1);
        expect(key('Escape', {}, true).onClose).not.toHaveBeenCalled();
    });
});

describe('6. on screen: the card and the REAL window', () => {
    it('card: location picked → people step → Place a camera → the window holds the real diagram + camera card; tabs; Esc', async () => {
        const React = await import('react');
        const { createRoot } = await import('react-dom/client');
        const { act } = await import('react-dom/test-utils');
        const { ReactFlowProvider } = await import('@xyflow/react');
        const { default: CoverageCardNode } = await import('@/components/vpb/CoverageCardNode');
        (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        const g = globalThis as unknown as { ResizeObserver?: unknown };
        if (!g.ResizeObserver) g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
        const { sceneId } = coverageSceneFor(LOC);
        C.pickRoom(sceneId, 'bar');
        const host = document.createElement('div'); document.body.appendChild(host);
        const root = createRoot(host);
        act(() => { root.render(React.createElement(ReactFlowProvider, null, React.createElement(CoverageCardNode as unknown as React.FC<Record<string, unknown>>, { id: 'cov-1', data: { sceneId, locationId: LOC } }))); });
        const text = () => document.body.textContent ?? '';
        const btn = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === t) as HTMLButtonElement;
        expect(text()).toContain('Coverage & Blocking');
        expect(text()).toMatch(/The Bar.*Room [\d.]+ × [\d.]+ m/);
        expect(text()).toContain('Who is in it?');
        // people step: tick Maya → Add
        const maya = [...document.querySelectorAll('label')].find((l) => l.textContent === 'Maya')!.querySelector('input')!;
        await act(async () => { maya.click(); });
        await act(async () => { btn('Add to the room').click(); });
        expect(text()).toContain('1 person · 0 cameras');
        await act(async () => { btn('Place a camera').click(); });
        expect(text()).toContain('1 person · 1 camera');
        const win = document.querySelector('[data-coverage-window]') as HTMLElement;
        expect(win).toBeTruthy();
        expect(win.querySelector('[data-blocking-diagram]')).toBeTruthy();
        expect(win.querySelector('[data-camera-card]')).toBeTruthy();
        await act(async () => { btn('Floor plan').click(); });
        expect(win.querySelector('[data-blocking-diagram]')).toBeFalsy();
        await act(async () => { win.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
        expect(document.querySelector('[data-coverage-window]')).toBeFalsy();
        act(() => { root.unmount(); });
        document.body.innerHTML = '';
    });
});
