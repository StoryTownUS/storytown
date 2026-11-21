/* S25 size truth (live 2026-11-16, "QTD Test 4"): Storyboard Shot 1B on Kling v2.6 Pro from its 21:9 first frame
   (3168×1344, Nano Banana 2). The card said "16:9 — the closest shape Kling v2.6 Pro makes", the file came out 2208×936
   (21:9) and the after-check flagged it — Kling image-to-video has NO aspect_ratio (fal openapi): the shape follows the
   first frame. Pins: the card says so (21:9 + the picture's pixels), no aspect_ratio is sent, the after-check passes a
   21:9 file; a model whose i2v takes aspect_ratio still sends it; a clip id never reaches the director's words. */
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-16' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import { videoCell, pictureShape, type VideoCell } from '@/components/vpb/ltx/video-cell';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { i2vShapeFromImage, gridCellByMenuId } from '@/lib/studio-bridge/grid';
import { verifyLanding } from '@/lib/assistant-director/ad-executor';
import type { LandingReaders } from '@/lib/assistant-director/ad-landing-check';
import { plainClipNames, plainNamesNow, __setShotReader } from '@/lib/assistant-director/ad-plain-names';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const noQuote = { quote: async () => ({ usd: 1, sizeText: '1920×1080' }) } as never;
const ok = (a: Awaited<ReturnType<typeof videoCell>>): VideoCell => { if ('error' in a) throw new Error(a.error); return a; };
const KLING = 'fal-kling|kling-v2.6';
const PIC_1B = { w: 3168, h: 1344 };
const body = (manifestId: string, req: Record<string, unknown>) =>
    getProviderById(manifestId)!.requestTransformer!({ prompt: 'p', duration: 5, aspectRatio: '16:9', ...req } as unknown as GenerationRequest).body as Record<string, unknown>;

