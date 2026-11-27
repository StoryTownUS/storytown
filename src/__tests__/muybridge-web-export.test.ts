/* ═══════════════════════════════════════════════════════════════
   Muybridge — web film export engine: pure-helper tests (6a).

   `layersAt` and `audioPlan` are plain-object, DOM-free functions so the
   compositing/mixing RULES can be verified without a browser or mediabunny.
   See src/components/vpb/ltx/web-export.ts for the rules being mirrored
   from ProgramMonitor.tsx.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import {
    layersAt, audioPlan, transitionAt, textLayersAt, activeLetterboxAt,
    parseInsetRect, clampSourceTime, trackAudible, soundPlan,
    type WebExportClip,
} from '@/components/vpb/ltx/web-export';
import type { Track, TimelineClip } from '@ltx-editor/types/project-model';
import { DEFAULT_COLOR_CORRECTION, DEFAULT_LETTERBOX, DEFAULT_TEXT_STYLE } from '@ltx-editor/types/project-model';

function track(enabled = true, extra: Partial<Track> = {}): Track {
    return { id: `t-${Math.random()}`, name: 'V', muted: false, locked: false, enabled, ...extra } as Track;
}

/** Builds a real TimelineClip (for `.source`) with sane defaults — enough for
 *  `getClipEffectStyles`/`getDissolveAtTime`/etc. to read from. */
function source(overrides: Partial<TimelineClip> & { id: string }): TimelineClip {
    return {
        id: overrides.id,
        assetId: null,
        type: 'video',
        startTime: 0,
        duration: 10,
        trimStart: 0,
        trimEnd: 0,
        speed: 1,
        reversed: false,
        muted: false,
        volume: 100,
        trackIndex: 0,
        asset: null,
        flipH: false,
        flipV: false,
        transitionIn: { type: 'none', duration: 0.5 },
        transitionOut: { type: 'none', duration: 0.5 },
        colorCorrection: DEFAULT_COLOR_CORRECTION,
        opacity: 100,
        ...overrides,
    } as TimelineClip;
}

function clip(overrides: Partial<WebExportClip>): WebExportClip {
    return {
        id: 'c',
        type: 'video',
        mediaKey: 'mk',
        path: null,
        startTime: 0,
        duration: 10,
        trimStart: 0,
        trimEnd: 0,
        speed: 1,
        reversed: false,
        flipH: false,
        flipV: false,
        opacity: 100,
        trackIndex: 0,
        muted: false,
        volume: 1,
        ...overrides,
    };
}

describe('layersAt', () => {
    it('top track wins: fully opaque top clip hides the lower one', () => {
        const tracks = [track(), track()];
        const clips = [
            clip({ id: 'bottom', trackIndex: 0, opacity: 100 }),
            clip({ id: 'top', trackIndex: 1, opacity: 100 }),
        ];
        const layers = layersAt(clips, tracks, 5);
        expect(layers.map(l => l.clip.id)).toEqual(['top']);
    });

    it('disabled track is skipped entirely', () => {
        const tracks = [track(), track(false)];
        const clips = [
            clip({ id: 'bottom', trackIndex: 0, opacity: 100 }),
            clip({ id: 'top-disabled', trackIndex: 1, opacity: 100 }),
        ];
        const layers = layersAt(clips, tracks, 5);
        expect(layers.map(l => l.clip.id)).toEqual(['bottom']);
    });

    it('opacity 0.5 on the top clip keeps the lower layer visible, bottom-to-top order', () => {
        const tracks = [track(), track()];
        const clips = [
            clip({ id: 'bottom', trackIndex: 0, opacity: 100 }),
            clip({ id: 'top', trackIndex: 1, opacity: 50 }),
        ];
        const layers = layersAt(clips, tracks, 5);
        expect(layers.map(l => l.clip.id)).toEqual(['bottom', 'top']);
        expect(layers[1].opacity).toBeCloseTo(0.5);
        expect(layers[0].opacity).toBeCloseTo(1);
    });

    it('speed 2 maps local time to source time = trimStart + 2 * local', () => {
        const tracks = [track()];
        const clips = [clip({ id: 'c', trackIndex: 0, startTime: 0, duration: 5, trimStart: 3, speed: 2 })];
        const layers = layersAt(clips, tracks, 2); // local = 2
        expect(layers).toHaveLength(1);
        expect(layers[0].sourceTime).toBeCloseTo(3 + 2 * 2); // 7
    });

    it('reversed clip plays the source backwards from the end of its usable span', () => {
        const tracks = [track()];
        // duration 5 at speed 1 => usable source span = 5; trimStart 10 => source window [10, 15]
        const clips = [clip({ id: 'c', trackIndex: 0, startTime: 0, duration: 5, trimStart: 10, speed: 1, reversed: true })];
        const atStart = layersAt(clips, tracks, 0); // local = 0 -> sourceTime = 10 + 5 - 0 = 15
        const atEnd = layersAt(clips, tracks, 4.999); // local ~= 5 -> sourceTime ~= 10
        expect(atStart[0].sourceTime).toBeCloseTo(15);
        expect(atEnd[0].sourceTime).toBeCloseTo(10, 1);
    });

    it('a picture (image) clip holds its still for the whole duration', () => {
        const tracks = [track()];
        const clips = [clip({ id: 'pic', type: 'image', trackIndex: 0, startTime: 0, duration: 5 })];
        const layers = layersAt(clips, tracks, 3);
        expect(layers).toHaveLength(1);
        expect(layers[0].clip.type).toBe('image');
        expect(layers[0].sourceTime).toBe(0);
    });

    it('a gap with nothing visible returns an empty list (black frame)', () => {
        const tracks = [track()];
        const clips = [clip({ id: 'c', trackIndex: 0, startTime: 0, duration: 5 })];
        expect(layersAt(clips, tracks, 10)).toEqual([]);
    });
});

