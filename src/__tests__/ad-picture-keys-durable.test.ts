/* ═══════════════════════════════════════════════════════════════
   AD-9 (2026-10-23) — picture keys are DURABLE MediaKeys, and a wire that can't stick says so.

   LIVE BUG (Axon, main 4732e367, test browser CDP). Music-linked shot seg-mvkecthl-dtdbgs:
     setSegmentPicture slot:'last' -> "it's the last frame now"
     readShotPictures(...) -> { first: "blob:http://localhost:3000/…", more: [], count: 1 }
   TWO bugs:
     BUG A — the wiring pass / reader resolved a picture node to its DISPLAY URL
             (`approvedImageUrl` / `imageUrl` — a blob: that changes every reload), not the
             durable MediaKey in `data.mediaKey`. House law: durable media only. A blob: key
             also stops the door recognising the picture it just wired.
     BUG B — the edge into 'last' was dropped (an Audio-to-Video card renders NO 'last'/'more'
             port while linked to music), and the door still reported success.

   This file holds BOTH rules at the door, plus the source-level guard that the resolver itself
   never hands back a URL (that resolver is a module-private function inside the canvas, so the
   guard is a source read — the honest way to pin a private helper the canvas tests can't import).
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { registerCanvasPictureWirer, registerCanvasPictureReader, setShotPicture } from '@/components/vpb/ltx/muybridge-handle';
import { pictureKeyFromArgs } from '@/lib/assistant-director/ad-muybridge-tools';
import type { Segment } from '@/lib/segments';

/* ── The in-memory segment store the door reads ─────────────────────────────────────────── */
let SEGS: Segment[] = [];
vi.mock('@/stores/segment-store', () => ({
    useSegments: { getState: () => ({ segments: SEGS, update: (id: string, p: Partial<Segment>) => {
        const i = SEGS.findIndex((s) => s.id === id); if (i >= 0) SEGS[i] = { ...SEGS[i], ...p };
    } }) },
}));
vi.mock('@/stores/segment-wired-store', () => ({ useSegmentWired: { getState: () => ({ byId: {} }) } }));

