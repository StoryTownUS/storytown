/* AD-tooling Phase 2 (2026-10-19) — the 3 holes from the t_d80228a8 audit, patched:
   FIX 1: listVideoEngines with no args must default the job, never crash.
   FIX 2: makeSegment job:'audio-to-video' must sound-wire (source.kind='sound' + clipId + sourceIn).
   FIX 3: setSegmentPicture wires seg.firstKey from a shotId / mediaKey, loudly refusing a missing key.
   FIX 4: readProject exposes per-shot action + picture mediaKey. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    makeSegment, setSegmentPicture, pictureKeyFromArgs, listVideoEngines,
} from '@/lib/assistant-director/ad-muybridge-tools';
import { segmentFromRange, pickSoundSource, jobNeedsSoundSource, type ClipLike, type Segment } from '@/lib/segments';
import { registerSegmentAdder, registerSegmentMaker, registerMuybridgeReader, addSegmentAt, registerCanvasPictureWirer, registerCanvasPictureReader, registerTrackAdder, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { createProject, createShotRow } from '@/lib/schema';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { readProject } from '@/lib/assistant-director/ad-script-tools';

/* ── The vault is mocked (tests run without a DOM / IndexedDB). ── */
const vaultKeys = new Set<string>();
vi.mock('@/lib/media-store', () => ({
    getMedia: async (key: string) => (vaultKeys.has(key) ? new Blob(['x']) : null),
    putMedia: async (key: string) => { vaultKeys.add(key); },
}));

const tracks = [
    { id: 'v1', name: 'V1', kind: 'video' },
    { id: 'a1', name: 'A1', kind: 'audio' },
];
// The master-mix piece on A1 covering 0–58.872 (the live temp-soundtrack shape), trimmed 3.157 into the file.
const mix: ClipLike & { kind?: string } = { id: 'clip-mix', trackIndex: 1, startTime: 0, duration: 58.872, type: 'audio', assetId: 'aMix', trimStart: 3.157, speed: 1 };

/* ADD, NEVER OVERRIDE (2026-10-23): makeSegment/makeShotAtEnd place AD-made material on a NEW track
   through the editor's own add-track door. The real bridge registers it while Muybridge is mounted
   (MuybridgeCanvasBridge → actions.addTrack); these suites register the same-shaped stand-in. */
const trackAdder = (n = { i: 0 }) => registerTrackAdder((kind) => {
    n.i += 1;
    return { ok: true, trackId: `track-${kind}-${n.i}`, trackName: `${kind === 'audio' ? 'A' : 'V'}${n.i}`, kind };
});

const cleanup = () => { registerCanvasPictureWirer(null); registerCanvasPictureReader(null); registerSegmentAdder(null); registerSegmentMaker(null); registerMuybridgeReader(null); registerTrackAdder(null); };

