/* Coverage STEP 4 — who is in frame + placing people + people moving start → end (card step4-who-in-frame.md).
   1. SubjectPicker end to end: a shot picks its people from the scene's Bible characters / groups, shows them on the
      row, saves them on the shot's own setup (by id), and they go into what the model gets.
   2. The blocking diagram draws EVERY placed character; the ones in frame bright, the others dim.
   3. Placing a character: drag from the list of Bible characters onto the room; AD "put the conductor on the podium"
      = the SAME function; one Ctrl+Z.
   4. The AD never says coordinates or metres — only places.
   5. People MOVE: an END spot per shot id + actor id (drag a ghost copy / AD "the conductor walks to the piano during
      1C"); start → arrow → end; words "walks from the podium to the piano". */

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
import { placeWords, walkWords, shotFrameWords, type SceneCoverage } from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';
import { __resetCoverageUndo, undoCoverage, redoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { readSceneCoverage, placeCharacter, setSetupSubjects, subjectChoicesOf } from '@/components/coverage/coverage-actions';
import { modelGetsOf, setShotActorMove, shotStartOf } from '@/components/coverage/dance-actions';
import {
    placeCharacterOnFloorPlan, moveCharacterDuringShot, setShotSubjects, moveCoverageCharacter,
} from '@/lib/assistant-director/ad-coverage-tools';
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

/** The podium is where the conductor stands; the piano is off to the right. */
const PODIUM = { id: 'piece-podium', name: 'podium', x: 20, y: 13.5 };
const PIANO = { id: 'piece-piano', name: 'piano', x: 30, y: 13 };

function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL, pieces: [PODIUM, PIANO] },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('d1'), status: 'approved', shotId: 'shot-1' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-2' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('a2'), end: at('a2'), status: 'approved', shotId: 'shot-3' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    };
}

