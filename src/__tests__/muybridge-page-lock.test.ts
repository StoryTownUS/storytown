// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   LOCK · the AD's Muybridge pages + the canvas's new doors (owner GO 2026-11-25 autopilot, muybridge-page 2026-11-26)
   1 · Canvas right-click → Make → Shot and a card's "Add to timeline" have ONE function each, called by the menu AND by
       the AD (addDraftShot → addDraftShotAt, addCardToTimeline → addNodeToTimeline, through canvasCardDoors); each has a
       read-back, a lookup row, asks where it covers clips, and refuses a card whose name does not fit.
   2 · The four muybridge-* pages (~/StoryTown/internal/ad-skills/muybridge-<page>/SKILL.md, copied VERBATIM into ad-skills.ts)
       name only real tools, name every area-muybridge tool, ride first on the timeline, fit the attach cap; no retired
       Reframe card. No paid calls. Door audit: docs/ad/muybridge-doors.md.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, beforeEach } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { AD_SKILLS, getADSkill } from '@/lib/assistant-director/ad-skills';
import { confirmChange, CONFIRMS, MEDIA_CHECKED, READ_ONLY, SELF_CHECKED } from '@/lib/assistant-director/ad-change-check';
import { TARGET_PARAMS } from '@/lib/assistant-director/ad-target-check';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { SECTION_SKILLS, skillsToAttach, attachSkills, ATTACH_CAP, SKILL_PAGE_LIMIT } from '@/lib/assistant-director/ad-skill-attach';
import { openSkillText } from '@/lib/assistant-director/ad-skills';
import { KNOWN_UNPAGED } from '@/lib/assistant-director/ad-unpaged-tools';
import { registerCanvasCardDoors, registerTimelineEditDoor, type CanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';
import type { TimelineEditDoor } from '@/components/vpb/ltx/timeline-edit-door';
import { useSegments } from '@/stores/segment-store';
import { draftSegment } from '@/lib/segments';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const KEYS = ['addDraftShot', 'addCardToTimeline'];

/* A canvas + timeline the size of the test: the doors keep their real shapes; the menu ⇄ door identity is the source check. */
let clips: { id: string }[];
let calls: { draft: unknown[]; timeline: string[] };
const NODES = [
    { id: 'import-1', type: 'importNode', position: { x: 0, y: 0 }, data: { label: 'Rain clip', videoKey: 'vid:1' } },
    { id: 'import-2', type: 'importNode', position: { x: 300, y: 0 }, data: { label: 'Diner sound', audioKey: 'aud:2' } },
];
beforeEach(() => {
    useSegments.setState({ segments: [] } as never);
    clips = [{ id: 'c-old' }];
    calls = { draft: [], timeline: [] };
    registerCanvasCardDoors({
        read: (id) => NODES.find((n) => n.id === id) ?? null,
        list: () => ({ nodes: NODES, edges: [] }),
        addDraftShot: (at) => { calls.draft.push(at); const d = draftSegment(); useSegments.getState().add(d); return { ok: true, cardId: `segment-${d.id}` }; },
        addToTimeline: async (id) => { calls.timeline.push(id); clips.push({ id: `c-${id}`, start: 4 } as never); return 'Put on V1 at 00:00:04:00.'; },
    } as unknown as CanvasCardDoors);
    registerTimelineEditDoor({ read: () => ({ clips }) } as unknown as TimelineEditDoor);
});

describe('1 · one action, two doors', () => {
    it('the menu and the door call the SAME named function', () => {
        const g = src('src/components/vpb/MuybridgeNodeGraph.tsx');
        expect(g).toMatch(/onAddShot=\{addDraftShotAt\}/);
        expect(g).toMatch(/addDraftShot: \(at\) => \{[\s\S]{0,200}addDraftShotAt\(spot\.x, spot\.y\)/);
        expect(g).toMatch(/onAddToTimeline=\{addNodeToTimelineFromMenu\}/);
        expect(g).toMatch(/const addNodeToTimelineFromMenu = useCallback\(\(nodeId: string\) => \{\s*addNodeToTimeline\(nodeId\)/);
        expect(g).toMatch(/addToTimeline: addNodeToTimeline,/);
        // loud: no media / no timeline throws plain words (never a silent return)
        expect(g).toMatch(/if \(!url\) throw new Error\('This card has no clip or sound/);
        const t = src('src/lib/assistant-director/ad-muybridge-doors.ts');
        expect(t).toMatch(/doors\.addDraftShot\(spot\.at\)/);
        expect(t).toMatch(/await doors\.addToTimeline\(cardId\)/);
    });

    it('honesty lock: appended last, area muybridge, ONE check list (CONFIRMS), a lookup row each, the cover asks', async () => {
        expect(AD_TOOLS.slice(-24, -22).map((t) => t.key)).toEqual(KEYS); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead) after them; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        for (const k of KEYS) {
            expect(getADTool(k)!.area, k).toBe('muybridge');
            const lists = [MEDIA_CHECKED.has(k), k in CONFIRMS, READ_ONLY.has(k), k in SELF_CHECKED].filter(Boolean);
            expect(lists, k).toEqual([true]);
            expect(k in CONFIRMS, k).toBe(true);
        }
        expect(TARGET_PARAMS.addDraftShot).toEqual({ nearCardId: 'canvas-card' });
        expect(TARGET_PARAMS.addCardToTimeline).toEqual({ card: 'canvas-card' });
        // muybridge-playhead 2026-11-26: the ask card says WHERE (the playhead time + what it covers) — muybridge-playhead-lock.test.ts
        expect(await getADTool('addCardToTimeline')!.destroys!({ card: 'import-1' })).toMatch(/^Put Rain clip on the timeline at the playhead \(its time could not be read\)\?/);
        expect(getADTool('addDraftShot')!.destroys).toBeUndefined();
    });

    it('addDraftShot = Make → Shot: a draft card (no timeline), read back from the segment store', async () => {
        const r = await getADTool('addDraftShot')!.run({ x: 10, y: 20 });
        expect(r.ok, r.message).toBe(true);
        expect(calls.draft).toEqual([{ x: 10, y: 20 }]);
        const v = await confirmChange('addDraftShot', {}, r);
        expect(v.ok).toBe(true);
        // owner 2026-10-18 ("whatever node created can also live in the timeline"): with a timeline open, the editor puts
        // every new shot card at its end right away — that is the button's own result, so the read-back passes it too
        // (live 2026-11-26: the old "must not be on a timeline" read-back failed a true run).
        const id = (r.data as { segmentId: string }).segmentId;
        useSegments.setState({ segments: useSegments.getState().segments.map((s) => (s.id === id ? { ...s, timelineId: 'tl-1' } : s)) } as never);
        const placed = await confirmChange('addDraftShot', {}, r);
        expect(placed.ok).toBe(true);
        useSegments.setState({ segments: useSegments.getState().segments.filter((s) => s.id !== id) } as never);
        expect((await confirmChange('addDraftShot', {}, r)).ok).toBe(false); // gone from Muybridge → fails
        expect((await getADTool('addDraftShot')!.run({ x: 1 })).ok).toBe(false); // x without y
        registerCanvasCardDoors(null);
        expect((await getADTool('addDraftShot')!.run({})).message).toMatch(/canvas isn't open/);
    });

    it('addCardToTimeline = the card\'s "Add to timeline": asks first, new clips read back by id', async () => {
        const asked = await executeADTool({ tool: 'addCardToTimeline', args: { card: 'Rain clip' } }, { approved: false });
        expect(asked.status).toBe('needs-approval');
        expect(calls.timeline).toEqual([]);
        const r = await getADTool('addCardToTimeline')!.run({ card: 'import-1' });
        expect(r.ok, r.message).toBe(true);
        expect(calls.timeline).toEqual(['import-1']);
        expect(r.message).toMatch(/^Put on V1 at 00:00:04:00\. It starts at 0:04\.0\. One Ctrl\+Z takes it off\.$/);
        expect((r.data as { clipIds: string[] }).clipIds).toEqual(['c-import-1']);
        expect((await confirmChange('addCardToTimeline', {}, r)).ok).toBe(true);
        clips = clips.filter((c) => c.id !== 'c-import-1'); // the clip is not there any more → the read-back fails
        expect((await confirmChange('addCardToTimeline', {}, r)).ok).toBe(false);
    });

    it('words vs id: a card whose name does not fit `says` is refused, naming the card that does; a door failure is loud', async () => {
        const wrong = await getADTool('addCardToTimeline')!.run({ card: 'import-1', says: 'Diner sound' });
        expect(wrong.ok).toBe(false);
        expect(wrong.message).toMatch(/^Card import-1 is not "Diner sound" — "Diner sound" fits Diner sound/);
        expect(calls.timeline).toEqual([]);
        expect((await getADTool('addCardToTimeline')!.run({ card: 'nope' })).message).toMatch(/There is no card "nope"/);
        registerCanvasCardDoors({ read: (id: string) => NODES.find((n) => n.id === id) ?? null, addToTimeline: async () => { throw new Error('The timeline is not open. Nothing was added.'); } } as unknown as CanvasCardDoors);
        const r = await getADTool('addCardToTimeline')!.run({ card: 'import-1' });
        expect(r).toMatchObject({ ok: false, message: 'The timeline is not open. Nothing was added.' });
    });
});

/* ─── 2 · the four pages ─── */
const MUY = ['muybridge-timeline', 'muybridge-editing', 'muybridge-canvas', 'muybridge-finishing'];
const bodies = MUY.map((n) => getADSkill(n)!.body);
const named = new Set(bodies.flatMap((b) => [...b.matchAll(/`([^`]+)`/g)].map((m) => m[1])));
const namedAnywhere = new Set(AD_SKILLS.flatMap((s) => [...s.body.matchAll(/`([^`]+)`/g)].map((m) => m[1])));

describe('2 · the Muybridge pages', () => {
    it('every backticked word on the four pages is a real AD tool', () => {
        expect([...named].filter((k) => !getADTool(k))).toEqual([]);
    });
    it('every area-muybridge tool is named on a Muybridge page; the sound doors too; nothing left unpaged here', () => {
        expect(AD_TOOLS.filter((t) => t.area === 'muybridge' && !named.has(t.key)).map((t) => t.key)).toEqual([]);
        for (const k of ['moveClips', 'relinkShotClip', 'sendSoundToCanvas', 'bringSoundToTimeline', ...KEYS]) expect(named.has(k), k).toBe(true);
        expect(AD_TOOLS.filter((t) => t.area === 'sound' && !namedAnywhere.has(t.key)).map((t) => t.key)).toEqual([]);
        expect(KNOWN_UNPAGED.muybridge ?? []).toEqual([]);
        expect(KNOWN_UNPAGED.sound ?? []).toEqual([]);
    });
    it('the retired Reframe card and Plays are named on no Muybridge page', () => {
        for (const b of bodies) { expect(b).not.toMatch(/reframe/i); expect(b).not.toMatch(/\bPlays\b/); }
    });
    it('the timeline page rides first on the timeline; a canvas + timeline ask fits the cap', () => {
        expect(SECTION_SKILLS.timeline[0]).toBe('muybridge-timeline');
        const n = skillsToAttach('timeline', 'trim shot 1A and cable the picture to the video card');
        expect(n.slice(0, 3)).toEqual(['muybridge-timeline', 'muybridge-editing', 'muybridge-canvas']);
        const a = attachSkills(n);
        expect(a.attached.slice(0, 3)).toEqual(['muybridge-timeline', 'muybridge-editing', 'muybridge-canvas']);
        expect(a.text.length).toBeLessThanOrEqual(ATTACH_CAP);
        for (const m of MUY) { const r = openSkillText(m); expect(r.ok && r.text.length, m).toBeLessThanOrEqual(SKILL_PAGE_LIMIT); }
    });
    for (const name of MUY) {
        const md = join(homedir(), `StoryTown/internal/ad-skills/${name}/SKILL.md`);
        // Env-free: the owner's pages live outside the repo; on CI they are absent → this one check is skipped.
        it.skipIf(!existsSync(md))(`${name}: the TS body === the SKILL.md body (verbatim), description === frontmatter`, () => {
            const page = getADSkill(name)!;
            const [, fm, ...rest] = readFileSync(md, 'utf8').split('---\n');
            expect(page.body).toBe(rest.join('---\n').replace(/^\n+|\n+$/g, ''));
            expect(fm).toContain(`description: ${page.description}\n`);
        });
    }
});
