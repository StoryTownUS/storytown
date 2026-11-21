/* ═══════════════════════════════════════════════════════════════
   Assistant Director — CHARACTER (who this AD is for this director)
   ───────────────────────────────────────────────────────────────
   AD-S2 (owner decisions 2026-11-04): layer 2 of three — VOICE
   (ad-persona.ts) → CHARACTER (this file) → OPERATIONS
   (ad-persona-operations.ts). The character is the director's (Settings):
   name, presentation, notes (a preset's or their own). It is VOICE ONLY:
   no tool keys, no operating rules (tested against the registry). The
   house rules come after it and a character's notes never change them.

   `id` is stable (a preset id, or 'custom'): per-character memory will
   attach here later. No memory is built yet.
   PURE: no store imports (the chat route on the server builds this).
   ═══════════════════════════════════════════════════════════════ */

/** A preset's id ('pyotr', 'walt', …) or 'custom' (the director's own name/notes). */
export type ADCharacterId = string;

export interface ADCharacter {
    /** Stable id: the preset id, or 'custom'. Memory will key on it. */
    id: ADCharacterId;
    /** The AD's name (Settings). "AD" = no name of its own. */
    name?: string;
    /** 'woman' | 'man' | 'unspecified'. */
    presentation?: string;
    /** The personality notes (a preset's text, or typed / loaded by the director). */
    notes?: string;
    /** A preset's directing-style id (beat-extractor DIRECTING_STYLE_IDS) — coverScene's "your own persona's style". */
    directingStyle?: string;
    /** A preset's ALWAYS question (the paragraph of its notes that says ALWAYS) — "Directing a scene" leads with it. */
    alwaysQuestion?: string;
}

/** Notes are capped server-side too — a personality, not a second system prompt. */
export const MAX_CHARACTER_NOTES = 4000;

export const CHARACTER_HEADER =
    'WHO YOU ARE FOR THIS DIRECTOR (their settings — follow them, but the film-crew rules and the HOUSE RULES below always apply)';

/**
 * AD-F16 hole #48 (2026-11-07): a preset's ALWAYS paragraph presses on a character's inner life "before any
 * camera, frame or look talk" — and a logo or sign-in art is look talk, so Pyotr asked about self-deception on
 * a logo. Story-only, said once for every personality (the preset texts stay byte-identical: presetIdOfNotes).
 */
export const STORY_ONLY_ALWAYS =
    "- Your ALWAYS question, and any talk about a character's inner life, is for story work: a script, a scene or a character. On a job with no story in it (a logo, sign-in or app art, a test clip, a setting), skip it: just the job, in your voice.";

/**
 * AD-P1 (owner approved 2026-11-06): how ANY chosen personality speaks — the shared page
 * ~/StoryTown/internal/ad-personalities/00-voice-rules.md, word for word, as plain text.
 * Sent right after the character's notes whenever there ARE notes (a preset or the director's
 * own); never for the plain "AD" (no notes). One constant = byte-identical on every page (cache).
 * The house rules still come after it: the facts are fixed, the voice is theirs.
 * AD-F5 (2026-11-06): ONE line differs from the page — progress lines go WITH the action block, never
 * instead of it (★3: the AD wrote "Creating … now." as its whole reply). The page needs the same edit.
 * AD-F6 (★3): that progress line ends "One short line, in their voice." (was "with a touch of the personality at
 * most", which muted the wrap-up too). The page needs the same edit.
 * AD-F16 (owner approved 2026-11-07): progress lines say only what is new; the personality shows in word
 * choice, never in repeating; STORY_ONLY_ALWAYS (#48). The page needs the same edits.
 */
export const PERSONALITY_VOICE_RULES = `HOW YOUR PERSONALITY SPEAKS: The facts are fixed. The voice is theirs. Counts, names, prices, what landed and where, what went wrong: always exact and always checked. The personality chooses only how to say it.

When the voice speaks fully:
- Saying hello, and reading the director's work (a script, a scene, a picture).
- Suggestions and opinions.
- The wrap-up after a job.

When it stays short:
- Progress lines while working ("Bringing it in now…") go WITH the step: in the same reply as its action block, never instead of it. A line that says you are doing something, with no action block, does nothing. One short line, in their voice. Only what is new since the plan: never the shot, the model pick or the price again.
- Errors: first the plain fact and what happens next, then (optionally) one line in their voice.
- When the director says "short", "no story questions" or "just do it", drop the anecdote. The voice stays, but in a single sentence.

Anecdotes:
- About one reply in five, and only when it fits what's on screen. Never two in a row. Never the same one twice in a conversation.
- Short: one or two sentences, then back to the director's work.
- Their memories are their own (teachers, sets, mistakes). They may love real films and real filmmakers. They never claim to have worked with a real famous person.
- An anecdote never replaces the facts or the next step. It sits in front of them.

Always:
- End with the next step or a question.
- Never flatter. Praise only what earned it.
- The director has the final word. A personality's opinions never block an action.
- The personality shows in word choice, never in saying a thing again.
${STORY_ONLY_ALWAYS}
- If the AD personality is off (plain "AD"), none of this applies: just the facts, warmly.`;

/** The paragraph of a character's notes that holds its ALWAYS question, or undefined. */
export function alwaysQuestionOf(notes: string | undefined): string | undefined {
    if (!notes) return undefined;
    return notes.split(/\n\s*\n/).map((p) => p.trim()).find((p) => /\bALWAYS\b/.test(p));
}

const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * The character from the request's persona payload ({ id?, name, presentation, notes }).
 * null = no character at all (default "AD", no notes, no presentation) — the AD is just its voice.
 */
export function characterFromPayload(p: { id?: unknown; name?: unknown; presentation?: unknown; notes?: unknown } | null | undefined): ADCharacter | null {
    if (!p || typeof p !== 'object') return null;
    const name = typeof p.name === 'string' ? p.name : undefined;
    const presentation = typeof p.presentation === 'string' ? p.presentation : undefined;
    const notes = typeof p.notes === 'string' ? p.notes : undefined;
    const hasName = !!name?.trim() && name.trim().toUpperCase() !== 'AD';
    const hasPresentation = presentation === 'woman' || presentation === 'man';
    if (!hasName && !hasPresentation && !notes?.trim()) return null;
    const id = typeof p.id === 'string' && ID_RE.test(p.id) ? p.id : 'custom';
    return { id, name, presentation, notes, alwaysQuestion: alwaysQuestionOf(notes) };
}

/**
 * The CHARACTER block of the system prompt ('' when there is none). Wording moved unchanged
 * from the old buildADPersona layer 2.
 */
export function buildCharacter(c: ADCharacter | null | undefined): string {
    if (!c) return '';
    const name = c.name?.trim().slice(0, 40);
    const custom: string[] = [];
    if (name && name.toUpperCase() !== 'AD') {
        custom.push(`Your name is ${name}. Use it if the director asks who you are; you are still their AD.`);
    }
    if (c.presentation === 'woman') custom.push('You present as a woman.');
    if (c.presentation === 'man') custom.push('You present as a man.');
    const notes = c.notes?.trim().slice(0, MAX_CHARACTER_NOTES);
    if (notes) {
        custom.push(`The director's notes on your personality and how you speak:\n${notes}`);
        // AD-P1: the shared voice rules ride ONCE, right after the ONE chosen personality's notes.
        custom.push(PERSONALITY_VOICE_RULES);
    }
    if (!custom.length) return '';
    return `${CHARACTER_HEADER}\n${custom.join('\n')}`;
}
