/* ═══════════════════════════════════════════════════════════════
   AD-8 (2026-10-23) — "add a keyframe" APPENDS a picture; it never replaces the last one.

   LIVE BUG (Axon test on main d1bb69a). Shot 5 = Audio to Video (linked to music):
     setSegmentPicture slot:'last'     (picture A) -> ok
     setSegmentPicture slot:'keyframe' (picture B) -> "it's the last frame now" and B REPLACED A.
   Cause: `setShotPicture` (muybridge-handle) decided the empty frame slot from
   `seg.firstKey` / `seg.lastKey`. The CANVAS WIRES are the one truth (AD-5), and on a
   music-linked shot nothing copies a wire back into those panel slots — so `lastKey` read
   empty forever and 'keyframe' fell into 'last'.

   The fix: occupancy is read through the canvas's own picture reader
   (`registerCanvasPictureReader`), which `MuybridgeNodeGraph` registers from the SAME edges the
   wiring pass uses. These tests drive the REAL `setShotPicture` over an in-memory store with a
   stand-in canvas whose wires are the truth — the shot's own fields stay EMPTY, exactly like a
   music-linked shot — and then run the wiring pass's own recipe over the wires.

   AD-9 (2026-10-23) REVISION — the card's OWN ports decide what is wireable. A music-linked
   (Audio to Video) shot's card renders ONLY its 'first' picture port (SegmentCard:
   `{!sound && <>first/last/more…</>}`), so 'last' / 'keyframe' have nowhere to land while the
   music is linked. The door now REFUSES them (`refused: 'no-port'`) instead of drawing an edge
   the canvas drops. The early tests in this file used to wire 'last' onto a music shot — that
   arrangement is impossible on the real card, and the tests below now hold the honest rule.

   SETUP TRAP (cost an hour, 2026-10-23): the canvas door pair lives on `globalThis`, and a
   sibling test file registers ITS wirer at module scope. `setShotPicture` is imported LAZILY
   inside the test bodies (exactly how the AD tool imports it), so it must be imported AFTER
   this file's own registration — a top-level `await import(...)` of the handle binds the handle
   module to the sibling's stale global and the door then drives the WRONG canvas (it looked
   like the fix "didn't work" while the probe — which registers at its own module scope —
   passed). Register at module scope first, then import the door inside the tests.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { inputFactsOf, jobFromInputs, keyframesFromWires, isSoundLinked, type Segment } from '@/lib/segments';

/* ── The in-memory segment store the real `setShotPicture` reads ────────────────────────── */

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

/* ── A stand-in canvas: the WIRES are the one truth, the panel slots stay EMPTY ───────────
   The music-linked shot's situation (nothing copies a wire back onto the segment). Registered
   at module scope, and re-registered before every test, so no sibling file's registration can
   win (see the SETUP TRAP above). */

interface Wire { segmentId: string; handle: 'first' | 'last' | 'more'; key: string }
let WIRES: Wire[] = [];

const wirer = vi.fn((segmentId: string, key: string, slot: 'first' | 'last' | 'keyframe') => {
    const handle: Wire['handle'] = slot === 'first' ? 'first' : slot === 'last' ? 'last' : 'more';
    // Single-consumer ports re-patch, exactly like a hand-drawn cable; 'more' appends.
    if (handle !== 'more') WIRES = WIRES.filter((w) => !(w.segmentId === segmentId && w.handle === handle));
    WIRES.push({ segmentId, handle, key });
    return { nodeId: `n-${key}`, edgeId: `e-${key}` };
});

const reader = (segmentId: string) => {
    const mine = WIRES.filter((w) => w.segmentId === segmentId);
    const on = (h: Wire['handle']) => mine.filter((w) => w.handle === h).map((w) => w.key);
    const firstKeys = on('first'), lastKeys = on('last'), moreKeys = on('more');
    const all = [...firstKeys, ...lastKeys, ...moreKeys];
    const keys = [...new Set(all)];
    return { first: firstKeys[0], last: lastKeys[0], more: moreKeys, keys, count: keys.length, dups: all.length - keys.length };
};

