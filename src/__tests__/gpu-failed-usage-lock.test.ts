// @vitest-environment jsdom
/* GPU TEST H3 (owner GPU test 2026-11-14, job gpu-test-holes 2026-11-15): a GPU job that RAN and failed (stopped on the
   pod, a node error) used paid GPU time but had no Settings → Usage row; the card also kept re-checking the dead job
   (ComfyUI's failure was a plain Error, which the Bridge reads as "still pending"). fal already does this
   (35baae8d "a paid job always gets its Usage row"); the SAME path now writes the GPU's row: time, marked failed, and
   (browser list) the run's share of the rental. The money stays on the rental's own row — never billed twice. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const { ledger } = vi.hoisted(() => ({ ledger: [] as Record<string, unknown>[] }));
vi.mock('@/lib/usage-recorder', async (orig) => ({ ...(await orig<object>()), recordUsageToSupabase: (_r: unknown, row: Record<string, unknown>) => { ledger.push(row); } }));
const { routeVideoImpl } = vi.hoisted(() => ({ routeVideoImpl: { fn: async (): Promise<never> => { throw new Error('unset'); } } }));
vi.mock('@/lib/ai/video-router', async (orig) => ({ ...(await orig<object>()), routeVideo: () => routeVideoImpl.fn() }));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: async () => ({ limited: false }), requestUserKey: () => null }));
vi.mock('next/server', async (orig) => ({ ...(await orig<object>()), after: (fn: () => unknown) => { void fn(); } }));

const INTERRUPTED = { p1: { status: { status_str: 'error', completed: false, messages: [['execution_start', {}], ['execution_interrupted', { node_type: 'KSampler', node_id: '3' }]] }, outputs: {} } };

beforeEach(() => { ledger.length = 0; });

describe('H3 — a failed GPU job is failed for good AND gets its Usage row', () => {
    it('ComfyUI\'s own failure is the maker-failed error (never "still pending")', async () => {
        const { throwIfJobFailed } = await import('@/lib/ai/comfyui-run');
        const { ProviderJobFailedError } = await import('@/lib/studio-bridge/provider-job-failed');
        expect(() => throwIfJobFailed(INTERRUPTED.p1 as never)).toThrow(ProviderJobFailedError);
        expect(() => throwIfJobFailed(INTERRUPTED.p1 as never)).toThrow(/stopped on the GPU \(interrupted\)/);
    });

    it('Bridge poll of an interrupted GPU job → 422 jobFailed + a failed Usage row (server ledger + _usage), with its time', async () => {
        global.fetch = vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (String(url).includes('/history/p1') ? INTERRUPTED : {}) })) as never;
        const { encodePollToken, trimReqForPollToken } = await import('@/lib/studio-bridge/poll-token');
        const pollToken = encodePollToken({
            manifestId: 'comfyui', pollUrl: 'http://gpu.test|||p1|||ltx-2.5-two-stage-hires-v1', sent: null,
            req: trimReqForPollToken({ type: 'video', capability: 'text-to-video', prompt: 'x' } as never),
            submittedAt: Date.now() - 300_000, generationId: 'p1',
        });
        const { POST } = await import('@/app/api/studio-bridge/route');
        const res = await POST(new NextRequest('http://localhost/api/studio-bridge', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode: 'poll', pollToken, providerKeys: { comfyUrl: 'http://gpu.test' } }),
        }));
        expect(res.status).toBe(422);
        const json = await res.json();
        expect(json.jobFailed).toBe(true);
        expect(json._usage).toMatchObject({ provider: 'comfyui', success: false, estimatedCost: 0 });
        expect(json._usage.latencyMs).toBeGreaterThanOrEqual(300_000);
        expect(ledger).toHaveLength(1);
        expect(ledger[0]).toMatchObject({ provider: 'comfyui', success: false });
    });

    it('the browser row carries the run\'s share of the cloud GPU rental (time × rate), failed or not', async () => {
        const { useCloudGpuStore } = await import('@/lib/cloud-gpu/cloud-gpu');
        const { recordUsageEvent, getUsageEvents, clearUsageEvents } = await import('@/lib/usageStore');
        clearUsageEvents();
        useCloudGpuStore.setState({ rental: { phase: 'ready', costPerHr: 2.4, gpu: 'A100 SXM 80GB', rentedAt: new Date().toISOString() } as never });
        recordUsageEvent({ channel: 'video', task: 'gpu-foley', provider: 'comfyui', model: 'your GPU time · ltx-foley', latencyMs: 5 * 60_000, estimatedCost: 0, success: false });
        const row = getUsageEvents()[0];
        expect(row.success).toBe(false);
        expect(row.estimatedCost).toBe(0); // the money is on the rental's own row
        expect(row.model).toMatch(/≈\$0\.20 of the cloud GPU rental/);
        useCloudGpuStore.setState({ rental: null } as never);
        recordUsageEvent({ channel: 'video', task: 'gpu-foley', provider: 'comfyui', model: 'your GPU time · ltx-foley', latencyMs: 60_000, estimatedCost: 0, success: false });
        expect(getUsageEvents()[0].model).toBe('your GPU time · ltx-foley'); // a local GPU: no rental, no share
    });

    it('a GPU SHOT that failed (/api/generate-video) gets its failed row too; another maker\'s failure is unchanged', async () => {
        const { POST } = await import('@/app/api/generate-video/route');
        const shot = (provider: string) => new NextRequest('http://localhost/api/generate-video', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: 'a dog flying over the sea', durationSeconds: 1, provider, modelId: 'ltx-2.5-two-stage-hires-v1', providerKeys: { comfyUrl: 'http://gpu.test' } }) });
        routeVideoImpl.fn = async () => { throw new Error('ComfyUI workflow failed — it was stopped on the GPU (interrupted) at KSampler (node 3)'); };
        const res = await POST(shot('comfyui-ltx'));
        expect(res.status).toBe(500);
        const json = await res.json();
        expect(json.error).toMatch(/interrupted/);
        expect(json._usage).toMatchObject({ provider: 'comfyui', success: false, estimatedCost: 0, model: 'your GPU time · ltx-2.5-two-stage-hires-v1' });
        expect(ledger).toHaveLength(1);
        const other = await (await POST(shot('fal-ltx'))).json();
        expect(other._usage).toBeUndefined();
    });
});
