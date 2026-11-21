/* ═══════════════════════════════════════════════════════════════
   montage.ts — v1.20 "A montage isn't a place" (Film Spell-Check)

   Alejandro (2026-10-12): a scene heading tells the crew WHERE to put the camera —
   a real place + time. "MONTAGE – THE EARTH CHANGES HANDS" is the title of a sequence,
   so every system downstream took "MONTAGE" for a location that doesn't exist.

   Real screenplay form (what we write back, with the writer's OK):

       BEGIN MONTAGE – THE EARTH CHANGES HANDS        ← action line, caps (the sequence's title)
       -- EXT. RENAISSANCE STREET – DAY               ← a scene heading per moment (shown with "--")
       Hermes snatches it from behind her back…
       -- EXT. SKY – DAY
       …
       END MONTAGE                                    ← action line, caps

   Pure functions only (no Slate, no store) so they're unit-tested. The writer always sees
   and can edit the proposal; nothing changes without their click.
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';
import { segmentIntoScenes } from '@/lib/screenplay-model';
import type { DeptBoard } from '@/lib/department-board';
import { slotKey, sceneOfKey, slotOfKey, lookAt, wear, splitScene } from '@/lib/department-board';
import { validateHeadingTimeOfDay } from '@/lib/film-spell-check';

/** A heading that names a SEQUENCE, not a place. */
const SEQUENCE_WORDS = /^\s*(?:BEGIN\s+)?(MONTAGE|SERIES\s+OF\s+SHOTS|QUICK\s+CUTS|QUICK\s+SERIES\s+OF\s+SHOTS)\b/i;
const BEGIN_RE = /^\s*BEGIN\s+(?:MONTAGE|SERIES\s+OF\s+SHOTS|QUICK\s+CUTS)\b/i;
const END_RE = /^\s*END\s+(?:OF\s+)?(?:MONTAGE|SERIES\s+OF\s+SHOTS|QUICK\s+CUTS)\b/i;

export function isSequenceHeading(text: string | null | undefined): boolean {
    return !!text && SEQUENCE_WORDS.test(text);
}
export const isMontageBegin = (text: string) => BEGIN_RE.test(text);
export const isMontageEnd = (text: string) => END_RE.test(text);
/** BEGIN/END MONTAGE lines are labels for the reader — never a shot. */
export const isMontageMarker = (l: Pick<ScreenplayLine, 'type' | 'text'>) =>
    l.type === 'action' && (isMontageBegin(l.text) || isMontageEnd(l.text));

/** The sequence's title from a heading like "MONTAGE - THE EARTH CHANGES HANDS". */
export function montageTitle(heading: string): string {
    return heading.replace(SEQUENCE_WORDS, '').replace(/^[\s:–—-]+/, '').trim();
}

export interface SequenceHeadingFinding {
    lineId: string;
    heading: string;
    title: string;
    /** the paragraph(s) under the heading, up to the next heading */
    body: ScreenplayLine[];
    message: string;
}

/** Film Spell-Check: a montage written as a scene heading. Free, instant, no AI. */
export function findSequenceHeadings(lines: ScreenplayLine[]): SequenceHeadingFinding[] {
    const out: SequenceHeadingFinding[] = [];
    lines.forEach((l, i) => {
        if (l.type !== 'scene-heading' || !isSequenceHeading(l.text)) return;
        const body: ScreenplayLine[] = [];
        for (let k = i + 1; k < lines.length && lines[k].type !== 'scene-heading'; k++) body.push(lines[k]);
        out.push({
            lineId: l.id, heading: l.text.trim(), title: montageTitle(l.text), body,
            message: 'A montage isn\u2019t a place. A scene heading tells the crew where to put the camera, so each moment of the montage needs its own location and time to be shot.',
        });
    });
    return out;
}

/** Which scene-heading lines are moments inside a BEGIN … END MONTAGE (shown as "-- " mini headings). */
export function montageMomentIds(lines: ScreenplayLine[]): Set<string> {
    const out = new Set<string>();
    let inside = false;
    for (const l of lines) {
        if (l.type === 'action' && isMontageBegin(l.text)) { inside = true; continue; }
        if (l.type === 'action' && isMontageEnd(l.text)) { inside = false; continue; }
        if (inside && l.type === 'scene-heading') out.add(l.id);
    }
    return out;
}

/* ─── The proposal the AI makes and the writer edits ─── */

export interface MontageMoment {
    /** a real place + time, e.g. "EXT. RENAISSANCE STREET - DAY" */
    heading: string;
    /** the writer's own words for this moment (verbatim sentences from the paragraph) */
    action: string;
    /** when the moment may not be a place (a change of look/medium), the AI asks instead of guessing */
    question?: string;
    /** shootable headings the writer can pick with one click (answers the question) */
    suggestions?: string[];
}
export interface MontageProposal { title: string; moments: MontageMoment[] }

const HEADING_PREFIX = /^(INT\.\/EXT\.|I\/E\.|INT\.|EXT\.)\s+/i;
const isHeadingForm = (h: string) => /^(INT\.|EXT\.|INT\.\/EXT\.|I\/E\.)\s+\S/i.test(h);

