import { describe, it, expect } from 'vitest';
import { lumaStats, isBlackFrame, checkLanding, claimsIn, type LandingReaders, type MediaProbe } from '@/lib/assistant-director/ad-landing-check';

// Hole #44 / #31: "black" means NOTHING is there, not "dark on average".
// A woman alone on black filling ~0.7% of the frame averaged 0.9/255 and was called "completely black".

const W = 256, H = 144;
function frame(fill: (x: number, y: number) => number): Uint8ClampedArray {
    const d = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4, l = fill(x, y);
        d[i] = d[i + 1] = d[i + 2] = l; d[i + 3] = 255;
    }
    return d;
}
// ~1% of pixels: a 37×10 bright patch (370 / 36 864 ≈ 1.0%).
const smallSubject = frame((x, y) => (x >= 100 && x < 137 && y >= 60 && y < 70 ? 200 : 0));
const allBlack = frame(() => 0);
const noisyBlack = frame((x, y) => ((x * 7 + y * 13) % 5)); // sensor/codec noise 0–4
const oneHotPixel = frame((x, y) => (x === 5 && y === 5 ? 255 : 1)); // one stray pixel is still nothing
const dimNight = frame((x, y) => 6 + ((x + y) % 20)); // dim everywhere, never bright

const PNG = { size: 200_000, type: 'image/png' };
function readers(probe: MediaProbe | null): LandingReaders {
    return {
        readFile: async () => PNG,
        binItem: () => ({ mediaKey: 'gen:1' }),
        timelineClip: () => null,
        shotPicture: () => 'gen:1',
        probe: async () => probe,
    };
}
const img = () => claimsIn('generateImage', { image: { mediaKey: 'gen:1', binAssetId: 'b1' }, binAssetId: 'b1' }, {});
const probeOf = (d: Uint8ClampedArray): MediaProbe => ({ opens: true, width: 2752, height: 1536, ...lumaStats(d) });

describe('black check — black means nothing is there', () => {
    it('a small bright subject (1% of pixels) on black is NOT black, though its average is near 0', () => {
        const s = lumaStats(smallSubject);
        expect(s.meanLuma).toBeLessThan(3);
        expect(isBlackFrame(s)).toBe(false);
    });
    it('an all-black frame IS black', () => {
        expect(isBlackFrame(lumaStats(allBlack))).toBe(true);
    });
    it('black with codec noise is still black; one stray pixel is still black', () => {
        expect(isBlackFrame(lumaStats(noisyBlack))).toBe(true);
        expect(isBlackFrame(lumaStats(oneHotPixel))).toBe(true);
    });
    it('a dim night frame is NOT black', () => {
        expect(isBlackFrame(lumaStats(dimNight))).toBe(false);
    });
    it('an old probe with only the average still works (0.4 black, 14 not)', () => {
        expect(isBlackFrame({ meanLuma: 0.4 })).toBe(true);
        expect(isBlackFrame({ meanLuma: 14 })).toBe(false);
        expect(isBlackFrame({})).toBe(false); // not measured → never a fake "black"
    });
    it('the result check: the woman alone on black gets no "completely black" warning', async () => {
        const v = await checkLanding(img(), readers(probeOf(smallSubject)));
        expect(v.ok).toBe(true);
        expect(v.warnings).toEqual([]);
    });
    it('the result check: a truly empty frame is still caught', async () => {
        const v = await checkLanding(img(), readers(probeOf(allBlack)));
        expect(v.warnings[0]).toMatch(/completely black/);
    });
    it('clips use the same rule (a video frame with a small subject is not black)', async () => {
        const r = readers({ opens: true, width: 1280, height: 720, durationS: 5, ...lumaStats(smallSubject) });
        const take = claimsIn('generateVideo', { video: { mediaKey: 'gen:1', binAssetId: 'b1' }, binAssetId: 'b1' }, {});
        const v = await checkLanding(take, { ...r, readFile: async () => ({ size: 3_000_000, type: 'video/mp4' }) });
        expect(v.warnings.join(' ')).not.toMatch(/black/);
    });
});
