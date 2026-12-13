/* ═══════════════════════════════════════════════════════════════
   LOCK · AD leftovers: check before ask, real pixels in quotes, plain names in step lines (owner autopilot step 7 part A,
   leftovers-ad 2026-11-26). Each case is a live miss on "Leo test (throwaway)" (~/StoryTown/boards/autopilot-review.md 3–5).
    1 sendShotsToTimeline: `shots` → shotIds (said back); Muybridge closed → it opens Muybridge itself first.
    2 the engine list never hands the AD a size word ("720p") beside "exact size shown after the first take".
    3 addCardToTimeline: a card with no clip or sound is refused BEFORE the ask card, with what to do instead.
    4 sendToolCardToTimeline (a new version on the shot = a timeline change) asks first.
    6 delete a beat / treatment section: the ask + the result say Ctrl+Z cannot bring it back (true: story store, no undo).
    7 renameBibleCard: old → new names both right (the entry is written in place).
    8 setLookRows' check line: the Mood Board's labels, never "teal-orange, 16mm-vintage".
    9 removeGroupArea / removeGroupWalk: checked before the ask; the refusal names the entry, never its id.
   10 undoEdit reaches a Coverage step (Coverage's own coverageUndoDoor, in the one undo order).
   11 the upscale ask card: the result's real W×H (the Bin's saved size × scale), never "2× the picture's size".
   12 Keep selected: the AD door is keepShotTake — the SAME function the card's button calls; checked by id.
   13 generateImage's shapes = THE shape list (aspect-options), with 2.39:1 and 4:5.
   (5 = muybridge-playhead-lock "empty shot slot"; 14 = take-settings + ad-step-line-names, reasons in their comments.)
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: async () => new Blob([new Uint8Array(64)], { type: 'image/png' }) }));

import { useProjectStore } from '@/stores/project-store';
import { useStoryStore, type StoryDocument } from '@/stores/story-store';
import { useSegments } from '@/stores/segment-store';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS, MEDIA_CHECKED, READ_ONLY, SELF_CHECKED, confirmChange } from '@/lib/assistant-director/ad-change-check';
import { TARGET_PARAMS } from '@/lib/assistant-director/ad-target-check';
import { checkArgNames, executeADTool } from '@/lib/assistant-director/ad-executor';
import { registerADNavigator } from '@/lib/assistant-director/ad-page-wait';
import { upscaledSize } from '@/lib/assistant-director/ad-budget';
import { registerCanvasCardDoors, registerMuybridgeReader, registerSegmentAdder, registerShotTimelineSender, registerTimelineEditDoor, type CanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import * as B from '@/components/coverage/background-actions';
import { __resetUndoOrder, registerUndoDoor } from '@/lib/undo/undo-order';
import { __resetCoverageUndo } from '@/lib/undo/coverage-undo';
import { SHOT_ASPECTS } from '@/lib/aspect-options';
import { draftSegment } from '@/lib/segments';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const tool = (k: string) => getADTool(k)!;
const inOneList = (k: string) => [MEDIA_CHECKED.has(k), k in CONFIRMS, READ_ONLY.has(k), k in SELF_CHECKED].filter(Boolean).length;

beforeEach(() => {
    useProjectStore.getState().newProject('Leo test');
    registerCanvasCardDoors(null); registerMuybridgeReader(null); registerSegmentAdder(null); registerShotTimelineSender(null);
    registerTimelineEditDoor(null); registerADNavigator(null);
});

describe('1 · sendShotsToTimeline: the obvious synonym, and Muybridge opened first', () => {
    it('`shots` (the live call) is read as shotIds and said back; a wrong mode lists the allowed ones', async () => {
        const named = checkArgNames(tool('sendShotsToTimeline'), { shots: '1A' });
        expect(named).toEqual({ args: { shotIds: '1A' }, used: ['(setting "shots" read as "shotIds")'] });
        const bad = await executeADTool({ tool: 'sendShotsToTimeline', args: { shotIds: '1A', mode: 'shots' } });
        expect(bad.status).toBe('error');
        expect((bad as { result: { message: string } }).result.message).toMatch(/end, insert, overwrite/);
    });
    it('Muybridge closed → the app goes to /muybridge and waits for its doors, then sends (never "not open" first)', async () => {
        const seg = { ...draftSegment(), id: 'seg-1e', start: 10, duration: 5, timelineId: 'tl-1', trackId: 'V1' };
        useSegments.setState({ segments: [seg] } as never);
        let path = '/storyboard';
        const went: string[] = [];
        const sent: string[][] = [];
        registerADNavigator({ path: () => path, go: (href) => {
            went.push(href); path = href;
            registerMuybridgeReader((() => ({ segments: [], tracks: [], clips: [] })) as never);
            registerSegmentAdder((() => ({ ok: true })) as never);
            registerShotTimelineSender((async (ids: string[]) => { sent.push(ids); return { ok: true, placed: [{ shotId: ids[0], label: 'Shot 1E', start: 10, end: 15 }], covered: [] }; }) as never);
        } });
        const r = await tool('sendShotsToTimeline').run({ shotIds: 'seg-1e' }, {} as never);
        expect(went).toEqual(['/muybridge']);
        expect(r.ok, r.message).toBe(true);
        expect(sent).toEqual([['seg-1e']]);
        expect(r.message).not.toMatch(/not open/);
    });
    it('no navigator → the plain refusal, nothing sent', async () => {
        const r = await tool('sendShotsToTimeline').run({ shotIds: '1A' }, {} as never);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/^Muybridge is not open\. .*Nothing was sent\.$/);
    });
});

describe('2 · the engine list never carries a size word next to "exact size shown after the first take"', () => {
    it('only measured W×H rows ride in the AD\'s data', () => {
        const s = src('src/lib/assistant-director/ad-muybridge-tools.ts');
        expect(s).toMatch(/const sizes = allSizes\?\.filter\(\(x\) => x\.text !== SIZE_UNKNOWN\)/);
        expect(s).toMatch(/\.\.\.\(sizes\?\.length \? \{ sizes \} : \{\}\)/);
    });
});

/* ── Muybridge canvas fixture for 3 / 4 ── */
const UPSCALE = { id: 'upscale-1', type: 'upscaleNode', position: { x: 0, y: 0 }, data: { resultMediaKey: 'vid:up', versions: [{ id: 'v1', mediaKey: 'vid:up' }] } };
function canvas(has: boolean) {
    registerCanvasCardDoors({
        read: (id: string) => (id === UPSCALE.id ? UPSCALE : null),
        list: () => ({ nodes: [UPSCALE], edges: [] }),
        addToTimeline: async () => { throw new Error('This card has no clip or sound to put on the timeline. Nothing was added.'); },
        hasClipOrSound: () => has,
    } as unknown as CanvasCardDoors);
    registerTimelineEditDoor({ read: () => ({ clips: [], tracks: [], playhead: 10 }) } as never);
}