/** The PLACE part of a heading: "EXT. DIFFERENT CENTURY - DAY" → "DIFFERENT CENTURY". */
export function headingPlace(heading: string): string {
    return heading.replace(HEADING_PREFIX, '').replace(/\s+[-–—]\s+[^-–—]*$/, '').trim();
}

/* A place a location scout can't find. Free + deterministic, so the check never depends on
   whether the AI happened to notice ("a different century" — which one? where?). */
const VAGUE_PLACE = new RegExp([
    // "a different century", "another era", "some place", "various locations"
    '\\b(?:DIFFERENT|ANOTHER|OTHER|SOME|RANDOM|UNKNOWN|VARIOUS|SEVERAL|MANY)\\s+(?:CENTURY|CENTURIES|ERA|ERAS|AGE|AGES|TIME|TIMES|PERIOD|PERIODS|PLACE|PLACES|WORLD|WORLDS|LOCATION|LOCATIONS|DIMENSION|YEAR|DECADE|EPOCH)\\b',
    // the whole "place" is just a time word: "THE PAST", "THE FUTURE", "THROUGH TIME", "HISTORY"
    '^(?:THE\\s+)?(?:PAST|FUTURE|HISTORY|CENTURIES|TIME|THROUGH\\s+TIME|ACROSS\\s+TIME|THROUGH\\s+HISTORY|SPACE\\s+AND\\s+TIME|LIMBO)$',
    '^(?:SOMEWHERE|ANYWHERE|ELSEWHERE|NOWHERE|EVERYWHERE|VARIOUS|UNKNOWN)\\b',
    '\\bVARIOUS\\s+LOCATIONS?\\b', '\\bMONTAGE\\b',
].join('|'), 'i');

export function isVaguePlace(heading: string): boolean {
    const place = headingPlace(heading);
    return !!place && VAGUE_PLACE.test(place);
}

/** The question we ask when the AI didn't — in crew words, never alarming. */
export function vaguePlaceQuestion(heading: string): string {
    const place = headingPlace(heading).toLowerCase();
    return `"${place}" isn\u2019t a place a crew can find. Which one exactly — what place, and when — so it can be shot, dressed and scouted?`;
}

/** Clean an AI proposal: drop empties, strip a stray "--", force INT./EXT. form hints. */
export function cleanProposal(p: unknown, fallbackTitle: string): MontageProposal | null {
    const o = (p ?? {}) as { title?: unknown; moments?: unknown };
    if (!Array.isArray(o.moments)) return null;
    const cleanHeading = (s: unknown) => String(s ?? '').replace(/^\s*-+\s*/, '').replace(/\s+/g, ' ').trim().toUpperCase();
    const moments = o.moments
        .map((m) => (m ?? {}) as Record<string, unknown>)
        .map((m) => {
            const heading = cleanHeading(m.heading);
            const suggestions = Array.isArray(m.suggestions)
                ? [...new Set(m.suggestions.map(cleanHeading))]
                    // a pick must itself pass Film Spell-Check: a real place AND a time you can shoot (not "- TIMELESS")
                    .filter((s) => isHeadingForm(s) && s !== heading && !isVaguePlace(s) && validateHeadingTimeOfDay(s).ok).slice(0, 4)
                : [];
            return {
                heading,
                action: String(m.action ?? '').trim(),
                question: m.question ? String(m.question).trim() : undefined,
                ...(suggestions.length ? { suggestions } : {}),
            };
        })
        .filter((m) => m.heading && m.action)
        // safety net: a vague place ALWAYS gets a question, whatever the AI decided this run
        .map((m) => (isVaguePlace(m.heading) && !m.question ? { ...m, question: vaguePlaceQuestion(m.heading) } : m));
    if (!moments.length) return null;
    return { title: String(o.title ?? '').trim() || fallbackTitle, moments };
}

/** Indexes of moments whose place is vague and that have no picks to offer yet. */
export function momentsNeedingSuggestions(p: MontageProposal): number[] {
    return p.moments.flatMap((m, i) => (isVaguePlace(m.heading) && !m.suggestions?.length ? [i] : []));
}

/** Problems the writer should fix before accepting (shown in the dialog; Accept is disabled while any remain). */
export function proposalProblems(p: MontageProposal): string[] {
    const out: string[] = [];
    p.moments.forEach((m, i) => {
        if (!/^(INT\.|EXT\.|INT\.\/EXT\.|I\/E\.)\s+\S/i.test(m.heading)) out.push(`Moment ${i + 1}: the heading needs INT. or EXT. and a place.`);
        else if (isSequenceHeading(m.heading.replace(/^(INT\.|EXT\.|INT\.\/EXT\.|I\/E\.)\s+/i, ''))) out.push(`Moment ${i + 1}: "${m.heading}" is still not a place.`);
        else if (isVaguePlace(m.heading)) out.push(`Moment ${i + 1}: "${headingPlace(m.heading)}" isn\u2019t a place a crew can find yet — pick one or type it.`);
        if (!m.action.trim()) out.push(`Moment ${i + 1}: what happens there is empty.`);
    });
    return out;
}

