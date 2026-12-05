/* ═══════════════════════════════════════════════════════════════
   shot-read.ts — WHO IS IN THIS SHOT. The one reader (owner 2026-12-02, shot plan Step 2, §2.4). PURE, writes nothing.

   readShot(project, shotId, screenplayLines) → what the words say, what the first and last frame see, who is in the shot,
   who goes into the picture, and whether words and camera agree.
   The shot row, the card's Cast, the picture's people and the orange line all read THIS:
     shotCast (shot-bible-context) and shotAgreement (shot-agreement) keep their names and shapes and only pass it on.
   The lens is measured by coverage/prompt-bridge (shotPeople / shotInFrame); nobody else may ask it about a shot
   (LOCKS "ONE READER FOR WHO IS IN A SHOT"). Identity by id.
   ═══════════════════════════════════════════════════════════════ */
import type { BibleEntity, Framing, Project, Scene, ShotRow, TechLine } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { ShotAgreement } from '@/lib/shot-agreement';
import type { ShotCast, ShotCastProject } from '@/lib/shot-bible-context';
import { frameReadOf, measuredOf, shotInFrame, shotPeople, type FrameRead } from '@/lib/coverage/prompt-bridge';
import { marginLineWords } from '@/lib/coverage/margin-rows';
import { sizeInfo } from '@/lib/coverage/lining';
import { shotListNames } from '@/lib/coverage/shot-truth';
import { sizeInShot } from '@/lib/coverage/shot-size';
import { castOfLines, handAddedIds, techLinesOfShot, wordsOfLines } from '@/lib/technical-script/tech-lines';
import { mentions } from '@/lib/character-breakdown';
import { voiceOnlyIds } from '@/lib/character-kind';
import { frameKey, onPurposeOf } from '@/lib/shot-on-purpose';
import { castIngredientId, isIngredientOn } from '@/lib/shot-ingredient-ids';

export type { FrameRead } from '@/lib/coverage/prompt-bridge';

export interface ShotRead {
    shotId: string;
    sceneId: string;
    /** The shot's margin line; null = no camera yet. */
    lineId: string | null;
    words: {
        text: string;
        from: 'tech-lines' | 'card' | 'script';
        /** In the room per the words. */
        present: string[];
        /** Whom the words are about: named on the lines + added by the director − taken off. */
        named: string[];
        speakers: string[];
    };
    /** Whom this shot must hold: who the director picked for its camera (`subjectsByHand`), else words.named. */
    meant: string[];
    /** false = no camera yet: the cast is the words' people and the row says "from the script". */
    byCamera: boolean;
    /** The first frame; null = no camera yet. */
    start: FrameRead | null;
    /** The last frame; null = nothing moves. (A shot with no technical lines reads its first frame only, as before.) */
    end: FrameRead | null;
    during: { comesIn: string[]; goesOut: string[]; walks: string[]; cameraMoves: boolean };
    /** IN THE SHOT: first frame, last frame, or crossing the lens; + the director's adds − taken off. Bible order. */
    cast: string[];
    /** Of `cast`, who is there at frame one (the row's "First frame:"); no camera yet = the words' people. */
    firstFrame: string[];
    /** The scene's people who are in none of it (the row's "Off frame:"); someone out of the room is not off frame. */
    offFrame: string[];
    /** cast − ingredients switched off (a video's people). */
    ingredients: string[];
    /** The START PICTURE's people (Step 1's rule): the first frame's + the director's adds − off. Faces sent, names said. */
    picture: string[];
    /** The size the camera measures at the first frame; null = can't know. */
    measuredSize: Framing | null;
    /** A1 + A2. Steps 3–9 grow it into a list of findings with fixes (plan §2.7). */
    agreement: ShotAgreement | null;
}

export type ShotReadProject = Pick<Project, 'scenes' | 'bibleEntities' | 'shotRows'> & Partial<Pick<Project, 'coverage'>>;

/** The row fields the reader looks at (callers may hold a row that is not saved yet). */
export type ShotReadRow = Pick<ShotRow, 'characterIds' | 'locationId' | 'propIds' | 'castExcludeIds' | 'scriptSpans' | 'sourceLineIds' | 'action' | 'prompt'>
    & Partial<Pick<ShotRow, 'id' | 'sceneId' | 'techLineId' | 'techLineIds' | 'castAddIds' | 'shotFraming' | 'ingredientsOff' | 'agreementOnPurpose'>>;

