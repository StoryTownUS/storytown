/* ═══════════════════════════════════════════════════════════════
   Coverage C3: the lined script's pure helpers (plan §5 lining, §16 Simple).

     · 4 Simple sizes (Wide · Medium · Close · Extreme Close) and their colours
     · a line's span on the script (by script line ID, never position)
     · margin columns: overlapping lines sit side by side (lowest free column)
     · "12 of 19 decided"
     · the scene's own script lines, cut from the ONE screenplay
     · a margin drag → start/end anchors; the next free setup label

   PURE: no React, no store, no randomness. Same input = same answer.
   ═══════════════════════════════════════════════════════════════ */

import type { Framing, Scene } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { headingKey } from '@/lib/script-scene-order';
import { splitActionIntoSentences } from '@/lib/sentence-splitter';
import { setupLabel, type CoverageLine, type ScriptAnchor } from './model';

/* ─── Sizes: THE size table (C15: the full scale) ─── */

export type SimpleSize = 'wide' | 'medium' | 'close' | 'extreme-close';

export interface SimpleSizeInfo {
    id: SimpleSize;
    label: string;
    /** What a new line of this size saves as. */
    framing: Framing;
    color: string;
}

/* C15: THE size table — the full scale, wide → tight. Each size: its saved code (Framing), label, default
   lens, colour (neighbours = near colours; C14's 5 colours kept) and its Simple-mode group. EVERY size
   picker reads this table (Coverage margin menu, the camera card in both shot lists, Write's Create Shot,
   the AD). Simple shows the 4 groups (Wide · Medium · Close · Extreme Close); Advanced shows all 12. */
export type LineSize =
    | 'extreme-wide' | 'master' | 'wide' | 'full' | 'medium-wide' | 'medium'
    | 'medium-close' | 'close' | 'big-close' | 'extreme-close' | 'insert' | 'macro';

/** The prompt compiler's own sizes (engine/prompt-compiler.ts ShotSize), copied as a plain union so the
 *  pure coverage lib never imports the engine. */
export type PromptShotSize = 'extreme-wide' | 'wide' | 'medium-wide' | 'medium' | 'medium-close' | 'close-up' | 'extreme-close';

export interface LineSizeInfo {
    id: LineSize;
    label: string;
    /** The saved code (ShotRow.shotFraming, CoverageLine.size, CameraSetup.framing). */
    framing: Framing;
    color: string;
    /** Default lens for this size, mm (Macro = a 100mm macro lens). */
    lensMm: number;
    /** Simple mode shows this size as its group. */
    group: SimpleSize;
    /** The prompt compiler's nearest size (its per-engine words). */
    promptSize: PromptShotSize;
    /** Our own prompt words where the compiler has none (C18: the sentences PROVEN by render-tests/size-proof,
     *  internal/model-dictionary.md). Blanks: <place> = the scene's location, <name> = the character in frame,
     *  <object> = the shot's object, <detail> = the object's surface (fallback: the object). */
    promptWords?: string;
    /** True = these words have not passed the dictionary test yet (internal/model-dictionary.md). */
    untested?: boolean;
    /** C18: passed the test only ~half the time — expect a re-roll (Big Close-Up). */
    weak?: boolean;
    /** C18: the words name an object (Insert, Macro); no object = "no subject yet" on the shot row. */
    needsObject?: boolean;
    /** C18: the prompt is the object only — no people, no room (Macro). */
    objectOnly?: boolean;
}

/** C18: what the AD may say about a weak size. */
export const WEAK_SIZE_NOTE = 'Big close-ups sometimes come out as plain close-ups; re-roll if so';

