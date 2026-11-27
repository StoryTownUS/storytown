/**
 * LOCK (owner 2026-11-11): ONE AD REQUEST = ONE UNDO. If the AD took five steps for one ask, one Ctrl+Z (keyboard or
 * the AD's undoEdit) takes all five back — timeline, canvas and AD project steps alike. Plus the plain bugs:
 * H-RUN-40 (the AD said it couldn't undo a canvas arrange), H-RUN-44 (a false "a newer canvas change is ahead"),
 * H-RUN-46 (a false "the undo hit a different edit" — the report now lists what really changed, by clip id).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
    __resetUndoOrder, markUndoable, unmarkUndoable, openUndoGroup, registerUndoDoor, undoNewest, onUndoReport,
    answerUndoKey, undoKeyAnswered, type UndoSystem,
} from '@/lib/undo/undo-order';
import { beginADMove, beginADStep, endADStep, __resetADSteps } from '@/lib/undo/ad-step-undo';
import { createEditorStore, type EditorActions } from '../vendor/ltx-editor/frontend/views/editor/editor-store';
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import * as editorActions from '../vendor/ltx-editor/frontend/views/editor/editor-actions';
import type { TimelineClip } from '../vendor/ltx-editor/frontend/types/project-model';
import { makeTimelineEditDoor, readTimelineEdit } from '@/components/vpb/ltx/timeline-edit-door';
import { registerTimelineEditDoor } from '@/components/vpb/ltx/muybridge-handle';
import { undoEdit, redoEdit, splitClip, duplicateClips, timelineChangeWords } from '@/lib/assistant-director/ad-timeline-edit-tools';

const flush = () => new Promise((r) => setTimeout(r, 0));

/** A fake system: a stack of steps; its door pops one (like the real ones: undo → unmarkUndoable). */
function fakeSystem(system: UndoSystem) {
    const steps: string[] = [];
    registerUndoDoor(system, () => { if (!steps.length) return; steps.pop(); unmarkUndoable(system); });
    return { steps, step: (name: string) => { steps.push(name); markUndoable(system); } };
}

beforeEach(() => { __resetUndoOrder(); __resetADSteps(); openUndoGroup(null); });
afterEach(() => { registerUndoDoor('timeline', null); registerUndoDoor('canvas', null); registerTimelineEditDoor(null); openUndoGroup(null); });

