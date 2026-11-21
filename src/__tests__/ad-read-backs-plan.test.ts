/* truth-checks: the floor-plan / dance read-backs (ad-read-backs-plan.ts) read the SAVED coverage by id, after the
   real tool ran, and compare with what was asked — the front-door lie, a lost camera link, a chain mismatch,
   a camera move / aim. Plus the placeOnPlan fix: a named door is THAT door, not the front wall. */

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
        saveProject: async () => {}, loadProject: async () => null,
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { placeOnPlan, type SceneCoverage } from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';
import { openSceneCoverage, readSceneCoverage } from '@/components/coverage/coverage-actions';
import { endBlockTogether } from '@/components/coverage/sequence-actions';
import { AD_COVERAGE_TOOLS } from '@/lib/assistant-director/ad-coverage-tools';
import { PLAN_READ_BACKS } from '@/lib/assistant-director/ad-read-backs-plan';
import { worldOf, diffWorld } from '@/lib/assistant-director/ad-world';
import type { ADToolResult } from '@/lib/assistant-director/ad-types';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
// the front door is on the East wall (x 40), 10 m down — NOT the front (bottom) wall
const FRONT_DOOR = { id: 'door-front', kind: 'door' as const, side: 'East' as const, at: 10, w: 1, name: 'front door' };

function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL, openings: [{ ...FRONT_DOOR }] },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-1' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a2'), end: at('a2'), status: 'approved', shotId: 'shot-2' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('d1'), end: at('d1'), status: 'approved', shotId: 'shot-3' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
        // 1A dollies in; 1B continues from it (the 1A → 1B link)
        cameraMoves: {
            l1: { start: { x: 20, y: 31, aim: { x: 20, y: 6 } }, end: { x: 20, y: 25, aim: { x: 20, y: 6 } }, path: 'straight' },
            l2: { end: { x: 18, y: 20, aim: { x: 20, y: 13.5 } }, path: 'straight', chainFrom: 'l1' },
        },
    };
}
function fixture(): Project {
    const p = createProject('Hall');
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor', 'horns'];
    p.scenes = [s1];
    p.shotRows = [
        createShotRow('scene-1', 0, 'The baton', { id: 'shot-1', shotFraming: 'WS', sourceLineIds: ['a1'] }),
        createShotRow('scene-1', 1, 'The horns', { id: 'shot-2', shotFraming: 'MS', sourceLineIds: ['a2'] }),
        createShotRow('scene-1', 2, 'Again', { id: 'shot-3', shotFraming: 'CU', sourceLineIds: ['d1'] }),
    ];
    p.bibleEntities = [{ id: 'conductor', name: 'Conductor', type: 'character' } as never, { id: 'horns', name: 'Horn Section', type: 'character' } as never];
    p.coverage = { 'scene-1': coverage() };
    return p;
}

beforeEach(() => {
    endBlockTogether();
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    openSceneCoverage('scene-1');
});

const snap = () => worldOf({ project: useProjectStore.getState().project });
/** Run the real tool, then its read-back with the real by-id diff of the step. */
async function run(key: string, args: Record<string, unknown>) {
    const full = { scene: 'scene-1', ...args };
    const before = snap();
    const result = await AD_COVERAGE_TOOLS.find((t) => t.key === key)!.run(full);
    expect(result.ok, result.message).toBe(true);
    const changes = diffWorld(before, snap());
    return { result, changes, verdict: await PLAN_READ_BACKS[key](full, result, { changes }) };
}
const check = (key: string, args: Record<string, unknown>, result: ADToolResult) => PLAN_READ_BACKS[key]({ scene: 'scene-1', ...args }, result, { changes: [] });

describe('placeOnPlan: a named door is that door (the front-door fix)', () => {
    it('"the front door" lands just inside the East-wall door, not on the front wall', () => {
        const hit = placeOnPlan(readSceneCoverage('scene-1')!, 'the front door');
        expect(hit.name).toBe('the front door');
        expect(Math.hypot(hit.point.x - 40, hit.point.y - 10)).toBeLessThan(1.5);
        expect(placeOnPlan(readSceneCoverage('scene-1')!, 'the front').point.y).toBeGreaterThan(30); // the front wall still works
    });
    it('"the door" with one door = that door; with two = a loud question, never the front wall', () => {
        expect(placeOnPlan(readSceneCoverage('scene-1')!, 'by the door').name).toBe('the front door');
        const two = { ...readSceneCoverage('scene-1')!, floorPlan: { ...HALL, openings: [{ ...FRONT_DOOR }, { ...FRONT_DOOR, id: 'door-back', side: 'North' as const, name: 'back door' }] } };
        expect(() => placeOnPlan(two, 'the door')).toThrow(/front door or the back door/);
        expect(placeOnPlan(two, 'the back door').point.y).toBeLessThan(1.5);
    });
});

