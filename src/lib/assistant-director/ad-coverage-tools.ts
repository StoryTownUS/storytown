/* ═══════════════════════════════════════════════════════════════
   Assistant Director — Coverage tools (lined script, Simple mode)
   ───────────────────────────────────────────────────────────────
   THIN registration only: every tool calls the SAME function the Coverage
   page's button calls (src/components/coverage/coverage-actions.ts).
   No AD-only copy of any coverage logic lives here.
   ═══════════════════════════════════════════════════════════════ */

import { ENGINE_PARAM } from './ad-picture-tools';
import { readStoryboard } from './ad-storyboard-read';
import type { ADRunContext, ADTool, ADToolResult } from './ad-types';
import { unlinkAsked } from './ad-read-back-kit'; import { aimAsked, backToScript, inRoomAsked, ONLY_DIRECTOR_MARKS, onPurposeAsk, onPurposeReasonMissing, shotMarkAsked, splitAsked } from './ad-shot-agreement';
import { LINE_SIZES, SIMPLE_SIZES } from '@/lib/coverage/lining';
import type { Wall, LightKind } from '@/lib/coverage/types';
import { LIGHT_KINDS } from '@/lib/coverage/types';
import { ROOM_LIBRARY } from '@/lib/coverage/room-library';
import { LIGHT_LIBRARY } from '@/lib/coverage/light-library';

/** The 20 ready rooms by name (room-library.ts) — said in pickRoom's description. */
const ROOM_NAMES = ROOM_LIBRARY.map((r) => r.name).join(', ');

/** C15: every size the AD may pick = THE size table (all 12, wide → tight) + the Simple group words (Close, Extreme Close). */
const SIZE_OPTIONS: string[] = [...new Set([...LINE_SIZES.map((s) => s.label), ...SIMPLE_SIZES.map((s) => s.label)])];

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });

/** The screenplay-is-the-rule check for every AD door that puts a person somewhere in the room. Returns an error
 *  message (refuse) or null (go). Matched by id, then by name (old plans hold "auto-sal"-style ids). */
async function offScript(sceneId: string, who: { id: string; name: string }, to: { x: number; y: number }, directorSaid: unknown): Promise<string | null> {
    const a = await actions();
    const { onScript } = await import('@/lib/coverage/script-staging');
    const n = who.name.trim().toLowerCase();
    const s = a.scriptSpotsOf(sceneId).find((x) => x.id === who.id) ?? a.scriptSpotsOf(sceneId).find((x) => x.name.trim().toLowerCase() === n);
    if (!s || onScript(s, to) || (await directorAsked(directorSaid, s.name))) return null;
    if (!s.spot) return null;
    return `The screenplay puts ${s.name} ${s.where} ("${s.quote}") — x ${s.spot.x}, y ${s.spot.y}${s.facingDeg !== undefined ? `, facing ${s.facingDeg}°` : ''}. ` +
        `Place them there (give those x and y, or at: "script"). Somewhere else only if the director asked: quote the director's own words (naming ${s.name}) as directorSaid.`;
}

/** Where the screenplay puts this person (for at: "script"), or null. */
async function scriptSpotFor(sceneId: string, who: { id: string; name: string }) {
    const a = await actions();
    const n = who.name.trim().toLowerCase();
    return a.scriptSpotsOf(sceneId).find((x) => x.id === who.id) ?? a.scriptSpotsOf(sceneId).find((x) => x.name.trim().toLowerCase() === n) ?? null;
}

/** Owner rule 2026-10-30 ("the screenplay is the rule; the user can deviate"): did the DIRECTOR (a user turn in this
 *  chat — not the AD) really say this, and does it name the character? Checked against the saved conversation in code;
 *  the model's own claim is not trusted. */
async function directorAsked(said: unknown, name: string): Promise<boolean> {
    const words = typeof said === 'string' ? said.trim().toLowerCase().replace(/\s+/g, ' ') : '';
    if (words.length < 6 || !words.includes(name.trim().toLowerCase())) return false;
    const { useADConversationStore } = await import('@/stores/ad-conversation-store');
    return useADConversationStore.getState().turns.some((t) => t.role === 'user' && !t.hidden && t.content.toLowerCase().replace(/\s+/g, ' ').includes(words));
}
const actions = () => import('@/components/coverage/coverage-actions');
const lib = () => import('@/lib/coverage');
const blockingLayers = () => import('@/components/coverage/blocking-layer-actions');

const SCENE = { id: 'scene', type: 'string', required: true, description: 'The scene: its number in the script (1, 2…) or its scene id.' } as const;
const LINE = { id: 'line', type: 'string', required: true, description: 'The line: its setup label ("1A") or its line id (from readCoverage).' } as const;
/** C11: who a shot is on — names or Bible ids, comma-separated. */
const SUBJECTS_OPTIONAL = {
    id: 'subjects', type: 'string', required: false,
    description: 'Who the shot is ON: character or background-group names (or Bible ids), comma-separated, e.g. "Orchestra" or "ELENA, MARCO". Missing = nobody in particular.',
} as const;

/** ad-lookup-2: EVERY scene the words fit (the ONE scene matcher — sceneIdOf and ad-lookup's `scene` kind both use it):
 *  id / number first, then the heading as written ("INT. ROSIE'S DINER - DAY" — the AD reads headings; Maya hole), then a
 *  piece of a heading (4+ letters). Two scenes with one heading → both (the lookup asks; never the first one found). */
export function sceneTiers<S extends { sceneId: string; number: number; heading: string }>(scripts: readonly S[], want: string): S[][] {
    const norm = (t: string) => t.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();
    const w = norm(want.replace(/^scene\s+/i, ''));
    return [
        scripts.filter((s) => s.sceneId === want || String(s.number) === want || String(s.number) === w),
        scripts.filter((s) => w && norm(s.heading) === w),
        w.length >= 4 ? scripts.filter((s) => norm(s.heading).includes(w)) : [],
    ];
}
export const scenesNamed = <S extends { sceneId: string; number: number; heading: string }>(scripts: readonly S[], want: string): S[] =>
    sceneTiers(scripts, want).find((t) => t.length) ?? [];

/** Scene number in the script or scene id → scene id. Throws in plain words. */
export async function sceneIdOf(arg: unknown): Promise<string> {
    const a = await actions();
    const want = String(arg ?? '').trim();
    const scripts = a.currentSceneScripts();
    const [byId, byHeading, byPiece] = sceneTiers(scripts, want);
    const hit = byId[0] ?? byHeading[0] ?? (byPiece.length === 1 ? byPiece[0] : undefined);
    // Job 3: a LOOSE scene (a Muybridge Coverage & Blocking card's) by its id only — every coverage tool works on it,
    // but it is never listed or found by number / heading (it is hidden until "Attach to scene").
    if (!hit && a.looseSceneScript(want)) return want;
    if (!hit) {   // a Coverage & Blocking card's scene that an older load dropped: say where its blocking went (lost-loose.ts)
        const [{ useProjectStore }, { lostLooseHome, lostLooseMessage }] = await Promise.all([import('@/stores/project-store'), import('@/lib/coverage/lost-loose')]);
        const p = useProjectStore.getState().project;
        if (p && lostLooseHome(p, want)) throw new Error(lostLooseMessage(p, want));
    }
    if (!hit) throw new Error(`There is no scene "${want}" in the screenplay (it has ${scripts.length}: ${scripts.map((s) => `${s.number} = ${s.heading}`).join('; ')}).`);
    return hit.sceneId;
}

/** STEP 1: a camera (setup) by its id or by the shot-list name of ANY shot it films ("1C"). */
function cameraByName<S extends { id: string; label: string }>(
    cov: { setups: S[]; lines: { setupId: string; shotId?: string }[] }, want: string, names: ReadonlyMap<string, string>,
): S | undefined {
    const w = want.toUpperCase();
    return cov.setups.find((s) => s.id === want) ?? cov.setups.find((s) => !!s.label && s.label.toUpperCase() === w)
        ?? cov.setups.find((s) => cov.lines.some((l) => l.setupId === s.id && !!l.shotId && names.get(l.shotId)?.toUpperCase() === w));
}

/** Shot name ("1C", as the shot list shows it) or line id → line id (opens the scene's coverage first).
 *  STEP 1: a line IS a shot, so its name is its shot's shot-list name — never a separate setup label. */
async function lineIdOf(sceneId: string, arg: unknown): Promise<string> {
    const a = await actions();
    const cov = a.openSceneCoverage(sceneId);
    const want = String(arg ?? '').trim();
    const byId = cov.lines.find((l) => l.id === want);
    if (byId) return byId.id;
    const names = a.currentShotNames();
    const lines = cov.lines.filter((l) => !!l.shotId && names.get(l.shotId)?.toUpperCase() === want.toUpperCase());
    if (lines.length === 1) return lines[0].id;
    if (lines.length > 1) throw new Error(`Shot ${want} has ${lines.length} lines — name one by its line id (readCoverage).`);
    throw new Error(`There is no line "${want}" in this scene.`);
}

const guard = (fn: (args: Record<string, unknown>, ctx?: ADRunContext) => Promise<ADToolResult>) => async (args: Record<string, unknown>, ctx?: ADRunContext) => {
    try { return await fn(args, ctx); } catch (err) { return fail(err instanceof Error ? err.message : String(err)); }
};

export const readCoverage: ADTool = {
    key: 'readCoverage',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'coverage',
    label: 'Read the lined script',
    description:
        "Read one scene's lined script (the Coverage step): each line = a setup (1A, 1B…), its size (Wide, Medium, " +
        'Close, Extreme Close), the script lines it covers, and "script changed" ' +
        'when its words were edited away. Also lists the scene\'s script lines with their ids (for addCoverageLine). ' +
        'A scene never opened shows the lines it would get from its shots (nothing is saved). Free; changes nothing.',
    classification: 'reversible',
    params: [SCENE],
    run: guard(async (args) => {
        const a = await actions(), L = await lib();
        const sceneId = await sceneIdOf(args.scene);
        const script = a.sceneScriptOf(sceneId);
        const cov = a.previewSceneCoverage(sceneId);
        const ids = script.lines.map((l) => l.id);
        const saved = a.readSceneCoverage(sceneId);
        const kinds = new Map(a.subjectChoices(sceneId).map((c) => [c.id, c]));
        const seen = saved ? (setupId: string) => a.seesNamesIn(saved, setupId, ids, kinds) : null;
        // t_8ca711a6: each row's why line + In frame / Off frame (the SAME words the shot list shows)
        const why = a.shotWhyLines(sceneId);
        const frames = a.shotFrameWords(sceneId);
        const shotNames = a.currentShotNames(), warnings = await a.shotWarningsRead();
        const lines = L.linesWithScriptState(cov, ids).map((l) => {
            const setup = cov.setups.find((s) => s.id === l.setupId);
            const frame = l.shotId ? frames.get(l.shotId) : undefined;
            return {
                id: l.id,
                setup: setup?.label ?? '?',
                shot: l.shotId ? shotNames.get(l.shotId) ?? null : null,
                size: L.sizeLabel(l.size),
                // owner 2026-12-04: every line is a shot — no "decided" field (no dashed/solid step any more)
                covers: L.highlightedLineIds(l, ids),
                scriptChanged: l.scriptChanged,
                notOnScript: l.unplaced,
                // t_6ab5a36b: who its camera sees (the cone decides) + the lens with its angle
                sees: setup && seen ? seen(setup.id) : [],
                lens: setup ? `${L.lensName(setup.lens)} (${L.lensAngleLabel(setup.lens)})` : null,
                why: l.shotId ? why.get(l.shotId) ?? null : null,
                inFrame: frame?.inFrame ?? null,
                inShot: frame?.inShot ?? null, offFrame: frame?.offFrame ?? null, ...(l.shotId ? (({ warning, ends, size, onPurpose }) => ({ wordsDisagree: warning, moveEnds: ends, sizeDisagrees: size, ...(onPurpose.length ? { onPurpose } : {}) }))(a.shotAgreementWords(l.shotId)) : {}), ...warnings(l.shotId),
            };
        });
        const turnId = saved?.turnLineId ?? null;
        const turnLine = turnId ? script.lines.find((x) => x.id === turnId) : undefined;
        const turnWords = turnLine ? `The scene turns on "${(turnLine.text ?? '').slice(0, 60)}".` : L.NO_TURN_NOTE;
        return ok(`Scene ${script.number} (${script.heading}): ${cov.lines.length} line${cov.lines.length === 1 ? '' : 's'}. ${turnWords}`, {
            scene: script.number, sceneId, lines,
            // The WHOLE text of every line (H-RUN-20/22: an 80-character cut made a full action block look like it
            // ended on a comma, and the AD told the director the script was truncated). Too big → the note's loud fold.
            turn: turnLine ? { lineId: turnLine.id, text: turnLine.text ?? '' } : null,
            script: script.lines.map((l) => ({ id: l.id, type: l.type, text: l.text ?? '' })),
        });
    }),
};

export const approveCoverageLine: ADTool = {
    key: 'approveCoverageLine',
    area: 'coverage',
    label: 'Keep a line (no longer needed)',
    description: 'No longer needed (owner 2026-12-04): every line in the lined script is already a shot — there is no step to keep or confirm a line. Changes nothing; never call it to "confirm" a line.',
    classification: 'reversible',
    params: [SCENE, LINE],
    // ponytail: the tool NAME stays (the run map lists it, src/lib/observability — not ours to edit); it only says the truth
    run: guard(async (args) => {
        const a = await actions();   // read-only now (READ_ONLY in ad-honesty): reads the scene, changes nothing
        const sceneId = await sceneIdOf(args.scene);   // a scene that is not there still fails loudly
        return ok(NO_KEEP_STEP, { sceneId, lines: a.readSceneCoverage(sceneId)?.lines.length ?? 0 });
    }),
    /* the old step (dashed → solid) is gone: drawLine / coverScene / the first open all save plain lines */
};

export const addCoverageLine: ADTool = {
    key: 'addCoverageLine',
    area: 'coverage',
    label: 'Add a line',
    description:
        'Line the script by hand: a new line from one script line to another at a size ' +
        `(${SIZE_OPTIONS.join(', ')}). It gets the next setup letter (1C…). Same as painting a line in the margin. ` +
        'Script line ids come from readCoverage. Free and reversible.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'fromLineId', type: 'string', required: true, description: 'Script line id where the line starts.' },
        { id: 'toLineId', type: 'string', required: true, description: 'Script line id where the line ends (same line = one line).' },
        { id: 'size', type: 'enum', options: SIZE_OPTIONS, required: true, description: 'The shot size.' },
        SUBJECTS_OPTIONAL,
    ],
    run: guard(async (args) => {
        const a = await actions(), L = await lib();
        const sceneId = await sceneIdOf(args.scene);
        const size = L.parseLineSize(String(args.size ?? ''));
        if (!size) return fail(`Pick a size: ${SIZE_OPTIONS.join(', ')}.`);
        const subjectIds = String(args.subjects ?? '').trim() ? await subjectIdsOf(sceneId, args.subjects) : undefined;
        // truth checks: drawLine never looks for a twin, and a throw after its write keeps the line — a retry made a
        // DUPLICATE. Refuse BEFORE writing when a line with the same span + size (+ people) is already there (named).
        const span = L.anchorsFromDrag(String(args.fromLineId ?? ''), String(args.toLineId ?? ''), a.sceneScriptOf(sceneId).lines);
        const framing = L.framingOfSize(size);
        // Same span + size on the same people (asked subjects; none asked = any) — two Mediums on different speakers is coverage.
        const cov0 = a.readSceneCoverage(sceneId);
        const sameWho = (setupId: string) => !subjectIds
            || [...(cov0?.setups.find((x) => x.id === setupId)?.subjectIds ?? [])].sort().join(',') === [...subjectIds].sort().join(',');
        const twin = cov0?.lines.find((l) => l.start.lineId === span.start.lineId && l.end.lineId === span.end.lineId && l.size === framing && sameWho(l.setupId));
        if (twin) {
            return fail(`Line ${a.lineLabel(sceneId, twin.id)} already covers those script lines as a ${L.framingLabel(framing)} — nothing was added. ` +
                'Use that line (setShotSubjects / setShotCamera), or pick another size or other script lines.');
        }
        const { line, setupLabel } = a.drawLine({
            sceneId, fromLineId: String(args.fromLineId ?? ''), toLineId: String(args.toLineId ?? ''), size, ...(subjectIds ? { subjectIds } : {}),
        });
        const setup = a.readSceneCoverage(sceneId)!.setups.find((s) => s.id === line.setupId)!;
        return ok(`New ${L.sizeLabel(line.size)} line ${setupLabel} added, on ${a.subjectNames(sceneId, setup.subjectIds)}.`, {
            sceneId, lineId: line.id, setup: setupLabel, subjectIds: setup.subjectIds,
        });
    }),
};

/** "Orchestra, ELENA" → Bible ids (characters + background groups). Empty / "nobody" = []. Throws in plain words. */
async function subjectIdsOf(sceneId: string, arg: unknown): Promise<string[]> {
    const a = await actions();
    const raw = String(arg ?? '').trim();
    if (!raw || /^(nobody|none|no one)( in particular)?$/i.test(raw)) return [];
    const all = a.subjectChoices(sceneId);
    return raw.split(',').map((s) => s.trim()).filter(Boolean).map((want) => {
        const byId = all.find((c) => c.id === want);
        if (byId) return byId.id;
        const byName = all.filter((c) => c.name.toLowerCase() === want.toLowerCase());
        if (byName.length === 1) return byName[0].id;
        if (byName.length > 1) throw new Error(`There are ${byName.length} called "${want}" in the Story Bible — use the Bible id.`);
        throw new Error(`"${want}" is not a character or background group in the Story Bible.`);
    });
}

export const setShotSubjects: ADTool = {
    key: 'setShotSubjects',
    area: 'coverage',
    label: 'Say who a shot is on',
    description:
        'Say who one shot (camera setup) is ON: characters and/or background groups (e.g. "Orchestra"). Gives the whole list each time; ' +
        'empty = nobody in particular. A Close on a background group gets the "close-up on an extra" warning — feature one person instead. ' +
        'Same as the "On:" picker on the shot in the shot list. Free and reversible. ' +
        'NOTE: once people are placed in this scene\'s Blocking, who a shot is on FOLLOWS the dots inside its camera\'s cone — ' +
        'the next move of a person, the camera, its aim or its lens recomputes it. To change who a shot sees for good, ' +
        'place/move the people (placeCharacterOnFloorPlan / moveCoverageCharacter) or move/aim the camera (moveCoverageCamera / aimCoverageCamera) instead.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'camera', type: 'string', required: true, description: 'The shot: its setup label ("1A") or setup id.' },
        { id: 'subjects', type: 'string', required: true, description: 'Character / background-group names or Bible ids, comma-separated ("" = nobody in particular).' },
    ],
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        a.openSceneCoverage(sceneId);
        const want = String(args.camera ?? '').trim();
        const cov = a.readSceneCoverage(sceneId)!;
        const hit = cameraByName(cov, want, a.currentShotNames());
        if (!hit) throw new Error(`There is no shot "${want}" in this scene (it has ${cov.setups.map((s) => s.label).join(', ') || 'none'}).`);
        const ids = await subjectIdsOf(sceneId, args.subjects);
        const after = a.setSetupSubjects(sceneId, hit.id, ids);
        return ok(`${after.label} is on ${a.subjectNames(sceneId, after.subjectIds)}.`, { sceneId, setupId: after.id, subjectIds: after.subjectIds });
    }),
};

export const setFloorPlanRoomSize: ADTool = {
    key: 'setFloorPlanRoomSize',
    area: 'coverage',
    label: 'Set the room size',
    description:
        "Set the size of one scene's room on the floor plan: width and depth in metres (a symphony hall is about 24 × 18). " +
        'The walls move; characters, cameras and group areas keep their places (kept inside the walls). ' +
        'Same as the width / depth fields under the floor plan. Free and reversible.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'widthM', type: 'number', required: true, description: 'Width of the room in metres (2 to 200).' },
        { id: 'depthM', type: 'number', required: true, description: 'Depth of the room in metres (2 to 200).' },
    ],
    run: guard(async (args) => {
        const a = await actions(), L = await lib();
        const sceneId = await sceneIdOf(args.scene);
        a.blockScene(sceneId);
        const plan = a.setRoomSize(sceneId, Number(args.widthM), Number(args.depthM));
        const b = L.roomBounds(plan);
        return ok(`The room is now ${r1(b.maxX - b.minX)} m wide and ${r1(b.maxY - b.minY)} m deep; everything kept its place.`, {
            sceneId, widthM: r1(b.maxX - b.minX), depthM: r1(b.maxY - b.minY),
        });
    }),
};

/** Room library (§23/§24): lay one of the 20 ready rooms on a scene's floor plan. Calls pickRoom
 *  (components/coverage/coverage-actions.ts), the SAME function as the Floor plan tab's "Room" list. */
