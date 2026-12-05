/* LOCK (owner plan 2026-11-13, AD holes group B — "things changed that nobody asked for"):
   - H-RT-4  a camera write (setShotCamera: the card AND the AD) changes ONLY the asked shot — never a sibling's size / who it is on.
   - H-RT-5  re-block moves MARKS only (no who-is-on / size / shot-list re-save); its reply is the read-back of the marks.
   - H-RT-6  a coverage write makes a shot row only for a margin line IT added or changed (re-block made "1D" unasked).
   - H-RUN-29 removing a camera move KEEPS every camera link (the head of a link holds still, the next shot stays linked).
   - CHANGE CHECK: who a camera is on and a NEW shot-list row are watched — a scope that allows camera spots never hides them.
   - H-RT-14 fillMakeBox fills ONLY the fields given; anything else new in the box is a loud failure; the reply says what was SET. */

import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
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

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { clearCameraMoveOp, cameraMoveOf, holdsStill, setCameraMoveOp, chainCameraMoveOp, type SceneCoverage } from '@/lib/coverage';
import { __resetCoverageUndo } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { readSceneCoverage, moveActor } from '@/components/coverage/coverage-actions';
import { setShotCamera } from '@/components/coverage/camera-actions';
import { unasked } from '@/lib/assistant-director/ad-world';
import { wideScope } from '@/lib/assistant-director/ad-change-check';
import { unaskedInBox } from '@/lib/make-box/make-fill';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
const src = (p: string) => readFileSync(p, 'utf8');

function fixture(): Project {
    const p = createProject('Hall');
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor', 'horns'];
    p.scenes = [s1];
    p.shotRows = [
        createShotRow('scene-1', 0, 'The hall', { id: 'shot-1', shotFraming: 'WS', focalLength: '24mm' }),
        createShotRow('scene-1', 1, 'The conductor', { id: 'shot-2', shotFraming: 'MS', focalLength: '50mm' }),
        createShotRow('scene-1', 2, 'The horns', { id: 'shot-3', shotFraming: 'CU', focalLength: '85mm' }),
    ];
    p.bibleEntities = [
        { id: 'conductor', name: 'Conductor', type: 'character' } as never,
        { id: 'horns', name: 'Horn Section', type: 'character' } as never,
    ];
    const c: SceneCoverage = {
        sceneId: 'scene-1', floorPlan: { ...HALL },
        // 1B's saved "who it is on" is STALE (its cone sees the conductor) — a whole-scene follow would re-save it
        setups: [SETUP_1A, { ...SETUP_1B, subjectIds: ['horns'] }, SETUP_1C].map((s) => ({ ...s, subjectIds: [...s.subjectIds] })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('a2'), status: 'approved', shotId: 'shot-1' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-2' },
            // shot-3 is saved CU while 85mm at 7.4 m reads Wide — a whole-scene follow would re-save it
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('a2'), end: at('a2'), status: 'approved', shotId: 'shot-3' },
            // a 4th margin line with NO shot row yet ("no shot row yet" on the Coverage page)
            { id: 'l4', sceneId: 'scene-1', setupId: 's1c', size: 'MS', start: at('a2'), end: at('a2'), status: 'approved' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    };
    p.coverage = { 'scene-1': c };
    return p;
}
beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo(); __resetUndoOrder(); __resetADSteps();
});
const rows = () => useProjectStore.getState().project!.shotRows;
const row = (id: string) => rows().find((r) => r.id === id)!;
const setup = (id: string) => readSceneCoverage('scene-1')!.setups.find((s) => s.id === id)!;

describe('H-RT-4: a camera write changes ONLY the asked shot', () => {
    it('a lens on 1A never re-saves 1B\'s who-is-on or 1C\'s size', () => {
        setShotCamera('shot-1', { lens: '35mm' });
        expect(row('shot-1').focalLength).toBe('35mm');
        expect(setup('s1b').subjectIds).toEqual(['horns']);   // stale, but not asked — untouched
        expect(row('shot-3').shotFraming).toBe('CU');
        expect(row('shot-2')).toMatchObject({ shotFraming: 'MS', focalLength: '50mm' });
    });
    it('an angle alone touches nothing but the angle', () => {
        const before = JSON.stringify(rows().filter((r) => r.id !== 'shot-1'));
        setShotCamera('shot-1', { angle: 'Low' });
        expect(JSON.stringify(rows().filter((r) => r.id !== 'shot-1'))).toBe(before);
    });
});

describe('H-RT-6: a coverage write makes a shot row only for the line it wrote', () => {
    it('moving a person never gives the shot-less 4th line a shot row', () => {
        const n = rows().length;
        moveActor('scene-1', 'conductor', { x: 21, y: 14 });
        expect(rows().length).toBe(n);
        expect(readSceneCoverage('scene-1')!.lines.find((l) => l.id === 'l4')!.shotId).toBeFalsy();
    });
    it('a write ON that line still makes its shot (the director acted on it)', () => {
        const n = rows().length;
        // owner 2026-12-04: the approve step is gone — a plain write on the line (was approve + back)
        useProjectStore.getState().updateCoverageLine('scene-1', 'l4', { status: 'proposed' });
        expect(rows().length).toBe(n + 1);
        expect(readSceneCoverage('scene-1')!.lines.find((l) => l.id === 'l4')!.shotId).toBeTruthy();
    });
});

