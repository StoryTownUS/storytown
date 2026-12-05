/* ═══════════════════════════════════════════════════════════════
   shot-agrees-words — DOES A SHOT AGREE WITH ITS WORDS? (checks A1 + A2, owner 2026-12-02; pure)
   A1  who the words name  ↔  who the camera sees at the START of the shot
   A2  a move may end on other people: said, never blocked
   THE one computation: the Storyboard card, the shot row, the "what just changed" lines (shot-agreement-news) and the
   AD's read-backs all read shotAgreement — never a second one. The comparison itself is made in the one reader (shot-read.ts readShotRow).
   "Named" = present on the shot's technical lines AND named there (a line of dialogue names its speaker). A line that
   names nobody present ("She waves her wand") = everyone present on it. Only people who are present on none of the
   lines are "extra": a listener in the frame of a dialogue shot is fine. The director's own cast on the shot counts:
   taken off = not named, added by hand = named (handAddedIds: the script read's own copy of the lines' people is not).
   Someone who comes in DURING the shot and is seen at its end or crossing the lens is not missing. Identity by id.
   ═══════════════════════════════════════════════════════════════ */
import type { BibleEntity, Framing, Project, ShotOnPurpose, ShotRow } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { readShotRow, type ShotRead } from '@/lib/shot-read';
import { framingLabel } from '@/lib/coverage/lining';
import { frameKey, onPurposeOf, sizeKey, type ShotFinding } from '@/lib/shot-on-purpose';
import { lengthsFinding, notPlacedWords, pictureState, previsFinding, type PrevisNow } from '@/lib/shot-picture-agreement';
import { DISTANCE_SIZES } from '@/lib/coverage/shot-size';

export type AgreementProject = Pick<Project, 'scenes' | 'bibleEntities' | 'shotRows'> & Partial<Pick<Project, 'coverage'>>;

export interface ShotAgreement {
    shotId: string;
    sceneId: string;
    /** Bible ids, words order: who the shot's words name. */
    wordsName: string[];
    /** Bible ids, centre of frame first: who the first frame sees. */
    cameraSees: string[];
    /** Seen, but on none of the shot's lines. */
    extra: string[];
    /** Named, but not in the first frame (someone who comes in DURING the shot is not missing — `moveEnds` has them). */
    missing: string[];
    /** Who the LAST frame sees — only when it differs from the first. */
    moveEnds?: string[];
    /** The director said this first frame is on purpose (the mark is for exactly this missing + extra): the warning is quiet. */
    onPurpose?: ShotOnPurpose;
    /** Walked in this shot by the director, but the script has them out of the room for all of it: the NAME of the shot it
     *  brings them in on / takes them out on (null = no shot holds that line). */
    walkedOff?: { id: string; comesIn?: string | null; goesOut?: string | null }[];
}

/** An ADAPTER over the one reader (lib/shot-read.ts).
 *  null = nothing to compare: no technical lines on the shot, no camera / nobody placed yet, or an insert of a thing. */
export function shotAgreement(p: AgreementProject, shotId: string | null | undefined, lines: readonly ScreenplayLine[]): ShotAgreement | null {
    const row = p.shotRows.find((r) => r.id === shotId);
    return row ? readShotRow(row, lines, p.bibleEntities, p).read.agreement : null;
}

export const disagrees = (a: ShotAgreement | null): boolean => !!a && (a.extra.length > 0 || a.missing.length > 0);

/** "Walt and June" / "Sal, Deke and Walt" / "nobody". */
export const peopleWords = (ids: readonly string[], entities: readonly Pick<BibleEntity, 'id' | 'name'>[]): string => {
    const n = ids.map((id) => entities.find((e) => e.id === id)?.name ?? 'someone');
    return !n.length ? 'nobody' : n.length === 1 ? n[0] : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
};

/** "Witch is walked in this shot, but in the script Witch comes in on 1C." null = no such walk. */
function walkedOffWords(a: ShotAgreement | null, entities: readonly Pick<BibleEntity, 'id' | 'name'>[]): string | null {
    const said = (a?.walkedOff ?? []).map((w) => {
        const who = peopleWords([w.id], entities), shot = w.comesIn ?? w.goesOut;
        return `${who} is walked in this shot, but in the script ${who} ${w.goesOut === undefined ? 'comes in' : 'goes out'} ${shot ? `on ${shot}` : w.goesOut === undefined ? 'later' : 'earlier'}.`;
    });
    return said.length ? said.join(' ') : null;
}

/** The orange line: the words against the first frame (A1), then a walk the script disagrees with. null = all agree. */
export function agreementWarning(a: ShotAgreement | null, entities: readonly Pick<BibleEntity, 'id' | 'name'>[]): string | null {
    return [firstFrameWarning(a, entities), walkedOffWords(a, entities)].filter(Boolean).join(' ') || null;
}

