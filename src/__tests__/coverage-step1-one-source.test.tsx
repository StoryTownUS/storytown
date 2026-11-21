/* STEP 1 — one source of truth (COVERAGE-PLAN.md §1b, §3, §4; cards/step1-one-source.md).
   The shot list (project.shotRows) is the boss for a shot's name, order, size and lens. Coverage keeps no copy:
   (a) a Coverage shot shows exactly the shot list's name (getShotLabel / formatShotLabel — no new naming)
   (b) changing the size in Coverage writes the shot row's shotFraming; the Storyboard card reads that value
   (c) a shot with no size shows "no size yet" — no 'MCU' is ever invented
   (d) saved coverage keeps its cameras, moves, who-is-in-frame and links by id; only the copies go */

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
import { formatShotLabel, getShotLabel } from '@/lib/shot-label';
import {
    hasShotCopies, linesWithoutShot, NO_SIZE_YET, seedFromShots, shotListNames, sizeLabel, withShotList,
    type SceneCoverage,
} from '@/lib/coverage';
import { coverageForShot, coverageSetupLabel } from '@/lib/coverage/prompt-bridge';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import {
    coverScene, drawLine, openSceneCoverage, readSceneCoverage, setLineSize,
} from '@/components/coverage/coverage-actions';
import { setCoverageLineSize } from '@/lib/assistant-director/ad-coverage-tools';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });

/** An OLD save (before STEP 1): copied names ("4M"-style, from the project's scene number), sizes and lens on
 *  the setups and lines, plus real Coverage work — camera spots, a move, who is in frame, a link. */
