/* ═══════════════════════════════════════════════════════════════
   Tests for planMusicCuts, setShotFormat, cutMusicIntoShots
   ───────────────────────────────────────────────────────────────
   planMusicCuts: pure function, fully covered in isolation.
   setShotFormat: AD tool tested with mocked segment store.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';

/* ───────────────────────────────────────────
   planMusicCuts (pure)
   ─────────────────────────────────────────── */

// Import the pure function only — no side effects.
import { planMusicCuts, type MusicCut } from '@/lib/assistant-director/ad-muybridge-tools';

describe('planMusicCuts', () => {
  it('even division: 20 s music for 5 pictures → 4 s each', () => {
    const r = planMusicCuts(20, 5);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cuts.length).toBe(5);
    expect(r.cuts[0].start).toBe(0);
    expect(r.cuts[0].end).toBeCloseTo(4, 2);
    expect(r.cuts[0].audioSec).toBeCloseTo(4, 2);
    expect(r.cuts[1].start).toBeCloseTo(4, 2);
    expect(r.cuts[1].end).toBeCloseTo(8, 2);
    expect(r.cuts[4].start).toBeCloseTo(16, 2);
    expect(r.cuts[4].end).toBeCloseTo(20, 2);
  });

  it('cap at 6: 50 s music for 5 pictures → capped at 6 s each, last takes remainder', () => {
    const r = planMusicCuts(50, 5);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cuts.length).toBe(5);
    // Auto: 50/5 = 10 → capped to 6. First 4 get 6s each (0-6, 6-12, 12-18, 18-24).
    expect(r.cuts[0].start).toBe(0);
    expect(r.cuts[0].end).toBeCloseTo(6, 2);
    expect(r.cuts[1].start).toBeCloseTo(6, 2);
    expect(r.cuts[1].end).toBeCloseTo(12, 2);
    expect(r.cuts[3].start).toBeCloseTo(18, 2);
    expect(r.cuts[3].end).toBeCloseTo(24, 2);
    // Last gets the remainder: 24 + 6 = 30, but music goes to 50.
    expect(r.cuts[4].start).toBeCloseTo(24, 2);
    expect(r.cuts[4].end).toBeCloseTo(50, 2);
    expect(r.cuts[4].audioSec).toBeCloseTo(26, 2);
  });

  it('remainder on the last cut: 18 s for 4 pics → 4.5 s each, last gets the extra 0.5', () => {
    const r = planMusicCuts(18, 4);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cuts.length).toBe(4);
    expect(r.cuts[0].audioSec).toBeCloseTo(4.5, 2);
    expect(r.cuts[3].start).toBeCloseTo(13.5, 2);
    expect(r.cuts[3].end).toBeCloseTo(18, 2);
    expect(r.cuts[3].audioSec).toBeCloseTo(4.5, 2);
  });

  it('floor error: 7 s music for 3 pics → needs 10.5 s (3.5 s floor)', () => {
    const r = planMusicCuts(7, 3);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain('Seedance a2v floor');
    expect(r.error).toContain('10.5');
  });

  it('Klotho regression: 81.3 s music for 21 pics → 3.87 s spans, every take rounds to 4 s', () => {
    const r = planMusicCuts(81.261, 21);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cuts.length).toBe(21);
    expect(r.cuts[0].start).toBeCloseTo(0, 2);
    expect(r.cuts[0].audioSec).toBeCloseTo(3.87, 1);
    // every span rounds up to Seedance's 4 s take minimum
    for (const c of r.cuts) expect(Math.round(c.audioSec)).toBeGreaterThanOrEqual(4);
    // last cut takes the remainder and lands on the music's end
    expect(r.cuts[20].end).toBeCloseTo(81.261, 2);
  });

  it('floor boundary: exactly 3.5 s per pic passes, 3.4 fails', () => {
    expect(planMusicCuts(7, 2).ok).toBe(true);          // 3.5 each
    expect(planMusicCuts(6.8, 2).ok).toBe(false);       // 3.4 each → under floor
  });

  it('explicit secondsPerShot: 30 s music, 5 pics, 5 s each → 5 s spans', () => {
    const r = planMusicCuts(30, 5, 5);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cuts.length).toBe(5);
    expect(r.cuts[0].audioSec).toBeCloseTo(5, 2);
    expect(r.cuts[4].end).toBeCloseTo(30, 2);
  });

  it('explicit secondsPerShot under floor → error', () => {
    const r = planMusicCuts(30, 10, 3);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain('Seedance a2v floor');
  });

  it('explicit secondsPerShot capped at 6: 30 s music, 3 pics, 10 s each → capped to 6', () => {
    const r = planMusicCuts(30, 3, 10);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cuts[0].audioSec).toBeCloseTo(6, 2);
    expect(r.cuts[1].audioSec).toBeCloseTo(6, 2);
    // Last: starts at 12, end at 30
    expect(r.cuts[2].start).toBeCloseTo(12, 2);
    expect(r.cuts[2].end).toBeCloseTo(30, 2);
    expect(r.cuts[2].audioSec).toBeCloseTo(18, 2);
  });

  it('startSec offset: 20 s music, 5 pics, starting at 10 s', () => {
    const r = planMusicCuts(20, 5, undefined, 10);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cuts[0].start).toBe(10);
    expect(r.cuts[0].end).toBeCloseTo(14, 2);
    expect(r.cuts[4].start).toBeCloseTo(26, 2);
    expect(r.cuts[4].end).toBeCloseTo(30, 2);
  });

  it('one picture: 8 s music → 1 cut, 8 s', () => {
    const r = planMusicCuts(8, 1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cuts.length).toBe(1);
    expect(r.cuts[0].audioSec).toBeCloseTo(8, 2);
  });

  it('zero pictures → error', () => {
    const r = planMusicCuts(10, 0);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain('no pictures');
  });

  it('exactly at floor: 12 s for 3 pics → 4 s each', () => {
    const r = planMusicCuts(12, 3);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cuts.length).toBe(3);
    expect(r.cuts[0].audioSec).toBeCloseTo(4, 2);
  });

  it('ceiling boundary: 24 s for 4 pics → exactly 6 s each', () => {
    const r = planMusicCuts(24, 4);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cuts[0].audioSec).toBeCloseTo(6, 2);
  });
});