export const pickRoom: ADTool = {
    key: 'pickRoom',
    area: 'coverage',
    label: 'Pick a ready room for the floor plan',
    description:
        'Lay one of the 20 ready rooms on a scene\'s floor plan: its size, the words for its four sides, Interior/Exterior, its doors, ' +
        'windows and arches, its pieces (booths, a counter…) and its starting lights. Same as the "Room" list on the Floor plan tab. ' +
        'Side words the director typed are kept. Characters and cameras stay where they are (moved inside the walls if the room is smaller). ' +
        'If the director already placed pieces, lights or doors, this refuses and says what would go: call again with replace=true — the app then shows the director a yes/no card first. ' +
        'Reversible (Ctrl+Z). Tell the director what the result says changed — never more. ' +
        'room="From the 3D set" lays the room MEASURED from the scene location\'s 3D set (its size only — the "From the 3D set" choice at the top of the list). The rooms: ' + ROOM_NAMES + '.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'room', type: 'string', required: true, description: 'The ready room, by name ("Diner", "Living room") or id ("diner").' },
        { id: 'replace', type: 'boolean', required: false, description: 'true = replace the pieces / lights / doors the director placed (the director is asked first).' },
    ],
    // ask first: replacing the director's own pieces / lights is a destructive change (yes/no card before it runs)
    destroys: (args) => (args.replace === true
        ? `Replace the pieces, lights and doors you placed in scene ${String(args.scene ?? '')} with the ready room "${String(args.room ?? '')}"? (Ctrl+Z brings them back.)`
        : null),
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const want = String(args.room ?? '').trim().toLowerCase().replace(/^the\s+/, '');
        // t_49edd6c1: "From the 3D set" = the room measured from the scene location's 3D set (same pickRoom door)
        const fromSet = /^(from\s+(the\s+)?)?3d\s*set\b/.test(want) || want.startsWith('set:');
        const setRoom = fromSet ? a.sceneSetRoom(sceneId) : null;
        if (fromSet && !setRoom) throw new Error('This scene\'s location has no measured 3D set yet — build its 3D set in the Story Bible, or pick a ready room.');
        const room = setRoom ?? ROOM_LIBRARY.find((r) => r.id === want || r.name.toLowerCase() === want)
            ?? ROOM_LIBRARY.find((r) => r.name.toLowerCase().startsWith(want) && want.length >= 3);
        if (!room) throw new Error(`There is no ready room "${String(args.room ?? '')}". The rooms are: ${ROOM_NAMES}.`);
        const got = (() => {
            try { return a.pickRoom(sceneId, room.id, { replace: args.replace === true }); }
            catch (e) {
                if (e instanceof a.RoomReplaceNeeded) return e;
                throw e;
            }
        })();
        if (got instanceof a.RoomReplaceNeeded) {
            return fail(`${got.question} Nothing changed yet. To go ahead, call pickRoom again with replace=true — the director gets a yes/no card first.`);
        }
        return ok(got.words, { sceneId, roomId: got.roomId, clamped: got.clamped, lightsOff: got.lightsOff, keptSideWords: got.keptSideWords });
    }),
};

/** t_6e5c9cf8 "Read the room": the SAME readRoomFromSet as the Floor plan tab's Room list item "Read the room". */
export const READ_ROOM_ASK_RESTAGE = 'Room read. Re-stage the scene from the script now?';
export const readRoom: ADTool = {
    key: 'readRoom',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'coverage',
    label: 'Read the room from the 3D set',
    description:
        'Read the scene location\'s 3D set (its 360° panorama + a top-down height map) and put what is in the room on the floor plan: ' +
        'its walls, doors, windows and pieces (counter, kitchen, booths, stools, tables…). Same as "Read the room" in the Room list on the ' +
        'Floor plan tab. Needs a ready 3D set and the scene\'s plan on "From the 3D set" (pickRoom room="From the 3D set" first). ' +
        'One AI call on the director\'s own key (about a minute). Writes every scene at that location; people and cameras keep their place in the set. ' +
        'If the director already placed pieces or doors, this refuses and says what would go: call again with replace=true — the director gets a yes/no card first. ' +
        'Reversible (Ctrl+Z). Afterwards OFFER to re-stage the scene from the script — on a yes, call reblockFromScript ONCE (it re-stages everyone and the auto cameras in one step; never move the people one at a time for this).',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'replace', type: 'boolean', required: false, description: 'true = replace the pieces / doors the director placed (the director is asked first).' },
    ],
    destroys: (args) => (args.replace === true
        ? `Replace the pieces and doors you placed in scene ${String(args.scene ?? '')} with what is read from the 3D set? (Ctrl+Z brings them back.)`
        : null),
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        let got: Awaited<ReturnType<typeof a.readRoomFromSet>>;
        try { got = await a.readRoomFromSet(sceneId, { replace: args.replace === true }); }
        catch (e) {
            if (e instanceof a.RoomReplaceNeeded) {
                return fail(`${e.question} Nothing changed yet. To go ahead, call readRoom again with replace=true — the director gets a yes/no card first.`);
            }
            throw e;
        }
        return ok(`${got.words} ${READ_ROOM_ASK_RESTAGE}`, { sceneId, scenes: got.sceneIds, found: got.found, unsure: got.unsure, skipped: got.skipped, restageWith: 'reblockFromScript' });
    }),
};

/** t_0683287c: the ONE-step re-block from the script — same reblockFromScript as the Floor plan's button. */
export const reblockFromScript: ADTool = {
    key: 'reblockFromScript',
    area: 'coverage',
    label: 'Re-block from the script',
    description:
        'Re-stage the scene from the screenplay in ONE step, even when it is already blocked: everyone the action lines place goes to ' +
        'their script spot (behind the counter, on a stool, across one booth, the open floor in the middle…), cameras are placed again ' +
        'around them, and a camera the director placed by hand never moves. Same as "Re-block from the script" on the Floor plan tab. ' +
        'Use it after readRoom when the director says yes to re-staging, or when the director asks to "block it from the script". ' +
        'If the director moved someone by hand, this refuses and names them: call again with replace=true — the director gets a yes/no card first. ' +
        'comingsOnly=true = only "Stage comings and goings from the script": who comes in and goes out follows the script from now on; nobody and no camera moves. Reversible (Ctrl+Z, one step).',
    classification: 'reversible',
    params: [
        SCENE, { id: 'comingsOnly', type: 'boolean', required: false, description: 'true = only take comings and goings from the script; move nobody.' },
        { id: 'replace', type: 'boolean', required: false, description: 'true = also move the people the director placed by hand (the director is asked first).' },
    ],
    destroys: (args) => (args.replace === true && args.comingsOnly !== true
        ? `Move the people you placed by hand in scene ${String(args.scene ?? '')} back to where the script says? (Ctrl+Z brings them back.)`
        : null),
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene); if (args.comingsOnly === true) return ok(a.stageComings(sceneId).words, { sceneId });
        let got: ReturnType<typeof a.reblockFromScript>;
        try { got = a.reblockFromScript(sceneId, { replace: args.replace === true }); }
        catch (e) {
            if (e instanceof a.RoomReplaceNeeded) {
                return fail(`${e.question} Nothing changed yet. To go ahead, call reblockFromScript again with replace=true — the director gets a yes/no card first.`);
            }
            throw e;
        }
        // H-RT-5 (2026-11-13): the answer to THIS ask is the marks read-back (the "Checked:" line) — said now, before any other topic
        return ok(`${got.words} Who each shot is on, its size and the shot list were not changed. TELL THE DIRECTOR NOW where each person stands ` +
            '(the Checked line below, read back from the saved plan) — that is the answer to this ask; do not move on to an earlier topic first.',
        { sceneId, moved: got.moved, keptCameras: got.keptCameras, placedCameras: got.placedCameras });
    }),
};

export const removeCoverageLine: ADTool = {
    key: 'removeCoverageLine',
    area: 'coverage',
    label: 'Remove a line',
    description: 'Take a line off the lined script. Same as clicking the line and Remove. Asks the director first.',
    classification: 'reversible',
    params: [SCENE, LINE],
    destroys: (args) => `Remove line ${String(args.line ?? '')} from scene ${String(args.scene ?? '')}'s lined script?`,
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = await lineIdOf(sceneId, args.line);
        const label = a.lineLabel(sceneId, lineId);
        a.removeLine(sceneId, lineId);
        return ok(`Line ${label} is off the script.`, { sceneId, lineId });
    }),
};

/* t_bf38c5aa: a shot's size comes from its lens + the camera's distance to who it sees. "Make 1C a close-up" WALKS
   the camera along its aim (coverage-actions sizeShotByDistance → moveCamera, the same action as dragging it). */
const DISTANCE_SIZE_WORDS = 'Extreme Close-Up, Close-Up, Medium Close-Up, Medium, Full, Wide, Extreme Wide';
const SIZE_FROM_DISTANCE = 'The size is NOT picked: it comes from the lens + how far the camera stands from the first person it sees. ' +
    'This moves the camera along its aim to the distance that gives that size with its current lens (the same as dragging the camera); ' +
    'if the room is too small it says so and names a lens that fits.';

/** Size words → THE size id (lining parseLineSize + framingOfSize); throws in plain words. */
async function framingWord(word: unknown) {
    const L = await lib();
    const s = L.parseLineSize(String(word ?? ''));
    if (!s) throw new Error(`Pick a size: ${DISTANCE_SIZE_WORDS}.`);
    return L.framingOfSize(s);
}

export const setCoverageLineSize: ADTool = {
    key: 'setCoverageLineSize',
    area: 'coverage',
    label: 'Make a shot wider or tighter',
    description: `Make one shot a size (${DISTANCE_SIZE_WORDS}), e.g. "make 1C a close-up". ${SIZE_FROM_DISTANCE} Free and reversible (Ctrl+Z).`,
    classification: 'reversible',
    params: [
        SCENE, LINE,
        { id: 'size', type: 'enum', options: SIZE_OPTIONS, required: true, description: 'The size wanted.' },
    ],
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = await lineIdOf(sceneId, args.line);
        const shotId = (a.readSceneCoverage(sceneId)?.lines.find((l) => l.id === lineId))?.shotId;
        if (!shotId) return fail(`Line ${a.lineLabel(sceneId, lineId)} has no shot in the shot list.`);
        const framing = await framingWord(args.size);
        // nobody / no camera placed yet → no distance to measure: the size given just saves (as before) until a move
        if (!a.shotSizeOf(shotId)) {
            const line = a.setLineSize(sceneId, lineId, (await lib()).parseLineSize(String(args.size ?? ''))!);
            return ok(`${a.lineLabel(sceneId, lineId)} is now ${(await lib()).framingLabel(line.size)} (it will follow lens + distance once the camera and the people are placed).`,
                { sceneId, lineId, shotId, size: line.size, fromDistance: false });
        }
        const got = a.sizeShotByDistance(shotId, framing);
        return ok(`${a.lineLabel(sceneId, lineId)} is now ${got.words}.`, { sceneId, lineId, shotId, size: got.now.framing, distanceM: got.now.distanceM, fromDistance: true });
    }),
};

export const resizeCoverageLine: ADTool = {
    key: 'resizeCoverageLine',
    area: 'coverage',
    label: 'Make a line longer or shorter',
    description: 'Move where one line ENDS on the script (its start stays): give the script line id it should end on ' +
        '(ids from readCoverage). Same as dragging the line\'s end tick. edge="start" moves its START instead (the start ' +
        'tick). otherLineId sets the OTHER end too in the same call (needed when its other end says "script changed"). A shot with no script lines (made with "Add a camera"; only ever on the director\'s ask — never nag for lines) goes onto script lines the same way: toLineId = its last line, otherLineId = its first (= its row\'s "Attach to lines"). Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [
        SCENE, LINE,
        { id: 'toLineId', type: 'string', required: true, description: 'Script line id where the line should now end (or start, with edge="start").' },
        { id: 'edge', type: 'string', required: false, description: '"end" (default) or "start".' },
        { id: 'otherLineId', type: 'string', required: false, description: 'Script line id for the other end (the start, or the end with edge="start") — both ends in one call.' },
    ],
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = await lineIdOf(sceneId, args.line);
        const edge = String(args.edge ?? 'end').trim().toLowerCase() === 'start' ? 'start' : 'end';
        const to = String(args.toLineId ?? '').trim();
        const other = String(args.otherLineId ?? '').trim() || undefined;
        // H-RT-3 (2026-11-13): a stale id (a script line whose words were edited away) is refused BEFORE the drag,
        // with the scene's CURRENT line ids — the AD resent the same dead id 3× and claimed it had switched.
        const stale = resizeStaleError(a.sceneScriptOf(sceneId).lines, a.readSceneCoverage(sceneId)?.lines.find((l) => l.id === lineId), to, edge, a.lineLabel(sceneId, lineId), other);
        if (stale) return fail(stale);
        const line = a.resizeLine(sceneId, lineId, to, edge, other);
        return ok(`Line ${a.lineLabel(sceneId, lineId)} now runs from script line ${line.start.lineId} to ${line.end.lineId}.`, { sceneId, lineId, start: line.start.lineId, end: line.end.lineId });
    }),
};


/** H-RT-3: the plain refusal for a resize that names a script line not in the live script — the asked edge OR the
 *  edge that stays (a "script changed" line still points at its old words). Lists the CURRENT camera lines
 *  (id + first words) so the next try can only use a live id. null = both ids are live. Pure. */
export function resizeStaleError(
    script: readonly { id: string; type: string; text?: string }[],
    line: { start: { lineId: string }; end: { lineId: string } } | undefined,
    toLineId: string, edge: 'start' | 'end', label: string, otherLineId?: string,
): string | null {
    const live = new Set(script.map((l) => l.id));
    const kept = otherLineId ?? (line ? (edge === 'start' ? line.end.lineId : line.start.lineId) : '');
    const keptWord = edge === 'start' ? 'end' : 'start';
    const now = () => ' Nothing changed. The scene\'s script lines NOW: ' +
        script.filter((l) => l.type === 'action' || l.type === 'dialogue')
            .map((l) => `${l.id} "${(l.text ?? '').replace(/\s+/g, ' ').slice(0, 50)}"`).join('; ') + '.';
    if (!toLineId || !live.has(toLineId)) {
        return `"${toLineId || '(none)'}" is not a script line in this scene now (its words were edited, or it is a coverage line id) — it can't be ${label}'s ${edge}.${now()}`;
    }
    if (otherLineId && !live.has(otherLineId)) {
        return `"${otherLineId}" is not a script line in this scene now — it can't be ${label}'s ${keptWord}.${now()}`;
    }
    // H-RT-18 (2026-11-13): never "move the other end first" — with BOTH ends stale each end refused the other (a
    // deadlock). The way out is ONE call that sets both ends: otherLineId.
    if (kept && !live.has(kept)) {
        return `Line ${label}'s ${keptWord} still points at script line ${kept}, whose words were edited away ("script changed"), so its ${edge} can't move on its own. ` +
            `Set both ends in one call: resizeCoverageLine toLineId (its ${edge}) + otherLineId (its ${keptWord}), both live ids.${now()}`;
    }
    return null;
}

/* ─── Floor plan (C4) — same functions the drag handlers call ─── */

const CAMERA = { id: 'camera', type: 'string', required: true, description: 'The camera: its setup label ("1A") or setup id (from readFloorPlan).' } as const;
const CHARACTER = { id: 'character', type: 'string', required: true, description: 'The character: their name or Bible id (from readFloorPlan).' } as const;
const X = { id: 'x', type: 'number', required: true, description: 'Metres from the left side of the plan (the West side when North is up).' } as const;
const Y = { id: 'y', type: 'number', required: true, description: 'Metres down from the top side of the plan (the North side when North is up).' } as const;

/** Opens the scene's coverage and gives it its room / spots if missing (one change), then returns it. */
async function blockedScene(sceneId: string, say?: string[]) {
    const a = await actions();
    return a.blockScene(sceneId, say);
}

async function setupIdOf(sceneId: string, arg: unknown): Promise<string> {
    const cov = await blockedScene(sceneId);
    const want = String(arg ?? '').trim();
    const hit = cameraByName(cov, want, (await actions()).currentShotNames());
    if (!hit) throw new Error(`There is no camera "${want}" in this scene (it has ${cov.setups.map((s) => s.label).join(', ') || 'none'}).`);
    return hit.id;
}

export async function actorIdOf(sceneId: string, arg: unknown): Promise<string> {
    const cov = await blockedScene(sceneId);
    const want = String(arg ?? '').trim();
    const all = Object.values(cov.actorPositions);
    const hit = all.find((x) => x.id === want) ?? all.filter((x) => x.name.toLowerCase() === want.toLowerCase());
    if (Array.isArray(hit)) {
        if (hit.length === 1) return hit[0].id;
        if (hit.length > 1) throw new Error(`More than one character is called "${want}" — name one by id (readFloorPlan).`);
        throw new Error(`"${want}" is not on this scene's floor plan (it has ${all.map((x) => x.name).join(', ') || 'nobody'}).`);
    }
    return hit.id;
}

/** KLOTHO-A: names of the scene's voice-only people (its cast + everyone its tech lines name), Bible order. */
async function voiceOnlyNamesOf(sceneId: string): Promise<string[]> {
    // shot plan Step 8: the AD decides nothing about who is in a shot or a scene; the one reader's file answers.
    // (Kept to this many lines: the run map's list names every tool below by its line.)
    const { sceneVoiceIds } = await import('@/lib/shot-read');
    const { useProjectStore } = await import('@/stores/project-store');
    const p = useProjectStore.getState().project;
    if (!p) return [];
    const voices = new Set(sceneVoiceIds(p, sceneId));
    return p.bibleEntities.filter((e) => voices.has(e.id)).map((e) => e.name);
}

