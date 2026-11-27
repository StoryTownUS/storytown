/* Coverage C16b — the Blocking split fixes from Axon's review.
   4. "from where it is now" = the camera's CURRENT spot (moveCameraBetween); `from` may be left out
   5. a Bible character can be put on the floor plan (button door + AD door, ONE function); never invented
   6. "Model gets:" carries who/what is in frame, the direction ("toward the conductor on the podium"),
      lens words and the light side — frame words only
   7. the AD never says coordinates back
   1–3 (layout): the split stacks when the panel is short (diagram ≥ 360, shot text ≥ 180), the diagram
      fills its box (no 150 px thumbnail), the scene title is cut with an ellipsis */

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
import {
    placeOnPlan, isHereWords, lensWords, moveWords, shotFrameWords, placeableCharacters,
    blockingSplitLayout, coveragePanelLayout, BLOCKING_DIAGRAM_MIN_W, BLOCKING_TEXT_MIN_W, BLOCKING_SCRIPT_MIN_SCALE,
    SCRIPT_MIN_W, type SceneCoverage,
} from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { readSceneCoverage, placeCharacter } from '@/components/coverage/coverage-actions';
import { placeLight, modelGetsOf, setShotCameraMove } from '@/components/coverage/dance-actions';
import {
    moveCameraDuringShot, placeCharacterOnFloorPlan, moveCoverageCamera, aimCoverageCamera, moveCoverageCharacter,
} from '@/lib/assistant-director/ad-coverage-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const IDS = LINES.map((l) => l.id);
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });

function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL, pieces: [{ id: 'piece-podium', name: 'podium', x: 20, y: 12 }] },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('d1'), status: 'approved', shotId: 'shot-1' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-2' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('a2'), end: at('a2'), status: 'approved', shotId: 'shot-3' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
        groupAreas: { 'grp-front': { points: [{ x: 10, y: 20 }, { x: 30, y: 20 }, { x: 30, y: 22 }, { x: 10, y: 22 }] } as never },
    };
}

function fixture(): Project {
    const p = createProject('Hall');
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['maya'];
    p.scenes = [s1];
    // STEP 1: the shot list names the shots 1A/1B/1C and holds their sizes + lens
    p.shotRows = [
        createShotRow('scene-1', 0, 'The hall', { id: 'shot-1', shotFraming: 'WS', focalLength: '24mm' }),
        createShotRow('scene-1', 1, 'The conductor', { id: 'shot-2', shotFraming: 'MS', shotComposition: 'single', movement: 'static', focalLength: '50mm' }),
        createShotRow('scene-1', 2, 'The horns', { id: 'shot-3', shotFraming: 'CU', focalLength: '85mm' }),
    ];
    p.bibleEntities = [
        { id: 'grp-front', name: 'Front row', type: 'character', castKind: 'background-group' } as never,
        { id: 'maya', name: 'Maya', type: 'character' } as never,
        { id: 'oskar', name: 'Oskar', type: 'character' } as never,
        { id: 'loc-hall', name: 'Hall', type: 'location' } as never,
    ];
    p.coverage = { 'scene-1': coverage() };
    return p;
}

