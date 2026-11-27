/* Paid re-test 2026-11-11 guards: H-RUN-104 (fal clip sent inline; LTX-2 19B offered for restyle) and H-RUN-105
   (Aleph 2.0 card said the wrong size). */
import { describe, it, expect } from 'vitest';
import { hostClipOnFal } from '@/lib/studio-bridge/routing';
import { FAL_MINIMAX_H3_MAX_3D_MANIFEST } from '@/lib/studio-bridge/manifests/fal-minimax-h3-max-extras';
import { runwayManifest } from '@/lib/studio-bridge/manifests/runway';
import { falLtxManifest } from '@/lib/studio-bridge/manifests/fal-ltx';
import { engineRows, engineListText } from '@/lib/assistant-director/ad-tool-engines';
import { pixelSize } from '@/lib/studio-bridge/pixel-table';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const ctx = { keyBag: new Set(['falKey', 'runwayKey', 'higgsfieldKey']), gpuReachable: false, today: '2026-11-11' };
const v2v = (sourceVideo: string) => ({ type: 'video', capability: 'video-to-video', prompt: 'x', sourceVideo }) as unknown as GenerationRequest;

describe('H-RUN-104a: a fal door gets the source clip as a web link, never inline', () => {
    it('MiniMax H3 Max 3D to Video: data: clip → uploaded on the fal key → the link is what the body carries', async () => {
        const sent: string[] = [];
        const up = async (d: string, key: string, name: string) => { sent.push(`${key}:${name}:${d.slice(0, 15)}`); return 'https://v3b.fal.media/files/clip.mp4'; };
        const req = await hostClipOnFal(FAL_MINIMAX_H3_MAX_3D_MANIFEST, v2v('data:video/mp4;base64,AAAA'), 'fk', up);
        expect(sent).toEqual(['fk:source-clip.mp4:data:video/mp4;']);
        const body = FAL_MINIMAX_H3_MAX_3D_MANIFEST.requestTransformer(req).body as Record<string, unknown>;
        expect(body.video_url).toBe('https://v3b.fal.media/files/clip.mp4');
    });
    it('a link stays, a non-fal door is untouched, a blob: link is refused loudly', async () => {
        const never = async () => { throw new Error('no upload expected'); };
        expect((await hostClipOnFal(FAL_MINIMAX_H3_MAX_3D_MANIFEST, v2v('https://x/a.mp4'), 'fk', never) as { sourceVideo: string }).sourceVideo).toBe('https://x/a.mp4');
        expect((await hostClipOnFal(runwayManifest, v2v('data:video/mp4;base64,AAAA'), 'rk', never) as { sourceVideo: string }).sourceVideo).toMatch(/^data:/);
        await expect(hostClipOnFal(FAL_MINIMAX_H3_MAX_3D_MANIFEST, v2v('blob:http://x/1'), 'fk', never)).rejects.toThrow(/blob: link/);
    });
});

describe('H-RUN-104b: the AD\'s restyle list offers only engines changeClip can run', () => {
    it('readToolEngines "restyle": LTX-2 19B (owner 2026-11-11: a real fal restyle) and Aleph unmarked; a cell changeClip refuses stays marked', () => {
        const restyle = engineRows({ label: 'restyle', job: 'video-to-video' }, ctx as never);
        const by = (id: string) => restyle.find((r) => r.id === id);
        expect(by('runway|aleph2')?.notRestyle).toBeUndefined();
        expect(by('fal-ltx|ltx-2-19b')).toBeDefined();
        expect(by('fal-ltx|ltx-2-19b')?.notRestyle).toBeUndefined();
        const refused = restyle.filter((r) => r.notRestyle);
        expect(refused.length).toBeGreaterThan(0); // the mark still exists for engines changeClip refuses
        const text = engineListText({ label: 'restyle', job: 'video-to-video' }, restyle);
        expect(text).toMatch(new RegExp(`${refused[0].name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\n]*NOT a restyle engine`));
        expect(text).not.toMatch(/LTX-2 19B[^\n]*NOT a restyle engine/);
        expect(text).not.toMatch(/Aleph[^\n]*NOT a restyle engine/);
        const recast = engineRows({ label: 'recast', job: 'video-to-video', ability: 'performance-transfer' }, ctx as never);
        expect(recast.some((r) => r.id === 'fal-ltx|ltx-2-19b' && !r.notRestyle)).toBe(true);
    });
});

describe('LTX-2 19B restyle (owner 2026-11-11): source size + length, video_strength on the wire, one price', () => {
    const restyle = (model: string, mode = 'adhere_2') => ({ type: 'video', capability: 'video-to-video', prompt: 'watercolor', sourceVideo: 'https://v3b.fal.media/files/clip.mp4', duration: 5,
        providerOptions: { model, mode, sourceWidth: 1280, sourceHeight: 720, sourceSeconds: 4.84 } }) as unknown as GenerationRequest;
    it('full: 1280×720 · 121 frames → 112 MP × $0.0018 = $0.2016 (fal\'s own example); card = ledger', () => {
        const req = restyle('ltx-2-19b');
        const b = falLtxManifest.requestTransformer(req).body as Record<string, unknown>;
        expect(b.video_url).toBe('https://v3b.fal.media/files/clip.mp4');
        expect(b.video_size).toEqual({ width: 1280, height: 720 });
        expect(b.video_strength).toBe(0.6);
        expect(b.fps).toBe(25);
        expect(b.__falEndpoint).toBe('fal-ai/ltx-2-19b/video-to-video');
        const est = falLtxManifest.costEstimator!(req);
        expect(est.min).toBe(0.2016);
        expect(est.sizeText).toBe('1280×720');
        const res = falLtxManifest.responseTransformer({ video: { url: 'https://x/o.mp4' } }, req);
        expect(res.cost).toBe(est.min);
    });
    it('reimagine lets more change; distilled hits its own endpoint at $0.0008/MP', () => {
        expect((falLtxManifest.requestTransformer(restyle('ltx-2-19b', 'flex_2')).body as Record<string, unknown>).video_strength).toBe(0.3);
        const d = restyle('ltx-2-19b-distilled');
        expect((falLtxManifest.requestTransformer(d).body as Record<string, unknown>).__falEndpoint).toBe('fal-ai/ltx-2-19b/distilled/video-to-video');
        expect(falLtxManifest.costEstimator!(d).min).toBe(0.0896);
    });
    it('the AD restyle list offers LTX-2 19B (canRestyle)', () => {
        const rows = engineRows({ label: 'restyle', job: 'video-to-video' }, ctx as never);
        expect(rows.find((r) => r.id === 'fal-ltx|ltx-2-19b')?.notRestyle).toBeUndefined();
    });
});

describe('H-RUN-105: Aleph 2.0\'s card says the measured 1920×1080 before the click', () => {
    it('every size setting at 16:9 → 1920×1080 (measured; Runway publishes no output pixels)', () => {
        for (const s of ['480p', '720p', '1080p', '4k']) {
            const p = pixelSize('runway', 'aleph2', s, '16:9');
            expect(p && `${p.w}×${p.h}`).toBe('1920×1080');
            expect(p?.source).toBe('measured');
        }
    });
});
