/* shot-lengths lock (owner 2026-12-01) — LOCKS.md row "Two lengths, linked not locked".
   1 PREVIS length (ShotRow.previsLengthS, set by the room's play-bar Length AND the AD's setPrevisLength — one function):
     Print's frames = length × fps; never set = the script-read durationSeconds (old projects unchanged).
   2 CLIP length (Segment.duration) FOLLOWS the previs (picked take wins) until the director sets it; then neither moves
     the other. A different clip length is allowed, with the plain note.
   3 the Duration picker and the AD's setShotFormat seconds = setClipLength (same fields); updateMotion has no position
     fallback and never writes the storyboard shot's seconds.
   4 a step at / past the previs end is said loudly (the room, the AD's addPersonStep, setPrevisLength). */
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
    getRepository: () => ({ saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [] }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import { readFileSync } from 'fs';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useSegments } from '@/stores/segment-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import { rectSides, type SceneCoverage } from '@/lib/coverage';
import type { LocationSet3D } from '@/lib/coverage/location-set';
import type { Segment } from '@/lib/segments';
import { printInputsOf } from '@/components/coverage/previs-print-actions';
import { previsContextOf } from '@/components/coverage/previs-play-actions';
import { addPersonStep } from '@/components/coverage/step-actions';
import { clipLengthsOf, followPrevisLength, setClipLength, setPrevisLength, stepsPastLengthOf } from '@/components/coverage/shot-length-actions';
import { lengthsNote, previsLengthOfRow } from '@/lib/shot-lengths';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { __resetCoverageUndo } from '@/lib/undo/coverage-undo';

const WORLD = 'bible-world:proj-p:loc-hall:splat-500k:w1';
const SET = { status: 'ready', worldId: 'w1', metricScaleFactor: 2.1, groundPlaneOffset: 1.36, builtFrom: 'main', startedAt: 0, room: { w: 8, d: 20, h: 3.3, camX: 3, camY: 15 } } as LocationSet3D;

function fixture(): Project {
    const p = createProject('Previs');
    p.id = 'proj-p';
    p.outputAspect = '16:9';
    const s = createScene('INT. CONCERT HALL - NIGHT', 0); s.id = 'scene-1';
    p.scenes = [s];
    p.bibleEntities = [
        { id: 'loc-hall', name: 'INT. CONCERT HALL', type: 'location', media: { worldRef: WORLD }, set3d: SET },
        { id: 'char-maya', name: 'Maya', type: 'character', age: '30', gender: 'female' },
        { id: 'char-deke', name: 'Deke', type: 'character', age: '40', gender: 'male' },
    ] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Push in on Maya', { id: 'shot-a', shotFraming: 'MS', focalLength: '35mm', locationId: 'loc-hall', durationSeconds: 4 } as never),
        createShotRow('scene-1', 1, 'Wide of the hall', { id: 'shot-b', shotFraming: 'WS', focalLength: '24mm', locationId: 'loc-hall', durationSeconds: 2 } as never),
    ];
    const cov: SceneCoverage = {
        sceneId: 'scene-1',
        floorPlan: { id: 'plan', walls: rectSides({ minX: 0, minY: 0, maxX: 8, maxY: 20 }, 'interior'), actors: [], roomId: 'set:loc-hall' },
        setups: [
            { id: 's1', label: '', x: 3, y: 15, aim: { x: 3, y: 5 }, subjectIds: [], lineIds: ['l1'], order: 1 },
            { id: 's2', label: '', x: 6, y: 18, aim: { x: 4, y: 8 }, subjectIds: [], lineIds: ['l2'], order: 2 },
        ],
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1', shotId: 'shot-a', start: { lineId: 'a', sentenceIndex: 0 }, end: { lineId: 'a', sentenceIndex: 0 }, status: 'approved' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's2', shotId: 'shot-b', start: { lineId: 'b', sentenceIndex: 0 }, end: { lineId: 'b', sentenceIndex: 0 }, status: 'approved' },
        ],
        actorPositions: {
            'char-maya': { id: 'char-maya', name: 'Maya', x: 2, y: 9, facingDeg: 90 },
            'char-deke': { id: 'char-deke', name: 'Deke', x: 6, y: 6, facingDeg: 180 },
        },
        cameraMoves: { l1: { start: { x: 3, y: 15, aim: { x: 3, y: 5 } }, end: { x: 3, y: 12, aim: { x: 3, y: 5 } }, path: 'straight', term: 'push-in' } },
        actorMoves: { l1: { 'char-maya': { x: 6, y: 9, facingDeg: 270, path: 'curve' } } },
    } as SceneCoverage;
    p.coverage = { 'scene-1': cov };
    return p;
}
const project = () => useProjectStore.getState().project!;
const row = (id = 'shot-a') => project().shotRows.find((r) => r.id === id)!;
const seg = (id: string) => useSegments.getState().segments.find((s) => s.id === id)!;
const shot = (id: string, over: Partial<Segment> = {}): Segment => ({
    id, timelineId: 't1', trackId: 'v1', start: 0, duration: 4, job: 'image-to-video', source: { kind: 'empty' } as never, prompt: '',
    status: 'idle' as never, createdAt: 0, updatedAt: 0, shotRowId: 'shot-a', ...over,
});
const tool = (k: string) => AD_TOOLS.find((t) => t.key === k)!;

