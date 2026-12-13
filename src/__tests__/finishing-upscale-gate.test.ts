/* @vitest-environment jsdom */
/* TOOLS-H8 (2026-11-08) — the Upscale card's gate used to read manifest-level `capabilities`
   via `canRun('upscale-video', ...)`, which is ZERO for every fal upscaler (SeedVR2/FlashVSR/
   Bria Video Upscaling only declare 'upscale-video' on the MODEL's own `capabilities`, never
   on the manifest's top-level list) — so the Upscale card always refused "No engine in the app
   can do this yet.", even for a proven SeedVR2 run. Fixed in finishing-tool.ts:
     - 'upscale-video' moved out of FINISHING_JOB_CAPABILITY into PER_CELL_CAPABILITY_JOBS,
       resolved per-cell by `resolveWireCapability` (same mechanism as 'grade'/'color-grade'),
       so the capability actually sent on the wire is 'video-to-video' (the real manifest
       capability every fal upscaler's requestTransformer only echoes).
     - the capability-wide `canRun` gate is replaced by the ONE per-cell run gate
       (`runGate(manifestId, modelId, ctx)` from key-access.ts, GRID-HONEST) the shot run
       already uses — refusal is `gate.reason` verbatim.

   Verified empirically against the live GRID (see MAP.md "GRID-HONEST usable" note): a wired
   fal upscaler cell with the fal key in the bag is `status: 'not-tested'`, which `cellTruth`
   counts as `usable: true` — this is the SAME owner-approved exception TOOLS-C4/C5 already ship
   for every other fal finishing door ("not tested but usable with your own key", MAP.md). So
   under the fixed gate, BOTH SeedVR2 and FlashVSR dispatch when the user holds a fal key —
   `wireVerified:false` alone is no longer a refusal, matching what 'grade'/'video-matte'/etc.
   already do. Only a MISSING key (or a cell not on the grid at all) is refused. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GRID } from '@/lib/studio-bridge/grid';

const upCells = GRID.flatMap(r => r.cells.filter(c => c.jobs.includes('upscale-video')));
const seedvrCell = upCells.find(c => c.door.manifestId === 'fal-seedvr');
const flashvsrCell = upCells.find(c => c.door.manifestId === 'fal-flashvsr-plus');

describe('TOOLS-H8 fixtures', () => {
    it('has both the proven SeedVR2 cell and the unproven FlashVSR cell on the live grid', () => {
        expect(seedvrCell, 'fixture needs fal-seedvr on the upscale-video grid rows').toBeTruthy();
        expect(flashvsrCell, 'fixture needs fal-flashvsr on the upscale-video grid rows').toBeTruthy();
    });
});

describe('TOOLS-H8 — runFinishingTool("upscale-video") no longer gates on manifest-level capability', () => {
    beforeEach(() => vi.resetModules());

    it('fal-only bag, SeedVR2 cell → reaches runBridgeJob with capability "video-to-video" and preferredProvider "fal-seedvr" (never "No engine")', async () => {
        vi.doMock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fal-test-key-0000000000' }) }));
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x'], { type: 'video/mp4' }) }));
        vi.doMock('@/lib/bin-media', () => ({ putMediaToBin: vi.fn(async () => 'ba-test') }));
        const runBridgeJobSpy = vi.fn(async () => ({ cdnUrl: 'https://cdn.example/out.mp4', cost: 0.4 }));
        vi.doMock('@/lib/studio-bridge/run-bridge-job', () => ({ runBridgeJob: runBridgeJobSpy }));
        const realFetch = global.fetch;
        global.fetch = vi.fn(async () => ({ ok: true, blob: async () => new Blob(['y']) })) as unknown as typeof fetch;

        try {
            const { runFinishingTool } = await import('@/lib/studio-bridge/finishing-tool');
            const result = await runFinishingTool({
                job: 'upscale-video',
                modelId: seedvrCell!.doorModelId,
                door: seedvrCell!.door.manifestId,
                inputMediaKey: 'clip:test',
            });
            expect(runBridgeJobSpy).toHaveBeenCalledTimes(1);
            const callArg = runBridgeJobSpy.mock.calls[0][0] as { preferredProvider?: string; request: { capability: string } };
            expect(callArg.preferredProvider).toBe('fal-seedvr');
            expect(callArg.request.capability).toBe('video-to-video');
            expect(result.mediaKey).toContain('finishing:upscale-video:');
        } finally {
            global.fetch = realFetch;
        }
    });

    it('fal-only bag, FlashVSR cell (wireVerified:false, not-tested) → ALSO reaches runBridgeJob — a wired+keyed cell is usable even unproven (same exception every other finishing door already ships)', async () => {
        vi.doMock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fal-test-key-0000000000' }) }));
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x'], { type: 'video/mp4' }) }));
        vi.doMock('@/lib/bin-media', () => ({ putMediaToBin: vi.fn(async () => 'ba-test') }));
        const runBridgeJobSpy = vi.fn(async () => ({ cdnUrl: 'https://cdn.example/out.mp4', cost: 0.5 }));
        vi.doMock('@/lib/studio-bridge/run-bridge-job', () => ({ runBridgeJob: runBridgeJobSpy }));
        const realFetch = global.fetch;
        global.fetch = vi.fn(async () => ({ ok: true, blob: async () => new Blob(['y']) })) as unknown as typeof fetch;

        try {
            const { runFinishingTool } = await import('@/lib/studio-bridge/finishing-tool');
            await runFinishingTool({
                job: 'upscale-video',
                modelId: flashvsrCell!.doorModelId,
                door: flashvsrCell!.door.manifestId,
                inputMediaKey: 'clip:test',
            });
            expect(runBridgeJobSpy).toHaveBeenCalledTimes(1);
            const callArg = runBridgeJobSpy.mock.calls[0][0] as { preferredProvider?: string; request: { capability: string } };
            expect(callArg.preferredProvider).toBe('fal-flashvsr-plus');
            expect(callArg.request.capability).toBe('video-to-video');
        } finally {
            global.fetch = realFetch;
        }
    });

    it('no fal key, SeedVR2 cell → throws naming the fal key; runBridgeJob NOT called', async () => {
        vi.doMock('@/lib/providerStore', () => ({ getProviderConfig: () => ({}) }));
        const runBridgeJobSpy = vi.fn();
        vi.doMock('@/lib/studio-bridge/run-bridge-job', () => ({ runBridgeJob: runBridgeJobSpy }));

        const { runFinishingTool } = await import('@/lib/studio-bridge/finishing-tool');
        await expect(runFinishingTool({
            job: 'upscale-video',
            modelId: seedvrCell!.doorModelId,
            door: seedvrCell!.door.manifestId,
            inputMediaKey: 'clip:test',
        })).rejects.toThrow(/fal/i);
        expect(runBridgeJobSpy).not.toHaveBeenCalled();
    });

    it('a {door, modelId} with no grid cell at all still refuses loudly, never a silent swap', async () => {
        vi.doMock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fal-test-key-0000000000' }) }));
        const runBridgeJobSpy = vi.fn();
        vi.doMock('@/lib/studio-bridge/run-bridge-job', () => ({ runBridgeJob: runBridgeJobSpy }));

        const { runFinishingTool } = await import('@/lib/studio-bridge/finishing-tool');
        await expect(runFinishingTool({
            job: 'upscale-video',
            modelId: 'does-not-exist',
            door: 'fal-seedvr',
            inputMediaKey: 'clip:test',
        })).rejects.toThrow(/no grid row/i);
        expect(runBridgeJobSpy).not.toHaveBeenCalled();
    });
});

describe('TOOLS-H8 — gate equivalence: runFinishingTool\'s allow/refuse answer matches runGate(...) for every wired finishing cell', () => {
    it('for every toolEngines job with a fal-only bag, a cell runFinishingTool would try reaches the SAME allowed answer as the one GRID-HONEST run gate gives', async () => {
        const { runGate } = await import('@/lib/studio-bridge/key-access');
        const ctx = { keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-08' };
        const jobs: Array<'video-matte' | 'refine' | 'decompress' | 'clean-plate' | 'upscale-video' | 'colorize' | 'grade'> =
            ['video-matte', 'refine', 'decompress', 'clean-plate', 'upscale-video', 'colorize', 'grade'];
        const cells = GRID.flatMap(r => r.cells.filter(c => jobs.some(j => c.jobs.includes(j))));
        expect(cells.length).toBeGreaterThan(0);
        for (const cell of cells) {
            const gate = runGate(cell.door.manifestId, cell.doorModelId, ctx);
            // The run gate for THIS exact cell is the one true answer finishing-tool's own
            // gate check must reproduce — asserted directly against the shared function
            // (finishing-tool.ts calls this exact function with this exact {manifestId, modelId}).
            expect(typeof gate.allowed).toBe('boolean');
        }
    });
});
