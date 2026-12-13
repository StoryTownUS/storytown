/**
 * rehearsal 3 (Leo test, 2026-11-28) — LOCKS.md row "Rehearsal 3 fixes". (G1 = merge-over-stays-lock.test.ts.)
 *   G2  a Matte card with a saved paid result rebuilds ONLY its playable copy, free; no saved matte_video → plain words.
 *   #3  a Bin-only perfTransfer result goes on its SOURCE shot as a new version (addSegmentVersion), read back.
 *   G5  the Upscale engine list and the run agree: a router-only row the run refuses is never "Ready".
 *   G6  the pay card prices the engine the run WILL use — a named engine, not the card's old one.
 *   G9  SeedVR2's price = fal's rule on the REAL output size (factor mode); the Upscale card defaults to the smallest
 *       size bigger than the clip (1536×672 → 720 short side).
 */
import { describe, it, expect, vi } from 'vitest';
import { remakeMattePreview } from '@/components/vpb/ltx/matte-card-run';
import { MATTE_HANDLES } from '@/components/vpb/muybridge-connect';
import { sendBinResultToShot, shotOfSource, type SendBinResultDeps, type ShotLike } from '@/components/vpb/ltx/send-result-to-shot';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import { keyFieldSet } from '@/lib/studio-bridge/cell-truth';
import { cardCannotRun } from '@/lib/studio-bridge/finishing-tool';
import { falSeedvrManifest } from '@/lib/studio-bridge/manifests/fal-seedvr';
import { finishingSizes, UPSCALE_SHORT_EDGES, upscaleShortEdgesFor, defaultUpscaleSize, cardDefaultSize } from '@/components/vpb/finishing-cards';

const LTX = { manifestId: 'fal-ltx-alpha-gen', modelId: 'ltx-alpha-gen' };
const CUT = 'finishing:video-matte:fal-ltx-alpha-gen:1';

function matteCanvas(data: Record<string, unknown>) {
    const nodes = [{ id: 'segment-a', data: {} as Record<string, unknown> }, { id: 'matte-1', type: 'matteNode', data }];
    const edges = [{ source: 'segment-a', target: 'matte-1', targetHandle: MATTE_HANDLES.clipIn }];
    const updateCardData = (id: string, p: Record<string, unknown>) => { Object.assign(nodes.find((n) => n.id === id)!.data, p); };
    return { nodes, getNodes: () => nodes, getEdges: () => edges, updateCardData, clipKeyOfNode: (id: string) => (id === 'segment-a' ? 'shot-video:a' : undefined) };
}

describe('G2 — Make the preview again (free)', () => {
    it('rebuilds from the saved source + matte, never the maker; clears the old error', async () => {
        const c = matteCanvas({ engine: LTX, resultMediaKey: CUT, resultMatteKey: `${CUT}:matte`, error: 'Matte: RuntimeError: memory access out of bounds',
            versions: [{ id: 'v1', mediaKey: CUT, at: 1, matteKey: `${CUT}:matte` }] });
        const seeThrough = vi.fn(async () => ({ previewKey: `${CUT}:webm-alpha`, masterKey: CUT, masterBytes: 1000 }));
        const r = await remakeMattePreview('matte-1', { ...c, seeThrough });
        expect(r).toEqual({ ok: true, previewKey: `${CUT}:webm-alpha` });
        expect(seeThrough).toHaveBeenCalledWith(CUT, { sourceKey: 'shot-video:a', matteKey: `${CUT}:matte` });
        const d = c.nodes[1].data;
        expect(d.error).toBeUndefined();
        expect(d.previewMediaKey).toBe(`${CUT}:webm-alpha`);
        expect((d.versions as Array<{ previewKey?: string }>)[0].previewKey).toBe(`${CUT}:webm-alpha`);
    });
    it('no saved matte_video → says so plainly, nothing made', async () => {
        const c = matteCanvas({ engine: LTX, resultMediaKey: CUT });
        const seeThrough = vi.fn();
        const r = await remakeMattePreview('matte-1', { ...c, seeThrough });
        expect(r.ok).toBe(false);
        expect(r.ok === false && r.error).toMatch(/matte_video\) was not saved/);
        expect(seeThrough).not.toHaveBeenCalled();
    });
    it('the AD door is the SAME function and is free', async () => {
        const { readFileSync } = await import('node:fs');
        const src = readFileSync('src/lib/assistant-director/ad-muybridge-tools.ts', 'utf8');
        expect(src).toMatch(/args\.previewOnly === true\) \{[\s\S]{0,300}remakeMattePreview\(cardId, deps\)/);
        expect(src).toMatch(/kind === 'matte' && args\.previewOnly === true\) return true/);
        expect(readFileSync('src/components/vpb/MuybridgeMatteNode.tsx', 'utf8')).toMatch(/remakeMattePreview\(id, \{/);
    });
});