/** The script lines a shot covers: its exact-word links (v1.9), else the older line ids it was made from. */
export function lineIdsOfShot(shot: Pick<ShotRow, 'scriptSpans' | 'sourceLineIds'>): string[] {
    const fromSpans = (shot.scriptSpans ?? []).map((sp) => sp.lineId);
    return fromSpans.length ? fromSpans : (shot.sourceLineIds ?? []);
}

/** v1.19 The script's own words for a shot, right now — the source the "Used for the picture"
    tab compares the description box against. Same line coverage as shotCast()/lineIdsOfShot();
    joined with a space so multi-line coverage reads as one sentence. Empty when unlinked. */
export function shotScriptText(
    shot: Pick<ShotRow, 'scriptSpans' | 'sourceLineIds'>,
    lines: ScreenplayLine[],
): string {
    const covered = new Set(lineIdsOfShot(shot));
    if (!covered.size) return '';
    return lines.filter((l) => l.id && covered.has(l.id)).map((l) => l.text.trim()).filter(Boolean).join(' ');
}

/** The shot's own words, for its row: its technical lines, else its margin line, else the script lines it was made from. '' = none. */
export function shotLineWords(
    shot: Pick<ShotRow, 'techLineId' | 'techLineIds' | 'scriptSpans' | 'sourceLineIds'>,
    techLines: readonly TechLine[] | undefined, margin: Parameters<typeof marginLineWords>[0] | undefined, lines: readonly ScreenplayLine[],
): string {
    const ids = lineIdsOfShot(shot);
    return wordsOfLines(techLinesOfShot(shot, techLines ?? []).filter((t) => t.kind !== 'divider'))
        || (margin ? marginLineWords(margin, lines, Infinity) : '')
        || (shot.scriptSpans ?? []).filter((s) => !['character', 'transition', 'scene-heading'].includes(lines.find((l) => l.id === s.lineId)?.type ?? '')).map((s) => s.quote.trim()).join(' ')
        || (ids.length ? marginLineWords({ start: { lineId: ids[0], sentenceIndex: 0 }, end: { lineId: ids[ids.length - 1], sentenceIndex: 1e6 } }, lines, Infinity) : '');
}

/** "Named" on one line: present AND named there (dialogue names its speaker); a line naming nobody present = everyone on it. */
function named(tl: TechLine, people: ReadonlyMap<string, BibleEntity>): string[] {
    const here = castOfLines([tl]).filter((id) => people.has(id));
    const said = here.filter((id) => id === tl.speaker || (tl.kind !== 'dialogue' && mentions(tl.text, people.get(id)!.name)));
    return said.length ? said : here;
}