function point(args: Record<string, unknown>): { x: number; y: number } {
    const x = Number(args.x), y = Number(args.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Give a spot as x and y in metres.');
    return { x, y };
}

const r1 = (v: number) => Math.round(v * 10) / 10;
/** A side's place on the plan, in the tools' own x / y metres: "y = 8". */
const sideAt = (w: { a: { x: number; y: number }; b: { x: number; y: number } }) =>
    Math.abs(w.a.y - w.b.y) <= Math.abs(w.a.x - w.b.x) ? `y = ${r1((w.a.y + w.b.y) / 2)}` : `x = ${r1((w.a.x + w.b.x) / 2)}`;

export const readFloorPlan: ADTool = {
    key: 'readFloorPlan',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'coverage',
    label: 'Read the floor plan',
    description:
        "Read one scene's floor plan (Coverage, top-down): Interior (four walls named North/East/South/West) or Exterior (open ground, sides North/East/South/West), " +
        'the compass turn (northDeg: degrees clockwise North points from the top; 0 = North up), each side with its compass name, where it is (at: "y = 8" = every spot on that side has y 8) and words, ' +
        'the size in metres (x from the left side, y down from the top side), ' +
        'each camera (setup label, size, lens, spot, where it looks, what is frame-left/right/behind it) and each character ' +
        '(spot, facing in degrees: 0 = right, 90 = down the plan). When the plan is the 3D set\'s room: sharpArea (where the Main picture looked — ' +
        'the sharpest backgrounds; staging and auto cameras prefer it) and each camera\'s sharp: good|soft. A scene with no plan shows the room and spots it would get ' +
        '(nothing is saved). blocking.hiddenLayers = the Blocking layers turned off in its "Show:" row (showInBlocking). Free; changes nothing.',
    classification: 'reversible',
    params: [SCENE],
    run: guard(async (args) => {
        const a = await actions(), L = await lib();
        const sceneId = await sceneIdOf(args.scene);
        const cov = a.coverageWithSubjects(a.previewBlocking(sceneId));
        const plan = L.sceneFloorPlan(cov);
        const b = L.roomBounds(plan);
        // t_6b49b1b5: the 3D set's sharp area + each camera's rating (same viewSharpness as the shot card + auto placer)
        const SZ = await import('@/lib/set3d/sharp-zone');
        const zone = a.sceneSharpZone(sceneId, plan);
        const cameras = cov.setups.map((s) => ({
            id: s.id, setup: s.label, size: L.sizeLabel(s.framing), lensMm: L.lensMm(s.lens),
            x: r1(s.x), y: r1(s.y), aimAt: { x: r1(s.aim.x), y: r1(s.aim.y) },
            ...(zone ? { sharp: SZ.viewSharpness(zone, s, s.aim) } : {}),
            // each shot at its OWN moment (its turns) — the same words the picture gets
            sees: L.describePlacement(L.sceneFloorPlan(a.shotMomentOf(cov, s.id)), s, a.peopleOnCamera(cov, s.id)),
            on: a.subjectNames(sceneId, a.peopleOnCamera(cov, s.id)),
        }));
        // the screenplay's spot for each person (the rule) + whether they stand there now
        const script = new Map(a.scriptSpotsOf(sceneId, plan).map((s) => [s.id, s]));
        const { onScript } = await import('@/lib/coverage/script-staging');
        const characters = plan.actors.map((c) => {
            const s = script.get(c.id);
            return { id: c.id, name: c.name, x: r1(c.x), y: r1(c.y), facingDeg: c.facingDeg,
                ...(s ? { script: { says: s.quote, where: s.where, ...(s.spot ? { x: s.spot.x, y: s.spot.y } : { missing: s.missing }),
                    ...(s.facingDeg !== undefined ? { facingDeg: s.facingDeg } : {}), standsThere: onScript(s, c) } } : {}) };
        });
        const pieces = (plan.pieces ?? []).map((p) => ({ name: p.name, x: r1(p.x), y: r1(p.y), ...(p.w !== undefined && p.d !== undefined ? { w: r1(p.w), d: r1(p.d) } : {}) }));
        // KLOTHO-A: the scene's voice-only people (THE rule, character-kind) — never on this plan, never in frame
        const voiceOnly = await voiceOnlyNamesOf(sceneId);
        const { openingMid } = await import('@/lib/coverage/light-outside');
        // Job 17a: id, kind, name, compass side, at (metres from `fromCorner` to its middle), w — what moveDoorOrWindow takes
        const openings = (plan.openings ?? []).map((o) => ({
            id: o.id, kind: o.kind, name: o.name, side: L.openingCompass(plan, o), at: o.at, w: o.w,
            fromCorner: L.openingCornerName(plan, o.side), words: L.openingWords(plan, o), ...openingMid(plan, o),
        }));
        return ok(`${L.PLAN_WORDS.setting[L.planSettingOf(plan)]} ${r1(b.maxX - b.minX)} × ${r1(b.maxY - b.minY)} m, ${cameras.length} camera(s), ${characters.length} character(s)` +
            `${characters.length ? `: ${characters.map((c) => c.name).join(', ')}` : ''}.${voiceOnly.length ? ` Voice only (not on the floor plan, never in frame): ${voiceOnly.join(', ')}.` : ''}`, {
            sceneId, ...(voiceOnly.length ? { voiceOnly } : {}),
            room: {
                setting: L.planSettingOf(plan), northDeg: L.northDegOf(plan), widthM: r1(b.maxX - b.minX), depthM: r1(b.maxY - b.minY),
                walls: plan.walls.map((w) => L.sideLabel(plan, w.id)),
                // D-1: where each side IS in metres — "1 m from the South wall" is its at-line minus 1, never a guess
                sides: plan.walls.map((w) => ({ id: w.id, name: L.sideLabel(plan, w.id), compass: L.wallCompass(plan, w.id), at: sideAt(w), description: w.description ?? '' })),
            },
            cameras, characters, pieces, openings, missingPieces: (await dance()).missingPieces(sceneId),
            // Job 17b: what the Blocking diagram hides right now (its "Show:" row; view only, per user)
            blocking: await (async () => { const h = (await blockingLayers()).blockingHiddenLayers(); return { hiddenLayers: h, words: L.hiddenLayerWords(h) }; })(),
            ...(zone ? { sharpArea: { about: SZ.SHARP_ZONE_TITLE + ' (where the Main picture looked). Staging and auto cameras prefer it; a camera rated soft gets a soft background.',
                setCamera: { x: r1(zone.cam.x), y: r1(zone.cam.y) }, middle: { x: r1(zone.middle.x), y: r1(zone.middle.y) },
                polygon: zone.polygon.map((p) => ({ x: r1(p.x), y: r1(p.y) })) } } : {}),
        });
    }),
};

export const setUpFloorPlan: ADTool = {
    key: 'setUpFloorPlan',
    area: 'coverage',
    label: 'Set up the floor plan',
    description:
        "Give a scene its floor plan where it is missing: the ready room the scene heading means (else a plain room: four walls North, East, South, West), a spot for each character, and a spot for each " +
        'camera that has none (framed on whom its shot means, where they are when it starts; all on one side of the actors). A shot with no lens may get a wider one; a camera that cannot hold its people says so — tell the director those notes. Never moves anything already placed. ' +
        'Same as opening the floor plan on the Coverage page. Free and reversible.',
    classification: 'reversible',
    params: [SCENE],
    run: guard(async (args) => {
        const sceneId = await sceneIdOf(args.scene), notes: string[] = [];
        const cov = await blockedScene(sceneId, notes);
        return ok([`The floor plan is set: ${cov.setups.length} camera(s), ${Object.keys(cov.actorPositions).length} character(s).`, ...notes].join(' '), { sceneId, ...(notes.length ? { notes } : {}) });
    }),
};

export const moveCoverageCamera: ADTool = {
    key: 'moveCoverageCamera',
    area: 'coverage',
    label: 'Move a camera',
    description: 'Move a camera in the scene\'s room to a spot (metres). It keeps looking the same way and keeps its lens (a lens the director asks for = setShotCamera). A place said by a compass side ("1 m from the South wall") is worked out from readFloorPlan sides[].at — read it first, never guess which end is which. Same as dragging the camera in Blocking. Free and reversible.',
    classification: 'reversible',
    params: [SCENE, CAMERA, X, Y],
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const setupId = await setupIdOf(sceneId, args.camera);
        const s = a.moveCamera(sceneId, setupId, point(args));
        return ok(`Camera ${s.label} now stands ${(await planWordsOf(sceneId)).at(s)}.`, { sceneId, setupId, x: s.x, y: s.y });
    }),
};

export const aimCoverageCamera: ADTool = {
    key: 'aimCoverageCamera',
    area: 'coverage',
    label: 'Aim a camera',
    description:
        'Turn a camera to look at a character (give "character"), at the middle of a group (several names, comma-separated — e.g. a master on everyone), or at a spot (give x and y in metres). ' +
        'Same as dragging the camera\'s small aim dot in Blocking. The orange line\'s offers: holdEveryone=true = "Reframe to hold everyone" (places this shot\'s camera again so its first frame holds everyone its words name); atShotStart=true with one character = "Aim at …" (where they are when the shot starts). Then "camera" = the shot\'s name. Free and reversible.',
    classification: 'reversible',
    params: [SCENE, CAMERA, { ...CHARACTER, required: false }, { ...X, required: false }, { ...Y, required: false }, { id: 'holdEveryone', type: 'boolean', required: false, description: 'true = reframe the shot to hold everyone its words name.' }, { id: 'atShotStart', type: 'boolean', required: false, description: 'true = aim at the character where they are when the shot starts.' }],
    run: guard(async (args) => {
        const a = await actions(), L = await lib();
        const sceneId = await sceneIdOf(args.scene);
        const setupId = await setupIdOf(sceneId, args.camera); const fix = await aimAsked(args, sceneId, setupId); if (fix) return fix;
        let at: { x: number; y: number };
        let lookedAt: string | null = null;
        if (args.character != null && String(args.character).trim()) {
            // one name, or several → the middle of the group (the same spot you'd drag the aim dot to)
            const names = String(args.character).split(/\s*(?:,|\band\b|&)\s*/i).map((n) => n.trim()).filter(Boolean);
            const people = [];
            for (const n of names) people.push(a.readSceneCoverage(sceneId)!.actorPositions[await actorIdOf(sceneId, n)]);
            at = { x: people.reduce((s, c) => s + c.x, 0) / people.length, y: people.reduce((s, c) => s + c.y, 0) / people.length };
            lookedAt = people.length === 1 ? people[0].name : `the middle of ${people.map((c) => c.name).join(', ')}`;
        } else at = point(args);
        const s = a.aimCamera(sceneId, setupId, at);
        return ok(`Camera ${s.label} now looks ${lookedAt ? `at ${lookedAt}` : `toward ${L.bare((await planWordsOf(sceneId)).spot(s.aim))}`}.`, { sceneId, setupId, aimAt: s.aim });
    }),
};

export const moveCoverageCharacter: ADTool = {
    key: 'moveCoverageCharacter',
    area: 'coverage',
    label: 'Move a character',
    description: 'Move a character in the scene\'s room (their one spot for the scene = where they are when its first shot starts, metres). Same as dragging them in Blocking on the first shot. Free and reversible. ' +
        'A POSTURE in the line ("Deke sits at the counter", "kneels by the bed") is not only a place: for a shot use setCharacterStartInShot with doing="sits" (moves AND sets their Action), or call setPersonAction after this. ' +
        'THE SCREENPLAY IS THE RULE: where the action lines place someone (readFloorPlan → characters[].script) is where they go. ' +
        'A spot away from the script is refused unless the director asked for it — then pass directorSaid = the director\'s own words, quoted exactly from this chat, naming the character.',
    classification: 'reversible',
    params: [SCENE, CHARACTER, X, Y, { id: 'directorSaid', type: 'string', required: false, description: 'Only to place someone AWAY from where the screenplay puts them: the director\'s exact words from this chat asking for it (must name the character).' }],
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const actorId = await actorIdOf(sceneId, args.character);
        // Owner rule 2026-10-30: the screenplay is the rule; only the director deviates. Checked in code, not trusted.
        const who = a.readSceneCoverage(sceneId)?.actorPositions?.[actorId];
        const no = await offScript(sceneId, { id: actorId, name: who?.name ?? String(args.character ?? '') }, point(args), args.directorSaid);
        if (no) return fail(no);
        const c = a.moveActor(sceneId, actorId, point(args));
        return ok(`${c.name} now stands ${(await planWordsOf(sceneId)).at(c)}.`, { sceneId, actorId, x: c.x, y: c.y });
    }),
};

export const turnCoverageCharacter: ADTool = {
    key: 'turnCoverageCharacter',
    area: 'coverage',
    label: 'Turn a character',
    description: 'Turn a character to face a direction in degrees (0 = right of the plan, 90 = down, 180 = left, 270 = up). Same as dragging the small dot on their facing line in Blocking. Free and reversible.',
    classification: 'reversible',
    params: [SCENE, CHARACTER, { id: 'facingDeg', type: 'number', required: true, description: 'Degrees: 0 right, 90 down, 180 left, 270 up.' }],
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const actorId = await actorIdOf(sceneId, args.character);
        const c = a.turnActor(sceneId, actorId, Number(args.facingDeg));
        return ok(`${c.name} now faces ${c.facingDeg}°.`, { sceneId, actorId, facingDeg: c.facingDeg });
    }),
};

/* ─── Inside / outside + compass + side words (C4b) — same functions as the panel ─── */

const SIDE = {
    id: 'side', type: 'string', required: true,
    description: 'The side: a compass side ("North" or "north side"), or its id (from readFloorPlan).',
} as const;

/** Side id, compass word ("North", "north side"), old wall name / number ("wall 1", "1"), or panel label → side id
 *  (by id, never by position). Old habits keep working; answers only ever name the compass side. */
async function sideIdOf(sceneId: string, arg: unknown): Promise<string> {
    const L = await lib();
    const plan = (await blockedScene(sceneId)).floorPlan;
    const raw = String(arg ?? '').trim().toLowerCase();
    const want = raw.replace(/^the\s+/, '').replace(/\s+(side|wall)$/, '');
    // by id first, then the compass side it faces NOW, then the old saved name ("wall 1" / an outside side's
    // first name) — a turned compass must not make "North" ambiguous.
    const tiers = [
        (w: Wall) => w.id.toLowerCase() === raw,
        (w: Wall) => L.sideLabel(plan, w.id).toLowerCase() === want,
        (w: Wall) => w.name.toLowerCase() === raw || w.name.toLowerCase() === `wall ${raw}`,
    ];
    const hits = want ? (tiers.map((t) => plan.walls.filter(t)).find((h) => h.length > 0) ?? []) : [];
    if (hits.length === 1) return hits[0].id;
    if (hits.length > 1) throw new Error(`"${String(arg)}" could mean ${hits.map((w) => L.sideLabel(plan, w.id)).join(' or ')} — name one by id (readFloorPlan).`);
    throw new Error(`There is no side "${String(arg)}" on this floor plan (it has ${plan.walls.map((w) => L.sideLabel(plan, w.id)).join(', ')}).`);
}

export const setFloorPlanSetting: ADTool = {
    key: 'setFloorPlanSetting',
    area: 'coverage',
    label: 'Interior or Exterior plan',
    description:
        'Switch a scene\'s floor plan between Interior (four walls: North/East/South/West) and Exterior (open ground with North/East/South/West sides). ' +
        'Keeps the plan\'s size, every camera and character spot and the words on each side. Same as the Interior/Exterior switch on the plan. Free and reversible.',
    classification: 'reversible',
    params: [SCENE, { id: 'setting', type: 'enum', options: ['Interior', 'Exterior'], required: true, description: 'Interior or Exterior.' }],
    run: guard(async (args) => {
        const a = await actions(), L = await lib();
        const sceneId = await sceneIdOf(args.scene);
        const want = String(args.setting ?? '').trim().toLowerCase();
        if (want !== 'interior' && want !== 'exterior') return fail('Say Interior or Exterior.');
        await blockedScene(sceneId);
        const plan = a.setPlanSetting(sceneId, want);
        return ok(`The floor plan is ${L.PLAN_WORDS.setting[L.planSettingOf(plan)]}: ${plan.walls.map((w) => L.sideLabel(plan, w.id)).join(', ')}.`, { sceneId, setting: plan.setting });
    }),
};

export const turnFloorPlanCompass: ADTool = {
    key: 'turnFloorPlanCompass',
    area: 'coverage',
    label: 'Turn the compass',
    description:
        'Turn a scene\'s floor-plan compass: degrees clockwise that North points away from the top of the plan (0 = North is up, 90 = North is right). ' +
        'Walls and sides are renamed to match (e.g. North is right → the top side is West). Same as dragging the compass rose. Free and reversible.',
    classification: 'reversible',
    params: [SCENE, { id: 'northDeg', type: 'number', required: true, description: 'Degrees clockwise: 0 North up, 90 North right, 180 North down, 270 North left.' }],
    run: guard(async (args) => {
        const a = await actions(), L = await lib();
        const sceneId = await sceneIdOf(args.scene);
        await blockedScene(sceneId);
        const plan = a.rotateCompass(sceneId, Number(args.northDeg));
        return ok(`North is turned ${plan.northDeg}°: ${plan.walls.map((w) => L.sideLabel(plan, w.id)).join(', ')}.`, { sceneId, northDeg: plan.northDeg });
    }),
};

export const describeFloorPlanSide: ADTool = {
    key: 'describeFloorPlanSide',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'coverage',
    label: 'Describe a side',
    description:
        'Write what is on one side of a scene\'s floor plan (a wall inside, a compass side outside), e.g. "the harbour". ' +
        'The picture prompt uses it for what the camera sees behind the subject. Empty words = no words on that side. Same as the side fields under the plan. Free and reversible.',
    classification: 'reversible',
    params: [SCENE, SIDE, { id: 'description', type: 'string', required: true, description: 'Plain words for what is there (empty = none).' }],
    run: guard(async (args) => {
        const a = await actions(), L = await lib();
        const sceneId = await sceneIdOf(args.scene);
        const sideId = await sideIdOf(sceneId, args.side);
        const plan = a.describeSide(sceneId, sideId, String(args.description ?? ''));
        const d = plan.walls.find((w) => w.id === sideId)?.description;
        return ok(d ? `${L.sideLabel(plan, sideId)}: ${d}.` : `The ${L.sideLabel(plan, sideId)} side has no words now.`, { sceneId, sideId, description: d ?? '' });
    }),
};

/** t_0f8c7b74: the Simple/Advanced switch is gone (owner: "it's already advanced") — Coverage always shows
 *  everything, so the AD's setCoverageMode went with it. Picking a shot with no camera yet = giveShotACamera. */
export const giveShotACamera: ADTool = {
    key: 'giveShotACamera',
    area: 'coverage',
    label: 'Give a shot a camera',
    description: 'A shot in the shot list that has no camera in Blocking yet (its row says "no lines") gets one — the same as clicking that shot in the Coverage shot list. ' +
        'A shot that already has a camera keeps it. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [SCENE, { id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list name ("1B") or its id.' }],
    run: guard(async (args) => {
        const a = await actions(), notes: string[] = [];
        const sceneId = await sceneIdOf(args.scene);
        const want = String(args.shot ?? '').trim();
        if (!want) return fail('Say which shot (its name in the shot list, like "1B").');
        const names = a.currentShotNames();
        const { useProjectStore } = await import('@/stores/project-store');
        const rows = (useProjectStore.getState().project?.shotRows ?? []).filter((r) => r.sceneId === sceneId
            && (r.id === want || names.get(r.id)?.toUpperCase() === want.toUpperCase()));
        if (rows.length !== 1) return fail(rows.length ? `More than one shot is called ${want} — name it by its id.` : `There is no shot "${want}" in this scene's shot list.`);
        const line = a.giveShotACamera(sceneId, rows[0].id, notes);
        return ok([`Shot ${names.get(rows[0].id) ?? want} has its camera in Blocking.`, ...notes].join(' '), { sceneId, shotId: rows[0].id, lineId: line.id, setupId: line.setupId });
    }),
};

/* ─── "Cover this scene" (C5) — the same function the page button calls ─── */

export const coverScene: ADTool = {
    key: 'coverScene',
    area: 'coverage',
    label: 'Cover this scene',
    description:
        'Line one scene for you in a directing style (rule-based, free, no AI). Styles: classical (Walt: a Medium ' +
        'per speaker, Closes on the later half of their lines, a Close on the turn), classical-comedy (Dani: Mediums ' +
        'ping-pong per speech, a Close on the LISTENER right after the turn — the reaction is the punchline), soviet-montage ' +
        '(Pyotr: Close inserts on every action line naming a prop or the door, a Close on the main character from the ' +
        'turn to the end), french-new-wave (Margaux: ONE long-take Medium on the main character, first action line to last, ' +
        'and one Close on the turn). Missing style = the shot list\'s directing style. Background extras are only ever in a Wide. ' +
        'It never adds a Wide of the whole scene by itself: when there is none the result offers it — on a yes, addCoverageLine from the first to the last script line. Set the turn first with setSceneTurn (it says so if not). New lines are plain shots like any other, on cameras on one side ' +
        'of the 180° line. It only ADDS: lines already there are never touched and a second run adds nothing. Same as the "Cover this scene" button.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'style', type: 'string', required: false, description: 'Directing style id: classical, classical-comedy, soviet-montage, french-new-wave. Missing = the shot list\'s style.' },
    ],
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const style = String(args.style ?? '').trim() || undefined;
        const out = a.coverScene(sceneId, { style });
        return ok(a.coverSceneWords(out), {
            sceneId, style: out.style, added: out.added, setups: out.setups, lineIds: out.lines.map((l) => l.id), notes: out.notes,
        });
    }),
};

/* Job 14 (t_4ebb0498): "Rebuild shot list" — same function as the button beside "Cover this scene" */
export const rebuildShotList: ADTool = {
    key: 'rebuildShotList',
    area: 'coverage',
    label: 'Rebuild shot list',
    description:
        'Clean one scene\'s shot list and fill it back from the script, in ONE step: shots that are no real moment (only the scene ' +
        'heading, e.g. "Establish INT. ROSIE\'S DINER - DAY", only a character name, or no script lines at all — old rows saved before ' +
        'Film Rule −1) are removed, then "Cover this scene" adds the shots the script still needs. Shots that are real moments are never ' +
        'touched. Same as the "Rebuild shot list" button. If ANY shot would be removed (it may be one the director added by hand), this ' +
        'changes nothing and returns the list of shots + reasons: ask the director in chat, and only on a yes call again with ' +
        'replace=true. Nothing to remove → it just fills from the script. Reversible (Ctrl+Z, one step). Tell the director what the result says.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'replace', type: 'boolean', required: false, description: 'true = the director said yes: remove the listed shots (a yes/no card shows first).' },
    ],
    // ask first: replace=true removes shots (maybe hand-made, maybe with pictures)
    destroys: (args) => (args.replace === true
        ? `Rebuild the shot list of scene ${String(args.scene ?? '')} and remove the shots it listed? (Ctrl+Z brings them back.)`
        : null),
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        let got: ReturnType<typeof a.rebuildShotList>;
        try { got = a.rebuildShotList(sceneId, { replace: args.replace === true }); }
        catch (e) {
            if (e instanceof a.RoomReplaceNeeded) {
                return fail(`${e.question} Nothing changed yet. Ask the director this in chat; only on a yes, call rebuildShotList again with replace=true.`);
            }
            throw e;
        }
        return ok(got.message, { sceneId, removed: got.removed, added: got.added });
    }),
};

