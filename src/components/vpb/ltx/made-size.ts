/* made-size — F-2/F-3 (paid live run 2026-11-23): the asked size vs the MADE file's real pixels, in plain words.
   Pure, no imports — the card run, Finish the film and the AD's makeToolCard all say it the same way.
   SOURCE-SIZE TRUTH (owner 2026-12-08): models round to multiples of 2/8/16, so a result within ±16 px per side AND the
   same shape within 1% is DONE (a 1914 × 810 for a promised 1920 × 814 is done); outside it is a loud miss. A promise
   the maker's doc doesn't pin (`sizeAfterRun` — enum sizes like "1080p" on a wide clip, Topaz Astra's own size) checks
   only that the result keeps the clip's shape and is bigger than it. */
export interface MadeSize { w: number; h: number }
export const sizeWords = (z: MadeSize): string => `${z.w} × ${z.h}`;

/** null = done; else the plain words of the miss. `src` = the clip's measured pixels (the shape to keep). */
export function madeMissWords(promise: MadeSize & { sizeAfterRun?: boolean }, made: MadeSize, src?: MadeSize, engineName = 'The engine'): string | null {
    const shape = (p: MadeSize) => p.w / p.h;
    if (promise.sizeAfterRun) {
        const ref = src ?? promise;
        if (Math.abs(shape(made) / shape(ref) - 1) > 0.01) return `${engineName} made ${sizeWords(made)} — not the clip's own shape (${sizeWords(ref)})`;
        if (src && !(made.w > src.w && made.h > src.h)) return `${engineName} made ${sizeWords(made)} — not bigger than the clip (${sizeWords(src)})`;
        return null;
    }
    if (Math.abs(made.w - promise.w) <= 16 && Math.abs(made.h - promise.h) <= 16 && Math.abs(shape(made) / shape(promise) - 1) <= 0.01) return null;
    return `${engineName} made ${sizeWords(made)}, not the ${promise.w} × ${promise.h} asked`;
}

/** null when nothing was asked or the made file is the asked size (within the rounding allowance); else the plain words
 *  of the difference. Reads the card's own settings: width/height, `sizeAfterRun`, and the clip's sourceWidth/Height. */
export function sizeMismatch(asked: Record<string, unknown> | undefined, made: MadeSize | undefined, engineName = 'The engine'): string | null {
    const w = Number(asked?.width), h = Number(asked?.height);
    if (!(w > 0 && h > 0)) return null;
    if (!made) return `the made file's size could not be read, so ${w} × ${h} is not confirmed`;
    const sw = Number(asked?.sourceWidth), sh = Number(asked?.sourceHeight);
    return madeMissWords({ w, h, sizeAfterRun: asked?.sizeAfterRun === true }, made, sw > 0 && sh > 0 ? { w: sw, h: sh } : undefined, engineName);
}
