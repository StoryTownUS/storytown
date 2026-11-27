/* ═══════════════════════════════════════════════════════════════
   Picture size — "shape, not resolution" (owner GO 2026-11-25: "remove the whole film resolution … it's not
   real … What is important is the shape.")

   There is NO film resolution any more (no 720p / 1080p / 4K film setting). A picture is made at its picture
   model's TOP size for the shape — the last entry of that model's own size list (Studio Bridge `pixelOffers`,
   the same list its own menu shows). A model with no size setting makes its one size.
   Lock: src/__tests__/shape-not-resolution-lock.test.ts.
   ═══════════════════════════════════════════════════════════════ */

import { pixelOffers } from '@/lib/studio-bridge/pixel-sizes';

/** The size-setting words a picture model's own menu offers (the wire's imageSize tier). */
export type PictureTier = '1K' | '2K' | '4K';
const TIERS: readonly PictureTier[] = ['1K', '2K', '4K'];

/** The TOP size this picture model offers (its own size list, biggest last), or undefined when it has no size
 *  setting (it makes one size — the shape alone decides). Never an invented size. */
export function topPictureTier(manifestId: string | undefined, modelId: string | undefined): PictureTier | undefined {
    if (!manifestId) return undefined;
    const offer = pixelOffers().find((o) => o.manifestId === manifestId && (!modelId || o.modelId === modelId))
        ?? pixelOffers().find((o) => o.manifestId === manifestId);
    return [...TIERS].reverse().find((t) => offer?.settings.includes(t));
}

/** ponytail: a model with no size setting ignores the tier word; '2K' is the wire value those senders always got
 *  (the old default). It is not that model's size — its real pixels come from the pixel table. */
export const NO_SIZE_SETTING_WIRE: PictureTier = '2K';

/** H-RUN-106: the shape of each Story Bible picture — ONE table the maker (bible-auto-roll) sends AND the pay card
 *  prices/sizes (card said 2752×1536, a portrait 1792×2400 was made). Portrait for people, landscape for places,
 *  product-style for props. A background seat is a person (character). */
export const BIBLE_PICTURE_ASPECT = { character: '3:4', location: '16:9', object: '4:3' } as const;
export type BiblePictureKind = keyof typeof BIBLE_PICTURE_ASPECT;

/** The send of one Story Bible picture — its own shape + the size (the model's top size unless one was asked). */
export function biblePictureSend(kind: BiblePictureKind, resolution: PictureTier = NO_SIZE_SETTING_WIRE): { aspectRatio: string; resolution: PictureTier } {
    return { aspectRatio: BIBLE_PICTURE_ASPECT[kind], resolution };
}

/** Coarse resolution class for display/grouping. */
export function resolutionClass(w: number, h: number): '1K' | '2K' | '4K' {
    const edge = Math.max(w, h);
    if (edge >= 3840) return '4K';
    if (edge >= 1920) return '2K';
    return '1K';
}