export const setSceneTurn: ADTool = {
    key: 'setSceneTurn',
    area: 'coverage',
    label: 'Mark where the scene turns',
    description:
        'Mark the script line where one scene TURNS (e.g. Maya\'s "Not anymore"): an action or dialogue line id from readCoverage. ' +
        '"Cover this scene" builds its turn shots on it. An empty line (or "none") means the scene has no turn. ' +
        'answer (optional, t_6e479fe5): the director\'s one-sentence reply to your lead question (the stakes, the self-deception, ' +
        'the button — whatever your persona asks first) — saved as the scene\'s dramatic purpose (Scene.dramaticPurpose, the same ' +
        'field Writer\'s Room shows). Same as the script menu\'s "This is the turn" in Coverage. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'line', type: 'string', required: false, description: 'The script line id (from readCoverage). Empty / "none" = no turn.' },
        { id: 'answer', type: 'string', required: false, description: 'The director\'s one-sentence answer to your lead question — saved as the scene\'s dramatic purpose.' },
    ],
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const raw = String(args.line ?? '').trim();
        const lineId = !raw || /^(none|no turn|clear)$/i.test(raw) ? null : raw;
        a.setSceneTurn(sceneId, lineId);
        // t_6e479fe5: the director's one-sentence answer to the AD's lead question rides the SAME call,
        // onto the scene's own dramaticPurpose field (updateScene) — read back, never a silent write.
        const answer = String(args.answer ?? '').trim();
        if (answer) {
            const { useProjectStore } = await import('@/stores/project-store');
            useProjectStore.getState().updateScene(sceneId, { dramaticPurpose: answer });
            const saved = useProjectStore.getState().project?.scenes.find((sc) => sc.id === sceneId)?.dramaticPurpose;
            if (saved !== answer) throw new Error(`The scene's dramatic purpose did not save.`);
        }
        const purposeNote = answer ? ` Its dramatic purpose: "${answer}".` : '';
        if (!lineId) return ok(`The scene has no turn now.${purposeNote}`, { sceneId, lineId: null, dramaticPurpose: answer || undefined });
        const text = a.sceneScriptOf(sceneId).lines.find((l) => l.id === lineId)?.text ?? '';
        return ok(`The scene turns on "${text.slice(0, 60)}".${purposeNote}`, { sceneId, lineId, dramaticPurpose: answer || undefined });
    }),
};

export const addToSceneCast: ADTool = {
    key: 'addToSceneCast',
    area: 'coverage',
    label: 'Add a character to the scene\'s cast',
    description:
        'Put one Story Bible character into a scene\'s cast (by name or Bible id), e.g. when Film Rules says "Maya speaks here but ' +
        'is not in the cast". Same as the rule drawer\'s "Add to the cast" button. Free and reversible.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'character', type: 'string', required: true, description: 'The character: their Story Bible name (e.g. "Maya") or Bible id.' },
    ],
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const characterId = a.bibleCharacterIdOf(String(args.character ?? ''));
        a.addToSceneCast(sceneId, characterId);
        const name = a.subjectChoices(sceneId).find((c) => c.id === characterId)?.name ?? String(args.character).trim();
        return ok(`${name} is in the cast of this scene.`, { sceneId, characterId });
    }),
};

export const approveAllCoverageLines: ADTool = {
    key: 'approveAllCoverageLines',
    area: 'coverage',
    label: 'Keep all lines (no longer needed)',
    description:
        'No longer needed (owner 2026-12-04): every line in the lined script is already a shot — there is no step ' +
        'to keep or confirm lines, and the page has no such button. Changes nothing; never call it to "confirm" lines.',
    classification: 'reversible',
    params: [SCENE],
    // ponytail: the tool NAME stays (the run map lists it, src/lib/observability — not ours to edit); it only says the truth
    run: guard(async (args) => {
        const a = await actions();   // read-only now (READ_ONLY in ad-honesty): reads the scene, changes nothing
        const sceneId = await sceneIdOf(args.scene);   // a scene that is not there still fails loudly
        return ok(NO_KEEP_STEP, { sceneId, lines: a.readSceneCoverage(sceneId)?.lines.length ?? 0 });
    }),
};

/* ─── Rule checks + Film Rules cards (C7) — same functions the drawer and the cards use ─── */

const RULE = { id: 'rule', type: 'string', required: true, description: 'The rule: its name ("180° line", "30° rule", "uncovered script") or rule id.' } as const;

/** Rule words / id → the film-rules.ts card. Throws in plain words. */
async function ruleOf(arg: unknown) {
    const L = await lib();
    const r = L.findFilmRule(String(arg ?? ''));
    if (!r) throw new Error(`There is no film rule "${String(arg ?? '')}". Known rules: ${Object.values(L.FILM_RULES).map((x) => x.title).join(', ')}.`);
    return r;
}

/** Comma list of setup labels / ids → setup ids of that scene. Throws on an unknown one. */
async function setupIdsOf(sceneId: string, arg: unknown): Promise<string[]> {
    const a = await actions();
    const cov = a.readSceneCoverage(sceneId);
    if (!cov) throw new Error('This scene has no coverage yet — open it in Coverage first.');
    const want = (Array.isArray(arg) ? arg.map(String) : String(arg ?? '').split(/[,\s]+/)).map((s) => s.trim()).filter(Boolean);
    const names = a.currentShotNames();
    return want.map((w) => {
        const s = cameraByName(cov, w, names);
        if (!s) throw new Error(`There is no camera "${w}" in this scene.`);
        return s.id;
    });
}

export const checkCoverageRules: ADTool = {
    key: 'checkCoverageRules',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'coverage',
    label: 'Check film rules',
    description:
        "Check one scene's coverage against the film rules the app checks: the 180° line (two speakers' singles from " +
        'opposite sides), the 30° rule (two same-size cameras too close in angle, so the picture jumps) and uncovered script ' +
        '(lines no setup films). Returns each finding in plain words with the setups it names; ones the director marked ' +
        '"on purpose" are listed as such. Same as the rule notes drawer on the Coverage page. Free; changes nothing.',
    classification: 'reversible',
    params: [SCENE],
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const out = a.checkCoverage(sceneId);
        if (out.findings.length === 0) return ok('No rule notes: this scene keeps the 180° line, the 30° rule and covers every script line.', { sceneId, findings: [] });
        const lines = out.findings.map((f) => `- ${a.findingText(f, out.labels)}`);
        return ok(`${out.notes || 'No open rule notes'}:\n${lines.join('\n')}`, {
            sceneId,
            findings: out.findings.map((f) => ({ ruleId: f.ruleId, setups: f.setupIds.map((id) => out.labels[id]), setupIds: f.setupIds, onPurpose: f.onPurpose, breakId: f.breakId })),
        });
    }),
};

export const explainFilmRule: ADTool = {
    key: 'explainFilmRule',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'coverage',
    label: 'Explain a film rule',
    description:
        'Read one Film Rules card: the rule in one sentence, why it matters (what the audience feels when it is broken) ' +
        'and how filmmakers break it on purpose. Use these exact words when the director asks about a rule. ' +
        'Same text as the Film Rules cards on the Coverage page. Free; changes nothing.',
    classification: 'reversible',
    params: [RULE],
    run: guard(async (args) => {
        const r = await ruleOf(args.rule);
        return ok(`${r.title}\n${r.rule}\nWhy: ${r.why}\nBreaking it on purpose: ${r.breakIt}`, { id: r.id, title: r.title, rule: r.rule, why: r.why, breakIt: r.breakIt });
    }),
};

export const markCoverageRuleOnPurpose: ADTool = {
    key: 'markCoverageRuleOnPurpose',
    area: 'coverage',
    label: 'Mark a rule break on purpose',
    description:
        'Mark one rule finding (from checkCoverageRules) as broken ON PURPOSE, so its warning goes quiet (shown greyed ' +
        'with "on purpose"). ONLY THE DIRECTOR MARKS: this call marks nothing by itself — it puts a card in front of the director ("Mark 1A\'s warning as on purpose? <reason>" · Mark · Not now) ' +
        'and only their Mark press marks it. Pass the director\'s reason, or the one you propose for them to approve. Name the same setups the finding names. ' +
        'A shot\'s orange warning too: rule "shot frame" (who the first frame holds), "shot size", "shot picture" (its picture is older than the shot), "shot previs" or "shot lengths", setups = that one shot ("1A") = its "On purpose" button; it warns again by itself when what is wrong changes. Same as the "On purpose" button in the rule notes drawer. Free; undoCoverageRuleOnPurpose takes it back.',
    classification: 'reversible', directorOnly: true, precheck: onPurposeReasonMissing, destroys: onPurposeAsk,
    params: [
        SCENE, RULE,
        { id: 'setups', type: 'string', required: true, description: 'The setups the finding names, comma separated ("1B, 1C"). Use "" for uncovered script.' },
        { id: 'reason', type: 'string', required: true, description: "The reason: the director's words, or the one you propose (shown on the director's card)." },
    ],
    run: guard(async (args, ctx) => {
        const a = await actions(); if (!ctx?.card) return fail(ONLY_DIRECTOR_MARKS);
        const sceneId = await sceneIdOf(args.scene); const shot = await shotMarkAsked(args, sceneId, true); if (shot) return shot;
        const r = await ruleOf(args.rule);
        const reason = String(args.reason ?? '').trim();
        if (!reason) return fail('Say why the director breaks this rule on purpose (ask them first).');
        const ids = await setupIdsOf(sceneId, args.setups);
        const saved = a.markOnPurpose(sceneId, r.id, ids, reason, 'director');   // the director's press on the card
        return ok(`Marked "${r.title}" on purpose: ${reason}.`, { sceneId, breakId: saved.id, ruleId: saved.ruleId, setupIds: saved.setupIds });
    }),
};

export const undoCoverageRuleOnPurpose: ADTool = {
    key: 'undoCoverageRuleOnPurpose',
    area: 'coverage',
    label: 'Undo an on-purpose mark',
    description:
        'Undo an "on purpose" mark so that rule warns again. Name the rule and the setups (as checkCoverageRules lists ' +
        'them), or rule "shot frame" / "shot size" / "shot picture" / "shot previs" / "shot lengths" and the one shot. Same as the "Undo" next to "on purpose" in the rule notes drawer. Free.',
    classification: 'reversible',
    params: [
        SCENE, RULE,
        { id: 'setups', type: 'string', required: true, description: 'The setups the mark names, comma separated ("1B, 1C"). Use "" for uncovered script.' },
    ],
    run: guard(async (args) => {
        const a = await actions(), L = await lib();
        const sceneId = await sceneIdOf(args.scene); const shot = await shotMarkAsked(args, sceneId, false); if (shot) return shot;
        const r = await ruleOf(args.rule);
        const ids = await setupIdsOf(sceneId, args.setups);
        const mark = L.findRuleBreak(a.readSceneCoverage(sceneId)!, r.id, ids);
        if (!mark) return fail(`"${r.title}" is not marked on purpose for those setups.`);
        a.clearOnPurpose(sceneId, mark.id);
        return ok(`"${r.title}" warns again.`, { sceneId, ruleId: r.id });
    }),
};

export const describeShotPlacement: ADTool = {
    key: 'describeShotPlacement',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'coverage',
    label: 'Describe where everything is in a shot',
    description:
        "Placement words for ONE camera setup, from the saved floor plan (the same words as the shot list's Placement fold): " +
        'the size, lens and distance, where each character is in frame (left / centre / right third) and which way they face ' +
        '(facing camera, three-quarter, profile, back to camera), who is in the foreground, and which wall or compass side is ' +
        'behind them. Says plainly what is missing (no floor plan, no camera spot, no spot for a character) — never invents a spot. ' +
        'The result also has, per shot on this setup, modelGets = the EXACT Coverage words the picture prompt gets (the same function the ' +
        'render uses) and notSent = the missing-data words that are NOT sent. The picture is the FIRST frame of a moving shot; ' +
        'endFrame = the words of its LAST frame (kept for a later moving-picture step, not sent with the still; empty when nothing moves). ' +
        'To say whether words will reach a picture, quote modelGets only; if it is empty, say nothing from Coverage reaches the picture. ' +
        'Free; changes nothing.',
    classification: 'reversible',
    params: [SCENE, { id: 'setup', type: 'string', required: true, description: 'The camera setup: its label ("1A") or its setup id.' }],
    run: guard(async (args) => {
        const a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const cov = a.readSceneCoverage(sceneId);
        if (!cov) throw new Error('This scene has no coverage yet — open it on the Coverage page (or cover it) first.');
        const want = String(args.setup ?? '').trim();
        const hit = cameraByName(cov, want, a.currentShotNames());
        if (!hit) throw new Error(`There is no camera "${want}" in this scene (it has ${cov.setups.map((s) => s.label).join(', ') || 'none'}).`);
        const p = a.describeShotPlacement(sceneId, hit.id);
        const shots = a.modelWordsOfSetup(sceneId, hit.id);
        // t_6ab5a36b: who the cone SEES (the card's "Sees:" — the cone decides, not a picker) + the lens and its angle
        const L = await lib();
        const sees = a.cameraSeesOf(sceneId, hit.id);
        const lens = `${L.lensName(hit.lens)} (${L.lensAngleLabel(hit.lens)})`;
        const one = shots.length === 1 ? shots[0] : null;
        const sent = shots.length === 0
            ? 'No shot is on this camera, so nothing from Coverage reaches a picture.'
            : shots.map((s) => s.modelGets
                ? `Shot ${s.shot} — the picture prompt gets: "${s.modelGets}"`
                : `Shot ${s.shot} — nothing from Coverage reaches the picture.`).join(' ');
        return ok(`${p.text}\n${L.seesLine(sees)} · Lens: ${lens}.\n${sent}`, {
            sees, lens,
            // modelGets / notSent first: a long `parts` may be cut in the AD's note, these must never be
            modelGets: one ? one.modelGets : shots.map((s) => ({ shot: s.shot, shotId: s.shotId, modelGets: s.modelGets })),
            notSent: one ? one.notSent : shots.map((s) => ({ shot: s.shot, shotId: s.shotId, notSent: s.notSent })),
            // STEP 7: a moving shot's LAST frame (kept for Muybridge, NOT sent with the still)
            endFrame: one ? one.endFrame : shots.map((s) => ({ shot: s.shot, shotId: s.shotId, endFrame: s.endFrame })),
            sceneId, setup: hit.label, parts: p.parts,
        });
    }),
};

/* ─── Background performers (C10) — same functions the Story Bible + floor plan buttons call ─── */

const bgActions = () => import('@/components/coverage/background-actions');
export const GROUP = { id: 'group', type: 'string', required: true, description: 'The background group: its name ("Orchestra") or its id (from readBackgroundCast).' } as const;

export async function groupIdOf(arg: unknown): Promise<string> {
    const b = await bgActions();
    const want = String(arg ?? '').trim();
    const all = b.readBackgroundCast();
    const hit = all.find((g) => g.id === want) ?? all.filter((g) => g.name.toLowerCase() === want.toLowerCase())[0];
    // leftovers-ad 9 (live: 'There is no background group "auto-witch"'): the lookup hands an entry's id — say its NAME.
    const entry = (await import('@/stores/project-store')).useProjectStore.getState().project?.bibleEntities.find((e) => e.id === want);
    if (!hit) throw new Error(`${entry ? `${entry.name} is not a background group` : `There is no background group "${want}"`} (the Story Bible's background groups: ${all.map((g) => g.name).join(', ') || 'none'}).`);
    return hit.id;
}

async function seatIdOf(groupId: string, arg: unknown): Promise<string> {
    const b = await bgActions();
    const g = b.readBackgroundCast().find((x) => x.id === groupId)!;
    const want = String(arg ?? '').trim();
    const hit = g.seats.find((s) => s.id === want) ?? g.seats.find((s) => s.label.toLowerCase() === want.toLowerCase());
    if (!hit) throw new Error(`${g.name} has no seat "${want}" (seat ids look like "violins-r2-s3").`);
    return hit.id;
}

/** "3.5, 2" → { x: 3.5, y: 2 } (metres on the floor plan). */
function pointOf(arg: unknown, what: string): { x: number; y: number } {
    const m = String(arg ?? '').match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (!m) throw new Error(`Give the ${what} as "x, y" in metres (e.g. "2, 4.5").`);
    return { x: Number(m[1]), y: Number(m[2]) };
}

const groupLine = (g: { name: string; headcount: number; look: string; seats: unknown[]; featuredCount: number }) =>
    `${g.name}: ${g.headcount} people${g.look ? ` (${g.look})` : ''}, ${g.seats.length} seat(s), ${g.featuredCount} featured`;

export const readBackgroundCast: ADTool = {
    key: 'readBackgroundCast',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'bible',
    label: 'Read the background groups',
    description: 'List the Story Bible\'s background groups (extras: an orchestra, an audience): how many people, their look, every seat (id + label) and who is featured from which seat. Free; changes nothing.',
    classification: 'reversible',
    params: [],
    run: guard(async () => {
        const b = await bgActions();
        const all = b.readBackgroundCast();
        if (!all.length) return ok('There are no background groups in the Story Bible.', { groups: [] });
        return ok(all.map(groupLine).join('\n'), { groups: all });
    }),
};

export const createBackgroundGroup: ADTool = {
    key: 'createBackgroundGroup',
    area: 'bible',
    label: 'Add a background group',
    description: 'Add a background group to the Story Bible (extras who are never featured on their own): a name, how many people, and their look in plain words (ages, wardrobe, era). Same as "Add group" in the Story Bible\'s Background section.',
    classification: 'reversible',
    params: [
        { id: 'name', type: 'string', required: true, description: 'Group name, e.g. "Concert audience".' },
        { id: 'headcount', type: 'number', required: true, description: 'How many people.' },
        { id: 'look', type: 'string', required: false, description: 'Plain words: ages, wardrobe, era.' },
    ],
    run: guard(async (args) => {
        const b = await bgActions();
        const g = b.createGroup({ name: String(args.name ?? ''), headcount: Number(args.headcount), look: String(args.look ?? '') });
        return ok(`Added ${groupLine(g)}.`, { group: g });
    }),
};

export const addBackgroundSeats: ADTool = {
    key: 'addBackgroundSeats',
    area: 'bible',
    label: 'Add seats to a background group',
    description: 'Add rows of seats for one section of a background group ("Violins", 2 rows of 8). Seat ids are stable ("violins-r2-s3"); seats already there are kept exactly as they are. Same as "Add seats" in the Background section.',
    classification: 'reversible',
    params: [
        GROUP,
        { id: 'section', type: 'string', required: true, description: 'Section name, e.g. "Violins" or "Stalls".' },
        { id: 'rows', type: 'number', required: true, description: 'How many rows.' },
        { id: 'perRow', type: 'number', required: true, description: 'Seats in each row.' },
        { id: 'firstRow', type: 'number', required: false, description: 'Number of the first row (default 1).' },
    ],
    run: guard(async (args) => {
        const b = await bgActions();
        const groupId = await groupIdOf(args.group);
        const r = b.addSeatsToGroup({
            groupId, section: String(args.section ?? ''), rows: Number(args.rows), perRow: Number(args.perRow),
            ...(args.firstRow !== undefined ? { firstRow: Number(args.firstRow) } : {}),
        });
        return ok(`${r.added.length} new seat(s). ${groupLine(r.group)}.`, { groupId, added: r.added });
    }),
};

export const featureFromGroup: ADTool = {
    key: 'featureFromGroup',
    area: 'bible',
    label: 'Feature one person from a background group',
    description: 'Promote one seat of a background group to a featured performer: a new Story Bible character (name + optional prop, e.g. "violin") linked to that seat. The seat stays in the group, marked featured; nobody else changes. Same as the "Feature" button on a seat.',
    classification: 'reversible',
    params: [
        GROUP,
        { id: 'seat', type: 'string', required: true, description: 'The seat id ("violins-r2-s3") or label ("Violins, row 2, seat 3").' },
        { id: 'name', type: 'string', required: true, description: 'Name of the featured performer.' },
        { id: 'prop', type: 'string', required: false, description: 'What they carry, plain words ("violin").' },
    ],
    run: guard(async (args) => {
        const b = await bgActions();
        const groupId = await groupIdOf(args.group);
        const seatId = await seatIdOf(groupId, args.seat);
        const c = b.featureSeat({ groupId, seatId, name: String(args.name ?? ''), ...(args.prop ? { prop: String(args.prop) } : {}) });
        const seat = b.readBackgroundCast().find((g) => g.id === groupId)!.seats.find((s) => s.id === seatId)!;
        return ok(`${c.name} is featured from ${seat.label}${c.prop ? ` with a ${c.prop}` : ''}.`, { characterId: c.id, groupId, seatId });
    }),
};

export const unfeatureToGroup: ADTool = {
    key: 'unfeatureToGroup',
    area: 'bible',
    label: 'Put a featured person back in the group',
    description: 'Undo "Feature": the seat becomes a plain seat again. The character keeps their Story Bible card (look, prop, picture) — only the link to the seat goes. Same as "Back to group" in the Background section.',
    classification: 'reversible',
    params: [{ id: 'character', type: 'string', required: true, description: 'The featured character: name or Bible id.' }],
    run: guard(async (args) => {
        const b = await bgActions();
        const want = String(args.character ?? '').trim();
        const linked = b.readBackgroundCast().flatMap((g) => g.seats.flatMap((s) => (s.featured ? [s.featured] : [])));
        const hit = linked.find((f) => f.id === want) ?? linked.find((f) => f.name.toLowerCase() === want.toLowerCase());
        if (!hit) throw new Error(`"${want}" is not featured from any background group.`);
        const c = b.unfeature(hit.id);
        return ok(`${c.name} is back in the group; their Story Bible card is kept.`, { characterId: c.id });
    }),
};

/* ─── C12: the casting step (same functions as the Story Bible buttons) ─── */