describe('setCharacterStartInShot: the saved spot, said in words, must be at the named door', () => {
    it('honest: the tool saves her just inside the front door and the read-back says so', async () => {
        const { verdict } = await run('setCharacterStartInShot', { shot: 'l2', character: 'conductor', at: 'the front door' });
        expect(verdict).toMatchObject({ ok: true });
        expect((verdict as { checked: string }).checked).toMatch(/just inside the front door/);
    });
    it('the lie: saved on the front wall while the words said "the front door" → fails, naming where she really is', async () => {
        useProjectStore.getState().setCoverageActorStart('scene-1', 'l2', 'conductor', { x: 20, y: 33, facingDeg: 90 });
        const v = await check('setCharacterStartInShot', { shot: 'l2', character: 'conductor', at: 'the front door' },
            { ok: true, message: 'Conductor now starts at the front in this shot.', data: { sceneId: 'scene-1', lineId: 'l2', actorId: 'conductor' } });
        expect(v.ok).toBe(false);
        expect((v as { problem: string }).problem).toMatch(/saved .*front .*not at the front door/);
    });
});

describe('stopCameraMove: the move is gone AND a link it broke is named', () => {
    it('stopping 1A keeps 1A → 1B (owner 2026-11-13): done, 1B still continues from it, no flaw', async () => {
        const { verdict } = await run('stopCameraMove', { shot: 'l1' });
        expect(verdict.ok).toBe(true);
        expect((verdict as { checked: string }).checked).toMatch(/1A holds still; 1B still continues from it/);
        expect((verdict as { flaw?: string }).flaw).toBeUndefined();
    });
    it('a move still saved = fail', async () => {
        const v = await check('stopCameraMove', { shot: 'l1' }, { ok: true, message: 'still', data: { sceneId: 'scene-1', lineId: 'l1' } });
        expect(v.ok).toBe(false);
    });
});

describe('chainCameraMoves: chainFrom by line id, exactly as asked', () => {
    it('chaining 1B → 1C passes', async () => {
        const { verdict } = await run('chainCameraMoves', { from: 'l2', to: 'l3' });
        expect(verdict).toMatchObject({ ok: true });
    });
    it('the tool says 1A → 1C but 1C is saved on its own → fails', async () => {
        const v = await check('chainCameraMoves', { from: 'l1', to: 'l3' }, { ok: true, message: 'chained', data: { sceneId: 'scene-1', from: 'l1', to: 'l3' } });
        expect(v.ok).toBe(false);
        expect((v as { problem: string }).problem).toMatch(/1C is saved starting on its own, not from 1A/);
    });
    it('moving 1B on its own breaks its link from 1A: done, with the flaw (the link was not asked)', async () => {
        const { verdict } = await run('moveCameraDuringShot', { shot: 'l2', from: '18,20', to: 'the conductor' });
        expect(verdict.ok, JSON.stringify(verdict)).toBe(true);
        expect((verdict as { flaw?: string }).flaw).toMatch(/link from 1A to 1B is gone/);
    });
});

describe('moveCoverageCamera / aimCoverageCamera: the saved spot / aim vs the asked one', () => {
    it('move passes; a different asked spot fails', async () => {
        const { result, verdict } = await run('moveCoverageCamera', { camera: '1B', x: 15, y: 9 });
        expect(verdict).toMatchObject({ ok: true });
        expect((await check('moveCoverageCamera', { camera: '1B', x: 30, y: 9 }, result)).ok).toBe(false);
    });
    it('aim at the conductor passes; asked the horn section fails', async () => {
        const { result, verdict } = await run('aimCoverageCamera', { camera: '1C', character: 'conductor' });
        expect(verdict).toMatchObject({ ok: true });
        const v = await check('aimCoverageCamera', { camera: '1C', character: 'horn section' }, result);
        expect(v.ok).toBe(false);
    });
});

describe('every key is a real AD tool', () => {
    it('PLAN_READ_BACKS keys ⊆ AD coverage tools', () => {
        const keys = new Set(AD_COVERAGE_TOOLS.map((t) => t.key));
        expect(Object.keys(PLAN_READ_BACKS).filter((k) => !keys.has(k))).toEqual([]);
    });
});
