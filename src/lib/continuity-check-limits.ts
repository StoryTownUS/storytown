/* ═══════════════════════════════════════════════════════════════
   continuity-check-limits — PURE. The ONE set of limits the continuity eye's client
   (assistant-director/ad-continuity.ts) and its route (/api/continuity-check) share.
   AD-CRASH-1 #3 (live, Maya Test: bibleStatus → "Failed to fetch"): the client sent EVERY
   Story Bible picture (each up to 1024 px) while the route only reads the first
   MAX_CONTINUITY_PICTURES — a big Bible made a request of several MB, past the host's
   request size cap (Vercel: 4.5 MB). Now the client sends no more than the route reads,
   and keeps the whole request under REQUEST_BUDGET_CHARS.
   ═══════════════════════════════════════════════════════════════ */

/** The most pictures one continuity look reads (the route slices to this). */
export const MAX_CONTINUITY_PICTURES = 8;

/** The request body budget, in characters of JSON (≈ bytes) — under Vercel's 4.5 MB request cap with room. */
export const REQUEST_BUDGET_CHARS = 3_800_000;

/** The long side the pictures are sent at, biggest first; the next size is tried when the request is too big. */
export const PICTURE_SIDES = [1024, 640, 448] as const;

export interface ContinuityPic { label: string; dataUrl: string }

/** PURE. The pictures one look sends, in order: at most MAX_CONTINUITY_PICTURES. In 'shot' / 'card' mode the
 *  LAST picture is the one being checked, so it is always kept (the route used to drop it past 8). */
export function capPictures<T>(mode: 'bible' | 'shot' | 'card', pics: readonly T[]): { pics: T[]; left: number } {
    if (pics.length <= MAX_CONTINUITY_PICTURES) return { pics: [...pics], left: 0 };
    if (mode === 'bible') return { pics: pics.slice(0, MAX_CONTINUITY_PICTURES), left: pics.length - MAX_CONTINUITY_PICTURES };
    const last = pics[pics.length - 1];
    return { pics: [...pics.slice(0, MAX_CONTINUITY_PICTURES - 1), last], left: pics.length - MAX_CONTINUITY_PICTURES };
}

/** PURE. The size of the pictures part of the request. */
export function picturesChars(pics: readonly ContinuityPic[]): number {
    return pics.reduce((n, p) => n + p.dataUrl.length + p.label.length + 32, 0);
}
