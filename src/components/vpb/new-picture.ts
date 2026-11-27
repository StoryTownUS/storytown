/* NEW PICTURE (owner 2026-11-09: "making an image is a starting point in the canvas").
   ONE landing for a brand-new picture, TWO doors:
   - the hand: canvas right-click → "New picture" / Bin empty-area right-click → "New picture"
     (NewPictureTool.tsx opens the Image tool EMPTY on Generate, then calls landNewPicture);
   - the AD: `generateImage` → adGenerateImage (ad-media.ts) → landNewPicture.
   Durable: putMediaToBin + a MediaKey; the canvas card holds the Bin item's key, never a blob: URL.
   Canvas closed → Bin only, and the caller says so (cardId null). Ids only, never positions. */

import { putMediaToBin, type BinAssetMeta } from '@/lib/bin-media';
import { getCanvasCardDoors } from './ltx/muybridge-handle';

export interface CardBox {
    id: string;
    type?: string;
    position: { x: number; y: number };
    width?: number;
    height?: number;
    measured?: { width?: number; height?: number };
}

/** Card size used for overlap checks when a card hasn't been measured yet. Live 2026-11-10: a Bin picture
 *  (Import card, 460 wide → ~340 tall with its 16:9 picture) landed ON the Coverage card below it when this
 *  said 240 — a spot must fit the card's REAL height. A Bin picture of known size uses pictureCardHeight. */
export const NEW_CARD_W = 280;
export const NEW_CARD_H = 360;
/** Clear space kept between a new card and every other card (so they never touch, not only never overlap). */
export const CARD_GAP = 24;

/** A picture (Import) card is 460 wide (muybridge-nodes.css .muybridge-import-card); its body takes the picture's
 *  own shape, 444px inside, plus ~90px of header/margins (16:9 → ~340, the live measure). */
export const PICTURE_CARD_W = 460;
export function pictureCardHeight(px: { width: number; height: number } | null): number {
    return px && px.width > 0 && px.height > 0 ? Math.max(NEW_CARD_H, Math.round(444 * px.height / px.width) + 90) : NEW_CARD_H;
}

/** Arrange's last word: each `mover` (in order) steps straight down (freeSpot's column walk) until it is
 *  `CARD_GAP` clear of every `fixed` card and every mover already settled. Real measured sizes; ids kept. */
export function settleClear<T extends CardBox>(fixed: readonly CardBox[], movers: readonly T[], fallbackW: number, fallbackH: number): T[] {
    const placed: CardBox[] = [...fixed];
    return movers.map((n) => {
        const w = n.measured?.width ?? n.width ?? fallbackW, h = n.measured?.height ?? n.height ?? fallbackH;
        const position = freeSpot(n.position, placed, w, h);
        const out = position.x === n.position.x && position.y === n.position.y ? n : { ...n, position };
        placed.push(out);
        return out;
    });
}

/** A visible area of the canvas, in canvas (flow) units. */
export interface FlowRect { x: number; y: number; w: number; h: number }

/** The first spot at/below `start` where a new card overlaps no other card (groups don't count —
 *  cards live inside them). Steps down past each card it hits.
 *  With `view` (the part of the canvas on screen): the free spot INSIDE the view closest to `start`;
 *  nothing free in view → beside the card in the way (never over it; still next to what the user sees).
 *  Live 2026-11-09: without a view the step-down walked below a whole column of cards — off-screen. */