/* ── A stand-in canvas whose wires are the truth (mediaKeys only, never a URL) ─────────── */
interface Wire { segmentId: string; handle: 'first' | 'last' | 'more'; key: string }
let WIRES: Wire[] = [];
const wirer = vi.fn((segmentId: string, key: string, slot: 'first' | 'last' | 'keyframe') => {
    const handle: Wire['handle'] = slot === 'first' ? 'first' : slot === 'last' ? 'last' : 'more';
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

const seg = (over: Partial<Segment> & { id: string }): Segment => ({
    timelineId: 'tl1', trackId: 'V1', start: 0, duration: 8,
    job: 'text-to-video', source: { kind: 'words' },
    prompt: '', status: 'empty', createdAt: 1, updatedAt: 1, ...over,
} as Segment);

describe('AD-9 BUG A — the canvas picture resolver names pictures by MediaKey, never a blob: URL', () => {
    it('pictureKeyOfNode reads mediaKey / croppedMediaKey, and NEVER falls back to a display URL', () => {
        const src = readFileSync(resolve(__dirname, '../components/vpb/MuybridgeNodeGraph.tsx'), 'utf8');
        const start = src.indexOf('function pictureKeyOfNode(');
        expect(start).toBeGreaterThan(-1);
        // The body runs to the closing brace at column 0.
        const body = src.slice(start, src.indexOf('\n}', start));
        // The durable names it may read:
        expect(body).toMatch(/mediaKey/);
        expect(body).toMatch(/croppedMediaKey/);
        // …and it must NOT name a picture after a runtime display URL (the house-law bug).
        expect(body).not.toMatch(/approvedImageUrl/);
        expect(body).not.toMatch(/sd\.imageUrl/);
        expect(body).not.toMatch(/croppedUrl/);
        // A URL-only node has no key: undefined, not a URL.
        expect(body).toMatch(/isDurableKey/);
    });

    it('the door itself refuses a blob:/data: key (a URL is never a picture name)', () => {
        const r = pictureKeyFromArgs({ mediaKey: 'blob:http://localhost:3000/abc-123' }, () => undefined);
        expect(r.ok).toBe(false);
        expect(String((r as { error: string }).error)).toMatch(/display URL|MediaKey/i);
        expect(pictureKeyFromArgs({ mediaKey: 'shot-img:real:1' }, () => undefined)).toEqual({ ok: true, key: 'shot-img:real:1' });
    });

    it("a shot's own imageRef that is a blob: is refused loudly (never wired)", () => {
        const r = pictureKeyFromArgs({ shotId: 'sr-1' }, () => 'blob:http://localhost:3000/x');
        expect(r.ok).toBe(false);
        expect(String((r as { error: string }).error)).toMatch(/durable key|temporary URL/i);
    });
});

describe('AD-9 BUG B — an Audio-to-Video shot refuses a last/keyframe picture, loudly', () => {
    beforeEach(() => {
        SEGS = []; WIRES = [];
        registerCanvasPictureWirer(wirer);
        registerCanvasPictureReader(reader);
    });

    it("slot 'last' on a music-linked shot → refused: 'no-port', and NOTHING is replaced", () => {
        SEGS = [seg({ id: 'seg-a2v', job: 'audio-to-video', source: { kind: 'sound', clipId: 'clip-m' } })];
        const first = setShotPicture('seg-a2v', 'first', 'shot-img:a');
        expect(first?.refused).toBeUndefined();
        const r = setShotPicture('seg-a2v', 'last', 'shot-img:b');
        expect(r?.refused).toBe('no-port');
        expect(r?.slot).toBe('last');
        // The first picture is still the only wire — the live bug replaced nothing silently.
        expect(WIRES.map((w) => w.key)).toEqual(['shot-img:a']);
    });

    it("slot 'keyframe' on a music-linked shot → refused: 'no-port' (no second picture)", () => {
        SEGS = [seg({ id: 'seg-a2v', job: 'audio-to-video', source: { kind: 'sound', clipId: 'clip-m' } })];
        setShotPicture('seg-a2v', 'first', 'shot-img:a');
        const r = setShotPicture('seg-a2v', 'keyframe', 'shot-img:b');
        expect(r?.refused).toBe('no-port');
        expect(WIRES.length).toBe(1);
    });

    it("an UNLINKED shot: 'last' then 'keyframe' → 3 wires (first + last + more), nothing refused", () => {
        SEGS = [seg({ id: 'seg-i2v', job: 'text-to-video' })];
        expect(setShotPicture('seg-i2v', 'first', 'shot-img:a')?.refused).toBeUndefined();
        expect(setShotPicture('seg-i2v', 'last', 'shot-img:b')?.refused).toBeUndefined();
        expect(setShotPicture('seg-i2v', 'keyframe', 'shot-img:c')?.slot).toBe('keyframe');
        expect(WIRES.map((w) => `${w.handle}:${w.key}`)).toEqual(['first:shot-img:a', 'last:shot-img:b', 'more:shot-img:c']);
        expect(reader('seg-i2v').count).toBe(3);
    });
});

describe('AD-9 BUG B — the AD tool says it in plain words (never "it\'s the last frame now")', () => {
    beforeEach(() => { SEGS = []; WIRES = []; registerCanvasPictureWirer(wirer); registerCanvasPictureReader(reader); });

    it("'last' on a music-linked shot → ok:false with the unlink-the-music message", async () => {
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x']) }));
        SEGS = [seg({ id: 'seg-a2v', job: 'audio-to-video', source: { kind: 'sound', clipId: 'clip-m' } })];
        const { setSegmentPicture } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await setSegmentPicture.run({ segmentId: 'seg-a2v', slot: 'last', mediaKey: 'shot-img:b' });
        expect(r.ok).toBe(false);
        expect(r.message).toBe('This shot is linked to music, so it takes only one picture — unlink the music to add a last picture or keyframes.');
        expect(WIRES.length).toBe(0);                              // nothing wired, nothing replaced
    });

    it("'last' on an Image to Video shot → ok:true, wired as its last frame", async () => {
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x']) }));
        SEGS = [seg({ id: 'seg-i2v', job: 'image-to-video', source: { kind: 'picture' }, firstKey: 'shot-img:a' })];
        const { setSegmentPicture } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await setSegmentPicture.run({ segmentId: 'seg-i2v', slot: 'last', mediaKey: 'shot-img:b' });
        expect(r.ok).toBe(true);
        expect(String(r.message)).toMatch(/last frame/);
        expect(WIRES.map((w) => `${w.handle}:${w.key}`)).toEqual(['last:shot-img:b']);
    });
});

describe('AD-9 BUG B — the wirer VERIFIES, and a dropped wire is never reported as a success', () => {
    beforeEach(() => { SEGS = []; WIRES = []; registerCanvasPictureReader(reader); });

    it('a wirer that cannot make the wire stick (returns null) → the door refuses loudly', () => {
        SEGS = [seg({ id: 'seg-drop', job: 'text-to-video' })];
        registerCanvasPictureWirer(() => null);                    // the canvas rolled the wire back
        const r = setShotPicture('seg-drop', 'first', 'shot-img:a');
        expect(r).toBeNull();                                      // not a fake { job } success
        expect(WIRES.length).toBe(0);
    });

    it('a wirer that lies (writes no wire but returns ids) → the door re-reads and refuses', () => {
        SEGS = [seg({ id: 'seg-lie', job: 'text-to-video' })];
        registerCanvasPictureWirer(() => ({ nodeId: 'n', edgeId: 'e' }));   // no WIRES pushed
        const r = setShotPicture('seg-lie', 'first', 'shot-img:a');
        expect(r?.refused).toBe('dropped');
    });
});
