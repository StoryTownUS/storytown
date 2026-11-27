/* ═══════════════════════════════════════════════════════════════
   AD script reader — the map, not the book (pure, no stores)
   ───────────────────────────────────────────────────────────────
   the owner, 2026-10-17: a 96-page script must not be re-sent to the
   AI on every step. The AD reads like a 1st AD: one short MAP of the
   script (scene list, who's in each, rough length), then opens only
   the scene it needs, or searches for a word. Same idea as a coding
   agent that keeps a file tree and opens one file at a time.

   Works on the Writer's Room record (typed screenplay lines) AND on a
   dropped document that hasn't been imported yet (plain text, split
   into lines with a simple heading rule). Scenes are numbered 1..n in
   script order; identity for later calls = that number + the heading
   (the AD quotes both, so a renumber after an edit is caught).
   ═══════════════════════════════════════════════════════════════ */

export interface ReaderLine {
    type?: string;
    text: string;
}

export interface MapScene {
    /** 1-based, script order. 0 = text before the first heading (title page, opening). */
    n: number;
    heading: string;
    /** Characters who speak in the scene (from character cues), in order of first line. */
    speaking: string[];
    words: number;
    /** Rough screen pages (≈ 1 page per minute). Approximate by design. */
    pages: number;
}

export interface ScriptMap {
    scenes: MapScene[];
    totalWords: number;
    totalPages: number;
    /** Everyone with a character cue anywhere, with how many scenes they speak in. */
    cast: { name: string; scenes: number }[];
}

/** A screenplay page holds ~180 words on average (action + dialogue). Rough on purpose. */
const WORDS_PER_PAGE = 180;
const HEADING_RE = /^\s*(INT\.?|EXT\.?|INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|EST\.?)[\s.]/i;
/** Character cue: short ALL-CAPS line, optional (V.O.)/(O.S.)/(CONT'D). */
const CUE_RE = /^\s*([A-Z][A-Z0-9 .'\-]{0,30}[A-Z0-9.])(\s*\((?:V\.O\.|O\.S\.|O\.C\.|CONT'D|CONT’D|CONT)\))*\s*$/;

const countWords = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Split a dropped plain-text document into typed lines (heading / character / other). */
export function linesFromPlainText(text: string): ReaderLine[] {
    const raw = text.split(/\r?\n/).map((r) => r.replace(/\s+$/, ''));
    return raw.map((t, i) => {
        if (HEADING_RE.test(t)) return { type: 'scene-heading', text: t.trim() };
        // A character cue is an ALL-CAPS name with dialogue RIGHT under it (no blank line).
        // A title page line ("THE LONG NIGHT") or a shouted action line has a blank after it.
        const next = (raw[i + 1] ?? '').trim();
        if (CUE_RE.test(t) && next && !HEADING_RE.test(next) && !/^(FADE|CUT TO|DISSOLVE|SMASH CUT|THE END)/.test(t.trim())) {
            return { type: 'character', text: t.trim() };
        }
        return { type: 'action', text: t };
    });
}

function cueName(text: string): string {
    return text.replace(/\(.*?\)/g, '').trim().toUpperCase();
}

interface Block { heading: string; lines: ReaderLine[] }

/** A document with no scene headings (treatment, beat sheet, notes) is split into parts of ~this many words. */
const PART_WORDS = 1200;

function blocks(lines: ReaderLine[]): Block[] {
    const hasHeadings = lines.some((l) => l.type === 'scene-heading' && (l.text ?? '').trim());
    if (!hasHeadings) {
        // Not a screenplay: number it in parts, cut at line boundaries, so it can still be
        // opened piece by piece. Part 0 stays empty (there is no "before the first scene").
        const out: Block[] = [{ heading: '(before the first scene)', lines: [] }];
        let cur: Block | null = null;
        let words = 0;
        for (const l of lines) {
            if (!cur || words >= PART_WORDS) {
                cur = { heading: `Part ${out.length}`, lines: [] };
                out.push(cur);
                words = 0;
            }
            cur.lines.push(l);
            words += countWords(l.text ?? '');
        }
        return out;
    }
    const out: Block[] = [{ heading: '(before the first scene)', lines: [] }];
    for (const l of lines) {
        if (l.type === 'scene-heading' && (l.text ?? '').trim()) out.push({ heading: l.text.trim(), lines: [] });
        else out[out.length - 1].lines.push(l);
    }
    return out;
}

