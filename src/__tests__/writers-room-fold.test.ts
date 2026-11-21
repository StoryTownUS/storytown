/* Writer's Room fold — the owner's real Klotho First (fixtures/klotho-oct25.json).
   How it broke: the Writer's Room (Oct 19) made 3 scenes with story titles and 18 shots (pictures + Bible links)
   tied to NO script line. On Oct 25 the screenplay was imported: one heading "INT. LARGE GLORIOUS SYMPHONY HALL".
   No heading matched, no shot pointed at the script → the shot list made the scene again with 19 bare auto shots.
   Fix (one truth = the shot rows): the Writer's Room shots are found in the script BY THEIR WORDS, tied to those
   lines, moved into the script's scene; the bare auto shots they cover go (their Coverage lines move to them). */

import { describe, it, expect } from 'vitest';
import { createProject, type Project, type ShotRow, type Scene } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { reconnectShots, foldStrandedShots, reconnectWords } from '@/lib/coverage';
import { scriptSceneOrder } from '@/lib/script-scene-order';
import fixture from './fixtures/klotho-oct25.json';

const LIVE = 'sc-1933f425-d1a';
const LINES = fixture.lines as ScreenplayLine[];

function klotho(): Project {
    const p = createProject('Klotho First');
    p.scenes = fixture.scenes.map((s) => ({ ...s, createdAt: 0, updatedAt: 0 }) as unknown as Scene);
    p.shotRows = fixture.shotRows.map((r) => ({ ...r }) as unknown as ShotRow);
    p.coverage = { [LIVE]: { ...(fixture.coverage as never), floorPlan: { id: 'p', walls: [], actors: [] }, setups: [], actorPositions: {} } };
    return p;
}
const wrIds = fixture.shotRows.filter((r) => r.sceneId !== LIVE).map((r) => r.id);
const autoIds = fixture.shotRows.filter((r) => r.sceneId === LIVE).map((r) => r.id);
const byId = (p: Project, id: string) => p.shotRows.find((r) => r.id === id)!;

describe("Writer's Room fold — the Oct 25 import", () => {
    it('the saved project shows the bug: scene 1 holds 19 bare shots, the 18 real ones are "not in the script"', () => {
        const p = klotho();
        const { ordered, orphans } = scriptSceneOrder(p.scenes, LINES);
        expect(ordered.map((o) => o.scene.id)).toEqual([LIVE]);
        expect(orphans).toHaveLength(3);
        expect(p.shotRows.filter((r) => r.sceneId === LIVE).every((r) => !r.media?.imageRef && !r.characterIds?.length)).toBe(true);
    });

    it("reconnect folds every Writer's Room shot into scene 1, with its pictures + Bible links, tied to its script lines", () => {
        const before = klotho();
        const { project: p, report } = reconnectShots(before, LINES);
        const scene1 = p.shotRows.filter((r) => r.sceneId === LIVE);
        for (const id of wrIds) {
            const r = byId(p, id); const was = before.shotRows.find((x) => x.id === id)!;
            expect(r.sceneId).toBe(LIVE);
            expect(r.media?.imageRef).toBe(was.media?.imageRef);
            expect(r.characterIds).toEqual(was.characterIds);
            expect(r.locationId).toBe(was.locationId);
            expect(r.action).toBe(was.action);
        }
        // the old story-title scenes are gone (emptied, nothing of the user's left on them)
        expect(p.scenes.map((s) => s.id)).toEqual([LIVE]);
        expect(report.removedSceneIds).toHaveLength(3);
        // words-matched shots are tied to the right script line
        const lineText = (id: string) => LINES.find((l) => l.id === id)!.text;
        const firstLine = (id: string) => lineText(byId(p, id).sourceLineIds![0]);
        expect(firstLine('sr-4f40941b-ac9')).toMatch(/CLOSE UP ON the conductor.s podium, it is empty/);   // empty podium
        expect(firstLine('sr-40ea228e-3e9')).toMatch(/cellist lets her wand fall/);                       // cellist
        expect(firstLine('sr-23c3f9da-6cc')).toMatch(/trumpets stop/);
        expect(firstLine('sr-c3b987b3-453')).toMatch(/KLOTHEA BIO/);                                       // end card
        // the single-word trap: "violin section and the cellist" shares ONE word with the drums line ("section") and
        // one with the violins line ("violin") — the rarer word wins (shared matcher, lib/script-line-match.ts)
        expect(firstLine('sr-e3ecc732-e47')).toMatch(/^The violins, the Cello/);
        // one truth: no bare auto shot left on a script line a Writer's Room shot covers
        const wrLines = new Set(scene1.filter((r) => wrIds.includes(r.id)).flatMap((r) => r.sourceLineIds ?? []));
        const leftAuto = scene1.filter((r) => autoIds.includes(r.id));
        for (const r of leftAuto) expect((r.sourceLineIds ?? []).some((l) => wrLines.has(l))).toBe(false);
        expect(report.replaced.length).toBe(autoIds.length - leftAuto.length);
        expect(report.replaced.length).toBeGreaterThan(10);
        // order follows the script: 0..n-1, the end card last
        const ordered = [...scene1].sort((a, b) => a.order - b.order);
        expect(ordered.map((r) => r.order)).toEqual(ordered.map((_, i) => i));
        expect(ordered[ordered.length - 1].id).toBe('sr-c3b987b3-453');
        const idx = (id: string) => ordered.findIndex((r) => r.id === id);
        expect(idx('sr-195c1132-9d9')).toBeLessThan(idx('sr-4f40941b-ac9'));   // builds and falls → podium empty
        expect(idx('sr-4f40941b-ac9')).toBeLessThan(idx('sr-ec64edde-5bf'));   // podium empty → conductor returns
    });

    it("Coverage lines that pointed at a removed bare shot now point at the Writer's Room shot on that line", () => {
        const { project: p, report } = reconnectShots(klotho(), LINES);
        const live = new Set(p.shotRows.map((r) => r.id));
        for (const l of p.coverage![LIVE].lines) expect(live.has(l.shotId!)).toBe(true);
        const map = new Map(report.replaced.map((x) => [x.autoId, x.byId]));
        const was = fixture.coverage.lines.find((l) => map.has(l.shotId))!;
        expect(p.coverage![LIVE].lines.find((l) => l.id === was.id)!.shotId).toBe(map.get(was.shotId));
    });

    it('runs once: a second run is the same project (no change)', () => {
        const once = reconnectShots(klotho(), LINES).project;
        expect(reconnectShots(once, LINES).project).toBe(once);
    });

    it('never folds a different film: shots whose words are not in the script stay where they are', () => {
        const p = klotho();
        const other: ScreenplayLine[] = [
            { id: 'x0', type: 'scene-heading', text: 'INT. LARGE GLORIOUS SYMPHONY HALL' },
            { id: 'x1', type: 'action', text: 'A lighthouse keeper climbs the spiral stairs at dawn.' },
            { id: 'x2', type: 'action', text: 'Gulls scream over a grey sea.' },
        ];
        const { project: q, report } = foldStrandedShots(p, other);
        expect(q).toBe(p);
        expect(report.folded).toEqual([]);
    });

    it('the bell names it in film words', () => {
        const { report } = reconnectShots(klotho(), LINES);
        const words = reconnectWords(report, () => 'INT. LARGE GLORIOUS SYMPHONY HALL');
        expect(words).toMatch(/^Moved 18 shots back to INT\. LARGE GLORIOUS SYMPHONY HALL/);
        expect(words).toMatch(/replaced \d+ script-read shots/);
    });
});