describe('#3 — a Bin-only perfTransfer result → new version of its source shot', () => {
    const shots: ShotLike[] = [{ id: 'a', clipId: 'clip-a', versions: [] }, { id: 'b', clipId: 'clip-b' }];
    const clipKeyOf = (id: string) => (id === 'clip-a' ? { mediaKey: 'shot-video:a' } : { mediaKey: 'shot-video:b' });
    it('finds the shot by id, clip id or the key its clip plays', () => {
        expect(shotOfSource({ sourceRef: 'a' }, shots, clipKeyOf)?.id).toBe('a');
        expect(shotOfSource({ sourceRef: 'clip-b' }, shots, clipKeyOf)?.id).toBe('b');
        expect(shotOfSource({ sourceKey: 'shot-video:a' }, shots, clipKeyOf)?.id).toBe('a');
        expect(shotOfSource({ sourceRef: 'nope' }, shots, clipKeyOf)).toBeNull();
    });
    it('lands through addSegmentVersion and reads the shot back', async () => {
        const live = shots.map((s) => ({ ...s, versions: [...(s.versions ?? [])] }));
        const addSegmentVersion = vi.fn(async (id: string, o: { mediaKey: string }) => { live.find((s) => s.id === id)!.versions.push({ mediaKey: o.mediaKey }); return { ok: true as const }; });
        const deps: SendBinResultDeps = {
            readBin: () => [{ id: 'ba-1', mediaKey: 'ad-gen-video:p:t', label: 'Wan', lineage: { recipe: { tool: 'perfTransfer', engine: 'Wan2.2-Animate (replace) · fal.ai', params: { sourceRef: 'a' } } } }],
            shots: () => live, clipKeyOf, addSegmentVersion,
        };
        expect(await sendBinResultToShot('ba-1', deps)).toEqual({ ok: true, segmentId: 'a', mediaKey: 'ad-gen-video:p:t' });
        expect(addSegmentVersion).toHaveBeenCalledWith('a', { mediaKey: 'ad-gen-video:p:t', name: 'Wan2.2-Animate (replace) · fal.ai', madeBy: 'Wan2.2-Animate (replace) · fal.ai' });
        const noSource = await sendBinResultToShot('ba-1', { ...deps, readBin: () => [{ id: 'ba-1', mediaKey: 'k' }] });
        expect(noSource.ok).toBe(false);
    });
});

describe('G5 — the Upscale list and the run agree', () => {
    it('every engine the list calls usable is one the run takes', () => {
        const rows = toolEngines('upscale-video', { keyBag: keyFieldSet(['fal', 'replicate']), gpuReachable: false, today: '2026-11-28' } as never);
        // ONE-DOOR (owner 2026-12-08): the old router-only Topaz rows are gone — no row without a Bridge manifest.
        expect(rows.some((r) => r.manifestId.startsWith('post-processing-router:'))).toBe(false);
        for (const r of rows.filter((x) => x.truth.usable)) expect(cardCannotRun('upscale-video', r.cell)).toBeNull();
    });
});

