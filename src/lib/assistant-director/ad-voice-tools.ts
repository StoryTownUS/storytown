/* ═══════════════════════════════════════════════════════════════
   Assistant Director — CHARACTER VOICES + LINE READS (S24, owner 2026-11-16).
   THIN registration only: every tool calls the SAME function the Story Bible card's Voice line and the Coverage
   "Read" buttons call (src/lib/line-reads-run.ts). Paid tools (previewVoice, makeLineRead, makeSceneReads) are priced by
   ad-budget `lineReadEstimate` (the grid's Eleven v3 via fal price for the exact words) → the AD's ask card shows its card
   line (engine · provider · characters, NO price — NO-PRICES lock; lookUpPrice says the price) and the Approval setting decides; the run gets no second ask. Read-backs: ad-read-backs-voice.ts (CONFIRMS).
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import type { JobQuote } from './ad-job-quote';
import { ELEVEN_VOICES, OPENAI_VOICES, VOICE_ACCENT, houseVoice } from '@/lib/house-voices';
import { jobTurns } from '@/stores/ad-conversation-store';
import { approvalModeNow } from './ad-approval-mode';
import { useProjectStore } from '@/stores/project-store';
import { lineName, lineReadPlan } from '@/lib/line-reads';
import { findBibleCard } from '@/lib/entity-name-key';
import type { BibleEntity, LineRead } from '@/lib/schema';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });
const guard = (fn: (args: Record<string, unknown>) => Promise<ADToolResult>) => async (args: Record<string, unknown>) => {
    try { return await fn(args); } catch (err) { return fail(err instanceof Error ? err.message : String(err)); }
};
const run = () => import('@/lib/line-reads-run');
const proj = async () => {
    const { useProjectStore } = await import('@/stores/project-store');
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project is open.');
    return p;
};

/* ── names, never ids (live 2026-11-16: the ask card said "Read line tl-69325561d4c5 …") ──
   `ask` is sync; the money estimate (lineReadEstimate) runs just before it with the same args and keeps the line's /
   scene's words here (its Coverage number is an async read). No hit → the words from the store as it is now. */
const said = new Map<string, string>();
const saidKey = (k: string, a: Record<string, unknown>) => [k, a.line, a.scene, a.words, a.speaker].map((x) => String(x ?? '')).join('\u0000');
const nowProject = () => useProjectStore.getState().project;
/** `Amanda's line "Josh left me." (scene 1, line 9) in Rachel's voice`. */
function lineAsk(a: Record<string, unknown>): string {
    const hit = said.get(saidKey('line', a));
    if (hit) return hit;
    const p = nowProject(), ref = String(a.line ?? '').trim();
    const plan = p ? lineReadPlan(p, ref) : null;
    if (p && plan?.ok) return `${lineName(p, ref)} in ${plan.voiceId}'s voice`;
    return `line ${ref}${a.scene ? ` of scene ${String(a.scene)}` : ''} in its speaker's voice`;
}
function sceneAsk(a: Record<string, unknown>): string {
    const hit = said.get(saidKey('scene', a));
    if (hit) return hit;
    const sc = nowProject()?.scenes.find((s) => s.id === String(a.scene ?? ''));
    return sc ? `"${sc.heading}"` : `scene ${String(a.scene ?? '')}`;
}
/** G1: the person a voice call names — `card` (name or id), else the older `character` / `cardId`. */
const personRef = (a: Record<string, unknown>) => [a.card, a.character, a.cardId].find((v) => v != null && String(v).trim() !== '');
/** G1 (Klotho rerun 3): THE one card finder (entity-name-key findBibleCard) on the Story Bible's people: the id, the name
 *  in any case, "the conductor", "Voice Over's card", "card auto-voice-over". Unclear / unknown → its plain refusal (names). */
function personOf(entities: readonly BibleEntity[], ref: unknown): BibleEntity {
    const r = findBibleCard(entities, ref, { kinds: ['character'] });
    if ('refusal' in r) throw new Error(r.refusal);
    return r.entry;
}
const characterAsk = (a: Record<string, unknown>) => {
    try { return personOf(nowProject()?.bibleEntities ?? [], personRef(a)).name; } catch { return String(personRef(a) ?? 'this person'); }
};
const personRefusal = (a: Record<string, unknown>): string | null => {
    try { personOf(nowProject()?.bibleEntities ?? [], personRef(a)); return null; } catch (e) { return e instanceof Error ? e.message : String(e); }
};

