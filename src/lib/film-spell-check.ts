/* ═══════════════════════════════════════════════════════════════
   Story Town — Film Spell-Check (shootability linter)
   "Spell-check, but for cinema understanding — you cannot shoot 'timeless.'"

   PURE FUNCTIONS ONLY. Deterministic, instant, free (no AI, no network).
   This is a LINTER, never an autocorrect: every function only FLAGS and
   SUGGESTS. It NEVER mutates the caller's value. If the user ignores a
   finding, the value stands.

   This is the safe first slice of the feature: field-type validators for
   Age + Time-of-day, plus a "can't-be-shot" wordlist scan. No UI here,
   no edits to the screenplay parser or the AI extraction brain.
   ═══════════════════════════════════════════════════════════════ */

/** A single lint finding for one field value. */
export interface LintFinding {
    /** true = value is filmable (no complaint). false = flagged. */
    ok: boolean;
    /** Which field kind produced this finding. */
    field: 'age' | 'timeOfDay' | 'generic';
    /** The exact substring(s) that tripped the linter (empty when ok). */
    offenders: string[];
    /** Human-facing explanation shown in the popover (empty when ok). */
    message: string;
    /** Filmable alternatives to offer in the suggestion popover (display guidance). */
    suggestions: string[];
    /**
     * Directly-insertable literal values for one-click "apply" chips.
     * A subset of/derived from suggestions but guaranteed to be real values
     * (e.g. "Ancient", "DAY") — never guidance prose like "a number (e.g. 34)".
     */
    chips: string[];
}

const OK = (field: LintFinding['field']): LintFinding => ({
    ok: true,
    field,
    offenders: [],
    message: '',
    suggestions: [],
    chips: [],
});

/* ═══════════════════════════════════════════════════════════════
   THE "CAN'T-BE-SHOT" WORDLIST
   Abstractions a camera cannot photograph. Flagged anywhere they land
   in a *shootable* field. Kept lowercase; matching is case-insensitive
   and whole-word (so "ageless" does not match inside "pageless").
   ═══════════════════════════════════════════════════════════════ */

export const CANT_BE_SHOT_WORDS: readonly string[] = [
    'timeless',
    'eternal',
    'eternity',
    'ageless',
    'age-less',
    'infinite',
    'infinity',
    'everywhere',
    'omnipresent',
    'omniscient',
    'indescribable',
    'undescribable',
    'unknowable',
    'unfathomable',
    'ineffable',
    'metaphysical',
    'incorporeal',
    'formless',
    'shapeless',
    'boundless',
    'limitless',
    'endless',
    'immortal',
    'immaterial',
    'abstract',
    'conceptual',
    'transcendent',
    'ethereal',
    'intangible',
    'nonexistent',
    'void',
    'nothingness',
];

const CANT_BE_SHOT_SET = new Set(CANT_BE_SHOT_WORDS.map((w) => w.toLowerCase()));

/** Split a value into comparable word tokens (letters, allowing internal hyphen). */
function tokenize(value: string): string[] {
    const matches = value.toLowerCase().match(/[a-z]+(?:-[a-z]+)*/g);
    return matches ?? [];
}

/**
 * Find every can't-be-shot word inside a block of text, with character
 * offsets — for live "spell-check squiggle" decorations across the whole
 * document body (action, description, any line type). Pure; no allocation
 * beyond the result. Whole-word, case-insensitive.
 */
export function findUnshootableRanges(
    text: string | null | undefined,
): Array<{ start: number; end: number; word: string }> {
    if (!text) return [];
    const out: Array<{ start: number; end: number; word: string }> = [];
    // Word tokens: letters with optional internal hyphen (matches tokenize()).
    const re = /[A-Za-z]+(?:-[A-Za-z]+)*/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
        if (CANT_BE_SHOT_SET.has(m[0].toLowerCase())) {
            out.push({ start: m.index, end: m.index + m[0].length, word: m[0] });
        }
    }
    return out;
}

/**
 * Scan any shootable free-text field for can't-be-shot words.
 * Generic backstop for fields without a dedicated validator.
 * Returns ok:true when nothing abstract is found.
 */
