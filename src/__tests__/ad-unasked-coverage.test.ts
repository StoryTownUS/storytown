/* "The AD may only change what was asked" (owner) — three live-test leaks, each closed at its source:
   - H-RUN-21: writeSceneLines refuses words already in the scene (the AD wrote SAL "We're closed." a second time
     just to have a line to shoot) — it names the line that holds them, nothing is written.
   - H-RUN-23: an open of Coverage never drops a FRESH shot (coverScene's Close-Up vanished: the open-time settle took
     it for an old STEP-1 duplicate row); "low angle" is the Low angle.
   - H-RUN-29: keeping the camera still in a LINKED shot keeps the link (1C → 1D stays linked). */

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
import { coverScene, openSceneCoverage } from '@/components/coverage/coverage-actions';
import { writeSceneLines } from '@/lib/assistant-director/ad-scene-write-tool';
import { clearCameraMoveOp, cameraMoveOf, linkNextOp, linkedNextOf, parseCameraValue, setCameraMoveOp, type SceneCoverage } from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'MAESTRO faces VIOLA across the stand. Sal flips the sign: "We\'re closed."' },
    { id: 'c1', type: 'character', text: 'MAESTRO' },
    { id: 'd1', type: 'dialogue', text: 'From the top.' },
    { id: 'c2', type: 'character', text: 'VIOLA' },
    { id: 'd2', type: 'dialogue', text: 'Again?' },
];

function fixture(): Project {
    const p = createProject('Klotho'); p.id = 'proj-klotho';
    const s1 = createScene('INT. CONCERT HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['ent-maestro', 'ent-viola'];
    p.scenes = [s1];
    p.bibleEntities = [{ id: 'ent-maestro', name: 'Maestro', type: 'character' }, { id: 'ent-viola', name: 'Viola', type: 'character' }] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['h1', 'a1', 'c1', 'd1', 'c2', 'd2'] }),
        createShotRow('scene-1', 1, 'Close on Maestro', { id: 'shot-b', shotFraming: 'CU', sourceLineIds: ['c1', 'd1'] }),
        createShotRow('scene-1', 2, 'Close on Viola', { id: 'shot-c', shotFraming: 'CU', sourceLineIds: ['c2', 'd2'] }),
    ];
    return p;
}

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: structuredClone(LINES), lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

describe('H-RUN-21: writeSceneLines never writes words the scene already has', () => {
    it('"We\'re closed." is already in an action line → refused, the line named, nothing written', async () => {
        const r = await writeSceneLines.run({ scene: 'h1', lines: [{ type: 'character', text: 'SAL' }, { type: 'dialogue', text: 'We\'re closed.' }] }, {} as never);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/already in this scene \(line a1, action/);
        expect(useScreenplayStore.getState().document!.lines.map((l) => l.id)).toEqual(LINES.map((l) => l.id));
    });
    it('a repeat the director asked for still writes (repeat: true)', async () => {
        const r = await writeSceneLines.run({ scene: 'h1', repeat: true, lines: [{ type: 'dialogue', text: 'We\'re closed.' }] }, {} as never);
        expect(r.ok).toBe(true);
    });
});

describe('H-RUN-23: a camera change loses no shot; "low angle" = Low', () => {
    it('coverScene\'s new Close-Up survives the next open of Coverage', () => {
        openSceneCoverage('scene-1');
        // 1C's own margin line is not on the script (a placeholder) — so Cover this scene adds a Close on its words
        const p = useProjectStore.getState().project!, c = p.coverage!['scene-1'];
        useProjectStore.setState({ project: { ...p, coverage: { 'scene-1': { ...c, lines: c.lines.map((l) => (l.shotId === 'shot-c' ? { ...l, start: { ...l.start, lineId: '' }, end: { ...l.end, lineId: '' } } : l)) } } } });
        const out = coverScene('scene-1');
        const rows = () => useProjectStore.getState().project!.shotRows.map((r) => r.id);
        const after = rows();
        expect(after.length).toBe(3 + out.added);
        openSceneCoverage('scene-1');   // what any later tool / the Blocking window does
        expect(rows()).toEqual(after);
    });
    it('the angle says "angle" in film words', () => {
        expect(parseCameraValue('angle', 'low angle')).toBe(parseCameraValue('angle', 'Low'));
        expect(parseCameraValue('angle', 'high angle')).toBe(parseCameraValue('angle', 'High'));
        expect(parseCameraValue('angle', 'Low')).not.toBeNull();
    });
});

describe('H-RUN-29: keeping the camera still in a linked shot keeps the link', () => {
    const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
    const cov = (): SceneCoverage => ({
        sceneId: 'scene-1', floorPlan: { ...HALL }, setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('a1'), status: 'approved' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('d1'), end: at('d1'), status: 'approved' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    });
    it('1C → 1D linked; stop 1D\'s move → still linked, and 1D holds where 1C ends', () => {
        const pushed = setCameraMoveOp(cov(), 'l1', { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 18, aim: { x: 20, y: 13.5 } }, path: 'straight' });
        let c = linkNextOp(pushed, 'l1', ['h1', 'a1', 'd1']).cov;
        c = setCameraMoveOp(c, 'l2', { end: { x: 22, y: 16, aim: { x: 20, y: 13.5 } }, path: 'straight', chainFrom: 'l1' });
        const still = clearCameraMoveOp(c, 'l2');
        expect(linkedNextOf(still, 'l1')).toBe('l2');
        const m = cameraMoveOf(still, 'l2')!;
        expect(m.end).toEqual(m.start);
        expect(m.start).toEqual({ x: 20, y: 18, aim: { x: 20, y: 13.5 } });
        // owner 2026-11-13: the HEAD of a link keeps a hold (still, at its start) so l2 stays linked to it
        const head = clearCameraMoveOp(c, 'l1');
        expect(head.cameraMoves!.l2.chainFrom).toBe('l1');
        expect(cameraMoveOf(head, 'l1')).toMatchObject({ start: { x: 20, y: 25 }, end: { x: 20, y: 25 } });
    });
});