/** A character card by id or name (the ONE card finder). */
export async function characterIdOf(ref: unknown): Promise<string> {
    return personOf((await proj()).bibleEntities, ref).id;
}

/** KR3-4 (Klotho rerun 3): a house voice name ("Brian.") or a Story Bible person's name ("Voice Over") is never the
 *  WORDS of a loose spoken clip — the director was naming a voice for someone's card. generateVoice's precheck: the
 *  plain refusal (pointing at pickCharacterVoice, free) BEFORE any pay card, or null. */
export function voiceNameAsWords(args: Record<string, unknown>): string | null {
    const said = String(args.text ?? '').trim().replace(/^["“'\s]+|["”'.!?\s]+$/g, '');
    if (!said) return null;
    const voice = ELEVEN_VOICES.find((v) => v.toLowerCase() === said.toLowerCase());
    const people = (nowProject()?.bibleEntities ?? []).filter((e) => e.type === 'character');
    const person = !voice && 'entry' in findBibleCard(people, said) ? said : null;
    if (!voice && !person) return null;
    return `"${said}" is ${voice ? 'a house voice name' : "a Story Bible person's name"}, not words to speak — nothing was made. ` +
        `To give a person ${voice ? 'that voice' : 'a voice'}, use pickCharacterVoice (card = the person's name${voice ? `, voice = ${voice}` : ''}) — free, no card. ` +
        'generateVoice only speaks words the director gives.';
}

/** voice-lists-to-ad (2026-11-24): a voice goes with ITS engine's own list (ad-honesty-grounded `engineVoiceLists`, the
 *  SAME lists + rule the shot's Voice menu picks by). generateVoice's precheck, after voiceNameAsWords:
 *  - a voice from exactly one engine's list and no engine → `args.engine` = that engine (coral → GPT-4o mini TTS), so the
 *    pay card prices the engine that can speak it;
 *  - a named engine whose own list doesn't hold the voice → the plain refusal naming that engine's voices, before any card.
 *  A clone (`referenceAudio`) or a voice on no list (a custom voice id) is left alone. */
export async function voiceEngineFit(args: Record<string, unknown>): Promise<string | null> {
    const voice = String(args.voiceId ?? '').trim().toLowerCase();
    if (!voice || (typeof args.referenceAudio === 'string' && args.referenceAudio.trim())) return null;
    const [{ MENU_MODELS }, { engineVoiceLists }] = await Promise.all([import('@/lib/menu-models'), import('./ad-honesty-grounded')]);
    const { engineVoices } = engineVoiceLists(MENU_MODELS);
    const has = (list: readonly string[]) => list.some((v) => v.toLowerCase() === voice);
    const owners = Object.entries(engineVoices).filter(([, l]) => has(l)).map(([e]) => e);
    if (!owners.length) return null;
    const engine = String(args.engine ?? '').trim();
    if (!engine) {
        const lists = new Set(owners.map((e) => engineVoices[e]));
        if (lists.size !== 1 || lists.has(ELEVEN_VOICES)) return null; // a house voice: best available, as before
        const row = MENU_MODELS.find((m) => m.jobs.some((j) => j.job === 'text-to-speech') && owners.some((e) => m.name.startsWith(e)));
        if (row?.modelId) args.engine = `${row.manifestId}|${row.modelId}`;
        return null;
    }
    // The engine said → its list, by the SAME rule engineVoiceLists uses (an Eleven engine / the OpenAI TTS door).
    const e = engine.toLowerCase();
    const named = Object.keys(engineVoices).find((n) => e.includes(n.toLowerCase()) || n.toLowerCase().startsWith(e))
        ?? (/eleven/.test(e) ? Object.keys(engineVoices).find((n) => engineVoices[n] === ELEVEN_VOICES)
            : /openai|gpt-?4o|mini\s*tts/.test(e) ? Object.keys(engineVoices).find((n) => engineVoices[n] === OPENAI_VOICES) : undefined);
    const own = named ? engineVoices[named] : undefined;
    if (!named || !own?.length || has(own)) return null;
    return `"${String(args.voiceId).trim()}" is a ${owners.join(' / ')} voice, not one of ${named}'s voices — nothing was made. ` +
        `${named} voices: ${own.join(', ')}. Use one of those, or drop the engine and the voice picks its own (${owners[0]}).`;
}

/** One dialogue tech line by its id, or by its number on Coverage (+ the scene; a project with ONE scene needs none).
 *  KR3-5: the number is the technical script's (Coverage / the Read buttons), never the screenplay's (readScene). */
export async function techLineIdOf(args: Record<string, unknown>): Promise<string> {
    const p = await proj();
    const ref = String(args.line ?? '').trim();
    const { findTechLine, lineNumberOf } = await import('@/lib/line-reads');
    if (findTechLine(p, ref)) return ref;
    const n = lineNumberOf(ref);
    if (n == null) throw new Error(`"${ref}" is not a line number — give the line's number as Coverage shows it, or its words.`);
    let sceneId: string;
    if (args.scene != null && args.scene !== '') sceneId = await (await import('./ad-coverage-tools')).sceneIdOf(args.scene);
    else {
        const tech = p.scenes.filter((s) => s.techLines?.length);
        if (tech.length !== 1) throw new Error(`Line ${n} of which scene? Give the scene too — each scene's technical script starts at line 1.`);
        sceneId = tech[0].id;
    }
    const ids = (await import('@/components/coverage/tech-line-actions')).techLineIdsOf(sceneId, String(n));
    if (ids.length !== 1) throw new Error(`Name ONE line (a number like "3"), not ${ids.length}.`);
    return ids[0];
}

/** THE line the director NAMED (owner 2026-11-16, live QTD Test 4: asked Teresa's "What happened? Are you okay?", the
 *  card offered Amanda's "Josh left me." — the model passed an old line id). Same rule as shots (ad-shot-picture
 *  resolveShotArgs): the line (id / number) must match the `words` / `speaker` the director said, else a plain refusal
 *  BEFORE the ask card; no line (or one that is no line) → the ONE dialogue line of the scene whose words + speaker
 *  match, by its id. `needWho` (makeLineRead): words or speaker are required. */
export async function namedLineIdOf(args: Record<string, unknown>, needWho = true): Promise<string> {
    const L = await import('@/lib/line-reads');
    // KR5-8 (Klotho rerun 5): `line: 23` (a number) is the same as "23" — never a wasted step.
    const str = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? String(x) : typeof x === 'string' && x.trim() ? x.trim() : undefined);
    const p = await proj();
    // KR3-5: `line` is the Coverage NUMBER the director said ("24", "line 24") or the line's WORDS ("This is KLOTHO").
    let lineRef = str(args.line);
    const numbered = L.lineNumberOf(lineRef) != null;
    const asked = { words: str(args.words), speaker: str(args.speaker) };
    if (lineRef && !numbered && !L.findTechLine(p, lineRef) && !asked.words && lineRef.split(/\s+/).length > 1) { asked.words = lineRef; lineRef = undefined; }
    const told = !!(asked.words || asked.speaker);
    if (needWho && !told && !numbered) throw new Error('Say which line as the director said it: pass `words` (the line\'s words) and/or `speaker`, or its number on Coverage (`line`: "24") — they are checked against the line before anything is read.');
    let id: string | null = null;
    if (lineRef) {
        try { id = await techLineIdOf({ ...args, line: lineRef }); } catch (err) { if (!told) throw err; }
    }
    if (id) {
        const why = told ? L.lineMismatch(p, id, asked) : null;
        if (why) throw new Error(numbered ? `${why} (Line ${L.lineNumberOf(lineRef)} is the technical script's numbering — the one Coverage shows.)` : why);
        const notSpoken = numbered ? L.notDialogueWords(p, id) : null;
        if (notSpoken) throw new Error(notSpoken);
        return id;
    }
    const { sceneIdOf } = await import('./ad-coverage-tools');
    const sceneId = args.scene != null && args.scene !== '' ? await sceneIdOf(args.scene) : null;
    const scenes = sceneId ? p.scenes.filter((s) => s.id === sceneId) : p.scenes;
    const hits = L.linesMatching(p, scenes, asked);
    if (hits.length === 1) return hits[0];
    const where = sceneId ? ` in ${await (await run()).sceneWords(scenes[0])}` : '';
    throw new Error(hits.length
        ? `${hits.length} dialogue lines${where} match ${L.askedWords(asked)} — which one? Give its words or its number.`
        : `There is no dialogue line${where} matching ${L.askedWords(asked)} — nothing was read. Not in the script? "Speak / clone a voice" (generateVoice) speaks any words as a loose clip; "Preview a character\'s voice" (previewVoice) plays a sample of their own line. readTechScript shows the lines.`);
}

/* ── KR5-3 (Klotho rerun 5): the director PICKS the voice. "Give Voice Over a calm warm male voice" → George was set
   with no ask (under Manual). Under Manual / Smart a voice the director did not name in their last message (or a bare
   "yes" to ONE offered voice) is HELD and turned into the offer: 2–4 house voices that fit, each with its free sample. ── */
const WORD_SYNONYMS: Record<string, string> = { male: 'man', men: 'man', guy: 'man', masculine: 'man', female: 'woman', women: 'woman', lady: 'woman', feminine: 'woman',
    gentle: 'soft', old: 'older', elderly: 'older', youthful: 'young', bright: 'upbeat', cheerful: 'upbeat', relaxed: 'casual', english: 'british', uk: 'british', us: 'american', news: 'newsreader', low: 'deep', rich: 'deep', kind: 'friendly' };
const wordsOf = (t: string) => t.toLowerCase().match(/[a-z]+/g)?.map((w) => WORD_SYNONYMS[w] ?? w) ?? [];
const genderOf = (label: string) => (/\bwoman\b/.test(label) ? 'woman' : /\bman\b/.test(label) ? 'man' : null);
/** 2–4 house voices that fit the director's words ("calm warm male" → George first), best match first. */
export function voicesThatFit(describe: string): string[] {
    const want = new Set(wordsOf(describe));
    const g = want.has('woman') ? 'woman' : want.has('man') ? 'man' : null;
    const pool = ELEVEN_VOICES.filter((v) => !g || genderOf(VOICE_ACCENT[v] ?? '') === g);
    const score = (v: string) => wordsOf(VOICE_ACCENT[v] ?? '').filter((w) => w !== 'man' && w !== 'woman' && want.has(w)).length;
    const ranked = [...pool].sort((a, b) => score(b) - score(a)); // stable: list order breaks ties
    const hits = ranked.filter((v) => score(v) > 0).length;
    return ranked.slice(0, Math.min(4, Math.max(3, hits)));
}
const namesVoice = (text: string, voice: string) => new RegExp(`\\b${voice}\\b`, 'i').test(text);
const BARE_YES = /^\s*(?:yes|yeah|yep|ok|okay|sure|go ahead|do it|that one|please)\b[\s.!,]*(?:please)?[\s.!]*$/i;
/** null = the director chose this voice; else the HELD reply that is the offer (nothing was set). */
export function voiceNotChosen(args: Record<string, unknown>): string | null {
    const voice = houseVoice(args.voice);
    if (!voice || approvalModeNow() === 'off') return null;
    const turns = jobTurns().filter((t) => !t.hidden && !t.step);
    const at = turns.findLastIndex((t) => t.role === 'user');
    if (at < 0) return null; // an app-run call — nothing to hold
    const said = turns[at].content;
    if (namesVoice(said, voice)) return null;
    if (BARE_YES.test(said)) {
        const offer = turns.slice(0, at).findLast((t) => t.role === 'assistant')?.content ?? '';
        const offered = ELEVEN_VOICES.filter((v) => namesVoice(offer, v));
        if (offered.length === 1 && offered[0] === voice) return null;
    }
    const who = characterAsk(args);
    const fit = voicesThatFit(said);
    return `HELD — nothing was set: the director did not name a voice, and the director picks it, never you. Offer ${who} these house voices ` +
        `and wait for the director to name one: ${fit.map((v) => `${v} (${VOICE_ACCENT[v]})`).join(', ')}. Each has a free ▶ sample on ` +
        `${who}'s Story Bible card (the Voice line). Never say a voice is set until the director names it and it is set.`;
}

const CARD = { id: 'card', type: 'string', required: false, description: 'The PERSON: their Story Bible name as the director says it ("Voice Over", "the Narrator", "the conductor") or their id. A voice-only character — narrator, a phone voice, V.O. — too.' } as const;
const CHARACTER = { id: 'character', type: 'string', required: false, description: 'Older name for `card` — still accepted.' } as const;
const VOICE = { id: 'voice', type: 'enum', options: ELEVEN_VOICES, description: 'A house voice (ElevenLabs via fal).' } as const;
const LINE = { id: 'line', type: 'string', required: false, description: 'The line as the director named it: "line 24" → "24" = the TECHNICAL-SCRIPT number Coverage shows (the Read buttons\' numbering — never the screenplay numbering readScene shows; give `scene` when the project has more than one), or the line\'s words, or its id (readTechScript).' } as const;
const WORDS = { id: 'words', type: 'string', required: false, description: 'The line\'s words AS THE DIRECTOR SAID THEM (a piece of 3+ words is fine). Checked against the line: a different line is refused.' } as const;
const SPEAKER = { id: 'speaker', type: 'string', required: false, description: 'Who says the line, as the director named them. Checked against the line\'s speaker.' } as const;
const TAKES = { id: 'takes', type: 'number', required: false, description: 'How many takes to make: 1–4 (default 1). "Read it twice" / "two takes" = 2 — one ask card, never one call per take.' } as const;
const SCENE_OPT = { id: 'scene', type: 'string', required: false, description: 'The scene (number or id) — only when `line` is a number and the project has more than one scene.' } as const;

export const pickCharacterVoice: ADTool = {
    key: 'pickCharacterVoice',
    area: 'bible',
    everyPage: true, // KR4-2: a voice for a Bible card never needs the Bible page open
    label: 'Pick a character\'s voice',
    description:
        'SET A PERSON\'S VOICE — only a voice the DIRECTOR named. A described voice ("a calm warm male voice") is NOT a pick: ' +
        'call it with your best fit and the app holds it and hands you 2–4 house voices that fit to OFFER (each has a free sample) — ' +
        'then wait for the director to name one. Keep a house voice on their Story Bible card (`card` = their name as the director says it) — the ' +
        'voice every line read of them uses. Free, no card. EVERY ask that gives a named person a voice is this tool ("Give Voice Over ' +
        'a calm warm male voice", "Set the Narrator\'s voice to Brian") — even when the person is NAMED like a tool: a Story Bible ' +
        'character called "Voice Over" or "Narrator" is a PERSON, not the Muybridge Voice Over / Text to Speech tool, and never a ' +
        'generateVoice clip. When you offered house voices for a person and the director answers with just a voice name ("Brian."), ' +
        'that is this tool (card = that person, voice = Brian) — never speak the name. A voice-only character (narrator, phone voice, ' +
        'V.O.) gets one too. Old reads keep the voice they were made with.',
    classification: 'reversible',
    params: [CARD, CHARACTER, { ...VOICE, required: true }],
    argAliases: { cardId: 'card', name: 'card', person: 'card' },
    precheck: (a) => personRefusal(a) ?? voiceNotChosen(a),
    run: guard(async (args) => {
        const entityId = await characterIdOf(personRef(args));
        const voice = (await run()).pickCharacterVoice(entityId, String(args.voice ?? ''));
        return ok(`${voice} is now the voice on ${characterAsk({ card: entityId })}'s card.`, { entityId, voice });
    }),
};

export const previewVoice: ADTool = {
    key: 'previewVoice',
    area: 'bible',
    everyPage: true, // KR4-2
    label: 'Preview a character\'s voice',
    description:
        'PAID: make a short sample of a voice saying one of the character\'s own lines (their first dialogue line), kept as a take ' +
        'on their Story Bible card. `voice` = try another house voice; empty = the card\'s kept voice. Does not change the kept voice.',
    classification: 'costly',
    params: [CARD, CHARACTER, VOICE],
    argAliases: { cardId: 'card', name: 'card', person: 'card' },
    precheck: personRefusal,
    ask: (a) => `Make a voice sample for ${characterAsk(a)}${a.voice ? ` in ${String(a.voice)}` : ''} (kept on the card)?`,
    run: guard(async (args) => {
        const entityId = await characterIdOf(personRef(args));
        const take = await (await run()).previewVoice(entityId, args.voice ? String(args.voice) : undefined);
        if (!take) return fail('The sample was not made.');
        return ok(`Made a ${take.voiceId} sample: "${take.words}" (${take.engine}). It is kept on the card.`, { entityId, takeId: take.id, mediaKey: take.mediaKey, voice: take.voiceId });
    }),
};

export const makeLineRead: ADTool = {
    key: 'makeLineRead',
    area: 'coverage',
    label: 'Read a dialogue line',
    description:
        'PAID: one read of a DIALOGUE line in its speaker\'s Story Bible card voice — only the writer\'s words (bracketed directions ' +
        'are never spoken). A new take on the line: the selected read is never replaced (the first read of a line is selected). ' +
        'A speaker with no voice stops with "Pick a voice for <name>" (pickCharacterVoice) — nothing is made or paid. ' +
        'THE tool for "read line 24" / "two takes of \'This is KLOTHO\'": `line` = the number the director said (the technical-script ' +
        'number Coverage shows — never readScene\'s screenplay numbering; no readScene first) or pass `words` / `speaker` for THIS request ' +
        '(never an id from an earlier one): a line that does not match them is refused. `takes` = how many takes (1–4) — ONE ask card ' +
        'for all of them. Never generateVoice for a script line.',
    classification: 'costly',
    params: [LINE, SCENE_OPT, WORDS, SPEAKER, TAKES],
    ask: (a) => `Read ${lineAsk(a)} — ${takesOf(a) === 1 ? 'a new take' : `${takesOf(a)} new takes`}?`,
    precheck: (a) => (Number.isNaN(takesOf(a)) ? 'takes must be 1, 2, 3 or 4 — nothing was read.' : null),
    run: guard(async (args) => {
        const takes = takesOf(args);
        if (Number.isNaN(takes)) return fail('takes must be 1, 2, 3 or 4 — nothing was read.');
        const lineId = await namedLineIdOf(args);
        const pickBefore = (await proj()).lineReadPick?.[lineId] ?? '';
        const made: LineRead[] = [];
        for (let i = 0; i < takes; i++) {
            let r: LineRead | null;
            try { r = await (await run()).makeLineRead(lineId); } catch (err) {
                if (!made.length) throw err;
                return { ok: false, message: `Made ${made.length} of ${takes} takes of ${await (await run()).lineWords(lineId)}; take ${made.length + 1} failed: ${err instanceof Error ? err.message : String(err)}`,
                    data: readData(lineId, made, pickBefore) };
            }
            if (!r) return made.length ? { ok: false, message: `Made ${made.length} of ${takes} takes; the next was not made.`, data: readData(lineId, made, pickBefore) } : fail('The read was not made.');
            made.push(r);
        }
        const all = (await import('@/lib/line-reads')).readsOfLine(await proj(), lineId);
        const nums = made.map((r) => all.findIndex((x) => x.id === r.id) + 1);
        const r = made[0];
        return ok(`Read made: ${await (await run()).lineWords(lineId)} in ${r.voiceId} (${r.engine}) — ${nums.length === 1 ? `take ${nums[0]}` : `takes ${nums.join(', ')}`} of the line.`, readData(lineId, made, pickBefore));
    }),
};

/** KR3-5: how many takes one makeLineRead makes — 1 to 4 (default 1); anything else → NaN (refused). */
function takesOf(a: Record<string, unknown>): number {
    if (a.takes == null || a.takes === '') return 1;
    const n = Number(String(a.takes).trim());
    return Number.isInteger(n) && n >= 1 && n <= 4 ? n : NaN;
}
const readData = (lineId: string, made: readonly LineRead[], pickBefore: string) => ({
    techLineId: lineId, readId: made[0]?.id, readIds: made.map((r) => r.id), sceneId: made[0]?.sceneId, speakerId: made[0]?.speakerId, mediaKey: made[0]?.mediaKey, pickBefore,
});

export const makeSceneReads: ADTool = {
    key: 'makeSceneReads',
    area: 'coverage',
    label: 'Read the whole scene',
    description:
        'PAID: a read of EVERY dialogue line of the scene, each in its speaker\'s card voice, one after another in the background ' +
        '(returns at once; one Bell line when they land). Lines whose speaker has no voice are named and not read. New takes only.',
    classification: 'costly',
    params: [{ id: 'scene', type: 'string', required: true, description: 'The scene: its number in the script or its id.' }],
    ask: (a) => `Read every dialogue line of ${sceneAsk(a)} (new takes)?`,
    run: guard(async (args) => {
        const { sceneIdOf } = await import('./ad-coverage-tools');
        const sceneId = await sceneIdOf(args.scene);
        const before = (await proj()).lineReads?.length ?? 0;
        const r = await (await run()).makeSceneReads(sceneId);
        if (!r) return fail('The scene reads were not started.');
        return ok(`Started ${r.lines.length} read${r.lines.length === 1 ? '' : 's'} of ${sceneAsk({ scene: sceneId })} (one after another; the Bell says when they land).${r.stops.length ? ` Not read: ${r.stops.join(' ')}` : ''}`,
            { sceneId, lines: r.lines, readsBefore: before });
    }),
};

export const pickLineRead: ADTool = {
    key: 'pickLineRead',
    area: 'coverage',
    label: 'Pick a line read',
    description: 'Make one read take the SELECTED read of its line (the one the shot package carries). Free. `take` = the take NUMBER ' +
        'as the director said it ("2", "take 2") — with the line\'s `words` / `speaker` (or `line` + `scene`) so the take is found ' +
        'in THAT line; a read id works too. A take of a different line, or one the line does not have, is refused. listLineReads shows the takes.',
    classification: 'reversible',
    params: [{ id: 'take', type: 'string', required: true, description: 'The take number ("2", "take 2") or a read id.' }, LINE, SCENE_OPT, WORDS, SPEAKER],
    run: guard(async (args) => {
        const R = await run(), L = await import('@/lib/line-reads');
        const take = String(args.take ?? '').trim();
        const n = L.takeNumber(take);
        let readId = take;
        if (n != null) {
            // H3: a number is a take OF THE NAMED LINE (the words / speaker guard picks the line).
            const lineId = await namedLineIdOf(args, !String(args.line ?? '').trim());
            const reads = L.readsOfLine(await proj(), lineId);
            if (!reads[n - 1]) return fail(reads.length
                ? `${await R.lineWords(lineId)} has no take ${n} — its takes: ${L.takesWords(await proj(), lineId)}. Nothing was picked.`
                : `${await R.lineWords(lineId)} has no reads yet — nothing was picked.`);
            readId = reads[n - 1].id;
        } else {
            const of = (await proj()).lineReads?.find((x) => x.id === take);
            if (!of) {
                const told = args.words || args.speaker || args.line;
                const lineId = told ? await namedLineIdOf(args, !String(args.line ?? '').trim()).catch(() => null) : null;
                return fail(lineId
                    ? `"${take}" is not a take of ${await R.lineWords(lineId)} — its takes: ${L.takesWords(await proj(), lineId) || 'none yet'}. Pass the take number. Nothing was picked.`
                    : 'That read is not in the project — pass the take NUMBER ("2") with the line\'s words / speaker (listLineReads shows the takes). Nothing was picked.');
            }
            if (args.words || args.speaker) await namedLineIdOf({ line: of.techLineId, words: args.words, speaker: args.speaker });
        }
        const r = R.pickLineRead(readId);
        const k = L.readsOfLine(await proj(), r.techLineId).findIndex((x) => x.id === r.id) + 1;
        return ok(`Take ${k} is now the selected read of ${await R.lineWords(r.techLineId)}.`, { readId: r.id, techLineId: r.techLineId });
    }),
};

/** H3: the takes of a line (or of every dialogue line of a scene) in words — numbers, never ids. Free, reads only. */
export const listLineReads: ADTool = {
    key: 'listLineReads',
    area: 'coverage',
    label: 'List line reads',
    description: 'Free, reads only: the reads (takes) of one dialogue line — by `words` / `speaker`, or `line` + `scene` — or of every ' +
        'dialogue line of a `scene`: "take 1 (Brian, 1.2 s) ✓ selected, take 2 (Brian, 1.3 s)". Pick one with pickLineRead and its number.',
    classification: 'reversible',
    params: [LINE, { ...SCENE_OPT, description: 'The scene (number or id): alone = every dialogue line of it; with `line` = that line\'s number.' }, WORDS, SPEAKER],
    run: guard(async (args) => {
        const R = await run(), L = await import('@/lib/line-reads');
        const p = await proj();
        const one = args.line || args.words || args.speaker;
        let ids: string[];
        if (one) ids = [await namedLineIdOf(args, !String(args.line ?? '').trim())];
        else if (args.scene != null && args.scene !== '') {
            const sid = p.scenes.some((s) => s.id === String(args.scene)) ? String(args.scene) : await (await import('./ad-coverage-tools')).sceneIdOf(args.scene);
            ids = (p.scenes.find((s) => s.id === sid)?.techLines ?? []).filter((t) => t.kind === 'dialogue').map((t) => t.id);
        } else return fail('Name the line (its words / speaker, or its number + scene) or the scene.');
        if (!ids.length) return ok('That scene has no dialogue lines.', { lines: [] });
        const rows = await Promise.all(ids.map(async (id) => `${await R.lineWords(id)}: ${L.takesWords(p, id) || 'no reads yet'}`));
        return ok(rows.join('\n'), { lines: ids.map((id) => ({ techLineId: id, takes: L.readsOfLine(p, id).length })) });
    }),
};

export const VOICE_TOOLS: readonly ADTool[] = [pickCharacterVoice, previewVoice, makeLineRead, makeSceneReads, pickLineRead, listLineReads];
export const LINE_READ_PAID: ReadonlySet<string> = new Set(['previewVoice', 'makeLineRead', 'makeSceneReads']);

type VoiceEstimate = { usd: number | null; quote: JobQuote | null; engine?: string; noRun?: string; mustClick?: string };
/** The grid's price for the EXACT words each paid tool would send (or the refusal) + its card line (`quote`: engine ·
 *  provider · characters — the ask card says it via quoteLine, NO price; lookUpPrice says the price via pricedQuoteLine). */
export async function lineReadEstimate(key: string, args: Record<string, unknown>): Promise<VoiceEstimate> {
    const est = (usd: number | null, engine: string, amount: string): VoiceEstimate => usd == null
        ? { usd: null, quote: null, engine, mustClick: 'no published price' }
        : { usd, engine, quote: { usd, engine, amount, sizeText: null, seconds: null, noSize: true } };
    try {
        const L = await import('@/lib/line-reads');
        const R = await run();
        const p = await proj();
        if (key === 'previewVoice') {
            const q = await R.quoteSpeech(L.previewWords(p, await characterIdOf(personRef(args))).words);
            return est(q.usd, q.engine, q.amount);
        }
        if (key === 'makeLineRead') {
            const plan = L.lineReadPlan(p, await namedLineIdOf(args));
            if (!plan.ok) return { usd: null, quote: null, noRun: plan.stop };
            said.set(saidKey('line', args), `${await R.lineWords(plan.line.id)} in ${plan.voiceId}'s voice`);
            const q = await R.quoteSpeech(plan.words), n = takesOf(args) || 1;
            return est(q.usd == null ? null : q.usd * n, `${q.engine} · ${plan.voiceId}`, n > 1 ? `${n} takes · ${q.amount} each` : q.amount);
        }
        const { sceneIdOf } = await import('./ad-coverage-tools');
        const s = await R.sceneReadsPlan(await sceneIdOf(args.scene));
        said.set(saidKey('scene', args), await R.sceneWords(s.scene));
        if (!s.ready.length) return { usd: null, quote: null, noRun: s.stops.join(' ') };
        return est(s.usd, s.engine, `${s.ready.length} lines · ${s.characters} characters`);
    } catch (err) {
        return { usd: null, quote: null, noRun: err instanceof Error ? err.message : String(err) };
    }
}