export const LINE_SIZES: readonly LineSizeInfo[] = [
    { id: 'extreme-wide', label: 'Extreme Wide', framing: 'EWS', color: '#818cf8', lensMm: 14, group: 'wide', promptSize: 'extreme-wide' },
    { id: 'master', label: 'Master', framing: 'MST', color: '#6366f1', lensMm: 18, group: 'wide', promptSize: 'wide',
        promptWords: 'master shot: wide establishing view of the whole <place> from the far corner, every character visible full-length and small in the frame, lots of room around them' },
    { id: 'wide', label: 'Wide', framing: 'WS', color: '#4a9eff', lensMm: 24, group: 'wide', promptSize: 'wide' },
    { id: 'full', label: 'Full', framing: 'FS', color: '#22d3ee', lensMm: 35, group: 'wide', promptSize: 'wide',
        promptWords: "full-length shot: <name>'s entire body in frame from the top of the head to the shoes, feet on the floor visible, space above the head" },
    { id: 'medium-wide', label: 'Medium Wide', framing: 'MWS', color: '#34d399', lensMm: 40, group: 'medium', promptSize: 'medium-wide' },
    { id: 'medium', label: 'Medium', framing: 'MS', color: '#a3e635', lensMm: 50, group: 'medium', promptSize: 'medium' },
    { id: 'medium-close', label: 'Medium Close-Up', framing: 'MCU', color: '#facc15', lensMm: 65, group: 'medium', promptSize: 'medium-close' },
    { id: 'close', label: 'Close-Up', framing: 'CU', color: '#f472b6', lensMm: 85, group: 'close', promptSize: 'close-up' },
    { id: 'big-close', label: 'Big Close-Up', framing: 'BCU', color: '#fb7185', lensMm: 100, group: 'close', promptSize: 'close-up',
        promptWords: 'big close-up: the face fills the whole frame, the frame edges crop the top of the head and the chin, only eyebrows, eyes, nose and mouth', weak: true },
    { id: 'extreme-close', label: 'Extreme Close-Up', framing: 'ECU', color: '#f97316', lensMm: 135, group: 'extreme-close', promptSize: 'extreme-close' },
    { id: 'insert', label: 'Insert', framing: 'INS', color: '#ef4444', lensMm: 85, group: 'extreme-close', promptSize: 'close-up',
        promptWords: 'insert shot of the object only: <object>', needsObject: true },
    { id: 'macro', label: 'Macro', framing: 'MAC', color: '#dc2626', lensMm: 100, group: 'extreme-close', promptSize: 'extreme-close',
        promptWords: 'macro shot of <object>: <detail> fills the whole frame, razor-sharp detail, no person and no room visible, shallow depth of field',
        needsObject: true, objectOnly: true },
];

/** Every saved size code, wide → tight (cut from the ONE table). */
export const ALL_FRAMINGS: readonly Framing[] = LINE_SIZES.map((s) => s.framing);

const GROUP_LABEL: Record<SimpleSize, string> = { 'wide': 'Wide', 'medium': 'Medium', 'close': 'Close', 'extreme-close': 'Extreme Close' };
const GROUPS = ['wide', 'medium', 'close', 'extreme-close'] as const;

/** The 4 Simple groups, cut from the ONE table: each saves as (and is coloured like) its own size. */
export const SIMPLE_SIZES: readonly SimpleSizeInfo[] = GROUPS.map((g) => {
    const own = LINE_SIZES.find((s) => s.id === g)!;
    return { id: g, label: GROUP_LABEL[g], framing: own.framing, color: own.color };
});

/** One size menu entry: what it shows and what it saves. */
export interface SizeMenuItem { id: LineSize; label: string; framing: Framing; color: string }

/** The size menu: Simple = the 4 groups, Advanced = all 12. */
export function sizeMenu(mode: 'simple' | 'advanced'): readonly SizeMenuItem[] {
    return mode === 'advanced' ? LINE_SIZES : SIMPLE_SIZES;
}

/** The table entry of a saved code; an unknown code reads as Medium (old/odd data never throws). */
export function sizeInfo(f: Framing | string | undefined): LineSizeInfo {
    return LINE_SIZES.find((s) => s.framing === f) ?? LINE_SIZES.find((s) => s.id === 'medium')!;
}

/** Every saved size shows as one Simple group (a medium close-up reads as Medium, a Master as Wide). */
export function simpleSizeOf(f: Framing): SimpleSize {
    return sizeInfo(f).group;
}
const info = (s: SimpleSize) => SIMPLE_SIZES.find((x) => x.id === s)!;
/** STEP 1: a shot with no size says so — never a made-up size (no 'MCU'/'Medium' default). */
export const NO_SIZE_YET = 'no size yet';
/** The colour of a shot with no size yet (the soft line colour). */
export const NO_SIZE_COLOR = '#94a3b8';
export const sizeColor = (f: Framing | undefined): string => (f ? info(simpleSizeOf(f)).color : NO_SIZE_COLOR);
export const sizeLabel = (f: Framing | undefined): string => (f ? info(simpleSizeOf(f)).label : NO_SIZE_YET);
export const framingOfSimple = (s: SimpleSize): Framing => info(s).framing;

