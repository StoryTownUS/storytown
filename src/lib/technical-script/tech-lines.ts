/* ═══════════════════════════════════════════════════════════════
   THE TECHNICAL SCRIPT ON COVERAGE — pure helpers (Step 3, owner 2026-11-16).
   Coverage shows a scene's techLines (numbered, one idea per line) and shots are built ON TOP of whole lines.
   Everything here is PURE (no store, no React): numbering, the presence strip, whole-line ranges, the shot ↔ lines
   link (`linesOfShot`), the words / cast a shot gets from its lines, line split / join, the screenplay-changed check
   (a small hash of the source lines' words, stored per tech line at read time), and the re-read id keeping.
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity, Scene, ShotRow, TechLine, TechPresence, TechStaging } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { fold } from './tech-script';
import { stagingWords } from './staging';
import { sceneScripts } from '@/lib/coverage/lining';

/* ─── shot ↔ lines (identity by id) ─── */

/** The tech line ids a shot covers, in the order saved. Step 2's single `techLineId` reads as a one-item list. */
export const linesOfShot = (r: Pick<ShotRow, 'techLineId' | 'techLineIds'>): string[] =>
    r.techLineIds?.length ? r.techLineIds : r.techLineId ? [r.techLineId] : [];

/** The fields that say which lines a shot covers — both written for now (Step 2 readers read `techLineId`). */
export const coverFields = (ids: readonly string[]): Pick<ShotRow, 'techLineId' | 'techLineIds'> => ({ techLineIds: [...ids], techLineId: ids[0] });

/** Lines a camera can cover (dividers are never a shot). */
export const shootable = (tls: readonly TechLine[]): TechLine[] => tls.filter((t) => t.kind !== 'divider');

/** AD-FIX F4 (KR-14): THE count of a technical script — every door (Bell, import, readTechScript, the read-back) says it
 *  this way: action/dialogue lines are "technical lines" (= the numbers 1…n); dividers / on-screen titles are named apart. */
export function techCount(tls: readonly Pick<TechLine, 'kind'>[]): { lines: number; titles: number } {
    const lines = tls.filter((t) => t.kind !== 'divider').length;
    return { lines, titles: tls.length - lines };
}
/** "45 technical lines + 2 titles" (no titles → "45 technical lines"). */
export const techCountWords = (c: { lines: number; titles: number }): string =>
    `${c.lines} technical line${c.lines === 1 ? '' : 's'}${c.titles ? ` + ${c.titles} title${c.titles === 1 ? '' : 's'}` : ''}`;

/** 1…n per action / dialogue line; dividers get no number. */
export function techNumbers(tls: readonly TechLine[]): Map<string, number> {
    const out = new Map<string, number>();
    let n = 0;
    for (const t of tls) if (t.kind !== 'divider') out.set(t.id, ++n);
    return out;
}

/** Every whole line from `a` to `b` (either order), dividers left out. Unknown id → []. A shot is never inside half a line. */
export function techRange(tls: readonly TechLine[], a: string, b: string): string[] {
    const i = tls.findIndex((t) => t.id === a), j = tls.findIndex((t) => t.id === b);
    if (i < 0 || j < 0) return [];
    return tls.slice(Math.min(i, j), Math.max(i, j) + 1).filter((t) => t.kind !== 'divider').map((t) => t.id);
}

/** A shot's lines as a whole run, in script order (fills a gap so a shot is always one run of lines). */
export function wholeRun(tls: readonly TechLine[], ids: readonly string[]): string[] {
    const at = ids.map((id) => tls.findIndex((t) => t.id === id)).filter((i) => i >= 0);
    if (!at.length) return [];
    return techRange(tls, tls[Math.min(...at)].id, tls[Math.max(...at)].id);
}

/** The shot covering a line that the pointer should light: the one with the FEWEST lines (most specific), then order. */
export function shotAtTechLine(rows: readonly ShotRow[], techLineId: string): ShotRow | null {
    return rows.filter((r) => linesOfShot(r).includes(techLineId))
        .sort((a, b) => linesOfShot(a).length - linesOfShot(b).length || a.order - b.order)[0] ?? null;
}

