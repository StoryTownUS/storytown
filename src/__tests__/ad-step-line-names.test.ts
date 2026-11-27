/* ═══════════════════════════════════════════════════════════════
   AD-F15 · Step lines say "Shot A" (H-RUN-42: the shot card's own name) and the Bin item's name — never an internal code.

   Live (Sign-in Art): the Show-work step lines read "Format for shot seg-mw5sered-vfibwe",
   "Added a new shot (seg-mw5rv3kn-c2iiqi)", and listBin listed file-style names
   ("StoryiSign-inArt_Layer1-emptydoorway_1n3tb"). AD-F9 cleaned the replies, not the steps.

   The rule: what the DIRECTOR reads (the step line = `stepLine`, through the loop's display
   swap `plainNamesNow`) names a shot by the name its card shows ("Shot A" / "Shot 1A", H-RUN-42) and a Bin item by
   its Bin name. The MODEL's hidden note (`studioNote`) keeps every id — the tools work by id.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { BinAsset } from '@/lib/schema';
import type { Segment } from '@/lib/segments';

const H = vi.hoisted(() => ({ assets: [] as BinAsset[] }));
vi.mock('@/stores/project-store', () => {
    // leftovers-ad 14: output-aspect-store (bae6f08d) writes an older project's shape once via updateProjectMeta — the fake
    // store lacked it (the real store has it), so setShotFormat's import threw. The CODE is right; the stand-in was stale.
    const store = () => ({ project: { name: 'Sign-in Art', binAssets: H.assets, binFolders: [], shotRows: [], bibleEntities: [], scenes: [] }, updateProjectMeta: () => {} });
    const hook = Object.assign(() => undefined, { getState: store, setState: () => {}, subscribe: () => () => {} });
    return { useProjectStore: hook };
});
vi.mock('@/lib/media-store', () => ({ getMedia: async () => new Blob([new Uint8Array(1024 * 1024)]) }));

import { useSegments } from '@/stores/segment-store';
import { registerSegmentAdder, registerSegmentMaker, registerMuybridgeReader, shotLines, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { addShot, setShotFormat, makeSegment, listBin } from '@/lib/assistant-director/ad-muybridge-tools';
import { stepLine, studioNote } from '@/lib/assistant-director/ad-loop';
import { plainNames, plainShotNames, shotNumberOf, __setBinNameReader, __setShotReader, plainNamesNow } from '@/lib/assistant-director/ad-plain-names';
import type { ADToolResult } from '@/lib/assistant-director/ad-types';

const seg = (over: Partial<Segment> & { id: string }): Segment => ({
    timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5,
    job: 'text-to-video', source: { kind: 'words' },
    prompt: '', status: 'empty', createdAt: 1, updatedAt: 1,
    ...over,
} as Segment);

/** No internal code a director could see: a shot id, a Bin id, a MediaKey, a slate file suffix. */
function expectNoCodes(text: string) {
    expect(text).not.toMatch(/\bseg-/);
    expect(text).not.toMatch(/\bba-/);
    expect(text).not.toMatch(/shot-(img|video|audio):/);
    expect(text).not.toMatch(/_[0-9a-z]{5}\b/);
}

/** What the director reads for a tool result: the step line, through the loop's display swap. */
const shown = (tool: string, res: ADToolResult) => plainNamesNow(stepLine(tool, res));

const SHOT_A = 'seg-mw5sered-vfibwe';
const SHOT_B = 'seg-mw5rv3kn-c2iiqi';

beforeEach(() => {
    useSegments.setState({ segments: [seg({ id: SHOT_B, start: 5 }), seg({ id: SHOT_A, start: 0 })] });
    __setShotReader(() => useSegments.getState().segments);
    __setBinNameReader(() => H.assets);
});
afterEach(() => { __setShotReader(null); __setBinNameReader(null); });

describe('shotNumberOf — the same "Shot N" readTimeline uses', () => {
    it('numbers shots by time on their own timeline, and readTimeline lines lead with the card name', () => {
        const segs = [seg({ id: 'seg-b', start: 9 }), seg({ id: 'seg-a', start: 2 }), seg({ id: 'seg-o', start: 0, timelineId: 'other' })];
        const lines = shotLines(segs.filter((s) => s.timelineId === 'tl1'));
        expect(lines[0]).toMatch(/^Shot A · seg-a /);
        expect(shotNumberOf('seg-a', segs)).toBe(1);
        expect(shotNumberOf('seg-b', segs)).toBe(2);
        expect(shotNumberOf('seg-o', segs)).toBe(1);
        expect(shotNumberOf('seg-gone', segs)).toBeNull();
    });

    it('plainShotNames swaps a shot id for "Shot N" (and an unknown one for "a shot")', () => {
        const segs = useSegments.getState().segments;
        expect(plainShotNames(`Format for shot ${SHOT_A}: auto`, segs)).toBe('Format for Shot A: auto');
        expect(plainShotNames(`Added a new shot (${SHOT_B}) at 5.0 s`, segs)).toBe('Added a new shot (Shot B) at 5.0 s');
        expect(plainShotNames('Shot seg-zzzz9-aaaa1 is now X', segs)).toBe('A shot is now X');
        expect(plainShotNames(`Un-linked shot ${SHOT_A} from its sound`, segs)).toBe('Un-linked Shot A from its sound');
        // A clip's asset id is not a shot: left alone here (it is not a shot number).
        expect(plainShotNames('seg-asset-123-abc', segs)).toBe('seg-asset-123-abc');
    });
});

