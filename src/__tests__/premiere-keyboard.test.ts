/* Premiere Pro keyboard parity (2026-10-16): the editor's default keyboard is Premiere's,
   every Premiere key resolves to the right action, no key does two things, and the new
   Premiere-only edits (ripple delete, nudge, slip, add edit, dissolve, mark clip) are correct. */
import { describe, it, expect } from 'vitest';
import { PREMIERE_LAYOUT, BUILT_IN_PRESETS, resolveAction, findConflicts } from '../vendor/ltx-editor/frontend/lib/keyboard-shortcuts';
import { rippleDeleteClips, nudgeClips, slipClipBy, clipsToCut, dissolvePair, markRange } from '../vendor/ltx-editor/frontend/views/editor/premiere-edits';

const key = (k: string, code: string, m: { ctrl?: boolean; shift?: boolean; alt?: boolean } = {}) =>
    ({ key: k, code, ctrlKey: !!m.ctrl, metaKey: false, shiftKey: !!m.shift, altKey: !!m.alt }) as KeyboardEvent;

describe('Premiere keyboard', () => {
    it('is the first (default) preset', () => {
        expect(BUILT_IN_PRESETS[0].id).toBe('premiere');
    });

    it('no key combo is bound to two actions', () => {
        expect([...findConflicts(PREMIERE_LAYOUT).entries()]).toEqual([]);
    });

    it.each([
        // [what the keyboard sends, expected action]  — Adobe's default shortcut list
        [key('c', 'KeyC'), 'tool.blade'],
        [key('v', 'KeyV'), 'tool.select'],
        [key('=', 'Equal'), 'timeline.zoomIn'],
        [key('-', 'Minus'), 'timeline.zoomOut'],
        [key('\\', 'Backslash'), 'timeline.fitToView'],
        [key('=', 'Equal', { ctrl: true }), 'timeline.videoTracksTaller'],
        [key('-', 'Minus', { ctrl: true }), 'timeline.videoTracksShorter'],
        [key('=', 'Equal', { alt: true }), 'timeline.audioTracksTaller'],
        [key('+', 'Equal', { shift: true }), 'timeline.expandAllTracks'],   // Shift+= arrives as '+'
        [key('_', 'Minus', { shift: true }), 'timeline.minimizeAllTracks'], // Shift+- arrives as '_'
        [key('k', 'KeyK', { ctrl: true }), 'edit.addEdit'],
        [key('K', 'KeyK', { ctrl: true, shift: true }), 'edit.addEditAllTracks'],
        [key('Delete', 'Delete', { shift: true }), 'edit.rippleDelete'],
        [key('Backspace', 'Backspace', { alt: true }), 'edit.rippleDelete'],
        [key('?', 'Slash', { ctrl: true, shift: true }), 'edit.duplicate'],  // Ctrl+Shift+/ arrives as '?'
        [key('d', 'KeyD', { ctrl: true }), 'edit.applyTransition'],
        [key('ArrowLeft', 'ArrowLeft', { alt: true }), 'edit.nudgeLeft'],
        [key('ArrowRight', 'ArrowRight', { alt: true, shift: true }), 'edit.nudgeRight5'],
        [key('ArrowLeft', 'ArrowLeft', { shift: true }), 'transport.stepBackward5'],
        [key('x', 'KeyX'), 'mark.clip'],
        [key('/', 'Slash'), 'mark.selection'],
        [key('I', 'KeyI', { ctrl: true, shift: true }), 'mark.clearIn'],
        [key('i', 'KeyI', { ctrl: true }), 'file.import'],
        [key('m', 'KeyM', { ctrl: true }), 'file.export'],
        [key('#', 'Digit3', { shift: true }), 'view.toggleTimeline'],        // Shift+3 arrives as '#'
        [key('$', 'Digit4', { shift: true }), 'view.toggleProgramMonitor'],
        [key(' ', 'Space'), 'transport.playPause'],
        [key('ArrowUp', 'ArrowUp'), 'nav.prevEdit'],
    ])('%#: %o → %s', (e, action) => {
        expect(resolveAction(PREMIERE_LAYOUT, e)).toBe(action);
    });

    it('backtick is Premiere\'s Maximize Frame (full screen) — NOT the Canvas/Preview toggle (that is Tab)', () => {
        expect(resolveAction(PREMIERE_LAYOUT, key('`', 'Backquote'))).toBe('view.fullscreen');
        expect(resolveAction(PREMIERE_LAYOUT, key('Tab', 'Tab'))).toBeNull();
    });

    it('leaves Ctrl+R alone (the browser reloads the page on it)', () => {
        expect(resolveAction(PREMIERE_LAYOUT, key('r', 'KeyR', { ctrl: true }))).toBeNull();
    });
});

