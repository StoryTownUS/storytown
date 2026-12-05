/* ═══════════════════════════════════════════════════════════════
   Coverage C7: run every phase-1 rule check over ONE scene (plan §11b).

     speakingPairs   the pairs of characters who answer each other in the script (Bible ids)
     checkScene      180° line (per speaking pair) · 30° rule · uncovered script, over the
                     scene's setups in cut order → findings sorted by rule, then setup ids.
                     A finding that matches a saved "on purpose" mark comes back with
                     onPurpose: true (shown greyed) — never dropped.
     sceneCharactersOf  the scene's cast (+ anyone a setup is about), names from the Bible

   PURE: no AI, no network, no randomness, no React, no store. Same input = same answer.
   What a setup covers = the script lines its coverage lines light up NOW (what the lined
   script shows), never stale ids. Cameras not placed yet are left out of the 180°/30° math.
   ═══════════════════════════════════════════════════════════════ */

import type { Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { CameraSetup } from './types';
import { check180Line, check30Degree, checkCloseUpOnExtra, checkFaceInClose, checkUncoveredLines, type CoverageFinding } from './checks';
import { frameCoverage } from './prompt-bridge';
import { seenBy } from './geometry';
import { castTierOf, isBackgroundGroup } from '@/lib/background-cast';
import { screenLineCounts, voiceOnlyIds } from '@/lib/character-kind';
import { castOfLines } from '@/lib/technical-script/tech-lines';
import { CAST_RULE_WORDS, COVERAGE_RULE_IDS, filmRule } from './film-rules';
import { findRuleBreak, ruleBreakKey, sceneFloorPlan, type SceneCoverage } from './model';
import { highlightedLineIds } from './lining';
import { hasSpot, type SceneCharacter } from './blocking';
import { lightSourceOf } from './room-apply';
import { isNightScene } from '@/lib/shot-description/facts';
import type { FloorPlan } from './types';
import { dialogueBlocks } from './propose';

export interface SceneFinding extends CoverageFinding {
    /** Script line ids the finding is about (uncovered lines). */
    lineIds?: string[];
    /** The director (or the AD, with the director's yes) marked this one on purpose. */
    onPurpose: boolean;
    breakId?: string;
    reason?: string;
    by?: 'director' | 'AD';
    /** t_15ae9f00 cast lines: the person the line is about (Bible id). */
    characterId?: string;
    /** t_15ae9f00: true = this line stops the picture for the scene's shots (a cast member with no spot). */
    blocks?: true;
    /** night-sun: the light to change (its id) — the fix button swaps it for moonlight. */
    lightId?: string;
}

/** Script lines that need a picture: action, dialogue, visual description (with words in them).
 *  Headings, transitions, sound, narration (voice-over), cues and parentheticals ride along. */
const NEEDS_PICTURE = new Set<ScreenplayLine['type']>(['action', 'dialogue', 'visual-description']);

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Pairs of characters who speak one after the other (they answer each other), sorted ids. */
export function speakingPairs(lines: readonly ScreenplayLine[], characters: readonly SceneCharacter[]): [string, string][] {
    const blocks = dialogueBlocks(lines, characters);
    const keys = new Set<string>();
    for (let i = 0; i + 1 < blocks.length; i++) {
        const a = blocks[i].speakerId, b = blocks[i + 1].speakerId;
        if (a !== b) keys.add([a, b].sort(cmp).join('\u0000'));
    }
    return [...keys].sort(cmp).map((k) => k.split('\u0000') as [string, string]);
}

/** C16b: Bible characters that can still be put on this scene's floor plan — real characters only (never a
 *  background group, a place or a prop; never a made-up person). The scene's own cast first, then the rest of
 *  the Bible's characters; each group by name, then id. */
export function placeableCharacters(
    entities: readonly Pick<import('@/lib/schema').BibleEntity, 'id' | 'name' | 'type' | 'castKind' | 'isGroup'>[],
    sceneCharacterIds: readonly string[],
    onPlanIds: readonly string[],
    /** KLOTHO-A: voice-only ids (character-kind voiceOnlyIds) — never offered for the floor. */
    voices: ReadonlySet<string> = new Set(),
): { id: string; name: string; inScene: boolean }[] {
    const inScene = new Set(sceneCharacterIds), placed = new Set(onPlanIds);
    return entities
        .filter((e) => e.type === 'character' && !isBackgroundGroup(e) && !placed.has(e.id) && !voices.has(e.id))
        .map((e) => ({ id: e.id, name: e.name, inScene: inScene.has(e.id) }))
        .sort((a, b) => Number(b.inScene) - Number(a.inScene) || cmp(a.name.toLowerCase(), b.name.toLowerCase()) || cmp(a.id, b.id));
}

/** The Blocking cast list, compact: the scene's people (`here`, side by side) and everyone else (`folded`, behind
 *  ONE "N not in this scene" line). Keeps the given order inside each part; nobody is dropped. Pure. */
export function castFold<C extends { inScene: boolean }>(cast: readonly C[]): { here: C[]; folded: C[]; foldWords: string } {
    const here = cast.filter((c) => c.inScene), folded = cast.filter((c) => !c.inScene);
    return { here, folded, foldWords: folded.length ? `${folded.length} not in this scene` : '' };
}

/** The scene's characters (Bible ids): its cast + anyone a setup is about. Sorted by id. */
export function sceneCharactersOf(
    project: Pick<Project, 'scenes' | 'bibleEntities' | 'coverage'>,
    sceneId: string,
    /** Upper-case names of everyone who speaks ANYWHERE in the screenplay (speakingNames) — the guess for a person
     *  with no tier set. Omit = no guess: only a tier the director SET makes someone a background extra. */
    spoken?: ReadonlySet<string>,
): SceneCharacter[] {
    const scene = project.scenes.find((s) => s.id === sceneId);
    if (!scene) throw new Error(`That scene is not in this project (${sceneId}).`);
    const ids = new Set(scene.characterIds);
    for (const s of project.coverage?.[sceneId]?.setups ?? []) for (const id of s.subjectIds) ids.add(id);
    // KLOTHO-A: a voice-only person (narrator, V.O.) is never a body on the plan — not placed, not on a 180° line
    for (const id of voiceOnlyIds(project.bibleEntities, project.scenes)) ids.delete(id);
    const onScreen = spoken ? screenLineCounts(project.scenes).present : undefined;
    return [...ids].sort(cmp).map((id): SceneCharacter => {
        const e = project.bibleEntities.find((x) => x.id === id);
        if (e && isBackgroundGroup(e)) return { id, name: e.name, background: true };
        const tier = e ? (spoken ? castTierOf(e, spoken, onScreen) : e.castTier) : undefined;
        return tier === 'background' ? { id, name: e!.name, extra: true } : { id, name: e?.name ?? 'someone' };
    });
}

/** Each setup with `lineIds` = the script lines its coverage lines cover now (script order). */
function setupsAsLined(cov: SceneCoverage, scriptIds: readonly string[]): CameraSetup[] {
    return cov.setups.map((s) => {
        const lit = new Set(cov.lines.filter((l) => l.setupId === s.id).flatMap((l) => highlightedLineIds(l, scriptIds)));
        return { ...s, lineIds: scriptIds.filter((id) => lit.has(id)) };
    });
}

/** Every phase-1 rule check over one scene. See the file header. */
export function checkScene(
    cov: SceneCoverage,
    script: { lines: readonly ScreenplayLine[] },
    characters: readonly SceneCharacter[],
): SceneFinding[] {
    const scriptIds = script.lines.map((l) => l.id);
    const setups = setupsAsLined(cov, scriptIds);
    const placed = setups.filter(hasSpot);
    const plan = sceneFloorPlan(cov);

    const raw: (CoverageFinding & { lineIds?: string[] })[] = [];
    for (const [a, b] of speakingPairs(script.lines, characters)) raw.push(...check180Line(plan, a, b, placed));
    raw.push(...check30Degree(plan, placed));
    const needed = script.lines.filter((l) => NEEDS_PICTURE.has(l.type) && (l.text ?? '').trim()).map((l) => l.id);
    const unc = checkUncoveredLines(needed, setups);
    for (const f of unc.findings) raw.push({ ...f, lineIds: unc.uncoveredLineIds });
    const groups = new Map(characters.filter((c) => c.background).map((c) => [c.id, c.name]));
    raw.push(...checkCloseUpOnExtra(setups, cov.lines, groups));
    const extras = new Map(characters.filter((c) => c.extra).map((c) => [c.id, c.name]));
    raw.push(...checkCloseUpOnExtra(setups, cov.lines, extras, 'person'));
    // C11: close shots see the face. Per SHOT (size = the shot list's framing, else its line's size), measured where
    // everyone is when the shot STARTS (its own turns count), on who the camera really sees (picture-prompt maths).
    raw.push(...checkFaceInClose(placed.map((setup) => {
        const line = cov.lines.filter((l) => l.setupId === setup.id).sort((x, y) => scriptIds.indexOf(x.start.lineId) - scriptIds.indexOf(y.start.lineId))[0];
        const size = setup.framing ?? line?.size;
        const fc = line ? frameCoverage(cov, line, scriptIds, 'start') : cov;
        const cam = { ...(fc.setups.find((s) => s.id === setup.id) ?? setup), label: setup.label };
        const seen = seenBy(fc, cam);
        const byId = new Map(Object.values(fc.actorPositions).map((p) => [p.id, p]));
        const mine = seen.filter((id) => setup.subjectIds.includes(id));
        const about = (mine.length ? mine : seen.slice(0, 1)).map((id) => byId.get(id)!).filter(Boolean);
        return { setup: cam, size, subjects: size === 'MS' && seen.length > 1 ? [] : about };
    })));

    // one finding per rule + setup set (a 3-person scene can name the same pair twice)
    const seen = new Set<string>();
    const out: SceneFinding[] = [];
    for (const f of raw) {
        const key = ruleBreakKey(f.ruleId, f.setupIds);
        if (seen.has(key)) continue;
        seen.add(key);
        const mark = findRuleBreak(cov, f.ruleId, f.setupIds);
        out.push(mark
            ? { ...f, onPurpose: true, breakId: mark.id, by: mark.by, ...(mark.reason ? { reason: mark.reason } : {}) }
            : { ...f, onPurpose: false });
    }
    const ruleOrder = (id: string) => COVERAGE_RULE_IDS.indexOf(id as never);
    const setKey = (f: SceneFinding) => [...f.setupIds].sort(cmp).join('+');
    return out.sort((x, y) => ruleOrder(x.ruleId) - ruleOrder(y.ruleId) || cmp(setKey(x), setKey(y)));
}

/** shot-agrees-words: a NIGHT scene lit by the sun (a lit sun light in its room) → one warning per sun. Never changed
 *  by itself: the fix (swap for moonlight) is a click / the AD's swapCoverageLight. */
export function checkNightLight(cov: SceneCoverage, scene: { heading?: string | null; timeOfDay?: string }): SceneFinding[] {
    if (!isNightScene(scene)) return [];
    const plan = cov.floorPlan as FloorPlan, mark = findRuleBreak(cov, 'night-sun', []);
    return (plan.lights ?? []).filter((l) => !l.off && lightSourceOf(plan, l).kind === 'sun').sort((a, b) => cmp(a.id, b.id)).map((l) => {
        const through = !!lightSourceOf(plan, l).window;
        return {
            ruleId: 'night-sun', severity: 'warn', setupIds: [], lightId: l.id,
            message: through ? filmRule('night-sun').warning! : `This scene is NIGHT but the ${l.name.replace(/^the\s+/i, '')} is sunlight.`,
            fix: 'Change it to moonlight',
            ...(mark ? { onPurpose: true, breakId: mark.id, by: mark.by, ...(mark.reason ? { reason: mark.reason } : {}) } : { onPurpose: false }),
        };
    });
}

/* ─── t_15ae9f00: the loud cast checks (P1 no spot · P2 not in the cast · P3 named move, no move set) ───
   Owner: "she belongs to this scene but she's not on this shot, she still needs to be in the scene somehow."
   Never a quiet picture without her. Pure; reads the scene's people (sceneBodyIds: present tech lines, never an
   off-screen voice/photo/mentioned person — AD-FIX F1 KR-2), the floor plan
   (actorPositions), the coverage lines' range + actorMoves, and the scene's script. */

/** Verbs that mean a person changes place (present tense, as scripts write them). */
const MOVE_VERBS = ['walks', 'crosses', 'moves', 'sits', 'steps', 'runs', 'heads', 'strides', 'wanders', 'paces'];
/** Where-to words: "walks past the counter TO THE BOOTH" → the move's words keep only the destination. */
const DEST = /\b(?:to|into|toward|towards|onto|out of|across|back to|over to|up to|down to)\b[^,.;!?]*/i;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const nameRe = (name: string) => new RegExp(`(?<![\\w'])${esc(name.trim())}(?![\\w'])`, 'i');
/** A character cue's name: "MAYA (V.O.)" → "MAYA". */
const cueName = (t: string) => t.replace(/\(.*?\)/g, '').replace(/\^/g, '').trim();

type CastFinding = SceneFinding & { characterId: string; blocks?: true };

/** Bible characters a floor plan can hold (never a background group, a place or a prop). */
function people(bible: readonly Pick<import('@/lib/schema').BibleEntity, 'id' | 'name' | 'type' | 'castKind' | 'isGroup'>[]) {
    return bible.filter((e) => e.type === 'character' && !isBackgroundGroup(e) && e.name.trim());
}

/** AD-FIX F1 (KR-2): the scene's people who need a BODY on the floor plan — THE same source as shotCast: the technical
 *  script's 'present' lines (castOfLines); the old cast list (Scene.characterIds) only for a scene with no tech lines.
 *  Never an off-screen person (character-kind offScreenKinds — voice / photo / mentioned: THE one rule, no copy). */
export function sceneBodyIds(
    scene: Pick<import('@/lib/schema').Scene, 'characterIds'> & Partial<Pick<import('@/lib/schema').Scene, 'techLines'>>,
    bible: Parameters<typeof people>[0],
    scenes: readonly Partial<Pick<import('@/lib/schema').Scene, 'techLines'>>[] = [scene],
): string[] {
    const tls = (scene.techLines ?? []).filter((t) => t.kind !== 'divider');
    const ids = tls.length ? castOfLines(tls) : (scene.characterIds ?? []);
    const off = voiceOnlyIds(bible, scenes);
    return ids.filter((id) => !off.has(id));
}

/** P1 only: the scene's people (sceneBodyIds) with no spot on the floor plan (blocking started = someone is placed). */
function castWithNoSpot(
    cov: SceneCoverage, characterIds: readonly string[], bible: Parameters<typeof people>[0],
): { id: string; name: string }[] {
    if (Object.keys(cov.actorPositions ?? {}).length === 0) return []; // blocking not started: the old road
    const cast = new Set(characterIds);
    return people(bible).filter((e) => cast.has(e.id) && !cov.actorPositions[e.id]).sort((a, b) => cmp(a.id, b.id));
}

/** The three cast checks for one scene. Each line names the shots (setups) it affects. See the header above. */
export function checkSceneCast(
    cov: SceneCoverage,
    script: { lines: readonly ScreenplayLine[] },
    scene: Pick<import('@/lib/schema').Scene, 'id' | 'characterIds'> & Partial<Pick<import('@/lib/schema').Scene, 'techLines'>>,
    bible: Parameters<typeof people>[0],
    /** The whole film's scenes (the off-screen rule reads every tech line); omit = this scene only. */
    scenes?: readonly Partial<Pick<import('@/lib/schema').Scene, 'techLines'>>[],
): CastFinding[] {
    const scriptIds = script.lines.map((l) => l.id);
    const lit = new Map(cov.lines.map((l) => [l.id, new Set(highlightedLineIds(l, scriptIds))]));
    const shotsOn = (lineIds: readonly string[]) => cov.lines.filter((l) => lineIds.some((id) => lit.get(l.id)!.has(id)));
    const setupsOf = (lines: readonly { setupId: string }[]) => [...new Set(lines.map((l) => l.setupId))].sort(cmp);
    const out: CastFinding[] = [];
    const base = (ruleId: CastFinding['ruleId'], setupIds: string[], message: string, characterId: string) =>
        ({ ruleId, severity: 'warn' as const, setupIds, message, characterId, onPurpose: false });

    // P1 — in the cast, no spot: every shot of the scene would be made without them → blocks the picture.
    for (const e of castWithNoSpot(cov, sceneBodyIds(scene, bible, scenes), bible)) {
        out.push({ ...base('cast-no-spot', cov.setups.map((s) => s.id).sort(cmp), CAST_RULE_WORDS.noSpot(e.name), e.id), blocks: true });
    }

    // P2 — the script of the scene names them (action or their cue), the cast does not have them.
    const cast = new Set(scene.characterIds);
    const action = script.lines.filter((l) => l.type === 'action' && (l.text ?? '').trim());
    const cues = script.lines.filter((l) => l.type === 'character');
    const everyone = people(bible).sort((a, b) => cmp(a.name.toLowerCase(), b.name.toLowerCase()) || cmp(a.id, b.id));
    for (const e of everyone) {
        if (cast.has(e.id)) continue;
        const re = nameRe(e.name);
        const lineIds = [
            ...action.filter((l) => re.test(l.text)).map((l) => l.id),
            ...cues.filter((l) => cueName(l.text ?? '').toLowerCase() === e.name.trim().toLowerCase()).map((l) => l.id),
        ];
        if (!lineIds.length) continue;
        const ordered = scriptIds.filter((id) => lineIds.includes(id));
        out.push({ ...base('cast-missing', setupsOf(shotsOn(ordered)), CAST_RULE_WORDS.notInCast(e.name), e.id), lineIds: ordered, fix: CAST_RULE_WORDS.addToCast(e.name) });
    }

    // P3 — "Maya walks … to the booth": a shot covering that line must carry a move for her. Warning only.
    const verbs = MOVE_VERBS.join('|');
    for (const l of action) {
        for (const e of everyone) {
            // NAME, an optional "(30s)", an optional "-ly" word, then the verb.
            const m = new RegExp(`(?<![\\w'])${esc(e.name.trim())}(?![\\w'])\\s*(?:\\([^)]*\\)\\s*)?(?:\\w+ly\\s+)?(${verbs})\\b([^,.;!?]*)`, 'i').exec(l.text);
            if (!m) continue;
            const covering = shotsOn([l.id]);
            if (!covering.length) continue; // an uncovered line is the "uncovered script" rule's job
            if (covering.some((c) => cov.actorMoves?.[c.id]?.[e.id])) continue;
            const dest = DEST.exec(m[2] ?? '');
            const act = `${m[1].toLowerCase()}${dest ? ` ${dest[0].trim()}` : ''}`;
            out.push({ ...base('move-not-set', setupsOf(covering), CAST_RULE_WORDS.moveNotSet(e.name, act), e.id), lineIds: [l.id] });
        }
    }
    const ruleOrder = (id: string) => COVERAGE_RULE_IDS.indexOf(id as never);
    return out.sort((x, y) => ruleOrder(x.ruleId) - ruleOrder(y.ruleId)); // stable: inside a rule, the order built above
}

/** The picture refusal (P1): the FIRST cast member of the shot's scene with no spot, in the Film Rules words —
 *  or null (no Coverage for the scene, blocking not started, everyone placed). Pure. */
export function pictureCastStop(
    project: Pick<Project, 'scenes' | 'bibleEntities' | 'coverage'>, sceneId: string,
): string | null {
    const scene = project.scenes.find((s) => s.id === sceneId);
    const cov = project.coverage?.[sceneId];
    if (!scene || !cov) return null;
    const missing = castWithNoSpot(cov, sceneBodyIds(scene, project.bibleEntities, project.scenes), project.bibleEntities);
    return missing.length ? CAST_RULE_WORDS.noSpot(missing[0].name) : null;
}

/** "2 rule notes" — warnings still open (on purpose ones don't count). '' when clean. */
export function ruleNotesText(findings: readonly SceneFinding[]): string {
    const n = findings.filter((f) => !f.onPurpose).length;
    return n === 0 ? '' : `${n} rule note${n === 1 ? '' : 's'}`;
}
