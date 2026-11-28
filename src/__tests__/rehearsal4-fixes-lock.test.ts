/**
 * rehearsal 4 (Leo test, 2026-11-28) — LOCKS.md row "Rehearsal 4 fixes".
 *   1  the cut-out's playable copy is ENCODED as VP8 + alpha (`libvpx`): @ffmpeg/core 0.12.6's `libvpx-vp9` encoder
 *      crashes ("memory access out of bounds") on any input; a crashed ffmpeg instance is dropped.
 *   2  a Merge-over sent to its background shot switches OFF the foreground's own clip (+ its cut-out copies) above it —
 *      clip enabled=false, one undo step, never deleted, one plain line; a switched-off clip is not drawn / exported.
 *   3  a packaged file's extension always matches its container; the cut-out layer ships as its ProRes 4444 master.
 *   4  a Bin result with no recorded shot goes to the shot the director names (`shotId`); a recorded shot wins.
 *   5  lookUpPrice prices tool-card jobs; a one-side Size (720p) becomes the whole size; SeedVR2's card shows its real out size.
 *   6  readToolCards lists each card's wired inputs by port, shot id / card id.
 *   7  a changed clip's reply says the REAL output size, and when the engine picked a size not the source's.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALPHAMERGE_ARGS } from '@/components/vpb/ltx/matte-alpha';
import { greenClipsAbove, sendMergeResultToTimeline, type MergeRunNode } from '@/components/vpb/ltx/merge-card-run';
import { MERGE_HANDLES } from '@/components/vpb/muybridge-connect';
import { clipIsOn } from '@ltx-editor/types/project-model';
import { getTopVisibleClipAtTime } from '@ltx-editor/views/editor/ProgramMonitor';
import { containerExtFromBytes } from '@/lib/file-kind';
import { extOf, applyMergeMasters, packageClipsFrom, type PackageClip } from '@/components/vpb/ltx/edit-package';
import { sendBinResultToShot, type SendBinResultDeps, type ShotLike } from '@/components/vpb/ltx/send-result-to-shot';
import { falSeedvrManifest } from '@/lib/studio-bridge/manifests/fal-seedvr';
import { madeSizeWords } from '@/components/vpb/ltx/muybridge-handle';
import type { TimelineEditDoor, TimelineEditView } from '@/components/vpb/ltx/timeline-edit-door';

const src = (p: string) => readFileSync(`src/${p}`, 'utf8');

describe('1 — the playable cut-out copy never uses the crashing VP9 encoder', () => {
    it('alphamerge encodes VP8 + alpha (libvpx, yuva420p, no alt-ref), never libvpx-vp9', () => {
        const enc = ALPHAMERGE_ARGS.slice(ALPHAMERGE_ARGS.lastIndexOf('-i') + 2);
        expect(enc[enc.indexOf('-c:v') + 1]).toBe('libvpx');
        expect(enc).not.toContain('libvpx-vp9');
        expect(enc.join(' ')).toMatch(/-pix_fmt yuva420p .*-auto-alt-ref 0/);
        expect(ALPHAMERGE_ARGS.at(-1)).toBe('out.webm');
    });
    it('a wasm crash drops the broken ffmpeg instance; the inputs are logged with their sizes', () => {
        const m = src('components/vpb/ltx/matte-alpha.ts');
        expect(m).toMatch(/memory access out of bounds\|RuntimeError[\s\S]{0,160}resetProResFfmpeg\(\)/);
        expect(m).toMatch(/ffmpeg\.wasm inputs:/);
        expect(src('components/vpb/ltx/prores-render.ts')).toMatch(/export function resetProResFfmpeg\(\)[\s\S]{0,200}terminate\(\)[\s\S]{0,80}ffmpegInstance = null/);
    });
});

/* ─── 2 ─── */
const view = (clips: Array<Partial<TimelineEditView['clips'][number]> & { id: string; trackId: string }>): TimelineEditView => ({
    clips: clips.map((c) => ({ trackName: null, kind: 'video', start: 35, end: 40, duration: 5, speed: 1, locked: false, maxDuration: null, linkedClipIds: [], assetId: null, on: true, ...c })),
    tracks: [{ id: 'V1', name: 'V1', kind: 'video', locked: false, muted: false, subtitle: false }, { id: 'V2', name: 'V2', kind: 'video', locked: false, muted: false, subtitle: false }, { id: 'V3', name: 'V3', kind: 'video', locked: false, muted: false, subtitle: false }],
    inPoint: null, outPoint: null, playhead: 0, canUndo: false, canRedo: false, clipboard: [], timeline: null, timelines: [],
});
const LEO = () => view([
    { id: 'c-1j', trackId: 'V1' },                                          // Shot 1J (the background, gets the Merge)
    { id: 'c-a', trackId: 'V2' },                                           // Shot A, raw green
    { id: 'c-cut', trackId: 'V3', assetId: 'version-c-a-1795-xyz' },        // the old cut-out layer of Shot A
    { id: 'c-a-snd', trackId: 'V2', kind: 'audio' },                        // Shot A's sound — not a picture
    { id: 'c-other', trackId: 'V3', assetId: 'version-c-zz-1' },            // someone else's layer
    { id: 'c-later', trackId: 'V2', start: 41, end: 45 },                   // not over the background
]);

