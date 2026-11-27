/* ═══════════════════════════════════════════════════════════════
   LINE READS — S24 (owner 2026-11-16): a character is a FACE AND A VOICE. PURE rules (no store, no network):
     · the voice lives on the Story Bible character card (`BibleEntity.voice.id`, a house voice — lib/house-voices)
     · a line read = a take on ONE dialogue tech line, in its speaker's card voice (`Project.lineReads`, by tech-line id)
     · the SELECTED read per line = `Project.lineReadPick[techLineId]`; the first read of a line is selected (nothing to
       replace), every later read is a new take that never replaces the pick (operations.md 2026-11-15 SELECTED rule)
     · only the writer's words are spoken: every bracketed part "(…)" is cut (an action inside the dialogue, a tone note —
       fal's eleven-v3 schema has no style input, so a tone note is never sent)
     · the line's words changed after a read → the read is STALE ("the line changed since this read"), kept, never deleted
   The actions (paid calls, saving) are lib/line-reads-run.ts. Identity by id.
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity, LineRead, Project, Scene, TechLine } from '@/lib/schema';
import { techNumbers } from '@/lib/technical-script/tech-lines';
import { entityNameKey, foldNameChars } from '@/lib/entity-name-key';

export type LineReadProject = Pick<Project, 'scenes' | 'bibleEntities'> & Partial<Pick<Project, 'lineReads' | 'lineReadPick'>>;

/** The words sent to speech: the line minus every "(…)" / "[…]" part, spaces tidied. */
export function spokenWords(text: string): string {
    return text.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').replace(/\s+([,.!?…;:])/g, '$1').trim();
}

/** The card's kept voice id, or null. */
export const voiceOf = (e: Pick<BibleEntity, 'voice'> | undefined): string | null => e?.voice?.id?.trim() || null;

/** One tech line by id, with its scene. */
export function findTechLine(p: Pick<Project, 'scenes'>, techLineId: string): { scene: Scene; line: TechLine } | null {
    for (const scene of p.scenes) {
        const line = scene.techLines?.find((t) => t.id === techLineId);
        if (line) return { scene, line };
    }
    return null;
}

/** How the director knows a line — NEVER its id (live 2026-11-16: the ask card said "Read line tl-69325561d4c5"):
 *  `Amanda's line "Josh left me." (scene 1, line 9)`. `sceneNo` = its Coverage number (line-reads-run `lineWords`
 *  finds it); none → the scene heading. The line number = the one Coverage shows (techNumbers). */
export function lineName(p: Pick<Project, 'scenes' | 'bibleEntities'>, techLineId: string, sceneNo?: number | null): string {
    const at = findTechLine(p, techLineId);
    if (!at) return 'a line that is no longer in the technical script';
    const { scene, line } = at;
    const who = speakerNameOf(p, scene, line);
    return `${who ? `${who}'s line` : 'the line'} "${shortWords(line.text)}" (${sceneNo ? `scene ${sceneNo}` : `"${scene.heading}"`}, line ${techNumbers(scene.techLines ?? []).get(line.id)})`;
}

/** The speaker's name as the director knows it (the card, else the scene's tech name), or undefined. */
export function speakerNameOf(p: Pick<Project, 'bibleEntities'>, scene: Pick<Scene, 'techNames'>, line: Pick<TechLine, 'speaker'>): string | undefined {
    return line.speaker ? p.bibleEntities.find((e) => e.id === line.speaker)?.name ?? scene.techNames?.[line.speaker] : undefined;
}
/** The spoken words, cut to ≤ 80 characters at a word. */
function shortWords(text: string): string {
    const w = spokenWords(text) || text.trim();
    return w.length > 80 ? `${w.slice(0, 77).replace(/\s+\S*$/, '')}…` : w;
}