/** Margin columns for shots over lines (same packing as the screenplay margin: a column is reused once free). */
export function techMargin(rows: readonly ShotRow[], tls: readonly TechLine[]): { span: Record<string, { from: number; to: number }>; column: Record<string, number>; columnCount: number } {
    const span: Record<string, { from: number; to: number }> = {};
    for (const r of rows) {
        const at = linesOfShot(r).map((id) => tls.findIndex((t) => t.id === id)).filter((i) => i >= 0);
        if (at.length) span[r.id] = { from: Math.min(...at), to: Math.max(...at) };
    }
    const placed = Object.entries(span).sort(([x, a], [y, b]) => a.from - b.from || b.to - a.to || (x < y ? -1 : 1));
    const lastEnd: number[] = [];
    const column: Record<string, number> = {};
    for (const [id, s] of placed) {
        let c = lastEnd.findIndex((end) => end < s.from);
        if (c < 0) { c = lastEnd.length; lastEnd.push(s.to); } else lastEnd[c] = s.to;
        column[id] = c;
    }
    return { span, column, columnCount: lastEnd.length };
}

/** A scene's shots in script order: by their first line, then the order they had (an insert stays after its wide;
 *  a shot with no line keeps its place after the shot before it). Returns NEW objects with `order` 0…n. */
export function scriptOrder(rows: readonly ShotRow[], tls: readonly TechLine[]): ShotRow[] {
    const sorted = [...rows].sort((a, b) => a.order - b.order);
    const first = (r: ShotRow) => { const at = linesOfShot(r).map((id) => tls.findIndex((t) => t.id === id)).filter((i) => i >= 0); return at.length ? Math.min(...at) : null; };
    const onLines = sorted.filter((r) => first(r) !== null).sort((a, b) => first(a)! - first(b)! || a.order - b.order);
    const out = [...onLines];
    for (const r of sorted) {
        if (first(r) !== null) continue;
        const prev = sorted.slice(0, sorted.indexOf(r)).reverse().find((x) => out.includes(x));
        out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, r);
    }
    return out.map((r, i) => (r.order === i ? r : { ...r, order: i }));
}

/* ─── what a shot gets from its lines ─── */

/** The people PRESENT on these lines (dialogue speaker included unless only a voice), first seen first. */
export function castOfLines(lines: readonly TechLine[]): string[] {
    const out: string[] = [];
    for (const tl of lines) {
        for (const [id, st] of Object.entries(tl.presence)) if (st === 'present' && !out.includes(id)) out.push(id);
        if (tl.kind === 'dialogue' && tl.speaker && !out.includes(tl.speaker) && (tl.presence[tl.speaker] ?? 'present') === 'present') out.push(tl.speaker);
    }
    return out;
}

/** The people the DIRECTOR added to a shot: its linked ids that are not already its lines' people (the script read writes
 *  those into `characterIds` too, so they are no hand link) and are not only a voice / photo / mention there. No lines = all.
 *  `castAddIds` are the director's own, so they count even when the lines have them too (old saves have none). */
export function handAddedIds(r: Partial<Pick<ShotRow, 'characterIds' | 'castAddIds'>>, lines: readonly TechLine[]): string[] {
    const cast = castOfLines(lines);
    const own = new Set(r.castAddIds ?? []);
    const onlyTalkedOf = (id: string) => !cast.includes(id) && lines.some((t) => t.presence[id] && t.presence[id] !== 'present');
    return [...new Set([...(r.characterIds ?? []), ...own])].filter((id) => (own.has(id) || !cast.includes(id)) && !onlyTalkedOf(id));
}

/** A shot's words from its lines (" · " between lines, as a reader splits them). */
export const wordsOfLines = (lines: readonly TechLine[]): string => lines.map((t) => t.text.trim()).filter(Boolean).join(' · ');

/** The screenplay line ids under these lines (each once, in order). */
export const sourcesOfLines = (lines: readonly TechLine[]): string[] => [...new Set(lines.flatMap((t) => t.sourceLineIds))];

/** The tech lines a shot covers, as objects in script order. */
export const techLinesOfShot = (r: Pick<ShotRow, 'techLineId' | 'techLineIds'>, tls: readonly TechLine[]): TechLine[] => {
    const ids = linesOfShot(r);
    return tls.filter((t) => ids.includes(t.id));
};