describe('2 — a Merge-over send switches the green foreground above it OFF', () => {
    it('greenClipsAbove: the foreground clip + its cut-out copies, on a higher track, overlapping — by id', () => {
        expect(greenClipsAbove(LEO(), 'c-1j', 'c-a')).toEqual(['c-a', 'c-cut']);
        expect(greenClipsAbove(LEO(), 'c-cut', 'c-a')).toEqual([]); // nothing above the top layer
        const off = LEO(); off.clips.find((c) => c.id === 'c-a')!.on = false;
        expect(greenClipsAbove(off, 'c-1j', 'c-a')).toEqual(['c-cut']); // already off → left alone
    });
    it('the send turns them off (one door call), reads back, and says one plain line; nothing is deleted', async () => {
        let v = LEO();
        const door = {
            read: () => v,
            setClipsEnabled: vi.fn((ids: string[], on: boolean) => { v = { ...v, clips: v.clips.map((c) => (ids.includes(c.id) ? { ...c, on } : c)) }; }),
        } as unknown as TimelineEditDoor;
        const nodes: MergeRunNode[] = [
            { id: 'segment-shotA', type: 'segmentNode', data: {} }, { id: 'segment-shot1J', type: 'segmentNode', data: {} },
            { id: 'merge-1', type: 'mergeNode', data: { resultMediaKey: 'merge-video:1', landOnSegmentId: 'shot1J', mergeOverMatteId: 'matte-1' } },
        ];
        const edges = [{ source: 'segment-shotA', target: 'merge-1', targetHandle: MERGE_HANDLES.fgIn }];
        const addSegmentVersion = vi.fn(async () => ({ ok: true as const }));
        const r = await sendMergeResultToTimeline('merge-1', {
            getNodes: () => nodes, getEdges: () => edges, updateCardData: () => {}, addSegmentVersion,
            editDoor: () => door, clipOfSegment: (id) => ({ shotA: 'c-a', shot1J: 'c-1j' })[id],
            shotName: (id) => ({ shotA: 'Shot A', shot1J: 'Shot 1J' })[id] ?? id,
        } as never);
        expect(addSegmentVersion).toHaveBeenCalledWith('shot1J', expect.objectContaining({ mediaKey: 'merge-video:1' }));
        expect(door.setClipsEnabled).toHaveBeenCalledTimes(1);
        expect(door.setClipsEnabled).toHaveBeenCalledWith(['c-a', 'c-cut'], false);
        expect(r).toMatchObject({ ok: true, segmentId: 'shot1J', turnedOff: ['c-a', 'c-cut'],
            turnedOffLine: "Turned off Shot A's green-screen clip and its cut-out above — it's now inside Shot 1J's Merge." });
        expect(v.clips).toHaveLength(6); // never deleted
    });
    it('a switched-off clip plays nothing: the monitor, the look and the export skip it; the package ships it OFF', () => {
        const tracks = [{ enabled: true }, { enabled: true }];
        expect(clipIsOn({ trackIndex: 1, enabled: false }, tracks)).toBe(false);
        expect(clipIsOn({ trackIndex: 1 }, tracks)).toBe(true);
        expect(clipIsOn({ trackIndex: 0 }, [{ enabled: false }])).toBe(false);
        const bg = { id: 'bg', trackIndex: 0, startTime: 35, duration: 5 }, green = { id: 'green', trackIndex: 1, startTime: 35, duration: 5, enabled: false };
        expect(getTopVisibleClipAtTime([bg, green] as never, tracks as never, 37.5)?.id).toBe('bg');
        expect(src('components/vpb/ltx/web-export-input.ts')).toMatch(/clips\.filter\(c => clipIsOn\(c, tracks\)\)/);
        expect(src('components/vpb/ltx/media-export-door.ts')).toMatch(/c\.enabled !== false && tl\.tracks\[c\.trackIndex\]\?\.enabled !== false/);
        expect(src('vendor/ltx-editor/frontend/views/editor/usePlaybackAudioSync.ts')).toMatch(/clipIsOn\(clip, currentTracks\)/);
        const pc = packageClipsFrom({ projectId: 'p', projectName: 'Leo', timelineName: 'Main', tracks: [{ id: 'v1', name: 'V1' }] as never,
            assets: [{ id: 'a', type: 'video', path: 'blob:x/a' }] as never,
            clips: [{ id: 'c', type: 'video', assetId: 'a', trackIndex: 0, startTime: 0, duration: 5, trimStart: 0, speed: 1, enabled: false }] as never });
        expect(pc[0].enabled).toBe(false);
    });
    it('the clip menu has Enable / Disable; the card button and the AD use the SAME send extras', () => {
        expect(src('vendor/ltx-editor/frontend/views/editor/ClipContextMenu.tsx')).toMatch(/label=\{contextClip\.enabled === false \? 'Enable' : 'Disable'\}/);
        expect(src('components/vpb/MuybridgeMergeNode.tsx')).toMatch(/\.\.\.\(await liveMergeSendExtras\(\)\)/);
        expect(src('lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/sendMergeResultToTimeline\(cardId, \{ \.\.\.deps, addSegmentVersion, \.\.\.\(await liveMergeSendExtras\(\)\) \}\)/);
    });
});

/* ─── 3 ─── */
const ebml = (doc: string) => new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84, ...[...doc].map((c) => c.charCodeAt(0)), 0, 0]);
const ftyp = (brand: string) => new Uint8Array([0, 0, 0, 0x14, ...[...`ftyp${brand}`].map((c) => c.charCodeAt(0)), 0, 0, 0, 0]);
const clip = (over: Partial<PackageClip> = {}): PackageClip => ({ id: 'c', type: 'video', trackIndex: 0, trackName: 'V1', startTime: 0, duration: 5, trimStart: 0, speed: 1, name: '1J', kind: 'V_CUTOUT', mediaKey: 'k', path: null, ...over });

