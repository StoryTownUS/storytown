/* ═══════════════════════════════════════════════════════════════
   THE TECHNICAL SCRIPT — the pure half (Step 2, owner 2026-11-16). No store, no network, no React.

   Owner's model (his words):
   - "Three kinds of words, never mixed up: a CHARACTER DESCRIPTION ('AMANDA. 30s. Gorgeous. Mascara smeared…' = her
     intro), an ACTION ('She takes a shot of whisky while staring at her wedding photo'), a DIALOGUE line."
   - "A character description is never a shot and never goes in a picture prompt. It belongs to the character."
   - Technical script = "numbered lines, ONE IDEA PER LINE", in "the writer's own words (AI cuts and sorts, never
     invents; each line linked to its screenplay spot); actions inside dialogue = their own line; 'EPISODE n:' = a
     divider, never a shot."
   - "Presence per line: present / mentioned only / in a memory / in a photo / voice only."
   - "Never split a shot in the middle of a sentence."
   - "One call for short scripts; scene-by-scene ONLY when the script is long, with a size threshold."

   buildTechScriptRequest → the prompt (lines labelled L1, L2… — short ids for the model, mapped back by `toLineIds`)
   repairTechScript       → fixes what is SAFE first (line wraps, near-exact sentences, dropped sentences, headings)
   checkTechScript        → THE LOCK on the AI's answer: writer's words only, nothing dropped, no line ONLY a description
   scriptBatches          → one batch, or whole scenes per batch past LONG_SCRIPT_CHARS
   ═══════════════════════════════════════════════════════════════ */

import { isPageMark, isTitleLine, PAIRED_VOICE_RE, TITLE_CUE_RE, type ScreenplayLine } from '@/lib/screenplay-model';
import type { TechPresence, TechStaging } from '@/lib/schema';
import { foldNameChars, entityNameKey } from '@/lib/entity-name-key';
import { MOVEMENTS } from '@/lib/set3d/movements';
import { readStaging, stagingProblem, withStaging } from './staging';

/** Past this many characters of script text the read goes scene by scene (batches of whole scenes ≤ this size).
 *  ~40k characters ≈ 20–25 screenplay pages (owner: "one call for short scripts (e.g. ≤20 pages)"). */
export const LONG_SCRIPT_CHARS = 40_000;

export const PRESENCE: readonly TechPresence[] = ['present', 'mentioned', 'memory', 'photo', 'voice'];

/** The description fields the model may fill (mapped onto the real Bible fields by apply.ts). */
export interface TechDescription { looks?: string; wardrobe?: string; innerLife?: string; age?: string; other?: string }
export interface TechEntity { kind: 'character' | 'location' | 'prop'; name: string; description?: TechDescription }
export interface TechAnswerLine {
    kind: 'action' | 'dialogue' | 'divider';
    text: string;
    /** Dialogue: the speaker's NAME (the model answers in names; apply.ts maps names → Bible ids). */
    speaker?: string;
    sourceLineIds: string[];
    presence?: Record<string, TechPresence>;
    /** Where / how a person is on this line (`who` = the NAME, like presence). */
    staging?: TechStaging[];
}
export interface TechAnswerScene { sceneHeadingLineId: string; lines: TechAnswerLine[] }
/** The model's answer (STRICT JSON). Line ids are the model's labels (L1…) until `toLineIds` maps them. */
export interface TechAnswer { entities: TechEntity[]; scenes: TechAnswerScene[] }

export interface TechCheck { ok: boolean; problems: string[] }

/** "EPISODE 1:", "ACT TWO" … — the same divider words the import's cleaner knows (screenplay-model). */
export const DIVIDER = /^\s*(EPISODE|ACT|PART|CHAPTER|BOOK)\s+([0-9]+|[IVXLC]+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN)\b[^a-z]*$/i;
/** A line that is never a shot: an episode / act title, or an on-screen TITLE ("ON SCREEN: …", KLOTHO-B). */
const isDividerLine = (l: ScreenplayLine) => (l.type === 'transition' && DIVIDER.test(l.text)) || isTitleLine(l);
/** Lines whose words must land somewhere (a technical line or an entry's description). */
const MUST_COVER = new Set<ScreenplayLine['type']>(['action', 'dialogue']);
/** …except a page mark ("2.2.") left in an old import: never a line (KLOTHO-B). */
const mustCover = (l: ScreenplayLine) => MUST_COVER.has(l.type) && !isPageMark(l.text);

/** Words compared the forgiving way: ’ = ', dashes, spaces, case. */
export function fold(s: string): string {
    return foldNameChars(s).toLowerCase().replace(/\s+/g, ' ').trim();
}

/* ─── The prompt ─── */

