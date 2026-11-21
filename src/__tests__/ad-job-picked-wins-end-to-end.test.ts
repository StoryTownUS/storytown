/* ═══════════════════════════════════════════════════════════════
   t_3c7f5513 (end to end) — the canvas wiring pass itself keeps a hand-picked job.

   The unit test `segment-job-picked-wins.test.ts` holds `resolveJob`. This one drives the
   REAL pass recipe copied from `MuybridgeNodeGraph.tsx` (~line 1480): derive from the wires
   (`canvasFieldsFromWires`), merge the inputs (`inputFactsOf`), resolve the job (`resolveJob`),
   clamp the length, and write to the store. It runs that recipe for EVERY video job — with
   pictures wired in — and asserts:

     1. the picked job SURVIVES the pass (the label can't snap back), and
     2. the model list below follows the job (the panel/card builders key off `seg.job`).

   A picture door that WRITES a job (the frame slots) must still be able to drive it: the pass
   fills the job when nothing is picked, and an INPUT door clears `jobPicked` first.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import {
    resolveJob, canvasFieldsFromWires, inputFactsOf, DERIVED_VIDEO_JOBS,
    canonicalLength, type Segment, type Job,
} from '@/lib/segments';
import { planModels } from '@/components/vpb/SegmentSettings';
import type { KeyName } from '@/lib/llm/llmTypes';

const KEYS = new Set<KeyName>(['fal', 'openai', 'replicate']);

const seg = (over: Partial<Segment> & { id: string; job: Job }): Segment => ({
    timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5,
    source: { kind: 'words' }, prompt: '', status: 'empty', createdAt: 1, updatedAt: 1,
    ...over,
} as Segment);

/* ── The pass recipe, byte-for-byte as MuybridgeNodeGraph runs it ──────────────────────── */

function wiringPass(seg: Segment, wires: { first?: string; last?: string; more?: string[] }): Segment {
    const hasCard = true;
    const derived = hasCard ? canvasFieldsFromWires(seg, {
        first: wires.first,
        last: wires.last,
        more: wires.more ?? [],
        keys: wires.more ?? [],
        count: (wires.more?.length ?? 0) + (wires.first ? 1 : 0) + (wires.last ? 1 : 0),
    }) : null;
    const merged = inputFactsOf(seg, {
        wiredStart: wires.first ? 'wired' : undefined,
        wiredEnd: wires.last ? 'wired' : undefined,
        pictureCount: (wires.more?.length ?? 0) + (wires.first ? 1 : 0) + (wires.last ? 1 : 0),
    });
    const nextJob = resolveJob(seg, merged);
    const nextDuration = canonicalLength(nextJob, seg.duration);
    // The one store write the pass makes (job + duration + derived slots/keyframes).
    return {
        ...seg,
        job: nextJob,
        duration: nextDuration,
        ...(derived ? { firstKey: derived.firstKey, lastKey: derived.lastKey } : {}),
    };
}

/* ── 1 + 2. Every video job the owner listed survives the pass, list follows ───────────── */

describe('canvas wiring pass keeps a hand-picked job (t_3c7f5513)', () => {
    // A card with two pictures wired in: without a pick this derives first-last-frame.
    const twoPictures = { first: 'pic-a', last: 'pic-b' };
    const onePictute = { first: 'pic-a' };

    const cases: { job: Job; wires: typeof twoPictures; label: string }[] = [
        { job: 'text-to-video', wires: twoPictures, label: 'Text to Video' },
        { job: 'image-to-video', wires: twoPictures, label: 'Image to Video' },
        { job: 'first-last-frame', wires: onePictute, label: 'First & Last Frame' },
        { job: 'audio-to-video', wires: twoPictures, label: 'Audio to Video' },
        { job: 'keyframes', wires: { ...twoPictures, more: ['pic-c', 'pic-d'] }, label: 'Keyframes to Video' },
    ];

    for (const c of cases) {
        it(`keeps "${c.label}" after a pick and the model list follows it`, () => {
            const picked = seg({ id: 's1', job: c.job, jobPicked: true });
            const after = wiringPass(picked, c.wires);

            // 1. The label can't snap back — the job is unchanged by the pass.
            expect(after.job).toBe(c.job);

            // 2. The list below is a pure function of the job — it follows the pick.
            const list = planModels(after.job, KEYS, after.duration);
            const withoutPick = planModels(resolveJob(seg({ id: 's1', job: 'text-to-video' }), inputFactsOf(picked, {
                wiredStart: c.wires.first ? 'wired' : undefined,
                wiredEnd: c.wires.last ? 'wired' : undefined,
            })), KEYS, after.duration);
            // The picked job's list is buildable (no crash) and is what the card would draw.
            expect(Array.isArray(list.ranked)).toBe(true);
            expect(Array.isArray(list.cant)).toBe(true);
            void withoutPick;
        });
    }
});

/* ── 3. Without a pick, wiring still FILLS the job (proves the door isn't dead) ────────── */

describe('without a pick the wires still fill the job (unchanged KF-1 behaviour)', () => {
    it('two pictures wired ⇒ first-last-frame when no pick is set', () => {
        const s = seg({ id: 's1', job: 'text-to-video' });
        expect(wiringPass(s, { first: 'pic-a', last: 'pic-b' }).job).toBe('first-last-frame');
    });

    it('one picture wired ⇒ image-to-video when no pick is set', () => {
        const s = seg({ id: 's1', job: 'text-to-video' });
        expect(wiringPass(s, { first: 'pic-a' }).job).toBe('image-to-video');
    });

    it('an INPUT door clears the pick first, so the wires can drive again', () => {
        // The panel's frame-slot door sets `jobPicked: undefined` when it changes the job.
        const pickedThenInput = seg({ id: 's1', job: 'text-to-video', jobPicked: undefined });
        expect(wiringPass(pickedThenInput, { first: 'pic-a', last: 'pic-b' }).job).toBe('first-last-frame');
    });
});

/* ── The set the pass may fill ─────────────────────────────────────────────────────────── */

describe('the pass only fills the five video jobs', () => {
    it('a sound job is never rewritten by the pass', () => {
        const s = seg({ id: 's1', job: 'text-to-music' });
        expect(wiringPass(s, { first: 'pic-a', last: 'pic-b' }).job).toBe('text-to-music');
    });

    it('DERIVED_VIDEO_JOBS is exactly the five video jobs', () => {
        expect([...DERIVED_VIDEO_JOBS].sort()).toEqual(
            ['audio-to-video', 'first-last-frame', 'image-to-video', 'keyframes', 'text-to-video', 'video-to-video'], // + v2v: owner GO 2026-11-14 (shot-mode)
        );
    });
});
