/* t_18f6aaa4 — THE LOUD GUARD, on the REAL decode path.
   The shipped bug: "Export last frame" filed a 317-byte 1×1 pure-black PNG in the Bin while the AD
   said "full-resolution picture … saved in the Bin" — a silent failure behind a green success.
   Here the actual decode chain (objectURL → Image → canvas → getImageData → uniform test in
   `inspectFrameBlob`) is driven end to end. The repo has NO native `canvas` package installed, so
   the 2D backend is stubbed to hand back known pixels; every other line is the shipped code. The
   pure verdict (`frameRefusal`) and the wired-up `runFrameExport` guard live in
   `chain-removed-frame-export.test.ts`. */
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { inspectFrameBlob } from '../components/vpb/ltx/clip-ai';
import { frameRefusal } from '../components/vpb/muybridge-frame-export';

/** Pixels the stubbed decode hands back, and the objectURL we minted for them. */
let pixels = { w: 1, h: 1, data: new Uint8ClampedArray([0, 0, 0, 255]) };

beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:fake-frame');
    URL.revokeObjectURL = vi.fn();
    // The Image "loads" whatever size the current pixels hold.
    class FakeImage {
        naturalWidth = 0;
        naturalHeight = 0;
        onload: null | (() => void) = null;
        onerror: null | (() => void) = null;
        set src(_v: string) {
            this.naturalWidth = pixels.w;
            this.naturalHeight = pixels.h;
            queueMicrotask(() => this.onload?.());
        }
    }
    vi.stubGlobal('Image', FakeImage as unknown as typeof Image);
    // The canvas measures those same pixels.
    const ctx = {
        drawImage: vi.fn(),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: pixels.data, width: w, height: h }),
    };
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx) as unknown as HTMLCanvasElement['getContext'];
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function setPixels(w: number, h: number, fill: (x: number, y: number) => [number, number, number]) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            const [r, g, b] = fill(x, y);
            data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
        }
    }
    pixels = { w, h, data };
}

describe('t_18f6aaa4 inspectFrameBlob — the real decode path', () => {
    it('reads the shipped 1×1 pure-black grab as 1×1 uniform (→ refused, naming the shot)', async () => {
        setPixels(1, 1, () => [0, 0, 0]);
        const ins = await inspectFrameBlob(new Blob(['x'], { type: 'image/png' }));
        expect(ins).toEqual({ width: 1, height: 1, uniform: true });
        const why = frameRefusal('last', 'seg-mvkecthl-sf2q60', ins);
        expect(why).toContain('1×1');
        expect(why).toContain('seg-mvkecthl-sf2q60');
    });

    it('reads a REAL 1920×1080 picture at full size, non-uniform → passes the guard', async () => {
        setPixels(1920, 1080, (x, y) => [x % 256, y % 256, (x + y) % 256]);
        const ins = await inspectFrameBlob(new Blob(['x'], { type: 'image/png' }));
        expect(ins.width).toBe(1920);
        expect(ins.height).toBe(1080);
        expect(ins.uniform).toBe(false);
        expect(frameRefusal('last', 'seg-1', ins)).toBeNull();
    });

    it('reads a full-size all-black grab as uniform → refused as one flat colour', async () => {
        setPixels(640, 360, () => [0, 0, 0]);
        const ins = await inspectFrameBlob(new Blob(['x'], { type: 'image/png' }));
        expect(ins).toEqual({ width: 640, height: 360, uniform: true });
        expect(frameRefusal('first', 'seg-9', ins)).toContain('flat colour');
    });

    it('refuses a blob that is not a readable picture (Image errors) — never a silent pass', async () => {
        class BadImage {
            naturalWidth = 0;
            naturalHeight = 0;
            onload: null | (() => void) = null;
            onerror: null | (() => void) = null;
            set src(_v: string) { queueMicrotask(() => this.onerror?.()); }
        }
        vi.stubGlobal('Image', BadImage as unknown as typeof Image);
        await expect(inspectFrameBlob(new Blob(['x'], { type: 'image/png' }))).rejects.toThrow(/not a readable picture/);
    });
});