/** "violins-r1" or "Violins, row 1" → the section id (exact match only, never a guess). */
async function sectionIdOf(groupId: string, arg: unknown): Promise<string> {
    const b = await bgActions();
    const g = b.readBackgroundCast().find((x) => x.id === groupId)!;
    const want = String(arg ?? '').trim().toLowerCase();
    const hit = g.sections.find((s) => s.id === want) ?? g.sections.find((s) => s.label.toLowerCase() === want);
    if (!hit) throw new Error(`${g.name} has no section "${String(arg ?? '')}". Sections: ${g.sections.map((s) => s.label).join('; ') || 'none yet (add seats first)'}.`);
    return hit.id;
}

export const breakApartGroupSection: ADTool = {
    key: 'breakApartGroupSection',
    area: 'bible',
    label: 'Break apart one section of a background group',
    description: 'Casting step: give every seat in ONE section (e.g. "Violins, row 1") its own person card with a look (from the group look + the seat; editable). Only that section changes; seats that already have a card keep it. One section at a time, never the whole group. Same as the "Break apart" button on a section in the Story Bible.',
    classification: 'reversible',
    params: [
        GROUP,
        { id: 'section', type: 'string', required: true, description: 'The section: label ("Violins, row 1") or id ("violins-r1").' },
    ],
    run: guard(async (args) => {
        const b = await bgActions();
        const groupId = await groupIdOf(args.group);
        const sectionId = await sectionIdOf(groupId, args.section);
        const r = b.breakApartSection({ groupId, sectionId });
        const g = b.readBackgroundCast().find((x) => x.id === groupId)!;
        return ok(`${r.section.label} of ${g.name} is broken apart: ${r.made.length} new person card(s).`, { groupId, sectionId, seatIds: r.section.seatIds });
    }),
};

export const setBackgroundSeatLook: ADTool = {
    key: 'setBackgroundSeatLook',
    area: 'bible',
    label: 'Change the look of one background person',
    description: 'Set the look (plain words: face, hair, age, clothes) on one person card in a background group. The seat must be broken apart first. Same as editing the look on the person card in the Story Bible.',
    classification: 'reversible',
    params: [
        GROUP,
        { id: 'seat', type: 'string', required: true, description: 'The seat id ("violins-r2-s3") or label ("Violins, row 2, seat 3").' },
        { id: 'look', type: 'string', required: true, description: 'How this person looks, plain words.' },
    ],
    run: guard(async (args) => {
        const b = await bgActions();
        const groupId = await groupIdOf(args.group);
        const seatId = await seatIdOf(groupId, args.seat);
        const s = b.setSeatLook({ groupId, seatId, look: String(args.look ?? '') });
        return ok(`${s.label} now looks like: ${s.card?.look}`, { groupId, seatId });
    }),
};

export const featureFromPersonCard: ADTool = {
    key: 'featureFromPersonCard',
    area: 'bible',
    label: 'Feature a background person from their card',
    description: 'Feature one broken-apart person: a new Story Bible character linked to that seat that keeps the card\'s look and picture. The group stays the background behind them. Same as "Feature" on a person card.',
    classification: 'reversible',
    params: [
        GROUP,
        { id: 'seat', type: 'string', required: true, description: 'The seat id ("violins-r2-s3") or label ("Violins, row 2, seat 3").' },
        { id: 'name', type: 'string', required: true, description: 'Name of the featured performer.' },
        { id: 'prop', type: 'string', required: false, description: 'What they carry, plain words ("violin").' },
    ],
    run: guard(async (args) => {
        const b = await bgActions();
        const groupId = await groupIdOf(args.group);
        const seatId = await seatIdOf(groupId, args.seat);
        const c = b.featureFromCard({ groupId, seatId, name: String(args.name ?? ''), ...(args.prop ? { prop: String(args.prop) } : {}) });
        const seat = b.readBackgroundCast().find((g) => g.id === groupId)!.seats.find((s) => s.id === seatId)!;
        return ok(`${c.name} is featured from ${seat.label}, keeping the card's look${c.media?.imageRef ? ' and picture' : ''}.`, { characterId: c.id, groupId, seatId });
    }),
};

export const makeBackgroundSeatPicture: ADTool = {
    key: 'makeBackgroundSeatPicture',
    area: 'bible',
    label: 'Make the picture for one background person',
    description: 'Make ONE person card\'s picture with the Story Bible picture maker (uses the user\'s picture key; costs one picture). The seat must be broken apart first. Never loop this over a whole group. Same as the "Picture" button on a person card.',
    classification: 'costly',
    params: [
        GROUP,
        { id: 'seat', type: 'string', required: true, description: 'The seat id ("violins-r2-s3") or label ("Violins, row 2, seat 3").' },
        { id: 'note', type: 'string', required: false, description: 'Optional director\'s note for the picture.' },
        ENGINE_PARAM,
    ],
    run: guard(async (args) => {
        const b = await bgActions();
        const groupId = await groupIdOf(args.group);
        const seatId = await seatIdOf(groupId, args.seat);
        const s = await b.makeSeatPicture({ groupId, seatId, ...(args.note ? { note: String(args.note) } : {}), ...(args.engine ? { engine: String(args.engine) } : {}) });
        return ok(`Made the picture for ${s.label}.`, { groupId, seatId });
    }),
};

/* A Story Bible location by name or id (the 4 side tools were retired in t_673ac818). */
const LOCATION = { id: 'location', type: 'string', required: true, description: 'The Story Bible location: its name ("Concert Hall") or its id.' } as const;
/* t_b58d8805: a location's 3D set (World Labs) — the SAME buildLocationSet as the "Build 3D set" line in the Bible. */
const setActions = () => import('@/components/coverage/location-set-actions');

export const readLocationSet3D: ADTool = {
    key: 'readLocationSet3D',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'bible',
    label: "Read a location's 3D set",
    description: "Read one Story Bible location's 3D set: building / ready / failed, and what a build sends (\"Sends: Main picture + description\"). Changes nothing.",
    classification: 'reversible',
    params: [LOCATION],
    run: guard(async (args) => {
        const a = await setActions();
        const v = a.readLocationSet((await setActions()).locationIdOf(args.location));
        const status = v.status || 'no 3D set yet';
        return ok(`${v.name}: ${status}.${v.sends ? ` ${v.sends}.` : ` ${v.missing ?? ''}`}${v.set?.worldUrl && v.set.status === 'ready' ? ` Open in Marble: ${v.set.worldUrl}` : ''}`, { locationId: v.locationId, set: v.set, sends: v.sends });
    }),
};

export const buildLocationSet3D: ADTool = {
    key: 'buildLocationSet3D',
    area: 'bible',
    label: "Build a location's 3D set",
    description: "Build the 3D set of a Story Bible location with World Labs, from its Main picture plus a short room description taken from the location's card. A location's look is set by ONE thing: pick its Main picture, then build its 3D set — every shot background and the floor plan come from that set (there are no side or wall pictures any more). "
        + "Same as the Build 3D set button under the location's main picture. Runs in the background (about 6 minutes) and saves the set to the Bin; "
        + "a build already under way is only reported, never started twice. A fresh build costs World Labs credits; finishing a saved build is free. "
        + "A ready set is rebuilt only with rebuild=true — ask the director first.",
    classification: 'costly',
    params: [LOCATION, { id: 'rebuild', type: 'boolean', required: false, description: 'true = replace a ready 3D set with a new build (costs credits; ask first).' }],
    run: guard(async (args) => {
        const a = await setActions();
        const locationId = (await setActions()).locationIdOf(args.location);
        const before = a.readLocationSet(locationId);
        const wasRunning = before.running;
        const v = await a.buildLocationSet({ locationId, rebuild: args.rebuild === true });
        if (wasRunning) return ok(`${v.name}: ${v.status} Nothing new was started.`, { locationId, set: v.set });
        if (v.set?.status !== 'building' || !v.set.operationId) return fail(`${v.name}: the 3D set did not start (${v.status || 'no status saved'}).`);
        return ok(`Started the 3D set of ${v.name} (${before.sends.replace(/^Sends: /, 'from ') || 'resuming the saved build'}). It builds in the background, about 6 minutes; the bell says when it is ready.`, { locationId, set: v.set });
    }),
};

/* t_3611f197: open a Story Bible card's page — the SAME openCard (bible-view-store) a double-click on the card calls. */
const CARD_WORDS = { character: 'person', location: 'location', object: 'prop' } as const;

export const openBibleCard: ADTool = {
    key: 'openBibleCard',
    area: 'bible',
    label: 'Open a Story Bible card',
    description: "Open one Story Bible card's page (a person, a location or a prop) so the director sees it — the same as double-clicking the card. "
        + 'Goes to the Story Bible. Free; changes nothing in the story. Say the card by its name ("Rosie\'s Diner") or its id.',
    classification: 'reversible',
    params: [{ id: 'card', type: 'string', required: true, description: 'The card: its name as it is in the Story Bible, or its id.' }],
    run: guard(async (args) => {
        const { useProjectStore } = await import('@/stores/project-store');
        const { useBibleViewStore } = await import('@/stores/bible-view-store');
        const want = String(args.card ?? '').trim();
        if (!want) return fail('Which card? Say its name as it is in the Story Bible.');
        const all = (useProjectStore.getState().project?.bibleEntities ?? []).filter((e) => e.type === 'character' || e.type === 'location' || e.type === 'object');
        let hit = all.find((e) => e.id === want);
        if (!hit) {
            const named = all.filter((e) => e.name.trim().toLowerCase() === want.toLowerCase());
            if (named.length > 1) return fail(`More than one card is called "${want}": ${named.map((e) => `${e.name} (${CARD_WORDS[e.type as keyof typeof CARD_WORDS]}, ${e.id})`).join(', ')}. Say which by its id.`);
            hit = named[0];
        }
        if (!hit) {
            // A location may be said without INT./EXT. — the SAME match the location tools use (locationIdOf).
            // Its "no such location" is replaced by the louder all-cards message below; "more than one" is passed on.
            try {
                const id = (await setActions()).locationIdOf(want);
                hit = all.find((e) => e.id === id);
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                if (/More than one/.test(msg)) return fail(msg);
            }
        }
        if (!hit) return fail(`There is no card "${want}" in the Story Bible.${all.length ? ` Cards: ${all.map((e) => e.name).join(', ')}.` : ''}`);
        useBibleViewStore.getState().openCard(hit.id);
        const now = useBibleViewStore.getState().openCardId;
        if (now !== hit.id) return fail(`I could not open ${hit.name}: the Story Bible still shows ${now ? 'another card' : 'no card'} open.`);
        // A full-page jump to /bible (the live test bridge reloads) starts a fresh store: hand the card over the SAME
        // one-shot door the storyboard's "Open card ↗" uses, which BibleStudio reads (and clears) on mount. Only when
        // the Bible is not already on screen — there it is open already and a leftover hand-off would reopen it later.
        let handOff = '';
        if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/bible')) {
            try { window.sessionStorage.setItem('st-open-bible-card', JSON.stringify({ id: hit.id, type: hit.type })); }
            catch (err) { handOff = ` (If the page reloads, double-click ${hit.name} yourself: ${err instanceof Error ? err.message : String(err)}.)`; }
        }
        return ok(`Opening ${hit.name} (${CARD_WORDS[hit.type as keyof typeof CARD_WORDS]}) in the Story Bible.${handOff}`, { navigateTo: '/bible', id: hit.id, type: hit.type });
    }),
};

/* t_fecded87 → t_673ac818: the shot's background RENDERED from the location's 3D set (background-crop-actions — same as the shot card). */
const cropActions = () => import('@/components/coverage/background-crop-actions');
const CROP_FRAME = { id: 'frame', type: 'enum', options: ['start', 'end'], required: false, description: 'The shot\'s first frame (start, default) or last frame (end) — they differ when the camera moves.' } as const;

export const readShotBackgroundCrop: ADTool = {
    key: 'readShotBackgroundCrop',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'storyboard',
    label: 'Say what background a shot sees',
    description: 'The background behind the subject for a shot\'s first or last frame: the location\'s 3D set seen through the shot\'s camera ("3D set view (35mm)"), and whether that picture is made. Says plainly when the location has no 3D set yet (then: pick the location\'s Main picture, then buildLocationSet3D) or when the scene\'s floor plan is not the set\'s room (pickRoom room="From the 3D set"). Free; changes nothing.',
    classification: 'reversible',
    params: [SCENE, { id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list name ("4C") or line id.' }, CROP_FRAME],
    run: guard(async (args) => {
        const d = await dance();
        const c = await cropActions();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
        const v = c.readShotBackgroundCrop(sceneId, lineId, args.frame ?? 'start');
        const status = v.crop.missing.length ? ` ${v.crop.missing.join(' ')}` : v.made ? ' The picture is made.' : ' The picture is not made yet.';
        const clean = v.cleanNote ? ` ${v.cleanNote}` : '';
        return ok(`Behind the subject: ${v.words}.${status}${clean}`, { sceneId, lineId, frame: v.crop.frame, from: v.crop.from, missing: v.crop.missing, mediaKey: v.made?.mediaKey ?? null, cleaned: v.made?.cleaned === true, ...(v.cleanNote ? { cleanNote: v.cleanNote } : {}) });
    }),
};

export const makeShotBackgroundCrop: ADTool = {
    key: 'makeShotBackgroundCrop',
    area: 'storyboard',
    label: 'Make the background a shot sees',
    description: 'Render the location\'s 3D set through the shot\'s camera (place, lens, angle) into one picture, then clean it with ONE picture-model pass (signs and menus become real words, scan damage repaired; the layout stays) and keep it with the shot (first or last frame). The view is free; the clean pass is one picture on the user\'s own key. Made again only when the camera, lens or set change — or with fresh=true (also cleans again). If the clean pass fails, the raw 3D set view is kept and the result says "Clean-up didn\'t run: …" — tell the director. Same as "Make background crop" on the shot card. Refuses when the location has no 3D set yet (pick its Main picture, then buildLocationSet3D), when the scene\'s floor plan is not the set\'s room (pickRoom room="From the 3D set"), or when the view comes out blank (3D graphics off in the browser — nothing is saved; say so, do not move the camera to force it).',
    classification: 'reversible',
    // AD-P1: a 3D set view that never comes back (live: Maya 1B, 4–5 min) is said loudly at 2 min, never a spinner.
    waitLimitMs: 120_000,
    params: [SCENE, { id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list name ("4C") or line id.' }, CROP_FRAME,
        { id: 'fresh', type: 'boolean', required: false, description: 'true = the director asked to remake / redo it: render again and replace the saved picture even though the camera did not move.' }],
    run: guard(async (args) => {
        const d = await dance();
        const c = await cropActions();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
        const v = await c.makeShotBackgroundCrop(sceneId, lineId, args.frame ?? 'start', undefined, { fresh: args.fresh === true });
        const clean = v.cleanNote ? ` ${v.cleanNote}` : '';
        return ok(`${v.reused ? 'Already made' : 'Rendered'} — the background is ${v.words}.${clean}`, { sceneId, lineId, frame: v.crop.frame, from: v.crop.from, mediaKey: v.made?.mediaKey ?? null, reused: v.reused, cleaned: v.made?.cleaned === true, ...(v.cleanNote ? { cleanNote: v.cleanNote } : {}) });
    }),
};

export const placeGroupOnFloorPlan: ADTool = {
    key: 'placeGroupOnFloorPlan',
    area: 'coverage',
    label: 'Place a background group on the floor plan',
    description: 'Draw a background group as a shaded area on one scene\'s floor plan (one area per group per scene; placing it again moves the area to the new corners — nothing else changes). No corners = the far half of the room. Same as "Place area" on the floor plan.',
    classification: 'reversible',
    params: [
        SCENE, GROUP,
        { id: 'corners', type: 'string', required: false, description: 'Optional corners in metres, "x,y; x,y; x,y" (3 or more).' },
    ],
    run: guard(async (args) => {
        const b = await bgActions();
        const sceneId = await sceneIdOf(args.scene);
        const groupId = await groupIdOf(args.group);
        const raw = String(args.corners ?? '').trim();
        const pts = raw ? raw.split(';').map((s, i) => pointOf(s, `corner ${i + 1}`)) : undefined;
        const area = b.placeGroupArea(sceneId, groupId, pts);
        const name = b.readBackgroundCast().find((g) => g.id === groupId)!.name;
        const where = await planWordsOf(sceneId);
        return ok(`${name} is on the floor plan: ${where.area(area.points)}.`, { sceneId, groupId, area });
    }),
};

/** C11: the scene's plan + room noun, for describing areas / walks in FILM words (never coordinates). */
async function planWordsOf(sceneId: string) {
    const a = await actions(), L = await lib();
    const cov = a.readSceneCoverage(sceneId);
    if (!cov) throw new Error('This scene has no floor plan yet.');
    const plan = cov.floorPlan;
    const heading = a.currentSceneScripts().find((s) => s.sceneId === sceneId)?.heading;
    const place = L.placeNounOf(plan, heading);
    return {
        area: (pts: readonly { x: number; y: number }[]) => L.areaWords(plan, pts, place),
        path: (s: { x: number; y: number }, e: { x: number; y: number }) => L.pathWords(plan, s, e, place),
        /** C16b: one spot in words ("by the West side", "the middle of the hall") — never numbers to the director. */
        spot: (p: { x: number; y: number }) => L.spotWords(plan, p, place),
        /** "by the West side" / "in the middle of the hall" — reads after "stands". */
        at: (p: { x: number; y: number }) => { const w = L.spotWords(plan, p, place); return w.startsWith('by ') ? w : `in ${w}`; },
    };
}

export const addGroupWalkPath: ADTool = {
    key: 'addGroupWalkPath',
    area: 'coverage',
    label: 'Add a walk-through for a background group',
    description: 'Add a walk-through path for a background group on one scene\'s floor plan: from a start spot to an end spot (metres), optionally tied to the script line (id) during which they cross. Same as "Add walk" on the floor plan.',
    classification: 'reversible',
    params: [
        SCENE, GROUP,
        { id: 'start', type: 'string', required: false, description: 'Start spot "x, y" in metres (missing = across the near third of the room, with the end).' },
        { id: 'end', type: 'string', required: false, description: 'End spot "x, y" in metres.' },
        { id: 'lineId', type: 'string', required: false, description: 'The screenplay line id during which they cross.' },
    ],
    run: guard(async (args) => {
        const b = await bgActions();
        const sceneId = await sceneIdOf(args.scene);
        const groupId = await groupIdOf(args.group);
        const lineId = String(args.lineId ?? '').trim();
        if (lineId) {
            const a = await actions();
            if (!a.sceneScriptOf(sceneId).lines.some((l) => l.id === lineId)) throw new Error(`There is no script line "${lineId}" in this scene.`);
        }
        const hasStart = String(args.start ?? '').trim() !== '', hasEnd = String(args.end ?? '').trim() !== '';
        if (hasStart !== hasEnd) throw new Error('Give both the start and the end spot, or neither (then it crosses the near third of the room).');
        const spots = hasStart ? { start: pointOf(args.start, 'start'), end: pointOf(args.end, 'end') } : {};
        const p = b.addGroupWalkPath(sceneId, { groupId, ...spots, ...(lineId ? { lineId } : {}) });
        const where = await planWordsOf(sceneId);
        return ok(`Walk-through saved: ${where.path(p.start, p.end)}${p.lineId ? ', during the chosen script line' : ''}.`, { sceneId, path: p });
    }),
};

/** C15 §6: the camera card's twin door — set a shot's size / in frame / angle / move / lens / aperture.
 *  Calls setShotCamera (components/coverage/camera-actions.ts), the SAME function the card's clicks call. */
export const setShotCamera: ADTool = {
    key: 'setShotCamera',
    area: 'coverage',
    label: 'Change a shot\'s camera',
    description: 'Change the camera of one shot in the shot list (Write or Coverage) — the same as clicking its camera card. ' +
        'Give the shot (setup label like "4C", shot-list number, or shot id) and any of: size, inFrame, angle, move, lens, aperture. ' +
        'Example: "make 4C a full shot" → shot 4C, size Full. Size: a shot placed in Blocking gets its size from lens + distance — ' +
        'giving a size moves its camera along its aim (as setCoverageLineSize); a shot not in Blocking just keeps the size given. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [
        { id: 'shot', type: 'string', required: true, description: 'The shot: setup label ("4C"), shot-list number, or shot id.' },
        { id: 'size', type: 'enum', options: SIZE_OPTIONS, required: false, description: 'The shot size.' },
        { id: 'inFrame', type: 'enum', options: ['Single', 'Two-shot', 'Over the shoulder', 'Group'], required: false, description: 'Who is in frame.' },
        { id: 'angle', type: 'string', required: false, description: 'Eye level, High, Low, Dutch, Overhead or Worm\'s-eye.' },
        { id: 'move', type: 'string', required: false, description: 'Static, Pan, Tilt, Push in, Pull out, Dolly left, Dolly right, Track (follow subject), Crane up, Crane down, Arc (orbit), Handheld or Zoom. In Coverage a travelling move puts a ghost end camera on the blocking diagram for the director to drag.' },
        { id: 'lens', type: 'string', required: false, description: 'Lens in mm, 35 mm film names: 18 ultra-wide, 24 wide, 28 wide, 35 wide-normal, 50 normal, 85 portrait, 135 telephoto, 200 long telephoto (14 still accepted). Writes the shot list\'s lens; the cone follows. Never changes the saved size (lens and size are separate).' },
        { id: 'aperture', type: 'string', required: false, description: 'f/1.2, f/1.4, f/2, f/2.8, f/4, f/5.6, f/8, f/11 or f/16.' },
    ],
    run: guard(async (args) => {
        const c = await import('@/components/coverage/camera-actions'), L = await lib(), a = await actions();
        const shot = c.findShot(String(args.shot ?? ''));
        const picks: Record<string, string> = {};
        for (const k of ['size', 'inFrame', 'angle', 'move', 'lens', 'aperture'] as const) {
            const v = String(args[k] ?? '').trim();
            if (v) picks[k] = v;
        }
        // t_bf38c5aa: in Blocking the size comes from lens + distance — the camera walks to it (after the lens)
        const sizeWord = picks.size;
        const blocked = sizeWord !== undefined && a.shotSizeOf(shot.id) !== null;
        if (blocked) delete picks.size;
        let after = Object.keys(picks).length ? c.setShotCamera(shot.id, picks) : shot;
        if (blocked) {
            const got = a.sizeShotByDistance(shot.id, await framingWord(sizeWord));
            after = c.findShot(shot.id);
            return ok(`That shot is now ${got.words}; it reads as: ${L.readsAs(after)}.`, { shotId: after.id, size: after.shotFraming, distanceM: got.now.distanceM });
        }
        return ok(`That shot now reads as: ${L.readsAs(after)}.`, { shotId: after.id, size: after.shotFraming });
    }),
};

/* ─── STEP 2 items 7–8: delete / duplicate a shot (shot-row-actions.ts — the SAME functions as the row ×, the
   Delete key and the row's right-click menu) ─── */

export const deleteShot: ADTool = {
    key: 'deleteShot',
    area: 'coverage',
    label: 'Delete a shot',
    description: 'Delete one shot from the shot list (Write or Coverage) — the same as its × button, the Delete key or ' +
        'right-click → Delete. Its line in the script margin goes too. Asks the director first; Ctrl+Z brings it back.',
    classification: 'reversible',
    params: [{ id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list name ("1T") or shot id.' }],
    destroys: (args) => `Delete shot ${String(args.shot ?? '')}?`,
    run: guard(async (args) => {
        const c = await import('@/components/coverage/camera-actions');
        const s = await import('@/components/coverage/shot-row-actions');
        const a = await actions();
        const shot = c.findShot(String(args.shot ?? ''));
        const before = a.currentShotNames();
        const r = s.deleteShot(shot.id);
        // Shot names are their place in the list, so the ones after it move up. Say so, by id, so the next step never
        // hits the wrong shot with an old name (Maya test: "delete 1C" after 1B went deleted the old 1D).
        const after = a.currentShotNames();
        const moved = [...after].filter(([id, n]) => before.get(id) && before.get(id) !== n).map(([id, n]) => `${before.get(id)} is now ${n}`);
        return ok(`Shot ${r.name} is deleted${r.linesRemoved ? ' (and its line in the margin)' : ''}. Ctrl+Z brings it back.` +
            (moved.length ? ` NAMES MOVED UP — use the new names from now on: ${moved.join(', ')}.` : ''), { shotId: shot.id, renamed: Object.fromEntries([...after].filter(([id, n]) => before.get(id) !== n).map(([id, n]) => [before.get(id), n])) });
    }),
};

export const duplicateShot: ADTool = {
    key: 'duplicateShot',
    area: 'coverage',
    label: 'Duplicate a shot',
    description: 'Copy one shot right after itself (same words, camera and script words; no picture) — the same as ' +
        'right-click → Duplicate on its row. forWhatCameraSees=true = "Split into a new shot" (the orange line): the shot stays as written, the copy is for who its camera sees, then offer to reframe the original. atTheMove=true = "Split at the move": the shot becomes a still on where its camera move starts, the copy a still on where it ends. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [{ id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list name ("1C") or shot id.' }, { id: 'forWhatCameraSees', type: 'boolean', required: false, description: 'true = split when the words and the first frame disagree.' }, { id: 'atTheMove', type: 'boolean', required: false, description: 'true = split a moving shot that starts and ends on different people into two stills.' }],
    run: guard(async (args) => {
        const c = await import('@/components/coverage/camera-actions');
        const s = await import('@/components/coverage/shot-row-actions');
        const shot = c.findShot(String(args.shot ?? '')); const split = await splitAsked(args, shot.id); if (split) return split;
        const copy = s.duplicateShot(shot.id);
        return ok(`Shot ${s.shotName(shot.id)} is copied as ${s.shotName(copy.id)}, right after it.`, { shotId: copy.id });
    }),
};

/* ─── C16: the Blocking split — the dance, shot by shot (dance-actions.ts, SAME functions as the diagram) ─── */

const dance = () => import('@/components/coverage/dance-actions');
const PATH_PARAM = { id: 'path', type: 'enum', options: ['straight', 'curve', 'circle', 'zigzag', 'turn'], required: false, description: 'Path shape: straight (default), curve, circle (around), zigzag, turn (in place).' } as const;

export const moveCameraDuringShot: ADTool = {
    key: 'moveCameraDuringShot',
    area: 'coverage',
    label: 'Move the camera during a shot',
    description: 'Give one shot a camera move. TWO ways: (1) a crew move in `move` ("push in", "pan left", "dolly left to right", ' +
        '"arc counter-clockwise", "crane up", "tilt down") with NO `to` — it starts where the camera is now, no question asked ' +
        '("push in from where it is now"); the direction you say is the way it goes. (2) START → END places with `to`: a character, ' +
        'a background group ("the front row"), a piece of the room ("the podium"), a light, "the front"/"the back"/"the middle", or "x,y" metres. ' +
        'Example: "make 4C push in from the front row to the podium" → shot 4C, from "front row", to "podium". ' +
        '"From where it is (now)" or no `from` = the camera starts on its own spot. ' +
        'The blocking diagram shows the path with an arrowhead. Free and reversible (Ctrl+Z). Tell the director the places and the way in words, never numbers.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list name ("4C") or line id.' },
        { id: 'move', type: 'string', required: false, description: 'A crew move with its way: "push in", "pull out", "pan left", "tilt down", "dolly right", "track", "crane up", "arc clockwise". Without `to` it starts where the camera is now.' },
        { id: 'from', type: 'string', required: false, description: 'Where the camera starts (a place in words). Leave out, or say "where it is now", for its current spot.' },
        { id: 'to', type: 'string', required: false, description: 'Where it goes (a place in words). It stops short of a person or piece and looks at it. Leave out with `move`.' },
        PATH_PARAM,
    ],
    run: guard(async (args) => {
        const d = await dance();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
        const to = String(args.to ?? '').trim();
        const move = String(args.move ?? '').trim();
        if (!to) {
            if (!move) throw new Error('Say the move ("push in", "pan left") or where the camera goes.');
            const c = await import('@/components/coverage/camera-actions');
            const r = c.setShotMoveFromHere(sceneId, lineId, move);
            return ok(`Done — it starts where the camera is now. Model gets: ${d.modelGetsOf(sceneId, lineId)}`, { sceneId, lineId, term: r.term, direction: r.direction });
        }
        const path = String(args.path ?? '').trim() || 'straight';
        const r = d.moveCameraBetween(sceneId, lineId, String(args.from ?? ''), to, path as never);
        return ok(`The camera now moves from ${r.from} to ${r.to} (${path}). Model gets: ${d.modelGetsOf(sceneId, lineId)}`, { sceneId, lineId, move: r.move });
    }),
};

