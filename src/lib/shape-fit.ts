/* ═══════════════════════════════════════════════════════════════
   shape-fit — THE EXACT SHAPE REACHES THE PICTURE (owner GO 2026-11-25: "yes add 4:5 and cinema 2.39:1").
   ───────────────────────────────────────────────────────────────
   A picture model that accepts the asked shape gets it, untouched. One that doesn't is asked for its
   NEAREST accepted shape (by ratio = the one that loses the fewest pixels) and the answer is centre-trimmed
   in the browser to the exact shape BEFORE it is saved (putMediaToBin). Never padded, never stretched.
   Nano Banana 2 · fal: 2.39:1 → asked 21:9 (6336×2688) → trimmed top/bottom to 6336×2651.
   A model whose nearest shape would throw away more than a third of the picture is refused BEFORE any money
   (`MIN_KEEP`). Shapes = the Studio Bridge manifests (`pixelOffers`, read only); a model that declares none
   is sent the asked shape as-is (nothing known to fit against).
   Doors: picture-cell `engineShape`/`shapeOnEngine` (every pay card + the Storyboard send), image-make
   `makePicture` (the image editor's Generate, the AD's pictures), picture-actions `recreatePicture`.
   Videos are never trimmed here (video-cell names the engine's nearest shapes instead).
   Lock: src/__tests__/shapes-menu-lock.test.ts.
   ═══════════════════════════════════════════════════════════════ */

import { pixelOffers } from '@/lib/studio-bridge/pixel-sizes';

/** The smallest share of the made picture a trim may keep. ponytail: one fixed bar (2.39:1 from 16:9 keeps 74 %,
 *  from 3:2 only 63 % → refused); make it per-model if a director asks for more. */
export const MIN_KEEP = 2 / 3;

/** "16:9" / "2.39:1" / "16/9" → width ÷ height (NaN when it isn't a shape). */
export const shapeRatio = (a: string): number => {
    const [x, y] = String(a).split(/[:/]/).map(Number);
    return x > 0 && y > 0 ? x / y : NaN;
};

export type ShapeFit = { request: string; target: string; trim: boolean } | { error: string };

/** Pure core: the shape to ASK for from this accepted list, and whether the answer must be trimmed. */
export function fitShapeFrom(accepted: readonly string[], target: string, name = 'This picture model'): ShapeFit {
    const r = shapeRatio(target);
    const list = accepted.filter((a) => Number.isFinite(shapeRatio(a)));
    if (!list.length || !Number.isFinite(r)) return { request: target, target, trim: false };
    const same = list.find((a) => a === target) ?? list.find((a) => Math.abs(shapeRatio(a) - r) < 1e-6);
    if (same) return { request: same, target, trim: false };
    const off = (a: string) => Math.abs(Math.log(shapeRatio(a) / r));
    const best = list.reduce((b, a) => (off(a) < off(b) ? a : b));
    const keep = Math.exp(-off(best));
    if (keep < MIN_KEEP) {
        return { error: `${name} can't make ${target}, and its nearest shape (${best}) would lose ${Math.round((1 - keep) * 100)} % of the picture when trimmed to ${target}. It makes ${list.join(', ')}. Pick another shape or another picture model. Nothing was spent.` };
    }
    return { request: best, target, trim: true };
}

/** The model's declared shapes (empty = it declares none). */
export function acceptedShapes(model: { providerId: string; modelId: string }): string[] {
    const offer = pixelOffers().find((o) => o.manifestId === model.providerId && o.modelId === model.modelId);
    return offer && !offer.shapesGuessed ? offer.aspects : [];
}

/** THE fit for one picture model + the asked shape. */
export function fitShape(model: { providerId: string; modelId: string; modelName?: string }, target: string): ShapeFit {
    return fitShapeFrom(acceptedShapes(model), target, model.modelName?.replace(/\s*\([^)]*\)\s*$/, '') || undefined);
}

/** The shape to ask this model for (throws the plain refusal when nothing it makes covers the target). */
export function pickRequestShape(model: { providerId: string; modelId: string; modelName?: string }, target: string): string {
    const f = fitShape(model, target);
    if ('error' in f) throw new Error(f.error);
    return f.request;
}

/** Pure: the biggest centred box of w×h that is `target` (±1 px — a trim, never a stretch). */
export function trimBox(w: number, h: number, target: string): { x: number; y: number; width: number; height: number } {
    const r = shapeRatio(target);
    const width = w / h > r ? Math.round(h * r) : w;
    const height = w / h > r ? h : Math.round(w / r);
    return { x: Math.floor((w - width) / 2), y: Math.floor((h - height) / 2), width, height };
}

/** The final pixels a made W×H becomes after the trim ("6336×2651"). */
export const trimmedPixels = (w: number, h: number, target: string): string => { const b = trimBox(w, h, target); return `${b.width}×${b.height}`; };

/** Browser: centre-trim a picture to EXACTLY `target`. A picture already that shape comes back as it was. */
export async function trimToShape(blob: Blob, target: string): Promise<{ blob: Blob; width: number; height: number; fromWidth: number; fromHeight: number }> {
    const bmp = await createImageBitmap(blob);
    const W = bmp.width, H = bmp.height;
    const box = trimBox(W, H, target);
    if (box.width === W && box.height === H) { bmp.close(); return { blob, width: W, height: H, fromWidth: W, fromHeight: H }; }
    if (box.width < 1 || box.height < 1) { bmp.close(); throw new Error(`The picture (${W}×${H}) is too small to trim to ${target}.`); }
    const c = document.createElement('canvas');
    c.width = box.width; c.height = box.height;
    c.getContext('2d')!.drawImage(bmp, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
    bmp.close();
    const type = /^image\/(jpeg|webp)$/.test(blob.type) ? blob.type : 'image/png';
    const out = await new Promise<Blob | null>((res) => c.toBlob(res, type, 0.95));
    if (!out) throw new Error(`The picture could not be trimmed to ${target} (the browser made no file).`);
    return { blob: out, width: box.width, height: box.height, fromWidth: W, fromHeight: H };
}

/** Browser: trim the picture at `url` (data:/blob:/https:) → a data: URL of the trimmed picture + the words for the
 *  take's record ("made at 21:9 (6336×2688), trimmed to 2.39:1 (6336×2651)"). */
export async function trimUrlToShape(url: string, made: string, target: string): Promise<{ url: string; note: string; width: number; height: number }> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`The picture could not be downloaded to trim it to ${target} (${res.status}).`);
    const t = await trimToShape(await res.blob(), target);
    const dataUrl = await new Promise<string>((ok, bad) => {
        const fr = new FileReader();
        fr.onload = () => ok(String(fr.result));
        fr.onerror = () => bad(new Error(`The trimmed ${target} picture could not be read.`));
        fr.readAsDataURL(t.blob);
    });
    return { url: dataUrl, width: t.width, height: t.height, note: `made at ${made} (${t.fromWidth}×${t.fromHeight}), trimmed to ${target} (${t.width}×${t.height})` };
}
