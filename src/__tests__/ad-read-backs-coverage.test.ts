/* Truth checks: the coverage read-backs (COVERAGE_READ_BACKS) read the saved app state by id, compare with the ASKED
   args, and catch the live lies (addCoverageLine duplicate, pickShotForMoment's unseen pick, setShotCamera's
   side effects on other shots). ctx.changes is built with the real ad-world diff. */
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
import { __resetCoverageUndo } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { drawLine, openSceneCoverage, approveLine } from '@/components/coverage/coverage-actions';
import { setShotCamera as setShotCameraAction } from '@/components/coverage/camera-actions';
import { deleteShot as deleteShotAction } from '@/components/coverage/shot-row-actions';
import { createGroup, addSeatsToGroup, breakApartSection, setSeatLook } from '@/components/coverage/background-actions';
import { addCoverageLine } from '@/lib/assistant-director/ad-coverage-tools';
import { COVERAGE_READ_BACKS as RB } from '@/lib/assistant-director/ad-read-backs-coverage';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { worldOf, diffWorld, type WorldChange } from '@/lib/assistant-director/ad-world';
import type { ADToolResult } from '@/lib/assistant-director/ad-types';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: "INT. ROSIE'S DINER - NIGHT" },
    { id: 'a1', type: 'action', text: 'Rain streaks the windows. Neon hums.' },
    { id: 'a2', type: 'action', text: 'MAYA sits alone in the corner booth.' },
    { id: 'c1', type: 'character', text: 'MAYA' },
    { id: 'd1', type: 'dialogue', text: "You're late." },
];

function fixture(): Project {
    const p = createProject('Diner');
    const s1 = createScene("INT. ROSIE'S DINER - NIGHT", 0); s1.id = 'scene-1';
    p.scenes = [s1];
    p.shotRows = [
        createShotRow('scene-1', 0, 'Maya alone in the corner booth', {
            id: 'shot-b', shotFraming: 'MS', shotComposition: 'single', cameraAngle: 'eye-level',
            movement: 'push-in', focalLength: '50mm', aperture: 'f/2', sourceLineIds: ['a2'],
        }),
        createShotRow('scene-1', 1, 'She looks up', { id: 'shot-c', shotFraming: 'WS', sourceLineIds: ['d1'] }),
    ];
    return p;
}

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Diner', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo(); __resetUndoOrder(); __resetADSteps();
});

const snap = () => worldOf({ project: useProjectStore.getState().project });
/** Run `fn` and return the by-id diff of the project during it. */
function step(fn: () => void): WorldChange[] { const b = snap(); fn(); return diffWorld(b, snap()); }
const ok = (data: unknown): ADToolResult => ({ ok: true, message: 'done', data });

describe('every exported read-back is a real AD tool', () => {
    it('no stale keys', () => {
        const keys = new Set(AD_TOOLS.map((t) => t.key));
        expect(Object.keys(RB).filter((k) => !keys.has(k))).toEqual([]);
    });
});

describe('addCoverageLine: exactly one solid line, no twin', () => {
    const args = { scene: '1', fromLineId: 'a1', toLineId: 'a1', size: 'Wide' };
    it('passes on one new solid line where asked', async () => {
        openSceneCoverage('scene-1');
        const b = snap();
        const r = await addCoverageLine.run(args);
        expect(r.ok).toBe(true);
        const v = await RB.addCoverageLine(args, r, { changes: diffWorld(b, snap()) });
        expect(v.ok).toBe(true);
    });
    it('fails on a duplicate (the old drawLine retry), and the tool now refuses one', async () => {
        openSceneCoverage('scene-1');
        drawLine({ sceneId: 'scene-1', fromLineId: 'a1', toLineId: 'a1', size: 'wide' as never });
        let out!: ReturnType<typeof drawLine>;
        const changes = step(() => { out = drawLine({ sceneId: 'scene-1', fromLineId: 'a1', toLineId: 'a1', size: 'wide' as never }); });
        const v = await RB.addCoverageLine(args, ok({ sceneId: 'scene-1', lineId: out.line.id }), { changes });
        expect(v).toMatchObject({ ok: false });
        if (!v.ok) expect(v.problem).toMatch(/duplicate/);
        const again = await addCoverageLine.run(args);
        expect(again.ok).toBe(false);
        expect(again.message).toMatch(/already covers/);
    });
    it('fails when nothing was added', async () => {
        const v = await RB.addCoverageLine(args, ok({ sceneId: 'scene-1', lineId: 'x' }), { changes: [] });
        expect(v.ok).toBe(false);
    });
});

