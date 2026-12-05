/* ═══════════════════════════════════════════════════════════════
   Coverage C5: "Cover this scene" — the RULE-BASED proposal (plan §5, §11b S14 + C9, §16).

     dialogueBlocks         the scene's speeches: a character cue + its parentheticals/dialogue,
                            speaker = the Bible character id (cue extensions like (V.O.) stripped)
     proposeCoverage        NEW setups + lines for the scene (triangle principle):
                              · NO Wide over the whole scene (owner 2026-12-02, decision 4): suggested in a note
                              · a Medium per speaker, from their first speech to their last
                              · a Close per speaker on the later half of their speeches
                                (C9: coverage tightens as the scene builds)
                              · no speakers → one Medium on the later half of the action
     applyCoverageProposal  the room / actor spots where missing, the new setups placed by
                            autoPlaceCameras (all on one side of the actor line), the new lines

   ADD, NEVER OVERRIDE: nothing already in the coverage is changed or removed (every line and
   its setup included). A proposal that matches a line already there (same size, same first and
   last script line; Medium/Close also the same people, or a setup naming nobody) is left out, so a
   second run adds nothing.

   PURE: no AI, no network, no randomness, no React, no store. Same input = same answer.
   Ids from the scene + speaker ids (never positions); a taken id gets "-2", "-3"…
   ═══════════════════════════════════════════════════════════════ */

import type { Framing, Scene } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { CameraSetup } from './types';
import { addLine, addSetup, sceneFloorPlan, updateSetup, type CoverageLine, type SceneCoverage } from './model';
import { anchorsFromDrag, framingOfSimple, isCameraLine, nextSetupLabel, simpleSizeOf, type SceneScript, type SimpleSize } from './lining';
import { followScriptOp } from './dance';
import { autoBlockScene, autoPlaceCameras, cameraHelp, stagesArrivals, type SceneCharacter, type ScriptStaging } from './blocking';

/* ─── Speeches ─── */

export interface DialogueBlock {
    /** Bible character id of the speaker. */
    speakerId: string;
    /** The character cue line. */
    startLineId: string;
    /** The last dialogue / parenthetical line of the speech. */
    endLineId: string;
}

/** "VIOLA (CONT'D)" / "Viola (V.O.)" / "VIOLA ^" → "VIOLA". */
function cueName(text: string): string {
    return String(text ?? '')
        .replace(/\^/g, '')
        .replace(/\([^)]*\)/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase();
}

const SPEECH = new Set(['dialogue', 'parenthetical']);

/** Who speaks a script line as the script read has it (a technical line's speaker): an id; null = only a voice, nobody a
 *  camera can be on; undefined = not read → the cue's name. */
export type SpeakerOf = (scriptLineId: string) => string | null | undefined;

/** Every speech in the lines, in script order. The read's speaker first; else the cue (one that matches no character = none). */
export function dialogueBlocks(lines: readonly ScreenplayLine[], characters: readonly SceneCharacter[], speakerOf?: SpeakerOf): DialogueBlock[] {
    const byName = new Map<string, string>();
    for (const c of [...characters].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
        const n = cueName(c.name);
        if (n && !byName.has(n)) byName.set(n, c.id);
    }
    const out: DialogueBlock[] = [];
    for (let i = 0; i < lines.length; i++) {
        const cue = lines[i].type === 'character';
        if (!cue && !(speakerOf && lines[i].type === 'dialogue')) continue;
        let j = i;
        // a speech with no cue line is one line: the next may be someone else's
        while (cue && j + 1 < lines.length && SPEECH.has(lines[j + 1].type)) j++;
        const read = lines.slice(i, j + 1).map((l) => speakerOf?.(l.id)).find((x) => x !== undefined);
        const speakerId = read === undefined ? (cue ? byName.get(cueName(lines[i].text)) : undefined) : characters.some((c) => c.id === read) ? read : undefined;
        if (speakerId && (j > i || !cue)) out.push({ speakerId, startLineId: lines[i].id, endLineId: lines[j].id });
        i = j;
    }
    return out;
}

/* ─── Proposal ─── */