export const TECH_SCRIPT_SYSTEM = `You turn a screenplay into a director's TECHNICAL SCRIPT and fill its Story Bible. You cut and sort the writer's words. You never invent, rephrase, summarise or add a word.

The screenplay comes as numbered lines: "L12 [action] text". Line types: scene-heading, action, character (a speaking cue), dialogue, parenthetical, transition.

Every word of an action or dialogue line is exactly ONE of three kinds:
1. CHARACTER DESCRIPTION - how a person (or place, or prop) is introduced: age, looks, wardrobe, manner. Example: "AMANDA. 30s. Gorgeous. Mascara smeared beneath her eyes from the night before." A description is NEVER a technical line. It goes into "entities" on that person/place/prop, copied word for word.
2. ACTION - what happens on screen. Example: "She takes a shot of whisky while staring at her wedding photo."
3. DIALOGUE - what a character says.

TECHNICAL LINES - rules:
- ONE IDEA PER LINE: one action, or one piece of dialogue, in the writer's own words, copied exactly (same words, same spelling, same punctuation). Never replace "She" with a name; never join or reword.
- Never cut a sentence across two lines. A line is one or more WHOLE sentences. The ONLY exception: an action in brackets inside a dialogue ("...was horrible (Noticing the glass) What happened?") becomes its OWN action line, between the two dialogue parts.
- "EPISODE 1:", "ACT TWO" and the like = one "divider" line (never action).
- An on-screen title ("ON SCREEN: ...", "SUPER: ...", "TITLE CARD: ..." - a transition line) = ONE "divider" line with that line's whole words: words shown on the screen, never dialogue, never a speaker, never a person, nobody in its presence.
- Keep the screenplay's order. Skip scene headings and character cues (they are not lines).
- "sourceLineIds" = the L-ids the words come from (usually one).
- Dialogue lines: "speaker" = the character's name as in the cue, without (V.O.)/(CONT'D).
- "presence": EVERY named person in the scene at that moment, with ONE state each:
  "present" (physically there, on screen), "mentioned" (only talked about), "memory" (in a memory/flashback), "photo" (only in a photo/picture/screen), "voice" (heard only: V.O., phone, off-screen).
  A person who is in the room stays "present" on every line while they are there, even when they do nothing. A person who never enters is never "present".
  "voice" is ONLY on the lines that person speaks: a narrator / voice-over is absent from the action lines between his lines.
- "staging": ONLY when the line's own words say where a present person is, how, or that they come or go. One item per person: "who" (the name), "quote" (the words you read it from, copied exactly from this line), and what they say of "does" (enters, leaves, moves, sits, lies, stands, stays) and "place": "noun" = a piece of furniture, a door or a window, never a person; "relation" = at, in, on, under, behind, beside or through. The thing is not named but clear ("under the covers" = in the bed, lies)? Add "inferred":true. "action" (optional) only when one of these fits exactly: ${MOVEMENTS.map((m) => m.id).join(', ')}. Never guess: leave "staging" out when the line does not say.
- A name that is only SAID in dialogue or narration ("This is KLOTHO") is not a character: characters are the people who speak (a cue) or who are in the action.
- Every word of every action and dialogue line must end up in a technical line OR in an entity description. Nothing dropped.

ENTITIES: every character, location (one per place; from the scene headings, without INT./EXT. and the time of day) and important prop, each ONCE. "description" fields (all optional) hold the writer's description words copied exactly: "looks", "wardrobe", "innerLife", "age", "other". Never invent a description; leave a field out when the script says nothing.

Answer with STRICT JSON only, no prose, no code fence:
{"entities":[{"kind":"character|location|prop","name":"...","description":{"looks":"...","wardrobe":"...","innerLife":"...","age":"...","other":"..."}}],
 "scenes":[{"sceneHeadingLineId":"L2","lines":[{"kind":"action|dialogue|divider","text":"...","speaker":"...","sourceLineIds":["L3"],"presence":{"NAME":"present"},"staging":[{"who":"NAME","does":"lies","place":{"noun":"bed","relation":"in","inferred":true},"quote":"under the covers"}]}]}]}
A divider before the first scene heading goes in the first scene's lines.

WORKED EXAMPLE 1 (an intro is a description, not a line; a person only in a photo is "photo"):
L1 [scene-heading] INT. KITCHEN - NIGHT
L2 [action] ROSA. 50s. Silver bun. Apron over a ball gown. She stares at a photo of her son PAUL, 20s, in uniform. She puts it away.
Answer lines: {"kind":"action","text":"She stares at a photo of her son PAUL, 20s, in uniform.","sourceLineIds":["L2"],"presence":{"ROSA":"present","PAUL":"photo"}}, {"kind":"action","text":"She puts it away.","sourceLineIds":["L2"],"presence":{"ROSA":"present","PAUL":"photo"}}
Entities: {"kind":"character","name":"ROSA","description":{"age":"50s","looks":"Silver bun.","wardrobe":"Apron over a ball gown."}}, {"kind":"character","name":"PAUL","description":{"age":"20s"}}

WORKED EXAMPLE 2 (an action inside dialogue gets its own line; a voice-over is "voice"):
L5 [character] TOM
L6 [dialogue] I came as fast as I could (Noticing the glass) What happened?
L7 [character] ROSA (V.O.)
L8 [dialogue] Nothing.
Answer lines: {"kind":"dialogue","text":"I came as fast as I could","speaker":"TOM","sourceLineIds":["L6"],"presence":{"TOM":"present","ROSA":"present"}}, {"kind":"action","text":"(Noticing the glass)","sourceLineIds":["L6"],"presence":{"TOM":"present","ROSA":"present"}}, {"kind":"dialogue","text":"What happened?","speaker":"TOM","sourceLineIds":["L6"],"presence":{"TOM":"present","ROSA":"present"}}, {"kind":"dialogue","text":"Nothing.","speaker":"ROSA","sourceLineIds":["L8"],"presence":{"TOM":"present","ROSA":"voice"}}`;

/** "L<n>" label of the n-th line given to the model (1-based). */
const label = (i: number) => `L${i + 1}`;