export function freeSpot(start: { x: number; y: number }, nodes: readonly CardBox[], w = NEW_CARD_W, h = NEW_CARD_H, view?: FlowRect): { x: number; y: number } {
    const hits = (x: number, y: number) => nodes.find(n => n.type !== 'groupNode'
        && n.position.x < x + w + CARD_GAP && n.position.x + (n.measured?.width ?? n.width ?? w) + CARD_GAP > x
        && n.position.y < y + h + CARD_GAP && n.position.y + (n.measured?.height ?? n.height ?? h) + CARD_GAP > y);
    if (view) {
        if (!hits(start.x, start.y)) return start;
        // ponytail: ≤ 41×41 grid scan of the view, fine for any real canvas.
        const sx = Math.max(24, view.w / 40), sy = Math.max(24, view.h / 40);
        let best: { x: number; y: number } | null = null, bestD = Infinity;
        for (let x = view.x; x + w <= view.x + view.w; x += sx) {
            for (let y = view.y; y + h <= view.y + view.h; y += sy) {
                const d = (x - start.x) ** 2 + (y - start.y) ** 2;
                if (d < bestD && !hits(x, y)) { best = { x, y }; bestD = d; }
            }
        }
        if (best) return best;
        // 2026-11-09 (Maya's card landed ON the Grade card in a full view): nothing free in view → beside the
        // card in the way (right, below, left, above), the first spot nothing covers. Still next to what the user sees.
        const hit = hits(start.x, start.y)!;
        const hw = hit.measured?.width ?? hit.width ?? w, hh = hit.measured?.height ?? hit.height ?? h;
        const beside = [
            { x: hit.position.x + hw + CARD_GAP, y: hit.position.y }, { x: hit.position.x, y: hit.position.y + hh + CARD_GAP },
            { x: hit.position.x - w - CARD_GAP, y: hit.position.y }, { x: hit.position.x, y: hit.position.y - h - CARD_GAP },
        ];
        // ponytail: one ring around the blocking card; a canvas packed past that gets the last-resort nudge.
        return beside.find((p) => !hits(p.x, p.y)) ?? { x: start.x + 32, y: start.y + 32 };
    }
    const x = start.x;
    let y = start.y;
    // ponytail: steps straight down only; 200 hops is far beyond any real column of cards.
    for (let guard = 0; guard < 200; guard++) {
        const hit = hits(x, y);
        if (!hit) break;
        y = hit.position.y + (hit.measured?.height ?? hit.height ?? h) + CARD_GAP;
    }
    return { x, y };
}

/** Where a `free` card lands (Bible cards, Bin pictures, New picture — every door, the AD's too): the asked spot when it
 *  is on screen, else the view's middle (`centre`); then freeSpot inside the view. Live 2026-11-09: the AD's
 *  newBibleOnCanvas "near" a card low on the canvas landed at y≈1972 in a 943px view. */
export function visibleSpot(asked: { x: number; y: number }, centre: { x: number; y: number }, nodes: readonly CardBox[], w: number, h: number, view?: FlowRect): { x: number; y: number } {
    const onScreen = !view || (asked.x >= view.x && asked.y >= view.y && asked.x < view.x + view.w && asked.y < view.y + view.h);
    return freeSpot(onScreen ? asked : centre, nodes, w, h, view);
}

export interface LandedPicture {
    binAssetId: string;
    label: string;
    /** The canvas card's id, or null when it isn't on the canvas. */
    cardId: string | null;
    /** True when the Muybridge canvas was open. */
    canvasOpen: boolean;
    /** Plain-word reason the card couldn't go on an open canvas (the Bin item still exists). */
    canvasError?: string;
}

/** THE landing: Bin item first (durable), then a picture card on the canvas when it is open —
 *  at `at` (the right-click spot) or near the view centre, never on top of another card. */
export async function landNewPicture(blob: Blob, meta: BinAssetMeta & { label: string }, at?: { x: number; y: number }): Promise<LandedPicture> {
    const binAssetId = await putMediaToBin(blob, meta);
    const doors = getCanvasCardDoors();
    if (!doors) return { binAssetId, label: meta.label, cardId: null, canvasOpen: false };
    const r = doors.putBinAsset(binAssetId, { ...(at ?? {}), free: true });
    return r.ok
        ? { binAssetId, label: meta.label, cardId: r.cardId, canvasOpen: true }
        : { binAssetId, label: meta.label, cardId: null, canvasOpen: true, canvasError: r.error };
}