describe('FIX 2 — segmentFromRange sound-wiring (audio-to-video)', () => {
    it('wires the sound source (kind: sound + clipId + assetId + sourceIn) when a sound is under the range', () => {
        const r = segmentFromRange({ timelineId: 'tl', tracks, clips: [mix], segments: [], start: 12, duration: 6, job: 'audio-to-video', now: 1 });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.segment.trackId).toBe('v1');                     // a picture-from-sound segment lands on VIDEO
        expect(r.segment.job).toBe('audio-to-video');
        expect(r.segment.source).toEqual({ kind: 'sound', clipId: 'clip-mix', assetId: 'aMix', sourceIn: 3.157 + 12 });
    });

    it('auto-detects the sound-kind clip with the LARGEST overlap (never a video clip)', () => {
        const video: ClipLike & { kind?: string } = { id: 'cvid', trackIndex: 0, startTime: 0, duration: 100, type: 'video' };
        const small: ClipLike & { kind?: string } = { id: 'c-small', trackIndex: 1, startTime: 10, duration: 2, type: 'audio', assetId: 'aS' };
        const s = pickSoundSource([video, small, mix], 11, 5);      // mix covers 11–16 fully (5 s); small only 11–12
        expect(s?.id).toBe('clip-mix');
    });

    it('an explicit soundClipId overrides auto-detection', () => {
        const other: ClipLike & { kind?: string } = { id: 'c-other', trackIndex: 1, startTime: 0, duration: 60, type: 'audio', assetId: 'aOther', trimStart: 0 };
        const r = segmentFromRange({ timelineId: 'tl', tracks, clips: [mix, other], segments: [], start: 5, duration: 4, job: 'audio-to-video', soundClipId: 'c-other' });
        expect(r.ok && r.segment.source.clipId).toBe('c-other');
    });

    it('fails LOUDLY when no sound clip overlaps the range (never a silent words source)', () => {
        const r = segmentFromRange({ timelineId: 'tl', tracks, clips: [mix], segments: [], start: 100, duration: 5, job: 'audio-to-video' });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.error).toMatch(/No sound clip on the timeline covers 100\.00–105\.00 s/);
    });

    it('the words path (text-to-video) is unchanged — source stays { kind: words }', () => {
        const r = segmentFromRange({ timelineId: 'tl', tracks, clips: [mix], segments: [], start: 3, duration: 5 });
        expect(r.ok && r.segment.source).toEqual({ kind: 'words' });
        expect(jobNeedsSoundSource('text-to-video')).toBe(false);
        expect(jobNeedsSoundSource('audio-to-video')).toBe(true);
    });
});

describe('FIX 2 — makeSegment wires the sound through the shared adder', () => {
    afterEach(cleanup);

    it('passes soundClipId through and the placed segment carries a sound source', async () => {
        const seen: string[] = [];
        trackAdder();
        registerSegmentAdder((a) => {
            seen.push(`${a.job} ${a.start} ${a.soundClipId ?? ''}`);
            const r = segmentFromRange({ timelineId: 'tl', tracks, clips: [mix], segments: [], start: 12, duration: 6, job: 'audio-to-video', soundClipId: a.soundClipId, now: 1 });
            return r.ok ? { ok: true, segment: r.segment } : { ok: false, error: r.error };
        });
        registerSegmentMaker(async (id) => ({ ok: true, segmentId: id, clipId: 'clip-1', take: 1, engine: 'Seedance', seconds: 6, newTake: false }));
        const r = await makeSegment.run({ job: 'audio-to-video', prompt: 'conductor', start: 12, duration: 6, soundClipId: 'clip-mix' });
        expect(seen).toEqual(['audio-to-video 12 clip-mix']);
        expect(r.ok).toBe(true);
    });

    it('a makeSegment with no sound under the range returns the loud error', async () => {
        trackAdder();
        registerSegmentAdder((a) => {
            const r = segmentFromRange({ timelineId: 'tl', tracks, clips: [mix], segments: [], start: 200, duration: 5, job: 'audio-to-video', soundClipId: a.soundClipId });
            return r.ok ? { ok: true, segment: r.segment } : { ok: false, error: r.error };
        });
        registerSegmentMaker(async (id) => ({ ok: true, segmentId: id, clipId: 'c', take: 1, engine: 'x', seconds: 5, newTake: false }));
        const r = await makeSegment.run({ job: 'audio-to-video', prompt: 'x', start: 200, duration: 5 });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/No sound clip on the timeline covers/);
    });
});