/**
 * The prompt for ONE read. `lines` = the lines of this read (the whole script, or one batch of whole scenes);
 * `entities` = Story Bible names already there (so the model reuses them, never a twin). `problems` = the lock's
 * complaints about the last answer (the one retry).
 */
export function buildTechScriptRequest(
    lines: readonly ScreenplayLine[],
    entities: readonly { kind: string; name: string }[] = [],
    problems: readonly string[] = [],
    scene?: readonly Pick<ScreenplayLine, 'id' | 'type' | 'text'>[],
): { system: string; user: string } {
    const one = (l: Pick<ScreenplayLine, 'type' | 'text'>) => `[${l.type}] ${l.text.replace(/\s+/g, ' ').trim()}`;
    const at = new Map(lines.map((l, i) => [l.id, i]));
    // shot-box-tie Part 1: `scene` = the whole scene; only `lines` are numbered (the changed ones), the rest is context
    const numbered = scene?.length
        ? `${scene.filter((l) => l.text.trim()).map((l) => (at.has(l.id) ? `${label(at.get(l.id)!)} ${one(l)}` : `-- ${one(l)}`)).join('\n')}\n\nONLY THE NUMBERED LINES ARE NEW OR CHANGED. The lines marked "--" were read before: they are context only - never return a technical line, an entity or a description for them. Answer for the numbered lines only.`
        : lines.map((l, i) => `${label(i)} ${one(l)}`).join('\n');
    const known = entities.length
        ? `Story Bible entries already there (use these exact names, never a second entry for the same one):\n${entities.map((e) => `- ${e.kind}: ${e.name}`).join('\n')}\n\n`
        : '';
    const again = problems.length
        ? `\n\nYOUR LAST ANSWER BROKE THESE RULES - answer again, the WHOLE JSON, fixing every one:\n${problems.map((p) => `- ${p}`).join('\n')}`
        : '';
    return { system: TECH_SCRIPT_SYSTEM, user: `${known}SCREENPLAY:\n${numbered}${again}` };
}

/* ─── The answer: parse + labels → real line ids ─── */

/** Take the model's parsed JSON into a TechAnswer (throws in plain words on the wrong shape). */
export function readTechAnswer(raw: unknown): TechAnswer {
    const o = raw as Partial<TechAnswer> | null;
    if (!o || typeof o !== 'object' || !Array.isArray(o.scenes)) throw new Error('the answer has no "scenes" list');
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    return {
        entities: (Array.isArray(o.entities) ? o.entities : []).filter((e) => e && str(e.name).trim()).map((e) => ({
            kind: e.kind === 'location' || e.kind === 'prop' ? e.kind : 'character',
            name: str(e.name).trim(),
            ...(e.description && typeof e.description === 'object' ? { description: Object.fromEntries(
                Object.entries(e.description).filter(([k, v]) => ['looks', 'wardrobe', 'innerLife', 'age', 'other'].includes(k) && str(v).trim()).map(([k, v]) => [k, str(v).trim()]),
            ) as TechDescription } : {}),
        })),
        scenes: o.scenes.map((s) => ({
            sceneHeadingLineId: str(s?.sceneHeadingLineId),
            lines: (Array.isArray(s?.lines) ? s.lines : []).map((l) => ({
                kind: l?.kind === 'dialogue' || l?.kind === 'divider' ? l.kind : 'action',
                text: str(l?.text).trim(),
                ...(str(l?.speaker).trim() ? { speaker: str(l?.speaker).trim() } : {}),
                sourceLineIds: Array.isArray(l?.sourceLineIds) ? l.sourceLineIds.map(String) : [],
                presence: l?.presence && typeof l.presence === 'object' ? l.presence as Record<string, TechPresence> : {},
                ...(l?.staging ? { staging: (Array.isArray(l.staging) ? l.staging : [l.staging]).map(readStaging) } : {}),
            })),
        })),
    };
}

/** The model's L-labels → the real screenplay line ids of `lines` (an unknown label stays as it is: the lock names it). */
export function toLineIds(a: TechAnswer, lines: readonly ScreenplayLine[]): TechAnswer {
    const id = (lab: string) => {
        const m = /^L(\d+)$/i.exec(lab.trim());
        const l = m ? lines[Number(m[1]) - 1] : undefined;
        return l ? l.id : lab;
    };
    return { ...a, scenes: a.scenes.map((s) => ({ sceneHeadingLineId: id(s.sceneHeadingLineId), lines: s.lines.map((l) => ({ ...l, sourceLineIds: l.sourceLineIds.map(id) })) })) };
}

/* ─── THE LOCK ─── */

