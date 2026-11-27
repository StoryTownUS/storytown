// Handoff step 1 (2026-10-18): the AD's readTimeline reads Muybridge by id, and is LOUD when Muybridge is closed.
import { describe, it, expect, afterEach } from 'vitest';
import { buildTimelineSnapshot, registerMuybridgeReader, type EditorStateLike } from '@/components/vpb/ltx/muybridge-handle';
import { readTimeline, importTimeline, makeSegment, engineRows } from '@/lib/assistant-director/ad-muybridge-tools';
import { registerImportOpener, takePendingImport, registerSegmentAdder, registerSegmentMaker, addSegmentAt, registerTrackAdder } from '@/components/vpb/ltx/muybridge-handle';
import { useSegments } from '@/stores/segment-store';
import { vi } from 'vitest';
// SOUND-GRID: the AD's sound tools ask the sound decider with THIS browser's keys — a fal key here.
vi.mock('@/lib/studio-bridge/browser-truth', async (orig) => {
    const ctx = { keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-11' };
    return { ...(await orig<object>()), browserTruthContext: () => ctx, browserTruthContextNow: async () => ctx };
});
// The XML reader uses the browser's DOMParser (this repo runs tests without a DOM). The parse itself is
// covered by xml-import-transitions + the LIVE check on his real Premiere XML; here we test the action.
vi.mock('@/vendor/ltx-editor/frontend/lib/timeline-import', () => ({
    parseTimelineXml: (xml: string) => (!xml.includes('<xmeml') ? null : {
        name: 'Music Cut', fps: 24, duration: 10, videoTrackCount: 0, audioTrackCount: 1, format: 'fcp7xml',
        mediaRefs: [{ id: 'f1', name: 'stem-a.wav', path: '/music/stem-a.wav', duration: 10, type: 'audio' }],
        clips: [{ name: 'Stem A', mediaRefId: 'f1', trackIndex: 0, trackType: 'audio', startTime: 0, duration: 10, sourceIn: 0, sourceOut: 10 }],
    }),
}));
import { getADTool } from '@/lib/assistant-director/ad-tools';
import type { Segment } from '@/lib/segments';

const state: EditorStateLike = {
    editorModel: {
        timelines: [
            {
                id: 'tl-1', name: 'Cut 1',
                tracks: [
                    { id: 'v1', name: 'V1', kind: 'video', muted: false, locked: false },
                    { id: 'a1', name: 'A1', kind: 'audio', muted: false, locked: true },
                ],
                clips: [
                    { id: 'c-late', assetId: 'as2', type: 'audio', trackIndex: 1, startTime: 0, duration: 30, trimStart: 2, trimEnd: 8,
                      asset: { path: 'local:Music%20Stem.wav', duration: 40 } },
                    { id: 'c-b', assetId: 'as1', type: 'video', trackIndex: 0, startTime: 6, duration: 4, trimStart: 1, trimEnd: 0, speed: 1,
                      takeIndex: 2, asset: { prompt: 'Keeper on the pier', path: 'blob:http://x/1' } },
                    { id: 'c-a', assetId: 'as1', type: 'video', trackIndex: 0, startTime: 0, duration: 6, trimStart: 0, trimEnd: 0,
                      importedName: 'Opening', asset: null },
                ],
            },
            { id: 'tl-2', name: 'Alt', tracks: [], clips: [] },
        ],
    },
    session: { transport: { currentTime: 7.25, timelineInOutMap: { 'tl-1': { inPoint: 1, outPoint: 9 } } } },
};

const seg = (p: Partial<Segment>): Segment => ({
    id: 's', timelineId: 'tl-1', trackId: 'v1', start: 10, duration: 5, job: 'text-to-video', source: {} as Segment['source'],
    prompt: 'Waves', status: 'empty', createdAt: 0, updatedAt: 0, ...p,
});

/* ADD, NEVER OVERRIDE (2026-10-23): a shot the AD makes on its own lands on a NEW track, through the
   editor's own add-track door (MuybridgeCanvasBridge → actions.addTrack). The suites register the
   same-shaped stand-in — a bridge-shaped door returning the new track's id. */
const trackAdder = () => registerTrackAdder((kind) => ({ ok: true, trackId: `track-${kind}-1`, trackName: kind === 'audio' ? 'A1' : 'V1', kind }));

describe('readTimeline (AD/MCP read door)', () => {
    afterEach(() => { registerMuybridgeReader(null); registerImportOpener(null); takePendingImport(); registerSegmentAdder(null); registerSegmentMaker(null); registerTrackAdder(null); });

    it('reports tracks/clips by ID with times, source in/out, take; sorted by start', () => {
        const s = buildTimelineSnapshot(state, [seg({ id: 's1', modelPick: 'ltx-direct|ltx-2-5-fast' }), seg({ id: 'd1', timelineId: '' })],
            { activeTimelineId: 'tl-1', selectedClipIds: new Set(['c-b']) });
        expect(s.timeline).toEqual({ id: 'tl-1', name: 'Cut 1' });
        expect(s.otherTimelines).toEqual([{ id: 'tl-2', name: 'Alt' }]);
        expect(s.clips.map((c) => c.id)).toEqual(['c-late', 'c-a', 'c-b']);   // both at 0 → tie broken by track name (A1 < V1)
        const b = s.clips.find((c) => c.id === 'c-b')!;
        expect(b).toMatchObject({ trackId: 'v1', start: 6, end: 10, name: 'Keeper on the pier', take: 3, sourceIn: 1, sourceOut: 5 });   // takeIndex 2 = take 3 (1-based, = the chat's take number — S3-4)
        expect(b.assetName).toBeUndefined();               // a session blob: is never reported as a file name
        const music = s.clips.find((c) => c.id === 'c-late')!;
        expect(music).toMatchObject({ trackId: 'a1', assetName: 'Music Stem.wav', sourceIn: 2, sourceOut: 32 });   // 2 + 30 × 1
        expect(s.segments).toEqual([expect.objectContaining({ id: 's1', start: 10, end: 15, engine: 'ltx-direct|ltx-2-5-fast' })]);
        expect(s.drafts).toBe(1);
        expect(s).toMatchObject({ playhead: 7.25, inPoint: 1, outPoint: 9, selectedClipIds: ['c-b'], length: 30 });
    });

    it('is LOUD when Muybridge is closed (no handle) — never an empty timeline', async () => {
        const r = await readTimeline.run({});
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/Muybridge is not open/);
    });

    it('reads through the handle the editor registers, and is in AD_TOOLS (so the MCP lists it)', async () => {
        registerMuybridgeReader(() => buildTimelineSnapshot(state, [], { activeTimelineId: 'tl-1' }));
        const r = await readTimeline.run({});
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/"Cut 1": 3 clips on 1 video \+ 1 sound tracks/);
        expect(getADTool('readTimeline')?.classification).toBe('reversible');
    });

    // Step 2 (2026-10-18): importTimeline = the editor's OWN Import Timeline window, pre-filled.
    const xml = `<?xml version="1.0"?><xmeml version="4"><sequence><name>Music Cut</name><duration>240</duration>
<rate><timebase>24</timebase></rate><media><audio><track><clipitem id="c1"><name>Stem A</name><start>0</start><end>240</end>
<in>0</in><out>240</out><file id="f1"><name>stem-a.wav</name><pathurl>file:///music/stem-a.wav</pathurl><duration>240</duration>
<rate><timebase>24</timebase></rate><media><audio/></media></file></clipitem></track></audio></media></sequence></xmeml>`;

    it('importTimeline: loud when Muybridge is closed, but says what the file holds', async () => {
        const r = await importTimeline.run({ xml, fileName: 'music.xml' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/1 clip .*1 media file.*Muybridge is not open/);
        expect(takePendingImport()).toBeNull();          // nothing left waiting
    });

    it('importTimeline: opens the editor\'s own window with the parsed timeline waiting (one function, two doors)', async () => {
        let opened = 0;
        registerImportOpener(() => { opened++; });
        const r = await importTimeline.run({ xml, fileName: 'music.xml' });
        expect(r.ok).toBe(true);
        expect(opened).toBe(1);
        expect(r.message).toMatch(/"Music Cut": 1 clip \(0 picture, 1 sound\).*Nothing is loaded until you click Import/);
        const p = takePendingImport();
        expect(p?.parsed.mediaRefs.map((m) => m.name)).toEqual(['stem-a.wav']);
        expect(takePendingImport()).toBeNull();          // the window takes it ONCE
    });

    it('importTimeline: refuses AAF and non-timelines loudly', async () => {
        registerImportOpener(() => {});
        expect((await importTimeline.run({ xml: '', fileName: 'cut.aaf' })).message).toMatch(/FCP 7 XML/);
        expect((await importTimeline.run({ xml: '<html/>', fileName: 'x.xml' })).ok).toBe(false);
    });


    // Step 3 (2026-10-18): makeSegment = the bar's "new shot here" + the card's Make it.
    it('makeSegment is costly (asks first) and loud when Muybridge is closed', async () => {
        expect(getADTool('makeSegment')?.classification).toBe('costly');
        const r = await makeSegment.run({ prompt: 'waves', start: 3 });
        expect(r).toMatchObject({ ok: false });
        expect(r.message).toMatch(/Muybridge is not open/);
    });

    it('makeSegment places the shot then returns what landed (clip, take, engine, seconds)', async () => {
        const calls: string[] = [];
        registerSegmentAdder((a) => { calls.push(`add ${a.start} ${a.trackId} ${a.job ?? ''} ${a.prompt}`); return { ok: true, segment: { id: 'seg-9' } as never }; });
        registerSegmentMaker(async (id) => { calls.push(`make ${id}`); return { ok: true, segmentId: id, clipId: 'clip-1', take: 1, engine: 'LTX 2.5 Fast', seconds: 5, newTake: false }; });
        const r = await makeSegment.run({ prompt: 'Keeper walks the pier', start: 12, track: 'V1' });
        expect(calls).toEqual(['add 12 V1 text-to-video Keeper walks the pier', 'make seg-9']);
        expect(r).toMatchObject({ ok: true, data: { clipId: 'clip-1', engine: 'LTX 2.5 Fast' } });
        expect(r.message).toMatch(/Shot made with LTX 2.5 Fast — 5.0 s/);
    });

    it('makeSegment with segmentId = a new take; a failed run returns the real error', async () => {
        registerSegmentAdder(() => { throw new Error('should not add'); });
        registerSegmentMaker(async (id) => ({ ok: false, segmentId: id, error: 'None of your keys can make this kind of shot (Settings → Keys).' }));
        const r = await makeSegment.run({ segmentId: 'seg-1' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/Not made: None of your keys/);
    });

    it('addSegmentAt (the shared "new shot here") refuses a busy spot with the reason', () => {
        useSegments.setState({ segments: [] } as never);
        const tracks = [{ id: 'v1', name: 'V1', kind: 'video' }];
        const clips = [{ id: 'c', trackIndex: 0, startTime: 0, duration: 10 }] as never;
        const busy = addSegmentAt({ timelineId: 't', tracks, clips, start: 2, trackIndex: 0 });
        expect(busy).toMatchObject({ ok: false });
        const free = addSegmentAt({ timelineId: 't', tracks, clips, start: 11, trackIndex: 0, prompt: 'x' });
        expect(free).toMatchObject({ ok: true, segment: { trackId: 'v1', start: 11, prompt: 'x' } });
    });

    // Step 4 (2026-10-18): engines = the Model menu's own ranked list, GPU reachability folded in.
    it('engineRows: key vs GPU vs needs-a-key, ready only when the GPU answers, length fit, price', () => {
        const m = (manifestId: string, modelId: string, keyNeeded: string, unlocked: boolean, fit: string, price: number | null) =>
            ({ model: { manifestId, modelId, name: `${manifestId}:${modelId}`, keyNeeded }, spec: { pricePerSec: price }, unlocked, fit: { kind: fit } });
        const ranked = [m('ltx-direct', 'ltx-2-5-fast', 'ltx', true, 'fits', 0.04), m('comfyui', 'ltx-2.5', 'comfyui', true, 'fits', 0),
            m('fal-wan3', 'wan', 'fal', true, 'split', 0.1), m('runway', 'gen4', 'runway', false, 'fits', 0.1)];
        const off = engineRows(ranked, { machine: 'Cloud GPU', reachable: false });
        expect(off.map((r) => [r.id, r.how, r.ready])).toEqual([
            ['ltx-direct|ltx-2-5-fast', 'your key', true], ['comfyui|ltx-2.5', 'your GPU', false],
            ['fal-wan3|wan', 'your key', true], ['runway|gen4', 'needs a key', false]]);
        expect(off[1].note).toMatch(/Cloud GPU is not reachable/);
        expect(off[2].makesThisLength).toBe(false);
        const on = engineRows(ranked, { machine: 'Cloud GPU', reachable: true });
        expect(on[1]).toMatchObject({ ready: true, pricePerSec: null });
        expect(on[1].note).toBeUndefined();
    });

    // Step 5 (2026-10-18): the AD's video/voice/music/sound = the app's own shot (one way to make things).
    it('generateVideo makes a SHOT at the end of the cut through the shot card\'s Make it; loud when Muybridge is closed', async () => {
        const closed = await getADTool('generateVideo')!.run({ prompt: 'waves on the pier' });
        expect(closed.ok).toBe(false);
        expect(closed.message).toMatch(/Muybridge is not open/);
        const calls: string[] = [];
        registerMuybridgeReader(() => buildTimelineSnapshot(state, [], { activeTimelineId: 'tl-1' }));
        trackAdder();
        registerSegmentAdder((a) => { calls.push(`add ${a.job} @${a.start} ${a.prompt}`); return { ok: true, segment: { id: 'seg-v' } as never }; });
        registerSegmentMaker(async (id) => ({ ok: true, segmentId: id, clipId: 'clip-v', take: 1, engine: 'Veo 3.1 Lite', seconds: 5, newTake: false }));
        const r = await getADTool('generateVideo')!.run({ prompt: 'waves on the pier' });
        expect(calls).toEqual(['add text-to-video @10 waves on the pier']);   // after the last picture clip (c-b ends at 10)
        expect(r).toMatchObject({ ok: true, data: { engine: 'Veo 3.1 Lite' } });
    });

    it('generateMusic / generateSfx land after the last SOUND clip; plain voice-over too', async () => {
        const calls: string[] = [];
        registerMuybridgeReader(() => buildTimelineSnapshot(state, [], { activeTimelineId: 'tl-1' }));
        trackAdder();
        registerSegmentAdder((a) => { calls.push(`${a.job} @${a.start}`); return { ok: true, segment: { id: 's' } as never }; });
        registerSegmentMaker(async (id) => ({ ok: true, segmentId: id, clipId: 'c', take: 1, engine: 'x', seconds: 5, newTake: false }));
        await getADTool('generateMusic')!.run({ prompt: 'tense strings', genre: 'score' });
        await getADTool('generateSfx')!.run({ prompt: 'thunder' });
        await getADTool('generateVoice')!.run({ text: 'Good morning' });
        expect(calls).toEqual(['text-to-music @30', 'text-to-sfx @30', 'text-to-speech @30']);   // music stem ends at 30
    });
});
