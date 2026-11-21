import { describe, it, expect, vi, afterEach } from 'vitest';
import { CAPABILITY_MAP } from '../lib/capability-map.data';
import { rankModels, modelsForJob, type Job, type KeyName } from '../lib/capability-map';
import { getProviderById } from '../lib/studio-bridge/registry';
import { routeLipsync } from '../lib/ai/lipsync-router';
import { runPerfTransferCell as routePerfTransfer } from '../lib/ai/perf-transfer-router';

// Recast (t_7cfc255d) now routes through the Bridge's fal-minimax-h3-max-recast
// manifest, which goes through the ONE fal door (fal-queue.ts → @fal-ai/client
// SDK), not raw fetch — so its sub-test below mocks the SDK client directly
// (same pattern as fal-queue.test.ts), while lip-sync below still uses the
// plain fetch stub because its router hand-rolls fetch calls directly.
const falCreateClient = vi.fn();
vi.mock('@fal-ai/client', () => ({
    createFalClient: (...args: unknown[]) => falCreateClient(...args),
    fal: { config: vi.fn() },
}));

// Card t_c5b221a2: FLUX 3 Max + MiniMax H3 Max (and the H3 Max extras) must be
// pickable in the shot model picker, which reads CAPABILITY_MAP. The map is
// GENERATED from ~/StoryTown/research/capability-map/*.json (video-max.json),
// so these assertions are the guard that the research entry actually reached it.

const keys = (...k: KeyName[]) => new Set<KeyName>(k);

/** Every name rankModels returns for a job with only the fal key in the bag. */
const namesFor = (job: Job) => rankModels(CAPABILITY_MAP, job, keys('fal')).map(r => r.model.name);

/** The manifestIds of the entries added by this card. */
const NEW_MANIFEST_IDS = [
    'fal-flux-3-max',
    'fal-minimax-h3-max',
    'fal-minimax-h3-max-turbo',
    'fal-minimax-h3-max-ref',
    'fal-minimax-h3-max-extend',
    'fal-minimax-h3-max-relight',
    'fal-minimax-h3-max-camera',
    'fal-minimax-h3-max-3d',
] as const;

describe('capability map: FLUX 3 Max + H3 Max reach the shot model picker', () => {
    it('image-to-video offers FLUX 3 Max and MiniMax H3 Max for a fal key', () => {
        const names = namesFor('image-to-video');
        expect(names).toContain('FLUX 3 Max');
        expect(names).toContain('MiniMax H3 Max');
    });

    it('text-to-video offers FLUX 3 Max and MiniMax H3 Max for a fal key', () => {
        const names = namesFor('text-to-video');
        expect(names).toContain('FLUX 3 Max');
        expect(names).toContain('MiniMax H3 Max');
    });

    it('first-last-frame offers FLUX 3 Max and MiniMax H3 Max for a fal key', () => {
        const names = namesFor('first-last-frame');
        expect(names).toContain('FLUX 3 Max');
        expect(names).toContain('MiniMax H3 Max');
    });

    it('the H3 Max extras reached their tools (extend, video-to-video, relight-ish)', () => {
        expect(namesFor('extend')).toContain('MiniMax H3 Max Extend');
        // relight advertises the video-to-video vocabulary; 3d-to-video too.
        const v2v = namesFor('video-to-video');
        expect(v2v).toContain('MiniMax H3 Max 3D to Video');
        expect(v2v).toContain('MiniMax H3 Max Relight');
    });

    it('every entry added by this card has a real manifest in the bridge registry', () => {
        for (const id of NEW_MANIFEST_IDS) {
            const entry = CAPABILITY_MAP.find(m => m.manifestId === id);
            expect(entry, `capability-map entry missing for ${id}`).toBeTruthy();
            // Identity by id: the manifest must exist in the bridge registry...
            expect(getProviderById(id), `no bridge manifest registered for ${id}`).toBeTruthy();
            // ...and the entry's modelId must match one of that manifest's models.
            const manifest = getProviderById(id)!;
            expect(manifest.models.map(m => m.id)).toContain(entry!.modelId);
        }
    });

    it('the new entries each carry at least one job and a source (no fact without a source)', () => {
        for (const id of NEW_MANIFEST_IDS) {
            const entry = CAPABILITY_MAP.find(m => m.manifestId === id)!;
            expect(entry.jobs.length, `${id} has no jobs`).toBeGreaterThan(0);
            expect(entry.sources.length, `${id} has no sources`).toBeGreaterThan(0);
            expect(entry.keyNeeded).toBe('fal');
        }
    });

    it('FLUX 3 Max exposes 720p/1080p only and the 5-20s window (house law: no silent downscale)', () => {
        const spec = modelsForJob(CAPABILITY_MAP, 'text-to-video')
            .find(x => x.model.name === 'FLUX 3 Max')!.spec;
        expect(spec.resolutions).toEqual(['720p', '1080p']);
        expect(spec.minSec).toBe(5);
        expect(spec.maxSec).toBe(20);
    });
});

