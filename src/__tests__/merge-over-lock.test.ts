// @vitest-environment jsdom
/**
 * merge-over (owner 2026-11-27: "the way to put a cut-out over a background is the existing MERGE card" + "both") —
 * LOCKS.md row "Merge over".
 *   1. The Matte card's "Merge over…" and the AD's addToolCard({kind:'merge', matteCardId, background}) = ONE function
 *      (`mergeOverFromMatte`): a Merge card wired Foreground = the ORIGINAL clip, Matte = the Matte card, Background = the
 *      named shot. LTX keeps its own grayscale matte; VEED / Bria get one derived ONCE from the alpha.
 *   2. The Merge card's Matte port reads a Matte card's GRAYSCALE matte (never the ProRes cut-out); its Send lands on the
 *      BACKGROUND shot as a new version carrying the recipe of masters.
 *   3. ffmpeg.wasm never decodes a ProRes 4444 — a plain refusal, before ffmpeg runs.
 *   4. Size: a 1536×672 matte + fg over a 1568×672 background is fine (output = the background's size); a matte of
 *      another size than the foreground is a plain error.
 *   5. Export uses MASTER keys, never preview keys; a merged shot is REBUILT from its masters (ProRes 422 HQ); masters
 *      missing → the preview ships with a "preview quality" line.
 *   6. Package = V1 merged + DISABLED V2 background + V3 cut-out (Timeline.xml enabled FALSE, .fcpxml enabled="0"), same
 *      start/length, the matte in media/.
 *   7. A clip that plays a preview shows a small "Preview" tag.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { mergeOverFromMatte, sendMatteCardToTimeline, type MergeOverDeps } from '@/components/vpb/ltx/matte-card-run';
import { runMergeCard, sendMergeResultToTimeline, type MergeRecipe } from '@/components/vpb/ltx/merge-card-run';
import { planMergeOver } from '@/components/vpb/ltx/tool-card-door';
import { MATTE_HANDLES, MERGE_HANDLES } from '@/components/vpb/muybridge-connect';
import { mergeClips, type MergeDeps } from '@/lib/compose-merge/merge-clips';
import { buildMergeArgs, mergeOutputSize, assertMatteMatches, DEFAULT_MERGE_SETTINGS } from '@/lib/compose-merge/merge-graph';
import { buildEditPackage, packageClipsFrom, withMergeLayers, applyMergeMasters, type PackageClip, type PackageDeps } from '@/components/vpb/ltx/edit-package';
import { MASTER_KEY, MERGE_RECIPE_KEY, isPreviewTake, isProRes4444 } from '@/lib/ltx-gpu-tools';
import { matteFromAlpha, ALPHAEXTRACT_ARGS, type SeeThroughDeps } from '@/components/vpb/ltx/matte-alpha';

vi.mock('@/lib/compose-merge/merge-clips', async (orig) => {
    const real = await orig<typeof import('@/lib/compose-merge/merge-clips')>();
    return { ...real, mergeClips: vi.fn(real.mergeClips) };
});

const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const LTX_CUT = 'finishing:video-matte:fal-ltx-alpha-gen:1';
const PRORES = (() => { const b = new Uint8Array(200); [...'stsd'].forEach((c, i) => { b[10 + i] = c.charCodeAt(0); }); [...'ap4h'].forEach((c, i) => { b[26 + i] = c.charCodeAt(0); }); b[10 + 12 + 83] = 32; return b; })();
const WEBM_ALPHA = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0x53, 0xc0, 0x81, 0x01, 0, 0]);

/** Canvas: green Leo shot → Matte card; the bedroom shot 1J. */
function canvas(matteData: Record<string, unknown>) {
    const nodes = [
        { id: 'segment-leo', type: 'segmentNode', position: { x: 0, y: 0 }, data: {} },
        { id: 'segment-1j', type: 'segmentNode', position: { x: 0, y: 400 }, data: {} },
        { id: 'matte-1', type: 'matteNode', position: { x: 600, y: 0 }, data: matteData },
    ];
    const edges = [{ source: 'segment-leo', target: 'matte-1', targetHandle: MATTE_HANDLES.clipIn }];
    return { nodes, edges };
}
function overDeps(matteData: Record<string, unknown>, over: Partial<MergeOverDeps> = {}) {
    const { nodes, edges } = canvas(matteData);
    const patches: Array<Record<string, unknown>> = [];
    const d: MergeOverDeps = {
        getNodes: () => nodes, getEdges: () => edges,
        updateCardData: (_id, p) => { patches.push(p); Object.assign(nodes[2].data, p); },
        findShot: (w) => /1j/i.test(w) ? { ok: true, segmentId: '1j', name: 'Shot 1J' } : { ok: false, error: `there is no shot "${w}"` },
        addMergeOver: vi.fn(() => ({ ok: true as const, cardId: 'merge-9' })),
        seeThrough: vi.fn(async (k: string) => ({ previewKey: k, masterKey: `${k}:prores4444` })),
        matteFromAlpha: vi.fn(async (k: string) => `${k}:alpha-matte`),
        ...over,
    };
    return { d, patches, nodes, edges };
}