describe('3 — the file name matches the container; the cut-out ships as ProRes 4444', () => {
    it('the container in the bytes names the extension (ffprobe-like), never the MIME label', async () => {
        expect(containerExtFromBytes(ebml('webm'))).toBe('webm');
        expect(containerExtFromBytes(ebml('matroska'))).toBe('mkv');
        expect(containerExtFromBytes(ftyp('qt  '))).toBe('mov');
        expect(containerExtFromBytes(ftyp('isom'))).toBe('mp4');
        // the Leo bug: a WebM stored as video/mp4 → .webm
        expect(await extOf(new Blob([ebml('webm') as BlobPart], { type: 'video/mp4' }), clip())).toBe('webm');
        expect(await extOf(new Blob([ftyp('qt  ') as BlobPart], { type: 'video/mp4' }), clip())).toBe('mov');
    });
    it('the switched-off cut-out layer is swapped for its ProRes 4444 master; if it can\'t be made, a plain README line', async () => {
        const readBytes = async () => new Blob([new Uint8Array(8)]);
        const ok = await applyMergeMasters([clip({ enabled: false, mediaKey: 'veed-webm' })], { readBytes, rebuild: async () => 'x', cutoutMaster: async (k) => `${k}:prores4444` });
        expect(ok.clips[0].mediaKey).toBe('veed-webm:prores4444');
        expect(ok.notes).toEqual([]);
        const bad = await applyMergeMasters([clip({ enabled: false, mediaKey: 'veed-webm' })], { readBytes, rebuild: async () => 'x', cutoutMaster: async () => { throw new Error('no alpha'); } });
        expect(bad.clips[0].mediaKey).toBe('veed-webm');
        expect(bad.notes.join(' ')).toMatch(/WebM \(VP9 with alpha\) file, not ProRes 4444/);
        expect(src('components/vpb/ltx/edit-package.ts')).toMatch(/dir\.file\('README\.txt'/);
    });
});

/* ─── 4 ─── */
function binDeps(lineage: Record<string, unknown> | undefined): SendBinResultDeps & { shots: () => ShotLike[] } {
    const shots: ShotLike[] = [{ id: 'shotA', clipId: 'c-a', versions: [] }, { id: 'shot1J', clipId: 'c-1j', versions: [] }];
    return {
        readBin: () => [{ id: 'ba-wan', mediaKey: 'ad-gen-video:p:1', label: 'Wan2.2-Animate (replace) · fal.ai — x', ...(lineage ? { lineage } : {}) }],
        shots: () => shots, clipKeyOf: () => null,
        addSegmentVersion: async (id, o) => { (shots.find((s) => s.id === id)!.versions as Array<{ mediaKey: string }>).push({ mediaKey: o.mediaKey }); return { ok: true }; },
    };
}
describe('4 — a Bin result with no recorded shot goes to the shot the director names', () => {
    it('no record + shotId → that shot, read back; no record + no shotId → plain words naming the way', async () => {
        expect(await sendBinResultToShot('ba-wan', binDeps(undefined), 'shotA')).toEqual({ ok: true, segmentId: 'shotA', mediaKey: 'ad-gen-video:p:1' });
        const none = await sendBinResultToShot('ba-wan', binDeps(undefined));
        expect(none.ok === false && none.error).toMatch(/Name the shot it belongs to \(Send to shot…\)/);
        const ghost = await sendBinResultToShot('ba-wan', binDeps(undefined), 'nope');
        expect(ghost.ok === false && ghost.error).toMatch(/no shot "nope"/);
    });
    it('a recorded shot wins; naming another one is refused, never a silent swap', async () => {
        const rec = { recipe: { params: { sourceRef: 'shot1J' } } };
        expect((await sendBinResultToShot('ba-wan', binDeps(rec))).ok).toBe(true);
        const r = await sendBinResultToShot('ba-wan', binDeps(rec), 'shotA');
        expect(r.ok === false && r.error).toMatch(/made from another shot's clip/);
    });
    it('the AD param and the Bin right-click are the SAME function', () => {
        expect(src('lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/sendBinResultToShot\(binAssetId, await liveSendBinResultDeps\(\), String\(args\.shotId/);
        expect(src('components/vpb/BinContextMenu.tsx')).toMatch(/Send to shot…[\s\S]*sendBinResultToShot\(asset\.id, await liveSendBinResultDeps\(\), shotId\)/);
    });
});

/* ─── 5 ─── */
describe('5 — tool-card prices', () => {
    it('lookUpPrice knows the tool-card jobs (never "not a kind of job I can price") and prices makeToolCard', async () => {
        const { lookUpPrice } = await import('@/lib/assistant-director/ad-price-tool');
        for (const job of ['upscale', 'matte', 'edit', 'replace']) {
            const r = await lookUpPrice.run({ job });
            expect(r.message).not.toMatch(/not a kind of job/);
            expect(r.message).toMatch(/priced on the real clip/);
        }
        expect(src('lib/assistant-director/ad-price-tool.ts')).toMatch(/'makeToolCard', \/\/ rehearsal 4/);
    });
    it('SeedVR2: a 720 Size on a 1536×672 clip → the card shows and prices the size fal really makes', () => {
        const est = falSeedvrManifest.costEstimator!({ type: 'video', capability: 'video-to-video', prompt: '', duration: 5.2,
            providerOptions: { width: 1646, height: 720, sourceWidth: 1536, sourceHeight: 672, sourceFps: 24 } } as never);
        expect(est.sizeText).toBe('1646×720');
        expect(est.min).toBe(0.25); // 1646×720×125 frames = 148 MP × $0.001 = $0.148 → the $0.25 job floor
    });
    it('a one-side Size (720p = height) is completed from the clip\'s shape — on the card and in the price', () => {
        expect(src('lib/assistant-director/ad-tool-card-picks.ts')).toMatch(/if \(kind !== 'merge'\) args = await withWholeSize\(kind, node, args, deps\)/);
        expect(src('lib/assistant-director/ad-budget.ts')).toMatch(/if \(h1 > 0\) settings\.width = even\(h1 \* sw \/ sh\)/);
    });
});

describe('6 — readToolCards lists wired inputs', () => {
    it('each input by port with its shot id or card id', () => {
        const s = src('lib/assistant-director/ad-tool-card-read.ts');
        expect(s).toMatch(/'merge-fg-in': 'foreground', 'merge-bg-in': 'background', 'merge-matte-in': 'matte'/);
        expect(s).toMatch(/Inputs: \$\{inputs\.map/);
        expect(s).toMatch(/\[shot \$\{i\.segmentId\}\]` : i\.cardId \? ` \[card \$\{i\.cardId\}\]/);
    });
});

describe('7 — a changed clip says its REAL size', () => {
    it('Kling picked 1452×632 from 1648×720 → said plainly; same size → just the size', () => {
        expect(madeSizeWords({ made: { w: 1452, h: 632 }, source: { w: 1648, h: 720 } })).toBe('made at 1452×632 — the engine picked that size, not your clip\'s 1648×720');
        expect(madeSizeWords({ made: { w: 1536, h: 672 }, source: { w: 1536, h: 672 } })).toBe('made at 1536×672');
        expect(madeSizeWords({})).toBe('its size could not be read');
        expect(src('lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/\$\{madeSizeWords\(r\)\} — say THIS size, never the source's/);
    });
});
