/* ═══════════════════════════════════════════════════════════════
   Coverage C7: THE film-rules text (plan §11b, §11b F "Film Rules card").

   ONE file feeds three readers, so the lesson and the warning never disagree:
     · the rule checks (checks.ts RULE_TEXT is built FROM this table)
     · the Film Rules cards on the Coverage page
     · the AD (explainFilmRule reads these same strings)
   Never copy a sentence from here into another file — import it.

   Film words only (Wide, Close, setup 1A, 180° line). No code names in any text.
   This round: the 3 checked rules (S1, S3, S10) + 2 readable-only cards that
   "Cover this scene" already follows (S14 triangle, C9 closer with intensity).
   ═══════════════════════════════════════════════════════════════ */

/** Rules the app CHECKS (a warning can name them). */
export type CoverageRuleId = '180-line' | '30-degree' | 'uncovered-lines' | 'close-up-on-extra' | 'face-in-close' | 'night-sun' | CastRuleId;
/** t_15ae9f00: the loud cast checks (who belongs to the scene · named moves). Facts to FIX, never "on purpose". */
export type CastRuleId = 'cast-no-spot' | 'cast-missing' | 'move-not-set';
/** Every rule with a card (checked + readable-only). */
export type FilmRuleId = CoverageRuleId | 'triangle' | 'closer-with-intensity';

export type FilmRuleGroupId = 'between-shots' | 'inside-frame' | 'camera-moves' | 'light';

/** Card groups, in the order the Film Rules list shows them. */
export const FILM_RULE_GROUPS: readonly { id: FilmRuleGroupId; title: string }[] = [
    { id: 'between-shots', title: 'Between shots' },
    { id: 'inside-frame', title: 'Inside the frame' },
    { id: 'camera-moves', title: 'Camera moves' },
    { id: 'light', title: 'Light' },
];

export interface FilmRule {
    id: FilmRuleId;
    /** The plan's number (S1, S3, S10, S14, C9). Not shown to the filmmaker. */
    code: string;
    title: string;
    group: FilmRuleGroupId;
    /** warn = the audience will likely be confused · note = a choice with a known effect. */
    level: 'warn' | 'note';
    /** true = the app checks it and can raise a warning; false = a card to read (no check yet). */
    checked: boolean;
    /** The rule in one sentence. */
    rule: string;
    /** Why it exists: what the audience feels when it's broken. */
    why: string;
    /** How filmmakers break it on purpose. */
    breakIt: string;
    /** What a warning says (checked rules only). */
    warning?: string;
}

/** The checked rules, in the order findings are listed. */
export const COVERAGE_RULE_IDS: readonly CoverageRuleId[] = ['cast-no-spot', 'cast-missing', 'move-not-set', '180-line', '30-degree', 'uncovered-lines', 'close-up-on-extra', 'face-in-close', 'night-sun'];

/** Checked rules a finding raises about ONE setup (the others are about a pair of setups). */
export const SINGLE_SETUP_RULE_IDS: readonly CoverageRuleId[] = ['uncovered-lines', 'close-up-on-extra', 'face-in-close', 'night-sun'];

/** t_15ae9f00: the cast checks (listed first: one of them stops the picture). Never marked "on purpose". */
export const CAST_RULE_IDS: readonly CastRuleId[] = ['cast-no-spot', 'cast-missing', 'move-not-set'];
export function isCastRuleId(id: string): id is CastRuleId {
    return (CAST_RULE_IDS as readonly string[]).includes(id);
}

/** t_15ae9f00: the cast lines' own sentences (each names the person / the move). THE text: the Film Rules line,
 *  the picture refusal and the AD all read these. */
export const CAST_RULE_WORDS = {
    noSpot: (name: string) => `${name} belongs to this scene but has no spot on the floor plan.`,
    notInCast: (name: string) => `${name} is in the script of this scene but not in its cast.`,
    /** `act` = the script's own words, e.g. "walks to the booth" / "sits". */
    moveNotSet: (name: string, act: string) => `${name} ${act} here, but no move is set.`,
    addToCast: (name: string) => `Add ${name} to the cast`,
    cannotMark: 'A cast line is a fact to fix, not a rule to break on purpose: fix the cast, the spot or the move instead.',
} as const;