describe('3 · addCardToTimeline: placeable is checked BEFORE the ask card', () => {
    it('the live case: an Upscale card with no clip → refused, no ask card, pointed at its own Send to timeline', async () => {
        canvas(false);
        const out = await executeADTool({ tool: 'addCardToTimeline', args: { card: 'upscale-1' } });
        expect(out.status).toBe('error');
        const msg = (out as { result: { message: string } }).result.message;
        expect(msg).toMatch(/has no clip or sound "Add to timeline" can place — nothing was asked and nothing was changed/);
        expect(msg).toMatch(/sendToolCardToTimeline — it asks first/);
        expect(msg).not.toMatch(/upscale-1/);
    });
    it('true shape: a card with a clip still gets the ask card (Overwrite covers)', async () => {
        canvas(true);
        expect((await executeADTool({ tool: 'addCardToTimeline', args: { card: 'upscale-1' } })).status).toBe('needs-approval');
    });
    it('the check is the card menu\'s own (hasMedia = nodeMedia), registered on the canvas doors', () => {
        expect(src('src/components/vpb/MuybridgeNodeGraph.tsx')).toMatch(/hasClipOrSound: \(cardId\) => nodeMedia\(/);
    });
});

describe('4 · a tool card\'s result onto its shot is a timeline change → asks first', () => {
    it('sendToolCardToTimeline has an ask card naming a NEW version and the way back', async () => {
        canvas(true);
        const q = await Promise.resolve(tool('sendToolCardToTimeline').destroys!({ cardId: 'upscale-1' }));
        expect(q).toMatch(/as a NEW version of its shot\? .*One Ctrl\+Z takes it back\./);
        expect(q).not.toMatch(/upscale-1/);
        expect((await executeADTool({ tool: 'sendToolCardToTimeline', args: { cardId: 'upscale-1' } })).status).toBe('needs-approval');
    });
});

describe('6 · beats and treatment have no Ctrl+Z — the ask and the result say so', () => {
    const DOC: Omit<StoryDocument, 'projectId'> = {
        conceptId: 0, title: 'Leo', lastModifiedAt: 1,
        beats: [{ id: 'b1', text: 'Leo hears footsteps.', linkedTreatmentIds: [] } as never],
        treatment: [{ id: 't1', text: 'Night. Leo in bed.', linkedBeatIds: [] } as never],
    };
    beforeEach(() => { useStoryStore.setState({ document: { ...structuredClone(DOC), projectId: useProjectStore.getState().project!.id }, isHydrated: true }); });
    it('verified first: no undo system reads the story store', () => {
        for (const f of ['undo-order', 'ad-step-undo', 'coverage-undo', 'bible-undo', 'bin-undo']) expect(src(`src/lib/undo/${f}.ts`)).not.toMatch(/story-store|useStoryStore/);
    });
    it('deleteBeat: ask + result', async () => {
        expect(tool('deleteBeat').destroys!({ beat: 'b1' })).toMatch(/Ctrl\+Z cannot bring it back\.$/);
        const r = await tool('deleteBeat').run({ beat: 'b1' }, {} as never);
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/Ctrl\+Z cannot bring it back/);
    });
    it('deleteTreatmentSection: ask + result', async () => {
        expect(tool('deleteTreatmentSection').destroys!({ section: '1' })).toMatch(/Ctrl\+Z cannot bring it back\./);
        const r = await tool('deleteTreatmentSection').run({ section: '1' }, {} as never);
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toMatch(/Ctrl\+Z cannot bring it back \(beats and treatment are not on ctrl\+z\)/);
    });
});

