/* ═══════════════════════════════════════════════════════════════
   AD manners (owner rule 2026-11-11): "The AD has a personality — it talks, remembers, brings things up.
   That stays. It may NOT change anything in the app without being asked or approved."
   ───────────────────────────────────────────────────────────────
   Story questions are personality — they stay, with three manners (H-RUN-2, live 2026-11-11: "what does
   Maya believe about herself that isn't true?" right after an import, and again before the asked job):
     · never BEFORE the asked job (a reply that carries an action, or a job with steps still to run);
     · never the same question twice in a project (remembered per project, across reloads);
     · none after the director said "no questions" (until they say "ask me questions" again).
   Plain code, no AI call. The loop runs `gateStoryQuestions` on every shown reply; a held-back question is
   only a "Manners ·" work-step line, never a send-back.
   ═══════════════════════════════════════════════════════════════ */

import { sentencesOf } from './ad-honesty';

/** An offer or a job question ("Want me to…?", "Which size?") is not a story question. */
const OFFER = /^\s*¿?\s*(?:and\s+)?(?:want me|shall i|should i|do you want|would you like|ok(?:ay)?\b|which (?:one|engine|size|shot|take|version|model)|ready|go ahead|can i|may i|is that|does that|sound good)/i;
/** Inner-life / meaning words (the persona ALWAYS question family). */
const STORY = /\b(?:believes?|believed|fears?|afraid|wound(?:ed)?|isn'?t true|deep down|really (?:wants?|about)|wants? most|secret(?:ly)?|self-deception|deceiv\w*|inner|motivat\w*|backstory|arc|theme|what drives|hiding from|ghost|flaw|lie (?:she|he|they) tells?|lying|lies? to (?:themselves|himself|herself|themself)|believes? (?:that )?(?:isn'?t|is not) true)\b/i;
/** KR-7 (Klotho 2026-11-17): the director gave a DIRECT job ("make the picture", "send", "read") — the persona's "ask the
 *  self-deception before any camera talk" is for STORY talk only; it never stands in front of this job. */
const DIRECT_JOB = /^\s*(?:(?:ok(?:ay)?|now|please|just|yes|go ahead(?: and)?|and)[,!.]?\s+)*(?:make|send|read|render|generate|create|draw|import|export|open|play|preview|pick|set|give|put|place|add|run|start|redo|remake|show me (?:the )?(?:pay )?card)\b/i;
export const isDirectJob = (words: string): boolean => sentencesOf(words.replace(/[‘’]/g, "'")).some((s) => DIRECT_JOB.test(s));

export function isStoryQuestion(sentence: string): boolean {
    const s = sentence.replace(/[‘’]/g, "'").trim();
    return /\?\s*$/.test(s) && STORY.test(s) && !OFFER.test(s);
}

/** "no questions", "don't ask me anything", "sin preguntas" → quiet. */
const QUIET = /\b(?:no (?:more )?(?:story )?questions|(?:don'?t|do not|stop) ask(?:ing)?(?: me)?(?: any)?(?: story)? questions?|just do (?:it|the job)|sin preguntas|no (?:me )?preguntes)\b/i;
const ASK_AGAIN = /\b(?:(?:you can|feel free to|go ahead and) ask(?: me)?|ask me (?:a |any |some )?(?:story )?questions?)\b/i;
export const saysNoQuestions = (w: string): boolean => QUIET.test(w.replace(/[‘’]/g, "'"));
export const saysAskAgain = (w: string): boolean => !saysNoQuestions(w) && ASK_AGAIN.test(w.replace(/[‘’]/g, "'"));

/* ── per-project memory (localStorage; in-memory when there is none, e.g. tests/server) ── */
interface ProjectManners { asked: string[]; quiet?: boolean }
const KEY = 'storytown-ad-asked-questions';
const MAX_ASKED = 40;
let mem: Record<string, ProjectManners> | null = null;
function load(): Record<string, ProjectManners> {
    if (mem) return mem;
    try { mem = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '{}') ?? {}; } catch { mem = {}; }
    return mem!;
}
function save(): void {
    try { globalThis.localStorage?.setItem(KEY, JSON.stringify(mem ?? {})); } catch (e) { console.warn('[ad-manners] could not save asked questions', e); }
}
const of = (pid: string): ProjectManners => (load()[pid] ??= { asked: [] });

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9áéíóúñ' ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2));
/** Same question = same words, give or take (Jaccard ≥ 0.6) — a rephrase is still a repeat. */
export function sameQuestion(a: string, b: string): boolean {
    const A = words(a), B = words(b);
    if (!A.size || !B.size) return false;
    let both = 0;
    for (const w of A) if (B.has(w)) both += 1;
    return both / (A.size + B.size - both) >= 0.6;
}
export function askedBefore(pid: string, q: string): boolean { return of(pid).asked.some((x) => sameQuestion(x, q)); }

export interface GateContext {
    projectId: string;
    /** The director's latest words. */
    directorWords: string;
    /** The reply carries an action, or the job has steps still to run → the asked job is not done yet. */
    beforeJob: boolean;
    /** KR-7: a tool of this message really changed / made something; false + a direct job asked = before the job
     *  (the loop always passes it; absent = not known, the direct-job rule is skipped). */
    didWork?: boolean;
}
export interface Gated { text: string; dropped: { question: string; why: string }[] }

/** Hold back the story questions the manners don't allow; remember the ones that go through. */
export function gateStoryQuestions(text: string, ctx: GateContext): Gated {
    const pid = ctx.projectId || 'none';
    const p = of(pid);
    if (saysNoQuestions(ctx.directorWords)) { p.quiet = true; save(); }
    else if (saysAskAgain(ctx.directorWords)) { p.quiet = false; save(); }
    const qs = sentencesOf(text).filter(isStoryQuestion);
    if (!qs.length) return { text, dropped: [] };
    const dropped: Gated['dropped'] = [];
    let kept = 0;
    let out = text;
    for (const q of qs) {
        const why = p.quiet ? 'the director said no questions'
            : ctx.beforeJob ? 'the asked job is not done yet'
                : ctx.didWork === false && isDirectJob(ctx.directorWords) ? 'the director asked for a job — story questions never stand in front of it'
                : askedBefore(pid, q) ? 'already asked in this project'
                    : kept ? 'one story question per reply' : '';
        if (!why) { kept += 1; p.asked.push(q); if (p.asked.length > MAX_ASKED) p.asked.shift(); continue; }
        dropped.push({ question: q, why });
        out = out.replace(q, '');
    }
    if (kept) save();
    return { text: out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim(), dropped };
}

/** The work-step line for held-back questions (Show work steps only). */
export const mannersStep = (d: Gated['dropped']): string =>
    `Manners · held back ${d.length === 1 ? 'a story question' : `${d.length} story questions`} (${[...new Set(d.map((x) => x.why))].join('; ')})`;

/** Tests only. */
export function __resetManners(): void { mem = {}; }
