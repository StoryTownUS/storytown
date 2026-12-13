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
   Videos: a Change it TAKE is fitted to its source shot (takeFit below + lib/take-fit.ts); shot making is never trimmed.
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

/** LTX-RUN-FIX-2 (live 2026-12-10: a 5504×3072 guide-frame look → LTX 2.5 Shot Edit 422 "Keyframe is too large: 15.1 MB
 *  as PNG, at most 15 MB"): browser — the picture at `url` centre-trimmed to the clip's shape (trimBox) and drawn at the
 *  clip's EXACT w×h, as a JPEG data: URL. A source-size frame is far under every guide-frame maker's limit (Shot Edit:
 *  1920×1080 max clip → < 15 MB even as PNG; Ray3.2 states none). Loud on any failure. */
export async function fitPictureToSize(url: string, w: number, h: number): Promise<string> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`the picture could not be read to fit it to ${w}×${h} (HTTP ${res.status})`);
    const bmp = await createImageBitmap(await res.blob());
    try {
        if (bmp.width === w && bmp.height === h && url.startsWith('data:image/jpeg')) return url;
        const box = trimBox(bmp.width, bmp.height, `${w}:${h}`);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) throw new Error('the browser gave no canvas to fit the picture');
        ctx.drawImage(bmp, box.x, box.y, box.width, box.height, 0, 0, w, h);
        return c.toDataURL('image/jpeg', 0.92);
    } finally { bmp.close(); }
}

/* ── TAKE SHAPE FIT (owner GO 2026-12-10, "keep the source shape, real pixels") ──
   A Change it result whose pixels differ from the SOURCE take's: centre-crop to the source's shape (trimBox — never
   letterboxed, never stretched), then scaled to the source's exact pixels ONLY when that is the maker's size-step
   rounding (≤ MAX_STEP_UP either way: 1280×736 / 1152×704 → 1280×720). A smaller tier (854×480 from 1280×720) keeps its
   own size — the SHAPE is fixed, resolution is never invented. Same shape (±1 %) = no crop. Even sides (H.264). */
/** ponytail: one bar for "the maker's rounding" (1152 → 1280 = ×1.11); a ×1.5 tier jump is a different size, kept. */
export const MAX_STEP_UP = 1.2;
export type Wh = { w: number; h: number };
export interface TakeFit { out: Wh; crop: { x: number; y: number; width: number; height: number } | null; scaled: boolean }
const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

/** Pure: how a made W×H becomes the take for a source W×H. null = nothing to do (already right). */
export function takeFit(made: Wh, src: Wh): TakeFit | null {
    if (made.w === src.w && made.h === src.h) return null;
    const sameShape = Math.abs(made.w / made.h / (src.w / src.h) - 1) <= 0.01;
    const b = sameShape ? null : trimBox(made.w, made.h, `${src.w}:${src.h}`);
    const crop = b ? { ...b, width: even(b.width), height: even(b.height) } : null;
    const cw = crop?.width ?? made.w, ch = crop?.height ?? made.h;
    const k = src.w / cw;
    const toSrc = k <= MAX_STEP_UP && k >= 1 / MAX_STEP_UP;
    const out = toSrc ? { w: src.w, h: src.h } : { w: even(cw), h: even(ch) };
    if (!crop && out.w === made.w && out.h === made.h) return null;
    return { out, crop, scaled: out.w !== cw || out.h !== ch };
}

const px = (z: Wh) => `${z.w} × ${z.h}`;
/** THE promise for a made size on this source — the card's Size row, the Go-ahead and the landed take all say this.
 *  "1280 × 720 (made at 1152 × 704, cropped to your shot)" · "854 × 480 — comes back smaller than your shot's 1280 × 720". */
export function takeFitWords(made: Wh, src: Wh | null): string {
    if (!src) return px(made);
    const f = takeFit(made, src);
    const out = f?.out ?? made;
    const how = f ? ` (made at ${px(made)}, ${f.crop ? 'cropped' : 'fitted'} to your shot)` : '';
    const small = out.w < src.w ? ` — comes back smaller than your shot's ${px(src)} (never stretched up)` : '';
    return `${px(out)}${how}${small}`;
}