export function scanForUnshootableWords(
    value: string | null | undefined,
    fieldLabel = 'This field',
): LintFinding {
    if (!value || !value.trim()) return OK('generic');

    const offenders: string[] = [];
    const seen = new Set<string>();
    for (const tok of tokenize(value)) {
        if (CANT_BE_SHOT_SET.has(tok) && !seen.has(tok)) {
            seen.add(tok);
            offenders.push(tok);
        }
    }
    if (offenders.length === 0) return OK('generic');

    const list = offenders.map((o) => `"${o}"`).join(', ');
    return {
        ok: false,
        field: 'generic',
        offenders,
        message: `${fieldLabel} contains ${offenders.length > 1 ? 'words' : 'a word'} a camera can't shoot: ${list}. Describe something visible instead.`,
        suggestions: [],
        chips: [],
    };
}

/* ═══════════════════════════════════════════════════════════════
   AGE VALIDATOR
   Age must be a number, a range, or a *physical* descriptor
   (infant → ancient). Reject abstractions used AS the age
   ("timeless", "eternal", "ageless").
   ═══════════════════════════════════════════════════════════════ */

/**
 * Physical age descriptors that ARE filmable (a look you can cast/shoot).
 * These are allowed even though some sit near the wordlist — e.g. "ancient"
 * as a *look* is filmable, whereas "timeless" as an age is not.
 */
const FILMABLE_AGE_WORDS: readonly string[] = [
    'newborn', 'infant', 'baby', 'toddler', 'child', 'kid', 'preteen', 'tween',
    'teen', 'teenage', 'teenager', 'adolescent', 'youth', 'young', 'twenties',
    'thirties', 'forties', 'fifties', 'sixties', 'seventies', 'eighties',
    'nineties', 'adult', 'grown', 'middle-aged', 'mature', 'elderly', 'old',
    'older', 'aged', 'senior', 'ancient', 'geriatric', 'venerable', 'weathered',
    'youthful', 'boyish', 'girlish', 'juvenile',
];
const FILMABLE_AGE_SET = new Set(FILMABLE_AGE_WORDS);

/** Suggestions offered when an Age value is flagged (display guidance). */
export const AGE_SUGGESTIONS: readonly string[] = [
    'a number (e.g. 34)',
    'a range (e.g. "mid-30s", "60-70")',
    'Ancient',
    'Ageless-appearing (a physical look, not the age)',
];

/** Directly-insertable Age values for one-click apply chips. */
export const AGE_CHIPS: readonly string[] = ['Ancient', 'Ageless-appearing', 'Elderly', 'Middle-aged'];

/**
 * Validate a character Age value for shootability.
 * Filmable: a number, a numeric range, or a physical descriptor.
 * Flagged: abstractions used as the age (timeless, eternal, ageless…).
 */
export function validateAge(value: string | null | undefined): LintFinding {
    if (value == null || !value.trim()) return OK('age'); // empty is not a lint error

    const raw = value.trim();

    // Any digit present → treat as a number/range/"3 years old"/"mid-30s". Filmable.
    if (/\d/.test(raw)) return OK('age');

    const tokens = tokenize(raw);

    // If ANY token is a recognized physical age descriptor, it's filmable
    // (covers "Ancient", "elderly woman", "middle-aged", "old man").
    if (tokens.some((t) => FILMABLE_AGE_SET.has(t))) return OK('age');

    // Otherwise, look for abstractions that were used AS the age.
    const offenders: string[] = [];
    const seen = new Set<string>();
    for (const tok of tokens) {
        if (CANT_BE_SHOT_SET.has(tok) && !seen.has(tok)) {
            seen.add(tok);
            offenders.push(tok);
        }
    }

    if (offenders.length > 0) {
        const list = offenders.map((o) => `"${o}"`).join(', ');
        return {
            ok: false,
            field: 'age',
            offenders,
            message: `Age can't be ${list}. Use a number, a range, or a physical look (e.g. "Ancient" or "Ageless-appearing").`,
            suggestions: [...AGE_SUGGESTIONS],
            chips: [...AGE_CHIPS],
        };
    }

    // No digits, no known physical descriptor, no known abstraction:
    // ambiguous free text (e.g. "unknown"). Flag softly as not filmable-as-age.
    return {
        ok: false,
        field: 'age',
        offenders: [raw],
        message: `"${raw}" isn't a filmable age. Use a number, a range (e.g. "mid-30s"), or a physical descriptor (infant → ancient).`,
        suggestions: [...AGE_SUGGESTIONS],
        chips: [...AGE_CHIPS],
    };
}

