/* t_e40a799e — Keyframes move to INPUTS: numbered pictures 1..N, each with its time.
 *
 * Owner (2026-10-24): "keyframes belong in INPUTS, not Advanced." A Keyframes shot shows ALL
 * its pictures as a numbered list (1, 2, 3 … up to the MODEL's own cap), each with its time in
 * the shot; changing a time re-orders by time; a time outside the shot is refused LOUDLY.
 *
 * This file pins the parts that are pure / structural:
 *   − the cap comes from the model's OWN capability entry, never a hard-coded 5
 *     (`maxKeyframesOf`, the same reader the Inputs list uses);
 *   − the times the AD reads are `seg.keyframes` — ONE source, never a panel copy
 *     (`buildTimelineSnapshot`'s `segments[].keyframes`);
 *   − the Inputs body of `SegmentSettings.tsx` draws the numbered list and the Advanced tab
 *     no longer carries the old read-out row (a source-shape guard);
 *   − a time edit goes through the shared `setKeyframe` helper (identity by media key).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { maxKeyframesOf, type JobSpec } from '@/lib/capability-map';
import { MAX_KEYFRAMES, setKeyframe, type Keyframe } from '@/lib/segments';
import { buildTimelineSnapshot, type EditorStateLike } from '@/components/vpb/ltx/muybridge-handle';
import type { Segment } from '@/lib/segments';

const SRC = readFileSync(resolve(process.cwd(), 'src/components/vpb/SegmentSettings.tsx'), 'utf8');
const K = (n: number) => `shot:p1:pic-${n}`;

/* ── the cap: the model's own number, never a hard-coded 5 ──────────────────────────────── */

describe('keyframe cap — read from the model’s own capability entry', () => {
    it('FLUX 3’s limitsNote says “up to 10 keyframes” → 10', () => {
        const spec = { limitsNote: 'Keyframes-to-video: 3+ pictures pinned to moments - up to 10 keyframes {image_url, frame_index} with unique frame_index values' } as JobSpec;
        expect(maxKeyframesOf(spec, MAX_KEYFRAMES)).toBe(10);
    });

    it('a model that states a SMALLER own cap is honoured (never widened to 10)', () => {
        const spec = { limitsNote: 'at most 6 keyframes; duration 5-20 s' } as JobSpec;
        expect(maxKeyframesOf(spec, MAX_KEYFRAMES)).toBe(6);
    });

    it('a bigger stated cap is still held at our shared MAX (the models’ own ceiling)', () => {
        const spec = { extras: ['keyframes(<=64)'] } as JobSpec;
        expect(maxKeyframesOf(spec, MAX_KEYFRAMES)).toBe(MAX_KEYFRAMES);
    });

    it('nothing stated → our shared cap, and NEVER 5 spelled here', () => {
        expect(maxKeyframesOf(undefined, MAX_KEYFRAMES)).toBe(MAX_KEYFRAMES);
        expect(maxKeyframesOf({} as JobSpec, MAX_KEYFRAMES)).toBe(MAX_KEYFRAMES);
        expect(MAX_KEYFRAMES).not.toBe(5);
    });
});

/* ── the AD reads the SAME list (one source, no copy) ───────────────────────────────────── */

const editorState = (): EditorStateLike => ({
    editorModel: { timelines: [{ id: 'tl1', name: 'Main', tracks: [{ id: 'v1', name: 'V1', kind: 'video' }], clips: [] }] },
    session: { transport: { currentTime: 0, timelineInOutMap: {} } },
} as unknown as EditorStateLike);

const seg = (p: Partial<Segment>): Segment => ({
    id: 'seg-1', timelineId: 'tl1', trackId: 'v1', start: 0, duration: 10, job: 'keyframes',
    prompt: '', status: 'empty', createdAt: 0, updatedAt: 0, ...p,
} as Segment);

describe('AD snapshot — a keyframed shot hands over its picture times', () => {
    it('the segment entry carries key at, in TIME order (the list as stored)', () => {
        const out = buildTimelineSnapshot(editorState(), [
            seg({ keyframes: [{ key: K(3), at: 10 }, { key: K(1), at: 0 }, { key: K(2), at: 5 }] }),
        ], { activeTimelineId: 'tl1' });
        expect(out.segments[0].keyframes).toEqual([{ at: 0, key: K(1) }, { at: 5, key: K(2) }, { at: 10, key: K(3) }]);
    });

    it('a shot with no keyframes carries none (never an empty stub)', () => {
        const out = buildTimelineSnapshot(editorState(), [seg({ job: 'text-to-video', keyframes: undefined })], { activeTimelineId: 'tl1' });
        expect(out.segments[0].keyframes).toBeUndefined();
    });
});

/* ── a time edit: identity by media key, re-ordered by time ─────────────────────────────── */

describe('the Inputs list edits times through the shared helper', () => {
    const list: Keyframe[] = [{ key: K(1), at: 0 }, { key: K(2), at: 5 }, { key: K(3), at: 10 }];

    it('moving picture 2 to 7 s keeps its key and re-sorts by time', () => {
        const next = setKeyframe(list, K(2), 7, 10);
        expect(next.map(k => [k.key, k.at])).toEqual([[K(1), 0], [K(2), 7], [K(3), 10]]);
    });

    it('identity is the media key — two edits never swap pictures', () => {
        const next = setKeyframe(setKeyframe(list, K(3), 9, 10), K(2), 2, 10);
        expect(next.find(k => k.key === K(3))!.at).toBe(9);
        expect(next.find(k => k.key === K(2))!.at).toBe(2);
        expect(next.map(k => k.key)).toEqual([K(1), K(2), K(3)]);
    });
});

/* ── the panel’s own shape: the list lives in Inputs, Advanced has no Keyframes row ─────── */

describe('SegmentSettings — the numbered list is an INPUT', () => {
    it('renders a NUMBERED picture list with a per-picture seconds field', () => {
        expect(SRC).toContain('function PicturesRow');
        expect(SRC).toMatch(/kf-line__n/);          // the number
        expect(SRC).toMatch(/aria-label=\{`Picture \$\{i \+ 1\} time in seconds`\}/);  // its time
        expect(SRC).toMatch(/\+ Add picture/);
    });

    it('the Inputs tab draws PicturesRow for a keyframes shot (First/Last keeps its slots)', () => {
        expect(SRC).toMatch(/seg\.job === 'keyframes'\s*\?\s*<PicturesRow/);
        expect(SRC).toMatch(/<FramesRow/);           // the two-slot row still exists
    });

    it('the old Advanced read-out row is GONE (keyframes are not a second door)', () => {
        expect(SRC).not.toMatch(/<Row k="Keyframes">/);
        expect(SRC).not.toContain('dv-num dv-num--wide');
    });

    it('the cap comes from the model, never a hard-coded 5', () => {
        expect(SRC).toMatch(/keyframeCap\(chosen\?\.spec\)/);
        expect(SRC).toContain('maxKeyframesOf');
        // The list never pins a magic "5".
        expect(SRC).not.toMatch(/cap=\{5\}/);
    });

    it('a time outside the shot is refused LOUDLY, never silently clamped', () => {
        expect(SRC).toMatch(/is outside this shot/);
        expect(SRC).toMatch(/role="alert"/);
    });
});
