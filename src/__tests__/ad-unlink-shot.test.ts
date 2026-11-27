/* ═══════════════════════════════════════════════════════════════
   Tests for the AD tool unlinkShot (AD-2 / Hole 1)
   ───────────────────────────────────────────────────────────────
   ONE action, TWO DOORS: the tool must call the SAME exported function the shot box's
   right-click Unlink calls — never an AD-only copy. So these tests assert the tool
   DELEGATES to that door (`unlinkShotFromSound` for music, `unlinkPictureOfShot` for
   picture), targets by segment id, and returns the shot's new type label.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const findSpy = vi.fn();
const soundDoor = vi.fn();
const pictureDoor = vi.fn();

// The shot's sound-unlink door and picture-unlink door — the very functions the menu calls.
vi.mock('@/components/vpb/ltx/StoryTownMenuItems', () => ({
  unlinkShotFromSound: (id: string) => soundDoor(id),
}));
const canvasPics = vi.fn();
const cutDoor = vi.fn();
vi.mock('@/components/vpb/ltx/muybridge-handle', () => ({
  unlinkPictureOfShot: (id: string) => pictureDoor(id),
  readCanvasShotPictures: (id: string) => canvasPics(id),
  getCanvasDisconnector: () => cutDoor,
  getCanvasEdgeReader: () => null,
}));

// Minimal segment store: `findSpy` answers which shot exists, so we can prove id targeting.
vi.mock('@/stores/segment-store', () => ({
  useSegments: {
    getState: () => ({ segments: Object.assign([{ id: 'seg-abc', job: 'keyframes', start: 0 }], { find: (f: (s: { id: string }) => boolean) => findSpy(f) }) }),
  },
}));

import { unlinkShot } from '@/lib/assistant-director/ad-muybridge-tools';

const SHOT = { id: 'seg-abc', job: 'keyframes' };

describe('unlinkShot', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: only seg-abc exists.
    findSpy.mockImplementation((f: (s: { id: string }) => boolean) => (f(SHOT) ? SHOT : undefined));
  });

  it("what='music' calls the SAME door the menu calls and returns the new type label", async () => {
    soundDoor.mockReturnValue({ segmentId: 'seg-abc', job: 'keyframes' });
    const r = await unlinkShot.run({ segmentId: 'seg-abc', what: 'music' });
    expect(soundDoor).toHaveBeenCalledWith('seg-abc');   // id, never position
    expect(pictureDoor).not.toHaveBeenCalled();
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({ segmentId: 'seg-abc', job: 'keyframes' });
    expect(r.message).toMatch(/Keyframes/);              // the card-foot word is spoken back
  });

  it("what='picture' calls the handle's unlinkPictureOfShot door", async () => {
    pictureDoor.mockReturnValue('pic-1');
    const r = await unlinkShot.run({ segmentId: 'seg-abc', what: 'picture' });
    expect(pictureDoor).toHaveBeenCalledWith('seg-abc');
    expect(soundDoor).not.toHaveBeenCalled();
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({ segmentId: 'seg-abc' });
    expect(cutDoor).not.toHaveBeenCalled();
  });

  /* H-RUN-39: a picture plugged in by a CANVAS CABLE (no stored first frame) — Unlink cuts that cable through the
     canvas's own cut door (the Shift/Alt-click path), and a cut that didn't stick is a loud failure. */
  it("what='picture' on a cable-wired picture cuts the cable with the canvas's own cut door", async () => {
    pictureDoor.mockReturnValue(null);
    const wired = { first: 'k1', keys: ['k1'], more: [], count: 1, dups: 0, firstNodeId: 'import-pic-1' };
    // H-RT-8: the canvas shows the cable until the cut, then (after its render) no longer — the tool waits for that.
    canvasPics.mockReturnValueOnce(wired).mockReturnValue({ keys: [], more: [], count: 0, dups: 0 });
    cutDoor.mockResolvedValue({ ok: true, message: 'cut', meaning: 'picture' });
    const r = await unlinkShot.run({ segmentId: 'seg-abc', what: 'picture' });
    expect(cutDoor).toHaveBeenCalledWith('import-pic-1', 'segment-seg-abc');
    expect(r.ok, r.message).toBe(true);
    expect(r.data).toMatchObject({ segmentId: 'seg-abc', cutFrom: 'import-pic-1' });
    canvasPics.mockReturnValue(wired);
    cutDoor.mockResolvedValue({ ok: false, message: 'the cable is still there' });
    const bad = await unlinkShot.run({ segmentId: 'seg-abc', what: 'picture' });
    expect(bad.ok).toBe(false);
    expect(bad.message).toMatch(/still there/);
    // H-RT-8: a cut the door calls ok but the canvas never shows → loud, never "un-linked".
    cutDoor.mockResolvedValue({ ok: true, message: 'cut', meaning: 'picture' });
    const stuck = await unlinkShot.run({ segmentId: 'seg-abc', what: 'picture' });
    expect(stuck.ok).toBe(false);
    expect(stuck.message).toMatch(/still shows the picture cable from import-pic-1/);
  });

  it('loud error when the shot is not linked to sound (door returns null)', async () => {
    soundDoor.mockReturnValue(null);
    const r = await unlinkShot.run({ segmentId: 'seg-abc', what: 'music' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/not linked to sound/i);
  });

  it('loud error for an unknown segment id — points at readTimeline', async () => {
    const r = await unlinkShot.run({ segmentId: 'seg-nope', what: 'music' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/no shot "seg-nope"/);
    expect(soundDoor).not.toHaveBeenCalled();
  });

  it('loud error when neither segmentId nor what is given', async () => {
    expect((await unlinkShot.run({ what: 'music' })).ok).toBe(false);
    expect((await unlinkShot.run({ segmentId: 'seg-abc' })).ok).toBe(false);
    expect(soundDoor).not.toHaveBeenCalled();
    expect(pictureDoor).not.toHaveBeenCalled();
  });
});
