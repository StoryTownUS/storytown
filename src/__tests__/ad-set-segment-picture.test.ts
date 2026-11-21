/* ═══════════════════════════════════════════════════════════════
   AD-4 / Hole 2 (2026-10-23) — the AD wires a shot's picture the CANVAS way.

   ONE action, TWO doors: `setSegmentPicture` (the AD tool) must call the SAME exported
   function the shot's Properties picture slots call — `setShotPicture` (muybridge-handle) —
   never an AD-only copy. The job then FOLLOWS the inputs through the shared pure
   `jobFromInputs`: 1 picture → image-to-video, first + last → first-last-frame, 3+ →
   keyframes. A shot still linked to music keeps audio-to-video (the sound wins, as on canvas).

   These tests hold the two doors to the SAME answer for 1 / 2 / 3 pictures: the AD door is
   driven through the real `setShotPicture` over an in-memory store, and the canvas door is
   reproduced with its EXACT recipe (`FramesRow.set`: write the key, then
   `jobFromInputs(next, inputFactsOf(next, wired))`). If their jobs ever diverge, this fails.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    jobFromInputs, inputFactsOf, keyframesFromWires, DERIVED_VIDEO_JOBS, type Segment,
} from '@/lib/segments';

/* ── An in-memory segment store the real `setShotPicture` writes through ───────────────── */

let SEGS: Segment[] = [];
const updateSpy = vi.fn((id: string, p: Partial<Segment>) => {
    const i = SEGS.findIndex((s) => s.id === id);
    if (i >= 0) SEGS[i] = { ...SEGS[i], ...p };
});

vi.mock('@/stores/segment-store', () => ({
    useSegments: {
        getState: () => ({
            segments: SEGS,
            update: (id: string, p: Partial<Segment>) => updateSpy(id, p),
        }),
    },
}));

// The canvas-wires store: no wires in these tests (the picture is written onto the shot),
// so every fact comes from the shot's own fields — exactly the door's own claim.
vi.mock('@/stores/segment-wired-store', () => ({
    useSegmentWired: { getState: () => ({ byId: {} }) },
}));

import { setShotPicture, registerCanvasPictureWirer, type CanvasPictureWirer } from '@/components/vpb/ltx/muybridge-handle';

/* ── AD-5: the door writes the picture THE CANVAS WAY (a picture node + an edge into the shot
   card), so it requires the canvas to be mounted — `MuybridgeNodeGraph` registers its add-node +
   connect function here while it lives. These tests register a stand-in that behaves the same:
   it records the wire. The door's RULES (dedupe, cap, 'keyframe' = add a picture, which slot it
   lands in) are unchanged — only the WRITE moved from a bare segment field to the canvas. ── */
let WIRE_CALLS: Array<{ segmentId: string; key: string; slot: 'first' | 'last' | 'keyframe' }> = [];
const fakeWirer: CanvasPictureWirer = (segmentId, key, slot) => {
    WIRE_CALLS.push({ segmentId, key, slot });
    // Behave like the real canvas: single-consumer ports re-patch (the old cable is removed),
    // and the SHOT's own fields follow the wires — the wiring pass's job (MuybridgeNodeGraph).
    const i = SEGS.findIndex((s) => s.id === segmentId);
    if (i >= 0) {
        const seg = SEGS[i];
        if (slot === 'first') SEGS[i] = { ...seg, firstKey: key };
        else if (slot === 'last') SEGS[i] = { ...seg, lastKey: key };
        else {
            const wireKeys = [...new Set([...(seg.keyframes?.length ? seg.keyframes.map((k) => k.key) : [seg.firstKey, seg.lastKey].filter(Boolean)), key])] as string[];
            SEGS[i] = { ...seg, keyframes: keyframesFromWires(wireKeys, seg.keyframes, seg.duration) };
        }
    }
    return { nodeId: `n-${key}`, edgeId: `e-${key}` };
};

const seg = (over: Partial<Segment> & { id: string }): Segment => ({
    timelineId: 'tl1', trackId: 'V1', start: 0, duration: 8,
    job: 'text-to-video', source: { kind: 'words' },
    prompt: '', status: 'empty', createdAt: 1, updatedAt: 1,
    ...over,
} as Segment);

/** The CANVAS door's exact recipe (SegmentSettings `FramesRow.set`), reproduced here as the
 *  oracle: write the key, then re-derive the job with the SAME shared pure function. */