/** The exact size of a saved framing (Advanced: every size is its own). */
export function lineSizeOf(f: Framing): LineSize {
    return sizeInfo(f).id;
}
export const framingColor = (f: Framing | undefined): string => (f ? sizeInfo(f).color : NO_SIZE_COLOR);
export const framingLabel = (f: Framing | undefined): string => (f ? sizeInfo(f).label : NO_SIZE_YET);
export const framingOfSize = (s: LineSize): Framing => (LINE_SIZES.find((x) => x.id === s) ?? sizeInfo('MS')).framing;
/** Default lens (mm) of a saved size. */
export const framingLensMm = (f: Framing): number => sizeInfo(f).lensMm;
/** True when the value is one of the table's saved codes. */
export const isFraming = (v: unknown): v is Framing => LINE_SIZES.some((s) => s.framing === v);

const squash = (w: string) => w.toLowerCase().replace(/^an?\s+/, '').replace(/[\s_]+/g, '-').replace(/-shot$/, '').replace(/-?up$/, '').replace(/-+$/, '');

/** A size the way people say it: "Close", "close-up", "a close up shot", "MCU", "Medium Close", "full shot",
 *  "Big CU", "FS". null = not a size. */
export function parseLineSize(word: string): LineSize | null {
    const raw = String(word ?? '').trim();
    if (!raw) return null;
    const code = LINE_SIZES.find((s) => s.framing === raw.toUpperCase());
    if (code) return code.id;
    const w = squash(raw).replace(/-cu$/, '-close');
    return LINE_SIZES.find((s) => s.id === w || squash(s.label) === w)?.id ?? null;
}

/** "Wide", "wide", "extreme close", "close-up" → the Simple group; null if it is not one of the 4 group names. */
export function parseSimpleSize(word: string): SimpleSize | null {
    const s = parseLineSize(word);
    return GROUPS.find((g) => g === s) ?? null;
}

export interface PromptSize {
    size: PromptShotSize;
    /** The proven sentence WITH its blanks (<place>, <name>, <object>, <detail>) — fill with `fillSizeWords`. */
    words?: string;
    untested: boolean;
    weak: boolean;
    weakNote?: string;
    needsObject: boolean;
    objectOnly: boolean;
}

/** The prompt words for a saved size: the compiler's nearest size (its per-engine words) and, for sizes
 *  the compiler has no words for, our own proven sentence (C18, with blanks). */
export function promptSizeOf(f: Framing): PromptSize {
    const s = sizeInfo(f);
    return {
        size: s.promptSize, ...(s.promptWords ? { words: s.promptWords } : {}), untested: s.untested === true,
        weak: s.weak === true, ...(s.weak ? { weakNote: WEAK_SIZE_NOTE } : {}),
        needsObject: s.needsObject === true, objectOnly: s.objectOnly === true,
    };
}

/** C18: what fills a size sentence's blanks (all optional; read from the shot with `sizeFillOf`). */
export interface SizeFill {
    /** The scene's location, plain ("diner"). */
    place?: string | null;
    /** The character in frame ("Maya"). */
    name?: string | null;
    /** The shot's object, with its article ("the cup of coffee in her hands"). */
    object?: string | null;
    /** The object's surface (Macro); falls back to the object. */
    detail?: string | null;
}

const has = (v: string | null | undefined): v is string => typeof v === 'string' && v.trim().length > 0;

/** C18: the size's proven sentence with its blanks filled. `words` undefined = the compiler's own words.
 *  An Insert/Macro with no object → `missingObject: true` and the sentence WITHOUT the object (the shot
 *  row says "no subject yet"; never a made-up object). A missing place/name reads "scene"/"the character". */
