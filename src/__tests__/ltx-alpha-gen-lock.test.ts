// @vitest-environment jsdom
/**
 * ltx-alpha-gen-api (owner 2026-11-27: "the best green screen I know so far is called Alpha Gen by LTX") — LOCKS.md row
 * "LTX ALPHA GEN".
 *   1. Both doors take their key from the user's key bag only (fal = falKey, LTX = ltxDirectKey), never process.env.
 *   2. The Matte card's default order: LTX Alpha Gen fal → LTX Alpha Gen direct → Bria → VEED; a pick is never switched.
 *   3. Both outputs are saved as Bin MediaKeys: the cut-out (the take) and its grayscale matte (`<key>:matte`).
 *   4. The export carries alpha: the ProRes 4444 cut-out IS the Professional file; the card plays a WebM alpha copy.
 *   + the maker's price (per second of input by short side) and LTX's own upload door.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GRID } from '@/lib/studio-bridge/grid';
import { toolEngines, JOB_FIRST_CHOICE } from '@/lib/studio-bridge/tool-engines';
import { falLtxAlphaGenManifest, alphaGenPrice } from '@/lib/studio-bridge/manifests/fal-ltx-alpha-gen';
import { ltxDirectAlphaGenManifest, ltxUpload } from '@/lib/studio-bridge/manifests/ltx-direct-alpha-gen';
import { seeThroughFiles, type SeeThroughDeps } from '@/components/vpb/ltx/matte-alpha';
import { MATTE_HANDLES } from '@/components/vpb/muybridge-connect';

const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const ctx = (keys: string[]) => ({ keyBag: new Set(keys), gpuReachable: false, today: '2026-11-27' });
const req = (o: Record<string, unknown>) => ({ type: 'video', capability: 'video-matte', prompt: '', sourceVideo: 'x', providerOptions: o }) as never;

describe('LTX Alpha Gen lock', () => {
    beforeEach(() => vi.resetModules());

    it('1. key bag only — fal key on the fal door, the LTX key on the LTX door, no process.env', async () => {
        expect(falLtxAlphaGenManifest.auth.clientField).toBe('falKey');
        expect(ltxDirectAlphaGenManifest.auth.clientField).toBe('ltxDirectKey');
        for (const f of ['lib/studio-bridge/manifests/fal-ltx-alpha-gen.ts', 'lib/studio-bridge/manifests/ltx-direct-alpha-gen.ts']) {
            expect(src(f)).not.toMatch(/process\.env/);
        }
        // LTX's own upload door (docs.ltx.io create-upload): the passed key, PUT with the maker's required headers.
        const calls: Array<[string, RequestInit | undefined]> = [];
        const fake = (async (url: string, init?: RequestInit) => {
            calls.push([url, init]);
            if (url.startsWith('data:')) return new Response(new Blob(['clip'], { type: 'video/mp4' }));
            if (url.endsWith('/v1/upload')) return Response.json({ upload_url: 'https://up.example/x', storage_uri: 'ltx://abc', required_headers: { 'x-goog-if-generation-match': '0' } });
            return new Response(null, { status: 200 });
        }) as typeof fetch;
        expect(await ltxUpload('data:video/mp4;base64,Y2xpcA==', 'user-ltx-key', fake)).toBe('ltx://abc');
        expect((calls[1][1]!.headers as Record<string, string>).Authorization).toBe('Bearer user-ltx-key');
        expect(calls[2][1]).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'x-goog-if-generation-match': '0' } });
    });

    it('one grid row "LTX Alpha Gen", two doors (fal.ai + LTX), both job video-matte', () => {
        const row = GRID.find(r => r.name === 'LTX Alpha Gen');
        expect(row?.cells.map(c => c.door.manifestId).sort()).toEqual(['fal-ltx-alpha-gen', 'ltx-direct-alpha-gen']);
        for (const c of row!.cells) expect(c.jobs).toContain('video-matte');
    });

    it('the maker\'s price: per second of input by its shorter side ($0.10 ≤1080 · $0.25 ≤1440 · $1.00 ≤2160)', () => {
        expect(alphaGenPrice(req({ durationSec: 5, sourceWidth: 1920, sourceHeight: 1080 })).cost).toBeCloseTo(0.50, 4);
        expect(alphaGenPrice(req({ durationSec: 5, sourceWidth: 1280, sourceHeight: 720 })).cost).toBeCloseTo(0.50, 4);
        expect(alphaGenPrice(req({ durationSec: 5, sourceWidth: 2560, sourceHeight: 1440 })).cost).toBeCloseTo(1.25, 4);
        expect(alphaGenPrice(req({ durationSec: 5, sourceWidth: 2160, sourceHeight: 3840 })).cost).toBeCloseTo(5.00, 4);
        expect(ltxDirectAlphaGenManifest.costEstimator!(req({ durationSec: 4.2, sourceWidth: 1920, sourceHeight: 1080 })).min).toBeCloseTo(0.50, 4);
    });

    it('2. default order: fal Alpha Gen → LTX direct Alpha Gen → Bria → VEED; an unusable door never jumps the queue', () => {
        expect(JOB_FIRST_CHOICE['video-matte']).toEqual(['fal-ltx-alpha-gen', 'ltx-direct-alpha-gen', 'fal-bria-video-matte', 'fal-veed-video-matte']);
        const both = toolEngines('video-matte', ctx(['falKey', 'ltxDirectKey'])).map(e => e.manifestId);
        expect(both.slice(0, 4)).toEqual(['fal-ltx-alpha-gen', 'ltx-direct-alpha-gen', 'fal-bria-video-matte', 'fal-veed-video-matte']);
        const falOnly = toolEngines('video-matte', ctx(['falKey']));
        expect(falOnly[0].manifestId).toBe('fal-ltx-alpha-gen');
        expect(falOnly.filter(e => e.truth.usable).map(e => e.manifestId)).not.toContain('ltx-direct-alpha-gen');
        const ltxOnly = toolEngines('video-matte', ctx(['ltxDirectKey']));
        expect(ltxOnly[0].manifestId).toBe('ltx-direct-alpha-gen');
    });

    it('2b. a card with no pick runs on the default (and shows it); a director\'s pick is never switched', async () => {
        const run = vi.fn(async (a: { door: string }) => ({ mediaKey: `finishing:video-matte:${a.door}:1`, priceQuoted: 0.5 }));
        vi.doMock('@/lib/studio-bridge/finishing-tool', async (orig) => ({ ...(await orig<object>()), runFinishingTool: run }));
        const { runMatteCard } = await import('@/components/vpb/ltx/matte-card-run');
        const go = async (data: Record<string, unknown>) => {
            const updates: Record<string, unknown>[] = [];
            const nodes = [{ id: 'imp', data: { mediaKey: 'clip:1' } }, { id: 'matte-1', data }];
            await runMatteCard('matte-1', {
                getNodes: () => nodes, getEdges: () => [{ source: 'imp', target: 'matte-1', targetHandle: MATTE_HANDLES.clipIn }],
                updateCardData: (_id, p) => updates.push(p), clipFactsOfKey: () => ({}),
                defaultEngine: () => ({ manifestId: 'fal-ltx-alpha-gen', modelId: 'ltx-alpha-gen' }),
                seeThrough: async (k) => ({ previewKey: `${k}:webm-alpha`, masterKey: k }),
            });
            return updates;
        };
        const u1 = await go({});
        expect(u1[0]).toEqual({ engine: { manifestId: 'fal-ltx-alpha-gen', modelId: 'ltx-alpha-gen' } });
        expect(run.mock.calls[0][0]).toMatchObject({ door: 'fal-ltx-alpha-gen', modelId: 'ltx-alpha-gen' });
        expect(u1.at(-1)).toMatchObject({ previewMediaKey: 'finishing:video-matte:fal-ltx-alpha-gen:1:webm-alpha' });
        await go({ engine: { manifestId: 'fal-bria-video-matte', modelId: 'bria-video-matte' } });
        expect(run.mock.calls[1][0]).toMatchObject({ door: 'fal-bria-video-matte' });
        vi.doUnmock('@/lib/studio-bridge/finishing-tool');
    });

    it('3. both outputs are saved as MediaKeys — the cut-out (the take) and the grayscale matte beside it', async () => {
        const raw = { cutout_video: { url: 'https://cdn/cut.mov' }, matte_video: { url: 'https://cdn/matte.mp4' } };
        const r = falLtxAlphaGenManifest.responseTransformer(raw, req({ durationSec: 5 }));
        expect(r).toMatchObject({ outputUrl: 'https://cdn/cut.mov', metadata: { matteUrl: 'https://cdn/matte.mp4' } });
        const d = ltxDirectAlphaGenManifest.responseTransformer({ cutout_video_url: 'https://l/cut.mov', matte_video_url: 'https://l/m.mp4' }, req({}));
        expect(d).toMatchObject({ outputUrl: 'https://l/cut.mov', metadata: { matteUrl: 'https://l/m.mp4' } });
        expect(() => falLtxAlphaGenManifest.responseTransformer({ cutout_video: { url: 'x' } }, req({}))).toThrow(/no matte video/);

        const putMediaToBin = vi.fn(async () => 'ba');
        vi.doMock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fal-test-key-0000000000' }) }));
        vi.doMock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x'], { type: 'video/mp4' }) }));
        vi.doMock('@/lib/bin-media', () => ({ putMediaToBin }));
        vi.doMock('@/lib/studio-bridge/key-access', () => ({ runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
        vi.doMock('@/lib/studio-bridge/run-bridge-job', () => ({ runBridgeJob: vi.fn(async () => ({ ...r, jobId: 'j1' })) }));
        const realFetch = global.fetch;
        global.fetch = vi.fn(async () => ({ ok: true, blob: async () => new Blob(['y']) })) as unknown as typeof fetch;
        try {
            const { runFinishingTool } = await import('@/lib/studio-bridge/finishing-tool');
            const out = await runFinishingTool({ job: 'video-matte', door: 'fal-ltx-alpha-gen', modelId: 'ltx-alpha-gen', inputMediaKey: 'clip:1' });
            expect(out.matteKey).toBe(`${out.mediaKey}:matte`);
            const keys = putMediaToBin.mock.calls.map(c => (c as unknown as [Blob, { mediaKey: string }])[1].mediaKey);
            expect(keys).toEqual([out.matteKey, out.mediaKey]);
            for (const k of keys) expect(k).not.toMatch(/^(blob:|data:)/);
        } finally {
            global.fetch = realFetch;
        }
    });

    it('4. the export carries alpha: the ProRes 4444 cut-out stays the Professional file, a WebM alpha copy plays', async () => {
        const prores = new Uint8Array(200);
        [...'stsd'].forEach((ch, i) => { prores[10 + i] = ch.charCodeAt(0); });
        [...'ap4h'].forEach((ch, i) => { prores[26 + i] = ch.charCodeAt(0); });
        prores[10 + 12 + 83] = 32;
        const saved: string[] = [];
        const deps: SeeThroughDeps = {
            read: async (k) => (k === 'cut' ? new Blob([prores as BlobPart]) : null),
            convert: async () => new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0x53, 0xc0, 0x81, 0x01]),
            save: async (_b, k) => { saved.push(k); },
        };
        // merge-over (owner 2026-11-27): with no source clip + matte to build from, a ProRes is NEVER decoded in the
        // browser — a plain refusal (the playable copy is made from source + matte, cutout-as-take-lock 2).
        await expect(seeThroughFiles('cut', deps)).rejects.toThrow(/never decoded here/);
        expect(saved).toEqual([]);
        // The card shows the playable copy, never the ProRes file.
        expect(src('components/vpb/MuybridgeMatteNode.tsx')).toMatch(/mediaKey: d\.previewMediaKey \?\? d\.resultMediaKey/);
    });

    it('credits Lightricks for Alpha Gen', () => {
        expect(src('lib/credits.ts')).toMatch(/LTX Alpha Gen/);
    });
});
