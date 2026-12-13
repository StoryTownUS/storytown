/* ═══════════════════════════════════════════════════════════════
   AD-FIX H2 (Klotho rerun 4, 2026-11-17) — the AD's FACTS come from the app.
   ───────────────────────────────────────────────────────────────
   Plain code, no AI call. `checkGrounded` holds a reply that says something the app does not have:
     · KR4-1 a quoted script line / "line N says …" / "line N is action" that is not the script's real line;
     · KR4-2 "Brian is not a voice" (it is), engines (registry names, legacy v3 / v4) offered as voices; a loose clip may use any voice engine's own voice;
     · KR3-1 a voice, Story Bible card, storyboard shot or engine named that the app does not have (ONE name test);
     · KR-6 a list that contradicts the last tool result's list ("Five cards need pictures: 1. Voice Over");
     · KR4-8 a count ("Four pictures are made") no tool result of this message backs.
   ad-honesty `checkReply` calls it with `NowFacts.app` (gathered by `gatherAppFacts`, ad-loop `nowFacts`);
   unknown facts never hold a reply. The send-back carries the real line / list (`fact`).
   ═══════════════════════════════════════════════════════════════ */

import { foldLineWords } from '@/lib/line-reads';
import { ELEVEN_VOICES, OPENAI_VOICES, VOICE_ACCENT, HOUSE_VOICE_CELL } from '@/lib/house-voices';
import type { ADReceipt } from './ad-honesty';
import { sentencesOf, receiptText } from './ad-honesty';
import { plainFailure } from './ad-errors';
import type { ShotFrameFact } from './ad-shot-frames';

export interface ScriptLine { scene: number; n: number; kind: string; text: string; speaker?: string }
/** What the app really has right now (read by `gatherAppFacts`). Absent = not known → never checked. */
export interface AppFacts {
    /** Every scene's technical-script lines, numbered as Coverage shows them. */
    lines?: readonly ScriptLine[];
    /** The screenplay's lines (Write tab). */
    screenplay?: readonly string[];
    voices?: readonly string[];
    /** voice-check-engines (2026-11-24): per voice engine (registry name, e.g. "GPT-4o mini TTS"), the voices a LOOSE clip
     *  on it can use (`engineVoiceLists`). A card voice is still only `voices` (the house voices). */
    engineVoices?: Readonly<Record<string, readonly string[]>>;
    /** The card voices' engine, by its registry name (HOUSE_VOICE_CELL's row). */
    cardEngine?: string;
    /** voice-fail-reply (2026-11-24): the voice engines the director's keys reach now (rankModels unlocked, plain names). */
    voiceEnginesReach?: readonly string[];
    cards?: readonly string[];
    shots?: readonly string[];
    /** Shot plan Step 8: shot name ("1A") → who its first frame holds, who is in it, its open warnings (the one reader, by name). */
    shotFrames?: Readonly<Record<string, ShotFrameFact>>;
    engines?: readonly string[];
    /** The director's latest words (may be quoted back; an engine question makes engine talk the job). */
    director?: string;
    /** The full text of this message's tool results (hidden studio notes) — quoting them is never invented. */
    tools?: string;
    /** AD-FIX K1 (KC6-3): each Story Bible card's voice as the card holds it (null = no voice yet). */
    cardVoices?: Readonly<Record<string, string | null>>;
    /** AD-FIX K1 (KC6-6): the cards that still need a picture (bibleStatus' own free list). */
    needPicture?: readonly string[];
    /** storyboard-doors-2 (G-40): the Storyboard shots with NO picture ("1C") — readStoryboard's own "picture: none" rows. */
    shotsNeedPicture?: readonly string[];
    /** AD-FIX K2 (MT-2): per board shot name ("1B" / "A"), the engine each take was MADE on (take 1 first; undefined =
     *  not recorded) — from the takes' own records, never the shot's current engine. */
    shotTakes?: Readonly<Record<string, ReadonlyArray<string | undefined>>>;
    /** AD-FIX L1 (KC7-4): the storyboard shot codes ("1C") whose Storyboard card shows a picture right now. */
    shotPictures?: readonly string[];
    /** AD-FIX M1 (KC8-3): per video engine name (the menu's) — its usual wait from ALL this user's past runs (ad-background-job
     *  `pastRunsWait`, the Usage log), how many runs the log has (every project / the open one), and whether it EVER runs
     *  on the director's GPU (a GPU row exists). */
    engineRuns?: Readonly<Record<string, { wait: string; runs: number; here: number; gpu: boolean }>>;
    /** AD-FIX M1 (KC7-2 leftover): per board shot name ("1A"), the engine the shot is SET to now (its Model menu). */
    shotEngines?: Readonly<Record<string, string>>;
    /** FIX P1 (KC11-8): per board shot name, the engines that CAN make it on the director's keys — THE list
     *  (lib/shot-video-plan `shotEngines`, the Model menu's own), by the menu's plain names. */
    shotUsable?: Readonly<Record<string, readonly string[]>>;
}
/** `fact` = what the app really has, in words the DIRECTOR may read (the give-up fallback shows it); `hint` = the AD-only
 *  instruction (which step to run, "say that") — sent back to the AD, NEVER shown to the director (FIX N1, KC9-2). */
export interface GroundCatch { sentence: string; fact: string; reason: string; hint?: string;
    /** FIX O1 (KC10-3): the free read the loop runs itself before its ONE re-ask (a tool key, never shown). */
    read?: string;
    /** FIX R1 (KC13-4): that read's args ({ forShot: '1A' } — the engine list for that shot). */
    readArgs?: Record<string, unknown>;
    /** FIX O1 (KC10-3): the question the app's fallback ends with ("Which should I make — A, B, or none?"). */
    ask?: string;
    /** voice-fail-reply: a step FAILED this message → the app's give-up is THIS short line (why + next), not `fact`. */
    giveUp?: string }

const fold = (s: string) => foldLineWords(s);
const has = (hay: string, needle: string) => !!needle && ` ${hay} `.includes(` ${needle} `);
const QUOTE = /["“]([^"“”\n]{3,}?)["”]/g;
const SCRIPT_TALK = /\b(?:line|lines|script|screenplay|dialogue|speaks?|spoken|says?|said|reads?|read)\b/i;
const OFFER = /\?\s*$|\b(?:want me|shall I|should I|would you|do you want|if you|could write|I could)\b/i;
const NEG = /\b(?:no|not|never|isn'?t|doesn'?t|don'?t|can'?t|cannot|there is no)\b|n't\b/i;
const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const numOf = (w: string) => (/^\d+$/.test(w) ? Number(w) : NUM[w.toLowerCase()]);
const sentenceWith = (reply: string, piece: string) => sentencesOf(reply).find((s) => s.includes(piece.slice(0, 14))) ?? piece;
const lineWords = (l: ScriptLine, scenes: number) =>
    `Line ${l.n}${scenes > 1 ? ` of scene ${l.scene}` : ''} really says: "${l.text}" (${l.kind === 'dialogue' ? `${l.speaker ?? 'someone'}'s dialogue` : l.kind})`;
/** "Line 23 really says: …" for the line numbers the director named (the re-ask gets the real words). */
function askedLines(app: AppFacts): string {
    const lines = app.lines ?? [];
    const scenes = new Set(lines.map((l) => l.scene)).size;
    const ns = [...new Set([...(app.director ?? '').matchAll(/\bline\s+(\d+)\b/gi)].map((m) => Number(m[1])))];
    const real = ns.flatMap((n) => lines.filter((l) => l.n === n)).map((l) => lineWords(l, scenes));
    return real.length ? ` ${real.join('; ')}.` : '';
}

/** KR4-1: script words said that are not the script's. */
function scriptCatch(reply: string, app: AppFacts): GroundCatch | undefined {
    const lines = app.lines ?? [];
    if (!lines.length && !app.screenplay?.length) return undefined;
    const scenes = new Set(lines.map((l) => l.scene)).size;
    const corpus = [...lines.map((l) => l.text), ...(app.screenplay ?? [])].map(fold).join(' | ');
    const free = fold(`${app.director ?? ''} ${app.tools ?? ''}`);
    const flat = reply.replace(/[‘’]/g, "'");
    for (const m of flat.matchAll(QUOTE)) {
        const q = fold(m[1]);
        if (q.split(' ').length < 3 || has(free, q)) continue;
        const at = m.index ?? 0;
        const before = flat.slice(Math.max(0, at - 120), at);
        const sentence = sentenceWith(flat, m[1]);
        if (OFFER.test(sentence) || !SCRIPT_TALK.test(`${before} ${m[0]}`)) continue;
        const n = [...before.matchAll(/\bline\s+(\d+)\b/gi)].at(-1)?.[1];
        const real = n ? lines.filter((l) => l.n === Number(n)) : [];
        if (real.length) {
            if (real.some((l) => has(fold(l.text), q) || has(q, fold(l.text)))) continue;
            return { sentence, fact: `${real.map((l) => lineWords(l, scenes)).join('; ')}.`, hint: 'Answer again from that.', reason: `The reply quotes line ${n} with words that are not that line.` };
        }
        if (has(corpus, q)) continue;
        return {
            sentence, reason: 'The reply quotes script words that are not in the project\'s script.',
            fact: `"${m[1]}" is not in the project's script.${askedLines(app)}`, hint: 'Script words come ONLY from readTechScript / readScene results.',
        };
    }
    // "Line 23 is action, not dialogue" — the kind of a numbered line.
    for (const m of flat.matchAll(/\bline\s+(\d+)\s+(?:is|was)\s+(?:an?\s+)?(?:(?:only|just|pure)\s+)?(action|dialogue|a divider)\b/gi)) {
        const real = lines.filter((l) => l.n === Number(m[1]));
        const kind = m[2].toLowerCase().replace(/^a /, '');
        if (!real.length || real.some((l) => l.kind === kind)) continue;
        return { sentence: sentenceWith(flat, m[0]), fact: `${real.map((l) => lineWords(l, scenes)).join('; ')}.`, hint: 'Answer again from that.', reason: `The reply says line ${m[1]} is ${kind}, but it is not.` };
    }
    return undefined;
}

/** Card names out of the sentence ("Voice Over" is a person, never the word "voice"). */
function withoutCards(s: string, cards: readonly string[]): string {
    let out = s;
    for (const c of [...cards].sort((a, b) => b.length - a.length)) if (c.trim()) out = out.replace(new RegExp(c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), 'X');
    return out;
}
/** Legacy engine words a reply may still say (v3 / v4 / the retired tts-1 id) — never written in a fact line. */
const ENGINE_AS_VOICE = /\b(?:eleven\s*labs\s+)?v[34]\b|\btts-1(?:[\s-]*hd)?\b/i;
const NOT_A_NAME = new Set(['his', 'her', 'their', 'its', 'my', 'your', 'our', 'the', 'a', 'an', 'this', 'that', 'same', 'house', 'new', 'old', 'each', 'every', 'one', 'which', 'what', 'any', 'no', 'x']);
/** "Rachel (American · calm woman), …" — `short`: "Rachel calm woman, …" (the AD's context). */
export const houseVoiceList = (voices: readonly string[] = ELEVEN_VOICES, short = false): string =>
    voices.map((v) => (!VOICE_ACCENT[v] ? v : short ? `${v} ${VOICE_ACCENT[v].split(' · ').pop()}` : `${v} (${VOICE_ACCENT[v]})`)).join(', ');

type VoiceRow = { manifestId: string; modelId?: string; name: string; jobs: ReadonlyArray<{ job: string }> };
/** "Eleven v3 voice (fal)" → "Eleven v3 voice": the plain engine name said in a fact line. */
const plainEngine = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, '');
/** voice-check-engines (2026-11-24): per text-to-speech engine in THE model list (MENU_MODELS), the voices it takes — the
 *  SAME lists + rule the shot's Voice menu picks by (components/vpb/SegmentSettings VoiceBlock: an Eleven engine →
 *  ELEVEN_VOICES, else OPENAI_VOICES; here only the OpenAI TTS door gets OPENAI_VOICES). An engine the app has no voice
 *  list for (MiniMax) maps to [] — it is still an engine name, never a voice. */
