/* STEP 1b — reconnect the existing shots, STORE + PAGE part (cards/step1b-reconnect-shots.md; COVERAGE-PLAN.md §1b).
   (b) opening Coverage moves shots off an old scene copy back to the live scene, pictures/Bible links/text intact
   (c) opening Coverage creates 0 shot rows (empty scene, old save with a shot-less margin line)
   (d) a bare Coverage-made shot's Coverage data lands on the real shot
   + no shots → the page says so and points at Write's "Create Shot". */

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
import { createProject, createScene, createShotRow, type Project, type ShotRow } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { SceneCoverage } from '@/lib/coverage';
import { __resetCoverageUndo } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { openSceneCoverage } from '@/components/coverage/coverage-actions';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The orchestra waits.' },
    { id: 'h2', type: 'scene-heading', text: 'EXT. STREET - DAY' },
    { id: 'b1', type: 'action', text: 'Rain.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });

function scene(id: string, heading: string, order = 0) { const s = createScene(heading, order); s.id = id; return s; }
function real(id: string, sceneId: string, order: number, extra: Partial<ShotRow> = {}): ShotRow {
    return createShotRow(sceneId, order, `Real shot ${id}`, {
        id, source: 'auto', characterIds: ['ent-conductor'], locationId: 'ent-hall', propIds: ['ent-podium'],
        subjectDescription: `The conductor (${id})`, media: { imageRef: `media:${id}` } as never, ...extra,
    });
}
function bare(id: string, sceneId: string, order: number, extra: Partial<ShotRow> = {}): ShotRow {
    return createShotRow(sceneId, order, 'Wide on Orchestra', { id, source: 'user', characterIds: ['ent-orchestra'], shotFraming: 'WS', ...extra });
}
const cov = (sceneId: string, lines: SceneCoverage['lines'], extra: Partial<SceneCoverage> = {}): SceneCoverage => ({
    sceneId, floorPlan: { id: 'plan', walls: [], actors: [] }, actorPositions: {},
    setups: lines.map((l, i) => ({ id: l.setupId, label: '', x: 1, y: 2, aim: { x: 0, y: 1 }, subjectIds: [], lineIds: [], order: i })),
    lines, ...extra,
});
const line = (id: string, sceneId: string, shotId: string | undefined, from: string, to: string): SceneCoverage['lines'][number] =>
    ({ id, sceneId, setupId: `setup-${id}`, start: at(from), end: at(to), status: 'approved', ...(shotId ? { shotId } : {}) });

/** Klotho First as found: real shots on an old copy of scene 1 (after the new one), bare Coverage shots on the new. */
function klotho(): Project {
    const p = createProject('Klotho First');
    p.scenes = [scene('scene-new', 'INT. KLOTHO HALL - NIGHT'), scene('scene-street', 'EXT. STREET - DAY', 1), scene('scene-old', 'INT. KLOTHO HALL - NIGHT', 2)];
    p.shotRows = [
        real('r1', 'scene-old', 0, { sourceLineIds: ['h1'] }),
        real('r2', 'scene-old', 1, { sourceLineIds: ['a1'] }),
        real('r3', 'scene-old', 2, { sourceLineIds: ['a2'] }),
        bare('b1', 'scene-new', 0, { sourceLineIds: ['a1'] }),
        bare('b2', 'scene-new', 1),
        real('s1', 'scene-street', 0, { sourceLineIds: ['b1'] }),
    ];
    p.coverage = {
        'scene-new': cov('scene-new', [line('L1', 'scene-new', 'b1', 'a1', 'a1')], {
            cameraMoves: { L1: { start: { x: 1, y: 2 }, end: { x: 3, y: 4 }, path: 'straight' } as never },
        }),
    };
    return p;
}

const project = () => useProjectStore.getState().project!;
const rowsOf = (sceneId: string) => project().shotRows.filter((r) => r.sceneId === sceneId);
const page = (sceneId: string) => {
    const init = useProjectStore.getInitialState();
    const was = init.project;
    Object.assign(init, { project: project() });
    try {
        return renderToStaticMarkup(
            <CoverageWorkspace initialSceneId={sceneId} project={project()} lines={LINES} isHydrated hoveredShotId={null} shotSpans={new Map()} />,
        );
    } finally { Object.assign(init, { project: was }); }
};

beforeEach(() => {
    useProjectStore.setState({ project: klotho() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

describe('(b) opening Coverage repairs Klotho First by id', () => {
    it('the real shots move back to the live scene with their pictures, Bible links and text; the old copy goes', () => {
        openSceneCoverage('scene-new');
        const ids = rowsOf('scene-new').sort((a, b) => a.order - b.order).map((r) => r.id);
        expect(ids).toEqual(['r1', 'r2', 'r3']);                        // order kept
        for (const id of ['r1', 'r2', 'r3']) {
            const r = project().shotRows.find((x) => x.id === id)!;
            expect(r.media?.imageRef).toBe(`media:${id}`);
            expect(r.characterIds).toEqual(['ent-conductor']);
            expect(r.locationId).toBe('ent-hall');
            expect(r.subjectDescription).toBe(`The conductor (${id})`);
        }
        expect(project().scenes.map((s) => s.id)).toEqual(['scene-new', 'scene-street']);
    });
    it('a second open changes nothing', () => {
        openSceneCoverage('scene-new');
        const once = project();
        openSceneCoverage('scene-new');
        expect(project().shotRows).toEqual(once.shotRows);
        expect(project().scenes).toEqual(once.scenes);
    });
});

describe('(d) the bare shot\'s Coverage data lands on the real shot', () => {
    it('margin line + camera move now belong to r2 (same script line); the bare rows are gone', () => {
        openSceneCoverage('scene-new');
        const c = project().coverage!['scene-new'];
        expect(c.lines.find((l) => l.id === 'L1')!.shotId).toBe('r2');
        expect(c.cameraMoves?.L1).toBeTruthy();
        expect(project().shotRows.some((r) => r.id === 'b1' || r.id === 'b2')).toBe(false);
    });
});

describe('(c) opening Coverage creates 0 shot rows', () => {
    it('a scene with no shots and no coverage: open adds no row', () => {
        const p = project();
        p.scenes.push(scene('scene-empty', 'INT. KLOTHO HALL - NIGHT', 3));
        useProjectStore.setState({ project: { ...p, shotRows: [], coverage: {} } });
        const before = project().shotRows.length;
        openSceneCoverage('scene-street');
        openSceneCoverage('scene-new');
        expect(project().shotRows.length).toBe(before);
    });
    it('an old save with a margin line that has no shot: open still adds no row', () => {
        const p = project();
        p.shotRows = [real('r1', 'scene-new', 0, { sourceLineIds: ['a1'] })];
        p.scenes = p.scenes.filter((s) => s.id !== 'scene-old');
        p.coverage = { 'scene-new': cov('scene-new', [line('L1', 'scene-new', 'r1', 'a1', 'a1'), line('L9', 'scene-new', undefined, 'a2', 'a2')]) };
        useProjectStore.setState({ project: { ...p } });
        openSceneCoverage('scene-new');
        expect(project().shotRows.map((r) => r.id)).toEqual(['r1']);
    });
});

describe('no shots → Coverage says so and points at Write\'s Create Shot', () => {
    it('the street has no shots: the page says so', () => {
        const p = project();
        useProjectStore.setState({ project: { ...p, shotRows: p.shotRows.filter((r) => r.sceneId !== 'scene-street') } });
        const html = page('scene-street');
        expect(html).toContain('data-coverage-no-shots');
        expect(html).toContain('No shots in this scene yet');
        expect(html).toContain('Create Shot');
    });
    it('a scene with shots does not show it', () => {
        expect(page('scene-street')).not.toContain('data-coverage-no-shots');
    });
});
