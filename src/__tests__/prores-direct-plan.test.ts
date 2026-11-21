/* ═══════════════════════════════════════════════════════════════
   MUYB-EXPORT-PRORES-2: `directProResPlan` — pure-helper tests.

   Fixture shapes mirror `muybridge-web-export.test.ts`'s `clip()`/`track()`/`source()`
   builders (same real `WebExportClip`/`Track`/`TimelineClip` fields) so this never
   drifts from what `transitionAt`/`textLayersAt`/`activeLetterboxAt`/`soundPlan`
   actually expect.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { directProResPlan, type DirectProResPlanInput } from '@/components/vpb/ltx/prores-export';
import type { WebExportClip } from '@/components/vpb/ltx/web-export';
import type { Track, TimelineClip } from '@ltx-editor/types/project-model';
import { DEFAULT_COLOR_CORRECTION, DEFAULT_TEXT_STYLE } from '@ltx-editor/types/project-model';

function track(enabled = true, extra: Partial<Track> = {}): Track {
    return { id: `t-${Math.random()}`, name: 'V', muted: false, locked: false, enabled, ...extra } as Track;
}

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

function clip(overrides: Partial<WebExportClip> & { id: string }): WebExportClip {
    return {
        id: overrides.id,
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

/** Two touching plain video clips on one track, each with a neutral `.source`
 *  (no transitions) — the baseline "should be direct" fixture used by several cases. */
function twoTouchingClips(): WebExportClip[] {
    return [
        clip({
            id: 'a', trackIndex: 0, startTime: 0, duration: 5, trimStart: 1,
            source: source({ id: 'a', startTime: 0, duration: 5, trimStart: 1 }),
        }),
        clip({
            id: 'b', trackIndex: 0, startTime: 5, duration: 5, trimStart: 2,
            source: source({ id: 'b', startTime: 5, duration: 5, trimStart: 2 }),
        }),
    ];
}

function baseInput(clips: WebExportClip[], tracks: Track[] = [track()]): DirectProResPlanInput {
    return { clips, tracks, subtitles: [], letterbox: null };
}