/* ═══════════════════════════════════════════════════════════════
   TIME-OF-DAY VALIDATOR
   The final token of a scene heading is the time-of-day slot. It must
   come from a filmable enum. "TIMELESS/ETERNAL" → flag.
   ═══════════════════════════════════════════════════════════════ */

/** The filmable time-of-day enum (canonical, uppercase). */
export const FILMABLE_TIMES_OF_DAY: readonly string[] = [
    'DAWN',
    'DAY',
    'DUSK',
    'NIGHT',
    'MORNING',
    'AFTERNOON',
    'EVENING',
    'MIDNIGHT',
    'SUNRISE',
    'SUNSET',
    'MAGIC HOUR',
    'GOLDEN HOUR',
    'CONTINUOUS',
    'MOMENTS LATER',
    'LATER',
    'SAME TIME',
];

/** Suggestions offered in the slugline popover (the shootable core set). */
export const TIME_OF_DAY_SUGGESTIONS: readonly string[] = [
    'DAY', 'NIGHT', 'DAWN', 'DUSK', 'MAGIC HOUR', 'CONTINUOUS',
];

const FILMABLE_TOD_SET = new Set(FILMABLE_TIMES_OF_DAY);

/**
 * Extract the time-of-day token from a scene heading.
 * The slug's last "– TOKEN" / "- TOKEN" segment is the time-of-day slot.
 * Returns null when no explicit time-of-day segment is present
 * (heading has no dash separator).
 *
 * Handles: hyphen-minus, en dash (–), em dash (—) as separators.
 */
export function parseTimeOfDayFromHeading(heading: string | null | undefined): string | null {
    if (!heading || !heading.trim()) return null;
    // Split on the LAST dash separator (surrounded by optional spaces).
    const parts = heading.trim().split(/\s*[-–—]\s*/);
    if (parts.length < 2) return null;
    const last = parts[parts.length - 1].trim();
    if (!last) return null;
    // Strip a trailing period some writers add.
    return last.replace(/\.\s*$/, '').trim();
}

/**
 * Validate a time-of-day value against the filmable enum.
 * Pass either a raw token ("TIMELESS") or leave extraction to
 * parseTimeOfDayFromHeading first. Empty/absent → not a lint error.
 */
export function validateTimeOfDay(value: string | null | undefined): LintFinding {
    if (value == null || !value.trim()) return OK('timeOfDay');

    const norm = value.trim().replace(/\.\s*$/, '').toUpperCase();
    if (FILMABLE_TOD_SET.has(norm)) return OK('timeOfDay');

    return {
        ok: false,
        field: 'timeOfDay',
        offenders: [value.trim()],
        message: `"${value.trim()}" isn't a shootable time of day. Pick one: ${TIME_OF_DAY_SUGGESTIONS.join(' / ')}.`,
        suggestions: [...TIME_OF_DAY_SUGGESTIONS],
        chips: [...TIME_OF_DAY_SUGGESTIONS],
    };
}

/**
 * Convenience: validate the time-of-day slot of a full scene heading.
 * Extracts the last token, then validates it. When no explicit
 * time-of-day segment exists, returns ok (nothing to complain about).
 */
export function validateHeadingTimeOfDay(heading: string | null | undefined): LintFinding {
    const tod = parseTimeOfDayFromHeading(heading);
    if (tod == null) return OK('timeOfDay');
    return validateTimeOfDay(tod);
}

/**
 * Rewrite a scene heading's time-of-day token to a new filmable value.
 * Pure — returns the new heading string; the caller applies it.
 * - Replaces the last "– TOKEN" segment when one exists.
 * - When the heading has no time-of-day segment, appends " - <newTod>".
 * Preserves the writer's existing dash style (-, –, —) when replacing.
 */
export function replaceHeadingTimeOfDay(
    heading: string,
    newTod: string,
): string {
    const value = (newTod || '').trim();
    if (!heading) return heading;
    const m = heading.match(/^(.*?)(\s*)([-–—])(\s*)([^-–—]*)$/);
    if (!m) {
        // No dash at all → append a standard separator + the new time.
        return `${heading.trim()} - ${value}`;
    }
    const [, head, preSp, dash, postSp] = m;
    return `${head}${preSp || ' '}${dash}${postSp || ' '}${value}`;
}