/** A1's one line, or null when the words and the first frame agree (or the director marked it "on purpose"). */
const firstFrameWarning = (a: ShotAgreement | null, entities: readonly Pick<BibleEntity, 'id' | 'name'>[]): string | null =>
    (a?.onPurpose ? null : firstFrameWords(a, entities));

function firstFrameWords(a: ShotAgreement | null, entities: readonly Pick<BibleEntity, 'id' | 'name'>[]): string | null {
    if (!a || !disagrees(a)) return null;
    const list = (ids: readonly string[]) => (ids.length ? ids.map((id) => peopleWords([id], entities)).join(', ') : 'nobody');
    return a.missing.length
        ? `The words name ${list(a.wordsName)}; the camera sees ${list(a.cameraSees)}.`
        : `The words name ${list(a.wordsName)}; the camera also sees ${list(a.extra)}.`;
}

/** Decision 1: the size the DIRECTOR set is kept; this is said when the camera measures another one. null = they match, the
 *  app chose the size, it is not a distance size (an insert), or nobody is in the first frame to measure to. */
export function sizeWarning(name: string, row: SizeRow, read: Pick<ShotRead, 'measuredSize' | 'start'> | null): string | null {
    const off = sizeOff(row, read);
    return off && !onPurposeOf(row, 'size', sizeKey(off.set, off.now)) ? sizeWords(name, off) : null;
}
type SizeRow = Pick<ShotRow, 'shotFraming' | 'cameraSetBy'> & Partial<Pick<ShotRow, 'agreementOnPurpose'>>;
function sizeOff(row: SizeRow, read: Pick<ShotRead, 'measuredSize' | 'start'> | null): { set: Framing; now: Framing } | null {
    const set = row.shotFraming, now = read?.measuredSize;
    return row.cameraSetBy !== 'user' || !set || !now || now === set || !DISTANCE_SIZES.includes(set) || !read.start?.seen.length ? null : { set, now };
}
function sizeWords(name: string, { set, now }: { set: Framing; now: Framing }): string {
    const label = framingLabel(now);
    return `${name} is set ${framingLabel(set)}; the camera now frames it as ${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}.`;
}

/** What lives outside the project: this shot's Muybridge lengths (seconds) and its picked previs take. */
export interface ShotOutside { clips?: readonly number[]; previs?: PrevisNow | null }
export interface ShotFindingRow { finding: ShotFinding; key: string; words: string; mark?: ShotOnPurpose }

/** THE list: a shot's warnings (A1, A2's size, A4–A6), each with its words and, when the director marked it "on purpose"
 *  (decision 10), the mark. */
export function shotFindings(name: string, row: ShotRow, read: ShotRead | null, entities: readonly Pick<BibleEntity, 'id' | 'name'>[], outside: ShotOutside = {}): ShotFindingRow[] {
    const a = read?.agreement ?? null, off = sizeOff(row, read), picture = pictureState(row, read, entities);
    const previs = previsFinding(picture, outside.previs), lengths = lengthsFinding(row, outside.clips ?? []);
    const out: Omit<ShotFindingRow, 'mark'>[] = [];
    if (a && disagrees(a)) out.push({ finding: 'first-frame', key: frameKey(a), words: firstFrameWords(a, entities)! });
    if (off) out.push({ finding: 'size', key: sizeKey(off.set, off.now), words: sizeWords(name, off) });
    if (picture?.state === 'changed') out.push({ finding: 'picture', key: picture.key, words: picture.words });
    if (previs) out.push({ finding: 'previs', ...previs });
    if (lengths) out.push({ finding: 'lengths', ...lengths });
    return out.map((f) => ({ ...f, mark: onPurposeOf(row, f.finding, f.key) }));
}

export interface ShotCheck { kind: ShotFinding | 'walk' | 'not-placed' | 'move-end'; check: 'A1' | 'A2' | 'A4' | 'A5' | 'A6'; words: string; mark?: ShotOnPurpose }
const CHECK_OF: Record<ShotFinding, ShotCheck['check']> = { 'first-frame': 'A1', size: 'A2', picture: 'A4', previs: 'A5', lengths: 'A6' };

/** The list + a walk the script disagrees with, + someone in the picture who is not placed (those two are facts: never markable). */
export function shotChecks(name: string, row: ShotRow, read: ShotRead | null, entities: readonly BibleEntity[], outside: ShotOutside = {}): ShotCheck[] {
    const walk = walkedOffWords(read?.agreement ?? null, entities), unplaced = notPlacedWords(read, entities);
    return [
        ...shotFindings(name, row, read, entities, outside).map((f): ShotCheck => ({ kind: f.finding, check: CHECK_OF[f.finding], words: f.words, mark: f.mark })),
        ...(walk ? [{ kind: 'walk', check: 'A1', words: walk } as const] : []),
        ...(unplaced ? [{ kind: 'not-placed', check: 'A1', words: unplaced } as const] : []),
    ];
}

