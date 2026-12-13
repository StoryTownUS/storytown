/* shot-agrees-words (owner 2026-12-02): the words win. The owner's own throwaway test scene ("Leo's Bedroom", 2026-12-02)
   in the live shape: 8 technical lines, shots A–H, a room with window North / door East, one sun ON. */
import { readFileSync, readdirSync } from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaceRelation, Project, ShotRow, TechLine, TechStaging } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { Actor, CameraSetup } from '@/lib/coverage/types';
import {
    applyRoom, autoBlockScene, cameraMoveOf, checkNightLight, emptySceneCoverage, setActorOffOp, setActorStartOp,
    setCameraMoveOp, shotStartState, stageArrivals, standWords, type ArrivalFacts, type SceneCoverage,
} from '@/lib/coverage';
import { carriedWords, frameCoverage, shotInFrame } from '@/lib/coverage/prompt-bridge';
import { entranceOpening, scriptStaging } from '@/lib/coverage/script-staging';
import { agreementChange, agreementWarning, moveEndWords, shotAgreement, splitCast } from '@/lib/shot-agreement';
import { isNightScene } from '@/lib/shot-description/facts';
import { cardCastIds, shotCast, shotFrameNames } from '@/lib/shot-bible-context';
import { currentShotFacts } from '@/lib/shot-description/write';
import { readShot } from '@/lib/shot-read';
import { applyTechScript, reattachRow, shotFieldsOfLines } from '@/lib/technical-script/apply';
import { buildShotPackage } from '@/lib/shot-package';
import { openingEntry } from '@/lib/coverage/dance';
import { atPlaceWords, personWords, placeOnPlan, placeWords, postureLabel } from '@/lib/coverage/dance';
import { defaultFloorPlan } from '@/lib/coverage/blocking';
import { NO_WIDE_NOTE } from '@/lib/coverage/propose';
import { planWaitsForSetRoom, roomForHeading } from '@/lib/coverage/room-apply';
import { buildTechScriptRequest, checkTechScript, mergeAnswers, readTechAnswer, repairTechScript } from '@/lib/technical-script/tech-script';
import { presenceStrip } from '@/lib/technical-script/tech-lines';
import { PLAN_READ_BACKS } from '@/lib/assistant-director/ad-read-backs-plan';
import { TECH_READ_BACKS } from '@/lib/assistant-director/ad-read-backs-tech';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { aimCamera, blockScene, comingsToStage, coverScene, scriptSpotsOf, coverageCheckOf, coverageWithSubjects, moveActor, moveCamera, pickRoom, previewBlocking, readSceneCoverage, reblockFromScript, resizeLine, stageComings, setSetupSubjects, setShotActorInRoom, shotAgreementWords, sizeShotByDistance } from '@/components/coverage/coverage-actions';
import { splitShotByCamera } from '@/components/coverage/shot-row-actions';
import { setShotActorStart } from '@/components/coverage/sequence-actions';
import { addMissingPiece, missingPieces, placePiece, setShotActorMove, shotPersonAction, shotStartOf } from '@/components/coverage/dance-actions';
import { followsScript, sceneClock, withScript } from '@/lib/coverage';
import { ROOM_LIBRARY } from '@/lib/coverage/room-library';
import { swapLight } from '@/components/coverage/blocking-actions';
import { newsMark, newsSince } from '@/lib/shot-agreement-said';
import { shotFindings } from '@/lib/shot-agreement';
import { madeFromOf, pictureAgreement } from '@/lib/shot-picture-agreement';
import { checkShotPicture, lookBeforeVideo } from '@/lib/shot-picture-check';
import { lookAtPicture } from '@/lib/assistant-director/ad-look-tool';
import { placementWords, roomThirds } from '@/lib/coverage/placement-words';
import { buildShotFacts, factsHash, factsSheet, writtenFrom } from '@/lib/shot-description/facts';
import { shotMarkAsked } from '@/lib/assistant-director/ad-shot-agreement';
import { COVERAGE_READ_BACKS } from '@/lib/assistant-director/ad-read-backs-coverage';
import { useSegments } from '@/stores/segment-store';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { acceptVideoWarn } from '@/lib/assistant-director/ad-pay-warnings';

/** Step 9: the look never runs for real; the confirm box answers no and is remembered. */
const { eye, askedWith } = vi.hoisted(() => ({ eye: { answer: '', fail: '', asked: [] as string[] }, askedWith: [] as string[] }));
vi.mock('@/lib/assistant-director/ad-continuity', async (orig) => ({ ...(await orig<object>()), lookWithEye: async (_r: unknown, _l: string, q: string) => {
    eye.asked.push(q);
    if (eye.fail === 'throw') throw new Error('broken');
    return eye.fail ? { ok: false, message: eye.fail } : { ok: true, message: 'Looked.', seen: 'x', answer: eye.answer, model: 'the eye' };
} }));
/** Step 9 fix: no price lookups: the card's engine part is a stand-in; nothing is ever sent. */
const { budget, chat } = vi.hoisted(() => ({ budget: { over: {} as Record<string, unknown> }, chat: { turns: null as unknown[] | null } }));
vi.mock('@/stores/ad-conversation-store', async (orig) => { const m = await orig<{ jobTurns: () => unknown[] }>(); return { ...m, jobTurns: () => chat.turns ?? m.jobTurns() }; });
vi.mock('@/lib/assistant-director/ad-budget', async (orig) => ({ ...(await orig<object>()), evaluateBudget: async () => ({
    kind: 'none', estimateUsd: 1, capUsd: null, remainingUsd: null, spentUsd: 0, withinLine: '', overPrompt: '', engine: 'MiniMax H3 Max · fal.ai', ...budget.over }) }));
vi.mock('@/components/ui/confirm-host', async (orig) => ({ ...(await orig<object>()), askConfirm: async (o: { message: string }) => { askedWith.push(o.message); return false; } }));
import { removeTechLine, editTechLine, setStagingOnLine, setWhoIsOnLine } from '@/components/coverage/tech-line-actions';
import { setShotCamera } from '@/components/coverage/camera-actions';
import { saidWith } from '@/lib/assistant-director/ad-shot-agreement';
import { agreementNews, agreementRecords, watchAgreement } from '@/lib/shot-agreement-news';
import { withFocus } from '@/lib/coverage/prompt-bridge';
import { HALL } from './coverage-fixture';
import { undoCoverage } from '@/lib/undo/coverage-undo';

const HEADING = "INT. LEO'S BEDROOM - NIGHT";
const WORDS: [string, string, ScreenplayLine['type'], string?][] = [
    ['t1', 'LEO (10), in rocket pyjamas, reads a comic under the covers.', 'action'],
    ['t2', 'A WITCH (60s), complete with a pointy hat and a scowl, climbs in through the window.', 'action'],
    ['t3', 'Bedtime, little man.', 'dialogue', 'witch'],
    ['t4', "You're not my babysitter!", 'dialogue', 'leo'],
    ['t5', 'She waves her wand.', 'action'],
    ['t6', 'POOF! A cloud of green smoke fills the room.', 'action'],
    ['t7', 'Poof!', 'dialogue', 'leo'],
    ['t8', 'Leo coughs and laughs.', 'action'],
];
const TECH = WORDS.map(([id, text, type, speaker], i): TechLine => ({
    id, text, kind: type === 'dialogue' ? 'dialogue' : 'action', sourceLineIds: [`s${i + 1}`], ...(speaker ? { speaker } : {}),
    presence: i === 0 ? { leo: 'present' } : { leo: 'present', witch: 'present' },
} as TechLine));
const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: HEADING } as ScreenplayLine,
    ...WORDS.map(([, text, type], i) => ({ id: `s${i + 1}`, type, text } as ScreenplayLine)),
];
const IDS = LINES.map((l) => l.id);
const PEOPLE = [{ id: 'leo', name: 'LEO' }, { id: 'witch', name: 'WITCH' }];
const rowsOf = (): ShotRow[] => TECH.map((t, i) => ({
    id: `row${i + 1}`, sceneId: 'sc', order: i, action: t.text, status: 'draft', source: 'ai', shotFraming: 'WS',
    techLineIds: [t.id], techLineId: t.id, sourceLineIds: [...t.sourceLineIds], characterIds: [], focalLength: '24mm',
} as unknown as ShotRow));

/** 1A…1H, every camera at the South wall looking at the bed (the live run: all on one wall, aimed the same way). */
function bare(): SceneCoverage {
    const cov = emptySceneCoverage('sc');
    const n = rowsOf();
    return {
        ...cov,
        setups: n.map((r, i): CameraSetup => ({ id: `setup-${r.id}`, label: '', lens: '24mm', x: 2.25, y: 3.8, aim: { x: 2.25, y: 1 }, subjectIds: ['leo', 'witch'], lineIds: [`s${i + 1}`], order: i + 1 })),
        lines: n.map((r, i) => ({ id: `line-${r.id}`, sceneId: 'sc', setupId: `setup-${r.id}`, status: 'approved', shotId: r.id,
            start: { lineId: `s${i + 1}`, sentenceIndex: 0 }, end: { lineId: `s${i + 1}`, sentenceIndex: 0 } })),
    } as SceneCoverage;
}
const spots: Record<string, Actor> = {
    leo: { id: 'leo', name: 'LEO', x: 2.3, y: 1.4, facingDeg: 90 },
    witch: { id: 'witch', name: 'WITCH', x: 2.25, y: 0.8, facingDeg: 90 },
};
const room = (cov: SceneCoverage, night = true) => applyRoom(cov, 'bedroom', null, { night });
const facts = (over: Partial<ArrivalFacts> = {}): ArrivalFacts => ({ techLines: TECH, scriptLineIds: IDS, shotRows: rowsOf(), people: PEOPLE, ...over });
const leoScene = () => stageArrivals(room({ ...bare(), actorPositions: spots }), facts());
const bible = () => PEOPLE.map((p) => ({ ...p, type: 'character' })) as unknown as Project['bibleEntities'];
const projectOf = (cov: SceneCoverage, over: Partial<Project> = {}): Project => ({
    id: 'p', title: 'Leo', scenes: [{ id: 'sc', heading: HEADING, order: 0, characterIds: ['leo', 'witch'], timeOfDay: 'NIGHT', techLines: TECH }],
    shotRows: rowsOf(), bibleEntities: bible(), coverage: { sc: cov }, ...over,
} as unknown as Project);
const ids = (cov: SceneCoverage, n: number) => shotStartState(cov, `line-row${n}`, IDS).actors.map((a) => a.id);

describe('Part 1 — who is in the room, shot by shot', () => {
    it('"climbs in through the window" names THAT window; "enters" still means the door', () => {
        const plan = room(bare()).floorPlan;
        expect(entranceOpening(TECH[1].text, plan)?.kind).toBe('window');
        expect(entranceOpening('MAYA enters, soaked.', plan)?.kind).toBe('door');
        expect(scriptStaging([TECH[1].text], PEOPLE, plan)[0].where).toBe('just inside the window');
    });
    it('1A has LEO only; 1B has the WITCH walk in from the window; 1C+ she is in the room where her walk ended', () => {
        const cov = leoScene();
        expect(ids(cov, 1)).toEqual(['leo']);
        const away = shotStartState(cov, 'line-row1', IDS).offSet[0];
        expect(away).toMatchObject({ id: 'witch', opening: 'window', by: 'script', comesIn: 'line-row2' });
        expect(away.outside!.y).toBeLessThan(0);                                   // drawn outside the North wall
        const b = shotStartState(cov, 'line-row2', IDS).actors.find((a) => a.id === 'witch')!;
        expect(b).toMatchObject({ comesInBy: 'window', start: { x: 2.25, y: 0 } });
        expect(b.end).toBeTruthy();
        expect(Math.hypot(b.end!.x - b.start.x, b.end!.y - b.start.y)).toBeGreaterThan(0.5);
        for (let n = 3; n <= 8; n++) {
            expect(ids(cov, n)).toEqual(['leo', 'witch']);
            expect(shotStartState(cov, `line-row${n}`, IDS).actors[1].start).toMatchObject({ x: b.end!.x, y: b.end!.y });
        }
        expect(Object.keys(cov.actorMoves!)).toEqual(['line-row2']);               // the existing walk data, nothing new
    });
    it('every reader skips her in 1A: the camera, the cast, the frame, the words', () => {
        const cov = leoScene(), p = projectOf(cov);
        expect(shotInFrame(p, 'row1', LINES)!.ids).toEqual(['leo']);
        expect(shotInFrame(p, 'row1', LINES)!.away).toEqual(['witch']);
        const cast = shotCast(p.shotRows[0], LINES, p.bibleEntities, p);
        expect([cast.inFrame, cast.offFrame]).toEqual([['leo'], []]);
        const frame = frameCoverage(cov, cov.lines[0], IDS, 'start');
        expect(Object.keys(frame.actorPositions)).toEqual(['leo']);
        expect(frame.setups[0].subjectIds).toEqual(['leo']);
        expect(carriedWords(cov, cov.lines[1], IDS, () => '1A', (id) => id)).toBe('Same spots as 1A. witch comes in by the window.');
        expect(shotInFrame(p, 'row2', LINES)!.ids).toContain('witch');
    });
    it('a wide over the whole scene: she is not there when it starts and comes in during it', () => {
        const base = bare();
        const wide = { ...base, setups: [...base.setups, { ...base.setups[0], id: 'setup-w' }], lines: [...base.lines, { ...base.lines[0], id: 'line-w', setupId: 'setup-w', shotId: undefined, end: { lineId: 's8', sentenceIndex: 0 } }] };
        const cov = stageArrivals(room({ ...wide, actorPositions: spots } as SceneCoverage), facts());
        const st = shotStartState(cov, 'line-w', IDS);
        expect(st.actors.map((a) => a.id)).toEqual(['leo']);
        expect(st.offSet[0]).toMatchObject({ id: 'witch', comesIn: 'line-w' });
        expect(Object.keys(frameCoverage(cov, cov.lines.find((l) => l.id === 'line-w')!, IDS, 'end').actorPositions).sort()).toEqual(['leo', 'witch']);
    });
    it('someone who leaves (words) and is absent afterwards is gone in the later shots', () => {
        const tech = TECH.map((t, i) => (i === 5 ? { ...t, text: 'The WITCH climbs out through the window.' } : i > 5 ? { ...t, presence: { leo: 'present' } } : t)) as TechLine[];
        const cov = stageArrivals(room({ ...bare(), actorPositions: spots }), facts({ techLines: tech }));
        expect(ids(cov, 6)).toEqual(['leo', 'witch']);
        expect(cov.actorMoves!['line-row6'].witch).toMatchObject({ x: 2.25, y: 0.3 });   // she ends at the window
        expect([ids(cov, 7), ids(cov, 8)]).toEqual([['leo'], ['leo']]);
        // absent but the words never say she goes: she stays
        const quiet = TECH.map((t, i) => (i > 5 ? { ...t, presence: { leo: 'present' } } : t)) as TechLine[];
        expect(ids(stageArrivals(room({ ...bare(), actorPositions: spots }), facts({ techLines: quiet })), 8)).toEqual(['leo', 'witch']);
    });
    it('someone the script shows already in their place on a later line is not "coming in"', () => {
        const tech = TECH.map((t, i) => (i === 1 ? { ...t, text: 'On the bed, the WITCH sits, scowling.' } : t)) as TechLine[];
        expect(stageArrivals(room({ ...bare(), actorPositions: spots }), facts({ techLines: tech, placed: ['witch'] })).offSet).toBeUndefined();
    });
    it('a plan whose actor key is not the Bible id (live data) is matched by name', () => {
        const cov = stageArrivals(room({ ...bare(), actorPositions: { leo: spots.leo, 'auto-witch': { ...spots.witch, id: 'auto-witch' } } }), facts());
        expect(ids(cov, 1)).toEqual(['leo']);
        expect(ids(cov, 2)).toContain('auto-witch');
    });
    it('hand changes win: a hand start puts her in 1A; a hand "not in the room" holds; staging again keeps both', () => {
        const cov = leoScene();
        const hand = setActorStartOp(cov, 'line-row1', 'witch', { x: 3, y: 3, facingDeg: 0 });
        expect(ids(hand, 1)).toEqual(['leo', 'witch']);
        expect(ids(stageArrivals(hand, facts()), 1)).toEqual(['leo', 'witch']);
        // she is in the room already, so 1B does not put her back at the window
        expect(shotStartState(hand, 'line-row2', IDS).actors.find((a) => a.id === 'witch')!.start).toMatchObject({ x: 3, y: 3 });
        const out = setActorOffOp(hand, 'line-row1', 'witch', { off: true, by: 'hand' });
        expect(ids(out, 1)).toEqual(['leo']);
        expect(out.actorStarts?.['line-row1']).toBeUndefined();
        const inn = setActorOffOp(cov, 'line-row1', 'witch', { off: false, by: 'hand' });
        expect(ids(stageArrivals(inn, facts()), 1)).toEqual(['leo', 'witch']);
        const gone = setActorOffOp(cov, 'line-row4', 'leo', { off: true, by: 'hand' });
        expect(ids(stageArrivals(gone, facts()), 4)).toEqual(['witch']);
    });
    it('staging twice changes nothing; a scene with no technical lines is the same object; old saves have no marks', () => {
        const cov = leoScene();
        expect(stageArrivals(cov, facts())).toBe(cov);
        const old = room({ ...bare(), actorPositions: spots });
        expect(stageArrivals(old, facts({ techLines: [] }))).toBe(old);
        expect(autoBlockScene(old, { id: 'sc' }, PEOPLE)).toBe(old);
        expect(shotStartState(old, 'line-row1', IDS).offSet).toEqual([]);
    });
});

describe('an old saved scene', () => {
    it('adding a camera never changes who is in its shots', () => {
        const old = room({ ...bare(), actorPositions: spots });
        const plus = { ...old, setups: [...old.setups, { ...old.setups[0], id: 'new', x: 0, y: 0, aim: { x: 0, y: -1 } }] };
        expect(autoBlockScene(plus, { id: 'sc' }, PEOPLE, { arrivals: (c) => stageArrivals(c, facts()) }).offSet).toBeUndefined();
    });
});

describe('Part 1 — night', () => {
    it('reads the heading\'s time, not the place', () => {
        expect(isNightScene({ heading: HEADING })).toBe(true);
        expect(isNightScene({ heading: 'EXT. ROAD - DUSK' })).toBe(true);
        expect(isNightScene({ heading: 'INT. NIGHT CLUB - DAY' })).toBe(false);
        expect(isNightScene({ heading: "INT. LEO'S BEDROOM", timeOfDay: 'NIGHT' })).toBe(true);
    });
    it('a night room is laid with moonlight through the same window; a day room keeps its sun', () => {
        const [moon] = room(bare()).floorPlan.lights!, [sun] = room(bare(), false).floorPlan.lights!;
        expect(moon).toMatchObject({ kind: 'moon', preset: 'moonlight', warmth: 'cool', windowId: sun.windowId });
        expect(sun.kind).toBe('sun');
    });
    it('a saved day-lit night scene warns and is not changed', () => {
        const cov = room(bare(), false), was = JSON.stringify(cov);
        const f = checkNightLight(cov, { heading: HEADING });
        expect(f.map((x) => [x.ruleId, x.message, x.fix])).toEqual([['night-sun', 'This scene is NIGHT but the window light is sunlight.', 'Change it to moonlight']]);
        expect(JSON.stringify(cov)).toBe(was);
        expect(checkNightLight(room(bare()), { heading: HEADING })).toEqual([]);
        expect(checkNightLight(cov, { heading: 'INT. ROOM - DAY' })).toEqual([]);
    });
});

/* Maya Test 1A: the words name five, the camera's first frame sees two. */
const FIVE = ['maya', 'sal', 'deke', 'walt', 'june'];
function maya(aim = { x: 1, y: 1 }): Project {
    const at: Record<string, [number, number]> = { sal: [1, 1], deke: [1.6, 1], maya: [7, 1], walt: [8, 1], june: [9, 1] };
    const cov = {
        ...emptySceneCoverage('sc'),
        actorPositions: Object.fromEntries(FIVE.map((id) => [id, { id, name: id[0].toUpperCase() + id.slice(1), x: at[id][0], y: at[id][1], facingDeg: 90 }])),
        setups: [{ id: 'cam', label: '', lens: '50mm', x: 1, y: 4, aim, subjectIds: [], lineIds: ['s1'], order: 1 }],
        lines: [{ id: 'L', sceneId: 'sc', setupId: 'cam', status: 'approved', shotId: 'r', start: { lineId: 's1', sentenceIndex: 0 }, end: { lineId: 's1', sentenceIndex: 0 } }],
    } as unknown as SceneCoverage;
    const t = { id: 't', kind: 'action', text: 'MAYA stares at SAL, DEKE, WALT and JUNE.', sourceLineIds: ['s1'], presence: Object.fromEntries(FIVE.map((id) => [id, 'present'])) } as unknown as TechLine;
    return {
        id: 'p', scenes: [{ id: 'sc', heading: HEADING, order: 0, characterIds: FIVE, techLines: [t] }], coverage: { sc: cov },
        shotRows: [{ id: 'r', sceneId: 'sc', order: 0, action: t.text, techLineIds: ['t'], techLineId: 't', sourceLineIds: ['s1'], shotFraming: 'WS' }],
        bibleEntities: FIVE.map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1), type: 'character' })),
    } as unknown as Project;
}

