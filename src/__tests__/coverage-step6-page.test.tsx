/* Coverage STEP 6 — on the page and through both doors (button + AD).
   - item 1–4: link → joining bar on the row; unlink; Ctrl+Z; save → load; the AD "link 1B to 1C"; Storyboard words
   - item 5/7: Ctrl/Shift+click or right-click → "Block together" → ONE diagram, N cameras (own number); one shot alone = back
   - item 6: a move across shots links them and saves start/end per shot; ONE Ctrl+Z
   - item 8: continuity — faint "where they were", the hand start (orange dot) wins, "jumps from 1B" on the row + diagram */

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
const saved = new Map<string, string>();
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async (p: { id: string }) => { saved.set(p.id, JSON.stringify(p)); },
        loadProject: async (id: string) => (saved.has(id) ? JSON.parse(saved.get(id)!) : null),
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { linkedNextOf, cameraMoveOf, type SceneCoverage } from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';
import { __resetCoverageUndo, undoCoverage, redoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { openSceneCoverage, readSceneCoverage } from '@/components/coverage/coverage-actions';
import { setShotCameraMove, setShotActorMove, linkShotToNext, unlinkShotFromNext, linkedTakesOf } from '@/components/coverage/dance-actions';
import {
    blockShotsTogether, blockShotRange, toggleBlockTogether, blockTogetherFromMenu, endBlockTogether, blockTogetherNow,
    moveCameraAcrossShots, setShotActorStart, shotLinkWords, continuityNotesOf,
} from '@/components/coverage/sequence-actions';
import { shotRowMenuItems } from '@/components/coverage/ShotRowMenu';
import {
    linkShotToNextShot, blockShotsTogether as blockTool, moveCameraAcrossShots as acrossTool, setCharacterStartInShot, AD_COVERAGE_TOOLS,
} from '@/lib/assistant-director/ad-coverage-tools';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });

function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL, pieces: [{ id: 'piece-podium', name: 'podium', x: 20, y: 12 }] },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-1' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a2'), end: at('a2'), status: 'approved', shotId: 'shot-2' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('d1'), end: at('d1'), status: 'approved', shotId: 'shot-3' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    };
}

function fixture(): Project {
    const p = createProject('Hall');
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor'];
    p.scenes = [s1];
    p.shotRows = [
        createShotRow('scene-1', 0, 'The baton', { id: 'shot-1', shotFraming: 'WS', sourceLineIds: ['a1'] }),
        createShotRow('scene-1', 1, 'The horns', { id: 'shot-2', shotFraming: 'MS', sourceLineIds: ['a2'] }),
        createShotRow('scene-1', 2, 'Again', { id: 'shot-3', shotFraming: 'CU', sourceLineIds: ['d1'] }),
    ];
    p.bibleEntities = [{ id: 'conductor', name: 'Conductor', type: 'character' } as never];
    p.coverage = { 'scene-1': coverage() };
    return p;
}

const screenplay = () => useScreenplayStore.setState({
    document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
    isHydrated: true,
});