export function fillSizeWords(f: Framing, fill: SizeFill): { words: string | undefined; missingObject: boolean } {
    const s = sizeInfo(f);
    if (!s.promptWords) return { words: undefined, missingObject: false };
    const object = has(fill.object) ? fill.object.trim() : null;
    const missingObject = s.needsObject === true && !object;
    let w = s.promptWords;
    if (!object) {
        // Drop the object, keep the frame words: "insert shot of the object only", "macro shot: extreme detail fills …".
        w = w.replace(/: <object>$/, '').replace(' of <object>: <detail>', ': extreme detail');
    }
    w = w
        .replace(/<place>/g, has(fill.place) ? fill.place.trim() : 'scene')
        .replace(/<name>/g, has(fill.name) ? fill.name.trim() : 'the character')
        .replace(/<detail>/g, has(fill.detail) ? fill.detail.trim() : object ?? 'the detail')
        .replace(/<object>/g, object ?? 'the object');
    return { words: w, missingObject };
}

/** C18: true when the size names an object and the shot has none (Insert / Macro). */
export function sizeSubjectMissing(f: Framing, fill: SizeFill): boolean {
    return fillSizeWords(f, fill).missingObject;
}

/** C18: the note on a shot row (Write's note badge, yellow): off the script first, then "no subject yet". */
export function shotRowNote(line: { unplaced?: boolean; scriptChanged?: boolean }, f: Framing | undefined, fill: SizeFill): string | undefined {
    if (line.unplaced) return 'not on the script yet';
    if (line.scriptChanged) return 'script changed';
    if (!f) return NO_SIZE_YET;
    return sizeSubjectMissing(f, fill) ? 'no subject yet' : undefined;
}

/** "INT. DINER - NIGHT" → "diner"; "EXT. WOODS" → "woods". */
const plainPlace = (name: string) =>
    name.replace(/^\s*(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\/E\.?|INT\.?|EXT\.?)\s+/i, '').replace(/\s+[-–—]\s+.*$/, '').trim().toLowerCase();
/** "MAYA" → "Maya"; "mary jane" → "Mary Jane". */
const plainName = (name: string) => name.trim().toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase());
/** "Coffee Cup" → "the coffee cup"; "her keys" stays. */
const plainObject = (name: string) => {
    const n = name.trim().toLowerCase();
    return /^(the|a|an|his|her|their|my|your|its|our)\s/.test(n) ? n : `the ${n}`;
};

/** C18: a shot's blanks from the Story Bible, by id: its location, its first character, its first prop
 *  (else the first object among `extraObjectIds`, e.g. the setup's "On:" picks). Unknown ids are skipped. */
export function sizeFillOf(
    shot: { characterIds?: readonly string[]; locationId?: string; propIds?: readonly string[] },
    entities: readonly { id: string; type: string; name: string }[],
    extraObjectIds: readonly string[] = [],
): SizeFill {
    const byId = (id: string | undefined) => (id ? entities.find((e) => e.id === id) : undefined);
    const loc = byId(shot.locationId);
    const who = (shot.characterIds ?? []).map(byId).find((e) => e?.type === 'character');
    const obj = [...(shot.propIds ?? []), ...extraObjectIds].map(byId).find((e) => e?.type === 'object');
    return {
        ...(loc && loc.type === 'location' && has(loc.name) ? { place: plainPlace(loc.name) } : {}),
        ...(who && has(who.name) ? { name: plainName(who.name) } : {}),
        ...(obj && has(obj.name) ? { object: plainObject(obj.name) } : {}),
    };
}

/* ─── Spans ─── */

export interface LineSpan {
    /** Index of the first covered line in the scene's script lines (inclusive). */
    from: number;
    /** Index of the last covered line (inclusive). */
    to: number;
}

/** Where a coverage line sits on the scene's script now. null = off the script
 *  (its start/end line was deleted, or it was never linked). */
export function lineSpan(line: Pick<CoverageLine, 'start' | 'end'>, scriptLineIds: readonly string[]): LineSpan | null {
    const a = line.start.lineId ? scriptLineIds.indexOf(line.start.lineId) : -1;
    const b = line.end.lineId ? scriptLineIds.indexOf(line.end.lineId) : -1;
    if (a < 0 || b < 0) return null;
    return { from: Math.min(a, b), to: Math.max(a, b) };
}

/** The script line ids a coverage line lights up (empty when it is off the script). */
export function highlightedLineIds(line: Pick<CoverageLine, 'start' | 'end'>, scriptLineIds: readonly string[]): string[] {
    const s = lineSpan(line, scriptLineIds);
    return s ? scriptLineIds.slice(s.from, s.to + 1) : [];
}