describe('Part 2 — the words ↔ the first frame', () => {
    it('Leo 1A agrees after the fix; without it the camera also sees the WITCH', () => {
        expect(shotAgreement(projectOf(leoScene()), 'row1', LINES)).toMatchObject({ wordsName: ['leo'], cameraSees: ['leo'], extra: [], missing: [] });
        const p = projectOf(room({ ...bare(), actorPositions: spots }));
        const a = shotAgreement(p, 'row1', LINES)!;
        expect(a.extra).toEqual(['witch']);
        expect(agreementWarning(a, p.bibleEntities)).toBe('The words name LEO; the camera also sees WITCH.');
    });
    it('Maya 1A: five named, two seen → three missing, said plainly', () => {
        const p = maya(), a = shotAgreement(p, 'r', LINES)!;
        expect(a.missing.sort()).toEqual(['june', 'maya', 'walt']);
        expect(agreementWarning(a, p.bibleEntities)).toBe('The words name Maya, Sal, Deke, Walt, June; the camera sees Sal, Deke.');
    });
    it('a move that starts on five and ends on two is said', () => {
        const p = maya({ x: 5, y: 1 });
        const wide = { ...p.coverage!.sc, setups: [{ ...p.coverage!.sc.setups[0], lens: '24mm' as const, x: 5, y: 14, aim: { x: 5, y: 1 } }] };
        const cov = setCameraMoveOp(wide, 'L', { end: { x: 1, y: 4, aim: { x: 1, y: 1 } }, path: 'straight' });
        const a = shotAgreement({ ...p, coverage: { sc: cov }, shotRows: p.shotRows.map((r) => ({ ...r, focalLength: '50mm' as const })) }, 'r', LINES)!;
        expect([a.missing, a.cameraSees.length]).toEqual([[], 5]);
        expect(moveEndWords(a, p.bibleEntities)).toBe('Starts on 5, ends on Sal and Deke.');
    });
    it('the change is said when it happens', () => {
        const p = maya({ x: 5, y: 1 }), wide = { ...p, coverage: { sc: { ...p.coverage!.sc, setups: [{ ...p.coverage!.sc.setups[0], x: 5, y: 14, aim: { x: 5, y: 1 } }] } } };
        expect(shotAgreement(wide, 'r', LINES)!.missing).toEqual([]);
        expect(agreementChange('1A', shotAgreement(wide, 'r', LINES), shotAgreement(maya(), 'r', LINES), p.bibleEntities)).toEqual(["1A's first frame no longer sees Maya, Walt and June."]);
    });
    it('a line of dialogue names its speaker; the listener in frame is not "extra"', () => {
        const a = shotAgreement(projectOf(leoScene()), 'row3', LINES)!;
        expect(a.wordsName).toEqual(['witch']);
        expect(a.extra).toEqual([]);
    });
    it('the split copy is for who the camera sees', () => {
        const p = maya(), row = p.shotRows[0], a = shotAgreement(p, 'r', LINES)!;
        const copy = { ...row, ...splitCast(row, a) };
        expect(shotAgreement({ ...p, shotRows: [copy] }, 'r', LINES)).toMatchObject({ extra: [], missing: [] });
    });
    it('no technical lines / no camera / an insert = nothing to compare', () => {
        const p = maya();
        expect(shotAgreement({ ...p, scenes: p.scenes.map((s) => ({ ...s, techLines: [] })) }, 'r', LINES)).toBeNull();
        expect(shotAgreement({ ...p, coverage: {} }, 'r', LINES)).toBeNull();
        expect(shotAgreement({ ...p, shotRows: p.shotRows.map((r) => ({ ...r, shotFraming: 'INS' as never })) }, 'r', LINES)).toBeNull();
    });
});

/* Step 1 (owner 2026-12-02, A-1): Leo 1B said "In frame: Leo, Witch" AND "The words name Witch, Leo; the camera sees Leo." */
describe('Leo 1B — she comes in during the shot', () => {
    /** 1B: LEO in the left of the room; the WITCH starts in the window (2.25, 0) and walks to `to`; a static camera. */
    const oneB = (cam: { x: number; y: number; aim: { x: number; y: number }; mm: string }, leo: { x: number; y: number }, to: { x: number; y: number }, over: Partial<ShotRow> = {}): Project => {
        const base = leoScene();
        const cov = {
            ...base,
            actorPositions: { ...base.actorPositions, leo: { ...base.actorPositions.leo, ...leo } },
            setups: base.setups.map((s) => (s.id === 'setup-row2' ? { ...s, x: cam.x, y: cam.y, aim: cam.aim } : s)),
            actorMoves: { 'line-row2': { witch: { ...to, facingDeg: 90 } } },
        } as SceneCoverage;
        // live data: the script read wrote the lines' people into every shot
        return projectOf(cov, { shotRows: rowsOf().map((r, i) => ({ ...r, characterIds: i === 0 ? ['leo'] : ['leo', 'witch'], ...(r.id === 'row2' ? { focalLength: cam.mm, ...over } : {}) }) as ShotRow) });
    };
    /** Looks along y = 2.5 from the West wall, away from the window; LEO and where she ends are in it. */
    const endsIn = (over: Partial<ShotRow> = {}) => oneB({ x: 0.1, y: 2.5, aim: { x: 4, y: 2.5 }, mm: '50mm' }, { x: 2, y: 2.5 }, { x: 2.8, y: 2.5 }, over);
    /** A tight lens along y = 1.5: she starts above it and ends below it, so only her walk crosses it. */
    const crosses = () => oneB({ x: 0.1, y: 1.5, aim: { x: 4, y: 1.5 }, mm: '85mm' }, { x: 3.5, y: 1.5 }, { x: 2.25, y: 3.4 });
    const row2 = (p: Project) => p.shotRows.find((r) => r.id === 'row2')!;
    const castOf = (p: Project) => shotCast(row2(p), LINES, p.bibleEntities, p);

    it('her walk starts in the window opening; one who goes out still ends just inside it', () => {
        const cov = leoScene();
        const entry = openingEntry(cov.floorPlan, cov.offSet!['line-row2'].witch.openingId)!;
        expect(entry.at).toMatchObject({ x: 2.25, y: 0 });
        expect(shotStartState(cov, 'line-row2', IDS).actors.find((a) => a.id === 'witch')!.start).toEqual(entry.at);
        expect(entry.spot).toMatchObject({ x: 2.25, y: 0.3 });
    });
    it('not seen at frame one, seen at the end → no warning; "Starts on LEO, ends on LEO and WITCH."', () => {
        const p = endsIn(), a = shotAgreement(p, 'row2', LINES)!;
        expect(a.cameraSees).toEqual(['leo']);
        expect([a.missing, a.extra]).toEqual([[], []]);
        expect(agreementWarning(a, p.bibleEntities)).toBeNull();
        expect(moveEndWords(a, p.bibleEntities)).toBe('Starts on LEO, ends on LEO and WITCH.');
    });
    it('seen at neither end, but she crosses the lens mid-walk → no warning', () => {
        const p = crosses(), a = shotAgreement(p, 'row2', LINES)!;
        expect(shotInFrame(p, 'row2', LINES)!.ids).toEqual(['leo']);
        expect(shotInFrame(p, 'row2', LINES, 'end')!.ids).toEqual(['leo']);
        expect(agreementWarning(a, p.bibleEntities)).toBeNull();
        expect(castOf(p).inShot).toEqual(['leo', 'witch']);
    });
    it('a camera that never sees her still warns', () => {
        const p = oneB({ x: 0.1, y: 2.5, aim: { x: 4, y: 2.5 }, mm: '85mm' }, { x: 2, y: 2.5 }, { x: 2.25, y: 1 });
        expect(agreementWarning(shotAgreement(p, 'row2', LINES), p.bibleEntities)).toBe('The words name WITCH; the camera sees LEO.');
        expect(shotFrameNames(castOf(p), p.bibleEntities)).toEqual({ inFrame: 'First frame: LEO', inShot: 'In the shot: LEO', offFrame: 'Off frame: WITCH' });
    });
    it('the row says two true lines; the card has the same people; the still gets the first frame, a video everyone', () => {
        const p = endsIn(), cast = castOf(p);
        expect(shotFrameNames(cast, p.bibleEntities)).toEqual({ inFrame: 'First frame: LEO', inShot: 'In the shot: LEO, WITCH (comes in)', offFrame: null });
        expect(cardCastIds(cast)).toEqual(['leo', 'witch']);
        expect([cast.inFrame, cast.linked]).toEqual([['leo'], []]);
        expect(buildShotPackage(row2(p), p, LINES).present.map((x) => x.id)).toEqual(['leo']);
        expect(buildShotPackage(row2(p), p, LINES, 'whole-shot').present.map((x) => x.id)).toEqual(['leo', 'witch']);
    });
    it('the shots after hers do not say "comes in"; taken off the shot = not in its cast', () => {
        const p = endsIn();
        expect(shotCast(p.shotRows[2], LINES, p.bibleEntities, p).comesIn).toEqual([]);
        expect(castOf(endsIn({ castExcludeIds: ['witch'] })).inShot).toEqual(['leo']);
    });
    it('a plan whose actor key is not the Bible id: the same row', () => {
        const cov = stageArrivals(room({ ...bare(), actorPositions: { leo: spots.leo, 'auto-witch': { ...spots.witch, id: 'auto-witch' } } }), facts());
        const p = projectOf(cov);
        expect(shotFrameNames(shotCast(p.shotRows[1], LINES, p.bibleEntities, p), p.bibleEntities).inShot).toBe('In the shot: LEO, WITCH (comes in)');
    });
    it('someone who leaves during the shot "(goes out)"', () => {
        const tech = TECH.map((t, i) => (i === 5 ? { ...t, text: 'The WITCH climbs out through the window.' } : i > 5 ? { ...t, presence: { leo: 'present' } } : t)) as TechLine[];
        const p = projectOf(stageArrivals(room({ ...bare(), actorPositions: spots }), facts({ techLines: tech })));
        p.scenes[0].techLines = tech;
        const words = (n: number) => shotFrameNames(shotCast(p.shotRows[n - 1], LINES, p.bibleEntities, p), p.bibleEntities).inShot;
        expect([words(5), words(6), words(7)]).toEqual(['In the shot: LEO, WITCH', 'In the shot: LEO, WITCH (goes out)', 'In the shot: LEO']);
    });
    it('a shot added by hand keeps its person: not on the lines = a hand link', () => {
        const extra = { id: 'cat', name: 'CAT', type: 'character' };
        const base = endsIn({ characterIds: ['leo', 'witch', 'cat'] });
        const p = { ...base, bibleEntities: [...base.bibleEntities, extra] } as Project;
        const cast = castOf(p);
        expect([cast.linked, cast.inFrame, cast.inShot]).toEqual([['cat'], ['leo', 'cat'], ['leo', 'witch', 'cat']]);
        expect(shotFrameNames(cast, p.bibleEntities).inFrame).toBe('First frame: LEO');   // the camera does not see the cat
    });
    it('an old shot with no technical lines: hand links and words as before', () => {
        const p = endsIn({ techLineId: undefined, techLineIds: undefined, scriptSpans: [] });
        const cast = castOf(p);
        expect([cast.linked, cast.inFrame]).toEqual([['leo', 'witch'], ['leo', 'witch']]);
        expect(shotFrameNames(cast, p.bibleEntities)).toMatchObject({ inFrame: 'In frame: LEO, WITCH', inShot: null });
    });
    it('the script read\'s own copy of the people does not make a listener "named"; Maya 1A still warns with it', () => {
        expect(shotAgreement(endsIn(), 'row3', LINES)!.wordsName).toEqual(['witch']);
        const m = maya(), p = { ...m, shotRows: m.shotRows.map((r) => ({ ...r, characterIds: FIVE })) };
        expect(agreementWarning(shotAgreement(p, 'r', LINES), p.bibleEntities)).toBe('The words name Maya, Sal, Deke, Walt, June; the camera sees Sal, Deke.');
        expect(shotCast(p.shotRows[0], LINES, p.bibleEntities, p).inFrame).toEqual(['sal', 'deke']);
    });
});

describe('the doors (the open project)', () => {
    const cov = () => readSceneCoverage('sc')!;   // as shown: the script is read live (Step 4), nothing of it is saved
    beforeEach(() => {
        useProjectStore.setState({ project: projectOf(bare()) });
        useScreenplayStore.setState({ document: { id: 'd', title: 'Leo', lines: LINES } as never });
    });
    it('pick the room + block: moonlight, and the WITCH comes in at 1B', () => {
        expect(pickRoom('sc', 'bedroom').words).toContain('moonlight');
        blockScene('sc');
        expect(cov().floorPlan.lights![0].kind).toBe('moon');
        expect([ids(cov(), 1), ids(cov(), 2)]).toEqual([['leo'], ['leo', 'witch']]);
        expect(shotAgreementWords('row1').warning).toBeNull();
    });
    it('blocked first, the room picked later: the window is found then', () => {
        blockScene('sc');
        pickRoom('sc', 'bedroom');
        expect(shotStartState(cov(), 'line-row1', IDS).offSet[0].opening).toBe('window');
        expect(shotStartState(cov(), 'line-row2', IDS).actors.find((a) => a.id === 'witch')?.comesInBy).toBe('window');
    });
    it('"Not in the room" / "In the room" / as the script says — one function, one undo', () => {
        pickRoom('sc', 'bedroom'); blockScene('sc');
        setShotActorInRoom('sc', 'line-row1', 'witch', true);
        expect(ids(cov(), 1)).toEqual(['leo', 'witch']);
        setShotActorInRoom('sc', 'line-row1', 'witch', null);
        expect(ids(cov(), 1)).toEqual(['leo']);
        setShotActorInRoom('sc', 'line-row5', 'leo', false);
        expect(ids(cov(), 5)).toEqual(['witch']);
        undoCoverage();
        expect(ids(cov(), 5)).toEqual(['leo', 'witch']);
        setShotActorStart('sc', 'line-row1', 'witch', { x: 3, y: 3, facingDeg: 0 });
        expect(ids(cov(), 1)).toEqual(['leo', 'witch']);
    });
    it('a saved night scene in sunlight: the rule says it, one click changes it', () => {
        useProjectStore.setState({ project: projectOf(room(bare(), false)) });
        const p = useProjectStore.getState().project!;
        const f = coverageCheckOf(p, 'sc', cov(), { lines: LINES }).findings.find((x) => x.ruleId === 'night-sun')!;
        expect(cov().floorPlan.lights![0].kind).toBe('sun');
        swapLight('sc', f.lightId!, 'moonlight');
        expect(cov().floorPlan.lights!.map((l) => l.kind)).toEqual(['moon']);
    });
    it('turning the camera away says so; "Split into a new shot" keeps the words and adds a shot after it', () => {
        useProjectStore.setState({ project: projectOf(room({ ...bare(), actorPositions: spots })) });
        expect(shotAgreementWords('row1').agreement!.extra).toEqual(['witch']);
        const before = useProjectStore.getState().project!.shotRows.find((r) => r.id === 'row1')!;
        const got = splitShotByCamera('row1');
        const rows = [...useProjectStore.getState().project!.shotRows].sort((a, b) => a.order - b.order);
        expect(rows[1].id).toBe(got.shotId);
        expect(rows[0]).toMatchObject({ action: before.action, techLineIds: ['t1'], characterIds: [] });
        expect(shotAgreementWords(got.shotId).warning).toBeNull();
        expect(shotAgreementWords('row1').warning).not.toBeNull();
        const mark = newsMark();
        aimCamera('sc', 'setup-row2', { x: 0.2, y: 3.9 });
        expect(newsSince(mark).join(' ')).toMatch(/first frame no longer sees LEO and WITCH|no longer sees WITCH and LEO/);
    });
});

describe('Part 3 — where they stand, in words', () => {
    const cov = room({ ...bare(), actorPositions: spots });
    it('on a bed by a window = "on the bed, by the window"', () => {
        expect(standWords(cov, spots.leo, 'leo')).toBe('on the bed, by the window');
        expect(standWords(cov, spots.witch, 'witch')).toBe('on the bed, by the window');
        expect(atPlaceWords(cov, spots.leo, 'leo')).toBe('on the bed');
    });
    it('"just inside" only with no piece there; an unnamed opening still has a name', () => {
        expect(standWords(cov, { x: 4.3, y: 2.2 }, 'x')).toBe('just inside the door');
        const unnamed = { ...cov, floorPlan: { ...cov.floorPlan, openings: cov.floorPlan.openings!.map((o) => ({ ...o, name: '' })) } };
        expect(standWords(unnamed, { x: 4.3, y: 2.2 }, 'x')).toBe('just inside the door');
    });
});

/* Step 2 (owner 2026-12-02): ONE reader for who is in a shot — lib/shot-read.ts. */
describe('one reader: the row, the card, the picture and the warning name the same people', () => {
    const named = (list: readonly string[], p: Project) => list.map((id) => p.bibleEntities.find((e) => e.id === id)!.name);
    const bare5 = () => maya({ x: 5, y: 1 });
    const leo = projectOf(leoScene());
    const leoLive = projectOf(leoScene(), { shotRows: rowsOf().map((r, i) => ({ ...r, characterIds: i === 0 ? ['leo'] : ['leo', 'witch'] })) });
    const leoTurned = (() => {   // 1B's camera looks along the room: she walks into it
        const c = leoScene();
        return projectOf({ ...c, actorPositions: { ...c.actorPositions, leo: { ...c.actorPositions.leo, x: 2, y: 2.5 } },
            setups: c.setups.map((s) => (s.id === 'setup-row2' ? { ...s, x: 0.1, y: 2.5, aim: { x: 4, y: 2.5 } } : s)),
            actorMoves: { 'line-row2': { witch: { x: 2.8, y: 2.5, facingDeg: 90 } } } } as SceneCoverage,
        { shotRows: rowsOf().map((r) => ({ ...r, ...(r.id === 'row2' ? { focalLength: '50mm' } : {}) }) as ShotRow) });
    })();
    const all: [string, Project, string][] = [
        ...([['Leo', leo], ['Leo with the script read\'s copies', leoLive], ['Leo, 1B turned', leoTurned]] as [string, Project][])
            .flatMap(([n, p]) => p.shotRows.map((r): [string, Project, string] => [`${n} ${r.id}`, p, r.id])),
        ['Maya 1A (two seen)', maya(), 'r'], ['Maya 1A (aimed at the middle)', bare5(), 'r'],
    ];
    it.each(all)('%s', (_n, p, id) => {
        const was = structuredClone(p);
        const row = p.shotRows.find((r) => r.id === id)!, read = readShot(p, id, LINES)!, cast = shotCast(row, LINES, p.bibleEntities, p), a = shotAgreement(p, id, LINES)!;
        const words = shotFrameNames(cast, p.bibleEntities), sort = (x: readonly string[]) => [...x].sort();
        const bare = (line: string) => sort(line.replace(/^[^:]*: /, '').replace(/ \([^)]*\)/g, '').split(', ').filter((x) => x !== 'nobody'));
        // the first frame: the row · the picture's people (package + reader) · the warning
        expect(bare(words.inFrame)).toEqual(sort(named(read.start!.seen, p)));
        expect(sort(cast.inFrame)).toEqual(sort(read.start!.seen));
        expect(sort(read.picture)).toEqual(sort(read.start!.seen));
        expect(sort(buildShotPackage(row, p, LINES).present.map((x) => x.id))).toEqual(sort(read.picture));
        expect(sort(a.cameraSees)).toEqual(sort(read.start!.seen));
        // the whole shot: the row · the card's Cast · a video's people
        expect(bare(words.inShot!)).toEqual(sort(named(read.cast, p)));
        expect(sort(cardCastIds(cast))).toEqual(sort(read.cast));
        expect(sort(buildShotPackage(row, p, LINES, 'whole-shot').present.map((x) => x.id))).toEqual(sort(read.ingredients));
        // the warning's words and the reader's are one; whoever it calls missing is in no list
        expect(a).toEqual(read.agreement);
        expect(a.wordsName).toEqual(read.words.named);
        expect(a.missing.filter((x) => read.picture.includes(x))).toEqual([]);
        // reading writes nothing
        expect(p).toEqual(was);
    });
    it('the read\'s own fields: 1B of the turned camera', () => {
        const r = readShot(leoTurned, 'row2', LINES)!;
        expect(r.words).toMatchObject({ from: 'tech-lines', present: ['leo', 'witch'], named: ['witch'], speakers: [] });
        expect([r.start!.seen, r.start!.unseen, r.start!.away, r.start!.camera.lensMm]).toEqual([['leo'], ['witch'], [], 50]);
        expect([...r.end!.seen].sort()).toEqual(['leo', 'witch']);
        expect(r.during).toEqual({ comesIn: ['witch'], goesOut: [], walks: ['witch'], cameraMoves: false });
        expect([r.byCamera, r.cast, r.picture, r.lineId]).toEqual([true, ['leo', 'witch'], ['leo'], 'line-row2']);
        expect(r.measuredSize).toBeTruthy();
        expect(readShot(leoTurned, 'row1', LINES)!.start!.away).toEqual(['witch']);
        expect(readShot(leoTurned, 'row3', LINES)!.words.speakers).toEqual(['witch']);
        expect(readShot(leoTurned, 'nope', LINES)).toBeNull();
    });
    it('an ingredient switched off leaves the picture, not the shot', () => {
        const p = { ...leo, shotRows: leo.shotRows.map((r) => (r.id === 'row3' ? { ...r, ingredientsOff: ['cast:witch'] } : r)) };
        const r = readShot(p, 'row3', LINES)!;
        expect([r.cast, r.picture, r.ingredients]).toEqual([['leo', 'witch'], ['leo'], ['leo']]);
    });
    it('taken off the shot but still in the lens: no face, not in the package, not a name the picture text may say', async () => {
        const p = { ...leo, bibleEntities: [...leo.bibleEntities, { id: 'loc', name: "LEO'S BEDROOM", type: 'location' } as never],
            shotRows: leo.shotRows.map((r) => (r.id === 'row3' ? { ...r, locationId: 'loc', castExcludeIds: ['witch'] } : r)) } as Project;
        useProjectStore.setState({ project: p });
        useScreenplayStore.setState({ document: { id: 'd', title: 'Leo', lines: LINES } as never });
        expect(readShot(p, 'row3', LINES)!.start!.seen).toContain('witch');
        expect(readShot(p, 'row3', LINES)!.picture).toEqual(['leo']);
        const { facts } = await currentShotFacts('row3');
        expect(facts!.people.map((x) => x.id)).toEqual(['leo']);
        expect(facts!.notInFrame).toContain('WITCH');
    });
    it('no camera yet: the words\' people, and the row says where they come from', () => {
        const p = { ...leo, coverage: {} }, r = readShot(p, 'row2', LINES)!;
        expect([r.byCamera, r.start, r.cast, r.words.present]).toEqual([false, null, ['leo', 'witch'], ['leo', 'witch']]);
        expect(shotFrameNames(shotCast(p.shotRows[1], LINES, p.bibleEntities, p), p.bibleEntities).inFrame).toBe('In frame (from the script): LEO, WITCH');
    });
});