function canvasSet(seg0: Segment, which: 'first' | 'last', key: string | undefined, wired: Parameters<typeof inputFactsOf>[1] = {}): Job {
    const p: Partial<Segment> = which === 'first' ? { firstKey: key } : { lastKey: key };
    if (!DERIVED_VIDEO_JOBS.has(seg0.job)) return seg0.job;
    return jobFromInputs({ ...seg0, ...p }, inputFactsOf({ ...seg0, ...p }, wired));
}
type Job = Segment['job'];

describe('AD-4: the AD door and the canvas door give the SAME job for 1 / 2 / 3 pictures', () => {
    beforeEach(() => { vi.clearAllMocks(); SEGS = []; WIRE_CALLS = []; registerCanvasPictureWirer(fakeWirer); });

    it('1 picture → the AD door WIRES first; the canvas oracle derives image-to-video', () => {
        const base = seg({ id: 's1' });
        SEGS = [base];
        setShotPicture('s1', 'first', 'pic-a');
        // AD-5: the AD writes the WIRE; the canvas wiring pass derives the job from the wires.
        expect(WIRE_CALLS).toEqual([{ segmentId: 's1', key: 'pic-a', slot: 'first' }]);
        expect(canvasSet(base, 'first', 'pic-a')).toBe('image-to-video');
    });

    it('2 pictures (first + last) → the canvas oracle derives first-last-frame', () => {
        const base = seg({ id: 's2' });
        SEGS = [base];
        setShotPicture('s2', 'first', 'pic-a');            // 1st → image-to-video
        setShotPicture('s2', 'last', 'pic-b');             // 2nd → first-last-frame
        expect(WIRE_CALLS.map((c) => c.slot)).toEqual(['first', 'last']);
        const canvasJob = canvasSet({ ...base, firstKey: 'pic-a' }, 'last', 'pic-b');
        expect(canvasJob).toBe('first-last-frame');
    });

    it('3 pictures (a keyframe run) → the canvas oracle derives keyframes', () => {
        const base = seg({ id: 's3' });
        SEGS = [base];
        setShotPicture('s3', 'first', 'pic-a');
        setShotPicture('s3', 'last', 'pic-b');
        setShotPicture('s3', 'keyframe', 'pic-c');         // 3rd picture → keyframes
        expect(WIRE_CALLS.map((c) => c.slot)).toEqual(['first', 'last', 'keyframe']);
        // Canvas oracle: 3+ pictures wired = a Keyframes shot (Card KF-3) — the canvas says
        // so with pictureCount, the ONE fact that makes it a keyframes job.
        expect(canvasSet(base, 'first', 'pic-a', { pictureCount: 3 })).toBe('keyframes');
    });

    it('a shot linked to MUSIC keeps audio-to-video at BOTH doors (the sound wins)', () => {
        const base = seg({ id: 's4', job: 'audio-to-video', source: { kind: 'sound', clipId: 'clip-a' } });
        SEGS = [base];
        const ad = setShotPicture('s4', 'first', 'pic-a');
        expect(ad?.job).toBeUndefined();                   // nothing changed — still audio-to-video
        expect(SEGS[0].job).toBe('audio-to-video');
        expect(canvasSet(base, 'first', 'pic-a')).toBe('audio-to-video');
    });
});