describe('directProResPlan', () => {
    it('(a) two touching clips -> direct, pieces in start order with correct srcStart/dur, stable under reversed array order', () => {
        const clips = twoTouchingClips();
        const plan = directProResPlan(baseInput(clips), { startSec: 0, endSec: 10 });
        expect(plan.direct).toBe(true);
        if (!plan.direct) throw new Error('expected direct');
        expect(plan.pieces).toEqual([
            { clipId: 'a', srcStartSec: 1, durSec: 5 },
            { clipId: 'b', srcStartSec: 2, durSec: 5 },
        ]);

        // Same clips, reversed array order -> identical plan (identity by id, never position).
        const reversedPlan = directProResPlan(baseInput([...clips].reverse()), { startSec: 0, endSec: 10 });
        expect(reversedPlan).toEqual(plan);
    });

    it('(b) a transition between the clips -> not direct, reason mentions transition', () => {
        const clips: WebExportClip[] = [
            clip({
                id: 'a', trackIndex: 0, startTime: 0, duration: 5,
                source: source({ id: 'a', startTime: 0, duration: 5, transitionOut: { type: 'dissolve', duration: 2 } }),
            }),
            clip({
                id: 'b', trackIndex: 0, startTime: 5, duration: 5,
                source: source({ id: 'b', startTime: 5, duration: 5, transitionIn: { type: 'dissolve', duration: 2 } }),
            }),
        ];
        const plan = directProResPlan(baseInput(clips), { startSec: 0, endSec: 10 });
        expect(plan.direct).toBe(false);
        if (plan.direct) throw new Error('expected not direct');
        expect(plan.reason).toMatch(/transition/i);
    });

    it('(c) a text clip on top -> not direct', () => {
        const clips: WebExportClip[] = [
            ...twoTouchingClips(),
            clip({
                id: 'title', type: 'text', trackIndex: 1, startTime: 0, duration: 10,
                source: source({ id: 'title', type: 'text', trackIndex: 1, startTime: 0, duration: 10, textStyle: DEFAULT_TEXT_STYLE }),
            }),
        ];
        const tracks = [track(), track()];
        const plan = directProResPlan(baseInput(clips, tracks), { startSec: 0, endSec: 10 });
        expect(plan.direct).toBe(false);
        if (plan.direct) throw new Error('expected not direct');
        expect(plan.reason).toMatch(/title/i);
    });

    it('(d) a 1 s gap between clips -> not direct', () => {
        const clips: WebExportClip[] = [
            clip({ id: 'a', trackIndex: 0, startTime: 0, duration: 5, source: source({ id: 'a', startTime: 0, duration: 5 }) }),
            clip({ id: 'b', trackIndex: 0, startTime: 6, duration: 5, source: source({ id: 'b', startTime: 6, duration: 5 }) }),
        ];
        const plan = directProResPlan(baseInput(clips), { startSec: 0, endSec: 11 });
        expect(plan.direct).toBe(false);
        if (plan.direct) throw new Error('expected not direct');
        expect(plan.reason).toMatch(/gap/i);
    });

    it('(e) subtitles present -> not direct', () => {
        const clips = twoTouchingClips();
        const input: DirectProResPlanInput = { clips, tracks: [track()], subtitles: [{ text: 'hi' }], letterbox: null };
        const plan = directProResPlan(input, { startSec: 0, endSec: 10 });
        expect(plan.direct).toBe(false);
        if (plan.direct) throw new Error('expected not direct');
        expect(plan.reason).toMatch(/subtitle/i);
    });

    it('(f) range cuts the first clip in half -> first piece srcStartSec shifted correctly', () => {
        const clips = twoTouchingClips(); // a: timeline [0,5) trimStart 1; b: timeline [5,10) trimStart 2
        const plan = directProResPlan(baseInput(clips), { startSec: 2.5, endSec: 10 });
        expect(plan.direct).toBe(true);
        if (!plan.direct) throw new Error('expected direct');
        // clip 'a' overlap is [2.5, 5) -> local offset 2.5 into the clip -> srcStart = trimStart(1) + 2.5 = 3.5, dur = 2.5
        expect(plan.pieces[0]).toEqual({ clipId: 'a', srcStartSec: 3.5, durSec: 2.5 });
        // clip 'b' is fully inside the range, unaffected.
        expect(plan.pieces[1]).toEqual({ clipId: 'b', srcStartSec: 2, durSec: 5 });
    });

    it('a letterbox set -> not direct', () => {
        const clips = twoTouchingClips();
        const input: DirectProResPlanInput = { clips, tracks: [track()], subtitles: [], letterbox: { ratio: 2.35, color: '#000', opacity: 1 } };
        const plan = directProResPlan(input, { startSec: 0, endSec: 10 });
        expect(plan.direct).toBe(false);
        if (plan.direct) throw new Error('expected not direct');
        expect(plan.reason).toMatch(/letterbox/i);
    });

    it('a non-default sound mix (volume changed) -> not direct, reason mentions the sound mix', () => {
        const clips: WebExportClip[] = [
            clip({ id: 'a', trackIndex: 0, startTime: 0, duration: 5, volume: 0.5, source: source({ id: 'a', startTime: 0, duration: 5 }) }),
            clip({ id: 'b', trackIndex: 0, startTime: 5, duration: 5, source: source({ id: 'b', startTime: 5, duration: 5 }) }),
        ];
        const plan = directProResPlan(baseInput(clips), { startSec: 0, endSec: 10 });
        expect(plan.direct).toBe(false);
        if (plan.direct) throw new Error('expected not direct');
        expect(plan.reason).toMatch(/sound/i);
    });

    it('a changed speed -> not direct', () => {
        const clips: WebExportClip[] = [
            clip({ id: 'a', trackIndex: 0, startTime: 0, duration: 5, speed: 2, source: source({ id: 'a', startTime: 0, duration: 5 }) }),
        ];
        const plan = directProResPlan(baseInput(clips), { startSec: 0, endSec: 5 });
        expect(plan.direct).toBe(false);
        if (plan.direct) throw new Error('expected not direct');
        expect(plan.reason).toMatch(/speed/i);
    });

    it('an empty range -> not direct', () => {
        const clips = twoTouchingClips();
        const plan = directProResPlan(baseInput(clips), { startSec: 5, endSec: 5 });
        expect(plan.direct).toBe(false);
        if (plan.direct) throw new Error('expected not direct');
        expect(plan.reason).toMatch(/range is empty/i);
    });
});