// Card t_9cfa1823: the two remaining H3 Max endpoints (recast + lip-sync) were
// missing. They are reachable in the picker via their existing routers (perf
// transfer / lipsync) — recast's engine logic moved into a real Bridge
// manifest (manifests/fal-minimax-h3-max-recast.ts, t_7cfc255d) so the GRID
// price lookup can find it; lip-sync still hand-rolls its own fal queue calls.
// So the guard is: the capability-map rows exist and are reachable by job,
// and each router's execute() reaches the real fal endpoint and body.
describe('capability map: H3 Max recast + lip-sync reach their existing routers', () => {
    const ROUTER_ENTRIES = [
        { id: 'perf-transfer-router:minimax-h3-max-recast', name: 'MiniMax H3 Max Recast', job: 'video-to-video' },
        { id: 'lipsync-router:minimax-h3-max-lipsync', name: 'MiniMax H3 Max Lip Sync', job: 'lipsync' },
    ] as const;

    it('both rows exist in the map, carry a job + source, and need the fal key', () => {
        for (const { id, job } of ROUTER_ENTRIES) {
            const entry = CAPABILITY_MAP.find(m => m.manifestId === id);
            expect(entry, `capability-map entry missing for ${id}`).toBeTruthy();
            expect(entry!.jobs.length, `${id} has no jobs`).toBeGreaterThan(0);
            expect(entry!.jobs.some(j => j.job === job), `${id} missing job ${job}`).toBe(true);
            expect(entry!.sources.length, `${id} has no sources`).toBeGreaterThan(0);
            expect(entry!.keyNeeded).toBe('fal');
        }
    });

    it('each row is reachable by its job for a fal key', () => {
        for (const { name, job } of ROUTER_ENTRIES) {
            expect(namesFor(job as Job)).toContain(name);
        }
    });

    it('records the vendor API inputs the router does not send (no hidden defaults)', () => {
        const recast = CAPABILITY_MAP.find(m => m.manifestId === 'perf-transfer-router:minimax-h3-max-recast')!;
        const recastExtras = recast.jobs.flatMap(j => j.extras ?? []);
        expect(recastExtras).toContain('enhance_realism');
        expect(recastExtras).toContain('seed');

        const lipsync = CAPABILITY_MAP.find(m => m.manifestId === 'lipsync-router:minimax-h3-max-lipsync')!;
        const lipsyncExtras = lipsync.jobs.flatMap(j => j.extras ?? []);
        expect(lipsyncExtras).toContain('enable_transcription');
    });
});

// ─── Request mapping (fake fetch, no network, no keys) ───

/** Stub global.fetch, capture the calls, and return a fal-queue-shaped reply. */
function stubFalQueue() {
    const calls: Array<{ url: string; method?: string; body?: unknown; headers: Record<string, string> }> = [];
    const fake = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        let body: unknown;
        if (typeof init?.body === 'string') body = JSON.parse(init.body);
        calls.push({
            url,
            method: init?.method,
            body,
            headers: (init?.headers ?? {}) as Record<string, string>,
        });
        // submit → a request id; status → COMPLETED; result → a video URL.
        if (url.endsWith('/status')) {
            return new Response(JSON.stringify({ status: 'COMPLETED' }), { status: 200 });
        }
        if (/\/requests\/[^/]+$/.test(url)) {
            return new Response(JSON.stringify({ video: { url: 'https://cdn.example/out.mp4' } }), { status: 200 });
        }
        return new Response(JSON.stringify({ request_id: 'req-1' }), { status: 200 });
    });
    vi.stubGlobal('fetch', fake);
    return calls;
}

