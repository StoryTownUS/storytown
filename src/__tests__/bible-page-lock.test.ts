/* ═══════════════════════════════════════════════════════════════
   LOCK · the AD's Story Bible page + the Story Bible's new doors (owner GO 2026-11-25 autopilot, bible-page 2026-11-26)
   1 · The Story Bible buttons and the AD tools renameBibleCard / setPersonOnScreen / setLocationDetails / setLookRows
       (+ setLookPreset) call the SAME functions (bible-actions updateX / setOnScreen, bible-look setLookStyle), read back by id.
   2 · The `bible` skill page (~/StoryTown/internal/ad-skills/bible/SKILL.md, copied VERBATIM into ad-skills.ts) rides
       first on every Story Bible message, names every area-bible tool by its real key, fits the attach cap.
   No paid calls. Door audit: docs/ad/bible-doors.md.
   ═══════════════════════════════════════════════════════════════ */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { useProjectStore } from '@/stores/project-store';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { AD_SKILLS } from '@/lib/assistant-director/ad-skills';
import { confirmChange, CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { TARGET_PARAMS } from '@/lib/assistant-director/ad-target-check';
import { getADSkill, openSkillText } from '@/lib/assistant-director/ad-skills';
import { SECTION_SKILLS, skillsToAttach, attachSkills, ATTACH_CAP, SKILL_PAGE_LIMIT } from '@/lib/assistant-director/ad-skill-attach';
import { KNOWN_UNPAGED, PAGES_TO_WRITE } from '@/lib/assistant-director/ad-unpaged-tools';
import * as bibleActions from '@/lib/bible-actions';
import { setLookStyle, LOOK_CLEAR } from '@/lib/bible-look';
import { LOOK_PRESETS } from '@/lib/imageTypes';
import type { Project } from '@/lib/schema';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const P = () => useProjectStore.getState().project!;
const ent = (id: string) => P().bibleEntities.find((e) => e.id === id)!;

function fixture(): Project {
    return {
        id: 'p1', name: 'Diner', scenes: [], shotRows: [], binAssets: [],
        bibleEntities: [
            { id: 'c1', type: 'character', name: 'Maya', description: '' },
            { id: 'c2', type: 'character', name: 'Leo', description: '' },
            { id: 'c3', type: 'character', name: 'Narrator', description: '' },
            { id: 'l1', type: 'location', name: "Rosie's Diner", description: 'red booths', atmosphere: 'night' },
            { id: 'o1', type: 'object', name: 'Gun', description: '' },
        ],
    } as unknown as Project;
}
beforeEach(() => { useProjectStore.setState({ project: fixture() }); });

const run = async (key: string, args: Record<string, unknown>) => {
    const r = await getADTool(key)!.run(args);
    return { r, v: r.ok ? await confirmChange(key, args, r) : null };
};

describe('1 · one action, two doors', () => {
    it('the buttons call the shared functions; the tools call the same', () => {
        const bs = src('src/components/bible/BibleStudio.tsx');
        expect(bs).toMatch(/onSave=\{v => \{ if \(v\.trim\(\)\) updateCharacterBible\(entityId, \{ name: v\.trim\(\) \}\); \}\}/); // the person's name
        expect(bs).toMatch(/const updateCharacterBible = bibleActions\.updateCharacter;/);
        expect(bs).toMatch(/const updateLocationBible = bibleActions\.updateLocation;/);
        expect(bs).toMatch(/updateLocationBible\(entityId, \{ timeOfDay: v \}\)/);
        expect(bs).toMatch(/updateLocationBible\(entityId, \{ weather: v \}\)/);
        expect(bs).toMatch(/bibleActions\.setOnScreen\(entityId, voiceOnly \? true : undefined\)/);
        expect(bs).toMatch(/try \{ setLookStyle\(partial\); \}/); // every chip, Start From tile and Clear
        expect(bs).toMatch(/updateStyle\(LOOK_CLEAR\)/);
        expect(bs).not.toMatch(/const FILM_STOCKS/); // the tables live in lib/bible-look only
        const tools = src('src/lib/assistant-director/ad-bible-doors.ts');
        expect(tools).toMatch(/bibleActions\.updateCharacter\(e\.id, \{ name \}\)/);
        expect(tools).toMatch(/bibleActions\.updateLocation\(e\.id, \{ name \}\)/);
        expect(tools).toMatch(/bibleActions\.updateObject\(e\.id, \{ name \}\)/);
        expect(tools).toMatch(/bibleActions\.setOnScreen\(e\.id, want === 'on' \? true : undefined\)/);
        expect(tools).toMatch(/bibleActions\.updateLocation\(c\.e\.id, \{/);
        expect(tools).toMatch(/setLookStyle\(partial\)/);
        expect(src('src/lib/assistant-director/ad-bible-tools.ts')).toMatch(/setLookStyle\(preset\.style\)/);
    });

    it('checked: each new tool has a CONFIRMS read-back, a lookup row, area bible, sits last', () => {
        const keys = ['renameBibleCard', 'setPersonOnScreen', 'setLocationDetails', 'setLookRows'];
        expect(AD_TOOLS.slice(-32, -28).map((t) => t.key)).toEqual(keys); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); write-page +4 2026-11-26 after them; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        for (const k of keys) {
            expect(k in CONFIRMS, k).toBe(true);
            expect(getADTool(k)!.area, k).toBe('bible');
        }
        expect(TARGET_PARAMS.renameBibleCard).toEqual({ card: 'bible-card' });
        expect(TARGET_PARAMS.setPersonOnScreen).toEqual({ character: 'bible-person' });
        expect(TARGET_PARAMS.setLocationDetails).toEqual({ location: 'bible-place' });
        expect(typeof TARGET_PARAMS.setLookRows).toBe('string');
    });

    it('renameBibleCard = the button\'s updateX({ name }); read back; one name rule refuses a twin with its name', async () => {
        const { r, v } = await run('renameBibleCard', { card: 'maya', name: 'Maria' });
        expect(r.ok, r.message).toBe(true);
        expect(ent('c1').name).toBe('Maria');
        expect(v!.ok, (v as { problem?: string }).problem).toBe(true);
        // the button's door gives the same entry
        useProjectStore.setState({ project: fixture() });
        bibleActions.updateCharacter('c1', { name: 'Maria' });
        expect(ent('c1').name).toBe('Maria');
        // a place and a prop go through their own update
        expect((await run('renameBibleCard', { card: "rosie's diner", name: 'The Last Booth' })).r.ok).toBe(true);
        expect(ent('l1').name).toBe('The Last Booth');
        const before = JSON.stringify(P().bibleEntities);
        const twin = await getADTool('renameBibleCard')!.run({ card: 'Leo', name: 'MARIA' });
        expect(twin.ok).toBe(false);
        expect(twin.message).toMatch(/already the person Maria/);
        const none = await getADTool('renameBibleCard')!.run({ card: 'Zed', name: 'Zak' });
        expect(none.ok).toBe(false);
        expect(none.message).toMatch(/Leo/); // the refusal names the real entries
        expect(JSON.stringify(P().bibleEntities)).toBe(before);
    });

    it('setPersonOnScreen = the On screen / Off screen button (setOnScreen); refuses a person the script has on screen', async () => {
        const on = await run('setPersonOnScreen', { character: 'Narrator', onScreen: 'on' });
        expect(on.r.ok, on.r.message).toBe(true);
        expect(ent('c3').onScreen).toBe(true);
        expect(on.v!.ok).toBe(true);
        const back = await run('setPersonOnScreen', { character: 'Narrator', onScreen: 'script' });
        expect(back.r.ok, back.r.message).toBe(true);
        expect(ent('c3').onScreen).toBeUndefined();
        expect(back.v!.ok).toBe(true);
        const maya = await getADTool('setPersonOnScreen')!.run({ character: 'Maya', onScreen: 'on' });
        expect(maya.ok).toBe(false);
        expect(maya.message).toMatch(/already has Maya on screen/);
        // the read-back fails when the saved switch is not what was asked
        const again = await getADTool('setPersonOnScreen')!.run({ character: 'Narrator', onScreen: 'on' });
        useProjectStore.getState().updateBibleEntity('c3', { onScreen: undefined });
        expect((await confirmChange('setPersonOnScreen', {}, again)).ok).toBe(false);
    });

    it('setLocationDetails = Edit details → Time of Day / Atmosphere (updateLocation); a filled box asks first', async () => {
        const t = getADTool('setLocationDetails')!;
        expect(t.destroys!({ location: 'l1', timeOfDay: 'dusk' })).toMatch(/Replace Rosie's Diner's Time of Day "night"/);
        expect(t.destroys!({ location: 'l1', atmosphere: 'rain' })).toBeNull(); // no weather yet
        const { r, v } = await run('setLocationDetails', { location: "Rosie's Diner", timeOfDay: 'dusk', atmosphere: 'light rain' });
        expect(r.ok, r.message).toBe(true);
        expect(ent('l1').atmosphere).toBe('dusk, light rain');
        expect(v!.ok).toBe(true);
        useProjectStore.setState({ project: fixture() });
        bibleActions.updateLocation('l1', { timeOfDay: 'dusk', weather: 'light rain' });
        expect(ent('l1').atmosphere).toBe('dusk, light rain'); // the button's door, the same saved words
        expect((await t.run({ location: 'Maya', timeOfDay: 'dusk' })).ok).toBe(false); // a person is not a place
    });

    it('setLookRows = the Visual Signature chips by their names (setLookStyle); Clear; an unknown chip names the row\'s chips', async () => {
        const { r, v } = await run('setLookRows', { grain: '16mm', colorGrade: 'Teal&Orange' });
        expect(r.ok, r.message).toBe(true);
        expect(P().visualStyle).toMatchObject({ grain: '16mm-vintage', colorGrade: 'teal-orange' });
        expect(v!.ok).toBe(true);
        const viaTool = JSON.stringify(P().visualStyle);
        useProjectStore.setState({ project: fixture() });
        setLookStyle({ grain: '16mm-vintage', colorGrade: 'teal-orange' });
        expect(JSON.stringify(P().visualStyle)).toBe(viaTool);
        expect(getADTool('setLookRows')!.destroys!({ clear: true })).toMatch(/Clear the film look \(Color Grade Teal&Orange · Grain 16mm\)\? Ctrl\+Z puts it back/);
        expect(getADTool('setLookRows')!.destroys!({ grain: '35mm' })).toBeNull();
        const clear = await run('setLookRows', { clear: true });
        expect(clear.r.ok).toBe(true);
        expect(P().visualStyle).toMatchObject(LOOK_CLEAR);
        const bad = await getADTool('setLookRows')!.run({ grain: 'IMAX' });
        expect(bad.ok).toBe(false);
        expect(bad.message).toMatch(/not a Grain chip \(None, Digital, 35mm/);
    });

    it('setLookPreset = the Start From tile (the same setLookStyle)', async () => {
        const p = LOOK_PRESETS[0];
        const { r, v } = await run('setLookPreset', { presetId: p.id });
        expect(r.ok, r.message).toBe(true);
        expect(v!.ok).toBe(true);
        const viaTool = JSON.stringify(P().visualStyle);
        useProjectStore.setState({ project: fixture() });
        setLookStyle(p.style);
        expect(JSON.stringify(P().visualStyle)).toBe(viaTool);
    });
});

/* ─── 2 · the page ─── */
const page = getADSkill('bible');
const named = new Set([...(page?.body ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]));
const namedAnywhere = new Set(AD_SKILLS.flatMap((s) => [...s.body.matchAll(/`([^`]+)`/g)].map((m) => m[1])));

describe('2 · the Story Bible page', () => {
    it('exists and rides first on the Story Bible; the Bible is no longer a page to write', () => {
        expect(page).toBeTruthy();
        expect(SECTION_SKILLS.bible[0]).toBe('bible');
        expect(PAGES_TO_WRITE).not.toContain('bible');
        expect(KNOWN_UNPAGED.bible ?? []).toEqual([]);
    });

    it('every backticked word is a real AD tool', () => {
        expect([...named].filter((k) => !getADTool(k))).toEqual([]);
    });

    it('every area-bible tool is named on some page; the 18 that were on no page are on this one', () => {
        expect(AD_TOOLS.filter((t) => t.area === 'bible' && !namedAnywhere.has(t.key)).map((t) => t.key)).toEqual([]);
        const was = ['listFilmLooks', 'setFilmLook', 'ingestVisualBible', 'setCastTier', 'showCastTiers', 'setLookPreset',
            'deleteBibleCard', 'readBackgroundCast', 'createBackgroundGroup', 'addBackgroundSeats', 'featureFromGroup', 'unfeatureToGroup',
            'breakApartGroupSection', 'setBackgroundSeatLook', 'featureFromPersonCard', 'makeBackgroundSeatPicture', 'readLocationSet3D', 'openBibleCard'];
        expect(was.filter((k) => !named.has(k))).toEqual([]);
        expect(AD_TOOLS.filter((t) => t.area === 'bible' && !named.has(t.key)).map((t) => t.key)).toEqual([]);
    });

    it('"who is in the cast?" on the Story Bible attaches it, and everything attached fits the cap', () => {
        const n = skillsToAttach('bible', 'who is in the cast?');
        expect(n).toContain('bible');
        const a = attachSkills(n);
        expect(a.left).toEqual([]);
        expect(a.text.length).toBeLessThanOrEqual(ATTACH_CAP);
        const r = openSkillText('bible');
        expect(r.ok && r.text.length).toBeLessThanOrEqual(SKILL_PAGE_LIMIT);
        expect(page!.body.length).toBeLessThanOrEqual(9_000);
        // the Bible words on another page bring it too, and never steal the Storyboard's / Coverage's / pictures' words
        expect(skillsToAttach('storyboard', 'set the film look to 16mm')).toContain('bible');
        expect(skillsToAttach('bible', 'make the storyboard picture')).toEqual(['bible', 'storyboard', 'pictures']);
        expect(skillsToAttach('bible', 'block the floor plan')).toContain('coverage');
        expect(skillsToAttach('coverage', 'make her picture')).not.toContain('bible');
    });

    const md = join(homedir(), 'StoryTown/internal/ad-skills/bible/SKILL.md');
    // Env-free: the owner's page lives outside the repo; on CI it is absent → this one check is skipped.
    it.skipIf(!existsSync(md))('the TS body === the SKILL.md body (verbatim), description === frontmatter', () => {
        const [, fm, ...rest] = readFileSync(md, 'utf8').split('---\n');
        expect(page!.body).toBe(rest.join('---\n').replace(/^\n+|\n+$/g, ''));
        expect(fm).toContain(`description: ${page!.description}\n`);
    });
});