describe('7 · rename: old → new, both names right', () => {
    it('"wand" → "the magic wand" (live: "the magic wand is now called the magic wand")', async () => {
        useProjectStore.getState().addBibleEntity('object', 'wand');
        const id = useProjectStore.getState().project!.bibleEntities.find((e) => e.name === 'wand')!.id;
        const r = await tool('renameBibleCard').run({ card: id, name: 'the magic wand' }, {} as never);
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toBe('wand is now called the magic wand.');
        expect(r.data).toMatchObject({ from: 'wand', name: 'the magic wand' });
    });
});

describe('8 · the look check line says the Mood Board\'s own labels', () => {
    it('teal-orange + 16mm-vintage → "Color Grade Teal&Orange, Grain 16mm"', async () => {
        const rows = { colorGrade: 'teal-orange', grain: '16mm-vintage' };
        useProjectStore.setState({ project: { ...useProjectStore.getState().project!, visualStyle: rows as never } });
        const v = await CONFIRMS.setLookRows({}, { ok: true, message: '', data: { rows } }, { changes: [] });
        expect(v).toEqual({ ok: true, checked: 'the project look holds Color Grade Teal&Orange, Grain 16mm' });
    });
});

describe('9 · background group area / walk: checked BEFORE the ask, plain names', () => {
    function hall() {
        const p = createProject('Leo'); p.id = 'p9';
        const s1 = createScene("INT. LEO'S BEDROOM - NIGHT", 0); s1.id = 'scene-1';
        p.scenes = [s1];
        p.bibleEntities = [{ id: 'auto-witch', name: 'Witch', type: 'character' }] as never;
        p.shotRows = [createShotRow('scene-1', 0, 'Leo in bed', { id: 'shot-a' })];
        useProjectStore.setState({ project: p as Project });
    }
    it('the live case: the Witch (a person, not a group) → refused before any ask card, no id', async () => {
        hall();
        for (const k of ['removeGroupArea', 'removeGroupWalk']) {
            const out = await executeADTool({ tool: k, args: { scene: 'scene-1', group: 'auto-witch' } });
            expect(out.status, k).toBe('error');
            const msg = (out as { result: { message: string } }).result.message;
            expect(msg).toMatch(/^Witch is not a background group/);
            expect(msg).not.toMatch(/auto-witch/);
        }
    });
    it('a group with no area → refused before the ask; with one → the ask card (true shape)', async () => {
        hall();
        const g = B.createGroup({ name: 'Crowd', headcount: 5, look: 'coats' });
        const none = await executeADTool({ tool: 'removeGroupArea', args: { scene: 'scene-1', group: g.id } });
        expect((none as { result: { message: string } }).result.message).toMatch(/Crowd has no area on this scene's floor plan/);
        B.placeGroupArea('scene-1', g.id);
        expect((await executeADTool({ tool: 'removeGroupArea', args: { scene: 'scene-1', group: g.id } })).status).toBe('needs-approval');
    });
});

describe('10 · undoEdit reaches a Coverage step', () => {
    it('a hand-made Coverage step is undone through Coverage\'s own door (no "its undo is not open here")', async () => {
        __resetUndoOrder(); __resetCoverageUndo(); registerUndoDoor('coverage', null);
        const p = createProject('Hall'); p.id = 'p10';
        const s1 = createScene('INT. HALL - NIGHT', 0); s1.id = 'scene-1';
        p.scenes = [s1];
        useProjectStore.setState({ project: p });
        const g = B.createGroup({ name: 'Orchestra', headcount: 4, look: 'black' });
        B.placeGroupArea('scene-1', g.id);
        expect(useProjectStore.getState().project!.coverage?.['scene-1']?.groupAreas?.[g.id]).toBeTruthy();
        const r = await tool('undoEdit').run({}, {} as never);
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toMatch(/^Undid the last Coverage change — Undid ".*" in Coverage\./);
        expect(useProjectStore.getState().project!.coverage?.['scene-1']?.groupAreas?.[g.id]).toBeFalsy();
    });
});

describe('11 · the upscale ask card says the result\'s real W×H', () => {
    it('3168×1344 picture × 2 → "6336×2688" (the Bin\'s saved size), never "2× the picture\'s size"', async () => {
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, binAssets: [{ id: 'bin-1a', mediaKey: 'img:1a', label: 'Shot 1A', kind: 'image', width: 3168, height: 1344, usedOnTimeline: false } as never] } });
        expect(await upscaledSize({ mediaKey: 'img:1a', scale: '2' })).toBe('6336×2688 (3168×1344 × 2)');
        expect(await upscaledSize({ mediaKey: 'img:1a', scale: '4' })).toBe('12672×5376 (3168×1344 × 4)');
        expect(src('src/lib/assistant-director/ad-budget.ts')).not.toMatch(/× the picture's size` :/);
    });
});

