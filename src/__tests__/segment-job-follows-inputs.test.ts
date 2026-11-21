/* ═══════════════════════════════════════════════════════════════
   Card KF-1 (2026-10-22) — the shot's TYPE follows what is plugged in.

   The owner, with screenshots: shots made by "Create shots" from music are stamped
   audio-to-video at birth. After "Unlink from sound" the timeline shows them unlinked,
   but the card still said "Audio to Video · LTX 2.5", kept the ♪ / +1.0s tail, and the
   model list only offered the 3 audio-to-video models. Wiring a picture in changed
   nothing. Owner rule: "the more I unlink the video from the audio, the audio needs to
   be dropped from the card and it needs to allow me to use all the other models."

   The rule, as ONE pure function (`jobFromInputs`) used by every door:
     sound linked                        → audio-to-video
     else 2 pictures (first AND last)    → first-last-frame
     else 1 picture (first/last/key)     → image-to-video
     else                                → text-to-video
   3+ pictures = keyframes is KF-3 (a TODO hook in segments.ts), NOT this card.

   t_2f9dcdbe (2026-10-25): the CHAIN was REMOVED — a shot never starts on the previous
   shot's last frame via a wire. To build on a frame you EXPORT it ("Export first/last
   frame") into a picture card and wire THAT in, so it counts as an ordinary picture.

   Only these FOUR video jobs are ever re-derived: a shot whose job is anything else
   (extend, video-to-video, retake, the sound jobs…) is left exactly as it is.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import {
    DERIVED_VIDEO_JOBS, inputFactsOf, jobFromInputs, keepModelPick,
    isSoundLinked, unlinkShots, linkShotToSound, type Segment,
} from '@/lib/segments';

const seg = (over: Partial<Segment> & { id: string }): Segment => ({
    timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5,
    job: 'audio-to-video', source: { kind: 'sound', clipId: 'clip-a' },
    prompt: '', status: 'empty', createdAt: 1, updatedAt: 1,
    ...over,
} as Segment);

/* ── The rule itself ──────────────────────────────────────────────────────────────────── */

describe('jobFromInputs — the four video jobs, in priority order', () => {
    it('sound linked → audio-to-video (the link IS the job)', () => {
        expect(jobFromInputs(seg({ id: 's1' }))).toBe('audio-to-video');
        // Even with two pictures wired in: a linked shot is made FOR its sound.
        expect(jobFromInputs(seg({ id: 's1' }), { hasFirst: true, hasLast: true })).toBe('audio-to-video');
    });

    it('an un-linked sound shot falls to its pictures/words — the sound is DROPPED', () => {
        const off = seg({ id: 's1', soundUnlinked: true });
        expect(isSoundLinked(off)).toBe(false);
        expect(jobFromInputs(off)).toBe('text-to-video');          // nothing else plugged in
        expect(jobFromInputs(off, { hasFirst: true })).toBe('image-to-video');
    });

    it('two pictures (first AND last) → first-last-frame', () => {
        expect(jobFromInputs(seg({ id: 's1', source: { kind: 'words' } }), { hasFirst: true, hasLast: true }))
            .toBe('first-last-frame');
    });

    it('one picture → image-to-video (a LAST alone still starts on a picture)', () => {
        expect(jobFromInputs(seg({ id: 's1', source: { kind: 'words' } }), { hasFirst: true })).toBe('image-to-video');
        expect(jobFromInputs(seg({ id: 's1', source: { kind: 'words' } }), { hasLast: true })).toBe('image-to-video');
    });

    it('an exported frame wired in is an ordinary picture → image-to-video (no chain — t_2f9dcdbe)', () => {
        // The old `chained` fact no longer exists; a frame from another shot reaches this card
        // only as a picture wire, which is exactly `hasFirst`.
        expect(jobFromInputs(seg({ id: 's1', source: { kind: 'words' } }), { hasFirst: true })).toBe('image-to-video');
    });

    it('nothing plugged in → text-to-video', () => {
        expect(jobFromInputs(seg({ id: 's1', source: { kind: 'words' } }))).toBe('text-to-video');
    });

    it('the shot\\u2019s OWN keys count as plugged in (facts omitted)', () => {
        expect(jobFromInputs(seg({ id: 's1', source: { kind: 'words' }, firstKey: 'k1' }))).toBe('image-to-video');
        expect(jobFromInputs(seg({ id: 's1', source: { kind: 'words' }, firstKey: 'k1', lastKey: 'k2' }))).toBe('first-last-frame');
        expect(jobFromInputs(seg({ id: 's1', source: { kind: 'words' }, lastKey: 'k2' }))).toBe('image-to-video');
    });

    it('a source picture (made from a picture, no key copy) → image-to-video', () => {
        expect(jobFromInputs(seg({ id: 's1', source: { kind: 'picture', assetId: 'pic-9' } }))).toBe('image-to-video');
    });

    // Review fix (KF-1): an unlinked sound shot keeps its AUDIO assetId in `source`;
    // that is not a picture, so it must fall through to text-to-video, not pose as one.
    it('an unlinked sound shot\u2019s AUDIO assetId is NOT a picture → text-to-video', () => {
        const off = seg({ id: 's1', soundUnlinked: true, source: { kind: 'sound', clipId: 'clip-a', assetId: 'audio-1' } });
        expect(jobFromInputs(off)).toBe('text-to-video');
        // …and it still becomes image-to-video the moment a REAL picture is wired in.
        expect(jobFromInputs(off, { hasFirst: true })).toBe('image-to-video');
    });

    it('a LINKED sound shot\u2019s audio assetId never turns it into image-to-video (sound wins)', () => {
        expect(jobFromInputs(seg({ id: 's1', source: { kind: 'sound', clipId: 'clip-a', assetId: 'audio-1' } })))
            .toBe('audio-to-video');
    });

    it('the shot\\u2019s current job is never read — calling it twice gives the same answer', () => {
        const off = seg({ id: 's1', soundUnlinked: true, job: 'extend' });
        const first = jobFromInputs(off, { hasFirst: true });
        expect(first).toBe('image-to-video');
        expect(jobFromInputs({ ...off, job: first }, { hasFirst: true })).toBe(first);   // stable, no compounding
    });
});

