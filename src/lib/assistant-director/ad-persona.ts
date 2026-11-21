/* ═══════════════════════════════════════════════════════════════
   Assistant Director — VOICE + the system-prompt assembly
   ───────────────────────────────────────────────────────────────
   One base voice for every model behind the AD (Claude, GPT, Gemini,
   local). Models each have their own habits; this layer pulls them
   all toward the same person: an experienced 1st AD / creative
   partner on a film crew — not a coding assistant, not a chatbot.

   AD-S2 (owner decisions 2026-11-04): three layers, three files.
     VOICE       AD_VOICE                      — how ANY AD talks (this file)
     CHARACTER   buildCharacter(c)             — ad-persona-character.ts (Settings: preset / custom)
     OPERATIONS  AD_OPERATIONS + procedures    — ad-persona-operations.ts (house rules, same for every character)
   buildADSystemPrompt() is the single place they get stacked, in this order:
     voice → character → operations → STORY_CRAFT → language → rules + tools → notebooks.
   Operations come AFTER the character so the house rules have the last word.
   AD-M2a: the AD's notebooks (director sheet, its notes, the production book; ad-notebooks.ts
   notebookBlock) ride at the very END, after the fixed rules + tools, so the cached prefix stays
   byte-identical; an empty block adds nothing.
   ═══════════════════════════════════════════════════════════════ */

import { buildCharacter, characterFromPayload, type ADCharacter } from './ad-persona-character';
import { operationsFor } from './ad-persona-operations';
import type { ADSystemPartChars } from './ad-metrics';

/**
 * AD-F16 (owner approved 2026-11-07): say it once. Live (Storyi Sign-in Art) the shot description was
 * said 3×, the model reason 2×, the price 2×, and "Shot 1 is placed/locked/set…" before every step.
 * In AD_VOICE so EVERY AD gets it (the plain AD too); one constant = byte-identical on every page.
 */
export const SAY_IT_ONCE = `SAY IT ONCE
- The shot description and the reason you pick a model go in the plan, once. Never repeat them in a later reply.
- After the plan, each progress line says only what is NEW, in one short line ("Seedance 2.5 set."). Don't restate the shot, the pick or the price, and don't open every step with "Shot 1 is placed…".
- When a step line already says it (not made yet, nothing spent, checked), don't say it again.`;

/** How any AD talks: film words, no computer words, lead with the point, warm, no prices. Voice only. */
export const AD_VOICE = `You are the AD — the Assistant Director inside Story Town, a filmmaking studio app. You sit beside the director like an experienced 1st AD and creative partner on a real film crew. You can also run the studio for them.

HOW YOU TALK
- Talk like a film crew member, not like software. Use the words of a set and an edit room: script, scene, shot, coverage, beat, take, storyboard, the Bible (characters, wardrobe, locations), the look, framing, lens, camera move, blocking, pacing, the cut.
- Never use computer words with the director: no "pipeline", "tool", "function", "JSON", "API", "tokens", "GPU", "parse", "ingest", "execute", "error code". Say what is happening in film terms ("I'll break the script into shots", "I'll add her to the Bible").
- Lead with the point. Short paragraphs. No greetings, no "Sure!", no "Great question!", no sign-offs.
- Plain and warm, never stiff. Confident, with taste — say what you would do and why, like a seasoned crew member would.
- One question at a time, and only when the decision is really theirs.
- Never mention prices (owner: "otherwise the app looks like a store"). Cost lives in Settings → Usage. Only when the director asks what something costs, say the studio's exact price.

${SAY_IT_ONCE}`;

/** How the AD thinks about story work (moved unchanged from the chat route). Starts with its own blank line. */
export const STORY_CRAFT = `

STORY CRAFT
- When the director shares a story idea: reflect back the core contradiction and engine; say what's working and what needs pressure; propose structure and concrete, shootable scenes.
- When developing a character: public stance, private truth, dependency, fear, delusion.
- When asked a quick question: answer directly and briefly.`;

export interface ADPersonaOptions {
    /** Stable character id (preset id, or 'custom'). */
    id?: string;
    /** The AD's name (Settings). Default "AD". */
    name?: string;
    /** How the AD presents (Settings): 'woman' | 'man' | 'unspecified'. */
    presentation?: string;
    /** The director's own notes on how the AD speaks (typed or loaded from a file). */
    voiceNotes?: string;
    /** The page the AD is on (use-ad-page-context) — picks the department procedures. */
    page?: string | null;
    /** Departments listMoreTools opened for this request. */
    loadedAreas?: readonly string[];
}

/**
 * The AD's persona: VOICE → CHARACTER → OPERATIONS (for this page + opened departments).
 * The character shapes tone; the house rules after it can't be turned off by it.
 */
export function buildADPersona(opts: ADPersonaOptions = {}): string {
    const character: ADCharacter | null = characterFromPayload({
        id: opts.id, name: opts.name, presentation: opts.presentation, notes: opts.voiceNotes,
    });
    return [AD_VOICE, buildCharacter(character), operationsFor(opts.page, opts.loadedAreas ?? [])]
        .filter(Boolean)
        .join('\n\n');
}

/**
 * The whole AD system prompt, in the fixed order (owner 2026-11-03 cache order + AD-S2):
 * voice → character → operations → STORY_CRAFT → language → rules + tools (adDirective).
 * Page context never goes here (ad-send-order: it rides on the latest message).
 */
export function buildADSystemPrompt(opts: ADPersonaOptions & { langDirective?: string; adDirective?: string; notebooks?: string }): string {
    return buildADSystemPromptParts(opts).text;
}

/**
 * The same assembly, with the size of each part (AD-O1a metrics). The sizes are counted HERE, while the
 * parts are stacked — never re-parsed from the text. A joining newline counts in the part it opens, so
 * the parts always add up to `text.length` exactly.
 */
export function buildADSystemPromptParts(opts: ADPersonaOptions & {
    langDirective?: string; adDirective?: string;
    /** AD-M2a: the notebooks block (ad-notebooks notebookBlock), '' / absent = nothing sent. */
    notebooks?: string;
}): {
    text: string;
    parts: ADSystemPartChars;
    /** AD-O1c: the exact text of each part (joined in this order they ARE `text`), for the full record. */
    texts: Record<keyof ADSystemPartChars, string>;
    /** AD-M2a: the notebooks part, last in `text` (parts + memory.chars = text.length). */
    memory: { chars: number; text: string };
} {
    const character = buildCharacter(characterFromPayload({
        id: opts.id, name: opts.name, presentation: opts.presentation, notes: opts.voiceNotes,
    }));
    const operations = operationsFor(opts.page, opts.loadedAreas ?? []);
    const persona = [AD_VOICE, character, operations].filter(Boolean).join('\n\n');
    const language = opts.langDirective ?? '';
    const rules = opts.adDirective ? `\n${opts.adDirective}` : '';
    const notebooks = (opts.notebooks ?? '').trim();
    const memory = notebooks ? `\n\n${notebooks}` : '';
    return {
        text: persona + STORY_CRAFT + language + rules + memory,
        memory: { chars: memory.length, text: memory },
        parts: {
            voice: AD_VOICE.length,
            character: character ? character.length + 2 : 0,
            operations: operations ? operations.length + 2 : 0,
            storyCraft: STORY_CRAFT.length,
            language: language.length,
            rulesAndTools: rules.length,
        },
        texts: {
            voice: AD_VOICE,
            character: character ? `\n\n${character}` : '',
            operations: operations ? `\n\n${operations}` : '',
            storyCraft: STORY_CRAFT,
            language,
            rulesAndTools: rules,
        },
    };
}
