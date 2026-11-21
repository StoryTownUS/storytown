/* t_bf38c5aa — the shot's size follows lens + distance through THE framing action (setShotCamera), in the move's
   own undo step; the camera card has no Size menu; the AD's "make 1C a close-up" walks the camera and reads back. */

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

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { SceneCoverage } from '@/lib/coverage';
import { sizeFromLensAndDistance } from '@/lib/coverage/shot-size';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { readSceneCoverage, moveCamera, moveActor, shotSizeOf, sizeShotByDistance } from '@/components/coverage/coverage-actions';
import { setShotCamera } from '@/components/coverage/camera-actions';
import CameraCard from '@/components/coverage/CameraCard';
import { AD_COVERAGE_TOOLS } from '@/lib/assistant-director/ad-coverage-tools';
import { CONFIRMS, SELF_CHECKED, confirmChange } from '@/lib/assistant-director/ad-change-check';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });

function fixture(placed = true): Project {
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
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s, subjectIds: [...s.subjectIds] })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('a2'), status: 'approved', shotId: 'shot-1' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-2' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('a2'), end: at('a2'), status: 'approved', shotId: 'shot-3' },
        ],
        actorPositions: placed ? Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])) : {},
    };
    p.coverage = { 'scene-1': c };
    return p;
}
function load(p: Project) {
    useProjectStore.setState({ project: p });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo(); __resetUndoOrder(); __resetADSteps();
}
beforeEach(() => load(fixture()));
const sizeOf = (shotId: string) => useProjectStore.getState().project!.shotRows.find((r) => r.id === shotId)!.shotFraming;
const cam = (id: string) => readSceneCoverage('scene-1')!.setups.find((s) => s.id === id)!;

describe('moving saves the size through the framing action, in the SAME undo step', () => {
    it('opening = display only: nothing saved until something moves', () => {
        // 1C: 85mm, 7.4 m from the horns → a Wide (h ≈ 2.1 m) — but the saved CU stays until a move
        expect(shotSizeOf('shot-3')!.now.framing).toBe('WS');
        expect(sizeOf('shot-3')).toBe('CU');
    });
    it('dragging 1C close to the horns makes it a close-up; one Ctrl+Z puts the camera AND the size back', () => {
        // 1.5 m from the horns down the same aim (horns at (13, 4.5), 1C looks at them)
        const c = cam('s1c');
        const d0 = Math.hypot(c.x - 13, c.y - 4.5), k = 1.5 / d0;
        moveCamera('scene-1', 's1c', { x: 13 + (c.x - 13) * k, y: 4.5 + (c.y - 4.5) * k });
        expect(sizeOf('shot-3')).toBe('CU');
        moveCamera('scene-1', 's1c', { x: 13 + (c.x - 13) * (5.5 / d0), y: 4.5 + (c.y - 4.5) * (5.5 / d0) });
        expect(sizeOf('shot-3')).toBe('FS'); // an 85 far away = a full shot
        undoCoverage();
        expect(sizeOf('shot-3')).toBe('CU');
        expect(cam('s1c').x).toBeCloseTo(13 + (c.x - 13) * k, 5);
    });
    // H-RT-4b (owner 2026-11-13): lens and size are SEPARATE fields — a lens write never re-saves the size (it used to: 18mm → EWS).
    it('changing the lens keeps the saved size (the worked-out size is display only)', () => {
        setShotCamera('shot-3', { lens: '18mm' });
        expect(sizeOf('shot-3')).toBe('CU');
        expect(sizeFromLensAndDistance(18, shotSizeOf('shot-3')!.now.distanceM)).toBe('EWS');
    });
    it('moving a person recomputes the size', () => {
        moveActor('scene-1', 'conductor', { x: 20, y: 11.5 }); // 1B 50mm now ≈ 4.7 m from him
        expect(sizeOf('shot-2')).toBe(sizeFromLensAndDistance(50, shotSizeOf('shot-2')!.now.distanceM));
    });
    it('nobody placed → the saved sizes stay (old shots are never wiped)', () => {
        load(fixture(false));
        moveCamera('scene-1', 's1c', { x: 14, y: 6 });
        expect(sizeOf('shot-3')).toBe('CU');
        expect(sizeOf('shot-1')).toBe('WS');
        expect(shotSizeOf('shot-3')).toBeNull();
    });
});

describe('the camera card: no Size menu, one read-only "Size:" line', () => {
    const shot = () => useProjectStore.getState().project!.shotRows.find((r) => r.id === 'shot-3')!;
    it('has no Size select and shows the worked-out words', () => {
        const html = renderToStaticMarkup(<CameraCard shot={shot()} onClose={() => {}} size={shotSizeOf('shot-3')!.words} sees={['Horn Section']} />);
        expect(html).not.toMatch(/aria-label="Size"/);
        expect(html).not.toMatch(/data-camera-row="size"/);
        // owner 2026-11-13: the SAVED size (Close-Up) is the Size line; the lens + distance size is its own small line
        expect(html).toMatch(/Size: Close-Up</);
        expect(html).toMatch(/lens frames it as Wide · 7\.4 m from Horn Section/);
        expect(html).toMatch(/aria-label="Lens"/);
    });
    it('cannot be worked out → the saved size, said plainly', () => {
        const html = renderToStaticMarkup(<CameraCard shot={shot()} onClose={() => {}} />);
        expect(html).toMatch(/Size: Close-Up/);
        expect(html).not.toMatch(/aria-label="Size"/);
    });
});

describe('AD: "make 1C a close-up" walks the camera (same move action) and reads back', () => {
    const tool = (k: string) => AD_COVERAGE_TOOLS.find((x) => x.key === k)!;
    async function ad(k: string, args: Record<string, unknown>) {
        const r = await tool(k).run({ scene: 'scene-1', ...args });
        return confirmChange(k, { scene: 'scene-1', ...args }, r);
    }
    it('moves 1C along its aim to a close-up; the read-back confirms; one Ctrl+Z', async () => {
        const before = cam('s1c');
        const r = await ad('setCoverageLineSize', { line: '1C', size: 'Close-Up' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toMatch(/Checked: the saved camera gives Close-Up/);
        expect(sizeOf('shot-3')).toBe('CU');
        const after = cam('s1c');
        expect(after.x).not.toBeCloseTo(before.x, 3);
        // still looking the same way (slid along its aim)
        const dir = (s: typeof before) => Math.atan2(s.aim.y - s.y, s.aim.x - s.x);
        expect(dir(after)).toBeCloseTo(dir(before), 6);
        undoCoverage();
        expect(cam('s1c').x).toBeCloseTo(before.x, 6);
        expect(sizeOf('shot-3')).toBe('CU');
    });
    it('setShotCamera with a size does the same walk for a blocked shot', async () => {
        const r = await ad('setShotCamera', { shot: '1C', size: 'Full' });
        expect(r.ok, r.message).toBe(true);
        expect(sizeOf('shot-3')).toBe('FS');
        expect(shotSizeOf('shot-3')!.now.framing).toBe('FS');
    });
    it('a room too small says so and names a lens that fits', () => {
        setShotCamera('shot-1', { lens: '200mm' });
        expect(() => sizeShotByDistance('shot-1', 'EWS')).toThrow(/too small.*Try the \d+mm/);
    });
    it('setCoverageLineSize has a read-back (CONFIRMS), not a self-check', () => {
        expect('setCoverageLineSize' in CONFIRMS).toBe(true);
        expect('setCoverageLineSize' in SELF_CHECKED).toBe(false);
        expect(tool('setCoverageLineSize').description).toMatch(/lens \+ how far the camera stands/);
    });
});