export interface CoverageProposal {
    /** New setups only (unplaced until applyCoverageProposal places them). */
    setups: CameraSetup[];
    /** New lines only — plain shots like any other (saved 'approved'; nothing shows or counts the status, owner 2026-12-04). */
    lines: CoverageLine[];
    /** t_8ca711a6: plain words to SAY with the result ("No turn set; …", "<style> has no coverage recipe yet; …"). */
    notes?: string[];
}

interface Want {
    key: string;
    size: SimpleSize;
    subjectIds: string[];
    from: string;
    to: string;
}

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sameSet = (a: readonly string[], b: readonly string[]) => {
    const x = [...new Set(a)].sort(), y = [...new Set(b)].sort();
    return x.length === y.length && x.every((v, i) => v === y[i]);
};

/** The shots the triangle principle asks for, in cut order (Mediums, Closes; speakers by id). */
function wants(script: SceneScript, characters: readonly SceneCharacter[], speakerOf?: SpeakerOf): Want[] {
    const lines = script.lines;
    if (lines.length === 0) return [];
    const all = [...new Set(characters.map((c) => c.id))].sort(byId);
    const out: Want[] = [];
    // Background extras (cast tier, owner 2026-10-30) are only ever in a Wide: no Medium, no Close, even with a line
    const extras = new Set(characters.filter((c) => c.extra).map((c) => c.id));
    const blocks = dialogueBlocks(lines, characters, speakerOf).filter((b) => !extras.has(b.speakerId));
    const speakers = [...new Set(blocks.map((b) => b.speakerId))].sort(byId);
    if (speakers.length === 0) {
        const body = lines.filter((l) => l.type !== 'scene-heading');
        const half = body.length ? body.slice(Math.floor(body.length / 2)) : lines;
        const acting = characters.filter((c) => !extras.has(c.id));
        // whom THESE lines name; nobody named = the scene's acting people
        const named = acting.filter((c) => half.some((l) => namesIn(l.text, c)));
        const on = (named.length ? named : acting).map((c) => c.id).sort(byId);
        out.push({ key: 'medium', size: 'medium', subjectIds: on.length ? on : all, from: half[0].id, to: half[half.length - 1].id });
        return out;
    }
    const mine = (id: string) => blocks.filter((b) => b.speakerId === id);
    for (const id of speakers) {
        const b = mine(id);
        out.push({ key: `medium-${id}`, size: 'medium', subjectIds: [id], from: b[0].startLineId, to: b[b.length - 1].endLineId });
    }
    for (const id of speakers) {
        const b = mine(id);
        const later = b.slice(Math.floor(b.length / 2));
        out.push({ key: `close-${id}`, size: 'close', subjectIds: [id], from: later[0].startLineId, to: later[later.length - 1].endLineId });
    }
    return out;
}

/* ─── Directing styles (t_8ca711a6): each AD covers the same scene differently, on the same wants machinery ─── */

/** The styles that have their own coverage recipe. Any other style id = Classical + a loud note. */
export const COVERAGE_STYLE_IDS = ['classical', 'classical-comedy', 'soviet-montage', 'french-new-wave'] as const;
export type CoverageStyleId = (typeof COVERAGE_STYLE_IDS)[number];

/** What the shot list / AD say when no turn is set (never skipped silently). */
export const NO_TURN_NOTE = 'No turn set; tell me where the scene turns.';

/** Decision 4 (owner 2026-12-02): what "Cover this scene" says instead of adding a whole-scene Wide. */
export const NO_WIDE_NOTE = "A wide of the whole scene is not added — say 'add a master wide' if you want one, or draw a Wide line down the whole scene in the margin.";

