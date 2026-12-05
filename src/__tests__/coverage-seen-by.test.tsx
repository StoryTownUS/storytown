/* t_4dcfdfab — who's in the shot = the character dots inside the camera's cone (no picker in the camera).
   Owner 2026-10-29: "if the character that already exists is in the frame with a dot ... the system knows what
   character is in frame. we dont need a menu inside the camera to see what the camera sees."
   - seenBy: in cone / just outside / behind the camera / lens widens it (18mm sees, 85mm doesn't) / still = end
   - a move → setup.subjectIds follows, in the SAME undo step (one Ctrl+Z puts both back)
   - nobody placed → the shot keeps its old subjects
   - the camera card has no picker and shows "Sees:" */

import 'fake-indexeddb/auto';
import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';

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
        saveProject: async () => {}, loadProject: async () => null,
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
import { seenBy, type Actor, type CameraSetup, type SceneCoverage } from '@/lib/coverage';
import { seenInShot, coneSubjects } from '@/lib/coverage/prompt-bridge';
import { seesLine, SEES_NOBODY } from '@/lib/coverage/camera-card';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { coverageWithSubjects, readSceneCoverage, moveActor, aimCamera, moveCamera } from '@/components/coverage/coverage-actions';
import { setShotCamera } from '@/components/coverage/camera-actions';
import { setShotActorMove } from '@/components/coverage/dance-actions';
import CameraCard from '@/components/coverage/CameraCard';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';
import { shotStartOf } from '@/components/coverage/dance-actions';
import { doubleClickOpens } from '@/lib/coverage/blocking-controls';
import { hasCoverageUndo } from '@/lib/undo/coverage-undo';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';

const actor = (id: string, x: number, y: number): Actor => ({ id, name: id, x, y, facingDeg: 0 });
/** A camera at (10,20) looking straight up the room (towards y = 0). */
const cam = (lens: CameraSetup['lens'] = '50mm'): CameraSetup => ({
    id: 'cam', label: '1A', lens, x: 10, y: 20, aim: { x: 10, y: 0 }, subjectIds: [], lineIds: [], order: 1,
});
const room = (actors: Actor[], setup = cam()) => ({ setups: [setup], actorPositions: Object.fromEntries(actors.map((a) => [a.id, a])) });

describe('seenBy — the dots inside the cone (geometry, pure)', () => {
    it('in the cone = seen; just outside = not; behind the camera = not', () => {
        // 50mm ≈ 39.6° wide → half ≈ 19.8°. 10 m away: tan(19.8°)·10 ≈ 3.6 m either side.
        const inside = actor('in', 13, 10);      // ≈ 16.7° off
        const outside = actor('out', 14, 10);    // ≈ 21.8° off
        const behind = actor('behind', 10, 30);
        expect(seenBy(room([inside, outside, behind]), 'cam')).toEqual(['in']);
    });
    it('a wider lens widens it: 18mm sees, 85mm does not', () => {
        const side = actor('side', 16, 12);      // ≈ 36.9° off
        expect(seenBy(room([side], cam('18mm')), 'cam')).toEqual(['side']);
        expect(seenBy(room([side], cam('85mm')), 'cam')).toEqual([]);
    });
    it('ordered by closeness to the frame centre (ids, never list order)', () => {
        const edge = actor('a-edge', 12.5, 10), centre = actor('z-centre', 10.2, 10), mid = actor('m-mid', 8.5, 10);
        expect(seenBy(room([edge, centre, mid]), 'cam')).toEqual(['z-centre', 'm-mid', 'a-edge']);
    });
    it('an unknown camera sees nobody; a setup object works as well as its id', () => {
        expect(seenBy(room([actor('a', 10, 10)]), 'nope')).toEqual([]);
        expect(seenBy(room([actor('a', 10, 10)]), cam())).toEqual(['a']);
    });
});

/* ─── the scene: the hall fixture (conductor at the podium, horns stage left) ─── */
const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
];
const IDS = LINES.map((l) => l.id);
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });

function sceneCov(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s, subjectIds: [...s.subjectIds] })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('a2'), status: 'approved', shotId: 'shot-1' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-2' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('a2'), end: at('a2'), status: 'approved', shotId: 'shot-3' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    };
}

