/* ═══════════════════════════════════════════════════════════════
   Shot ↔ Script link (v1.9)

   A shot IS a piece of the screenplay shown a second way. Each shot carries
   the exact script words it covers — `scriptSpans` — so:
     · hovering a shot lights up ONLY its words in the script,
     · selecting words in the script lights up ONLY the shots covering them,
     · editing a shot's words edits the screenplay (one-to-one).

   A span = { lineId, start, end, quote } (character offsets in that line +
   the exact words). Lines are found by ID, never by position. If the words
   move inside their line (an edit before them), the quote finds them again.
   If the words are gone, the shot is reported as out of step — never
   guessed onto the nearest heading.

   Pure functions only — no store, no Slate. Unit-tested.
   ═══════════════════════════════════════════════════════════════ */

import { foldNameChars } from '@/lib/entity-name-key';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { splitActionIntoSentences } from '@/lib/sentence-splitter';

export interface ScriptSpan {
    lineId: string;
    start: number;
    end: number;
    /** The exact words at [start, end) when the link was made. */
    quote: string;
}

export interface ResolvedSpan {
    lineId: string;
    start: number;
    end: number;
}

/* ─── Resolve stored spans against the current script ─── */

/**
 * Where a shot's words are NOW. `null` = at least one span's words are gone
 * (the shot is out of step with the script).
 */
export function resolveSpans(spans: ScriptSpan[] | undefined, lines: ScreenplayLine[]): ResolvedSpan[] | null {
    if (!spans || spans.length === 0) return null;
    const byId = new Map(lines.map((l) => [l.id, l]));
    const out: ResolvedSpan[] = [];
    for (const s of spans) {
        const line = byId.get(s.lineId);
        if (!line) return null;
        if (line.text.slice(s.start, s.end) === s.quote) {
            out.push({ lineId: s.lineId, start: s.start, end: s.end });
            continue;
        }
        // Words moved inside the line (an edit earlier in it) — find them again,
        // the occurrence nearest the old position.
        const at = nearestIndexOf(line.text, s.quote, s.start);
        if (at < 0) return null;
        out.push({ lineId: s.lineId, start: at, end: at + s.quote.length });
    }
    return out;
}

function nearestIndexOf(hay: string, needle: string, near: number): number {
    if (!needle) return -1;
    let best = -1;
    let from = 0;
    for (;;) {
        const i = hay.indexOf(needle, from);
        if (i < 0) break;
        if (best < 0 || Math.abs(i - near) < Math.abs(best - near)) best = i;
        from = i + 1;
    }
    return best;
}

/* ─── Link a shot's description to its script words (one-time, for shots without spans) ─── */

/**
 * Find the exact script words a shot describes, inside ONE scene's lines.
 * Shot descriptions are the script's sentences joined with " · ", with
 * character names written as @NAME and dialogue as @NAME: "words".
 * Pieces are matched IN ORDER (each after the previous), so repeated
 * sentences ("Then another.") link to the right place.
 * Returns null when any piece can't be found — the caller reports it.
 *
 * @param from  optional starting point (line index in `sceneLines`, offset) — pass the
 *              end of the previous shot so consecutive shots link consecutively.
 */