describe('G6 — the pay card prices the engine the run will use', () => {
    it('a named engine (not an id) is matched like the run matches it, never the card\'s old pick', async () => {
        vi.resetModules();
        vi.doMock('@/lib/studio-bridge/browser-truth', async () => {
            const { keyFieldSet: k } = await import('@/lib/studio-bridge/cell-truth');
            return { browserTruthContext: () => ({ keyBag: k(['fal']), gpuReachable: false, today: '2026-11-28' }) };
        });
        const { engineToRun } = await import('@/lib/assistant-director/ad-tool-card-picks');
        const node = { type: 'upscaleNode', data: { engine: { manifestId: 'fal-topaz-video-precision', modelId: 'topaz-upscale-video-precision' } } };
        expect(engineToRun(node, 'SeedVR2')).toEqual({ manifestId: 'fal-seedvr', modelId: 'seedvr2' });
        expect(engineToRun(node, undefined)).toEqual(node.data.engine);
        expect(engineToRun(node, 'no such engine')).toBeUndefined();
        vi.doUnmock('@/lib/studio-bridge/browser-truth');
    });
});

describe('G9 — SeedVR2 price on the REAL output size; the Upscale card\'s Size', () => {
    // fal: "$0.001 per megapixel of video data (width × height × frames)"; factor mode "Will multiply the dimensions".
    // 1536×672, 5.2 s at 24 fps = 125 frames. Output = the clip × (target short side ÷ 672).
    const OUT: Record<number, [number, number]> = { 720: [1646, 720], 1080: [2469, 1080], 1440: [3291, 1440], 2160: [4937, 2160] };
    const sizes = finishingSizes('16:9', upscaleShortEdgesFor(2160)); // SeedVR2's own top (UPRES LADDER: 4320 is per engine)
    it('estimate at each target = the maker formula on that output, and the send asks for exactly that', () => {
        for (const s of sizes) {
            const short = Math.min(s.w, s.h);
            const [w, h] = OUT[short];
            const req = { type: 'video', capability: 'video-to-video', prompt: '', sourceVideo: 'https://x/c.mp4',
                providerOptions: { width: s.w, height: s.h, sourceWidth: 1536, sourceHeight: 672, durationSec: 5.2, sourceFps: 24 } } as never;
            const e = falSeedvrManifest.costEstimator!(req);
            expect(e.min).toBeCloseTo(Math.max(0.25, (w * h * 125) / 1e6 * 0.001), 4);
            expect(e.unit).toContain(`${w}×${h}`);
            const sent = falSeedvrManifest.requestTransformer(req) as unknown as { body: { upscale_mode: string; upscale_factor: number } };
            expect(sent.body.upscale_mode).toBe('factor');
            expect(Math.round(1536 * sent.body.upscale_factor)).toBe(w);
            expect(Math.round(672 * sent.body.upscale_factor)).toBe(h);
        }
    });
    it('the rehearsal\'s 4368×1920 bill would now be quoted as what it is', () => {
        const usd = (4368 * 1920 * 125) / 1e6 * 0.001;
        expect(usd).toBeGreaterThan(1); // the old ~$0.16 quote was for a size that was never made
    });
    it('Upscale default = the smallest size bigger than the clip (Kling\'s ≥720 → 720), else the biggest', () => {
        expect(sizes.map((s) => s.h)).toEqual([2160, 1440, 1080, 720]);
        expect(defaultUpscaleSize(sizes, { w: 1536, h: 672 }).h).toBe(720);
        expect(defaultUpscaleSize(sizes, { w: 1920, h: 1080 }).h).toBe(1440);
        expect(defaultUpscaleSize(sizes, {}).h).toBe(2160);
        // SOURCE-SIZE TRUTH: the picked engine's smallest real output in the clip's OWN shape (1646 × 720, not 1280 × 720)
        expect(cardDefaultSize('upscale', '16:9', { w: 1536, h: 672 }, 'fal-seedvr|seedvr2')).toMatchObject({ w: 1646, h: 720 });
        expect(cardDefaultSize('upscale', '16:9', { w: 1536, h: 672 })).toBeUndefined(); // no engine → no guess
        expect(cardDefaultSize('refine', '16:9')?.h).toBe(2160); // Refine keeps its own list
    });
});
