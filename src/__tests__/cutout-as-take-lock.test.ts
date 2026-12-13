// @vitest-environment jsdom
/**
 * cutout-as-take (owner 2026-11-27: "fix it, those are big blockers" — rehearsal 2, Leo test) — LOCKS.md row "Cut-out as take".
 *   1. (G5 — the Send-as-take was REMOVED by owner 2026-11-27, merge-over: a cut-out goes over a background through the
 *      MERGE card; Send is the layer above again, merge-over-lock.test.ts). What stays: a take that IS see-through shows
 *      the tracks below only while it is the shown take; the package ships a take's ProRes on the clip's OWN track.
 *   2. (G6) The playable WebM alpha is built from the SOURCE clip + LTX's grayscale matte (alphamerge) — never by decoding
 *      the ~50 MB ProRes in ffmpeg.wasm; no alpha out = a loud refusal.
 *   3. (G4) The AD can SEE the composite: lookAtTimelineFrame (all tracks, web-export's own drawing) + lookAtPicture opens a
 *      video key; the Matte send's own result reports the look.
 *   4. (G8) LTX Alpha Gen's price = the maker's rule = the bill ($0.60 for 5.2 s at 1536×672), per second in the list.
 *   5. (G9) An engine needing a bigger source is NOT ready for this clip (Kling O3 Edit ≥720), Upscale offered first.
 *   6. (G7) The pro file over the cloud limit is said once on the card, never a Bell.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { seeThroughFiles, ALPHAMERGE_ARGS, proFileNote, type SeeThroughDeps } from '@/components/vpb/ltx/matte-alpha';
import { clipShowsAlpha } from '@ltx-editor/views/editor/editor-selectors';
import { getCompositingStack } from '@ltx-editor/views/editor/ProgramMonitor';
import { toWebExportInput } from '@/components/vpb/ltx/web-export-input';
import { packageClipsFrom } from '@/components/vpb/ltx/edit-package';
import { MATTE_HANDLES } from '@/components/vpb/muybridge-connect';
import { MASTER_KEY } from '@/lib/ltx-gpu-tools';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { READ_ONLY } from '@/lib/assistant-director/ad-change-check';
import { alphaGenPrice } from '@/lib/studio-bridge/manifests/fal-ltx-alpha-gen';
import { cellPrice } from '@/lib/studio-bridge/cell-price';
import { gridCellByMenuId } from '@/lib/studio-bridge/grid';
import { sourceTooSmall } from '@/components/vpb/ltx/video-cell';
import { isMatteProFile } from '@/lib/media-cloud';

const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const WEBM_ALPHA = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0x53, 0xc0, 0x81, 0x01, 0, 0]);
const WEBM_OPAQUE = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0]);
/** A ~50 MB ProRes 4444 cut-out ('stsd' 'ap4h' depth 32) — the size that ran ffmpeg.wasm out of memory. */
function bigProres(): Uint8Array {
    const b = new Uint8Array(52 * 1024 * 1024);
    const put = (at: number, s: string) => [...s].forEach((ch, i) => { b[at + i] = ch.charCodeAt(0); });
    put(10, 'stsd'); put(26, 'ap4h'); b[10 + 12 + 83] = 32;
    return b;
}