beforeEach(() => {
    useProjectStore.setState({ project: fixture() } as never);
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Previs', lines: [
            { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' }, { id: 'a', type: 'action', text: 'Maya crosses the stage.' }, { id: 'b', type: 'action', text: 'The hall waits.' },
        ], lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    useSegments.setState({ projectId: null, segments: [shot('seg-1'), shot('seg-2')] } as never);
    __resetCoverageUndo();
});

describe('1 · the previs length', () => {
    it('a set previs length is what Print prints: frames = length × fps (the script-read 4 s no longer decides)', () => {
        useProjectStore.getState().updateShotRow('shot-a', { previsLengthS: 8 } as never);
        const inp = printInputsOf('scene-1', 'l1');
        expect(inp.lengthS).toBe(8);
        expect(inp.times).toHaveLength(8 * inp.fps);
    });
    it('never set = the script-read seconds, so old projects play and print as before', () => {
        expect(previsContextOf('scene-1', 'l1').ctx.lengthS).toBe(4);
        expect(printInputsOf('scene-1', 'l1').times).toHaveLength(4 * 24);
        expect(previsLengthOfRow({})).toEqual({ seconds: 5, set: false });
    });
    it('setPrevisLength (the play-bar Length AND the AD) saves, reads back, takes 20–30 s', async () => {
        const r = setPrevisLength('shot-a', 30);
        expect(row().previsLengthS).toBe(30);
        expect(r.words).toContain('The previs is now 30 s.');
        expect(printInputsOf('scene-1', 'l1').times).toHaveLength(30 * 24);
        expect(() => setPrevisLength('shot-a', 0)).toThrow(/half a second/);
        const out = await tool('setPrevisLength').run({ shot: 'shot-a', seconds: 12 });
        expect(out.ok).toBe(true);
        expect(row().previsLengthS).toBe(12);
        const v = await CONFIRMS.setPrevisLength({ shot: 'shot-a', seconds: 12 }, out, {} as never);
        expect(v.ok).toBe(true);
    });
});