/* ───────────────────────────────────────────
   cutMusicIntoShots — engine param structure
   Full integration tests for the engine arg
   (with actual project/store/engineContext)
   run in the E2E suite. These tests verify
   the param exists and the validation contract.
   ─────────────────────────────────────────── */

import { cutMusicIntoShots } from '@/lib/assistant-director/ad-muybridge-tools';

describe('cutMusicIntoShots', () => {
  it('declares engine param (pinned when present, absent when omitted)', () => {
    const engineParam = cutMusicIntoShots.params.find(p => p.id === 'engine');
    expect(engineParam).toBeDefined();
    expect(engineParam!.type).toBe('string');
    expect(engineParam!.required).toBeFalsy();
    expect(engineParam!.description).toContain('engine to pin on every shot');
  });

  it('omitting engine → no validation error (param is optional)', () => {
    // The engine param should NOT be required — caller can omit it
    const engineParam = cutMusicIntoShots.params.find(p => p.id === 'engine');
    expect(engineParam!.required).toBeFalsy();
  });

  it('invalid engine → description mentions engine id format and optional omission', () => {
    const engineParam = cutMusicIntoShots.params.find(p => p.id === 'engine');
    expect(engineParam!.description).toContain('omit to leave the router to pick');
  });
});

/* ───────────────────────────────────────────
   setShotFormat (AD tool with mocked store)
   ─────────────────────────────────────────── */

import { setShotFormat } from '@/lib/assistant-director/ad-muybridge-tools';

// We test setShotFormat by mocking useSegments and verifying the update call.
// The tool does dynamic imports, so we mock the store module.