describe('step lines name shots by number — addShot / setShotFormat / makeSegment', () => {
    it('addShot: "Shot 3", the id only in the model\'s note', async () => {
        registerSegmentAdder((a) => {
            const s = seg({ id: 'seg-mw5zzzzz-q1w2e3', start: a.start, duration: a.duration ?? 5 });
            useSegments.setState({ segments: [...useSegments.getState().segments, s] });
            return { ok: true, segment: s };
        });
        registerMuybridgeReader(() => ({ shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [{ id: 'V1', name: 'V1', kind: 'video', muted: false, locked: false }], clips: [], segments: [], pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 10 }) as TimelineSnapshot);
        const res = await addShot.run({ prompt: 'an empty doorway', start: 10, track: 'V1' });
        expect(res.ok).toBe(true);
        const line = shown('addShot', res);
        expectNoCodes(line);
        expect(line).toContain('Shot C');
        expect(studioNote('addShot', res)).toContain('seg-mw5zzzzz-q1w2e3');
    });

    it('setShotFormat: "Format for Shot 1", the id only in the model\'s note', async () => {
        const res = await setShotFormat.run({ segmentId: SHOT_A, seconds: 4 });
        expect(res.ok).toBe(true);
        const line = shown('setShotFormat', res);
        expectNoCodes(line);
        expect(line).toContain('Shot A');
        expect(studioNote('setShotFormat', res)).toContain(SHOT_A);
    });

    it('makeSegment (a new take on Shot 2): no shot id, no clip code', async () => {
        registerSegmentMaker(async (id: string) => ({ ok: true, segmentId: id, clipId: 'clip-mw5abcde-xy12zz', take: 2, engine: 'Test Engine', seconds: 5, newTake: true }));
        const res = await makeSegment.run({ segmentId: SHOT_B });
        expect(res.ok).toBe(true);
        const line = shown('makeSegment', res);
        expectNoCodes(line);
        expect(line).not.toContain('clip-mw5abcde');
        expect(line).toContain('Shot B');
        expect(studioNote('makeSegment', res)).toContain('clip-mw5abcde-xy12zz');
    });

    it('makeSegment that fails still names the shot by number', async () => {
        registerSegmentMaker(async () => ({ ok: false, error: 'the engine said no' }) as never);
        const res = await makeSegment.run({ segmentId: SHOT_B });
        expect(res.ok).toBe(false);
        const line = shown('makeSegment', res);
        expectNoCodes(line);
        expect(line).toContain('the engine said no');
    });
});

describe('listBin step line: the Bin name, never a file name, MediaKey or id', () => {
    beforeEach(() => {
        H.assets = [
            { id: 'ba-249f8301-195', mediaKey: 'shot-img:proj:s1:t1', type: 'shot', usedOnTimeline: false, createdAt: 1, label: 'Layer 1 - empty doorway' } as BinAsset,
            { id: 'ba-mw5q-7x2k9a', mediaKey: 'shot-audio:proj:vo:t1', type: 'shot', usedOnTimeline: false, createdAt: 1, label: 'Voice one' } as BinAsset,
        ];
    });

    it('shows the label the Bin card shows; the model still gets the ids and MediaKeys', async () => {
        const res = await listBin.run({});
        expect(res.ok).toBe(true);
        const line = shown('listBin', res);
        expectNoCodes(line);
        expect(line).toContain('Layer 1 - empty doorway');
        expect(line).toContain('Voice one');
        expect(line).not.toContain('Sign-inArt');
        const note = studioNote('listBin', res);
        expect(note).toContain('ba-249f8301-195');
        expect(note).toContain('shot-img:proj:s1:t1');
    });
});

describe('plainNames still does its AD-F9 job', () => {
    it('a Bin id becomes the name', () => {
        expect(plainNames('rename ba-249f8301-195 now', [{ id: 'ba-249f8301-195', label: 'Doorway' }])).toBe('rename "Doorway" now');
    });
});