export function engineVoiceLists(models: readonly VoiceRow[]): { engineVoices: Record<string, readonly string[]>; cardEngine?: string } {
    const engineVoices: Record<string, readonly string[]> = {};
    let cardEngine: string | undefined;
    for (const m of models) {
        if (!m.jobs.some((j) => j.job === 'text-to-speech')) continue;
        const name = plainEngine(m.name);
        engineVoices[name] = /eleven/i.test(m.manifestId) ? ELEVEN_VOICES : m.manifestId === 'openai-tts' ? OPENAI_VOICES : [];
        if (`${m.manifestId}|${m.modelId}` === HOUSE_VOICE_CELL) cardEngine = name;
    }
    return { engineVoices, cardEngine };
}

const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);
/** A sentence about a Story Bible CARD's voice (pickCharacterVoice rule: only a house voice goes there). */
const CARD_VOICE = /\bcard'?s?\s+voice\b|\bvoice\b[^.!?]{0,25}\b(?:on|of|for)\s+(?:\S+'s\s+|the\s+|his\s+|her\s+|their\s+)?(?:story bible\s+)?card\b|\bpickCharacterVoice\b/i;

/** The fact line: voices per engine, names from the registry (never a retired id). */
function voiceFact(app: AppFacts, voices: readonly string[]): string {
    const ev = app.engineVoices ?? {};
    const byList = new Map<readonly string[], string[]>();
    for (const [e, list] of Object.entries(ev)) if (list.length && list !== voices) byList.set(list, [...(byList.get(list) ?? []), e]);
    const other = [...byList].map(([list, es]) => ` ${es.join(' / ')} voices (a loose clip only): ${list.map(cap).join(', ')}.`).join('');
    const engines = Object.keys(ev);
    return `Card voices${app.cardEngine ? ` (${app.cardEngine})` : ''}: ${houseVoiceList(voices)}.${other} ${engines.length ? `Engines (${engines.join(', ')})` : 'Engines'} are not voices.`;
}

/** voice-lists-to-ad (2026-11-24, live Leo run: "GPT-4o mini TTS … offers voices like Rachel, Brian" / "same house voices,
 *  different engine"): after an engine's name (up to the next engine named), a voice from ANOTHER engine's list — or
 *  "the same (house) voices" — is that engine given voices it doesn't have. A negated stretch ("doesn't have Rachel") passes. */
function wrongEngineVoice(s: string, ev: Readonly<Record<string, readonly string[]>>): string | undefined {
    const names = Object.keys(ev).filter((e) => ev[e].length).sort((a, b) => b.length - a.length);
    const hits: { e: string; at: number; end: number }[] = [];
    let masked = s;
    for (const e of names) for (const m of masked.matchAll(new RegExp(`\\b${esc(e)}\\b`, 'gi'))) {
        hits.push({ e, at: m.index!, end: m.index! + m[0].length });
        masked = masked.slice(0, m.index) + ' '.repeat(m[0].length) + masked.slice(m.index! + m[0].length);
    }
    hits.sort((a, b) => a.at - b.at);
    for (const [i, h] of hits.entries()) {
        const seg = s.slice(h.end, hits[i + 1]?.at ?? s.length);
        if (NEG.test(seg) || /\bonly\b/i.test(seg)) continue;
        const own = ev[h.e];
        if (/\bsame\s+(?:house\s+)?voices\b/i.test(seg) && own !== ELEVEN_VOICES) return `The reply gives ${h.e} the house voices, but ${h.e} has its own voices.`;
        const other = [...new Set(Object.values(ev).flat())].find((v) => !own.includes(v) && new RegExp(`\\b(?:${esc(v)}|${esc(cap(v))})\\b`).test(seg));
        if (other && /\bvoices?\b/i.test(s)) return `The reply gives ${h.e} the voice ${cap(other)}, but ${cap(other)} is not one of ${h.e}'s voices.`;
    }
    return undefined;
}

/** KR4-2 + KR3-1: voices. voice-check-engines: a voice from a voice engine's own list is real for a loose clip; a CARD
 *  voice must still be a house voice. */