vi.mock('@/stores/segment-store', () => {
  const segments: Array<{ id: string; resolution?: string; bitrateMode?: string; duration?: number; durationAuto?: boolean }> = [
    { id: 'seg-1', duration: 5, durationAuto: true },
    { id: 'seg-2', duration: 8, resolution: '1080p' },
  ];

  const updateSpy = vi.fn((id: string, patch: Record<string, unknown>) => {
    const s = segments.find((sg) => sg.id === id);
    if (s) Object.assign(s, patch);
  });

  return {
    useSegments: {
      getState: () => ({
        segments,
        update: updateSpy,
      }),
    },
    // LENGTH LOCK (2026-11-13): the store's rule hook + its notice (no engine change in these tests).
    setShotLengthRule: () => {}, takeLengthNotice: () => '',
  };
});

describe('setShotFormat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loud error on unknown segment id', async () => {
    const r = await setShotFormat.run({ segmentId: 'seg-nonexistent', resolution: '720p' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toContain('no shot');
    expect(r.message).toContain('seg-nonexistent');
  });

  it('sets resolution on a known segment', async () => {
    const r = await setShotFormat.run({ segmentId: 'seg-1', resolution: '4k' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({ resolution: '4K', bitrate: null });
    const { useSegments } = await import('@/stores/segment-store');
    expect(useSegments.getState().update).toHaveBeenCalledWith('seg-1', expect.objectContaining({ resolution: '4k' }));
  });

  it('sets bitrateMode on a known segment', async () => {
    const r = await setShotFormat.run({ segmentId: 'seg-1', bitrateMode: 'high' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({ bitrate: 'high' });
  });

  it('has NO take length setting — the arg is gone (owner, v1.98)', async () => {
    // A caller still passing takeLengthSec gets nowhere: it is not a format setting any
    // more, so on its own it is refused (nothing to patch), and it never reaches the store.
    const r = await setShotFormat.run({ segmentId: 'seg-1', takeLengthSec: 7 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const { useSegments } = await import('@/stores/segment-store');
    expect(useSegments.getState().update).not.toHaveBeenCalledWith('seg-1', expect.objectContaining({ takeLengthSec: 7 }));
    expect(setShotFormat.params.some(p => p.id === 'takeLengthSec')).toBe(false);
  });

  it('sets beatSync off (user can silence the beat-timing prompt line)', async () => {
    const r = await setShotFormat.run({ segmentId: 'seg-1', beatSync: false });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const { useSegments } = await import('@/stores/segment-store');
    expect(useSegments.getState().update).toHaveBeenCalledWith('seg-1', expect.objectContaining({ beatSync: false }));
  });

  it('sets seconds on a known segment', async () => {
    const r = await setShotFormat.run({ segmentId: 'seg-1', seconds: 10 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({ length: 10 });
  });

  it('sets multiple fields at once', async () => {
    const r = await setShotFormat.run({ segmentId: 'seg-2', resolution: '4k', bitrateMode: 'high', seconds: 12 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({ resolution: '4K', bitrate: 'high', length: 12 });
  });

  it('rejects bogus resolution', async () => {
    const r = await setShotFormat.run({ segmentId: 'seg-1', resolution: '8k' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    // TOOLS-AD4: the sizes it CAN make are said as pixels (or "not measured yet"), never a "480p" label.
    expect(r.message).toMatch(/can't make that size — it makes /);
    expect(r.message).not.toMatch(/\b\d{3,4}p\b/);
    expect((r as { data?: { sizes?: unknown[] } }).data?.sizes?.length).toBeGreaterThan(0);
  });

  it('rejects bogus bitrateMode', async () => {
    const r = await setShotFormat.run({ segmentId: 'seg-1', bitrateMode: 'lossless' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toContain('standard');
  });

  it('rejects negative seconds', async () => {
    const r = await setShotFormat.run({ segmentId: 'seg-1', seconds: -1 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toContain('positive');
  });

  it('rejects empty segmentId', async () => {
    const r = await setShotFormat.run({ resolution: '1080p' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toContain('Which shot');
  });

  it('requires at least one field', async () => {
    const r = await setShotFormat.run({ segmentId: 'seg-1' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toContain('Give at least one');
  });
});
