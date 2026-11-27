/* t_a57584dd — the shot list reads the margin line: a shot row's script link (sourceLineIds + scriptSpans)
   FOLLOWS its Coverage margin line. Film Rule −1 at the line edges: a line never starts or ends on a heading,
   transition, character cue or parenthetical — it snaps to the nearest action/dialogue line inside its range. */
import { describe, it, expect, beforeEach } from 'vitest';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { anchorsFromDrag, lineLinkSync, seedFromShots, shotScriptLines } from '@/lib/coverage';
import { linkShotList } from '@/lib/shot-script-link';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { openSceneCoverage, readSceneCoverage, drawLine, resizeLine } from '@/components/coverage/coverage-actions';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. DINER - NIGHT' },
    { id: 'a1', type: 'action', text: 'Maya slides into the booth. Sal wipes the counter.' },
    { id: 'c1', type: 'character', text: 'SAL' },
    { id: 'd1', type: 'dialogue', text: 'You came back.' },
    { id: 'c2', type: 'character', text: 'MAYA' },
    { id: 'p2', type: 'parenthetical', text: '(quiet)' },
    { id: 'd2', type: 'dialogue', text: 'Not anymore.' },
    { id: 'a2', type: 'action', text: 'Sal looks away.' },
    { id: 't1', type: 'transition', text: 'CUT TO:' },
];
const at = (lineId: string, sentenceIndex = 0) => ({ lineId, sentenceIndex });

/** Maya's diner: 1D = the engine's row for Maya's line (its OWN chopped link c2–d2), but its margin line was
 *  dragged to run c2 → a2. 1X = a shot with no margin line (its link must stay as it is). */
function diner(): Project {
    const p = createProject('Maya');
    const s = createScene('INT. DINER - NIGHT', 0);
    s.id = 'scene-m';
    p.scenes = [s];
    p.shotRows = [
        createShotRow('scene-m', 0, '@MAYA: "Not anymore."', { id: 'shot-d', shotFraming: 'MS', sourceLineIds: ['c2', 'p2', 'd2'] }),
        createShotRow('scene-m', 1, 'Sal at the counter', { id: 'shot-x', shotFraming: 'WS', sourceLineIds: ['a1'] }),
    ];
    const seeded = seedFromShots(p, 'scene-m');   // a real (empty) floor plan; the margin is set by hand below
    p.coverage = { 'scene-m': {
        ...seeded,
        setups: [
            { id: 'setup-shot-d', label: '', x: 0, y: 0, aim: { x: 0, y: 1 }, subjectIds: [], lineIds: ['c2', 'p2', 'd2', 'a2'], order: 1 },
        ],
        lines: [
            { id: 'line-d', sceneId: 'scene-m', setupId: 'setup-shot-d', start: at('c2'), end: at('a2'), status: 'approved', shotId: 'shot-d' },
        ],
    } };
    return p;
}

const project = () => useProjectStore.getState().project!;
const row = (id: string) => project().shotRows.find((r) => r.id === id)!;
const lineOf = (id: string) => readSceneCoverage('scene-m')!.lines.find((l) => l.id === id)!;
const spanIds = (id: string) => (row(id).scriptSpans ?? []).map((s) => s.lineId);

function useProject(p: Project) {
    useProjectStore.setState({ project: p });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Maya', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
}