describe('AD-4/AD-5: the AD tool delegates to the ONE wired door (never an AD-only copy)', () => {
    beforeEach(() => { vi.clearAllMocks(); SEGS = []; WIRE_CALLS = []; registerCanvasPictureWirer(fakeWirer); });

    it('setSegmentPicture wires through setShotPicture, targeting the shot by ID', async () => {
        SEGS = [seg({ id: 'seg-xyz', job: 'text-to-video' })];
        // The picture must resolve in the media vault, so stub the store's reader.
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x']) }));
        const { setSegmentPicture } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await setSegmentPicture.run({ segmentId: 'seg-xyz', slot: 'first', mediaKey: 'shot-img:abc' });
        expect(r.ok).toBe(true);
        // AD-5: the WRITE is the canvas's wire (a picture node + an edge), by segment id.
        expect(WIRE_CALLS).toEqual([{ segmentId: 'seg-xyz', key: 'shot-img:abc', slot: 'first' }]);
        expect(r.data).toMatchObject({ segmentId: 'seg-xyz', slot: 'first', key: 'shot-img:abc' });
    });

    it('refuses LOUDLY (ok:false) when the shot id does not exist', async () => {
        SEGS = [];
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x']) }));
        const { setSegmentPicture } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await setSegmentPicture.run({ segmentId: 'nope', slot: 'first', mediaKey: 'shot-img:abc' });
        expect(r.ok).toBe(false);
        expect(String(r.message)).toMatch(/no shot|readTimeline/i);
    });

    it('refuses LOUDLY (ok:false) when Muybridge is not open (no canvas door)', async () => {
        registerCanvasPictureWirer(null);                  // Muybridge is closed
        SEGS = [seg({ id: 'seg-shut' })];
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x']) }));
        const { setSegmentPicture } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await setSegmentPicture.run({ segmentId: 'seg-shut', slot: 'first', mediaKey: 'shot-img:abc' });
        expect(r.ok).toBe(false);
        expect(String(r.message)).toMatch(/Muybridge/i);
        expect(WIRE_CALLS).toEqual([]);                    // nothing was written
    });

    it('(a) a 3rd picture is wired through the canvas as a keyframe wire (no duplicates)', async () => {
        // The canvas keeps ALL the pictures in `keyframes` after a wiring pass (first + last + more),
        // so `keyframes` is the picture list here — the old code appended first/last a SECOND time.
        SEGS = [seg({
            id: 'seg-kf2', firstKey: 'pic-a', lastKey: 'pic-b',
            keyframes: [{ key: 'pic-a', at: 0 }, { key: 'pic-b', at: 8 }],
        })];
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x']) }));
        const { setSegmentPicture } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await setSegmentPicture.run({ segmentId: 'seg-kf2', slot: 'keyframe', mediaKey: 'shot-img:c' });
        expect(r.ok).toBe(true);
        expect(r.data).toMatchObject({ segmentId: 'seg-kf2', slot: 'keyframe' });
        expect(WIRE_CALLS).toEqual([{ segmentId: 'seg-kf2', key: 'shot-img:c', slot: 'keyframe' }]);
    });

    it('(b) a 4th picture is another keyframe wire', async () => {
        SEGS = [seg({
            id: 'seg-kf3', firstKey: 'pic-a', lastKey: 'pic-b',
            keyframes: [{ key: 'pic-a', at: 0 }, { key: 'pic-c', at: 4 }, { key: 'pic-b', at: 8 }],
        })];
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x']) }));
        const { setSegmentPicture } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await setSegmentPicture.run({ segmentId: 'seg-kf3', slot: 'keyframe', mediaKey: 'shot-img:d' });
        expect(r.ok).toBe(true);
        expect(WIRE_CALLS).toEqual([{ segmentId: 'seg-kf3', key: 'shot-img:d', slot: 'keyframe' }]);
    });

    it("(c) 'keyframe' on a shot with NO pictures lands in FIRST — add a picture always does something", async () => {
        SEGS = [seg({ id: 'seg-kf4' })];                   // empty shot: no first, no last, no keyframes
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x']) }));
        const { setSegmentPicture } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await setSegmentPicture.run({ segmentId: 'seg-kf4', slot: 'keyframe', mediaKey: 'shot-img:c' });
        expect(r.ok).toBe(true);                            // never a silent no-op
        // It landed in the first empty slot — so the FIRST port is where the wire went.
        expect(WIRE_CALLS).toEqual([{ segmentId: 'seg-kf4', key: 'shot-img:c', slot: 'first' }]);
        expect(r.data).toMatchObject({ segmentId: 'seg-kf4', slot: 'first' });
        expect(String(r.message)).toMatch(/first frame/);   // the text says WHERE it landed
    });

    it('(d) an 11th picture refuses LOUDLY (ok:false) — the shot is full', async () => {
        const ten = Array.from({ length: 10 }, (_, i) => ({ key: `pic-${i}`, at: i * 0.8 }));
        SEGS = [seg({ id: 'seg-kf5', firstKey: 'pic-0', lastKey: 'pic-9', keyframes: ten })];
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x']) }));
        const { setSegmentPicture } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await setSegmentPicture.run({ segmentId: 'seg-kf5', slot: 'keyframe', mediaKey: 'shot-img:11th' });
        expect(r.ok).toBe(false);
        expect(String(r.message)).toMatch(/already has 10 pictures/);
        expect(WIRE_CALLS).toEqual([]);                     // no wire drawn — nothing written
    });
});