const handle = await import('@/components/vpb/ltx/muybridge-handle');
handle.resetCanvasPictureDoor();
handle.registerCanvasPictureWirer(wirer);
handle.registerCanvasPictureReader(reader);

const seg = (over: Partial<Segment> & { id: string }): Segment => ({
    timelineId: 'tl1', trackId: 'V1', start: 0, duration: 8,
    job: 'text-to-video', source: { kind: 'words' },
    prompt: '', status: 'empty', createdAt: 1, updatedAt: 1,
    ...over,
} as Segment);

/** The wiring pass's EXACT recipe (MuybridgeNodeGraph), run over the wires the door left. */
function runWiringPass(seg0: Segment): Segment {
    const mine = WIRES.filter((w) => w.segmentId === seg0.id);
    const pictureKeys = [
        ...mine.filter((w) => w.handle === 'first'),
        ...mine.filter((w) => w.handle === 'last'),
        ...mine.filter((w) => w.handle === 'more'),
    ].map((w) => w.key);
    const nextKeys = keyframesFromWires(pictureKeys, seg0.keyframes, seg0.duration);
    const next: Segment = { ...seg0, keyframes: nextKeys.length ? nextKeys : undefined };
    const facts = inputFactsOf(next, {
        wiredStart: mine.some((w) => w.handle === 'first') ? 'wired' : undefined,
        wiredEnd: mine.some((w) => w.handle === 'last') ? 'wired' : undefined,
        // The pass counts the WIRES, deduped by key (MuybridgeNodeGraph's `pictureKeys`).
        pictureCount: new Set(mine.map((w) => w.key)).size,
    });
    return { ...next, job: isSoundLinked(next) ? 'audio-to-video' : jobFromInputs(next, facts) };
}

/** The REAL door, imported the way the AD tool imports it (lazily, at call time). */
const door = async () => (await import('@/components/vpb/ltx/muybridge-handle')).setShotPicture;