/* ── THE LINE THE DIRECTOR NAMED (owner 2026-11-16, live QTD Test 4: asked for Teresa's "What happened? Are you okay?",
   the AD's card offered Amanda's "Josh left me." — the model passed an old line id). The words / speaker the director
   said are checked against the line before anything is asked or paid. ── */
export type LineAsked = { words?: string; speaker?: string };
/** Lower case; quotes, apostrophes, punctuation and "(…)" off; spaces tidied. */
export const foldLineWords = (s: string): string =>
    spokenWords(foldNameChars(s)).toLowerCase().replace(/'/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Same words, or a clear piece of the line (≥ 3 whole words). */
export function sameLineWords(asked: string, lineText: string): boolean {
    const a = foldLineWords(asked), l = foldLineWords(lineText);
    return !!a && !!l && (a === l || (a.split(' ').length >= 3 && ` ${l} `.includes(` ${a} `)));
}
const unquote = (s: string) => s.trim().replace(/^["“'\s]+|["”'\s]+$/g, '');
/** `Teresa's "What happened?"` — the line as the director asked for it. */
export const askedWords = (a: LineAsked) => a.speaker && a.words ? `${unquote(a.speaker)}'s "${unquote(a.words)}"` : a.words ? `"${unquote(a.words)}"` : `${unquote(a.speaker ?? '')}'s line`;
function matches(p: Pick<Project, 'bibleEntities'>, scene: Scene, line: TechLine, a: LineAsked): boolean {
    const who = speakerNameOf(p, scene, line);
    return (!a.words || sameLineWords(a.words, line.text))
        && (!a.speaker || (!!who && entityNameKey('character', who) === entityNameKey('character', a.speaker))); // ONE name rule
}
/** Why this line is NOT the one asked for (plain words), or null when it is. */
export function lineMismatch(p: Pick<Project, 'scenes' | 'bibleEntities'>, techLineId: string, a: LineAsked): string | null {
    const at = findTechLine(p, techLineId);
    if (!at) return 'That line is no longer in the technical script.';
    if (matches(p, at.scene, at.line, a)) {
        // Only CONTAINS the asked words while another line of the scene IS those words → that other line was meant.
        const exactElsewhere = !!a.words && foldLineWords(at.line.text) !== foldLineWords(a.words)
            && (at.scene.techLines ?? []).some((t) => t.id !== at.line.id && t.kind === 'dialogue' && matches(p, at.scene, t, a) && foldLineWords(t.text) === foldLineWords(a.words!));
        if (!exactElsewhere) return null;
    }
    const who = speakerNameOf(p, at.scene, at.line);
    return `That line is ${who ? `${who}'s ` : ''}"${shortWords(at.line.text)}" — you asked for ${askedWords(a)}. Which one?`;
}
/** The dialogue lines of these scenes whose words + speaker match (ids, script order). */
export function linesMatching(p: Pick<Project, 'bibleEntities'>, scenes: readonly Scene[], a: LineAsked): string[] {
    const hits = scenes.flatMap((s) => (s.techLines ?? []).filter((t) => t.kind === 'dialogue' && matches(p, s, t, a)));
    // A line whose words are EXACTLY the asked words wins over lines that only contain them (live: "For another woman."
    // is line 11 word for word, and also sits inside line 28 → line 11, not "which one?").
    const exact = a.words ? hits.filter((t) => foldLineWords(t.text) === foldLineWords(a.words!)) : [];
    return (exact.length ? exact : hits).map((t) => t.id);
}

/** KR3-5 (Klotho rerun 3): "line 24" / "24" / "#24" → 24 — the technical-script number Coverage shows (techNumbers,
 *  the Read buttons' numbering), never the screenplay's. Anything else → null. */
export function lineNumberOf(ref: unknown): number | null {
    const m = /^(?:line\s*)?#?\s*(\d+)$/i.exec(String(ref ?? '').trim());
    return m ? Number(m[1]) : null;
}
/** KR3-5: why a line named by its number can't be read — it is no dialogue line — with the dialogue lines around it
 *  (in words, never ids). Null for a dialogue line. */
export function notDialogueWords(p: Pick<Project, 'scenes' | 'bibleEntities'>, techLineId: string): string | null {
    const at = findTechLine(p, techLineId);
    if (!at || at.line.kind === 'dialogue') return null;
    const lines = at.scene.techLines ?? [], nums = techNumbers(lines), here = nums.get(at.line.id) ?? 0;
    const near = lines.filter((t) => t.kind === 'dialogue' && nums.has(t.id))
        .sort((a, b) => Math.abs(nums.get(a.id)! - here) - Math.abs(nums.get(b.id)! - here)).slice(0, 2)
        .sort((a, b) => nums.get(a.id)! - nums.get(b.id)!);
    return `Line ${here} of the technical script (the numbering Coverage shows) is ${at.line.kind === 'action' ? 'an action line' : `a ${at.line.kind} line`}: "${shortWords(at.line.text)}" — nothing is spoken there, nothing was read.` +
        (near.length ? ` The dialogue lines nearest it: ${near.map((t) => lineName(p, t.id)).join('; ')}.` : ' This scene has no dialogue lines.');
}

/** Every read of one line, oldest first. */
export const readsOfLine = (p: Partial<Pick<Project, 'lineReads'>>, techLineId: string): LineRead[] =>
    (p.lineReads ?? []).filter((r) => r.techLineId === techLineId).sort((a, b) => a.createdAt - b.createdAt);

/** The SELECTED read of one line, or undefined. */
export function selectedRead(p: Partial<Pick<Project, 'lineReads' | 'lineReadPick'>>, techLineId: string): LineRead | undefined {
    const id = p.lineReadPick?.[techLineId];
    return id ? (p.lineReads ?? []).find((r) => r.id === id) : undefined;
}

/** H3 (Klotho 2026-11-17): a take NAMED by its number — "2", "take 2", "#2" → 2; anything else (a read id) → null. */
export function takeNumber(take: string): number | null {
    const m = /^(?:take\s*)?#?\s*(\d+)$/i.exec(take.trim());
    return m ? Number(m[1]) : null;
}

/** The takes of one line in words, numbered oldest first — never an id: "take 1 (Brian, 1.2 s) ✓ selected, take 2 (Brian)". */
export function takesWords(p: Partial<Pick<Project, 'lineReads' | 'lineReadPick'>>, techLineId: string): string {
    const sel = selectedRead(p, techLineId)?.id;
    return readsOfLine(p, techLineId)
        .map((r, i) => `take ${i + 1} (${r.voiceId}${r.seconds ? `, ${r.seconds.toFixed(1)} s` : ''})${r.id === sel ? ' ✓ selected' : ''}`)
        .join(', ');
}

/** True when the line's words changed since this read (the read is kept). */
export const isStale = (read: Pick<LineRead, 'lineText'>, line: Pick<TechLine, 'text'> | undefined): boolean =>
    !!line && read.lineText !== line.text;

export const STALE_WORDS = 'the line changed since this read';

/** Why a line can't be read, in plain words (+ the card to open), or what to send. */
export type LineReadPlan =
    | { ok: true; scene: Scene; line: TechLine; speakerId: string; speakerName: string; voiceId: string; words: string }
    | { ok: false; stop: string; fixEntityId?: string };

export function lineReadPlan(p: LineReadProject, techLineId: string): LineReadPlan {
    const at = findTechLine(p, techLineId);
    if (!at) return { ok: false, stop: 'That line is no longer in the technical script.' };
    const { scene, line } = at;
    if (line.kind !== 'dialogue') return { ok: false, stop: 'Only a dialogue line can be read — this line is an action (nothing is spoken).' };
    if (!line.speaker) return { ok: false, stop: 'This dialogue line has no speaker yet — set who says it first.' };
    const card = p.bibleEntities.find((e) => e.id === line.speaker);
    const speakerName = card?.name ?? scene.techNames?.[line.speaker] ?? 'this speaker';
    if (!card) return { ok: false, stop: `${speakerName} has no Story Bible card, so there is no voice to read with.` };
    const voiceId = voiceOf(card);
    if (!voiceId) return { ok: false, stop: `Pick a voice for ${card.name}.`, fixEntityId: card.id };
    const words = spokenWords(line.text);
    if (!words) return { ok: false, stop: 'This line has only bracketed directions — there are no words to speak.' };
    return { ok: true, scene, line, speakerId: card.id, speakerName: card.name, voiceId, words };
}

/** A short sample of the character's own words for the voice preview: their first dialogue line (scene order), cut to
 *  its first sentence (≤ 160 characters). No line of theirs yet → a plain one with their name (said on the card). */
export function previewWords(p: Pick<Project, 'scenes' | 'bibleEntities'>, entityId: string): { words: string; own: boolean } {
    const scenes = [...p.scenes].sort((a, b) => a.order - b.order);
    for (const s of scenes) for (const t of s.techLines ?? []) {
        if (t.kind !== 'dialogue' || t.speaker !== entityId) continue;
        const w = spokenWords(t.text);
        if (!w) continue;
        const first = w.match(/^.*?[.!?…](?=\s|$)/)?.[0] ?? w;
        return { words: first.length > 160 ? `${first.slice(0, 157).replace(/\s+\S*$/, '')}…` : first, own: true };
    }
    const name = p.bibleEntities.find((e) => e.id === entityId)?.name ?? 'there';
    return { words: `Hello, my name is ${name}.`, own: false };
}

/** The shot package's lines: for each dialogue tech line the shot covers → its selected read, or 'missing'. */
export interface PackageLineRead {
    techLineId: string;
    speakerId?: string;
    read: { readId: string; mediaKey: string; seconds?: number; stale: boolean } | 'missing';
}
export function lineReadsOfLines(p: Partial<Pick<Project, 'lineReads' | 'lineReadPick'>>, lines: readonly Pick<TechLine, 'id' | 'kind' | 'speaker' | 'text'>[]): PackageLineRead[] {
    return lines.filter((t) => t.kind === 'dialogue').map((t) => {
        const r = selectedRead(p, t.id);
        return {
            techLineId: t.id, ...(t.speaker ? { speakerId: t.speaker } : {}),
            read: r ? { readId: r.id, mediaKey: r.mediaKey, ...(r.seconds != null ? { seconds: r.seconds } : {}), stale: isStale(r, t) } : 'missing',
        };
    });
}

/** R11 (script shelf): every line read belongs to a dialogue tech line (in its scene) said by its speaker, in that
 *  speaker's card voice. A read made BEFORE a voice change / re-read is still kept — this checks a fresh state. */
export function lineReadProblems(p: LineReadProject): string[] {
    const out: string[] = [];
    for (const r of p.lineReads ?? []) {
        const at = findTechLine(p, r.techLineId);
        if (!at || at.scene.id !== r.sceneId) { out.push(`${r.id}: its line is not in scene ${r.sceneId}`); continue; }
        if (at.line.kind !== 'dialogue') out.push(`${r.id}: its line is not dialogue`);
        if (at.line.speaker !== r.speakerId) out.push(`${r.id}: read for ${r.speakerId}, but the line's speaker is ${at.line.speaker ?? 'nobody'}`);
        const card = p.bibleEntities.find((e) => e.id === r.speakerId);
        if (voiceOf(card) !== r.voiceId) out.push(`${r.id}: voice ${r.voiceId} is not ${card?.name ?? r.speakerId}'s card voice (${voiceOf(card) ?? 'none'})`);
        if (r.words !== spokenWords(r.lineText)) out.push(`${r.id}: the words sent are not the line's spoken words`);
        if (!r.mediaKey || /^(blob|data):/.test(r.mediaKey)) out.push(`${r.id}: not a saved media key`);
    }
    return out;
}
