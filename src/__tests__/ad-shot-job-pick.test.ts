/* ═══════════════════════════════════════════════════════════════
   t_4213c193 — the AD can change a shot's KIND (Text/Image/Audio to Video…).

   The hole (Axon, v1.97): the shot card's job menu could change an existing shot's kind
   (Text to Video / Image to Video / First & Last Frame / Audio to Video / Keyframes to Video /
   the sound jobs), but the AD had no tool for it — `makeSegment` only sets the job when it
   CREATES a shot, and `setShotSettings` / `setShotFormat` had no `job`.

   The fix is ONE shared door and THREE callers:
     · the shot card back's job menu  (SegmentCard.tsx)
     · the Properties panel's Kind row (SegmentSettings.tsx)
     · the AD's `setShotFormat` tool   (ad-muybridge-tools.ts, `job` option)
   All three call the SAME function — `pickShotJobFor` in `@/components/vpb/ltx/muybridge-handle`,
   which wraps the pure `pickShotJob` in `@/lib/segments`. It writes `{ job, jobPicked: true }`
   (t_3c7f5513: a pick wins over the canvas wiring pass) and REFUSES a job the shot's own model
   can't make — loudly, with the card's own greyed-row sentence (`cantMakeReasonAt`).

   These tests drive the REAL door + the REAL AD tool against a real segment store.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach } from 'vitest';
import { useSegments } from '@/stores/segment-store';
import { pickShotJobFor } from '@/components/vpb/ltx/muybridge-handle';
import { resolveJob, pickShotJob, pickAllowsJob, type Segment } from '@/lib/segments';
import { setShotFormat } from '@/lib/assistant-director/ad-muybridge-tools';
import type { Job } from '@/lib/capability-map';

const seg = (over: Partial<Segment> & { id: string }): Segment => ({
    timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5,
    job: 'text-to-video', source: { kind: 'words' },
    prompt: '', status: 'empty', createdAt: 1, updatedAt: 1,
    ...over,
} as Segment);

/** Seed the REAL store with one shot — the door reads/writes it, never a mock. */
function seed(over: Partial<Segment> = {}): Segment {
    const s = seg({ id: 'seg-shot-1', ...over });
    useSegments.setState({ segments: [s] });
    return s;
}
const live = () => useSegments.getState().segments.find((s) => s.id === 'seg-shot-1');

beforeEach(() => { useSegments.setState({ segments: [] }); });

/* ── The pure rule ─────────────────────────────────────────────────────────────────────── */

describe('pickShotJob — the pure decision (t_4213c193)', () => {
    it('writes { job, jobPicked: true } for a model-less shot (best available)', () => {
        const r = pickShotJob(seg({ id: 's1' }), 'audio-to-video', pickAllowsJob);
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.patch).toEqual({ job: 'audio-to-video', jobPicked: true });
    });

    it('REFUSES a job the shot\'s own model can\'t make, and never writes', () => {
        // LTX 2.5 Fast makes video jobs; text-to-music is a sound job it does not do.
        const pinned = seg({ id: 's1', modelPick: 'ltx-direct|ltx-2-5-fast' });
        const r = pickShotJob(pinned, 'text-to-music', pickAllowsJob, () => 'makes pictures, not sound');
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toContain('makes pictures, not sound');
    });

    it('allows a job the shot\'s own model CAN make', () => {
        const pinned = seg({ id: 's1', modelPick: 'ltx-direct|ltx-2-5-fast' });
        const r = pickShotJob(pinned, 'image-to-video', pickAllowsJob);
        expect(r.ok).toBe(true);
    });
});

/* ── The shared door (what the card + the panel + the AD all call) ─────────────────────── */