/** The new script lines for an accepted proposal. Ids come from the caller (never reused by position). */
export function montageLines(p: MontageProposal, newId: () => string): ScreenplayLine[] {
    const dash = ' \u2013 ';
    const out: ScreenplayLine[] = [{ id: newId(), type: 'action', text: `BEGIN MONTAGE${p.title ? dash + p.title.toUpperCase() : ''}` }];
    for (const m of p.moments) {
        out.push({ id: newId(), type: 'scene-heading', text: m.heading });
        for (const para of m.action.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean)) out.push({ id: newId(), type: 'action', text: para });
    }
    out.push({ id: newId(), type: 'action', text: 'END MONTAGE' });
    return out;
}

/** Replace the montage heading + its paragraph(s) with the new lines. Pure: returns a new array. */
export function applyMontage(lines: ScreenplayLine[], headingLineId: string, newLines: ScreenplayLine[]): ScreenplayLine[] {
    const i = lines.findIndex((l) => l.id === headingLineId);
    if (i < 0) throw new Error('The montage heading is no longer in the script.');
    let end = i + 1;
    while (end < lines.length && lines[end].type !== 'scene-heading') end++;
    return [...lines.slice(0, i), ...newLines, ...lines.slice(end)];
}

/* ─── Keep the Bible's scene keys (sc1…scN) pointing at the same scenes ───
   Departments key looks by scene INDEX. Adding scenes shifts every later index, so a look
   worn in "Sc 8" would silently move to another scene. We map old keys → new keys by the
   id of each scene's heading line, and carry a montage split (a, b, c…) onto the moments. */

function segmentHeadingIds(lines: ScreenplayLine[]): string[] {
    return segmentIntoScenes(lines).map((sc) => {
        const h = [...sc.lines].reverse().find((l) => l.type === 'scene-heading' && /^(int\.|ext\.|int\.\/ext\.|i\/e\.|int |ext )/i.test(l.text.trim()));
        return h?.id ?? sc.lines[0]?.id ?? '';
    });
}

export interface SceneKeyRemap {
    /** old 'scN' → new 'scM' for scenes that still exist */
    map: Map<string, string>;
    /** new keys of the montage's moments, in order */
    momentKeys: string[];
    /** the old key the montage's lines used to be folded into (it had no place of its own) */
    hostKey?: string;
}

export function remapSceneKeys(before: ScreenplayLine[], after: ScreenplayLine[], momentHeadingIds: string[], montageBodyIds: string[]): SceneKeyRemap {
    const oldIds = segmentHeadingIds(before);
    const newIds = segmentHeadingIds(after);
    const map = new Map<string, string>();
    oldIds.forEach((id, i) => { const j = newIds.indexOf(id); if (id && j >= 0) map.set(`sc${i + 1}`, `sc${j + 1}`); });
    const momentKeys = momentHeadingIds.map((id) => newIds.indexOf(id)).filter((j) => j >= 0).map((j) => `sc${j + 1}`);
    // where the montage's paragraph lived before (folded into the next real scene)
    let hostKey: string | undefined;
    const segs = segmentIntoScenes(before);
    const body = new Set(montageBodyIds);
    const hostIdx = segs.findIndex((sc) => sc.lines.some((l) => l.id && body.has(l.id)));
    if (hostIdx >= 0) hostKey = `sc${hostIdx + 1}`;
    return { map, momentKeys, hostKey };
}

/** Apply a remap to one department board. Looks keep their scenes; a montage split on the host
    scene is handed to the moments (slot a → moment 1, b → 2 …; extra moments wear the last slot). */
export function remapBoard(b: DeptBoard, r: SceneKeyRemap): DeptBoard {
    // 1) hand the host's montage slots to the moments (before renaming keys)
    let board = b;
    const slotsOnHost = r.hostKey ? (board.splits?.[r.hostKey] ?? 0) : 0;
    const handOff: Array<{ colId: string; key: string }> = [];
    if (r.hostKey && slotsOnHost > 0 && r.momentKeys.length) {
        r.momentKeys.forEach((mk, i) => {
            const look = lookAt(board, slotKey(r.hostKey!, Math.min(i, slotsOnHost - 1)));
            if (look) handOff.push({ colId: look.id, key: mk });
        });
        board = splitScene(board, r.hostKey, 1); // the host scene goes back to one look (slot a's)
    }
    // 2) rename keys old → new (scenes that no longer exist keep their key: shown, never dropped)
    const rename = (k: string) => {
        const sc = sceneOfKey(k);
        const to = r.map.get(sc);
        if (!to) return k;
        const slot = slotOfKey(k);
        return slot === null ? to : slotKey(to, slot);
    };
    const columns = board.columns.map((c) => (c.kind !== 'look' ? c : { ...c, sceneIds: c.sceneIds.map(rename) }));
    const splits: Record<string, number> = {};
    for (const [k, n] of Object.entries(board.splits ?? {})) splits[rename(k)] = n;
    board = { ...board, columns, splits };
    // 3) moments wear the looks their slots wore
    for (const h of handOff) board = wear(board, h.colId, [h.key]); // wear() adds the key, keeps the look's other scenes
    return board;
}