export const FILM_RULES: Readonly<Record<FilmRuleId, FilmRule>> = {
    '180-line': {
        id: '180-line',
        code: 'S1',
        title: '180° line',
        group: 'between-shots',
        level: 'warn',
        checked: true,
        rule: 'Draw a line through the two people who talk or look at each other, and keep every camera on one side of it.',
        why: 'Cross the line and the two people swap sides of the frame on the cut: they seem to look the same way, and the audience loses who is where.',
        breakIt: 'Move the camera across the line during a shot, put a shot straight down the line or a cutaway in between, or let a character walk across it. Some directors cross it hard on purpose to show a relationship flip or confusion.',
        warning: 'These two setups cover the same lines from opposite sides of the line between the actors, so screen direction flips on the cut.',
    },
    '30-degree': {
        id: '30-degree',
        code: 'S3',
        title: '30° rule (jump cut)',
        group: 'between-shots',
        level: 'warn',
        checked: true,
        rule: 'When you cut between two shots of the same person, move the camera at least 30° around them or change the size clearly.',
        why: 'Two shots from almost the same place and size look like a mistake: the picture seems to jump, not cut.',
        breakIt: 'A clear size change straight in on the same axis (Wide to Close) is fine. Jump cuts on purpose are a style: Godard\'s Breathless uses them to make time feel restless.',
        warning: 'These two setups cut together at the same shot size from less than 30° apart, which reads as a jump cut.',
    },
    'uncovered-lines': {
        id: 'uncovered-lines',
        code: 'S10',
        title: 'Uncovered script',
        group: 'between-shots',
        level: 'warn',
        checked: true,
        rule: 'Every moment of the script that needs a picture is covered by at least one setup.',
        why: 'A line nobody filmed is a hole in the edit: the editor has nothing to cut to, and you find out when it\'s too late to shoot it.',
        breakIt: 'Voice-over and off-screen lines need no picture of their own, and some moments are meant to play over another shot. Mark those on purpose.',
        warning: 'Some script lines are not covered by any setup.',
    },
    'close-up-on-extra': {
        id: 'close-up-on-extra',
        code: 'C10',
        title: 'Close-ups need a featured performer',
        group: 'inside-frame',
        level: 'warn',
        checked: true,
        rule: 'Anyone who gets a Close or Extreme Close should be a featured performer, not one of the extras in a background group.',
        why: 'A close-up shows a face. An extra has no face of their own from take to take, so the person changes between shots. Featuring them gives them their own Story Bible card, look and spot, while their seat in the group stays where it was.',
        breakIt: 'A close on the crowd as texture (hands clapping, a sea of bows) shows nobody in particular. Mark it on purpose.',
        warning: 'Close-up on an extra — feature them first',
    },
    'face-in-close': {
        id: 'face-in-close',
        code: 'C11',
        title: 'Close shots see the face',
        group: 'inside-frame',
        level: 'warn',
        checked: true,
        rule: 'A medium shot of one person, or anything closer, should see their face: toward the camera, three-quarter, or at most profile.',
        why: 'The closer the shot, the more it is about the face. A close-up of the back of a head shows no performance, and the audience cannot read what the person feels.',
        breakIt: 'A back-of-head shot can build mystery or hold back a reveal, or play as an over-the-shoulder onto someone else. Mark it on purpose.',
        warning: 'This close shot sees the back of the person it is about',
    },
    'cast-no-spot': {
        id: 'cast-no-spot',
        code: 'P1',
        title: 'Everyone in the scene has a spot',
        group: 'inside-frame',
        level: 'warn',
        checked: true,
        rule: 'Everyone who belongs to the scene, extras included, stands somewhere on the floor plan, even when this shot does not see them.',
        why: 'A person with no spot is nowhere in the room: the picture is made without them, and they vanish between shots.',
        breakIt: 'Never on purpose: give them a spot (they can stand off frame), or take them out of the scene\'s cast. The picture waits until then.',
        warning: 'Someone in this scene has no spot on the floor plan, so the picture would be made without them.',
    },
    'cast-missing': {
        id: 'cast-missing',
        code: 'P2',
        title: 'Everyone the script names is in the cast',
        group: 'inside-frame',
        level: 'warn',
        checked: true,
        rule: 'Anyone the scene\'s script names belongs to the scene\'s cast.',
        why: 'A person missing from the cast is left out of the room, the shots and the pictures, even though the page says they are there.',
        breakIt: 'Never on purpose: add them back to the cast with one click.',
        warning: 'The script of this scene names someone who is not in its cast.',
    },
    'move-not-set': {
        id: 'move-not-set',
        code: 'P3',
        title: 'A move in the script has a move set',
        group: 'camera-moves',
        level: 'warn',
        checked: true,
        rule: 'When the script says someone walks, crosses, moves or sits, a shot covering that line shows the move.',
        why: 'With no move set, the person stays on their spot in every shot, and the picture never shows what the page says.',
        breakIt: 'This one only warns. Set the move in the Blocking, or let it happen off screen between shots.',
        warning: 'The script names a move here, but no move is set.',
    },
    'night-sun': {
        id: 'night-sun',
        code: 'L1',
        title: 'Night scene, night light',
        group: 'light',
        level: 'warn',
        checked: true,
        rule: 'When the scene heading says NIGHT, the light through the window is moonlight or street light, not sunlight.',
        why: 'The light tells the audience what time it is before anyone speaks: sun through the window makes a night scene look like day.',
        breakIt: 'A dream, a memory, or a city that never gets dark can keep the sun. Mark it on purpose.',
        warning: 'This scene is NIGHT but the window light is sunlight.',
    },
    triangle: {
        id: 'triangle',
        code: 'S14',
        title: 'Triangle principle',
        group: 'between-shots',
        level: 'note',
        checked: false,
        rule: 'For two people talking, the basic camera spots sit on a triangle on one side of the line: the Wide master at the tip, the two singles at the base.',
        why: 'It gives the editor a master and a matching pair of singles that always cut together, so the scene stays easy to follow.',
        breakIt: 'Leave the triangle when the staging moves or when you want a shot that feels off-balance. "Cover this scene" starts from the triangle; you can move any camera after.',
    },
    'closer-with-intensity': {
        id: 'closer-with-intensity',
        code: 'C9',
        title: 'Getting closer with intensity',
        group: 'inside-frame',
        level: 'note',
        checked: false,
        rule: 'Coverage usually tightens as a scene builds: Wide, then Medium, then Close.',
        why: 'Moving closer pulls the audience into the feeling as it grows; staying wide keeps them watching from a distance.',
        breakIt: 'Pull back wide at the peak to show someone alone, or start close to drop the audience into the middle of things. "Cover this scene" adds Closes on the later half of each speaker\'s lines.',
    },
};