export const flipCameraMove: ADTool = {
    key: 'flipCameraMove',
    area: 'coverage',
    label: 'Flip a camera move',
    description: 'The same camera move the other way — pan left ⇄ right, push in ⇄ pull out, dolly left ⇄ right, arc clockwise ⇄ ' +
        'counter-clockwise, crane / tilt up ⇄ down. The start stays. Same as the Flip button on the blocking diagram. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [SCENE, { id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list name ("4C") or line id.' }],
    run: guard(async (args) => {
        const d = await dance();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
        const r = d.flipShotCameraMove(sceneId, lineId);
        return ok(`Flipped — the camera now ${r.words}. Model gets: ${d.modelGetsOf(sceneId, lineId)}`, { sceneId, lineId, direction: r.direction });
    }),
};

export const stopCameraMove: ADTool = {
    key: 'stopCameraMove',
    area: 'coverage',
    label: 'Keep the camera still in a shot',
    description: 'Take away a shot\'s camera move so the camera stays still at its start — the same as picking "Still" on the Path in Blocking. Camera links are KEPT (a shot linked after it still starts where this camera stands). Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [SCENE, { id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list name ("4C") or line id.' }],
    run: guard(async (args) => {
        const d = await dance(), a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
        const L = await lib(), cov0 = a.readSceneCoverage(sceneId);
        if (!cov0?.cameraMoves?.[lineId] || L.holdsStill(L.cameraMoveOf(cov0, lineId))) throw new Error('That shot\'s camera does not move — it is already still.');
        d.clearShotCameraMove(sceneId, lineId);
        return ok('The camera stays still in that shot; every camera link is kept.', { sceneId, lineId });
    }),
};


export const chainCameraMoves: ADTool = {
    key: 'chainCameraMoves',
    area: 'coverage',
    label: 'Link (or unlink) two named shots\' cameras',
    description: 'Link or unlink a NAMED pair of shots. "Link 1C to 1B" → from=1B, to=1C: 1C\'s camera starts where 1B\'s camera move ends ' +
        '(one longer move). "Unlink 1C" / "take 1C\'s link off" / "break the link into 1C" → to=1C, unlink=true: 1C\'s camera goes back to what it ' +
        'was before the link (the SAME action as the camera card\'s "Starts: —" and the diagram\'s Unlink); nothing else changes and no link is made. ' +
        'Use THIS tool whenever the director names the shots; linkShotToNextShot only when they say "the next shot". Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'from', type: 'string', required: false, description: 'The shot whose move ends first (setup label or line id). Needed to link; optional to unlink (when given, the link must come from it).' },
        { id: 'to', type: 'string', required: true, description: 'The shot that starts where "from" ends — the shot whose link is made or taken off (setup label or line id).' },
        { id: 'unlink', type: 'boolean', required: false, description: 'true = take the link into "to" off. Never makes a link.' },
    ],
    run: guard(async (args) => {
        const d = await dance(), a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const to = d.lineIdOfShot(sceneId, String(args.to ?? ''));
        if (unlinkAsked(args.unlink)) {
            const was = a.readSceneCoverage(sceneId)?.cameraMoves?.[to]?.chainFrom;
            if (String(args.from ?? '').trim()) {
                const from = d.lineIdOfShot(sceneId, String(args.from));
                if (was !== from) throw new Error(`${String(args.to)} is ${was ? 'linked to another shot' : 'not linked to another shot'}, not to ${String(args.from)} — nothing changed.`);
            }
            const u = d.unchainShotCameraMove(sceneId, to);          // the camera card's "Starts: —" — one action, every door
            return ok(u.restored ? 'Unlinked: its camera is back to what it was before the link.'
                : 'Unlinked: it starts on its own, at the spot it starts now — where it stood before the link was never saved (an older link).',
            { sceneId, lineId: to, to, from: was, freed: to, restored: u.restored, linked: false });
        }
        const from = d.lineIdOfShot(sceneId, String(args.from ?? ''));
        d.chainShotCameraMove(sceneId, from, to);
        // H-RT-27: `lineId` names the ONE shot whose link is asked, so its own change is never "not asked for".
        return ok('The second shot now starts where the first one\'s move ends.', { sceneId, lineId: to, from, to, linked: true });
    }),
};

export const linkShotToNextShot: ADTool = {
    key: 'linkShotToNextShot',
    area: 'coverage',
    label: 'Link a shot to the next shot',
    description: 'ONLY when the director says "the NEXT shot" (no second shot named): the next shot in the script\'s order starts where this shot\'s camera move ends — ' +
        'one continuous take (the Storyboard can send linked shots as one take, first frame → last frame). ' +
        'Same as "Link to next shot" on the blocking diagram. The shot needs a camera move first. When the director NAMES both shots ' +
        '("link 1C to 1B", "unlink 1C"), use chainCameraMoves instead — the next shot in script order may be a different shot. ' +
        'unlink=true breaks the link to the next shot: that shot\'s camera goes back to what it was before the link; nothing else changes and no link is made. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'shot', type: 'string', required: true, description: 'The shot whose move ends first: its setup label ("4B") or line id.' },
        { id: 'unlink', type: 'boolean', required: false, description: 'true = break the link to the next shot. Never makes a link.' },
    ],
    run: guard(async (args) => {
        const d = await dance();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
        if (unlinkAsked(args.unlink)) {
            const u = d.unlinkShotFromNext(sceneId, lineId);
            // H-RT-24: the freed shot's camera is back to what it was before the link (or, an old link with no record, kept where it starts).
            return ok(u.restored ? 'Unlinked: the next shot\'s camera is back to what it was before the link.'
                : 'Unlinked: the next shot starts on its own, at the spot it starts now — where it stood before the link was never saved (an older link).',
            { sceneId, lineId, freed: u.next, freedId: u.next, restored: u.restored, linked: false });
        }
        const next = d.linkShotToNext(sceneId, lineId);
        return ok('Linked: the next shot starts where this shot\'s camera move ends — one continuous take.', { sceneId, lineId, next, nextId: next, linked: true });
    }),
};

const seq = () => import('@/components/coverage/sequence-actions');

/* STEP 6: several shots as ONE sequence (the shot list's Ctrl/Shift+click + "Block together", the diagram's drag) */
export const blockShotsTogether: ADTool = {
    key: 'blockShotsTogether',
    area: 'coverage',
    label: 'Block several shots together',
    description: 'Show several shots at once on ONE blocking diagram — every shot\'s camera with its own number, the people and the room shared — ' +
        'so the director places and aims every camera on one diagram. Example: "block 1A to 1C together" → from 1A, to 1C (every shot in between too). ' +
        'Same as Ctrl/Shift+clicking the shot rows or right-click → Block together. Changes no project data; clicking one shot alone (or "end") goes back to one shot.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'from', type: 'string', required: false, description: 'The first shot: its shot-list name ("1A") or line id.' },
        { id: 'to', type: 'string', required: false, description: 'The last shot ("1C"). Every shot between them is included.' },
        { id: 'end', type: 'boolean', required: false, description: 'true = back to the one-shot view.' },
    ],
    run: guard(async (args) => {
        const s = await seq();
        if (args.end === true || String(args.end) === 'true') {
            s.endBlockTogether();
            return ok('Back to one shot on the blocking diagram.', { together: null });
        }
        const sceneId = await sceneIdOf(args.scene);
        const r = s.blockShotRange(sceneId, String(args.from ?? ''), String(args.to ?? ''));
        const now = s.blockTogetherNow();
        if (!now || now.sceneId !== sceneId || now.lineIds.join() !== r.lineIds.join()) throw new Error('The blocking diagram did not switch to those shots.');
        return ok(`The blocking diagram now shows ${r.names.join(', ')} together — one camera each, the people and the room shared.`, { sceneId, lineIds: r.lineIds });
    }),
};

export const moveCameraAcrossShots: ADTool = {
    key: 'moveCameraAcrossShots',
    area: 'coverage',
    label: 'One camera move across several shots',
    description: 'ONE continuous camera move that runs across several shots next to each other (a dolly, a push in…), shared out across the shots: each shot ' +
        'saves its own start and end and the shots are linked (one take). Example: "dolly from the door to the podium across 1A to 1C". ' +
        'Places in words like moveCameraDuringShot; no `from` = where the first shot\'s camera is now. Only a straight move or a turn in place. ' +
        'Same as dragging a move with several shots blocked together. Free and reversible (Ctrl+Z). Tell the director the places in words.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'firstShot', type: 'string', required: true, description: 'Where the move starts: shot-list name ("1A") or line id.' },
        { id: 'lastShot', type: 'string', required: true, description: 'Where the move ends ("1C").' },
        { id: 'from', type: 'string', required: false, description: 'Where the camera starts (a place in words). Leave out for where it is now.' },
        { id: 'to', type: 'string', required: true, description: 'Where it goes (a place in words). It stops short of a person or piece and looks at it.' },
    ],
    run: guard(async (args) => {
        const s = await seq(), d = await dance();
        const sceneId = await sceneIdOf(args.scene);
        const r = s.moveCameraAcrossBetween(sceneId, String(args.firstShot ?? ''), String(args.lastShot ?? ''), String(args.from ?? ''), String(args.to ?? ''));
        return ok(`One move from ${r.from} to ${r.to}, cut into ${r.names.join(', ')} — the shots are linked. Model gets for ${r.names[0]}: ${d.modelGetsOf(sceneId, r.lineIds[0])}`,
            { sceneId, lineIds: r.lineIds });
    }),
};

export const setCharacterStartInShot: ADTool = {
    key: 'setCharacterStartInShot',
    area: 'coverage',
    label: 'Where a character starts in a shot',
    description: 'Continuity: a shot starts where the shot before ended (people\'s spots and facing). This sets, BY HAND, where a character starts in ONE shot ' +
        '(it wins over continuity, and the shot shows "jumps from 1B" when it disagrees). back=true = back to where the shot before left them. ' +
        'inRoom=false = they are NOT in the room in this shot (they come in later, or have left); inRoom=true = they are in the room. Example: "in 1C the conductor starts at the piano". Free and reversible (Ctrl+Z). Tell the director the place in words.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list name ("1C") or line id.' },
        CHARACTER,
        { id: 'at', type: 'string', required: false, description: 'Where they start, in words ("the piano", "the front"). Leave out with back=true.' },
        { id: 'back', type: 'boolean', required: false, description: 'true = they start where the shot before left them again.' }, { id: 'inRoom', type: 'boolean', required: false, description: 'false = not in the room in this shot; true = in the room (no place needed). Leave out to set a place.' },
        { id: 'doing', type: 'string', required: false, description: 'What they DO there, in the script\'s words ("sits", "kneels", "leans", "eats") — a posture verb in the director\'s line ("Deke SITS at the counter") always goes here: their Action in this shot is set in the same call (setPersonAction\'s door).' },
    ],
    run: guard(async (args) => {
        const d = await dance(), L = await lib(), a = await actions(), s = await seq();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
        const actorId = await actorIdOf(sceneId, args.character);
        const st = d.personOfShot(sceneId, lineId, actorId);
        if (!st) throw new Error('That character is not in the scene yet — put them in first (drag their name onto the Blocking diagram).'); const room = await inRoomAsked(args, sceneId, lineId, st); if (room) return room;
        if (args.back === true || String(args.back) === 'true') {
            if (await backToScript(sceneId, lineId, actorId)) s.setShotActorStart(sceneId, lineId, actorId, null);
            return ok(`${st.name.replace(/^./, (ch) => ch.toUpperCase())} starts where the shot before left them again.`, { sceneId, lineId, actorId });
        }
        const to = L.placeOnPlan(a.readSceneCoverage(sceneId)!, String(args.at ?? ''), {}, undefined, 'person');
        s.setShotActorStart(sceneId, lineId, actorId, { x: to.point.x, y: to.point.y, facingDeg: st.start.facingDeg });
        const note = s.continuityNotesOf(sceneId)[lineId];
        const doing = await doingAction(sceneId, lineId, actorId, args.doing);
        return ok(`${st.name.replace(/^./, (ch) => ch.toUpperCase())} now starts at ${to.name} in this shot.${note ? ` Note on the shot: ${note}.` : ''}${doing.words}`, { sceneId, lineId, actorId, ...doing.data });
    }),
};

