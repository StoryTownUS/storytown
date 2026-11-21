/* LOCK (owner plan 2026-11-13, AD holes group C — coverage writes that change more than asked):
   - H-RT-18 resizeCoverageLine: a line whose BOTH ends point at deleted script lines is re-lined in ONE call
     (toLineId + otherLineId) — the guard never says "move the other end first" (that deadlocked).
   - H-RT-4b a lens write never re-saves the shot's size (lens and size are separate fields).
   - H-RT-19 a camera link (chainCameraMoves / linkShotToNextShot) writes ONLY the link — never another setup's
     subjects, size or composition; the change check names a shot row in the named scene AND every changed field. */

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

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { SceneCoverage } from '@/lib/coverage';
import { __resetCoverageUndo } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { readSceneCoverage, resizeLine } from '@/components/coverage/coverage-actions';
import { setShotCamera } from '@/components/coverage/camera-actions';
import { unasked, changeWords, type WorldChange } from '@/lib/assistant-director/ad-world';
import { chainShotCameraMove, linkShotToNext } from '@/components/coverage/dance-actions';
import { resizeStaleError, AD_COVERAGE_TOOLS } from '@/lib/assistant-director/ad-coverage-tools';
import { wideScope, confirmChange } from '@/lib/assistant-director/ad-change-check';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });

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
const line = (id: string) => readSceneCoverage('scene-1')!.lines.find((l) => l.id === id)!;
const tool = (k: string) => AD_COVERAGE_TOOLS.find((t) => t.key === k)!;
/** Both ends of 1C (l3) point at a script line whose words were edited away. */
function bothEndsStale() {
    useProjectStore.getState().updateCoverageLine('scene-1', 'l3', { start: at('gone-1'), end: at('gone-1') });
}

describe('H-RT-18: a both-ends-stale line is re-lined in one call', () => {
    it('the guard asks for both ends at once — never "move the other end first"', () => {
        const e = resizeStaleError(LINES, { start: at('gone-1'), end: at('gone-1') }, 'a2', 'end', '1C')!;
        expect(e).toMatch(/otherLineId/);
        expect(e).not.toMatch(/move the|first move/i);
        const m = resizeStaleError(LINES, { start: at('gone-1'), end: at('gone-1') }, 'a1', 'start', '1C')!;
        expect(m).toMatch(/otherLineId/);
        expect(resizeStaleError(LINES, { start: at('gone-1'), end: at('gone-1') }, 'a2', 'end', '1C', 'a1')).toBeNull();
        expect(resizeStaleError(LINES, { start: at('gone-1'), end: at('gone-1') }, 'a2', 'end', '1C', 'gone-2')).toMatch(/"gone-2" is not a script line/);
    });
    it('the action sets both ends in one step (the page\'s resizeLine, the AD\'s door)', () => {
        bothEndsStale();
        const got = resizeLine('scene-1', 'l3', 'a2', 'end', 'a1');
        expect([got.start.lineId, got.end.lineId]).toEqual(['a1', 'a2']);
    });
    it('the AD tool does it in ONE call and its read-back passes', async () => {
        bothEndsStale();
        const t = tool('resizeCoverageLine');
        const alone = await t.run({ scene: 'scene-1', line: 'l3', toLineId: 'a2' });
        expect(alone.ok).toBe(false);
        expect(alone.message).toMatch(/otherLineId/);
        const before = JSON.stringify(line('l3'));
        const args = { scene: 'scene-1', line: 'l3', toLineId: 'a2', otherLineId: 'a1' };
        const r = await t.run(args);
        expect(r.ok).toBe(true);
        expect([line('l3').start.lineId, line('l3').end.lineId]).toEqual(['a1', 'a2']);
        const v = await confirmChange('resizeCoverageLine', args, r, { changes: [{ key: 'project.coverage{scene-1}.lines[l3]', before, after: JSON.stringify(line('l3')) }] });
        expect(v.ok).toBe(true);
    });
    it('edge="start" with a live end: the read-back keeps the END (it used to measure from the old start)', async () => {
        const args = { scene: 'scene-1', line: 'l1', toLineId: 'a2', edge: 'start' };   // l1 = a1..a2 → a2..a2
        const r = await tool('resizeCoverageLine').run(args);
        expect(r.ok).toBe(true);
        expect((await confirmChange('resizeCoverageLine', args, r, { changes: [] })).ok).toBe(true);
    });
});

describe('H-RT-4b: a lens write never re-saves the size', () => {
    it('1C 85mm → 18mm: the lens changes, the saved Close-up stays (lens + distance would say otherwise)', () => {
        setShotCamera('shot-3', { lens: '18mm' });
        expect(row('shot-3')).toMatchObject({ focalLength: '18mm', shotFraming: 'CU' });
    });
});

describe('H-RT-19: a link writes only the link', () => {
    const others = () => JSON.stringify({ rows: rows(), setups: readSceneCoverage('scene-1')!.setups, lines: readSceneCoverage('scene-1')!.lines });
    // 1A pushes in (set straight in the store — no follow runs before the "before" look)
    beforeEach(() => useProjectStore.getState().setCoverageCameraMove('scene-1', 'l1', { end: { x: 20, y: 20, aim: { x: 20, y: 6 } }, path: 'straight' }));
    it('chain 1B from 1A: no setup\'s who-is-on, no shot\'s size / composition changes', () => {
        const before = others();
        chainShotCameraMove('scene-1', 'l1', 'l2');
        expect(readSceneCoverage('scene-1')!.cameraMoves?.l2?.chainFrom).toBe('l1');
        expect(setup('s1b').subjectIds).toEqual(['horns']);   // stale on purpose — a whole-scene follow re-saved it
        expect(others()).toBe(before);
    });
    it('link to next (the menu + linkShotToNextShot): the same', () => {
        const before = others();
        linkShotToNext('scene-1', 'l1');
        expect(others()).toBe(before);
    });
    it('the change check names a shot row of the NAMED scene, with EVERY field that changed', () => {
        const b = row('shot-3'), a = { ...b, shotFraming: 'WS', shotComposition: 'single' };
        const changes: WorldChange[] = [{ key: 'project.shotRows[shot-3]', before: JSON.stringify(b), after: JSON.stringify(a) }];
        const named = new Set(['scene-1', 'l1', 'l2']);
        const extra = unasked(changes, named, wideScope('chainCameraMoves', named));
        expect(extra).toHaveLength(1);
        const words = changeWords(extra[0]);
        expect(words).toMatch(/shotFraming CU → WS/);
        expect(words).toMatch(/shotComposition .* → single/);
    });
    it('a row that names a target by its own field is still the tool\'s (a line whose shotId is the shot)', () => {
        const l = line('l2');
        const changes: WorldChange[] = [{ key: 'project.coverage{scene-1}.lines[l9]', before: JSON.stringify({ ...l, id: 'l9' }), after: JSON.stringify({ ...l, id: 'l9', size: 'CU' }) }];
        expect(unasked(changes, new Set(['shot-2']))).toHaveLength(0);
    });
});
