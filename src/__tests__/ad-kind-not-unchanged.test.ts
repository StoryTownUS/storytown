/* ═══════════════════════════════════════════════════════════════
   AD-10 (2026-10-23) — the two truth bugs left after AD-9.

   BUG 1 — the "Its kind is unchanged." LIE. `setSegmentPicture` reported the shot's kind from
   `res.job`, which `setShotPicture` reads a tick BEFORE the canvas wiring pass has re-derived
   it — so a call that really took the shot from First & Last Frame → Keyframes to Video still
   said "Its kind is unchanged." The result must instead derive the kind the SAME way the card
   foot does (from the canvas wires, through `jobFromInputs`) and say "it is now <card foot>".

   BUG 2 — the STALE CARD. The canvas wiring pass rebuilt `job`/`keyframes` from the wires but
   left `firstKey`/`lastKey` alone, so an orphan write from before AD-5 (a `lastKey` with no wire
   behind it) kept a wrong "First & Last Frame" foot line while `readShotPictures` said only one
   picture was wired. The wires are the ONE truth: for a shot that HAS a card on the canvas the
   pass re-derives firstKey/lastKey from the wires, so an orphan can't keep a wrong foot line.

   Both are held to the SAME pure functions the canvas pass uses, so the door and the pass can
   never disagree about what a shot is.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    jobFromInputs, inputFactsOf, keyframesFromWires, canvasFieldsFromWires, type Segment,
} from '@/lib/segments';
import { TOOL_NAME, JOB_LABEL } from '@/lib/capability-map';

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

/* ── The canvas's OWN wire door + picture reader, exactly as `MuybridgeNodeGraph` mounts them.
   The reader answers from the SAME wires the wirer left behind (the canvas's one truth). ── */

interface Wire { source: string; target: string; targetHandle: string; key: string }
let WIRES: Wire[] = [];
const wireSpy = vi.fn((segmentId: string, key: string, slot: 'first' | 'last' | 'keyframe') => {
    const target = `segment-${segmentId}`;
    const targetHandle = slot === 'first' ? 'first' : slot === 'last' ? 'last' : 'more';
    if (slot !== 'keyframe') WIRES = WIRES.filter((w) => !(w.target === target && w.targetHandle === targetHandle));
    WIRES.push({ source: `pic-${key}`, target, targetHandle, key });
    return { nodeId: `pic-${key}`, edgeId: `edge-${key}` };
});
const readerSpy = (segmentId: string) => {
    const target = `segment-${segmentId}`;
    const mine = WIRES.filter((w) => w.target === target);
    if (!mine.length) {
        // No wire at all — but the reader is only registered when the card is on the canvas.
        // The canvas's reader returns null when there is no `segment-<id>` NODE; in this harness
        // the card exists whenever the shot is in SEGS, so an empty port set is reported as such.
        return { first: undefined, last: undefined, more: [], keys: [], count: 0, dups: 0 };
    }
    const keysOn = (h: string) => mine.filter((w) => w.targetHandle === h).map((w) => w.key);
    const first = keysOn('first'), last = keysOn('last'), more = keysOn('more');
    const all = [...first, ...last, ...more];
    const keys = [...new Set(all)];
    return { first: first[0], last: last[0], more, keys, count: keys.length, dups: all.length - keys.length };
};

const { setShotPicture, registerCanvasPictureWirer, registerCanvasPictureReader } =
    await import('@/components/vpb/ltx/muybridge-handle');

const seg = (over: Partial<Segment> & { id: string }): Segment => ({
    timelineId: 'tl1', trackId: 'V1', start: 0, duration: 8,
    job: 'text-to-video', source: { kind: 'words' },
    prompt: '', status: 'empty', createdAt: 1, updatedAt: 1,
    ...over,
} as Segment);

/** The canvas wiring pass's EXACT recipe for a shot WITH a card: the frame slots follow the
 *  wires, the keyframes list follows the wires, and the job follows `jobFromInputs`. */