/** The card for a rule id. Throws in plain words on an unknown rule (loud, never a blank card). */
export function filmRule(id: string): FilmRule {
    const r = (FILM_RULES as Record<string, FilmRule>)[id];
    if (!r) throw new Error(`There is no film rule "${id}". Known rules: ${Object.values(FILM_RULES).map((x) => x.title).join(', ')}.`);
    return r;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** A rule from an id, a plan code (S1) or words of its title ("180", "jump cut"). null = no match. */
export function findFilmRule(words: string): FilmRule | null {
    const w = String(words ?? '').trim();
    if (!w) return null;
    const all = Object.values(FILM_RULES);
    const exact = all.find((r) => r.id === w || r.code.toLowerCase() === w.toLowerCase());
    if (exact) return exact;
    const q = squash(w);
    if (!q) return null;
    const byTitle = all.filter((r) => squash(r.title) === q);
    if (byTitle.length === 1) return byTitle[0];
    const partial = all.filter((r) => squash(r.title).includes(q));
    return partial.length === 1 ? partial[0] : null;
}

/** Is this one of the rules the app checks? */
export function isCoverageRuleId(id: string): id is CoverageRuleId {
    return (COVERAGE_RULE_IDS as readonly string[]).includes(id);
}

/** The cards of one group, in table order. */
export function filmRulesIn(group: FilmRuleGroupId): FilmRule[] {
    return Object.values(FILM_RULES).filter((r) => r.group === group);
}
