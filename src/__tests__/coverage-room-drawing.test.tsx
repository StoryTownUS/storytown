/* Job 17b — ONE room drawing + Blocking's plain "Show:" words.
   (a) the Floor plan tab AND Blocking draw the same room (RoomDrawing): every door / window by id, with its name
   (b) Lights off → Blocking draws no light; the picked shot's camera still draws (Cameras off hides only the others)
   (c) the words and the AD's showInBlocking are ONE function (setBlockingLayer); readFloorPlan reports what is hidden
   (d) the "Show:" row is plain words: no checkbox, no switch */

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
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useEditorPrefsStore } from '@/stores/editor-prefs-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { SceneCoverage, CoverageLine } from '@/lib/coverage/model';
import type { RoomOpening } from '@/lib/coverage/types';
import { shotStartState, withLayer, blockingLayerOf, hiddenLayerWords, layerShown } from '@/lib/coverage';
import { setBlockingLayer, blockingHiddenLayers } from '@/components/coverage/blocking-layer-actions';
import { showInBlocking, readFloorPlan } from '@/lib/assistant-director/ad-coverage-tools';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import { HALL, SETUP_1A, SETUP_1B } from './coverage-fixture';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
];
const IDS = LINES.map((l) => l.id);
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
const DOOR: RoomOpening = { id: 'door-front', kind: 'door', side: 'South', at: 10, w: 1, name: 'front door' };
const WINDOW: RoomOpening = { id: 'win-east', kind: 'window', side: 'East', at: 13.5, w: 1.5, name: 'tall window' };

function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: {
            ...HALL, openings: [DOOR, WINDOW], pieces: [{ id: 'piece-podium', name: 'podium', x: 20, y: 12 }],
            lights: [{ id: 'light-stage', name: 'stage lights', x: 20, y: 1, aimDeg: 90, above: true }],
        },
        setups: [SETUP_1A, SETUP_1B].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-1' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-2' },
        ] as CoverageLine[],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    } as SceneCoverage;
}

function fixture(): Project {
    const p = createProject('Hall');
    p.id = 'proj-hall';
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    p.scenes = [s1];
    p.shotRows = [
        createShotRow('scene-1', 0, 'The hall', { id: 'shot-1', shotFraming: 'WS', focalLength: '24mm' }),
        createShotRow('scene-1', 1, 'The conductor', { id: 'shot-2', shotFraming: 'MS', focalLength: '50mm' }),
    ];
    p.coverage = { 'scene-1': coverage() };
    return p;
}

const noop = () => {};
/** SSR reads a store's INITIAL state (zustand getServerSnapshot) — put the test's view state there for the render
 *  (same trick as coverage-step2b-bar-menu). */
function ssr(fn: () => string): string {
    const s = useEditorPrefsStore as unknown as { getInitialState: () => { blockingHidden: string[] } };
    const was = s.getInitialState().blockingHidden;
    s.getInitialState().blockingHidden = useEditorPrefsStore.getState().blockingHidden;
    try { return fn(); } finally { s.getInitialState().blockingHidden = was; }
}
function blocking(cov: SceneCoverage = coverage()): string {
    const start = shotStartState(cov, 'l2', IDS);   // 1B is the picked shot
    return ssr(() => renderToStaticMarkup(<BlockingDiagram coverage={cov} start={start} shot={null} modelGets={null} chainChoices={[]}
        fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop} onClearMove={noop} onChain={noop}
        onSetActorMove={noop} onPlaceLight={noop} {...({} as Record<string, never>)} />));
}
function floorPlan(cov: SceneCoverage = coverage()): string {
    return ssr(() => renderToStaticMarkup(<FloorPlanPanel coverage={cov} selectedSetupId={null} onSelectSetup={noop}
        onMoveCamera={noop} onAimCamera={noop} onMoveActor={noop} onTurnActor={noop} />));
}
/** The Show: row's markup. */
const showRow = (h: string) => h.match(/<div[^>]*data-blocking-show=""[^>]*>.*?<\/div>/)?.[0] ?? '';