function runWiringPass(seg0: Segment): Segment {
    const wired = readerSpy(seg0.id);
    return { ...seg0, ...canvasFieldsFromWires(seg0, wired) };
}

describe('AD-10 BUG 2 — the wiring pass re-derives firstKey/lastKey from the WIRES', () => {
    beforeEach(() => {
        vi.clearAllMocks(); SEGS = []; WIRES = [];
        registerCanvasPictureWirer(wireSpy);
        registerCanvasPictureReader(readerSpy);
    });

    it('an orphan lastKey (no wire) is dropped — the shot is Image to Video, not First & Last', () => {
        // One wire only (the first frame), plus a STALE lastKey written straight onto the
        // segment before AD-5 (no picture node, no edge behind it) — the live shot-4 bug.
        WIRES = [{ source: 'pic-a', target: 'segment-s1', targetHandle: 'first', key: 'pic-a' }];
        const stale = seg({ id: 's1', job: 'first-last-frame', firstKey: 'pic-a', lastKey: 'pic-old' });

        const after = runWiringPass(stale);
        expect(after.lastKey).toBeUndefined();          // the orphan is gone
        expect(after.firstKey).toBe('pic-a');           // the wired one stays
        expect(after.job).toBe('image-to-video');       // …and the foot line follows
        // The card foot's own word, from the SAME table the card uses.
        expect(TOOL_NAME[after.job] ?? JOB_LABEL[after.job]).toBe('Image to Video');
    });

    it('a wired lastKey is KEPT (the wires are the truth both ways)', () => {
        WIRES = [
            { source: 'pic-a', target: 'segment-s2', targetHandle: 'first', key: 'pic-a' },
            { source: 'pic-b', target: 'segment-s2', targetHandle: 'last', key: 'pic-b' },
        ];
        const after = runWiringPass(seg({ id: 's2', job: 'image-to-video', firstKey: 'pic-a' }));
        expect(after.firstKey).toBe('pic-a');
        expect(after.lastKey).toBe('pic-b');
        expect(after.job).toBe('first-last-frame');
    });

    it('3+ wires → a Keyframes shot, and the panel slots are the wired first/last', () => {
        WIRES = [
            { source: 'pic-a', target: 'segment-s3', targetHandle: 'first', key: 'pic-a' },
            { source: 'pic-c', target: 'segment-s3', targetHandle: 'more', key: 'pic-c' },
            { source: 'pic-b', target: 'segment-s3', targetHandle: 'last', key: 'pic-b' },
        ];
        const after = runWiringPass(seg({ id: 's3', job: 'image-to-video', firstKey: 'pic-a' }));
        expect(after.job).toBe('keyframes');
        expect(after.firstKey).toBe('pic-a');
        expect(after.lastKey).toBe('pic-b');
        // The canvas reader orders the wires first → last → more, and the pictures are strung
        // along the shot in THAT order (the first at 0, the last at the end) — the same order the
        // canvas pass feeds `keyframesFromWires`.
        expect(after.keyframes?.map((k) => k.key)).toEqual(['pic-a', 'pic-b', 'pic-c']);
    });

    it('a shot with NO wire at all loses its stale slots (nothing is wired in)', () => {
        WIRES = [];
        const after = runWiringPass(seg({ id: 's4', job: 'first-last-frame', firstKey: 'pic-a', lastKey: 'pic-b' }));
        expect(after.firstKey).toBeUndefined();
        expect(after.lastKey).toBeUndefined();
        expect(after.job).toBe('text-to-video');
    });
});