describe('2 · the clip length: linked, not locked', () => {
    it('follows the previs while nobody set it — then each keeps its own, both ways', () => {
        setPrevisLength('shot-a', 8);
        expect(seg('seg-1').duration).toBe(8);
        expect(seg('seg-1').durationAuto).not.toBe(false);

        const c = setClipLength('seg-1', 10); // the director's clip length
        expect(seg('seg-1')).toMatchObject({ duration: 10, durationAuto: false });
        expect(row().previsLengthS).toBe(8); // the clip never moves the previs
        expect(c.note).toBe('Previs is 8 s · clip is 10 s — the model makes up the last 2 s.');

        setPrevisLength('shot-a', 6);
        expect(seg('seg-1').duration).toBe(10); // the previs never moves a chosen clip
        expect(seg('seg-2').duration).toBe(6); // …but still moves one that follows
        expect(clipLengthsOf('seg-1')?.words).toContain('clip 10 s (set), previs 6 s');
    });
    it('a picked previs take\'s length wins for a following clip; a made shot never moves', () => {
        useSegments.setState({ segments: [shot('seg-1'), shot('seg-3', { clipId: 'clip-x' })] } as never);
        useProjectStore.getState().updateShotRow('shot-a', { previsLengthS: 8, previsTakes: [{ n: 1, lengthS: 7.5 }], previsPicked: 1 } as never);
        followPrevisLength('shot-a');
        expect(seg('seg-1').duration).toBe(7.5);
        expect(seg('seg-3').duration).toBe(4);
    });
    it('the note, both ways; none when equal', () => {
        expect(lengthsNote(8, 6)).toBe('Previs is 8 s · clip is 6 s — the previs\'s last 2 s are not used.');
        expect(lengthsNote(8, 8)).toBeNull();
    });
});

describe('3 · one door for the clip length', () => {
    it('the AD\'s setShotFormat seconds writes the same fields as the Duration picker (setClipLength)', async () => {
        const out = await tool('setShotFormat').run({ segmentId: 'seg-1', seconds: 9 });
        expect(out.ok).toBe(true);
        setClipLength('seg-2', 9);
        const pick = (s: Segment) => ({ duration: s.duration, durationAuto: s.durationAuto });
        expect(pick(seg('seg-1'))).toEqual(pick(seg('seg-2')));
        expect(seg('seg-1').durationAuto).toBe(false);
        expect(row().previsLengthS).toBeUndefined(); // neither door touches the storyboard shot
        expect(row().durationSeconds).toBe(4);
    });
    it('the picker and the AD call setClipLength; updateMotion finds no row by position and writes no row seconds', () => {
        const ss = readFileSync('src/components/vpb/SegmentSettings.tsx', 'utf8');
        const picker = ss.slice(ss.indexOf('export function DurationPicker'), ss.indexOf('export function LengthsNote'));
        expect(picker).toContain('setClipLength(seg.id');
        expect(picker).not.toContain('durationAuto: false');
        const ad = readFileSync('src/lib/assistant-director/ad-muybridge-tools.ts', 'utf8');
        expect(ad).toContain('setClipLength(segmentId, clipSeconds)');
        const mp = readFileSync('src/components/vpb/MuybridgePanel.tsx', 'utf8');
        const um = mp.slice(mp.indexOf('const updateMotion = useCallback'), mp.indexOf('// ─── Video Generation'));
        expect(um).not.toMatch(/shotRows\[shotIndex\]/);
        expect(um).not.toMatch(/durationSeconds:/);
    });
});

describe('4 · a step past the previs end is said loudly', () => {
    it('Maya\'s step at 3.0 s on a 3 s previs — the room, the AD, and shortening all say it', async () => {
        setPrevisLength('shot-a', 3);
        addPersonStep('scene-1', 'l1', 'char-maya', 3, { movementId: 'ual:Sitting_Idle_Loop' });
        const w = stepsPastLengthOf('scene-1', 'l1');
        expect(w).toHaveLength(1);
        expect(w[0]).toMatch(/^Maya's .+ step at 3\.0 s is at the very end of a 3 s previs — it won't be seen\. Make the previs longer\?$/);

        const out = await tool('addPersonStep').run({ scene: 'scene-1', shot: 'shot-a', character: 'Maya', at: 5, action: 'stand' });
        expect(out.message).toContain('the previs is only 3 s long');
        expect(out.message).toContain('won\'t be seen');

        setPrevisLength('shot-a', 10);
        expect(stepsPastLengthOf('scene-1', 'l1')).toEqual([]);
        addPersonStep('scene-1', 'l1', 'char-maya', 6, { movementId: 'ual:Sitting_Idle_Loop' });
        const r = setPrevisLength('shot-a', 4); // shortened below a step
        expect(r.warnings.join(' ')).toMatch(/step at 6\.0 s is after the end of a 4 s previs/);
        expect(r.words).toContain('Make the previs longer?');
    });
});