beforeEach(() => {
    saved.clear();
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

const cov = () => readSceneCoverage('scene-1')!;
const COMPASS = /\b(north|south|east|west)\b/i;
/** "(4,3)", "4, 3 m", "x 4" — any spot said as numbers. */
const COORDS = /\(?-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\)?|\d+(\.\d+)?\s*m\b/;
const visible = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

describe('4 · "from where it is now" = the camera\'s current spot', () => {
    it('pure: here-words are recognised; with no current spot they fail loudly', () => {
        for (const w of ['where it is', 'where it is now', 'from where it is now', 'starts where it is', 'its current spot', 'here', 'where the camera is'])
            expect(isHereWords(w), w).toBe(true);
        for (const w of ['the podium', 'the front', 'Maya', '4,3']) expect(isHereWords(w), w).toBe(false);
        const here = { point: { x: 17, y: 7.5 }, name: 'where it is now' };
        expect(placeOnPlan(coverage(), 'from where it is now', {}, here)).toEqual(here);
        expect(() => placeOnPlan(coverage(), 'where it is now')).toThrow(/no spot on the floor plan/);
    });
    it('AD: "push 1B in from where it is toward the conductor" starts at 1B\'s own spot', async () => {
        const r = await moveCameraDuringShot.run({ scene: '1', shot: '1B', from: 'from where it is now', to: 'the conductor' });
        expect(r.ok, r.message).toBe(true);
        const m = cov().cameraMoves!.l2;
        expect(m.start).toEqual({ x: 17, y: 7.5, aim: { x: 20, y: 13.5 } });
        expect(r.message).toMatch(/from where it is now to conductor/);
    });
    it('AD: `from` left out = where it is now (no stall)', async () => {
        expect(moveCameraDuringShot.params.find((p) => p.id === 'from')!.required).toBe(false);
        const r = await moveCameraDuringShot.run({ scene: '1', shot: '1C', to: 'the podium' });
        expect(r.ok, r.message).toBe(true);
        expect(cov().cameraMoves!.l3.start).toMatchObject({ x: 16.5, y: 11 });
    });
});

describe('5 · put a Bible character on the floor plan (one function, two doors)', () => {
    it('pure: placeable = Bible characters not on the plan, scene cast first; never groups or places', () => {
        const p = fixture();
        expect(placeableCharacters(p.bibleEntities, ['maya'], Object.keys(p.coverage!['scene-1'].actorPositions)))
            .toEqual([{ id: 'maya', name: 'Maya', inScene: true }, { id: 'oskar', name: 'Oskar', inScene: false }]);
    });
    it('placeCharacter: Maya on the podium; ONE Ctrl+Z step; unknown names and groups are refused', () => {
        const a = placeCharacter('scene-1', 'maya', { x: 20, y: 12 });
        expect(a).toMatchObject({ id: 'maya', name: 'Maya', x: 20, y: 12 });
        expect(cov().actorPositions.maya).toMatchObject({ x: 20, y: 12 });
        expect(undoCoverage().ok).toBe(true);
        expect(cov().actorPositions.maya).toBeUndefined();
        expect(() => placeCharacter('scene-1', 'nobody', { x: 1, y: 1 })).toThrow(/not a character in the Story Bible/);
        expect(() => placeCharacter('scene-1', 'grp-front', { x: 1, y: 1 })).toThrow(/background group/);
        expect(() => placeCharacter('scene-1', 'loc-hall', { x: 1, y: 1 })).toThrow(/not a character/);
        expect(() => placeCharacter('scene-1', 'maya', { x: 99, y: 1 })).toThrow(/outside the room/);
        expect(cov().actorPositions.maya).toBeUndefined();
    });
    it('AD: "put Maya on the podium" → the SAME function; a made-up person is refused, nothing invented', async () => {
        expect(CONFIRMS.placeCharacterOnFloorPlan).toBeTruthy();
        const r = await placeCharacterOnFloorPlan.run({ scene: '1', character: 'the Maya', at: 'on the podium' });
        expect(r.ok, r.message).toBe(true);
        expect(cov().actorPositions.maya).toMatchObject({ x: 20, y: 12 });
        expect(r.message).not.toMatch(COORDS);
        expect(r.message).toMatch(/podium/);
        const bad = await placeCharacterOnFloorPlan.run({ scene: '1', character: 'Conductor Smith', at: 'the podium' });
        expect(bad.ok).toBe(false);
        expect(bad.message).toMatch(/Maya|Oskar/);
        expect(Object.keys(cov().actorPositions).sort()).toEqual(['conductor', 'horns', 'maya']);
        expect(useProjectStore.getState().project!.bibleEntities.length).toBe(4);
    });
    it('Blocking: the placeable characters are a list you drag onto the diagram (§1d moved them off the floor plan)', () => {
        const noop = () => {};
        const h = renderToStaticMarkup(<BlockingDiagram coverage={cov()} start={null} shot={null} modelGets={null} chainChoices={[]}
            fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop} onClearMove={noop}
            onChain={noop} onSetActorMove={noop}
            placeable={[{ id: 'maya', name: 'Maya', inScene: true }, { id: 'oskar', name: 'Oskar', inScene: false }]} onPlaceCharacter={noop} initialCastOpen />);
        expect(h).toContain('data-place-character="maya"');
        expect(h).toContain('>Maya</button>');
        expect(h).toContain('Not in this scene');   // t_acff128a: the open "Cast ▾ 2" list; Oskar under its heading (coverage-castlist)
    });
});

describe('6 · "Model gets:" is rich — in frame, direction, lens, light', () => {
    it('lens words the 35 mm film way (t_d80c22d5): wide / normal / portrait', () => {
        expect(lensWords(24)).toBe('24mm wide lens');
        expect(lensWords(50)).toBe('50mm normal lens');
        expect(lensWords(85)).toBe('85mm portrait lens');
    });
    it('moveWords names where the move goes', () => {
        const s = { x: 20, y: 25, aim: { x: 20, y: 13.5 } };
        expect(moveWords({ start: s, end: { x: 20, y: 16, aim: s.aim }, path: 'straight' }, undefined, 'the conductor on the podium'))
            .toBe('pushes in toward the conductor on the podium');
        expect(moveWords({ start: s, end: { x: 20, y: 30, aim: s.aim }, path: 'straight' }, undefined, 'the conductor')).toBe('pulls back from the conductor');
    });
    it('the shot\'s words: size, move toward who, lens, who is where in frame, light side — no compass, no metres', () => {
        placeLight('scene-1', { id: 'light-stage', name: 'stage lights', x: 20, y: 1, aimDeg: 90, above: true, warmth: 'warm' });
        setShotCameraMove('scene-1', 'l2', { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 16, aim: { x: 20, y: 13.5 } }, path: 'straight' });
        const w = modelGetsOf('scene-1', 'l2');
        expect(w).toMatch(/^Extreme wide/); // t_bf38c5aa: a 50mm 11.5 m back from the conductor
        expect(w).toContain('the camera pushes in toward the conductor by the podium');
        expect(w).toContain('50mm normal lens');
        expect(w).toContain('In frame: ');
        expect(w).toContain('the conductor in the centre of the frame');
        expect(w).toContain('the horn section in the left third of the frame');
        expect(w).toContain('Warm stage lights hang overhead in frame'); // cov-lights: named, and the lens sees them
        expect(w).not.toMatch(COMPASS);
        expect(w).not.toMatch(/\d\s*m\b|metre/);
        expect(w).not.toMatch(/\bbeat/i);
    });
    it('pure: a shot with no subject and no move still says who is in frame (never "Wide shot, the camera pushes in.")', () => {
        const c = coverage();
        c.setups = c.setups.map((s) => ({ ...s, subjectIds: [] }));
        c.cameraMoves = { l1: { start: { x: 20, y: 31, aim: { x: 20, y: 12 } }, end: { x: 20, y: 24, aim: { x: 20, y: 12 } }, path: 'straight' } };
        const w = shotFrameWords(c, 'l1', IDS, { framing: 'WS', lensMm: 24 });
        expect(w).toContain('the camera pushes in toward the podium');
        expect(w).toContain('24mm wide lens');
        expect(w).toContain('the conductor');
    });
    it('the AD says it end to end: Maya on the podium, then 1B pushes in from where it is toward her', async () => {
        expect((await placeCharacterOnFloorPlan.run({ scene: '1', character: 'Maya', at: 'the podium' })).ok).toBe(true);
        const r = await moveCameraDuringShot.run({ scene: '1', shot: '1B', from: 'where it is now', to: 'Maya' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toContain('toward the maya on the podium');
        expect(r.message).not.toMatch(COMPASS);
    });
});

describe('7 · the AD never says a spot as numbers', () => {
    it('move / aim a camera, move a character: plain place words', async () => {
        const a = await moveCoverageCamera.run({ scene: '1', camera: '1B', x: 20, y: 30 });
        expect(a.ok, a.message).toBe(true);
        expect(a.message).not.toMatch(COORDS);
        const b = await aimCoverageCamera.run({ scene: '1', camera: '1B', character: 'conductor' });
        expect(b.ok, b.message).toBe(true);
        expect(b.message).not.toMatch(COORDS);
        const c = await moveCoverageCharacter.run({ scene: '1', character: 'conductor', x: 2, y: 2 });
        expect(c.ok, c.message).toBe(true);
        expect(c.message).not.toMatch(COORDS);
    });
});

describe('1–3 · the split fits a 15-inch laptop with the AD open', () => {
    it('pure: wide panel = side by side (diagram ≥ 360, shot text ≥ 180); short panel = stacked', () => {
        const side = blockingSplitLayout(800);
        expect(side.mode).toBe('side');
        expect(side.diagramW).toBeGreaterThanOrEqual(BLOCKING_DIAGRAM_MIN_W);
        expect(side.textW).toBeGreaterThanOrEqual(BLOCKING_TEXT_MIN_W);
        expect(side.listW + side.diagramW).toBe(800);
        for (const w of [360, 500, 650]) {
            const s = blockingSplitLayout(w);
            expect(s.mode).toBe('stacked');
            expect(s.diagramW).toBe(w);
            expect(s.textW).toBeGreaterThanOrEqual(BLOCKING_TEXT_MIN_W);
        }
    });
    it('pure: 1536 × 864 with the AD open — the script gives way, the panel (diagram) stays ≥ 360, full screen too', () => {
        for (const row of [1536 - 420, 1536 - 520, 1517 - 420, 1000, 900]) {
            for (const want of [760, 1000]) {
                const l = coveragePanelLayout(row, want, true, { minPanelW: BLOCKING_DIAGRAM_MIN_W, minScriptScale: BLOCKING_SCRIPT_MIN_SCALE });
                expect(l.panelW, `${row}/${want}`).toBeGreaterThanOrEqual(BLOCKING_DIAGRAM_MIN_W);
                expect(row - l.panelW, `${row}/${want}`).toBeGreaterThanOrEqual(Math.floor(SCRIPT_MIN_W * BLOCKING_SCRIPT_MIN_SCALE));
                expect(l.scriptScale).toBeGreaterThanOrEqual(BLOCKING_SCRIPT_MIN_SCALE);
            }
        }
    });
    it('page: the diagram fills its box (no 150 px thumbnail) and the layout is marked', () => {
        const h = renderToStaticMarkup(<CoverageWorkspace initialSceneId="scene-1" project={useProjectStore.getState().project}
            lines={LINES} isHydrated hoveredShotId={null} shotSpans={new Map()} initialBlocking />);
        expect(h).toMatch(/data-blocking-layout="(side|stacked)"/);
        expect(h).toMatch(/<svg[^>]*width="100%"[^>]*height="100%"/);
        expect(h).toMatch(/<svg[^>]*class="[^"]*absolute inset-0/);
    });
    it('page: the scene title is cut with an ellipsis, never over "Cover this scene"', () => {
        const h = renderToStaticMarkup(<CoverageWorkspace initialSceneId="scene-1" project={useProjectStore.getState().project}
            lines={LINES} isHydrated hoveredShotId={null} shotSpans={new Map()} />);
        const pick = h.match(/<button[^>]*data-coverage-scene-pick=""[^>]*>/)?.[0] ?? '';
        expect(pick).toMatch(/class="[^"]*overflow-hidden[^"]*\[&amp;&gt;span\]:truncate/);
        expect(pick).toContain('title="1. INT. KLOTHO HALL - NIGHT"');   // the whole title on hover
        expect(h.match(/<button[^>]*data-coverage-cover=""[^>]*>/)?.[0] ?? '').toMatch(/class="[^"]*shrink-0/);
        void visible;
    });
});
