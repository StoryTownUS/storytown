/* ═══════════════════════════════════════════════════════════════
   STORYBOARD SHOT LETTERS — stored, never re-derived (shot-box-tie Part 3, owner 2026-11-30).
   A storyboard shot gets its letter ("A" of 1A) ONCE and keeps it (`ShotRow.shotLetter`): deleting 1B never makes
   1C into 1B; a shot added before 1A never makes 1A into 1B. A shot with no letter yet takes the next letter AFTER the
   highest one in its scene (in shot order) — an old project with no letters gets exactly today's A, B, C.
   The SAME rule as Muybridge's `Segment.shotLetter` + `shotLetterTop` (src/lib/segments.ts "Shot names"); the two
   letter helpers below are copied verbatim from there (segments.ts is another lane's file and pulls the capability map).
   PURE: no store, no React (the headless AD MCP child reads names too). The project store stamps letters (_mutate).
   ═══════════════════════════════════════════════════════════════ */

import type { ShotRow } from './schema';

// Copied verbatim from src/lib/segments.ts (toLetters / letterIndex), same repo.
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const toLetters = (i: number): string => (i < 26 ? LETTERS[i] : toLetters(Math.floor(i / 26) - 1) + LETTERS[i % 26]);
/** "A" → 0, "Z" → 25, "AA" → 26 (inverse of toLetters); -1 for anything that is not plain letters. */
const letterIndex = (l: string): number => (/^[A-Z]+$/.test(l) ? [...l].reduce((n, c) => n * 26 + LETTERS.indexOf(c) + 1, 0) - 1 : -1);

type Lettered = Pick<ShotRow, 'id' | 'sceneId' | 'order' | 'shotLetter'>;

/** Every shot of ONE scene → its letter: the stored one (first holder wins a duplicate), else the next after the
 *  scene's highest stored letter, in shot order. */
export function sceneShotLetters(rows: readonly Lettered[]): Map<string, string> {
    const sorted = [...rows].sort((a, b) => a.order - b.order);
    const out = new Map<string, string>();
    const used = new Set<string>();
    let next = Math.max(-1, ...sorted.map((r) => (r.shotLetter ? letterIndex(r.shotLetter) : -1))) + 1;
    for (const r of sorted) if (r.shotLetter && letterIndex(r.shotLetter) >= 0 && !used.has(r.shotLetter)) { used.add(r.shotLetter); out.set(r.id, r.shotLetter); }
    for (const r of sorted) {
        if (out.has(r.id)) continue;
        let l: string;
        do l = toLetters(next++); while (used.has(l));
        used.add(l);
        out.set(r.id, l);
    }
    return out;
}

/** One shot's letter in its scene ('' = not in `all`). */
export function shotLetterOf(rowId: string, all: readonly Lettered[]): string {
    const row = all.find((r) => r.id === rowId);
    return row ? (sceneShotLetters(all.filter((r) => r.sceneId === row.sceneId)).get(rowId) ?? '') : '';
}

/** The project's shots with every letter STORED (old rows keep the letter they show; new rows get the next one).
 *  Same array back when nothing was missing. */
export function stampShotLetters<R extends Lettered>(rows: R[]): R[] {
    if (rows.every((r) => r.shotLetter)) {
        // a duplicate (a shot moved in from another scene) is the only other case to fix
        const seen = new Set<string>();
        if (rows.every((r) => { const k = `${r.sceneId}\u0000${r.shotLetter}`; if (seen.has(k)) return false; seen.add(k); return true; })) return rows;
    }
    const byScene = new Map<string, R[]>();
    for (const r of rows) byScene.set(r.sceneId, [...(byScene.get(r.sceneId) ?? []), r]);
    const letters = new Map<string, string>();
    for (const list of byScene.values()) for (const [id, l] of sceneShotLetters(list)) letters.set(id, l);
    return rows.map((r) => (r.shotLetter === letters.get(r.id) ? r : { ...r, shotLetter: letters.get(r.id) }));
}
