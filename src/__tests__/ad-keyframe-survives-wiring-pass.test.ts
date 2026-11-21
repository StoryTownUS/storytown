/* ═══════════════════════════════════════════════════════════════
   AD-5 (2026-10-23) — an AD-wired keyframe picture must SURVIVE the canvas wiring pass.

   LIVE BUG (Axon test, main 27526c2d): `setSegmentPicture slot:'keyframe'` on a First & Last
   shot replied "its kind is now Keyframes" — and the card stayed "First & Last Frame" a moment
   later. Cause: the canvas is the ONE truth about what is plugged into a shot. The wiring pass
   in `MuybridgeNodeGraph.tsx` rebuilds `seg.keyframes` from the WIRED pictures
   (`facts.pictureKeys`), so a picture written straight to the segment with NO picture node and
   NO wire behind it is wiped on the very next pass — back to the 2 wired pictures, back to
   first-last-frame. The AD said one thing, the canvas said another.

   The fix follows the card's own rule: the AD must add/replace the picture the SAME way a user
   does — a picture node + an edge into the shot card, through the graph's OWN door. Then the
   wiring pass derives the keyframes list and the job itself, exactly as for a hand-drawn wire.

   This test drives the REAL `setShotPicture`, with the canvas's OWN wire door registered the way
   `MuybridgeNodeGraph` registers it while mounted, then runs the wiring pass's OWN recipe
   (`keyframesFromWires(pictureKeys, …)` + `jobFromInputs`) over the wires the door left behind —
   the same pure functions the canvas pass calls.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { keyframesFromWires, jobFromInputs, inputFactsOf, type Segment } from '@/lib/segments';

/* ── The in-memory segment store the real `setShotPicture` writes through ───────────────── */

let SEGS: Segment[] = [];
const updateSpy = vi.fn((id: string, p: Partial<Segment>) => {
    const i = SEGS.findIndex((s) => s.id === id);
    if (i >= 0) SEGS[i] = { ...SEGS[i], ...p };
});
vi.mock('@/stores/segment-store', () => ({
    useSegments: { getState: () => ({ segments: SEGS, update: (id: string, p: Partial<Segment>) => updateSpy(id, p) }) },
}));
vi.mock('@/stores/segment-wired-store', () => ({
    useSegmentWired: { getState: () => ({ byId: {} }) },
}));

/* ── The canvas graph door, registered exactly as `MuybridgeNodeGraph` does while mounted ──
   `registerCanvasPictureWirer(fn)` is the handle's own registration point; the canvas calls it
   on mount with its add-node+connect function. Here the spy behaves like the real one: it
   appends the wire, so the wiring pass can be run over it. */

interface Wire { source: string; target: string; targetHandle: string; key: string }
let WIRES: Wire[] = [];
const wireSpy = vi.fn((segmentId: string, key: string, slot: 'first' | 'last' | 'keyframe') => {
    const target = `segment-${segmentId}`;
    const targetHandle = slot === 'first' ? 'first' : slot === 'last' ? 'last' : 'more';
    if (slot !== 'keyframe') WIRES = WIRES.filter((w) => !(w.target === target && w.targetHandle === targetHandle));
    WIRES.push({ source: `pic-${key}`, target, targetHandle, key });
    return { nodeId: `pic-${key}`, edgeId: `edge-${key}` };
});

const { setShotPicture, registerCanvasPictureWirer } = await import('@/components/vpb/ltx/muybridge-handle');

const seg = (over: Partial<Segment> & { id: string }): Segment => ({
    timelineId: 'tl1', trackId: 'V1', start: 0, duration: 8,
    job: 'text-to-video', source: { kind: 'words' },
    prompt: '', status: 'empty', createdAt: 1, updatedAt: 1,
    ...over,
} as Segment);

/** The canvas wiring pass's EXACT recipe (MuybridgeNodeGraph ~1283–1309), reproduced: the
 *  keyframes list follows the WIRES, and the job follows `jobFromInputs`. */
function runWiringPass(seg0: Segment): Segment {
    const wireKeys = WIRES.filter((w) => w.target === `segment-${seg0.id}`).map((w) => w.key);
    const nextKeys = keyframesFromWires(wireKeys, seg0.keyframes, seg0.duration);
    const next: Segment = { ...seg0, keyframes: nextKeys.length ? nextKeys : undefined };
    const facts = inputFactsOf(next, {
        wiredStart: wireKeys.length ? 'wired' : undefined,
        wiredEnd: undefined,
        pictureCount: wireKeys.length,
    });
    return { ...next, job: jobFromInputs(next, facts) };
}

