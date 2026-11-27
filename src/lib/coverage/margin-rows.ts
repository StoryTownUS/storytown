/* ═══════════════════════════════════════════════════════════════
   Coverage C16c item 3 — ONE shot list. A line drawn in the margin that has no shot row yet sits IN the
   shot list at its place in the script (no second box under the list), with its own script words.
     placeMarginRows: for each margin line, the shot row it comes right after (null = before every row).
     marginLineWords: the script words a line covers (its sentences), never "—".
   PURE: no React, no store.
   ═══════════════════════════════════════════════════════════════ */

export interface ScriptAt {
    id: string;
    /** Where it starts on the script: line index, then sentence. null = not on the script. */
    at: { line: number; sentence: number } | null;
}

const before = (a: { line: number; sentence: number }, b: { line: number; sentence: number }) =>
    a.line < b.line || (a.line === b.line && a.sentence < b.sentence);

/** `rows` in the list's own order; `margins` any order. Returns margin id → the row id it follows (null = first).
 *  A margin line goes after the last row that starts at or before it (a tie: the row first). Not on the script → last. */
export function placeMarginRows(rows: readonly ScriptAt[], margins: readonly ScriptAt[]): Record<string, string | null> {
    const out: Record<string, string | null> = {};
    const last = rows.length ? rows[rows.length - 1].id : null;
    for (const m of margins) {
        if (!m.at) { out[m.id] = last; continue; }
        let after: string | null = null;
        for (const r of rows) {
            if (r.at && !before(m.at, r.at)) after = r.id;
            else if (r.at) break;
            else if (after !== null) after = r.id;   // a row off the script keeps its neighbour's place
        }
        out[m.id] = after;
    }
    return out;
}

/** Margin rows grouped by the row they follow, each group in script order (then id). */
export function marginRowsAfter<T extends ScriptAt>(rows: readonly ScriptAt[], margins: readonly T[]): Map<string | null, T[]> {
    const where = placeMarginRows(rows, margins);
    const sorted = [...margins].sort((a, b) => {
        if (!a.at || !b.at) return a.at ? -1 : b.at ? 1 : a.id < b.id ? -1 : 1;
        return a.at.line - b.at.line || a.at.sentence - b.at.sentence || (a.id < b.id ? -1 : 1);
    });
    const out = new Map<string | null, T[]>();
    for (const m of sorted) {
        const k = where[m.id];
        out.set(k, [...(out.get(k) ?? []), m]);
    }
    return out;
}

const SENTENCES = /[^.!?…]+(?:[.!?…]+["')\]]*|$)\s*/g;
const sentencesOf = (text: string) => (text.match(SENTENCES) ?? [text]).map((s) => s.trim()).filter(Boolean);

/** The words of the script a line covers, start sentence → end sentence. A scene heading only when it is all
 *  the line covers. Long words are cut at `max` with "…". "" only when the line is not on the script. */
export function marginLineWords(
    line: { start: { lineId: string; sentenceIndex: number }; end: { lineId: string; sentenceIndex: number } },
    script: readonly { id: string; type: string; text: string }[],
    max = 140,
): string {
    const a = script.findIndex((l) => l.id === line.start.lineId), b = script.findIndex((l) => l.id === line.end.lineId);
    if (a < 0 || b < 0) return '';
    const [i0, i1] = a <= b ? [a, b] : [b, a];
    const parts: string[] = [];
    let heading = '';
    for (let i = i0; i <= i1; i++) {
        const l = script[i];
        if (l.type === 'scene-heading') { heading ||= l.text.trim(); continue; }
        if (l.type === 'character' || l.type === 'transition') continue;
        let s = sentencesOf(l.text);
        if (i === i1 && l.id === line.end.lineId) s = s.slice(0, Math.max(0, line.end.sentenceIndex) + 1);
        if (i === i0 && l.id === line.start.lineId) s = s.slice(Math.max(0, line.start.sentenceIndex));
        if (s.length) parts.push(s.join(' '));
    }
    const text = (parts.join(' ') || heading).replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
