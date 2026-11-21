import { describe, it, expect } from 'vitest';
import {
    validateAge,
    validateTimeOfDay,
    validateHeadingTimeOfDay,
    parseTimeOfDayFromHeading,
    replaceHeadingTimeOfDay,
    scanForUnshootableWords,
    findUnshootableRanges,
    CANT_BE_SHOT_WORDS,
    FILMABLE_TIMES_OF_DAY,
} from '@/lib/film-spell-check';

/* ═══════════════════════════════════════════════════════════════
   Film Spell-Check — shootability linter (pure-function slice)
   The two symptoms from the handoff drive these tests:
   (a) slugline time-of-day = "timeless" (unfilmable)
   (b) character Age = "timeless" (unfilmable)
   The linter must FLAG, never mutate.
   ═══════════════════════════════════════════════════════════════ */

describe('validateAge', () => {
    it('flags the "timeless" leak on Age', () => {
        const r = validateAge('timeless');
        expect(r.ok).toBe(false);
        expect(r.field).toBe('age');
        expect(r.offenders).toContain('timeless');
        expect(r.suggestions.length).toBeGreaterThan(0);
    });

    it('flags other abstractions used as age', () => {
        expect(validateAge('eternal').ok).toBe(false);
        expect(validateAge('ageless').ok).toBe(false);
        expect(validateAge('infinite').ok).toBe(false);
    });

    it('accepts a plain number', () => {
        expect(validateAge('34').ok).toBe(true);
    });

    it('accepts numeric ranges / natural phrasings', () => {
        expect(validateAge('mid-30s').ok).toBe(true);
        expect(validateAge('3 years old').ok).toBe(true);
        expect(validateAge('60-70').ok).toBe(true);
    });

    it('accepts filmable physical descriptors', () => {
        expect(validateAge('Ancient').ok).toBe(true);
        expect(validateAge('elderly woman').ok).toBe(true);
        expect(validateAge('middle-aged').ok).toBe(true);
        expect(validateAge('teenager').ok).toBe(true);
    });

    it('treats empty/absent as a non-error (not every field is filled)', () => {
        expect(validateAge('').ok).toBe(true);
        expect(validateAge('   ').ok).toBe(true);
        expect(validateAge(null).ok).toBe(true);
        expect(validateAge(undefined).ok).toBe(true);
    });

    it('flags ambiguous non-descriptor free text', () => {
        const r = validateAge('unknown');
        expect(r.ok).toBe(false);
        expect(r.suggestions.length).toBeGreaterThan(0);
    });

    it('NEVER mutates the input (linter, not autocorrect)', () => {
        const input = 'timeless';
        validateAge(input);
        expect(input).toBe('timeless');
    });
});

describe('parseTimeOfDayFromHeading', () => {
    it('extracts the last token after an en dash', () => {
        expect(parseTimeOfDayFromHeading('INT. DIGITAL WORLD – TIMELESS')).toBe('TIMELESS');
    });
    it('handles hyphen-minus and em dash separators', () => {
        expect(parseTimeOfDayFromHeading('EXT. STREET - NIGHT')).toBe('NIGHT');
        expect(parseTimeOfDayFromHeading('INT. ROOM — DAY')).toBe('DAY');
    });
    it('strips a trailing period', () => {
        expect(parseTimeOfDayFromHeading('EXT. BEACH - DAY.')).toBe('DAY');
    });
    it('returns null when there is no time-of-day segment', () => {
        expect(parseTimeOfDayFromHeading('INT. KITCHEN')).toBeNull();
        expect(parseTimeOfDayFromHeading('')).toBeNull();
        expect(parseTimeOfDayFromHeading(null)).toBeNull();
    });
});

describe('validateTimeOfDay', () => {
    it('flags the "TIMELESS" slugline leak', () => {
        const r = validateTimeOfDay('TIMELESS');
        expect(r.ok).toBe(false);
        expect(r.field).toBe('timeOfDay');
        expect(r.suggestions).toContain('DAY');
        expect(r.suggestions).toContain('NIGHT');
    });

    it('flags ETERNAL', () => {
        expect(validateTimeOfDay('ETERNAL').ok).toBe(false);
    });

    it('accepts every filmable enum value (case-insensitive)', () => {
        for (const t of FILMABLE_TIMES_OF_DAY) {
            expect(validateTimeOfDay(t).ok).toBe(true);
            expect(validateTimeOfDay(t.toLowerCase()).ok).toBe(true);
        }
    });

    it('accepts CONTINUOUS and MAGIC HOUR', () => {
        expect(validateTimeOfDay('CONTINUOUS').ok).toBe(true);
        expect(validateTimeOfDay('MAGIC HOUR').ok).toBe(true);
    });

    it('treats empty/absent as a non-error', () => {
        expect(validateTimeOfDay('').ok).toBe(true);
        expect(validateTimeOfDay(null).ok).toBe(true);
    });
});

