// @vitest-environment jsdom
/**
 * LOCK (owner 2026-11-11, H-RUN-52): the Premiere / DaVinci export is a real package — real file names, real files
 * next to the editing file ("not wiggly lines"), frames at the project rate from the real media, one function for
 * every door (Export window Package, File menu, the AD's exportTimeline, the wizard's Finish step).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { buildEditPackage, checkEditPackage, packageClipsFrom, packageClipsFromFinish, MissingMediaError, type PackageClip, type PackageDeps } from '@/components/vpb/ltx/edit-package';
import { useSegmentWired } from '@/stores/segment-wired-store';
import type { Segment } from '@/lib/segments';

const vault: Record<string, Blob> = {
    'vid-key': new Blob([new Uint8Array(64)], { type: 'video/mp4' }),
};
const lengths: Record<string, number | null> = { 'vid-key': 4.21, 'blob:http://localhost:3000/pic': null, 'data:audio/wav;base64,AAAA': 3.5 };
const deps: PackageDeps = {
    readBytes: async (c) => c.mediaKey ? vault[c.mediaKey] ?? null
        : c.path?.startsWith('data:audio') ? new Blob([new Uint8Array(16)], { type: 'audio/wav' })
        : c.path?.startsWith('blob:') ? new Blob([new Uint8Array(16)], { type: 'image/png' }) : null,
    probe: async (_b, c) => ({ seconds: lengths[c.mediaKey ?? c.path ?? ''] ?? null, width: 1920, height: 1080 }),
};
const clip = (o: Partial<PackageClip> & Pick<PackageClip, 'id' | 'type'>): PackageClip => ({
    trackIndex: 0, trackName: 'V1', startTime: 0, duration: 4, trimStart: 0, speed: 1, name: o.id, kind: 'V', mediaKey: null, path: null, ...o,
});
const CLIPS: PackageClip[] = [
    clip({ id: 'c1', type: 'video', name: '1A', take: 3, mediaKey: 'vid-key', path: 'blob:http://localhost:3000/v1', duration: 4.2 }),
    clip({ id: 'c1-snd', type: 'audio', trackIndex: 2, trackName: 'A1', name: '1A', mediaKey: 'vid-key', duration: 4.2 }),
    clip({ id: 'c2', type: 'image', name: 'B', path: 'blob:http://localhost:3000/pic', startTime: 4.2, duration: 2 }),
    clip({ id: 'c3', type: 'audio', trackIndex: 3, trackName: 'A2', name: 'SA', kind: 'voice', path: 'data:audio/wav;base64,AAAA', startTime: 1, duration: 3, trimStart: 0.5 }),
];
const build = (fps = 24) => buildEditPackage({ projectName: 'Maya Test', timelineName: 'Main cut', fps, width: 1920, height: 1080, clips: CLIPS }, deps);
const parse = (xml: string) => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    expect(doc.getElementsByTagName('parsererror').length).toBe(0);
    return doc;
};

describe('export-real-files lock (H-RUN-52)', () => {
    it('no blob: / data: / idb: link anywhere in the editing files', async () => {
        const p = await build();
        for (const xml of [p.xmeml, p.fcpxml]) expect(xml).not.toMatch(/blob:|data:|idb:|indexeddb:/i);
        expect(checkEditPackage(p)).toBeNull();
    });

    it('every clip path is a ./media/… file that is really inside the zip, with real names', async () => {
        const p = await build();
        const zip = await JSZip.loadAsync(await p.zip.arrayBuffer());
        const inZip = Object.keys(zip.files).filter((k) => !zip.files[k].dir).map((k) => k.replace(/^[^/]+\//, ''));
        expect(p.zipName).toBe('Maya_Test_Main_cut.zip');
        expect(inZip.sort()).toEqual(['Main_cut.fcpxml', 'Main_cut.xml', 'media/S01_1A_V_take3.mp4', 'media/S01_B_V.png', 'media/S01_SA_voice.wav']);
        const x = parse(p.xmeml), f = parse(p.fcpxml);
        const paths = [...x.getElementsByTagName('pathurl')].map((e) => e.textContent!)
            .concat([...f.getElementsByTagName('media-rep')].map((e) => e.getAttribute('src')!));
        expect(paths.length).toBeGreaterThanOrEqual(6);
        for (const path of paths) {
            expect(path.startsWith('./media/')).toBe(true);
            expect(inZip).toContain(path.slice(2));
            expect((await zip.file(`Maya_Test_Main_cut/${path.slice(2)}`)!.async('uint8array')).length).toBeGreaterThan(0);
        }
    });

    it('frame counts come from the real media at the project rate (not the cut\'s seconds)', async () => {
        for (const fps of [24, 25]) {
            const p = await build(fps);
            const x = parse(p.xmeml), f = parse(p.fcpxml);
            const mediaFrames = Math.round(4.21 * fps); // the real file is 4.21 s; the cut uses 4.2 s of it
            const vidFile = [...x.getElementsByTagName('file')].find((e) => e.getElementsByTagName('name')[0]?.textContent === 'S01_1A_V_take3.mp4')!;
            expect(vidFile.getElementsByTagName('duration')[0].textContent).toBe(String(mediaFrames));
            expect(x.getElementsByTagName('timebase')[0].textContent).toBe(String(fps));
            expect(f.getElementsByTagName('format')[0].getAttribute('frameDuration')).toBe(`100/${fps * 100}s`);
            const asset = [...f.getElementsByTagName('asset')].find((e) => e.getAttribute('name') === 'S01_1A_V_take3.mp4')!;
            expect(asset.getAttribute('duration')).toBe(`${mediaFrames * 100}/${fps * 100}s`);
            // The sound clip trimmed 0.5 s in starts at its frame in the source and sits at 1 s on the timeline.
            const snd = [...x.getElementsByTagName('clipitem')].find((e) => e.getAttribute('id') === 'c3')!;
            expect(snd.getElementsByTagName('in')[0].textContent).toBe(String(Math.round(0.5 * fps)));
            expect(snd.getElementsByTagName('start')[0].textContent).toBe(String(fps));
            const ac = [...f.getElementsByTagName('asset-clip')].find((e) => e.getAttribute('name') === 'S01_SA_voice')!;
            expect(ac.getAttribute('offset')).toBe(`${fps * 100}/${fps * 100}s`);
            expect(Number(ac.getAttribute('lane'))).toBeLessThan(0);
            // The video's own sound is on A1, so its picture clip plays picture only (no doubled sound).
            expect([...f.getElementsByTagName('asset-clip')].find((e) => e.getAttribute('name') === 'S01_1A_V_take3' && Number(e.getAttribute('lane')) > 0)!.getAttribute('srcEnable')).toBe('video');
        }
    });

    it('Premiere XML and FCPXML both parse with the right roots', async () => {
        const p = await build();
        expect(parse(p.xmeml).documentElement.nodeName).toBe('xmeml');
        expect(parse(p.fcpxml).documentElement.nodeName).toBe('fcpxml');
    });

    it('a clip whose media can\'t be read stops the export loudly (never half a package)', async () => {
        const bad = [...CLIPS, clip({ id: 'gone', type: 'video', mediaKey: 'missing-key', name: 'Gone' })];
        await expect(buildEditPackage({ projectName: 'P', timelineName: 'T', fps: 24, width: 1920, height: 1080, clips: bad }, deps))
            .rejects.toThrow(/"Gone" \(picture\) on V1/);
        await expect(buildEditPackage({ projectName: 'P', timelineName: 'T', fps: 23.976, width: 1920, height: 1080, clips: CLIPS }, deps))
            .rejects.toThrow(/whole frame rate/);
    });

    it('H-RUN-111: file + clip names are scene + shot + kind + take, by the shot\'s id — never prompt words, never list position', async () => {
        const seg = (id: string, clipId: string, job: Segment['job'], start: number) => ({ id, clipId, job, start, duration: 4, timelineId: 'tl', createdAt: 0 }) as unknown as Segment;
        // The store lists shots in a different order than the timeline: names come by id.
        const segments = [seg('seg-voice', 'cv', 'text-to-speech', 4), seg('seg-pic', 'cp', 'image-to-video', 0), seg('seg-fx', 'cx', 'text-to-sfx', 4), seg('seg-mus', 'cm', 'text-to-music', 0)];
        useSegmentWired.getState().set('seg-pic', { label: '1A' });
        useSegmentWired.getState().set('seg-voice', { label: 'SB' });
        useSegmentWired.getState().set('seg-fx', { label: 'SC' });
        useSegmentWired.getState().set('seg-mus', { label: 'SD' });
        const tc = (id: string, type: string, trackIndex: number, assetId: string, startTime: number, extra = {}) =>
            ({ id, type, trackIndex, assetId, startTime, duration: 4, trimStart: 0, speed: 1, asset: null, ...extra }) as never;
        const asset = (id: string, path: string, takes: number) => ({ id, type: 'video', path, prompt: 'Use Shot 1A\'s picture exactly as the opening', takes: Array.from({ length: takes }, () => ({ path })), activeTakeIndex: takes - 1 }) as never;
        const pc = packageClipsFrom({
            projectId: 'p', projectName: 'P', timelineName: 'T',
            tracks: [{ name: 'V1' }, { name: 'A1' }, { name: 'A2' }, { name: 'A3' }] as never,
            assets: [asset('av', 'https://x/v.mp4', 4), asset('as', 'https://x/s.mp3', 2), asset('af', 'https://x/f.mp3', 2), asset('am', 'https://x/m.wav', 2), asset('ai', 'https://x/i.mp4', 1)],
            clips: [tc('cv', 'audio', 1, 'as', 4), tc('cp', 'video', 0, 'av', 0), tc('cx', 'audio', 2, 'af', 4), tc('cm', 'audio', 3, 'am', 0), tc('ci', 'video', 0, 'ai', 8, { importedName: 'My clip.mov' })],
        }, segments);
        const by = Object.fromEntries(pc.map((c) => [c.id, c]));
        expect([by.cp, by.cv, by.cx, by.cm].map((c) => [c.name, c.kind, c.scene, c.take])).toEqual([['1A', 'V', 1, 4], ['SB', 'voice', 1, 2], ['SC', 'sfx', 1, 2], ['SD', 'music', 1, 2]]);
        expect([by.ci.name, by.ci.kind]).toEqual(['My clip', 'V']);

        // Same shot + take twice (two different files) → _2; odd characters → safe ones; no prompt words anywhere.
        const two = [
            clip({ id: 'a', type: 'video', name: '2C-2', scene: 2, take: 4, mediaKey: 'vid-key' }),
            clip({ id: 'b', type: 'video', name: '2C-2', scene: 2, take: 4, path: 'blob:http://localhost:3000/pic', startTime: 4 }),
            clip({ id: 'c', type: 'audio', trackIndex: 1, name: 'SB', kind: 'voice', take: 2, path: 'data:audio/wav;base64,AAAA' }),
        ];
        const p = await buildEditPackage({ projectName: 'P', timelineName: 'T', fps: 24, width: 1920, height: 1080, clips: two }, deps);
        expect(p.files.filter((f) => f.startsWith('media/')).sort()).toEqual(['media/S02_2C-2_V_take4.mp4', 'media/S02_2C-2_V_take4_2.png', 'media/S01_SB_voice_take2.wav'].sort());
        for (const f of p.files) expect(f).toMatch(/^[\w./-]+$/);
        // The clip's NAME in both editing files = the same readable name as its file.
        const x = parse(p.xmeml), fx = parse(p.fcpxml);
        expect([...x.getElementsByTagName('clipitem')].map((e) => e.getElementsByTagName('name')[0].textContent).sort()).toEqual(['S01_SB_voice_take2', 'S02_2C-2_V_take4', 'S02_2C-2_V_take4_2']);
        expect([...fx.getElementsByTagName('asset-clip')].map((e) => e.getAttribute('name')).sort()).toEqual(['S01_SB_voice_take2', 'S02_2C-2_V_take4', 'S02_2C-2_V_take4_2']);
    });

    it('H-RUN-111: every clip with missing media is listed at once (shot, track, time, kind) — nothing exported', async () => {
        const bad = [...CLIPS,
            clip({ id: 'gone1', type: 'video', mediaKey: 'missing-1', name: '2A', startTime: 6 }),
            clip({ id: 'gone2', type: 'audio', trackIndex: 1, trackName: 'A1', mediaKey: 'missing-2', name: 'SB', kind: 'voice', startTime: 8, duration: 2 }),
            clip({ id: 'gone3', type: 'video', name: 'C', startTime: 10 }),
        ];
        let err: unknown;
        try { await buildEditPackage({ projectName: 'P', timelineName: 'T', fps: 24, width: 1920, height: 1080, clips: bad }, deps); } catch (e) { err = e; }
        expect(err).toBeInstanceOf(MissingMediaError);
        const m = (err as MissingMediaError).missing;
        expect(m.map((x) => [x.clipId, x.shot, x.track, x.start, x.end, x.kind])).toEqual([
            ['gone1', '2A', 'V1', 6, 10, 'V'], ['gone2', 'SB', 'A1', 8, 10, 'voice'], ['gone3', 'C', 'V1', 10, 14, 'V'],
        ]);
        expect((err as Error).message).toMatch(/3 clips.*"2A" \(picture\) on V1 at 6\.00–10\.00 s.*"SB" \(voice\) on A1.*"C" \(picture\)/);
    });

    it('the AD\'s exportTimeline result carries the full missing list', () => {
        const src = readFileSync('src/lib/assistant-director/ad-media-export-tools.ts', 'utf8');
        expect(src).toMatch(/data: \{ missing \}/);
        expect(readFileSync('src/components/vpb/ltx/edit-package.ts', 'utf8')).toMatch(/throw e instanceof Error \? e/);
    });

    it('the read-back catches a link to a file that is not in the zip', () => {
        expect(checkEditPackage({ files: ['a.xml'], xmeml: '<pathurl>./media/x.mp4</pathurl>', fcpxml: '<media-rep src="./media/x.mp4"/>' })).toMatch(/not in the zip/);
        expect(checkEditPackage({ files: ['media/x.mp4'], xmeml: '<pathurl>blob:http://a/b</pathurl>', fcpxml: '' })).toMatch(/page-only link/);
    });

    it('the Finish step\'s sequence becomes package clips named by shot label', () => {
        const pc = packageClipsFromFinish({
            fps: 30, totalDurationSec: 3, sceneBreaks: [], sceneAudio: [],
            clips: [{ shotId: 's1', label: '1A', videoSrc: 'blob:x', dialogueSrc: 'blob:d', trimIn: 0.5, effectiveDuration: 3, globalStart: 0, isStill: false } as never],
        });
        expect(pc.map((c) => [c.name, c.kind, c.scene, c.type, c.trackIndex])).toEqual([['1A', 'V', 1, 'video', 0], ['1A', 'voice', 1, 'audio', 1]]);
    });

    it('every export door calls the ONE package function', () => {
        const src = (p: string) => readFileSync(p, 'utf8');
        const modal = src('src/vendor/ltx-editor/frontend/components/ExportModal.tsx');
        expect(modal).toMatch(/useTimelineXmlExport\(\)/);
        expect(modal).not.toMatch(/generateFCPXML|<fcpxml/);
        expect(src('src/vendor/ltx-editor/frontend/views/editor/useTimelineXmlExport.ts')).toMatch(/exportEditPackage\(/);
        expect(src('src/vendor/ltx-editor/frontend/views/VideoEditor.tsx')).toMatch(/exportEditPackage: handleExportTimelineXml/);
        expect(src('src/lib/assistant-director/ad-media-export-tools.ts')).toMatch(/door\.exportEditPackage\(/);
        const finish = src('src/components/finish/FinishHeader.tsx');
        expect(finish).toMatch(/savePackage\(/);
        expect(finish).not.toMatch(/downloadFcpxml/);
    });
});

// SDR to HDR (2026-11-12): a take's 16-bit EXR zip (EXR_KEY) is unzipped into media/<clip>_EXR/ next to the clip; the cut
// plays the HLG preview. A missing EXR zip stops the export like any missing media (one list, nothing half-exported).
describe('SDR to HDR: the EXR frames ship in media/<clip>_EXR/', () => {
    it('unzips the take\'s EXR frames beside the clip; a missing zip = MissingMediaError', async () => {
        const half = new Uint8Array(readFileSync('src/__tests__/fixtures/ltx-readback/half.exr'));
        const z = new JSZip(); z.file('frame_00000.exr', half); z.file('frame_00001.exr', half);
        const zip = await z.generateAsync({ type: 'uint8array' });
        const clip: PackageClip = { id: 'c1', type: 'video', trackIndex: 0, trackName: 'V1', startTime: 0, duration: 2, trimStart: 0, speed: 1, name: '1A', kind: 'V', mediaKey: 'prev', path: null, exrKey: 'z1' };
        const deps = (has: boolean): PackageDeps => ({
            readBytes: async (c) => c.mediaKey === 'prev' ? new Blob([new Uint8Array(100)], { type: 'video/mp4' }) : c.mediaKey === 'z1' && has ? new Blob([zip as BlobPart], { type: 'application/zip' }) : null,
            probe: async () => ({ seconds: 2, width: 8, height: 8 }),
        });
        const input = { projectName: 'P', timelineName: 'T', fps: 24, width: 8, height: 8, clips: [clip] };
        const pkg = await buildEditPackage(input, deps(true));
        expect(pkg.files).toEqual(expect.arrayContaining(['media/S01_1A_V.mp4', 'media/S01_1A_V_EXR/frame_00000.exr', 'media/S01_1A_V_EXR/frame_00001.exr']));
        const out = await JSZip.loadAsync(await pkg.zip.arrayBuffer());
        expect((await out.file('P_T/media/S01_1A_V_EXR/frame_00000.exr')!.async('uint8array')).length).toBe(half.length);
        await expect(buildEditPackage(input, deps(false))).rejects.toBeInstanceOf(MissingMediaError);
        // packageClipsFrom reads the take's EXR_KEY
        const pc = packageClipsFrom({ projectId: 'p', projectName: 'P', timelineName: 'T', tracks: [{ name: 'V1' }] as never,
            clips: [{ id: 'c1', type: 'video', trackIndex: 0, startTime: 0, duration: 2, trimStart: 0, speed: 1, assetId: 'a1' }] as never,
            assets: [{ id: 'a1', type: 'video', path: 'x', takes: [{ path: 'x', createdAt: 0, settings: { 'EXR frames key': 'z1' } }], activeTakeIndex: 0 }] as never });
        expect(pc[0].exrKey).toBe('z1');
    });
});