/** Cut one script line's text into plain / lit pieces for the given word ranges ([start, end)
 *  character offsets, e.g. a shot's resolved words from shot-script-link). Ranges may overlap
 *  or run past the text; they are clipped and merged. No ranges → one plain piece. */
export function litSegments(text: string, ranges: readonly { start: number; end: number }[]): { text: string; lit: boolean }[] {
    const n = text.length;
    const rs = ranges
        .map((r) => ({ start: Math.max(0, Math.min(n, r.start)), end: Math.max(0, Math.min(n, r.end)) }))
        .filter((r) => r.end > r.start)
        .sort((a, b) => a.start - b.start);
    const merged: { start: number; end: number }[] = [];
    for (const r of rs) {
        const last = merged[merged.length - 1];
        if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
        else merged.push({ ...r });
    }
    const out: { text: string; lit: boolean }[] = [];
    let at = 0;
    for (const r of merged) {
        if (r.start > at) out.push({ text: text.slice(at, r.start), lit: false });
        out.push({ text: text.slice(r.start, r.end), lit: true });
        at = r.end;
    }
    if (at < n || out.length === 0) out.push({ text: text.slice(at), lit: false });
    return out;
}

/** STEP 2b: one script line cut into pieces for BOTH the shot's lit words and the breakdown marks (Write's
 *  "Breakdown on" colours). Each piece carries lit + the breakdown categories over it (in category order of the
 *  marks given). Same input = same pieces. No ranges at all → one plain piece. */
export function scriptSegments<C extends string>(
    text: string,
    lit: readonly { start: number; end: number }[],
    marks: readonly { start: number; end: number; category: C }[],
): { text: string; lit: boolean; cats: C[] }[] {
    const n = text.length;
    const clip = (v: number) => Math.max(0, Math.min(n, v));
    const cuts = new Set<number>([0, n]);
    for (const r of [...lit, ...marks]) { cuts.add(clip(r.start)); cuts.add(clip(r.end)); }
    const xs = [...cuts].sort((a, b) => a - b);
    const out: { text: string; lit: boolean; cats: C[] }[] = [];
    for (let i = 0; i < xs.length - 1; i++) {
        const a = xs[i], b = xs[i + 1];
        if (b <= a) continue;
        const isLit = lit.some((r) => clip(r.start) <= a && clip(r.end) >= b);
        const cats: C[] = [];
        for (const m of marks) if (clip(m.start) <= a && clip(m.end) >= b && !cats.includes(m.category)) cats.push(m.category);
        const last = out[out.length - 1];
        if (last && last.lit === isLit && last.cats.join() === cats.join()) last.text += text.slice(a, b);
        else out.push({ text: text.slice(a, b), lit: isLit, cats });
    }
    if (out.length === 0) out.push({ text, lit: false, cats: [] });
    return out;
}

/* ─── Margin columns ─── */

export interface MarginLayout {
    /** lineId → margin column (0 = nearest the script). */
    column: Record<string, number>;
    columnCount: number;
    /** Lines with no place on the script (script changed / not linked), sorted by id. Never dropped. */
    offScript: string[];
}

/**
 * Lay the lines out in margin columns: each line takes the lowest column whose last line
 * ended above it. Lines are taken top-down; at the same start the longer one goes first
 * (so a scene-long Wide is the steady outer line), ties by id. Order-independent.
 */
