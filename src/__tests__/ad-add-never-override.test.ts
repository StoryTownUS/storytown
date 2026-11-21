/* ═══════════════════════════════════════════════════════════════
   ADD, NEVER OVERRIDE (owner directive, 2026-10-23) — what the AD makes lands on a NEW track.

   THE RULE: the AD going the extra mile is GOOD — when something it needs is missing and it can
   make it (music, a shot, a picture) it should make it. It must NEVER overwrite, delete, replace
   or re-cut what the director already put on the Muybridge timeline unless the director directly
   asked for that exact change.

   Live case: asked to cut to the director's temp-soundtrack.wav (not found), the AD made its own
   ElevenLabs score (good) but put it in place of the director's music and cut 8 shots to fit (bad).

   These tests pin (DO #2) every AD-made shot lands on a NEW track, through the editor's OWN
   add-track door, and (DO #3) an edit is refused when it would land on a track holding the
   director's clips.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Segment } from '@/lib/segments';

/* ── The Muybridge handle's doors, as the AD tools use them. The tools import
   `@/components/vpb/ltx/muybridge-handle`; the real module keeps its doors on a global, so the
   tests register their own stand-ins on the SAME module (register* functions), which is exactly
   what the bridge does while Muybridge is mounted. ── */
import {
    registerMuybridgeReader, registerSegmentAdder, registerSegmentMaker,
    registerTrackAdder, tracksHoldingClips, type TimelineSnapshot,
} from '@/components/vpb/ltx/muybridge-handle';

/* ── Timeline snapshot the tools read ─────────────────────────────────────────────────────── */

function snap(tracks: Array<{ id: string; name: string; kind: string }>, clips: Array<{ id: string; trackId: string; kind: string; start: number; end: number }>): TimelineSnapshot {
    return {
        shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [],
        tracks: tracks.map((t) => ({ ...t, muted: false, locked: false })),
        clips: clips.map((c) => ({
            id: c.id, trackId: c.trackId, trackName: null, kind: c.kind,
            start: c.start, end: c.end, duration: c.end - c.start, name: c.id, assetId: null,
            sourceIn: 0, sourceOut: null, speed: 1, muted: false,
        })),
        segments: [], pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null,
        selectedClipIds: [], length: clips.reduce((m, c) => Math.max(m, c.end), 0),
    };
}

/* ── Stand-in doors ───────────────────────────────────────────────────────────────────────── */

/** Tracks the editor's own addTrack door handed back, in order. */
let ADDED_TRACKS: Array<{ kind: 'video' | 'audio'; trackId: string; trackName: string }> = [];
/** What the AD told the segment adder to place: the trackId it asked for (null = it let the app pick). */
let PLACED_ON: Array<{ trackId?: string; job?: string; start: number }> = [];

function wireDoors(opts: { snapshot: TimelineSnapshot }) {
    registerMuybridgeReader(() => opts.snapshot);
    // The editor's OWN add-track door (the "+ V / + A" action): mints the next track id.
    registerTrackAdder((kind) => {
        const n = ADDED_TRACKS.filter((t) => t.kind === kind).length + 1;
        const trackId = `track-${kind}-${n}`;
        const trackName = `${kind === 'audio' ? 'A' : 'V'}${n}`;
        ADDED_TRACKS.push({ kind, trackId, trackName });
        // The editor really appends the track — mirror it into the snapshot the reader returns.
        opts.snapshot.tracks.push({ id: trackId, name: trackName, kind, muted: false, locked: false });
        return { ok: true, trackId, trackName, kind };
    });
    // The "new shot here" door: records the trackId the AD asked for and mints the segment.
    registerSegmentAdder((a) => {
        PLACED_ON.push({ trackId: a.trackId, job: a.job, start: a.start });
        return { ok: true, segment: { id: 'seg-new', trackId: a.trackId ?? '', start: a.start, duration: a.duration ?? 5, job: a.job ?? 'text-to-video' } as Segment };
    });
    // The card's own Make it: succeeds with a fake take.
    registerSegmentMaker(async (id: string) => ({ ok: true, segmentId: id, clipId: 'clip-1', take: 1, engine: 'Test Engine', seconds: 5, newTake: false }));
}

/* ── Pure helpers ─────────────────────────────────────────────────────────────────────────── */