const clip = (id: string, start: number, dur: number, track = 0, extra: Record<string, unknown> = {}) =>
    ({ id, assetId: id, type: 'video', startTime: start, duration: dur, trimStart: 0, trimEnd: 0, speed: 1, trackIndex: track, asset: null, ...extra }) as never;

describe('Premiere edits', () => {
    it('Ripple Delete closes the gap on that track only', () => {
        const out = rippleDeleteClips([clip('a', 0, 4), clip('b', 4, 3), clip('c', 7, 2), clip('m', 5, 4, 1)], new Set(['b']), new Set());
        expect(out.map((c: any) => [c.id, c.startTime])).toEqual([['a', 0], ['c', 4], ['m', 5]]);
    });

    it('Ripple Delete takes the linked sound with the picture', () => {
        const out = rippleDeleteClips([
            clip('v1', 0, 4, 0, { linkedClipIds: ['a1'] }), clip('v2', 4, 4),
            clip('a1', 0, 4, 1, { linkedClipIds: ['v1'] }), clip('a2', 4, 4, 1),
        ], new Set(['v1']), new Set());
        expect(out.map((c: any) => [c.id, c.startTime])).toEqual([['v2', 0], ['a2', 0]]);
    });

    it('Ripple Delete never touches a locked track', () => {
        const out = rippleDeleteClips([clip('a', 0, 4), clip('b', 4, 4)], new Set(['a']), new Set([0]));
        expect(out.map((c: any) => c.id)).toEqual(['a', 'b']);
    });

    it('Nudge stops at the next clip and at zero', () => {
        const clips = [clip('a', 0, 4), clip('b', 4.02, 2)];
        expect((nudgeClips(clips, new Set(['a']), 1, new Set())[0] as any).startTime).toBeCloseTo(0.02);
        expect((nudgeClips(clips, new Set(['a']), -1, new Set())[0] as any).startTime).toBe(0);
        expect((nudgeClips([clip('a', 2, 1)], new Set(['a']), 0.5, new Set())[0] as any).startTime).toBe(2.5);
    });

    it('Slip shows a later part of the source without moving the clip', () => {
        const c = slipClipBy(clip('a', 3, 2, 0, { trimStart: 1, trimEnd: 2 }), 0.5, 5);
        expect([(c as any).startTime, (c as any).duration, (c as any).trimStart, (c as any).trimEnd]).toEqual([3, 2, 1.5, 1.5]);
        expect((slipClipBy(clip('a', 0, 2, 0, { trimStart: 2.9, trimEnd: 0.1 }), 1, 5) as any).trimStart).toBe(3);   // stops at the end
    });

    it('Add Edit cuts the selection, else everything under the playhead', () => {
        const clips = [clip('a', 0, 4), clip('m', 0, 6, 1), clip('z', 8, 2)];
        expect(clipsToCut(clips, new Set(['a']), 2, false, new Set())).toEqual(['a']);
        expect(clipsToCut(clips, new Set(), 2, false, new Set())).toEqual(['a', 'm']);
        expect(clipsToCut(clips, new Set(['a']), 2, true, new Set())).toEqual(['a', 'm']);
    });

    it('Cross dissolve finds the neighbour on the same track', () => {
        const clips = [clip('a', 0, 4), clip('b', 4, 4), clip('x', 4, 4, 1)];
        expect(dissolvePair(clips, new Set(['a']), 0)).toEqual(['a', 'b']);
        expect(dissolvePair(clips, new Set(['b']), 0)).toEqual(['a', 'b']);
        expect(dissolvePair([clip('solo', 0, 4)], new Set(['solo']), 0)).toBeNull();
    });

    it('Mark Clip (X) marks the clip under the playhead; Mark Selection (/) the selection', () => {
        const clips = [clip('a', 0, 4), clip('b', 4, 3), clip('c', 7, 2)];
        expect(markRange(clips, new Set(), 5, 'clip')).toEqual([4, 7]);
        expect(markRange(clips, new Set(['a', 'c']), 0, 'selection')).toEqual([0, 9]);
    });
});