/** The map the AD carries instead of the whole script. */
export function buildScriptMap(lines: ReaderLine[]): ScriptMap {
    const bs = blocks(lines);
    const castCount = new Map<string, number>();
    const scenes: MapScene[] = [];
    bs.forEach((b, i) => {
        const words = b.lines.reduce((a, l) => a + countWords(l.text ?? ''), 0) + (i > 0 && !/^Part \d+$/.test(b.heading) ? countWords(b.heading) : 0);
        if (i === 0 && words === 0) return; // no opening text → no scene 0
        const speaking: string[] = [];
        for (const l of b.lines) {
            if (l.type === 'character' && l.text.trim()) {
                const name = cueName(l.text);
                if (name && !speaking.includes(name)) speaking.push(name);
            }
        }
        speaking.forEach((n) => castCount.set(n, (castCount.get(n) ?? 0) + 1));
        scenes.push({ n: i, heading: b.heading, speaking, words, pages: round1(words / WORDS_PER_PAGE) });
    });
    const totalWords = scenes.reduce((a, s) => a + s.words, 0);
    return {
        scenes,
        totalWords,
        totalPages: round1(totalWords / WORDS_PER_PAGE),
        cast: [...castCount.entries()].map(([name, scenes]) => ({ name, scenes })).sort((a, b) => b.scenes - a.scenes),
    };
}

/** The map as a few short lines of text (what the AD actually reads). */
export function scriptMapText(map: ScriptMap): string {
    const isScript = map.scenes.some((s) => s.n > 0 && !/^Part \d+$/.test(s.heading));
    const head = isScript
        ? `${map.scenes.filter((s) => s.n > 0).length} scenes · about ${map.totalPages} pages · ${map.totalWords} words.`
        : `No scene headings (not a screenplay) · ${map.scenes.length} part(s) · ${map.totalWords} words.`;
    const cast = map.cast.length ? `Speaking parts (scenes): ${map.cast.map((c) => `${c.name} (${c.scenes})`).join(', ')}.` : 'No character cues found.';
    const rows = map.scenes.map((s) =>
        `${s.n}. ${s.heading} — ~${s.pages} p${s.speaking.length ? ` — ${s.speaking.join(', ')}` : ''}`);
    return [head, cast, ...rows].join('\n');
}

/** How much of one scene the AD gets per read (a long scene comes in parts, cut at line ends). */
export const SCENE_PART_CHARS = 4000;

/**
 * One scene's full text, by number, in parts of at most SCENE_PART_CHARS (cut at a line
 * end, never mid-sentence). Null when the number doesn't exist.
 */
export function sceneText(
    lines: ReaderLine[], n: number, part = 1,
): { heading: string; text: string; part: number; parts: number } | null {
    const bs = blocks(lines);
    const b = bs[n];
    if (!b || (n === 0 && !b.lines.some((l) => (l.text ?? '').trim()))) return null;
    const isPart = /^Part \d+$/.test(b.heading);
    const body = b.lines.map((l) => l.text ?? '').join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const full = n === 0 || isPart ? body : `${b.heading}\n\n${body}`;
    const chunks: string[] = [];
    let cur = '';
    for (const line of full.split('\n')) {
        if (cur && cur.length + line.length + 1 > SCENE_PART_CHARS) { chunks.push(cur); cur = ''; }
        // A single line longer than a part (rare: a huge paragraph) is split at a sentence end.
        let rest = line;
        while (rest.length > SCENE_PART_CHARS) {
            const cut = Math.max(rest.lastIndexOf('. ', SCENE_PART_CHARS), rest.lastIndexOf(' ', SCENE_PART_CHARS));
            const at = cut > 0 ? cut + 1 : SCENE_PART_CHARS;
            chunks.push((cur ? `${cur}\n` : '') + rest.slice(0, at).trimEnd());
            cur = '';
            rest = rest.slice(at).trimStart();
        }
        cur = cur ? `${cur}\n${rest}` : rest;
    }
    if (cur || !chunks.length) chunks.push(cur);
    const p = Math.min(Math.max(1, Math.floor(part)), chunks.length);
    return { heading: b.heading, text: chunks[p - 1], part: p, parts: chunks.length };
}

export interface FindHit { scene: number; heading: string; line: string }

/** Every line that contains the words (case-insensitive), with its scene. Capped. */
export function findInScript(lines: ReaderLine[], query: string, max = 40): { hits: FindHit[]; total: number } {
    const q = query.trim().toLowerCase();
    if (!q) return { hits: [], total: 0 };
    const hits: FindHit[] = [];
    let total = 0;
    blocks(lines).forEach((b, n) => {
        const all = n > 0 ? [{ text: b.heading }, ...b.lines] : b.lines;
        for (const l of all) {
            const t = (l.text ?? '').trim();
            if (t && t.toLowerCase().includes(q)) {
                total++;
                if (hits.length < max) hits.push({ scene: n, heading: b.heading, line: t }); // the whole line, never cut
            }
        }
    });
    return { hits, total };
}