export function linkShotToScript(
    description: string,
    sceneLines: ScreenplayLine[],
    from: { lineIdx: number; offset: number } = { lineIdx: 0, offset: 0 },
): { spans: ScriptSpan[]; end: { lineIdx: number; offset: number } } | null {
    // Pieces are joined with " · " (style templates) or a new line (merged shots).
    const pieces = description.split(/ · |\n/).map((p) => p.trim()).filter(Boolean);
    if (pieces.length === 0) return null;
    const spans: ScriptSpan[] = [];
    let cursor = { ...from };

    for (const raw of pieces) {
        // Establishing shot: "Establish INT. LIBRARY - DAY" → the scene heading.
        const est = /^Establish\s+(.+)$/i.exec(raw);
        if (est) {
            const hit = findInLines(sceneLines, est[1], cursor, (l) => l.type === 'scene-heading')
                ?? findInLines(sceneLines, est[1], { lineIdx: 0, offset: 0 }, (l) => l.type === 'scene-heading');
            if (!hit) return null;
            spans.push(hit.span);
            cursor = hit.after;
            continue;
        }
        // Reaction (older template wording): "@NAME reacts — words" → the words.
        const react = /^@?[^\s]+ reacts — (.+)$/.exec(raw);
        if (react) {
            const t = react[1].replace(/@(\w)/g, '$1');
            const hit = findInLines(sceneLines, t, cursor, () => true) ?? findInLines(sceneLines, t, { lineIdx: 0, offset: 0 }, () => true);
            if (!hit) return null;
            spans.push(hit.span);
            cursor = hit.after;
            continue;
        }
        // Dialogue: @NAME: "words" → the character cue + its dialogue lines.
        const dlg = /^@?([^:"]+?):\s*"([\s\S]*)"$/.exec(raw);
        if (dlg) {
            const hit = findDialogue(sceneLines, dlg[1].trim(), dlg[2], cursor);
            if (!hit) return null;
            spans.push(...hit.spans);
            cursor = hit.after;
            continue;
        }
        // Action sentence (names may be written @NAME).
        const text = raw.replace(/@(\w)/g, '$1');
        const hit = findInLines(sceneLines, text, cursor, () => true);
        if (!hit) return null;
        spans.push(hit.span);
        cursor = hit.after;
    }
    return { spans: mergeAdjacent(spans, sceneLines), end: cursor };
}

function findInLines(
    lines: ScreenplayLine[],
    needle: string,
    from: { lineIdx: number; offset: number },
    accept: (l: ScreenplayLine) => boolean,
): { span: ScriptSpan; after: { lineIdx: number; offset: number } } | null {
    const want = needle.trim();
    if (!want) return null;
    const wantLower = want.toLowerCase();
    for (let li = from.lineIdx; li < lines.length; li++) {
        const line = lines[li];
        if (!accept(line)) continue;
        const startAt = li === from.lineIdx ? from.offset : 0;
        // Case-insensitive (names are written @NOUS for "Nous"); exact length is preserved.
        const i = line.text.toLowerCase().indexOf(wantLower, startAt);
        if (i >= 0) {
            const end = i + want.length;
            return {
                span: { lineId: line.id, start: i, end, quote: line.text.slice(i, end) },
                after: { lineIdx: li, offset: end },
            };
        }
    }
    return null;
}

function findDialogue(
    lines: ScreenplayLine[],
    name: string,
    words: string,
    from: { lineIdx: number; offset: number },
): { spans: ScriptSpan[]; after: { lineIdx: number; offset: number } } | null {
    const nameU = name.toUpperCase();
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
    for (let li = from.lineIdx; li < lines.length; li++) {
        const l = lines[li];
        if (l.type !== 'character') continue;
        if (l.text.replace(/\s*\(.*?\)\s*$/, '').trim().toUpperCase() !== nameU) continue;
        const spans: ScriptSpan[] = [whole(l)];
        const parts: string[] = [];
        let lj = li + 1;
        for (; lj < lines.length && (lines[lj].type === 'dialogue' || lines[lj].type === 'parenthetical'); lj++) {
            spans.push(whole(lines[lj]));
            parts.push(lines[lj].text.trim());
        }
        if (norm(parts.join(' ')) === norm(words)) {
            return { spans, after: { lineIdx: lj, offset: 0 } };
        }
    }
    return null;
}

function whole(l: ScreenplayLine): ScriptSpan {
    const lead = l.text.length - l.text.trimStart().length;
    const end = l.text.trimEnd().length;
    return { lineId: l.id, start: lead, end, quote: l.text.slice(lead, end) };
}

/** Join spans that sit in the same line with only whitespace between them. */
function mergeAdjacent(spans: ScriptSpan[], lines: ScreenplayLine[]): ScriptSpan[] {
    const text = new Map(lines.map((l) => [l.id, l.text]));
    const out: ScriptSpan[] = [];
    for (const s of spans) {
        const prev = out[out.length - 1];
        const t = text.get(s.lineId) ?? '';
        if (prev && prev.lineId === s.lineId && s.start >= prev.end && !t.slice(prev.end, s.start).trim()) {
            prev.end = s.end;
            prev.quote = t.slice(prev.start, prev.end);
        } else {
            out.push({ ...s });
        }
    }
    return out;
}

/* ─── Script selection → shots ─── */

export interface SelectionRange {
    /** Per line: the selected character range in that line. */
    perLine: Map<string, { start: number; end: number }>;
}

export function overlapsSelection(spans: ResolvedSpan[] | null, sel: SelectionRange): boolean {
    if (!spans) return false;
    for (const s of spans) {
        const r = sel.perLine.get(s.lineId);
        if (r && s.start < r.end && r.start < s.end) return true;
    }
    return false;
}

/* ─── Shot edit → script (one-to-one) ─── */

/**
 * The script words a shot covers, for editing in the shot list. Only shots whose words
 * sit in ONE line, contiguously, can be edited back into the script as plain text.
 */
export function editableScriptText(
    resolved: ResolvedSpan[] | null,
    lines: ScreenplayLine[],
): { lineId: string; start: number; end: number; text: string } | null {
    if (!resolved || resolved.length === 0) return null;
    const lineId = resolved[0].lineId;
    if (resolved.some((s) => s.lineId !== lineId)) return null;
    const line = lines.find((l) => l.id === lineId);
    if (!line) return null;
    const start = Math.min(...resolved.map((s) => s.start));
    const end = Math.max(...resolved.map((s) => s.end));
    return { lineId, start, end, text: line.text.slice(start, end) };
}

/** Shot description as the shot list shows it, rebuilt from the script words. */
export function describeFromScript(text: string): string {
    return text.trim();
}

/* ─── Whole shot list ↔ whole script ─── */

export interface LinkableShot {
    id: string;
    sceneId: string;
    order: number;
    action: string;
    scriptSpans?: ScriptSpan[];
}

export interface ShotLinkMap {
    /** shotId → where its words are in the script now (null = not found: out of step). */
    spans: Map<string, ResolvedSpan[] | null>;
    /** Shots whose words could not be found in the script. */
    unlinked: Set<string>;
}

/** Split the script into scenes (heading line + everything until the next heading). */
export function scriptScenes(lines: ScreenplayLine[]): { heading: string; lines: ScreenplayLine[] }[] {
    const out: { heading: string; lines: ScreenplayLine[] }[] = [];
    for (const l of lines) {
        if (l.type === 'scene-heading' && l.text.trim()) out.push({ heading: normHeading(l.text), lines: [l] });
        else if (out.length) out[out.length - 1].lines.push(l);
    }
    return out;
}

export function normHeading(s: string): string {
    return foldNameChars(s).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
}

/**
 * Link every shot to its words in the script. Shots with stored spans (the writer's own
 * shots) are resolved directly; the rest are linked from their description, in shot
 * order, so each shot's words come after the previous shot's.
 */
export function linkShotList(
    scenes: { id: string; heading: string }[],
    shots: LinkableShot[],
    lines: ScreenplayLine[],
): ShotLinkMap {
    const spans = new Map<string, ResolvedSpan[] | null>();
    const unlinked = new Set<string>();
    const script = scriptScenes(lines);
    const lineIdx = new Map<string, number>();

    for (const sc of scenes) {
        const sceneShots = shots.filter((s) => s.sceneId === sc.id).sort((a, b) => a.order - b.order);
        if (sceneShots.length === 0) continue;
        const candidates = script.filter((s) => s.heading === normHeading(sc.heading));
        let best: { got: Map<string, ResolvedSpan[] | null>; ok: number } | null = null;
        for (const cand of candidates) {
            lineIdx.clear();
            cand.lines.forEach((l, i) => lineIdx.set(l.id, i));
            const got = new Map<string, ResolvedSpan[] | null>();
            let ok = 0;
            let cursor = { lineIdx: 0, offset: 0 };
            for (const shot of sceneShots) {
                let r: ResolvedSpan[] | null = null;
                if (shot.scriptSpans?.length) {
                    r = resolveSpans(shot.scriptSpans, lines);
                } else {
                    const hit = linkShotToScript(shot.action, cand.lines, cursor)
                        ?? linkShotToScript(shot.action, cand.lines);
                    if (hit) r = hit.spans.map(({ lineId, start, end }) => ({ lineId, start, end }));
                }
                if (r && r.length) {
                    const last = r[r.length - 1];
                    const li = lineIdx.get(last.lineId);
                    if (li != null) cursor = { lineIdx: li, offset: last.end };
                    ok++;
                }
                got.set(shot.id, r && r.length ? r : null);
            }
            if (!best || ok > best.ok) best = { got, ok };
        }
        for (const shot of sceneShots) {
            const r = best?.got.get(shot.id) ?? null;
            spans.set(shot.id, r);
            if (!r) unlinked.add(shot.id);
        }
    }
    return { spans, unlinked };
}

/** Exact spans for words the writer selected (a new shot of their own). */
export function spansFromSelection(
    lines: ScreenplayLine[],
    startLineIdx: number,
    startOffset: number,
    endLineIdx: number,
    endOffset: number,
): ScriptSpan[] {
    const out: ScriptSpan[] = [];
    for (let i = startLineIdx; i <= endLineIdx && i < lines.length; i++) {
        const t = lines[i].text;
        let s = i === startLineIdx ? startOffset : 0;
        let e = i === endLineIdx ? endOffset : t.length;
        while (s < e && /\s/.test(t[s])) s++;
        while (e > s && /\s/.test(t[e - 1])) e--;
        if (e > s) out.push({ lineId: lines[i].id, start: s, end: e, quote: t.slice(s, e) });
    }
    return out;
}

/* ─── Sentences (the template engine works in sentences) ─── */

/** Character range of each sentence in a line, using the SAME splitter as the engine. */
export function sentenceOffsets(text: string): { start: number; end: number }[] {
    const out: { start: number; end: number }[] = [];
    let from = 0;
    for (const s of splitActionIntoSentences(text.trim())) {
        const i = text.indexOf(s, from);
        if (i < 0) continue;
        out.push({ start: i, end: i + s.length });
        from = i + s.length;
    }
    return out;
}

/** [first, last] sentence index a character range overlaps in a line (null if none). */
export function sentenceRangeOf(text: string, start: number, end: number): [number, number] | null {
    const sents = sentenceOffsets(text);
    let first = -1;
    let last = -1;
    sents.forEach((s, i) => {
        if (s.start < end && start < s.end) {
            if (first < 0) first = i;
            last = i;
        }
    });
    return first < 0 ? null : [first, last];
}

/**
 * Sentences the WRITER's own shots cover, as the engine's claim keys ("lineId:index").
 * The template must never re-derive these — the writer's shot always wins.
 */
export function claimedSentenceKeys(
    userSpans: (ResolvedSpan[] | null)[],
    lines: ScreenplayLine[],
): Set<string> {
    const keys = new Set<string>();
    const byId = new Map(lines.map((l) => [l.id, l]));
    for (const spans of userSpans) {
        for (const s of spans ?? []) {
            const line = byId.get(s.lineId);
            if (!line) continue;
            const r = sentenceRangeOf(line.text, s.start, s.end);
            if (!r) continue;
            for (let i = r[0]; i <= r[1]; i++) keys.add(`${s.lineId}:${i}`);
        }
    }
    return keys;
}

/**
 * Shot ids of a scene in SCRIPT order (where their words sit), so the writer's shots slot
 * in between template shots at the right place. Shots whose words aren't found keep their
 * place relative to the shot before them.
 */
export function orderByScript(
    shots: { id: string; order: number }[],
    spans: Map<string, ResolvedSpan[] | null>,
    lines: ScreenplayLine[],
): string[] {
    const lineIdx = new Map(lines.map((l, i) => [l.id, i]));
    const sorted = [...shots].sort((a, b) => a.order - b.order);
    let lastKey = -1;
    const keyed = sorted.map((s, i) => {
        const r = spans.get(s.id);
        let key: number;
        if (r && r.length) {
            key = (lineIdx.get(r[0].lineId) ?? 0) * 1e6 + r[0].start;
            lastKey = key;
        } else {
            key = lastKey + 0.5; // stays right after the shot before it
        }
        return { id: s.id, key, i };
    });
    keyed.sort((a, b) => a.key - b.key || a.i - b.i);
    return keyed.map((k) => k.id);
}
