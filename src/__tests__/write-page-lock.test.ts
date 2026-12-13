// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   LOCK · the AD's Write page + the Write page's new doors (owner GO 2026-11-25 autopilot, write-page 2026-11-26)
   1 · The Write buttons and the AD tools setWriteFormat / setBeatAct / moveTreatmentSection / deleteTreatmentSection
       call the SAME functions (lib/write-format setWriteFormat, story-store setBeatActLabel / reorderTreatment /
       deleteTreatmentSection), name rows by number / words (a mismatch is refused, the rows listed), read back by id.
   2 · The `write` skill page (~/StoryTown/internal/ad-skills/write/SKILL.md, copied VERBATIM into ad-skills.ts) rides
       first on every Write message, names every area-write and area-story tool by its real key, fits the attach cap.
   No paid calls. Door audit: docs/ad/write-doors.md.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, beforeEach } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { useProjectStore } from '@/stores/project-store';
import { useStoryStore, type StoryDocument } from '@/stores/story-store';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { AD_SKILLS, getADSkill, openSkillText } from '@/lib/assistant-director/ad-skills';
import { confirmChange, CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { TARGET_PARAMS } from '@/lib/assistant-director/ad-target-check';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { resolveTarget, liveWorld } from '@/lib/assistant-director/ad-lookup';
import { SECTION_SKILLS, skillsToAttach, attachSkills, ATTACH_CAP, SKILL_PAGE_LIMIT } from '@/lib/assistant-director/ad-skill-attach';
import { KNOWN_UNPAGED, PAGES_TO_WRITE } from '@/lib/assistant-director/ad-unpaged-tools';
import { setWriteFormat, getWriteFormat } from '@/lib/write-format';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const SEEDED: Omit<StoryDocument, 'projectId'> = {
    conceptId: 0, title: 'Diner',
    beats: [
        { id: 'b1', text: 'Maya walks into the diner.', linkedTreatmentIds: [] } as never,
        { id: 'b2', text: 'Leo pulls the gun.', linkedTreatmentIds: [] } as never,
        { id: 'b3', text: 'Maya walks out at dawn.', linkedTreatmentIds: [] } as never,
    ],
    treatment: [
        { id: 't1', text: 'Night. Maya pushes the diner door open.', linkedBeatIds: [] } as never,
        { id: 't2', text: 'Leo waits in the last booth with the gun.', linkedBeatIds: [] } as never,
        { id: 't3', text: 'Dawn over the parking lot.', linkedBeatIds: [] } as never,
    ],
    lastModifiedAt: 1,
};
const S = () => useStoryStore.getState().document!;
const ids = (xs: readonly { id: string }[]) => xs.map((x) => x.id);
const REAL = {
    setBeatActLabel: useStoryStore.getState().setBeatActLabel,
    reorderTreatment: useStoryStore.getState().reorderTreatment,
    deleteTreatmentSection: useStoryStore.getState().deleteTreatmentSection,
};
let calls: Record<string, unknown[][]>;

beforeEach(() => {
    useProjectStore.getState().newProject('Diner');
    const pid = useProjectStore.getState().project!.id;
    useStoryStore.setState({ document: { ...structuredClone(SEEDED), projectId: pid }, isHydrated: true });
    calls = {};
    for (const [n, fn] of Object.entries(REAL)) {
        calls[n] = [];
        useStoryStore.setState({ [n]: (...a: unknown[]) => { calls[n].push(a); return (fn as (...x: unknown[]) => unknown)(...a); } } as never);
    }
});

const run = async (key: string, args: Record<string, unknown>) => {
    const r = await getADTool(key)!.run(args);
    return { r, v: r.ok ? await confirmChange(key, args, r) : null };
};

describe('1 · one action, two doors', () => {
    it('the buttons call the shared functions; the tools call the same', () => {
        expect(src('src/components/screenplay/NavigatorPanel.tsx')).toMatch(/onClick=\{\(\) => setWriteFormat\('script'\)\}/);
        expect(src('src/components/screenplay/NavigatorPanel.tsx')).toMatch(/onClick=\{\(\) => setWriteFormat\('freeform'\)\}/);
        expect(src('src/hooks/screenplay/use-story-projection.ts')).toMatch(/setWritingMode: setWriteFormat,/); // the top-bar mode menu
        expect(src('src/components/screenplay/BeatSheetEditor.tsx')).toMatch(/setBeatActLabel\(beat\.id, opt\.value\)/);
        const te = src('src/components/screenplay/TreatmentEditor.tsx');
        expect(te).toMatch(/reorderTreatment\(dragIdx, toIdx\)/);
        expect(te).toMatch(/label: 'Delete', onSelect: \(\) => deleteTreatmentSection\(section\.id\)/);
        const tools = src('src/lib/assistant-director/ad-write-doors.ts');
        expect(tools).toMatch(/setWriteFormatLib\(want\)/);
        expect(tools).toMatch(/useStoryStore\.getState\(\)\.setBeatActLabel\(p\.row\.id/);
        expect(tools).toMatch(/useStoryStore\.getState\(\)\.reorderTreatment\(p\.n - 1, to - 1\)/);
        expect(tools).toMatch(/useStoryStore\.getState\(\)\.deleteTreatmentSection\(p\.row\.id\)/);
    });

    it('checked: each new tool has a CONFIRMS read-back, a lookup row, its area, sits last', () => {
        const keys = ['setWriteFormat', 'setBeatAct', 'moveTreatmentSection', 'deleteTreatmentSection'];
        expect(AD_TOOLS.slice(-28, -24).map((t) => t.key)).toEqual(keys); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); muybridge-page +2 2026-11-26 (addDraftShot, addCardToTimeline); rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        for (const k of keys) expect(k in CONFIRMS, k).toBe(true);
        expect(getADTool('setWriteFormat')!.area).toBe('write');
        for (const k of keys.slice(1)) expect(getADTool(k)!.area, k).toBe('story');
        expect(typeof TARGET_PARAMS.setWriteFormat).toBe('string');
        expect(TARGET_PARAMS.setBeatAct).toEqual({ beat: 'story-beat' });
        expect(TARGET_PARAMS.moveTreatmentSection).toEqual({ section: 'treatment-section' });
        expect(TARGET_PARAMS.deleteTreatmentSection).toEqual({ section: 'treatment-section' });
    });

    it('setWriteFormat = the mode menu / Story tab switch (setWriteFormat); one project field; read back', async () => {
        expect(getWriteFormat()).toBe('script');
        const { r, v } = await run('setWriteFormat', { format: 'freeform' });
        expect(r.ok, r.message).toBe(true);
        expect(useProjectStore.getState().project!.sequenceMode).toBe('freeform');
        expect(v!.ok).toBe(true);
        // the button's door gives the same saved field
        setWriteFormat('script');
        expect(useProjectStore.getState().project!.sequenceMode).toBe('narrative');
        // the read-back fails when the project does not hold it
        const again = await getADTool('setWriteFormat')!.run({ format: 'freeform' });
        setWriteFormat('script');
        expect((await confirmChange('setWriteFormat', {}, again)).ok).toBe(false);
        expect((await getADTool('setWriteFormat')!.run({ format: 'beats' })).ok).toBe(false);
    });

    it('setBeatAct = the Act tag (setBeatActLabel); by number or words; "says" mismatch refused with the beats listed', async () => {
        const { r, v } = await run('setBeatAct', { beat: '2', act: 'Act 2' });
        expect(r.ok, r.message).toBe(true);
        expect(calls.setBeatActLabel).toEqual([['b2', 'Act 2']]);
        expect(S().beats[1].actLabel).toBe('Act 2');
        expect(v!.ok).toBe(true);
        expect((await run('setBeatAct', { beat: 'the gun', act: 'No Act' })).r.ok).toBe(true);
        expect(S().beats[1].actLabel).toBeUndefined();
        const two = await getADTool('setBeatAct')!.run({ beat: 'Maya walks', act: 'Act 1' });
        expect(two.ok).toBe(false);
        expect(two.message).toMatch(/fits 2 beats: 1 · "Maya walks into the diner\."; 3 · "Maya walks out at dawn\."/);
        const wrong = await getADTool('setBeatAct')!.run({ beat: 'b1', says: 'gun', act: 'Act 1' });
        expect(wrong.ok).toBe(false);
        expect(wrong.message).toMatch(/Beat 1 reads "Maya walks into the diner\." — not "gun"\. Story → Beats: 1 ·/);
        expect((await getADTool('setBeatAct')!.run({ beat: '9', act: 'Act 1' })).message).toMatch(/There is no beat 9 — Story → Beats has 3/);
        expect(calls.setBeatActLabel).toHaveLength(2); // the refusals changed nothing
    });

    it('moveTreatmentSection = dragging a section (reorderTreatment); read back by id', async () => {
        const { r, v } = await run('moveTreatmentSection', { section: 'parking lot', toPosition: 1 });
        expect(r.ok, r.message).toBe(true);
        expect(calls.reorderTreatment).toEqual([[2, 0]]);
        expect(ids(S().treatment)).toEqual(['t3', 't1', 't2']);
        expect(v!.ok).toBe(true);
        expect((await getADTool('moveTreatmentSection')!.run({ section: '1', toPosition: 7 })).ok).toBe(false);
    });

    it('deleteTreatmentSection = ⋯ Delete (deleteTreatmentSection); asks first, says no Ctrl+Z; read back', async () => {
        const t = getADTool('deleteTreatmentSection')!;
        expect(t.destroys!({ section: '2' })).toMatch(/^Delete treatment section 2 — "Leo waits in the last booth with the gun\." — from Story → Treatment\? Ctrl\+Z cannot bring it back\.$/);
        const asked = await executeADTool({ tool: 'deleteTreatmentSection', args: { section: '2' } }, { approved: false });
        expect(asked.status).toBe('needs-approval');
        expect(ids(S().treatment)).toEqual(['t1', 't2', 't3']);
        const { r, v } = await run('deleteTreatmentSection', { section: 'last booth' });
        expect(r.ok, r.message).toBe(true);
        expect(calls.deleteTreatmentSection).toEqual([['t2']]);
        expect(ids(S().treatment)).toEqual(['t1', 't3']);
        expect(v!.ok).toBe(true);
        const none = await t.run({ section: 'spaceship' });
        expect(none.ok).toBe(false);
        expect(none.message).toMatch(/No section says "spaceship"\. Story → Treatment: 1 · "Night\./);
    });
});

describe('1b · THE lookup: story-beat / treatment-section (one / none / several)', () => {
    it('one by number or words, none names the rows, several lists the choices', async () => {
        const w = await liveWorld(new Set(['story-beat', 'treatment-section']));
        expect(resolveTarget('story-beat', 'beat 2', w)).toEqual({ status: 'one', target: { id: 'b2', plainName: 'Beat 2 ("Leo pulls the gun.")' } });
        expect(resolveTarget('treatment-section', 'parking lot', w)).toMatchObject({ status: 'one', target: { id: 't3' } });
        const none = resolveTarget('story-beat', 'spaceship', w);
        expect(none.status).toBe('none');
        expect((none as { reason: string }).reason).toMatch(/No beat says "spaceship"\. Story → Beats: 1 · .* Nothing was changed\.$/);
        const several = resolveTarget('story-beat', 'Maya walks', w);
        expect(several).toEqual({ status: 'several', choices: [
            { id: 'b1', plainName: 'Beat 1 ("Maya walks into the diner.")' }, { id: 'b3', plainName: 'Beat 3 ("Maya walks out at dawn.")' }] });
        // through the executor: two beats fit → asked, nothing changed
        const o = await executeADTool({ tool: 'setBeatAct', args: { beat: 'Maya walks', act: 'Act 1' } }, { approved: true });
        expect(o.status).not.toBe('done');
        expect(calls.setBeatActLabel).toEqual([]);
    });
});

/* ─── 2 · the page ─── */
const page = getADSkill('write');
const named = new Set([...(page?.body ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]));
const namedAnywhere = new Set(AD_SKILLS.flatMap((s) => [...s.body.matchAll(/`([^`]+)`/g)].map((m) => m[1])));

describe('2 · the Write page', () => {
    it('exists and rides first on Write; develop is no longer a page to write', () => {
        expect(page).toBeTruthy();
        expect(SECTION_SKILLS.develop[0]).toBe('write');
        expect(PAGES_TO_WRITE).not.toContain('develop');
        expect(KNOWN_UNPAGED.write ?? []).toEqual([]);
        expect(KNOWN_UNPAGED.story ?? []).toEqual([]);
    });

    it('every backticked word is a real AD tool', () => {
        expect([...named].filter((k) => !getADTool(k))).toEqual([]);
    });

    it('every area-write and area-story tool is named on some page — all of them on this one', () => {
        const mine = AD_TOOLS.filter((t) => t.area === 'write' || t.area === 'story');
        expect(mine.filter((t) => !namedAnywhere.has(t.key)).map((t) => t.key)).toEqual([]);
        expect(mine.filter((t) => !named.has(t.key)).map((t) => t.key)).toEqual([]);
        expect(mine.length).toBeGreaterThanOrEqual(34); // 30 + this job's 4
        for (const k of ['exportScreenplay', 'renameProject', 'readProject']) expect(named.has(k), k).toBe(true);
    });

    it('"read me scene 2" on Write attaches it and fits the cap; Write words never steal Coverage / Bible / pictures words', () => {
        const n = skillsToAttach('develop', 'read me scene 2');
        expect(n).toContain('write');
        const a = attachSkills(n);
        expect(a.left).toEqual([]);
        expect(a.text.length).toBeLessThanOrEqual(ATTACH_CAP);
        const r = openSkillText('write');
        expect(r.ok && r.text.length).toBeLessThanOrEqual(SKILL_PAGE_LIMIT);
        expect(page!.body.length).toBeLessThanOrEqual(9_000);
        expect(skillsToAttach('coverage', 'show the technical script')[0]).toBe('coverage');
        expect(skillsToAttach('coverage', 'show the technical script')).not.toContain('write');
        expect(skillsToAttach('storyboard', 'tighten the logline')).toContain('write');
        expect(skillsToAttach('develop', 'import the script and make the storyboard picture')).toEqual(['write', 'storyboard', 'pictures']);
        const all = attachSkills(skillsToAttach('develop', 'import the script, the film look, the floor plan'));
        expect(all.left).toEqual([]);
    });

    const md = join(homedir(), 'StoryTown/internal/ad-skills/write/SKILL.md');
    // Env-free: the owner's page lives outside the repo; on CI it is absent → this one check is skipped.
    it.skipIf(!existsSync(md))('the TS body === the SKILL.md body (verbatim), description === frontmatter', () => {
        const [, fm, ...rest] = readFileSync(md, 'utf8').split('---\n');
        expect(page!.body).toBe(rest.join('---\n').replace(/^\n+|\n+$/g, ''));
        expect(fm).toContain(`description: ${page!.description}\n`);
    });
});
