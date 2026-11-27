/* ═══════════════════════════════════════════════════════════════
   LOCK · the AD's Coverage page + the Cinematographer's doors (owner GO 2026-11-25 autopilot, coverage-page)
   1 · The 🎬 panel and the AD tools askCinematographer / useCinematographerPicks call the SAME
       components/cinematographer/cinematographer-actions functions (one action, two doors), read back by id.
   2 · The `coverage` skill page (~/StoryTown/internal/ad-skills/coverage/SKILL.md, copied VERBATIM into ad-skills.ts)
       rides first on every Coverage message, names every Coverage tool by its real key, fits the attach cap.
   No paid calls.
   ═══════════════════════════════════════════════════════════════ */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { useProjectStore } from '@/stores/project-store';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { confirmChange, CONFIRMS, READ_ONLY } from '@/lib/assistant-director/ad-change-check';
import { TARGET_PARAMS } from '@/lib/assistant-director/ad-target-check';
import { getADSkill, openSkillText } from '@/lib/assistant-director/ad-skills';
import { SECTION_SKILLS, skillsToAttach, attachSkills, ATTACH_CAP, SKILL_PAGE_LIMIT } from '@/lib/assistant-director/ad-skill-attach';
import { KNOWN_UNPAGED, PAGES_TO_WRITE } from '@/lib/assistant-director/ad-unpaged-tools';
import { applyCinematographerPicks, cinematographerPlan } from '@/components/cinematographer/cinematographer-actions';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import { useScreenplayStore } from '@/stores/screenplay-store';
import * as B from '@/components/coverage/background-actions';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const P = () => useProjectStore.getState().project!;
const row = (id: string) => P().shotRows.find((r) => r.id === id)!;

function fixture(): Project {
    return {
        id: 'p1', name: 'Cine', bibleEntities: [{ id: 'c1', type: 'character', name: 'Maya', description: '' }],
        scenes: [{ id: 'sc1', order: 0, heading: 'INT. KITCHEN - DAY' }, { id: 'sc2', order: 1, heading: 'EXT. YARD - NIGHT' }],
        shotRows: [
            { id: 'r1', sceneId: 'sc1', order: 0, action: 'Establish the kitchen.', shotFraming: 'CU' },
            { id: 'r2', sceneId: 'sc1', order: 1, action: 'Her eyes move.', shotFraming: 'WS' },
            { id: 'r3', sceneId: 'sc1', order: 2, action: 'Maya slams the cup down.', shotFraming: 'WS', cameraSetBy: 'user' },
            { id: 'r4', sceneId: 'sc2', order: 0, action: 'The yard.' },
        ],
        binAssets: [],
    } as unknown as Project;
}
beforeEach(() => { useProjectStore.setState({ project: fixture() }); });