/* ─── presence strip ─── */

const STATE_WORDS: Record<Exclude<TechPresence, 'present'>, string> = {
    mentioned: 'mentioned', memory: 'in a memory', photo: 'in the photo', voice: 'voice only',
};

/** A line's staging of the people who are in the room on it (Step 5). */
export const stagingOn = (t: TechLine): TechStaging[] => (t.staging?.length ? t.staging.filter((s) => castOfLines([t]).includes(s.who)) : []);

/** One person's staging in words: "in the bed, lying (read from 'under the covers')". */
export const stagingLine = (s: TechStaging): string => `${stagingWords(s)}${s.place?.inferred && !s.by ? ` (read from '${s.quote}')` : ''}`;

/** The quiet strip under a line — ONLY where presence changes from the line before (never the whole cast each line).
 *  First line: "Here: Maria · Daniel: in the photo". Later: "Lucia enters", "Lucia leaves", "Josh: in the photo".
 *  Step 5: and the line's own staging, "Leo: in the bed, lying (read from 'under the covers')". */
export function presenceStrip(prev: TechLine | null, cur: TechLine, nameOf: (id: string) => string): string | null {
    if (cur.kind === 'divider') return null;
    const now = cur.presence, before = prev?.presence ?? {};
    const parts: string[] = [];
    const staged = stagingOn(cur).filter((s) => stagingWords(s));
    const says = (id: string, does: TechStaging['does']) => staged.some((s) => s.who === id && s.does === does);
    if (!prev) {
        const here = Object.entries(now).filter(([, s]) => s === 'present').map(([id]) => nameOf(id));
        if (here.length) parts.push(`Here: ${here.join(', ')}`);
    }
    for (const [id, s] of Object.entries(now)) {
        if (s === before[id]) continue;
        if (s === 'present') { if (prev && !says(id, 'enters')) parts.push(`${nameOf(id)} enters`); }
        else parts.push(`${nameOf(id)}: ${STATE_WORDS[s]}`);
    }
    for (const [id, s] of Object.entries(before)) if (s === 'present' && !(id in now)) parts.push(`${nameOf(id)} leaves`);
    for (const s of staged) parts.push(`${nameOf(s.who)}: ${stagingLine(s)}`);
    return parts.length ? parts.join(' · ') : null;
}

/** "who's here" choices for the line menu, in film words. */
export const PRESENCE_CHOICES: ReadonlyArray<{ id: TechPresence; label: string }> = [
    { id: 'present', label: 'Here (in the room)' }, { id: 'mentioned', label: 'Only mentioned' },
    { id: 'photo', label: 'In a photo' }, { id: 'memory', label: 'In a memory' }, { id: 'voice', label: 'Voice only' },
];

/* ─── split / join a line ─── */

/** Split `text` at `at` — ONLY at a sentence boundary (after . ! ? … or a closing bracket, or before an opening one).
 *  Returns the two halves, or a plain reason why not. */
