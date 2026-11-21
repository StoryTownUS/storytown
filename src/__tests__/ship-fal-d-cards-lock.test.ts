/* SHIP-FAL-D lock, card side (owner GO 2026-11-13; server side = ship-fal-d-lock). R-11: an HDR result files the
   preview as the take AND the EXR zip as its own durable Bin file, and sending it to the timeline carries the zip on
   the take (the GPU's EXR_KEY — one way). R-8: a job the maker failed for good is red with its reason and its kept
   job is cleared on the run's OWN poll too, so nothing checks it again. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/studio-bridge/key-access', () => ({ runGate: () => ({ allowed: true }) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => ({ browserTruthContextNow: async () => ({}) }));
vi.mock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x'], { type: 'video/mp4' }) }));
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fake' }) }));
const binned = vi.hoisted(() => [] as Array<{ key: string; type: string; label: string }>);
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: async (b: Blob, m: { mediaKey: string; label: string }) => { binned.push({ key: m.mediaKey, type: b.type, label: m.label }); return 'bin-1'; } }));
const { runBridgeJobMock } = vi.hoisted(() => ({ runBridgeJobMock: vi.fn() }));
vi.mock('@/lib/studio-bridge/run-bridge-job', async (orig) => ({ ...(await orig<object>()), runBridgeJob: runBridgeJobMock }));
vi.stubGlobal('FileReader', class {
    onload: (() => void) | null = null;
    result: string | null = null;
    readAsDataURL() { this.result = 'data:video/mp4;base64,AAAA'; this.onload?.(); }
});

import { BridgeJobFailedError } from '@/lib/studio-bridge/run-bridge-job';
import { resumeFinishingTool } from '@/lib/studio-bridge/finishing-tool';
import { runFinishingCard, sendFinishingCardToTimeline } from '@/components/vpb/ltx/finishing-card-run';
import { GRADE_CARD } from '@/components/vpb/grade-card';
import { EXR_KEY } from '@/lib/ltx-gpu-tools';
import { FINISH_HANDLES } from '@/components/vpb/muybridge-connect';

const HDR = { manifestId: 'fal-ltx-hdr', modelId: 'ltx-2-3-quality-hdr' };
beforeEach(() => { binned.length = 0; runBridgeJobMock.mockReset(); });

describe('R-11 — the HDR preview is the take; the EXR zip is a durable Bin file beside it', () => {
    it('filing an HDR result puts BOTH in the Bin (zip = application/zip) and returns the zip\'s key', async () => {
        vi.stubGlobal('fetch', vi.fn(async (u: string) => new Response(new Blob([u.endsWith('.zip') ? 'PK' : 'mp4'])) ));
        const result = { done: true, cdnUrl: 'https://fal/p.mp4', generationId: 'g1', cost: 0.3, metadata: { exrZipUrl: 'https://fal/f.zip' } };
        const r = await resumeFinishingTool({ job: 'grade', door: HDR.manifestId, modelId: HDR.modelId, settings: {} },
            { jobId: 'g1', resumeToken: { __tools_h9_filed_result: true, result }, message: '' });
        expect(r.mediaKey).toBeTruthy();
        expect(r.exrKey).toBe(`${r.mediaKey}:exr`);
        expect(binned.map((b) => b.type)).toEqual(['application/zip', '']);
        expect(binned[0].label).toMatch(/16-bit EXR frames \(zip\)/);
    });
    it('Send to timeline carries the zip onto the take under EXR_KEY (the GPU\'s own key)', async () => {
        const nodes = [{ id: 'segment-s1', type: 'segmentNode' }, { id: 'g1', data: { resultMediaKey: 'finishing:grade:x:1', versions: [{ id: 'v1', mediaKey: 'finishing:grade:x:1', at: 1, exrKey: 'finishing:grade:x:1:exr' }] } }];
        let sent: { segmentId: string; settings?: Record<string, string> } | undefined;
        const res = await sendFinishingCardToTimeline(GRADE_CARD, 'g1', {
            getNodes: () => nodes, getEdges: () => [{ source: 'segment-s1', target: 'g1', targetHandle: FINISH_HANDLES.clipIn }], updateCardData: () => {},
            addSegmentVersion: async (segmentId: string, opts: { settings?: Record<string, string> }) => { sent = { segmentId, settings: opts.settings }; return { ok: true }; },
        } as never);
        expect(res).toEqual({ ok: true, segmentId: 's1' });
        expect(sent?.settings?.[EXR_KEY]).toBe('finishing:grade:x:1:exr');
    });
});

describe('R-8 — the run\'s own poll: a terminal failure clears the kept job and is red with the maker\'s reason', () => {
    it('BridgeJobFailedError after submit → error says the maker failed + why; `pending` is cleared', async () => {
        runBridgeJobMock.mockImplementation(async (_b: unknown, o: { onSubmitted?: (p: unknown) => void }) => {
            o.onSubmitted?.({ jobId: 'j', pollToken: 't', message: 'm' });
            throw new BridgeJobFailedError('fal refused the job: resolution: Input should be a valid dictionary', 'j');
        });
        const data: Record<string, unknown> = { engine: HDR, settings: { prompt: 'night diner' } };
        const nodes = [{ id: 'card', data }];
        const r = await runFinishingCard(GRADE_CARD, 'card', {
            getNodes: () => nodes, getEdges: () => [{ source: 'segment-s1', target: 'card', targetHandle: FINISH_HANDLES.clipIn }], clipKeyOfNode: () => 'shot-vid:p:s1:1', clipFactsOfKey: () => ({}),
            updateCardData: (_id, p) => Object.assign(data, p),
        }, {});
        expect(r.ok).toBe(false);
        expect(data.error).toMatch(/says the job failed: fal refused the job: resolution: Input should be a valid dictionary\. Nothing was made/);
        expect(data.pending).toBeUndefined();
    });
    it('a paid job we could not use keeps its own words (charged, nothing landed) — never "Nothing was made"', async () => {
        runBridgeJobMock.mockRejectedValue(new BridgeJobFailedError('LTX 2.3 Quality HDR finished the job and it was charged, but the app could not use what came back (x). Nothing landed — the charge is written in Settings → Usage.'));
        const data: Record<string, unknown> = { engine: HDR, settings: { prompt: 'p' } };
        await runFinishingCard(GRADE_CARD, 'c2', { getNodes: () => [{ id: 'c2', data }], getEdges: () => [{ source: 'segment-s1', target: 'c2', targetHandle: FINISH_HANDLES.clipIn }], clipKeyOfNode: () => 'shot-vid:p:s1:1', clipFactsOfKey: () => ({}), updateCardData: (_id, p) => Object.assign(data, p) }, {});
        expect(data.error).toMatch(/^Grade: LTX 2\.3 Quality HDR finished the job and it was charged/);
        expect(data.error).not.toMatch(/Nothing was made/);
    });
});