const sentencesOf = (s: string) => s.split(/(?<=[.!?…])\s+/).map((x) => x.trim()).filter(Boolean);
const descValues = (e: TechEntity) => Object.values(e.description ?? {}).filter((v): v is string => !!v && !!v.trim());
const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n)}…` : s);
const bare = (s: string) => s.replace(/[.,;:!?]+$/, '');

/** Where a technical line's folded words sit inside the joined folded text of its sources (-1 = not the writer's). */
function findIn(tl: TechAnswerLine, folded: ReadonlyMap<string, string>): { hit: number; at: Array<{ id: string; start: number }>; want: string } {
    const want = fold(tl.text);
    let joined = '';
    const at: Array<{ id: string; start: number }> = [];
    for (const id of tl.sourceLineIds) { if (joined) joined += ' '; at.push({ id, start: joined.length }); joined += folded.get(id) ?? ''; }
    return { hit: want ? joined.indexOf(want) : -1, at, want };
}

/** A line made ONLY of description words (every sentence of it sits inside some entity's description). */
function onlyDescription(text: string, entities: readonly TechEntity[]): boolean {
    const descs = entities.flatMap(descValues).map(fold);
    const parts = sentencesOf(text).map((x) => bare(fold(x))).filter(Boolean);
    return parts.length > 0 && parts.every((p) => descs.some((d) => d.includes(p)));
}

/**
 * Per action / dialogue screenplay line: which characters of its folded text are covered (by a technical line whose
 * words are found, or an entity description). Lines with unreal ids / words not found cover nothing.
 */
function coverage(answer: TechAnswer, lines: readonly ScreenplayLine[]) {
    const folded = new Map(lines.map((l) => [l.id, fold(l.text)]));
    const covered = new Map<string, boolean[]>(lines.filter(mustCover).map((l) => [l.id, new Array(folded.get(l.id)!.length).fill(false)]));
    const mark = (id: string, from: number, to: number) => { const c = covered.get(id); if (c) for (let i = Math.max(0, from); i < Math.min(c.length, to); i++) c[i] = true; };
    for (const tl of answer.scenes.flatMap((s) => s.lines)) {
        if (tl.kind === 'divider' || !tl.sourceLineIds.length || !tl.sourceLineIds.every((id) => folded.has(id))) continue;
        const { hit, at, want } = findIn(tl, folded);
        if (hit >= 0) for (const a of at) mark(a.id, hit - a.start, hit - a.start + want.length);
    }
    for (const piece of answer.entities.flatMap((e) => descValues(e).flatMap((v) => [v, ...sentencesOf(v)])).map(fold).filter(Boolean)) {
        const p = bare(piece);
        if (!p) continue;
        for (const [id] of covered) {
            const t = folded.get(id)!;
            for (let i = t.indexOf(p); i >= 0; i = t.indexOf(p, i + 1)) mark(id, i, i + p.length);
        }
    }
    const names = answer.entities.map((e) => fold(e.name)).filter(Boolean).sort((a, b) => b.length - a.length);
    /** What is left of folded text `t` in [from,to) once covered parts and entity names are out ('' = nothing dropped). */
    const restOf = (id: string, from = 0, to = Infinity) => {
        const c = covered.get(id)!;
        let rest = folded.get(id)!.split('').map((ch, i) => (c[i] || i < from || i >= to ? ' ' : ch)).join('');
        for (const nm of names) rest = rest.split(nm).join(' ');
        return rest.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    };
    return { folded, covered, restOf };
}

/**
 * THE LOCK on the AI's answer (pure, loud). `answer` must already carry real line ids (`toLineIds`).
 * - every technical line's words are the writer's: its folded text sits inside the joined text of its source lines;
 * - every action / dialogue screenplay line is covered: each word is in a technical line or an entry's description
 *   (a person's / place's name alone may stay over); nothing silently dropped;
 * - no technical line is ONLY a description (owner 2026-11-16: an action sentence that names a person with an inline
 *   age — "her handsome husband JOSH, 40s, …" — is an action, fine);
 * - source ids are real lines; a divider only on a divider line ("EPISODE n:"), an action/dialogue never on one;
 * - staging (where / how a person is): its quote sits in the line, its person is present, its words are from the lists;
 * - dialogue has a speaker; presence states are the five allowed words.
 * Problems are plain sentences (they go back to the model on the retry, and to the director on a failure).
 */
export function checkTechScript(answer: TechAnswer, lines: readonly ScreenplayLine[]): TechCheck {
    const problems: string[] = [];
    const byId = new Map(lines.map((l) => [l.id, l]));
    const labelOf = new Map(lines.map((l, i) => [l.id, label(i)]));
    const lab = (id: string) => labelOf.get(id) ?? id;
    const { folded, covered, restOf } = coverage(answer, lines);

    const people = answer.entities.filter((e) => e.kind === 'character').map((e) => e.name);
    let n = 0;
    for (const scene of answer.scenes) {
        if (scene.sceneHeadingLineId && byId.get(scene.sceneHeadingLineId)?.type !== 'scene-heading') {
            problems.push(`sceneHeadingLineId "${lab(scene.sceneHeadingLineId)}" is not a scene heading line`);
        }
        for (const tl of scene.lines) {
            n++;
            const name = `technical line ${n} ("${short(tl.text)}")`;
            if (!tl.text.trim()) { problems.push(`${name} has no words`); continue; }
            if (!tl.sourceLineIds.length) { problems.push(`${name} names no source line`); continue; }
            const bad = tl.sourceLineIds.filter((id) => !byId.has(id));
            if (bad.length) { problems.push(`${name} names source line ${bad.map(lab).join(', ')}, which is not in the screenplay`); continue; }
            const srcs = tl.sourceLineIds.map((id) => byId.get(id)!);
            if (tl.kind === 'divider') {
                if (!srcs.every(isDividerLine)) problems.push(`${name} is a divider but its line is not an "EPISODE n:" / "ACT n" title or an "ON SCREEN:" title`);
                continue;
            }
            if (srcs.some((l) => l.type === 'scene-heading' || isDividerLine(l))) problems.push(`${name} is made from a scene heading, an episode title or an on-screen title - those are never action or dialogue`);
            if (isPageMark(tl.text)) problems.push(`${name} is only a page number - a page mark is never a line`);
            if (tl.kind === 'dialogue' && !tl.speaker?.trim()) problems.push(`${name} is dialogue but has no speaker`);
            for (const [who, st] of Object.entries(tl.presence ?? {})) {
                if (!PRESENCE.includes(st)) problems.push(`${name}: "${who}" is "${st}" - use present, mentioned, memory, photo or voice`);
            }
            for (const s of tl.staging ?? []) {
                const why = stagingProblem(s, tl, people);
                if (why) problems.push(`${name}: the staging of ${s.who || 'someone'} - ${why}`);
            }
            if (findIn(tl, folded).hit < 0) { problems.push(`${name} is not the writer's exact words in ${tl.sourceLineIds.map(lab).join(', ')} - copy the words, never rephrase`); continue; }
            if (onlyDescription(tl.text, answer.entities)) problems.push(`${name} is only a description - a description goes on the entity, never as a line`);
        }
    }
    for (const [id] of covered) {
        const rest = restOf(id);
        if (rest) problems.push(`screenplay line ${lab(id)} ("${short(byId.get(id)!.text)}") has words in no technical line and no description: "${short(rest)}" - nothing may be dropped`);
    }
    if (n === 0) problems.push('the answer has no technical lines');
    return { ok: problems.length === 0, problems };
}

