/* ═══════════════════════════════════════════════════════════════
   ad-notebook-sizes.ts — the size of each AD notebook (AD-M2a)
   ───────────────────────────────────────────────────────────────
   Plain numbers, ONE place, easy to change (design §10: start generous,
   measure in M4, adjust). Characters of LIVE lines only (archived lines
   don't count). A save that would go past its notebook's size is REFUSED
   loudly (ad-notebooks.ts fullMessage), never cut short.
   Pure (no stores): the chat route reads NOTEBOOK_BLOCK_MAX too.
   ═══════════════════════════════════════════════════════════════ */

export const NOTEBOOK_LIMITS = {
    director: 4_000,
    personality: 3_000,
    production: 8_000,
} as const;

/**
 * The most the whole notebooks block may be when it reaches the chat route: every notebook full, plus
 * room for the headings and each line's "- (a1b2c3d4) " (a line can be as short as one word). Past it,
 * the route refuses the message loudly instead of cutting the notebooks.
 */
export const NOTEBOOK_BLOCK_MAX =
    NOTEBOOK_LIMITS.director + NOTEBOOK_LIMITS.personality + NOTEBOOK_LIMITS.production + 12_000;