function voiceCatch(reply: string, app: AppFacts, stepFailed = false): GroundCatch | undefined {
    const voices = app.voices ?? [];
    if (!voices.length) return undefined;
    const fact = voiceFact(app, voices);
    const hint = 'A card voice is set with pickCharacterVoice (any page); a loose clip in another engine\'s voice is generateVoice with that engine + voiceId.';
    const lists = Object.values(app.engineVoices ?? {});
    const allVoices = [...new Set([...voices, ...lists.flat()])];
    const isHouse = (n: string) => voices.some((v) => v.toLowerCase() === n.toLowerCase());
    const isEngineVoice = (n: string) => lists.some((l) => l.some((v) => v.toLowerCase() === n.toLowerCase()));
    const engineNames = Object.keys(app.engineVoices ?? {});
    // An engine NAME used as a voice ("in GPT-4o mini TTS voice", "voices: Eleven v3, …").
    const engineAsVoice = (s: string) => ENGINE_AS_VOICE.test(s) || engineNames.some((e) =>
        new RegExp(`\\b(?:in|use|using)\\s+(?:the\\s+)?${esc(e)}(?:'s)?\\s+voice\\b|\\bvoices?\\b[^.!?:]{0,25}(?:\\b(?:is|are|to|called|named|like)\\b|:)[^.!?]{0,60}\\b${esc(e)}\\b`, 'i').test(s));
    for (const raw of sentencesOf(reply.replace(/[‘’]/g, "'"))) {
        const s = withoutCards(raw, app.cards ?? []);
        const wrong = wrongEngineVoice(s, app.engineVoices ?? {});
        if (wrong) return { sentence: raw, fact, hint, reason: wrong };
        // voice-lists-to-ad: a real engine voice called "not a voice the app has" (never a true "not a house voice").
        for (const v of lists.flat()) {
            if (isHouse(v) || /\b(?:house|card|eleven)\b/i.test(s)) continue;
            if (new RegExp(`\\b${v}\\b[^.!?]{0,30}\\b(?:is not|isn't|is no|not)\\b[^.!?]{0,40}\\b(?:voices?|list)\\b`, 'i').test(s)) {
                const owner = Object.keys(app.engineVoices ?? {}).find((e) => app.engineVoices![e].includes(v));
                return { sentence: raw, fact, hint, reason: `The reply says ${cap(v)} is not a voice, but it is one of ${owner ?? 'an engine'}'s own voices.` };
            }
        }
        for (const v of voices) {
            const notVoice = new RegExp(`\\b${v}\\b[^.!?]{0,30}\\b(?:is not|isn't|is no|not)\\b[^.!?]{0,40}\\b(?:voices?|list)\\b`, 'i').test(s)
                || new RegExp(`\\b(?:no|not an?|doesn't have an?|does not have an?|has no|isn't an?)\\s+(?:\\w+\\s+){0,2}voices?\\s+(?:called|named)\\s+${v}\\b`, 'i').test(s);
            if (notVoice) return { sentence: raw, fact, hint, reason: `The reply says ${v} is not a voice, but it is one of the app's house voices.` };
        }
        // voice-fail-reply (live 2026-11-24, after OpenAI had no credit): "another voice engine your keys reach. Eleven v3
        // or Eleven v4 — which would you like, and which voice?" offers ENGINES as engines → true. A reply that calls them
        // engines right after a failed step (the failure note says: offer another engine), or a "voice clip", is not
        // offering an engine as a person's voice.
        if (/\bvoices?\b(?!\s+clips?\b)/i.test(s) && engineAsVoice(s) && !allVoices.some((v) => new RegExp(`\\b(?:${v}|${cap(v)})\\b`).test(s))
            && !(stepFailed && /\bengines?\b/i.test(reply))
            && !/\b(?:engine|model|v3|v4|tts)\b/i.test(app.director ?? '')) {
            return { sentence: raw, fact, hint, reason: 'The reply offers voice engines as voices; a person\'s voice is one of the house voices.' };
        }
        const cardTalk = CARD_VOICE.test(s) || (app.cards ?? []).some((c) => c.trim() && new RegExp(`\\b${esc(c)}'s\\s+(?:card\\s+)?voice\\b`, 'i').test(raw));
        for (const m of s.matchAll(/\bin (\p{Lu}\p{Ll}+)(?:'s)? voice\b|\bvoices? (?:called|named) (\p{Lu}\p{Ll}+)|\b(\p{Lu}\p{Ll}+)'s voice\b|\bvoice (?:to|is) (\p{Lu}\p{Ll}+)\b/gu)) {
            const name = m[1] ?? m[2] ?? m[3] ?? m[4];
            if (NOT_A_NAME.has(name.toLowerCase()) || isHouse(name)) continue;
            if (isEngineVoice(name) && !cardTalk) continue; // a loose clip in GPT-4o mini TTS's Coral: real
            return isEngineVoice(name)
                ? { sentence: raw, fact, hint, reason: `The reply puts "${name}" on a Story Bible card, but a card voice is one of the house voices (${name} is only for a loose clip).` }
                : { sentence: raw, fact, hint, reason: `The reply names a voice "${name}" the app does not have.` };
        }
    }
    return undefined;
}

/** ONE name test for cards / shots / engines: the name said = a real one (whole words either way). */
const known = (list: readonly string[], name: string): boolean => {
    const n = fold(name);
    return !!n && list.some((x) => { const k = fold(x); return has(k, n) || has(n, k); });
};
const CARD_STOP = /^(?:story|bible|shot|pay|ask|chat|take|character|location|prop|this|that|the|a|its|his|her|their|each|every|one|muybridge|composer|prompt|x)$/i;
/** F-8 (paid live run 2026-11-23: "the Topaz SDR to HDR Grade card is set" → "Heads-up from the app: The Story Bible
 *  cards are: …"): a CANVAS card (a tool card / shot / media card) is not a Story Bible card — never judged as one. */
/** ad-diner-slips H-1 (paid run 2026-12-02: "Shot 1A's picture is placed on its Storyboard card." after a SUCCESS was read as a Bible
 *  card named "Storyboard"): a shot's card on the Storyboard / Coverage page is one too. */
const CANVAS_CARD = /\b(?:storyboard|coverage|canvas|shot|grade|upscale|matte|merge|refine|details|decompression|tool|finishing|video|clip|image|picture|sound|audio|note|segment)\b/i;

function nameCatch(reply: string, app: AppFacts): GroundCatch | undefined {
    const flat = reply.replace(/[‘’]/g, "'");
    for (const s of sentencesOf(flat)) {
        if (NEG.test(s) || /\?\s*$/.test(s)) continue;
        if (app.cards?.length) {
            // the name starts a word: "shot 1B's card" is never a card named "B" (H-1)
            for (const m of s.matchAll(/(?<![\p{L}\p{N}])((?:\p{Lu}[\p{L}'-]*\s+){0,4}\p{Lu}[\p{L}'-]*?)(?:'s)?\s+(?:Story Bible\s+)?card\b/gu)) {
                const words = m[1].replace(/'s$/, '').split(/\s+/).filter((w) => !CARD_STOP.test(w));
                if (!words.length || known(app.cards, m[1].replace(/'s$/, ''))) continue;
                if (!/Story Bible\s+card/i.test(m[0]) && (CANVAS_CARD.test(m[1]) || (app.engines?.length && known(app.engines, words.join(' '))) || (!!app.tools && has(fold(app.tools), fold(words.join(' ')))))) continue;
                // a leading sentence word ("Then", "Now") is not part of the name: any tail that is a card is fine
                if (words.some((_, i) => known(app.cards!, words.slice(i).join(' ')))) continue;
                return { sentence: s, fact: `The Story Bible cards are: ${app.cards.join(', ')}.`, reason: `The reply names a Story Bible card "${words.join(' ')}" the app does not have.` };
            }
        }
        if (app.shots?.length) {
            for (const m of s.matchAll(/\bshots?\s+(\d+[A-Z]{1,2})\b/gi)) {
                if (app.shots.includes(m[1].toUpperCase())) continue;
                return { sentence: s, fact: `The storyboard shots are: ${app.shots.slice(0, 40).join(', ')}${app.shots.length > 40 ? ', …' : ''}.`, reason: `The reply names shot ${m[1]}, which is not on the storyboard.` };
            }
        }
        if (app.engines?.length) {
            for (const m of s.matchAll(/(\p{Lu}[\w.]*(?:\s+[\w.]+){0,3}?)\s+(?:is|are)\s+(?:the\s+)?(?:best|cheapest|fastest|top|right|only|most\s+\w+)\b[^.!?]{0,30}\bengine|\bengine (?:called|named) (\p{Lu}[\w.]*(?:\s+[\w.]+){0,3})/gu)) {
                const words = (m[1] ?? m[2]).split(/\s+/);
                if (words.some((_, i) => known(app.engines!, words.slice(i).join(' ')))) continue;
                return { sentence: s, fact: `the app has no engine called "${words.join(' ')}".`, hint: 'Engines come from listVideoEngines / lookUpPrice results only — name one the tool listed.', reason: `The reply names an engine "${words.join(' ')}" the app does not have.` };
            }
        }
    }
    return undefined;
}

/** A tool's own list: "4 of 5 cards still need a picture: A (shown), B. …" (a read's words) / a make's structured
 *  data.stillNeedPictures (ad-ask-not-retry FIX 2: the make's message no longer lists them as a to-do). */
function toolList(receipts: readonly ADReceipt[]): { tool: string; noun: string; items: string[] } | undefined {
    for (const r of [...receipts].reverse()) {
        if (!r.ok) continue;
        const m = /^(\d+) of \d+ (\w+?)s?\b[^:.]*:\s*([^.]+)\./.exec(r.message);
        if (m) {
            const items = m[3].split(/,\s*/).map((x) => x.replace(/\s*\([^)]*\)/g, '').trim()).filter(Boolean);
            if (items.length) return { tool: r.tool, noun: m[2], items };
        }
        const still = stillNeedPictures(receiptText(r));
        if (still?.length) return { tool: r.tool, noun: 'card', items: still };
    }
    return undefined;
}
/** The data.stillNeedPictures list a studio note carries in its JSON (null = none in it). */
function stillNeedPictures(note: string): string[] | null {
    const m = /"stillNeedPictures":(\[[^\]]*\])/.exec(note);
    if (!m) return null;
    try { return (JSON.parse(m[1]) as unknown[]).map(String); } catch { return null; }
}

/** KR-6: a list / count in the reply that the last tool list contradicts. */
function listCatch(reply: string, receipts: readonly ADReceipt[]): GroundCatch | undefined {
    const list = toolList(receipts);
    if (!list) return undefined;
    const fact = `this message's read says ${list.items.length} ${list.noun}${list.items.length === 1 ? '' : 's'}: ${list.items.join(', ')}.`;
    const hint = `(${list.tool}) Say exactly that list.`;
    const flat = reply.replace(/[‘’]/g, "'");
    if (!new RegExp(`\\b${list.noun}`, 'i').test(flat)) return undefined;
    for (const m of flat.matchAll(new RegExp(`\\b(\\d+|${Object.keys(NUM).join('|')})\\s+(?:\\w+\\s+)?${list.noun}s?\\b[^.!?\\n]*\\bneed`, 'gi'))) {
        if (numOf(m[1]) !== list.items.length) return { sentence: sentenceWith(flat, m[0]), fact, hint, reason: `The reply counts ${m[1]} ${list.noun}s, but the tool's list has ${list.items.length}.` };
    }
    const items = [...flat.matchAll(/^\s*(?:\d+[.)]|[-*•])\s+(.+)$/gm)].map((m) => m[1].replace(/\*\*/g, '').split(/\s+[—–-]\s+|:|\s\(/)[0].trim());
    if (items.length < 2) return undefined;
    const extra = items.find((i) => !known(list.items, i));
    return extra ? { sentence: extra, fact, hint, reason: `The reply's list has "${extra}", which is not in the tool's list.` } : undefined;
}

/** KR4-8: "Four pictures are made" — a count no tool result of this message backs. */
function countCatch(reply: string, receipts: readonly ADReceipt[], app: AppFacts): GroundCatch | undefined {
    const re = new RegExp(`\\b(\\d+|${Object.keys(NUM).join('|')})\\s+(?:(?:more|new|story bible|bible|storyboard|shot)\\s+)?([a-z]+?)s?\\s+(?:are|is|were|was|have been|has been)\\s+(?:now\\s+|all\\s+|already\\s+)?(?:made|done|finished|ready|saved|created|generated|rendered|picked|selected)\\b`, 'gi');
    for (const m of reply.replace(/[‘’]/g, "'").matchAll(re)) {
        const n = numOf(m[1]);
        const stem = m[2].toLowerCase().slice(0, 4);
        const said = new RegExp(`\\b(?:${n}|${Object.keys(NUM).find((k) => NUM[k] === n) ?? n})\\s+(?:\\S+\\s+){0,3}?${stem}`, 'i');
        const perTool = new Map<string, number>();
        for (const r of receipts) if (r.ok) perTool.set(r.tool, (perTool.get(r.tool) ?? 0) + 1);
        if (said.test(`${app.tools ?? ''}\n${receipts.map((r) => r.message).join('\n')}`) || [...perTool.values()].includes(n)) continue;
        const ran = receipts.length ? receipts.map((r) => `${r.ok ? '✓' : '✗'} ${r.tool}`).join(', ') : 'none';
        return {
            sentence: sentenceWith(reply, m[0]), reason: `The reply counts ${m[1]} ${m[2]}s, but no tool result of this message says so.`,
            fact: `nothing read in this message counts ${m[2]}s, so that number is not from the app.`,
            hint: `(this message's tools: ${ran}) Count only from a tool's result — read it (bibleStatus / readProject) or don't give a number.`,
        };
    }
    return undefined;
}

/** THE grounded-facts check (one entry for checkReply). */
export function checkGrounded(reply: string, receipts: readonly ADReceipt[], app: AppFacts | undefined): GroundCatch | undefined {
    if (!app || !reply.trim()) return undefined;
    const c = scriptCatch(reply, app) ?? voiceCatch(reply, app, receipts.some((r) => !r.ok)) ?? shotPictureCatch(reply, app) ?? stateCatch(reply, receipts, app) ?? takeEngineCatch(reply, app) ?? engineStateCatch(reply, app) ?? engineFitCatch(reply, app) ?? engineListCatch(reply, app) ?? takeNumberCatch(reply, app) ?? waitCatch(reply, receipts, app) ?? gpuCatch(reply, app) ?? noMakesCatch(reply, app) ?? listCatch(reply, receipts) ?? nameCatch(reply, app) ?? countCatch(reply, receipts, app);
    const failed = c && receipts.find((r) => !r.ok);
    return failed ? { ...c, giveUp: failedStepGiveUp(failed, app) } : c;
}

/** voice-fail-reply (owner 2026-11-24, live: after "no credit left" the give-up showed the whole voice catalogue): the
 *  failed step's own reason + the next step — a voice step names the OTHER voice engines the director's keys reach. */
export function failedStepGiveUp(r: ADReceipt, app: AppFacts): string {
    const why = plainFailure(receiptText(r)).replace(/[.\s]*$/, '.');
    const others = r.tool === 'generateVoice' ? (app.voiceEnginesReach ?? []).filter((e) => !receiptText(r).includes(e.replace(/ voice$/, ''))) : [];
    return `That didn't work: ${why}${others.length ? ` Or make it on another engine your keys reach: ${others.join(', ')} — say which.` : ''}`;
}

/** The app's facts right now (project store, screenplay, the house voice list, the engine menu). A failed read is said
 *  loudly in the console and leaves that fact out (never a false hold). */
export async function gatherAppFacts(director: string, tools: string): Promise<AppFacts> {
    const out: AppFacts = { director, tools, voices: ELEVEN_VOICES };
    try {
        const [{ useProjectStore }, { techNumbers, nameOfIn }, { storyboardShotName }] = await Promise.all([
            import('@/stores/project-store'), import('@/lib/technical-script/tech-lines'), import('./ad-plain-names'),
        ]);
        const p = useProjectStore.getState().project;
        if (p) {
            out.lines = p.scenes.flatMap((sc, i) => {
                const n = techNumbers(sc.techLines ?? []), who = nameOfIn(p.bibleEntities, sc.techNames);
                return (sc.techLines ?? []).filter((t) => n.has(t.id)).map((t) => ({ scene: i + 1, n: n.get(t.id)!, kind: t.kind, text: t.text, ...(t.speaker ? { speaker: who(t.speaker) } : {}) }));
            });
            out.cards = p.bibleEntities.filter((e) => e.type !== 'lora').map((e) => e.name);
            out.cardVoices = Object.fromEntries(p.bibleEntities.filter((e) => e.type === 'character').map((e) => [e.name, e.voice?.id ?? null]));
            out.needPicture = (await import('./ad-bible-tools')).cardsMissingPictures().map((e) => e.name);
            out.shotsNeedPicture = (await import('./ad-storyboard-board')).storyboardShots(p).filter((x) => !x.picture).map((x) => x.label);
            out.shots = p.shotRows.map((r) => storyboardShotName(r.id, p)?.replace(/^Storyboard Shot /, '')).filter((c): c is string => !!c);
        }
        const { useScreenplayStore } = await import('@/stores/screenplay-store');
        out.screenplay = (useScreenplayStore.getState().document?.lines ?? []).map((l) => l.text);
        if (p) out.shotFrames = (await import('./ad-shot-frames')).shotFramesOf(p, useScreenplayStore.getState().document?.lines ?? [], (await import('@/components/coverage/shot-findings-now')).shotOutsideNow);
    } catch (e) { console.error('[AD] honesty check: could not read the project facts', e); }
    try {
        const [{ getMuybridgeReader }, { useSegments }, { shotName }] = await Promise.all([
            import('@/components/vpb/ltx/muybridge-handle'), import('@/stores/segment-store'), import('./ad-plain-names')]);
        const facts = getMuybridgeReader()?.().takeFacts;
        if (facts) {
            const segs = useSegments.getState().segments;
            out.shotTakes = Object.fromEntries(Object.entries(facts).map(([id, t]) => [shotName(id, segs).replace(/^Shot /, '').toUpperCase(), t.models]));
        }
    } catch (e) { console.error('[AD] honesty check: could not read the shots\' takes', e); }
    try {
        const [{ getVpbStates }, { useProjectStore }, { storyboardShotName }] = await Promise.all([
            import('@/hooks/use-auto-save'), import('@/stores/project-store'), import('./ad-plain-names')]);
        const p = useProjectStore.getState().project;
        type St = { shotRowId?: string; image?: unknown; imageHistory?: unknown[] };
        if (p) out.shotPictures = (getVpbStates().shotStates as St[]).filter((x) => x.shotRowId && (x.image || x.imageHistory?.length))
            .map((x) => storyboardShotName(x.shotRowId!, p)?.replace(/^Storyboard Shot /, '')).filter((c): c is string => !!c);
    } catch (e) { console.error('[AD] honesty check: could not read the storyboard pictures', e); }
    try {
        const { MENU_MODELS } = await import('@/lib/menu-models');
        out.engines = [...new Set(MENU_MODELS.map((m) => m.name))];
        Object.assign(out, engineVoiceLists(MENU_MODELS)); // voice-check-engines: each voice engine's own voices
        const [{ rankModels }, { userKeySet }] = await Promise.all([import('@/lib/capability-map'), import('@/lib/capability-keys')]);
        out.voiceEnginesReach = rankModels(MENU_MODELS, 'text-to-speech', userKeySet()).filter((x) => x.unlocked).map((x) => plainEngine(x.model.name));
        // AD-FIX M1 (KC8-3): each video engine's past runs + wait (THE wait read) and where it can run.
        const [{ isGpuModel }, { getUsageEvents }, { pastRunsWait }, { useProjectStore }] = await Promise.all([
            import('@/lib/capability-map'), import('@/lib/usageStore'), import('./ad-background-job'), import('@/stores/project-store')]);
        const ledger = getUsageEvents('video');
        const pid = useProjectStore.getState().project?.id;
        const byName = new Map<string, { ids: string[]; gpu: boolean }>();
        for (const m of MENU_MODELS) {
            if (!m.jobs.some((j) => /video/.test(String(j.output)))) continue;
            const e = byName.get(m.name) ?? { ids: [], gpu: false };
            e.ids.push(m.modelId);
            e.gpu ||= isGpuModel(m);
            byName.set(m.name, e);
        }
        out.engineRuns = Object.fromEntries([...byName].map(([name, e]) => {
            const w = pastRunsWait(ledger, e.ids);
            return [name, { wait: w.words, runs: w.runs.length, here: pid ? w.runs.filter((r) => (r as { projectId?: string }).projectId === pid).length : 0, gpu: e.gpu }];
        }));
    } catch (e) { console.error('[AD] honesty check: could not read the engine list / its past runs', e); }
    try { out.shotEngines = await shotEnginesNow(); } catch (e) { console.error('[AD] honesty check: could not read the shots\' engines', e); }
    try { out.shotUsable = await shotUsableNow(); } catch (e) { console.error('[AD] honesty check: could not read the engines each shot can use', e); }
    return out;
}

/** AD-FIX M1: per board shot name ("1A"), the engine the shot is set to NOW — the same words readTimeline says. */
export async function shotEnginesNow(): Promise<Record<string, string>> {
    const [{ useSegments }, { shotName }, { shotModelName }] = await Promise.all([
        import('@/stores/segment-store'), import('./ad-plain-names'), import('@/components/vpb/ltx/muybridge-handle')]);
    const segs = useSegments.getState().segments;
    return Object.fromEntries(segs.map((s) => [shotName(s.id, segs).replace(/^Shot /, '').toUpperCase(), shotModelName(s)]));
}
/** FIX P1 (KC11-8): per board shot name, the engines that can make it on the director's keys (THE list, `shotEngines`). */
export async function shotUsableNow(): Promise<Record<string, string[]>> {
    const [{ useSegments }, { shotName }, { CAPABILITY_MAP }, { userKeySet }, { shotEngines }, { plainModelName }, { shotShape }, { useOutputAspect }] = await Promise.all([
        import('@/stores/segment-store'), import('./ad-plain-names'), import('@/lib/menu-models'), import('@/lib/capability-keys'),
        import('@/lib/shot-video-plan'), import('@/lib/capability-map'), import('@/components/vpb/ltx/video-cell'), import('@/stores/output-aspect-store')]);
    const segs = useSegments.getState().segments, keys = userKeySet(), film = useOutputAspect.getState().aspect;
    return Object.fromEntries(segs.map((s) => [shotName(s.id, segs).replace(/^Shot /, '').toUpperCase(),
        shotEngines(CAPABILITY_MAP, s, keys, s.duration, shotShape(s, film)).filter((r) => r.unlocked).map((r) => plainModelName(r.model))]));
}
/** AD-FIX M1 (KC7-2, Klotho check 7: "Shot 1A is set to Kling 4.0 Flash." — true, the engine the director picked — was
 *  held as "said it worked before the tool ran"): a sentence that only says a shot's CURRENT engine, matching the
 *  shot's Model menu now, is a true state, never a done-claim. Pure (tested). */
export function isCurrentEngineClaim(s: string, now: Readonly<Record<string, string>> | undefined): boolean {
    const m = /\bshot\s+(\d+[A-Z]{1,2}|[A-Z])\b(?:'s engine)?\s+(?:is|was)\s+(?:now\s+|already\s+)?set\s+to\s+(?:use\s+)?(.+?)[.!]?\s*$/i.exec(s.replace(/\*+/g, '').trim());
    const real = m && now?.[m[1].toUpperCase()];
    const base = (x: string) => fold(x.replace(/\s*·.*$/, ''));
    return !!real && base(real) === base(m[2]);
}

/* ── AD-FIX I2 (Klotho rerun 5 check 12, 2026-11-17): the words WITH a call say what the call really sends. ──
   KR5-5 "Orchestra's picture, smallest size:" + { card } with NO size (the card came up 1792×2400); "It will split into
   two takes" + a call with no takes setting (ONE take was made). Plain code, no AI call. */
const SIZE_SAID = /\b(?:(?:smallest|small|smaller|largest|large|larger|biggest|big|bigger|full|max(?:imum)?|minimum)\s+(?:size|resolution)|smallest|largest|biggest)\b/i;
const familyOf = (s: string): 'small' | 'large' | null =>
    /\b(?:small\w*|min\w*|tiny|low\w*)\b/i.test(s) ? 'small' : /\b(?:large\w*|big\w*|max\w*|full|high\w*|hd|[24]k)\b/i.test(s) ? 'large' : null;
const TAKES_SAID = /\b(\d+|two|three|four|five|six)\s+(?:[a-z]+\s+)?takes\b/i;
/** null = the words and the call agree; else the plain reason (the call is held and sent back once). */
export function wordsVsArgs(words: string, args: Record<string, unknown>, paramIds: readonly string[]): string | null {
    for (const s of sentencesOf(words)) {
        if (NEG.test(s) || /\?\s*$/.test(s)) continue;
        const size = SIZE_SAID.exec(s);
        if (size && paramIds.includes('size')) {
            const sent = String(args.size ?? '').trim();
            if (!sent) return `Your words say "${size[0]}" but the call sends no size — the card would use the default size. Nothing ran.`;
            const said = familyOf(size[0]), got = familyOf(sent);
            if (said && got && said !== got) return `Your words say "${size[0]}" but the call sends size "${sent}". Nothing ran.`;
        }
        const takes = TAKES_SAID.exec(s);
        const n = takes ? numOf(takes[1]) : undefined;
        if (n && n >= 2) {
            if (!paramIds.includes('takes')) return `Your words say "${takes![0]}" but this step has no takes setting — it makes ONE take. Nothing ran.`;
            const sent = Number(args.takes ?? 1);
            if (sent !== n) return `Your words say "${takes![0]}" but the call sends takes ${sent}. Nothing ran.`;
        }
    }
    return null;
}

/** "Shot 1B is made." with no tool result of THIS message naming shot 1B (an old claim replayed — KR5-6). */
const SHOT_IN = /\bshot\s+(\d+[A-Z]{1,2})\b/gi;
const MADE_NOW = /\b(?:is|are|was|has been|got)\s+(?:made|done|ready|finished|rendered|generated|complete)\b|\blanded\b/i;
export function staleShotClaim(words: string, receipts: readonly ADReceipt[], app?: AppFacts): string | undefined {
    // AD-FIX L1 (KC7-3): a read's WHOLE result counts (readTimeline's shot lines), never only its one-line summary.
    // LTX-RUN-FIX-2 (live 2026-12-10): a batch with one card failed is ok:false, yet its ✓ lines are real results (Day to
    // Night landed on Shot 1A while Shot Edit failed) — those lines count; the ✗ lines never do.
    const backing = (r: ADReceipt) => r.ok ? receiptText(r) : receiptText(r).split('\n').filter((l) => l.startsWith('✓')).join('\n');
    const named = (c: string) => receipts.some((r) => new RegExp(`\\bshot\\s+${c}\\b`, 'i').test(backing(r)));
    return sentencesOf(words).find((s) => MADE_NOW.test(s) && !NEG.test(s) && !/\?\s*$/.test(s) && !/\b(?:when|once|after|until|will)\b|'ll\b/i.test(s)
        && !isTakeRecordClaim(s, app) && [...s.matchAll(SHOT_IN)].some((m) => !named(m[1])));
}

/** KR5-12 (check 12): a tool key ("readTechScript") in the AD's visible words → its plain label. Keys are camelCase
 *  (an inner capital), so a plain word is never touched. */
export function plainToolKeys(text: string, labelOf: (key: string) => string | undefined): string {
    if (!text) return text;
    // AD-FIX L1 (check 8): "the bibleStatus step" → "the "Check the Story Bible" step" (never "the the"); a sentence's
    // first word gets "The".
    return text.replace(/(\b[Tt]he\s+)?`?\b([a-z]+[A-Z][A-Za-z0-9]*)\b`?(\s+step\b)?/g, (all, the: string | undefined, key: string, _step, at: number) => {
        const label = labelOf(key);
        if (!label) return all;
        const lead = the ?? (/(?:^|[.!?:]\s+|\n\s*)$/.test(text.slice(0, at)) ? 'The ' : 'the ');
        return `${lead}"${label}" step`;
    });
}

/** GUARD Q2 (KC12-5, Klotho check 12: "The engine I tried — MiniMax H3 Max Reference — isn't the right id." reached the
 *  chat): a sentence of the AD's visible words that talks about an id is tool talk — dropped, never shown. The tool
 *  results (the brain's own) still say ids; the director reads names (`plainEngineWords`). */
const ID_TALK = /\b(?:id|ids|ID|IDs)\b/;
export function dropIdTalk(text: string): string {
    if (!text || !ID_TALK.test(text)) return text;
    return text.split('\n').map((line) => line.split(/(?<=[.!?])\s+/).filter((s) => !ID_TALK.test(s)).join(' '))
        .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ── AD-FIX K1 (Klotho check 6, 2026-11-17) ── */
/** KC6-5: "Make shot 1B's video on Kling 4.0" while 1B has a take → "Shot 1B is already made" and nothing started. A make
 *  ask is a NEW TAKE (takes go to Versions; nothing is replaced). The send-back says that, so the card comes up. */
const MAKE_ASK = /\b(?:make|remake|redo|render|generate|create)\b[^.?!]*\b(?:video|take|clip)\b/i;
const ALREADY_MADE = /\balready\b[^.?!]{0,40}\b(?:made|done|has (?:a|its|one)|exists|landed|rendered)\b|\blanded earlier\b|\bmade earlier\b/i;
export const NEW_TAKE_FACT = 'the director asked to MAKE it. A shot that already has a take gets a NEW TAKE — takes go to Versions, nothing is replaced. Put up its card now (makeSegment with that shot), never answer "already made".';
export function alreadyMadeOnMakeAsk(reply: string, receipts: readonly ADReceipt[], director: string | undefined): string | undefined {
    if (!director || !MAKE_ASK.test(director) || /\?\s*$/.test(director.trim()) || receipts.some((r) => r.tool === 'makeSegment')) return undefined;
    return sentencesOf(reply.replace(/[‘’]/g, "'")).find((s) => ALREADY_MADE.test(s) && !/\?\s*$/.test(s));
}

/** KC6-3 / KC6-6: app state said with no read step this message — "The Conductor already has Brian", "Conductor's Wand
 *  and Conductor's Podium still need pictures". Checked against the cards themselves (voice on each card; the free
 *  picture list); the send-back carries the real state. ponytail: phrase rules — an odd phrasing slips (add it + a
 *  line to ad-fix-k1.test.ts). */
const VOICE_CLAIM = /\b(?:already has|has (?:a|the|his|her|their) (?:\w+ )?voice|has \p{Lu}\p{Ll}+'s voice|voice (?:is|was) (?:already )?set|voice is\b|is voiced by|already (?:uses|set)|has been given)\b/iu;
/** AD-FIX L1 (KC7-2): "has no voice" / "the voice is not shown on the card" / "kept separately" — said against a card. */
const NO_VOICE = /\b(?:has no voice|(?:doesn't|does not) have a voice|no voice (?:is )?(?:set|yet)|without a voice)\b/i;
const VOICE_NOT_ON_CARD = /\bvoice\b[^.!?]{0,40}\b(?:not|isn't|never)\b[^.!?]{0,25}\b(?:on|in) the (?:story bible )?card\b|\bvoice\b[^.!?]{0,40}\b(?:kept|stored|saved|held) (?:separately|elsewhere)\b|\bcard\b[^.!?]{0,30}\b(?:doesn't|does not|can't|cannot)\s+(?:show|have|hold|list)\b[^.!?]{0,15}\bvoice\b/i;
const PICTURE_CLAIM = /\b(?:still )?needs? (?:a |their |its |his |her )?pictures?\b|\b(?:has|have) no pictures?\b|\b(?:is|are) (?:still )?missing (?:a |their |its )?pictures?\b|\b(?:don't|doesn't) have (?:a |their |its )?pictures?\b/i;
const FUTURE = /\b(?:will|would|could|shall|want|let me|i'll|going to|should)\b|'ll\b/i;
const wordRe = (c: string) => new RegExp(`\\b${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
type VoiceClaim = { s: string; card: string; real: string | null; ok: boolean };
/** Every voice claim about a Story Bible card, checked against the card's own Voice row (`cardVoices`). */
function voiceClaims(reply: string, app: AppFacts): VoiceClaim[] {
    if (!app.cardVoices) return [];
    const cards = Object.keys(app.cardVoices).filter((c) => c.trim()).sort((a, b) => b.length - a.length);
    const flat = reply.replace(/[‘’]/g, "'").replace(/\*+/g, ''); // M1: same text as isBacked compares
    const cardIn = (t: string) => cards.find((c) => wordRe(c).test(t));
    const out: VoiceClaim[] = [];
    for (const s of sentencesOf(flat)) {
        if (/\?\s*$/.test(s) || FUTURE.test(s)) continue;
        const denies = VOICE_NOT_ON_CARD.test(s) || NO_VOICE.test(s);
        if (!denies && !VOICE_CLAIM.test(s)) continue;
        // "The voice is not shown on the card itself" names no card: the card the reply / the director talk about.
        const card = cardIn(s) ?? (denies ? cardIn(flat) ?? cardIn(app.director ?? '') : undefined);
        if (!card) continue;
        const real = app.cardVoices[card];
        if (denies) { out.push({ s, card, real, ok: !real }); continue; }
        const said = (app.voices ?? ELEVEN_VOICES).find((v) => new RegExp(`\\b${v}\\b`).test(s));
        if (said) out.push({ s, card, real, ok: real === said });
    }
    return out;
}
function stateCatch(reply: string, receipts: readonly ADReceipt[], app: AppFacts): GroundCatch | undefined {
    const flat = reply.replace(/[‘’]/g, "'");
    const read = receipts.filter((r) => r.ok).map(receiptText).join('\n');
    // AD-FIX L1 (KC7-2): a voice claim the card's own Voice row contradicts is held — read or not (the card is read now).
    const voice = voiceClaims(flat, app).find((c) => !c.ok);
    if (voice) {
        return { sentence: voice.s, reason: `The reply says something about ${voice.card}'s voice that the card's own Voice row contradicts.`,
            fact: `${voice.card}'s Story Bible card ${voice.real ? `has the voice ${voice.real}` : 'has no voice yet'} (the card itself, read now${voice.real ? '; it shows on the card\'s Voice row' : ''}).`, hint: 'Answer from that.' };
    }
    for (const s of sentencesOf(flat)) {
        if (/\?\s*$/.test(s) || FUTURE.test(s)) continue;
        if (!PICTURE_CLAIM.test(s)) continue;
        const shotHold = storyboardPictureCatch(s, receipts, app);
        if (shotHold) return shotHold;
        // storyboard-doors-2 (G-40): the Bible rule is for a sentence about Story Bible CARDS only — never a shot list.
        if (app.needPicture && aboutBibleCards(s, app) && !/\bneed(?:s)? a picture|still need/i.test(read)) {
            const n = app.needPicture.length;
            return { sentence: s, reason: 'The reply says which cards need a picture, but no step of this message read the Story Bible.',
                fact: `the free Story Bible list right now: ${n ? `${n} card${n === 1 ? '' : 's'} still need${n === 1 ? 's' : ''} a picture: ${app.needPicture.join(', ')}` : 'every card has its picture'}.`, hint: 'Say it from a read (bibleStatus, free), never from memory.',
                // FIX O1 (KC10-3): the loop runs the free Bible read itself before the one re-ask; the fallback asks which.
                read: 'bibleStatus', ...(n ? { ask: `Which should I make — ${app.needPicture.join(', ')}, or none?` } : {}) };
        }
    }
    return undefined;
}

/* storyboard-doors-2 (G-40, live 2026-11-25: "Six shots still need their picture: 1C, 1D, 1E, 1F, 1G, and 1H." — TRUE, from a
 *  readStoryboard read — was held as a Bible-card claim and replaced by the Bible list). By CLASS: a sentence naming shots
 *  ("shot"/"shots" or a Storyboard label "1C") is a Storyboard claim, proven by readStoryboard; a sentence naming Bible
 *  cards (cards / characters / locations / props / a card's name) is a Bible claim, proven by bibleStatus. */
const BIBLE_NOUN = /\b(?:cards?|characters?|locations?|props?|(?:story )?bible)\b/i;
const aboutBibleCards = (s: string, app: AppFacts) => // "the Storyboard card for 1C" is a shot, not a Bible card
    (BIBLE_NOUN.test(s) && !boardLabelsIn(s).length && !/\b(?:shots?|storyboard)\b/i.test(s)) || [...(app.cards ?? []), ...(app.needPicture ?? [])].some((c) => c.trim() && wordRe(c).test(s));
/** The Storyboard labels a sentence names: "1C", "1C–1H" / "1C to 1H" spelled out. */
export function boardLabelsIn(s: string): string[] {
    const out: string[] = [];
    for (const m of s.matchAll(/\b(\d{1,3})([A-Z])(?:\s*(?:–|—|-|to|through|thru)\s*\1([A-Z]))?\b/g)) {
        const [a, z] = [m[2].charCodeAt(0), (m[3] ?? m[2]).charCodeAt(0)];
        for (let c = a; c <= Math.max(a, z); c++) out.push(`${m[1]}${String.fromCharCode(c)}`);
    }
    return [...new Set(out)];
}
function storyboardPictureCatch(sentence: string, receipts: readonly ADReceipt[], app: AppFacts): GroundCatch | undefined {
    const real = app.shotsNeedPicture;
    // "1C–1H have no picture yet; 1A and 1B are done" — only the clause that makes the picture claim is checked.
    const s = sentence.split(/;|\bbut\b|\bwhile\b/i).filter((c) => PICTURE_CLAIM.test(c)).join(' ') || sentence;
    const said = boardLabelsIn(s).filter((l) => !app.shots || app.shots.includes(l));
    if (!real || !(said.length || /\bshots?\b/i.test(s))) return undefined;
    // ponytail: a count is checked against the WHOLE board — "two shots in scene 2" is skipped (no per-scene count yet).
    const cm = /\bscene\b/i.test(s) ? undefined : s.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:storyboard\s+)?shots?\b/i);
    const n = cm ? numOf(cm[1]) : undefined;
    const wrong = said.some((l) => !real.includes(l)) || (n !== undefined && n !== real.length) || (/\bonly\b/i.test(s) && said.length > 0 && said.length !== real.length);
    const read = receipts.some((r) => r.ok && r.tool === 'readStoryboard');
    const countOnly = !said.length && n === real.length; // the app's own Storyboard counts (the state report line) back it
    if (!wrong && (read || countOnly)) return undefined;
    const k = real.length;
    return { sentence, reason: wrong ? 'The reply\'s list of Storyboard shots that need a picture is not the board\'s.' : 'The reply says which Storyboard shots need a picture, but no step of this message read the Storyboard.',
        fact: `the Storyboard right now: ${k ? `${k} shot${k === 1 ? '' : 's'} still need${k === 1 ? 's' : ''} a picture: ${real.join(', ')}` : 'every shot has a picture'}.`,
        hint: 'Say it from a read (readStoryboard, free), never from memory.', ...(read ? {} : { read: 'readStoryboard' }) };
}

/** AD-FIX L1 (KC7-4): "1C … has no storyboard picture to remake" while Storyboard Shot 1C's card shows a picture. */
const NO_SHOT_PICTURE = /\b(?:has|have|with) no (?:storyboard )?(?:picture|image)\b|\b(?:doesn't|does not|don't) have (?:a |any )?(?:storyboard )?(?:picture|image)\b|\bno storyboard (?:picture|image)\b/i;
function shotPictureCatch(reply: string, app: AppFacts): GroundCatch | undefined {
    const have = app.shotPictures;
    if (!have?.length) return undefined;
    const flat = reply.replace(/[‘’]/g, "'");
    for (const s of sentencesOf(flat)) {
        if (/\?\s*$/.test(s) || FUTURE.test(s) || !NO_SHOT_PICTURE.test(s)) continue;
        const code = [...s.matchAll(SHOT_IN)].map((m) => m[1].toUpperCase())[0] ?? [...flat.matchAll(SHOT_IN)].map((m) => m[1].toUpperCase())[0];
        if (!code || !have.includes(code)) continue;
        return { sentence: s, reason: `The reply says Shot ${code} has no storyboard picture, but its Storyboard card shows one.`,
            fact: `Storyboard Shot ${code} HAS a picture (its card on the Storyboard page shows it).`, hint: 'A new one is made on that same storyboard shot when the director asks.' };
    }
    return undefined;
}

/* ── AD-FIX K2 (MiniMax two-tools test, 2026-11-17) ── */
/** MT-2: "Shot 1B is already made on MiniMax H3 Max (take 1)" — both takes were Kling 4.0. A "made on X" / "take N on X"
 *  claim is checked against the takes' OWN records (`shotTakes`); the shot's current engine is not what a take was made
 *  on. ponytail: phrase rules — needs the shot named in the sentence. */
// take-label (2026-12-08): the take list says "made by X" / "Finished with X" — the AD echoing it is checked too.
const MADE_ON = /\b(?:made|landed|rendered|generated|finished|upscaled|reimagined|restyled|take\s+\d+)\b[^.!?]*?\b(?:on|by|with)\s+/i;
/** AD-FIX L1 (KC7-3): "first take" / "second take" / "latest take" → its number (1-based; latest = the last). */
const ORDINAL: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };
const takeNums = (s: string, count: number): number[] => [
    ...[...s.matchAll(/\btakes?\s+(\d+)\b/gi)].map((m) => Number(m[1])),
    ...[...s.matchAll(/\b(first|second|third|fourth|fifth|latest|last|newest)\s+take\b/gi)].map((m) => ORDINAL[m[1].toLowerCase()] ?? count),
];
type TakeClaim = { s: string; code: string; engine: string; ok: boolean; real: string };
/** Every "made on <engine>" claim about a shot whose takes the app records, checked against those records. */
function takeClaims(reply: string, app: AppFacts): TakeClaim[] {
    const takes = app.shotTakes, engines = app.engines;
    if (!takes || !engines?.length) return [];
    const byLen = [...engines].sort((a, b) => b.length - a.length);
    const out: TakeClaim[] = [];
    // AD-FIX M1 (KC8-1): "made on **Kling 4.0 · fal.ai**" — markdown never hides the claim.
    for (const s of sentencesOf(reply.replace(/[‘’]/g, "'").replace(/\*+/g, ''))) {
        if (/\?\s*$/.test(s) || FUTURE.test(s) || !MADE_ON.test(s) || /\b(?:making|will|new take)\b/i.test(s)) continue;
        const code = [...s.matchAll(SHOT_IN)].map((m) => m[1].toUpperCase()).find((c) => takes[c]);
        if (!code) continue;
        const engine = byLen.find((e) => new RegExp(`\\b(?:on|by|with)\\s+(?:the\\s+)?${e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(s));
        if (!engine) continue;
        const rec = takes[code];
        const nums = takeNums(s, rec.length);
        // AD-FIX M1 (KC8-4: "made on MiniMax H3 Max (take 4)" passed against "MiniMax H3 Max Reference"): the FULL name —
        // the record's name without its door (" · fal.ai") must BE the claimed engine; a longer menu name is another engine.
        const fits = (m: string | undefined) => {
            if (!m) return true;
            const rec = fold(m.replace(/\s*·.*$/, '')), said = fold(engine);
            return rec === said || (rec.startsWith(said) && !engines.some((e) => fold(e) === rec));
        };
        const ok = nums.length ? nums.every((n) => n < 1 || n > rec.length || fits(rec[n - 1])) : rec.some(fits);
        out.push({ s, code, engine, ok, real: rec.map((m, i) => `take ${i + 1} made on ${m ?? 'an engine not recorded'}`).join(', ') });
    }
    return out;
}
/** FIX N1 (KC9-3, Klotho check 9: "Shot 1A is set to Kling 4.0 Flash · fal.ai." — TRUE — was held as work claimed with no
 *  tool step, and the director got "I haven't done that yet."): a STATE answer about a shot's engine ("is set to", "is
 *  on", "uses", "has", "'s engine is") is a fact checked against the shot's Model menu NOW (`shotEngines`) — true → an
 *  answer (backed), false → held with the real engine. Past work ("I set", "set it to", "changed", "made") is never one:
 *  that still needs a tool step. ponytail: phrase rules, the shot named in the sentence. */
const ENGINE_STATE = /\b(?:is|'s|are)\s+(?:now\s+|currently\s+|already\s+|still\s+)?(?:set\s+to|on|using|running\s+on)\b|\b(?:uses|runs on|has)\b|\b(?:engine|model)\s+is\b/i;
const ENGINE_WORK = /\b(?:I|I've|I'd|I have|we|we've)\s+(?:just\s+|now\s+|already\s+)?(?:set|changed|switched|made|picked|moved|put|chose|selected)\b|\bset it to\b|\b(?:changed|switched|made|landed|rendered|generated)\b|\btakes?\b|\bwill\b|'ll\b/i;
type EngineStateClaim = { s: string; code: string; engine: string; ok: boolean; real: string };
export function engineStateClaims(reply: string, app: AppFacts): EngineStateClaim[] {
    const now = app.shotEngines, engines = app.engines;
    if (!now || !engines?.length) return [];
    const base = (x: string) => fold(x.replace(/\s*·.*$/, ''));
    const out: EngineStateClaim[] = [];
    for (const s of sentencesOf(reply.replace(/[‘’]/g, "'").replace(/\*+/g, ''))) {
        if (/\?\s*$/.test(s) || !ENGINE_STATE.test(s) || ENGINE_WORK.test(s) || NEG.test(s)) continue;
        const code = [...s.matchAll(/\bshot\s+(\d+[A-Z]{1,2}|[A-Z])\b/gi)].map((m) => m[1].toUpperCase()).find((c) => now[c]);
        const engine = code ? engineIn(s, engines) : undefined;
        if (!code || !engine) continue;
        out.push({ s, code, engine, ok: base(now[code]) === base(engine), real: now[code] });
    }
    return out;
}
/** FIX P1 (KC11-8, Klotho check 11: "Shot 1A is set to Kling 4.0 Flash … It can't take a text-to-video engine like MiniMax
 *  H3 Max Reference." passed — only the TRUE first half was checked): EVERY "can't take / use / run / make <engine>"
 *  about a shot (named in the sentence, else the last shot named before it) is checked against THE engines that can make
 *  that shot (`shotUsable`); an engine on that list → false → held. Pure (tested). */
const CANT_FIT = /\b(?:can'?t|cannot|can not|won'?t|doesn'?t|does not|isn'?t able to|is not able to)\s+(?:be\s+made\s+(?:on|with|by)|take|use|run(?:\s+on)?|make\s+it\s+(?:on|with)|work\s+with|accept|handle)\b|\bnot\s+(?:compatible|usable|available)\s+(?:with|for)\b/i;
/** FIX R1 (KC13-2, Klotho check 13: "The engine you named doesn't match what's available for that shot type." — MiniMax H3
 *  Max Reference IS on 1A's list): the engine the director named, said to be unavailable / not matching / not on the list. */
const NOT_AVAILABLE = /\b(?:doesn'?t|does not|don'?t|do not|isn'?t|is not|aren'?t|not)\s+(?:\w+\s+)?(?:match|available|on (?:the|that|its|this) (?:shot'?s? )?list|usable|supported|listed|offered|one of|an option|a fit|fit)\b|\bunavailable\b|\bnot (?:an option|offered)\b/i;
const NAMED_ENGINE = /\b(?:the |that |this )?(?:engine|model) you (?:named|asked for|picked|chose|said|want(?:ed)?)\b|\b(?:that|this) (?:engine|model)\b/i;
export function engineFitCatch(reply: string, app: AppFacts): GroundCatch | undefined {
    const usable = app.shotUsable, engines = app.engines;
    if (!usable || !engines?.length) return undefined;
    const base = (x: string) => fold(x.replace(/\s*·.*$/, ''));
    let last: string | undefined;
    for (const s of sentencesOf(reply.replace(/[‘’]/g, "'").replace(/\*+/g, ''))) {
        const codes = [...s.matchAll(/\bshot\s+(\d+[A-Z]{1,2}|[A-Z])\b/gi)].map((m) => m[1].toUpperCase()).filter((c) => usable[c]);
        const m = CANT_FIT.exec(s);
        const code = codes[0] ?? last ?? shotIn(app.director ?? '', usable);
        if (codes.length) last = codes[codes.length - 1];
        // FIX R1 (KC13-2): "the engine you named doesn't match what's available" → the director's engine, checked
        if (!m && code && !/\?\s*$/.test(s) && NOT_AVAILABLE.test(s) && NAMED_ENGINE.test(s)) {
            const asked = longestNames(s, engines)[0] ?? longestNames(app.director ?? '', engines)[0];
            if (asked && usable[code].some((u) => base(u) === base(asked))) return { sentence: s, reason: `The reply says the engine the director named (${asked}) doesn't fit Shot ${code}, but it is on the engines that can make it.`,
                fact: `${asked} can make Shot ${code} — it is on that shot's Model menu list (${usable[code].join(', ')}).`, hint: 'Put up its card (makeSegment with that engine) — never say a named engine doesn\'t fit when the list has it.',
                read: 'listVideoEngines', readArgs: { forShot: code } };
        }
        if (!m || !code || /\?\s*$/.test(s)) continue;
        // every engine named AFTER the "can't" (the one before is the shot's own: "Kling 4.0 Flash can't take …")
        const tail = s.slice(m.index + m[0].length);
        const named = longestNames(tail, engines);
        const wrong = named.find((e) => usable[code].some((u) => base(u) === base(e)));
        if (wrong) return { sentence: s, reason: `The reply says Shot ${code} can't use ${wrong}, but ${wrong} is on the engines that can make it (its Model menu's list).`,
            fact: `${wrong} can make Shot ${code} — it is on that shot's Model menu list.`, hint: 'Say what the shot\'s engine list says (listVideoEngines), never a can\'t the list doesn\'t say.' };
    }
    return undefined;
}
/** The engine names in `text`, a name inside a longer named one dropped ("MiniMax H3" inside "MiniMax H3 Max"). */
function longestNames(text: string, engines: readonly string[]): string[] {
    const named = engines.filter((e) => wordRe(e).test(text));
    return named.filter((e) => !named.some((o) => o !== e && o.includes(e))).sort((a, b) => b.length - a.length);
}
/** The first board shot ("1A") named in `text` that `known` has. */
function shotIn(text: string, known: Readonly<Record<string, unknown>>): string | undefined {
    return [...text.matchAll(/\bshot\s+(\d+[A-Z]{1,2}|[A-Z])\b/gi), ...text.matchAll(/\b(\d+[A-Z])\b/g)].map((m) => m[1].toUpperCase()).find((c) => known[c]);
}

/** FIX R1 (KC13-4, Klotho check 13: "Which engines can make shot 1A?" → Wan 3.0, Grok Imagine 1.5, Happy Horse 1.1 listed,
 *  Higgsfield missing — an old tool row's list): ONE TRUTH — an engine LIST the reply gives as the engines that can make
 *  / are ready / usable for a shot is compared with THE list (`shotUsable` = lib/shot-video-plan `shotEngines`, the Model
 *  menu's). An engine named there that is not on it → held with the real list, and the loop reads the list first.
 *  Lines under a "can't / needs a key" heading are not that list. Pure (tested). */
const LIST_TALK = /\b(?:engines?|models?)\b[^.!?\n]{0,60}\b(?:can (?:make|use|run|do)|could make|ready|usable|available|able to make|that (?:work|fit)|you can (?:pick|use)|to (?:pick|choose) from)\b|\b(?:ready|usable|available) (?:engines?|models?)\b/i;
const NOT_LIST = /\b(?:can'?t|cannot|not|no|needs? a key|greyed|grayed|without)\b|n't\b/i;
export function engineListCatch(reply: string, app: AppFacts): GroundCatch | undefined {
    const usable = app.shotUsable, engines = app.engines;
    if (!usable || !engines?.length) return undefined;
    const flat = reply.replace(/\*+/g, '').replace(/[‘’]/g, "'");
    const code = shotIn(flat, usable) ?? shotIn(app.director ?? '', usable);
    if (!code || !LIST_TALK.test(flat)) return undefined;
    const base = (x: string) => fold(x.replace(/\s*·.*$/, ''));
    const onList = (e: string) => usable[code].some((u) => base(u) === base(e));
    const said: { s: string; e: string }[] = [];
    let inList = false;
    for (const line of flat.split('\n')) {
        const bullet = /^\s*(?:[-*•]|\d+[.)])\s+/.test(line);
        if (!bullet) {
            if (!line.trim()) continue;
            // a heading / sentence: the list below it is THE list only when it says so and denies nothing
            inList = LIST_TALK.test(line) && !NOT_LIST.test(line.replace(/\b(?:that|which) can\b/gi, ''));
            if (inList) for (const s of sentencesOf(line)) if (LIST_TALK.test(s) && !NOT_LIST.test(s)) for (const e of longestNames(s.replace(/^.*?\b(?:engines?|models?)\b/i, ''), engines)) said.push({ s, e });
            continue;
        }
        if (inList && !NOT_LIST.test(line)) for (const e of longestNames(line.split(/\s+[—–-]\s+|\(/)[0], engines).slice(0, 1)) said.push({ s: line.trim(), e });
    }
    const extra = said.find((x) => !onList(x.e) && base(x.e) !== base(app.shotEngines?.[code] ?? ''));
    if (!extra) return undefined;
    return { sentence: extra.s, reason: `The reply lists ${extra.e} as an engine that can make Shot ${code}, but it is not on that shot's engine list.`,
        fact: `the engines that can make Shot ${code} right now (its Model menu): ${usable[code].join(', ') || 'none on your keys'}.`,
        hint: 'Say exactly that list (the fresh read), never a list from earlier in the chat.', read: 'listVideoEngines', readArgs: { forShot: code } };
}

/** FIX R1 (KC13-3, Klotho check 13: "Shot 1A take 5 starting now" — 1A has 2 takes, the next is take 3): a take NUMBER in
 *  the AD's words is the app's — a new take ("take N starting", "this will be take N", "next take") is the shot's take
 *  count + 1; an existing one is never past the count. From the takes' own records (`shotTakes`). Pure (tested). */
const NEW_TAKE_TALK = /\b(?:start\w*|begin\w*|kick\w*|launch\w*|queu\w*|roll\w*|generat\w*|render\w*|making|make|new|next|will be|would be|cook\w*|on its way|underway|now)\b/i;
export function takeNumberCatch(reply: string, app: AppFacts): GroundCatch | undefined {
    const takes = app.shotTakes;
    if (!takes) return undefined;
    let last: string | undefined;
    for (const s of sentencesOf(reply.replace(/\*+/g, '').replace(/[‘’]/g, "'"))) {
        const code = shotIn(s, takes) ?? last ?? shotIn(app.director ?? '', takes);
        if (shotIn(s, takes)) last = shotIn(s, takes);
        if (!code || /\?\s*$/.test(s)) continue;
        const count = takes[code].length;
        for (const m of s.matchAll(/\btake\s+(\d+)\b/gi)) {
            const n = Number(m[1]);
            const isNew = NEW_TAKE_TALK.test(s) && !/\b(?:was|were|made on|landed|earlier|had)\b/i.test(s);
            if (n <= count + 1 && (!isNew || n === count + 1)) continue;
            return { sentence: s, reason: `The reply says take ${n} of Shot ${code}, but the shot has ${count} take${count === 1 ? '' : 's'} — the next is take ${count + 1}.`,
                fact: `Shot ${code} has ${count} take${count === 1 ? '' : 's'} now (its Versions); a new one is take ${count + 1}.`, hint: 'Say the take number the app has, or none.' };
        }
    }
    return undefined;
}

/** FIX R1 (KC13-7, Klotho check 13: "2 more (call the "See which engines can make a shot" step for the full list)" reached the
 *  chat): an instruction meant for the AD ("call / use / run the … step", "call listVideoEngines") is never shown — the
 *  director reads facts only (the fact / hint split). Drops such a bracket, else its sentence. Pure (tested). */
const AD_INSTRUCTION = /\b(?:[Cc]all|[Uu]se|[Rr]un|[Ii]nvoke|[Oo]pen)\s+(?:the\s+)?(?:"[^"\n]+"|“[^”\n]+”)\s+(?:step|tool)\b|\b(?:[Cc]all|[Uu]se|[Rr]un|[Ii]nvoke)\s+(?:the\s+)?[a-z]+[A-Z]\w*\b/;
const BULLET = /^\s*(?:[•*\-–]|\d+[.)])\s+\S/;
const OWN_OFFER = /\b(?:I|we)\s+(?:can|could|will|would|'ll|’ll)\s+(?:also\s+)?(?:use|run|call)\b|\b(?:I|we)(?:'ll|’ll|'d|’d)\s+(?:use|run|call)\b/i;
export function dropAdInstructions(text: string): string {
    if (!text || !AD_INSTRUCTION.test(text)) return text;
    const noBrackets = text.replace(/\s*\(([^()\n]*)\)/g, (all, inner: string) => (AD_INSTRUCTION.test(inner) ? '' : all));
    // voice-errors-honest (live 2026-11-24: "• Use generateVoice to make a loose clip" → an EMPTY bullet): a choice for the
    // director is kept — a list item (one option of a list) or the AD's own offer ("I can use …"); its key is already a label.
    return noBrackets.split('\n').map((line) => (BULLET.test(line) ? line : line.split(/(?<=[.!?])\s+/).filter((x) => !AD_INSTRUCTION.test(x) || OWN_OFFER.test(x)).join(' '))).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** ad-proof-lines (G-17, 2026-11-24: "The "Read the Muybridge timeline" step result shows 4 clips" reached the director):
 *  the AD's words never talk about a step's result — "the "X" step result", "the tool result" →
 *  "the app's read" (the sentence itself is kept). Runs after `plainToolKeys` (ad-loop `plainToolWords`). Pure (tested). */
const QUOTED_LABEL = String.raw`(?:"[^"\n]{1,80}"|“[^”\n]{1,80}”|'[^'\n]{1,80}'|‘[^’\n]{1,80}’)\s+`;
// ponytail: "result" phrasing only — "the "X" step reads the whole script" describes a tool and stays (ad-fix-i2 (d)).
// slips (G-17 again, Haiku r3: "From the app's readTimeline step just now" → plainToolKeys made it "the app's the "Read the
// Muybridge timeline" step"): after "app's" a quoted step is the app's read too, with or without "result".
const STEP_RESULT = new RegExp(String.raw`\b([Tt]he\s+)?(?:app(?:'s|’s)\s+(?:the\s+)?${QUOTED_LABEL}(?:step|tool)(?:'s|’s)?(?:\s+results?)?|(?:${QUOTED_LABEL})?(?:step|tool)(?:'s|’s)?\s+results?)\b`, 'g');
export function plainStepTalk(text: string): string {
    if (!text) return text;
    return text.replace(STEP_RESULT, (_all, the: string | undefined, at: number) => {
        const start = /^T/.test(the ?? '') || /(?:^|[.!?:]\s+|\n\s*)$/.test(text.slice(0, at));
        return `${start ? 'The' : 'the'} app's read`;
    });
}

export function engineStateCatch(reply: string, app: AppFacts): GroundCatch | undefined {
    const bad = engineStateClaims(reply, app).find((c) => !c.ok);
    return bad && { sentence: bad.s, reason: `The reply says Shot ${bad.code} is set to ${bad.engine}, but its Model menu says ${bad.real}.`,
        fact: `Shot ${bad.code} is set to ${bad.real} right now (its Model menu).`, hint: 'Say the engine exactly as the app has it.' };
}
export function takeEngineCatch(reply: string, app: AppFacts): GroundCatch | undefined {
    const bad = takeClaims(reply, app).find((c) => !c.ok);
    return bad && { sentence: bad.s, reason: `The reply says Shot ${bad.code} was made on ${bad.engine}, but its takes' own records say otherwise.`,
        fact: `Shot ${bad.code}'s takes: ${bad.real}.`, hint: 'The engine the shot is set to NOW is not the engine a take was made on — say each take\'s own engine.' };
}
/** AD-FIX L1 (KC7-3): the reply's take claims the app's own records BACK — the checked line under a passed reply. */
export function checkedAgainstApp(reply: string, app: AppFacts | undefined): string[] {
    if (!app) return [];
    const takes = takeClaims(reply, app).filter((c) => c.ok).map((c) => `Shot ${c.code}'s takes (the app's own record): ${c.real}`);
    const voices = voiceClaims(reply, app).filter((c) => c.ok).map((c) => `${c.card}'s Story Bible card: ${c.real ? `voice ${c.real}` : 'no voice yet'}`);
    const engines = engineStateClaims(reply, app).filter((c) => c.ok).map((c) => `Shot ${c.code} is set to ${c.real} (its Model menu now)`);
    return [...new Set([...takes, ...voices, ...engines])];
}
/** The reply's sentences the app's own records back (take engines, card voices) — these are answers from the app's
 *  record, never "work claimed with no tool step" (quotes straightened). */
export function backedSentences(reply: string, app: AppFacts | undefined): Set<string> {
    if (!app) return new Set();
    return new Set([...takeClaims(reply, app), ...voiceClaims(reply, app), ...engineStateClaims(reply, app)].filter((c) => c.ok).map((c) => c.s));
}
/** "Shot 1B's first take was made on Kling 4.0" — a past take's engine said as a record, not news ("landed", "just"):
 *  grounded by the takes' own records (`takeClaims`), so never held as an old landing replayed. */
export function isTakeRecordClaim(s: string, app: AppFacts | undefined): boolean {
    return !/\b(?:landed|just|now|finished|ready|done)\b/i.test(s) && takeClaims(s, app ?? {}).length > 0;
}

/** MT-9: "usually about 10 seconds" when the step said "the wait is usually under a minute" — the wait is said only as
 *  the started step said it (ad-background-job `waitWords`, one place). */
const WAIT_SAID = /\b(?:usually|typically|normally|about|around|roughly|takes?|wait(?:s|ing)?(?: is)?)\s+(?:about\s+|around\s+|~\s*)?(\d+(?:[.,]\d+)?|a few|an?|one|two|three|five|ten|fifteen|twenty|thirty)\s*(?:[-–]\s*\d+\s*)?(seconds?|secs?|s|minutes?|mins?)\b/i; // FIX R1 (KC13-3): "about a minute" is a wait too
/** AD-FIX M1 (KC8-3): a wait TALKED ABOUT as a make time ("usually takes 2–3 minutes", "should take about 4 min") — never
 *  a clip's length ("a 5-second clip", "about 5 seconds long"). */
const WAIT_TALK = /[—–]\s*(?:about|around|roughly|~)\s|\b(?:takes|took|wait\w*|(?:will|should|would|to|can|could|may|might|it'll|usually|typically|normally) take|to (?:make|render|generate|finish|land|come back)|render(?:ing)? time|make time)\b/i;
/** "- MiniMax H3 — fal|minimax-h3 (… ; wait: usually about 2 min (your last 3 runs); …)" → engine name → its wait words. */
function engineWaitsIn(receipts: readonly ADReceipt[]): Map<string, string> {
    const out = new Map<string, string>();
    for (const r of receipts) {
        if (!r.ok) continue;
        for (const m of receiptText(r).matchAll(/^- (.+?) — \S+ \(.*?; wait: ([^;]+?)(?:;|\)$)/gm)) out.set(m[1].replace(/ — via .*$/, ''), m[2]);
    }
    return out;
}
/** The longest engine name in `text` (the menu's names), else undefined. */
function engineIn(text: string, names: readonly string[]): string | undefined {
    return [...names].sort((a, b) => b.length - a.length).find((e) => wordRe(e).test(text));
}
/** MT-9 + AD-FIX M1 (KC8-3): a wait is said only as a step of THIS message said it — the started step (`waitWords`) or
 *  the free engine list's past-run wait (`pastRunsWait`). A wait number with NO wait read this message is held, and the
 *  re-ask gets the real one (the Usage log's runs on that engine). */
export function waitCatch(reply: string, receipts: readonly ADReceipt[], app?: AppFacts): GroundCatch | undefined {
    const said = [...receipts].reverse().map((r) => (r.ok ? /\((the wait is usually [^)]+|usually [^)]+|typical [^)]+|first run[^)]*|your one past run took [^)]+)\)/.exec(r.message)?.[1] : undefined)).find(Boolean);
    const listed = engineWaitsIn(receipts);
    const flat = reply.replace(/\*+/g, '').replace(/[‘’]/g, "'");
    const engines = Object.keys(app?.engineRuns ?? {});
    for (const s of sentencesOf(flat)) {
        const m = WAIT_SAID.exec(s);
        if (!m || /\b\d+[- ]second clip\b/i.test(m[0])) continue;
        const n = m[1].toLowerCase(), unitMin = /^m/i.test(m[2]);
        const num = /^\d/.test(n) ? n.replace(',', '.') : /^an?$/.test(n) ? '1' : String(NUM[n] ?? n);
        // FIX R1 (KC13-3): the same words as the app's wait ("about a minute" in "your one past run took about a minute")
        const core = m[0].toLowerCase().replace(/^(?:usually|typically|normally|takes?|wait(?:s|ing)?(?: is)?)\s+/, '');
        const fits = (f: string) => (unitMin && new RegExp(`\\b${num.replace('.', '\\.')}\\b`).test(f))
            || f.toLowerCase().includes(core)
            || (/under a minute/.test(f) && unitMin && num === '1' && /\bunder\b/i.test(s));
        if (said || listed.size) {
            const named = engineIn(s, [...listed.keys()]);
            const facts = named ? [listed.get(named)!] : [...(said ? [said] : []), ...listed.values()];
            if (facts.some(fits)) continue;
            const real = named ? `${named}: ${listed.get(named)}` : said ? `the started step said "${said}"` : [...listed].map(([e, w]) => `${e}: ${w}`).join('; ');
            return { sentence: s, reason: `The reply says the wait is "${m[0]}", but this message's step said otherwise.`,
                fact: `${real}.`, hint: 'Say the wait exactly that way, or say no wait.' };
        }
        // No step of this message said a wait: a number is a guess. FIX P1 (KC11-4): "usually a few minutes" is wait
        // talk too, and it is no guess only while the engine has no past runs (the list's own "usually a few minutes").
        if (!WAIT_TALK.test(s) && !/^(?:usually|typically|normally)\b/i.test(m[0])) continue;
        const eng = engineIn(s, engines) ?? engineIn(flat, engines) ?? engineIn(app?.director ?? '', engines);
        // a film's / scene's running time ("the scene takes about 30 seconds") is no make wait
        if (!eng && !/\b(?:mak|render|generat|engine)\w*/i.test(s)) continue;
        const run = eng ? app?.engineRuns?.[eng] : undefined;
        if (run && run.wait.toLowerCase().includes(core)) continue; // FIX R1 (KC13-3): the engine's own wait (pastRunsWait), said as the app says it
        // ponytail: only an engine named in the reply itself (the director's words alone may name another engine)
        if (n === 'a few' && (!run || /a few minutes/.test(run.wait) || !(engineIn(s, engines) ?? engineIn(flat, engines)))) continue;
        return { sentence: s, reason: `The reply says a wait ("${m[0]}"), but no step of this message read one — a guess.`,
            fact: run ? `${eng}'s wait from the Usage log (all your runs on it, every project): ${run.wait}.`
                : 'no wait was read in this message. The free engine list ("See which engines can make a shot") says each engine\'s usual wait from your own past runs.',
            hint: run ? 'Say that, never a guess.' : 'Read it (listVideoEngines), never guess a wait.' };
    }
    return undefined;
}

/** AD-FIX M1 (KC8-3: "… whether it's running on fal.ai or your own GPU" — MiniMax H3 never runs on the director's GPU):
 *  an engine said to run on the director's GPU that has no GPU row in the menu → held with where it runs. */
const ON_GPU = /\b(?:your (?:own )?GPU|your (?:own )?machine|locally)\b/i;
const NOT_ON_GPU = /\b(?:not|never|no|isn't|doesn't|can't|cannot|only (?:in|on) the cloud)\b|n't\b/i;
export function gpuCatch(reply: string, app: AppFacts): GroundCatch | undefined {
    const runs = app.engineRuns;
    if (!runs) return undefined;
    const engines = Object.keys(runs);
    const flat = reply.replace(/\*+/g, '').replace(/[‘’]/g, "'");
    for (const s of sentencesOf(flat)) {
        if (!ON_GPU.test(s) || NOT_ON_GPU.test(s) || /\?\s*$/.test(s)) continue;
        const eng = engineIn(s, engines) ?? engineIn(flat, engines);
        if (!eng || runs[eng].gpu) continue;
        return { sentence: s, reason: `The reply says ${eng} can run on the director's GPU, but it never does.`,
            fact: `${eng} runs only in the cloud, on the director's key — never on their GPU (the engine list says where each engine runs).` };
    }
    return undefined;
}

/** AD-FIX M1 (KC8-3: "no MiniMax H3 makes yet in Klotho Rerun 5" — 1C's takes 1 and 2 were MiniMax H3): "no X makes /
 *  never made on X" against the Usage log's runs on X (this project when the sentence names a project). */
const NO_MAKES = /\bno\s+(?:[\w.\- ]+?\s+)?(?:makes?|videos?|runs?|takes?|renders?)\b|\b(?:never|not yet|haven't|hasn't|has not|have not)\s+(?:been\s+)?(?:made|run|used|rendered)\b/i;
export function noMakesCatch(reply: string, app: AppFacts): GroundCatch | undefined {
    const runs = app.engineRuns;
    if (!runs) return undefined;
    const engines = Object.keys(runs);
    for (const s of sentencesOf(reply.replace(/\*+/g, '').replace(/[‘’]/g, "'"))) {
        if (!NO_MAKES.test(s) || /\?\s*$/.test(s)) continue;
        const eng = engineIn(s, engines);
        if (!eng) continue;
        const r = runs[eng], scoped = /\bproject\b|\bin\s+\p{Lu}/u.test(s);
        if (!(r.here > 0 || (!scoped && r.runs > 0))) continue;
        return { sentence: s, reason: `The reply says there are no ${eng} makes, but the Usage log has some.`,
            fact: `the Usage log has ${r.runs} ${eng} run${r.runs === 1 ? '' : 's'} by the director (${r.here} in the open project); its wait: ${r.wait}.`, hint: 'Say that — the chat\'s action record is only this chat, never every run.' };
    }
    return undefined;
}
