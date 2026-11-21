/* ═══════════════════════════════════════════════════════════════
   LIGHT BOX — the zoomed-out card's size, DECLARED WITH EACH KIND (light-size round 2, owner 2026-11-14:
   "the zoomed-out card has EXACTLY the size of its full card, for every kind — nothing jumps").

   A card's full front = its FIXED rows (the 30px header + the kind's own rows above/below the picture)
   + the ONE picture frame (its height = min(width / shape, 640px) — st-card.css), or a fixed CSS height.
   Each kind puts ONE `lightBox` fn on its component (`withLightBox`) using the SAME constants its CSS uses
   (light-size-lock pins every one to the CSS); canvas-speed's LightCard and Arrange/Fit read that one fn.
   A kind with no declaration fails light-size-lock. Pure: no React, no DOM.
   ═══════════════════════════════════════════════════════════════ */

/** st-card.css `.st-card__head` height (the ONE header line). */
export const HEAD_H = 30;
/** st-card.css `--frame-max-h` fallback: a tall picture's frame stops here and narrows. */
export const FRAME_MAX_H = 640;
/** st-card.css `.st-card__media--sound` height: a sound's slim player row (8 + 32 + 8). */
export const SOUND_ROW_H = 48;

export interface LightBoxIn {
    type: string;
    data: Record<string, unknown>;
    /** segmentNode: its segment's job is a sound job (`isSoundJob`). */
    soundShot: boolean;
    /** segmentNode: the shot's own Aspect setting. */
    segAspect?: string;
    /** The film's shape ("16:9") — the asked shape when nothing is made yet. */
    filmAspect?: string | null;
}

export interface LightBox {
    /** The full card's width: in CSS (from the SAME var the full card uses) and in px (Arrange: the canvas's --card-w). */
    w: { css: string; px: (cardW: number) => number };
    /** Every fixed row of the front summed, px (header included). */
    rows: number;
    /** The picture frame: what it shows (display url / vault key — its W×H on the record) + the shape it asks for
     *  until that is known. Absent = no picture frame. */
    frame?: { url?: string; key?: string; asked: string };
    /** A card whose CSS height is fixed as a whole (modifier cards: `--card-h`) — replaces rows + frame. */
    h?: { css: string; px: (cardH: number) => number };
}

/** null = this card is NOT a fixed box right now (an opened tool section, a grab strip): measured fallback. */
export type LightBoxOf = (inp: LightBoxIn) => LightBox | null;
/** A registered kind that is never drawn as a light card (why, in plain words — the guard checks the claim). */
export type NeverLight = { never: string };
export type LightBoxDecl = LightBoxOf | NeverLight;

/** The shared card width (muybridge-card-family.css "One width for every card"; segment-card.css). */
export const CARD_W: LightBox['w'] = { css: 'var(--card-w, 480px)', px: w => w };
export const fixedW = (px: number): LightBox['w'] => ({ css: `${px}px`, px: () => px });

/** Put a kind's light box ON its component (declared with the kind; nodeTypes carries it). */
export function withLightBox<C extends object>(component: C, lightBox: LightBoxDecl): C & { lightBox: LightBoxDecl } {
    return Object.assign(component, { lightBox });
}
export function lightBoxOf(component: unknown): LightBoxDecl | undefined {
    return (component as { lightBox?: LightBoxDecl } | null)?.lightBox;
}

/** A non-empty string field of a card's data, else undefined. */
export const dataStr = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** "W / H" → W/H. */
export function arOf(css: string): number {
    const [w, h] = css.split('/').map(Number);
    return w / h;
}
/** A box in px: rows + min(width / shape, 640) — or the fixed height. Pure (Arrange + the guard). */
export function boxPx(box: LightBox, aspect: string | undefined, cardW: number, cardH: number): { w: number; h: number } {
    const w = box.w.px(cardW);
    if (box.h) return { w, h: box.h.px(cardH) };
    const ar = aspect ? arOf(aspect) : NaN;
    return { w, h: box.rows + (box.frame && ar > 0 ? Math.min(w / ar, FRAME_MAX_H) : 0) };
}