function fixture(): Project {
    const p = createProject('Hall');
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor', 'grp-orch', 'maya'];
    p.scenes = [s1];
    p.shotRows = [
        createShotRow('scene-1', 0, 'The hall', { id: 'shot-1', shotFraming: 'WS', focalLength: '24mm' }),
        createShotRow('scene-1', 1, 'The conductor', { id: 'shot-2', shotFraming: 'MS', focalLength: '50mm' }),
        createShotRow('scene-1', 2, 'The horns', { id: 'shot-3', shotFraming: 'CU', focalLength: '85mm' }),
    ];
    p.bibleEntities = [
        { id: 'conductor', name: 'Conductor', type: 'character' } as never,
        { id: 'grp-orch', name: 'Orchestra', type: 'character', castKind: 'background-group' } as never,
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
/** "(4,3)", "4, 3 m", "x 4" — any spot said as numbers. */
const COORDS = /\(?-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\)?|\d+(\.\d+)?\s*m\b|metre/;
const noop = () => {};

function diagram(lineId: string) {
    return renderToStaticMarkup(<BlockingDiagram coverage={cov()} start={shotStartOf('scene-1', lineId)} shot={null} modelGets={null}
        chainChoices={[]} fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop}
        onClearMove={noop} onChain={noop} onSetActorMove={noop} unplaced={['Maya']} />);
}

describe('1 · who a shot is on: from the Bible, on the row, saved by id, into the model words', () => {
    it('the picker lists the scene\'s Bible characters and groups (scene cast first), never places', () => {
        const c = subjectChoicesOf(useProjectStore.getState().project!, 'scene-1');
        expect(c.map((x) => x.id)).toEqual(['conductor', 'maya', 'grp-orch', 'oskar']);   // in the scene first, then by name
        expect(c.find((x) => x.id === 'grp-orch')).toMatchObject({ background: true, inScene: true });
        expect(c.find((x) => x.id === 'oskar')).toMatchObject({ inScene: false });
        expect(c.some((x) => x.id === 'loc-hall')).toBe(false);
    });
    it('button: 1B is on the conductor and the orchestra — saved on 1B\'s own setup, in "Model gets"', () => {
        setSetupSubjects('scene-1', 's1b', ['conductor', 'grp-orch']);
        expect(cov().setups.find((s) => s.id === 's1b')!.subjectIds).toEqual(['conductor', 'grp-orch']);
        expect(cov().setups.find((s) => s.id === 's1a')!.subjectIds).toEqual(['conductor']); // other shots untouched
        // the shot list reads the project store's INITIAL state under renderToStaticMarkup — lend it the live project
        const init = useProjectStore.getInitialState();
        const was = init.project;
        Object.assign(init, { project: useProjectStore.getState().project });
        let h: string;
        try {
            h = renderToStaticMarkup(<CoverageWorkspace initialSceneId="scene-1" project={useProjectStore.getState().project}
                lines={LINES} isHydrated hoveredShotId={null} shotSpans={new Map()} />);
        } finally { Object.assign(init, { project: was }); }
        // owner 2026-12-03: the row names people once, in its one people line; who a shot is on lives in the camera card
        expect(h).toContain('data-shot-row="shot-2"');
        expect(h).not.toContain('data-shot-on=');
        expect(modelGetsOf('scene-1', 'l2')).toMatch(/on the conductor and the orchestra/i);
        expect(undoCoverage().ok).toBe(true);
        expect(cov().setups.find((s) => s.id === 's1b')!.subjectIds).toEqual(['conductor']);
    });
    it('AD door: setShotSubjects = the same function (same saved value), one undo step', async () => {
        const r = await setShotSubjects.run({ scene: '1', camera: '1B', subjects: 'Conductor, Orchestra' });
        expect(r.ok, r.message).toBe(true);
        expect(cov().setups.find((s) => s.id === 's1b')!.subjectIds).toEqual(['conductor', 'grp-orch']);
        expect(undoCoverage().ok).toBe(true);
        expect(cov().setups.find((s) => s.id === 's1b')!.subjectIds).toEqual(['conductor']);
    });
});

describe('2 · the blocking diagram draws everyone; in frame bright, others dim', () => {
    it('every placed character is drawn; the shot\'s people bright, the rest dim; unplaced ones named', () => {
        placeCharacter('scene-1', 'maya', { x: 5, y: 30 });
        const h = diagram('l2');   // 1B is on the conductor
        for (const id of ['conductor', 'horns', 'maya']) expect(h, id).toContain(`data-blocking-actor="${id}"`);
        expect(h).toMatch(/data-blocking-actor="conductor" data-in-frame="true" opacity="1"/);
        expect(h).toMatch(/data-blocking-actor="horns" opacity="0.45"/);
        expect(h).toMatch(/data-blocking-actor="maya" opacity="0.45"/);
        expect(h).toContain('Not on the plan yet: Maya');
    });
});

describe('3 · placing a character: drag from the list onto the room, or the AD — one function', () => {
    it('Blocking: the scene\'s Bible characters are a list of chips you drag onto the diagram (§1d)', () => {
        const h = renderToStaticMarkup(<BlockingDiagram coverage={cov()} start={shotStartOf('scene-1', 'l2')} shot={null} modelGets={null}
            chainChoices={[]} fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop}
            onClearMove={noop} onChain={noop} onSetActorMove={noop} unplaced={['Maya', 'Oskar']}
            placeable={[{ id: 'maya', name: 'Maya', inScene: true }, { id: 'oskar', name: 'Oskar', inScene: false }]} onPlaceCharacter={noop} initialCastOpen />);
        expect(h).toMatch(/<[^>]*data-place-character="maya"[^>]*draggable="true"|<[^>]*draggable="true"[^>]*data-place-character="maya"/);
        expect(h).toContain('Not in this scene');   // t_acff128a: Oskar under the open Cast list's heading (coverage-castlist)
        expect(h).toContain('data-blocking-drop=""');   // the diagram takes the drop
        expect(h).toMatch(/Drag a name onto the diagram/);
        expect(h).toContain('(drag a name from Cast onto the diagram)');
        expect(h).not.toContain('Floor plan tab');
    });
    it('the drop calls placeCharacter at the dropped spot (one Ctrl+Z; Redo puts them back)', () => {
        placeCharacter('scene-1', 'maya', { x: 8, y: 20 });
        expect(cov().actorPositions.maya).toMatchObject({ x: 8, y: 20, name: 'Maya' });
        expect(undoCoverage().ok).toBe(true);
        expect(cov().actorPositions.maya).toBeUndefined();
        expect(redoCoverage().ok).toBe(true);
        expect(cov().actorPositions.maya).toMatchObject({ x: 8, y: 20 });
    });
    it('AD: "put the conductor on the podium" places them there with the SAME function; words only; undo', async () => {
        placeCharacter('scene-1', 'conductor', { x: 5, y: 5 });           // move him off first (button door)
        __resetCoverageUndo();
        const r = await placeCharacterOnFloorPlan.run({ scene: '1', character: 'the conductor', at: 'on the podium' });
        expect(r.ok, r.message).toBe(true);
        expect(cov().actorPositions.conductor).toMatchObject({ x: PODIUM.x, y: PODIUM.y });
        expect(r.message).toMatch(/Conductor is on the floor plan, on the podium/);
        expect(r.message).not.toMatch(COORDS);
        expect(undoCoverage().ok).toBe(true);
        expect(cov().actorPositions.conductor).toMatchObject({ x: 5, y: 5 });
    });
});