function oldSave(): SceneCoverage {
    return {
        sceneId: 'scene-k',
        floorPlan: { id: 'plan-k', walls: [], actors: [] },
        actorPositions: { conductor: { id: 'conductor', name: 'Conductor', x: 20, y: 13.5, facingDeg: -90 } },
        setups: [
            { id: 'setup-a', label: '4A', framing: 'MCU', lens: '35mm', x: 20, y: 30, aim: { x: 20, y: 13 }, subjectIds: ['conductor'], lineIds: ['a1'], order: 1 },
            { id: 'setup-b', label: '4M', framing: 'MCU', lens: '35mm', x: 12, y: 9, aim: { x: 20, y: 13 }, subjectIds: [], lineIds: ['a2'], order: 2 },
            { id: 'setup-c', label: '4D', framing: 'MS', lens: 'none', x: 30, y: 9, aim: { x: 20, y: 13 }, subjectIds: ['conductor'], lineIds: ['d1'], order: 3 },
        ],
        lines: [
            { id: 'line-a', sceneId: 'scene-k', setupId: 'setup-a', size: 'MCU', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-a' },
            { id: 'line-b', sceneId: 'scene-k', setupId: 'setup-b', size: 'MCU', start: at('a2'), end: at('a2'), status: 'approved', shotId: 'shot-b' },
            // a margin line with no shot row (the old "extra box at the bottom")
            { id: 'line-c', sceneId: 'scene-k', setupId: 'setup-c', size: 'MS', start: at('d1'), end: at('d1'), status: 'proposed' },
        ],
        cameraMoves: {
            'line-b': { start: { x: 12, y: 9, aim: { x: 20, y: 13 } }, end: { x: 16, y: 11, aim: { x: 20, y: 13 } }, path: 'straight' },
            'line-c': { start: { x: 16, y: 11, aim: { x: 20, y: 13 } }, end: { x: 30, y: 9, aim: { x: 20, y: 13 } }, path: 'straight', chainFrom: 'line-b' },
        },
    } as SceneCoverage;
}

/** Klotho: the project has 4 scenes, but only the hall is in the script → the shot list calls it Sc.1 (1A, 1B…). */
function klotho(): Project {
    const p = createProject('Klotho');
    p.scenes = ['EXT. ROAD - DAY', 'INT. CAR - DAY', 'EXT. GATE - NIGHT', 'INT. KLOTHO HALL - NIGHT'].map((h, i) => {
        const s = createScene(h, i);
        s.id = i === 3 ? 'scene-k' : `scene-${i}`;
        return s;
    });
    p.scenes[3].characterIds = ['conductor'];
    p.bibleEntities = [{ id: 'conductor', name: 'Conductor', type: 'character' } as never];
    p.shotRows = [
        // array position ≠ shot order (identity by id; order by `order`)
        createShotRow('scene-k', 1, 'The horns', { id: 'shot-b', shotFraming: 'CU', focalLength: '85mm', sourceLineIds: ['a2'] }),
        createShotRow('scene-k', 0, 'The conductor', { id: 'shot-a', shotFraming: 'WS', focalLength: '24mm', sourceLineIds: ['a1'] }),
    ];
    p.coverage = { 'scene-k': oldSave() };
    return p;
}

const project = () => useProjectStore.getState().project!;
const row = (id: string) => project().shotRows.find((r) => r.id === id)!;
const page = () => {
    const init = useProjectStore.getInitialState();
    const was = init.project;
    Object.assign(init, { project: project() });
    try {
        return renderToStaticMarkup(
            <CoverageWorkspace initialSceneId="scene-k" project={project()} lines={LINES} isHydrated hoveredShotId={null} shotSpans={new Map()} />,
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

describe('(a) names: exactly the shot list\'s', () => {
    it('Klotho\'s hall is Sc.1 in the shot list → 1A, 1B (never 4A / 4M); one name per shot', () => {
        const cov = readSceneCoverage('scene-k')!;
        const nameOf = (lineId: string) => cov.setups.find((s) => s.id === cov.lines.find((l) => l.id === lineId)!.setupId)!.label;
        expect(nameOf('line-a')).toBe(formatShotLabel(1, 0));        // 1A — what ShotListPanel shows (Sc.1)
        expect(nameOf('line-b')).toBe('1B');
        const html = page();
        expect(html).not.toMatch(/>4[A-Z]</);
        expect(html).toContain('>1A<');
        expect(html).toContain('>1B<');
    });
    it('when the project\'s scene order and the script agree, the name IS getShotLabel\'s', () => {
        const p = project();
        p.scenes = [p.scenes[3]];                                   // only the hall → project Sc.1 = script Sc.1
        const names = shotListNames(p.scenes, p.shotRows, LINES);
        for (const r of p.shotRows) expect(names.get(r.id)).toBe(getShotLabel(r, p.scenes, p.shotRows));
        // a scene not in the script keeps getShotLabel's name too
        const off = shotListNames(p.scenes, p.shotRows, []);
        for (const r of p.shotRows) expect(off.get(r.id)).toBe(getShotLabel(r, p.scenes, p.shotRows));
    });
    it('past 26 shots too (1AA…): same names as formatShotLabel, in a scene with 30 shots', () => {
        const p = project();
        p.scenes = [p.scenes[3]];
        p.shotRows = Array.from({ length: 30 }, (_, i) => createShotRow('scene-k', 29 - i, `s${i}`, { id: `x${i}` }));
        const names = shotListNames(p.scenes, p.shotRows, LINES);
        for (const r of p.shotRows) expect(names.get(r.id)).toBe(formatShotLabel(1, r.order));
    });
    it('a hand-drawn line IS a shot: it gets a shot row and the next shot-list name (no "setup label")', () => {
        openSceneCoverage('scene-k');
        const { line, setupLabel } = drawLine({ sceneId: 'scene-k', fromLineId: 'c1', toLineId: 'd1', size: 'close' });
        // H-RT-6 (owner 2026-11-13): drawing a line makes a shot row for THAT line only — shot-less line-c stays as it was
        expect(setupLabel).toBe('1C');
        expect(row(line.shotId!).sourceLineIds).toEqual(['d1']);     // Film Rule −1: the drag from the cue c1 starts on d1
        expect(row(line.shotId!).shotFraming).toBe('CU');
        // a setup made only of shot-less lines keeps its own copies until the director acts on it (STEP 1b) — the rest have none
        const cov = project().coverage!['scene-k'];
        const shotless = new Set(cov.lines.filter((l) => !l.shotId || !row(l.shotId)).map((l) => l.setupId));
        expect(cov.setups.filter((s) => !shotless.has(s.id)).every((s) => s.label === '')).toBe(true);
    });
    it('"Cover this scene" names its new shots the shot list\'s way', () => {
        openSceneCoverage('scene-k');
        const r = coverScene('scene-k');
        for (const l of r.lines) expect(row(l.shotId!)).toBeTruthy();
        for (const n of r.setups) expect(n).toMatch(/^1[A-Z]$/);
    });
});

describe('order: the shot list\'s', () => {
    it('lines come back in shot-list order (shot-a order 0 first, though it is second in the array)', () => {
        const cov = readSceneCoverage('scene-k')!;
        expect(cov.lines.map((l) => l.id).slice(0, 2)).toEqual(['line-a', 'line-b']);
        const p = project();
        p.shotRows.find((r) => r.id === 'shot-a')!.order = 5;      // move 1A after 1B in the shot list
        const again = withShotList(p.coverage!['scene-k'], p.shotRows, shotListNames(p.scenes, p.shotRows, LINES));
        expect(again.lines.map((l) => l.id).slice(0, 2)).toEqual(['line-b', 'line-a']);
        expect(again.setups.find((s) => s.id === 'setup-b')!.label).toBe('1A');
    });
});

describe('(b) size: ONE value — the shot row\'s', () => {
    it('reads the shot row (CU), never the old copy (MCU)', () => {
        const cov = readSceneCoverage('scene-k')!;
        expect(cov.lines.find((l) => l.id === 'line-b')!.size).toBe('CU');
        expect(cov.setups.find((s) => s.id === 'setup-b')!.framing).toBe('CU');
        expect(cov.setups.find((s) => s.id === 'setup-b')!.lens).toBe('85mm');
    });
    it('changing the size in Coverage writes shotFraming; the Storyboard card reads the same value; ONE Ctrl+Z', () => {
        openSceneCoverage('scene-k');
        __resetCoverageUndo();
        setLineSize('scene-k', 'line-b', 'wide');
        expect(row('shot-b').shotFraming).toBe('WS');
        expect(readSceneCoverage('scene-k')!.lines.find((l) => l.id === 'line-b')!.size).toBe('WS');
        expect(project().coverage!['scene-k'].lines.find((l) => l.id === 'line-b')!.size).toBeUndefined();
        const p = project();
        const card = coverageSetupLabel(coverageForShot(p, 'shot-b', LINES.map((l) => l.id)), p.coverage, 'shot-b', row('shot-b').shotFraming)!;
        expect(card.text).toBe('Wide');
        expect(card.text).not.toMatch(/\d[A-Z]/);                   // no second name on the card (the "1M + 4M" bug)
        expect(undoCoverage().ok).toBe(true);
        expect(row('shot-b').shotFraming).toBe('CU');
    });
    it('the AD door changes the same shot row', async () => {
        openSceneCoverage('scene-k');
        const r = await setCoverageLineSize.run({ scene: '1', line: '1B', size: 'Medium' });
        expect(r.ok, r.message).toBe(true);
        expect(row('shot-b').shotFraming).toBe('MS');
    });
    it('the side tag, the lined script and the prompt words all read the shot row', () => {
        const html = page();
        expect(html).not.toContain('Medium Close-Up');               // the old 'MCU' copy is never shown
        const p = project();
        const words = coverageForShot(p, 'shot-a', LINES.map((l) => l.id))!;
        expect(words.promptText + words.missingText).not.toMatch(/medium close/i);
    });
});

describe('(c) no size on the shot → "no size yet", never an invented MCU', () => {
    it('seed + show: no default size anywhere', () => {
        const p = project();
        p.coverage = {};
        p.shotRows.find((r) => r.id === 'shot-a')!.shotFraming = undefined;
        const seeded = seedFromShots(p, 'scene-k');
        expect(seeded.lines.every((l) => l.size === undefined)).toBe(true);
        const shown = withShotList(seeded, p.shotRows, shotListNames(p.scenes, p.shotRows, LINES));
        const a = shown.lines.find((l) => l.shotId === 'shot-a')!;
        expect(a.size).toBeUndefined();
        expect(shown.setups.find((s) => s.id === a.setupId)!.framing).toBeUndefined();
        expect(sizeLabel(a.size)).toBe(NO_SIZE_YET);
        expect(coverageSetupLabel({ promptText: '', missingText: '', referenceGroupIds: [], missing: [] }, { 'scene-k': seeded }, 'shot-a', undefined)!.text).toBe('no size yet');
    });
});

describe('(d) old saved coverage keeps its Coverage work by id; only the copies go', () => {
    it('on open: cameras, moves, links, who is in frame stay; labels/sizes/lens are dropped; NO shot row is made (STEP 1b)', () => {
        const before = oldSave();
        expect(hasShotCopies(before)).toBe(true);
        openSceneCoverage('scene-k');
        const saved = project().coverage!['scene-k'];
        // copies go everywhere a shot row holds the truth; the shotless line keeps its size until Write makes its shot
        expect(hasShotCopies({ ...saved, setups: saved.setups.filter((x) => x.id !== 'setup-c'), lines: saved.lines.filter((l) => l.id !== 'line-c') })).toBe(false);
        expect(saved.lines.find((l) => l.id === 'line-c')!.size).toBe('MS');
        const rowsBefore = project().shotRows.length;
        expect(linesWithoutShot(saved, project().shotRows).map((l) => l.id)).toEqual(['line-c']);
        for (const s of before.setups) {
            const now = saved.setups.find((x) => x.id === s.id)!;
            expect([now.x, now.y, now.aim, now.subjectIds, now.lineIds]).toEqual([s.x, s.y, s.aim, s.subjectIds, s.lineIds]);
        }
        expect(saved.lines.map((l) => [l.id, l.setupId, l.status])).toEqual(before.lines.map((l) => [l.id, l.setupId, l.status]));
        expect(saved.cameraMoves).toEqual(before.cameraMoves);
        expect(saved.actorPositions).toEqual(before.actorPositions);
        expect(project().shotRows.length).toBe(rowsBefore);
        expect([row('shot-a').order, row('shot-b').order]).toEqual([0, 1]);
        expect([row('shot-a').shotFraming, row('shot-b').shotFraming]).toEqual(['WS', 'CU']);   // never overwritten by copies
    });
    it('a clean save is left alone (no write on every open)', () => {
        openSceneCoverage('scene-k');
        const p0 = project();
        openSceneCoverage('scene-k');
        expect(project()).toBe(p0);
    });
});