/** "wong-kar-wai" → "Wong Kar Wai" (film words for the loud note). */
function styleWords(id: string): string {
    const known: Record<string, string> = { verite: 'Vérité', dogma95: 'Dogma 95' };
    return known[id] ?? id.split(/[-_\s]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

/** Things an insert can show (Soviet montage): the door + common props. Whole words, lower case. */
export const INSERT_WORDS = [
    'door', 'cup', 'mug', 'coffee', 'glass', 'bottle', 'newspaper', 'letter', 'envelope', 'phone', 'gun', 'knife',
    'key', 'keys', 'ring', 'photo', 'photograph', 'bag', 'book', 'money', 'cigarette', 'plate', 'watch', 'clock',
] as const;

/** The first insert word an action line names ("cup" in "She lifts the cup and sips."), or null. */
export function insertWordIn(text: string): string | null {
    const words = String(text ?? '').toLowerCase().match(/[a-z]+/g) ?? [];
    for (const w of words) if ((INSERT_WORDS as readonly string[]).includes(w)) return w;
    return null;
}

const namesIn = (text: string, c: SceneCharacter): boolean => {
    const t = String(text ?? '').toLowerCase();
    const full = String(c.name ?? '').trim().toLowerCase();
    if (!full) return false;
    const re = (w: string) => new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`);
    return re(full).test(t) || re(full.split(/\s+/)[0]).test(t);
};

/**
 * Film Rule −1 for the turn: it must be an action or dialogue line of THIS scene. Throws in plain words otherwise
 * (a heading, a character cue, a parenthetical, a transition, or a line from another scene).
 */
export function checkTurnLine(lines: readonly ScreenplayLine[], lineId: string): ScreenplayLine {
    const l = lines.find((x) => x.id === lineId);
    if (!l) throw new Error('That script line is not in this scene, so it cannot be the turn.');
    if (l.type !== 'action' && l.type !== 'dialogue') {
        const what = l.type === 'scene-heading' ? 'the scene heading' : l.type === 'character' ? 'a character name' : `a ${l.type} line`;
        throw new Error(`The turn is something we see or hear: an action or dialogue line, not ${what}.`);
    }
    return l;
}

/** The scene's acting people (no extras), their speeches, its main character and the turn's subject. Pure. */
function sceneReading(script: SceneScript, characters: readonly SceneCharacter[], turnLineId?: string, speakerOf?: SpeakerOf) {
    const lines = script.lines;
    const extras = new Set(characters.filter((c) => c.extra).map((c) => c.id));
    const acting = [...characters].filter((c) => !extras.has(c.id)).sort((a, b) => byId(a.id, b.id));
    const blocks = dialogueBlocks(lines, characters, speakerOf).filter((b) => !extras.has(b.speakerId));
    const actions = lines.filter((l) => l.type === 'action');
    // main character: 2 per speech + 1 per action line naming them; a tie → by id (same input = same answer)
    const score = (c: SceneCharacter) => 2 * blocks.filter((b) => b.speakerId === c.id).length + actions.filter((l) => namesIn(l.text, c)).length;
    const main = acting.reduce<SceneCharacter | null>((best, c) => (!best || score(c) > score(best) ? c : best), null);
    const at = (id: string) => lines.findIndex((l) => l.id === id);
    const blockOf = (lineId: string) => blocks.find((b) => at(b.startLineId) <= at(lineId) && at(lineId) <= at(b.endLineId));
    let turnSubject: string | null = null;
    if (turnLineId) {
        const t = lines[at(turnLineId)];
        turnSubject = t.type === 'dialogue'
            ? blockOf(turnLineId)?.speakerId ?? main?.id ?? null
            : acting.find((c) => namesIn(t.text, c))?.id ?? main?.id ?? null;
    }
    return { lines, acting, blocks, actions, main: main?.id ?? null, turnSubject, at, extras };
}

/** The style's shots (Want list) + its notes. Same wants machinery; extras are only ever in a Wide. */
function styleWants(
    script: SceneScript, characters: readonly SceneCharacter[], style: string, turnLineId?: string, speakerOf?: SpeakerOf,
): { wants: Want[]; notes: string[] } {
    const lines = script.lines;
    if (lines.length === 0) return { wants: [], notes: [] };
    const notes: string[] = [];
    const known = (COVERAGE_STYLE_IDS as readonly string[]).includes(style);
    if (!known) notes.push(`${styleWords(style)} has no coverage recipe yet; used Classical.`);
    const recipe: CoverageStyleId = known ? (style as CoverageStyleId) : 'classical';
    if (turnLineId) checkTurnLine(lines, turnLineId);
    else notes.push(NO_TURN_NOTE);
    const r = sceneReading(script, characters, turnLineId, speakerOf);
    const last = lines[lines.length - 1].id;
    const out: Want[] = [];
    const turnClose = (who: string | null, key: string, to: string) => {
        if (turnLineId && who) out.push({ key, size: 'close', subjectIds: [who], from: turnLineId, to });
    };

    if (recipe === 'classical') {
        out.push(...wants(script, characters, speakerOf));
        turnClose(r.turnSubject, 'close-turn', last);
    } else if (recipe === 'classical-comedy') {
        // ping-pong: a Medium per speech, in script order (the back-and-forth)
        for (const b of r.blocks) out.push({ key: `medium-${b.startLineId}`, size: 'medium', subjectIds: [b.speakerId], from: b.startLineId, to: b.endLineId });
        if (turnLineId) {
            // the reaction is the punchline: a Close on the LISTENER over the line right after the turn
            const t = r.at(turnLineId);
            const after = lines.slice(t + 1).find((l) => isCameraLine(l));
            const others = r.blocks.filter((b) => b.speakerId !== r.turnSubject);
            const nearest = [...others].sort((a, b) => Math.abs(r.at(a.startLineId) - t) - Math.abs(r.at(b.startLineId) - t)
                || r.at(a.startLineId) - r.at(b.startLineId))[0];
            if (!after) notes.push('The turn is the last line; there is no line after it for the reaction.');
            else if (!nearest) notes.push('Nobody else speaks in this scene, so there is no listener for the reaction.');
            else out.push({ key: `close-reaction-${nearest.speakerId}`, size: 'close', subjectIds: [nearest.speakerId], from: after.id, to: after.id });
        }
    } else if (recipe === 'soviet-montage') {
        // inserts: a Close on each action line that names a prop or the door
        for (const l of r.actions) if (insertWordIn(l.text)) out.push({ key: `insert-${l.id}`, size: 'close', subjectIds: [], from: l.id, to: l.id });
        turnClose(r.main, 'close-turn', last);
    } else {
        // french-new-wave: the long take — ONE Medium on the main character, first action line → last action line
        if (r.main && r.actions.length) {
            out.push({ key: `medium-long-${r.main}`, size: 'medium', subjectIds: [r.main], from: r.actions[0].id, to: r.actions[r.actions.length - 1].id });
        }
        turnClose(r.turnSubject, 'close-turn', turnLineId ?? last);
    }
    // TRAP: extras are in a Wide only — a recipe must never hand them a Medium / Close (cast tier, owner 2026-10-30)
    return { wants: out.filter((w) => w.size === 'wide' || !w.subjectIds.some((id) => r.extras.has(id))), notes };
}

/** True when a line already on the scene is this shot (Wide: size + span; Medium/Close: + the same people). */
function alreadyThere(cov: SceneCoverage, w: Want): boolean {
    return cov.lines.some((l) => {
        if (!l.size || simpleSizeOf(l.size) !== w.size || l.start.lineId !== w.from || l.end.lineId !== w.to) return false;
        if (w.size === 'wide') return true;
        const s = cov.setups.find((x) => x.id === l.setupId);
        // a setup that names nobody (an old shot with no cast) over exactly this span counts as this shot
        return !!s && (s.subjectIds.length === 0 || sameSet(s.subjectIds, w.subjectIds));
    });
}

function freeId(base: string, taken: Set<string>): string {
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    taken.add(id);
    return id;
}

/**
 * What "Cover this scene" would ADD: new lines (+ a new setup for each), by the triangle
 * principle. Existing lines and setups are never touched; a shot already on the script is skipped.
 * `sceneNumber` = the number in setup labels (default: the scene's number in the script).
 */
export function proposeCoverage(
    script: SceneScript,
    coverage: SceneCoverage,
    characters: readonly SceneCharacter[],
    opts?: {
        sceneNumber?: number;
        /** t_8ca711a6: the directing style's recipe (default 'classical'; an unknown id = Classical + a loud note). */
        style?: string;
        /** t_8ca711a6: where the scene turns (default: the coverage's own turnLineId). Must be action / dialogue. */
        turnLineId?: string | null;
        /** Step 6: who speaks each script line as the script read has it. */
        speakerOf?: SpeakerOf;
    },
): CoverageProposal {
    if (script.sceneId !== coverage.sceneId) {
        throw new Error(`This script belongs to another scene (${script.sceneId}), not ${coverage.sceneId}.`);
    }
    const turnLineId = (opts?.turnLineId === undefined ? coverage.turnLineId : opts.turnLineId) ?? undefined;
    const recipe = styleWants(script, characters, opts?.style?.trim() || 'classical', turnLineId, opts?.speakerOf);
    const sceneNumber = opts?.sceneNumber ?? script.number;
    const setupIds = new Set(coverage.setups.map((s) => s.id));
    const lineIds = new Set(coverage.lines.map((l) => l.id));
    const labels: { label: string }[] = coverage.setups.map((s) => ({ label: s.label }));
    let order = coverage.setups.reduce((m, s) => Math.max(m, s.order), 0);
    const ids = script.lines.map((l) => l.id);

    const out: CoverageProposal = { setups: [], lines: [], notes: [...recipe.notes] };
    // decision 4: a wide of the whole scene is never added by itself — offered in words when there is none
    const filmed = script.lines.filter(isCameraLine);
    const whole = (from: string, to: string) => alreadyThere(coverage, { key: 'wide', size: 'wide', subjectIds: [], from, to });
    if (filmed.length && !whole(script.lines[0].id, ids[ids.length - 1]) && !whole(filmed[0].id, filmed[filmed.length - 1].id)) out.notes!.push(NO_WIDE_NOTE);
    for (const w of recipe.wants) {
        // Film Rule −1: a want whose span holds nothing a camera can see (only a heading / cue) is no shot
        const span = ids.slice(Math.min(ids.indexOf(w.from), ids.indexOf(w.to)), Math.max(ids.indexOf(w.from), ids.indexOf(w.to)) + 1);
        if (!span.some((id) => isCameraLine(script.lines[ids.indexOf(id)]))) continue;
        const { start, end } = anchorsFromDrag(w.from, w.to, script.lines);
        // TRAP: compare BOTH the raw want (an old save) and its snapped ends (lines are saved snapped), or a
        // second "Cover this scene" re-adds every Wide / Medium that starts on a heading or a cue
        // ...and against what this run already added (two recipe shots that snap to the same span = one shot)
        const sofar: SceneCoverage = { ...coverage, setups: [...coverage.setups, ...out.setups], lines: [...coverage.lines, ...out.lines] };
        if (alreadyThere(sofar, w) || alreadyThere(sofar, { ...w, from: start.lineId, to: end.lineId })) continue;
        const a = ids.indexOf(start.lineId), b = ids.indexOf(end.lineId);
        const framing: Framing = framingOfSimple(w.size);
        const label = nextSetupLabel(labels, sceneNumber);
        labels.push({ label });
        const setupId = freeId(`cover-${script.sceneId}-${w.key}`, setupIds);
        out.setups.push({
            id: setupId, label, framing, lens: 'none',
            // spot not placed yet: applyCoverageProposal places it (autoPlaceCameras)
            x: 0, y: 0, aim: { x: 0, y: -1 },
            subjectIds: [...w.subjectIds], lineIds: ids.slice(a, b + 1), order: ++order,
        });
        out.lines.push({
            id: freeId(`cover-line-${script.sceneId}-${w.key}`, lineIds),
            sceneId: script.sceneId, setupId, size: framing, start, end, status: 'approved',
        });
    }
    return out;
}

/**
 * Add a proposal to the scene's coverage: the room and actor spots where missing (autoBlockScene,
 * which only FILLS), then the new setups and lines, then their spots from autoPlaceCameras (one side
 * of the actor line). An empty proposal on a scene with nothing missing = the SAME object.
 */
export function applyCoverageProposal(
    coverage: SceneCoverage,
    scene: Pick<Scene, 'id'>,
    proposal: CoverageProposal,
    characters: readonly SceneCharacter[],
    staging?: ScriptStaging,
): SceneCoverage {
    if (proposal.setups.length === 0 && proposal.lines.length === 0) return coverage;
    let next = autoBlockScene(coverage, scene, characters, staging);
    if (stagesArrivals(coverage)) next = followScriptOp(next);
    // the new shots first, then their cameras: each is placed for its own line, apart from the cameras already there
    for (const s of proposal.setups) next = addSetup(next, s);
    for (const l of proposal.lines) next = addLine(next, l);
    const spots = autoPlaceCameras(next.floorPlan, sceneFloorPlan(next).actors, next.setups, cameraHelp(staging, next));
    for (const s of proposal.setups) if (spots[s.id]) next = updateSetup(next, s.id, spots[s.id]);
    return next;
}
