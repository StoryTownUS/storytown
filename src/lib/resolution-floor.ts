/* ═══════════════════════════════════════════════════════════════
   Resolution floor — the single source of truth for "is this image
   big enough for the intended output?" (DIRECTIVE_RESOLUTION_FLOOR).

   The top output selector (720P / 1080P / 4K) sets a TARGET FLOOR.
   Every image carries its real pixel W×H. Anything whose long edge is
   below the floor is flagged with a warning badge; the fix (Upscale or
   Expand) is an explicit, user-chosen step — never a silent paid spend.

   Pure functions only — no React, no storage. The current target lives
   in `stores/output-target-store.ts`; these helpers operate on a target
   passed in, so they're usable from anywhere (server, tests, UI).
   ═══════════════════════════════════════════════════════════════ */

export type ResTarget = '720p' | '1080p' | '4k';

/** Human-facing label for a target. */
export const TARGET_LABEL: Record<ResTarget, string> = {
    '720p': '720p',
    '1080p': '1080p',
    '4k': '4K',
};

/** The floor is the LINE COUNT — the short edge, orientation-independent.
 * "720p/1080p/4K" mean 720/1080/2160 lines, whether the frame is landscape
 * (1280×720) or portrait (720×1280). Measuring the short edge means a portrait
 * (864×1184) isn't falsely flagged just because its LONG edge dips under a
 * landscape long-edge number. */
export const TARGET_MIN_EDGE: Record<ResTarget, number> = {
    '720p': 720,
    '1080p': 1080,
    '4k': 2160,
};

/** The floor (min short-edge / line count in px) for a target. Defaults to 1080p. */
export function targetFloor(target: ResTarget): number {
    return TARGET_MIN_EDGE[target] ?? TARGET_MIN_EDGE['1080p'];
}

/** True when an image of w×h meets the target floor — by its SHORT edge (lines),
 *  so it's aspect-responsive: portrait, landscape, and square are judged fairly. */
export function meetsFloor(w: number, h: number, target: ResTarget): boolean {
    if (!w || !h) return true; // unknown dims → don't nag
    return Math.min(w, h) >= targetFloor(target);
}

/** Map the output target → the model imageSize token the Studio Bridge expects.
 *  720p→1K, 1080p→2K, 4K→4K. The bridge's nano-banana manifest routes 2K/4K to
 *  Nano Banana Pro (which honors imageSize); 1K stays on Flash. */
export function targetToImageSize(target: ResTarget): '1K' | '2K' | '4K' {
    return target === '4k' ? '4K' : target === '1080p' ? '2K' : '1K';
}

/** The output target a Story Bible / background-seat picture is made at (bible-auto-roll's default) — the
 *  pay card prices the SAME size (MONEY-GRID: card $0.034 at 1K vs billed $0.101 at 2K, 2026-11-11). */
export const BIBLE_PICTURE_TARGET: ResTarget = '1080p';

/** H-RUN-106: the shape of each Story Bible picture — ONE table the maker (bible-auto-roll) sends AND the pay card
 *  prices/sizes (card said 2752×1536, a portrait 1792×2400 was made). Portrait for people, landscape for places,
 *  product-style for props. A background seat is a person (character). */
export const BIBLE_PICTURE_ASPECT = { character: '3:4', location: '16:9', object: '4:3' } as const;
export type BiblePictureKind = keyof typeof BIBLE_PICTURE_ASPECT;

/** The send of one Story Bible picture — the fields that change size and price, as they go on the wire. */
export function biblePictureSend(kind: BiblePictureKind, target: ResTarget = BIBLE_PICTURE_TARGET): { aspectRatio: string; resolution: '1K' | '2K' | '4K' } {
    return { aspectRatio: BIBLE_PICTURE_ASPECT[kind], resolution: targetToImageSize(target) };
}

/** Coarse resolution class for display/grouping. */
export function resolutionClass(w: number, h: number): '1K' | '2K' | '4K' {
    const edge = Math.max(w, h);
    if (edge >= 3840) return '4K';
    if (edge >= 1920) return '2K';
    return '1K';
}
