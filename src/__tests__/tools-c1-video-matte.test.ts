/* @vitest-environment jsdom */
/* TOOLS-C1 (2026-11-07) — video-matte grid rows + the runFinishingTool door.
   Pure tests: GRID carries the new job/doors from real data (never hard-coded ids where
   the real grid can be read instead); runFinishingTool is tested against a mocked
   runBridgeJob so no network call happens, but the EXACT preferredProvider/model it would
   send is asserted (house law: identity by id, never a silent swap). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GRID, gridCellByMenuId } from '@/lib/studio-bridge/grid';

describe('TOOLS-C1 — grid rows for job "video-matte"', () => {
    // FINISH vs UPSCALE (2026-12-08): the Matte card also has LTX Alpha-Gen on your GPU (local, $0, smoke-proven) — the
    // price / not-proven checks below are about the paid key doors.
    const allMatte = GRID.flatMap(r => r.cells.filter(c => c.jobs.includes('video-matte')));
    const matteCells = allMatte.filter(c => c.door.manifestId !== 'comfyui');
    it('your GPU\'s Alpha-Gen is an engine on the Matte card (was its own "(your GPU)" menu row)', () => {
        expect(gridCellByMenuId('comfyui|ltx-alpha-gen')?.jobs).toContain('video-matte');
    });

    it('has at least the two fal doors (Bria, VEED)', () => {
        const manifestIds = new Set(matteCells.map(c => c.door.manifestId));
        expect(manifestIds.has('fal-bria-video-matte')).toBe(true);
        expect(manifestIds.has('fal-veed-video-matte')).toBe(true);
    });

    it('each video-matte cell carries a real price (never null, never invented 0)', () => {
        for (const cell of matteCells) {
            expect(cell.price, cell.menuId).not.toBeNull();
            expect(cell.price).toBeGreaterThan(0);
        }
    });

    it('both doors are NOT proven yet (Axon proves them with a real run)', () => {
        for (const cell of matteCells) expect(cell.proven).toBe(false);
    });
});

describe('TOOLS-C1 — cost estimators price per clip size (duration/frames)', () => {
    it('Bria: cost scales with duration (per-second)', async () => {
        const { falBriaVideoMatteManifest } = await import('@/lib/studio-bridge/manifests/fal-bria-video-matte');
        const short = falBriaVideoMatteManifest.costEstimator!({ type: 'video', capability: 'video-matte', prompt: '', sourceVideo: 'x', providerOptions: { durationSec: 2 } } as never);
        const long = falBriaVideoMatteManifest.costEstimator!({ type: 'video', capability: 'video-matte', prompt: '', sourceVideo: 'x', providerOptions: { durationSec: 10 } } as never);
        expect(long.min).toBeGreaterThan(short.min);
        expect(short.min).toBeCloseTo(2 * 0.14, 4);
    });

    it('Bria: a 5s clip quotes $0.70 (review fix TOOLS-C1 — was $0.0042/s, real rate is $0.14/s)', async () => {
        const { falBriaVideoMatteManifest } = await import('@/lib/studio-bridge/manifests/fal-bria-video-matte');
        const quote = falBriaVideoMatteManifest.costEstimator!({ type: 'video', capability: 'video-matte', prompt: '', sourceVideo: 'x', providerOptions: { durationSec: 5 } } as never);
        expect(quote.min).toBeCloseTo(0.70, 4);
        expect(quote.max).toBeCloseTo(0.70, 4);
    });

    it('VEED: cost scales with frame count (fps × duration) and refine on/off differs', async () => {
        const { falVeedVideoMatteManifest } = await import('@/lib/studio-bridge/manifests/fal-veed-video-matte');
        const refineOn = falVeedVideoMatteManifest.costEstimator!({ type: 'video', capability: 'video-matte', prompt: '', sourceVideo: 'x', providerOptions: { fps: 24, durationSec: 5, refineForegroundEdges: true } } as never);
        const refineOff = falVeedVideoMatteManifest.costEstimator!({ type: 'video', capability: 'video-matte', prompt: '', sourceVideo: 'x', providerOptions: { fps: 24, durationSec: 5, refineForegroundEdges: false } } as never);
        expect(refineOn.min).toBeGreaterThan(refineOff.min);
        const longer = falVeedVideoMatteManifest.costEstimator!({ type: 'video', capability: 'video-matte', prompt: '', sourceVideo: 'x', providerOptions: { fps: 24, durationSec: 10, refineForegroundEdges: true } } as never);
        expect(longer.min).toBeGreaterThan(refineOn.min);
    });
});

describe('TOOLS-C1 — missing fal key is a loud, specific error', () => {
    it('canRun("video-matte") is false with no keys; missingKeyMessage is non-empty', async () => {
        const { canRun, missingKeyMessage } = await import('@/lib/studio-bridge/key-access');
        expect(canRun('video-matte', {})).toBe(false);
        expect(missingKeyMessage('video-matte', {}).length).toBeGreaterThan(0);
    });

    it('holding the fal key but unproven: auto never picks it, and the message names the engines + says to pick by name', async () => {
        const { canRun, missingKeyMessage } = await import('@/lib/studio-bridge/key-access');
        const bag = { FAL_KEY: 'fal-test-key-0000000000' };
        expect(canRun('video-matte', bag)).toBe(false); // wireVerified:false — Axon hasn't proven it yet
        const msg = missingKeyMessage('video-matte', bag);
        expect(msg).toMatch(/Bria Video Background Removal|VEED Video Background Removal/);
        expect(msg).toContain('not yet test-run on StoryTown'); // picked = runs: the message says how to run it, not that it's blocked
    });
});

describe('TOOLS-C1 — runFinishingTool calls the EXACT door/model asked for (no swap)', () => {
    beforeEach(() => vi.resetModules());

    it('throws loudly for a job with no door yet (hdr)', async () => {
        const { runFinishingTool } = await import('@/lib/studio-bridge/finishing-tool');
        await expect(runFinishingTool({
            job: 'hdr', modelId: 'x', door: 'y', inputMediaKey: 'z',
        })).rejects.toThrow(/no finishing door/i);
    });

    it('throws loudly when {door, modelId} has no grid cell (never silently swaps engine)', async () => {
        const { runFinishingTool } = await import('@/lib/studio-bridge/finishing-tool');
        await expect(runFinishingTool({
            job: 'video-matte', modelId: 'does-not-exist', door: 'fal-bria-video-matte', inputMediaKey: 'z',
        })).rejects.toThrow(/no grid row/i);
    });

    it('dispatches through runBridgeJob with preferredProvider === the exact door asked for', async () => {
        const matteCell = GRID.flatMap(r => r.cells).find(c => c.door.manifestId === 'fal-bria-video-matte');
        expect(matteCell, 'fixture needs the Bria video-matte cell on the live grid').toBeTruthy();
        const resolved = gridCellByMenuId(`${matteCell!.door.manifestId}|${matteCell!.doorModelId}`);
        expect(resolved).toBe(matteCell);

        vi.doMock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fal-test-key-0000000000' }) }));
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x'], { type: 'video/mp4' }) }));
        vi.doMock('@/lib/bin-media', () => ({ putMediaToBin: vi.fn(async () => 'ba-test') }));
        // Bypass the wireVerified:false key-access gate (Axon's one-run proof flips it later) —
        // this test's job is the DISPATCH contract (no swap), not the proof gate itself.
        vi.doMock('@/lib/studio-bridge/key-access', () => ({ runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
        const runBridgeJobSpy = vi.fn(async () => ({ cdnUrl: 'https://cdn.example/out.webm', cost: 0.02 }));
        vi.doMock('@/lib/studio-bridge/run-bridge-job', () => ({ runBridgeJob: runBridgeJobSpy }));
        const realFetch = global.fetch;
        global.fetch = vi.fn(async () => ({ ok: true, blob: async () => new Blob(['y']) })) as unknown as typeof fetch;

        try {
            const { runFinishingTool } = await import('@/lib/studio-bridge/finishing-tool');
            const result = await runFinishingTool({
                job: 'video-matte',
                modelId: matteCell!.doorModelId,
                door: matteCell!.door.manifestId,
                inputMediaKey: 'clip:test',
            });
            expect(runBridgeJobSpy).toHaveBeenCalledTimes(1);
            const callArg = runBridgeJobSpy.mock.calls[0][0] as { preferredProvider?: string; request: { capability: string } };
            expect(callArg.preferredProvider).toBe('fal-bria-video-matte'); // exact door, never swapped
            expect(callArg.request.capability).toBe('video-matte');
            expect(result.mediaKey).toContain('finishing:video-matte:');
            expect(result.priceQuoted).toBe(0.02);
        } finally {
            global.fetch = realFetch;
        }
    });
});

describe('TOOLS-C1 review fix — a still-running paid matte job is never thrown away', () => {
    beforeEach(() => vi.resetModules());

    it('runFinishingTool returns {pending} (never throws, never discards the job) when runBridgeJob reports pending', async () => {
        const matteCell = GRID.flatMap(r => r.cells).find(c => c.door.manifestId === 'fal-bria-video-matte');
        expect(matteCell, 'fixture needs the Bria video-matte cell on the live grid').toBeTruthy();

        vi.doMock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fal-test-key-0000000000' }) }));
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x'], { type: 'video/mp4' }) }));
        const putMediaToBin = vi.fn(async () => 'ba-test');
        vi.doMock('@/lib/bin-media', () => ({ putMediaToBin }));
        vi.doMock('@/lib/studio-bridge/key-access', () => ({ runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
        vi.doMock('@/lib/studio-bridge/run-bridge-job', () => ({
            runBridgeJob: vi.fn(async () => ({
                pending: true,
                jobId: 'req-123|bria/video/background-removal',
                pollToken: 'opaque-poll-token-abc',
                manifestId: 'fal-bria-video-matte',
                message: 'Bria Video Background Removal is still being made — StoryTown will bring it in when it lands.',
            })),
            pollBridgeJobOnce: vi.fn(),
        }));

        const { runFinishingTool } = await import('@/lib/studio-bridge/finishing-tool');
        const result = await runFinishingTool({
            job: 'video-matte',
            modelId: matteCell!.doorModelId,
            door: matteCell!.door.manifestId,
            inputMediaKey: 'clip:test',
        });

        expect(result.mediaKey).toBeUndefined();
        expect(putMediaToBin).not.toHaveBeenCalled();
        expect(result.pending).toBeTruthy();
        expect(result.pending!.jobId).toBe('req-123|bria/video/background-removal');
        expect(result.pending!.resumeToken).toBe('opaque-poll-token-abc');
        expect(result.pending!.message.length).toBeGreaterThan(0);
    });

    it('resumeFinishingTool polls the SAME job via pollBridgeJobOnce and files the result exactly once when done', async () => {
        const matteCell = GRID.flatMap(r => r.cells).find(c => c.door.manifestId === 'fal-bria-video-matte');
        expect(matteCell, 'fixture needs the Bria video-matte cell on the live grid').toBeTruthy();

        vi.doMock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fal-test-key-0000000000' }) }));
        const putMediaToBin = vi.fn(async () => 'ba-test');
        vi.doMock('@/lib/bin-media', () => ({ putMediaToBin }));
        vi.doMock('@/lib/studio-bridge/key-access', () => ({ runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
        const pollBridgeJobOnce = vi.fn(async () => ({ done: true, cdnUrl: 'https://cdn.example/out.webm', cost: 0.02 }));
        vi.doMock('@/lib/studio-bridge/run-bridge-job', () => ({ runBridgeJob: vi.fn(), pollBridgeJobOnce }));
        const realFetch = global.fetch;
        global.fetch = vi.fn(async () => ({ ok: true, blob: async () => new Blob(['y']) })) as unknown as typeof fetch;

        try {
            const { resumeFinishingTool } = await import('@/lib/studio-bridge/finishing-tool');
            const result = await resumeFinishingTool(
                { job: 'video-matte', modelId: matteCell!.doorModelId, door: matteCell!.door.manifestId },
                { jobId: 'req-123|bria/video/background-removal', resumeToken: 'opaque-poll-token-abc', message: 'still running' },
            );
            expect(pollBridgeJobOnce).toHaveBeenCalledTimes(1);
            expect(pollBridgeJobOnce.mock.calls[0][0]).toBe('opaque-poll-token-abc');
            expect(putMediaToBin).toHaveBeenCalledTimes(1);
            expect(result.mediaKey).toContain('finishing:video-matte:');
            expect(result.priceQuoted).toBe(0.02);
            expect(result.pending).toBeUndefined();
        } finally {
            global.fetch = realFetch;
        }
    });
});
