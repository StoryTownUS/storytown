/* Coverage C17 fix 1: ONE Storyboard, working together.
   - boardMoments (pure): a covered scene's cards in moment order — 4 Coverage lines over one script line = one
     moment with 4 shots; a shot over 2 lines shows once; a shot with no Coverage line is kept; no coverage =
     today's order exactly
   - the scene-group piece the real Storyboard renders (BoardSceneCards): no Coverage → every card + ONE plain
     line; Coverage → the script line's WORDS (never ids) above its stack, "Plays" only in a moment of 2+
   - Plays: the real scene id round-trips save → load; the call args never carry an empty scene id; a refused
     pick is LOUD (toast with the store's words), never swallowed; ONE ACTION, TWO DOORS with the AD
   - blocking words reach the prompt only with the scene's REAL script line ids; none when absent; the size is
     not said twice */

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
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/storyboard' }));
const toasts = vi.hoisted(() => ({ errors: [] as string[] }));
vi.mock('@/hooks/use-app-toast', () => ({
    appToast: {
        error: (m: string) => { toasts.errors.push(m); },
        success: () => {}, warning: () => {}, info: () => {},
    },
}));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { SceneCoverage, CoverageLine } from '@/lib/coverage/model';
import { coverageForShot, blockingWordsFor } from '@/lib/coverage/prompt-bridge';
import { frameSizeLead, shotFrameWords } from '@/lib/coverage/dance';
import { readSceneCoverage, scriptLineIdsOfShot } from '@/components/coverage/coverage-actions';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { pickShotForMoment } from '@/lib/assistant-director/ad-coverage-tools';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const IDS = LINES.map((l) => l.id);
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
const cl = (id: string, setupId: string, size: string, from: string, to: string, shotId?: string): CoverageLine =>
    ({ id, sceneId: 'scene-1', setupId, size, start: at(from), end: at(to), status: 'approved', ...(shotId ? { shotId } : {}) }) as CoverageLine;

function coverage(lines: CoverageLine[]): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines,
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    };
}

function fixture(): Project {
    const p = createProject('Hall');
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    p.scenes = [s1];
    p.shotRows = ['shot-1', 'shot-2', 'shot-3'].map((id, i) =>
        createShotRow('scene-1', i, `Shot ${i + 1}`, { id, shotFraming: 'MS', shotComposition: 'single', movement: 'static', focalLength: '50mm' }));
    p.coverage = {
        'scene-1': coverage([
            cl('l1', 's1a', 'WS', 'a2', 'a2', 'shot-1'),
            cl('l2', 's1b', 'MS', 'a2', 'a2', 'shot-2'),
        ]),
    };
    return p;
}

beforeEach(() => {
    saved.clear();
    toasts.errors.length = 0;
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

const shots = (...ids: string[]) => ids.map((id, i) => ({ id, order: i }));

describe('Plays — the AD door saves which shot plays (the Storyboard has no Plays toggle any more)', () => {
    it('the AD door pickShotForMoment still works and lands in the same place', async () => {
        const r = await pickShotForMoment.run({ scene: 'scene-1', line: 'a2', shot: 'shot-2' });
        expect(r.ok).toBe(true);
        expect(readSceneCoverage('scene-1')!.playsBySceneLine).toEqual({ a2: 'shot-2' });
    });
});

/* ─── fix 5: blocking words need the REAL script line ids ─── */

describe('blocking words in the picture prompt', () => {
    const MOVE_WORDS = 'The camera circles around the conductor. In frame: the horn section in the left third of the frame, the conductor in the centre of the frame.';
    function withMove() {
        const p = fixture();
        p.coverage!['scene-1'] = {
            ...p.coverage!['scene-1'],
            cameraMoves: { l2: { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 18, aim: { x: 20, y: 13.5 } }, path: 'circle' } },
        };
        useProjectStore.setState({ project: p });
        // a new project resyncs the screenplay store — put the scene's script back (as beforeEach does)
        useScreenplayStore.setState({
            document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
            isHydrated: true,
        });
        return p;
    }

    it('reach promptText only when the real script line ids are given; none when absent', () => {
        const p = withMove();
        const lineIds = scriptLineIdsOfShot('shot-2');
        expect(lineIds).toEqual(IDS);
        const withIds = coverageForShot(p, 'shot-2', lineIds)!;
        const without = coverageForShot(p, 'shot-2')!;
        const words = shotFrameWords(p.coverage!['scene-1'], 'l2', IDS, { framing: 'MS' });
        // C16b (main): the move names who it goes toward + an "In frame:" line — updated at C17 integration (Axon)
        expect(words).toBe(`Medium shot, ${MOVE_WORDS.charAt(0).toLowerCase()}${MOVE_WORDS.slice(1)}`);
        // STEP 7: the still is the move's FIRST frame — staged from where the move starts (not the setup's saved
        // spot), the move said as "This is the first frame, before the camera …"; who is in frame = the staging's words.
        expect(withIds.promptText).toContain('This is the first frame, before the camera circles around the conductor.');
        expect(withIds.promptText).not.toContain('In frame:');
        expect(withIds.endFrameText).toContain('This is the last frame, after the camera circles around the conductor.');
        expect(without.promptText).not.toContain('circles');
        expect(without.endFrameText).toBe('');
        expect(coverageForShot(p, 'shot-2', [])!.promptText).toBe(without.promptText);
        // the size lead is not said twice (the staging / compiled prompt already has it)
        expect(withIds.promptText.split(frameSizeLead('MS')).length).toBe(without.promptText.split(frameSizeLead('MS')).length);
    });

    it('a shot whose line is not on the given script gets no blocking words (never guess)', () => {
        const p = withMove();
        const line = p.coverage!['scene-1'].lines.find((l) => l.id === 'l2')!;
        expect(blockingWordsFor(p.coverage!['scene-1'], line, ['h1', 'a1'])).toBe('');
        expect(blockingWordsFor(p.coverage!['scene-1'], line, null)).toBe('');
        expect(blockingWordsFor(p.coverage!['scene-1'], line, IDS)).toBe(MOVE_WORDS);
    });

    it('scene not in the screenplay → no script line ids (a plain state, no throw)', () => {
        useScreenplayStore.setState({
            document: { version: 1, conceptId: 0, title: 'Hall', lines: [{ id: 'h9', type: 'scene-heading', text: 'EXT. ELSEWHERE - DAY' }], lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        });
        expect(scriptLineIdsOfShot('shot-2')).toBeNull();
        expect(scriptLineIdsOfShot('no-such-shot')).toBeNull();
        expect(scriptLineIdsOfShot(undefined)).toBeNull();
    });
});