/** The one computation, for a row in hand: the read, and its shotCast shape. Callers outside: readShot / shotCast / shotAgreement. */
export function readShotRow(
    shot: ShotReadRow,
    lines: readonly ScreenplayLine[],
    entities: readonly BibleEntity[],
    project?: ShotCastProject,
): { read: Omit<ShotRead, 'measuredSize'>; cast: ShotCast } {
    const byId = new Map(entities.map((e) => [e.id, e]));
    const isChar = (id: string) => byId.get(id)?.type === 'character';
    const out = new Set(shot.castExcludeIds ?? []);
    const adds = new Set(shot.castAddIds ?? []);

    // ── the words ──
    // Step 4b (owner 2026-11-16, Josh-in-the-photo): a shot on TECH LINES takes its people from the lines' presence —
    // present (+ the speaker unless 'voice'); photo / mentioned / memory / voice are never cast, not even as a hand link.
    // Names in the words are only the fallback for a shot with no tech lines.
    const tls = techLinesOfShot(shot, project?.scenes?.find((s) => s.id === shot.sceneId)?.techLines ?? []).filter((t) => t.kind !== 'divider');
    const onLines = tls.length > 0;
    const lineCast = onLines ? castOfLines(tls) : [];
    const notHere = new Set(tls.flatMap((t) => Object.entries(t.presence).filter(([, st]) => st !== 'present').map(([id]) => id)));
    for (const id of lineCast) notHere.delete(id);
    // the lines' people are written into characterIds by the script read: no hand link (a crowd has no mark a camera could see: it stays)
    const crowd = (shot.characterIds ?? []).filter((id) => byId.get(id)?.isGroup && lineCast.includes(id));
    const byHand = handAddedIds(shot, tls);
    // ✕ wins over a hand add (a shot with no technical lines keeps its old hand links as they were saved)
    const takenOff = (id: string) => out.has(id) && isChar(id) && (onLines || adds.has(id));
    const linked = [...new Set([...byHand, ...crowd].filter((id) => !takenOff(id))), ...(shot.locationId ? [shot.locationId] : []), ...(shot.propIds ?? [])];
    const shotText = `${shot.action ?? ''} ${shot.prompt ?? ''}`;
    const covered = new Set(lineIdsOfShot(shot));
    const scriptText = lines.filter((l) => l.id && covered.has(l.id)).map((l) => l.text).join('\n');
    const fromScript: string[] = [];
    for (const e of entities) {
        if (e.type === 'lora' || !e.name?.trim() || linked.includes(e.id)) continue;
        const at = new RegExp(`@${e.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(shotText);
        const isNamed = e.type === 'character' && !e.isGroup && (onLines ? lineCast.includes(e.id) : mentions(scriptText, e.name));
        if ((at && !(isChar(e.id) && notHere.has(e.id))) || isNamed) fromScript.push(e.id);
    }

    // ── the camera ──
    const inProject = project ? { ...project, bibleEntities: entities } : undefined;
    const who = onLines && inProject && shot.id ? shotPeople(inProject, shot.id, lines, entities.filter((e) => e.type === 'character')) : null;
    const still = !who && inProject && shot.id ? shotInFrame(inProject, shot.id, lines) : null;
    const start = who ? who.start : still ? frameReadOf(still, (ids) => ids.filter(isChar)) : null;
    const during = { comesIn: who?.comesIn ?? [], goesOut: who?.goesOut ?? [], walks: who?.walks ?? [], cameraMoves: who?.cameraMoves ?? false };
    const sceneId = who?.sceneId ?? still?.sceneId ?? shot.sceneId;

    // ── who is in it ──
    const want = new Set([...linked, ...fromScript.filter((id) => !out.has(id) && !(start && isChar(id)))]);
    if (start) for (const id of start.seen) if (isChar(id) && !out.has(id) && !notHere.has(id)) want.add(id);
    // KLOTHO-A: THE voice-only rule — a narrator / V.O. is never in frame, whatever the blocking or a hand link says
    const offScreen = voiceOnlyIds(entities, project?.scenes);
    for (const id of offScreen) want.delete(id);
    const all = entities.filter((e) => want.has(e.id)).map((e) => e.id);
    const inFrame = all.filter(isChar);
    const inFrameSet = new Set(inFrame);
    const here = (id: string) => isChar(id) && !out.has(id) && !notHere.has(id) && !offScreen.has(id);
    const seenLater = new Set((who?.inShot ?? []).filter(here));
    const inShot = entities.filter((e) => inFrameSet.has(e.id) || seenLater.has(e.id)).map((e) => e.id);
    const inShotSet = new Set(inShot);
    const firstFrame = who ? inFrame.filter((id) => who.start.seen.includes(id) || byId.get(id)?.isGroup) : inFrame;
    const edgeSet = new Set(start?.edge ?? []);
    // the scene's people: its Bible tags + everyone placed in its Blocking (extras count — owner 10-30)
    const scene = sceneId ? project?.scenes?.find((s) => s.id === sceneId) : undefined;
    const inScene = new Set([...(scene?.characterIds ?? []), ...Object.keys((sceneId && project?.coverage?.[sceneId]?.actorPositions) || {})]);
    for (const id of who?.start.away ?? still?.away ?? []) inScene.delete(id);   // shot-agrees-words: not in the room = not "Off frame" either
    // AD-FIX F4 (KR-15): a voice / off-screen person is "Off frame" only on shots whose lines carry them (his cue),
    // never on every shot of the scene. A shot with no tech lines keeps the scene's list (nothing to go on).
    const onTheseLines = new Set(tls.flatMap((t) => [...Object.keys(t.presence), ...(t.speaker ? [t.speaker] : [])]));
    const offFrame = entities.filter((e) => e.type === 'character' && inScene.has(e.id) && !inShotSet.has(e.id)
        && (!onLines || !offScreen.has(e.id) || onTheseLines.has(e.id))).map((e) => e.id);

    // ── do the words and the first frame agree? (groups and voices are never compared) ──
    const people = new Map(entities.filter((e) => e.type === 'character' && !e.isGroup && !offScreen.has(e.id)).map((e) => [e.id, e]));
    const addedPeople = byHand.filter((id) => people.has(id));
    const wordsName = onLines
        ? [...new Set([...tls.flatMap((t) => named(t, people)), ...addedPeople])].filter((id) => !out.has(id))
        : entities.filter((e) => people.has(e.id) && (linked.includes(e.id) || (fromScript.includes(e.id) && !out.has(e.id)))).map((e) => e.id);
    let agreement: ShotAgreement | null = null;
    if (who && shot.id && !sizeInfo(shot.shotFraming).needsObject) {
        const cameraSees = who.start.seen.filter((id) => people.has(id));
        const end = (who.end ?? who.start).seen.filter((id) => people.has(id));
        const present = new Set([...lineCast, ...addedPeople]);
        const comesInSeen = new Set(who.comesIn.filter((id) => who.inShot.includes(id)));
        const off = who.walkedOff.filter((w) => people.has(w.id));
        const names = off.length ? shotListNames([...(project?.scenes ?? [])] as Scene[], [...(project?.shotRows ?? [])], [...lines]) : null;
        const same = end.length === cameraSees.length && end.every((id) => cameraSees.includes(id));
        agreement = {
            shotId: shot.id, sceneId: who.sceneId, wordsName, cameraSees,
            // a background extra the director put in the room is not a disagreement
            extra: cameraSees.filter((id) => !present.has(id) && people.get(id)?.castTier !== 'background'),
            missing: wordsName.filter((id) => !cameraSees.includes(id) && !comesInSeen.has(id)),
            ...(same ? {} : { moveEnds: end }),
            ...(off.length ? { walkedOff: off.map((w) => ({ id: w.id, [w.goes === 'in' ? 'comesIn' : 'goesOut']: (w.shotId && names?.get(w.shotId)) || null })) } : {}),
        };
        const mark = onPurposeOf(shot, 'first-frame', frameKey(agreement));
        if (mark) agreement.onPurpose = mark;
    }

    const lineId = who?.lineId ?? still?.lineId ?? null;
    const myCov = sceneId ? project?.coverage?.[sceneId] : undefined;
    const setupId = myCov?.lines.find((l) => l.id === lineId || (!lineId && !!shot.id && l.shotId === shot.id))?.setupId;
    const mySetup = myCov?.setups.find((s) => s.id === setupId);
    const meant = mySetup?.subjectsByHand ? mySetup.subjectIds.filter((id) => byId.has(id)) : wordsName;

    const on = (id: string) => isIngredientOn(shot, castIngredientId(id));
    return {
        read: {
            shotId: shot.id ?? '', sceneId: sceneId ?? '', lineId,
            words: {
                text: onLines ? wordsOfLines(tls) : shot.action?.trim() || shotScriptText(shot, lines as ScreenplayLine[]),
                from: onLines ? 'tech-lines' : shot.action?.trim() ? 'card' : 'script',
                present: onLines ? lineCast : fromScript.filter(isChar),
                named: wordsName,
                speakers: [...new Set(tls.flatMap((t) => (t.kind === 'dialogue' && t.speaker ? [t.speaker] : [])))],
            },
            meant, byCamera: !!start, start, end: who?.end ?? null, during,
            cast: inShot, firstFrame, offFrame, ingredients: inShot.filter(on), picture: inFrame.filter(on), agreement,
        },
        cast: {
            linked, fromScript, all, byCamera: !!start, inFrame, edge: inFrame.filter((id) => edgeSet.has(id)), offFrame, onLines, firstFrame, inShot,
            comesIn: during.comesIn.filter((id) => inShotSet.has(id)), goesOut: during.goesOut.filter((id) => inShotSet.has(id)),
        },
    };
}

/** Everything about who is in ONE saved shot. null = no such shot. */
export function readShot(project: ShotReadProject, shotId: string | null | undefined, screenplayLines: readonly ScreenplayLine[]): ShotRead | null {
    const row = shotId ? project.shotRows.find((r) => r.id === shotId) : undefined;
    if (!row) return null;
    const { read } = readShotRow(row, screenplayLines, project.bibleEntities, project);
    return { ...read, measuredSize: measuredOf(project, row.id, screenplayLines, sizeInShot)?.framing ?? null };
}

/** The off-screen people (voice, photo, only mentioned) a scene's cast or technical lines name, Bible order. */
export function sceneVoiceIds(project: Pick<Project, 'scenes' | 'bibleEntities'>, sceneId: string): string[] {
    const scene = project.scenes.find((s) => s.id === sceneId);
    if (!scene) return [];
    const here = new Set([...(scene.characterIds ?? []), ...(scene.techLines ?? []).flatMap((t) => [...Object.keys(t.presence ?? {}), ...(t.speaker ? [t.speaker] : [])])]);
    const voices = voiceOnlyIds(project.bibleEntities, project.scenes);
    return project.bibleEntities.filter((e) => here.has(e.id) && voices.has(e.id)).map((e) => e.id);
}
