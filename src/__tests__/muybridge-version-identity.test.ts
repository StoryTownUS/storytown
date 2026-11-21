/* ═══════════════════════════════════════════════════════════════
   TOOLS-A review fix (t_30b1a64c): a segment version's identity is its MEDIA KEY, never a
   takes[] array position, and "Original" must record what the clip REALLY showed, never a
   guess at the asset's base media.

   These doors (`addSegmentVersion`/`setSegmentVersion`, muybridge-handle.ts) delegate the actual
   media lookup to registered editor-side functions (production: use-clip-ai.ts's applier/
   switcher + MuybridgeCanvasBridge's clip-key reader). This test registers FAKE editor-side
   functions that implement the SAME contract those real ones do — resolve by media key through
   `findTakeIndexForMediaKey` (the extracted pure helper, also unit-tested directly in
   segments.test.ts) — to prove the doors behave correctly end to end, with no DOM/React.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, beforeEach } from 'vitest';
import { useSegments } from '@/stores/segment-store';
import type { Segment } from '@/lib/segments';
import { findTakeIndexForMediaKey } from '@/lib/segments';
import {
    addSegmentVersion, setSegmentVersion,
    registerSegmentVersionApplier, registerSegmentVersionSwitcher, registerClipKeyReader,
} from '@/components/vpb/ltx/muybridge-handle';

const baseSeg = (over: Partial<Segment> = {}): Segment => ({
    id: 'seg1', timelineId: 'tl', trackId: 'tV1', job: 'image-to-video', start: 0, duration: 5,
    status: 'done', prompt: '', source: { kind: 'picture' } as Segment['source'],
    clipId: 'c1', createdAt: 1000, updatedAt: 1000,
    ...over,
} as Segment);

/* ── A tiny stand-in "editor" the fakes read/write, mirroring the real asset/clip/take shape. ── */
interface FakeEditor {
    basePath: string;
    takes: { path: string }[];
    takeIndex: number | undefined; // undefined = clip shows the base media
    keyForPath: Record<string, string>; // mirrors ltx-persist's live pathKeys map
    applierCalls: number;
}

function wireFakes(ed: FakeEditor) {
    registerClipKeyReader((_clipId) => {
        const path = ed.takeIndex !== undefined && ed.takes.length
            ? ed.takes[Math.max(0, Math.min(ed.takeIndex, ed.takes.length - 1))]?.path
            : ed.basePath;
        return { kind: 'video', mediaKey: ed.keyForPath[path] ?? null };
    });
    registerSegmentVersionApplier(async (_clipId, mediaKey) => {
        ed.applierCalls += 1;
        const path = `take-path-${ed.takes.length}`;
        ed.keyForPath[path] = mediaKey;
        ed.takes = [...ed.takes, { path }];
        ed.takeIndex = ed.takes.length - 1;
        return { ok: true, takeIndex: ed.takeIndex };
    });
    registerSegmentVersionSwitcher((_clipId, mediaKey) => {
        const baseKey = ed.keyForPath[ed.basePath] ?? null;
        if (baseKey && baseKey === mediaKey) { ed.takeIndex = undefined; return { ok: true }; }
        const idx = findTakeIndexForMediaKey(ed.takes, mediaKey, (p) => ed.keyForPath[p] ?? null);
        if (idx === null) return { ok: false, error: 'Could not find that version\'s media on this clip anymore.' };
        ed.takeIndex = idx;
        return { ok: true };
    });
}

function unwireFakes() {
    registerClipKeyReader(null);
    registerSegmentVersionApplier(null);
    registerSegmentVersionSwitcher(null);
}

beforeEach(() => {
    useSegments.setState({ projectId: 'p', segments: [], openId: null, selectedIds: [] });
});

