/* @vitest-environment jsdom */
/* TOOLS-C3 review fix (2026-11-07) — the Grade card's AI engines must actually run.
   `runFinishingTool({job:'grade'})` used to throw for EVERY engine because
   FINISHING_JOB_CAPABILITY had no 'grade' entry. Fixed by resolving the wire capability from
   the PICKED cell's own `abilities` (resolveWireCapability in finishing-tool.ts) — a real
   ability (hdr-look) is sent as-is, a tag-only ability (color-grade) is translated to the
   model's real capability (video-to-video). Also: the Grade card's engine list must be
   VIDEO-ONLY (fal Color Correction, pictures-only, must never appear). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GRID } from '@/lib/studio-bridge/grid';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';

/** A plain fixed TruthContext (same shape ad-tool-cards.test.ts uses) — no localStorage/
 *  provider-config dependency, so this file doesn't need to mock browser-truth.ts at all. */
const TEST_CTX: TruthContext = { keyBag: new Set(), gpuReachable: false, today: '2026-11-07' };

const hdrCell = GRID.flatMap(r => r.cells).find(c => c.door.manifestId === 'fal-ltx-hdr');
const alephCell = GRID.flatMap(r => r.cells).find(c => c.door.manifestId === 'runway' && c.doorModelId === 'aleph2');
const colorCorrectionCell = GRID.flatMap(r => r.cells).find(c => c.door.manifestId === 'fal-color-correction');

describe('TOOLS-C3 review fix — grid fixtures exist', () => {
    it('has the LTX-2.3 HDR cell, the Runway Aleph 2.0 cell, and the fal Color Correction cell', () => {
        expect(hdrCell, 'fixture needs the fal-ltx-hdr grade cell').toBeTruthy();
        expect(alephCell, 'fixture needs the runway|aleph2 grade cell').toBeTruthy();
        expect(colorCorrectionCell, 'fixture needs the fal-color-correction grade cell').toBeTruthy();
        expect(hdrCell!.jobs).toContain('grade');
        expect(alephCell!.jobs).toContain('grade');
        expect(colorCorrectionCell!.jobs).toContain('grade');
    });
});

describe("TOOLS-C3 review fix — Grade engine list for a clip is VIDEO ONLY", () => {
    it('toolEngines("grade", ctx, {medium:"video"}) never includes fal Color Correction (pictures only)', () => {
        const engines = toolEngines('grade', TEST_CTX, { medium: 'video' });
        expect(engines.some(e => e.manifestId === 'fal-color-correction')).toBe(false);
        // The video engines are still there.
        expect(engines.some(e => e.manifestId === 'fal-ltx-hdr')).toBe(true);
        expect(engines.some(e => e.manifestId === 'runway' && e.modelId === 'aleph2')).toBe(true);
    });

    it('toolEngines("grade", ctx) with no medium filter still includes fal Color Correction (unfiltered default)', () => {
        const engines = toolEngines('grade', TEST_CTX);
        expect(engines.some(e => e.manifestId === 'fal-color-correction')).toBe(true);
    });
});

