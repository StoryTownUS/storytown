/* previs-5-true-price (owner 2026-11-30: "true pricing = core honesty") — LOCK: when a Previs movement rides with a shot, the
   price the shot card / the AD pay card shows is the price of the call REALLY sent. NO SPEND: no network, the vault is a mock.
   a  lit ride → the quote prices the ride's mode (video-to-video + the take's seconds as input video), from THE same answer
      the runner sends (previs-card movementSend → videoCell.movement → movementRide); Seedance 2.5's card price = its Usage cost
   b  a price door that did not price the riding video → a loud refusal ("price for movement-video mode unknown — not run"),
      and the runner stops on that refusal (no send)
   c  greyed (the model can't take it) → the normal send's price, nothing extra */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-30' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import { MENU_MODELS } from '@/lib/menu-models';
import type { PrevisTake } from '@/lib/set3d/previs-print';
import { movementRow, movementRide, movementSend } from '@/components/vpb/previs-card';
import { videoCell, videoCellLine, type VideoCell } from '@/components/vpb/ltx/video-cell';
import { quoteVideoJob } from '@/lib/assistant-director/ad-job-quote';
import { FAL_SEEDANCE_2_5_MANIFEST as seedance } from '@/lib/studio-bridge/manifests/fal-seedance-2.5';

const SRC = join(__dirname, '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
const pickOf = (manifestId: string) => { const m = MENU_MODELS.find((x) => x.manifestId === manifestId)!; return `${m.manifestId}|${m.modelId}`; };
const SEEDANCE = pickOf('fal-seedance-2.5');
const KLING3 = pickOf('fal-kling-v3');
const take = (n: number): PrevisTake => ({
    n, previsKey: `shot-previs-video:p:shot-a:previs:t${n}`, guideKey: `shot-previs-video:p:shot-a:guide:t${n}`, previsAssetId: `a${n}`, guideAssetId: `g${n}`,
    shotName: '1A', sceneId: 'scene-1', lineId: 'l1', madeAt: n, width: 1280, height: 704, fps: 24, frames: 96, lengthS: 4, blockingKey: 'k', guideOf: 'people-only',
});
const ROW = { id: 'shot-a', previsTakes: [take(1), take(2)], previsPicked: 2 };
const ask = (want: string) => ({ job: 'image-to-video', want, seconds: 5, resolution: '720p', aspect: '16:9', shotId: 'seg-1' });
const movementFor = (pick: string) => () => ({ row: movementRow(ROW, pick, '16:9'), gone: null });
// fal's Seedance 2.5 reference-to-video llms.txt: tokens = w×h×(input + output s)×24/1024; with a video reference $0.0128/1k (720p).
const RIDE_720P_5S_IN_4S = +((1280 * 720 * (5 + 4) * 24) / 1024 / 1000 * 0.0128).toFixed(4);
const NORMAL_720P_5S = +((1280 * 720 * 5 * 24) / 1024 / 1000 * 0.0214).toFixed(4);

describe('a · lit ride → the quote prices the ride\'s REAL send, from the runner\'s own answer', () => {
    it('movementSend is the ONE answer: video-to-video + the take\'s seconds; movementRide sends exactly that', async () => {
        const m = movementRow(ROW, SEEDANCE, '16:9')!;
        expect(m.lit).toBe(true);
        const send = movementSend(m)!;
        expect(send).toEqual({ capability: 'video-to-video', sourceSeconds: 4, key: take(2).previsKey, name: 'Previs 1A · take 2' });
        const ride = await movementRide(m, {}, async () => new Blob(['v'], { type: 'video/mp4' }));
        expect(ride.shotMode).toBe(send.capability);
        expect(ride.sourceSeconds).toBe(send.sourceSeconds);
        expect(movementSend(movementRow(ROW, KLING3, '16:9'))).toBeNull();
    });
    it('videoCell quotes capability video-to-video with the input seconds, and the card line names the ride', async () => {
        const quote = vi.fn(async () => ({ usd: 2.49, sizeText: '1280×720', videoInputSeconds: 4 }));
        const c = await videoCell(ask(SEEDANCE), { quote, movement: movementFor(SEEDANCE) }) as VideoCell;
        expect('error' in c).toBe(false);
        expect(quote).toHaveBeenCalledWith(expect.objectContaining({ capability: 'video-to-video', sourceSeconds: 4 }));
        expect(c.usd).toBe(2.49);
        expect(c.movement?.row?.lit).toBe(true);
        expect(videoCellLine(c)).toMatch(/· movement: Previs 1A take 2 ·/);
    });
    it('the real price door: Seedance 2.5 with a riding video = fal\'s video-reference rate on input + output seconds', async () => {
        const c = await videoCell(ask(SEEDANCE), { movement: movementFor(SEEDANCE) }) as VideoCell;
        expect('error' in c).toBe(false);
        expect(c.usd).toBe(RIDE_720P_5S_IN_4S);
        expect(c.usd).not.toBe(NORMAL_720P_5S);
        const q = await quoteVideoJob({ manifestId: 'fal-seedance-2.5', modelId: 'seedance-2.5', seconds: 5, resolution: '720p', capability: 'video-to-video', sourceSeconds: 4 });
        expect(q?.usd).toBe(RIDE_720P_5S_IN_4S);
        expect(q?.videoInputSeconds).toBe(4);
    });
    it('the Usage record (responseTransformer) bills the SAME as the card (costEstimator) for the ride', () => {
        const req = { capability: 'video-to-video', prompt: '', duration: 5, resolution: '720p', sourceVideo: 'data:video/mp4;base64,AA', providerOptions: { sourceSeconds: 4 } } as never;
        const est = seedance.costEstimator!(req);
        const res = seedance.responseTransformer!({ video: { url: 'https://x/v.mp4' } }, req);
        expect(est.min).toBe(RIDE_720P_5S_IN_4S);
        expect(res.cost).toBe(est.min);
    });
    it('the runner rides the cell\'s movement (never a second reading) and sends its seconds', () => {
        const r = read('components/vpb/ltx/use-segment-runner.ts');
        expect(r).toMatch(/const mv = cell\.movement;/);
        expect(r).not.toMatch(/shotMovement\(/);
        expect(r).toMatch(/shotId: seg\.id \}\);/);
        expect(read('components/vpb/ltx/clip-ai.ts')).toMatch(/opts\.sourceVideo && opts\.sourceSeconds \? \{ sourceSeconds/);
        expect(read('app/api/generate-video/route.ts')).toMatch(/body\.sourceVideoBase64 && Number\(body\.sourceSeconds\) > 0 \? \{ sourceSeconds/);
    });
    it('every shot-price door passes the shot: the card, the Make box / retake, the AD pay card', () => {
        expect(read('components/vpb/SegmentCard.tsx')).toMatch(/planVideoAsk\(seg\) \?\? \{\}\), shotId: seg\.id \}/);
        expect(read('lib/make-box/make-fill.ts')).toMatch(/shotId: seg\.id \};/);
        expect(read('lib/assistant-director/ad-budget.ts')).toMatch(/shotId: segmentId \};/);
        expect(read('lib/assistant-director/ad-budget.ts')).toMatch(/engine: cellEngineWords\(cell\)/);
    });
});