describe('merge-over lock', () => {
    it('1. Merge over… = ONE function for the card and the AD; LTX keeps its matte, VEED derives one once', async () => {
        const ltx = overDeps({ resultMediaKey: LTX_CUT, resultMatteKey: `${LTX_CUT}:matte` });
        const r = await mergeOverFromMatte('matte-1', 'Shot 1J', ltx.d);
        expect(r).toMatchObject({ ok: true, cardId: 'merge-9', backgroundSegmentId: '1j', matteKey: `${LTX_CUT}:matte`, masterKey: LTX_CUT });
        expect(ltx.d.addMergeOver).toHaveBeenCalledWith('matte-1', '1j');
        expect(ltx.d.seeThrough).not.toHaveBeenCalled(); // the 52 MB ProRes is not touched
        const veed = overDeps({ resultMediaKey: 'finishing:video-matte:veed:1' });
        const v = await mergeOverFromMatte('matte-1', '1J', veed.d);
        expect(v).toMatchObject({ ok: true, matteKey: 'finishing:video-matte:veed:1:alpha-matte', masterKey: 'finishing:video-matte:veed:1:prores4444' });
        expect(veed.nodes[2].data).toMatchObject({ resultMatteKey: 'finishing:video-matte:veed:1:alpha-matte', resultMasterKey: 'finishing:video-matte:veed:1:prores4444' });
        // a background that isn't there → plain refusal, nothing added
        const bad = overDeps({ resultMediaKey: LTX_CUT, resultMatteKey: 'm' });
        expect((await mergeOverFromMatte('matte-1', 'Shot 9Z', bad.d)).ok).toBe(false);
        expect(bad.d.addMergeOver).not.toHaveBeenCalled();
        // the two doors
        expect(src('components/vpb/MuybridgeMatteNode.tsx')).toMatch(/mergeOverFromMatte\(id, segmentId, await liveMergeOverDeps\(/);
        expect(src('lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/mergeOverFromMatte\(matteCardId, String\(args\.background \?\? ''\), await liveMergeOverDeps\(deps\)\)/);
        // the VEED / Bria matte = FFmpeg alphaextract of the WebM alpha (VP9 alpha decoded with libvpx-vp9 BEFORE -i)
        const saved: string[] = [];
        const sd: SeeThroughDeps = { read: async (k) => (k === 'p' ? new Blob([WEBM_ALPHA as BlobPart]) : null), convert: async () => new Uint8Array([1, 2]), save: async (_b, k) => { saved.push(k); } };
        expect(await matteFromAlpha('p', sd)).toBe('p:alpha-matte');
        expect(saved).toEqual(['p:alpha-matte']);
        expect(ALPHAEXTRACT_ARGS.slice(0, 3)).toEqual(['-c:v', 'libvpx-vp9', '-i']);
        expect(ALPHAEXTRACT_ARGS.join(' ')).toMatch(/alphaextract/);
    });

    it('1b. the plan wires Foreground = the ORIGINAL clip, Matte = the Matte card, Background = the named shot', () => {
        const { nodes, edges } = canvas({});
        const p = planMergeOver('matte-1', '1j', nodes, edges);
        if (!p.ok) throw new Error(p.error);
        expect(p.node.type).toBe('mergeNode');
        expect(p.node.data).toMatchObject({ landOnSegmentId: '1j', mergeOverMatteId: 'matte-1' });
        const by = Object.fromEntries(p.edges.map((e) => [e.targetHandle, e]));
        expect(by[MERGE_HANDLES.fgIn].source).toBe('segment-leo');
        expect(by[MERGE_HANDLES.matteIn]).toMatchObject({ source: 'matte-1', sourceHandle: MATTE_HANDLES.matteOut });
        expect(by[MERGE_HANDLES.bgIn].source).toBe('segment-1j');
        expect(planMergeOver('matte-1', 'leo', nodes, edges).ok).toBe(false); // the green shot is not its own background
    });

    it('2. the Matte port reads the GRAYSCALE matte; Send lands on the BACKGROUND shot with the recipe of masters', async () => {
        const nodes = [
            { id: 'segment-leo', data: {} }, { id: 'segment-1j', data: {} },
            { id: 'matte-1', data: { resultMediaKey: LTX_CUT, resultMatteKey: `${LTX_CUT}:matte`, resultMasterKey: LTX_CUT } },
            { id: 'merge-9', data: { landOnSegmentId: '1j', mergeOverMatteId: 'matte-1' } as Record<string, unknown> },
        ];
        const edges = [
            { source: 'segment-leo', target: 'merge-9', targetHandle: MERGE_HANDLES.fgIn },
            { source: 'matte-1', target: 'merge-9', targetHandle: MERGE_HANDLES.matteIn },
            { source: 'segment-1j', target: 'merge-9', targetHandle: MERGE_HANDLES.bgIn },
        ];
        const keys: Record<string, string> = { 'segment-leo': 'shot-video:green-leo', 'segment-1j': 'shot-video:bedroom' };
        const mc = mergeClips as unknown as ReturnType<typeof vi.fn>;
        mc.mockResolvedValueOnce({ mediaKey: 'merge-video:x', binAssetId: 'b', kind: 'video', size: { width: 1568, height: 672 } });
        const updateCardData = (id: string, p: Record<string, unknown>) => { Object.assign(nodes.find((n) => n.id === id)!.data, p); };
        const run = await runMergeCard('merge-9', { getNodes: () => nodes, getEdges: () => edges, updateCardData, clipKeyOfNode: (id) => keys[id] });
        expect(run.ok).toBe(true);
        expect(mc).toHaveBeenLastCalledWith(expect.objectContaining({ foreground: 'shot-video:green-leo', background: 'shot-video:bedroom', matte: `${LTX_CUT}:matte` }));
        expect((nodes[3].data.resultRecipe as MergeRecipe)).toMatchObject({ foreground: 'shot-video:green-leo', background: 'shot-video:bedroom', matte: `${LTX_CUT}:matte`, cutout: LTX_CUT });
        const addSegmentVersion = vi.fn(async () => ({ ok: true as const }));
        const sent = await sendMergeResultToTimeline('merge-9', { getNodes: () => nodes, getEdges: () => edges, updateCardData, addSegmentVersion });
        expect(sent).toEqual({ ok: true, segmentId: '1j' });
        const opts = (addSegmentVersion.mock.calls[0] as unknown as [string, { settings: Record<string, string> }])[1];
        expect(JSON.parse(opts.settings[MERGE_RECIPE_KEY])).toMatchObject({ cutout: LTX_CUT, matte: `${LTX_CUT}:matte` });
        // a Matte card with no grayscale matte yet → a plain error, never the cut-out as a matte
        nodes[2].data = { resultMediaKey: 'finishing:video-matte:veed:1' };
        const no = await runMergeCard('merge-9', { getNodes: () => nodes, getEdges: () => edges, updateCardData, clipKeyOfNode: (id) => keys[id] });
        expect(no).toMatchObject({ ok: false, error: expect.stringMatching(/Merge over…/) });
    });

    it('3. ffmpeg.wasm never decodes a ProRes 4444 — Merge refuses before ffmpeg; a pure ProRes cut-out has no playable path', async () => {
        expect(isProRes4444(PRORES)).toBe(true);
        expect(isProRes4444(new Uint8Array(200))).toBe(false);
        const loadFFmpeg = vi.fn();
        const d: MergeDeps = {
            getMedia: async (k) => new Blob([(k === 'cut' ? PRORES : new Uint8Array(50)) as BlobPart], { type: 'video/mp4' }),
            putMediaToBin: vi.fn(), probe: async () => ({ kind: 'video', width: 8, height: 8 }), loadFFmpeg, newId: () => 'i',
        };
        const real = await vi.importActual<typeof import('@/lib/compose-merge/merge-clips')>('@/lib/compose-merge/merge-clips');
        await expect(real.mergeClips({ foreground: 'cut', background: 'bg' }, d)).rejects.toThrow(/ProRes 4444 pro file .* never decodes it/);
        expect(loadFFmpeg).not.toHaveBeenCalled();
        expect(src('components/vpb/ltx/matte-alpha.ts')).not.toMatch(/'-i', 'in\.mov'/);
    });

    it('4. size: 1536×672 fg + matte over a 1568×672 background = background size; a mismatched matte = plain error', () => {
        expect(() => assertMatteMatches({ width: 1536, height: 672 }, { width: 1536, height: 672 })).not.toThrow();
        expect(mergeOutputSize({ width: 1568, height: 672 }, undefined, true)).toEqual({ width: 1568, height: 672 });
        expect(() => assertMatteMatches({ width: 1536, height: 672 }, { width: 1568, height: 672 })).toThrow(/Merge/);
    });

    it('5. export uses MASTER keys; a merged shot is rebuilt from its masters (ProRes 422 HQ), else "preview quality"', async () => {
        const args = buildMergeArgs({ settings: DEFAULT_MERGE_SETTINGS, hasMatte: true, background: { width: 1568, height: 672 }, video: true, fgStill: false, matteStill: false, fgExt: 'mp4', bgExt: 'mp4', matteExt: 'mp4', outName: 'merge_out.mov', master: true }).join(' ');
        expect(args).toMatch(/-c:v prores_ks -profile:v 3 -pix_fmt yuv422p10le/);
        const recipe: MergeRecipe = { foreground: 'green', background: 'bed', matte: 'matte', cutout: LTX_CUT, settings: DEFAULT_MERGE_SETTINGS };
        const model = {
            projectId: 'p', projectName: 'Leo', timelineName: 'Main',
            tracks: [{ id: 'v1', name: 'V1' }, { id: 'v2', name: 'V2' }] as never,
            assets: [
                { id: 'a-bed', type: 'video', path: 'blob:x/merged', activeTakeIndex: 1, takes: [{ path: 'blob:x/bed', createdAt: 0 }, { path: 'blob:x/merged', createdAt: 1, settings: { [MERGE_RECIPE_KEY]: JSON.stringify(recipe) } }] },
                { id: 'a-cut', type: 'video', path: 'blob:x/webm', activeTakeIndex: 0, takes: [{ path: 'blob:x/webm', createdAt: 0, settings: { [MASTER_KEY]: `${LTX_CUT}` } }] },
            ] as never,
            clips: [
                { id: 'c-1j', type: 'video', assetId: 'a-bed', trackIndex: 0, startTime: 2, duration: 5, trimStart: 0.5, speed: 1, takeIndex: 1 },
                { id: 'c-cut', type: 'video', assetId: 'a-cut', trackIndex: 1, startTime: 0, duration: 2, trimStart: 0, speed: 1 },
            ] as never,
        };
        const pc = packageClipsFrom(model);
        expect(pc.find((c) => c.id === 'c-cut')).toMatchObject({ mediaKey: LTX_CUT, path: null }); // the master, never the WebM preview
        const merged = pc.find((c) => c.id === 'c-1j')!;
        expect(merged.merge).toEqual(recipe);
        const has = new Set(['green', 'bed', 'matte', LTX_CUT, 'merge-master:1']);
        const readBytes = async (c: PackageClip) => (c.mediaKey && has.has(c.mediaKey) ? new Blob([new Uint8Array(8)]) : null);
        const ok = await applyMergeMasters(pc, { readBytes, rebuild: async (r) => { expect(r).toEqual(recipe); return 'merge-master:1'; } });
        expect(ok.notes).toEqual([]);
        expect(ok.clips.find((c) => c.id === 'c-1j')?.mediaKey).toBe('merge-master:1');
        const bad = await applyMergeMasters(pc, { readBytes, rebuild: async () => { throw new Error('the foreground is not in this project\'s media'); } });
        expect(bad.clips.find((c) => c.id === 'c-1j')?.mediaKey).not.toBe('merge-master:1');
        expect(bad.notes.join(' ')).toMatch(/at preview quality/);
        // the pro file not on this computer → that layer is left out, said in one line (never a silent half package)
        const noPro = await applyMergeMasters(pc, { readBytes: async (c) => (c.mediaKey === LTX_CUT ? null : readBytes(c)), rebuild: async () => 'merge-master:1' });
        expect(noPro.clips.some((c) => c.kind === 'V_CUTOUT')).toBe(false);
        expect(noPro.notes.join(' ')).toMatch(/cut-out pro file layer is not on this computer/);
        expect(src('components/vpb/ltx/edit-package.ts')).toMatch(/await applyMergeMasters\(packageClipsFrom\(m, useSegments\.getState\(\)\.segments\)/);
    });

    it('6. the package: V1 merged plays; V2 background + V3 cut-out are there but OFF, same start/length; matte in media/', async () => {
        const recipe: MergeRecipe = { foreground: 'green', background: 'bed', matte: 'matte', cutout: LTX_CUT, settings: DEFAULT_MERGE_SETTINGS };
        const base: PackageClip = { id: 'c-1j', type: 'video', trackIndex: 0, trackName: 'V1', startTime: 2, duration: 5, trimStart: 0.5, speed: 1, name: '1J', kind: 'V', mediaKey: 'merge-master:1', path: null, merge: recipe };
        const clips = withMergeLayers([base]);
        expect(clips.map((c) => [c.kind, c.mediaKey, c.enabled, c.startTime, c.duration, c.trimStart])).toEqual([
            ['V', 'merge-master:1', undefined, 2, 5, 0.5], ['V_BG', 'bed', false, 2, 5, 0.5], ['V_CUTOUT', LTX_CUT, false, 2, 5, 0.5]]);
        const types: Record<string, string> = { 'merge-master:1': 'video/quicktime', bed: 'video/mp4', [LTX_CUT]: 'video/quicktime', matte: 'video/mp4' };
        const deps: PackageDeps = { readBytes: async (c) => (c.mediaKey && types[c.mediaKey] ? new Blob([new Uint8Array(8)], { type: types[c.mediaKey] }) : null), probe: async () => ({ seconds: 6, width: 1568, height: 672 }) };
        const pkg = await buildEditPackage({ projectName: 'Leo', timelineName: 'Main', fps: 24, width: 1568, height: 672, clips }, deps);
        expect(pkg.files.sort()).toEqual(['Main.fcpxml', 'Main.xml', 'media/S01_1J_V.mov', 'media/S01_1J_V_BG.mp4', 'media/S01_1J_V_CUTOUT.mov', 'media/S01_1J_V_MATTE.mp4']);
        const tracks = pkg.xmeml.split('<track>').slice(1);
        expect(tracks).toHaveLength(3);
        expect(tracks[0]).toMatch(/S01_1J_V<\/name><enabled>TRUE/);
        expect(tracks[1]).toMatch(/S01_1J_V_BG<\/name><enabled>FALSE/);
        expect(tracks[2]).toMatch(/S01_1J_V_CUTOUT<\/name><enabled>FALSE/);
        expect(pkg.fcpxml.match(/ enabled="0"/g)).toHaveLength(2);
        expect(pkg.fcpxml).toMatch(/lane="3" name="S01_1J_V_CUTOUT"[^>]* enabled="0"/);
        const zip = await JSZip.loadAsync(await pkg.zip.arrayBuffer());
        expect(Object.keys(zip.files).some((k) => k.endsWith('media/S01_1J_V_MATTE.mp4'))).toBe(true);
    });

    it('7. a clip playing a preview shows "Preview"; the cut-out Send stays the layer above (the second way)', () => {
        expect(isPreviewTake({ [MASTER_KEY]: 'k' })).toBe(true);
        expect(isPreviewTake({ [MERGE_RECIPE_KEY]: '{}' })).toBe(true);
        expect(isPreviewTake({})).toBe(false);
        expect(src('vendor/ltx-editor/frontend/views/editor/VideoEditorTimelineEditingPanel.tsx')).toMatch(/isPreviewTake\(take\?\.settings\)[\s\S]{0,120}data-preview-tag/);
        expect(typeof sendMatteCardToTimeline).toBe('function');
        expect(src('components/vpb/ltx/matte-card-run.ts')).toMatch(/getVersionTrackAboveCopier/);
        expect(src('components/vpb/ltx/matte-card-run.ts')).not.toMatch(/addSegmentVersion\(segmentId, \{\s*mediaKey: files\.previewKey/);
    });
});