describe('one AD request = one undo (undo-order groups)', () => {
    it('five steps across timeline + canvas for ONE request: one undo takes all five back, the hand step before stays', async () => {
        const tl = fakeSystem('timeline'), cv = fakeSystem('canvas');
        tl.step('hand edit');                       // the director's own step, before the AD
        openUndoGroup(7);
        tl.step('split'); tl.step('trim'); cv.step('arrange'); tl.step('move'); cv.step('card');
        openUndoGroup(null);
        expect(undoNewest().ok).toBe(true);
        await flush();
        expect(tl.steps).toEqual(['hand edit']);
        expect(cv.steps).toEqual([]);
    });

    it('two requests stay two undos; hand steps undo one at a time', async () => {
        const tl = fakeSystem('timeline');
        openUndoGroup(1); tl.step('a1'); tl.step('a2');
        openUndoGroup(2); tl.step('b1'); tl.step('b2');
        openUndoGroup(null); tl.step('h1'); tl.step('h2');
        undoNewest(); await flush();
        expect(tl.steps).toEqual(['a1', 'a2', 'b1', 'b2', 'h1']);
        undoNewest(); await flush();
        expect(tl.steps).toEqual(['a1', 'a2', 'b1', 'b2']);
        undoNewest(); await flush();
        expect(tl.steps).toEqual(['a1', 'a2']);
    });

    it('H-RUN-40/44: the AD undo reaches the canvas, and a stale mark never causes a false "can\'t undo"', async () => {
        const tl = fakeSystem('timeline'), cv = fakeSystem('canvas');
        cv.step('arrange canvas');
        markUndoable('timeline'); // a timeline mark with nothing behind it (history reset) — stale
        const r = undoNewest();
        expect(r.ok).toBe(true);
        expect(r.system).toBe('canvas');
        expect(cv.steps).toEqual([]);
        expect(tl.steps).toEqual([]);
        expect(undoNewest()).toMatchObject({ ok: false, message: 'There is no change to undo.' });
    });

    it('a group part whose system is closed is said out loud (never a silent half-undo)', async () => {
        const tl = fakeSystem('timeline');
        const said: string[] = [];
        const off = onUndoReport((r) => { if (!r.ok) said.push(r.message); });
        openUndoGroup(3); markUndoable('canvas'); tl.step('split'); openUndoGroup(null);
        undoNewest(); await flush();
        off();
        expect(tl.steps).toEqual([]);
        expect(said.join(' ')).toMatch(/Only part of the AD's request was undone: its canvas change is still there/);
    });

    it('one key press = one undo: a door that answered the press makes the other listener stand down', () => {
        const e = new Event('keydown');
        expect(undoKeyAnswered(e)).toBe(false);
        answerUndoKey(e);
        expect(undoKeyAnswered(e)).toBe(true);
        expect(readFileSync('src/components/vpb/MuybridgeNodeGraph.tsx', 'utf8')).toMatch(/!undoKeyAnswered\(e\) && mayUndo\('canvas'/);
        expect(readFileSync('src/vendor/ltx-editor/frontend/views/editor/useEditorKeyboard.ts', 'utf8')).toMatch(/!undoKeyAnswered\(e\) && undoTimelineEdit\(/);
    });

    it('the AD executor opens the group for every tool it runs (beginADStep → openUndoGroup)', () => {
        const src = readFileSync('src/lib/undo/ad-step-undo.ts', 'utf8');
        expect(src).toMatch(/openUndoGroup\(currentMove\)/);
        expect(src).toMatch(/closeUndoGroup\(\)/);
        expect(readFileSync('src/lib/assistant-director/ad-executor.ts', 'utf8')).toMatch(/beginADStep\(/);
    });
});

/* ── The real editor: the AD's duplicate + split for ONE ask, one undoEdit ── */
function clip(id: string, startTime: number, duration: number): TimelineClip {
    return { id, assetId: null, type: 'video', startTime, duration, trimStart: 0, trimEnd: 0, speed: 1, trackIndex: 0 } as unknown as TimelineClip;
}
function setup(clips: TimelineClip[]) {
    const store = createEditorStore(createInitialEditorState({
        assets: [], bins: {}, activeTimelineId: 'tl-1',
        timelines: [{ id: 'tl-1', name: 'Timeline', createdAt: 0, clips, subtitles: [], tracks: [
            { id: 'track-v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' },
            { id: 'track-v2', name: 'V2', muted: false, locked: false, sourcePatched: true, kind: 'video' },
        ] }],
    } as unknown as EditorState['editorModel'], { ...DEFAULT_LAYOUT }));
    const actions = {} as Record<string, (...a: unknown[]) => void>;
    for (const [key, fn] of Object.entries(editorActions as unknown as Record<string, (...a: unknown[]) => unknown>)) {
        actions[key] = (...args) => (key === 'undo' || key === 'redo' ? store.getState().setStateWithoutHistory : store.getState().setStateWithHistory)(
            (prev: EditorState) => fn(prev, ...args) as EditorState);
    }
    registerTimelineEditDoor(makeTimelineEditDoor(() => store.getState().state, actions as unknown as EditorActions));
    return () => readTimelineEdit(store.getState().state);
}
async function asAD<T>(label: string, run: () => Promise<T>): Promise<T> {
    beginADStep(label);
    try { return await run(); } finally { endADStep(); }
}

describe('the real timeline: one ask, many AD steps, one undoEdit', () => {
    it('duplicate + split for one request → one undoEdit takes both back; the report lists them by id', async () => {
        const view = setup([clip('c1', 0, 4), clip('owner', 12, 2)]);
        // An earlier request (its own undo).
        beginADMove();
        await asAD('split', () => splitClip.run({ clipIds: 'owner', time: 13 }));
        openUndoGroup(null);
        const afterFirst = view().clips.map((c) => c.id).sort();
        // ONE request: duplicate, then split the copy.
        beginADMove();
        const dup = await asAD('duplicate', () => duplicateClips.run({ clipIds: 'c1' }));
        expect(dup.ok, dup.message).toBe(true);
        const copyId = view().clips.map((c) => c.id).find((id) => !afterFirst.includes(id))!;
        const copy = view().clips.find((c) => c.id === copyId)!;
        expect((await asAD('split', () => splitClip.run({ clipIds: copyId, time: copy.start + 1 }))).ok).toBe(true);
        openUndoGroup(null);
        expect(view().clips.length).toBe(afterFirst.length + 2);
        beginADMove();
        const u = await undoEdit.run({});
        expect(u.ok).toBe(true);
        expect(view().clips.map((c) => c.id).sort()).toEqual(afterFirst);
        expect(u.message).toMatch(/gone: /);
        // The earlier request is still there, and is its own next undo.
        expect((await undoEdit.run({})).ok).toBe(true);
        expect(view().clips.map((c) => c.id).sort()).toEqual(['c1', 'owner']);
    });

    it('H-RUN-46: the undo / redo report names every clip that really changed, by id (no guessed "different edit")', async () => {
        const view = setup([clip('c1', 0, 4), clip('owner', 6, 2)]);
        const before = view();
        const moved = { ...before, clips: before.clips.map((c) => c.id === 'owner' ? { ...c, trackId: 'track-v2', trackName: 'V2', start: 16, end: 18 } : c) };
        expect(timelineChangeWords(before, moved)).toBe('moved: owner from V1 6 s–8 s to V2 16 s–18 s');
        expect(timelineChangeWords(before, before)).toBe('');
        expect((await splitClip.run({ clipIds: 'c1', time: 2 })).ok).toBe(true);
        await undoEdit.run({});
        const redo = await redoEdit.run({});
        expect(redo.ok).toBe(true);
        expect(redo.message).toMatch(/back: /);
        expect(redo.message).not.toMatch(/owner/); // redo brings back only the undone step
    });
});
