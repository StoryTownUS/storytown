/**
 * LOCK — LENGTH = FILE (owner 2026-11-13): "if a clip is six seconds, you cannot just keep dragging it eternally —
 * it has to be locked to whatever length it really was made. If the user selects slow motion … that's a whole
 * different thing." A video / sound clip never shows more source than its file has, at either edge; only Speed
 * changes the length; stills / text / adjustment stay free. The max reads the SHOWN take's own length; an unknown
 * length can only be shortened (never Infinity). Over-long clips are repaired once on load (never deleted/moved).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { selectClipMaxDurationFromAssets, clipFileSeconds } from '../vendor/ltx-editor/frontend/views/editor/editor-selectors';
import { trimLeftEdgeTo, fitClipsToFiles, clipEarliestStart, linkedTrimBlockWords } from '../vendor/ltx-editor/frontend/views/editor/clip-length';
import { computeGroupTrim, groupTrimBlocker, buildTrimGroup } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import { slipClipBy, clipAtSpeed } from '../vendor/ltx-editor/frontend/views/editor/premiere-edits';
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import * as A from '../vendor/ltx-editor/frontend/views/editor/editor-actions';
import { recordFileSeconds, repairWords, repairClipLengths, refitWords } from '@/components/vpb/ltx/clip-length-check';
import type { Asset, TimelineClip } from '../vendor/ltx-editor/frontend/types/project-model';

const asset = (id: string, extra: Partial<Asset> = {}): Asset =>
    ({ id, type: 'video', path: `blob:${id}`, prompt: '', resolution: '', createdAt: 0, ...extra }) as Asset;
const clip = (id: string, startTime: number, duration: number, extra: Partial<TimelineClip> = {}): TimelineClip =>
    ({ id, assetId: 'a', type: 'video', startTime, duration, trimStart: 0, trimEnd: 0, speed: 1, trackIndex: 0, asset: null, ...extra }) as TimelineClip;
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const ED = 'src/vendor/ltx-editor/frontend/views/editor/';

describe('the max = the SHOWN take\'s real file, never Infinity for media', () => {
    const six = [asset('a', { duration: 6 })];
    it('a 6 s video can be at most 6 s; at half speed 12 s; trimmed 1 s → 5 s', () => {
        expect(selectClipMaxDurationFromAssets(six, clip('c', 0, 6))).toBe(6);
        expect(selectClipMaxDurationFromAssets(six, clip('c', 0, 6, { speed: 0.5 }))).toBe(12);
        expect(selectClipMaxDurationFromAssets(six, clip('c', 0, 5, { trimStart: 1 }))).toBe(5);
    });
    it('sound clips are locked too; stills, text and adjustment layers stay free', () => {
        expect(selectClipMaxDurationFromAssets([asset('a', { type: 'audio', duration: 3 })], clip('s', 0, 3, { type: 'audio' }))).toBe(3);
        for (const type of ['image', 'text', 'adjustment'] as const) expect(selectClipMaxDurationFromAssets(six, clip('i', 0, 6, { type }))).toBe(Infinity);
    });
    it('take 2 is 4.2 s while the asset (take 1) is 6 s → the shown take wins', () => {
        const a = asset('a', { duration: 6, takes: [{ path: 'p1', createdAt: 0 }, { path: 'p2', createdAt: 1, duration: 4.2 }], activeTakeIndex: 1 });
        expect(clipFileSeconds([a], clip('c', 0, 4))).toBe(4.2);
        expect(clipFileSeconds([a], clip('c', 0, 4, { takeIndex: 0 }))).toBe(6);
        expect(selectClipMaxDurationFromAssets([a], clip('c', 0, 4))).toBe(4.2);
    });
    it('an unmeasured take never borrows another take\'s length, and unknown = only shorter (max = its length now)', () => {
        const a = asset('a', { duration: 6, takes: [{ path: 'p1', createdAt: 0 }, { path: 'p2', createdAt: 1 }], activeTakeIndex: 1 });
        expect(clipFileSeconds([a], clip('c', 0, 3))).toBeUndefined();
        expect(selectClipMaxDurationFromAssets([a], clip('c', 0, 3))).toBe(3);
        expect(selectClipMaxDurationFromAssets([asset('a')], clip('c', 0, 3))).toBe(3);
    });
});

describe('START edge: shortens and restores, never before the file\'s first frame', () => {
    const o = { originalStartTime: 10, originalDuration: 4, originalTrimStart: 2 };
    it('drag left stops where the file begins (start 8, trimStart 0) — the end stays put', () => {
        expect(trimLeftEdgeTo(o, { type: 'video', speed: 1 }, 0)).toEqual({ startTime: 8, duration: 6, trimStart: 0 });
    });
    it('drag right shortens; back left restores; never under half a second', () => {
        expect(trimLeftEdgeTo(o, { type: 'video', speed: 1 }, 11)).toEqual({ startTime: 11, duration: 3, trimStart: 3 });
        expect(trimLeftEdgeTo(o, { type: 'video', speed: 1 }, 99).duration).toBe(0.5);
    });
    it('speed counts: at 2× the 2 s of handle is 1 s of timeline', () => {
        expect(trimLeftEdgeTo(o, { type: 'video', speed: 2 }, 0)).toEqual({ startTime: 9, duration: 5, trimStart: 0 });
    });
    it('a still is free (only time 0 stops it)', () => {
        expect(trimLeftEdgeTo(o, { type: 'image', speed: 1 }, -5).startTime).toBe(0);
        expect(clipEarliestStart({ type: 'image', startTime: 10, trimStart: 0, speed: 1 })).toBe(0);
    });
});

describe('group / AD trim (computeGroupTrim) and slip obey the same file', () => {
    const assets = [asset('a', { duration: 6 })];
    const max = (c: TimelineClip) => selectClipMaxDurationFromAssets(assets, c);
    const m = (c: TimelineClip) => ({ id: c.id, startTime: c.startTime, duration: c.duration, trimStart: c.trimStart, speed: c.speed, trackIndex: c.trackIndex });
    it('right edge stops at the file\'s end', () => {
        const c = clip('c', 0, 5);
        expect(computeGroupTrim({ clips: [c], group: [m(c)], primaryId: 'c', edge: 'right', deltaTime: 10, getMaxClipDuration: max }).clips[0].duration).toBe(6);
    });
    it('left edge stops at the file\'s first frame', () => {
        const c = clip('c', 5, 4, { trimStart: 1 });
        const r = computeGroupTrim({ clips: [c], group: [m(c)], primaryId: 'c', edge: 'left', deltaTime: -10, getMaxClipDuration: max }).clips[0];
        expect(r).toMatchObject({ startTime: 4, duration: 5, trimStart: 0 });
    });
    it('a full-length clip can still be shortened from its start', () => {
        const c = clip('c', 0, 6);
        expect(computeGroupTrim({ clips: [c], group: [m(c)], primaryId: 'c', edge: 'left', deltaTime: 2, getMaxClipDuration: max }).clips[0]).toMatchObject({ startTime: 2, duration: 4, trimStart: 2 });
    });
    it('slip stays inside the file; Speed is the one thing that lengthens', () => {
        expect(slipClipBy(clip('c', 0, 4), 5, 6).trimStart).toBe(2);
        expect(clipAtSpeed(clip('c', 0, 6), 0.5, max(clip('c', 0, 6, { speed: 0.5 }))).duration).toBe(12);
    });
});

describe('REPAIR once: over-long clips shortened to the file, never deleted or moved', () => {
    it('Shot B: 10.5 s on a 4.2 s file → 4.2 s, same start/trim; a still and a skipped clip untouched', () => {
        const clips = [clip('b', 3, 10.5), clip('i', 0, 20, { type: 'image' }), clip('u', 0, 10.5)];
        const r = fitClipsToFiles(clips, () => 4.2, new Set(['u']));
        expect(r.shortened).toEqual([{ id: 'b', from: 10.5, to: 4.2 }]);
        expect(r.clips.map((c) => [c.id, c.startTime, c.duration])).toEqual([['b', 3, 4.2], ['i', 0, 20], ['u', 0, 10.5]]);
    });
    it('a frame of slack (6.04 s made for 6 s) is not "too long"', () => {
        expect(fitClipsToFiles([clip('c', 0, 6.01)], () => 6).shortened).toEqual([]);
    });
    it('the Bell line is plain', () => {
        expect(repairWords('Shot B', 'video', 4.2)).toBe("Shot B's clip was longer than its video — shortened to 4.2 s.");
    });
});

describe('take paths record the measured length and clips follow the take they show', () => {
    const model = (clips: TimelineClip[], assets: Asset[]) => ({
        assets, bins: {}, activeTimelineId: 't',
        timelines: [{ id: 't', name: 'T', createdAt: 0, subtitles: [], tracks: [{ id: 'v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' }], clips }],
    }) as unknown as EditorState['editorModel'];
    const clipsOf = (s: EditorState) => s.editorModel.timelines[0].clips;
    it('a new 4.2 s take on a 6 s clip shortens the clip in the same step; take 1 keeps its 6 s', () => {
        const s0 = createInitialEditorState(model([clip('c', 0, 6)], [asset('a', { duration: 6 })]), { ...DEFAULT_LAYOUT });
        const s1 = A.applyGeneratedTake(s0, 'a', { path: 'p2', createdAt: 1, duration: 4.2 }, { modelName: 'Test', size: null }, 'c');
        expect(clipsOf(s1)[0].duration).toBe(4.2);
        expect(s1.editorModel.assets[0].takes?.[0].duration).toBe(6);
    });
    it('switching to a shorter take shortens; recordFileSeconds stamps the SHOWN take by id', () => {
        const a = asset('a', { duration: 6, takes: [{ path: 'p1', createdAt: 0, duration: 6 }, { path: 'p2', createdAt: 1 }], activeTakeIndex: 0 });
        const s0 = createInitialEditorState(model([clip('c', 0, 6, { takeIndex: 0 })], [a]), { ...DEFAULT_LAYOUT });
        const s1 = recordFileSeconds(A.setClipTakeIndex(s0, 'c', 1), 'c', 3);
        expect(s1.editorModel.assets[0].takes?.[1].duration).toBe(3);
        expect(A.setClipTakeIndex(A.setClipTakeIndex(s1, 'c', 0), 'c', 1).editorModel.timelines[0].clips[0].duration).toBe(3);
    });
    it('every runner take carries its measured duration; every drag path uses the lock', () => {
        const runner = src('src/components/vpb/ltx/use-segment-runner.ts');
        for (const line of runner.split('\n').filter((l) => /applyGeneratedTake\(|takes: \[\{/.test(l))) expect(line).toMatch(/duration/);
        const drag = src(ED + 'useTimelineDrag.ts');
        expect(drag.match(/trimLeftEdgeTo\(/g)?.length).toBeGreaterThanOrEqual(2);
        expect(drag).not.toMatch(/getMaxClipDuration\(\{ \.\.\.clip, trimStart/);
        expect(drag).not.toMatch(/clip\.asset\?\.duration|clip\.asset\.duration/);
        expect(src(ED + 'ClipPropertiesPanel.tsx')).toMatch(/selectClipMaxDurationFromAssets\(assets, clip\)/);
        expect(src(ED + 'useEditorKeyboard.ts')).not.toMatch(/slipClipBy\(c, delta, c\.asset\?\.duration\)/);
        expect(src(ED + 'editor-selectors.ts')).not.toMatch(/!liveAsset\?\.duration\) return Infinity/);
        expect(src('src/components/vpb/ltx/MuybridgeCanvasBridge.tsx')).toMatch(/useClipLengthCheck\(\)/);
    });
});

describe('LINKED SOUND (owner 2026-11-13): a shot\'s same-file sound covers its video\'s range', () => {
    // live "AD Full Run" Shot B: video 4.1 → 6.12 s; its own sound squished to 0.5 s blocked the start edge
    const video = () => clip('v', 4.1, 6.12, { trackIndex: 0, linkedClipIds: ['s'] });
    const sound = (extra: Partial<TimelineClip> = {}) => clip('s', 4.1, 0.5, { type: 'audio', trackIndex: 1, linkedClipIds: ['v'], ...extra });
    const file = () => 6.12;
    const none = new Set<string>();
    const pair = (clips: TimelineClip[]) => buildTrimGroup({ clips, selected: new Set(['v', 's']), clipId: 'v', tool: 'select' })!;
    const max = (c: TimelineClip) => selectClipMaxDurationFromAssets([asset('a', { duration: 6.12 })], c);

    it('a squished sound (0.5 s, starts with its video) is refit to the video on load — one Bell line, never deleted', () => {
        const r = repairClipLengths([video(), sound()], file, none, none);
        expect(r.refit).toEqual([{ id: 's', videoId: 'v', from: 0.5, to: 6.12 }]);
        expect(r.clips.find((c) => c.id === 's')).toMatchObject({ startTime: 4.1, duration: 6.12, trimStart: 0, trimEnd: 0, speed: 1, trackIndex: 1 });
        expect(refitWords('Shot B', 6.12)).toBe("Shot B's sound clip was squished to 0.5 s — stretched back to match its video (6.1 s).");
    });
    it('not the squish signature, already judged, or music in the way → left alone (trimmed-alone is not recorded)', () => {
        expect(repairClipLengths([video(), sound({ duration: 2 })], file, none, none).refit).toEqual([]);
        expect(repairClipLengths([video(), sound({ startTime: 5 })], file, none, none).refit).toEqual([]);
        expect(repairClipLengths([video(), sound()], file, none, new Set(['s'])).refit).toEqual([]);
        expect(repairClipLengths([video(), sound(), clip('m', 6, 3, { type: 'audio', assetId: 'music', trackIndex: 1 })], file, none, none).refit).toEqual([]);
    });
    it('after the repair the START edge moves both (the gesture the owner could not do)', () => {
        const clips = repairClipLengths([video(), sound()], file, none, none).clips;
        const r = computeGroupTrim({ clips, group: pair(clips), primaryId: 'v', edge: 'left', deltaTime: 1, getMaxClipDuration: max });
        for (const id of ['v', 's']) expect(r.clips.find((c) => c.id === id)).toMatchObject({ startTime: 5.1, trimStart: 1 });
        expect(groupTrimBlocker({ clips, group: pair(clips), primaryId: 'v', edge: 'left', deltaTime: 1, getMaxClipDuration: max })).toBeNull();
    });
    it('a squished partner that freezes the trim at zero is NAMED, plainly — never a silent no-op', () => {
        const clips = [video(), sound()];
        const params = { clips, group: pair(clips), primaryId: 'v', edge: 'left' as const, deltaTime: 1, getMaxClipDuration: max };
        expect(computeGroupTrim(params).deltas.get('v')).toBe(0);
        const b = groupTrimBlocker(params)!;
        expect(b).toEqual({ id: 's', atMinimum: true });
        expect(linkedTrimBlockWords(clips[1], b.atMinimum)).toBe("The shot's sound clip is only 0.5 s long — unlink it (Alt-drag) or fix its length.");
        const drag = src(ED + 'useTimelineDrag.ts');
        expect(drag).toMatch(/groupTrimBlocker\(groupParams\)/);
        expect(drag).toMatch(/bell\(linkedTrimBlockWords\(/);
    });
    it('the trims that commit ONE clip never draw its linked partner moving; ripple trims the linked pair', () => {
        const drag = src(ED + 'useTimelineDrag.ts');
        expect(drag).not.toMatch(/const linkedIds = new Set<string>\(clip\.linkedClipIds/);
        expect(drag).not.toMatch(/adjLinkedIds = new Set<string>\(adjClip\.linkedClipIds/);
        expect(drag).toMatch(/activeTool === 'ripple' \? \(e\.altKey \? new Set\(\[clip\.id\]\) : linkExpand\)/);
        expect(src('src/components/vpb/ltx/clip-length-check.ts')).toMatch(/refitSquishedLinkedSound/);
    });
});