describe('FIX 3 — setSegmentPicture', () => {
    const P = 'proj-1';
    beforeEach(() => {
        vaultKeys.clear();
        useSegments.setState({ segments: [] } as never);
        // AD-5: the door writes the picture THE CANVAS WAY (a picture node + an edge), so the
        // canvas must be mounted — `MuybridgeNodeGraph` registers its wirer while it lives. This
        // stand-in behaves the same and mirrors the wire onto the shot's own fields.
        registerCanvasPictureWirer((segmentId, key, slot) => {
            useSegments.getState().update(segmentId, slot === 'first' ? { firstKey: key } : slot === 'last' ? { lastKey: key } : {});
            return { nodeId: `n-${key}`, edgeId: `e-${key}` };
        });
    });
    afterEach(cleanup);

    it('resolves the key from a shotId (the record\'s media.imageRef) and sets seg.firstKey, job untouched', async () => {
        const imgKey = 'shot-img:' + P + ':sr-a2781070-9f6:1792434044218-ef1941fd';
        vaultKeys.add(imgKey);
        const project = createProject('Klotho First');
        const scene = { id: 'sc1', heading: 'INT. HALL', order: 0, revision: 1, createdAt: 1, updatedAt: 1 };
        const shot = { ...createShotRow('sc1', 0, 'The conductor taps his baton.'), id: 'sr-a2781070-9f6', media: { imageRef: imgKey } };
        useProjectStore.setState({ project: { ...project, id: P, scenes: [scene], shotRows: [shot] } as never });
        const seg: Segment = { id: 'seg-1', timelineId: 'tl', trackId: 'v1', start: 0, duration: 6, job: 'audio-to-video',
            source: { kind: 'sound', clipId: 'clip-mix' }, prompt: 'x', status: 'empty', createdAt: 0, updatedAt: 0 };
        useSegments.setState({ segments: [seg] } as never);

        const r = await setSegmentPicture.run({ segmentId: 'seg-1', shotId: 'sr-a2781070-9f6' });
        expect(r.ok).toBe(true);
        const after = useSegments.getState().segments.find((s) => s.id === 'seg-1')!;
        expect(after.firstKey).toBe(imgKey);
        expect(after.job).toBe('audio-to-video');              // audit link 6: job is NOT changed
    });

    it('accepts a mediaKey directly', async () => {
        vaultKeys.add('shot-img:direct:1');
        useSegments.setState({ segments: [{ id: 'seg-2', timelineId: 'tl', trackId: 'v1', start: 0, duration: 5,
            job: 'image-to-video', source: { kind: 'picture' }, prompt: 'x', status: 'empty', createdAt: 0, updatedAt: 0 }] } as never);
        const r = await setSegmentPicture.run({ segmentId: 'seg-2', mediaKey: 'shot-img:direct:1' });
        expect(r.ok).toBe(true);
        expect(useSegments.getState().segments.find((s) => s.id === 'seg-2')!.firstKey).toBe('shot-img:direct:1');
    });

    it('fails LOUDLY on an unknown segment', async () => {
        const r = await setSegmentPicture.run({ segmentId: 'nope', mediaKey: 'k' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/There is no shot "nope"/);
    });

    it('fails LOUDLY when the key is not in the vault', async () => {
        useSegments.setState({ segments: [{ id: 'seg-3', timelineId: 'tl', trackId: 'v1', start: 0, duration: 5,
            job: 'image-to-video', source: { kind: 'picture' }, prompt: 'x', status: 'empty', createdAt: 0, updatedAt: 0 }] } as never);
        const r = await setSegmentPicture.run({ segmentId: 'seg-3', mediaKey: 'shot-img:missing:1' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/isn't in the media vault/);
    });

    it('pictureKeyFromArgs: mediaKey wins, shotId falls through, missing picture is loud', () => {
        expect(pictureKeyFromArgs({ mediaKey: ' k ', shotId: 's' }, () => 'x')).toEqual({ ok: true, key: 'k' });
        expect(pictureKeyFromArgs({ shotId: 's' }, () => 'img')).toEqual({ ok: true, key: 'img', fromShot: 's' });
        expect(pictureKeyFromArgs({ shotId: 's' }, () => undefined)).toMatchObject({ ok: false });
        expect(pictureKeyFromArgs({}, () => undefined)).toMatchObject({ ok: false });
    });

    it('is registered and reversible', () => {
        expect(getADTool('setSegmentPicture')?.classification).toBe('reversible');
    });
});

describe('FIX 1 — listVideoEngines with no args defaults the job (never crashes)', () => {
    afterEach(cleanup);

    it('call("listVideoEngines", {}) returns the default job rows, ok', async () => {
        const r = await listVideoEngines.run({});
        expect(r.ok).toBe(true);
        expect((r.data as { job: string }).job).toBe('text-to-video');
        // The live crash was `j.replace is not a function` (job became boolean false) — no throw here.
        expect(r.message).toMatch(/engines are ready for a text to video/);
    });

    it('run() resolves through the AD registry too', async () => {
        const tool = getADTool('listVideoEngines')!;
        const r = await tool.run({});
        expect(r.ok).toBe(true);
        expect((r.data as { job: string }).job).toBe('text-to-video');
    });
});

describe('FIX 4 — readProject exposes per-shot words + picture key', () => {
    it('data contains shot 1A\'s action and its shot-img media key', async () => {
        const imgKey = 'shot-img:d7c5dec3-5f9b-4346-bbbc-66e98740879c:sr-a2781070-9f6:1792434044218-ef1941fd';
        const project = createProject('Klotho First');
        const scene = { id: 'sc1', heading: 'INT. LARGE GLORIOUS SYMPHONY HALL', order: 0, revision: 1, createdAt: 1, updatedAt: 1 };
        const shot1A = { ...createShotRow('sc1', 0, 'The conductor stands at the central podium, taps his baton, steps into position, and surveys the orchestra.'),
            id: 'sr-a2781070-9f6', shotFraming: 'WS' as const, durationSeconds: 3.89, media: { imageRef: imgKey } };
        useProjectStore.setState({ project: { ...project, id: 'p', scenes: [scene], shotRows: [shot1A] } as never });

        const r = await readProject.run({});
        expect(r.ok).toBe(true);
        const data = r.data as { project: { scenes: Array<{ shotRows: Array<Record<string, unknown>> }> } };
        const row = data.project.scenes[0].shotRows[0];
        expect(row.id).toBe('sr-a2781070-9f6');
        expect(row.action).toMatch(/The conductor stands at the central podium/);
        expect(row.framing).toBe('WS');
        expect(row.duration).toBe(3.89);
        expect(row.pictureKey).toBe(imgKey);
    });
});

/* ══ t_1e667329 (2026-10-20): makeSegment accepts the shot's PICTURE at creation —
   pictureShotId/pictureKey → firstKey BEFORE the make fires, so an audio-to-video shot is
   never made picture-less. The adder registered here is bridge-shaped: it runs the REAL
   addSegmentAt, so the whole chain (tool → adder → addSegmentAt → store) is exercised. */
describe('t_1e667329 — makeSegment wires the PICTURE at creation', () => {
    const P = 'proj-1';
    const imgKey = 'shot-img:' + P + ':sr-a2781070-9f6:1792434044218-ef1941fd';
    const bridgeAdder = () => {
        trackAdder();   // ADD, NEVER OVERRIDE: makeSegment asks for a NEW track first (bridge-shaped)
        return registerSegmentAdder(({ start, duration, job, prompt, soundClipId, firstKey }) =>
            addSegmentAt({ timelineId: 'tl', tracks, clips: [mix], start, duration, job, prompt, soundClipId, firstKey }));
    };
    const makerOk = () => registerSegmentMaker(async (id) => ({ ok: true, segmentId: id, clipId: 'clip-1', take: 1, engine: 'Seedance', seconds: 6, newTake: false }));
    // A stand-in canvas that behaves like the real one: a shot has a picture ONLY when a blue cable
    // is drawn (live bug 2026-10-25: a picture written straight onto the shot was wiped by the wiring pass).
    const wires = new Map<string, string>();
    const fakeCanvas = (stick = true) => {
        registerCanvasPictureReader((id) => {
            if (!useSegments.getState().segments.some((x) => x.id === id)) return null;
            const first = wires.get(id);
            return { first, more: [], keys: first ? [first] : [], count: first ? 1 : 0 } as never;
        });
        registerCanvasPictureWirer((id, key, slot) => {
            if (!stick || slot !== 'first') return null;
            wires.set(id, key);
            useSegments.getState().update(id, { firstKey: key });
            return { nodeId: 'pic-' + id, edgeId: 'e-' + id };
        });
    };

    beforeEach(() => {
        wires.clear();
        fakeCanvas();
        vaultKeys.clear();
        vaultKeys.add(imgKey);
        useSegments.setState({ segments: [] } as never);
        const project = createProject('Klotho First');
        const scene = { id: 'sc1', heading: 'INT. HALL', order: 0, revision: 1, createdAt: 1, updatedAt: 1 };
        const shot = { ...createShotRow('sc1', 0, 'The conductor taps his baton.'), id: 'sr-a2781070-9f6', media: { imageRef: imgKey } };
        useProjectStore.setState({ project: { ...project, id: P, scenes: [scene], shotRows: [shot] } as never });
    });
    afterEach(cleanup);

    it('pictureShotId: segment created with firstKey = the shot\'s picture AND sound-wired, in ONE call', async () => {
        bridgeAdder();
        makerOk();
        const r = await makeSegment.run({ job: 'audio-to-video', prompt: 'conductor', start: 12, duration: 6, soundClipId: 'clip-mix', pictureShotId: 'sr-a2781070-9f6' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/picture wired as the first frame/);
        const segs = useSegments.getState().segments;
        expect(segs).toHaveLength(1);
        expect(segs[0].firstKey).toBe(imgKey);                       // the picture is wired
        expect(wires.get(segs[0].id)).toBe(imgKey);                 // …through a real cable, not a bare field
        expect(segs[0].source).toMatchObject({ kind: 'sound', clipId: 'clip-mix' });  // AND the sound is wired
        expect(segs[0].job).toBe('audio-to-video');
    });

    it('pictureKey passes through verbatim (and beats pictureShotId when both given)', async () => {
        vaultKeys.add('shot-img:direct:2');
        bridgeAdder();
        makerOk();
        const r = await makeSegment.run({ job: 'audio-to-video', prompt: 'x', start: 12, duration: 6, soundClipId: 'clip-mix', pictureShotId: 'sr-a2781070-9f6', pictureKey: 'shot-img:direct:2' });
        expect(r.ok).toBe(true);
        expect(useSegments.getState().segments[0].firstKey).toBe('shot-img:direct:2');
    });

    it('unknown pictureShotId → LOUD error, NOTHING created (validated before the add)', async () => {
        bridgeAdder();
        registerSegmentMaker(async () => { throw new Error('the make must never fire'); });
        const r = await makeSegment.run({ job: 'audio-to-video', prompt: 'x', start: 12, duration: 6, soundClipId: 'clip-mix', pictureShotId: 'sr-unknown' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/has no picture yet/);
        expect(useSegments.getState().segments).toHaveLength(0);     // nothing was created or spent
    });

    it('a pictureKey not in the vault → LOUD error, nothing created', async () => {
        bridgeAdder();
        registerSegmentMaker(async () => { throw new Error('the make must never fire'); });
        const r = await makeSegment.run({ job: 'audio-to-video', prompt: 'x', start: 12, duration: 6, soundClipId: 'clip-mix', pictureKey: 'shot-img:missing:1' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/isn't in the media vault/);
        expect(useSegments.getState().segments).toHaveLength(0);
    });

    it('no picture param → unchanged behavior: firstKey unset, no error', async () => {
        bridgeAdder();
        makerOk();
        const r = await makeSegment.run({ job: 'audio-to-video', prompt: 'x', start: 12, duration: 6, soundClipId: 'clip-mix' });
        expect(r.ok).toBe(true);
        expect(r.message).not.toMatch(/picture wired/);
        const seg = useSegments.getState().segments[0];
        expect(seg.firstKey).toBeUndefined();
        expect(seg.source).toMatchObject({ kind: 'sound', clipId: 'clip-mix' });
    });

    it('LIVE BUG 2026-10-25: a wire that does not stick → LOUD error, the new shot is taken back out', async () => {
        fakeCanvas(false);
        bridgeAdder();
        registerSegmentMaker(async () => { throw new Error('the make must never fire'); });
        const r = await makeSegment.run({ job: 'audio-to-video', prompt: 'x', start: 12, duration: 6, soundClipId: 'clip-mix', pictureShotId: 'sr-a2781070-9f6' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/refused the picture wire|took the new shot back out/);
        expect(useSegments.getState().segments).toHaveLength(0);
    });
});