describe('validateHeadingTimeOfDay (end-to-end on the original bug heading)', () => {
    it('flags INT. DIGITAL WORLD – TIMELESS', () => {
        const r = validateHeadingTimeOfDay('INT. DIGITAL WORLD – TIMELESS');
        expect(r.ok).toBe(false);
        expect(r.offenders).toContain('TIMELESS');
    });
    it('passes a normal heading', () => {
        expect(validateHeadingTimeOfDay('EXT. PARKING LOT - NIGHT').ok).toBe(true);
    });
    it('does not complain when a heading has no time slot', () => {
        expect(validateHeadingTimeOfDay('INT. KITCHEN').ok).toBe(true);
    });
});

describe('replaceHeadingTimeOfDay (one-click apply from the flag)', () => {
    it('replaces TIMELESS with the chosen filmable time, preserving en dash', () => {
        expect(replaceHeadingTimeOfDay('INT. CRT IMAGE – TIMELESS', 'DAY'))
            .toBe('INT. CRT IMAGE – DAY');
    });
    it('preserves a hyphen-minus separator', () => {
        expect(replaceHeadingTimeOfDay('EXT. STREET - ETERNAL', 'NIGHT'))
            .toBe('EXT. STREET - NIGHT');
    });
    it('appends a time slot when the heading has none', () => {
        expect(replaceHeadingTimeOfDay('INT. KITCHEN', 'DAY'))
            .toBe('INT. KITCHEN - DAY');
    });
    it('result passes validation after apply', () => {
        const fixed = replaceHeadingTimeOfDay('INT. DIGITAL WORLD – TIMELESS', 'MAGIC HOUR');
        expect(validateHeadingTimeOfDay(fixed).ok).toBe(true);
    });
});

describe('findUnshootableRanges (whole-document live squiggle)', () => {
    it('returns exact char offsets for an unshootable word in body text', () => {
        const text = 'Nous stands, a timeless being of light.';
        const ranges = findUnshootableRanges(text);
        expect(ranges).toHaveLength(1);
        expect(text.slice(ranges[0].start, ranges[0].end)).toBe('timeless');
        expect(ranges[0].word).toBe('timeless');
    });
    it('finds multiple offenders in one block', () => {
        const ranges = findUnshootableRanges('an eternal, formless, infinite void');
        expect(ranges.map(r => r.word.toLowerCase()).sort())
            .toEqual(['eternal', 'formless', 'infinite', 'void']);
    });
    it('is case-insensitive and whole-word', () => {
        expect(findUnshootableRanges('TIMELESS')).toHaveLength(1);
        expect(findUnshootableRanges('a voidable contract')).toHaveLength(0);
    });
    it('returns nothing for clean prose or empty input', () => {
        expect(findUnshootableRanges('a tall woman in a red coat')).toHaveLength(0);
        expect(findUnshootableRanges('')).toHaveLength(0);
        expect(findUnshootableRanges(null)).toHaveLength(0);
    });
});

describe('scanForUnshootableWords (generic backstop)', () => {
    it('flags an abstraction buried in free text', () => {
        const r = scanForUnshootableWords('a timeless being of pure light', 'Description');
        expect(r.ok).toBe(false);
        expect(r.offenders).toContain('timeless');
    });

    it('matches whole words only (no false positive inside a larger word)', () => {
        // "voidable" contains "void" as a substring but is not the whole token.
        expect(scanForUnshootableWords('a voidable contract').ok).toBe(true);
    });

    it('passes clean shootable prose', () => {
        expect(scanForUnshootableWords('a tall woman in a red coat').ok).toBe(true);
    });

    it('every wordlist entry is lowercase (matching invariant)', () => {
        for (const w of CANT_BE_SHOT_WORDS) {
            expect(w).toBe(w.toLowerCase());
        }
    });
});
