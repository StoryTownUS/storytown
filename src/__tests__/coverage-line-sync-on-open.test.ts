/* t_d1b7e586 — Maya 1F: an ALREADY-covered scene whose saved line starts on the scene heading (and whose row's
   sourceLineIds hold the heading) must be fixed when Coverage opens. Root cause (proven below): the page only
   called openSceneCoverage when the scene had no coverage, carried old copies, or had a line with no row — a
   clean-but-unsynced scene never reached the migration. `coverageNeedsOpen` is now THE page guard. */
import { describe, it, expect, beforeEach } from 'vitest';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { coverageNeedsOpen, hasShotCopies, linesWithoutShot, seedFromShots } from '@/lib/coverage';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { openSceneCoverage, readSceneCoverage } from '@/components/coverage/coverage-actions';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: "INT. ROSIE'S DINER - DAY" },
    { id: 'a1', type: 'action', text: 'Maya slides into the booth.' },
    { id: 'c1', type: 'character', text: 'SAL' },
    { id: 'd1', type: 'dialogue', text: 'You came back.' },
    { id: 'a2', type: 'action', text: 'Sal looks away.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });

/** Maya 1F: a clean save (no copied name/size, every line has its row) whose Wide line starts ON the heading
 *  and whose row links the heading too — exactly what was saved before Film Rule −1. */
function maya(): Project {
    const p = createProject('Maya Test');
    const s = createScene("INT. ROSIE'S DINER - DAY", 0);
    s.id = 'scene-1';
    p.scenes = [s];
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide', { id: 'shot-f', shotFraming: 'WS', sourceLineIds: ['h1', 'a1', 'c1', 'd1', 'a2'] }),
    ];
    const seeded = seedFromShots(p, 'scene-1');
    p.coverage = { 'scene-1': {
        ...seeded,
        setups: [{ id: 'setup-shot-f', label: '', x: 0, y: 0, aim: { x: 0, y: 1 }, subjectIds: [], lineIds: ['h1', 'a1', 'c1', 'd1', 'a2'], order: 0 }],
        lines: [{ id: 'cline-shot-f', sceneId: 'scene-1', setupId: 'setup-shot-f', start: at('h1'), end: at('a2'), status: 'approved', shotId: 'shot-f' }],
    } };
    return p;
}

const project = () => useProjectStore.getState().project!;

beforeEach(() => {
    useProjectStore.setState({ project: maya() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Maya', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

describe('Maya 1F: opening an already-covered scene fixes a line on the heading', () => {
    it('ROOT CAUSE: the old page guard skipped this scene (no copies, every line has a row) — the new guard opens it', () => {
        const saved = maya().coverage!['scene-1'];
        const rows = maya().shotRows;
        // the old guard: `!coverage || hasShotCopies || linesWithoutShot` → false → openSceneCoverage never ran
        expect(hasShotCopies(saved) || linesWithoutShot(saved, rows).length > 0).toBe(false);
        expect(coverageNeedsOpen(saved, rows, LINES)).toBe(true);
        // no script yet (screenplay not loaded) → still the old answer, never a guess
        expect(coverageNeedsOpen(saved, rows, null)).toBe(false);
    });

    it('after openSceneCoverage the line starts on the first action line and the row has no heading id', () => {
        openSceneCoverage('scene-1');
        const line = readSceneCoverage('scene-1')!.lines.find((l) => l.id === 'cline-shot-f')!;
        expect(line.start.lineId).toBe('a1');
        expect(line.end.lineId).toBe('a2');
        const row = project().shotRows.find((r) => r.id === 'shot-f')!;
        expect(row.sourceLineIds).toEqual(['a1', 'c1', 'd1', 'a2']);
        expect(row.sourceLineIds).not.toContain('h1');
        expect((row.scriptSpans ?? []).map((s) => s.lineId)).not.toContain('h1');
        // in step now: the page guard stops asking (no open loop)
        expect(coverageNeedsOpen(project().coverage!['scene-1'], project().shotRows, LINES)).toBe(false);
    });

    it('the fix is an automatic fill, not an undo step', () => {
        openSceneCoverage('scene-1');
        expect(undoCoverage().ok).toBe(false);
        expect(readSceneCoverage('scene-1')!.lines[0].start.lineId).toBe('a1');
    });
});