describe('4 · the AD says places, never coordinates or metres', () => {
    it('pure placeWords: on / by a piece, by a person, else a part of the room — never numbers or a compass', () => {
        const c = coverage();
        expect(placeWords(c, { x: 20, y: 13.5 })).toBe('the podium');
        expect(placeWords(c, { x: 31.5, y: 13 })).toBe('by the piano');
        expect(placeWords(c, { x: 13.5, y: 5 })).toBe('by the horn section');
        expect(placeWords(c, { x: 3, y: 31 })).toBe('the front left of the room');
        expect(placeWords(c, { x: 20, y: 17 })).toBe('the middle of the room');
        for (const p of [{ x: 3, y: 31 }, { x: 38, y: 2 }, { x: 20, y: 17 }])
            expect(placeWords(c, p)).not.toMatch(/\d|north|south|east|west/i);
    });
    it('every character door answers in places: place by numbers, move, walk by numbers', async () => {
        const a = await placeCharacterOnFloorPlan.run({ scene: '1', character: 'Maya', x: 3, y: 31 });
        expect(a.ok, a.message).toBe(true);
        expect(a.message).not.toMatch(COORDS);
        const b = await moveCoverageCharacter.run({ scene: '1', character: 'conductor', x: 30, y: 13 });
        expect(b.ok, b.message).toBe(true);
        expect(b.message).not.toMatch(COORDS);
        const c = await moveCharacterDuringShot.run({ scene: '1', shot: '1C', character: 'Maya', to: '10,30' });
        expect(c.ok, c.message).toBe(true);
        expect(c.message).not.toMatch(COORDS);
    });
});

describe('5 · people move during a shot: start → end, by shot id + actor id', () => {
    it('pure walkWords: "walks from the podium to the piano" (places, never metres)', () => {
        const c = coverage();
        expect(walkWords(c, { x: 20, y: 13.5 }, { x: 30, y: 13 })).toBe('walks from the podium to the piano');
        expect(walkWords(c, { x: 20, y: 13.5 }, { x: 31.5, y: 13 })).toBe('walks from the podium to the piano');
        expect(walkWords(c, { x: 20, y: 13.5 }, { x: 3, y: 31 })).toBe('walks from the podium to the front left of the room');
    });
    it('AD: "the conductor walks to the piano during 1C" saves the END on 1C + the conductor; words; undo', async () => {
        const r = await moveCharacterDuringShot.run({ scene: '1', shot: '1C', character: 'conductor', to: 'the piano' });
        expect(r.ok, r.message).toBe(true);
        expect(cov().actorMoves).toEqual({ l3: { conductor: { x: 30, y: 13, facingDeg: expect.any(Number) } } });
        expect(r.message).toBe('Conductor walks from the podium to the piano during 1C.');
        expect(undoCoverage().ok).toBe(true);
        expect(cov().actorMoves?.l3?.conductor).toBeUndefined();
    });
    it('the button (drag the ghost) and the AD save the same thing — one function', async () => {
        await moveCharacterDuringShot.run({ scene: '1', shot: '1C', character: 'conductor', to: 'the piano' });
        const byAd = cov().actorMoves;
        undoCoverage();
        setShotActorMove('scene-1', 'l3', 'conductor', byAd!.l3.conductor);
        expect(cov().actorMoves).toEqual(byAd);
        expect(cov().actorMoves?.l2).toBeUndefined();   // other shots untouched
    });
    it('AD: a character not on the plan is refused loudly (nothing saved)', async () => {
        const r = await moveCharacterDuringShot.run({ scene: '1', shot: '1C', character: 'Oskar', to: 'the piano' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/not on this scene's floor plan/);
        expect(cov().actorMoves ?? {}).toEqual({});
    });
    it('diagram: start → arrow → a ghost END you can drag; the walk in words; model gets the walk', () => {
        setShotActorMove('scene-1', 'l2', 'conductor', { x: 30, y: 13, facingDeg: 0 });
        const h = diagram('l2');
        expect(h).toContain('data-actor-move="conductor"');
        expect(h).toMatch(/<g[^>]*data-actor-ghost="conductor"/);
        expect(h).toContain('Conductor walks from the podium to the piano');
        expect(h).not.toMatch(/walks[^<]*\d+(\.\d+)?\s*m\b/);
        expect(modelGetsOf('scene-1', 'l2')).toMatch(/the conductor walks from the podium to the piano/i);
    });
    it('pure: the model words carry the walk only when it is in the shot (no walk = no words)', () => {
        const c = coverage();
        expect(shotFrameWords(c, 'l2', IDS, { framing: 'MS', lensMm: 50 })).not.toMatch(/walks/);
        c.actorMoves = { l2: { conductor: { x: 30, y: 13, facingDeg: 0 } } };
        expect(shotFrameWords(c, 'l2', IDS, { framing: 'MS', lensMm: 50 })).toMatch(/the conductor walks from the podium to the piano\./i);
        expect(shotFrameWords(c, 'l3', IDS, { framing: 'CU', lensMm: 85 })).not.toMatch(/walks/);   // another shot
    });
});