describe('AD-8: on a music-linked shot, "add a keyframe" never replaces the last picture', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        SEGS = []; WIRES = [];
        handle.resetCanvasPictureDoor();
        handle.registerCanvasPictureWirer(wirer);
        handle.registerCanvasPictureReader(reader);
    });

    it('music shot: a 2nd picture is REFUSED (its card renders only the first port) — nothing replaced', async () => {
        // Shot 5 = Audio to Video, linked to music. Its panel slots are EMPTY (the wires are the truth).
        SEGS = [seg({ id: 'shot5', job: 'audio-to-video', source: { kind: 'sound', clipId: 'clip-a' } })];
        const setShotPicture = await door();

        const a = setShotPicture('shot5', 'first', 'pic-a');
        expect(a?.refused).toBeUndefined();                        // the FIRST port is on the card
        const b = setShotPicture('shot5', 'last', 'pic-a');        // AD-9: nowhere to land → loud refusal
        expect(b?.refused).toBe('no-port');
        const c = setShotPicture('shot5', 'keyframe', 'pic-b');
        expect(c?.refused).toBe('no-port');

        // NOTHING was replaced and NOTHING was added: A is still the one wire.
        expect(WIRES.filter((w) => w.segmentId === 'shot5').map((w) => w.key)).toEqual(['pic-a']);
        expect(WIRES.filter((w) => w.segmentId === 'shot5' && w.handle === 'first').map((w) => w.key)).toEqual(['pic-a']);
        // The shot is still audio-to-video: the sound wins while the music is linked.
        expect(runWiringPass(SEGS[0]).job).toBe('audio-to-video');
    });

    it('the door reports what is really wired, from the canvas reader (one picture, no dups)', async () => {
        SEGS = [seg({ id: 'shot5', job: 'audio-to-video', source: { kind: 'sound', clipId: 'clip-a' } })];
        const setShotPicture = await door();
        setShotPicture('shot5', 'first', 'pic-a');
        setShotPicture('shot5', 'last', 'pic-b');                  // refused — the card has no 'last'
        expect(handle.readCanvasShotPictures('shot5')).toMatchObject({ first: 'pic-a', keys: ['pic-a'], count: 1, dups: 0 });
        expect(WIRES.map((w) => w.key)).toEqual(['pic-a']);
    });

    it('an UNLINKED shot accepts last then keyframe → 3 wires, and its job is keyframes', async () => {
        SEGS = [seg({ id: 's1', job: 'text-to-video' })];
        const setShotPicture = await door();
        setShotPicture('s1', 'first', 'pic-a');
        const b = setShotPicture('s1', 'last', 'pic-b');
        expect(b?.refused).toBeUndefined();                        // no music link → the 'last' port IS there
        const c = setShotPicture('s1', 'keyframe', 'pic-c');
        expect(c?.slot).toBe('keyframe');                          // both ports taken → the run

        expect(WIRES.filter((w) => w.handle === 'more').map((w) => w.key)).toEqual(['pic-c']);
        expect(handle.readCanvasShotPictures('s1')?.count).toBe(3);
        const after = runWiringPass(SEGS[0]);
        expect(after.keyframes?.map((k) => k.key)).toEqual(['pic-a', 'pic-b', 'pic-c']);
        expect(after.job).toBe('keyframes');
    });

    it('an UNLINKED shot: first + last + keyframe → job keyframes (Card KF-3 unchanged)', async () => {
        SEGS = [seg({ id: 's2', job: 'text-to-video' })];
        const setShotPicture = await door();
        expect(setShotPicture('s2', 'first', 'pic-a')?.slot).toBe('first');
        expect(setShotPicture('s2', 'last', 'pic-b')?.slot).toBe('last');
        const c = setShotPicture('s2', 'keyframe', 'pic-c');
        expect(c?.slot).toBe('keyframe');                          // 3rd picture → the run
        const after = runWiringPass(SEGS[0]);
        expect(after.keyframes?.map((k) => k.key)).toEqual(['pic-a', 'pic-b', 'pic-c']);
        expect(after.job).toBe('keyframes');
    });

    it('the 10-picture cap is counted from the WIRES (panel slots empty, an unlinked shot at 10)', async () => {
        SEGS = [seg({ id: 's10', job: 'keyframes' })];
        WIRES = Array.from({ length: 10 }, (_, i) => ({
            segmentId: 's10',
            handle: (i === 0 ? 'first' : i === 1 ? 'last' : 'more') as Wire['handle'],
            key: `pic-${i}`,
        }));
        const setShotPicture = await door();
        const r = setShotPicture('s10', 'keyframe', 'pic-11th');
        expect(r?.refused).toBe('full');
        expect(WIRES.length).toBe(10);                             // no wire drawn
    });

    it('a picture already WIRED into the run is a loud refusal, not a second wire', async () => {
        SEGS = [seg({ id: 's3', job: 'keyframes' })];
        const setShotPicture = await door();
        setShotPicture('s3', 'first', 'pic-a');
        setShotPicture('s3', 'last', 'pic-b');
        setShotPicture('s3', 'keyframe', 'pic-c');
        const again = setShotPicture('s3', 'keyframe', 'pic-c');
        expect(again?.refused).toBe('dup');
        expect(WIRES.filter((w) => w.key === 'pic-c').length).toBe(1);
    });

    it('no canvas door registered (Muybridge closed) → the door still refuses loudly', async () => {
        handle.resetCanvasPictureDoor();
        SEGS = [seg({ id: 's4' })];
        const setShotPicture = await door();
        expect(() => setShotPicture('s4', 'first', 'pic-a')).toThrowError(/Muybridge/i);
        expect(updateSpy).not.toHaveBeenCalled();
    });
});
