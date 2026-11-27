/* ═══════════════════════════════════════════════════════════════
   Tests for the AD tool showShot (AD-3 / Hole 4)
   ───────────────────────────────────────────────────────────────
   ONE action, TWO DOORS: the tool must call the SAME exported function the shot box's
   right-click "Show its card" calls — never an AD-only copy. So these tests assert the
   tool DELEGATES to `showShotOnCanvas`, targets by segment id (never position), and
   returns the card's foot line (kind · model). Errors are loud (ok:false + message).
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const findSpy = vi.fn();
const showDoor = vi.fn();
// The reader is what tells the tool whether Muybridge is open (null = it isn't).
const readerSpy = vi.fn();

// The app's own "bring a card into view" door — the very function the menu calls.
vi.mock('@/components/vpb/ltx/muybridge-handle', () => ({
  showShotOnCanvas: (id: string) => showDoor(id),
  getMuybridgeReader: () => readerSpy(),
  // The ONE model-name source the card face uses (AD-6: it takes the whole segment — job/duration/
  // modelPick — and returns the card foot's model, never a placeholder).
  shotModelName: (seg: { modelPick?: string }) => (seg.modelPick ? `MODEL(${seg.modelPick})` : 'no model for your keys'),
}));

// Minimal segment store: `findSpy` answers which shot exists, so we prove id targeting.
vi.mock('@/stores/segment-store', () => ({
  useSegments: {
    getState: () => ({ segments: { find: (f: (s: { id: string; job: string }) => boolean) => findSpy(f) } }),
  },
}));

import { showShot } from '@/lib/assistant-director/ad-muybridge-tools';

const SHOT = { id: 'seg-abc', job: 'text-to-video', modelPick: 'fal-ltx|ltx-2-fast' };

describe('showShot', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readerSpy.mockReturnValue(() => ({}));   // Muybridge is open
    findSpy.mockImplementation((f: (s: { id: string; job: string }) => boolean) => (f(SHOT) ? SHOT : undefined));
  });

  it('calls the SAME door the menu calls, by id, and returns the card foot (kind · model)', async () => {
    const r = await showShot.run({ segmentId: 'seg-abc' });
    expect(showDoor).toHaveBeenCalledWith('seg-abc');   // id, never position
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({ segmentId: 'seg-abc', foot: 'Text to Video · MODEL(fal-ltx|ltx-2-fast)' });
    expect(r.message).toMatch(/Text to Video/);          // the card-foot word is spoken back
  });

  it('loud error for an unknown segment id — points at readTimeline, never calls the door', async () => {
    const r = await showShot.run({ segmentId: 'seg-nope' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/no shot "seg-nope"/);
    expect(showDoor).not.toHaveBeenCalled();
  });

  it('loud error when Muybridge is not open', async () => {
    readerSpy.mockReturnValue(null);
    const r = await showShot.run({ segmentId: 'seg-abc' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Muybridge is not open/i);
    expect(showDoor).not.toHaveBeenCalled();
  });

  it('loud error when no segmentId is given', async () => {
    const r = await showShot.run({});
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Which shot/i);
    expect(showDoor).not.toHaveBeenCalled();
  });
});