describe('audioPlan', () => {
    it('includes each unmuted sound with its start/offset/duration/volume', () => {
        const clips = [
            clip({ id: 'a', type: 'audio', startTime: 2, duration: 4, trimStart: 1, volume: 0.6, muted: false }),
            clip({ id: 'v', type: 'video', startTime: 0, duration: 3, trimStart: 0, volume: 1, muted: false }),
        ];
        const plan = audioPlan(clips);
        expect(plan).toHaveLength(2);
        const a = plan.find(p => p.clipId === 'a')!;
        expect(a).toMatchObject({ start: 2, offset: 1, duration: 4, volume: 0.6 });
    });

    it('muted clips are absent from the plan', () => {
        const clips = [
            clip({ id: 'muted-audio', type: 'audio', muted: true }),
            clip({ id: 'muted-video', type: 'video', muted: true }),
            clip({ id: 'live', type: 'audio', muted: false }),
        ];
        const plan = audioPlan(clips);
        expect(plan.map(p => p.clipId)).toEqual(['live']);
    });

    it('image clips never contribute sound', () => {
        const clips = [clip({ id: 'pic', type: 'image', muted: false })];
        expect(audioPlan(clips)).toEqual([]);
    });
});

/* ───────────────────────── 6a-2 parity ───────────────────────── */

describe('transitionAt — color correction + clip transform', () => {
    it('a clip with brightness +20 gets ctx.filter containing brightness(1.2)', () => {
        const tracks = [track()];
        const clips = [clip({
            id: 'c', trackIndex: 0,
            source: source({ id: 'c', colorCorrection: { ...DEFAULT_COLOR_CORRECTION, brightness: 20 } }),
        })];
        const { layers } = transitionAt(clips, tracks, 5);
        expect(layers).toHaveLength(1);
        expect(layers[0].filterCss).toContain('brightness(1.2)');
    });

    it('no color correction on the source means no filter', () => {
        const tracks = [track()];
        const clips = [clip({ id: 'c', trackIndex: 0, source: source({ id: 'c' }) })];
        const { layers } = transitionAt(clips, tracks, 5);
        expect(layers[0].filterCss).toBeUndefined();
    });
});