describe('TOOLS-A review fix (a): version identity survives a take deletion that shifts indices', () => {
    it('switching to v3 by its media key still works after v2\'s take is deleted; switching to v2 fails loudly', async () => {
        const ed: FakeEditor = { basePath: 'base', takes: [], takeIndex: undefined, keyForPath: { base: 'mk-base' }, applierCalls: 0 };
        wireFakes(ed);
        useSegments.getState().add(baseSeg());

        const r1 = await addSegmentVersion('seg1', { mediaKey: 'mk-v1', name: 'V1', madeBy: 'tool' });
        const r2 = await addSegmentVersion('seg1', { mediaKey: 'mk-v2', name: 'V2', madeBy: 'tool' });
        const r3 = await addSegmentVersion('seg1', { mediaKey: 'mk-v3', name: 'V3', madeBy: 'tool' });
        expect(r1.ok && r2.ok && r3.ok).toBe(true);
        if (!r1.ok || !r2.ok || !r3.ok) return;

        // Takes are now [v1, v2, v3] at indices 0,1,2. Delete the take under v2 (index 1) — exactly
        // the vendor `asset.takes.filter((_, i) => i !== 1)` shift: v3 moves from index 2 to 1.
        ed.takes = ed.takes.filter((_, i) => i !== 1);
        delete ed.keyForPath['take-path-1'];

        const switched = setSegmentVersion('seg1', r3.version.id);
        expect(switched.ok).toBe(true);
        expect(ed.takeIndex).toBe(1); // v3's media, found by KEY at its new position — never the stale "2"

        const failed = setSegmentVersion('seg1', r2.version.id);
        expect(failed.ok).toBe(false);
        if (!failed.ok) expect(failed.error).toContain('version');

        unwireFakes();
    });
});

describe('TOOLS-A review fix (b): "Original" records what the clip REALLY showed', () => {
    it('clip showing take 1 when the first tool runs → Original\'s key is take 1\'s, and switching to it reselects take 1 (not the base)', async () => {
        const ed: FakeEditor = {
            basePath: 'base2',
            takes: [{ path: 'tA' }, { path: 'tB' }],
            takeIndex: 1, // the clip is showing take index 1 ("tB") right now
            keyForPath: { base2: 'mk-base2', tA: 'mk-tA', tB: 'mk-tB' },
            applierCalls: 0,
        };
        wireFakes(ed);
        useSegments.getState().add(baseSeg());

        const r = await addSegmentVersion('seg1', { mediaKey: 'mk-new', name: 'Merge v1', madeBy: 'tool' });
        expect(r.ok).toBe(true);
        if (!r.ok) return;

        const seg = useSegments.getState().segments.find((s) => s.id === 'seg1')!;
        const original = seg.versions!.find((v) => v.name === 'Original')!;
        expect(original.mediaKey).toBe('mk-tB'); // the clip's REAL picture, not the base media

        // Move the clip onto the new version, then switch back to Original — must land on take 1.
        ed.takeIndex = ed.takes.length - 1;
        const back = setSegmentVersion('seg1', original.id);
        expect(back.ok).toBe(true);
        expect(ed.takeIndex).toBe(1); // take 1 ("tB"), never the base

        unwireFakes();
    });
});

describe('TOOLS-A review fix (c): no durable key yet → a loud refusal, never a silent half-written version', () => {
    it('addSegmentVersion refuses when the clip has no media key, and leaves the segment untouched', async () => {
        const ed: FakeEditor = { basePath: 'base3', takes: [], takeIndex: undefined, keyForPath: {}, applierCalls: 0 }; // no key for 'base3' at all
        wireFakes(ed);
        const seg = baseSeg();
        useSegments.getState().add(seg);

        const r = await addSegmentVersion('seg1', { mediaKey: 'mk-v1', name: 'V1', madeBy: 'tool' });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.error).toMatch(/isn't saved yet/);
        expect(ed.applierCalls).toBe(0); // never even tried to add the take

        const after = useSegments.getState().segments.find((s) => s.id === 'seg1')!;
        expect(after.versions).toBeUndefined();
        expect(after).toEqual(seg); // the segment is byte-for-byte unchanged

        unwireFakes();
    });
});
