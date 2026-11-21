/* ═══════════════════════════════════════════════════════════════
   Script-line match — which screenplay line(s) a shot's words sit in.
   THE one word matcher: the Writer's Room commit (ties shots at creation) and the Coverage fold
   (lib/coverage/fold-stranded.ts, ties shots made before the screenplay) both use it.
   PURE: no store, no React, no clock, no randomness, no AI. Same input = same output. Lines by id.

   Words: lower-case, stop words out, a light stem ("drops" → "drop"). Each shared word counts by how RARE it
   is in the lines being searched (`wordWeights`): "violin" (2 lines) beats "section" (6 lines), so
   "...the violin section and the cellist" lands on "The violins, the Cello," and not on "The Drums section"
   (the Klotho single-word trap). Confidence = how many real words are shared; < 2 = not sure → never guessed.
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from './screenplay-model';

/** Fewer shared real words than this = not sure: the shot stays untied (never guessed). */
export const MIN_SHARED_WORDS = 2;

const STOP = new Set(('the a an and of to in on at his her he she it is are as with into its for from then one by up out all their '
    + 'this that every each be was who there they them our your you we not but so').split(' '));

/** Camera words say how we look, not what we see — "Focus on…" / "CLOSE UP ON…" must not tie a shot to a line. */
const CAMERA = new Set(('focus close closeup wide medium shot shots angle camera frame framing pan zoom tracking track cut view '
    + 'see sees show shows establishing slow motion insert pov').split(' '));

function stem(w: string): string {
    // the player shares the instrument's root: cellist/cello → cell, violinist/violin → violin, pianist/piano → pian
    if (w.length > 6 && w.endsWith('ists')) w = w.slice(0, -4);
    else if (w.length > 5 && w.endsWith('ist')) w = w.slice(0, -3);
    else if (w.length > 4 && w.endsWith('os')) w = w.slice(0, -2);
    else if (w.length > 4 && w.endsWith('o')) w = w.slice(0, -1);
    for (const s of ['ing', 'ed', 'es', 's']) if (w.length > 4 && w.endsWith(s)) return w.slice(0, -s.length);
    return w;
}

/** The words that carry meaning ("The cellist lets her bow drop" → cell, let, bow, drop). */
export function contentWords(text: string): Set<string> {
    const out = new Set<string>();
    for (const w of (text ?? '').toLowerCase().match(/[a-z]+/g) ?? []) {
        if (w.length > 2 && !STOP.has(w) && !CAMERA.has(w)) out.add(stem(w));
    }
    return out;
}

/** How many words two word sets share. */
export function sharedCount(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
    let n = 0;
    for (const w of a) if (b.has(w)) n++;
    return n;
}

/** How distinctive each word is across `lines`: ln(1 + lines / lines-with-the-word). Rare words weigh more. */
export function wordWeights(lines: readonly ReadonlySet<string>[]): Map<string, number> {
    const df = new Map<string, number>();
    for (const l of lines) for (const w of l) df.set(w, (df.get(w) ?? 0) + 1);
    const n = Math.max(lines.length, 1);
    const out = new Map<string, number>();
    for (const [w, d] of df) out.set(w, Math.log(1 + n / d));
    return out;
}

/** The weight of the words two sets share (each word by its distinctiveness). */
function sharedWeight(a: ReadonlySet<string>, b: ReadonlySet<string>, w: ReadonlyMap<string, number>): number {
    let s = 0;
    for (const x of a) if (b.has(x)) s += w.get(x) ?? 0;
    return s;
}

/**
 * Lay `shots` (in order) along `body` (script lines, in order): each shot gets one line, never going back,
 * with the most DISTINCTIVE shared words in total (weights from `body`). Ties → the earliest line.
 * Returns the line index per shot + its shared real-word count (= its confidence).
 */
export function alignShots(shots: readonly ReadonlySet<string>[], body: readonly ReadonlySet<string>[]): { at: number; score: number }[] {
    const n = shots.length, m = body.length;
    if (!n || !m) return [];
    const w = wordWeights(body);
    const sc = (i: number, j: number) => sharedWeight(shots[i], body[j], w);
    const best: number[][] = []; const back: number[][] = [];
    best.push(Array.from({ length: m }, (_, j) => sc(0, j))); back.push(new Array(m).fill(0));
    for (let i = 1; i < n; i++) {
        const row: number[] = []; const br: number[] = [];
        let run = -1, arg = 0;
        for (let j = 0; j < m; j++) {
            if (best[i - 1][j] > run + 1e-9) { run = best[i - 1][j]; arg = j; }
            row.push(run + sc(i, j)); br.push(arg);
        }
        best.push(row); back.push(br);
    }
    let j = 0;
    for (let k = 1; k < m; k++) if (best[n - 1][k] > best[n - 1][j] + 1e-9) j = k;
    const at = new Array<number>(n);
    for (let i = n - 1; i >= 0; i--) { at[i] = j; j = back[i][j]; }
    return at.map((a, i) => ({ at: a, score: sharedCount(shots[i], body[a]) }));
}

/** Script lines a shot can sit on (headings and character cues are labels, not picture). */
export function isBodyLine(l: ScreenplayLine): boolean {
    return l.type !== 'scene-heading' && l.type !== 'character' && !!(l.text ?? '').trim();
}

export interface LineMatch {
    /** The line(s) the shot is tied to — empty when not sure (confidence < MIN_SHARED_WORDS). */
    lineIds: string[];
    /** Shared real words with the best line (0 = nothing in common). */
    confidence: number;
}

/**
 * Several shots of ONE scene, in their order, against that scene's script lines (in order): each shot → the line
 * its words sit in (never going back). A shot sharing fewer than MIN_SHARED_WORDS real words is left untied.
 */
export function matchShotsToLines(shotTexts: readonly string[], sceneLines: readonly ScreenplayLine[]): LineMatch[] {
    const body = sceneLines.filter(isBodyLine);
    if (!body.length) return shotTexts.map(() => ({ lineIds: [], confidence: 0 }));
    const placed = alignShots(shotTexts.map(contentWords), body.map((l) => contentWords(l.text)));
    return placed.map((p) => ({
        lineIds: p.score >= MIN_SHARED_WORDS ? [body[p.at].id] : [],
        confidence: p.score,
    }));
}

/** One shot against a scene's script lines → the line with the most distinctive shared words (or untied). */
export function matchShotToLines(shotText: string, sceneLines: readonly ScreenplayLine[]): LineMatch {
    return matchShotsToLines([shotText], sceneLines)[0];
}