describe('transitionAt — transitions', () => {
    it('dissolve: at progress 0 the outgoing clip is fully opaque, incoming is 0', () => {
        const tracks = [track()];
        const clips = [
            clip({
                id: 'a', trackIndex: 0, startTime: 0, duration: 5,
                source: source({ id: 'a', startTime: 0, duration: 5, transitionOut: { type: 'dissolve', duration: 2 } }),
            }),
            clip({
                id: 'b', trackIndex: 0, startTime: 5, duration: 5,
                source: source({ id: 'b', startTime: 5, duration: 5, transitionIn: { type: 'dissolve', duration: 2 } }),
            }),
        ];
        const { layers } = transitionAt(clips, tracks, 3); // dissolveStart = 5-2=3, progress 0
        expect(layers.map(l => l.clip.id)).toEqual(['a', 'b']);
        expect(layers[0].opacity).toBeCloseTo(1);
        expect(layers[1].opacity).toBeCloseTo(0);
    });

    it('dissolve: at progress 0.5 both clips are half-opaque', () => {
        const tracks = [track()];
        const clips = [
            clip({
                id: 'a', trackIndex: 0, startTime: 0, duration: 5,
                source: source({ id: 'a', startTime: 0, duration: 5, transitionOut: { type: 'dissolve', duration: 2 } }),
            }),
            clip({
                id: 'b', trackIndex: 0, startTime: 5, duration: 5,
                source: source({ id: 'b', startTime: 5, duration: 5, transitionIn: { type: 'dissolve', duration: 2 } }),
            }),
        ];
        const { layers } = transitionAt(clips, tracks, 4); // (4-3)/2 = 0.5
        expect(layers[0].opacity).toBeCloseTo(0.5);
        expect(layers[1].opacity).toBeCloseTo(0.5);
    });

    it('dissolve: at progress 1 the incoming clip is fully opaque', () => {
        const tracks = [track()];
        const clips = [
            clip({
                id: 'a', trackIndex: 0, startTime: 0, duration: 5,
                source: source({ id: 'a', startTime: 0, duration: 5, transitionOut: { type: 'dissolve', duration: 2 } }),
            }),
            clip({
                id: 'b', trackIndex: 0, startTime: 5, duration: 5,
                source: source({ id: 'b', startTime: 5, duration: 5, transitionIn: { type: 'dissolve', duration: 2 } }),
            }),
        ];
        const { layers } = transitionAt(clips, tracks, 4.999); // ~progress 1
        expect(layers[1].opacity).toBeCloseTo(1, 1);
    });

    it('fade-to-black: backdrop stays black, clip opacity ramps from 0', () => {
        const tracks = [track()];
        const clips = [clip({
            id: 'c', trackIndex: 0, startTime: 0, duration: 4,
            source: source({ id: 'c', startTime: 0, duration: 4, transitionIn: { type: 'fade-to-black', duration: 2 } }),
        })];
        const atStart = transitionAt(clips, tracks, 0);
        expect(atStart.bgColor).toBe('black');
        expect(atStart.layers[0].opacity).toBeCloseTo(0);
        const atMid = transitionAt(clips, tracks, 1);
        expect(atMid.layers[0].opacity).toBeCloseTo(0.5);
    });

    it('fade-to-white: backdrop switches to white while the fade is active', () => {
        const tracks = [track()];
        const clips = [clip({
            id: 'c', trackIndex: 0, startTime: 0, duration: 4,
            source: source({ id: 'c', startTime: 0, duration: 4, transitionIn: { type: 'fade-to-white', duration: 2 } }),
        })];
        const atStart = transitionAt(clips, tracks, 0);
        expect(atStart.bgColor).toBe('white');
        const afterFade = transitionAt(clips, tracks, 3);
        expect(afterFade.bgColor).toBe('black');
    });

    it('wipe-left in: at progress 0 the clip-path hides almost everything, at 1 nothing', () => {
        const tracks = [track()];
        const clips = [clip({
            id: 'c', trackIndex: 0, startTime: 0, duration: 4,
            source: source({ id: 'c', startTime: 0, duration: 4, transitionIn: { type: 'wipe-left', duration: 2 } }),
        })];
        const atStart = transitionAt(clips, tracks, 0);
        expect(atStart.layers[0].clipPathCss).toMatch(/^inset\(/);
        const rectAtStart = parseInsetRect(atStart.layers[0].clipPathCss, 100, 50);
        expect(rectAtStart?.w).toBeCloseTo(0, 0);
        const atEnd = transitionAt(clips, tracks, 1.999);
        const rectAtEnd = parseInsetRect(atEnd.layers[0].clipPathCss, 100, 50);
        expect(rectAtEnd?.w).toBeGreaterThan(90);
    });
});

describe('parseInsetRect', () => {
    it('parses a 4-value inset() into a clip rectangle', () => {
        expect(parseInsetRect('inset(0 80% 0 0)', 100, 50)).toEqual({ x: 0, y: 0, w: 20, h: 50 });
    });

    it('returns null for anything that is not an inset()', () => {
        expect(parseInsetRect(undefined, 100, 50)).toBeNull();
        expect(parseInsetRect('none', 100, 50)).toBeNull();
    });
});

describe('transitionAt — same-track tie + clamp', () => {
    it('two clips on the SAME track overlapping: the later array entry wins', () => {
        const tracks = [track()];
        const clips = [
            clip({ id: 'first', trackIndex: 0, startTime: 0, duration: 10 }),
            clip({ id: 'second', trackIndex: 0, startTime: 0, duration: 10 }),
        ];
        const { layers } = transitionAt(clips, tracks, 5);
        expect(layers.map(l => l.clip.id)).toEqual(['second']);
    });

    it('clampSourceTime clamps into [0, mediaDuration], unclamped when duration is unknown', () => {
        expect(clampSourceTime(-5, 10)).toBe(0);
        expect(clampSourceTime(15, 10)).toBe(10);
        expect(clampSourceTime(5, 10)).toBe(5);
        expect(clampSourceTime(500, 0)).toBe(500);
    });
});

describe('textLayersAt', () => {
    it('selects active text clips sorted bottom-to-top by trackIndex', () => {
        const tracks = [track(), track(), track()];
        const clips = [
            clip({
                id: 'top', type: 'text', trackIndex: 2, startTime: 0, duration: 5,
                source: source({ id: 'top', type: 'text', trackIndex: 2, startTime: 0, duration: 5, textStyle: DEFAULT_TEXT_STYLE }),
            }),
            clip({
                id: 'bottom', type: 'text', trackIndex: 0, startTime: 0, duration: 5,
                source: source({ id: 'bottom', type: 'text', trackIndex: 0, startTime: 0, duration: 5, textStyle: DEFAULT_TEXT_STYLE }),
            }),
        ];
        expect(textLayersAt(clips, tracks, 2).map(c => c.id)).toEqual(['bottom', 'top']);
    });

    it('a text clip with no textStyle never qualifies', () => {
        const tracks = [track()];
        const clips = [clip({ id: 'c', type: 'text', trackIndex: 0, startTime: 0, duration: 5, source: source({ id: 'c', type: 'text', startTime: 0, duration: 5 }) })];
        expect(textLayersAt(clips, tracks, 2)).toEqual([]);
    });

    it('outside its time window a text clip is not active', () => {
        const tracks = [track()];
        const clips = [clip({
            id: 'c', type: 'text', trackIndex: 0, startTime: 0, duration: 5,
            source: source({ id: 'c', type: 'text', startTime: 0, duration: 5, textStyle: DEFAULT_TEXT_STYLE }),
        })];
        expect(textLayersAt(clips, tracks, 10)).toEqual([]);
    });
});

describe('activeLetterboxAt', () => {
    it('an adjustment clip with letterbox.enabled supplies ratio/color/opacity', () => {
        const tracks = [track()];
        const clips = [clip({
            id: 'adj', type: 'adjustment', trackIndex: 0, startTime: 0, duration: 10,
            source: source({ id: 'adj', type: 'adjustment', startTime: 0, duration: 10, letterbox: { ...DEFAULT_LETTERBOX, enabled: true, aspectRatio: '2.35:1' } }),
        })];
        const lb = activeLetterboxAt(clips, tracks, 5);
        expect(lb).toMatchObject({ ratio: 2.35, color: '#000000', opacity: 1 });
    });

    it('no adjustment clip at time t means no letterbox', () => {
        const tracks = [track()];
        expect(activeLetterboxAt([], tracks, 5)).toBeNull();
    });

    it('disabled letterbox on the adjustment clip never fires', () => {
        const tracks = [track()];
        const clips = [clip({
            id: 'adj', type: 'adjustment', trackIndex: 0, startTime: 0, duration: 10,
            source: source({ id: 'adj', type: 'adjustment', startTime: 0, duration: 10, letterbox: { ...DEFAULT_LETTERBOX, enabled: false } }),
        })];
        expect(activeLetterboxAt(clips, tracks, 5)).toBeNull();
    });
});

describe('sound: track mute/solo', () => {
    it('trackAudible: a muted track is never audible', () => {
        expect(trackAudible(track(true, { muted: true }), false)).toBe(false);
    });

    it('trackAudible: when any track is solo, only solo tracks are audible', () => {
        expect(trackAudible(track(true, { solo: false }), true)).toBe(false);
        expect(trackAudible(track(true, { solo: true }), true)).toBe(true);
    });

    it('trackAudible: no solo anywhere means every unmuted track is audible', () => {
        expect(trackAudible(track(true), false)).toBe(true);
    });

    it('soundPlan drops clips on a muted track', () => {
        const tracks = [track(true, { muted: true }), track(true)];
        const clips = [
            clip({ id: 'muted-track', type: 'audio', trackIndex: 0 }),
            clip({ id: 'live', type: 'audio', trackIndex: 1 }),
        ];
        expect(soundPlan(clips, tracks).map(p => p.clipId)).toEqual(['live']);
    });

    it('soundPlan: soloing one track silences every other track', () => {
        const tracks = [track(true, { solo: true }), track(true)];
        const clips = [
            clip({ id: 'solo', type: 'audio', trackIndex: 0 }),
            clip({ id: 'not-solo', type: 'audio', trackIndex: 1 }),
        ];
        expect(soundPlan(clips, tracks).map(p => p.clipId)).toEqual(['solo']);
    });

    it('soundPlan: reversed clips carry `reversed: true` through to the plan', () => {
        const tracks = [track()];
        const clips = [clip({ id: 'r', type: 'audio', trackIndex: 0, reversed: true })];
        expect(soundPlan(clips, tracks)[0]).toMatchObject({ reversed: true });
    });
});
