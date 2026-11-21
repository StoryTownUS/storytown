/* ═══════════════════════════════════════════════════════════════
   Story Town — Screenplay Text Utilities
   Shared character/location name normalization for consistent
   extraction across all pipeline paths.
   ═══════════════════════════════════════════════════════════════ */

import { TIME_STRIP_REGEX } from '@/engine/locale-keywords';

/**
 * Normalize a character name from screenplay format.
 * Strips common screenplay annotations:
 *   (CONT'D), (CONT), (V.O.), (O.S.), (O.C.), (PRELAP), (MORE), etc.
 * Also handles multiple parentheticals and trims whitespace.
 *
 * "JAKE (CONT'D)"  → "JAKE"
 * "EVAN (V.O.)"    → "EVAN"
 * "JAKE (CONT)"    → "JAKE"
 * "DR. SMITH"      → "DR. SMITH" (non-annotation parens preserved)
 */
export function normalizeCharacterName(raw: string): string {
    return raw
        // Strip all screenplay direction parentheticals at the end
        .replace(/\s*\((?:CONT(?:'?D)?|V\.?O\.?|O\.?S\.?|O\.?C\.?|PRELAP|MORE|FILTER|SUBTITLE)\)\s*/gi, '')
        // Strip any remaining trailing parenthetical (catch-all, e.g. "(nervous)")
        .replace(/\s*\(.*\)\s*$/, '')
        .trim();
}

/**
 * Normalize a location/scene heading.
 * Strips INT./EXT. prefix and time-of-day suffix (EN + ES).
 *
 * "EXT. WOODS - DAY"     → "WOODS"
 * "INT./EXT. HOUSE - NIGHT" → "HOUSE"
 * "INT. COCINA - MAÑANA" → "COCINA"
 */
export function normalizeLocationName(raw: string): string {
    return raw
        .replace(/^(INT\.?\/?EXT\.?|INT\.?|EXT\.?)\s*/i, '')
        .replace(TIME_STRIP_REGEX, '')
        .trim();
}

