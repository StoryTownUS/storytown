/* ─── AD brain by KIND OF WORK (owner LOCK, 2026-11-11 "go"; decided 2026-10-30 + 11-04) ───
   The ONE rule table for the Assistant Director's brain. Owned by the bridge (src/lib/llm), not the AD.
     creative → flagship   writing / rewriting story text, story thinking
     working  → standard   operating the app (the DEFAULT — when unsure, it is working)
     chore    → economy    chat summaries, short labels, classification (the AD's side calls)
   Each AD turn is classified BEFORE the call by a cheap deterministic rule: the director's words, plus any
   story-writing tool the current job already reached (mid-job upgrade). No LLM call to classify.
   A brain the director NAMED in Settings is never tiered — this table is for Brain: Auto only.
   Lock: src/__tests__/ad-brain-tiers-lock.test.ts.  PURE: no fetch, no env, no keys. */

import type { LLMProvider, ModelTier } from './llmTypes';
import { resolveTierModel, pickFalModelForTier } from './model-tiers';

export type ADBrainKind = 'creative' | 'working' | 'chore';

export const AD_BRAIN_TIERS: Record<ADBrainKind, ModelTier> = {
    creative: 'flagship',
    working: 'standard',
    chore: 'economy',
};

/** The AD's side-call tasks that are chores (they resolve through TASK_TIERS = economy; the lock pins it). */
export const AD_CHORE_TASKS = ['ad-chat-summary'] as const;

/**
 * AD tools that put STORY TEXT into the project. A job that plans or calls one of these is creative from then on.
 * Every key must exist in AD_TOOLS (the lock checks it).
 */
export const AD_CREATIVE_TOOLS: ReadonlySet<string> = new Set([
    'writeSceneLines', 'addScene', 'addBeat', 'editBeat', 'addTreatmentSection', 'editTreatmentSection',
    'landTreatment', 'beatsToTreatment', 'beatToScene', 'treatmentToScene', 'generateConcepts',
    'setLogline', 'setSummary', 'setStoryWorld', 'updateShotAction', 'surpriseMe',
]);

// ponytail: word rules, not a model. Ceiling: an odd phrasing falls to 'working' (the safe, cheaper side by
// owner rule). Upgrade path: add the phrasing here + a line to the lock test's director-lines list.
const WRITE_VERB = /\b(write|rewrite|re-write|draft|redraft|revise|polish|punch\s+(?:it\s+|this\s+|that\s+)?up|tighten|brainstorm|pitch|come\s+up\s+with|invent|dream\s+up|flesh\s+out|reword|rephrase|improve|expand)\b/i;
const MAKE_TONE = /\bmake\b.*\b(warmer|colder|funnier|darker|lighter|sharper|punchier|scarier|sadder|sweeter|meaner|shorter|longer|tenser|more\s+\w+|less\s+\w+)\b/i;
const STORY_OBJECT = /\b(lines?|dialog(?:ue)?s?|scenes?|action(?:\s+lines?)?|loglines?|treatments?|outlines?|beats?|beat\s*sheet|synopsis|vo|voice-?overs?|narration|monologue|speech|backstory|bio|characters?|world|story|stories|ideas?|concepts?|plot|script|screenplay|title|jokes?|ending|opening|act\s+\w+|twist)\b/i;
const STORY_NOTES = /\b(notes|feedback|thoughts)\s+(on|about|for)\b.*\b(story|script|screenplay|scenes?|act\s+\w+|ending|opening|characters?|arc|plot|dialog(?:ue)?|treatment|logline)\b/i;
// Spanish (the app speaks es): escribe / reescribe / redacta + a story word.
const ES_WRITE = /(re)?escrib|redact|mejora/i;
const ES_OBJECT = /di[aá]logo|escena|l[ií]nea|logline|tratamiento|historia|personaje|guion|gui[oó]n|sinopsis|narraci[oó]n/i;
// A price question is app work, whatever it names ("how much would it cost to write…").
const PRICE_QUESTION = /\b(how\s+much|cost|costs|price|pricing|cu[aá]nto\s+cuesta)\b/i;

/** The kind of work in the director's words. Unsure → 'working' (never flagship by default). */
export function classifyDirectorLine(line: string | null | undefined): Exclude<ADBrainKind, 'chore'> {
    const s = (line ?? '').trim();
    if (!s || PRICE_QUESTION.test(s)) return 'working';
    if (WRITE_VERB.test(s) && STORY_OBJECT.test(s)) return 'creative';
    if (MAKE_TONE.test(s) && STORY_OBJECT.test(s)) return 'creative';
    if (STORY_NOTES.test(s)) return 'creative';
    if (ES_WRITE.test(s) && ES_OBJECT.test(s)) return 'creative';
    return 'working';
}

/** The tool names a chat message names: ad-action blocks / planJob steps ("tool":"x") and studio notes. */
function toolsIn(content: string): string[] {
    const out = [...content.matchAll(/"tool"\s*:\s*"(\w+)"/g)].map((m) => m[1]);
    const note = /^\[studio\] (\w+) (?:done|FAILED):/.exec(content)?.[1];
    return note ? [...out, note] : out;
}

type Msg = { role?: unknown; content?: unknown };
const text = (m: Msg) => (typeof m?.content === 'string' ? m.content : '');
/** App notes ride as user messages that start with "[" ([studio], [honesty-check], …); the director's don't. */
const isDirector = (m: Msg) => m?.role === 'user' && !text(m).trimStart().startsWith('[');

/**
 * The kind of THIS AD turn: the director's latest words (sent as `directorLine`, else the last user message that
 * is not an app note), upgraded to creative when the current job (since that line) planned or ran a story-writing tool.
 */
export function classifyADTurn(messages: unknown, directorLine?: unknown): Exclude<ADBrainKind, 'chore'> {
    const msgs: Msg[] = Array.isArray(messages) ? messages : [];
    const given = typeof directorLine === 'string' && directorLine.trim() ? directorLine.trim() : undefined;
    let start = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
        const c = text(msgs[i]);
        if (msgs[i]?.role === 'user' && (given ? c.trim() === given || c.endsWith(`\n\n${given}`) : isDirector(msgs[i]))) { start = i; break; }
    }
    const line = given ?? (start >= 0 ? text(msgs[start]) : '');
    if (classifyDirectorLine(line) === 'creative') return 'creative';
    for (const m of msgs.slice(start + 1)) {
        if (toolsIn(text(m)).some((t) => AD_CREATIVE_TOOLS.has(t))) return 'creative';
    }
    return 'working';
}

/** The concrete model for an AD turn of this kind on this provider (Brain: Auto). fal keeps its own step-down rule. */
export function adBrainModel(provider: LLMProvider, kind: ADBrainKind): string {
    const tier = AD_BRAIN_TIERS[kind];
    return provider === 'fal' ? pickFalModelForTier(tier) : resolveTierModel(provider, tier);
}