describe('b · unknown price for the movement mode → loud refusal, no send', () => {
    it('a price door that did not price the riding video is refused, never the normal price', async () => {
        const quote = vi.fn(async () => ({ usd: 1.23, sizeText: null }));
        const c = await videoCell(ask(SEEDANCE), { quote, movement: movementFor(SEEDANCE) });
        expect('error' in c && c.error).toMatch(/movement: Previs 1A take 2: the price for movement-video mode is unknown — not run\..*Nothing was spent\./);
    });
    it('no price at all (null) → the same refusal', async () => {
        const c = await videoCell(ask(SEEDANCE), { quote: async () => null, movement: movementFor(SEEDANCE) });
        expect('error' in c && c.error).toMatch(/price for movement-video mode is unknown — not run/);
    });
    it('the runner stops on the cell\'s refusal before anything is sent', () => {
        const r = read('components/vpb/ltx/use-segment-runner.ts');
        const refusal = r.indexOf("if ('error' in cell) return stop(cell.error);");
        expect(refusal).toBeGreaterThan(-1);
        expect(refusal).toBeLessThan(r.indexOf('await animate({'));
    });
});

describe('c · greyed (the model can\'t take it) → the normal send\'s price', () => {
    it('Kling 3 with a Previs cable: priced as its normal mode, no input seconds, no movement in the line', async () => {
        const quote = vi.fn(async () => ({ usd: 0.84, sizeText: '1280×720' }));
        const c = await videoCell(ask(KLING3), { quote, movement: movementFor(KLING3) }) as VideoCell;
        expect('error' in c).toBe(false);
        expect(quote).toHaveBeenCalledWith(expect.not.objectContaining({ sourceSeconds: expect.anything() }));
        expect(quote).toHaveBeenCalledWith(expect.objectContaining({ capability: 'image-to-video' }));
        expect(c.usd).toBe(0.84);
        expect(c.movement?.row?.lit).toBe(false);
        expect(videoCellLine(c)).not.toMatch(/movement:/);
    });
    it('Seedance 2.5 with no movement: the normal image-to-video price (unchanged)', async () => {
        const c = await videoCell(ask(SEEDANCE), { movement: () => null }) as VideoCell;
        expect(c.usd).toBe(NORMAL_720P_5S);
    });
});
