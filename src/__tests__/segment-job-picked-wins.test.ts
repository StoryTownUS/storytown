/* ═══════════════════════════════════════════════════════════════
   t_3c7f5513 — a job the user PICKS by hand must stick.

   The owner: on the shot card, picking Text to Video / Audio to Video / First & Last Frame
   from the job menu did nothing — the label snapped straight back to the wired job 80 ms
   and 1.5 s later. Text to Music stuck, because the sound jobs are not in DERIVED_VIDEO_JOBS.

   Why: the canvas sync pass in MuybridgeNodeGraph re-derived the job from what was wired in
   for every VIDEO job (`canvasFieldsFromWires` → `jobFromInputs`), so a hand-picked video
   job was rewritten on the next pass.

   The rule, as ONE pure function (`resolveJob`) shared by the sync pass and these tests:
     seg.jobPicked === true            → keep seg.job   (the pick wins, outright)
     job not in DERIVED_VIDEO_JOBS     → keep seg.job   (extend / retake / sound jobs)
     otherwise                         → jobFromInputs  (wiring FILLS the job)
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import { resolveJob, DERIVED_VIDEO_JOBS, type Segment } from '@/lib/segments';

const seg = (over: Partial<Segment> & { id: string }): Segment => ({
    timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5,
    job: 'text-to-video', source: { kind: 'words' },
    prompt: '', status: 'empty', createdAt: 1, updatedAt: 1,
    ...over,
} as Segment);

/* ── A pick wins, for every video job, even with pictures wired in ─────────────────────── */

describe('resolveJob — a picked job wins (t_3c7f5513)', () => {
    const wiredTwoPictures = { hasFirst: true, hasLast: true };

    it('keeps a hand-picked Text to Video even when two pictures are wired in', () => {
        // Without the pick, wiring two pictures would derive first-last-frame.
        expect(resolveJob(seg({ id: 's1', job: 'text-to-video' }), wiredTwoPictures))
            .toBe('first-last-frame');
        // With the pick, the user's choice stands.
        expect(resolveJob(seg({ id: 's1', job: 'text-to-video', jobPicked: true }), wiredTwoPictures))
            .toBe('text-to-video');
    });

    it('keeps a hand-picked First & Last Frame even with nothing wired', () => {
        expect(resolveJob(seg({ id: 's1', job: 'first-last-frame', jobPicked: true }), {}))
            .toBe('first-last-frame');
    });

    it('keeps a hand-picked Image to Video even when a sound is linked', () => {
        const linked = seg({ id: 's1', job: 'image-to-video', jobPicked: true, source: { kind: 'sound', clipId: 'clip-a' } });
        expect(resolveJob(linked, {})).toBe('image-to-video');
    });

    it('keeps a hand-picked Keyframes to Video', () => {
        expect(resolveJob(seg({ id: 's1', job: 'keyframes', jobPicked: true }), { hasKeyframes: true }))
            .toBe('keyframes');
    });

    it('keeps a hand-picked Text to Music (a job outside the video set) — it always stuck', () => {
        expect(resolveJob(seg({ id: 's1', job: 'text-to-music', jobPicked: true }), {})).toBe('text-to-music');
    });
});

/* ── Without a pick, wiring still FILLS the job (Card KF-1 behaviour, unchanged) ────────── */

describe('resolveJob — wiring still fills the job while nothing is picked', () => {
    it('derives first-last-frame from two pictures when no pick is set', () => {
        expect(resolveJob(seg({ id: 's1', job: 'text-to-video' }), { hasFirst: true, hasLast: true }))
            .toBe('first-last-frame');
    });

    it('derives image-to-video from one picture when no pick is set', () => {
        expect(resolveJob(seg({ id: 's1', job: 'text-to-video' }), { hasFirst: true })).toBe('image-to-video');
    });

    it('derives text-to-video when nothing is wired and no pick is set', () => {
        expect(resolveJob(seg({ id: 's1', job: 'keyframes' }), {})).toBe('text-to-video');
    });

    it('leaves a job outside the video set alone when no pick is set', () => {
        expect(resolveJob(seg({ id: 's1', job: 'text-to-music' }), { hasFirst: true, hasLast: true }))
            .toBe('text-to-music');
    });
});

/* ── The set itself ───────────────────────────────────────────────────────────────────── */

describe('DERIVED_VIDEO_JOBS — the five video jobs wiring may fill', () => {
    it('holds exactly the video jobs that follow the wiring', () => {
        expect([...DERIVED_VIDEO_JOBS].sort()).toEqual(
            ['audio-to-video', 'first-last-frame', 'image-to-video', 'keyframes', 'text-to-video', 'video-to-video'], // + v2v: owner GO 2026-11-14 (shot-mode)
        );
    });
});