/* ─── THE REPAIR (Step 2b, owner 2026-11-16): fix what is safe, deterministically, in the writer's words only ─── */

/** Lower-case word tokens (punctuation, quotes, spacing ignored). */
export const tokens = (s: string) => fold(s).replace(/[^\p{L}\p{N}']+/gu, ' ').replace(/'/g, '').split(' ').filter(Boolean);
/** Shared words / the longer one's word count (multiset). */
export function overlap(a: string[], b: string[]): number {
    const bag = new Map<string, number>();
    for (const t of b) bag.set(t, (bag.get(t) ?? 0) + 1);
    let n = 0;
    for (const t of a) { const k = bag.get(t) ?? 0; if (k) { n++; bag.set(t, k - 1); } }
    return n / Math.max(a.length, b.length, 1);
}

/** The writer's whole pieces of a line: sentences; in dialogue a "(…)" action is its own piece (owner: actions
 *  inside dialogue = their own line). `action` = the piece is a bracketed action inside dialogue. */
function writerPieces(l: ScreenplayLine): Array<{ text: string; action: boolean }> {
    const segs = l.type === 'dialogue' ? l.text.split(/(\([^()]*\))/) : [l.text];
    return segs.flatMap<{ text: string; action: boolean }>((seg) => (/^\(.*\)$/.test(seg.trim()) ? [{ text: seg.trim(), action: true }] : sentencesOf(seg).map((text) => ({ text, action: false }))));
}

/** Past this share of lines dropped + put back, the answer is not "mostly right" — no repair (the retry / a loud stop). */
const MAX_REWRITE_SHARE = 0.3;

/**
 * Fix what is SAFE in the model's answer, in the writer's words only, before the lock (`checkTechScript`) runs.
 * PURE. `answer` has real line ids. Never invents a word: every text it writes is a slice of a screenplay line.
 * 1. a line whose words are not found but whose sources are real: the PDF-wrap case (found across its sources + the
 *    next / previous screenplay line) widens its sourceLineIds; else ONE whole sentence of its sources that matches
 *    (same words, or ≥ 90% of them) replaces its text; else the line is dropped (its words count as dropped → 3).
 * 2. a line that is ONLY description words is removed (its words stay covered by the description).
 * 3. dropped words: each uncovered writer's sentence comes back as its own line (action / dialogue with the cue's
 *    speaker; "(…)" inside dialogue = action) right after the line covering the words before it (else at the start of
 *    its scene), presence copied from the neighbour line + the scene's state for a person it names.
 * 4. sceneHeadingLineId that is no heading → the heading that precedes the scene's first source line.
 * Too much rewritten (> 30% of lines) = no repair at all: the answer comes back untouched for the lock to refuse.
 */
export function repairTechScript(input: TechAnswer, lines: readonly ScreenplayLine[]): { answer: TechAnswer; repairs: string[] } {
    const answer: TechAnswer = { entities: input.entities, scenes: input.scenes.map((s) => ({ ...s, lines: s.lines.map((l) => ({ ...l, sourceLineIds: [...l.sourceLineIds], presence: { ...l.presence } })) })) };
    const repairs: string[] = [];
    const idx = new Map(lines.map((l, i) => [l.id, i]));
    const lab = (id: string) => (idx.has(id) ? label(idx.get(id)!) : id);
    const folded = new Map(lines.map((l) => [l.id, fold(l.text)]));
    const total = answer.scenes.reduce((n, s) => n + s.lines.length, 0);
    let rewritten = 0;

    // 4. scene headings
    for (const s of answer.scenes) {
        if (lines[idx.get(s.sceneHeadingLineId) ?? -1]?.type === 'scene-heading') continue;
        const first = Math.min(...s.lines.flatMap((l) => (l.kind === 'divider' ? [] : l.sourceLineIds.map((id) => idx.get(id) ?? Infinity))));
        if (!Number.isFinite(first)) continue;
        let h = first;
        while (h >= 0 && lines[h].type !== 'scene-heading') h--;
        if (h < 0) continue;
        repairs.push(`scene heading ${lab(s.sceneHeadingLineId) || '(none)'} → ${label(h)} ("${short(lines[h].text, 40)}")`);
        s.sceneHeadingLineId = lines[h].id;
    }

    // 1 + 2. lines
    for (const s of answer.scenes) {
        s.lines = s.lines.filter((tl) => {
            if (tl.kind === 'divider' || !tl.text.trim() || !tl.sourceLineIds.length || !tl.sourceLineIds.every((id) => idx.has(id))) return true;
            if (findIn(tl, folded).hit < 0) {
                const ix = tl.sourceLineIds.map((id) => idx.get(id)!);
                const wider = [lines[Math.max(...ix) + 1], lines[Math.min(...ix) - 1]].filter((l) => l && mustCover(l));
                const widened = wider.map((l) => ({ ...tl, sourceLineIds: [...tl.sourceLineIds, l.id].sort((a, b) => idx.get(a)! - idx.get(b)!) })).find((t) => findIn(t, folded).hit >= 0);
                if (widened) {
                    repairs.push(`"${short(tl.text, 40)}" runs across a line wrap: sources ${tl.sourceLineIds.map(lab).join(', ')} → ${widened.sourceLineIds.map(lab).join(', ')}`);
                    tl.sourceLineIds = widened.sourceLineIds;
                } else {
                    const mine = tokens(tl.text);
                    const best = tl.sourceLineIds.flatMap((id) => writerPieces(lines[idx.get(id)!]).map((p) => p.text))
                        .map((text) => ({ text, score: overlap(mine, tokens(text)) })).sort((a, b) => b.score - a.score)[0];
                    if (best && best.score >= 0.9) {
                        repairs.push(`"${short(tl.text, 40)}" → the writer's exact words "${short(best.text, 40)}"`);
                        tl.text = best.text;
                    } else {
                        repairs.push(`"${short(tl.text, 40)}" dropped: not the writer's words in ${tl.sourceLineIds.map(lab).join(', ')}`);
                        rewritten++;
                        return false;
                    }
                }
            }
            if (onlyDescription(tl.text, answer.entities)) {
                repairs.push(`"${short(tl.text, 40)}" removed: it is only a description (kept on the Story Bible card)`);
                return false;
            }
            return true;
        });
    }

    // 3. dropped words come back as the writer's whole sentences
    const { restOf } = coverage(answer, lines);
    const orderOf = (tl: TechAnswerLine) => {
        const first = Math.min(...tl.sourceLineIds.map((id) => idx.get(id) ?? Infinity));
        const f = findIn(tl, folded);
        const id = lines[first]?.id;
        const at = f.hit >= 0 && id ? f.hit - (f.at.find((a) => a.id === id)?.start ?? 0) : 0;
        return first * 1e6 + Math.max(0, at);
    };
    const order = new Map<TechAnswerLine, number>(answer.scenes.flatMap((s) => s.lines.map((tl) => [tl, orderOf(tl)] as [TechAnswerLine, number])));
    const people = answer.entities.filter((e) => e.kind === 'character');
    for (const [i, l] of lines.entries()) {
        if (!mustCover(l) || !restOf(l.id)) continue;
        const t = folded.get(l.id)!;
        let cursor = 0;
        for (const piece of writerPieces(l)) {
            const fp = fold(piece.text);
            const from = t.indexOf(fp, cursor);
            if (from < 0) continue;
            cursor = from + fp.length;
            if (!restOf(l.id, from, cursor)) continue;
            const key = i * 1e6 + from;
            // the line covering the words before it
            let after: { scene: TechAnswerScene; at: number } | null = null;
            let bestKey = -1;
            for (const s of answer.scenes) s.lines.forEach((tl, k) => { const o = order.get(tl) ?? -1; if (o < key && o > bestKey) { bestKey = o; after = { scene: s, at: k + 1 }; } });
            if (!after) {
                let h = i;
                while (h >= 0 && lines[h].type !== 'scene-heading') h--;
                const scene = answer.scenes.find((s) => s.sceneHeadingLineId === lines[h]?.id) ?? answer.scenes[0];
                if (!scene) continue;
                after = { scene, at: 0 };
            }
            const { scene, at } = after as { scene: TechAnswerScene; at: number };
            const neighbour = scene.lines[at - 1] ?? scene.lines[at];
            const presence: Record<string, TechPresence> = { ...(neighbour?.presence ?? {}) };
            for (const p of people) {
                const nm = fold(p.name);
                if (Object.keys(presence).some((k) => fold(k) === nm) || !new RegExp(`(^|[^\\p{L}])${nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(fp)) continue;
                const near = [...scene.lines.slice(0, at).reverse(), ...scene.lines.slice(at)].find((x) => Object.keys(x.presence ?? {}).some((k) => fold(k) === nm));
                const st = near && Object.entries(near.presence!).find(([k]) => fold(k) === nm)?.[1];
                if (st) presence[p.name] = st;
            }
            let speaker: string | undefined;
            if (l.type === 'dialogue' && !piece.action) {
                let c = i;
                while (c >= 0 && lines[c].type !== 'character') c--;
                speaker = c >= 0 ? lines[c].text.replace(/\s*\([^)]*\)\s*/g, ' ').trim() : undefined;
            }
            const line: TechAnswerLine = { kind: speaker ? 'dialogue' : 'action', text: piece.text, ...(speaker ? { speaker } : {}), sourceLineIds: [l.id], presence };
            scene.lines.splice(at, 0, line);
            order.set(line, key);
            rewritten++;
            repairs.push(`put back the writer's words from ${label(i)}: "${short(piece.text, 50)}"`);
        }
    }

    if (rewritten > Math.max(3, total * MAX_REWRITE_SHARE)) {
        const kept = settleTechAnswer(input, lines);
        return { answer: kept.answer, repairs: [`not repaired: ${rewritten} of ${total} lines would be rewritten - the answer does not match this script`, ...kept.repairs] };
    }
    const settled = settleTechAnswer(answer, lines);
    return { answer: settled.answer, repairs: [...repairs, ...settled.repairs] };
}

/**
 * KLOTHO-B (owner 2026-11-17): what holds WHATEVER the model returns — run last by `repairTechScript`. PURE, idempotent.
 * 1. a line whose words are only a page mark ("2.2.") goes: never a line, never a shot, never read aloud;
 * 2. a line made from an on-screen title ("ON SCREEN: …", a 'transition' title line) is a divider — no speaker, nobody
 *    on it (Film Rule −1: a title is never a shot); a title the answer left out comes back in place as its own divider;
 * 3. presence per line: 'voice' only on the lines that person SPEAKS (a narrator is absent from the action between);
 * 4. a name said ONLY in an on-screen title or in narration (a voice-over's words: "This is KLOTHO") is not a person
 *    unless it is a speaker (a cue), named in an action line, or described — it leaves the entities and every line's
 *    presence (no card). A name only mentioned in normal dialogue keeps its card (Step 3b);
 * 5. staging that fails its check (shot plan Step 5) is dropped and named — the line stays.
 */
export function settleTechAnswer(input: TechAnswer, lines: readonly ScreenplayLine[]): { answer: TechAnswer; repairs: string[] } {
    const repairs: string[] = [];
    const byId = new Map(lines.map((l) => [l.id, l]));
    const idx = new Map(lines.map((l, i) => [l.id, i]));
    const key = (n: string) => entityNameKey('character', n);
    const fromTitle = (tl: TechAnswerLine) => tl.sourceLineIds.some((id) => { const l = byId.get(id); return !!l && isDividerLine(l); });
    // 4. the real people
    const speakers = new Set([
        ...lines.filter((l) => l.type === 'character').map((l) => key(l.text)),
        ...input.scenes.flatMap((s) => s.lines).filter((tl) => tl.kind === 'dialogue' && tl.speaker && !fromTitle(tl)).map((tl) => key(tl.speaker!)),
    ]);
    const described = new Set(input.entities.filter((e) => e.kind === 'character' && descValues(e).length).map((e) => key(e.name)));
    const action = lines.filter((l) => l.type === 'action' && !isPageMark(l.text)).map((l) => fold(l.text)).join('\n');
    const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const inAction = (n: string) => { const f = fold(n.replace(/\([^)]*\)/g, ' ')); return !!f && new RegExp(`(^|[^\\p{L}])${esc(f)}($|[^\\p{L}])`, 'u').test(action); };
    // …and where a non-person name sits: an on-screen title, or a narrator's words (a line its speaker only voices).
    // ponytail: a name only MENTIONED in normal dialogue keeps its card (Step 3b lock, "mentioned" BILL) — only titles
    // and narration are words-not-people here.
    const notPeopleWords = [
        ...lines.filter(isTitleLine).map((l) => l.text),
        ...input.scenes.flatMap((sc) => sc.lines).filter((tl) => tl.kind === 'dialogue' && tl.speaker && Object.entries(tl.presence ?? {}).some(([w, st]) => st === 'voice' && key(w) === key(tl.speaker!))).map((tl) => tl.text),
    ].map(fold).join('\n');
    const said = (n: string) => { const f = fold(n.replace(/\([^)]*\)/g, ' ')); return !!f && new RegExp(`(^|[^\\p{L}])${esc(f)}($|[^\\p{L}])`, 'u').test(notPeopleWords); };
    const realMemo = new Map<string, boolean>();
    const real = (n: string) => { const k = key(n); if (!realMemo.has(k)) realMemo.set(k, !k || speakers.has(k) || described.has(k) || inAction(n) || !said(n)); return realMemo.get(k)!; };

    const entities = input.entities.filter((e) => {
        if (e.kind !== 'character' || real(e.name)) return true;
        repairs.push(`"${e.name}" is not a character: only named in narration, dialogue or an on-screen title (no card)`);
        return false;
    });
    let marks = 0;
    let titles = 0;
    const voiceOff = new Map<string, number>();
    const scenes = input.scenes.map((sc) => ({
        ...sc,
        lines: sc.lines.flatMap<TechAnswerLine>((tl0) => {
            if (isPageMark(tl0.text)) { marks++; return []; }
            if (tl0.kind === 'divider' || fromTitle(tl0)) {
                if (tl0.kind !== 'divider' || tl0.speaker) titles++;
                return [{ kind: 'divider', text: tl0.text, sourceLineIds: [...tl0.sourceLineIds], presence: {} }];
            }
            const tl: TechAnswerLine = { ...tl0, sourceLineIds: [...tl0.sourceLineIds], presence: {} };
            for (const [who, st] of Object.entries(tl0.presence ?? {})) {
                if (!real(who)) continue;
                if (st === 'voice' && !(tl.kind === 'dialogue' && tl.speaker && key(tl.speaker) === key(who))) { voiceOff.set(who, (voiceOff.get(who) ?? 0) + 1); continue; }
                tl.presence![who] = st;
            }
            const people = entities.filter((e) => e.kind === 'character').map((e) => e.name);
            const good = (tl0.staging ?? []).filter((s) => {
                const why = stagingProblem(s, tl, people);
                if (why) repairs.push(`staging of ${s.who || 'someone'} on "${short(tl.text, 40)}" left out: ${why}`);
                return !why;
            });
            return [withStaging(tl, good.length ? { staging: good } : {})];
        }),
    }));
    // 2b. a title the answer left out comes back as its own divider, after the line before it in its scene
    const has = new Set(scenes.flatMap((sc) => sc.lines.flatMap((tl) => tl.sourceLineIds)));
    const firstOf = (tl: TechAnswerLine) => Math.min(...tl.sourceLineIds.map((id) => idx.get(id) ?? Infinity));
    for (const [i, l] of lines.entries()) {
        if (!isTitleLine(l) || has.has(l.id)) continue;
        let h = i;
        while (h >= 0 && lines[h].type !== 'scene-heading') h--;
        const sc = scenes.find((x) => h >= 0 && x.sceneHeadingLineId === lines[h].id) ?? scenes.filter((x) => x.lines.some((tl) => firstOf(tl) < i)).pop() ?? scenes[0];
        if (!sc) continue;
        let at = 0;
        sc.lines.forEach((tl, k) => { if (firstOf(tl) < i) at = k + 1; });
        sc.lines.splice(at, 0, { kind: 'divider', text: l.text.trim(), sourceLineIds: [l.id], presence: {} });
        repairs.push(`put back the on-screen title "${short(l.text.trim(), 40)}" (a title line, never a shot)`);
    }
    // 2c. AD-FIX F4 (KR-17): an old import's paired title ("ON SCREEN: and VOICE OVER.") shows the voice's next words —
    // the divider takes them as its on-screen words; the voice line stays. Nothing dropped.
    for (const sc of scenes) sc.lines.forEach((tl, k) => {
        const src = tl.kind === 'divider' && tl.sourceLineIds.length === 1 ? byId.get(tl.sourceLineIds[0]) : undefined;
        const cue = src && isTitleLine(src) ? TITLE_CUE_RE.exec(src.text) : null;
        if (!cue || !PAIRED_VOICE_RE.test(cue[2])) return;
        const words: string[] = [];
        const voice = sc.lines[k + 1]?.speaker;
        for (const next of sc.lines.slice(k + 1)) { if (next.kind !== 'dialogue' || next.speaker !== voice) break; words.push(next.text.trim()); }
        const text = words.length ? `${cue[1]}: ${words.join(' ')}` : tl.text;
        if (text !== tl.text) { tl.text = text; repairs.push(`the on-screen title paired with a voice shows its words: "${short(text, 40)}"`); }
    });
    if (marks) repairs.push(`left out ${marks} page number line${marks === 1 ? '' : 's'} (a page mark is never a line)`);
    if (titles) repairs.push(`${titles} on-screen title line${titles === 1 ? '' : 's'} made a title (no speaker, never read, never a shot)`);
    for (const [who, n] of voiceOff) repairs.push(`"${who}" is a voice only on the lines they speak: taken off ${n} other line${n === 1 ? '' : 's'}`);
    return { answer: { entities, scenes }, repairs };
}

/* ─── Long scripts: whole scenes per batch ─── */

/**
 * The read's batches: the whole script as ONE batch when it is short (≤ LONG_SCRIPT_CHARS of text), else batches of
 * WHOLE scenes, each up to that size (a single longer scene is its own batch). Lines before the first heading
 * (an "EPISODE 1:" title) ride with the first scene.
 */
export function scriptBatches(lines: readonly ScreenplayLine[], limit = LONG_SCRIPT_CHARS): ScreenplayLine[][] {
    const size = (ls: readonly ScreenplayLine[]) => ls.reduce((n, l) => n + l.text.length + 1, 0);
    if (size(lines) <= limit) return [lines.slice()];
    const scenes: ScreenplayLine[][] = [];
    for (const l of lines) {
        if (l.type === 'scene-heading' && scenes.length && scenes[scenes.length - 1].some((x) => x.type === 'scene-heading')) scenes.push([]);
        if (!scenes.length) scenes.push([]);
        scenes[scenes.length - 1].push(l);
    }
    const out: ScreenplayLine[][] = [];
    for (const sc of scenes) {
        const last = out[out.length - 1];
        if (last && size(last) + size(sc) <= limit) last.push(...sc);
        else out.push([...sc]);
    }
    return out;
}

/** Answers of several batches → one (entities joined by the ONE NAME RULE, descriptions: first one wins per field). */
export function mergeAnswers(parts: readonly TechAnswer[]): TechAnswer {
    const entities: TechEntity[] = [];
    for (const e of parts.flatMap((p) => p.entities)) {
        const twin = entities.find((x) => x.kind === e.kind && entityNameKey(x.kind === 'prop' ? 'object' : x.kind, x.name) === entityNameKey(e.kind === 'prop' ? 'object' : e.kind, e.name));
        if (!twin) { entities.push({ ...e, description: { ...e.description } }); continue; }
        for (const [k, v] of Object.entries(e.description ?? {}) as Array<[keyof TechDescription, string]>) {
            twin.description = twin.description ?? {};
            if (v && !twin.description[k]) twin.description[k] = v;
        }
    }
    return { entities, scenes: parts.flatMap((p) => p.scenes) };
}