describe('the shape follows the first frame (models whose i2v has no aspect_ratio)', () => {
    it('grid flags, filled from the fal schemas', () => {
        for (const [m, id] of [['fal-kling', 'kling-v2.6'], ['fal-kling-v3', 'kling-v3.0-pro'], ['fal-kling-v4', 'kling-v4'], ['fal-minimax-h3', 'minimax-h3'],
            ['fal-minimax-h3-max', 'minimax-h3-max'], ['fal-minimax-h3-max-turbo', 'minimax-h3-max-turbo'], ['fal-grok-video', 'grok-imagine-1.5'], ['fal-seedance-2.5', 'seedance-2.5']]) {
            expect(i2vShapeFromImage(m, getProviderById(m)?.models.find((x) => x.id === id || m === 'fal-kling-v4')?.id), m).toBe(true);
        }
        for (const [m, id] of [['fal-wan3', 'wan-3.0'], ['fal-seedance', 'seedance-2.0'], ['fal-veo31', 'veo-3.1'], ['fal-ltx', 'ltx-2-5-fast'], ['fal-ltx', 'ltx-2-5-pro']]) {
            expect(i2vShapeFromImage(m, id), m).toBe(false);
        }
        expect(gridCellByMenuId(KLING)?.i2vShapeFromImage).toBe(true);
    });

    it('Kling v2.6 Pro i2v + a 21:9 first frame: the card says the shape follows the first frame (21:9), never 16:9', async () => {
        expect(pictureShape(3168, 1344)).toBe('21:9');
        const c = ok(await videoCell({ job: 'image-to-video', want: KLING, seconds: 5, aspect: '2.39:1', startPicture: true, startPictureSize: PIC_1B }, noQuote));
        const words = c.notes.join(' ');
        expect(words).toContain("Shape follows the first frame: 21:9 (the shot's picture is 3168×1344).");
        expect(words).not.toMatch(/closest shape|16:9/);
        expect(c.send.aspect).toBe('21:9');
        expect(c.send.followsFrame).toBe('21:9');
        expect(c.sizeText).toBeNull();   // the pixels follow the picture — never the quote's 16:9 guess
    });

    it('no aspect_ratio is sent with a first frame (Kling v2.6 / v3, MiniMax H3 / H3 Max; Seedance 2.5 = "auto"); text-to-video still sends it', () => {
        expect(body('fal-kling', { capability: 'image-to-video', firstFrame: 'data:x' })).not.toHaveProperty('aspect_ratio');
        expect(body('fal-kling', { capability: 'text-to-video' }).aspect_ratio).toBe('16:9');
        expect(body('fal-kling-v3', { capability: 'image-to-video', firstFrame: 'data:x' })).not.toHaveProperty('aspect_ratio');
        expect(body('fal-minimax-h3', { capability: 'image-to-video', firstFrame: 'data:x' })).not.toHaveProperty('aspect_ratio');
        expect(body('fal-minimax-h3-max', { capability: 'image-to-video', firstFrame: 'data:x' })).not.toHaveProperty('aspect_ratio');
        expect(body('fal-seedance-2.5', { capability: 'image-to-video', firstFrame: 'data:x' }).aspect_ratio).toBe('auto');
    });

    it('the after-check expects the first frame\'s shape: 2208×936 passes as 21:9', async () => {
        const c = ok(await videoCell({ job: 'image-to-video', want: KLING, seconds: 5, aspect: '2.39:1', startPicture: true, startPictureSize: PIC_1B }, noQuote));
        const readers: LandingReaders = {
            readFile: async () => ({ size: 3_000_000, type: 'video/mp4' }), binItem: () => null,
            timelineClip: () => ({ kind: 'video', mediaKey: 'vid:1' }), shotPicture: () => null,
            probe: async () => ({ opens: true, width: 2208, height: 936, durationS: 5, meanLuma: 90 }),
        };
        const res = { ok: true, message: 'Made it.', data: { segmentId: 'seg-b', clipId: 'clip-1794875351605-ksilrao80', take: 1, sent: c.send } };
        const out = await verifyLanding('makeSegment', res, readers, {});
        expect(out.ok).toBe(true);
        expect(out.message).not.toMatch(/not .* as asked/);
        // The same file against a shape that was SENT (a model with an aspect input) is still flagged.
        const { followsFrame: _f, ...sent169 } = { ...c.send, aspect: '16:9' };
        __setShotReader(() => [{ id: 'seg-b', start: 0, timelineId: 't', clipId: 'clip-1794875351605-ksilrao80' }]);
        const flagged = await verifyLanding('makeSegment', { ...res, data: { ...res.data, sent: sent169 } }, readers, {});
        __setShotReader(null);
        expect(flagged.message).toMatch(/Shot A \(on the timeline\) came out 21:9 \(2208×936\), not 16:9 as asked/);
        expect(flagged.message).not.toMatch(/clip-\d/);
    });

    it('a model whose i2v takes aspect_ratio (Wan 3.0) keeps today\'s shape and sends it', async () => {
        const c = ok(await videoCell({ job: 'image-to-video', want: 'fal-wan3|wan-3.0', seconds: 5, aspect: '2.39:1', startPicture: true, startPictureSize: PIC_1B }, noQuote));
        expect(c.notes.join(' ')).not.toMatch(/follows the first frame/);
        expect(c.notes.join(' ')).toMatch(/the closest shape .* doesn't make 2\.39:1/);
        expect(c.send).not.toHaveProperty('followsFrame');
        expect(body('fal-wan3', { capability: 'image-to-video', firstFrame: 'data:x', aspectRatio: c.send.aspect }).aspect_ratio).toBe(c.send.aspect);
    });
});

describe('clip ids never in the director\'s words', () => {
    afterEach(() => __setShotReader(null));
    const shots = [{ id: 'seg-b', start: 0, timelineId: 't', clipId: 'clip-1794875351605-ksilrao80' }];
    it('"clip clip-…" becomes the shot\'s clip; an unknown one "the clip"', () => {
        const out = plainClipNames('It came out 21:9, not 16:9 as asked — clip clip-1794875351605-ksilrao80.', shots);
        expect(out).not.toMatch(/clip-\d/);
        expect(out).toMatch(/Shot \S+'s clip\.$/);
        expect(plainClipNames('Gone: clip-1794875351605-zzzz.', shots)).toBe('Gone: the clip.');
        expect(plainClipNames('Its id is clip-1794875351605-ksilrao80.', shots)).toBe('Its id is clip-1794875351605-ksilrao80.');
    });
    it('plainNamesNow (every shown AD line) catches clip- and seg- ids', () => {
        __setShotReader(() => shots);
        const out = plainNamesNow('Done: clip clip-1794875351605-ksilrao80 on shot seg-b.');
        expect(out).not.toMatch(/clip-\d|seg-b/);
    });
});