describe('H3 Max routers map a request onto the real fal endpoint + body', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('lip-sync: image + audio → queue.fal.run/minimax/h3-max/lip-sync/image-to-video', async () => {
        // The router loads the Bridge with a dynamic import — load it first, so the fake clock below only has the
        // Bridge's own poll waits to advance (the import is real I/O the fake clock can't speed up).
        await import('@/lib/studio-bridge/routing');
        // pollUntilDone sleeps intervalMs (5s) before its first status fetch.
        vi.useFakeTimers();
        const calls = stubFalQueue();
        const bag = { FAL_KEY: 'test-key' };

        const pending = routeLipsync(
            // SOUND-GRID: MiniMax has no logged real run, so best available never picks it — it is named (picked = runs).
            { capability: 'audio-to-lipsync', audioUrl: 'https://cdn.example/v.mp3', imageUrl: 'https://cdn.example/p.png', resolution: '1080p', duration: 12, preferredProvider: 'minimax-h3-max-lipsync' },
            bag,
        );
        await vi.advanceTimersByTimeAsync(6000);
        const res = await pending;

        const submit = calls[0];
        expect(submit.url).toBe('https://queue.fal.run/minimax/h3-max/lip-sync/image-to-video');
        expect(submit.method).toBe('POST');
        expect(submit.headers.Authorization).toBe('Key test-key');
        expect(submit.body).toMatchObject({
            image_url: 'https://cdn.example/p.png',
            audio_url: 'https://cdn.example/v.mp3',
            resolution: '1080P',
            enable_safety_checker: true,
        });
        // 1080P rate = $0.16/s.
        expect(res.cellId).toBe('lipsync-router:minimax-h3-max-lipsync|minimax/h3-max/lip-sync/image-to-video');
        expect(res.videoUrl).toBe('https://cdn.example/out.mp4');
        expect(res.cost).toBeCloseTo(1.92, 6); // 12 s (the voice's real length) × $0.16/s at 1080p
    });

    it('recast: source video + reference photo → fal-ai/client queue.submit(minimax/h3-max/recast)', async () => {
        const queue = {
            submit: vi.fn(async () => ({
                request_id: 'req-recast-1',
                status_url: 'https://queue.fal.run/minimax/h3-max/recast/requests/req-recast-1/status',
                response_url: 'https://queue.fal.run/minimax/h3-max/recast/requests/req-recast-1',
            })),
            status: vi.fn(async () => ({ status: 'COMPLETED' })),
            result: vi.fn(async () => ({ data: { video: { url: 'https://cdn.example/out.mp4' } } })),
            cancel: vi.fn(),
        };
        falCreateClient.mockReturnValue({ queue });
        const bag = { FAL_KEY: 'test-key' };

        const res = await routePerfTransfer(
            {
                cell: 'fal-minimax-h3-max-recast|minimax-h3-max-recast', // VIDEO-GRID: the card's cell rides the run
                drivingVideoUrl: 'https://cdn.example/src.mp4',
                characterImageUrl: 'https://cdn.example/new.png',
                prompt: 'recast the lead',
                resolution: '1080p',
                duration: 8,
            },
            bag,
        );

        expect(falCreateClient).toHaveBeenCalledWith({ credentials: 'test-key' });
        expect(queue.submit).toHaveBeenCalledWith('minimax/h3-max/recast', {
            input: expect.objectContaining({
                video_url: 'https://cdn.example/src.mp4',
                reference_image_urls: ['https://cdn.example/new.png'],
                resolution: '1080P',
                enable_safety_checker: true,
                prompt: 'recast the lead',
            }),
            method: 'post',
        });
        // 1080P rate = $0.45/s.
        expect(res.cell).toBe('fal-minimax-h3-max-recast|minimax-h3-max-recast');
        expect(res.providerId).toBe('fal-minimax-h3-max-recast');
        expect(res.cost).toBe(3.6);
    });
});