export function splitAtSentence(text: string, at: number): { ok: true; parts: [string, string] } | { ok: false; why: string } {
    const left = text.slice(0, at).trimEnd(), right = text.slice(at).trimStart();
    if (!left || !right) return { ok: false, why: 'Put the cursor between two sentences of the line (not at its start or end).' };
    const endsSentence = /(?:[.!?…]|--)["”'’)\]]*$/.test(left) || /\)$/.test(left) || /^\(/.test(right);
    if (!endsSentence) return { ok: false, why: 'A line is split only where a sentence ends — the cursor is inside a sentence.' };
    return { ok: true, parts: [left, right] };
}

/* ─── the screenplay changed after the read ─── */

/* script-read-locks lock 1 (owner 2026-11-30: "a spacebar hit is not a change"): every hash below compares the WORDS —
   trimmed, runs of whitespace collapsed, blank lines dropped, line ids ignored. A line's TYPE counts only where it
   changes what a camera sees: a scene heading, an on-screen title (transition), a character cue; action / dialogue /
   parenthetical are all "words seen or heard" (the editor's own type guess flipping between them is not a change).
   Old saved hashes (made the old way, `legacy…`) still match: compared both ways, and `readIfScriptChanged` re-hashes
   them the new way when the old way matches (migrate). */

/** A line's words as they count (lock 1). '' = a blank line. */
export const wordsOf = (text: string | undefined): string => (text ?? '').replace(/\s+/g, ' ').trim();
const typeClass = (t: string): string => (t === 'scene-heading' ? 'h' : t === 'transition' ? 't' : t === 'character' ? 'c' : 'w');

/** A small hash of the screenplay words under a tech line (FNV-1a, base 36). */
export function sourceHash(lines: readonly Pick<ScreenplayLine, 'id' | 'text'>[], ids: readonly string[]): string {
    return fnv(ids.map((id) => { const l = lines.find((x) => x.id === id); return l ? wordsOf(l.text) : '\u0000gone'; }).join('\n'));
}
/** The pre-lock-1 `sourceHash` (raw text) — only to recognise hashes saved before 2026-11-30. */
export function legacySourceHash(lines: readonly Pick<ScreenplayLine, 'id' | 'text'>[], ids: readonly string[]): string {
    return fnv(ids.map((id) => lines.find((l) => l.id === id)?.text ?? '\u0000gone').join('\n'));
}
function fnv(text: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
}

/** The whole screenplay's hash (the same FNV as `sourceHash`) — `Project.scriptReadHash`. Words + the type classes
 *  that change what a camera sees (an action line turned into a scene heading IS a change — leo-script-read). */
export function scriptWordsHash(lines: readonly Pick<ScreenplayLine, 'text' | 'type'>[]): string {
    return fnv(lines.filter((l) => wordsOf(l.text)).map((l) => `${typeClass(l.type)}\u0000${wordsOf(l.text)}`).join('\n'));
}
/** The pre-lock-1 `scriptWordsHash` (raw text, every type) — only to recognise hashes saved before 2026-11-30. */
export function legacyWordsHash(lines: readonly Pick<ScreenplayLine, 'text' | 'type'>[]): string {
    return fnv(lines.map((l) => `${l.type}\u0000${l.text}`).join('\n'));
}
/** Is a saved words hash these words (made the new way or the old way)? */
export const sameWords = (saved: string | undefined, lines: readonly Pick<ScreenplayLine, 'text' | 'type'>[]): boolean =>
    !!saved && (saved === scriptWordsHash(lines) || saved === legacyWordsHash(lines));

/** Do the screenplay's words differ from what the last whole read read? Never read (and it has words) = yes. A project
 *  read before `scriptReadHash` existed falls back to the per-line hashes (Coverage's "changed since read"). */
export function scriptChangedSinceRead(p: { scriptReadHash?: string; scenes: readonly { techLines?: readonly TechLine[] }[] }, lines: readonly Pick<ScreenplayLine, 'id' | 'text' | 'type'>[]): boolean {
    if (!lines.some((l) => l.text.trim())) return false;
    if (p.scriptReadHash) return !sameWords(p.scriptReadHash, lines);
    const read = p.scenes.flatMap((s) => s.techLines ?? []);
    return read.length ? changedTechLines(read, lines).length > 0 : true;
}

/** script-read-on-need: each project scene's words hash, in script order (`Project.scriptReadScenes`; `legacy` = the
 *  old way, compare only — strip it before saving). null = a heading with no project scene yet (a new / renamed
 *  heading) — only the whole read can place it. */
export function sceneHashes(scenes: readonly (Pick<Scene, 'id' | 'heading' | 'order'> & { loose?: true })[], lines: readonly ScreenplayLine[]): Array<{ id: string; hash: string; legacy: string }> | null {
    const scripts = sceneScripts([...scenes].sort((a, b) => a.order - b.order), lines);
    if (scripts.length !== lines.filter((l) => l.type === 'scene-heading' && l.text.trim()).length) return null;
    return scripts.map((x) => ({ id: x.sceneId, hash: scriptWordsHash(x.lines), legacy: legacyWordsHash(x.lines) }));
}
/** `sceneHashes` as saved (no `legacy`). */
export const savedSceneHashes = (h: ReturnType<typeof sceneHashes>): Array<{ id: string; hash: string }> | undefined =>
    h?.map(({ id, hash }) => ({ id, hash }));

/** Which scenes the automatic read sends: only those whose words changed (lock 2: by scene id, never by position — a
 *  scene added → only it; a scene removed or moved → nothing to read). 'all' ONLY for a real first read (nothing read
 *  yet) or a heading with no project scene (a scene the user's words added / renamed — the whole read places it). */
export function scenesToRead(read: readonly { id: string; hash: string }[] | undefined, now: readonly { id: string; hash: string; legacy?: string }[] | null): string[] | 'all' {
    if (!read?.length || !now) return 'all';
    const was = new Map(read.map((x) => [x.id, x.hash]));
    return now.filter((s) => { const h = was.get(s.id); return h !== s.hash && (!s.legacy || h !== s.legacy); }).map((s) => s.id);
}

/** Lock 2: the automatic read's plan. A project read before per-scene hashes were kept (no `scriptReadScenes`) is NOT
 *  a first read: each scene's own tech-line hashes say whether IT changed (never 'all' for a project already read). */
export function readPlan(p: { scriptReadScenes?: readonly { id: string; hash: string }[]; scenes: readonly (Pick<Scene, 'id' | 'heading' | 'order' | 'techLines'> & { loose?: true })[] }, lines: readonly ScreenplayLine[]): string[] | 'all' {
    const now = sceneHashes(p.scenes, lines);
    let read = p.scriptReadScenes;
    if (!read?.length && now && p.scenes.some((s) => s.techLines?.length)) {
        read = now.map((s) => {
            const tls = p.scenes.find((x) => x.id === s.id)?.techLines ?? [];
            return { id: s.id, hash: tls.length && !changedTechLines(tls, lines).length ? s.hash : '' };
        });
    }
    return scenesToRead(read, now);
}

/** The tech lines whose screenplay words changed since the read (a line read before hashes were kept never counts).
 *  Lock 1: a hash made the old way still matches; a line whose screenplay line ids are gone (re-numbered) is
 *  unchanged when its own words are still in the screenplay. */
export function changedTechLines(tls: readonly TechLine[], lines: readonly Pick<ScreenplayLine, 'id' | 'text'>[]): string[] {
    let all: string | null = null;
    return tls.filter((t) => {
        if (!t.sourceHash || sourceHash(lines, t.sourceLineIds) === t.sourceHash || legacySourceHash(lines, t.sourceLineIds) === t.sourceHash) return false;
        if (t.sourceLineIds.some((id) => lines.some((l) => l.id === id))) return true;
        all ??= lines.map((l) => wordsOf(l.text)).join(' ');
        return !wordsOf(t.text) || !all.includes(wordsOf(t.text));
    }).map((t) => t.id);
}

/* ─── the re-read keeps ids ─── */

export interface KeptIds {
    /** For each fresh line (same order): the id it gets — an old id when it matches, else null (a new id). */
    ids: Array<string | null>;
    /** Old line id → the surviving line its shots move to (it vanished). */
    moved: Map<string, string>;
}

/**
 * Which old ids the fresh lines keep: (1) same kind + same words; (2) inside each changed area (between two kept
 * lines) the rest pair up BY POSITION (action/dialogue with action/dialogue, divider with divider); (3) an old line
 * left over vanished — its shots move to the nearest kept line before it (else after it).
 */
export function keepIds(old: readonly TechLine[], fresh: readonly Pick<TechLine, 'kind' | 'text'>[]): KeptIds {
    const ids: Array<string | null> = fresh.map(() => null);
    const used = new Set<number>();
    fresh.forEach((f, i) => {
        const j = old.findIndex((o, k) => !used.has(k) && o.kind === f.kind && fold(o.text) === fold(f.text));
        if (j >= 0) { used.add(j); ids[i] = old[j].id; }
    });
    // anchors: word matches that keep script order
    const anchors: Array<[number, number]> = [[-1, -1]];
    fresh.forEach((_, i) => {
        if (ids[i] === null) return;
        const j = old.findIndex((o) => o.id === ids[i]);
        if (j > anchors[anchors.length - 1][1]) anchors.push([i, j]);
    });
    anchors.push([fresh.length, old.length]);
    const camera = (k: TechLine['kind']) => k !== 'divider';
    for (let a = 0; a < anchors.length - 1; a++) {
        const [fi0, oj0] = anchors[a], [fi1, oj1] = anchors[a + 1];
        const openOld = old.map((_, k) => k).filter((k) => k > oj0 && k < oj1 && !used.has(k));
        for (let i = fi0 + 1; i < fi1; i++) {
            if (ids[i] !== null) continue;
            const k = openOld.findIndex((j) => camera(old[j].kind) === camera(fresh[i].kind));
            if (k < 0) continue;
            const j = openOld.splice(k, 1)[0];
            used.add(j); ids[i] = old[j].id;
        }
    }
    return { ids, moved: movedOf(old, new Set(ids.filter((x): x is string => !!x))) };
}

/** An old line that vanished (not in `kept`) → the nearest kept line before it (else after it). */
export function movedOf(old: readonly TechLine[], kept: ReadonlySet<string>): Map<string, string> {
    const moved = new Map<string, string>();
    old.forEach((o, j) => {
        if (kept.has(o.id) || o.kind === 'divider') return;
        const back = old.slice(0, j).reverse().find((x) => kept.has(x.id) && x.kind !== 'divider');
        const fwd = old.slice(j + 1).find((x) => kept.has(x.id) && x.kind !== 'divider');
        const to = back ?? fwd;
        if (to) moved.set(o.id, to.id);
    });
    return moved;
}

/* ─── shot-box-tie (owner 2026-11-30): "Tie each box to the writer's words, not the AI's notes" ───
   The read remembers each scene's screenplay lines (`Scene.readLines` = [id, words hash]). Next time only the lines
   the writer changed / added are sent; every other technical line stays exactly as it was (same id, same words). A
   pasted line (new id, same words) IS the same line (`remap`). Pure. */

/** One screenplay line's words hash (lock-1 words: whitespace collapsed; = `sourceHash` of that one line). */
export const lineHash = (l: Pick<ScreenplayLine, 'id' | 'text'>): string => sourceHash([l], [l.id]);

/** A scene's lines as `Scene.readLines` saves them (lines with words, heading included). */
export const readLinesOf = (scene: readonly Pick<ScreenplayLine, 'id' | 'text'>[]): Array<[string, string]> =>
    scene.filter((l) => wordsOf(l.text)).map((l) => [l.id, lineHash(l)]);

/** The writer's lines now vs the last read: `remap` = old id → new id (cut + paste: the id is gone, the same words
 *  sit on a new line of the scene); `changed` = ids of lines whose words are new or edited (heading excluded). */
export function writerLineMap(readLines: readonly (readonly [string, string])[], scene: readonly Pick<ScreenplayLine, 'id' | 'text' | 'type'>[]): { remap: Map<string, string>; changed: Set<string> } {
    const was = new Map(readLines.map(([id, h]) => [id, h]));
    const here = new Set(scene.map((l) => l.id));
    const remap = new Map<string, string>();
    const changed = new Set<string>();
    for (const l of scene) {
        if (!wordsOf(l.text) || l.type === 'scene-heading') continue;
        const h = lineHash(l);
        if (was.get(l.id) === h) continue;
        if (!was.has(l.id)) {
            const from = [...was].find(([id, wh]) => wh === h && !here.has(id) && !remap.has(id));
            if (from) { remap.set(from[0], l.id); continue; }
        }
        changed.add(l.id);
    }
    return { remap, changed };
}

/** A tech line's screenplay ids after a cut + paste (the new ids). */
export const remapped = (ids: readonly string[], remap: ReadonlyMap<string, string>): string[] => ids.map((id) => remap.get(id) ?? id);

export interface PartialRead {
    /** Old lines whose words did not change: kept as they are (ids, words, cast), screenplay ids moved with a paste. */
    keep: TechLine[];
    /** Old lines on a changed / deleted screenplay line — their fresh read replaces them (paired by screenplay line). */
    dirty: TechLine[];
    /** What the model reads: the heading, the changed / new lines, the rest of a dirty line's lines, and the cue of a
     *  sent dialogue. Only the heading = nothing to read (a deletion / a move). */
    send: ScreenplayLine[];
    remap: Map<string, string>;
}

/** Which lines of a scene a re-read sends. null = the scene was read before `readLines` existed (read it whole). */
export function partialRead(before: readonly TechLine[], readLines: readonly (readonly [string, string])[] | undefined, scene: readonly ScreenplayLine[]): PartialRead | null {
    if (!readLines?.length || !before.length) return null;
    const { remap, changed } = writerLineMap(readLines, scene);
    const here = new Set(scene.map((l) => l.id));
    const keep: TechLine[] = [];
    const dirty: TechLine[] = [];
    for (const t of before) {
        const ids = remapped(t.sourceLineIds, remap);
        if (ids.length && ids.every((id) => here.has(id) && !changed.has(id))) keep.push({ ...t, sourceLineIds: ids, sourceHash: sourceHash(scene, ids) });
        else if (!ids.some((id) => here.has(id) || readLines.some(([r]) => r === id))) keep.push(t); // not this scene's words (a divider before the heading)
        else dirty.push(t);
    }
    const want = new Set(changed);
    for (const t of dirty) for (const id of remapped(t.sourceLineIds, remap)) if (here.has(id)) want.add(id);
    // a line already covered by a KEPT technical line is never re-cut (a cue shared by a kept and a changed dialogue)
    const kept = new Set(keep.flatMap((t) => t.sourceLineIds));
    for (const id of [...want]) if (kept.has(id) && !changed.has(id)) want.delete(id);
    // the cue (and parenthetical) above a sent dialogue line rides along so the model knows who speaks
    scene.forEach((l, i) => {
        if (!want.has(l.id) || l.type !== 'dialogue') return;
        for (let j = i - 1; j >= 0; j--) {
            const x = scene[j];
            if (!wordsOf(x.text)) continue;
            if (x.type !== 'character' && x.type !== 'parenthetical') break;
            want.add(x.id);
            if (x.type === 'character') break;
        }
    });
    const send = scene.filter((l) => (l.type === 'scene-heading' && l === scene.find((x) => x.type === 'scene-heading')) || want.has(l.id));
    return { keep, dirty, send, remap };
}

/** Screenplay ids that are the writer's words (not the heading, not a cue). */
export const writerIds = (ids: readonly string[], lines: readonly Pick<ScreenplayLine, 'id' | 'type'>[]): string[] =>
    ids.filter((id) => { const l = lines.find((x) => x.id === id); return !!l && l.type !== 'scene-heading' && l.type !== 'character'; });

/* ─── a shot's derived fields ─── */

/** Does the shot still say what its lines said (so new words may replace it)? Else the user wrote over it. */
export const saysItsLines = (r: Pick<ShotRow, 'action'>, before: readonly TechLine[]): boolean =>
    fold(r.action) === fold(wordsOfLines(before)) || !r.action.trim();

/** Same people, any order. */
export const sameCast = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/** The name an 'auto-<key>' id was made from ("auto-bill" → "BILL"); '' for any other id. */
export const nameOfAutoId = (id: string): string => (id.startsWith('auto-') ? id.slice(5).replace(/-/g, ' ').toUpperCase() : '');

const warnedMissing = new Set<string>();
/** The scene's Bible names by id (for the strip and the speaker). Step 3b: NEVER "someone" — an id the Bible lacks
 *  shows the name the read gave (`Scene.techNames`), else the name in its auto id; said loudly once in the console. */
export const nameOfIn = (bible: readonly Pick<BibleEntity, 'id' | 'name'>[], names: Readonly<Record<string, string>> = {}) => (id: string) => {
    const hit = bible.find((e) => e.id === id)?.name;
    if (hit) return hit;
    if (!warnedMissing.has(id)) { warnedMissing.add(id); console.error(`[technical-script] Story Bible card "${id}" is missing — showing the read's name`); }
    return names[id] || nameOfAutoId(id) || id;
};

/** Scene helper: its tech lines (empty = not read). */
export const techLinesOf = (scene: Pick<Scene, 'techLines'> | null | undefined): TechLine[] => scene?.techLines ?? [];
