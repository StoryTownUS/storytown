/* MAKE BOX PHASE 2 locks (owner 2026-11-13 — "the AD fills a Make card, never presses Generate"; LOCKS.md row 2026-11-13):
   a) fillMakeBox never triggers a run or a spend (free, no ask, never the card run / the picture executor);
   b) a stale target id is refused BEFORE the box opens;
   c) a Story Bible reference with no picture is refused with the plain "no picture yet" line, never put in;
   d) a grayed engine is refused with its unlock line;
   e) a length is snapped to one the engine makes, said once;
   f) the reply is read back from the box's state (store), not from the request; the read-back fails when the box differs;
   g) one action, three doors: the box (MakeBox.tsx) and the AD write through the same make-fill doors. */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { useMakeBox } from '@/stores/make-box-store';
import { useSegments, takeLengthNotice } from '@/stores/segment-store';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useProjectStore } from '@/stores/project-store';
import { registerSegmentMaker } from '@/components/vpb/ltx/muybridge-handle';
import { shotPlanNow } from '@/components/vpb/SegmentSettings';
import { videoEngineRows } from '@/lib/make-box/make-engines';
import type { Segment } from '@/lib/segments';
import type { BibleEntity } from '@/lib/schema';

const src = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
const shot = (o: Partial<Segment> = {}): Segment => ({ id: 'shot-C', timelineId: 't', trackId: 'v1', start: 0, duration: 6, job: 'text-to-video',
    source: { kind: 'words' }, prompt: '', status: 'empty', createdAt: 0, updatedAt: 0, ...o } as Segment);
const MAYA = { id: 'c-maya', type: 'character', name: 'Maya', media: { imageRef: 'media:maya' } } as unknown as BibleEntity;
const REGULARS = { id: 'c-reg', type: 'character', name: 'Diner Regulars', media: {} } as unknown as BibleEntity;
const fill = (args: Record<string, unknown>) => getADTool('fillMakeBox')!.run(args);

const maker = vi.fn();
beforeEach(() => {
    maker.mockReset();
    registerSegmentMaker(maker);
    useMakeBox.setState({ mode: null, target: undefined, draft: {}, takes: 1, picture: { prompt: '', refs: [], ratio: '16:9', quality: 'hd', providerId: '' } });
    useSegments.setState({ segments: [shot()], selectedIds: [] });
    useSegmentWired.setState({ byId: { 'shot-C': { label: 'C' } } });
    useProjectStore.setState({ project: { id: 'p1', name: 'Diner', bibleEntities: [MAYA, REGULARS], binAssets: [], shotRows: [], scenes: [] } as never });
    takeLengthNotice('shot-C');
});