describe('DERIVED_VIDEO_JOBS — exactly the five, so nothing else is ever touched', () => {
    it('holds the five derived video jobs', () => {
        // KF-3a added 'keyframes' (3+ wired pictures → a Keyframes shot). The list is closed:
        // every job in it is a CONSEQUENCE of the shot's inputs, and nothing else may creep in.
        // owner GO 2026-11-14 (shot-mode): a source video / reference pictures derive the reference / video mode too.
        expect([...DERIVED_VIDEO_JOBS].sort()).toEqual(['audio-to-video', 'first-last-frame', 'image-to-video', 'keyframes', 'text-to-video', 'video-to-video']);
    });

    it('excludes every job this card must NOT re-derive', () => {
        for (const j of ['extend', 'retake', 'reframe', 'upscale-video', 'lipsync', 'hdr', 'text-to-speech', 'text-to-music', 'text-to-sfx'] as const) {
            expect(DERIVED_VIDEO_JOBS.has(j as never)).toBe(false);
        }
    });
});

/* ── The un-link door (the owner's actual bug) ────────────────────────────────────────── */

describe('unlinkShots — un-linking DROPS the sound job', () => {
    it('a shot made from music goes audio-to-video → text-to-video when nothing else is wired', () => {
        const [out] = unlinkShots([seg({ id: 's1' })]);
        expect(out.soundUnlinked).toBe(true);
        expect(out.source.clipId).toBe('clip-a');       // the memory stays (relink)
        expect(out.job).toBe('text-to-video');          // the ♪ and the tail are gone with it
    });

    it('a picture still wired in keeps the sound off and becomes image-to-video', () => {
        const [out] = unlinkShots([seg({ id: 's1' })], Date.now(), new Map([['s1', { hasFirst: true, hasLast: false }]]));
        expect(out.job).toBe('image-to-video');
    });

    it('two pictures wired in → first-last-frame', () => {
        const [out] = unlinkShots([seg({ id: 's1' })], Date.now(), new Map([['s1', { hasFirst: true, hasLast: true }]]));
        expect(out.job).toBe('first-last-frame');
    });

    it('the copies handed in are not mutated (pure)', () => {
        const before = seg({ id: 's1' });
        unlinkShots([before]);
        expect(before.job).toBe('audio-to-video');
        expect(before.soundUnlinked).toBeUndefined();
    });
});

