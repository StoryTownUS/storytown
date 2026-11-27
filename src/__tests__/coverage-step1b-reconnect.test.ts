/* STEP 1b — reconnect the existing shots (cards/step1b-reconnect-shots.md; COVERAGE-PLAN.md §1b). PURE part.
   (a) a re-read script keeps shots on their scene (same heading → that scene; edited heading in the same place →
       the same scene id), (b) the load repair moves shots off an old copy back to the live scene with their
       pictures/Bible links/text, (d) a bare Coverage-made shot's Coverage data lands on the real shot. */

import { describe, it, expect } from 'vitest';
import { createProject, createScene, createShotRow, type Project, type ShotRow } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { scriptSceneOrder, headingKey } from '@/lib/script-scene-order';
import { assignHeadings, sceneForHeadingAt, reconnectShots, isBareCoverageRow, bareShotPairs, reconnectWords, type SceneCoverage } from '@/lib/coverage';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The orchestra waits.' },
    { id: 'h2', type: 'scene-heading', text: 'EXT. STREET - DAY' },
    { id: 'b1', type: 'action', text: 'Rain.' },
];
const HEADINGS = ['INT. KLOTHO HALL - NIGHT', 'EXT. STREET - DAY'];

function scene(id: string, heading: string, order = 0) { const s = createScene(heading, order); s.id = id; return s; }
function real(id: string, sceneId: string, order: number, extra: Partial<ShotRow> = {}): ShotRow {
    return createShotRow(sceneId, order, `Real shot ${id}`, {
        id, source: 'auto', characterIds: ['ent-conductor', 'ent-orchestra'], locationId: 'ent-hall', propIds: ['ent-podium'],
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
const line = (id: string, sceneId: string, shotId: string, from: string, to: string): SceneCoverage['lines'][number] =>
    ({ id, sceneId, setupId: `setup-${id}`, start: { lineId: from, sentenceIndex: 0 }, end: { lineId: to, sentenceIndex: 0 }, status: 'approved', shotId });

/** Klotho First as the owner found it: the real shots on an OLD copy of scene 1 that comes AFTER the new copy in
 *  project order (so the Storyboard matched the new, empty copy), and Coverage's bare shots on the new copy. */
function klotho(): Project {
    const p = createProject('Klotho First');
    p.scenes = [scene('scene-new', 'INT. KLOTHO HALL - NIGHT'), scene('scene-street', 'EXT. STREET - DAY', 1), scene('scene-old', 'INT. KLOTHO HALL - NIGHT', 2)];
    p.shotRows = [
        real('r1', 'scene-old', 0, { sourceLineIds: ['h1'] }),
        real('r2', 'scene-old', 1, { sourceLineIds: ['a1'] }),
        real('r3', 'scene-old', 2, { sourceLineIds: ['a2'] }),
        bare('b1', 'scene-new', 0, { sourceLineIds: ['a1'] }),          // same lines as r2
        bare('b2', 'scene-new', 1, { sourceLineIds: ['zz-gone'] }),     // no line match → by order (first real left = r1)
        bare('b3', 'scene-new', 2),                                     // nothing points at it → goes
        real('s1', 'scene-street', 0, { sourceLineIds: ['b1'] }),
    ];
    p.coverage = {
        'scene-new': cov('scene-new', [line('L1', 'scene-new', 'b1', 'a1', 'a1'), line('L2', 'scene-new', 'b2', 'h1', 'h1')], {
            cameraMoves: { L1: { start: { x: 1, y: 2 }, end: { x: 3, y: 4 }, path: 'straight' } as never },
            playsBySceneLine: { a1: 'b1' },
        }),
    };
    return p;
}

describe('STEP 1b (a) — a re-read script keeps shots on their scene', () => {
    it('headingKey: dashes and spacing never make a new scene', () => {
        expect(headingKey('int.  klotho hall – night ')).toBe(headingKey('INT. KLOTHO HALL - NIGHT'));
        expect(headingKey('EXT. STREET—DAY')).toBe(headingKey('EXT. STREET - DAY'));
        const p = createProject('x');
        p.scenes = [scene('s1', 'INT. KLOTHO HALL – NIGHT')];
        const lines: ScreenplayLine[] = [{ id: 'h', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' }];
        expect(scriptSceneOrder(p.scenes, lines).orphans).toEqual([]);
    });

    it('same heading → the existing scene id (no new copy)', () => {
        const p = klotho();
        expect(sceneForHeadingAt(p.scenes, p.shotRows, HEADINGS, 1)).toEqual({ sceneId: 'scene-street', rename: false });
    });

    it('an edited heading in the same place keeps its scene id (shots stay on it)', () => {
        const p = createProject('x');
        p.scenes = [scene('s-a', 'INT. KLOTHO HALL - NIGHT'), scene('s-b', 'EXT. STREET - DAY', 1), scene('s-c', 'INT. CAR - NIGHT', 2)];
        p.shotRows = [real('x1', 's-b', 0)];
        const edited = ['INT. KLOTHO HALL - NIGHT', 'EXT. AVENUE - DAY', 'INT. CAR - NIGHT'];
        expect(assignHeadings(p.scenes, p.shotRows, edited)).toEqual(['s-a', 's-b', 's-c']);
        expect(sceneForHeadingAt(p.scenes, p.shotRows, edited, 1)).toEqual({ sceneId: 's-b', rename: true });
    });

    it('a brand-new heading, or two unclear edits in one place, never guesses: null', () => {
        const p = createProject('x');
        p.scenes = [scene('s-a', 'INT. A - DAY'), scene('s-b', 'INT. B - DAY', 1)];
        p.shotRows = [real('x1', 's-b', 0)];
        expect(assignHeadings(p.scenes, p.shotRows, ['INT. A - DAY', 'INT. NEW - DAY', 'INT. B - DAY'])).toEqual(['s-a', null, 's-b']);
        expect(assignHeadings(p.scenes, p.shotRows, ['INT. A - DAY', 'INT. X - DAY', 'INT. Y - DAY'])).toEqual(['s-a', null, null]);
        // a left-over with no shots is not a match either
        expect(assignHeadings([scene('e', 'INT. OLD - DAY')], [], ['INT. RENAMED - DAY'])).toEqual([null]);
    });
});

describe('STEP 1b (b) — the repair moves shots off the old copy, refs and pictures intact', () => {
    it('moves every shot on a same-heading left-over to the live scene, by id, in order, untouched', () => {
        const before = klotho();
        expect(scriptSceneOrder(before.scenes, LINES).orphans.map((s) => s.id)).toEqual(['scene-old']);
        const { project: p, report } = reconnectShots(before, LINES);
        expect(report.moved.map((m) => m.shotId)).toEqual(['r1', 'r2', 'r3']);
        const rows = p.shotRows.filter((r) => r.sceneId === 'scene-new').sort((a, b) => a.order - b.order);
        expect(rows.map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
        expect(rows.map((r) => r.order)).toEqual([0, 1, 2]);
        for (const r of rows) {
            const old = before.shotRows.find((x) => x.id === r.id)!;
            expect({ ...r, sceneId: old.sceneId, order: old.order }).toEqual(old);       // pictures, Bible links, words: same
        }
        expect(r('r2', p).media).toEqual({ imageRef: 'media:r2' });
        expect(r('r2', p).characterIds).toEqual(['ent-conductor', 'ent-orchestra']);
        // the emptied copy is gone; nothing is "not in the script anymore"
        expect(p.scenes.map((s) => s.id)).toEqual(['scene-new', 'scene-street']);
        expect(scriptSceneOrder(p.scenes, LINES).orphans).toEqual([]);
        // other scenes untouched
        expect(r('s1', p)).toBe(before.shotRows.find((x) => x.id === 's1'));
        expect(before.shotRows.find((x) => x.id === 'r1')!.sceneId).toBe('scene-old');   // input not mutated
    });

    it('runs once: a second run changes nothing (same object)', () => {
        const once = reconnectShots(klotho(), LINES).project;
        expect(reconnectShots(once, LINES).project).toBe(once);
    });

    it('no script = no repair; a left-over with a heading no longer in the script stays', () => {
        const p = klotho();
        expect(reconnectShots(p, []).project).toBe(p);
        const q = createProject('x');
        q.scenes = [scene('s-a', 'INT. KLOTHO HALL - NIGHT'), scene('s-gone', 'INT. CUT SCENE - DAY', 1)];
        q.shotRows = [real('g1', 's-gone', 0)];
        expect(reconnectShots(q, LINES).project).toBe(q);
    });

    it("a left-over's Coverage moves with it when the live scene has none", () => {
        const q = createProject('x');
        q.scenes = [scene('s-new', 'INT. KLOTHO HALL - NIGHT'), scene('s-old', 'INT. KLOTHO HALL - NIGHT', 1)];
        q.shotRows = [real('g1', 's-old', 0, { sourceLineIds: ['a1'] })];
        q.coverage = { 's-old': cov('s-old', [line('K1', 's-old', 'g1', 'a1', 'a1')]) };
        const { project: p } = reconnectShots(q, LINES);
        expect(Object.keys(p.coverage ?? {})).toEqual(['s-new']);
        expect(p.coverage!['s-new'].sceneId).toBe('s-new');
        expect(p.coverage!['s-new'].lines.map((l) => [l.id, l.sceneId, l.shotId])).toEqual([['K1', 's-new', 'g1']]);
    });

    it('says what it did in film words', () => {
        const { report } = reconnectShots(klotho(), LINES);
        expect(reconnectWords(report, () => 'INT. KLOTHO HALL - NIGHT'))
            .toBe('Moved 3 shots back to INT. KLOTHO HALL - NIGHT; joined 3 extra shots into the real ones.');
    });
});

describe('STEP 1b (d) — a bare shot\'s Coverage data lands on the real shot', () => {
    it('knows a bare Coverage-made row from a real one', () => {
        expect(isBareCoverageRow(bare('b', 's', 0))).toBe(true);
        expect(isBareCoverageRow(bare('b', 's', 0, { action: 'Medium Close-Up' }))).toBe(true);
        expect(isBareCoverageRow(bare('b', 's', 0, { action: 'Shot' }))).toBe(true);
        expect(isBareCoverageRow(bare('b', 's', 0, { media: { imageRef: 'm' } as never }))).toBe(false);
        expect(isBareCoverageRow(bare('b', 's', 0, { prompt: 'a hall' }))).toBe(false);
        expect(isBareCoverageRow(bare('b', 's', 0, { action: 'The conductor raises the baton' }))).toBe(false);
        expect(isBareCoverageRow(real('r', 's', 0))).toBe(false);
        expect(isBareCoverageRow(bare('b', 's', 0, { source: 'auto' }))).toBe(false);
    });

    it('pairs by the same script lines, then by order', () => {
        const p = reconnectShots(klotho(), []).project; // nothing moved: build the joined scene by hand
        const rows = [...p.shotRows.filter((x) => x.sceneId === 'scene-old').map((x) => ({ ...x, sceneId: 'scene-new' })), ...p.shotRows.filter((x) => x.sceneId === 'scene-new').map((x) => ({ ...x, order: x.order + 10 }))];
        expect(bareShotPairs(rows, 'scene-new', ['h1', 'a1', 'a2'])).toEqual([
            { bareId: 'b1', realId: 'r2' }, { bareId: 'b2', realId: 'r1' }, { bareId: 'b3', realId: 'r3' },
        ]);
    });

    it('moves the margin lines, camera moves to the real shot (old Plays picks left as-is, ignored); no bare row is left', () => {
        const { project: p, report } = reconnectShots(klotho(), LINES);
        expect(report.merged).toEqual([{ bareId: 'b1', realId: 'r2' }, { bareId: 'b2', realId: 'r1' }, { bareId: 'b3', realId: 'r3' }]);
        const c = p.coverage!['scene-new'];
        expect(c.lines.map((l) => [l.id, l.shotId])).toEqual([['L1', 'r2'], ['L2', 'r1']]);
        expect(c.cameraMoves?.L1).toEqual({ start: { x: 1, y: 2 }, end: { x: 3, y: 4 }, path: 'straight' });  // by line id: kept
        expect(c.setups.map((s) => [s.id, s.x, s.y])).toEqual([['setup-L1', 1, 2], ['setup-L2', 1, 2]]);   // camera spots kept
        expect(c.playsBySceneLine).toEqual({ a1: 'b1' }); // retired 2026-11-25: an old project still loads, the field is ignored
        expect(p.shotRows.filter(isBareCoverageRow)).toEqual([]);
        expect(p.shotRows.map((x) => x.id).sort()).toEqual(['r1', 'r2', 'r3', 's1']);
    });

    it('a bare shot with no real shot to take it, still used by a line, stays (never lose a line)', () => {
        const q = createProject('x');
        q.scenes = [scene('s-a', 'INT. KLOTHO HALL - NIGHT')];
        q.shotRows = [bare('only', 's-a', 0)];
        q.coverage = { 's-a': cov('s-a', [line('M', 's-a', 'only', 'a1', 'a1')]) };
        expect(reconnectShots(q, LINES).project).toBe(q);
    });
});

function r(id: string, p: Project) { return p.shotRows.find((x) => x.id === id)!; }