describe('pickShotJobFor — the ONE door (t_4213c193)', () => {
    it('changes an existing shot\'s kind and makes the pick STICK (jobPicked)', () => {
        seed({ job: 'text-to-video' });
        const r = pickShotJobFor('seg-shot-1', 'audio-to-video');
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.label).toBe('Audio to Video');
        expect(live()?.job).toBe('audio-to-video');
        expect(live()?.jobPicked).toBe(true);
    });

    it('the pick survives the canvas wiring pass (resolveJob honours jobPicked)', () => {
        seed({ job: 'text-to-video' });
        pickShotJobFor('seg-shot-1', 'text-to-video');
        // Two pictures wired in would normally derive first-last-frame; the pick wins.
        expect(resolveJob(live()!, { hasFirst: true, hasLast: true })).toBe('text-to-video');
    });

    it('then a second change — "make it text to video" — lands too', () => {
        seed({ job: 'text-to-video' });
        pickShotJobFor('seg-shot-1', 'audio-to-video');
        expect(live()?.job).toBe('audio-to-video');
        const r = pickShotJobFor('seg-shot-1', 'text-to-video');
        expect(r.ok).toBe(true);
        expect(live()?.job).toBe('text-to-video');
    });

    it('refuses loudly for an unknown shot (never a silent no-op)', () => {
        seed();
        const r = pickShotJobFor('nope', 'text-to-video');
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toContain('nope');
    });

    it('refuses loudly for a job the shot\'s model can\'t make — card wording', () => {
        seed({ job: 'text-to-video', modelPick: 'ltx-direct|ltx-2-5-fast' });
        const r = pickShotJobFor('seg-shot-1', 'text-to-music');
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason.length).toBeGreaterThan(10);
        // Nothing was written.
        expect(live()?.job).toBe('text-to-video');
        expect(live()?.jobPicked).toBeUndefined();
    });
});

/* ── The AD tool (the hole this card closes) ───────────────────────────────────────────── */

describe('setShotFormat — the AD can change a shot\'s kind (t_4213c193)', () => {
    it('exposes a `job` option in its params', () => {
        const p = setShotFormat.params?.find((x) => x.id === 'job');
        expect(p).toBeTruthy();
        expect(p?.options).toContain('audio-to-video');
        expect(p?.options).toContain('text-to-video');
    });

    it('the AD "change shot 1 to audio to video" changes the shot and says so', async () => {
        seed({ job: 'text-to-video' });
        const res = await setShotFormat.run({ segmentId: 'seg-shot-1', job: 'audio-to-video' });
        expect(res.ok).toBe(true);
        expect(res.message).toContain('Audio to Video');
        expect(live()?.job).toBe('audio-to-video');
        expect(live()?.jobPicked).toBe(true);
    });

    it('then "make it text to video" changes it back', async () => {
        seed({ job: 'audio-to-video', jobPicked: true });
        const res = await setShotFormat.run({ segmentId: 'seg-shot-1', job: 'text-to-video' });
        expect(res.ok).toBe(true);
        expect(res.message).toContain('Text to Video');
        expect(live()?.job).toBe('text-to-video');
    });

    it('reports the kind in data so the AD can read it back', async () => {
        seed({ job: 'text-to-video' });
        const res = await setShotFormat.run({ segmentId: 'seg-shot-1', job: 'image-to-video' });
        const data = res.data as { job?: Job; kind?: string } | undefined;
        expect(data?.job).toBe('image-to-video');
        expect(data?.kind).toBe('Image to Video');
    });

    it('refuses a kind the shot\'s model can\'t make, loudly', async () => {
        seed({ job: 'text-to-video', modelPick: 'ltx-direct|ltx-2-5-fast' });
        const res = await setShotFormat.run({ segmentId: 'seg-shot-1', job: 'text-to-music' });
        expect(res.ok).toBe(false);
        expect(live()?.job).toBe('text-to-video');
    });

    it('still needs at least one setting when neither job nor format is given', async () => {
        seed();
        const res = await setShotFormat.run({ segmentId: 'seg-shot-1' });
        expect(res.ok).toBe(false);
        expect(String(res.message)).toContain('job');
    });

    it('a job-only call does NOT touch the format fields', async () => {
        seed({ job: 'text-to-video', resolution: '1080p' });
        await setShotFormat.run({ segmentId: 'seg-shot-1', job: 'image-to-video' });
        expect(live()?.resolution).toBe('1080p');
    });
});