describe('H-RT-5: re-block moves marks only, and says them', () => {
    const body = (() => { const s = src('src/components/coverage/coverage-actions.ts'); const i = s.indexOf('export function reblockFromScript'); return s.slice(i, s.indexOf('\nfunction setupOf', i)); })();
    it('the re-block step never re-saves who-is-on / sizes (no followCone in it)', () => {
        expect(body).not.toMatch(/followCone\(|followSize\(/);
    });
    it('the reply is the marks read-back, said before any other topic', () => {
        expect(src('src/lib/assistant-director/ad-coverage-tools.ts')).toMatch(/TELL THE DIRECTOR NOW where each person stands/);
        expect(src('src/lib/assistant-director/ad-read-backs-plan.ts')).toMatch(/const marks = spots\.map\(\(s\) => personAtShot\(S, at\(s\)!\.id, at\(s\)!\)\.words\)/);
    });
});

describe('CHANGE CHECK: who-is-on and new shot rows are caught, even under a wide scope', () => {
    const cam = (subjectIds: string[], x = 1) => JSON.stringify({ id: 's1a', x, y: 2, aim: { x: 0, y: 0 }, subjectIds });
    const named = new Set(['scene-1']);
    it('re-block may move a camera, but a who-is-on change is said', () => {
        const allow = wideScope('reblockFromScript', named);
        const moved = unasked([{ key: 'project.coverage{scene-1}.setups[s1a]', before: cam(['sal']), after: cam(['sal'], 5) }], named, allow);
        expect(moved).toEqual([]);
        const who = unasked([{ key: 'project.coverage{scene-1}.setups[s1a]', before: cam(['sal', 'maya', 'dot']), after: cam(['dot'], 5) }], named, allow);
        expect(who.map((c) => c.key)).toEqual(['project.coverage{scene-1}.setups[s1a].subjectIds']);
    });
    it('a NEW shot row nobody named is said; re-block may not add one; a whole-scene job may', () => {
        const add = [{ key: 'project.shotRows[sr-1d]', after: JSON.stringify({ id: 'sr-1d', sceneId: 'scene-1' }) }];
        expect(unasked(add, named, wideScope('reblockFromScript', named))).toHaveLength(1);
        expect(unasked(add, named, wideScope('moveCharacterDuringShot', named))).toHaveLength(1);
        expect(unasked(add, new Set(['sr-1d']))).toHaveLength(0);
        expect(unasked(add, named, wideScope('coverScene', named))).toHaveLength(0);
    });
});

describe('H-RUN-29: removing a move keeps every camera link', () => {
    it('1A has a move, 1B continues from it → stop 1A: 1A holds still, 1B still linked', () => {
        const c0 = readSceneCoverage('scene-1')!;
        let c = setCameraMoveOp(c0, 'l1', { start: { x: 20, y: 31, aim: { x: 20, y: 6 } }, end: { x: 20, y: 25, aim: { x: 20, y: 6 } }, path: 'straight' });
        c = chainCameraMoveOp(c, 'l1', 'l2');
        const still = clearCameraMoveOp(c, 'l1');
        expect(still.cameraMoves!.l2.chainFrom).toBe('l1');
        expect(holdsStill(cameraMoveOf(still, 'l1'))).toBe(true);
        expect(cameraMoveOf(still, 'l2')!.start).toEqual({ x: 20, y: 31, aim: { x: 20, y: 6 } });
    });
    it('the read-back fails a dropped link (never just a flaw)', () => {
        expect(src('src/lib/assistant-director/ad-read-backs-plan.ts')).toMatch(/removing the move changed a camera link .* links must be kept/);
    });
});

describe('H-RT-14: fillMakeBox fills ONLY the fields given', () => {
    const read = (refs: string[], firstFrame?: string) => ({ refs: refs.map((id) => ({ id, name: id, picture: true })), ...(firstFrame ? { firstFrame } : {}) });
    it('an asked ref is fine; one that was already on the shot is fine', () => {
        expect(unaskedInBox(read(['maya', 'rosies']), { refs: ['rosies'] }, { refs: ['maya'] })).toBeNull();
    });
    it('a ref or first frame that was neither asked nor there before = said loudly', () => {
        expect(unaskedInBox(read(['maya', 'rosies'], 'pic-g'), { refs: [] }, { refs: ['maya'] })).toMatch(/not asked, but now on the shot: reference rosies, a first frame/);
    });
    it('the fill fails loudly on it and its reply says what it SET (never "added on its own")', () => {
        const s = src('src/lib/make-box/make-fill.ts');
        expect(s).toMatch(/const extra = unaskedInBox\(read, before,/);
        expect(s).toMatch(/already on the shot before, not changed/);
        expect(src('src/lib/assistant-director/ad-make-box-tools.ts')).toMatch(/m\.unaskedInBox\(b, before, a\)/);
    });
});
