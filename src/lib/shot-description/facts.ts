/* ═══════════════════════════════════════════════════════════════
   Shot description — STEP 2a: the facts sheet (owner law 2026-10-30)
   ───────────────────────────────────────────────────────────────
   The last step before a Storyboard picture: crop background → WRITE THE SHOT
   DESCRIPTION → make the picture. Owner: "the same facts, written as a director
   would describe the frame". The Coverage words were right but read like a
   measurement sheet ("WALT is in the left third of the frame, facing the camera"),
   so the model drew five frozen people on marks (Maya test 1F, #43).

   This file only GATHERS the facts — pure, no React, no store, no AI. Every fact
   comes from an existing source:
     camera, who's in frame, frame side, facing, depth → Coverage placement parts
     each person's action                             → the screenplay's action lines
     where the screenplay puts them                    → script spots (scriptSpotsOf)
     the moment                                        → the shot's own script lines
     what's behind + light                             → the Coverage staging words
   Identity by id; array order means nothing.
   ═══════════════════════════════════════════════════════════════ */

import { roomThirdWords, type PlacementParts, type PlacedPerson } from '@/lib/coverage/placement-words';
import type { FacingDetail, LookSide } from '@/lib/coverage/geometry';
import type { FrameThird } from '@/lib/coverage/types';

export interface PersonFact {
    id: string;
    name: string;
    /** Step 4: absent = no Coverage blocking for this shot (the package's people) — no side / facing to check. */
    side?: FrameThird;
    layer?: PlacedPerson['layer'];
    facing?: FacingDetail;
    looks?: LookSide | null;
    distanceM?: number;
    /** The screenplay's sentences that name this person, word for word (their action). [] = the script says nothing. */
    actions: string[];
    /** Where the screenplay puts them, plain ("behind the long counter", "a stool"). */
    where?: string;
}

export interface ShotFacts {
    shotName: string;
    size: string;
    lensMm: number;
    distanceM: number | null;
    people: PersonFact[];
    /** The sides of the room behind them (Coverage words). */
    behind: string;
    /** Light words from the Coverage (sun through the windows, lamps…). */
    light: string;
    /** The script lines this shot covers (the moment), word for word. */
    moment: string;
    /** Bible names of people who are NOT in this frame — the paragraph must not bring them in. */
    notInFrame: string[];
    /** Shot plan Step 9: the room's things in frame, in thirds ("the window is in the left third of the frame"), left to right. */
    room?: string[];
    /** In the picture's cast with no Blocking spot: said without a place (their faces are sent), warned on the pay card, never a refusal. */
    castNotPlaced: string[];
    /** H-RUN-31: the shot card's own action, word for word (what the director wrote for THIS shot). */
    shotAction?: string;
    /** H-RUN-31: the scene's time of day from its heading ("NIGHT"); '' = not said. */
    time?: string;
    /** Step 4: the shot package as plain lines (lib/shot-package `packageSheet`: place, who is in the room, props, the
     *  shot card). In the facts → a changed package makes the paragraph stale. */
    package?: string[];
}

/** Daylight words — dropped from the light at night (H-RUN-31: "warm hard sunlight" in a NIGHT scene). */
const DAYLIGHT = /\b(sun|sunlight|sunshine|daylight|sunny)\b/i;
export const isNight = (time: string | undefined) => /\b(night|midnight|evening|dusk)\b/i.test(time ?? '');
/** shot-agrees-words: is this SCENE at night? Its heading's time ("INT. NIGHT CLUB - DAY" is day), else its saved time. */
export function isNightScene(scene: { heading?: string | null; timeOfDay?: string } | null | undefined): boolean {
    const parts = (scene?.heading ?? '').split(/\s[-–—]+\s/);
    return isNight(parts.length > 1 ? parts.slice(1).join(' ') : scene?.timeOfDay);
}

/** One fixed sentence (code, not the writer): the set is the background picture's. */
export const KEEP_SET_LINE =
    'The place is exactly the one in the background picture: keep its layout, furniture, colours, signs, menu boards and lettering as they are.';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The name as a whole word, any case. */
