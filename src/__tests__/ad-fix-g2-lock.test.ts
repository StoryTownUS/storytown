// @vitest-environment jsdom
/* AD-FIX G2 (Klotho rerun 3, 2026-11-17) — Storyboard → Muybridge → video: right slot, right order, the video starts
   from the picture. KR3-6 send order · KR3-7 one length line · KR3-8 target by link + a Not now changes nothing ·
   KR3-9 the size label is the picture's real pixels. No paid calls anywhere in this file. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const wired = vi.hoisted(() => new Map<string, string>());
vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<typeof import('@/components/vpb/ltx/muybridge-handle')>()),
    // The canvas stand-in: every shot's card is there; a wire sticks.
    readCanvasShotPictures: (id: string) => ({ keys: wired.has(id) ? [wired.get(id)!] : [], ...(wired.has(id) ? { first: wired.get(id) } : {}) }),
    setShotPicture: (id: string, _slot: string, key: string) => { wired.set(id, key); return { segmentId: id }; },
}));
vi.mock('@/lib/media-store', async (orig) => ({
    ...(await orig<typeof import('@/lib/media-store')>()),
    getMedia: async () => new Blob(['x'], { type: 'image/jpeg' }),
}));

import { useProjectStore } from '@/stores/project-store';
import { useSegments, holdLengthNotices, lengthBatchLine } from '@/stores/segment-store';
import { useToastStore } from '@/stores/toast-store';
import { setShotLengthRule } from '@/lib/shot-length-rule';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { Segment } from '@/lib/segments';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { shotName } from '@/lib/assistant-director/ad-plain-names';
import { madeSizeLabel } from '@/lib/image-tools/picture-cell';
import { registerMuybridgeReader, registerSegmentAdder, registerShotTimelineSender, registerStoryboardPictures, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';

const tool = (k: string) => getADTool(k)!;
const segs = () => useSegments.getState().segments;

function seed(): Project {
    const p = createProject('G2');
    p.id = 'proj-g2';
    const sc = createScene('INT. HALL - NIGHT', 0); sc.id = 'sc1';
    p.scenes = [sc];
    p.shotRows = [
        createShotRow('sc1', 0, 'The conductor at the podium.', { id: 'sr-a', durationSeconds: 5 }),
        createShotRow('sc1', 1, 'He steps in.', { id: 'sr-b', durationSeconds: 5 }),
        createShotRow('sc1', 2, 'The orchestra.', { id: 'sr-c', durationSeconds: 5 }),
    ];
    p.shotRows[0].media = { imageRef: 'shot-img:1a' } as never; // 1A has its picture, 1B / 1C don't
    useProjectStore.setState({ project: p } as never);
    return p;
}

let placed: Array<{ start: number; duration?: number; job?: string }> = [];
let doorCalls = 0;
beforeEach(() => {
    seed(); useSegments.getState().setAll([]); wired.clear(); placed = []; doorCalls = 0;
    setShotLengthRule(null as never);
    const snap = { shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [{ id: 'V1', name: 'V1', kind: 'video', muted: false, locked: false }],
        clips: [], segments: [], pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0 } as unknown as TimelineSnapshot;
    registerMuybridgeReader(() => ({ ...snap, segments: segs().map((x) => ({ id: x.id, start: x.start, end: x.start + x.duration })) }) as never);
    registerSegmentAdder((a) => {
        placed.push({ start: a.start, duration: a.duration, job: a.job });
        const seg = { id: `seg-${placed.length}`, timelineId: 'tl1', trackId: 'V1', start: a.start, duration: a.duration ?? 5, job: a.job ?? 'text-to-video', source: 'blank', prompt: a.prompt ?? '', status: 'idle', createdAt: placed.length } as unknown as Segment;
        useSegments.getState().add(seg);
        return { ok: true, segment: useSegments.getState().segments.find((s) => s.id === seg.id)! };
    });
    // The bug's ingredient: 1A's picture card IS on the canvas (it used to go over as a still clip on top of the board).
    registerStoryboardPictures(() => ({ pictures: [{ id: 'shot-1', key: 'shot-img:1a', rowId: 'sr-a', label: '1A' }], skipped: [] }) as never);
    registerShotTimelineSender(async () => { doorCalls++; return { ok: false, reason: 'the still-clip door must not be used for a Storyboard shot' }; });
});

describe('KR3-6 — "Send scene 1": every Storyboard shot once, in board order, back to back, by its own name', () => {
    it('3 shots, the first has a picture → 1A,1B,1C at 0,5,10, linked by shotRowId, no overlap, no still clip', async () => {
        const r = await tool('sendShotsToTimeline').run({ scene: 'sc1' });
        expect(r.ok, r.message).toBe(true);
        expect(doorCalls).toBe(0);
        expect(segs().map((s) => s.shotRowId)).toEqual(['sr-a', 'sr-b', 'sr-c']);
        expect(placed.map((p) => p.start)).toEqual([0, 5, 10]);
        const sorted = [...segs()].sort((a, b) => a.start - b.start);
        for (let i = 1; i < sorted.length; i++) expect(sorted[i].start).toBeGreaterThanOrEqual(sorted[i - 1].start + sorted[i - 1].duration);
        expect(placed[0].job).toBe('image-to-video');
        expect(wired.get('seg-1')).toBe('shot-img:1a');
        expect(segs().map((s) => shotName(s.id, segs()))).toEqual(['Shot 1A', 'Shot 1B', 'Shot 1C']);
        expect(r.message).toContain('Shot 1A at 0.0–5.0 s, its picture as the first frame');
        expect(r.message).not.toMatch(/Shot [A-C] at/);
    });
    it('a shot already on the board is not added twice', async () => {
        await tool('sendShotsToTimeline').run({ shotIds: '1A' });
        const r = await tool('sendShotsToTimeline').run({ scene: 'sc1' });
        expect(r.ok, r.message).toBe(true);
        expect(segs().filter((s) => s.shotRowId === 'sr-a')).toHaveLength(1);
        expect(r.message).toContain('already on the Muybridge board as Shot 1A — not added twice');
        expect(segs().map((s) => s.shotRowId)).toEqual(['sr-a', 'sr-b', 'sr-c']);
        expect(placed.map((p) => p.start)).toEqual([0, 5, 10]);
    });
});

describe('KR3-7 — length notices: one line per send, only for a real change, info level', () => {
    it('the pure line groups by engine + length', () => {
        expect(lengthBatchLine([{ from: 5, to: 6, maker: 'MiniMax H3 Max' }, { from: 5, to: 6, maker: 'MiniMax H3 Max' }, { from: 5, to: 6, maker: 'MiniMax H3 Max' }]))
            .toBe('3 shots set to 6 s — MiniMax H3 Max makes 6 s, not 5.');
        expect(lengthBatchLine([])).toBe('');
    });
    it('a send that snaps 3 shots says ONE info Bell line; a length the engine makes says nothing', async () => {
        const said: Array<[string, string | undefined]> = [];
        useToastStore.setState({ showToast: (m: string, t?: string) => said.push([m, t]) } as never);
        setShotLengthRule((seg) => (Math.abs(seg.duration - 6) < 0.15 ? null : { seconds: 6, words: `x is now 6 s`, maker: 'MiniMax H3 Max' }));
        const r = await tool('sendShotsToTimeline').run({ scene: 'sc1' });
        expect(r.ok, r.message).toBe(true);
        expect(said).toEqual([['3 shots set to 6 s — MiniMax H3 Max makes 6 s, not 5.', 'info']]);
        expect(r.message).toContain('Length: 3 shots set to 6 s');
        // nothing to change → no line at all
        said.length = 0;
        const release = holdLengthNotices();
        useSegments.getState().update('seg-1', { duration: 6 });
        expect(release()).toBe('');
        expect(said).toEqual([]);
    });
});

describe('KR3-8 — the video targets the shot LINKED to the Storyboard shot; a Not now changes nothing', () => {
    const two = () => useSegments.getState().setAll([
        { id: 'seg-b', timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video', prompt: 'He steps in.', shotRowId: 'sr-b', modelPick: 'minimax|h3-max', source: {}, status: 'idle', createdAt: 1 },
        { id: 'seg-a', timelineId: 'tl1', trackId: 'V1', start: 5, duration: 5, job: 'image-to-video', prompt: 'The conductor.', shotRowId: 'sr-a', modelPick: 'minimax|h3-max', source: {}, status: 'idle', createdAt: 2 },
    ] as unknown as Segment[]);
    it('makeSegment on board Shot (1B) with pictureShotId 1A → retargeted to the shot linked to 1A', async () => {
        two();
        const args: Record<string, unknown> = { segmentId: 'seg-b', pictureShotId: 'sr-a', job: 'image-to-video', duration: 5 };
        const { linkedShotTarget } = await import('@/lib/assistant-director/ad-muybridge-tools');
        expect(linkedShotTarget(args, { byPicture: true })).toBeNull();
        expect(args.segmentId).toBe('seg-a');
        const byCode: Record<string, unknown> = { segmentId: '1A' };
        expect(linkedShotTarget(byCode, { byPicture: false })).toBeNull();
        expect(byCode.segmentId).toBe('seg-a');
    });
    it('no shot linked to 1A → a plain refusal, nothing made', async () => {
        useSegments.getState().setAll([{ id: 'seg-b', timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video', prompt: 'x', shotRowId: 'sr-b', source: {}, status: 'idle', createdAt: 1 }] as unknown as Segment[]);
        const why = await tool('makeSegment').precheck!({ segmentId: 'seg-b', pictureShotId: 'sr-a' });
        expect(why).toMatch(/Storyboard Shot 1A isn't on the Muybridge board yet \(Shot 1B makes Storyboard Shot 1B, not 1A\)/);
        expect(why).toMatch(/Nothing was made or spent/);
    });
    it("a declined makeSegment card leaves the shot's engine unchanged (the ask only checks)", async () => {
        two();
        const before = JSON.stringify(segs());
        await tool('makeSegment').precheck!({ segmentId: 'seg-a', engine: 'Seedance 2.0 Fast (via OpenRouter)' }).catch(() => null);
        expect(JSON.stringify(segs())).toBe(before); // engine, frame, words: nothing written before Go ahead
    });
    it('setSegmentPicture asks first (Smart and Manual) naming both shots; a Not now wires nothing', async () => {
        two();
        const out = await executeADTool({ tool: 'setSegmentPicture', args: { slot: 'first', shotId: 'sr-a', segmentId: 'seg-b' } });
        expect(out.status).toBe('needs-approval');
        expect('prompt' in out && out.prompt).toMatch(/^Wire Storyboard Shot 1A's picture onto Shot 1B \(it makes Storyboard Shot 1B\) as its first frame\?/);
        expect(wired.size).toBe(0);
    });
});

describe('KR3-9 — the size label is the picture\'s REAL pixels once it is made', () => {
    const PLAN = "3168×1326 — Nano Banana 2 can't make 2.39:1; made at 21:9 (3168×1344), trimmed to 2.39:1";
    it('made → real pixels; not made → the planned pixels (storyboard-doors-3: no "will make"); a scene with both says both', () => {
        expect(madeSizeLabel([[1584, 672]], PLAN, false)).toBe('1584×672');
        expect(madeSizeLabel([], PLAN, true)).toBe('3168×1326');
        expect(madeSizeLabel([[1584, 672]], PLAN, true)).toBe('1584×672 · not made yet 3168×1326');
        expect(madeSizeLabel([null], PLAN, false)).toBe('size not read yet');
    });
});