describe('1 · the Cinematographer: one action, two doors', () => {
    it('the panel calls THE plan and THE "Use ticked" (no copy of the write left in the panel)', () => {
        const panel = src('src/components/cinematographer/CinematographerPanel.tsx');
        expect(panel).toMatch(/cinematographerPlanOf\(rows, bible, sceneId, style\)/);
        expect(panel).toMatch(/applyCinematographerPicks\(sceneId, \[\.\.\.ticked\]\)/);
        expect(panel).not.toMatch(/updateShotRow\(p\.id/);
        expect(panel).not.toMatch(/proposeCoverage\(/);
        const tools = src('src/lib/assistant-director/ad-coverage-doors.ts');
        expect(tools).toMatch(/cinematographerPlan\(sceneId\)/);
        expect(tools).toMatch(/applyCinematographerPicks\(sceneId, picked\.ids\)/);
    });

    it('checked: askCinematographer READ_ONLY, useCinematographerPicks a CONFIRMS read-back; both in the lookup table / area coverage', () => {
        expect(READ_ONLY.has('askCinematographer')).toBe(true);
        expect('useCinematographerPicks' in CONFIRMS).toBe(true);
        expect(TARGET_PARAMS.useCinematographerPicks).toEqual({ scene: 'scene' });
        expect(getADTool('askCinematographer')!.area).toBe('coverage');
        expect(getADTool('useCinematographerPicks')!.area).toBe('coverage');
    });

    it('askCinematographer = the panel\'s proposal, by shot name, and changes nothing', async () => {
        const before = JSON.stringify(P().shotRows);
        const r = await getADTool('askCinematographer')!.run({ scene: 'sc1' });
        expect(r.ok, r.message).toBe(true);
        const { plan } = cinematographerPlan('sc1');
        const d = r.data as { shots: { shot: string; id: string; ticked: boolean; yours: boolean }[] };
        expect(d.shots.map((s) => s.shot)).toEqual(['1A', '1B', '1C']);
        expect(d.shots.map((s) => s.ticked)).toEqual(plan.shots.map((p) => p.ticked));
        expect(d.shots.find((s) => s.shot === '1C')!.yours).toBe(true);
        expect(r.message).toMatch(/^Cinematographer for this scene/);
        expect(r.message).not.toMatch(/\br[1-4]\b/); // names, never ids
        expect(JSON.stringify(P().shotRows)).toBe(before);
    });

    it('useCinematographerPicks with no names = the panel\'s ticked shots; the same write as the button; read back by id', async () => {
        const { plan } = cinematographerPlan('sc1');
        const ticked = plan.shots.filter((p) => p.ticked).map((p) => p.id);
        expect(ticked.length).toBeGreaterThan(0);
        expect(ticked).not.toContain('r3'); // hand-set: never pre-ticked
        const args = { scene: 'sc1' };
        expect(getADTool('useCinematographerPicks')!.destroys!(args)).toBeNull(); // no hand-set shot → no ask
        const r = await getADTool('useCinematographerPicks')!.run(args);
        expect(r.ok, r.message).toBe(true);
        for (const id of ticked) {
            const p = plan.shots.find((x) => x.id === id)!;
            expect(row(id)).toMatchObject({ shotFraming: p.shotFraming, cameraAngle: p.cameraAngle, focalLength: p.focalLength, cameraSetBy: 'cinematographer' });
        }
        const v = await confirmChange('useCinematographerPicks', args, r);
        expect(v.ok, v.message).toBe(true);
        // the button's door gives the same rows
        useProjectStore.setState({ project: fixture() });
        applyCinematographerPicks('sc1', ticked);
        const cam = (id: string) => { const x = row(id); return [x.shotFraming, x.cameraAngle, x.focalLength, x.cameraSetBy]; };
        const viaButton = ticked.map(cam);
        useProjectStore.setState({ project: fixture() });
        await getADTool('useCinematographerPicks')!.run(args);
        expect(ticked.map(cam)).toEqual(viaButton);
    });

    it('a name that is not a shot of this scene is refused with the scene\'s names; nothing changes', async () => {
        const before = JSON.stringify(P().shotRows);
        const r = await getADTool('useCinematographerPicks')!.run({ scene: 'sc1', shots: '1B, 2A' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/"2A" is not a shot of this scene \(its shots: 1A, 1B, 1C\)/);
        expect(JSON.stringify(P().shotRows)).toBe(before);
    });

    it('a hand-set shot ("yours") asks first; the read-back fails when the camera is not saved', async () => {
        const args = { scene: 'sc1', shots: '1C' };
        expect(getADTool('useCinematographerPicks')!.destroys!(args)).toMatch(/Replace the camera you set by hand on 1C/);
        const r = await getADTool('useCinematographerPicks')!.run(args);
        expect(r.ok, r.message).toBe(true);
        useProjectStore.getState().updateShotRow('r3', { cameraSetBy: 'user' });
        const v = await confirmChange('useCinematographerPicks', args, r);
        expect(v.ok).toBe(false);
    });
});

/* ─── 1b · the Floor plan's "Remove area" / "walk N ×" ─── */
describe('1b · background groups on the Floor plan: one action, two doors', () => {
    function hall() {
        const p = createProject('Hall'); p.id = 'p2';
        const s1 = createScene('INT. CONCERT HALL - NIGHT', 0); s1.id = 'scene-1';
        p.scenes = [s1];
        p.bibleEntities = [{ id: 'ent-maestro', name: 'Maestro', type: 'character' }] as never;
        p.shotRows = [createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['h1', 'a1'] })];
        useProjectStore.setState({ project: p });
        useScreenplayStore.setState({ document: { version: 1, conceptId: 0, title: 'Hall', lines: [
            { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' }, { id: 'a1', type: 'action', text: 'The ORCHESTRA plays. MAESTRO conducts.' }],
        lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never, isHydrated: true });
        const g = B.createGroup({ name: 'Orchestra', headcount: 40, look: 'black concert dress' });
        B.placeGroupArea('scene-1', g.id);
        const w1 = B.addGroupWalkPath('scene-1', { groupId: g.id }), w2 = B.addGroupWalkPath('scene-1', { groupId: g.id });
        return { gid: g.id, w1: w1.id, w2: w2.id };
    }
    const cov = () => P().coverage!['scene-1'];

    it('the buttons call clearGroupArea / removeGroupWalkPath; the tools call the same; both checked + in the lookup table', () => {
        const page = src('src/components/coverage/CoveragePage.tsx');
        expect(page).toMatch(/onClearGroupArea=\{\(gid: string\) => run\([^)]*\) => \{ clearGroupArea\(coverage\.sceneId, gid\)/);
        expect(page).toMatch(/onRemoveWalkPath=\{\(pid: string\) => run\([^)]*\) => \{ removeGroupWalkPath\(coverage\.sceneId, pid\)/);
        const tools = src('src/lib/assistant-director/ad-coverage-doors.ts');
        expect(tools).toMatch(/\.clearGroupArea\(sceneId, groupId\)/);
        expect(tools).toMatch(/\.removeGroupWalkPath\(sceneId, walks\[i\]\.id\)/);
        for (const k of ['removeGroupArea', 'removeGroupWalk']) {
            expect(k in CONFIRMS, k).toBe(true);
            expect(TARGET_PARAMS[k]).toEqual({ scene: 'scene', group: 'bible-person' });
            expect(getADTool(k)!.destroys!({ scene: 'scene-1', group: 'x' })).toMatch(/Ctrl\+Z puts it back/); // asks first
        }
    });

    it('removeGroupArea takes the area off (read back); a second time refuses loudly', async () => {
        const { gid } = hall();
        const args = { scene: 'scene-1', group: gid };
        const r = await getADTool('removeGroupArea')!.run(args);
        expect(r.ok, r.message).toBe(true);
        expect(cov().groupAreas?.[gid]).toBeUndefined();
        expect((await confirmChange('removeGroupArea', args, r)).ok).toBe(true);
        const again = await getADTool('removeGroupArea')!.run(args);
        expect(again.ok).toBe(false);
        expect(again.message).toMatch(/has no area/);
    });

    it('removeGroupWalk: walk 2 by its number; two walks and no number → asks; a wrong number names the real ones', async () => {
        const { gid, w1, w2 } = hall();
        const vague = await getADTool('removeGroupWalk')!.run({ scene: 'scene-1', group: gid });
        expect(vague.ok).toBe(false);
        expect(vague.message).toMatch(/Ask the director which walk: Orchestra has 2/);
        const bad = await getADTool('removeGroupWalk')!.run({ scene: 'scene-1', group: gid, walk: '3' });
        expect(bad.message).toMatch(/no walk 3 \(it has walk 1 … walk 2\)/);
        const args = { scene: 'scene-1', group: gid, walk: '2' };
        const r = await getADTool('removeGroupWalk')!.run(args);
        expect(r.ok, r.message).toBe(true);
        expect((cov().paths ?? []).map((p) => p.id)).toEqual([w1]);
        expect((await confirmChange('removeGroupWalk', args, r)).ok).toBe(true);
        expect(w2).not.toBe(w1);
    });
});

/* ─── 2 · the page ─── */
const page = getADSkill('coverage');
const named = new Set([...(page?.body ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]));

describe('2 · the Coverage page', () => {
    it('exists and rides first on Coverage; Coverage is no longer a page to write', () => {
        expect(page).toBeTruthy();
        expect(SECTION_SKILLS.coverage[0]).toBe('coverage');
        expect(PAGES_TO_WRITE).not.toContain('coverage');
        expect(KNOWN_UNPAGED.coverage ?? []).toEqual([]);
    });

    it('every backticked word is a real AD tool', () => {
        expect([...named].filter((k) => !getADTool(k))).toEqual([]);
    });

    it('names every Coverage-area tool', () => {
        expect(AD_TOOLS.filter((t) => t.area === 'coverage' && !named.has(t.key)).map((t) => t.key)).toEqual([]);
    });

    it('"which shots have no camera yet?" on Coverage attaches it, and everything attached fits the cap', () => {
        const n = skillsToAttach('coverage', 'which shots have no camera yet?');
        expect(n).toContain('coverage');
        const a = attachSkills(n);
        expect(a.left).toEqual([]);
        expect(a.text.length).toBeLessThanOrEqual(ATTACH_CAP);
        const r = openSkillText('coverage');
        expect(r.ok && r.text.length).toBeLessThanOrEqual(SKILL_PAGE_LIMIT);
        // the Coverage words on another page bring it too, and never steal the Storyboard's
        expect(skillsToAttach('storyboard', 'block the floor plan')).toContain('coverage');
        expect(skillsToAttach('coverage', 'make the storyboard picture')).toContain('storyboard');
    });

    const md = join(homedir(), 'StoryTown/internal/ad-skills/coverage/SKILL.md');
    // Env-free: the owner's page lives outside the repo; on CI it is absent → this one check is skipped.
    it.skipIf(!existsSync(md))('the TS body === the SKILL.md body (verbatim), description === frontmatter', () => {
        const [, fm, ...rest] = readFileSync(md, 'utf8').split('---\n');
        expect(page!.body).toBe(rest.join('---\n').replace(/^\n+|\n+$/g, ''));
        expect(fm).toContain(`description: ${page!.description}\n`);
    });
});