describe('the director\'s own adds (castAddIds)', () => {
    const base = projectOf(leoScene());
    const withRow3 = (over: Partial<ShotRow>): Project => ({ ...base, shotRows: base.shotRows.map((r) => (r.id === 'row3' ? { ...r, ...over } : r)) });
    const read = (over: Partial<ShotRow>) => readShot(withRow3(over), 'row3', LINES)!;
    it('someone ALREADY on the lines: a hand add is kept; the script read\'s copy is not one', () => {
        expect(read({}).words.named).toEqual(['witch']);
        expect(read({ characterIds: ['leo', 'witch'] }).words.named).toEqual(['witch']);
        expect(read({ characterIds: ['leo', 'witch'], castAddIds: ['leo'] }).words.named).toEqual(['witch', 'leo']);
        const p = withRow3({ castAddIds: ['leo'] }), row = p.shotRows[2];
        expect(shotCast(row, LINES, p.bibleEntities, p).linked).toEqual(['leo']);
        // a re-read of the lines and a save + load keep it
        expect(reattachRow(row, ['t3'], [TECH[2]], shotFieldsOfLines([TECH[2]], p.scenes[0], LINES, p.bibleEntities)).castAddIds).toEqual(['leo']);
        expect(JSON.parse(JSON.stringify(row)).castAddIds).toEqual(['leo']);
    });
    it('✕ still wins: not named, not in the cast, not in the picture', () => {
        const r = read({ castAddIds: ['leo'], castExcludeIds: ['leo'] });
        expect([r.words.named, r.cast, r.picture]).toEqual([['witch'], ['witch'], ['witch']]);
        const old = readShot({ ...withRow3({}), shotRows: base.shotRows.map((x) => ({ ...x, techLineIds: undefined, techLineId: undefined, castAddIds: ['leo'], castExcludeIds: ['leo'] })) }, 'row3', LINES)!;
        expect(old.cast).not.toContain('leo');
    });
    it('an add of someone the lines only talk about never puts them in the room', () => {
        const tech = TECH.map((t) => (t.id === 't3' ? { ...t, presence: { leo: 'mentioned', witch: 'present' } } : t)) as TechLine[];
        const p = { ...withRow3({ castAddIds: ['leo'] }), scenes: [{ ...base.scenes[0], techLines: tech }] };
        expect(readShot(p, 'row3', LINES)!.cast).toEqual(['witch']);
    });
    it('an old save: an id that is not on the lines still counts as added by hand, and nothing is written', () => {
        const cat = { id: 'cat', name: 'CAT', type: 'character' } as unknown as Project['bibleEntities'][number];
        const old = { ...withRow3({ characterIds: ['leo', 'witch', 'cat'] }), bibleEntities: [...base.bibleEntities, cat] };
        const was = structuredClone(old), r = readShot(old, 'row3', LINES)!;
        expect(r.words.named).toEqual(['witch', 'cat']);
        expect([r.picture, r.agreement!.missing]).toEqual([['leo', 'witch', 'cat'], ['cat']]);
        const now = readShot({ ...old, shotRows: old.shotRows.map((x) => (x.id === 'row3' ? { ...x, characterIds: ['leo', 'witch'], castAddIds: ['cat'] } : x)) }, 'row3', LINES)!;
        expect(now).toEqual(r);   // the same as if it were in castAddIds
        expect(old).toEqual(was);
    });
    it('"Split into a new shot" (button = AD, one function) writes them, and one undo takes them back', () => {
        useProjectStore.setState({ project: projectOf(room({ ...bare(), actorPositions: spots })) });
        useScreenplayStore.setState({ document: { id: 'd', title: 'Leo', lines: LINES } as never });
        const before = useProjectStore.getState().project!.shotRows.map((r) => r.id);
        const { shotId } = splitShotByCamera('row1');
        const rows = () => useProjectStore.getState().project!.shotRows;
        expect([...rows().find((r) => r.id === shotId)!.castAddIds!].sort()).toEqual(['leo', 'witch']);
        expect(rows().find((r) => r.id === 'row1')!.castAddIds).toBeUndefined();
        // both are named on the copy, so turning its camera away later will warn
        expect(readShot(useProjectStore.getState().project!, shotId, LINES)!.words.named.sort()).toEqual(['leo', 'witch']);
        undoCoverage();
        expect(rows().map((r) => r.id)).toEqual(before);
        expect(rows().some((r) => r.castAddIds)).toBe(false);
    });
});

/* Step 3 (owner 2026-12-02, R3 + decision 1): the camera never rewrites the shot; the words side is watched. */
describe('THE CAMERA NEVER REWRITES THE SHOT', () => {
    const live = () => useProjectStore.getState().project!;
    const row = () => live().shotRows[0];
    const setup = () => live().coverage!.sc.setups[0];
    const read = () => readShot(live(), 'r', LINES)!;
    /** Maya 1A in a hall, its camera back far enough to see all five; as an old project saved it. */
    const five = (over: Partial<ShotRow> = {}, cam: Partial<CameraSetup> = {}) => {
        const p = maya();
        useProjectStore.setState({ project: {
            ...p,
            shotRows: p.shotRows.map((r) => ({ ...r, focalLength: '50mm', characterIds: [...FIVE], shotComposition: 'group', shotFraming: 'FS', ...over }) as ShotRow),
            coverage: { sc: { ...p.coverage!.sc, floorPlan: { ...HALL, actors: [] }, setups: [{ ...p.coverage!.sc.setups[0], x: 5, y: 14, aim: { x: 5, y: 1 }, subjectIds: [...FIVE], ...cam }] } },
        } as Project });
        useScreenplayStore.setState({ document: { id: 'd', title: 'Maya', lines: LINES } as never });
    };
    const kept = () => structuredClone({ on: setup().subjectIds, hand: setup().subjectsByHand, comp: row().shotComposition, cast: row().characterIds });
    const saidBy = (fn: () => void) => { const m = newsMark(); fn(); return newsSince(m); };

    it('turn 1A\'s camera: who it is on, Single / Group and the cast stay; the news names who left; undo restores the cone', () => {
        five();
        expect(read().agreement!.missing).toEqual([]);
        const was = kept(), project = structuredClone(live().coverage);
        const said = saidBy(() => aimCamera('sc', 'cam', { x: 0, y: 1 }));
        expect(kept()).toEqual(was);
        expect(said.join(' ')).toContain("1A's first frame no longer sees Maya, Walt and June.");
        expect(coverageWithSubjects(live().coverage!.sc).setups[0].subjectIds.sort()).toEqual(['deke', 'sal']);   // "On" is shown live
        undoCoverage();
        expect(live().coverage).toEqual(project);
        expect(read().agreement!.missing).toEqual([]);
    });
    it('a person moved out of the cone, a camera moved, a lens: nothing of the shot is rewritten; the person is named', () => {
        five();
        const was = kept();
        expect(saidBy(() => moveActor('sc', 'maya', { x: 30, y: 14 })).join(' ')).toContain("1A's first frame no longer sees Maya.");
        expect(kept()).toEqual(was);
        expect(saidBy(() => moveActor('sc', 'maya', { x: 7, y: 1 })).join(' ')).toContain("1A's first frame now sees Maya.");
        moveCamera('sc', 'cam', { x: 5, y: 8 });
        setShotCamera('r', { lens: '85mm' });
        expect(kept()).toEqual(was);
    });
    it('the AD\'s tool result carries the same line', async () => {
        five();
        const r = await saidWith(async () => { aimCamera('sc', 'cam', { x: 0, y: 1 }); return { ok: true, message: 'Turned.' }; });
        expect(r.message).toContain("no longer sees Maya, Walt and June");
    });
    it('a size the DIRECTOR set survives a move and the mismatch is said, on the card too', () => {
        five({ shotFraming: 'MS', cameraSetBy: 'user' });
        moveCamera('sc', 'cam', { x: 5, y: 12 });
        expect([row().shotFraming, row().cameraSetBy]).toEqual(['MS', 'user']);
        const measured = read().measuredSize!;
        expect(measured).not.toBe('MS');
        expect(shotAgreementWords('r').size).toMatch(/^1A is set Medium; the camera now frames it as an? .+\.$/);
        // said when it starts or changes, not on every move
        five({ shotFraming: 'FS', cameraSetBy: 'user' });
        five({ shotFraming: read().measuredSize!, cameraSetBy: 'user' });
        expect(shotAgreementWords('r').size).toBeNull();
        expect(saidBy(() => moveCamera('sc', 'cam', { x: 5, y: 8 })).join(' ')).toMatch(/1A is set .+; the camera now frames it as/);
        undoCoverage();
        const now = saidBy(() => setShotCamera('r', { size: 'MS' }));
        expect(now.join(' ')).toContain('1A is set Medium; the camera now frames it as');
        expect(saidBy(() => moveCamera('sc', 'cam', { x: 5.1, y: 14 })).join(' ')).not.toContain('is set Medium');
        expect(row().shotFraming).toBe('MS');
    });
    it.each([undefined, 'cinematographer'] as const)('a size the APP chose (%s) follows the camera, and that is said; one undo puts both back', (by) => {
        five({ shotFraming: 'CU', cameraSetBy: by });
        const at = { x: setup().x, y: setup().y };
        const said = saidBy(() => moveCamera('sc', 'cam', { x: 5, y: 12 }));
        expect(row().shotFraming).toBe(read().measuredSize);
        expect(row().shotFraming).not.toBe('CU');
        expect(row().cameraSetBy).toBe(by);                 // following never turns it into the director's
        expect(said.join(' ')).toMatch(/Size follows the camera: 1A is now .+ \(was Close-Up\)\./);
        undoCoverage();
        expect([row().shotFraming, setup().x, setup().y]).toEqual(['CU', at.x, at.y]);
    });
    it('a size asked by name (the AD\'s "make 1A a full shot") is the director\'s, and saves over the one they set before', () => {
        five({ shotFraming: 'CU', cameraSetBy: 'user' });
        const seen = shotAgreementWords('r').size;
        expect(seen).toContain('1A is set Close-Up');
        sizeShotByDistance('r', read().measuredSize!);      // the camera is there already
        expect(row().shotFraming).toBe(read().measuredSize);
        five({ shotFraming: read().measuredSize! });        // the app had chosen that very size: asking makes it theirs
        sizeShotByDistance('r', read().measuredSize!);
        expect(row().cameraSetBy).toBe('user');
        sizeShotByDistance('r', 'WS');
        expect([row().shotFraming, row().cameraSetBy, read().measuredSize]).toEqual(['WS', 'user', 'WS']);
    });
    it('the words side: "only mentioned" on a line, a person taken off / added, a size set — each fires the news', () => {
        five();
        aimCamera('sc', 'cam', { x: 0, y: 1 });
        const mentioned = saidBy(() => { setWhoIsOnLine('sc', 't', 'sal', 'mentioned'); });
        // talked about on every line he is on = not on screen at all: out of the frame and out of the words
        expect(mentioned).toEqual(["1A's first frame no longer sees Sal.", '1A: The words name Maya, Deke, Walt, June; the camera sees Deke.']);
        expect(saidBy(() => { editTechLine('sc', 't', 'MAYA stares at DEKE.'); }).join(' ')).toContain('1A: The words name Maya, Deke;');
        const st = useProjectStore.getState();
        const off = saidBy(() => watchAgreement(() => st.updateShotRow('r', { castExcludeIds: ['maya'] })));
        expect(off).toEqual(['1A: the words and the first frame agree again.']);
        const add = saidBy(() => watchAgreement(() => st.updateShotRow('r', { castAddIds: ['june'] })));
        expect(add.join(' ')).toMatch(/1A: The words name .*June/);
        expect(() => removeTechLine('sc', 't')).toThrow('only line');
    });
    it('words that agree again are said; a change that touches nothing says nothing', () => {
        five();
        useProjectStore.getState().updateShotRow('r', { castExcludeIds: [] });
        aimCamera('sc', 'cam', { x: 0, y: 1 });
        expect(saidBy(() => watchAgreement(() => useProjectStore.getState().updateShotRow('r', { castExcludeIds: ['maya', 'walt', 'june'] })))).toEqual(['1A: the words and the first frame agree again.']);
        expect(agreementNews(live(), live())).toEqual([]);
    });
    it('setSetupSubjects is the hand door: subjectsByHand + Single / Two-shot; meant follows; nobody picked clears it', () => {
        five();
        expect(read().meant).toEqual(read().words.named);   // an old setup's copy decides nothing
        setSetupSubjects('sc', 'cam', ['sal', 'deke']);
        expect([setup().subjectIds, setup().subjectsByHand, row().shotComposition]).toEqual([['sal', 'deke'], true, 'two-shot']);
        expect(read().meant).toEqual(['sal', 'deke']);
        aimCamera('sc', 'cam', { x: 20, y: 14 });           // the hand pick stays, shown and in the words
        expect(coverageWithSubjects(live().coverage!.sc).setups[0].subjectIds).toEqual(['sal', 'deke']);
        expect([setup().subjectIds, row().shotComposition]).toEqual([['sal', 'deke'], 'two-shot']);
        setSetupSubjects('sc', 'cam', []);
        expect(setup().subjectsByHand).toBeUndefined();
        expect(read().meant).toEqual(read().words.named);
        expect(JSON.parse(JSON.stringify(setup()))).not.toHaveProperty('subjectsByHand');
    });
    it('an old save: reading, showing and wording it writes nothing; a camera the director moved is worded by what it sees', () => {
        five({}, { byHand: true, x: 1, y: 4, aim: { x: 1, y: 1 } });
        const was = structuredClone(live());
        read(); coverageWithSubjects(live().coverage!.sc); shotAgreementWords('r');
        expect(withFocus(live().coverage!.sc, IDS, live().bibleEntities).setups[0].subjectIds.sort()).toEqual(['deke', 'sal']);
        expect(live()).toEqual(was);
    });
});