function fixture(placed = true): Project {
    const p = createProject('Hall');
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor', 'horns', 'grp-orch'];
    p.scenes = [s1];
    p.shotRows = [
        createShotRow('scene-1', 0, 'The hall', { id: 'shot-1', shotFraming: 'WS', focalLength: '24mm' }),
        createShotRow('scene-1', 1, 'The conductor', { id: 'shot-2', shotFraming: 'MS', focalLength: '50mm' }),
        createShotRow('scene-1', 2, 'The horns', { id: 'shot-3', shotFraming: 'CU', focalLength: '85mm' }),
    ];
    p.bibleEntities = [
        { id: 'conductor', name: 'Conductor', type: 'character' } as never,
        { id: 'horns', name: 'Horn Section', type: 'character' } as never,
        { id: 'grp-orch', name: 'Orchestra', type: 'character', castKind: 'background-group' } as never,
    ];
    const c = sceneCov();
    if (!placed) c.actorPositions = {};
    p.coverage = { 'scene-1': c };
    return p;
}

function load(p: Project) {
    useProjectStore.setState({ project: p });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
}

beforeEach(() => load(fixture()));
const cov = () => readSceneCoverage('scene-1')!;
const saved = (setupId: string) => cov().setups.find((s) => s.id === setupId)!.subjectIds;
/** Who a shot is on as SHOWN: live from the camera (shot plan Step 3 — the lens no longer saves it). */
const on = (setupId: string) => coverageWithSubjects(cov()).setups.find((s) => s.id === setupId)!.subjectIds;

describe('seenInShot — at the still\'s moment', () => {
    it('start = where everyone is when the shot starts; end = where a walk takes them', () => {
        expect(seenInShot(cov(), 's1b', IDS)).toEqual(['conductor']);
        // the conductor walks out of 1B's cone during 1B (stage right, behind the 50mm's edge)
        setShotActorMove('scene-1', 'l2', 'conductor', { x: 38, y: 2, facingDeg: 0 });
        expect(seenInShot(cov(), 's1b', IDS, 'start')).toEqual(['conductor']);
        expect(seenInShot(cov(), 's1b', IDS, 'end')).toEqual([]);
    });
    it('can\'t know (null) when nobody is placed or the camera has no spot', () => {
        load(fixture(false));
        expect(seenInShot(cov(), 's1a', IDS)).toBeNull();
        expect(seenInShot(cov(), 'missing', IDS)).toBeNull();
    });
    it('coneSubjects keeps background groups (areas, not dots) and drops dots that are not Bible characters', () => {
        const c = cov();
        c.setups[0].subjectIds = ['conductor', 'grp-orch'];
        c.actorPositions.ghost = { id: 'ghost', name: 'ghost', x: 20, y: 20, facingDeg: 0 };
        const subjects = new Map([['conductor', {}], ['horns', {}], ['grp-orch', { background: true }]]);
        const got = coneSubjects(c, 's1a', IDS, subjects)!;
        expect(got).not.toContain('ghost');
        expect(got[got.length - 1]).toBe('grp-orch');
        expect(got).toContain('conductor');
    });
});

const SETUPS: Record<string, string[]> = { s1a: SETUP_1A.subjectIds, s1b: SETUP_1B.subjectIds, s1c: SETUP_1C.subjectIds };

describe('a move → who the shot is SHOWN on follows live; the saved copy never moves', () => {
    const ALL = ['s1a', 's1b', 's1c'];
    const was = ALL.map((id) => [...SETUPS[id]]);
    afterEach(() => expect(ALL.map(saved)).toEqual(was));
    it('moving a person out of 1C\'s cone empties it; one Ctrl+Z puts the person AND the subjects back', () => {
        expect(on('s1c')).toEqual(['horns']);
        moveActor('scene-1', 'horns', { x: 35, y: 30 });
        expect(on('s1c')).toEqual([]);
        undoCoverage();
        expect(cov().actorPositions.horns).toMatchObject({ x: 13, y: 4.5 });
        expect(on('s1c')).toEqual(['horns']);
    });
    it('turning a camera onto someone puts them in the shot (one step)', () => {
        aimCamera('scene-1', 's1c', { x: 20, y: 13.5 });
        expect(on('s1c')).toEqual(['conductor']);
        undoCoverage();
        expect(on('s1c')).toEqual(['horns']);
    });
    it('moving a camera updates it too', () => {
        // a camera move slides its aim with it (same direction): 8 m to the right, the podium leaves the frame
        moveCamera('scene-1', 's1b', { x: 25, y: 7.5 });
        expect(on('s1b')).toEqual([]);
        moveCamera('scene-1', 's1b', { x: 14, y: 1.5 });   // back along its own line: the conductor again
        expect(on('s1b')).toEqual(['conductor']);
    });
    it('a lens change: 1A (back of the house) on a 24mm sees the conductor AND the horns; on a 200mm only the conductor', () => {
        aimCamera('scene-1', 's1a', { x: 20, y: 6 });          // the same aim — the 24mm sees both
        expect(on('s1a')).toEqual(['conductor', 'horns']);
        setShotCamera('shot-1', { lens: '200mm' });
        expect(on('s1a')).toEqual(['conductor']);
        undoCoverage();                                         // ONE Ctrl+Z: the lens and who it sees
        expect(on('s1a')).toEqual(['conductor', 'horns']);
        expect(useProjectStore.getState().project!.shotRows[0].focalLength).toBe('24mm');
    });
    it('nobody placed in this scene\'s Blocking → old subjects are never wiped', () => {
        load(fixture(false));
        aimCamera('scene-1', 's1c', { x: 30, y: 30 });
        moveCamera('scene-1', 's1a', { x: 5, y: 5 });
        expect(on('s1c')).toEqual(['horns']);
        expect(on('s1a')).toEqual(['conductor']);
    });
});