describe('12 · Keep selected: one action, two doors (keepShotTake)', () => {
    it('the card button and the AD door call the SAME lib/shot-picture-edit keepShotTake; no copy of its write in the AD', () => {
        expect(src('src/components/vpb/VpbShotCard.tsx')).toMatch(/import \{[^}]*keepShotTake[^}]*\} from '@\/lib\/shot-picture-edit'/);
        const ad = src('src/lib/assistant-director/ad-shot-picture.ts');
        expect(ad).toMatch(/const \{ keepShotTake \} = await import\('@\/lib\/shot-picture-edit'\)/);
        expect(ad).not.toMatch(/hiddenImageTakes:/);
    });
    it('registered last, area storyboard, ONE check list (CONFIRMS), the lookup row', () => {
        expect(AD_TOOLS[AD_TOOLS.length - 21].key).toBe('keepShotTake'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); cutout-as-take +1 2026-11-27 (lookAtTimelineFrame); coat-versions +1 2026-11-26 (setBiblePictureVersion) after it; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        expect(tool('keepShotTake').area).toBe('storyboard');
        expect(inOneList('keepShotTake')).toBe(1);
        expect('keepShotTake' in CONFIRMS).toBe(true);
        expect(TARGET_PARAMS.keepShotTake).toEqual({ shotId: 'storyboard-shot' });
    });
    it('keeps the current take, hides the others (none deleted), read back by id', async () => {
        const p = useProjectStore.getState().project!;
        const row = { ...createShotRow('sc', 0, 'Leo in bed', { id: 'r1a' }), media: { imageRef: 'img:c', imageVersions: ['img:a', 'img:b', 'img:c'], imageVersionMeta: [{ ref: 'img:c', label: 'Take C' }] } };
        useProjectStore.setState({ project: { ...p, shotRows: [row as never] } });
        const r = await tool('keepShotTake').run({ shotId: 'r1a' }, {} as never);
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toMatch(/Take C is kept \(✓\); 2 older takes hidden under Older takes, none deleted\./);
        const m = useProjectStore.getState().project!.shotRows[0].media!;
        expect(m.imageRef).toBe('img:c');
        expect(m.hiddenImageTakes).toEqual(['img:a', 'img:b']);
        expect(m.imageVersions).toEqual(['img:a', 'img:b', 'img:c']);
        expect((await confirmChange('keepShotTake', { shotId: 'r1a' }, r)).ok).toBe(true);
        const none = await tool('keepShotTake').run({ shotId: 'nope' }, {} as never);
        expect(none.ok).toBe(false);
    });
});

describe('13 · generateImage uses THE shape list', () => {
    it('its aspectRatio options = aspect-options SHOT_ASPECTS (with 2.39:1 and 4:5), never a hand / maker list', () => {
        const opts = tool('generateImage').params.find((x) => x.id === 'aspectRatio')!.options!;
        expect(opts).toEqual(SHOT_ASPECTS.map((a) => a.v));
        expect(opts).toEqual(expect.arrayContaining(['2.39:1', '4:5']));
    });
});