beforeEach(() => {
    useEditorPrefsStore.setState({ blockingHidden: [] });
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

describe('(a) one room drawing: the Floor plan tab and Blocking draw the same doors and windows, named', () => {
    for (const [name, render] of [['Floor plan', floorPlan], ['Blocking', blocking]] as const) {
        it(`${name} draws every opening by id, with the door's and the window's names`, () => {
            const h = render();
            expect(h).toContain('data-room-drawing=""');
            expect(h).toContain(`data-opening="${DOOR.id}"`);
            expect(h).toContain(`data-opening="${WINDOW.id}"`);
            expect(h).toMatch(/data-opening-label="door-front"[^>]*>front door<\/text>/);
            // Blueprint: a window's name is its hover title (ten window words were clutter); the N arrow orients, no side words
            expect(h).toMatch(/data-opening="win-east"[\s\S]*?<title>tall window<\/title>/);
            expect(h).toContain('data-plan-blueprint=""');
            expect(h).toContain('data-piece="piece-podium"');
        });
    }
    it('the room is drawn only once per view (no second wall drawing)', () => {
        for (const h of [floorPlan(), blocking()]) expect(h.match(/data-room-drawing=""/g)).toHaveLength(1);
    });
    it('Blocking\'s room is read-only: the doors cannot be grabbed there', () => {
        const h = blocking();
        expect(h).toMatch(/data-opening="door-front"[^>]*style="pointer-events:none"/);
        expect(h).not.toContain('data-opening-end');
    });
});

describe('(b) the Show: words only hide a layer', () => {
    it('Lights off → no light drawn; the picked camera still drawn', () => {
        expect(blocking()).toContain('data-light="light-stage"');
        setBlockingLayer('lights', false);
        const h = blocking();
        expect(h.match(/data-light="/g) ?? []).toHaveLength(0);
        expect(h).toMatch(/data-blocking-camera="s1b" data-selected="true"/);
    });
    it('Cameras off hides only the other shots\' cameras — the picked one stays', () => {
        expect(blocking()).toContain('data-blocking-camera="s1a"');
        setBlockingLayer('cameras', false);
        const h = blocking();
        expect(h).not.toContain('data-blocking-camera="s1a"');
        expect(h).toMatch(/data-blocking-camera="s1b" data-selected="true"/);
    });
    it('People / Pieces / Labels off hide those; the doors and walls stay', () => {
        expect(blocking()).toContain('data-blocking-actor=');
        setBlockingLayer('people', false); setBlockingLayer('pieces', false); setBlockingLayer('labels', false);
        const h = blocking();
        expect(h).not.toContain("data-blocking-actor=");
        expect(h).not.toContain('data-piece="piece-podium"');
        expect(h).not.toContain('data-opening-label=');
        expect(h).not.toContain('data-side-label=');
        expect(h).toContain(`data-opening="${DOOR.id}"`);
        expect(h).toContain('data-wall-id=');
    });
    it('hiding changes nothing in the project (shots, room, lights)', () => {
        const was = JSON.stringify(useProjectStore.getState().project);
        for (const l of ['lights', 'people', 'cameras', 'pieces', 'background', 'labels'] as const) setBlockingLayer(l, false);
        expect(JSON.stringify(useProjectStore.getState().project)).toBe(was);
    });
    it('the Floor plan tab ignores Blocking\'s Show: words (it always shows the set)', () => {
        setBlockingLayer('pieces', false); setBlockingLayer('labels', false);
        const h = floorPlan();
        expect(h).toContain('data-piece="piece-podium"');
        expect(h).toContain('data-opening-label="door-front"');
    });
});

describe('(c) one function: the words and the AD\'s showInBlocking', () => {
    it('setBlockingLayer(lights, off) then showInBlocking(lights, on) → on again', async () => {
        setBlockingLayer('lights', false);
        expect(blockingHiddenLayers()).toEqual(['lights']);
        const res = await showInBlocking.run({ layer: 'Lights', show: true });
        expect(res.ok).toBe(true);
        expect(blockingHiddenLayers()).toEqual([]);
        expect(useEditorPrefsStore.getState().blockingHidden).toEqual([]);
    });
    it('"hide the lights in Blocking" → hidden, and readFloorPlan says so', async () => {
        const res = await showInBlocking.run({ layer: 'the lights', show: false });
        expect(res.ok).toBe(true);
        expect(res.message).toContain('Hidden in Blocking: Lights');
        const read = await readFloorPlan.run({ scene: '1' });
        expect(read.ok).toBe(true);
        expect((read.data as { blocking: { hiddenLayers: string[]; words: string } }).blocking).toEqual({ hiddenLayers: ['lights'], words: 'Hidden in Blocking: Lights' });
    });
    it('a word Blocking does not know is a loud refusal, and nothing changes', async () => {
        const res = await showInBlocking.run({ layer: 'the moon', show: false });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/Lights, People, Cameras, Pieces, Background, Labels/);
        expect(blockingHiddenLayers()).toEqual([]);
        expect(() => setBlockingLayer('moon' as never, false)).toThrow(/not something Blocking can show or hide/);
    });
    it('the pure helpers: same input = same answer', () => {
        expect(withLayer(['labels'], 'lights', false)).toEqual(['lights', 'labels']);
        expect(withLayer(['lights', 'labels'], 'lights', true)).toEqual(['labels']);
        expect(withLayer(['junk'], 'pieces', false)).toEqual(['pieces']);
        expect(blockingLayerOf('Characters')).toBe('people');
        expect(blockingLayerOf('names')).toBe('labels');
        expect(blockingLayerOf('moon')).toBeNull();
        expect(layerShown(undefined, 'lights')).toBe(true);
        expect(hiddenLayerWords([])).toBe('Blocking shows everything');
    });
});

describe('(d) the Show: row is plain words', () => {
    it('six word buttons, no checkbox, no switch; off = dimmed + struck through', () => {
        setBlockingLayer('lights', false);
        const row = showRow(blocking());
        expect(row).toContain('Show:');
        expect(row.match(/<button/g)).toHaveLength(6);
        for (const w of ['Lights', 'People', 'Cameras', 'Pieces', 'Background', 'Labels']) expect(row).toContain(`>${w}</button>`);
        expect(row).not.toMatch(/type="checkbox"/);
        expect(row).not.toMatch(/role="switch"/);
        expect(row).toMatch(/class="[^"]*line-through[^"]*"[^>]*data-blocking-layer="lights" data-on="false"/);
        expect(row).toMatch(/data-blocking-layer="people" data-on="true"/);
        expect(row).not.toMatch(/class="[^"]*line-through[^"]*"[^>]*data-blocking-layer="people"/);
    });
});