describe('AD-5: a keyframe picture wired through the canvas door survives the wiring pass', () => {
    beforeEach(() => {
        vi.clearAllMocks(); SEGS = []; WIRES = [];
        registerCanvasPictureWirer(wireSpy);   // the canvas is mounted
    });

    it('first + last wired, AD adds a 3rd → 3 keyframes and job keyframes AFTER the pass', () => {
        // A First & Last shot whose two pictures came off the canvas (wires exist).
        WIRES = [
            { source: 'pic-a', target: 'segment-s1', targetHandle: 'first', key: 'pic-a' },
            { source: 'pic-b', target: 'segment-s1', targetHandle: 'last', key: 'pic-b' },
        ];
        SEGS = [seg({
            id: 's1', job: 'first-last-frame', firstKey: 'pic-a', lastKey: 'pic-b',
            keyframes: [{ key: 'pic-a', at: 0 }, { key: 'pic-b', at: 8 }],
        })];

        const r = setShotPicture('s1', 'keyframe', 'pic-c');
        expect(r?.refused).toBeUndefined();
        // The AD spoke of Keyframes — and the canvas now SAYS the same thing.
        const after = runWiringPass(SEGS[0]);
        expect(after.keyframes?.length).toBe(3);
        expect(after.keyframes?.map((k) => k.key)).toContain('pic-c');
        expect(after.job).toBe('keyframes');
    });

    it('the AD added a real PICTURE NODE + WIRE (the canvas way), not a bare segment field', () => {
        WIRES = [
            { source: 'pic-a', target: 'segment-s2', targetHandle: 'first', key: 'pic-a' },
            { source: 'pic-b', target: 'segment-s2', targetHandle: 'last', key: 'pic-b' },
        ];
        SEGS = [seg({
            id: 's2', job: 'first-last-frame', firstKey: 'pic-a', lastKey: 'pic-b',
            keyframes: [{ key: 'pic-a', at: 0 }, { key: 'pic-b', at: 8 }],
        })];
        setShotPicture('s2', 'keyframe', 'pic-c');
        // ONE ACTION, TWO DOORS: the graph's own wire door was used, on the 'more' port.
        expect(wireSpy).toHaveBeenCalledWith('s2', 'pic-c', 'keyframe');
        expect(WIRES.some((w) => w.target === 'segment-s2' && w.targetHandle === 'more' && w.key === 'pic-c')).toBe(true);
    });

    it("slot 'first' REPLACES that wire (single consumer) — the pass keeps 3 keyframes", () => {
        WIRES = [
            { source: 'pic-a', target: 'segment-s3', targetHandle: 'first', key: 'pic-a' },
            { source: 'pic-b', target: 'segment-s3', targetHandle: 'last', key: 'pic-b' },
            { source: 'pic-c', target: 'segment-s3', targetHandle: 'more', key: 'pic-c' },
        ];
        SEGS = [seg({
            id: 's3', job: 'keyframes', firstKey: 'pic-a', lastKey: 'pic-b',
            keyframes: [{ key: 'pic-a', at: 0 }, { key: 'pic-c', at: 4 }, { key: 'pic-b', at: 8 }],
        })];
        setShotPicture('s3', 'first', 'pic-d');
        const wires = WIRES.filter((w) => w.target === 'segment-s3');
        expect(wires.filter((w) => w.targetHandle === 'first').map((w) => w.key)).toEqual(['pic-d']);
        expect(runWiringPass(SEGS[0]).keyframes?.length).toBe(3);
        // …and a plain first-picture swap must NOT have written a bare keyframes list.
        expect(updateSpy).not.toHaveBeenCalledWith('s3', expect.objectContaining({ keyframes: expect.anything() }));
    });

    it('refuses LOUDLY when the canvas is not mounted (no wire door registered)', () => {
        registerCanvasPictureWirer(null);      // Muybridge is closed
        SEGS = [seg({ id: 's4' })];
        expect(() => setShotPicture('s4', 'first', 'pic-a')).toThrowError(/Muybridge/i);
        expect(updateSpy).not.toHaveBeenCalled();   // nothing was written behind the refusal
    });
});
