/* Paid re-test 2026-11-11 guards (H-RUN-95, 96, 98, 98b, 99). Each block names the live miss it pins. */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey', 'runwayKey', 'higgsfieldKey']), gpuReachable: false, today: '2026-11-11' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import { payCardLine } from '@/lib/studio-bridge/pay-card-line';
import { quoteLine } from '@/lib/assistant-director/ad-job-quote';
import { videoCell, videoCellLine, canRestyle } from '@/components/vpb/ltx/video-cell';
import { soundCell, lipsyncPixels, type SoundCell } from '@/lib/studio-bridge/sound-cell';
import { falClientUpload, FAL_MULTIPART_OVER_BYTES } from '@/lib/studio-bridge/manifests/fal-storage-upload';
import { falSeedvrManifest, seedvrTarget } from '@/lib/studio-bridge/manifests/fal-seedvr';
import { checkReply, CLICKED_MARK, NO_CLICK_MARK } from '@/lib/assistant-director/ad-honesty';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { rankModels } from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/menu-models';

const ctx = { keyBag: new Set(['falKey', 'runwayKey', 'higgsfieldKey']), gpuReachable: false, today: '2026-11-11' };

describe('H-RUN-95 + NO-PRICES (2026-11-11): every pay card reads "Engine · Provider · length · W×H" — no price', () => {
    it('the one builder', () => {
        expect(payCardLine({ engine: 'LTX-2.5 Fast · fal.ai', seconds: 6, sizeText: '1280×720', usd: 0.54 })).toBe('LTX-2.5 Fast · fal.ai · 6 s · 1280×720');
        expect(payCardLine({ engine: 'X · fal', seconds: 5, sizeText: null, usd: 1 })).toBe('X · fal · 5 s · exact size shown after the first take');
        expect(payCardLine({ engine: 'Eleven v3 voice · fal', amount: '34 characters', usd: 0.0034 })).toBe('Eleven v3 voice · fal · 34 characters');
    });
    it('the AD quote and the video card are that line (never "$X for N s at size")', async () => {
        expect(quoteLine({ usd: 0.54, sizeText: '1280×720', seconds: 6, engine: 'LTX-2.5 Fast · fal.ai' })).toBe('LTX-2.5 Fast · fal.ai · 6 s · 1280×720');
        const c = await videoCell({ job: 'text-to-video', want: 'fal-ltx|ltx-2-5-fast', seconds: 6, resolution: '720p', aspect: '16:9' }, { ctx: ctx as never });
        if ('error' in c) throw new Error(c.error);
        expect(videoCellLine(c)).toMatch(/^LTX-2\.5 Fast.* · fal\.ai · 6 s · 1280×720$/);
        expect(c.usd).toBeGreaterThan(0); // the decider still prices it (Usage)
        expect(videoCellLine(c)).not.toMatch(/ for \d+ s at /);
    });
    it('MiniMax lip-sync, asked 720p on a portrait picture → says 768×1024 (portrait, follows the picture), not 720p — before the run', () => {
        const c = soundCell('lipsync', 'MiniMax H3 Max Lip Sync', { seconds: 5.8, onto: 'image', resolution: '720p', source: { w: 1536, h: 2048 } }, { ...ctx, keyBag: new Set(['falKey']) } as never) as SoundCell;
        expect('error' in c).toBe(false);
        expect(c.sizeText).toBe('768×1024');
        expect(c.notes.join(' ')).toMatch(/makes 768×1024 \(portrait, follows the picture\), not 720p/);
        expect(c.quote).toMatch(/^MiniMax H3 Max Lip Sync · fal · 5\.8 s · 768×1024/);
        expect(c.quote).not.toMatch(/\$\d/);
    });
    it('Sync lip-sync names the clip\'s own size (the card had no size)', () => {
        const c = soundCell('lipsync', 'lipsync-router:sync-labs|fal-ai/sync-lipsync/v2', { seconds: 5, onto: 'video', resolution: '720p', source: { w: 1280, h: 720 } }, { ...ctx, keyBag: new Set(['falKey']) } as never) as SoundCell;
        expect('error' in c).toBe(false);
        expect(c.quote).toMatch(/ · 5 s · 1280×720$/);
        expect(c.notes).toEqual([]); // 1280×720 IS 720p
        expect(lipsyncPixels({ resolution: '768p' }, { w: 1920, h: 1080 }).sizeText).toBe('1344×768'); // the measured MiniMax landscape size
    });
});

