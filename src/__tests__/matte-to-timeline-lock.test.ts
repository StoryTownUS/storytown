// @vitest-environment jsdom
/**
 * matte-to-timeline (owner 2026-11-27: "fix it, those are big blockers") — LOCKS.md row "Matte to timeline".
 * A Matte (background removal) result goes onto the timeline as a SEE-THROUGH layer:
 *   1. Matte send is allowed — button and AD = sendMatteCardToTimeline (one action, two doors).
 *   2. It lands on its own clip ABOVE its source clip (never replaces it; a track is added right above if none is free).
 *   3. Its files are Bin MediaKeys (never blob:): WebM VP9 alpha plays, ProRes 4444 alpha is the package's file.
 *   4. The player draws the tracks under a see-through clip; the edit package ships the alpha master on V2.
 *   5. A file with no see-through is a loud refusal (Bell), never an opaque layer.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sendMatteCardToTimeline, type SendMatteDeps } from '@/components/vpb/ltx/matte-card-run';
import { seeThroughFiles, webmHasAlpha, NO_SEE_THROUGH, type SeeThroughDeps } from '@/components/vpb/ltx/matte-alpha';
import { pickVideoTrack } from '@/lib/segments';
import { getCompositingStack } from '@ltx-editor/views/editor/ProgramMonitor';
import { buildEditPackage, packageClipsFrom } from '@/components/vpb/ltx/edit-package';
import { MATTE_HANDLES } from '@/components/vpb/muybridge-connect';
import { MASTER_KEY } from '@/lib/ltx-gpu-tools';

const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

/** A minimal WebM header with AlphaMode = 1 (EBML magic + 0x53C0 81 01). */
const WEBM_ALPHA = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0x53, 0xc0, 0x81, 0x01, 0, 0]);
const WEBM_OPAQUE = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0]);
/** A ProRes 4444 'stsd' entry with depth 32 (= alpha), the shape proresHasAlpha reads. */
function proresAlpha(): Uint8Array {
    const b = new Uint8Array(200);
    const put = (at: number, s: string) => [...s].forEach((ch, i) => { b[at + i] = ch.charCodeAt(0); });
    put(10, 'stsd'); put(10 + 12 + 4, 'ap4h'); b[10 + 12 + 83] = 32;
    return b;
}

function sendDeps(over: Partial<SendMatteDeps> = {}, data: Record<string, unknown> = { resultMediaKey: 'finishing:video-matte:veed:1', versions: [{ id: 'v1', mediaKey: 'finishing:video-matte:veed:1', at: 1 }] }) {
    const nodes = [
        { id: 'segment-s1', type: 'segmentNode', data: {} },
        { id: 'matte-1', type: 'matteNode', data },
    ];
    const edges = [{ source: 'segment-s1', target: 'matte-1', targetHandle: MATTE_HANDLES.clipIn }];
    const deps: SendMatteDeps = {
        getNodes: () => nodes, getEdges: () => edges, updateCardData: vi.fn(),
        clipOfSegment: (id) => (id === 's1' ? 'clip-v1' : null),
        putAbove: vi.fn(async () => ({ ok: true as const, trackId: 't2', clipId: 'clip-v2', trackName: 'V2' })),
        seeThrough: vi.fn(async (k: string) => ({ previewKey: k, masterKey: `${k}:prores4444` })),
        bell: vi.fn(),
        ...over,
    };
    return deps;
}