describe('the camera card: no picker, one read-only "Sees:" line', () => {
    const shot = () => useProjectStore.getState().project!.shotRows[2];
    it('"Sees: Cymbal Players" / "Sees: nobody — …"', () => {
        expect(seesLine(['Cymbal Players'])).toBe('Sees: Cymbal Players');
        expect(seesLine([])).toBe(SEES_NOBODY);
        expect(SEES_NOBODY).toBe('Sees: nobody — turn the camera or move someone in');
    });
    it('renders "Sees:" under Size, and no "Who\'s in it" picker', () => {
        const h = renderToStaticMarkup(<CameraCard shot={shot()} onClose={() => {}} onPick={() => {}} sees={['Horn Section']} />);
        expect(h).toContain('Sees: Horn Section');
        expect(h).not.toContain('Who&#x27;s in it');
        expect(h).not.toContain('data-camera-row="who"');
        expect(h.indexOf('data-camera-row="size"')).toBeLessThan(h.indexOf('data-camera-sees'));
        const nobody = renderToStaticMarkup(<CameraCard shot={shot()} onClose={() => {}} onPick={() => {}} sees={[]} />);
        expect(nobody).toContain('Sees: nobody — turn the camera or move someone in');
    });
    it('no scene (Write) → no line at all', () => {
        const h = renderToStaticMarkup(<CameraCard shot={shot()} onClose={() => {}} onPick={() => {}} />);
        expect(h).not.toContain('Sees:');
    });
});

/* ─── t_8043ebed fix-ups (found live: Klotho First sc.1, shot 1C) ─── */
const noop = () => {};
/** The hall, changed before it loads (never by mutating the store's own object). */
function loadWith(change: (c: SceneCoverage) => void) {
    const p = fixture();
    change(p.coverage!['scene-1']);
    load(p);
}
function diagram(lineId: string, extra: Record<string, unknown> = {}) {
    return renderToStaticMarkup(<BlockingDiagram coverage={cov()} start={shotStartOf('scene-1', lineId)} shot={null} modelGets={null}
        chainChoices={[]} fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop}
        onClearMove={noop} onChain={noop} onSetActorMove={noop} {...extra} />);
}
const seesText = (h: string) => /data-blocking-sees="">([^<]*)/.exec(h)?.[1] ?? null;
const stale1C = (c: SceneCoverage) => { c.setups.find((s) => s.id === 's1c')!.subjectIds = []; };   // saved before the cone rule

describe('t_8043ebed: the line under the diagram says who the cone "Sees" straight away', () => {
    it('opening 1C with stale saved subjects (nobody) still says who is in its cone — no move needed', () => {
        loadWith(stale1C);
        const h = diagram('l3');
        expect(seesText(h)).toBe(seesLine(['horn section']));
        expect(h).not.toContain('nobody picked yet');
        expect(h).not.toContain('right-click the camera');
    });
    it('the page\'s names (the camera card\'s exact words) win when passed', () => {
        expect(seesText(diagram('l3', { cameraSees: ['Horn Section'] }))).toBe('Sees: Horn Section');
        expect(seesText(diagram('l3', { cameraSees: [] }))).toBe(SEES_NOBODY);
    });
    it('a camera aimed at nobody says "Sees: nobody — turn the camera or move someone in"', () => {
        loadWith((c) => { c.setups.find((s) => s.id === 's1c')!.aim = { x: 0, y: 11 }; });   // west, away from the stage
        expect(seesText(diagram('l3'))).toBe(SEES_NOBODY);
    });
    it('opening a shot saves nothing: no undo step, no subjects call, saved subjects untouched', () => {
        loadWith(stale1C);
        const onSetSubjects = vi.fn(), onGroupStep = vi.fn();
        diagram('l3', { onSetSubjects, onGroupStep });
        diagram('l2', { onSetSubjects, onGroupStep });
        expect(onSetSubjects).not.toHaveBeenCalled();
        expect(onGroupStep).not.toHaveBeenCalled();
        expect(hasCoverageUndo()).toBe(false);
        expect(saved('s1c')).toEqual([]);
    });
});