beforeEach(() => {
    saved.clear();
    endBlockTogether();
    useProjectStore.setState({ project: fixture() });
    screenplay();
    openSceneCoverage('scene-1');
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

const cov = () => readSceneCoverage('scene-1')!;
const page = (extra: Partial<React.ComponentProps<typeof CoverageWorkspace>> = {}) => {
    const init = useProjectStore.getInitialState();
    const was = init.project;
    Object.assign(init, { project: useProjectStore.getState().project });
    try {
        return renderToStaticMarkup(
            <CoverageWorkspace initialSceneId="scene-1" project={useProjectStore.getState().project}
                lines={LINES} isHydrated hoveredShotId={null} shotSpans={new Map()} {...extra} />,
        );
    } finally { Object.assign(init, { project: was }); }
};
const visible = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const pushIn1B = () => setShotCameraMove('scene-1', 'l2', { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 18, aim: { x: 20, y: 13.5 } }, path: 'straight' });
const START = { x: 20, y: 30, aim: { x: 20, y: 13.5 } };
const END = { x: 20, y: 18, aim: { x: 20, y: 13.5 } };

describe('items 1–4: link to next shot', () => {
    it('this shot\'s END = the next shot\'s START; the joining bar; the Storyboard words; unlink; undo/redo; save → load', async () => {
        pushIn1B();
        expect(linkShotToNext('scene-1', 'l2')).toBe('l3');
        expect(cameraMoveOf(cov(), 'l3')!.start).toEqual(cameraMoveOf(cov(), 'l2')!.end);
        expect(page({ initialBlocking: true })).toContain('data-shot-link="shot-2"');
        expect(shotLinkWords('shot-2')).toBe('continues into 1C');
        expect(shotLinkWords('shot-3')).toBe('continues from 1B');
        expect(shotLinkWords('shot-1')).toBeNull();
        unlinkShotFromNext('scene-1', 'l2');
        expect(linkedNextOf(cov(), 'l2')).toBeNull();
        expect(undoCoverage().ok).toBe(true);
        expect(linkedNextOf(cov(), 'l2')).toBe('l3');
        expect(redoCoverage().ok).toBe(true);
        expect(linkedNextOf(cov(), 'l2')).toBeNull();
        expect(undoCoverage().ok).toBe(true);
        const p = useProjectStore.getState().project!;
        useProjectStore.getState().saveNow();
        await new Promise((r) => setTimeout(r, 0));
        useProjectStore.setState({ project: null });
        expect(await useProjectStore.getState().loadProjectByIdAsync(p.id)).toBe(true);
        screenplay();
        expect(linkedTakesOf('scene-1')).toEqual([['l2', 'l3']]);
        expect(shotLinkWords('shot-2')).toBe('continues into 1C');
    });
    it('the AD door: "link 1B to 1C"', async () => {
        pushIn1B();
        const r = await linkShotToNextShot.run({ scene: '1', shot: '1B' });
        expect(r.ok, r.message).toBe(true);
        expect(linkedNextOf(cov(), 'l2')).toBe('l3');
    });
});

describe('items 5 + 7: block several shots together on ONE diagram', () => {
    it('Ctrl+click two shots → the diagram shows N cameras, each with its own number; Shift+click spans; one shot alone goes back', () => {
        expect(toggleBlockTogether('scene-1', 'l1', 'l2', false)).toEqual(['l1', 'l2']);
        let h = page({ initialBlocking: true });
        expect(h).toContain('data-blocking-together="l1,l2"');
        expect((h.match(/data-together-n="/g) ?? []).length).toBe(2);
        expect(h).toContain('data-together="1"');
        expect(h).toContain('data-together="2"');
        expect(toggleBlockTogether('scene-1', 'l1', 'l3', true)).toEqual(['l1', 'l2', 'l3']);
        h = page({ initialBlocking: true });
        expect((h.match(/data-together-n="/g) ?? []).length).toBe(3);
        expect(visible(h)).toContain('Blocking together:');
        // people + room shared: the conductor drawn once
        expect((h.match(/data-blocking-actor="conductor"/g) ?? []).length).toBe(1);
        // Ctrl+click one off, and again → under two = back to one shot
        expect(toggleBlockTogether('scene-1', null, 'l3', false)).toEqual(['l1', 'l2']);
        expect(toggleBlockTogether('scene-1', null, 'l2', false)).toEqual(['l1']);
        expect(blockTogetherNow()).toBeNull();
        expect(page({ initialBlocking: true })).not.toContain('data-blocking-together');
    });
    it('right-click → "Block together" (the menu item calls the given door); nothing is saved or undone', () => {
        const before = JSON.stringify(cov());
        let called = 0;
        const items = shotRowMenuItems(useProjectStore.getState().project!.shotRows[0], { showOnScript: () => {}, blockTogether: () => { called++; } });
        const item = items.find((i) => i.id === 'blockTogether')!;
        expect(item.label).toBe('Block together');
        item.run();
        expect(called).toBe(1);
        expect(shotRowMenuItems(useProjectStore.getState().project!.shotRows[0], { showOnScript: () => {} }).some((i) => i.id === 'blockTogether')).toBe(false);
        expect(blockTogetherFromMenu('scene-1', null, 'l1')).toEqual(['l1', 'l2']);
        expect(JSON.stringify(cov())).toBe(before);
        expect(undoCoverage().ok).toBe(false);
    });
    it('the AD door: "block 1A to 1C together" → the same view; end → one shot', async () => {
        const r = await blockTool.run({ scene: '1', from: '1A', to: '1C' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toContain('1A, 1B, 1C');
        expect(blockTogetherNow()!.lineIds).toEqual(['l1', 'l2', 'l3']);
        const e = await blockTool.run({ end: true });
        expect(e.ok).toBe(true);
        expect(blockTogetherNow()).toBeNull();
        const bad = await blockTool.run({ scene: '1', from: '1A', to: '1A' });
        expect(bad.ok).toBe(false);
        expect(AD_COVERAGE_TOOLS.map((t) => t.key)).toEqual(expect.arrayContaining(['blockShotsTogether', 'moveCameraAcrossShots', 'setCharacterStartInShot']));
    });
    it('a shot that is not in the scene is refused loudly', () => {
        expect(() => blockShotsTogether('scene-1', ['l1', 'nope'])).toThrow();
    });
});

describe('item 6: one camera move across shots', () => {
    it('cut into shots: start/end saved per shot, the shots linked; ONE Ctrl+Z undoes all of it', () => {
        expect(moveCameraAcrossShots('scene-1', ['l3', 'l1'], { start: START, end: END, path: 'straight' })).toEqual(['l1', 'l2', 'l3']);
        const c = cov();
        const m1 = cameraMoveOf(c, 'l1')!, m2 = cameraMoveOf(c, 'l2')!, m3 = cameraMoveOf(c, 'l3')!;
        expect(m1.start).toEqual(START);
        expect(m3.end).toEqual(END);
        expect(m2.start).toEqual(m1.end);
        expect(m3.start).toEqual(m2.end);
        expect(linkedNextOf(c, 'l1')).toBe('l2');
        expect(linkedNextOf(c, 'l2')).toBe('l3');
        blockShotsTogether('scene-1', ['l1', 'l2', 'l3']);
        const h = page({ initialBlocking: true });
        expect(h).toContain('data-together-one-move=""');
        expect((h.match(/data-camera-move="/g) ?? []).length).toBe(3);
        expect(undoCoverage().ok).toBe(true);
        expect(cov().cameraMoves ?? {}).toEqual({});
    });
    it('the AD door: one dolly across 1A to 1C, places in words', async () => {
        const r = await acrossTool.run({ scene: '1', firstShot: '1A', lastShot: '1C', to: 'podium' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toContain('1A, 1B, 1C');
        expect(linkedNextOf(cov(), 'l1')).toBe('l2');
        expect(linkedNextOf(cov(), 'l2')).toBe('l3');
    });
});

describe('item 8: continuity shot to shot', () => {
    it('actor end in 1B = start in 1C; the faint "where they were" when a hand start differs', () => {
        setShotActorMove('scene-1', 'l2', 'conductor', { x: 25, y: 20, facingDeg: 0 });
        expect(continuityNotesOf('scene-1')).toEqual({});
        setShotActorStart('scene-1', 'l3', 'conductor', { x: 10, y: 10, facingDeg: 0 });
        expect(continuityNotesOf('scene-1')).toEqual({ l3: 'conductor jumps from 1B' });
        const h = page({ initialBlocking: true, });
        expect(visible(h)).toContain('conductor jumps from 1B');   // on 1C's row
        expect(h).toContain('data-shot-jump=""');
    });
    it('the hand start wins over a later change upstream; Ctrl+Z / back=true go back to continuity', () => {
        setShotActorStart('scene-1', 'l3', 'conductor', { x: 10, y: 10, facingDeg: 0 });
        setShotActorMove('scene-1', 'l2', 'conductor', { x: 25, y: 20, facingDeg: 0 });
        expect(cov().actorStarts!.l3.conductor).toEqual({ x: 10, y: 10, facingDeg: 0 });
        expect(undoCoverage().ok).toBe(true);
        expect(undoCoverage().ok).toBe(true);
        expect(cov().actorStarts?.l3?.conductor).toBeUndefined();
        expect(continuityNotesOf('scene-1')).toEqual({});
    });
    it('the AD door: "in 1C the conductor starts at the podium", then back', async () => {
        const r = await setCharacterStartInShot.run({ scene: '1', shot: '1C', character: 'conductor', at: 'podium' });
        expect(r.ok, r.message).toBe(true);
        expect(cov().actorStarts!.l3.conductor).toBeDefined();
        const b = await setCharacterStartInShot.run({ scene: '1', shot: '1C', character: 'conductor', back: true });
        expect(b.ok, b.message).toBe(true);
        expect(cov().actorStarts?.l3?.conductor).toBeUndefined();
    });
});