describe('TOOLS-C3 review fix — runFinishingTool resolves the wire capability from the picked cell', () => {
    beforeEach(() => vi.resetModules());

    it("LTX-2.3 HDR cell sends capability 'hdr-look' + preferredProvider 'fal-ltx-hdr' (real wire ability, sent as-is)", async () => {
        vi.doMock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fal-test-key-0000000000' }) }));
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x'], { type: 'video/mp4' }) }));
        vi.doMock('@/lib/bin-media', () => ({ putMediaToBin: vi.fn(async () => 'ba-test') }));
        vi.doMock('@/lib/studio-bridge/key-access', () => ({ runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
        const runBridgeJobSpy = vi.fn(async () => ({ cdnUrl: 'https://cdn.example/out.mp4', cost: 0.3 }));
        vi.doMock('@/lib/studio-bridge/run-bridge-job', () => ({ runBridgeJob: runBridgeJobSpy }));
        const realFetch = global.fetch;
        global.fetch = vi.fn(async () => ({ ok: true, blob: async () => new Blob(['y']) })) as unknown as typeof fetch;

        try {
            const { runFinishingTool } = await import('@/lib/studio-bridge/finishing-tool');
            await runFinishingTool({
                job: 'grade',
                modelId: hdrCell!.doorModelId,
                door: hdrCell!.door.manifestId,
                inputMediaKey: 'clip:test',
            });
            expect(runBridgeJobSpy).toHaveBeenCalledTimes(1);
            const callArg = runBridgeJobSpy.mock.calls[0][0] as { preferredProvider?: string; request: { capability: string } };
            expect(callArg.preferredProvider).toBe('fal-ltx-hdr');
            expect(callArg.request.capability).toBe('hdr-look');
        } finally {
            global.fetch = realFetch;
        }
    });

    it("Runway Aleph 2.0 cell sends capability 'video-to-video' + preferredProvider 'runway' + model aleph2 ('color-grade' is an ability TAG only, never on the wire)", async () => {
        vi.doMock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ runwayKey: 'runway-test-key-0000000000' }) }));
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x'], { type: 'video/mp4' }) }));
        vi.doMock('@/lib/bin-media', () => ({ putMediaToBin: vi.fn(async () => 'ba-test') }));
        vi.doMock('@/lib/studio-bridge/key-access', () => ({ runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
        const runBridgeJobSpy = vi.fn(async () => ({ cdnUrl: 'https://cdn.example/out.mp4', cost: 0.56 }));
        vi.doMock('@/lib/studio-bridge/run-bridge-job', () => ({ runBridgeJob: runBridgeJobSpy }));
        const realFetch = global.fetch;
        global.fetch = vi.fn(async () => ({ ok: true, blob: async () => new Blob(['y']) })) as unknown as typeof fetch;

        try {
            const { runFinishingTool } = await import('@/lib/studio-bridge/finishing-tool');
            await runFinishingTool({
                job: 'grade',
                modelId: alephCell!.doorModelId,
                door: alephCell!.door.manifestId,
                inputMediaKey: 'clip:test',
            });
            expect(runBridgeJobSpy).toHaveBeenCalledTimes(1);
            const callArg = runBridgeJobSpy.mock.calls[0][0] as { preferredProvider?: string; request: { capability: string } };
            expect(callArg.preferredProvider).toBe('runway');
            expect(alephCell!.doorModelId).toBe('aleph2');
            expect(callArg.request.capability).toBe('video-to-video');
        } finally {
            global.fetch = realFetch;
        }
    });

    it('a cell with no video grade ability (fal Color Correction, pictures only) throws loudly rather than guessing a wire capability', async () => {
        vi.doMock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fal-test-key-0000000000' }) }));
        vi.doMock('@/lib/studio-bridge/key-access', () => ({ runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
        const { runFinishingTool } = await import('@/lib/studio-bridge/finishing-tool');
        await expect(runFinishingTool({
            job: 'grade',
            modelId: colorCorrectionCell!.doorModelId,
            door: colorCorrectionCell!.door.manifestId,
            inputMediaKey: 'clip:test',
        })).rejects.toThrow(/no video capability wired/i);
    });
});

describe('TOOLS-C3 review fix — Topaz Colorize Video bills by output fps too', () => {
    it('fps at/below 30 keeps the plain $/10s-block rate', async () => {
        const { falTopazColorizeVideoManifest } = await import('@/lib/studio-bridge/manifests/fal-topaz-colorize-video');
        const at30 = falTopazColorizeVideoManifest.costEstimator!({
            type: 'video', capability: 'colorize', prompt: '', sourceVideo: 'x',
            providerOptions: { durationSec: 10 }, fps: 30,
        } as never);
        expect(at30.min).toBeCloseTo(0.10, 4);
    });

    it('fps above 30 scales the quote up by fps/30 — "At 30 fps, 10 seconds costs $0.10" (never under-quote)', async () => {
        const { falTopazColorizeVideoManifest } = await import('@/lib/studio-bridge/manifests/fal-topaz-colorize-video');
        const at60 = falTopazColorizeVideoManifest.costEstimator!({
            type: 'video', capability: 'colorize', prompt: '', sourceVideo: 'x',
            providerOptions: { durationSec: 10 }, fps: 60,
        } as never);
        expect(at60.min).toBeCloseTo(0.20, 4); // 10s block × $0.10 × (60/30)
        const at30 = falTopazColorizeVideoManifest.costEstimator!({
            type: 'video', capability: 'colorize', prompt: '', sourceVideo: 'x',
            providerOptions: { durationSec: 10 }, fps: 30,
        } as never);
        expect(at60.min).toBeGreaterThan(at30.min);
    });
});