beforeEach(() => {
    useProject(diner());
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

describe('Film Rule −1 at the line edges', () => {
    it('a line from the heading to the transition starts on the first action line and ends on the last filmable one', () => {
        expect(anchorsFromDrag('h1', 't1', LINES)).toEqual({ start: at('a1'), end: at('a2') });
        // a cue / parenthetical edge snaps INSIDE the range to the nearest action or dialogue
        expect(anchorsFromDrag('c1', 'c2', LINES)).toEqual({ start: at('d1'), end: at('d1') });
    });
    it('a range with nothing a camera can see is refused loudly (never a heading shot)', () => {
        expect(() => anchorsFromDrag('h1', 'h1', LINES)).toThrow(/camera can see/);
        expect(() => anchorsFromDrag('c2', 'p2', LINES)).toThrow(/camera can see/);
    });
    it('drawing from the heading to the end: the saved line starts on the first action line, never the heading', () => {
        const { line } = drawLine({ sceneId: 'scene-m', fromLineId: 'h1', toLineId: 't1', size: 'WS' });
        expect(line.start.lineId).toBe('a1');
        expect(line.end.lineId).toBe('a2');
        expect(row(line.shotId!).sourceLineIds).toEqual(['a1', 'c1', 'd1', 'c2', 'p2', 'd2', 'a2']);
    });
});

describe('the shot row follows its margin line', () => {
    it('migration on open: 1D\'s chopped link is re-synced from its line (snapped off the cue); 1X (no line) is untouched', () => {
        openSceneCoverage('scene-m');
        expect(lineOf('line-d').start.lineId).toBe('d2');          // Rule −1: off MAYA's cue + parenthetical
        expect(row('shot-d').sourceLineIds).toEqual(['d2', 'a2']);
        expect(spanIds('shot-d')).toEqual(['d2', 'a2']);
        expect(row('shot-x').sourceLineIds).toEqual(['a1']);
        expect(row('shot-x').scriptSpans).toBeUndefined();
    });
    it('dragging line 1D\'s start up to Sal\'s line: row 1D now starts at Sal\'s dialogue line (ONE undo step)', () => {
        openSceneCoverage('scene-m');
        resizeLine('scene-m', 'line-d', 'd1', 'start');
        expect(lineOf('line-d').start.lineId).toBe('d1');
        expect(lineOf('line-d').end.lineId).toBe('a2');
        expect(row('shot-d').sourceLineIds).toEqual(['d1', 'c2', 'p2', 'd2', 'a2']);
        expect(spanIds('shot-d')[0]).toBe('d1');
        expect(undoCoverage().ok).toBe(true);
        expect(lineOf('line-d').start.lineId).toBe('d2');
        expect(row('shot-d').sourceLineIds).toEqual(['d2', 'a2']);
    });
    it('dragging the end tick re-syncs too', () => {
        openSceneCoverage('scene-m');
        resizeLine('scene-m', 'line-d', 'd2');
        expect(row('shot-d').sourceLineIds).toEqual(['d2']);
    });
    it('a new line → a new row linked to EVERY script line between its ends, and its row is not "not in script"', () => {
        const { line } = drawLine({ sceneId: 'scene-m', fromLineId: 'a1', toLineId: 'd1', size: 'MS' });
        const r = row(line.shotId!);
        expect(r.sourceLineIds).toEqual(['a1', 'c1', 'd1']);
        expect((r.scriptSpans ?? []).map((s) => s.lineId)).toEqual(['a1', 'c1', 'd1']);
        // the shared shot ↔ script link finds its words (the hover highlight = the line)
        const links = linkShotList(project().scenes, project().shotRows, LINES);
        expect(links.spans.get(r.id)?.map((s) => s.lineId)).toEqual(['a1', 'c1', 'd1']);
        expect(links.unlinked.has(r.id)).toBe(false);
        // the shot list row: "not in script" shows only when this link is null; its words = the line's words
        const resolved = links.spans.get(r.id);
        expect(resolved).not.toBeNull();
        const words = (resolved ?? []).map((s) => LINES.find((l) => l.id === s.lineId)!.text.slice(s.start, s.end));
        expect(words).toEqual(['Maya slides into the booth. Sal wipes the counter.', 'SAL', 'You came back.']);
    });
});

describe('pure migration (lineLinkSync)', () => {
    const cov = () => diner().coverage!['scene-m'];
    it('a row whose link disagrees with its line is re-synced; a row with no line is untouched; a synced row = no change', () => {
        const sync = lineLinkSync(cov(), diner().shotRows, LINES);
        expect(sync.lineEnds).toEqual([{ lineId: 'line-d', start: at('d2'), end: at('a2') }]);
        expect(sync.rows.map((x) => x.shotId)).toEqual(['shot-d']);
        expect(sync.rows[0].sourceLineIds).toEqual(['d2', 'a2']);
        expect(sync.rows[0].scriptSpans).toEqual([
            { lineId: 'd2', start: 0, end: 12, quote: 'Not anymore.' },
            { lineId: 'a2', start: 0, end: 15, quote: 'Sal looks away.' },
        ]);
        // applied → nothing left to sync (runs once)
        const c = cov();
        c.lines[0] = { ...c.lines[0], ...sync.lineEnds[0] };
        const rows = diner().shotRows.map((r) => (r.id === 'shot-d' ? { ...r, sourceLineIds: sync.rows[0].sourceLineIds, scriptSpans: sync.rows[0].scriptSpans } : r));
        expect(lineLinkSync(c, rows, LINES)).toEqual({ lineEnds: [], rows: [] });
    });
    it('a partial action line links only the sentences the line covers', () => {
        const c = cov();
        c.lines[0] = { ...c.lines[0], start: at('a1', 1), end: at('a1', 1) };
        const sync = lineLinkSync(c, diner().shotRows, LINES);
        expect(sync.rows[0].scriptSpans).toEqual([{ lineId: 'a1', start: 28, end: 50, quote: 'Sal wipes the counter.' }]);
    });
    it('a line with nothing filmable inside (heading only) is left alone, never relinked to the heading', () => {
        const c = cov();
        c.lines[0] = { ...c.lines[0], start: at('h1'), end: at('h1') };
        expect(lineLinkSync(c, diner().shotRows, LINES)).toEqual({ lineEnds: [], rows: [] });
    });
    it('an establishing row with no lines covers nothing (no heading fallback)', () => {
        const est = createShotRow('scene-m', 0, 'Establish INT. DINER - NIGHT', { id: 'shot-e', shotFunction: 'establishing' } as never);
        expect(shotScriptLines(est, LINES.map((l) => l.id))).toEqual([]);
    });
});
