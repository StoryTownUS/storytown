/* ═══════════════════════════════════════════════════════════════
   film-check-marks.ts — v1.21 Film Spell-Check marks IN the script

   the owner (2026-10-12): a lone word list ("void") can't judge context, so it no longer
   draws squiggles by itself. The AI pass judges words in their sentence (the list is its
   watch list) and ONLY its findings are marked in the script — on the exact phrase — and
   each mark opens a card with the reason, the shootable version, Accept and Leave it.

   Pure functions (no Slate, no React) so they're unit-tested.
   ═══════════════════════════════════════════════════════════════ */

export interface FindingLike { quote: string; reason?: string; suggestion?: string }

/** Lowercase, unify smart quotes/dashes, collapse whitespace — and remember where each char came from. */
function normalizeWithMap(text: string): { norm: string; map: number[] } {
    const map: number[] = [];
    let norm = '';
    const src = text.toLowerCase();
    for (let i = 0; i < src.length; i++) {
        let ch = src[i];
        if (/[\u2018\u2019\u201b`]/.test(ch)) ch = "'";
        else if (/[\u201c\u201d]/.test(ch)) ch = '"';
        else if (/[\u2012\u2013\u2014]/.test(ch)) ch = '-';
        if (/\s/.test(ch)) { if (norm.endsWith(' ') || norm === '') continue; ch = ' '; }
        norm += ch; map.push(i);
    }
    return { norm: norm.trimEnd(), map };
}

export function normalizeQuote(q: string): string {
    return normalizeWithMap(q).norm.replace(/^["'\s]+|["'.,;:!?\s]+$/g, '');
}

/** Exact place of a quote inside one line's text (original char offsets), or null. Exact match only:
 *  a mark must sit on the words the AI meant, never on a guess. */
export function locateQuote(lineText: string, quote: string): { start: number; end: number } | null {
    const needle = normalizeQuote(quote);
    if (!needle) return null;
    const { norm, map } = normalizeWithMap(lineText);
    const at = norm.indexOf(needle);
    if (at < 0) return null;
    return { start: map[at], end: map[at + needle.length - 1] + 1 };
}

export interface FindingMark { lineId: string; start: number; end: number; findingIndex: number }

/** Where every finding sits in the script. Findings whose words are no longer in the script get no mark
 *  (they stay listed in the Film Spell-Check drawer, which says so). */
export function locateFindings(lines: { id: string; text: string }[], findings: FindingLike[]): {
    marks: FindingMark[]; unplaced: number[];
} {
    const marks: FindingMark[] = [];
    const unplaced: number[] = [];
    findings.forEach((f, findingIndex) => {
        for (const l of lines) {
            const at = locateQuote(l.text, f.quote);
            if (at) { marks.push({ lineId: l.id, ...at, findingIndex }); return; }
        }
        unplaced.push(findingIndex);
    });
    return { marks, unplaced };
}

/** Stable identity of a finding for "Leave it" (survives re-runs that find the same words again). */
export const findingKey = (f: FindingLike) => normalizeQuote(f.quote);