describe('AD-10 BUG 1 — setSegmentPicture says the REAL new kind, in the card foot\'s own words', () => {
    beforeEach(() => {
        vi.clearAllMocks(); SEGS = []; WIRES = [];
        registerCanvasPictureWirer(wireSpy);
        registerCanvasPictureReader(readerSpy);
    });

    it('a 3rd picture (First & Last → Keyframes) says "it is now Keyframes to Video"', async () => {
        // The shot really is First & Last: two wires, firstKey/lastKey on the segment too.
        WIRES = [
            { source: 'pic-a', target: 'segment-k1', targetHandle: 'first', key: 'pic-a' },
            { source: 'pic-b', target: 'segment-k1', targetHandle: 'last', key: 'pic-b' },
        ];
        SEGS = [seg({
            id: 'k1', job: 'first-last-frame', firstKey: 'pic-a', lastKey: 'pic-b',
            keyframes: [{ key: 'pic-a', at: 0 }, { key: 'pic-b', at: 8 }],
        })];
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x']) }));
        const { setSegmentPicture } = await import('@/lib/assistant-director/ad-muybridge-tools');

        const r = await setSegmentPicture.run({ segmentId: 'k1', slot: 'keyframe', mediaKey: 'shot-img:c' });
        expect(r.ok).toBe(true);
        // The card foot would now read "Keyframes to Video" (TOOL_NAME) — the AD must say the
        // same words, never "Its kind is unchanged.".
        expect(String(r.message)).toContain('Keyframes to Video');
        expect(String(r.message)).not.toMatch(/unchanged/i);
    });

    it('wiring the FIRST picture onto an empty shot says "it is now Image to Video"', async () => {
        SEGS = [seg({ id: 'k2' })];
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x']) }));
        const { setSegmentPicture } = await import('@/lib/assistant-director/ad-muybridge-tools');

        const r = await setSegmentPicture.run({ segmentId: 'k2', slot: 'first', mediaKey: 'shot-img:a' });
        expect(r.ok).toBe(true);
        expect(String(r.message)).toContain('Image to Video');
        expect(String(r.message)).not.toMatch(/unchanged/i);
    });

    it('a shot still linked to its music keeps Audio to Video (the sound wins)', async () => {
        SEGS = [seg({ id: 'k3', job: 'audio-to-video', source: { kind: 'sound', clipId: 'clip-a' } })];
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x']) }));
        const { setSegmentPicture } = await import('@/lib/assistant-director/ad-muybridge-tools');

        const r = await setSegmentPicture.run({ segmentId: 'k3', slot: 'first', mediaKey: 'shot-img:a' });
        expect(r.ok).toBe(true);
        expect(String(r.message)).toContain('Audio to Video');
    });
});

/* The two facts the pure reconciliation reads must agree with the pass's own helpers. */
describe('AD-10 — canvasFieldsFromWires agrees with the shared job rule', () => {
    it('reads the ports through the SAME jobFromInputs the card and the pass use', () => {
        const s = { source: { kind: 'words' } as const, firstKey: undefined, lastKey: undefined, keyframes: undefined, soundUnlinked: true, duration: 8 };
        const fields = canvasFieldsFromWires(s, { first: 'a', last: 'b', more: [], keys: ['a', 'b'], count: 2, dups: 0 });
        expect(fields.job).toBe('first-last-frame');
        // …and it matches calling the shared rule by hand.
        expect(jobFromInputs({ ...s, ...fields }, inputFactsOf({ ...s, ...fields }, {
            wiredStart: 'a', wiredEnd: 'b', pictureCount: 2,
        }))).toBe('first-last-frame');
        expect(keyframesFromWires(['a', 'b'], undefined, 8)).toEqual([]);
    });

    // t_2f9dcdbe: the CHAIN was removed, so `canvasFieldsFromWires` no longer accepts a `chained`
    // fact (a TypeScript error if a door still passes one). A shot's job follows its REAL picture
    // wires and its own keys — nothing else. This pins both ends of that.
    it('a card with NO picture wires is Text to Video; ONE picture wire is Image to Video', () => {
        const s = { source: { kind: 'words' } as const, firstKey: undefined, lastKey: undefined, keyframes: undefined, soundUnlinked: true, duration: 8 };
        const noPics = canvasFieldsFromWires(s, { first: undefined, last: undefined, more: [], keys: [], count: 0 });
        const onePic = canvasFieldsFromWires(s, { first: 'blob:frame', last: undefined, more: [], keys: [], count: 0 });
        expect(noPics.job).toBe('text-to-video');
        expect(onePic.job).toBe('image-to-video');
    });
});