export const moveCharacterDuringShot: ADTool = {
    key: 'moveCharacterDuringShot',
    area: 'coverage',
    label: 'Move a character during a shot',
    description: 'A character walks during one shot (separate from the camera): they start where they are when the shot starts (or "from" a place) and end at a place in words ' +
        '("the conductor walks to the piano during 1C"), straight or in a curve/arc or zigzag ("the conductor arcs from east to west during 1C": from east, to west, path arc). ' +
        'A way in the frame instead of a place ("walks left to right during 1D": way "left to right") puts the end on the floor plan as seen from THAT shot\'s camera. ' +
        'Same as dragging their faint copy / the walk-shape picker on the blocking diagram. Free and reversible (Ctrl+Z, one step). ' +
        'Tell the director the walk in places ("walks from the podium to the piano"), never numbers or metres.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'shot', type: 'string', required: true, description: 'The shot: its name in the shot list ("1C") or line id.' },
        CHARACTER,
        { id: 'to', type: 'string', required: false, description: 'Where they end, in words ("the piano", "the front", "west"); "x,y" only if no place fits. Leave out when "way" is given.' },
        { id: 'from', type: 'string', required: false, description: 'Where they start in this shot, in words ("east", "the podium"). Leave out = where they are when the shot starts.' },
        { id: 'way', type: 'string', required: false, description: 'Which way they cross THIS shot\'s frame: "left to right", "right to left", "toward the camera", "away from the camera".' },
        { id: 'path', type: 'string', required: false, description: 'The walk\'s shape: "straight" (default), "arc" / "curve", "zigzag".' },
        { id: 'doing', type: 'string', required: false, description: 'What they DO there, in the script\'s words ("sits", "kneels", "leans", "eats") — a posture verb in the director\'s line ("Deke SITS at the counter") always goes here: their Action in this shot is set in the same call (setPersonAction\'s door).' },
    ],
    run: guard(async (args) => {
        const d = await dance(), L = await lib(), a = await actions(), s = await seq();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
        const actorId = await actorIdOf(sceneId, args.character);
        const cov = a.readSceneCoverage(sceneId)!;
        const shotNow = d.shotStartOf(sceneId, lineId);
        const st = d.personOfShot(sceneId, lineId, actorId);
        if (!st) throw new Error('That character is not in the scene when this shot starts — put them in first (drag their name onto the Blocking diagram).');
        const line = cov.lines.find((l) => l.id === lineId);
        const shotName = (line?.shotId ? a.currentShotNames().get(line.shotId) : null) ?? 'that shot';
        const toWords = String(args.to ?? '').trim();
        const wayWords = String(args.way ?? '').trim() || (toWords && L.parseWalkWay(toWords) ? toWords : '');
        const way = wayWords ? L.parseWalkWay(wayWords) : null;
        if (wayWords && !way) throw new Error(`"${wayWords}" is not a way across the frame — say left to right, right to left, toward the camera or away from the camera.`);
        const path = L.parseWalkShape(String(args.path ?? ''));
        const from = String(args.from ?? '').trim() ? L.placeOnPlan(cov, String(args.from), {}, undefined, 'person').point : null;
        const startAt = from ?? st.start;
        const cam = shotNow.cameras.find((c) => c.selected)?.start ?? null;
        if (way && !cam) throw new Error(`${shotName} has no camera on the floor plan yet, so "${wayWords}" has no way to land — place its camera, or say where they end.`);
        let end: { x: number; y: number };
        if (toWords && toWords !== wayWords) {
            end = L.placeOnPlan(cov, toWords, {}, undefined, 'person').point;
            const goes = cam && way ? L.walkDirection(cam, startAt, end) : null;
            if (way && goes !== way) {
                const said = goes ? L.WALK_WAY_WORDS[goes].replace(/^crossing/, 'crosses').replace(/^(toward|away)/, 'goes $1') : 'barely moves';
                throw new Error(`From ${shotName}'s camera that walk ${said}, not ${wayWords}. Say the place or the way, not both.`);
            }
        } else if (way && cam) {
            end = L.walkEndToward(cam, startAt, way, cov.floorPlan);
        } else {
            throw new Error('Say where they end ("the piano", "west") or which way they cross the frame ("left to right").');
        }
        const facingDeg = Math.atan2(end.y - startAt.y, end.x - startAt.x) * 180 / Math.PI;
        // the SAME function as the diagram: the end through setShotActorMove (ghost drag / walk-shape picker), ONE undo step
        s.setShotActorWalk(sceneId, lineId, actorId, {
            from: from ? { x: from.x, y: from.y, facingDeg: st.start.facingDeg } : null,
            to: { x: end.x, y: end.y, facingDeg, ...(path !== 'straight' ? { path } : {}) },
        });
        const after = a.readSceneCoverage(sceneId)!;
        const walked = d.personOfShot(sceneId, lineId, actorId)!;
        const doing = await doingAction(sceneId, lineId, actorId, args.doing);
        return ok(`${st.name.replace(/^./, (ch) => ch.toUpperCase())} ${L.actorWalkWords(after, walked)} during ${shotName}.${doing.words}`, { sceneId, lineId, actorId, ...doing.data });
    }),
};

export const placeFloorPlanThing: ADTool = {
    key: 'placeFloorPlanThing',
    area: 'coverage',
    label: 'Place a light or piece in the room',
    description: 'Put a light (with the way it shines) or a piece (podium, piano, table) in the scene\'s room, at a place in words ("at": "the front", "the middle", "the back") or x,y metres. For a NEW light use addLibraryLight first (the ready-made light library: table lamp, noon sun, candles…) — this tool is for moving a light already in the room or naming one the library does not have after the director agreed. Lights are the same as dragging a light in Blocking; pieces the same as the Floor plan tab\'s "+ Piece". ' +
        'Sun or moonlight through a window ("sun comes through the east window"): kind light, lightKind "sun" (or "moon"), throughWindow = the window in words ("the east window", "the window over the sink") — the same as picking that window on the light in Blocking; no "at" needed. ' +
        'Give lightKind for what the light is ("lamp", "pendant", "practical") so the picture words name it. Free and reversible. Tell the director the place in words, never numbers.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'kind', type: 'enum', options: ['light', 'piece'], required: true, description: 'A light or a piece.' },
        { id: 'name', type: 'string', required: true, description: 'Plain name: "podium", "overhead lamp", "stage lights", "sunlight".' },
        { id: 'at', type: 'string', required: false, description: 'Where, in words ("the front", "the middle", "by the conductor"). Or give x and y. A piece the script names that the room lacks (readFloorPlan → missingPieces): leave the place out and it goes on free floor.' },
        { ...X, required: false }, { ...Y, required: false },
        { id: 'shinesToward', type: 'string', required: false, description: 'Lights: a place in words it shines toward (default: the middle).' },
        { id: 'above', type: 'boolean', required: false, description: 'Lights: hung high (stage lights, an overhead lamp).' },
        { id: 'lightKind', type: 'enum', options: [...LIGHT_KINDS], required: false, description: 'Lights: what it is. "sun" / "moon" come through a window.' },
        { id: 'throughWindow', type: 'string', required: false, description: 'Lights: the window the sun / moonlight comes through, in words ("the east window").' },
    ],
    run: guard(async (args) => {
        const d = await dance(), L = await lib(), a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const name = String(args.name ?? '').trim();
        const id = `${args.kind === 'light' ? 'light' : 'piece'}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        const lightKind = args.lightKind != null && String(args.lightKind).trim() ? String(args.lightKind).trim() : undefined;
        if (lightKind !== undefined && !L.isLightKind(lightKind)) throw new Error(`"${lightKind}" is not a kind of light (${LIGHT_KINDS.join(', ')}).`);
        if (args.kind === 'light' && String(args.throughWindow ?? '').trim()) {
            const cov = a.readSceneCoverage(sceneId)!;
            const plan = cov.floorPlan as Parameters<typeof L.windowFromWords>[0];
            const win = L.windowFromWords(plan, String(args.throughWindow));
            const was = cov.floorPlan.lights?.find((l) => l.id === id);
            const base = { ...(was ?? { id, name, x: 0, y: 0, aimDeg: 90 }), name, ...(lightKind ? { kind: lightKind as LightKind } : {}) };
            const saved = d.placeLightThroughWindow(sceneId, base, win.id);
            return ok(`${saved.kind === 'moon' ? 'Moonlight' : 'Sunlight'} now comes through the ${win.name} on the ${L.openingCompass(plan, win)} side.`, { sceneId, id });
        }
        const made = args.kind === 'piece' && !String(args.at ?? '').trim() && args.x == null ? d.addMissingPiece(sceneId, name) : null; if (made) return ok(`The ${made.name} is on the floor plan, ${(await planWordsOf(sceneId)).spot(made)}.`, { sceneId, id: made.id }); const at = String(args.at ?? '').trim() ? L.placeOnPlan(a.readSceneCoverage(sceneId)!, String(args.at), {}).point : point(args);
        if (args.kind === 'light') {
            const cov = a.readSceneCoverage(sceneId)!;
            const toward = L.placeOnPlan(cov, String(args.shinesToward ?? '') || 'the middle').point;
            const aimDeg = Math.atan2(toward.y - at.y, toward.x - at.x) * 180 / Math.PI;
            d.placeLight(sceneId, { id, name, x: at.x, y: at.y, aimDeg, ...(args.above === true ? { above: true } : {}), ...(lightKind ? { kind: lightKind as LightKind } : {}) });
        } else {
            d.placePiece(sceneId, { id, name, x: at.x, y: at.y });
        }
        return ok(`The ${name} is on the floor plan, ${(await planWordsOf(sceneId)).spot(at)}.`, { sceneId, id });
    }),
};

/** Job 17a: "move the front door to the East wall, 1 m from the corner, 1.2 m wide". Calls placeOpening
 *  (components/coverage/dance-actions.ts), the SAME function as dragging / resizing a door on the Floor plan. */
export const moveDoorOrWindow: ADTool = {
    key: 'moveDoorOrWindow',
    area: 'coverage',
    label: 'Move or resize a door or window',
    description: 'Move a door, window or arch of the scene\'s room along its side or onto another side, and/or change its width — the same as dragging it ' +
        '(or its end handles) on the Floor plan. Name it by its name or id (readFloorPlan → openings). "side" = the compass side it goes to (default: where it is). ' +
        '"fromCorner" = metres from the corner to the MIDDLE of the opening; by default from the corner readFloorPlan names (openings[].fromCorner: North is measured from the West corner, ' +
        'East from the North, South from the East, West from the South), or give "corner" (\"the South corner\") to measure from the other end. "width" in metres ' +
        '(a door or arch at least 0.5 m, a window 0.3 m). It must stay inside its wall. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'opening', type: 'string', required: true, description: 'The door / window / arch: its name ("the front door") or id (from readFloorPlan).' },
        { id: 'side', type: 'string', required: false, description: 'The compass side it goes to: "North", "East wall"… Default: the side it is on.' },
        { id: 'fromCorner', type: 'number', required: false, description: 'Metres from the corner to its middle. Default: where it is (kept inside a new side).' },
        { id: 'corner', type: 'string', required: false, description: 'Which corner fromCorner counts from (a compass word, "the South corner"). Default: the side\'s start corner (readFloorPlan fromCorner).' },
        { id: 'width', type: 'number', required: false, description: 'Width in metres. Default: as it is.' },
    ],
    run: guard(async (args) => {
        const d = await dance(), L = await lib(), a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const plan = a.readSceneCoverage(sceneId)?.floorPlan;
        if (!plan || !plan.walls.length) throw new Error('This scene has no room yet — pick or draw a room on the Floor plan first.');
        const list = plan.openings ?? [];
        const raw = String(args.opening ?? '').trim();
        const want = raw.toLowerCase().replace(/^the\s+/, '');
        const tiers = [
            (o: typeof list[number]) => o.id === raw,
            (o: typeof list[number]) => o.name.toLowerCase().replace(/^the\s+/, '') === want,
            (o: typeof list[number]) => o.kind.replace('-', ' ') === want,
        ];
        const hits = want ? (tiers.map((t) => list.filter(t)).find((h) => h.length > 0) ?? []) : [];
        if (hits.length > 1) throw new Error(`"${raw}" could mean ${hits.map((o) => `the ${o.name}`).join(' or ')} — name one (readFloorPlan).`);
        const was = hits[0];
        if (!was) {
            throw new Error(`There is no door or window called "${raw}" in this room${list.length ? ` (it has ${list.map((o) => `the ${o.name}`).join(', ')})` : ''}.`);
        }
        const sideWord = String(args.side ?? '').trim();
        const side = sideWord ? L.slotOfCompass(plan, sideWord) : was.side;
        if (!side) throw new Error(`"${sideWord}" is not a side — say North, East, South or West.`);
        const box = L.roomBounds(plan);
        const len = L.sideLength(box, side);
        const w = args.width === undefined || args.width === null || args.width === '' ? was.w : Number(args.width);
        if (!Number.isFinite(w) || w <= 0) throw new Error('Give the width in metres, more than 0.');
        if (w < L.minOpeningWidth(was.kind)) throw new Error(`A ${was.kind === 'window' || was.kind === 'big-window' ? 'window' : 'door'} can't be narrower than ${L.minOpeningWidth(was.kind)} m.`);
        let at: number;
        if (args.fromCorner !== undefined && args.fromCorner !== null && args.fromCorner !== '') {
            const m = Number(args.fromCorner);
            if (!Number.isFinite(m) || m < 0) throw new Error('Give fromCorner in metres (0 or more).');
            const cornerWord = String(args.corner ?? '').trim().toLowerCase().replace(/^the\s+/, '').replace(/\s+corner$/, '');
            const start = L.openingCornerName(plan, side).toLowerCase();
            const far = L.openingCornerName(plan, L.ROOM_SIDES[(L.ROOM_SIDES.indexOf(side) + 2) % 4]).toLowerCase();
            if (cornerWord && cornerWord !== start && cornerWord !== far) {
                throw new Error(`The ${L.openingCompass(plan, { side })} side runs from the ${L.openingCornerName(plan, side)} corner to the ${L.openingCornerName(plan, L.ROOM_SIDES[(L.ROOM_SIDES.indexOf(side) + 2) % 4])} corner — say one of those.`);
            }
            at = cornerWord === far ? len - m : m;
        } else {
            at = side === was.side ? was.at : L.snapOpeningToWall(box, L.openingMid(plan, { side, at: Math.min(was.at, len) }), w).at;
        }
        const saved = d.placeOpening(sceneId, { ...was, side, at, w });
        return ok(`The ${saved.name} is now on the ${L.openingCompass(plan, saved)} side, ${Math.round(saved.w * 10) / 10} m wide, its middle ${Math.round(saved.at * 10) / 10} m from the ${L.openingCornerName(plan, saved.side)} corner.`,
            { sceneId, id: saved.id, side: L.openingCompass(plan, saved), at: saved.at, w: saved.w });
    }),
};

/** Job 17b (backlog #7): "hide the lights in Blocking" — the SAME setBlockingLayer as the "Show:" row's words.
 *  View only: hides / shows a layer of the Blocking diagram; no shot, room or picture prompt changes. */
export const showInBlocking: ADTool = {
    key: 'showInBlocking',
    area: 'coverage',
    label: 'Show or hide a layer in Blocking',
    description: 'Show or hide one layer of the Blocking diagram — the same as clicking its word in the "Show:" row (Lights · People · Cameras · Pieces · Background · Labels). Also layer "Script" = the Coverage bottom bar\'s "Script | Shot lines" switch (show: true = the screenplay as written, read only; false = the shot lines). ' +
        'Hiding only declutters the view: nothing in the shots, the room or the picture prompt changes, and the picked shot\'s camera always stays. ' +
        'readFloorPlan → blocking.hiddenLayers says what is hidden now. Free and reversible (say it again with show: true).',
    classification: 'reversible',
    params: [
        { id: 'layer', type: 'string', required: true, description: 'One of: Lights, People, Cameras, Pieces, Background, Labels — or Script (the Script | Shot lines switch).' },
        { id: 'show', type: 'boolean', required: true, description: 'true = show it, false = hide it.' },
    ],
    run: guard(async (args) => {
        const L = await lib(), B = await blockingLayers(); const view = B.scriptViewAsked(args.layer, args.show); if (view !== null) return ok(B.setCoverageScriptView(view), { scriptView: view });
        const layer = L.blockingLayerOf(args.layer);
        if (!layer) throw new Error(`"${String(args.layer ?? '')}" is not something Blocking can show or hide — say one of ${L.BLOCKING_LAYERS.map((l) => L.BLOCKING_LAYER_WORDS[l]).join(', ')}.`);
        const on = args.show === true || args.show === 'true';
        if (!on && !(args.show === false || args.show === 'false')) throw new Error('Say show: true (show it) or show: false (hide it).');
        const hidden = B.setBlockingLayer(layer, on);
        return ok(`Blocking ${on ? 'shows' : 'hides'} the ${L.BLOCKING_LAYER_WORDS[layer].toLowerCase()} now. ${L.hiddenLayerWords(hidden)}.`, { layer, show: on, hiddenLayers: hidden });
    }),
};

/** cov-light-library: "add a table lamp by the piano" — a ready-made light from the light library (light-library.ts).
 *  Calls addLibraryLight (components/coverage/dance-actions.ts), the SAME function as Blocking → Lights → "+ Light". */
export const addLibraryLightTool: ADTool = {
    key: 'addLibraryLight',
    area: 'coverage',
    label: 'Add a light from the light library',
    description: 'Add a ready-made light to a scene\'s room — the same as picking it under "+ Light" in Blocking. Lights come ONLY from the light library ' +
        `(never make one up): Natural — ${LIGHT_LIBRARY.filter((p) => p.shelf === 'natural').map((p) => p.name).join(', ')}; ` +
        `Lamps — ${LIGHT_LIBRARY.filter((p) => p.shelf === 'lamp').map((p) => p.name).join(', ')}. Each has its look (warm/cool, hard/soft/diffused) built in. ` +
        'Natural light (sun, moon, sky, lightning, city glow) stands OUTSIDE the room and comes from a side ("side": "West" = "the sun from the West"); indoors it reaches the room through the windows on that side (or one window: "throughWindow": "the east window"). A room with no window can\'t have it (say so, offer a lamp); a side with no window = it does not light the room (the result says so — tell the director). ' +
        'Lamps stand where you say ("at": "by the piano", "the back", "by Maya"; default the middle). Only street lamps, car headlights and police lights may also stand outside. If the director asks for a light that is not in the library, say which library light is closest and ask. ' +
        'Free and reversible (Ctrl+Z). Tell the director the place in words, never numbers.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'light', type: 'string', required: true, description: 'Which library light, in words: "table lamp", "harsh noon sun", "candles", "moonlight".' },
        { id: 'at', type: 'string', required: false, description: 'Lamps (and outdoor light): where, in words ("by the piano", "the back", "by Maya"). Default: the middle.' },
        { id: 'side', type: 'string', required: false, description: 'Natural light from outside: the compass side it comes from ("North", "East", "South", "West").' },
        { id: 'throughWindow', type: 'string', required: false, description: 'Natural light indoors: the window it comes through, in words ("the east window").' },
    ],
    run: guard(async (args) => {
        const d = await dance(), L = await lib(), a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const p = L.findLightPreset(String(args.light ?? ''));
        const cov = a.openSceneCoverage(sceneId);
        const plan = cov.floorPlan as Parameters<typeof L.windowFromWords>[0];
        const win = String(args.throughWindow ?? '').trim() ? L.windowFromWords(plan, String(args.throughWindow)) : null;
        const at = String(args.at ?? '').trim() || null;
        const sideWord = String(args.side ?? '').trim();
        const side = sideWord ? (['North', 'East', 'South', 'West'] as const).find((s) => new RegExp(`\\b${s}`, 'i').test(sideWord)) ?? null : null;
        if (sideWord && !side) throw new Error(`"${sideWord}" is not a side — say North, East, South or West.`);
        if (side && p.spread !== 'outside') throw new Error(`The ${p.name} does not come from outside — say where it stands ("at": "by the piano").`);
        const saved = d.addLibraryLight(sceneId, p.id, { at, side, windowId: win?.id ?? null });
        const after = a.readSceneCoverage(sceneId)!.floorPlan as typeof plan;
        const warn = L.outsideLightWarning(after, saved);
        if (L.standsOutside(after, saved)) {
            const sideName = L.openingCompass(after, { side: L.outsideSideOf(after, saved) });
            const ws = L.windowsLitBy(after, saved);
            const through = ws.length ? `, coming through the ${ws[0].name} on that side` : '';
            return ok(`The ${p.name} is outside the room on the ${sideName} side${through}.${warn ? ` ${warn}` : ''}`, { sceneId, id: saved.id, preset: p.id });
        }
        const through = saved.windowId ? (after.openings ?? []).find((o) => o.id === saved.windowId) ?? null : null;
        const hit = at ? L.placeOnPlan(cov, at, {}) : null;
        const where = through ? `coming through the ${through.name} on the ${L.openingCompass(after, through)} side`
            : hit && hit.name !== 'that spot' ? `${/^the (front|back|middle)$|side$/.test(hit.name) ? 'at' : 'by'} ${hit.name}`
                : (await planWordsOf(sceneId)).spot(saved);
        return ok(`The ${p.name} is on the floor plan, ${where}.`, { sceneId, id: saved.id, preset: p.id });
    }),
};

/** C16b: "put the Conductor on the podium" — a Story Bible character onto the floor plan. Calls placeCharacter
 *  (components/coverage/coverage-actions.ts), the SAME function as dragging a name onto the Blocking diagram (§1d). */