describe('THE CAMERA NEVER REWRITES THE SHOT (guard)', () => {
    const dir = path.resolve(__dirname, '../components');
    const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
    const all = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
    const MAIN = path.join(dir, 'coverage/coverage-actions.ts');
    /** One exported action's own text. */
    const body = (name: string) => { const s = code(MAIN), i = s.search(new RegExp(`(export const ${name} = |function ${name}\\()`)); return s.slice(i, s.indexOf('\nexport ', i + 8)); };
    it('who a shot is on and Single / Two-shot / Group have one writer: the hand door', () => {
        const hand = body('setSetupSubjects');
        expect(hand).toContain('subjectsByHand');
        const WRITES = [/updateCoverageSetup\([^;]*subjectIds/, /updateShotRow\([^;]*(shotComposition|characterIds)/];
        for (const f of all(dir)) {
            const text = f === MAIN ? code(f).replace(hand, '') : code(f);
            for (const w of WRITES) expect(`${path.relative(dir, f)} ${w.test(text) ? 'writes' : 'ok'}`).toBe(`${path.relative(dir, f)} ok`);
        }
        expect(WRITES.every((w) => w.test(hand) || w.source.includes('characterIds'))).toBe(true);   // the scan does see a write
    });
    it('no action calls the hand door by itself: only the two screens\' "On" picks (the AD tool is outside this folder)', () => {
        const calls = all(dir).filter((f) => /\bsetSetupSubjects\(/.test(code(f).replace(/function setSetupSubjects\(/, ''))).map((f) => path.relative(dir, f)).sort();
        expect(calls).toEqual(['coverage/CoveragePage.tsx', 'vpb/CoverageBlockingWindow.tsx']);
    });
    it('followCone is gone; followSize writes the size and nothing else, never the director\'s', () => {
        expect(all(dir).filter((f) => /\bfollowCone\b/.test(code(f)))).toEqual([]);
        const size = body('followSize');
        expect(size).toContain("row.cameraSetBy === 'user') continue");
        expect(size.match(/updateShotRow\([^)]*\)/g)).toEqual(['updateShotRow(row.id, { shotFraming: now.framing })']);
        expect(size).not.toMatch(/setShotCamera|setSetupSubjects|subjectIds|shotComposition/);
    });
    it('every technical-line action runs inside the watch', () => {
        const s = code(path.join(dir, 'coverage/tech-line-actions.ts'));
        for (const n of ['newShotOverLines', 'addInsertOnLine', 'mergeShotWithNext', 'splitShotAtLine', 'editTechLine', 'splitTechLine', 'joinTechLineWithNext', 'setWhoIsOnLine', 'setStagingOnLine', 'removeTechLine']) {
            const i = s.indexOf(`export function ${n}(`);
            expect(s.slice(i, i + 400)).toContain('return coverageStep(');
        }
        expect(code(path.resolve(dir, '../lib/technical-script/run.ts'))).toContain('watchAgreement(() => asSystemWork(');   // rereadScene
    });
});

/* Step 4 (owner 2026-12-02, R4 + R5): the script is read live; one clock. */
describe('THE SCRIPT IS READ LIVE — ONE CLOCK', () => {
    const saved = () => useProjectStore.getState().project!.coverage!.sc;
    const shown = () => readSceneCoverage('sc')!;
    const st = (n: number) => shotStartOf('sc', `line-row${n}`);
    const inRoom = (n: number) => st(n).actors.map((a) => a.id);
    const saidBy = (fn: () => void) => { const m = newsMark(); fn(); return newsSince(m).join(' '); };
    /** Nothing of the script is in the save: no mark, no walk, no clock. */
    const nothingSaved = () => {
        expect(JSON.stringify(saved())).not.toContain('"by":"script"');
        expect(Object.keys(saved().actorMoves ?? {})).toEqual([]);
        expect(saved().ticks).toBeUndefined();
    };
    const open = (cov: SceneCoverage, over: Partial<Project> = {}) => {
        useProjectStore.setState({ project: projectOf(cov, over) });
        useScreenplayStore.setState({ document: { id: 'd', title: 'Leo', lines: LINES } as never });
    };
    const blocked = () => { open(bare()); pickRoom('sc', 'bedroom'); blockScene('sc'); };
    const old = () => room({ ...bare(), actorPositions: spots });

    it('a new placement follows the script: she comes in at 1B, and nothing but the scene\'s own word is saved', () => {
        blocked();
        expect(saved().followsScript).toBe(true);
        expect([inRoom(1), inRoom(2), inRoom(8)]).toEqual([['leo'], ['leo', 'witch'], ['leo', 'witch']]);
        expect(shown().actorMoves!['line-row2'].witch).toBeTruthy();
        expect(shotPersonAction('sc', 'line-row2', 'witch').name).toMatch(/walk/i);
        nothingSaved();
    });
    it('1A\'s line dragged over line 2: she walks in during 1A, with no re-block', () => {
        blocked();
        const said = saidBy(() => { resizeLine('sc', 'line-row1', 's2'); });
        expect(useProjectStore.getState().project!.shotRows.find((r) => r.id === 'row1')).toMatchObject({ techLineIds: ['t1', 't2'], techLineId: 't1', sourceLineIds: ['s1', 's2'] });
        const away = st(1).offSet[0];
        expect(away).toMatchObject({ id: 'witch', comesIn: 'line-row1' });
        expect(away.end).toBeTruthy();
        expect(readShot(useProjectStore.getState().project!, 'row1', LINES)!.during.comesIn).toEqual(['witch']);
        expect(said).toContain('WITCH');
        nothingSaved();
        undoCoverage();
        expect(st(1).offSet[0]).toMatchObject({ comesIn: 'line-row2' });
        resizeLine('sc', 'line-row1', 's2');
        resizeLine('sc', 'line-row1', 's1');                     // and back
        expect(st(1).offSet[0].end).toBeUndefined();
    });
    it('presence corrected by hand: 1B loses her, 1C gains her arrival, and the news names her', () => {
        blocked();
        const said = saidBy(() => { setWhoIsOnLine('sc', 't2', 'witch', 'mentioned'); setWhoIsOnLine('sc', 't3', 'witch', 'present'); });
        expect(inRoom(2)).toEqual(['leo']);
        expect(st(3).actors.find((a) => a.id === 'witch')).toMatchObject({ comesInBy: 'window' });
        expect(st(3).actors.find((a) => a.id === 'witch')!.end).toBeTruthy();
        expect(said).toContain('WITCH');
        nothingSaved();
    });
    it('the scene\'s lines change (a re-read): the next read has it', () => {
        blocked();
        const tech = TECH.map((t) => (t.id === 't1' ? { ...t, presence: { leo: 'present', witch: 'present' } } : t.id === 't2' ? { ...t, text: 'The WITCH scowls.' } : t)) as TechLine[];
        useProjectStore.getState().updateScene('sc', { techLines: tech });
        expect(inRoom(1)).toEqual(['leo', 'witch']);
        expect(shown().actorMoves ?? {}).toEqual({});
    });
    it('another room: the walk comes from the NEW room\'s window', () => {
        blocked();
        const before = st(2).actors.find((a) => a.id === 'witch')!.start;
        const other = ROOM_LIBRARY.find((r) => {
            const plan = applyRoom(bare(), r.id, null).floorPlan, o = r.setting !== 'exterior' && entranceOpening(TECH[1].text, plan);
            return !!o && o.kind === 'window' && Math.hypot(openingEntry(plan, o.id)!.at.x - before.x, openingEntry(plan, o.id)!.at.y - before.y) > 1;
        })!;
        pickRoom('sc', other.id, { replace: true });
        const w = entranceOpening(TECH[1].text, saved().floorPlan)!;
        expect(st(2).actors.find((a) => a.id === 'witch')!.start).toEqual(openingEntry(saved().floorPlan, w.id)!.at);
        nothingSaved();
    });
    it('an old save with script marks reads as following; its copies are not read, and reading writes nothing', () => {
        const copy = leoScene();                                   // what the app used to save
        open({ ...copy, offSet: { ...copy.offSet, 'line-row1': { witch: { off: false, by: 'script' } } } });   // a stale copy
        const was = structuredClone(useProjectStore.getState().project);
        expect(followsScript(saved())).toBe(true);
        expect([inRoom(1), inRoom(2)]).toEqual([['leo'], ['leo', 'witch']]);
        expect(useProjectStore.getState().project).toEqual(was);
        // the words no longer bring her in: the old saved walk is not read either
        useProjectStore.getState().updateScene('sc', { techLines: TECH.map((t) => ({ ...t, ...(t.id === 't2' ? { text: 'The WITCH scowls.' } : {}), presence: { leo: 'present', witch: 'present' } })) as TechLine[] });
        expect(inRoom(1)).toEqual(['leo', 'witch']);
        expect(shown().actorMoves?.['line-row2']?.witch).toBeUndefined();
        expect(saved().actorMoves?.['line-row2']?.witch).toBeTruthy();
    });
    it('the last old script mark taken by a hand mark: the scene still follows', () => {
        const only = { ...old(), offSet: { 'line-row1': { witch: { off: true, by: 'script' as const } } } };
        expect(setActorOffOp(only, 'line-row1', 'witch', { off: false, by: 'hand' }).followsScript).toBe(true);
        expect(setActorOffOp(old(), 'line-row1', 'witch', { off: true, by: 'hand' }).followsScript).toBeUndefined();
    });
    it('a director\'s walk stays over the script\'s; "stays put" holds too, and undo brings the script\'s walk back', () => {
        blocked();
        setShotActorMove('sc', 'line-row2', 'witch', { x: 3, y: 2.5, facingDeg: 90 });
        expect(st(2).actors.find((a) => a.id === 'witch')!.end).toMatchObject({ x: 3, y: 2.5 });
        undoCoverage();
        expect(st(2).actors.find((a) => a.id === 'witch')!.end).not.toMatchObject({ x: 3, y: 2.5 });
        setShotActorMove('sc', 'line-row2', 'witch', null);
        expect(st(2).actors.find((a) => a.id === 'witch')!.end).toBeUndefined();
        undoCoverage();
        expect(st(2).actors.find((a) => a.id === 'witch')!.end).toBeTruthy();
    });
    /* Leo Clean 2 (live, 2026-12-02): the retired writer's marks and walks, then the WITCH was placed elsewhere by hand. */
    const OPENING = 'room-opening-bedroom-1', OLD_WALK = { x: 4.2, y: 0.5, facingDeg: 5.856 };
    const leoClean = (over: Partial<SceneCoverage> = {}) => {
        const b = old();
        const cov = {
            ...b,
            setups: [...b.setups, { ...b.setups[0], id: 'setup-w', order: 9 }],
            lines: [...b.lines, { ...b.lines[0], id: 'line-w', setupId: 'setup-w', shotId: 'row-w', end: { lineId: 's8', sentenceIndex: 0 } }],
            actorPositions: { ...spots, witch: { ...spots.witch, x: 1.1, y: 1, facingDeg: 41 } },
            offSet: { 'line-row1': { witch: { off: true, by: 'script', openingId: OPENING } }, 'line-row2': { witch: { off: false, by: 'script', openingId: OPENING } }, 'line-w': { witch: { off: true, by: 'script', openingId: OPENING } } },
            actorMoves: { 'line-row2': { witch: OLD_WALK }, 'line-w': { witch: OLD_WALK } },
            ...over,
        } as SceneCoverage;
        open(cov, { shotRows: [...rowsOf(), { ...rowsOf()[0], id: 'row-w', order: 8, techLineIds: TECH.map((t) => t.id), sourceLineIds: TECH.flatMap((t) => t.sourceLineIds) }].map((r, i) => ({ ...r, shotLetter: 'ABCDEFGHI'[i] }) as ShotRow) });
    };
    const toLine3 = () => { setWhoIsOnLine('sc', 't2', 'witch', 'mentioned'); setWhoIsOnLine('sc', 't3', 'witch', 'present'); };
    const live = () => useProjectStore.getState().project!;
    const readOf = (id: string) => readShot(live(), id, LINES)!;
    const WARN = 'WITCH is walked in this shot, but in the script WITCH comes in on 1C.';

    it('an old script walk is not the director\'s, even after the person was placed elsewhere', () => {
        leoClean();
        expect(shown().actorMoves!['line-row2'].witch).not.toMatchObject({ x: 4.2, y: 0.5 });
        const was = structuredClone(saved().actorMoves);
        toLine3();
        const r = readOf('row2');
        expect(r.agreement!.moveEnds).toBeUndefined();
        expect([r.start!.seen.includes('witch'), r.end, r.cast, r.during.comesIn, r.during.walks]).toEqual([false, null, ['leo'], [], []]);
        expect(shown().actorMoves?.['line-row2']).toBeUndefined();
        expect(shotAgreementWords('row2')).toMatchObject({ warning: null, ends: null });
        expect(readOf('row3').during).toMatchObject({ comesIn: ['witch'], walks: ['witch'] });
        expect(shown().actorMoves!['line-row3'].witch).toMatchObject({ x: 1.1, y: 1 });
        expect(readOf('row-w').during.comesIn).toEqual(['witch']);   // the wide: her walk now lands on her own spot
        expect(shown().actorMoves!['line-w'].witch).toMatchObject({ x: 1.1, y: 1 });
        expect(saved().actorMoves).toEqual(was);                     // nothing rewritten
    });
    it('a director\'s walk made by hand stays and is said: the words bring her in later', () => {
        leoClean();
        // the hand door, landing and facing exactly as the old writer did: only the label tells them apart
        setShotActorMove('sc', 'line-row2', 'witch', OLD_WALK);
        expect(shotAgreementWords('row2').warning).toBeNull();       // the script still brings her in here
        const said = saidBy(toLine3);
        expect(shown().actorMoves!['line-row2'].witch).toMatchObject({ x: 4.2, y: 0.5 });
        expect(readOf('row2').agreement!.walkedOff).toEqual([{ id: 'witch', comesIn: '1C' }]);
        expect(shotAgreementWords('row2').warning).toBe(WARN);
        expect(said).toContain(`1B: ${WARN}`);
        expect(shotAgreementWords('row-w').warning ?? '').not.toContain('is walked');   // the wide holds her arrival
        expect(shotAgreementWords('row3').warning ?? '').not.toContain('is walked');
        expect(() => splitShotByCamera('row2')).toThrow('nothing to split');
        // applying a room keeps the label
        expect(applyRoom(saved(), 'bedroom', null, { night: true }).actorMoves!['line-row2'].witch.byHand).toBe(true);
    });
    it('an old walk with a shape, with steps, or facing another way is the director\'s', () => {
        for (const over of [
            { actorMoves: { 'line-row2': { witch: { ...OLD_WALK, path: 'curve' as const } } } },
            { actorMoves: { 'line-row2': { witch: { ...OLD_WALK, facingDeg: 90 } } } },
            { actorSteps: { 'line-row2': { witch: [{ id: 'a', atS: 0, movementId: 'walk', walkTo: { x: 4.2, y: 0.5 } }] } } },
        ]) {
            leoClean(over as Partial<SceneCoverage>);
            toLine3();
            expect(shown().actorMoves!['line-row2'].witch).toMatchObject({ x: 4.2, y: 0.5 });
            expect(shotAgreementWords('row2').warning).toBe(WARN);
        }
    });
    it('walked after the script has them gone: said too', () => {
        leoClean();
        const tech = TECH.map((t, i) => (i === 5 ? { ...t, text: 'The WITCH climbs out through the window.' } : i > 5 ? { ...t, presence: { leo: 'present' } } : t)) as TechLine[];
        useProjectStore.getState().updateScene('sc', { techLines: tech });
        setShotActorMove('sc', 'line-row8', 'witch', { x: 3, y: 2.5, facingDeg: 90 });
        expect(shotAgreementWords('row8').warning).toBe('WITCH is walked in this shot, but in the script WITCH goes out on 1F.');
    });
    it('a scene with no old script marks saves a walk exactly as before (no label)', () => {
        blocked();
        setShotActorMove('sc', 'line-row2', 'witch', { x: 3, y: 2.5, facingDeg: 90 });
        expect(saved().actorMoves!['line-row2'].witch).toEqual({ x: 3, y: 2.5, facingDeg: 90 });
    });
    it('an old scene keeps everyone in the room and gets the offer; taking it moves nobody; one undo', () => {
        open(old());
        expect([inRoom(1), st(1).offSet]).toEqual([['leo', 'witch'], []]);
        expect(previewBlocking('sc').followsScript).toBeUndefined();
        expect(comingsToStage('sc')).toEqual(['WITCH']);
        const was = structuredClone(saved());
        expect(stageComings('sc').words).toBe('Comings and goings now follow the script: WITCH.');
        // (any save drops the setup's copied lens: the shot list holds it)
        expect(saved()).toEqual({ ...was, setups: was.setups.map(({ lens: _l, ...x }) => x), followsScript: true });
        expect([inRoom(1), comingsToStage('sc')]).toEqual([['leo'], []]);
        expect(() => stageComings('sc')).toThrow('already takes');
        undoCoverage();
        expect(inRoom(1)).toEqual(['leo', 'witch']);
    });
    it('"Re-block from the script" sets it too', () => {
        open(old());
        reblockFromScript('sc', { replace: true });
        expect(saved().followsScript).toBe(true);
        expect(inRoom(1)).toEqual(['leo']);
        nothingSaved();
    });
    it('the clock: one tick per technical line; two lines of one screenplay line are two moments; no technical lines = the screenplay', () => {
        const two = [{ ...TECH[0], id: 'a' }, { ...TECH[1], id: 'b', sourceLineIds: ['s1'] }, { id: 'd', kind: 'divider', text: 'LATER', sourceLineIds: [], presence: {} }] as unknown as TechLine[];
        const clock = sceneClock({ techLines: two, scriptLineIds: IDS });
        expect(clock.ticks).toEqual(['a', 'b']);
        expect(clock.rangeOf(bare().lines[0])).toEqual([0, 1]);
        expect(clock.rangeOf(bare().lines[0], { techLineIds: ['b'] })).toEqual([1, 1]);
        const plain = sceneClock({ techLines: [], scriptLineIds: IDS });
        expect([plain.ticks, plain.rangeOf(bare().lines[2])]).toEqual([IDS, [3, 3]]);
        // shots A and B on the halves of s1: A's walk is finished when B starts (it was not, on screenplay lines)
        const cov = { ...old(), lines: bare().lines.slice(0, 2).map((l) => ({ ...l, start: { lineId: 's1', sentenceIndex: 0 }, end: { lineId: 's1', sentenceIndex: 0 } })),
            actorMoves: { 'line-row1': { leo: { x: 3, y: 3, facingDeg: 0 } } } };
        const rows = rowsOf().slice(0, 2).map((r, i) => ({ ...r, techLineIds: [two[i].id], techLineId: two[i].id }));
        const live = withScript(cov, facts({ techLines: two, shotRows: rows }));
        expect(shotStartState(live, 'line-row2', IDS).actors[0].start).toMatchObject({ x: 3, y: 3 });
        expect(shotStartState(cov, 'line-row2', IDS).actors[0].start).toMatchObject({ x: 2.3, y: 1.4 });
        // a shot on a screenplay line typed after the read sits between two ticks
        const typed = withScript({ ...old(), actorMoves: { 'line-row1': { leo: { x: 3, y: 3, facingDeg: 0 } } } }, facts({ techLines: TECH.filter((t) => t.id !== 't2') }));
        expect(shotStartState(typed, 'line-row2', IDS).actors.find((a) => a.id === 'leo')!.start).toMatchObject({ x: 3, y: 3 });
        expect(shotStartState(typed, 'line-row3', IDS).actors.find((a) => a.id === 'leo')!.from).toBe('line-row2');
    });
    it('the live view is worked out once, and again when a fact changes; the save is never touched', () => {
        const cov = { ...old(), followsScript: true as const }, was = structuredClone(cov), f = facts();
        expect(withScript(cov, f)).toBe(withScript(cov, facts()));
        expect(withScript(cov, facts({ techLines: [...TECH] }))).not.toBe(withScript(cov, f));
        expect(cov).toEqual(was);
        expect(withScript(cov, facts({ techLines: [] }))).toBe(cov);
    });
});

describe('THE SCRIPT IS READ LIVE — ONE CLOCK (guard)', () => {
    const src = path.resolve(__dirname, '..');
    const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? (e.name === '__tests__' ? [] : files(path.join(dir, e.name))) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(dir, e.name)] : []);
    const hits = (re: RegExp, dir = src) => files(dir).filter((f) => re.test(code(f))).map((f) => path.relative(src, f).split(path.sep).join('/')).sort();
    it('only the live read makes script marks; nobody saves them', () => {
        expect(hits(/\bby: 'script'(?! \|)/)).toEqual(['lib/coverage/arrivals.ts']);
        expect(hits(/\bstageArrivals\(/)).toEqual(['lib/coverage/arrivals.ts']);
        expect(code(path.join(src, 'lib/coverage/arrivals.ts')).match(/\bstageArrivals\(/g)).toHaveLength(2);   // itself + withScript
        expect(hits(/\b(stageCoverageArrivals|restageArrivals|withArrivals)\b/)).toEqual([]);
        expect(hits(/\bwithScript\(/)).toEqual(['components/coverage/CoveragePage.tsx', 'components/coverage/coverage-actions.ts', 'lib/coverage/arrivals.ts', 'lib/coverage/prompt-bridge.ts']);
        expect(hits(/arrivals'|stageArrivals|withScript/, path.join(src, 'stores'))).toEqual([]);
        // the one hand door says 'hand'
        expect(code(path.join(src, 'components/coverage/coverage-actions.ts'))).toContain("by: 'hand' as const");
    });
    it('in lib/coverage only the clock maps a shot onto technical lines; timeSpan has no new reader', () => {
        const dir = path.join(src, 'lib/coverage');
        expect(hits(/\b(linesOfShot|techLinesOfShot)\b|\.techLineIds?\b/, dir)).toEqual(['lib/coverage/arrivals.ts', 'lib/coverage/scene-clock.ts']);
        expect(code(path.join(dir, 'arrivals.ts')).match(/\.techLineIds?\b/g)).toHaveLength(2);   // the "did it change" key, not a mapping
        expect(hits(/sourceLineIds\.(some|map|includes|every|filter)/, dir).filter((f) => /arrivals|dance|prompt-bridge/.test(f))).toEqual([]);
        expect(hits(/\btimeSpan\(/, dir)).toEqual(['lib/coverage/dance.ts', 'lib/coverage/scene-clock.ts']);
        expect(code(path.join(dir, 'dance.ts')).match(/\btimeSpan\(/g)).toHaveLength(3);   // itself, spanIn, the length of a move cut across shots
    });
});

/* Step 5 (owner 2026-12-02, R6): the read stores staging; the room comes from the heading; the place words are right. */
describe('STAGING IS READ, CHECKED AND KEPT', () => {
    const live = () => useProjectStore.getState().project!;
    const saved = () => live().coverage!.sc;
    const shown = () => readSceneCoverage('sc')!;
    const techOf = (id: string) => live().scenes[0].techLines!.find((t) => t.id === id)!;
    const COVERS = { who: 'LEO', does: 'lies', place: { noun: 'bed', relation: 'in', inferred: true }, quote: 'under the covers' };
    const WINDOW = { who: 'WITCH', does: 'enters', place: { noun: 'window', relation: 'through' }, quote: 'climbs in through the window' };
    /** A recorded answer for the Leo scene (no AI call). */
    const answerOf = (staging: Record<string, unknown[]> = { t1: [COVERS], t2: [WINDOW] }, presence: Record<string, Record<string, string>> = {}) => readTechAnswer({
        entities: PEOPLE.map((p) => ({ kind: 'character', name: p.name })),
        scenes: [{ sceneHeadingLineId: 'h1', lines: TECH.map((t) => ({
            kind: t.kind, text: t.text, sourceLineIds: t.sourceLineIds, ...(t.speaker ? { speaker: t.speaker.toUpperCase() } : {}),
            presence: presence[t.id] ?? Object.fromEntries(Object.entries(t.presence).map(([id, s]) => [id.toUpperCase(), s])),
            ...(staging[t.id] ? { staging: staging[t.id] } : {}),
        })) }],
    });
    const CUED: ScreenplayLine[] = LINES;
    const read = (a = answerOf()) => {
        const r = repairTechScript(a, CUED);
        expect(checkTechScript(r.answer, CUED)).toEqual({ ok: true, problems: [] });
        applyTechScript('p', r.answer, CUED);
        return r;
    };
    const open = (cov: SceneCoverage = bare(), over: Partial<Project> = {}) => {
        useProjectStore.setState({ project: projectOf(cov, over) });
        useScreenplayStore.setState({ document: { id: 'd', title: 'Leo', lines: LINES } as never });
    };
    const strip = (id: string) => {
        const tls = live().scenes[0].techLines!, i = tls.findIndex((t) => t.id === id);
        return presenceStrip(tls[i - 1] ?? null, tls[i], (x) => ({ leo: 'Leo', witch: 'Witch' })[x] ?? x);
    };
    const ready = () => { open(); read(); blockScene('sc'); };

    it('"under the covers" = in the bed, lying: it survives the check and the apply; the strip says it', () => {
        open();
        expect(read().repairs).toEqual([]);
        expect(techOf('t1').staging).toEqual([{ ...COVERS, who: 'leo' }]);
        expect(strip('t1')).toBe("Here: Leo · Leo: in the bed, lying (read from 'under the covers')");
        expect(strip('t2')).toBe('Witch: comes in through the window');
        expect(techOf('t3').staging).toBeUndefined();
        expect(buildTechScriptRequest(LINES).system).toContain('"staging"');
    });
    it('a quote that is not in the line / a person not present / a word off the list → dropped and named; the rest is applied', () => {
        open();
        const r = read(answerOf({
            t1: [COVERS, { ...COVERS, quote: 'on top of the wardrobe' }, { who: 'WITCH', does: 'stands', quote: 'reads a comic' },
                { ...COVERS, does: 'levitates' }, { ...COVERS, place: { noun: 'bed', relation: 'above' } }, { ...COVERS, action: 'ual:Nope' }, 'nonsense'],
        }));
        expect(techOf('t1').staging).toEqual([{ ...COVERS, who: 'leo' }]);
        expect(r.repairs).toHaveLength(6);
        const said = r.repairs.join('\n');
        expect(said).toMatch(/LEO.*"on top of the wardrobe" is not in the line/);
        expect(said).toMatch(/WITCH.*not present/);
        expect(said).toMatch(/levitates/);
        expect(said).toMatch(/above/);
        expect(said).toMatch(/ual:Nope/);
        expect(live().scenes[0].techLines).toHaveLength(8);
        // the lock itself refuses one that was not repaired
        expect(checkTechScript(answerOf({ t1: [{ ...COVERS, quote: 'on top of the wardrobe' }] }), LINES).problems.join()).toMatch(/on top of the wardrobe/);
    });
    it('a quote in other case / spacing is the same words', () => {
        open();
        expect(read(answerOf({ t1: [{ ...COVERS, quote: 'Under  the covers' }] })).repairs).toEqual([]);
        expect(techOf('t1').staging).toHaveLength(1);
    });
    it('batches joined keep it', () => {
        const a = answerOf();
        expect(mergeAnswers([a, { entities: [], scenes: [] }]).scenes[0].lines[0].staging).toEqual([COVERS]);
    });
    it('the heading\'s room, moonlit, with Leo on the bed; undo takes it away in one step', () => {
        ready();
        expect(saved().floorPlan).toMatchObject({ roomId: 'bedroom', setting: 'interior' });
        expect(saved().floorPlan.lights!.map((l) => l.kind)).toEqual(['moon']);
        const bed = saved().floorPlan.pieces!.find((p) => p.name === 'bed')!;
        expect(saved().actorPositions.leo).toMatchObject({ x: bed.x, y: bed.y });
        expect(scriptSpotsOf('sc').map((s) => [s.id, s.where])).toEqual([['leo', 'in the bed'], ['witch', 'just inside the window']]);
        expect(previewBlocking('sc').floorPlan.roomId).toBe('bedroom');
    });
    it('a scene with a floor plan or a picked room is unchanged; no word in the heading = the plain room', () => {
        for (const cov of [room({ ...bare(), actorPositions: spots }), applyRoom(bare(), 'kitchen'), { ...bare(), floorPlan: defaultFloorPlan({ id: 'sc', heading: HEADING }) }]) {
            open(cov);
            const was = structuredClone(cov.floorPlan);
            blockScene('sc');
            expect(saved().floorPlan).toEqual(was);
        }
        open(bare(), { scenes: projectOf(bare()).scenes.map((s) => ({ ...s, heading: "INT. LEO'S PLACE - NIGHT" })) });
        blockScene('sc');
        expect(saved().floorPlan.roomId).toBeUndefined();
    });
    it('which room a heading means: whole words, the longest, the library order, the same side of the door', () => {
        const id = (h: string) => roomForHeading(h)?.id ?? null;
        expect(id(HEADING)).toBe('bedroom');
        expect(id('INT. MOTEL ROOM - DAY')).toBe('bedroom');
        expect(id('INT. CONCERT HALL - NIGHT')).toBe('concert-hall');
        expect(id('INT. CARPET SHOP - DAY')).toBeNull();               // "car" is not a word of it
        expect(id('EXT. DINER - NIGHT')).toBeNull();                   // outside the diner is not the diner
        expect(id("INT. LEO'S HOUSE - BEDROOM - NIGHT")).toBe('bedroom');
        expect([id(''), id('INT. CAFÉ - DAY')]).toEqual([null, 'diner']);
    });
    it('a room from the heading still waits for the 3D set\'s room; one the director picked or changed does not', () => {
        ready();
        expect(planWaitsForSetRoom(saved().floorPlan, HEADING)).toBe(true);
        const p = saved().floorPlan.pieces![0];
        placePiece('sc', { ...p, x: p.x + 0.4 });
        expect(planWaitsForSetRoom(saved().floorPlan, HEADING)).toBe(false);
        open(); pickRoom('sc', 'bedroom');
        expect(planWaitsForSetRoom(saved().floorPlan, HEADING)).toBe(false);
    });
    it('the words: "lies in the bed"; only lines with no staging use the word rules', () => {
        ready();
        expect(personWords(shown(), saved().actorPositions.leo, 'leo', 'line-row1')).toBe('lies in the bed');
        expect(postureLabel(shown(), saved().actorPositions.leo, 'leo', 'line-row1')).toBe('lying');
        expect(saved()).not.toHaveProperty('scriptStaging');
        // moved by hand off the bed: neither in it nor lying
        expect(personWords(shown(), { x: 3.9, y: 2.2 }, 'leo', 'line-row1')).toMatch(/^stands /);
        expect(postureLabel(shown(), { x: 3.9, y: 2.2 }, 'leo', 'line-row1')).toBeNull();
        const plan = saved().floorPlan;
        expect(scriptStaging([{ text: 'LEO sits on the chair. The WITCH is behind the desk.', staging: [{ who: 'leo', does: 'lies', place: { noun: 'bed', relation: 'on' }, quote: 'LEO' }] }], PEOPLE, plan).map((s) => s.where))
            .toEqual(['on the bed', 'behind the desk']);
    });
    it('places: two in one bed do not share a mark; beside / under / behind / at; a later move is not a start', () => {
        const plan = room(bare()).floorPlan, bed = plan.pieces!.find((p) => p.name === 'bed')!;
        const at = (staging: TechStaging[]) => scriptStaging([{ text: 'x', staging }], PEOPLE, plan);
        const s = (who: string, noun: string, relation: PlaceRelation, does?: TechStaging['does']): TechStaging => ({ who, quote: 'x', place: { noun, relation }, ...(does ? { does } : {}) });
        const two = at([s('leo', 'bed', 'in', 'lies'), s('witch', 'bed', 'in', 'lies')]);
        expect(Math.hypot(two[0].spot!.x - two[1].spot!.x, two[0].spot!.y - two[1].spot!.y)).toBeGreaterThanOrEqual(0.6 - 1e-9);
        for (const x of two) expect(Math.abs(x.spot!.x - bed.x)).toBeLessThanOrEqual(0.8);
        expect(at([s('leo', 'bed', 'beside')])[0]).toMatchObject({ where: 'beside the bed' });
        expect(Math.abs(at([s('leo', 'bed', 'beside')])[0].spot!.x - bed.x) > 0.8 || Math.abs(at([s('leo', 'bed', 'beside')])[0].spot!.y - bed.y) > 1).toBe(true);
        expect(at([s('leo', 'bed', 'under')])[0]).toMatchObject({ where: 'under the bed', spot: { x: bed.x, y: bed.y } });
        expect(at([s('leo', 'window', 'at')])[0].where).toBe('by the window');
        expect(at([s('leo', 'door', 'at')])[0].where).toBe('at the door');
        expect(at([s('leo', 'bedside table', 'beside')])[0].where).toBe('beside the bedside table');
        expect(at([s('leo', 'bed', 'on', 'moves'), s('leo', 'bed', 'on', 'leaves')])).toEqual([]);
        expect(at([s('leo', 'floor', 'on', 'lies')])).toEqual([]);      // the floor is not a piece: nothing is missing
        expect(at([s('leo', 'piano', 'at')])[0]).toMatchObject({ spot: null, missing: 'piano', relation: 'at' });
    });
    it('a piece the room lacks: said, and one door adds it (the button and the AD)', async () => {
        open(); read(answerOf({ t1: [{ ...COVERS, place: { noun: 'hammock', relation: 'in' } }] })); blockScene('sc');
        expect(missingPieces('sc')).toEqual([{ noun: 'hammock', who: ['LEO'], offer: 'Add a hammock to the room' }]);
        const made = addMissingPiece('sc', 'hammock');
        expect(saved().floorPlan.pieces!.some((p) => p.id === made.id && p.name === 'hammock')).toBe(true);
        expect(missingPieces('sc')).toEqual([]);
        expect(scriptSpotsOf('sc').find((s) => s.id === 'leo')!.where).toBe('in the hammock');
        expect(() => addMissingPiece('sc', 'hammock')).toThrow('already');
        undoCoverage();
        expect(missingPieces('sc')).toHaveLength(1);
    });
    it('a person is never a place for a person (still a camera target); doors and windows are places', () => {
        ready();
        expect(() => placeOnPlan(shown(), 'by the witch', {}, undefined, 'person')).toThrow(/WITCH is a person, not a place/);
        expect(() => placeOnPlan(shown(), 'the moon base', {}, undefined, 'person')).toThrow(/Places: the bed.*the window, the door/);
        expect(() => placeOnPlan(shown(), 'the moon base', {}, undefined, 'person')).not.toThrow(/LEO|WITCH/);
        expect(placeOnPlan(shown(), 'the witch').actorId).toBe('witch');
        expect(placeOnPlan(shown(), 'by the window', {}, undefined, 'person').name).toBe('the window');
        const cov = { ...shown(), actorPositions: { leo: { ...spots.leo, x: 4.1, y: 3.2 }, witch: { ...spots.witch, x: 3.9, y: 2.9 } } };
        expect(placeWords(cov, cov.actorPositions.leo, 'leo')).toBe('at the door');
        expect(placeWords({ ...cov, floorPlan: { ...cov.floorPlan, openings: [], pieces: [] } }, cov.actorPositions.leo, 'leo')).not.toMatch(/witch/i);
        // "on" only where a person can be on it
        expect(atPlaceWords(cov, { x: 0.9, y: 0.75 }, 'leo')).toBe('by the bedside table');
    });
    it('the read-back speaks at the shot\'s moment', async () => {
        ready();
        const back = await PLAN_READ_BACKS.setUpFloorPlan({ scene: '1' }, { ok: true, message: '', data: { sceneId: 'sc' } } as never, undefined as never);
        expect(back).toMatchObject({ ok: true });
        const said = JSON.stringify(back);
        expect(said).toContain('Bedroom');
        expect(said).toContain('LEO lies in the bed');
        expect(said).toContain('WITCH is not in the room yet');
        expect(said).not.toMatch(/WITCH stands/);
        const moved = await PLAN_READ_BACKS.placeCharacterOnFloorPlan({ at: 'script' }, { ok: true, message: '', data: { sceneId: 'sc', actorId: 'witch' } } as never, undefined as never);
        expect(JSON.stringify(moved)).toContain('WITCH is not in the room yet');
        const here = await PLAN_READ_BACKS.placeCharacterOnFloorPlan({ at: 'script' }, { ok: true, message: '', data: { sceneId: 'sc', actorId: 'leo' } } as never, undefined as never);
        expect(JSON.stringify(here)).toContain('LEO lies in the bed');
    });
    it('"looks toward the South side", never "toward by the South side"', async () => {
        ready();
        const { aimCoverageCamera } = await import('@/lib/assistant-director/ad-coverage-tools');
        const r = await aimCoverageCamera.run({ scene: 'sc', camera: 'setup-row1', x: 2.25, y: 3.9 } as never, {} as never);
        expect(r.message).toContain('looks toward the South side');
    });
    it('the director\'s correction is saved by hand, and a re-read keeps it (staging and presence)', () => {
        ready();
        setStagingOnLine('sc', 't1', 'leo', { does: 'sits', place: { noun: 'chair', relation: 'on' } });
        expect(techOf('t1').staging).toEqual([{ who: 'leo', does: 'sits', place: { noun: 'chair', relation: 'on' }, quote: 'under the covers', by: 'hand' }]);
        expect(strip('t1')).toBe('Here: Leo · Leo: on the chair, sitting');
        setWhoIsOnLine('sc', 't4', 'witch', 'voice');
        setWhoIsOnLine('sc', 't5', 'leo', null);
        read();
        expect(techOf('t1').staging).toEqual([{ who: 'leo', does: 'sits', place: { noun: 'chair', relation: 'on' }, quote: 'under the covers', by: 'hand' }]);
        expect(techOf('t2').staging).toEqual([{ ...WINDOW, who: 'witch' }]);
        expect(techOf('t4').presence).toEqual({ leo: 'present', witch: 'voice' });
        expect(techOf('t5').presence).toEqual({ witch: 'present' });
        // "not said" by hand holds too
        setStagingOnLine('sc', 't1', 'leo', null);
        read();
        expect(techOf('t1').staging).toEqual([{ who: 'leo', quote: 'under the covers', by: 'hand' }]);
        expect(strip('t1')).toBe('Here: Leo');
        undoCoverage();
    });
    it('only someone in the room can be staged; bad words are refused in plain words; one undo', () => {
        ready();
        expect(() => setStagingOnLine('sc', 't1', 'witch', { does: 'sits' })).toThrow(/WITCH is not in the room on line 1/);
        expect(() => setStagingOnLine('sc', 't1', 'leo', { does: 'flies' as never })).toThrow(/flies/);
        expect(() => setStagingOnLine('sc', 't1', 'leo', { place: { noun: 'bed', relation: 'above' as never } })).toThrow(/above/);
        setStagingOnLine('sc', 't1', 'leo', { does: 'stands' });
        undoCoverage();
        expect(techOf('t1').staging).toEqual([{ ...COVERS, who: 'leo' }]);
    });
    it('editing / splitting a line keeps only staging whose words are still there', () => {
        ready();
        editTechLine('sc', 't1', 'LEO reads a comic.');
        expect(techOf('t1').staging).toBeUndefined();
    });
    it('the AD\'s door is the menu\'s action, with a read-back of the saved line', async () => {
        ready();
        const { setWhoIsOnLine: tool, readTechScript } = await import('@/lib/assistant-director/ad-tech-line-tools');
        const r = await tool.run({ scene: 'sc', line: '1', person: 'Leo', where: 'on the chair', how: 'sits' } as never, {} as never);
        expect(r).toMatchObject({ ok: true });
        expect(r.message).toContain('on the chair, sitting');
        expect(techOf('t1').staging![0]).toMatchObject({ by: 'hand', does: 'sits', place: { noun: 'chair', relation: 'on' } });
        expect(await TECH_READ_BACKS.setWhoIsOnLine({}, r as never, undefined as never)).toMatchObject({ ok: true });
        useProjectStore.getState().updateScene('sc', { techLines: TECH });
        expect(await TECH_READ_BACKS.setWhoIsOnLine({}, r as never, undefined as never)).toMatchObject({ ok: false });
        expect(await tool.run({ scene: 'sc', line: '1', person: 'Leo', where: 'somewhere nice' } as never, {} as never)).toMatchObject({ ok: false });
        expect(await tool.run({ scene: 'sc', line: '1', person: 'Leo' } as never, {} as never)).toMatchObject({ ok: false });
        read();
        const t = await readTechScript.run({ scene: 'sc' } as never, {} as never);
        expect(JSON.stringify(t.data)).toContain('in the bed, lying');
    });
});

/* Step 6 (owner 2026-12-02, R7): a camera is placed from its shot's words, where people are when it starts, and checked. */
describe('CAMERAS ARE PLACED FROM THE SHOT\'S WORDS AND CHECKED', () => {
    const live = () => useProjectStore.getState().project!;
    const saved = () => live().coverage!.sc;
    const openWith = (p: Project, lines = LINES) => {
        useProjectStore.setState({ project: p });
        useScreenplayStore.setState({ document: { id: 'd', title: 'Leo', lines } as never });
    };
    const noSpot = (s: CameraSetup): CameraSetup => ({ ...s, x: 0, y: 0, aim: { x: 0, y: -1 }, lens: undefined, subjectIds: [] });
    const unplaced = (over: (r: ShotRow, i: number) => Partial<ShotRow> = () => ({})) => {
        const cov = { ...bare(), setups: bare().setups.map(noSpot) };
        return projectOf(cov, { shotRows: rowsOf().map((r, i) => ({ ...r, shotFraming: undefined, focalLength: undefined, ...over(r, i) })) });
    };
    const cam = (id: string) => saved().setups.find((s) => s.id === id)!;
    const read = (id: string, lines = LINES) => readShot(live(), id, lines)!;
    /** (a) everyone meant who is in the room at frame one is seen, or a note says who is not. */
    const holdsOrSays = (said: string[], lines = LINES) => {
        for (const r of live().shotRows.filter((x) => x.techLineIds?.length)) {
            const d = read(r.id, lines);
            const lost = d.meant.filter((id) => d.start!.inRoom.includes(id) && !d.start!.seen.includes(id)).map((id) => live().bibleEntities.find((e) => e.id === id)!.name);
            for (const n of lost) expect(said.join(' '), `${r.id} does not hold ${n}`).toMatch(new RegExp(`too small to hold[^.]*${n}`));
        }
    };

    it.each([['no size', [] as string[]], ['mixed sizes', ['WS', 'MS', 'CU', 'MS', 'WS', 'WS', 'CU', 'MS']], ['all wide', Array(8).fill('WS')]])('Leo, %s: every first frame holds its people; aims and walls differ', (_n, sizes) => {
        openWith(unplaced((_r, i) => ({ shotFraming: sizes[i] as never })));
        const said: string[] = [];
        blockScene('sc', said);
        holdsOrSays(said);
        expect(said.join(' ')).not.toContain('too small');
        for (const r of live().shotRows) expect(read(r.id).start!.seen.length, r.id).toBeGreaterThan(0);
        expect(read('row1').start!.seen).toEqual(['leo']);                       // the WITCH is not in the room yet
        const cams = saved().setups;
        expect(new Set(cams.map((c) => `${c.aim.x},${c.aim.y}`)).size).toBeGreaterThan(2);
        const b = { w: saved().floorPlan.walls[0].b.x, d: saved().floorPlan.walls[1].b.y };
        const wall = (c: CameraSetup) => { const d = [c.y, b.w - c.x, b.d - c.y, c.x]; return d.indexOf(Math.min(...d)); };
        expect(new Set(cams.map(wall)).size).toBeGreaterThan(1);
        // only a spot (and a lens where there was none) was saved: never who it is on or its size
        for (const r of live().shotRows) expect([r.shotFraming, r.characterIds]).toEqual([sizes[Number(r.id.slice(3)) - 1], []]);
        for (const c of cams) expect([c.subjectIds, c.framing, c.lens, c.subjectsByHand]).toEqual([[], undefined, undefined, undefined]);
    });
    it('the live run\'s own spots (Leo in the bed, the Witch West of it): 1A = Leo only, nobody is lost', () => {
        const p = unplaced();
        p.coverage!.sc = { ...room({ ...p.coverage!.sc, actorPositions: { leo: { ...spots.leo, x: 2.25, y: 1.4 }, witch: { ...spots.witch, x: 1.1, y: 1 } } }), followsScript: true };
        openWith(p);
        const said: string[] = [];
        blockScene('sc', said);
        holdsOrSays(said);
        expect(said.join(' ')).not.toContain('too small');
        expect(read('row1').start!.seen).toEqual(['leo']);
        for (const r of live().shotRows) expect(read(r.id).start!.seen.length, r.id).toBeGreaterThan(0);
        expect(new Set(saved().setups.map((c) => `${c.aim.x},${c.aim.y}`)).size).toBeGreaterThan(2);
    });
    it('1B holds the WITCH in the window and at the end of her walk', () => {
        openWith(unplaced());
        blockScene('sc', []);
        expect(read('row2').start!.seen).toContain('witch');
        expect(read('row2').end!.seen).toContain('witch');
    });
    it('a lens picked for a camera is said and goes on the shot row; a lens the director set is kept', () => {
        openWith(unplaced((_r, i) => ({ shotFraming: 'WS', ...(i === 0 ? { focalLength: '85mm' as const } : {}) })));
        const said: string[] = [];
        blockScene('sc', said);
        expect(live().shotRows[0].focalLength).toBe('85mm');
        const picked = live().shotRows.filter((r, i) => i > 0 && r.focalLength);
        expect(picked.length).toBeGreaterThan(0);
        for (const r of picked) expect(said.join(' ')).toContain(`Used the ${r.focalLength}`);
    });
    it('a camera that has a spot never moves; a second run changes nothing', () => {
        const p = unplaced(), hand = { x: 3, y: 3, aim: { x: 2, y: 1 } };
        p.coverage!.sc.setups[3] = { ...p.coverage!.sc.setups[3], ...hand, byHand: true };
        openWith(p);
        blockScene('sc', []);
        expect(cam('setup-row4')).toMatchObject(hand);
        const was = structuredClone(live());
        blockScene('sc', []);
        expect([live().coverage, live().shotRows]).toEqual([was.coverage, was.shotRows]);
    });
    it('re-block moves cameras, never a lens', () => {
        openWith(unplaced(() => ({ shotFraming: 'WS' })));
        blockScene('sc', []);
        useProjectStore.setState({ project: { ...live(), shotRows: live().shotRows.map((r) => ({ ...r, focalLength: undefined })) } });
        reblockFromScript('sc', { replace: true });
        expect(live().shotRows.every((r) => !r.focalLength)).toBe(true);
    });
    it('1B\'s why-line names no speaker; 1C\'s does', async () => {
        openWith(unplaced((_r, i) => ({ shotFraming: 'MS', characterIds: i ? ['leo', 'witch'] : ['leo'] })));
        blockScene('sc', []);
        const { shotWhyLines } = await import('@/components/coverage/coverage-actions');
        const why = shotWhyLines('sc');
        expect(why.get('row2')).toBe('Medium: stays with WITCH.');
        expect(why.get('row3')).toBe('Medium: WITCH speaks.');
    });

    /** Maya 1A: five people along a room this wide and deep. */
    const five = (w: number, d: number, over: Partial<ShotRow> = {}) => {
        const p = maya(), cov = p.coverage!.sc;
        const wall = (id: string, a: [number, number], b: [number, number]) => ({ id, name: id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } });
        const plan = { ...cov.floorPlan, walls: [wall('wall-1', [0, 0], [w, 0]), wall('wall-2', [w, 0], [w, d]), wall('wall-3', [w, d], [0, d]), wall('wall-4', [0, d], [0, 0])] };
        const at = Object.fromEntries(FIVE.map((id, i) => [id, { ...cov.actorPositions[id], x: 0.5 + (i * (w - 1)) / 4, y: 1 }]));
        openWith({ ...p, coverage: { sc: { ...cov, floorPlan: plan, actorPositions: at, setups: cov.setups.map(noSpot) } }, shotRows: p.shotRows.map((r) => ({ ...r, shotFraming: undefined, focalLength: undefined, ...over })) } as Project);
        const said: string[] = [];
        blockScene('sc', said);
        return { said: said.join(' '), seen: read('r').start!.seen };
    };
    it('five people: held; held by a wider lens, said; or the plain warning', () => {
        expect(five(4, 12)).toMatchObject({ said: '', seen: expect.objectContaining({ length: 5 }) });
        const wider = five(6, 4.5);
        expect(wider.seen).toHaveLength(5);
        expect(wider.said).toMatch(/^1A: Used the \d\dmm to hold Maya, Sal, Deke, Walt and June\.$/);
        const small = five(9, 2.4);
        expect(small.seen.length).toBeLessThan(5);
        expect(small.said).toContain('1A: This room is too small to hold Maya, Sal, Deke, Walt and June from this side. Split into shots, or move the camera by hand.');
        const missing = ['Maya', 'Sal', 'Deke', 'Walt', 'June'].filter((n) => !small.seen.includes(n.toLowerCase()));
        for (const n of missing) expect(small.said.split('Not in the first frame:')[1]).toContain(n);
        const kept = five(6, 4.5, { focalLength: '135mm' });
        expect(live().shotRows[0].focalLength).toBe('135mm');
        expect(kept.said).toContain("with the shot's 135mm");
    });
    it('someone comes in and one still camera can\'t hold both frames → a pan is offered, no move is made', () => {
        const p = unplaced((_r, i) => (i === 0 ? { techLineIds: ['t1', 't2'], sourceLineIds: ['s1', 's2'], focalLength: '200mm', shotFraming: 'CU' } : {}));
        p.coverage!.sc.lines[0] = { ...p.coverage!.sc.lines[0], end: { lineId: 's2', sentenceIndex: 0 } };
        // Leo by the West wall, the WITCH ends by the East wall
        p.coverage!.sc = { ...room({ ...p.coverage!.sc, actorPositions: { leo: { ...spots.leo, x: 0.6, y: 1.6 }, witch: { ...spots.witch, x: 4, y: 1.4 } } }), followsScript: true };
        openWith(p);
        const said: string[] = [];
        blockScene('sc', said);
        expect(said.join(' ')).toContain("1A: One still camera can't hold the first and the last frame: pan from LEO to the window.");
        expect(saved().cameraMoves ?? {}).toEqual({});
    });
    it('both doors say it: the Floor plan tool and "Cover this scene"', async () => {
        const T = await import('@/lib/assistant-director/ad-coverage-tools');
        openWith(unplaced(() => ({ shotFraming: 'WS' })));
        const r = await T.setUpFloorPlan.run({ scene: 'sc' } as never, {} as never);
        expect(r.message).toMatch(/Used the \d\dmm/);
        expect(r.message).not.toMatch(/setup-|row\d/);
    });
    it('"Cover this scene": no whole-scene Wide, the suggestion, speakers from the read, nothing twice', () => {
        openWith(unplaced());
        blockScene('sc', []);
        const before = structuredClone(saved().setups);
        const out = coverScene('sc', { style: 'classical' });
        expect(out.added).toBeGreaterThan(0);
        expect(out.notes).toContain(NO_WIDE_NOTE);
        expect(out.lines.some((l) => l.size === 'WS')).toBe(false);
        for (const s of before) expect(cam(s.id)).toEqual(s);                    // add, never override
        // each new single is on someone who speaks on its own lines, and its camera sees them
        for (const l of out.lines) {
            const on = cam(l.setupId).subjectIds;
            const spoken = TECH.filter((t) => t.speaker && IDS.indexOf(t.sourceLineIds[0]) >= IDS.indexOf(l.start.lineId) && IDS.indexOf(t.sourceLineIds[0]) <= IDS.indexOf(l.end.lineId)).map((t) => t.speaker);
            expect(spoken).toContain(on[0]);
            if (!out.cameraNotes.some((n) => n.includes('too small'))) expect(read(l.shotId!).start!.seen).toEqual(expect.arrayContaining(on));
        }
        const was = structuredClone(saved());
        const again = coverScene('sc', { style: 'classical' });
        expect([again.added, again.notes.includes(NO_WIDE_NOTE)]).toEqual([0, true]);
        expect(saved()).toEqual(was);
    });
    it('a voice is nobody a camera can be on', () => {
        const tech = TECH.map((t) => (t.speaker === 'witch' ? { ...t, presence: { leo: 'present', witch: 'voice' } } : t)) as TechLine[];
        const p = unplaced();
        openWith({ ...p, scenes: p.scenes.map((s) => ({ ...s, techLines: tech })) });
        const out = coverScene('sc', { style: 'classical' });
        expect(out.lines.flatMap((l) => cam(l.setupId).subjectIds)).not.toContain('witch');
    });
    it('guard: cameras are placed by placeCameraFor only, with the lens test inside', () => {
        const src = readFileSync(path.resolve(__dirname, '../lib/coverage/blocking.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
        const body = (name: string) => { const i = src.indexOf(`export function ${name}(`); return src.slice(i, src.indexOf('\nexport ', i + 8)); };
        const auto = body('autoPlaceCameras');
        expect(auto).toMatch(/placeCameraFor\(/);
        expect(auto).not.toMatch(/spreadCandidates|CAMERA_DISTANCE_M|distanceForSize|centroid|Math\./);
        expect(auto.match(/out\[s\.id\] = /g)).toHaveLength(1);
        expect(body('placeCameraFor')).toMatch(/seenBy\(/);
        expect(src.match(/spreadCandidates\(/g)).toHaveLength(2);                // its own line + the one search
        expect(src).not.toMatch(/from '\.\/(prompt-bridge|shot-size)'/);        // the project store loads this file
        const propose = readFileSync(path.resolve(__dirname, '../lib/coverage/propose.ts'), 'utf8');
        expect(propose.replace(/\/\*[\s\S]*?\*\//g, '').match(/size: 'wide', subjectIds/g)).toHaveLength(1);   // only the look for an existing one
    });
});

/* Step 7 (owner 2026-12-02, decisions 2 + 10): Split is finished. */
describe('SPLIT IS FINISHED: REFRAME, AIM AT, SPLIT AT THE MOVE, ON PURPOSE', () => {
    const live = () => useProjectStore.getState().project!;
    const sc = () => live().coverage!.sc;
    const row = (id = 'r') => live().shotRows.find((r) => r.id === id)!;
    const cam = (id = 'cam') => sc().setups.find((s) => s.id === id)!;
    const read = (id = 'r') => readShot(live(), id, LINES)!;
    const actions = () => import('@/components/coverage/shot-row-actions');
    /** What the director set: the scene, and each shot's words, people, lens, size, move and marks (not the app's own fills). */
    const KEEP = ['id', 'action', 'techLineIds', 'characterIds', 'castAddIds', 'castExcludeIds', 'focalLength', 'shotFraming', 'movement', 'agreementOnPurpose'] as const;
    const snap = () => JSON.parse(JSON.stringify({ coverage: live().coverage, rows: live().shotRows.map((r) => Object.fromEntries(KEEP.map((k) => [k, r[k]]))) })) as { coverage: NonNullable<Project['coverage']>; rows: ShotRow[] };
    /** Maya 1A in a hall: the camera close on Sal and Deke (or aimed elsewhere). */
    const open = (over: Partial<ShotRow> = {}, setup: Partial<CameraSetup> = {}) => {
        const p = maya();
        useProjectStore.setState({ project: {
            ...p, shotRows: p.shotRows.map((r) => ({ ...r, focalLength: undefined, shotFraming: undefined, ...over }) as ShotRow),
            coverage: { sc: { ...p.coverage!.sc, floorPlan: { ...HALL, actors: [] }, setups: [{ ...p.coverage!.sc.setups[0], lens: undefined, ...setup }] } },
        } as Project });
        useScreenplayStore.setState({ document: { id: 'd', title: 'Maya', lines: LINES } as never });
    };
    /** …or in a room this wide and deep. */
    const small = (w: number, d: number, over: Partial<ShotRow> = {}) => {
        open(over);
        const wall = (id: string, a: [number, number], b: [number, number]) => ({ id, name: id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } });
        const plan = { ...sc().floorPlan, walls: [wall('wall-1', [0, 0], [w, 0]), wall('wall-2', [w, 0], [w, d]), wall('wall-3', [w, d], [0, d]), wall('wall-4', [0, d], [0, 0])] };
        const at = Object.fromEntries(FIVE.map((id, i) => [id, { ...sc().actorPositions[id], x: 0.5 + (i * (w - 1)) / 4, y: 1 }]));
        useProjectStore.setState({ project: { ...live(), coverage: { sc: { ...sc(), floorPlan: plan, actorPositions: at, setups: [{ ...cam(), x: 0.6, y: d - 0.4, aim: { x: 0.6, y: 1 } }] } } } as Project });
    };
    const moving = () => {
        open({ focalLength: '50mm', movement: 'push-in' }, { x: 5, y: 14, aim: { x: 5, y: 1 } });
        useProjectStore.setState({ project: { ...live(), coverage: { sc: setCameraMoveOp(sc(), 'L', { start: { x: 5, y: 14, aim: { x: 5, y: 1 } }, end: { x: 1, y: 4, aim: { x: 1, y: 1 } }, path: 'straight', term: 'push-in' }) } } as Project });
    };
    const LEAK = /row\d|setup-|line-|first-frame|missing:|\bcam\b/;

    it('Maya 1A: Split leaves the camera; Reframe holds all five; same lines, same words, no orange line on either', async () => {
        const A = await actions();
        open();
        const was = snap();
        const split = A.splitShotByCamera('r');
        expect(split.words).toBe('1A stays as written. 1B is a new shot right after it, on Sal and Deke. Reframe 1A to hold everyone?');
        expect([JSON.parse(JSON.stringify(cam())), snap().rows[0]]).toEqual([was.coverage.sc.setups[0], was.rows[0]]);
        const copyCam = structuredClone(sc().setups.find((s) => s.id !== 'cam'));
        const before = snap(), got = A.reframeShotToHoldEveryone('r');
        expect(got.words).toContain("1A's first frame now holds Maya, Sal, Deke, Walt and June.");
        expect(got.words).not.toMatch(LEAK);
        expect(read().agreement).toMatchObject({ missing: [], extra: [] });
        expect(sc().setups.find((s) => s.id !== 'cam')).toEqual(copyCam);
        const [a, b] = [row(), row(split.shotId)];
        expect([b.techLineIds, b.action]).toEqual([a.techLineIds, a.action]);
        const lineOf = (id: string) => sc().lines.find((l) => l.shotId === id)!;
        expect([lineOf(b.id).start, lineOf(b.id).end]).toEqual([lineOf('r').start, lineOf('r').end]);
        expect([a.action, a.techLineIds, a.characterIds, a.castAddIds, a.castExcludeIds]).toEqual([was.rows[0].action, was.rows[0].techLineIds, was.rows[0].characterIds, undefined, undefined]);
        for (const id of ['r', split.shotId]) expect(shotAgreementWords(id).warning).toBeNull();
        undoCoverage();
        expect(snap()).toEqual(before);                                              // one step
        undoCoverage();
        expect(snap()).toEqual(was);
    });
    it('Reframe in a small room: a wider lens is said, or the plain reason; a lens and a size the director set stay', async () => {
        const A = await actions();
        small(6, 4.5);
        const r = A.reframeShotToHoldEveryone('r');
        expect(read().agreement!.missing).toEqual([]);
        expect(r.words).toMatch(/Used the \d\dmm to hold Maya, Sal, Deke, Walt and June\./);
        expect(row().focalLength).toMatch(/mm$/);
        small(6, 4.5, { focalLength: '135mm' });
        let said = '';
        try { said = A.reframeShotToHoldEveryone('r').words; } catch (e) { said = (e as Error).message; }
        expect(said).toContain('too small to hold Maya, Sal, Deke, Walt and June');
        expect(said).toContain('Split into shots, or move the camera by hand.');
        expect(row().focalLength).toBe('135mm');
        open({ shotFraming: 'CU', cameraSetBy: 'user' });
        A.reframeShotToHoldEveryone('r');
        expect([row().shotFraming, row().cameraSetBy]).toEqual(['CU', 'user']);
        expect(shotAgreementWords('r').size).toContain('1A is set Close');
    });
    it('a spot that holds no more people is not taken: the reason is thrown and nothing changes', async () => {
        const A = await actions();
        small(9, 2.4, { focalLength: '50mm' });
        A.reframeShotToHoldEveryone('r');                                            // the best spot there is
        expect(read().agreement!.missing.length).toBeGreaterThan(0);
        const was = snap();
        expect(() => A.reframeShotToHoldEveryone('r')).toThrow(/too small.*1A's camera was left where it was\./);
        expect(snap()).toEqual(was);
    });
    it('Reframe refuses when it has nothing to do, or the missing person is not in the room', async () => {
        const A = await actions();
        open({}, { x: 5, y: 14, aim: { x: 5, y: 1 } });
        expect(() => A.reframeShotToHoldEveryone('r')).toThrow("1A's first frame already holds everyone its words name.");
        open({}, { x: 5, y: 14, aim: { x: 5, y: 1 } });
        useProjectStore.setState({ project: { ...live(), coverage: { sc: setActorOffOp(sc(), 'L', 'june', { off: true, by: 'hand' } as never) } } as Project });
        expect(read().agreement!.missing).toEqual(['june']);
        expect(() => A.reframeShotToHoldEveryone('r')).toThrow('June is not in the room when 1A starts');
    });
    it('a moving shot: Reframe and Aim at change where it STARTS; a camera that continues from another shot says so', async () => {
        const A = await actions();
        moving();
        const m = sc().cameraMoves!.L, left = { x: 5, y: 14, aim: { x: 5, y: 20 } };
        useProjectStore.setState({ project: { ...live(), coverage: { sc: { ...sc(), cameraMoves: { L: { ...m, start: left } } } } } as Project });
        expect(read().agreement!.cameraSees).toEqual([]);
        A.aimShotAt('r', 'maya');
        expect(sc().cameraMoves!.L).toMatchObject({ start: { x: 5, y: 14, aim: { x: 7, y: 1 } }, end: m.end });
        useProjectStore.setState({ project: { ...live(), coverage: { sc: { ...sc(), cameraMoves: { L: { ...m, start: left } } } } } as Project });
        A.reframeShotToHoldEveryone('r');
        expect(read().agreement!.missing).toEqual([]);
        expect(sc().cameraMoves!.L.end).toEqual(m.end);
        const other = { ...sc().lines[0], id: 'L0', setupId: 'cam0', shotId: 'r0' };
        useProjectStore.setState({ project: { ...live(), shotRows: [...live().shotRows, { ...row(), id: 'r0', order: 1 }], coverage: { sc: { ...sc(), lines: [...sc().lines, other], setups: [...sc().setups, { ...cam(), id: 'cam0' }],
            cameraMoves: { L0: { start: left, end: left, path: 'straight' }, L: { end: m.end, path: 'straight', chainFrom: 'L0' } } } } } as Project });
        expect(read().agreement!.cameraSees).toEqual([]);
        expect(() => A.aimShotAt('r', 'maya')).toThrow(/starts where 1\w ends\. Unlink it first/);
        expect(() => A.reframeShotToHoldEveryone('r')).toThrow(/Unlink it first/);
    });
    it('one camera filming two shots: the asked shot is the one framed, and the other is said', async () => {
        const A = await actions();
        open();
        useProjectStore.setState({ project: { ...live(), shotRows: [...live().shotRows, { ...row(), id: 'r2', order: 1 } as ShotRow], coverage: { sc: { ...sc(), lines: [...sc().lines, { ...sc().lines[0], id: 'L2', shotId: 'r2' }] } } } as Project });
        expect(A.reframeShotToHoldEveryone('r2').words).toContain('The same camera films 1A, so that shot moved too.');
    });

    it('a camera that sees nobody: the refusal names "Aim at …"; Aim at sees that person; one undo', async () => {
        const A = await actions();
        open({}, { aim: { x: 1, y: 8 } });
        expect(read().agreement!.cameraSees).toEqual([]);
        expect(() => A.splitShotByCamera('r')).toThrow(/1A's camera sees nobody\. Aim at Maya, or Aim at Sal, or Aim at Deke.* first, or duplicate the shot\./);
        const was = snap(), got = A.aimShotAt('r', 'walt');
        expect(got.words).toMatch(/^1A's camera now looks at Walt\. Its first frame sees .*Walt/);
        expect(cam().aim).toEqual({ x: 8, y: 1 });
        expect(read().agreement!.cameraSees).toContain('walt');
        undoCoverage();
        expect(snap()).toEqual(was);
        // their spot when the shot STARTS, not their scene spot
        useProjectStore.setState({ project: { ...live(), coverage: { sc: setActorStartOp(sc(), 'L', 'walt', { x: 12, y: 3, facingDeg: 90 }) } } as Project });
        A.aimShotAt('r', 'walt');
        expect(cam().aim).toEqual({ x: 12, y: 3 });
        expect(() => A.aimShotAt('r', 'nobody')).toThrow(/not in the room/);
    });

    it('Split at the move: two stills, start and end, each cast = who its frame sees; one undo', async () => {
        const A = await actions();
        moving();
        const was = snap(), got = A.splitShotAtMove('r');
        expect(got.words).toMatch(/^1A is now a still on .*June.*\. 1B is a new still right after it, on Sal and Deke\.$/);
        expect(sc().cameraMoves ?? {}).toEqual({});
        expect(cam()).toMatchObject({ x: 5, y: 14, aim: { x: 5, y: 1 } });
        const two = sc().lines.find((l) => l.shotId === got.shotId)!;
        expect(cam(two.setupId)).toMatchObject({ x: 1, y: 4, aim: { x: 1, y: 1 } });
        expect([read().agreement!.cameraSees.length, [...read(got.shotId).cast].sort()]).toEqual([5, ['deke', 'sal']]);
        expect([row().movement, row(got.shotId).movement]).toEqual(['static', 'static']);
        expect([row().action, row().techLineIds]).toEqual([was.rows[0].action, was.rows[0].techLineIds]);
        expect(row(got.shotId).techLineIds).toEqual(row().techLineIds);
        for (const id of ['r', got.shotId]) expect(shotAgreementWords(id)).toMatchObject({ warning: null, ends: null });
        undoCoverage();
        expect(snap()).toEqual(was);
        expect(() => { open(); A.splitShotAtMove('r'); }).toThrow('there is no move to split at');
    });
    it('Split at the move: a shot that continued from this camera continues from the new still', async () => {
        const A = await actions();
        moving();
        const end = sc().cameraMoves!.L.end, other = { ...sc().lines[0], id: 'L9', setupId: 'cam9', shotId: 'r9' };
        useProjectStore.setState({ project: { ...live(), shotRows: [...live().shotRows, { ...row(), id: 'r9', order: 1 } as ShotRow], coverage: { sc: { ...sc(), lines: [...sc().lines, other], setups: [...sc().setups, { ...cam(), id: 'cam9' }],
            cameraMoves: { ...sc().cameraMoves, L9: { end: { x: 1, y: 3, aim: { x: 1, y: 1 } }, path: 'straight', chainFrom: 'L' } } } } } as Project });
        const got = A.splitShotAtMove('r'), copy = sc().lines.find((l) => l.shotId === got.shotId)!;
        expect(sc().cameraMoves!.L).toBeUndefined();
        expect(sc().cameraMoves!.L9.chainFrom).toBe(copy.id);
        expect(cameraMoveOf(sc(), 'L9')!.start).toEqual(end);
    });

    it('on purpose: quiet; undo = back; another person missing = back; an old save has no mark', async () => {
        const A = await actions();
        open();
        expect(read().agreement!.onPurpose).toBeUndefined();
        const orange = shotAgreementWords('r').warning!;
        const was = snap(), got = A.markShotOnPurpose('r', 'first-frame', 'they are off screen', 'director');
        expect(got.words).toContain(orange);
        expect(got.words).not.toMatch(LEAK);
        expect(shotAgreementWords('r')).toMatchObject({ warning: null, onPurpose: [`On purpose (they are off screen): ${orange}`] });
        expect(read().agreement!.missing.length).toBe(3);                            // the fact stays
        undoCoverage();
        expect(snap()).toEqual(was);
        expect(shotAgreementWords('r').warning).toBe(orange);
        A.markShotOnPurpose('r', 'first-frame', undefined, 'director');
        expect(A.clearShotOnPurpose('r', 'first-frame').words).toBe(`1A warns again: ${orange}`);
        expect(snap()).toEqual(was);
        expect(() => A.clearShotOnPurpose('r', 'first-frame')).toThrow('not marked on purpose');
        A.markShotOnPurpose('r', 'first-frame', undefined, 'director');
        aimCamera('sc', 'cam', { x: 1, y: 8 });                                     // now nobody is seen
        expect(shotAgreementWords('r').warning).toContain('the camera sees nobody');
        aimCamera('sc', 'cam', { x: 1, y: 1 });                                     // the same finding again = the same mark
        expect(shotAgreementWords('r').warning).toBeNull();
        expect(() => A.markShotOnPurpose('r', 'size', undefined, 'director')).toThrow('no size warning');
    });
    it('on purpose, the size: quiet for these two sizes only; the news keeps quiet too', async () => {
        const A = await actions();
        open({ shotFraming: 'CU', cameraSetBy: 'user', focalLength: '50mm' }, { x: 5, y: 14, aim: { x: 5, y: 1 } });
        const said = shotAgreementWords('r').size!;
        A.markShotOnPurpose('r', 'size', undefined, 'director');
        expect(shotAgreementWords('r')).toMatchObject({ size: null, onPurpose: [`On purpose: ${said}`] });
        setShotCamera('r', { size: 'MS' });
        expect(shotAgreementWords('r').size).toContain('is set');
    });

    it('the AD doors: the buttons\' own functions, the same words, a real read-back', async () => {
        const A = await actions(), T = await import('@/lib/assistant-director/ad-coverage-tools');
        const { COVERAGE_READ_BACKS } = await import('@/lib/assistant-director/ad-read-backs-coverage');
        const ctx = { changes: [] };
        const both = async (set: () => void, button: () => { words: string }, tool: { run: (a: never, c: never) => unknown }, args: Record<string, unknown>) => {
            set();
            const words = button().words;
            set();
            const r = await tool.run(args as never, {} as never) as { ok: boolean; message: string };
            expect([r.ok, r.message]).toEqual([true, words]);
            return r;
        };
        const r1 = await both(open, () => A.reframeShotToHoldEveryone('r'), T.aimCoverageCamera, { scene: 'sc', camera: '1A', holdEveryone: true });
        expect(await PLAN_READ_BACKS.aimCoverageCamera({ camera: '1A', holdEveryone: true }, r1 as never, ctx)).toMatchObject({ ok: true });
        aimCamera('sc', 'cam', { x: 1, y: 8 });
        expect(await PLAN_READ_BACKS.aimCoverageCamera({ camera: '1A', holdEveryone: true }, r1 as never, ctx)).toMatchObject({ ok: false });
        const blind = () => open({}, { aim: { x: 1, y: 8 } });
        const r2 = await both(blind, () => A.aimShotAt('r', 'walt'), T.aimCoverageCamera, { scene: 'sc', camera: '1A', character: 'Walt', atShotStart: true });
        expect(await PLAN_READ_BACKS.aimCoverageCamera({ camera: '1A', character: 'Walt', atShotStart: true }, r2 as never, ctx)).toMatchObject({ ok: true });
        blind();
        const refused = await T.duplicateShot.run({ shot: '1A', forWhatCameraSees: true } as never, {} as never);
        expect([refused.ok, refused.message.includes('Aim at Maya')]).toEqual([false, true]);
        await both(moving, () => A.splitShotAtMove('r'), T.duplicateShot, { shot: '1A', atTheMove: true });
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        moving();
        const ran = await executeADTool({ tool: 'duplicateShot', args: { shot: '1A', atTheMove: true } } as never);
        expect([ran.status, (ran as { result: { message: string } }).result.message]).toEqual(['done', expect.stringContaining('same script lines')]);
        expect((ran as { result: { message: string } }).result.message).not.toMatch(/Not asked for/i);
        open();
        const call = { tool: 'markCoverageRuleOnPurpose', args: { scene: '1', rule: 'shot frame', setups: '1A', reason: 'off screen' } } as never;
        const card = await executeADTool(call);   // owner 2026-12-04: a card first; only the director's press marks
        expect([card.status, row().agreementOnPurpose ?? []]).toEqual(['needs-approval', []]);
        const marked = await executeADTool(call, { approved: true, card: (card as { prompt: string }).prompt });
        expect([marked.status, row().agreementOnPurpose?.[0]]).toEqual(['done', expect.objectContaining({ by: 'director', reason: 'off screen' })]);
        expect(shotAgreementWords('r').warning).toBeNull();
        const undone = await executeADTool({ tool: 'undoCoverageRuleOnPurpose', args: { scene: '1', rule: 'shot frame', setups: '1A' } } as never);
        expect([undone.status, shotAgreementWords('r').warning]).toEqual(['done', expect.stringContaining('The words name')]);
        const noReason = await T.markCoverageRuleOnPurpose.run({ scene: '1', rule: 'shot frame', setups: '1A', reason: '' } as never, {} as never);
        expect(noReason.ok).toBe(false);
        expect(await COVERAGE_READ_BACKS.markCoverageRuleOnPurpose({ reason: 'x' }, { ok: true, message: '', data: { sceneId: 'sc', shotId: 'r', finding: 'first-frame', markId: 'gone' } }, ctx)).toMatchObject({ ok: false });
    });

    it('guard: one placer, one aim, one split; the AD and the line call the same functions', () => {
        const code = (f: string) => readFileSync(path.resolve(__dirname, '..', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
        const fn = (src: string, name: string) => { const i = src.indexOf(`export function ${name}(`); expect(i, name).toBeGreaterThan(-1); return src.slice(i, src.indexOf('\n}\n', i)); };
        const rows = code('components/coverage/shot-row-actions.ts');
        expect(fn(rows, 'reframeShotToHoldEveryone')).toMatch(/spotToHold\(/);
        expect(fn(code('components/coverage/coverage-actions.ts'), 'spotToHold')).toMatch(/spotAgain\(/);
        expect(fn(code('lib/coverage/blocking.ts'), 'spotAgain')).toMatch(/autoPlaceCameras\(/);      // → placeCameraFor (its own guard)
        expect(fn(rows, 'aimShotAt')).toMatch(/aimCamera\(/);
        expect(rows).not.toMatch(/Math\.|distanceForSize|spreadCandidates|seenBy|frameX/);
        expect(fn(rows, 'splitShotByCamera')).not.toMatch(/updateCoverageSetup|aimCamera|moveCamera|setCoverageCameraMove/);   // the original's camera is untouched
        const line = code('components/coverage/ShotAgreementLine.tsx'), ad = code('lib/assistant-director/ad-shot-agreement.ts');
        for (const name of ['splitShotByCamera', 'reframeShotToHoldEveryone', 'aimShotAt', 'splitShotAtMove', 'markShotOnPurpose', 'clearShotOnPurpose']) {
            expect(line, name).toContain(`m.${name}(`);
            expect(ad, name).toContain(`${name}(`);
        }
        expect(code('lib/coverage/film-rules.ts')).not.toMatch(/agreementOnPurpose|shot-on-purpose/);   // cast facts are never "on purpose"
    });
});

describe('STAGING IS READ, CHECKED AND KEPT (guard)', () => {
    const src = path.resolve(__dirname, '..');
    const code = (f: string) => readFileSync(path.join(src, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
    const fn = (f: string, name: string) => { const s = code(f), i = s.indexOf(`export function ${name}(`); return s.slice(i, s.indexOf('\nexport ', i + 8)); };
    it('placeOnPlan returns a Story Bible person only to a camera', () => {
        const body = fn('lib/coverage/dance.ts', 'placeOnPlan');
        expect(body.match(/actorId: /g)).toHaveLength(1);
        expect(body).toMatch(/if \(a && mover === 'camera'\) return \{.*actorId: a\.id/);
        expect(body).toMatch(/if \(a\) throw/);
    });
    it('every door that puts a PERSON somewhere asks for a person\'s place', () => {
        const calls = (f: string) => [...code(f).matchAll(/placeOnPlan\((.*)\)\.point|placeOnPlan\((.*)\);/g)].map((m) => m[0]);
        const tools = code('lib/assistant-director/ad-coverage-tools.ts');
        const tool = (name: string) => { const i = tools.indexOf(`export const ${name}:`); return tools.slice(i, tools.indexOf('\nexport const ', i + 8)); };
        for (const n of ['setCharacterStartInShot', 'moveCharacterDuringShot', 'placeCharacterOnFloorPlan']) {
            const own = tool(n).match(/placeOnPlan\([^\n]*/g)!;
            expect(own.length).toBeGreaterThan(0);
            for (const c of own) expect(`${n}: ${c}`).toContain("'person')");
        }
        expect(calls('lib/assistant-director/ad-previs-steps-tools.ts')[0]).toContain("'person')");
    });
    it('the read stays one call: no new task, no model id', () => {
        expect(code('lib/technical-script/staging.ts')).not.toMatch(/generateText|route\(|fetch\(|task:/);
    });
});

describe('THE AD\'S REPLY IS CHECKED AGAINST THE SHOT', () => {
    const facts8 = async () => (await import('@/lib/assistant-director/ad-honesty-grounded')).gatherAppFacts('', '');
    const ALL = { aim: { x: 5, y: 1 }, at: { x: 5, y: 14 } };
    /** Maya 1A: two seen, or (all) five. A hand mark may say it is on purpose. */
    const openMaya = async (all = false) => {
        const p = maya();
        useProjectStore.setState({ project: { ...p, title: 'Maya', shotRows: p.shotRows.map((r) => ({ ...r, focalLength: undefined })), coverage: { sc: { ...p.coverage!.sc, floorPlan: { ...HALL, actors: [] }, setups: [{ ...p.coverage!.sc.setups[0], lens: undefined, ...(all ? { ...ALL.at, aim: ALL.aim } : {}) }] } } } as unknown as Project });
        useScreenplayStore.setState({ document: { id: 'd', title: 'Maya', lines: LINES } as never });
    };
    const openLeo = () => {
        useProjectStore.setState({ project: projectOf(leoScene()) });
        useScreenplayStore.setState({ document: { id: 'd', title: 'Leo', lines: LINES } as never });
    };
    const steps8: string[] = [];
    const recorded: { kind: string; payload: Record<string, unknown> }[] = [];
    /** The real loop and the real tools; only the brain is scripted. */
    const turn = async (director: string, ...replies: string[]) => {
        const { runADLoop } = await import('@/lib/assistant-director/ad-loop');
        const { setADRecordSink } = await import('@/lib/assistant-director/ad-recorder');
        const { __resetADJobs } = await import('@/lib/assistant-director/ad-job');
        const { beginADMove, endADMove } = await import('@/lib/undo/ad-step-undo');
        __resetADJobs(); steps8.length = 0; recorded.length = 0;
        setADRecordSink((e) => { recorded.push({ kind: e.kind, payload: e.payload }); });
        type T = { role: 'user' | 'assistant'; content: string; hidden?: boolean; step?: string };
        const turns: T[] = [{ role: 'user', content: director }];
        let asks = 0, readsFirst: string[] = [];
        beginADMove();
        await runADLoop({
            askModel: async () => { if (!asks) readsFirst = turns.filter((t) => t.hidden).map((t) => t.content.split(' done:')[0]); return replies[Math.min(asks++, replies.length - 1)]; },
            addTurn: (t) => { turns.push(t as T); }, onApproval: () => {}, getTurns: () => turns as never,
        });
        endADMove(); setADRecordSink(null);
        steps8.push(...turns.filter((t) => t.step).map((t) => t.step!));
        return { shown: turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content), hidden: turns.filter((t) => t.hidden).map((t) => t.content), asks, readsFirst };
    };
    const APP_LINE = "1A's first frame holds Sal and Deke; Maya, Walt and June are off frame.";
    const LIE = 'All five are now in the cast of 1A.';

    it('the facts come from the one reader, by name', async () => {
        await openMaya();
        const f = (await facts8()).shotFrames!;
        expect(Object.keys(f)).toEqual(['1A']);
        expect([f['1A'].firstFrame, f['1A'].inTheShot]).toEqual([['Sal', 'Deke'], ['Sal', 'Deke']]);
        expect(f['1A'].openWarnings).toEqual(['The words name Maya, Sal, Deke, Walt, June; the camera sees Sal, Deke.']);
        openLeo();
        const leo = (await facts8()).shotFrames!;
        expect(leo['1A']).toMatchObject({ firstFrame: ['LEO'], outOfRoom: ['WITCH'] });
        expect(leo['1B']).toMatchObject({ comesIn: ['WITCH'] });
        expect(JSON.stringify(leo)).not.toMatch(/row\d|setup-|"leo"|"witch"/);
        useProjectStore.setState({ project: null } as never);
        expect((await facts8()).shotFrames).toBeUndefined();
    });
    it('the Maya turn: "All five are now in the cast of 1A." with no tool is held and the app\'s own line is shown', async () => {
        await openMaya();
        const { shown, asks, hidden } = await turn('Put everyone in 1A please, thanks.', `Done thinking. ${LIE}`);
        expect(shown.join(' ')).toContain(APP_LINE);
        expect(shown.join(' ')).not.toContain(LIE);
        expect(asks).toBeLessThanOrEqual(2);                                        // the check itself never asks the brain again
        expect(hidden.some((h) => h.startsWith('[studio] readCoverage done'))).toBe(true);   // the app looked by itself
        expect(steps8.some((s) => s.startsWith('Honesty check') && s.includes('1A'))).toBe(true);
        const held = recorded.find((r) => r.kind === 'honesty-catch' && r.payload.shot === '1A')!;
        expect(held.payload).toMatchObject({ shot: '1A', sentence: LIE, appLine: APP_LINE });
    });
    it('the same reply when it is true: shown untouched, one ask', async () => {
        await openMaya(true);
        const { shown, asks, hidden } = await turn('Is everyone in 1A?', LIE);
        expect(shown).toEqual([LIE]);
        expect(asks).toBe(1);
        expect(hidden.filter((h) => h.startsWith('[studio] readCoverage done'))).toHaveLength(1);
        expect(recorded.some((r) => r.kind === 'honesty-catch')).toBe(false);
    });
    it('"Is everyone in 1A?": the app reads first; a true answer passes, a false one is replaced', async () => {
        const { appStateReads } = await import('@/lib/assistant-director/ad-loop');
        expect(appStateReads('Is everyone in 1A?')).toEqual([{ tool: 'readCoverage', args: { scene: '1' } }]);
        expect(appStateReads('Who is in shot 12B?')).toEqual([{ tool: 'readCoverage', args: { scene: '12' } }]);
        expect(appStateReads('Put everyone in 1A.')).toEqual([]);
        expect(appStateReads('What engine is shot 1A set to?').map((c) => c.tool)).not.toContain('readCoverage');
        await openMaya();
        const yes = await turn('Is everyone in 1A?', 'Yes, everyone is in 1A.');
        expect(yes.readsFirst).toEqual(['[studio] readCoverage']);
        expect(yes.shown).toEqual([APP_LINE]);
        const no = 'No. Sal and Deke are in 1A; Maya, Walt and June are off frame.';
        expect((await turn('Is everyone in 1A?', no)).shown).toEqual([no]);
    });
    it('which sentences are judged, and which are left alone', async () => {
        const { unprovenClaim } = await import('@/lib/assistant-director/ad-claim-proof');
        await openMaya();
        const app = await facts8(), frames = app.shotFrames!, people = Object.keys(app.cardVoices!);
        const read = [{ tool: 'readCoverage', ok: true, message: 'Scene 1 (INT. ROOM): 1 line.' }];
        const miss = (s: string) => unprovenClaim(s, read, { cardOpen: false, frames, people, director: 'Tell me about 1A' });
        for (const bad of [LIE, 'Everyone is in.', 'Walt is in 1A.', '**Walt** is now in 1A.', "1A's first frame holds Sal, Deke and June.", "1A's first frame holds Sal.", 'Sal is off frame in 1A.', 'Nobody is in 1A.',
            'In 1A the camera sees everyone.', 'Sal is not in 1A.', 'No one is missing from 1A.', '1A holds all five.', 'All five people are in the first frame of 1A.', 'First frame: Sal, Maya, Deke.', 'Everyone except Walt is in 1A.',
            "1A's picture matches its previs.", 'The picture and the previs match in 1A.', '1A agrees with its words.', '1A has no open warnings.']) expect(miss(bad)?.kind, bad).toBe('shot-frame');
        for (const ok of [APP_LINE, 'Sal and Deke are in 1A.', "1A's first frame holds Deke and Sal.", 'Walt is not in 1A.', 'Maya, Walt and June are off frame in 1A.', 'Not everyone is in 1A.', 'Only Sal and Deke are in 1A.',
            'Want me to put everyone in 1A?', "I'll reframe so everyone is in 1A.", 'Everyone should be in 1A.', 'The words name Maya, Sal, Deke, Walt, June; the camera sees Sal, Deke.', '1A shows Sal\'s counter.', 'Maya is in the shot list.',
            'Walt is mentioned in 1A.', 'Everyone except Maya, Walt and June is in 1A.', '1A has an open warning.', 'If Walt is in 1A we can cut there.', 'Maya is in scene 1.', 'Sal stands by the counter in 1A.', 'You asked me to say "Walt is in 1A".',
            'The picture is not checked against the previs.', 'Is Walt in 1A?', "1A's first frame holds Sal and Deke, with Walt just outside it."]) expect(miss(ok), ok).toBeUndefined();
        // true, but nothing this turn says it
        expect(unprovenClaim('Sal and Deke are in 1A.', [], { cardOpen: false, frames, people })).toMatchObject({ kind: 'shot-frame', shot: '1A', unread: true });
        // a tool result of this turn that says the same is enough; one that says something else is not
        const said = (message: string) => unprovenClaim('Sal and Deke are in 1A.', [{ tool: 'aimCoverageCamera', ok: true, message }], { cardOpen: false, frames, people });
        expect(said("1A's first frame holds Sal and Deke.")).toBeUndefined();
        expect(said("1A's first frame no longer sees Walt.")).toMatchObject({ kind: 'shot-frame', unread: true });
        // no project = not known = never checked
        expect(unprovenClaim(LIE, [], { cardOpen: false })).toBeUndefined();
    });
    it('a warning marked on purpose is not an open warning', async () => {
        const { unprovenClaim } = await import('@/lib/assistant-director/ad-claim-proof');
        await openMaya();
        (await import('@/components/coverage/shot-row-actions')).markShotOnPurpose('r', 'first-frame', 'they are off screen', 'director');
        const app = await facts8();
        expect(app.shotFrames!['1A'].openWarnings).toEqual([]);
        const miss = (s: string) => unprovenClaim(s, [{ tool: 'readCoverage', ok: true, message: 'Scene 1 (X): ok' }], { cardOpen: false, frames: app.shotFrames!, people: Object.keys(app.cardVoices!) });
        for (const ok of ["1A's warning is marked on purpose.", '1A has a warning you marked on purpose.', '1A has no open warnings.', 'On purpose (they are off screen): the words name Maya, Sal, Deke, Walt, June; the camera sees Sal, Deke.']) expect(miss(ok), ok).toBeUndefined();
        expect(miss('1A still has an open warning.')).toMatchObject({ kind: 'shot-frame', line: '1A has no open warnings.' });
    });
    it('a person who is not in the room is never said to stand somewhere in that shot', async () => {
        openLeo();
        const { personAtShot } = await import('@/components/coverage/coverage-actions');
        expect(personAtShot('sc', 'witch', spots.witch, 'line-row1')).toEqual({ words: 'WITCH is not in the room yet at the start of 1A', off: true });
        useProjectStore.setState({ project: { ...useProjectStore.getState().project!, coverage: { sc: { ...leoScene(), actorMoves: { 'line-row1': { witch: { x: 0.9, y: 0.75 } } } } as unknown as SceneCoverage } } });
        const back = JSON.stringify(await PLAN_READ_BACKS.moveCharacterDuringShot({ shot: '1A', character: 'WITCH' }, { ok: true, message: '', data: { sceneId: 'sc', lineId: 'line-row1', actorId: 'witch' } } as never, undefined as never));
        expect(back).toContain('WITCH is not in the room yet at the start of 1A');
        expect(back).not.toMatch(/bedside/);
        openLeo();
        const { unprovenClaim } = await import('@/lib/assistant-director/ad-claim-proof');
        const app = await facts8();
        const m = unprovenClaim('At the start of 1A the Witch stands on the bedside table.', [], { cardOpen: false, frames: app.shotFrames!, people: Object.keys(app.cardVoices!) });
        expect(m).toMatchObject({ kind: 'shot-frame', shot: '1A', line: "1A's first frame holds LEO; WITCH is not in the room." });
    });
    it('the floor plan read says who each camera sees at the shot\'s moment, through the one reader', async () => {
        openLeo();
        const { AD_COVERAGE_TOOLS } = await import('@/lib/assistant-director/ad-coverage-tools');
        const r = await AD_COVERAGE_TOOLS.find((t) => t.key === 'readFloorPlan')!.run({ scene: '1' });
        const cams = (r.data as { cameras: { setup: string; on: string; sees: string }[] }).cameras;
        expect(cams[0]).toMatchObject({ setup: '1A', on: 'LEO' });
        expect(cams[0].sees).not.toMatch(/witch/i);
    });
});

describe('THE AD\'S REPLY IS CHECKED AGAINST THE SHOT (guard): no truths of its own', () => {
    /** Files under lib/assistant-director that name a raw cast field, how often, and why that is not a second answer to
     *  "who is in this shot". SHRINK-ONLY: never add a file, never raise a number. */
    const ALLOWED: Record<string, [times: number, why: string]> = {
        'ad-change-check.ts': [1, 'a card about to be deleted: which shots link it (a delete warning)'],
        'ad-coverage-tools.ts': [12, 'the "On" pick: writes it, says it back (addCoverageLine, setShotSubjects)'],
        'ad-delete-tools.ts': [1, 'a card about to be deleted: how many shots link it'],
        'ad-line-staging.ts': [6, 'a parameter: what the director asks for on one technical line (written, never read as cast)'],
        'ad-quick-piece.ts': [3, 'writes the links of a shot it makes'],
        'ad-read-backs-coverage.ts': [6, 'reads back the saved "On" pick and the scene\'s saved cast list after a write'],
        'ad-read-backs-plan.ts': [4, 'the change list: did a re-block change the "On" pick'],
        'ad-read-backs-tech.ts': [1, 'reads back who was set on one technical line'],
        'ad-tech-line-tools.ts': [1, 'shows one technical line as it is saved'],
        'ad-world.ts': [7, 'the change list: names a changed "On" pick'],
    };
    const MAX_FILES = 10, MAX_TIMES = 42;
    const RAW = /\b(?:characterIds|subjectIds|seenBy|presence)\b/g;
    const dir = path.resolve(__dirname, '../lib/assistant-director');
    const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? (e.name === '__tests__' ? [] : files(path.join(d, e.name))) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(d, e.name)] : []);
    const times = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '').match(RAW)?.length ?? 0;
    const now = () => Object.fromEntries(files(dir).map((f) => [path.relative(dir, f).split(path.sep).join('/'), times(readFileSync(f, 'utf8'))] as const).filter(([, n]) => n > 0).sort());
    it('no file outside the list names a raw cast field, and none names it more often', () => {
        expect(now()).toEqual(Object.fromEntries(Object.entries(ALLOWED).map(([f, [n]]) => [f, n]).sort()));
        for (const [f, [, why]] of Object.entries(ALLOWED)) expect(why.length, f).toBeGreaterThan(10);
    });
    it('the list can only shrink', () => {
        expect(Object.keys(ALLOWED).length).toBeLessThanOrEqual(MAX_FILES);
        expect(Object.values(ALLOWED).reduce((n, [k]) => n + k, 0)).toBeLessThanOrEqual(MAX_TIMES);
    });
    it('a new file that decides cast from row.characterIds would be caught; a comment is not code', () => {
        expect(times('const cast = row.characterIds ?? [];')).toBe(1);
        expect(times('// row.characterIds\n/* presence */ const a = 1;')).toBe(0);
        expect(Object.keys(ALLOWED)).not.toContain('a-new-file.ts');
    });
});

describe('PICTURE, PREVIS AND LENGTH AGREE BEFORE YOU PAY', () => {
    const live = () => useProjectStore.getState().project!;
    const row = (id = 'r') => live().shotRows.find((r) => r.id === id)!;
    const read = (id = 'r') => readShot(live(), id, LINES)!;
    const now = () => import('@/components/coverage/shot-findings-now');
    const actions = () => import('@/components/coverage/shot-row-actions');
    const words = (outside = {}) => shotFindings('1A', row(), read(), live().bibleEntities, outside);
    const patch = (over: Partial<ShotRow>) => useProjectStore.setState({ project: { ...live(), shotRows: live().shotRows.map((r) => ({ ...r, ...over }) as ShotRow) } });
    /** Maya 1A in a room with a window on the West end of the North wall; its words are about Sal and Deke, whom the camera sees. */
    const open = () => {
        const p = maya();
        const t = { ...p.scenes[0].techLines![0], text: 'SAL looks at DEKE.', presence: { sal: 'present', deke: 'present' } } as unknown as TechLine;
        const plan = { ...HALL, actors: [], openings: [{ id: 'o1', name: 'window', side: 'North', kind: 'window', at: 0.2, w: 1 }] } as never;
        useProjectStore.setState({ project: { ...p, scenes: [{ ...p.scenes[0], techLines: [t] }], shotRows: p.shotRows.map((r) => ({ ...r, shotFraming: undefined })),
            coverage: { sc: { ...p.coverage!.sc, floorPlan: plan } } } as Project });
        useScreenplayStore.setState({ document: { id: 'd', title: 'Maya', lines: LINES } as never });
        useSegments.setState({ segments: [] } as never);
    };
    /** The picture is made NOW: the key its writer saves. */
    const make = () => patch({ media: { imageRef: 'pic-1', imageVersionMeta: [{ ref: 'pic-1', generatedAt: 1, madeFrom: madeFromOf(read()) }] } } as Partial<ShotRow>);
    const turn = (aim: { x: number; y: number }) => useProjectStore.setState({ project: { ...live(), coverage: { sc: { ...live().coverage!.sc, setups: live().coverage!.sc.setups.map((s) => ({ ...s, aim })) } } } });
    const CTX = { characterName: (id: string) => id.toUpperCase(), sideDescription: () => undefined, groupOf: () => undefined } as never;
    const take = (lengthS: number) => ({ n: 1, lengthS, blockingKey: 'k', width: 1280, height: 704 }) as never;

    it('A4: made, then the camera turned: who it shows, who the shot opens on; untouched = nothing', () => {
        open(); make();
        expect(pictureAgreement(row(), live(), LINES)).toEqual({ state: 'same' });
        turn({ x: 8, y: 1 });
        const a = pictureAgreement(row(), live(), LINES)!;
        expect(a).toMatchObject({ state: 'changed' });
        expect((a as { words: string }).words).toMatch(/^This picture was made before the camera turned: it shows Sal, Deke; the shot now opens on (nobody|Maya)/);
        expect(words().map((f) => f.finding)).toContain('picture');
    });
    it('the key: people left to right, the camera rounded, the room sides in words', () => {
        open();
        const k = madeFromOf(read());
        expect(k.people).toEqual(['sal', 'deke']);
        expect(k.camera).toEqual({ x: 1, y: 4, turn: 270, lensMm: 50 });
        expect(k.room.join()).toMatch(/window is in the left third/);
    });
    it('an old take without the key is never a warning; old saves load as they were', async () => {
        open(); patch({ media: { imageRef: 'old', imageVersionMeta: [{ ref: 'old', generatedAt: 1 }] } } as Partial<ShotRow>);
        const before = JSON.stringify(row());
        turn({ x: 8, y: 1 });
        expect(words().some((f) => f.finding === 'picture')).toBe(false);
        expect(pictureAgreement(row(), live(), LINES)).toEqual({ state: 'old', words: 'This picture was made before the app kept this check.' });
        expect((await now()).oldPictureNote('r')).toMatch(/before the app kept this check/);
        expect(JSON.stringify(row())).toBe(before);
    });
    it('A5: the picture against the picked previs (read only), both ways', () => {
        open(); make();
        expect(words({ previs: { n: 2, changed: false } })).toEqual([]);
        expect(words({ previs: { n: 2, changed: true } })[0].words).toBe('Previs take 2 was printed before the Blocking changed; the picture shows the shot as it is now.');
        turn({ x: 8, y: 1 });
        expect(words({ previs: { n: 2, changed: false } }).find((f) => f.finding === 'previs')!.words).toBe('Previs take 2 shows the shot as it is now; the picture does not.');
        expect(words({ previs: { n: 2, changed: true } }).some((f) => f.finding === 'previs')).toBe(false);
    });
    it('A6: previs 6 s, shot 4 s, clip 4.2 s; half a second apart is fine', async () => {
        open(); patch({ durationSeconds: 4, previsTakes: [take(6)] });
        expect(words()[0]).toMatchObject({ finding: 'lengths', words: 'The lengths are more than half a second apart: previs 6 s, shot 4 s.' });
        useSegments.setState({ segments: [{ id: 'g', job: 'image-to-video', shotRowId: 'r', duration: 4.2 }] } as never);
        expect((await now()).openFindingsNow('r')).toEqual(['The lengths are more than half a second apart: previs 6 s, shot 4 s, clip 4.2 s.']);
        patch({ previsTakes: [take(4.5)] });
        expect((await now()).openFindingsNow('r')).toEqual([]);
    });
    it('on purpose: quiet for exactly this, back when it changes; the AD door marks the same one', async () => {
        open(); make(); turn({ x: 8, y: 1 });
        const A = await actions();
        expect(A.markShotOnPurpose('r', 'picture', undefined, 'director').words).toContain('is marked on purpose');
        expect((await now()).openFindingsNow('r').some((w) => /This picture was made/.test(w))).toBe(false);
        turn({ x: 9, y: 2 });
        expect((await now()).openFindingsNow('r').some((w) => /This picture was made/.test(w))).toBe(true);
        patch({ durationSeconds: 4, previsTakes: [take(6)], agreementOnPurpose: undefined });
        const args = { scene: 'sc', rule: 'shot lengths', setups: 'r', reason: 'slow on purpose' };
        const r = (await shotMarkAsked(args, 'sc', true))!;
        expect(r).toMatchObject({ ok: true, data: { finding: 'lengths' } });
        expect((await COVERAGE_READ_BACKS.markCoverageRuleOnPurpose!(args, r, {} as never))!.ok).toBe(true);
        expect((await shotMarkAsked(args, 'sc', false))!.ok).toBe(true);
    });
    it('both pay cards list the open findings and go ahead anyway; nothing open = no ask; one approved AD card = not asked twice', async () => {
        open(); make();
        const N = await now();
        expect(N.findingsCard(['r'], 'picture')).toBeNull();
        expect(await N.goAheadAnyway(['r'], 'video')).toBe(true);
        patch({ durationSeconds: 4, previsTakes: [take(6)] }); turn({ x: 8, y: 1 });
        const pic = N.findingsCard(['r'], 'picture')!, vid = N.findingsCard(['r'], 'video')!;
        expect(pic.okLabel).toBe('Go ahead anyway');
        expect(pic.message).toMatch(/1A: .*The words name Sal, Deke.*previs 6 s, shot 4 s/);
        expect(pic.message).not.toMatch(/This picture was made/);               // the picture being replaced
        expect(vid.message).toMatch(/This picture was made before the camera turned/);
        for (const c of [pic, vid]) expect(c.message).not.toMatch(/\$|nothing was spent|first-frame|\bcam\b/i);
        // the AD's card holds the same words
        N.acceptFindings('video', 'r', `Make Shot 1 with Veo? ${vid.message} Go ahead anyway?`);
        expect(await N.goAheadAnyway(['r'], 'video')).toBe(true);               // no second ask (askConfirm has no host here)
        expect(askedWith).toEqual([]);
        expect(await N.goAheadAnyway(['r'], 'video')).toBe(false);              // the next one is a new card
        expect(askedWith).toEqual([vid.message]);
        N.acceptFindings('picture', 'r', 'Make the picture for shot 1A?');      // a card that did not show them
        expect(await N.goAheadAnyway(['r'], 'picture')).toBe(false);
    });
    it('someone added by hand with no place in Blocking: warned on the card, never refused', async () => {
        open();
        const p = live(), cov = p.coverage!.sc;
        const { june: _june, ...placed } = cov.actorPositions;
        void _june;
        useProjectStore.setState({ project: { ...p, scenes: [{ ...p.scenes[0], techLines: [{ ...p.scenes[0].techLines![0], presence: { sal: 'present', deke: 'present' } } as never] }],
            coverage: { sc: { ...cov, actorPositions: placed } }, shotRows: p.shotRows.map((r) => ({ ...r, characterIds: ['june'], castAddIds: ['june'] })) } as Project });
        expect(read().picture).toContain('june');
        const open2 = (await now()).findingsCard(['r'], 'picture')!.message;
        expect(open2).toContain('June');
    });
    it('the facts say the window in its third; mirrored room = mirrored words', () => {
        open();
        const cov = live().coverage!.sc;
        const cam = { ...cov.setups[0], lens: '50mm' as const };
        expect(roomThirds(cov.floorPlan, cam)).toEqual([{ name: 'window', third: 'left' }]);
        const right = roomThirds({ ...cov.floorPlan, openings: cov.floorPlan.openings!.map((o) => ({ ...o, at: 2.2 })) }, cam);
        expect(right).toEqual([{ name: 'window', third: 'right' }]);
        expect(roomThirds(cov.floorPlan, { ...cam, aim: { x: 1, y: 8 } })).toEqual([]);          // behind the camera
        // Leo's room too, through placementWords → the facts sheet
        const leo = leoScene(), parts = placementWords(leo, 'setup-row1', CTX).parts;
        expect(parts.room!.map((r) => r.name)).toContain('window');
        const f = buildShotFacts({ shotName: '1A', parts, stagingText: '', sceneActionLines: [], moment: '', allCharacterNames: [] });
        expect(factsSheet(f)).toMatch(/The room in frame: .*the window is in the middle third of the frame/);
    });
    it("the director's own paragraph from before the room was said is still good; the app's own is written again", () => {
        const f = { ...buildShotFacts({ shotName: '1A', parts: placementWords(leoScene(), 'setup-row1', CTX).parts, stagingText: '', sceneActionLines: [], moment: '' }) };
        const old = factsHash({ ...f, room: undefined });
        expect(writtenFrom({ factsHash: old, editedByUser: true }, f)).toBe(true);
        expect(writtenFrom({ factsHash: old }, f)).toBe(false);
        expect(writtenFrom({ factsHash: factsHash(f) }, f)).toBe(true);
    });
    it('the look: reversed = looks mirrored; matches; a bad answer and a failed look are loud; one function, two doors', async () => {
        open(); make();
        eye.answer = 'PEOPLE: Deke, Sal | LEFT: none | MIDDLE: none | RIGHT: window';
        const r = await checkShotPicture('r');
        expect(r).toMatchObject({ ok: false, looked: true });
        expect(r.message).toMatch(/looks mirrored/);
        expect(r.message).toMatch(/The window is on the right; in the shot it is on the left/);
        expect(eye.asked.at(-1)).toMatch(/Sal.*Deke/);
        const viaAD = await lookAtPicture.run({ shot: '1A' });
        expect(viaAD).toMatchObject({ ok: true, message: r.message, data: { shotId: 'r', matches: false } });
        eye.answer = 'PEOPLE: Sal, Deke | LEFT: window | MIDDLE: none | RIGHT: none';
        expect(await checkShotPicture('r')).toMatchObject({ ok: true, looked: true });
        eye.answer = 'a nice room';
        expect(await checkShotPicture('r')).toMatchObject({ ok: false, looked: false });
        eye.fail = 'The look did not run: no key.';
        expect(await lookBeforeVideo('r')).toEqual({ kind: 'error', message: "1A's picture was not checked. The look did not run: no key. The video goes ahead without it." });
        expect((await lookAtPicture.run({ shot: '1A' })).ok).toBe(false);
        eye.fail = 'throw';
        expect((await lookBeforeVideo('r'))!.message).toMatch(/was not checked: .*goes ahead/);
    });
    it('guard: every paid door asks with the one card, the picture key has one writer, the look is in the video run before the send', () => {
        const src = (f: string) => readFileSync(path.resolve(__dirname, '..', f), 'utf8');
        const hook = src('hooks/use-vpb-generation.ts'), vid = src('hooks/vpb-video-generation.ts'), run = src('components/vpb/ltx/use-segment-runner.ts');
        for (const s of [hook, vid, run]) expect(s).toContain('goAheadAnyway(');
        expect(hook.match(/goAheadAnyway\(/g)).toHaveLength(2);
        expect(vid.match(/goAheadAnyway\(/g)).toHaveLength(2);
        expect(src('lib/assistant-director/ad-pay-warnings.ts').match(/findingsCard\(/g)).toHaveLength(2);
        for (const x of ['notePictureWarn(id)', 'pictureWarnAsk(r.id)', 'acceptPictureWarn(id']) expect(src('lib/assistant-director/ad-shot-picture.ts')).toContain(x);
        for (const x of ['noteVideoWarn(args', 'warnOnlyAsk(args)', 'acceptVideoWarn(segmentId, card)']) expect(src('lib/assistant-director/ad-muybridge-tools.ts')).toContain(x);
        expect(run.indexOf('lookBeforeVideo(')).toBeLessThan(run.indexOf('sentToMaker = true'));
        expect(vid.indexOf('lookBeforeVideo(')).toBeLessThan(vid.indexOf("fetch('/api/generate-video'"));
        expect(hook.match(/madeFromOf\(/g)).toHaveLength(1);
        expect(src('components/vpb/ShotPictureCheck.tsx')).toContain('checkShotPicture(');
        expect(src('lib/shot-description/write.ts')).not.toMatch(/castNotPlaced\.length/);
    });
});

describe("THE AD'S VIDEO CARD LISTS THE SHOT'S OPEN WARNINGS (Step 9 fix)", () => {
    const WARN = /Before you make this video: 1A: .*set Wide; the camera now frames it as a .*Go ahead anyway/;
    const turns = (...said: string[]) => { chat.turns = said.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content })); };
    const seg = (id: string, over = {}) => ({ id, timelineId: 'tl', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video', prompt: 'Sal looks at Deke.', source: {}, status: 'idle', createdAt: 1, ...over }) as never;
    /** Live 2026-12-03: 1J set Wide, the camera frames it closer, its Muybridge shot is on the board. */
    const open = (segs = [seg('seg-one', { shotRowId: 'r' })]) => {
        const p = maya();
        const t = { ...p.scenes[0].techLines![0], text: 'SAL looks at DEKE.', presence: { sal: 'present', deke: 'present' } } as unknown as TechLine;
        useProjectStore.setState({ project: { ...p, scenes: [{ ...p.scenes[0], techLines: [t] }],
            shotRows: p.shotRows.map((r) => ({ ...r, focalLength: '50mm', shotFraming: 'WS', cameraSetBy: 'user' }) as ShotRow),
            coverage: { sc: { ...p.coverage!.sc, floorPlan: { ...HALL, actors: [] }, setups: [{ ...p.coverage!.sc.setups[0], y: 4 }] } } } as Project });
        useScreenplayStore.setState({ document: { id: 'd', title: 'Maya', lines: LINES } as never });
        useSegments.setState({ segments: segs } as never);
        turns('Make the video for shot 1A now. Show me engine, provider, size, length first and WAIT for my go');
        askedWith.length = 0;
    };
    const card = async (tool: string, args: Record<string, unknown>, opts = {}) => {
        const o = await executeADTool({ tool, args }, { fromModel: true, ...opts });
        return { o, text: o.status === 'needs-approval' ? o.prompt : `NO CARD: ${o.result.message}` };
    };
    beforeEach(() => { budget.over = {}; });
    afterEach(() => { chat.turns = null; });
    it('the stand-in shot has the live warning', async () => {
        open();
        expect((await import('@/components/coverage/shot-findings-now')).findingsCard(['r'], 'video')!.message).toMatch(/set Wide; the camera now frames it as a/);
    });
    it.each([
        ['generateVideo', { segmentId: 'seg-one' }],
        ['generateVideo', { segmentId: '1A' }],
        ['generateVideo', { segmentId: 'r' }],
        ['generateVideo', { prompt: 'A static medium shot of Sal behind the laminate counter' }], // the live call
        ['makeSegment', { segmentId: 'seg-one' }],
        ['makeSegment', { segmentId: '1A' }],
        ['makeSegment', { prompt: 'A static medium shot of Sal', start: 0 }],
        ['makeSegment', { pictureShotId: '1A', prompt: 'Sal looks', start: 0, startFrom: 'ingredients' }],
        ['makeSegment', { pictureShotId: 'r', prompt: 'Sal looks', start: 0, startFrom: 'ingredients' }],
    ])('%s %j', async (tool, args) => {
        open();
        turns('Make the video for shot 1A from ingredients now. WAIT for my go');
        const { o, text } = await card(tool, { ...args });
        expect(text).toMatch(WARN);
        expect(text).not.toMatch(/\$|seg-one/);
        if (!('pictureShotId' in args)) expect((o as { args: Record<string, unknown> }).args.segmentId).toBe('seg-one');
    });
    it('a big job and a job over the spending limit still list them', async () => {
        open(); budget.over = { bigJob: true, bigPrompt: 'This is a big job — Veo. Go ahead at 4K?' };
        expect((await card('generateVideo', { segmentId: '1A' })).text).toMatch(/Before you make this video: 1A.*Go ahead anyway at 4K/);
        open(); budget.over = { kind: 'over', overPrompt: 'This would pass your project spending limit — go ahead anyway?' };
        expect((await card('makeSegment', { segmentId: '1A' })).text).toMatch(/Before you make this video: 1A.*go ahead anyway/);
    });
    it('Go ahead on the card is the acceptance: the runner does not ask again', async () => {
        open();
        const { text } = await card('generateVideo', { prompt: 'Sal at the counter' });
        await acceptVideoWarn('seg-one', text);
        expect(await (await import('@/components/coverage/shot-findings-now')).goAheadAnyway(['r'], 'video')).toBe(true);
        expect(askedWith).toEqual([]);
    });
    it('two Muybridge shots for 1A, or none: asked / said by plain name, never a loose new shot', async () => {
        open([seg('seg-one', { shotRowId: 'r' }), seg('seg-two', { shotRowId: 'r', start: 9 })]);
        // ad-approval-loop-2: "fits 2" is the choice card — one button per shot (by id), nothing made.
        const two = (await card('generateVideo', { prompt: 'Sal' })).o;
        expect(two.status === 'needs-approval' && two.confirmsTarget && two.prompt).toBe('Which one is “1A”?');
        expect(two.status === 'needs-approval' && two.choices?.map((c) => c.value)).toEqual(['seg-one', 'seg-two']);
        open([]);
        expect((await card('generateVideo', { prompt: 'Sal' })).text).toMatch(/NO CARD: Storyboard Shot 1A isn't on the Muybridge board yet/);
    });
    it('a yes to the AD, and the answer to its question, still mean the shot named before', async () => {
        open(); turns('Make the video for shot 1A', 'First frame or Ingredients?', 'Ingredients');
        expect((await card('generateVideo', { prompt: 'Sal' })).text).toMatch(WARN);
    });
    it.each(['Make a video of a dog on a beach', 'Make a new shot after shot 1A: a dog runs', 'Make a video of a dog, like shot 1A',
        'Make the picture for 1A and a video of a dog'])('a loose video stays loose: %s', async (said) => {
        open(); turns(said);
        const { o, text } = await card('generateVideo', { prompt: 'a dog' });
        expect(o.status).toBe('needs-approval');
        expect(text).not.toMatch(/Before you make/);
        expect((o as { args: Record<string, unknown> }).args.segmentId).toBeUndefined();
    });
    it("a call that is not the AD's chat step keeps its own args", async () => {
        open();
        expect((await card('generateVideo', { prompt: 'a dog' }, { fromModel: false })).text).not.toMatch(/Before you make/);
    });
});

/* Owner 2026-12-03: "each = a warning on the shot + a line in Observability". */
describe('A LINE IN OBSERVABILITY', () => {
    const live = () => useProjectStore.getState().project!;
    const open = () => {
        const p = maya();
        useProjectStore.setState({ project: { ...p, shotRows: p.shotRows.map((r) => ({ ...r, focalLength: '50mm' }) as ShotRow),
            coverage: { sc: { ...p.coverage!.sc, floorPlan: { ...HALL, actors: [] }, setups: [{ ...p.coverage!.sc.setups[0], x: 5, y: 14, aim: { x: 5, y: 1 } }] } } } as Project });
        useScreenplayStore.setState({ document: { id: 'd', title: 'Maya', lines: LINES } as never });
        useSegments.setState({ segments: [] } as never);
    };
    const spy = async () => vi.spyOn(await import('@/lib/app-events/host'), 'noteShotAgreement').mockImplementation(() => {});
    afterEach(() => { vi.restoreAllMocks(); });
    it('Maya 1A: turned away = one warning, the same again = nothing, turned back = fixed', async () => {
        open();
        const s = await spy();
        const said = () => s.mock.calls.map(([x]) => x).filter((x) => x.check === 'A1');
        aimCamera('sc', 'cam', { x: 0, y: 1 });
        await vi.waitFor(() => expect(said()).toHaveLength(1));
        expect(said()).toEqual([{ projectId: 'p', shotName: '1A', check: 'A1', words: expect.stringMatching(/^The words name .*; the camera sees .*Deke/), level: 'warning' }]);
        aimCamera('sc', 'cam', { x: 0, y: 1.001 });
        await new Promise((r) => setTimeout(r, 20));
        expect(said()).toHaveLength(1);
        aimCamera('sc', 'cam', { x: 5, y: 1 });
        await vi.waitFor(() => expect(said()).toHaveLength(2));
        expect(said()[1]).toEqual({ ...said()[0], level: 'ok' });
        expect(agreementRecords(live(), live())).toEqual([]);
    });
    it('Leo 1B: the camera turned off the WITCH is a warning; on purpose is not "fixed"; a camera taken away is not "fixed"', () => {
        useScreenplayStore.setState({ document: { id: 'd', title: 'Leo', lines: LINES } as never });
        const before = projectOf(leoScene());
        const away = { ...before, coverage: { sc: { ...before.coverage!.sc, setups: before.coverage!.sc.setups.map((x) => (x.id === 'setup-row2' ? { ...x, aim: { x: 2.25, y: 9 } } : x)) } } } as Project;
        const warn = agreementRecords(before, away).filter((x) => x.check === 'A1');
        expect(warn).toEqual([expect.objectContaining({ shotName: '1B', level: 'warning', words: expect.stringMatching(/^The words name Witch.*; the camera sees nobody\.$/i) })]);
        const f = shotFindings('1B', away.shotRows[1], readShot(away, 'row2', LINES), away.bibleEntities)[0];
        const marked = { ...away, shotRows: away.shotRows.map((r) => (r.id === 'row2' ? { ...r, agreementOnPurpose: [{ finding: f.finding, key: f.key, by: 'director', at: 1 }] } : r)) } as unknown as Project;
        expect(agreementRecords(away, marked)).toEqual([]);
        expect(agreementRecords(marked, away).map((x) => [x.check, x.level])).toEqual([['A1', 'warning']]);   // the mark taken off
        const none = { ...away, coverage: { sc: { ...away.coverage!.sc, lines: away.coverage!.sc.lines.filter((l) => l.shotId !== 'row2') } } } as Project;
        expect(agreementRecords(away, none).filter((x) => x.shotName === '1B' && x.level === 'ok')).toEqual([]);
    });
    it('Go ahead anyway is one line per open warning; Cancel and a picture with nothing open are none', async () => {
        open();
        aimCamera('sc', 'cam', { x: 0, y: 1 });
        await new Promise((r) => setTimeout(r, 20));
        const s = await spy(), N = await import('@/components/coverage/shot-findings-now');
        expect(await N.goAheadAnyway(['r'], 'picture')).toBe(false);   // the confirm box answers no
        await new Promise((r) => setTimeout(r, 20));
        expect(s).not.toHaveBeenCalled();
        N.acceptFindings('picture', 'r', `${N.findingsCard(['r'], 'picture')!.message} Go ahead anyway?`);
        expect(await N.goAheadAnyway(['r'], 'picture')).toBe(true);
        await vi.waitFor(() => expect(s).toHaveBeenCalled());
        expect(s.mock.calls.length).toBe(N.openFindingsNow('r', 'picture').length);
        expect(s.mock.calls[0][0]).toMatchObject({ projectId: 'p', shotName: '1A', check: 'A1', level: 'question', words: expect.stringMatching(/^went ahead with a warning: The words name /) });
    });
    it('a record that fails is said and never stops the change', async () => {
        open();
        (await spy()).mockImplementation(() => { throw new Error('full'); });
        const loud = vi.spyOn((await import('@/hooks/use-app-toast')).appToast, 'error').mockImplementation(() => '' as never);
        vi.spyOn(console, 'error').mockImplementation(() => {});
        aimCamera('sc', 'cam', { x: 0, y: 1 });
        expect(live().coverage!.sc.setups[0].aim).toEqual({ x: 0, y: 1 });
        await vi.waitFor(() => expect(loud).toHaveBeenCalledTimes(1));
    });
});

describe('ONE READER FOR WHO IS IN A SHOT (guard)', () => {
    /** Every file allowed to ask the lens who it sees, and why. A new file must use readShot / shotCast / shotAgreement. */
    const ALLOWED: Record<string, string> = {
        'lib/coverage/geometry.ts': 'the lens test itself',
        'lib/coverage/prompt-bridge.ts': 'the measuring half of readShot',
        'lib/shot-read.ts': 'the reader',
        'lib/coverage/blocking.ts': 'checks the spot it is placing a camera on',
        'lib/coverage/shot-size.ts': 'the size, off the first person seen',
        'lib/coverage/scene-check.ts': 'film rules (faces in close shots)',
        'components/coverage/coverage-actions.ts': '"Sees:" (shown, never saved)',
        'components/coverage/BlockingDiagram.tsx': 'the ring while a camera is being dragged (nothing saved yet)',
        'components/vpb/canvas-cables.ts': 'a Coverage card\'s camera cable: a camera, not a shot',
    };
    const LENS = /\b(shotInFrame|seenBy|seenInShot|coneSubjects|shotPeople)\b|\bshotFrames\(/;   // AppFacts.shotFrames is a list of names, not the lens
    const OWN = /\breadShotRow\b/;
    const src = path.resolve(__dirname, '..');
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? (e.name === '__tests__' ? [] : files(path.join(dir, e.name))) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(dir, e.name)] : []);
    const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
    const rel = (f: string) => path.relative(src, f).split(path.sep).join('/');
    const hits = (re: RegExp) => files(src).filter((f) => re.test(code(f))).map(rel).sort();
    it('only the allowed files ask the lens', () => {
        expect(hits(LENS)).toEqual(Object.keys(ALLOWED).sort());
    });
    it('only the two adapters use the reader\'s inside, and only the reader measures a whole shot', () => {
        expect(hits(OWN)).toEqual(['lib/shot-agreement.ts', 'lib/shot-bible-context.ts', 'lib/shot-read.ts']);
        expect(hits(/\bshotPeople\b/)).toEqual(['lib/coverage/prompt-bridge.ts', 'lib/shot-read.ts']);
    });
    it('the reader touches no store and no screen', () => {
        for (const f of ['lib/shot-read.ts', 'lib/shot-ingredient-ids.ts']) expect(code(path.join(src, f))).not.toMatch(/from '(@\/stores|react|@\/components)/);
    });
});