describe('approveCoverageLine reads the saved status', () => {
    it('dashed = no, solid = yes', async () => {
        const cov = openSceneCoverage('scene-1');
        const line = cov.lines.find((l) => l.shotId === 'shot-b')!;
        expect(line.status).toBe('proposed');
        const r = ok({ sceneId: 'scene-1', lineId: line.id });
        expect((await RB.approveCoverageLine({}, r, { changes: [] })).ok).toBe(false);
        approveLine('scene-1', line.id);
        expect((await RB.approveCoverageLine({}, r, { changes: [] })).ok).toBe(true);
    });
});

describe('pickShotForMoment: the saved pick, plus the flaw no screen shows it', () => {
    it('matching pick → ok with the flaw; a different pick → no', async () => {
        openSceneCoverage('scene-1');
        useProjectStore.getState().setPlaysForMoment('scene-1', 'a2', 'shot-b');
        const r = ok({ sceneId: 'scene-1', scriptLineId: 'a2', shotId: 'shot-b' });
        const v = await RB.pickShotForMoment({ scene: '1', line: 'a2', shot: 'shot-b' }, r, { changes: [] });
        expect(v).toMatchObject({ ok: true });
        if (v.ok) expect(v.flaw).toMatch(/no screen shows it today/);
        const w = await RB.pickShotForMoment({ scene: '1', line: 'a2', shot: 'shot-c' }, r, { changes: [] });
        expect(w.ok).toBe(false);
    });
});

describe('setShotCamera: every asked field from the saved row; other shots\' sizes are named', () => {
    it('a lens that did not save as asked → no', async () => {
        setShotCameraAction('shot-b', { lens: '85' });
        const v = await RB.setShotCamera({ shot: 'shot-b', lens: '50' }, ok({ shotId: 'shot-b' }), { changes: [] });
        expect(v.ok).toBe(false);
        if (!v.ok) expect(v.problem).toMatch(/lens/);
    });
    it('asked fields saved → ok; another shot\'s size changed in the same step → flaw naming it', async () => {
        const changes = step(() => {
            setShotCameraAction('shot-b', { angle: 'Low' });
            useProjectStore.getState().updateShotRow('shot-c', { shotFraming: 'CU' });   // the followSize side effect
        });
        const v = await RB.setShotCamera({ shot: 'shot-b', angle: 'Low' }, ok({ shotId: 'shot-b' }), { changes });
        expect(v).toMatchObject({ ok: true });
        if (v.ok) expect(v.flaw).toMatch(/size also changed from Wide to Close-Up/);
    });
});

describe('deleteShot: gone by id, alone, no margin line left', () => {
    it('ok after a real delete; no when two shots left', async () => {
        openSceneCoverage('scene-1');
        const changes = step(() => { deleteShotAction('shot-c'); });
        expect((await RB.deleteShot({ shot: 'shot-c' }, ok({ shotId: 'shot-c' }), { changes })).ok).toBe(true);
        const two = step(() => { deleteShotAction('shot-b'); });
        const fake = [...two, { key: 'project.shotRows[shot-z]', before: '{}' }];
        expect((await RB.deleteShot({ shot: 'shot-b' }, ok({ shotId: 'shot-b' }), { changes: fake })).ok).toBe(false);
    });
});

describe('background cast read-backs', () => {
    it('createBackgroundGroup compares with the asked name and headcount', async () => {
        const g = createGroup({ name: 'Orchestra', headcount: 40, look: 'black dress' });
        const r = ok({ group: g });
        expect((await RB.createBackgroundGroup({ name: 'Orchestra', headcount: 40 }, r, { changes: [] })).ok).toBe(true);
        expect((await RB.createBackgroundGroup({ name: 'Orchestra', headcount: 60 }, r, { changes: [] })).ok).toBe(false);
    });
    it('setBackgroundSeatLook reads the card; breakApart sees every seat carded', async () => {
        const g = createGroup({ name: 'Orchestra', headcount: 4, look: '' });
        addSeatsToGroup({ groupId: g.id, section: 'Violins', rows: 1, perRow: 2 });
        const sec = useProjectStore.getState().project!.bibleEntities.find((e) => e.id === g.id)!.seats![0].id.replace(/-s\d+$/, '');
        const changes = step(() => { breakApartSection({ groupId: g.id, sectionId: sec }); });
        expect((await RB.breakApartGroupSection({}, ok({ groupId: g.id, sectionId: sec }), { changes })).ok).toBe(true);
        const seatId = `${sec}-s1`;
        setSeatLook({ groupId: g.id, seatId, look: 'red hair' });
        const r = ok({ groupId: g.id, seatId });
        expect((await RB.setBackgroundSeatLook({ look: 'red hair' }, r, { changes: [] })).ok).toBe(true);
        expect((await RB.setBackgroundSeatLook({ look: 'grey hair' }, r, { changes: [] })).ok).toBe(false);
    });
});