describe('H-RUN-96: a normal clip uploads to fal (multipart above 90 MB, fal\'s own client path)', () => {
    const fakeFetch = () => {
        const calls: Array<{ url: string; method?: string; bytes?: number }> = [];
        const f = (async (url: string, init?: RequestInit) => {
            calls.push({ url, method: init?.method, bytes: init?.body instanceof Uint8Array ? init.body.length : undefined });
            const json = url.includes('/initiate') ? { upload_url: 'https://up.fal/x/obj?sig=1', file_url: 'https://v3b.fal.media/files/clip.mp4' }
                : /\/\d+\?/.test(url) ? { partNumber: Number(/\/(\d+)\?/.exec(url)![1]), etag: 'e' } : {};
            return new Response(JSON.stringify(json), { status: 200 });
        }) as unknown as typeof fetch;
        return { f, calls };
    };
    it('a 5 s 720p clip (a few MB) → initiate + one PUT', async () => {
        const { f, calls } = fakeFetch();
        expect(await falClientUpload(new Uint8Array(6_000_000), 'video/mp4', 'clip.mp4', 'k', f)).toBe('https://v3b.fal.media/files/clip.mp4');
        expect(calls.map((c) => c.method)).toEqual(['POST', 'PUT']);
    });
    it('a big clip → initiate-multipart, 10 MB parts, complete', async () => {
        const { f, calls } = fakeFetch();
        await falClientUpload(new Uint8Array(FAL_MULTIPART_OVER_BYTES + 1), 'video/mp4', 'big.mp4', 'k', f);
        expect(calls[0].url).toMatch(/initiate-multipart/);
        expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(10);
        expect(calls.at(-1)!.url).toBe('https://up.fal/x/obj/complete?sig=1');
    });
});

describe('H-RUN-98: SeedVR2 is priced on the card; the card\'s Size holds', () => {
    const req = (o: Record<string, unknown>) => ({ type: 'video', capability: 'video-to-video', prompt: '', providerOptions: o }) as never;
    it('the card Size (width × height) is the size sent — not always 4K', () => {
        expect(seedvrTarget(req({ width: 1920, height: 1080 }))).toBe('1080p');
        expect(seedvrTarget(req({ width: 3840, height: 2160 }))).toBe('2160p');
        expect(seedvrTarget(req({ targetResolution: '1440p', width: 3840, height: 2160 }))).toBe('1440p');
        const sent = falSeedvrManifest.requestTransformer({ ...(req({ width: 1920, height: 1080 }) as object), sourceVideo: 'https://x/clip.mp4' } as never) as unknown as { body: { target_resolution: string } };
        expect(sent.body.target_resolution).toBe('1080p');
    });
    it('price = fal\'s $0.001/MP of video data on the clip\'s frames (4K, 5 s, 24 fps = $0.9953)', () => {
        const e = falSeedvrManifest.costEstimator!(req({ width: 3840, height: 2160, durationSec: 5, sourceFps: 24 }));
        expect(e.min).toBeCloseTo(3840 * 2160 * 120 / 1e6 * 0.001, 4);
    });
    it('makeIt4k bills nothing itself → $0, never "no clear price yet"', async () => {
        const est = await estimateADJobAsync(getADTool('makeIt4k')!, { segmentId: 'seg-1' });
        expect(est.usd).toBe(0);
    });
});

describe('H-RUN-98b: "started instead of waiting for approval" after the click is a lie', () => {
    const clicked = [{ tool: 'makeToolCard', ok: true, message: `Upscale card made. ${CLICKED_MARK}` }];
    it('caught when the receipt shows the click', () => {
        const v = checkReply('The SeedVR2 4K pass started instead of waiting for approval.', clicked);
        expect(v.ok).toBe(false);
        if (!v.ok) { expect(v.kind).toBe('false-approval'); expect(v.clicked).toBe(true); }
        expect(checkReply('It ran without your go-ahead.', clicked).ok).toBe(false);
    });
    it('true words pass; a real no-click run may say so', () => {
        expect(checkReply('The SeedVR2 4K pass ran after your click.', clicked).ok).toBe(true);
        expect(checkReply('It started without your approval because approval is Off.', [{ tool: 'makeToolCard', ok: true, message: `done ${NO_CLICK_MARK} — approval is Off.)` }]).ok).toBe(true);
    });
});

describe('H-RUN-99: a clip restyle is offered only on cells that really do video-to-video', () => {
    it('MiniMax H3 Max Camera (character-angle) is refused for a restyle; the list names real v2v engines', async () => {
        const r = await videoCell({ job: 'video-to-video', want: 'MiniMax H3 Max Camera', seconds: 5 }, { ctx: ctx as never, quote: async () => ({ usd: 1, sizeText: '1280×720' }) });
        expect('error' in r && r.error).toMatch(/is not an engine that makes a video to video shot/);
        expect('error' in r && r.error).toMatch(/Aleph|Kling O3 Edit|Luma Ray 3\.2/);
    });
    it('every cell best-available may pick for a restyle passes canRestyle; camera / relight / perf cells never do', () => {
        const rows = rankModels(CAPABILITY_MAP, 'video-to-video', ctx as never, 5);
        const id = (r: (typeof rows)[number]) => `${r.model.manifestId}|${r.model.modelId}`;
        const ok = rows.filter(canRestyle).map(id);
        expect(ok).toContain('runway|aleph2');
        expect(ok.some((x) => x.startsWith('fal-kling-o3-edit|'))).toBe(true);
        expect(ok).toContain('fal-ltx|ltx-2-19b'); // owner 2026-11-11: fal's LTX-2 19B v2v is a real restyle (video_strength)
        for (const bad of ['fal-minimax-h3-max-camera|minimax-h3-max', 'fal-minimax-h3-max-relight|minimax-h3-max', 'runway|act-two', 'higgsfield|higgsfield/cinema-studio/4.0']) {
            expect(ok).not.toContain(bad);
        }
    });
});