describe('cutout-as-take lock', () => {
    it('1b. see-through follows the SHOWN take: the cut-out take shows V1 under it; ‹ back to the green take hides it again', () => {
        const asset = { id: 'a-green', type: 'video', path: 'cut', takes: [{ path: 'green', createdAt: 0 }, { path: 'cut', createdAt: 1, hasAlpha: true }], activeTakeIndex: 1 };
        const tracks = [{ id: 'v1' }, { id: 'v2' }] as never;
        const bedroom = { id: 'bed', assetId: 'a-bed', trackIndex: 0, startTime: 0, duration: 5, opacity: 100, asset: { type: 'video' } };
        // the clip's own asset copy is STALE (no takes) — the live asset decides
        const leo = { id: 'leo', assetId: 'a-green', trackIndex: 1, startTime: 0, duration: 5, opacity: 100, takeIndex: 1, asset: { id: 'a-green', type: 'video', path: 'green' } };
        const assets = [asset, { id: 'a-bed', type: 'video', path: 'bed' }] as never;
        expect(clipShowsAlpha(assets, leo as never)).toBe(true);
        expect(getCompositingStack([bedroom, leo] as never, tracks, leo as never, 2, assets).map((c) => c.id)).toEqual(['bed']);
        const green = { ...leo, takeIndex: 0 };
        expect(clipShowsAlpha(assets, green as never)).toBe(false);
        expect(getCompositingStack([bedroom, green] as never, tracks, green as never, 2, assets)).toEqual([]);
        // old V3 placements (whole-asset flag) keep working — no migration
        expect(clipShowsAlpha([], { id: 'x', assetId: null, takeIndex: 0, asset: { id: 'o', hasAlpha: true, takes: [{ path: 'p', createdAt: 0 }] } } as never)).toBe(true);
        // the export / frame renderer reads the LIVE asset too (its compositing = the monitor's)
        const input = toWebExportInput({ projectId: '', clips: [bedroom, leo] as never, tracks: [{ id: 'v1' }, { id: 'v2' }] as never, assets, subtitles: [], letterbox: null }, { codec: 'h264', width: 8, height: 8, fps: 24, quality: 18 });
        expect(input.clips.find((c) => c.id === 'leo')?.source?.asset).toBe(asset);
        expect(src('vendor/ltx-editor/frontend/views/editor/ProgramMonitor.tsx')).toMatch(/getCompositingStack\(cache\.mediaClips, tracks, activeClip, time, cache\.assets\)/);
        expect(src('components/vpb/ltx/web-export.ts')).toMatch(/alpha: true/); // CanvasSink keeps the cut-out's alpha
    });

    it('1c. the package ships the take\'s ProRes 4444 on the clip\'s OWN track (V2), not a new track', () => {
        const clips = [
            { id: 'bed', type: 'video', trackIndex: 0, startTime: 0, duration: 5, trimStart: 0, speed: 1, assetId: 'a-bed' },
            { id: 'leo', type: 'video', trackIndex: 1, startTime: 0, duration: 5, trimStart: 0, speed: 1, assetId: 'a-green', takeIndex: 1 },
        ];
        const assets = [
            { id: 'a-bed', type: 'video', path: 'bed' },
            { id: 'a-green', type: 'video', path: 'cut', takes: [{ path: 'green', createdAt: 0 }, { path: 'cut', createdAt: 1, hasAlpha: true, settings: { [MASTER_KEY]: 'finishing:video-matte:fal-ltx-alpha-gen:1' } }], activeTakeIndex: 1 },
        ];
        const pc = packageClipsFrom({ projectId: 'p', projectName: 'P', timelineName: 'T', tracks: [{ name: 'V1' }, { name: 'V2' }] as never, clips: clips as never, assets: assets as never });
        expect(pc.find((c) => c.id === 'leo')).toMatchObject({ mediaKey: 'finishing:video-matte:fal-ltx-alpha-gen:1', trackName: 'V2' });
        expect(pc).toHaveLength(2);
    });

    it('2. the playable copy = source clip + grayscale matte (alphamerge) — a ~50 MB ProRes never goes into ffmpeg.wasm', async () => {
        const vault: Record<string, Uint8Array> = { cut: bigProres(), 'green-leo': new Uint8Array([1, 2, 3]), 'cut:matte': new Uint8Array([4, 5]) };
        const saved: string[] = [];
        const convert = vi.fn(async () => WEBM_ALPHA);
        const deps: SeeThroughDeps = { read: async (k) => (vault[k] ? new Blob([vault[k] as BlobPart]) : null), convert, save: async (_b, k) => { saved.push(k); } };
        expect(await seeThroughFiles('cut', deps, { sourceKey: 'green-leo', matteKey: 'cut:matte' })).toEqual({ previewKey: 'cut:webm-alpha', masterKey: 'cut', masterBytes: 52 * 1024 * 1024 });
        const [inputs, args] = convert.mock.calls[0] as unknown as [Array<{ name: string; bytes: Uint8Array }>, string[]];
        expect(inputs.map((f) => f.name)).toEqual(['src.mp4', 'matte.mp4']);
        expect(Math.max(...inputs.map((f) => f.bytes.length))).toBeLessThan(1024); // never the 52 MB ProRes
        expect(args).toBe(ALPHAMERGE_ARGS);
        expect(args.join(' ')).toMatch(/alphamerge/);
        expect(args.join(' ')).toMatch(/-pix_fmt yuva420p/);
        expect(saved).toEqual(['cut:webm-alpha']);
        // no alpha out → loud, nothing saved
        const bad: SeeThroughDeps = { ...deps, convert: async () => WEBM_OPAQUE, save: vi.fn() };
        await expect(seeThroughFiles('cut', bad, { sourceKey: 'green-leo', matteKey: 'cut:matte' })).rejects.toThrow(/lost its see-through/);
        // the matte is gone → loud, never an opaque copy
        await expect(seeThroughFiles('cut', { ...deps, read: async (k) => (k === 'cut:matte' ? null : deps.read(k)) }, { sourceKey: 'green-leo', matteKey: 'cut:matte' })).rejects.toThrow(/matte is not in the media vault/);
    });

    it('3. the AD SEES the composite: lookAtTimelineFrame (paid look, reads only) + lookAtPicture opens a video key + the send looks', () => {
        const t = getADTool('lookAtTimelineFrame')!;
        expect(AD_TOOLS.at(-19)?.key).toBe('lookAtTimelineFrame'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        expect(t.reads).toBe(true);
        expect(t.paidWhen?.({})).toBe(true);
        expect(READ_ONLY.has('lookAtTimelineFrame')).toBe(true);
        expect(t.params.map((p) => p.id)).toEqual(['atSec', 'segmentId', 'question']);
        const look = src('lib/assistant-director/ad-look-tool.ts');
        expect(look).toMatch(/door\.programFrame\(t\)/);
        expect(look).toMatch(/probeMediaKey\(mediaKey, 'video'\)/); // a video MediaKey opens as a video (its frame is looked at)
        expect(src('components/vpb/ltx/media-export-door.ts')).toMatch(/renderTimelineFrame\(input, t\)/);
        expect(src('components/vpb/ltx/web-export.ts')).toMatch(/export async function renderTimelineFrame/);
        expect(src('lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/lookAtProgram\(c\.start \+ \(c\.end - c\.start\) \/ 2/);
    });

    it('4. LTX Alpha Gen: estimate = maker rule = the bill ($0.60 for 5.2 s at 1536×672), listed per second', () => {
        const req = (duration: number, w: number, h: number) => ({ capability: 'video-matte', prompt: '', duration, providerOptions: { sourceWidth: w, sourceHeight: h } }) as never;
        expect(alphaGenPrice(req(5.2, 1536, 672))).toEqual({ seconds: 6, rate: 0.10, cost: 0.6 });
        expect(alphaGenPrice(req(5.2, 2560, 1440)).cost).toBe(1.5);
        const cell = gridCellByMenuId('fal-ltx-alpha-gen|ltx-alpha-gen')!;
        expect(cellPrice(cell, 'video-matte' as never)).toMatchObject({ price: 0.1, priceUnit: 's' }); // was "$0.80 per run"
    });

    it('5. Kling O3 Edit is not offered as ready for a 1536×672 clip — it says ≥720 and offers Upscale first', () => {
        const why = sourceTooSmall('fal-kling-o3-edit', { w: 1536, h: 672 })!;
        expect(why).toMatch(/at least 720 px tall — this take is 672\. Upscale it first/);
        expect(sourceTooSmall('fal-kling-o3-edit', { w: 1920, h: 1080 })).toBeNull();
        const tools = src('lib/assistant-director/ad-muybridge-tools.ts');
        expect(tools).toMatch(/sourceTooSmall\(ranked\[i\]\.model\.manifestId, src\)/);
        expect(tools).toMatch(/ready: false, why: `\$\{why\} — addToolCard kind "upscale"/);
        expect(src('components/vpb/ltx/video-cell.ts')).toMatch(/const small = sourceRefusal\(words, door\.manifestId, ask\.source\)/); // the run says the same words
    });

    it('6. a pro file over the cloud limit: one plain line on the card, never a Bell', async () => {
        expect(await proFileNote({ masterBytes: 52 * 1024 * 1024 })).toBe('The pro file (52 MB) stays on this computer; the playable copy is backed up.');
        expect(await proFileNote({ masterBytes: 1024 })).toBeUndefined();
        expect(isMatteProFile('finishing:video-matte:fal-ltx-alpha-gen:1', 'video/quicktime')).toBe(true);
        expect(isMatteProFile('finishing:video-matte:veed:1:prores4444', '')).toBe(true);
        expect(isMatteProFile('finishing:video-matte:veed:1', 'video/webm')).toBe(false); // the playable copy is never hidden
        expect(src('lib/media-cloud.ts')).toMatch(/if \(isMatteProFile\(err\.key, type\)\) return;/);
        expect(src('components/vpb/MuybridgeMatteNode.tsx')).toMatch(/d\.proFileNote &&/);
    });
});