describe('t_8043ebed: a move in shot B never changes shot A (setup ids, never position)', () => {
    it('turning 1C changes only 1C; 1A and 1B keep theirs', () => {
        aimCamera('scene-1', 's1a', { x: 20, y: 6 });   // every shot's saved subjects up to date with its own cone first
        const a = [...on('s1a')], b = [...on('s1b')];
        aimCamera('scene-1', 's1c', { x: 20, y: 13.5 });
        expect(on('s1c')).toEqual(['conductor']);
        expect(on('s1a')).toEqual(a);
        expect(on('s1b')).toEqual(b);
    });
    it('a person moved into 1C\'s cone shows under 1A ONLY when 1A\'s own cone sees that spot too', () => {
        // the hall wide (1A, 24mm from the back) sees the stage: someone there is in BOTH cones — correct
        aimCamera('scene-1', 's1a', { x: 20, y: 6 });
        moveActor('scene-1', 'horns', { x: 13.5, y: 5 });
        expect(on('s1c')).toContain('horns');
        expect(on('s1a')).toContain('horns');
        // turn 1A off the stage: a horns move inside 1C's cone no longer reaches 1A
        aimCamera('scene-1', 's1a', { x: 38, y: 31 });
        const before = [...on('s1a')];
        moveActor('scene-1', 'horns', { x: 13, y: 4.5 });
        expect(on('s1c')).toEqual(['horns']);
        expect(seenBy(cov(), 's1a')).not.toContain('horns');
        expect(on('s1a')).toEqual(before);
    });
    it('two shots on ONE setup share who it is on (same camera = same subjects)', () => {
        loadWith((c) => { c.lines.push({ id: 'l4', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('a2'), end: at('a2'), status: 'approved', shotId: 'shot-3' }); });
        aimCamera('scene-1', 's1c', { x: 20, y: 13.5 });
        const setupOf = (lineId: string) => cov().lines.find((l) => l.id === lineId)!.setupId;
        expect(setupOf('l3')).toBe(setupOf('l4'));
        expect(on(setupOf('l4'))).toEqual(['conductor']);
    });
});

describe('t_8043ebed: double-click opens the card (camera, person, light) — the svg routes it', () => {
    // a press on a body captures the pointer on the svg, so the browser fires click/dblclick on the SVG, not on
    // the camera/person/light; the diagram remembers the last press and the svg's double-click opens its card
    it('camera = its camera card (one shot only; not while blocking several together)', () => {
        expect(doubleClickOpens({ kind: 'camera', id: 's1c' }, false)).toBe('cameraCard');
        expect(doubleClickOpens({ kind: 'camera', id: 'l3' }, true)).toBeNull();
    });
    it('person = their card; light = its card; the faint end copy = stays put; the floor = nothing', () => {
        expect(doubleClickOpens({ kind: 'actor', id: 'horns' }, false)).toBe('actorCard');
        expect(doubleClickOpens({ kind: 'light', id: 'lamp' }, false)).toBe('lightCard');
        expect(doubleClickOpens({ kind: 'ghost', id: 'horns' }, false)).toBe('stayPut');
        expect(doubleClickOpens(null, false)).toBeNull();
    });
    it('the svg owns the double-click (a body\'s own handler never fires under pointer capture)', () => {
        const src = readFileSync(join(process.cwd(), 'src/components/coverage/BlockingDiagram.tsx'), 'utf8');
        expect(src).toMatch(/onDoubleClick=\{svgDoubleClick\}/);
        expect(src).not.toMatch(/onDoubleClick=\{!together && canDrag\(c\) \? openMenu/);
        expect(src).not.toMatch(/onDoubleClick=\{actorLine \? openCard/);
    });
});
