/* ═══════════════════════════════════════════════════════════════
   UPSCALE RETIRED HONEST (owner job 2026-12-08, live paid proof runs on Leo 1A Take 1, 1472 × 624, 5.04 s).
   1. fal retired "Video Upscaler" (fal-ai/video-upscaler): HTTP 410 {"detail":"This endpoint is deprecated and no longer
      available."}. It is closed (retiringAt) → gone from every engine list, refused before a send, and ANY fal 410
      (submit / status / result) ends the job FAILED with plain words — never "Check again".
   2. The Upscale size rows = what the engine really returns (Crystal 2546 × 1080, Topaz 2544 × 1078 — not 2548 × 1080).
   3. Both runs are in MODEL_PROOFS → the engine list says "proven".
   No network, fake keys only.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { createFalClient, resumeMock, bellMock } = vi.hoisted(() => ({ createFalClient: vi.fn(), resumeMock: vi.fn(), bellMock: vi.fn() }));
vi.mock('@fal-ai/client', () => ({ createFalClient: (...a: unknown[]) => createFalClient(...a), fal: { config: vi.fn() } }));
vi.mock('@/stores/error-log-store', () => ({ bell: (...a: unknown[]) => bellMock(...a) }));
vi.mock('@/lib/studio-bridge/finishing-tool', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    resumeFinishingTool: (...a: unknown[]) => resumeMock(...a),
}));

import { falQueue } from '@/lib/studio-bridge/fal-queue';
import { ProviderJobFailedError, saysRetiredByFal } from '@/lib/studio-bridge/provider-job-failed';
import { BridgeJobFailedError } from '@/lib/studio-bridge/run-bridge-job';
import { upscaleOutputs } from '@/lib/studio-bridge/upscale-outputs';
import { upscaledPx } from '@/lib/studio-bridge/pixel-table';
import { crystalUpscalePlan } from '@/lib/studio-bridge/manifests/fal-upres-upscalers-2';
import { topazUpscalePlan } from '@/lib/studio-bridge/manifests/fal-topaz-video-door';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import { gridCellByMenuId } from '@/lib/studio-bridge/grid';
import { cellBaseFacts } from '@/lib/studio-bridge/cell-facts';
import { cellTruth } from '@/lib/studio-bridge/cell-truth';
import { resolveManifestForCapability } from '@/lib/studio-bridge/routing';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { MODEL_PROOFS } from '@/lib/studio-bridge/proofs';
import { resumeFinishingCard, clearCardRunning } from '@/components/vpb/ltx/finishing-card-run';

const SRC = { w: 1472, h: 624 };
const CRYSTAL = 'fal-crystal-video-upscaler|crystal-video-upscaler';
const TOPAZ = 'fal-topaz-video-generative-upscale|topaz-starlight-upscale';
const VU = 'fal-video-upscaler|video-upscaler';
const GONE = { status: 410, body: { detail: 'This endpoint is deprecated and no longer available.' } };
const ctx = { keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-12-08' };
const roundOf = (m: string) => { const r = getProviderById(m)!.models[0].upscaleRule; return r?.kind === 'range' ? r.round : undefined; };
const labels = (id: string) => upscaleOutputs(id, SRC).map((r) => `${r.w} × ${r.h}`);

describe('2. the promise = what comes out (live pairs, measured 2026-12-08)', () => {
    it('Crystal: 1472 × 624 × 1.7308 → 2546 × 1080 (even, floored); Topaz → 2544 × 1078', () => {
        expect(upscaledPx(SRC, 1.7308, roundOf('fal-crystal-video-upscaler'))).toEqual({ w: 2546, h: 1080 });
        expect(upscaledPx(SRC, 1.7308, roundOf('fal-topaz-video-generative-upscale'))).toEqual({ w: 2544, h: 1078 });
        expect(labels(CRYSTAL)).toContain('2546 × 1080');
        expect(labels(CRYSTAL)).not.toContain('2548 × 1080');
        expect(labels(TOPAZ)).toContain('2544 × 1078');
        expect(labels(TOPAZ)).not.toContain('2548 × 1080');
    });
    it('the row picked is what the plan sends and promises — no "makes X, not Y" note', () => {
        const c = crystalUpscalePlan({ width: 2546, height: 1080, sourceWidth: 1472, sourceHeight: 624 } as never);
        expect(c.makes).toEqual({ w: 2546, h: 1080 });
        expect(c.note).toBeUndefined();
        expect(upscaledPx(SRC, c.factor, { floor: 2 })).toEqual({ w: 2546, h: 1080 });
        const t = topazUpscalePlan({ width: 2544, height: 1078, sourceWidth: 1472, sourceHeight: 624 }, 'Topaz Starlight', roundOf('fal-topaz-video-generative-upscale'));
        expect(t.makes).toEqual({ w: 2544, h: 1078 });
        expect(t.note).toBeUndefined();
    });
});

describe('3. MODEL_PROOFS: both live runs make the engines "proven"', () => {
    it('Crystal + Topaz Generative are proven on the Upscale list', () => {
        expect(MODEL_PROOFS.find((p) => `${p.manifestId}|${p.modelId}` === CRYSTAL)).toMatchObject({ date: '2026-12-08', pixels: '2546×1080' });
        expect(MODEL_PROOFS.find((p) => `${p.manifestId}|${p.modelId}` === TOPAZ)).toMatchObject({ date: '2026-12-08', pixels: '2544×1078' });
        const list = toolEngines('upscale-video', ctx);
        for (const id of [CRYSTAL, TOPAZ]) expect(list.find((e) => `${e.manifestId}|${e.modelId}` === id)?.truth.status, id).toBe('proven');
    });
});

describe('1a. Video Upscaler is retired — closed, gone from the lists, refused before a send', () => {
    it('its grid cell is closed with the maker words; no engine list offers it', () => {
        const cell = gridCellByMenuId(VU)!;
        expect(cell.retiringNote).toMatch(/deprecated and no longer available/);
        expect(cellTruth(cellBaseFacts(cell), ctx).status).toBe('closed');
        expect(toolEngines('upscale-video', ctx).some((e) => e.manifestId === 'fal-video-upscaler')).toBe(false);
    });
    it('a saved / named pick is refused in plain words — nothing is sent', () => {
        expect(() => resolveManifestForCapability('video-to-video', { FAL_KEY: 'fake' } as never, 'fal-video-upscaler'))
            .toThrow(/Video Upscaler was retired by its maker on 2026-12-08.*Nothing was sent\. Pick another engine\./);
    });
});

describe('1b. any fal 410 ends the job FAILED (the ONE fal queue door)', () => {
    beforeEach(() => createFalClient.mockReset());
    const client = (q: Record<string, unknown>) => createFalClient.mockReturnValue({ queue: { submit: vi.fn(), status: vi.fn(), result: vi.fn(), cancel: vi.fn(), ...q } });

    it('result poll 410 → ProviderJobFailedError with the retired words (final, never "check again")', async () => {
        client({ result: vi.fn().mockRejectedValue(GONE) });
        const err = await falQueue('k', 'fal-ai/video-upscaler').result('r1').catch((e) => e);
        expect(err).toBeInstanceOf(ProviderJobFailedError);
        expect(saysRetiredByFal(err.message)).toBe(true);
        expect(err.message).toMatch(/nothing more will come from this job\. Pick another engine\..*deprecated and no longer available/);
    });
    it('status 410 → FAILED (every manifest poll ends the job on its own FAILED line)', async () => {
        client({ status: vi.fn().mockRejectedValue(GONE) });
        const s = await falQueue('k', 'fal-ai/video-upscaler').status('r1');
        expect(s.status).toBe('FAILED');
        expect(saysRetiredByFal(s.errorDetail ?? '')).toBe(true);
    });
    it('submit 410 → ProviderJobFailedError; a plain 500 stays a plain Error (paid job kept)', async () => {
        client({ submit: vi.fn().mockRejectedValue(GONE) });
        await expect(falQueue('k', 'x/y').submit({})).rejects.toBeInstanceOf(ProviderJobFailedError);
        client({ result: vi.fn().mockRejectedValue({ status: 500, body: 'boom' }) });
        const e = await falQueue('k', 'x/y').result('r').catch((x) => x);
        expect(e).not.toBeInstanceOf(ProviderJobFailedError);
    });

    it('the Upscale card: names the engine, clears the kept job (back to Make it), rings the Bell', async () => {
        clearCardRunning('up-1');
        bellMock.mockReset();
        resumeMock.mockRejectedValue(new BridgeJobFailedError('Video Upscaler failed: This fal model (fal-ai/video-upscaler) was retired by its maker (fal no longer serves it) — nothing more will come from this job. Pick another engine.'));
        const nodes = [{ id: 'up-1', type: 'upscaleNode', data: { engine: { manifestId: 'fal-video-upscaler', modelId: 'video-upscaler' }, pending: { jobId: 'j1' } } }];
        const patches: Record<string, unknown>[] = [];
        const r = await resumeFinishingCard({ name: 'Upscale', job: 'upscale-video' as never }, 'up-1', {
            getNodes: () => nodes, getEdges: () => [],
            updateCardData: (_id: string, p: Record<string, unknown>) => { patches.push(p); },
        } as never);
        const words = 'Upscale: Video Upscaler was retired by its maker (fal no longer serves it) — nothing more will come from this job. Pick another engine.';
        expect(r).toEqual({ ok: false, error: words });
        expect(patches.at(-1)).toEqual({ error: words, pending: undefined });
        expect(JSON.stringify(patches)).not.toMatch(/Check again|still being made/);
        await vi.waitFor(() => expect(bellMock).toHaveBeenCalledWith(words, 'error', expect.any(String), 'Finishing tool'));
    });
});