describe('linkShotToSound — re-linking is still audio-to-video', () => {
    it('points the shot at the clip and re-derives audio-to-video', () => {
        const shot = seg({ id: 's1', source: { kind: 'words' }, soundUnlinked: true, firstKey: 'k1' });
        const out = linkShotToSound(shot, { clipId: 'clip-z', assetId: 'a-z', sourceIn: 2.5 });
        expect(out.job).toBe('audio-to-video');
        expect(isSoundLinked(out)).toBe(true);
        expect(out.source).toEqual({ kind: 'sound', clipId: 'clip-z', assetId: 'a-z', sourceIn: 2.5 });
        // The picture is remembered, not thrown away — re-unlinking drops back to it.
        expect(out.firstKey).toBe('k1');
        expect(jobFromInputs({ ...out, soundUnlinked: true })).toBe('image-to-video');
    });
});

/* ── Don't fight the user: the picked model ──────────────────────────────────────────── */

describe('keepModelPick — keep the pick when the new job still allows it', () => {
    const allows = (allowed: string[]) => (pick: string, _job: string) => allowed.includes(pick);

    it('keeps a pick the new job can use', () => {
        expect(keepModelPick('fal|ltx-pro', 'image-to-video', allows(['fal|ltx-pro']))).toBe('fal|ltx-pro');
    });

    it('drops a pick the new job cannot use (so the first allowed model takes over)', () => {
        expect(keepModelPick('fal|a2v-only', 'image-to-video', allows(['fal|ltx-pro']))).toBeUndefined();
    });

    it('nothing picked stays nothing picked (\\u201cbest available\\u201d is already right)', () => {
        expect(keepModelPick(undefined, 'text-to-video', allows(['fal|ltx-pro']))).toBeUndefined();
        expect(keepModelPick('', 'text-to-video', allows(['fal|ltx-pro']))).toBeUndefined();
    });
});

/* ── What the two doors read (one definition) ────────────────────────────────────────── */

describe('inputFactsOf — panel keys and canvas wires are one answer', () => {
    it('reads the panel\\u2019s own slots', () => {
        // KF-3 added `hasKeyframes` to InputFacts (3+ pictures = a Keyframes shot); it is
        // false here because no wire count was passed.
        // t_2f9dcdbe: `chained` is GONE from InputFacts (the CHAIN was removed). The three facts
        // left are the ones that feed the job rule.
        expect(inputFactsOf({ firstKey: 'k1' })).toEqual({ hasFirst: true, hasLast: false, hasKeyframes: false });
        expect(inputFactsOf({ firstKey: 'k1', lastKey: 'k2' })).toEqual({ hasFirst: true, hasLast: true, hasKeyframes: false });
        expect(inputFactsOf({})).toEqual({ hasFirst: false, hasLast: false, hasKeyframes: false });
    });

    it('a canvas wire counts exactly like a panel slot', () => {
        expect(inputFactsOf({}, { wiredStart: 'blob:x' })).toEqual({ hasFirst: true, hasLast: false, hasKeyframes: false });
        expect(inputFactsOf({}, { wiredEnd: 'blob:y' })).toEqual({ hasFirst: false, hasLast: true, hasKeyframes: false });
    });

    it('an exported-frame picture counts as an ordinary picture (no chain — t_2f9dcdbe)', () => {
        // There is no `chained` fact any more; a frame exported from another shot reaches this
        // card as a picture wire, so it is `hasFirst` like any other.
        const facts = inputFactsOf({}, { wiredStart: 'blob:exported-frame' });
        expect(facts.hasFirst).toBe(true);
        expect('chained' in facts).toBe(false);
    });

    it('a picture wired in beats a picture not yet set (both merge)', () => {
        expect(inputFactsOf({ lastKey: 'k2' }, { wiredStart: 'blob:x' }).hasFirst).toBe(true);
        expect(inputFactsOf({ lastKey: 'k2' }, { wiredStart: 'blob:x' }).hasLast).toBe(true);
    });
});