export function layoutMarginColumns(lines: readonly CoverageLine[], scriptLineIds: readonly string[]): MarginLayout {
    const placed: Array<{ id: string; span: LineSpan }> = [];
    const offScript: string[] = [];
    for (const l of lines) {
        const span = lineSpan(l, scriptLineIds);
        if (span) placed.push({ id: l.id, span });
        else offScript.push(l.id);
    }
    placed.sort((x, y) => x.span.from - y.span.from || y.span.to - x.span.to || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    const lastEnd: number[] = [];
    const column: Record<string, number> = {};
    for (const p of placed) {
        let c = lastEnd.findIndex((end) => end < p.span.from);
        if (c < 0) { c = lastEnd.length; lastEnd.push(p.span.to); } else lastEnd[c] = p.span.to;
        column[p.id] = c;
    }
    return { column, columnCount: lastEnd.length, offScript: offScript.sort() };
}

/* ─── Count ─── */

export function decidedCount(lines: readonly Pick<CoverageLine, 'status'>[]): { decided: number; total: number; text: string } {
    const decided = lines.filter((l) => l.status === 'approved').length;
    return { decided, total: lines.length, text: `${decided} of ${lines.length} decided` };
}

/* ─── The scene's script ─── */

export interface SceneScript {
    sceneId: string;
    /** 1-based, in script order (same rule as the shot list / storyboard: script-scene-order.ts). */
    number: number;
    heading: string;
    /** The scene's lines straight from the screenplay: its heading up to the next heading. */
    lines: ScreenplayLine[];
}

const norm = (h: string) => headingKey(h);

/**
 * Cut the ONE screenplay into its scenes: walk the headings in order and match each to the first
 * unused project scene with the same heading (the rule in script-scene-order.ts). Lines are the
 * screenplay's own objects (not copies). Scenes with no heading in the script are left out.
 */
export function sceneScripts(scenes: readonly (Pick<Scene, 'id' | 'heading'> & { loose?: true })[], lines: readonly ScreenplayLine[]): SceneScript[] {
    const used = new Set<string>();
    const out: SceneScript[] = [];
    let cur: SceneScript | null = null;
    for (const l of lines) {
        if (l.type === 'scene-heading' && (l.text ?? '').trim()) {
            const match = scenes.find((s) => !s.loose && !used.has(s.id) && norm(s.heading) === norm(l.text));   // Job 3: loose = no script
            if (match) {
                used.add(match.id);
                cur = { sceneId: match.id, number: out.length + 1, heading: l.text, lines: [l] };
                out.push(cur);
            } else {
                cur = null; // a heading with no project scene: its lines belong to no scene here
            }
            continue;
        }
        cur?.lines.push(l);
    }
    return out;
}

/* ─── Drawing a line by hand ─── */

/** Film Rule −1 (owner 2026-10-30): only what a camera can see can be a shot. A margin line may start and end
 *  ONLY on these script lines; never on a scene heading, transition, character cue or parenthetical. */
export const CAMERA_LINE_TYPES: ReadonlySet<string> = new Set(['action', 'dialogue']);
export const isCameraLine = (l: Pick<ScreenplayLine, 'type'>): boolean => CAMERA_LINE_TYPES.has(l.type);

/** A drag in the margin from one script line to another → whole-line anchors (top line's first
 *  sentence to the bottom line's last sentence). Throws if either line is not in the scene.
 *  Film Rule −1: an edge on a heading / transition / cue / parenthetical snaps INSIDE the range to the
 *  nearest action or dialogue line; a range with none is a loud error (never a heading shot). */
export function anchorsFromDrag(
    fromLineId: string,
    toLineId: string,
    sceneLines: readonly ScreenplayLine[],
): { start: ScriptAnchor; end: ScriptAnchor } {
    const a = sceneLines.findIndex((l) => l.id === fromLineId);
    const b = sceneLines.findIndex((l) => l.id === toLineId);
    if (a < 0 || b < 0) {
        throw new Error(`That script line is not in this scene (${a < 0 ? fromLineId : toLineId}).`);
    }
    // TRAP (Rule −1): snap BEFORE anything is saved — a line that starts on the heading (old Wide, 1F) has a
    // start handle nobody can grab and links its shot to the heading. Snap inward, never outward.
    let lo = Math.min(a, b), hi = Math.max(a, b);
    while (lo <= hi && !isCameraLine(sceneLines[lo])) lo++;
    while (hi >= lo && !isCameraLine(sceneLines[hi])) hi--;
    if (lo > hi) {
        throw new Error('Nothing there is something a camera can see (only a heading, character name, parenthetical or transition) — a shot needs action or dialogue.');
    }
    const top = sceneLines[lo];
    const bottom = sceneLines[hi];
    const lastSentence = Math.max(0, splitActionIntoSentences(bottom.text ?? '').length - 1);
    return {
        start: { lineId: top.id, sentenceIndex: 0 },
        end: { lineId: bottom.id, sentenceIndex: lastSentence },
    };
}

/** The first free setup label in the scene ("1A", then "1B"…; a removed letter is reused). */
export function nextSetupLabel(setups: readonly { label: string }[], sceneNumber: number): string {
    const taken = new Set(setups.map((s) => s.label));
    for (let i = 0; ; i++) {
        const label = setupLabel(sceneNumber, i);
        if (!taken.has(label)) return label;
    }
}
