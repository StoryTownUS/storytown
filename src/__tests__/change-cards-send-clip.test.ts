// @vitest-environment jsdom
/* CHANGE-CARDS-SEND-CLIP (live 2026-12-08, shot 1A Take 1, Restyle on Aleph 2.0 · Runway): the take went out as a
   blob: address → Runway "Provide an HTTPS URL". Locks (no paid calls — fetch, the decider and the host are mocked):
   every Change it card that sends a clip turns a blob:/MediaKey take into bytes (performance-actions toReadableMedia),
   Runway's submit hosts a data: clip on a signed https link (host-frame hostMedia), and a failing read / host is loud
   with nothing sent to the engine. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const CELL = { pick: 'runway|aleph2', bridgeId: 'runway', modelId: 'aleph2', run: { manifestId: 'runway', modelId: 'aleph2' },
    words: 'Aleph 2.0 · Runway', named: true, local: false, send: { seconds: 5, aspect: '16:9' } };
vi.mock('@/components/vpb/ltx/video-cell', () => ({ videoCell: async () => CELL, ranAnotherCell: () => '' }));
vi.mock('@/components/vpb/ltx/clip-ai', () => ({ probeMedia: async () => ({ duration: 5 }) }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => ({}) }));
vi.mock('@/lib/fetchAI', () => ({ recordUsageFromResponse: () => {} }));
const bell = vi.fn();
vi.mock('@/stores/error-log-store', () => ({ bell: (...a: unknown[]) => bell(...a) }));
const getMedia = vi.fn();
vi.mock('@/lib/media-store', () => ({ getMedia: (k: string) => getMedia(k) }));
const hostMedia = vi.fn();
vi.mock('@/lib/ai/host-frame', () => ({ hostMedia: (v: string) => hostMedia(v) }));

const BLOB = 'blob:http://localhost:3000/take-1';
let posts: Array<{ url: string; body: Record<string, unknown> }>;

beforeEach(() => {
    posts = []; bell.mockReset(); getMedia.mockReset(); hostMedia.mockReset();
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        if (url.startsWith('blob:')) return { blob: async () => new Blob(['clip'], { type: 'video/mp4' }) } as Response;
        posts.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
        return Response.json({ videoUrl: 'https://out.example/made.mp4', cell: CELL.pick });
    }));
});

async function run(key: string, imageUrl: string, params: Record<string, unknown> = {}) {
    const { runModifier } = await import('@/components/vpb/run-modifier');
    return runModifier({ key, runState: 'byok' } as never, { imageUrl } as never, { prompt: 'make it night', cell: CELL.pick, ...params });
}

describe('every Change it card sends a clip the server can read — never a blob:', () => {
    for (const key of ['restyle', 'edit-video', 'replace-bg-video', 'relight', 'vfx']) {
        it(`${key}: a blob: take goes to /api/route-video as the clip's bytes (data:)`, async () => {
            await run(key, BLOB);
            const p = posts.find(x => x.url === '/api/route-video')!;
            expect(p.body.drivingVideo).toBe('data:video/mp4;base64,Y2xpcA==');
        });
    }
    it('restyle: a Bin MediaKey take is read from the Bin, an https clip passes as is', async () => {
        getMedia.mockResolvedValue(new Blob(['clip'], { type: 'video/mp4' }));
        await run('restyle', 'media-key-123');
        expect(getMedia).toHaveBeenCalledWith('media-key-123');
        expect(posts[0].body.drivingVideo).toMatch(/^data:video\/mp4;base64,/);
        posts = [];
        await run('restyle', 'https://cdn.example/take.mp4');
        expect(posts[0].body.drivingVideo).toBe('https://cdn.example/take.mp4');
    });
    it('restyle: a clip that can\'t be read = loud words + Bell, nothing posted', async () => {
        getMedia.mockResolvedValue(null);
        await expect(run('restyle', 'gone-key')).rejects.toThrow(/^Couldn't send the clip to Aleph 2.0 · Runway: .*Nothing was spent\.$/);
        expect(bell).toHaveBeenCalledWith(expect.stringMatching(/Couldn't send the clip/), 'error', undefined, 'change-card');
        expect(posts).toEqual([]);
    });
    it('replace-char + performance-reimagine: the perf door gets data:, never blob:', async () => {
        await run('replace-char', BLOB, { characterImageUrl: 'https://cdn.example/face.png' });
        await run('performance-reimagine', BLOB, { preferredProvider: CELL.pick });
        const perf = posts.filter(x => x.url === '/api/route-perf-transfer');
        expect(perf).toHaveLength(2);
        for (const p of perf) expect(p.body.drivingVideoUrl).toMatch(/^data:video\/mp4;base64,/);
    });
});

describe('Runway submit hosts a data: clip (host-frame hostMedia) — https only on the wire', () => {
    async function submit(body: Record<string, unknown>) {
        const { runwayManifest } = await import('@/lib/studio-bridge/manifests/runway');
        return runwayManifest.asyncLifecycle!.submit(body, 'k');
    }
    it('video_to_video videoUri and Act-Two reference.uri go out as the hosted https link', async () => {
        hostMedia.mockResolvedValue('https://signed.example/clip.mp4');
        const sent: Array<Record<string, unknown>> = [];
        vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body))); return Response.json({ id: 't1' }); }));
        await submit({ _endpoint: '/video_to_video', model: 'aleph2', videoUri: 'data:video/mp4;base64,Y2xpcA==' });
        await submit({ _endpoint: '/character_performance', model: 'act_two', reference: { type: 'video', uri: 'data:video/mp4;base64,Y2xpcA==' } });
        expect(sent[0].videoUri).toBe('https://signed.example/clip.mp4');
        expect(sent[1].reference).toEqual({ type: 'video', uri: 'https://signed.example/clip.mp4' });
    });
    it('a failing host = loud words, Runway never called', async () => {
        hostMedia.mockRejectedValue(new Error('Upload failed: bucket full'));
        const f = vi.fn();
        vi.stubGlobal('fetch', f);
        await expect(submit({ _endpoint: '/video_to_video', videoUri: 'data:video/mp4;base64,Y2xpcA==' }))
            .rejects.toThrow("Couldn't send the clip to Runway: Upload failed: bucket full. Nothing was spent.");
        expect(f).not.toHaveBeenCalled();
    });
});