describe('tracksHoldingClips (pure) — the director\'s tracks, by id', () => {
    it('returns the ids of tracks that hold a clip, resolved through trackIndex', () => {
        const held = tracksHoldingClips(
            [{ id: 'V1' }, { id: 'V2' }, { id: 'A1' }],
            [{ trackIndex: 0 }, { trackIndex: 2 }],
        );
        expect([...held].sort()).toEqual(['A1', 'V1']);
        expect(held.has('V2')).toBe(false);       // no clip on V2 → the AD may add there
    });
    it('ignores a clip whose trackIndex points at no track (never a phantom id)', () => {
        expect([...tracksHoldingClips([{ id: 'V1' }], [{ trackIndex: 7 }])]).toEqual([]);
    });
});

describe('trackKindForJob (pure) — where a job\'s result lives', () => {
    it('voice / music / SFX land on a SOUND track', async () => {
        const { trackKindForJob } = await import('@/lib/assistant-director/ad-muybridge-tools');
        expect(trackKindForJob('text-to-speech')).toBe('audio');
        expect(trackKindForJob('text-to-music')).toBe('audio');
        expect(trackKindForJob('text-to-sfx')).toBe('audio');
    });
    it('pictures / video land on a VIDEO track', async () => {
        const { trackKindForJob } = await import('@/lib/assistant-director/ad-muybridge-tools');
        expect(trackKindForJob('text-to-video')).toBe('video');
        expect(trackKindForJob('image-to-video')).toBe('video');
        expect(trackKindForJob('keyframes')).toBe('video');
    });
});

/* ── DO #2 — what the AD makes lands on a NEW track ─────────────────────────────────────────── */

describe('makeSegment: an AD-made shot lands on a NEW track (DO #2)', () => {
    beforeEach(() => { vi.resetModules(); ADDED_TRACKS = []; PLACED_ON = []; });

    it('music the AD makes goes on a NEW sound track, never the director\'s music track', async () => {
        // The director's music sits on A1 (holding a clip). The AD makes a score of its own.
        const timeline = snap(
            [{ id: 'V1', name: 'V1', kind: 'video' }, { id: 'A1', name: 'A1', kind: 'audio' }],
            [{ id: 'music-1', trackId: 'A1', kind: 'audio', start: 0, end: 30 }],
        );
        wireDoors({ snapshot: timeline });
        const { makeSegment } = await import('@/lib/assistant-director/ad-muybridge-tools');

        const r = await makeSegment.run({ job: 'text-to-music', prompt: 'a warm string score', start: 31, duration: 10 });

        expect(r.ok).toBe(true);
        // The editor's OWN add-track door was asked for a SOUND track; a brand-new track id came back.
        expect(ADDED_TRACKS).toEqual([{ kind: 'audio', trackId: 'track-audio-1', trackName: 'A1' }]);
        // The shot was placed on that NEW track — never on A1, which holds the director's music.
        expect(PLACED_ON).toEqual([{ trackId: 'track-audio-1', job: 'text-to-music', start: 31 }]);
        // DO #4: the reply says where it went and that the director's material is untouched.
        expect(String(r.message)).toMatch(/NEW sound track/);
        expect(String(r.message)).toMatch(/untouched/);
    });

    it('a picture/video the AD makes goes on a NEW video track, never the director\'s V1', async () => {
        const timeline = snap(
            [{ id: 'V1', name: 'V1', kind: 'video' }],
            [{ id: 'cut-1', trackId: 'V1', kind: 'video', start: 0, end: 20 }],
        );
        wireDoors({ snapshot: timeline });
        const { makeSegment } = await import('@/lib/assistant-director/ad-muybridge-tools');

        const r = await makeSegment.run({ job: 'text-to-video', prompt: 'a slow push over the valley', start: 21 });

        expect(r.ok).toBe(true);
        expect(ADDED_TRACKS).toEqual([{ kind: 'video', trackId: 'track-video-1', trackName: 'V1' }]);
        expect(PLACED_ON[0].trackId).toBe('track-video-1');
        expect(String(r.message)).toMatch(/NEW video track/);
    });

    it('re-making an EXISTING shot (a new take) adds no track and changes no track (nothing re-cut)', async () => {
        const timeline = snap([{ id: 'V1', name: 'V1', kind: 'video' }], [{ id: 'cut-1', trackId: 'V1', kind: 'video', start: 0, end: 20 }]);
        wireDoors({ snapshot: timeline });
        const { makeSegment } = await import('@/lib/assistant-director/ad-muybridge-tools');

        const r = await makeSegment.run({ segmentId: 'seg-existing' });

        expect(r.ok).toBe(true);
        expect(ADDED_TRACKS).toEqual([]);       // no new track for a take of an existing shot
        expect(PLACED_ON).toEqual([]);          // nothing was placed — the take is the only change
    });
});