export const placeCharacterOnFloorPlan: ADTool = {
    key: 'placeCharacterOnFloorPlan',
    area: 'coverage',
    label: 'Put a character in the scene',
    description: 'Put a Story Bible character in a scene\'s room (or move them there). THE SCREENPLAY IS THE RULE: at: "script" puts them exactly where ' +
        'the action lines place them (readFloorPlan → characters[].script); anywhere else is refused unless the director asked (directorSaid). Or at a place in words — a piece of the room ' +
        '("the podium"), "the front"/"the back"/"the middle", next to another character — or x,y metres. Same as dragging their name ' +
        'onto the Blocking diagram. Only real Bible characters (never a background group, never a made-up person: if they ' +
        'are not in the Bible, say so and ask). Free and reversible (Ctrl+Z). Tell the director the place in words, never numbers.',
    classification: 'reversible',
    params: [
        SCENE,
        { id: 'character', type: 'string', required: true, description: 'The Story Bible character: their name or Bible id.' },
        { id: 'at', type: 'string', required: false, description: 'Where, in words: "the podium", "the front", "by the window". Or give x and y.' },
        { ...X, required: false }, { ...Y, required: false },
        { id: 'facingDeg', type: 'number', required: false, description: 'Which way they face (0 right of the plan, 90 down toward the front, 180 left, 270 up). Default: as before, else toward the front.' },
        { id: 'directorSaid', type: 'string', required: false, description: 'Only to place someone AWAY from where the screenplay puts them: the director\'s exact words from this chat asking for it (must name the character).' },
    ],
    run: guard(async (args) => {
        const a = await actions(), L = await lib();
        const sceneId = await sceneIdOf(args.scene);
        const cov = await blockedScene(sceneId);
        const one = a.bibleCharacterOf(sceneId, String(args.character ?? ''));
        // KLOTHO-A: THE voice-only rule first — a narrator / V.O. is never a mark on the floor (same words as the drag)
        {
            const { offScreenKind, voiceOnlyWords } = await import('@/lib/character-kind');
            const { useProjectStore } = await import('@/stores/project-store');
            const p = useProjectStore.getState().project;
            const off = offScreenKind(p?.bibleEntities.find((e) => e.id === one.id), p?.scenes);
            if (off) return fail(`${voiceOnlyWords(one.name, off)} Their Story Bible card has an "On screen" switch if they really appear.`);
        }
        const atWords = String(args.at ?? '').trim();
        const script = /^(?:script|the script|screenplay|the screenplay|where the (?:script|screenplay) says)$/i.test(atWords) || (!atWords && args.x == null)
            ? await scriptSpotFor(sceneId, one) : null;
        let to: { x: number; y: number };
        if (script?.spot) to = script.spot;
        else if (atWords) to = L.placeOnPlan(cov, atWords, {}, undefined, 'person').point;
        else to = point(args);
        // Owner rule 2026-10-30: the screenplay is the rule; only the director deviates. Checked in code, not trusted.
        const no = await offScript(sceneId, one, to, args.directorSaid);
        if (no) return fail(no);
        const facing = args.facingDeg != null && String(args.facingDeg).trim() !== '' ? Number(args.facingDeg) : script?.facingDeg;
        const c = a.placeCharacter(sceneId, one.id, to, facing);
        // STEP 4: the place in words ("on the podium", "by the door") — never numbers or metres
        const where = L.standWords(a.readSceneCoverage(sceneId)!, c, c.id);
        const now = a.personAtShot(sceneId, c.id, c); return ok(`${c.name} is on the floor plan, ${where}.${now.off ? ` ${now.words}.` : ''}`, { sceneId, actorId: c.id, x: c.x, y: c.y });
    }),
};

/* ─── t_6ab5a36b: every Blocking light / person gesture has its AD twin (blocking-actions.ts — the SAME pure edit
   and the SAME save the diagram's drag, right-click menu and settings card use). Find things by name. ─── */

const blocking = () => import('@/components/coverage/blocking-actions');
const LIGHT_NAME = { id: 'light', type: 'string', required: true, description: 'The light by its name: "the desk lamp", "noon sun" (from readFloorPlan).' } as const;
const SHOT = { id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list name ("1C").' } as const;
const SIDES = ['North', 'East', 'South', 'West'] as const;
const lightData = (sceneId: string, l: { id: string; name: string; x: number; y: number; aimDeg: number; off?: boolean; warmth?: string; above?: boolean; preset?: string }) =>
    ({ sceneId, lightId: l.id, light: { name: l.name, x: l.x, y: l.y, aimDeg: l.aimDeg, off: !!l.off, warmth: l.warmth ?? null, above: !!l.above, preset: l.preset ?? null } });

export const moveCoverageLight: ADTool = {
    key: 'moveCoverageLight',
    area: 'coverage',
    label: 'Move a light',
    description: 'Move a light already in the room — the same as dragging it in Blocking. "at" = a place in words ("by the piano", "the back"). ' +
        'A sun, moon or sky stands OUTSIDE: say the side it comes from instead ("side": "West" = "the sun from the West"); it slides round to that side, opposite its window. ' +
        'Free and reversible (Ctrl+Z). Tell the director the place in words.',
    classification: 'reversible',
    params: [SCENE, LIGHT_NAME,
        { id: 'at', type: 'string', required: false, description: 'Where in the room, in words.' },
        { id: 'side', type: 'enum', options: [...SIDES], required: false, description: 'Outside light: the side it comes from.' }],
    run: guard(async (args) => {
        const b = await blocking(), L = await lib(), a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const l = b.lightOf(sceneId, String(args.light ?? ''));
        const side = String(args.side ?? '').trim();
        const atWords = String(args.at ?? '').trim();
        if (side) {
            const s = SIDES.find((x) => x.toLowerCase() === side.toLowerCase());
            if (!s) throw new Error(`"${side}" is not a side — say North, East, South or West.`);
            const saved = b.moveLightToSide(sceneId, l.id, s);
            return ok(`The ${saved.name} now comes from the ${s}.`, lightData(sceneId, saved));
        }
        if (!atWords) throw new Error('Say where the light goes ("at": "by the piano") or, for a sun or moon, the side it comes from.');
        const to = L.placeOnPlan(a.readSceneCoverage(sceneId)!, atWords);
        const saved = b.moveLight(sceneId, l.id, to.point);
        return ok(`The ${saved.name} is now ${(await planWordsOf(sceneId)).spot(saved)}.`, lightData(sceneId, saved));
    }),
};

export const aimCoverageLight: ADTool = {
    key: 'aimCoverageLight',
    area: 'coverage',
    label: 'Aim a light',
    description: 'Point a beam light (a spotlight, a desk lamp\'s beam) at a person, a piece or a place — the same as dragging its beam in Blocking. ' +
        'A light that shines all round (a bulb, candles) has no beam: say so and offer to move it. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [SCENE, LIGHT_NAME, { id: 'at', type: 'string', required: true, description: 'What it shines at, in words ("Maya", "the podium", "the back").' }],
    run: guard(async (args) => {
        const b = await blocking(), L = await lib(), a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const l = b.lightOf(sceneId, String(args.light ?? ''));
        const to = L.placeOnPlan(a.readSceneCoverage(sceneId)!, String(args.at ?? ''));
        const saved = b.aimLight(sceneId, l.id, to.point);
        return ok(`The ${saved.name} now shines at ${to.name}.`, lightData(sceneId, saved));
    }),
};

export const setCoverageLight: ADTool = {
    key: 'setCoverageLight',
    area: 'coverage',
    label: 'Change a light (on/off, warmth, hung high, name)',
    description: 'Change one light in the room — the same as its right-click menu and settings card in Blocking: on (true/false), warmth (warm, neutral, cool), ' +
        'high (hung high true/false), name (a new name). Give only what changes. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [SCENE, LIGHT_NAME,
        { id: 'on', type: 'boolean', required: false, description: 'true = on, false = off.' },
        { id: 'warmth', type: 'enum', options: ['warm', 'neutral', 'cool'], required: false, description: 'The colour of the light.' },
        { id: 'high', type: 'boolean', required: false, description: 'true = hung high, false = on the floor or a table.' },
        { id: 'name', type: 'string', required: false, description: 'A new name for the light.' }],
    run: guard(async (args) => {
        const b = await blocking();
        const { coverageStep } = await import('@/lib/undo/coverage-undo');
        const sceneId = await sceneIdOf(args.scene);
        const l = b.lightOf(sceneId, String(args.light ?? ''));
        const bool = (v: unknown) => (v === true || v === 'true' ? true : v === false || v === 'false' ? false : undefined);
        const on = bool(args.on), high = bool(args.high);
        const warmth = String(args.warmth ?? '').trim();
        const name = String(args.name ?? '').trim();
        if (warmth && !['warm', 'neutral', 'cool'].includes(warmth)) throw new Error(`"${warmth}" is not a warmth — say warm, neutral or cool.`);
        if (on === undefined && high === undefined && !warmth && !name) throw new Error('Say what to change: on/off, warmth, hung high or a new name.');
        const saved = coverageStep('Change a light', () => {
            let s = l;
            if (on !== undefined) s = b.switchLight(sceneId, l.id, on);
            if (warmth) s = b.setLightWarmth(sceneId, l.id, warmth as 'warm' | 'neutral' | 'cool');
            if (high !== undefined) s = b.hangLight(sceneId, l.id, high);
            if (name) s = b.renameLight(sceneId, l.id, name);
            return s;
        });
        return ok(`The ${saved.name} is ${saved.off ? 'off' : 'on'}, ${saved.warmth ?? 'neutral'}${saved.above ? ', hung high' : ''}.`, lightData(sceneId, saved));
    }),
};

export const swapCoverageLight: ADTool = {
    key: 'swapCoverageLight',
    area: 'coverage',
    label: 'Swap a light for another ready-made light',
    description: 'Replace a light with another one from the light library on the same spot — the same as its Swap menu in Blocking. ' +
        `Library lights only: ${LIGHT_LIBRARY.map((p) => p.name).join(', ')}. Free and reversible (Ctrl+Z, one step).`,
    classification: 'reversible',
    destroys: (args) => `Swap the ${String(args.light ?? '').replace(/^the\s+/i, '')} for a ${String(args.for ?? '')}?`,
    params: [SCENE, LIGHT_NAME, { id: 'for', type: 'string', required: true, description: 'The library light it becomes ("candles", "table lamp").' }],
    run: guard(async (args) => {
        const b = await blocking(), L = await lib();
        const sceneId = await sceneIdOf(args.scene);
        const l = b.lightOf(sceneId, String(args.light ?? ''));
        const p = L.findLightPreset(String(args.for ?? ''));
        const saved = b.swapLight(sceneId, l.id, p.id);
        return ok(`The ${l.name} is now a ${saved.name}.`, { ...lightData(sceneId, saved), goneId: l.id });
    }),
};

export const duplicateCoverageLight: ADTool = {
    key: 'duplicateCoverageLight',
    area: 'coverage',
    label: 'Duplicate a light',
    description: 'Copy a light so a second one stands beside it — the same as Duplicate (Ctrl+D) in Blocking. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [SCENE, LIGHT_NAME],
    run: guard(async (args) => {
        const b = await blocking();
        const sceneId = await sceneIdOf(args.scene);
        const l = b.lightOf(sceneId, String(args.light ?? ''));
        const [copy] = b.duplicateLights(sceneId, [l.id]);
        return ok(`There is now a second ${l.name} (${copy.name}) beside it.`, lightData(sceneId, copy));
    }),
};

export const removeFloorPlanThing: ADTool = {
    key: 'removeFloorPlanThing',
    area: 'coverage',
    label: 'Remove a light or piece from the room',
    description: 'Take a light or a piece (podium, table) out of the scene\'s room — lights the same as Remove / Delete in Blocking, pieces the same as the Floor plan tab. ' +
        'Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    destroys: (args) => `Take the ${String(args.name ?? '').replace(/^the\s+/i, '')} out of the room?`,
    params: [SCENE, { id: 'kind', type: 'enum', options: ['light', 'piece'], required: true, description: 'A light or a piece.' },
        { id: 'name', type: 'string', required: true, description: 'Its name ("the desk lamp", "the podium").' }],
    run: guard(async (args) => {
        const b = await blocking(), d = await dance(), a = await actions();
        const sceneId = await sceneIdOf(args.scene);
        const words = String(args.name ?? '');
        if (args.kind === 'light') {
            const l = b.lightOf(sceneId, words);
            d.removeLight(sceneId, l.id);
            return ok(`The ${l.name} is out of the room.`, { sceneId, kind: 'light', id: l.id });
        }
        const pieces = a.readSceneCoverage(sceneId)?.floorPlan.pieces ?? [];
        const plain = (s: string) => s.toLowerCase().replace(/^(the|a|an)\s+/, '').trim();
        const hits = pieces.filter((p) => p.id === words.trim() || plain(p.name) === plain(words));
        if (hits.length !== 1) throw new Error(hits.length ? `There are ${hits.length} pieces called that — say which one.` : `There is no piece "${words}" in this room (it has ${pieces.map((p) => p.name).join(', ') || 'none'}).`);
        d.removePiece(sceneId, hits[0].id);
        return ok(`The ${hits[0].name} is out of the room.`, { sceneId, kind: 'piece', id: hits[0].id });
    }),
};

export const faceCoverageCharacter: ADTool = {
    key: 'faceCoverageCharacter',
    area: 'coverage',
    label: 'Turn a character to face someone',
    description: 'Turn a character at the start of one shot to face the camera, away from the camera, another character, or (two or more people) each other — ' +
        'the same as the Face menu in Blocking. Several people: comma-separated names. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [SCENE, SHOT, { id: 'character', type: 'string', required: true, description: 'The character(s): name, or names comma-separated.' },
        { id: 'toward', type: 'string', required: true, description: '"the camera", "away", "each other", or another character\'s name.' }],
    run: guard(async (args) => {
        const b = await blocking(), d = await dance();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
        const ids: string[] = [];
        for (const n of String(args.character ?? '').split(',').map((s) => s.trim()).filter(Boolean)) ids.push(await actorIdOf(sceneId, n));
        if (!ids.length) throw new Error('Say who turns.');
        const w = String(args.toward ?? '').trim().toLowerCase().replace(/^(the|toward|towards)\s+/, '');
        const target = /^camera$/.test(w) ? 'camera' : /^away/.test(w) ? 'away' : /each other|one another/.test(w) ? 'each' : await actorIdOf(sceneId, String(args.toward ?? '').trim());
        b.facePeople(sceneId, lineId, ids, target);
        const facing = Object.fromEntries(d.shotStartOf(sceneId, lineId).actors.filter((x) => ids.includes(x.id)).map((x) => [x.id, x.start.facingDeg]));
        return ok(`Turned to face ${target === 'camera' ? 'the camera' : target === 'away' ? 'away from the camera' : target === 'each' ? 'each other' : String(args.toward)}.`, { sceneId, lineId, facing });
    }),
};

export const setCharacterWalkShape: ADTool = {
    key: 'setCharacterWalkShape',
    area: 'coverage',
    label: 'Change how a character walks',
    description: 'The shape of a walk a character already has in one shot: straight, curve or zigzag — the same as the walk-shape pick in Blocking. ' +
        'No walk yet: use moveCharacterDuringShot. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [SCENE, SHOT, CHARACTER, { id: 'shape', type: 'enum', options: ['straight', 'curve', 'zigzag'], required: true, description: 'The walk\'s shape.' }],
    run: guard(async (args) => {
        const b = await blocking(), d = await dance(), L = await lib();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
        const actorId = await actorIdOf(sceneId, args.character);
        const shape = L.parseWalkShape(String(args.shape ?? ''));
        b.setWalkShape(sceneId, lineId, actorId, shape);
        return ok(`They now walk ${shape === 'straight' ? 'straight' : `in a ${shape}`}.`, { sceneId, lineId, actorId, shape });
    }),
};

export const characterStaysPut: ADTool = {
    key: 'characterStaysPut',
    area: 'coverage',
    label: 'A character stays put in a shot',
    description: 'Take away a character\'s walk in one shot so they stay where they start — the same as "Stays put" in Blocking. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [SCENE, SHOT, CHARACTER],
    run: guard(async (args) => {
        const b = await blocking(), d = await dance();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
        const actorId = await actorIdOf(sceneId, args.character);
        b.staysPut(sceneId, lineId, actorId);
        return ok('They stay put in that shot.', { sceneId, lineId, actorId });
    }),
};

/** previs-2b (owner 2026-11-30: "the AD moved him but never set the action"): a move tool's `doing` words → that person's
 *  Action in the shot through the SAME setShotPersonAction (findMovement, no AI). Nothing said = nothing; nothing fits =
 *  the move stands and the words ask the director (never a random pick). */
async function doingAction(sceneId: string, lineId: string, actorId: string, said: unknown): Promise<{ words: string; data: Record<string, unknown> }> {
    const w = String(said ?? '').trim();
    if (!w) return { words: '', data: {} };
    const d = await dance(), M = await import('@/lib/set3d/movements');
    const mv = M.findMovement(w);
    if (!mv) return { words: ` No movement in the library fits "${w}" — ask the director which one they mean; their action was not changed.`, data: { doingMissed: w } };
    const got = d.setShotPersonAction(sceneId, lineId, actorId, mv.id);
    return { words: ` Their action in that shot is now: ${got.name}.`, data: { movementId: mv.id, name: got.name } };
}

/** previs-1-movements (owner GO 2026-11-29): a person's ONE Action in a shot — the SAME setShotPersonAction as the Action
 *  row on the person's card (Blocking + the 3D room). Words → movement by lib/set3d/movements findMovement (no AI). */
export const setPersonAction: ADTool = {
    key: 'setPersonAction',
    area: 'coverage',
    label: 'Set what a character does in a shot',
    description: 'A character\'s ONE Action in one shot: a movement from the movement library (Stand, Stand talking, Walk, Jog, Sprint, Sit down, Sitting, Stand up, Crouch, Pick up, Push, Draw / aim pistol, Shoot, Sword attack, Punch, Swim, Drive, Dance, Fall dead…). ' +
        'Give the movement\'s name or the screenplay\'s own words ("sits at the counter", "draws a pistol", "swims"); "automatic" = back to the default (walks in the shot → Walk, else Stand). ' +
        'The same as the Action row on the person\'s card in Blocking and in the 3D room (the mannequin plays it there). Free and reversible (Ctrl+Z, one step). ' +
        'If nothing fits it says so: ask the director plainly which movement they mean — never pick one at random.',
    classification: 'reversible',
    params: [SCENE, SHOT, CHARACTER,
        { id: 'action', type: 'string', required: true, description: 'The movement\'s name ("Sit down", "Walk — formal") or the action in words ("sits at the counter"); "automatic" for the default.' }],
    run: guard(async (args) => {
        const d = await dance(), M = await import('@/lib/set3d/movements');
        const sceneId = await sceneIdOf(args.scene);
        const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
        const actorId = await actorIdOf(sceneId, args.character);
        const said = String(args.action ?? '').trim();
        const auto = /^(auto|automatic|default|none)$/i.test(said);
        const mv = auto ? null : M.findMovement(said);
        if (!auto && !mv) throw new Error(`No movement in the library fits "${said}". Ask the director which one they mean (${M.MOVEMENT_GROUPS.map((g) => g.label.toLowerCase()).join(', ')}).`);
        const got = d.setShotPersonAction(sceneId, lineId, actorId, mv?.id ?? null);
        return ok(`Their action in that shot is now: ${got.name}${auto ? ' (automatic)' : ''}.`, { sceneId, lineId, actorId, movementId: mv?.id ?? null, name: got.name });
    }),
};

export const AD_COVERAGE_TOOLS: ADTool[] = [
    readCoverage, approveCoverageLine, addCoverageLine, setShotSubjects, removeCoverageLine, setCoverageLineSize, resizeCoverageLine, coverScene, rebuildShotList, setSceneTurn, addToSceneCast, approveAllCoverageLines,
    setShotCamera, deleteShot, duplicateShot,
    readStoryboard, // storyboard-doors-1 (2026-11-25): in the retired Plays tool's slot (every later tool keeps its place)
    readFloorPlan, setUpFloorPlan, setFloorPlanRoomSize, pickRoom, readRoom, reblockFromScript, moveCoverageCamera, aimCoverageCamera, moveCoverageCharacter, turnCoverageCharacter, giveShotACamera,
    setFloorPlanSetting, turnFloorPlanCompass, describeFloorPlanSide,
    checkCoverageRules, explainFilmRule, markCoverageRuleOnPurpose, undoCoverageRuleOnPurpose,
    describeShotPlacement,
    readBackgroundCast, createBackgroundGroup, addBackgroundSeats, featureFromGroup, unfeatureToGroup,
    placeGroupOnFloorPlan, addGroupWalkPath,
    breakApartGroupSection, setBackgroundSeatLook, featureFromPersonCard, makeBackgroundSeatPicture,

    readLocationSet3D, buildLocationSet3D, openBibleCard,
    readShotBackgroundCrop, makeShotBackgroundCrop,
    moveCameraDuringShot, flipCameraMove, chainCameraMoves, linkShotToNextShot, moveCharacterDuringShot, placeFloorPlanThing, moveDoorOrWindow, showInBlocking, addLibraryLightTool, placeCharacterOnFloorPlan,
    blockShotsTogether, moveCameraAcrossShots, setCharacterStartInShot,
    moveCoverageLight, aimCoverageLight, setCoverageLight, swapCoverageLight, duplicateCoverageLight, removeFloorPlanThing,
    faceCoverageCharacter, setCharacterWalkShape, characterStaysPut, stopCameraMove,
];

/** owner 2026-12-04: the "keep / confirm a line" step is gone — what both old doors (approveCoverageLine,
 *  approveAllCoverageLines) answer. Truthful: they only read the scene; nothing changes. */
const NO_KEEP_STEP = 'Nothing needed: every line in the lined script is already a shot — there is no step to keep or confirm lines any more. Nothing changed.';