/** Every open warning of a shot in plain words: shotChecks less what is on purpose. */
export function openFindingWords(name: string, row: ShotRow, read: ShotRead | null, entities: readonly BibleEntity[], outside: ShotOutside = {}, skip: readonly ShotFinding[] = []): string[] {
    return openChecks(name, row, read, entities, outside, skip).map((f) => f.words);
}
export function openChecks(name: string, row: ShotRow, read: ShotRead | null, entities: readonly BibleEntity[], outside: ShotOutside = {}, skip: readonly ShotFinding[] = []): ShotCheck[] {
    return shotChecks(name, row, read, entities, outside).filter((f) => !f.mark && !(skip as readonly string[]).includes(f.kind));
}

/** Step 7: what a shot's line may offer. ONE rule: the buttons, the actions' refusals and the AD read it.
 *  `aimAt` = whom the shot means and is in the room, when its camera sees nobody. */
export function shotFixes(read: ShotRead | null): { split: boolean; reframe: boolean; aimAt: string[]; atTheMove: boolean } {
    const a = read?.agreement;
    if (!read || !a) return { split: false, reframe: false, aimAt: [], atTheMove: false };
    const here = new Set(read.start?.inRoom ?? []);
    const pose = (f: ShotRead['start']) => f && JSON.stringify([f.camera.x, f.camera.y, f.camera.aim.x, f.camera.aim.y]);
    return {
        split: disagrees(a) && a.cameraSees.length > 0,
        reframe: a.missing.some((id) => here.has(id)),
        aimAt: disagrees(a) && !a.cameraSees.length ? read.meant.filter((id) => here.has(id)) : [],
        // the CAMERA moves (people walking past a still camera is no move to split at), from someone to someone else
        atTheMove: !!a.moveEnds?.length && a.cameraSees.length > 0 && !!read.end && pose(read.start) !== pose(read.end),
    };
}

/** A2's one line, or null when the shot ends on the people it starts on. */
export function moveEndWords(a: ShotAgreement | null, entities: readonly Pick<BibleEntity, 'id' | 'name'>[]): string | null {
    if (!a?.moveEnds) return null;
    const start = a.cameraSees.length > 3 ? String(a.cameraSees.length) : peopleWords(a.cameraSees, entities);
    return `Starts on ${start}, ends on ${peopleWords(a.moveEnds, entities)}.`;
}

/** What one change did, in plain words: who left / joined the first frame, and whether the words agree ([] = neither changed). */
export function agreementChange(name: string, before: ShotAgreement | null, after: ShotAgreement | null, entities: readonly Pick<BibleEntity, 'id' | 'name'>[]): string[] {
    if (!after) return [];
    const out: string[] = [];
    if (!before) {
        if (disagrees(after) && !after.onPurpose) out.push(`${name}: ${firstFrameWarning(after, entities)}`);
    } else {
        const same = (a: readonly string[], b: readonly string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
        const lost = before.cameraSees.filter((id) => !after.cameraSees.includes(id)), gained = after.cameraSees.filter((id) => !before.cameraSees.includes(id));
        if (lost.length) out.push(`${name}'s first frame no longer sees ${peopleWords(lost, entities)}.`);
        if (gained.length) out.push(`${name}'s first frame now ${disagrees(after) ? 'also ' : ''}sees ${peopleWords(gained, entities)}.`);
        const words = !same(before.wordsName, after.wordsName);
        const broke = (!!before.onPurpose && !after.onPurpose) || !same(before.extra, after.extra) || !same(before.missing, after.missing);
        if (disagrees(after) ? words || (broke && !out.length) : disagrees(before) && !out.length) {
            if (!after.onPurpose) out.push(disagrees(after) ? `${name}: ${firstFrameWarning(after, entities)}` : `${name}: the words and the first frame agree again.`);
        }
    }
    const walked = walkedOffWords(after, entities);
    if (walked && walked !== walkedOffWords(before, entities)) out.push(`${name}: ${walked}`);
    const ends = moveEndWords(after, entities);
    if (ends && ends !== moveEndWords(before, entities)) out.push(`${name}: ${ends}`);
    return out;
}

/** The "split" copy's own cast: what its camera really sees (the words and the camera stay as they are). The director
 *  chose them, so they are written as the director's own adds. */
export function splitCast(row: Pick<ShotRow, 'characterIds' | 'castExcludeIds' | 'castAddIds'>, a: ShotAgreement): Pick<ShotRow, 'characterIds' | 'castExcludeIds' | 'castAddIds'> {
    return {
        characterIds: [...new Set([...(row.characterIds ?? []).filter((id) => !a.missing.includes(id)), ...a.cameraSees])],
        castAddIds: [...new Set([...(row.castAddIds ?? []).filter((id) => !a.missing.includes(id)), ...a.cameraSees])],
        castExcludeIds: [...new Set([...(row.castExcludeIds ?? []).filter((id) => !a.cameraSees.includes(id)), ...a.missing])],
    };
}