/* ── DO #3 — a track the DIRECTOR named, and the one refusal ────────────────────────────────── */

describe('makeSegment: the named track is honoured, the director\'s cut is refused (DO #3)', () => {
    beforeEach(() => { vi.resetModules(); ADDED_TRACKS = []; PLACED_ON = []; });

    it('an explicit `track` is honoured as-is when it holds no clips (no new track is made)', async () => {
        const timeline = snap(
            [{ id: 'V1', name: 'V1', kind: 'video' }, { id: 'V2', name: 'V2', kind: 'video' }],
            [{ id: 'cut-1', trackId: 'V1', kind: 'video', start: 0, end: 20 }],
        );
        wireDoors({ snapshot: timeline });
        const { makeSegment } = await import('@/lib/assistant-director/ad-muybridge-tools');

        const r = await makeSegment.run({ job: 'text-to-video', prompt: 'a drone shot', start: 0, track: 'V2' });

        expect(r.ok).toBe(true);
        expect(ADDED_TRACKS).toEqual([]);                 // the director named an empty track — used as-is
        expect(PLACED_ON[0].trackId).toBe('V2');
    });

    it('REFUSES loudly when the named track holds the director\'s clips — never onto their cut', async () => {
        const timeline = snap([{ id: 'V1', name: 'V1', kind: 'video' }], [{ id: 'cut-1', trackId: 'V1', kind: 'video', start: 0, end: 20 }]);
        wireDoors({ snapshot: timeline });
        const { makeSegment } = await import('@/lib/assistant-director/ad-muybridge-tools');

        const r = await makeSegment.run({ job: 'text-to-video', prompt: 'a drone shot', start: 0, track: 'V1' });

        expect(r.ok).toBe(false);
        expect(String(r.message)).toMatch(/holds your clips/i);
        expect(ADDED_TRACKS).toEqual([]);                 // no track was added
        expect(PLACED_ON).toEqual([]);                    // nothing was placed onto their cut
    });

    it('with Muybridge closed (no add-track door) it fails loudly — never a silent no-op', async () => {
        registerTrackAdder(null);
        registerSegmentAdder(null);
        registerMuybridgeReader(null);
        const { makeSegment } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await makeSegment.run({ job: 'text-to-music', prompt: 'a theme', start: 0 });
        expect(r.ok).toBe(false);
        expect(String(r.message)).toMatch(/Muybridge/i);
    });
});

/* ── DO #2 continued — generateMusic / generateVideo go through makeShotAtEnd ──────────────── */

describe('makeShotAtEnd: the AD\'s own score lands on a NEW track, at the END of the film', () => {
    beforeEach(() => { vi.resetModules(); ADDED_TRACKS = []; PLACED_ON = []; });

    it('generateMusic\'s score goes on a NEW sound track — the director\'s music clip is untouched', async () => {
        const timeline = snap(
            [{ id: 'V1', name: 'V1', kind: 'video' }, { id: 'A1', name: 'A1', kind: 'audio' }],
            [
                { id: 'cut-1', trackId: 'V1', kind: 'video', start: 0, end: 30 },
                { id: 'music-1', trackId: 'A1', kind: 'audio', start: 0, end: 30 },
            ],
        );
        wireDoors({ snapshot: timeline });
        const { makeShotAtEnd } = await import('@/lib/assistant-director/ad-muybridge-tools');

        const r = await makeShotAtEnd('text-to-music', 'an eerie ambient score', 8);

        expect(r.ok).toBe(true);
        // It starts at the END of the film's sound (30 s) — a separate, later piece, not over the music.
        expect(PLACED_ON).toEqual([{ trackId: 'track-audio-1', job: 'text-to-music', start: 30 }]);
        // The music clip's range is exactly what it was — never moved, trimmed or replaced.
        const stillThere = timeline.clips.find((c) => c.id === 'music-1')!;
        expect([stillThere.start, stillThere.end]).toEqual([0, 30]);
    });
});