export function nameRe(name: string): RegExp {
    return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name.trim())}(?![\\p{L}\\p{N}])`, 'iu');
}

/** Sentences (screenplay action lines split on . ! ?). */
export function sentences(text: string): string[] {
    return text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
}

/** The screenplay sentences that name this person — their action, word for word. */
export function actionsOf(name: string, actionLines: readonly string[]): string[] {
    const re = nameRe(name);
    const out: string[] = [];
    for (const line of actionLines) for (const s of sentences(line)) if (re.test(s) && !out.includes(s)) out.push(s);
    return out;
}

/** A sentence whose subject is a pronoun ("He steps in…", "Her hands shake.") — it names no one by name. */
const PRONOUN_SUBJECT = /^(he|she|his|her)\b/i;

export type ActionLine = string | { text: string; /** names PRESENT on this (tech) line */ present?: readonly string[] };
export interface ActionPerson { name: string; /** a group card (ORCHESTRA) — never the "he/she" of a sentence */ isGroup?: boolean }

/**
 * KR4-3 (Klotho rerun 4): each person's screenplay sentences, with "He…/She…" sentences given to their SUBJECT —
 * never to someone the sentence only names as its object ("He … looks at his orchestra." is not ORCHESTRA's action).
 * The subject = the one non-group person PRESENT on that line, else the nearest non-group person named in the
 * previous sentences (`before` = the scene's lines before these), else the only non-group person in `people`.
 * Unresolved → nobody (no false "Missing"). `people` = everyone known (all characters, groups flagged). Keyed by
 * lower-case name. Pure.
 */
export function actionsByName(lines: readonly ActionLine[], people: readonly ActionPerson[], before: readonly string[] = []): Map<string, string[]> {
    const key = (n: string) => n.trim().toLowerCase();
    const out = new Map<string, string[]>(people.map((p) => [key(p.name), []]));
    const solo = people.filter((p) => !p.isGroup);
    let last: string | null = null;
    const named = (s: string) => people
        .map((p) => ({ p, at: s.search(nameRe(p.name)) })).filter((x) => x.at >= 0)
        .sort((a, b) => a.at - b.at).map((x) => x.p);
    const track = (s: string) => { const first = named(s).find((p) => !p.isGroup); if (first) last = first.name; };
    for (const l of before) for (const s of sentences(l)) if (!PRONOUN_SUBJECT.test(s)) track(s);
    for (const l of lines) {
        const text = typeof l === 'string' ? l : l.text;
        const present = new Set((typeof l === 'string' ? [] : l.present ?? []).map(key));
        const presentSolo = solo.filter((p) => present.has(key(p.name)));
        for (const s of sentences(text)) {
            let to: string[];
            if (PRONOUN_SUBJECT.test(s)) {
                const subject = presentSolo.length === 1 ? presentSolo[0].name : last ?? (solo.length === 1 ? solo[0].name : null);
                to = subject ? [subject] : [];
            } else {
                to = named(s).map((p) => p.name);
                track(s);
            }
            for (const n of to) { const a = out.get(key(n)); if (a && !a.includes(s)) a.push(s); }
        }
    }
    return out;
}

/** Light sentences from the Coverage staging words (the only light source the shot has). */
export function lightSentences(staging: string): string {
    return sentences(staging.replace(/^Staging:\s*/, ''))
        .filter((s) => /\b(light|sunlight|sun|lamps?|glow|shadow)\b/i.test(s))
        .join(' ');
}

export function buildShotFacts(input: {
    shotName: string;
    parts: PlacementParts;
    /** The Coverage staging text (for the light words). */
    stagingText: string;
    /** The scene's screenplay ACTION lines, in script order. */
    sceneActionLines: readonly string[];
    /** The shot's own script lines joined (the moment). */
    moment: string;
    /** Script spots by person id (scriptSpotsOf). */
    scriptWhere?: ReadonlyMap<string, string>;
    /** Every character name in the Bible (to know who is NOT in frame). */
    allCharacterNames?: readonly string[];
    /** Cast members for this shot (id + name) — used to find who's missing from blocking. */
    shotCastNames?: { id: string; name: string }[];
    /** KR4-3: names of group cards (ORCHESTRA) — never the subject of a "He…/She…" sentence. */
    groupNames?: readonly string[];
    /** H-RUN-31: the card's own action and the scene's time of day. */
    shotAction?: string;
    time?: string;
}): ShotFacts {
    const { parts } = input;
    const placed = [...parts.foreground, ...parts.middle, ...parts.background.people];
    // KR4-3: "He…" goes to its subject, never to a group named as the object
    const groups = new Set((input.groupNames ?? []).map((n) => n.trim().toLowerCase()));
    const known = [...new Set([...placed.map((p) => p.name), ...(input.allCharacterNames ?? []), ...(input.groupNames ?? [])])];
    const byName = actionsByName(input.sceneActionLines, known.map((name) => ({ name, isGroup: groups.has(name.trim().toLowerCase()) })));
    const people: PersonFact[] = placed
        .map((p) => ({
            id: p.id,
            name: p.name,
            side: p.third,
            layer: p.layer,
            facing: p.facing,
            looks: p.looks,
            distanceM: Math.round(p.distanceM * 10) / 10,
            actions: byName.get(p.name.trim().toLowerCase()) ?? [],
            ...(input.scriptWhere?.get(p.id) ? { where: input.scriptWhere.get(p.id) } : {}),
        }))
        // stable order: left → right, then name (array position never carries meaning)
        .sort((a, b) => sideRank(a.side!) - sideRank(b.side!) || a.name.localeCompare(b.name));
    const inFrame = new Set(people.map((p) => p.name.trim().toLowerCase()));
    const notInFrame = (input.allCharacterNames ?? [])
        .filter((n) => n.trim() && !inFrame.has(n.trim().toLowerCase()));
    // Cast members not placed in blocking: compare by id first, fall back to name only if ids missing
    const placedIds = new Set(placed.map((p) => p.id));
    const castNotPlaced: string[] = [];
    if (input.shotCastNames) {
        for (const cast of input.shotCastNames) {
            if (!placedIds.has(cast.id)) {
                castNotPlaced.push(cast.name);
            }
        }
    }
    return {
        shotName: input.shotName,
        size: parts.size,
        lensMm: parts.lensMm,
        distanceM: parts.distanceM,
        people,
        behind: parts.background.text,
        light: isNight(input.time)
            ? sentences(lightSentences(input.stagingText)).filter((s) => !DAYLIGHT.test(s)).join(' ')
            : lightSentences(input.stagingText),
        moment: input.moment.trim(),
        notInFrame: [...new Set(notInFrame)],
        castNotPlaced,
        ...(parts.room?.length ? { room: parts.room.map(roomThirdWords) } : {}),
        ...(input.shotAction?.trim() ? { shotAction: input.shotAction.trim() } : {}),
        ...(input.time?.trim() ? { time: input.time.trim().toUpperCase() } : {}),
    };
}

function sideRank(s: FrameThird): number { return s === 'left' ? 0 : s === 'centre' ? 1 : 2; }

/** Who the paragraph must not bring in (someone with no Blocking spot IS in the picture). */
export const notInFrameNames = (f: ShotFacts): string[] => f.notInFrame.filter((n) => !f.castNotPlaced.includes(n));

/** Is a saved paragraph written from these facts? The director's OWN paragraph from before the room was said still counts. */
export const writtenFrom = (d: { factsHash: string; editedByUser?: boolean }, f: ShotFacts): boolean =>
    d.factsHash === factsHash(f) || (!!d.editedByUser && d.factsHash === factsHash({ ...f, room: undefined }));

/** Stable fingerprint of the facts: the description is out of date when this changes. */
export function factsHash(f: ShotFacts): string {
    const json = JSON.stringify(f);
    let h = 5381;
    for (let i = 0; i < json.length; i++) h = ((h << 5) + h + json.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
}

const FACING_PLAIN: Record<FacingDetail, (l: LookSide | null) => string> = {
    'toward': () => 'faces the camera',
    'three-quarter-toward': (l) => `three-quarter toward the camera, looking ${l ? `frame-${l}` : 'past it'}`,
    'profile': (l) => `in profile, looking ${l ? `frame-${l}` : 'across'}`,
    'three-quarter-away': (l) => `three-quarter away from the camera, looking ${l ? `frame-${l}` : 'away'}`,
    'away': () => 'back to the camera',
};

/** Distance as a director says it (owner 2026-10-31: keep the sense of distance, never "6.26 metres").
 *  Measured from the camera to the nearest person in frame. */
export function distanceWords(m: number): string {
    if (m < 1) return 'right up close, within arm\'s reach of the nearest person';
    if (m < 2) return 'close in, a step or two from the nearest person';
    if (m < 3.5) return 'a few steps back from the nearest person';
    if (m < 7) return 'well back, across part of the room from the nearest person';
    return 'far back, from the other end of the room';
}

/** The sheet the writer reads (plain, one fact per line). */
export function factsSheet(f: ShotFacts): string {
    const out: string[] = [
        `Shot ${f.shotName}: ${f.size}${f.lensMm ? `, ${f.lensMm}mm lens` : ''}${f.distanceM != null ? `, camera ${distanceWords(f.distanceM)}` : ''}.`,
        'People in frame (left to right):',
    ];
    for (const p of f.people) {
        const place = p.side && p.facing
            ? `${p.side === 'centre' ? 'centre' : p.side} of frame, ${p.layer === 'foreground' ? 'foreground' : p.layer === 'background' ? 'background' : 'middle ground'}, ${FACING_PLAIN[p.facing](p.looks ?? null)}.`
            : 'no blocking yet: place them where the action puts them.';
        out.push(`- ${p.name}: ${place}`
            + (p.where ? ` Screenplay places them: ${p.where}.` : '')
            + (p.actions.length ? ` Screenplay action: ${p.actions.join(' ')}` : ' Screenplay action: none written.'));
    }
    for (const n of f.castNotPlaced) out.push(`- ${n}: no blocking yet: place them where the action puts them.`);
    // H-RUN-31: the card's own action leads (it is what THIS shot shows); the script moment is background.
    if (f.shotAction) out.push(`This shot shows (the director's words on the card): ${f.shotAction}`);
    if (f.moment) out.push(`The moment (script): ${f.moment}`);
    if (f.time) out.push(`Time of day: ${f.time}${isNight(f.time) ? ' — it is night: no daylight or sunlight anywhere in the frame.' : '.'}`);
    if (f.behind) out.push(`Behind them: ${f.behind}`);
    if (f.room?.length) out.push(`The room in frame: ${f.room.join('; ')}.`);
    if (f.light) out.push(`Light: ${f.light}`);
    for (const line of f.package ?? []) out.push(line);
    const notHere = notInFrameNames(f);
    if (notHere.length) out.push(`NOT in this frame (never mention): ${notHere.join(', ')}.`);
    return out.join('\n');
}