describe('a) fillMakeBox never runs or spends', () => {
    it('free and reversible (no ask card, no cost); the fill code calls no run door', () => {
        const t = getADTool('fillMakeBox')!;
        expect(t.classification).toBe('reversible');
        expect(t.ask).toBeUndefined();
        const lib = src('src/lib/make-box/make-fill.ts');
        const body = lib.slice(lib.indexOf('export async function fillMakeBox'));
        expect(body).not.toMatch(/runVideoTakes|runPictureTakes|getSegmentMaker|executeADTool|\.maker\(|\.execute\(/);
        expect(src('src/lib/assistant-director/ad-make-box-tools.ts')).not.toMatch(/runVideoTakes|runPictureTakes|getSegmentMaker|executeADTool|generateImage|generateVideo/);
    });
    it('a real fill (video + picture) opens the box and never calls the card run', async () => {
        const v = await fill({ mode: 'video', target: 'shot-C', prompt: 'Maya walks in', takes: 2 });
        expect(v.ok, v.message).toBe(true);
        expect(useMakeBox.getState().mode).toBe('video');
        const p = await fill({ mode: 'picture', prompt: 'Rosie\'s diner at night', refs: ['c-maya'] });
        expect(p.ok, p.message).toBe(true);
        expect(useMakeBox.getState().mode).toBe('picture');
        expect(maker).not.toHaveBeenCalled();
        expect(v.message + p.message).toMatch(/Generate was NOT pressed and nothing was spent/);
    });
});

describe('b) target by id: a stale id is refused before anything shows', () => {
    it('a gone shot → wrong-target, the box stays closed, the shot list untouched', async () => {
        const r = await fill({ mode: 'video', target: 'shot-GONE', prompt: 'x' });
        expect(r.ok).toBe(false);
        expect(r.errorKind).toBe('wrong-target');
        expect(r.message).toMatch(/no longer in the film/);
        expect(useMakeBox.getState().mode).toBeNull();
    });
    it('no target on a video = refused (never a guessed "this shot")', async () => {
        const r = await fill({ mode: 'video', prompt: 'x' });
        expect(r.ok).toBe(false);
        expect(r.errorKind).toBe('bad-params');
        expect(useMakeBox.getState().mode).toBeNull();
    });
});

describe('c) a no-picture reference is refused, never put in', () => {
    it('picture: Diner Regulars → the plain line, nothing filled', async () => {
        const r = await fill({ mode: 'picture', prompt: 'the regulars at the counter', refs: ['c-maya', 'c-reg'] });
        expect(r.ok).toBe(false);
        expect(r.errorKind).toBe('bad-params');
        expect(r.message).toMatch(/^Diner Regulars has no picture yet — make its picture in the Story Bible first\./);
        expect(useMakeBox.getState().mode).toBeNull();
        expect(useMakeBox.getState().picture.refs).toEqual([]);
    });
    it('an unknown Story Bible id → wrong-target', async () => {
        const r = await fill({ mode: 'picture', refs: ['c-nobody'] });
        expect(r.errorKind).toBe('wrong-target');
    });
});

describe('d) a grayed engine is refused with its unlock line', () => {
    it('video: a row the keys can\'t reach → permission-denied, the unlock words said, nothing filled', async () => {
        const off = videoEngineRows(shotPlanNow(shot()).ranked).find((r) => r.disabled && r.unlock);
        expect(off, 'a grayed row exists with no keys').toBeTruthy();
        const r = await fill({ mode: 'video', target: 'shot-C', engine: off!.id, prompt: 'x' });
        expect(r.ok).toBe(false);
        expect(r.errorKind).toBe('permission-denied');
        expect(r.message).toContain(off!.unlock!);
        expect(useMakeBox.getState().mode).toBeNull();
        expect(useSegments.getState().segments[0].prompt).toBe('');
    });
});

describe('e) LENGTH LOCK: a length the engine does not make is snapped, said once', () => {
    it('LTX-2.5 Fast on fal, 5 s asked → the shot is 6 s, one line names it', async () => {
        useSegments.setState({ segments: [shot({ modelPick: 'fal-ltx|ltx-2-5-fast' })] });
        const r = await fill({ mode: 'video', target: 'shot-C', prompt: 'Maya walks in', length: 5 });
        expect(r.ok, r.message).toBe(true);
        expect(useSegments.getState().segments[0].duration).toBe(6);
        expect(r.say!.match(/is not a length/g)).toHaveLength(1);
        expect(r.say).toMatch(/5 s is not a length LTX-2\.5 Fast.* makes — the box is set to 6 s\./);
        expect(takeLengthNotice('shot-C')).toBe('');   // the store had nothing more to say
    });
});

describe('f) the reply is the box read back from its state', () => {
    it('the message carries the box as the store holds it (shot name from the canvas label, the snapped length) + the plain chat line', async () => {
        useSegments.setState({ segments: [shot({ modelPick: 'fal-ltx|ltx-2-5-fast' })] });
        const r = await fill({ mode: 'video', target: 'shot-C', prompt: 'Maya walks in', length: 5, takes: 3 });
        // H-RT-14: the reply says exactly what THIS fill set (and what was already on the shot)
        expect(r.say).toMatch(/^I filled the Make box for Shot C — set: the words, length 6 s, 3 take\(s\)\. Check it and press Generate\./);
        expect(r.message).toMatch(/Making for: Shot C \[shot-C\]/);
        expect(r.message).toMatch(/Prompt: "Maya walks in"/);
        expect(r.message).toMatch(/Takes: 3/);
        expect((r.data as { box: { lengthS: number } }).box.lengthS).toBe(6);
        expect(src('src/lib/make-box/make-fill.ts')).toMatch(/const read = await readMakeBox\(\);\n {4}if \(failed\.length\)/);
    });
    it('the read-back (CONFIRMS) reads the box again: passes when it holds the call, fails when it does not', async () => {
        const args = { mode: 'video', target: 'shot-C', prompt: 'Maya walks in' };
        const r = await fill(args);
        expect((await CONFIRMS.fillMakeBox(args, r, { changes: [] })).ok).toBe(true);
        useSegments.getState().update('shot-C', { prompt: 'something else' });
        const v = await CONFIRMS.fillMakeBox(args, r, { changes: [] });
        expect(v.ok).toBe(false);
    });
    it('readMakeBox is look-only and says what holds Generate (no words yet)', async () => {
        await fill({ mode: 'picture', refs: ['c-maya'] });
        const r = await getADTool('readMakeBox')!.run({});
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/References: Maya \[c-maya\]/);
        expect(r.message).toMatch(/Held \(Generate is off until fixed\):.*No words yet/);
        expect(getADTool('readMakeBox')!.reads).toBe(true);
    });
});

describe('g) one action, three doors', () => {
    it('the Make box writes through the same make-fill doors the AD uses (no copy in the component)', () => {
        const box = src('src/components/assistant-director/MakeBox.tsx');
        for (const door of ['writeVideo(', 'ensureShot(', 'putFrame(', 'addRef(', 'removeRef(', 'addPictureRef(']) expect(box, door).toContain(door);
        expect(box).not.toMatch(/setShotPicture\(|getCanvasConnector\(|putBibleEntryOnCanvas\(|makeNewCard\(/);
        expect(box).toMatch(/useMakeBox\(\(s\) => s\.target\)/);
        expect(box).toMatch(/useMakeBox\(\(s\) => s\.picture\)/);
    });
});

/* h) NAMES (owner fix 2026-11-13, live: fillMakeBox refused "Maya" and the AD had to look ids up and fill twice):
   a name resolves to its id ONCE (exact, case-insensitive); unknown or ambiguous → refused with the names it could mean. */
describe('h) a Story Bible name / a shot name resolves to its id once', () => {
    it('"Shot C" → shot-C and "maya" → c-maya, one fill each, and the read-back passes', async () => {
        const args = { mode: 'video', target: 'shot c', prompt: 'Maya walks in' }; // (video refs need the live canvas)
        const r = await fill(args);
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toMatch(/Making for: Shot C \[shot-C\]/);
        expect((await CONFIRMS.fillMakeBox(args, r, { changes: [] })).ok).toBe(true);
        const pa = { mode: 'picture', refs: ['MAYA'], prompt: 'x' };
        const p = await fill(pa);
        expect(p.ok, p.message).toBe(true);
        expect(useMakeBox.getState().picture.refs).toEqual(['c-maya']);
        expect((await CONFIRMS.fillMakeBox(pa, p, { changes: [] })).ok).toBe(true);
    });
    it('an unknown name → refused, naming what it could mean; nothing filled', async () => {
        const r = await fill({ mode: 'picture', refs: ['Mia'], prompt: 'x' });
        expect(r.ok).toBe(false);
        expect(r.errorKind).toBe('wrong-target');
        expect(r.message).toMatch(/No Story Bible entry is called "Mia"\. It could mean: .*Maya \[c-maya\]/);
        expect(useMakeBox.getState().mode).toBeNull();
        const s = await fill({ mode: 'video', target: 'Shot Z', prompt: 'x' });
        expect(s.ok).toBe(false);
        expect(s.message).toMatch(/"Shot Z" is no longer in the film.*It could mean: Shot C \[shot-C\]/);
    });
    it('two entries with the same name → refused with both ids, never a guess', async () => {
        const MAYA2 = { ...MAYA, id: 'c-maya-2' } as BibleEntity;
        useProjectStore.setState({ project: { ...useProjectStore.getState().project!, bibleEntities: [MAYA, MAYA2, REGULARS] } as never });
        const r = await fill({ mode: 'picture', refs: ['Maya'], prompt: 'x' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/"Maya" could be more than one Story Bible entry: Maya \[c-maya\], Maya \[c-maya-2\]/);
        expect(useMakeBox.getState().mode).toBeNull();
    });
});