describe('matte-to-timeline lock', () => {
    it('1. Matte send is allowed — button and AD call the SAME sendMatteCardToTimeline', async () => {
        const ad = src('lib/assistant-director/ad-muybridge-tools.ts');
        expect(ad).not.toMatch(/Matte cards have no Send to timeline button/);
        expect(ad).toMatch(/sendMatteCardToTimeline\(cardId, await liveSendMatteDeps\(deps\)\)/);
        expect(src('components/vpb/MuybridgeMatteNode.tsx')).toMatch(/sendMatteCardToTimeline\(id, await liveSendMatteDeps\(/);
        const d = sendDeps();
        const r = await sendMatteCardToTimeline('matte-1', d);
        expect(r).toMatchObject({ ok: true, segmentId: 's1', clipId: 'clip-v2', trackName: 'V2' });
    });

    it('2. lands ABOVE its source clip as its own clip — the source clip id goes to the put-above door, never a version', async () => {
        const d = sendDeps();
        await sendMatteCardToTimeline('matte-1', d);
        expect(d.putAbove).toHaveBeenCalledWith(expect.objectContaining({ clipId: 'clip-v1', mediaKey: 'finishing:video-matte:veed:1', alpha: { masterKey: 'finishing:video-matte:veed:1:prores4444' } }));
        // the track rule: only tracks ABOVE the source; none free → null (the copier then inserts one right above)
        const tracks = [{ id: 'v1', kind: 'video' }, { id: 'v2', kind: 'video' }, { id: 'v3', kind: 'video' }] as never;
        const busyV2 = [{ id: 'a', trackIndex: 1, startTime: 0, duration: 5 }] as never;
        expect(pickVideoTrack(tracks, [], [], 0, 5, 0)).toEqual({ trackIndex: 1, trackId: 'v2' });
        expect(pickVideoTrack(tracks, busyV2, [], 0, 5, 0)).toEqual({ trackIndex: 2, trackId: 'v3' });
        expect(pickVideoTrack(tracks, [], [], 0, 5, 2)).toBeNull();
        expect(pickVideoTrack(tracks, [], [], 0, 5)).toEqual({ trackIndex: 0, trackId: 'v1' }); // no `above` = today's rule
        const bridge = src('components/vpb/ltx/MuybridgeCanvasBridge.tsx');
        expect(bridge).toMatch(/pickVideoTrack\(tl0\.tracks, .*clip\.duration, clip\.trackIndex\)/);
        expect(bridge).toMatch(/actions\.addTrackAt\('video', clip\.trackIndex \+ 1\)/);
    });

    it('3. the Bin entries are MediaKeys — the made files are filed with putMediaToBin, never a blob: URL', async () => {
        const saved: string[] = [];
        const vault: Record<string, Uint8Array> = { 'k:webm': WEBM_ALPHA };
        const deps: SeeThroughDeps = {
            read: async (k) => (vault[k] ? new Blob([vault[k] as BlobPart]) : null),
            convert: async () => proresAlpha(),
            save: async (_b, k) => { saved.push(k); },
        };
        expect(await seeThroughFiles('k:webm', deps)).toEqual({ previewKey: 'k:webm', masterKey: 'k:webm:prores4444', masterBytes: 200 });
        expect(saved).toEqual(['k:webm:prores4444']);
        expect(saved.every((k) => !/^(blob|data):/.test(k))).toBe(true);
        expect(src('components/vpb/ltx/matte-alpha.ts')).toMatch(/putMediaToBin\(blob, \{ mediaKey: key/);
        // a blob: result on the card is never sent
        const d = sendDeps({}, { resultMediaKey: 'blob:http://x/1' });
        expect((await sendMatteCardToTimeline('matte-1', d)).ok).toBe(false);
        expect(d.putAbove).not.toHaveBeenCalled();
    });

    it('4a. the monitor draws the tracks UNDER a see-through clip (as it does under a clip below 100% opacity)', () => {
        const tracks = [{ id: 'v1' }, { id: 'v2' }] as never;
        const v1 = { id: 'v1c', trackIndex: 0, startTime: 0, duration: 5, opacity: 100, asset: { type: 'video' } };
        const cut = { id: 'v2c', trackIndex: 1, startTime: 0, duration: 5, opacity: 100, asset: { type: 'video', hasAlpha: true } };
        expect(getCompositingStack([v1, cut] as never, tracks, cut as never, 2).map((c) => c.id)).toEqual(['v1c']);
        const opaque = { ...cut, asset: { type: 'video' } };
        expect(getCompositingStack([v1, opaque] as never, tracks, opaque as never, 2)).toEqual([]);
    });

    it('4b. the edit package ships the ProRes 4444 alpha master and puts it on V2 in both editing files', async () => {
        const clips = [
            { id: 'c1', type: 'video', trackIndex: 0, startTime: 0, duration: 5, trimStart: 0, speed: 1, assetId: 'a1' },
            { id: 'c2', type: 'video', trackIndex: 1, startTime: 0, duration: 5, trimStart: 0, speed: 1, assetId: 'a2' },
        ];
        const assets = [
            { id: 'a1', type: 'video', path: 'x1' },
            { id: 'a2', type: 'video', path: 'x2', hasAlpha: true, takes: [{ path: 'x2', createdAt: 0, settings: { [MASTER_KEY]: 'k:webm:prores4444' } }], activeTakeIndex: 0 },
        ];
        const pc = packageClipsFrom({ projectId: 'p', projectName: 'P', timelineName: 'T', tracks: [{ name: 'V1' }, { name: 'V2' }] as never, clips: clips as never, assets: assets as never });
        expect(pc.find((c) => c.id === 'c2')).toMatchObject({ mediaKey: 'k:webm:prores4444', trackName: 'V2' });
        const pkg = await buildEditPackage({ projectName: 'P', timelineName: 'T', fps: 24, width: 8, height: 8, clips: pc.map((c) => c.id === 'c1' ? { ...c, mediaKey: 'k:v1' } : c) }, {
            readBytes: async (c) => (c.mediaKey === 'k:webm:prores4444' ? new Blob([proresAlpha() as BlobPart], { type: 'video/quicktime' }) : new Blob([new Uint8Array(9)], { type: 'video/mp4' })),
            probe: async () => ({ seconds: 5, width: 8, height: 8 }),
        });
        const mov = pkg.files.find((f) => f.endsWith('.mov'));
        expect(mov).toBeTruthy();
        expect((pkg.xmeml.match(/<track>/g) ?? []).length).toBeGreaterThanOrEqual(2);
        expect(pkg.fcpxml).toMatch(new RegExp(`lane="2"[^>]*name="${mov!.replace(/^media\//, '').replace(/\.mov$/, '')}"`));
    });

    it('5. no see-through = a LOUD refusal (card error + Bell), nothing put on the timeline', async () => {
        expect(webmHasAlpha(WEBM_ALPHA)).toBe(true);
        expect(webmHasAlpha(WEBM_OPAQUE)).toBe(false);
        const deps: SeeThroughDeps = { read: async () => new Blob([WEBM_OPAQUE as BlobPart]), convert: vi.fn(), save: vi.fn() };
        await expect(seeThroughFiles('k', deps)).rejects.toThrow(NO_SEE_THROUGH);
        const d = sendDeps({ seeThrough: async () => { throw new Error(NO_SEE_THROUGH); } });
        const r = await sendMatteCardToTimeline('matte-1', d);
        expect(r.ok).toBe(false);
        expect(d.bell).toHaveBeenCalledWith(expect.stringContaining('no see-through'));
        expect(d.updateCardData).toHaveBeenCalledWith('matte-1', expect.objectContaining({ error: expect.stringContaining('no see-through') }));
        expect(d.putAbove).not.toHaveBeenCalled();
    });
});
