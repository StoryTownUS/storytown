/** Read-backs (CONFIRMS) — see ad-read-back-kit.ts and docs/ad/truth-checks.md.
 *  The floor plan + the dance (Blocking): after the tool, read the SAVED coverage by id (scene → line → actor /
 *  setup / opening) and compare with what was ASKED. Places are said in words read off the saved spot (never the
 *  resolver's label); a door / window the words name must really be where the saved spot is. Every camera link
 *  (chainFrom) that changed and was not asked is a flaw the director must hear. */
import type { Confirm, ConfirmCtx, ChangeVerdict } from './ad-read-back-kit';
import { withAgreement, yes, no, arg, data, str, savedCoverage, near, parse, plural, project, unlinkAsked } from './ad-read-back-kit';
import type { SceneCoverage } from '@/lib/coverage/model';
import type { FloorPlan, Point, RoomOpening } from '@/lib/coverage/types';
import { DOOR_M, standWords as spotWords, cameraMoveOf, holdsStill, nextShotOf, openingOfWords, placeOnPlan } from '@/lib/coverage/dance';
import { openingMid } from '@/lib/coverage/light-outside';
import { hasSpot, insideRoom, roomBounds } from '@/lib/coverage/blocking';
import { northDegOf, planSettingOf } from '@/lib/coverage/compass';
import { ROOM_LIBRARY } from '@/lib/coverage/room-library';
import { isSetRoomId, isWindow, openingCompass } from '@/lib/coverage/room-apply';
import { findLightPreset } from '@/lib/coverage/light-library';
import { blockingLayerOf } from '@/lib/coverage/blocking-layers';
import { moveTermInfo } from '@/lib/coverage/move-terms';
import { moveDirection, parseMoveWithDirection, parseWalkShape, parseWalkWay } from '@/lib/coverage/move-direction';

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const wrap = (d: number) => ((d % 360) + 360) % 360;
const actions = () => import('@/components/coverage/coverage-actions');
/** A spot's words after "toward" / "from" / "to" / "at": the place itself. */
const placeOf = (t: string) => t.replace(/^(?:by|at|on|in|just inside) /, '');
const plain = (t: string) => t.toLowerCase().replace(/^the\s+/, '').trim();

/** The saved coverage of the result's scene, or a loud no. */
function covOf(r: Parameters<Confirm>[1]): { S: string; cov: SceneCoverage } | ChangeVerdict {
    const S = str(data(r).sceneId);
    const cov = savedCoverage(S);
    return cov ? { S, cov } : no(`scene ${S || '?'} has no saved coverage`);
}
/** A camera's name as the director sees it: its shot's name (the saved setup has no label of its own). Never empty. */
async function cameraName(S: string, setupId: string): Promise<string> {
    const L = savedCoverage(S)?.lines.filter((l) => l.setupId === setupId).sort((x, y) => (x.id < y.id ? -1 : 1))[0];
    const label = savedCoverage(S)?.setups.find((s) => s.id === setupId)?.label;
    const n = L ? await shotName(S, L.id) : label;
    return n && n !== L?.id ? `camera ${n}` : 'the camera';
}
const isVerdict = (x: unknown): x is ChangeVerdict => !!x && typeof x === 'object' && 'ok' in x;

/** A shot's name as the director sees it (shot list), else its camera label, else its id. */
async function shotName(S: string, lineId: string): Promise<string> {
    const n = (await actions()).lineLabel(S, lineId);
    if (n !== 'the line') return n;
    const cov = savedCoverage(S), l = cov?.lines.find((x) => x.id === lineId);
    return cov?.setups.find((s) => s.id === l?.setupId)?.label || lineId;
}

/** The words named a door / window: the saved spot must be by THAT opening. problem → no(); flaw → yes(…, flaw). */
function doorCheck(cov: SceneCoverage, words: string, p: Point, actorId?: string): { problem?: string; flaw?: string } {
    if (!words.trim() || !cov.floorPlan.walls.length) return {};
    let o: RoomOpening | null;
    try { o = openingOfWords(cov.floorPlan, words); } catch (e) { return { flaw: e instanceof Error ? e.message : String(e) }; }
    if (o) {
        const d = dist(openingMid(cov.floorPlan, o), p);
        return d > DOOR_M ? { problem: `saved ${spotWords(cov, p, actorId)} (${d.toFixed(1)} m from it), not at the ${plain(o.name)}` } : {};
    }
    const kind = /\b(door|doorway)s?\b/i.test(words) ? 'door' : /\bwindows?\b/i.test(words) ? 'window' : null;
    return kind ? { flaw: `"${words}" names a ${kind}, but this room has none that matches — it was saved ${spotWords(cov, p, actorId)}` } : {};
}

/** Every line whose camera link (chainFrom) changed during the step: before (from ctx.changes) → now (saved). */
function chainDiffs(ctx: ConfirmCtx | undefined, S: string): Map<string, { was?: string; now?: string }> {
    const pre = `project.coverage{${S}}.cameraMoves{`;
    const out = new Map<string, { was?: string; now?: string }>();
    for (const c of ctx?.changes ?? []) {
        if (!c.key.startsWith(pre)) continue;
        const rest = c.key.slice(pre.length), i = rest.indexOf('}'), line = rest.slice(0, i), tail = rest.slice(i + 1);
        // the world keeps a move whole or as leaves (….cameraMoves{L}.chainFrom) — read either
        const was = tail === '' ? parse<{ chainFrom?: string }>(c.before)?.chainFrom : tail === '.chainFrom' ? parse<string>(c.before) : null;
        if (was === null) continue;
        const now = savedCoverage(S)?.cameraMoves?.[line]?.chainFrom;
        if (was !== now) out.set(line, { was, now });
    }
    return out;
}

/** Links that changed but were not asked (`asked`: line → the chainFrom it should have now) → one flaw, in shot names. */
async function linkFlaw(ctx: ConfirmCtx | undefined, S: string, asked: ReadonlyMap<string, string | undefined>): Promise<string | undefined> {
    const said: string[] = [];
    for (const [line, c] of chainDiffs(ctx, S)) {
        if (asked.has(line) && asked.get(line) === c.now) continue;
        const n = await shotName(S, line);
        said.push(c.was && !c.now ? `the link from ${await shotName(S, c.was)} to ${n} is gone too — ${n} now starts on its own`
            : c.was ? `${n} now continues from ${await shotName(S, c.now!)}, not ${await shotName(S, c.was)}`
                : `${n} now continues from ${await shotName(S, c.now!)}`);
    }
    return said.length ? said.join('; ') : undefined;
}

/** H-RT-24/27: an unlink's read-back (every unlink door). `F` = the freed shot: no longer linked, NO link was made anywhere
 *  (any other link change fails), its camera is back to its pre-link camera — and the reply SAYS so, with where it stands. */
async function unlinkVerdict(S: string, cov: SceneCoverage, F: string, r: Parameters<Confirm>[1], ctx: ConfirmCtx | undefined,
    asked: ReadonlyMap<string, string | undefined>): Promise<ChangeVerdict> {
    if (!F) return no('the unlink named no shot');
    const fn = await shotName(S, F), now = cov.cameraMoves?.[F];
    if (now?.chainFrom) return no(`${fn} is still linked to ${await shotName(S, now.chainFrom)}`);
    const made = [...chainDiffs(ctx, S)].filter(([, c]) => c.now).map(([id]) => id);
    if (made.length) return no(`the unlink MADE a link: ${(await Promise.all(made.map((id) => shotName(S, id)))).join(', ')} — an unlink never links`);
    const was = parse<{ beforeLink?: unknown }>((ctx?.changes ?? []).find((c) => c.key === `project.coverage{${S}}.cameraMoves{${F}}`)?.before);
    if (was && was.beforeLink !== undefined && JSON.stringify(now ?? null) !== JSON.stringify(was.beforeLink ?? null)) {
        return no(`${fn}'s camera is not back to what it was before the link`);
    }
    const setup = cov.setups.find((x) => x.id === cov.lines.find((l) => l.id === F)?.setupId);
    const m = now ? cameraMoveOf(cov, F) : null;
    const at = m ? (holdsStill(m) ? `holds still at ${spotWords(cov, m.start)}` : `moves from ${placeOf(spotWords(cov, m.start))} to ${placeOf(spotWords(cov, m.end))}`)
        : setup ? `holds still at its own spot, ${spotWords(cov, setup)}` : 'stands at its own spot';
    const back = data(r).restored === false
        ? `${fn} is unlinked; its camera still starts where the link put it — where it stood before the link was never saved`
        : `${fn} is unlinked and its camera is back to what it was before the link`;
    return yes(`${back}: it ${at}`, await linkFlaw(ctx, S, asked));
}

const shotsOf = (cov: SceneCoverage): string[] => [...new Set(cov.lines.flatMap((l) => (l.shotId ? [l.shotId] : [])))];
const shotsOfSetup = (cov: SceneCoverage, setupId: string): string[] => shotsOf({ ...cov, lines: cov.lines.filter((l) => l.setupId === setupId) });
const touched = (ctx: ConfirmCtx | undefined, prefix: string) => (ctx?.changes ?? []).some((c) => c.key.startsWith(prefix));
const point = (a: Record<string, unknown>): Point | null => {
    const x = Number(a.x), y = Number(a.y);
    return a.x != null && a.y != null && a.x !== '' && a.y !== '' && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
};
const groupNames = (): Record<string, string> => Object.fromEntries((project()?.bibleEntities ?? []).map((e) => [e.id, e.name]));
const sizeOf = (plan: FloorPlan) => { const b = roomBounds(plan); return { w: b.maxX - b.minX, d: b.maxY - b.minY }; };
const r1 = (v: number) => Math.round(v * 10) / 10;

/** A hand start / walk read-back (setCharacterStartInShot, moveCharacterDuringShot): the saved spot in words + the door rule. */
function spotVerdict(cov: SceneCoverage, words: string, p: Point, actorId: string, what: string): ChangeVerdict {
    const c = doorCheck(cov, words, p, actorId);
    return c.problem ? no(`${what}: ${c.problem}`) : yes(`${what} ${spotWords(cov, p, actorId)}`, c.flaw);
}

export const PLAN_READ_BACKS: Readonly<Record<string, Confirm>> = {
    setUpFloorPlan: async (_a, r, ctx) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { S, cov } = g;
        if (!cov.floorPlan.walls.length) return no('the floor plan has no walls saved');
        const people = Object.values(cov.actorPositions);
        const cast = (await actions()).sceneCharacters(S);
        const missing = cast.filter((c) => !people.some((p) => (p.id === c.id || p.name.toLowerCase() === c.name.toLowerCase()) && Number.isFinite(p.x) && Number.isFinite(p.y)));
        if (missing.length) return no(`${missing.map((c) => c.name).join(', ')} ha${missing.length === 1 ? 's' : 've'} no spot on the plan`);
        const noCam = cov.lines.filter((l) => { const s = cov.setups.find((x) => x.id === l.setupId); return !s || !hasSpot(s); });
        if (noCam.length) return no(`${plural(noCam.length, 'shot')} still ha${noCam.length === 1 ? 's' : 've'} no camera on the plan`);
        // "never moves anything already placed": a camera / person that had a spot before must not have moved
        const setupPre = `project.coverage{${S}}.setups[`, actorPre = `project.coverage{${S}}.actorPositions{`;
        const moved = (ctx?.changes ?? []).filter((c) => {
            if (c.before === undefined || c.after === undefined) return false;
            if (c.key.startsWith(actorPre)) return /\}\.(x|y)$/.test(c.key) && Number.isFinite(parse<number>(c.before));
            if (!c.key.startsWith(setupPre)) return false;
            const b = parse<{ x: number; y: number; aim: Point }>(c.before)!, n = parse<{ x: number; y: number }>(c.after)!;
            return hasSpot(b) && (!near(n.x, b.x) || !near(n.y, b.y));
        });
        if (moved.length) return no(`setting up the plan moved ${plural(moved.length, 'thing')} that already had a spot`);
        const { personAtShot } = await actions();
        const room = ROOM_LIBRARY.find((x) => x.id === cov.floorPlan.roomId), moon = (cov.floorPlan.lights ?? []).some((l) => l.kind === 'moon');
        return yes(`the plan ${room ? `is the ${room.name}${moon ? ', moonlit' : ''}` : 'has walls'}, ${plural(people.length, 'person')} placed and ${plural(cov.setups.filter(hasSpot).length, 'camera')} on it${people.length ? `: ${people.map((x) => personAtShot(S, x.id, x).words).join('; ')}` : ''}`);
    },

    setFloorPlanRoomSize: (a, r) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { cov } = g, s = sizeOf(cov.floorPlan as FloorPlan), w = Number(a.widthM), d = Number(a.depthM);
        if (!near(s.w, w, 0.05) || !near(s.d, d, 0.05)) return no(`asked ${w} × ${d} m, the saved room is ${r1(s.w)} × ${r1(s.d)} m`);
        const out = [...Object.values(cov.actorPositions).filter((p) => Number.isFinite(p.x) && !insideRoom(cov.floorPlan, p)).map((p) => p.name),
            ...cov.setups.filter((x) => hasSpot(x) && !insideRoom(cov.floorPlan, x)).map((x) => `camera ${x.label}`)];
        return out.length ? no(`${out.join(', ')} now stand${out.length === 1 ? 's' : ''} outside the walls`) : yes(`the saved room is ${r1(s.w)} × ${r1(s.d)} m; everyone is inside the walls`);
    },

    pickRoom: (a, r) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const plan = g.cov.floorPlan, want = arg(a, 'room').toLowerCase().replace(/^the\s+/, '');
        if (/^(from\s+(the\s+)?)?3d\s*set\b/.test(want) || want.startsWith('set:')) {
            return isSetRoomId(plan.roomId) ? yes('the plan is the room measured from the 3D set') : no(`the plan's room is "${plan.roomId ?? 'none'}", not the 3D set's room`);
        }
        const room = ROOM_LIBRARY.find((x) => x.id === want || x.name.toLowerCase() === want) ?? ROOM_LIBRARY.find((x) => want.length >= 3 && x.name.toLowerCase().startsWith(want));
        if (!room) return no(`"${arg(a, 'room')}" is not a ready room, yet the tool said it laid one`);
        if (plan.roomId !== room.id) return no(`the saved room is "${plan.roomId ?? 'none'}", not the ${room.name}`);
        const s = sizeOf(plan as FloorPlan);
        if (!near(s.w, room.w, 0.05) || !near(s.d, room.d, 0.05)) return no(`the ${room.name} is saved ${r1(s.w)} × ${r1(s.d)} m, not ${room.w} × ${room.d} m`);
        return yes(`the plan is the ${room.name}, ${r1(s.w)} × ${r1(s.d)} m, ${plural((plan.openings ?? []).length, 'door/window')}, ${plural((plan.pieces ?? []).length, 'piece')}`);
    },

    readRoom: (_a, r, ctx) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const roomId = g.cov.floorPlan.roomId;
        if (!isSetRoomId(roomId)) return no('the plan is not the room from the 3D set');
        const scenes = ((data(r).scenes ?? []) as unknown[]).map(str);
        const all = Object.entries(project()?.coverage ?? {}).filter(([, c]) => c.floorPlan.roomId === roomId).map(([id]) => id);
        const missed = all.filter((id) => !scenes.includes(id));
        if (missed.length) return no(`${plural(missed.length, 'scene')} at this location ${missed.length === 1 ? 'was' : 'were'} not given the read room`);
        const n = (c: SceneCoverage) => `${(c.floorPlan.pieces ?? []).length}/${(c.floorPlan.openings ?? []).length}`;
        const off = scenes.filter((id) => { const c = savedCoverage(id); return !c || c.floorPlan.roomId !== roomId || n(c) !== n(g.cov); });
        if (off.length) return no(`${plural(off.length, 'scene')} at this location ${off.length === 1 ? 'does' : 'do'} not hold the same read room`);
        const changed = scenes.some((id) => touched(ctx, `project.coverage{${id}}.floorPlan`));
        return yes(`${plural(scenes.length, 'scene')} hold the read room: ${plural((g.cov.floorPlan.pieces ?? []).length, 'piece')}, ${plural((g.cov.floorPlan.openings ?? []).length, 'door/window')}`,
            changed ? undefined : 'nothing on the floor plan changed — the read found what was already there');
    },

    reblockFromScript: async (a, r, ctx) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { S, cov } = g;
        if (!cov.followsScript) return no('the scene is not saved as following the script for who comes in and goes out');
        if (a.comingsOnly === true) return yes('the scene takes who comes in and goes out from the script now; nobody was moved');
        const { onScript } = await import('@/lib/coverage/script-staging');
        const spots = (await actions()).scriptSpotsOf(S).filter((s) => s.spot);
        const at = (s: (typeof spots)[number]) => cov.actorPositions[s.id] ?? Object.values(cov.actorPositions).find((x) => x.name.toLowerCase() === s.name.toLowerCase());
        const off = spots.filter((s) => { const p = at(s); return !p || !onScript(s, p); });
        if (off.length) return no(`${off.map((s) => s.name).join(', ')} ${off.length === 1 ? 'is' : 'are'} not on the script's spot (${off.map((s) => s.where).join('; ')})`);
        const setupChanges = (ctx?.changes ?? []).filter((c) => c.key.startsWith(`project.coverage{${S}}.setups[`) && c.before && c.after);
        const handMoved = setupChanges.filter((c) => {
            const b = parse<{ x: number; y: number; byHand?: boolean }>(c.before)!, a2 = parse<{ x: number; y: number }>(c.after)!;
            return b.byHand && (!near(a2.x, b.x) || !near(a2.y, b.y));
        });
        if (handMoved.length) return no(`${plural(handMoved.length, 'camera')} the director placed by hand moved`);
        // H-RT-5/6 (owner 2026-11-13): re-block moves MARKS only — who a shot is on, a margin line or a shot row changed = said
        const extra: string[] = [];
        for (const c of setupChanges) {
            const b = parse<{ subjectIds?: string[]; label?: string }>(c.before)!, a2 = parse<{ subjectIds?: string[] }>(c.after)!;
            if (JSON.stringify(b.subjectIds ?? []) !== JSON.stringify(a2.subjectIds ?? [])) extra.push(`who camera ${b.label || '?'} is on changed`);
        }
        const lines = (ctx?.changes ?? []).filter((c) => c.key.startsWith(`project.coverage{${S}}.lines[`)).length;
        if (lines) extra.push(`${plural(lines, 'margin line')} changed`);
        const rows = (ctx?.changes ?? []).filter((c) => c.key.startsWith('project.shotRows[')).length;
        if (rows) extra.push(`${plural(rows, 'shot-list row')} changed or appeared`);
        // the reply IS this read-back: every scripted person's SAVED mark, in place words
        const { personAtShot } = await actions();
        const marks = spots.map((s) => personAtShot(S, at(s)!.id, at(s)!).words);
        return yes(`${marks.join('; ')}; no hand-placed camera moved`, extra.length ? `${extra.join('; ')} — re-block only moves marks` : undefined);
    },

    moveCoverageCamera: async (a, r, ctx) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const id = str(data(r).setupId), s = g.cov.setups.find((x) => x.id === id), want = point(a);
        if (!s) return no('that camera is not in the saved scene');
        const cam = await cameraName(g.S, s.id);
        if (!want || !near(s.x, want.x) || !near(s.y, want.y)) return no(`${cam} is saved at x ${r1(s.x)}, y ${r1(s.y)}, not where asked`);
        const b = parse<{ x: number; y: number; aim: Point }>(ctx?.changes.find((c) => c.key === `project.coverage{${g.S}}.setups[${id}]`)?.before);
        if (b && (!near(s.aim.x - s.x, b.aim.x - b.x, 0.02) || !near(s.aim.y - s.y, b.aim.y - b.y, 0.02))) return withAgreement(yes(`${cam} stands ${spotWords(g.cov, s)}`, 'it no longer looks the same way'), shotsOfSetup(g.cov, s.id));
        return withAgreement(yes(`${cam} stands ${spotWords(g.cov, s)}, looking the same way`), shotsOfSetup(g.cov, s.id));
    },

    aimCoverageCamera: async (a, r) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const s = g.cov.setups.find((x) => x.id === str(data(r).setupId));
        if (!s) return no('that camera is not in the saved scene');
        const cam = await cameraName(g.S, s.id);
        if (data(r).shotId) {   // Step 7: holdEveryone / atShotStart — read who the first frame sees now
            const shotId = str(data(r).shotId), got = (await actions()).shotAgreementWords(shotId).agreement, person = str(data(r).personId);
            if (!got) return no('the shot could not be read back');
            const want = person ? [person] : (data(r).held as string[]);
            const lost = want.filter((id) => !got.cameraSees.includes(id)).map((id) => project()?.bibleEntities.find((e) => e.id === id)?.name ?? 'someone');
            if (lost.length) return no(`the first frame does not see ${lost.join(', ')}`);
            return withAgreement(yes(`the first frame sees ${want.map((id) => project()?.bibleEntities.find((e) => e.id === id)?.name ?? 'someone').join(', ')}`), [shotId]);
        }
        let want = point(a), what = 'the asked spot';
        const who = arg(a, 'character');
        if (who) {
            const all = Object.values(g.cov.actorPositions);
            const people = who.split(/\s*(?:,|\band\b|&)\s*/i).map((n) => n.trim()).filter(Boolean)
                .map((n) => all.find((x) => x.id === n) ?? all.find((x) => x.name.toLowerCase() === n.toLowerCase()));
            if (people.some((p) => !p)) return no(`"${who}" is not everyone on the saved plan`);
            want = { x: people.reduce((t, p) => t + p!.x, 0) / people.length, y: people.reduce((t, p) => t + p!.y, 0) / people.length };
            what = people.length === 1 ? people[0]!.name : `the middle of ${people.map((p) => p!.name).join(', ')}`;
        }
        if (!want) return no('no character or spot was asked to aim at');
        return near(s.aim.x, want.x, 0.05) && near(s.aim.y, want.y, 0.05)
            ? yes(`${cam} is saved looking at ${what}`)
            : no(`${cam} is saved looking toward ${placeOf(spotWords(g.cov, s.aim))}, not at ${what}`);
    },

    moveCoverageCharacter: async (a, r) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const p = g.cov.actorPositions[str(data(r).actorId)], want = point(a);
        if (!p) return no('that character is not on the saved plan');
        return want && near(p.x, want.x) && near(p.y, want.y) ? yes((await actions()).personAtShot(g.S, p.id, p).words) : no(`${p.name} is saved ${spotWords(g.cov, p, p.id)}, not where asked`);
    },

    turnCoverageCharacter: (a, r) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const p = g.cov.actorPositions[str(data(r).actorId)], want = wrap(Number(a.facingDeg));
        if (!p) return no('that character is not on the saved plan');
        return near(wrap(p.facingDeg), want, 0.1) || near(Math.abs(wrap(p.facingDeg) - want), 360, 0.1) ? yes(`${p.name} faces ${wrap(p.facingDeg)}°`) : no(`${p.name} is saved facing ${p.facingDeg}°, not ${want}°`);
    },

    setFloorPlanSetting: (a, r) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const now = planSettingOf(g.cov.floorPlan), want = arg(a, 'setting').toLowerCase();
        return now === want ? yes(`the plan is saved ${now}`) : no(`the plan is saved ${now}, not ${want}`);
    },

    turnFloorPlanCompass: (a, r) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const now = northDegOf(g.cov.floorPlan), want = wrap(Number(a.northDeg));
        return near(wrap(now), want, 0.1) ? yes(`North is saved ${now}° from the top`) : no(`North is saved ${now}°, not ${want}°`);
    },

    describeFloorPlanSide: (a, r, ctx) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const id = str(data(r).sideId), wall = g.cov.floorPlan.walls.find((w) => w.id === id);
        const want = arg(a, 'description').replace(/\s+/g, ' ');
        if (!wall) return no('that side is not on the saved plan');
        if ((wall.description ?? '') !== want) return no(`that side is saved as "${wall.description ?? ''}", not "${want}"`);
        const others = (ctx?.changes ?? []).filter((c) => c.key.startsWith(`project.coverage{${g.S}}.floorPlan.walls[`) && !c.key.startsWith(`project.coverage{${g.S}}.floorPlan.walls[${id}]`));
        return others.length ? no(`${plural(others.length, 'other side')} changed too`) : yes(want ? `that side is saved as "${want}"` : 'that side has no words saved');
    },

    moveCameraDuringShot: async (a, r, ctx) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { S, cov } = g, L = str(data(r).lineId), name = await shotName(S, L);
        const flaw = await linkFlaw(ctx, S, new Map());
        const to = arg(a, 'to');
        if (!to) {
            const said = parseMoveWithDirection(arg(a, 'move'));
            if (!said) return no(`"${arg(a, 'move')}" is not a camera move`);
            const info = moveTermInfo(said.term), m = cov.cameraMoves?.[L];
            if (info.kind === 'still') return m ? no(`${name} still has a travelling move saved after "${info.label}"`) : yes(`${name}'s camera holds still (${info.label})`, flaw);
            if (!m) return no(`${name} has no camera move saved`);
            if (m.term !== said.term) return no(`${name}'s saved move is ${m.term ? moveTermInfo(m.term).label : 'a drawn move'}, not ${info.label}`);
            const dir = moveDirection(cameraMoveOf(cov, L)!);
            if (said.direction && dir !== said.direction) return no(`${name}'s saved ${info.label.toLowerCase()} goes ${dir ?? 'nowhere'}, not ${said.direction}`);
            return yes(`${name}'s camera is saved with a ${info.label.toLowerCase()}${dir ? `, ${dir}` : ''}`, flaw);
        }
        const m = cameraMoveOf(cov, L);
        if (!m) return no(`${name} has no camera move saved`);
        const target = placeOnPlan(cov, to, groupNames()).point;
        const door = doorCheck(cov, to, m.end.aim);
        if (door.problem) return no(`${name}'s move ends looking at ${door.problem}`);
        if (!near(m.end.aim.x, target.x, 0.05) || !near(m.end.aim.y, target.y, 0.05)) return no(`${name}'s move ends looking toward ${placeOf(spotWords(cov, m.end.aim))}, not at ${to}`);
        return yes(`${name}'s camera moves from ${placeOf(spotWords(cov, m.start))} to ${placeOf(spotWords(cov, m.end))}, looking at ${placeOf(spotWords(cov, m.end.aim))}`, [door.flaw, flaw].filter(Boolean).join('; ') || undefined);
    },

    flipCameraMove: async (_a, r, ctx) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { S, cov } = g, L = str(data(r).lineId), name = await shotName(S, L);
        const m = cameraMoveOf(cov, L);
        if (!m) return no(`${name} has no camera move saved`);
        if (!touched(ctx, `project.coverage{${S}}.cameraMoves{${L}}`)) return no(`${name}'s saved camera move did not change`);
        const dir = moveDirection(m);
        if (str(data(r).direction) && dir !== data(r).direction) return no(`${name}'s saved move goes ${dir ?? 'nowhere'}, not ${str(data(r).direction)}`);
        return yes(`${name}'s saved move now goes ${dir ?? 'the other way'}`, await linkFlaw(ctx, S, new Map()));
    },

    stopCameraMove: async (_a, r, ctx) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { S, cov } = g, L = str(data(r).lineId), name = await shotName(S, L);
        // H-RUN-29 (owner 2026-11-13): removing a move KEEPS every camera link — a link the step dropped is a fail
        const m = cov.cameraMoves?.[L] ? cameraMoveOf(cov, L) : null;
        if (m && !holdsStill(m)) return no(`${name} still has a camera move saved`);
        const dropped = await linkFlaw(ctx, S, new Map());
        if (dropped) return no(`removing the move changed a camera link (${dropped}) — links must be kept`);
        const after = Object.entries(cov.cameraMoves ?? {}).filter(([, x]) => x.chainFrom === L).map(([id]) => id);
        const links = [m?.chainFrom ? `still linked from ${await shotName(S, m.chainFrom)}` : '',
            ...(await Promise.all(after.map(async (id) => `${await shotName(S, id)} still continues from it`)))].filter(Boolean);
        return yes(`${name} holds still${links.length ? `; ${links.join('; ')}` : ''}`);
    },

    chainCameraMoves: async (a, r, ctx) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { S, cov } = g, from = str(data(r).from), to = str(data(r).to);
        // H-RT-27: the unlink door — the asked link into "to" is gone, no link was made, the camera is back (said where).
        if (data(r).linked === false || unlinkAsked(a.unlink)) return unlinkVerdict(S, cov, to, r, ctx, new Map([[to, undefined]]));
        const got = cov.cameraMoves?.[to]?.chainFrom;
        const [nf, nt] = [await shotName(S, from), await shotName(S, to)];
        if (got !== from) return no(`${nt} is saved ${got ? `continuing from ${await shotName(S, got)}` : 'starting on its own'}, not from ${nf}`);
        return yes(`${nt} starts where ${nf}'s move ends`, await linkFlaw(ctx, S, new Map([[to, from]])));
    },

    linkShotToNextShot: async (a, r, ctx) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { S, cov } = g, L = str(data(r).lineId), name = await shotName(S, L);
        if (data(r).linked === false || unlinkAsked(a.unlink)) {
            const still = Object.entries(cov.cameraMoves ?? {}).filter(([, m]) => m.chainFrom === L).map(([id]) => id);
            if (still.length) return no(`${await shotName(S, still[0])} still continues from ${name}`);
            const F = str(data(r).freed);
            return unlinkVerdict(S, cov, F, r, ctx, new Map([[F, undefined]]));
        }
        const { scriptLineIdsOf } = await import('@/components/coverage/dance-actions');
        const next = nextShotOf(cov, L, scriptLineIdsOf(S));
        if (!next) return no(`${name} is the last shot — there is no next shot`);
        const nn = await shotName(S, next);
        if (str(data(r).next) && str(data(r).next) !== next) return no(`the link went to ${await shotName(S, str(data(r).next))}, but the next shot is ${nn}`);
        const got = cov.cameraMoves?.[next]?.chainFrom;
        if (got !== L) return no(`${nn} is saved ${got ? `continuing from ${await shotName(S, got)}` : 'starting on its own'}, not from ${name}`);
        return yes(`${nn} starts where ${name}'s move ends`, await linkFlaw(ctx, S, new Map([[next, L]])));
    },

    blockShotsTogether: async (a, r) => {
        const s = await import('@/components/coverage/sequence-actions');
        const now = s.blockTogetherNow();
        if (a.end === true || String(a.end) === 'true') return now ? no('the blocking diagram still shows several shots together') : yes('the blocking diagram shows one shot');
        const S = str(data(r).sceneId);
        if (!now || now.sceneId !== S || now.lineIds.length < 2) return no('the blocking diagram does not show those shots together');
        const d = await import('@/components/coverage/dance-actions');
        const ends = new Set([d.lineIdOfShot(S, arg(a, 'from')), d.lineIdOfShot(S, arg(a, 'to'))]);
        const shown = new Set([now.lineIds[0], now.lineIds[now.lineIds.length - 1]]);
        if ([...ends].some((x) => !shown.has(x))) return no(`the diagram shows ${(await Promise.all(now.lineIds.map((x) => shotName(S, x)))).join(', ')}, not from ${arg(a, 'from')} to ${arg(a, 'to')}`);
        return yes(`the blocking diagram shows ${(await Promise.all(now.lineIds.map((x) => shotName(S, x)))).join(', ')} together`);
    },

    moveCameraAcrossShots: async (a, r, ctx) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { S, cov } = g, ids = ((data(r).lineIds ?? []) as unknown[]).map(str);
        if (ids.length < 2) return no('the move was not cut into two or more shots');
        const d = await import('@/components/coverage/dance-actions');
        const ends = [d.lineIdOfShot(S, arg(a, 'firstShot')), d.lineIdOfShot(S, arg(a, 'lastShot'))];
        if (!ends.includes(ids[0]) || !ends.includes(ids[ids.length - 1])) return no(`the move runs across ${(await Promise.all(ids.map((x) => shotName(S, x)))).join(', ')}, not ${arg(a, 'firstShot')} to ${arg(a, 'lastShot')}`);
        if (!cov.cameraMoves?.[ids[0]]) return no(`${await shotName(S, ids[0])} has no camera move saved`);
        for (let i = 1; i < ids.length; i++) {
            const got = cov.cameraMoves?.[ids[i]]?.chainFrom;
            if (got !== ids[i - 1]) return no(`${await shotName(S, ids[i])} does not continue from ${await shotName(S, ids[i - 1])}`);
        }
        const asked = new Map<string, string | undefined>(ids.map((id, i) => [id, i ? ids[i - 1] : cov.cameraMoves?.[ids[0]]?.chainFrom]));
        const m0 = cameraMoveOf(cov, ids[0])!, mN = cameraMoveOf(cov, ids[ids.length - 1])!;
        const door = doorCheck(cov, arg(a, 'to'), mN.end.aim);
        if (door.problem) return no(`the move ends looking at ${door.problem}`);
        return yes(`${(await Promise.all(ids.map((x) => shotName(S, x)))).join(' → ')} are linked: from ${spotWords(cov, m0.start)} to ${spotWords(cov, mN.end)}`,
            [door.flaw, await linkFlaw(ctx, S, asked)].filter(Boolean).join('; ') || undefined);
    },

    setCharacterStartInShot: async (a, r) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { S, cov } = g, L = str(data(r).lineId), A = str(data(r).actorId);
        const who = cov.actorPositions[A]?.name ?? A, name = await shotName(S, L);
        const got = cov.actorStarts?.[L]?.[A];
        if (/^(true|false)$/i.test(str(a.inRoom)) && !arg(a, 'at')) {
            const { shotStartOf } = await import('@/components/coverage/dance-actions');
            const off = shotStartOf(S, L).offSet.some((o) => o.id === A), want = /^true$/i.test(str(a.inRoom));
            return off === want ? no(`${who} is saved ${off ? 'not in the room' : 'in the room'} in ${name}`) : yes(`${who} is ${want ? 'in the room' : 'not in the room'} in ${name}`);
        }
        if (a.back === true || String(a.back) === 'true') return got ? no(`${who} still has a hand start saved in ${name}`) : yes(`${who} starts in ${name} where the shot before left them`);
        if (!got) return no(`no start is saved for ${who} in ${name}`);
        const now = (await actions()).personAtShot(S, A, undefined, L);
        const v = spotVerdict(cov, arg(a, 'at'), got, A, `in ${name} ${who} starts`);
        return now.off && v.ok ? yes(`the start is saved, but ${now.words}`, now.words) : v;
    },

    moveCharacterDuringShot: async (a, r) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { S, cov } = g, L = str(data(r).lineId), A = str(data(r).actorId);
        const who = cov.actorPositions[A]?.name ?? A, name = await shotName(S, L);
        const end = cov.actorMoves?.[L]?.[A];
        if (!end) return no(`no walk is saved for ${who} in ${name}`);
        const shape = parseWalkShape(arg(a, 'path'));
        if (arg(a, 'path') && (end.path ?? 'straight') !== shape) return no(`${who}'s saved walk is ${end.path ?? 'straight'}, not ${shape}`);
        const from = arg(a, 'from'), start = cov.actorStarts?.[L]?.[A];
        if (from && !start) return no(`no start is saved for ${who} in ${name}, though they were to start at ${from}`);
        if (from && start) { const v = spotVerdict(cov, from, start, A, `in ${name} ${who} starts`); if (!v.ok) return v; }
        const to = arg(a, 'to'), place = to && !parseWalkWay(to) ? to : '';
        const now = (await actions()).personAtShot(S, A, undefined, L);
        const v = spotVerdict(cov, place, end, A, `in ${name} ${who}${start ? ` starts ${spotWords(cov, start, A)} and` : ''} ends`);
        return now.off && v.ok ? yes(`the walk is saved, but ${now.words}`, now.words) : v;
    },

    placeFloorPlanThing: (a, r) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { cov } = g, id = str(data(r).id), kind = arg(a, 'kind');
        const it = kind === 'light' ? (cov.floorPlan.lights ?? []).find((x) => x.id === id) : (cov.floorPlan.pieces ?? []).find((x) => x.id === id);
        if (!it) return no(`no ${kind} "${arg(a, 'name')}" is saved on the plan`);
        if (it.name.toLowerCase() !== arg(a, 'name').toLowerCase()) return no(`the saved ${kind} is called "${it.name}", not "${arg(a, 'name')}"`);
        if (kind === 'light' && arg(a, 'throughWindow')) {
            const w = (cov.floorPlan.openings ?? []).find((o) => o.id === (it as { windowId?: string }).windowId);
            return w && isWindow(w) ? yes(`the ${it.name} comes through the ${plain(w.name)} on the ${openingCompass(cov.floorPlan, w)} side`) : no(`the ${it.name} is not saved coming through a window`);
        }
        const want = point(a);
        if (!arg(a, 'at') && want && (!near(it.x, want.x) || !near(it.y, want.y))) return no(`the ${it.name} is saved ${spotWords(cov, it)}, not where asked`);
        const c = doorCheck(cov, arg(a, 'at'), it);
        return c.problem ? no(`the ${it.name} — ${c.problem}`) : yes(`the ${it.name} is saved ${spotWords(cov, it)}`, c.flaw);
    },

    moveDoorOrWindow: (a, r) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { cov } = g, plan = cov.floorPlan, o = (plan.openings ?? []).find((x) => x.id === str(data(r).id));
        if (!o) return no('that door / window is not on the saved plan');
        const said = arg(a, 'opening');
        if (said !== o.id) {
            let named: RoomOpening | null = null;
            try { named = openingOfWords(plan, said); } catch { named = null; } // ambiguous words: the kind-word check below
            if (named ? named.id !== o.id : !(plain(o.name) === plain(said) || o.kind.replace('-', ' ') === plain(said))) return no(`the ${plain(o.name)} moved, but "${said}" was asked`);
        }
        const compass = openingCompass(plan, o), problems: string[] = [];
        if (arg(a, 'side') && !new RegExp(`\\b${compass}\\b`, 'i').test(arg(a, 'side'))) problems.push(`it is on the ${compass} side, not ${arg(a, 'side')}`);
        if (a.width != null && a.width !== '' && !near(o.w, Number(a.width), 0.01)) problems.push(`it is ${r1(o.w)} m wide, not ${a.width} m`);
        if (a.fromCorner != null && a.fromCorner !== '') {
            const s = sizeOf(plan as FloorPlan), len = o.side === 'North' || o.side === 'South' ? s.w : s.d, m = Number(a.fromCorner);
            if (!near(o.at, m, 0.01) && !near(o.at, len - m, 0.01)) problems.push(`its middle is ${r1(o.at)} m along the side, not ${m} m from a corner`);
        }
        return problems.length ? no(`the ${plain(o.name)}: ${problems.join('; ')}`) : yes(`the ${plain(o.name)} is saved on the ${compass} side, ${r1(o.w)} m wide, its middle ${r1(o.at)} m along it`);
    },

    showInBlocking: async (a, r) => {
        const view = (r.data as { scriptView?: boolean } | undefined)?.scriptView;
        if (typeof view === 'boolean') {   // the "Script | Shot lines" switch: the store holds it
            const now = (await import('@/stores/editor-prefs-store')).useEditorPrefsStore.getState().coverageScriptView;
            return now === view ? yes(`Coverage shows ${now ? 'the Script' : 'the Shot lines'}`) : no(`Coverage still shows ${now ? 'the Script' : 'the Shot lines'}`);
        }
        const layer = blockingLayerOf(a.layer);
        if (!layer) return no(`"${arg(a, 'layer')}" is not a Blocking layer`);
        const hidden = (await import('@/components/coverage/blocking-layer-actions')).blockingHiddenLayers();
        const show = a.show === true || a.show === 'true';
        return hidden.includes(layer) === !show ? yes(`Blocking ${show ? 'shows' : 'hides'} ${layer}; hidden now: ${hidden.join(', ') || 'nothing'}`) : no(`Blocking still ${show ? 'hides' : 'shows'} ${layer}`);
    },

    addLibraryLight: (a, r, ctx) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { S, cov } = g, id = str(data(r).id), l = (cov.floorPlan.lights ?? []).find((x) => x.id === id);
        if (!l) return no('no new light is saved on the plan');
        const want = findLightPreset(arg(a, 'light'));
        if (l.preset !== want.id) return no(`the saved light is "${l.preset ?? l.name}", not the ${want.name}`);
        const added = (ctx?.changes ?? []).filter((c) => c.key.startsWith(`project.coverage{${S}}.floorPlan.lights[`) && c.before === undefined);
        // ponytail: no diff given (a direct confirmChange call) = the by-id read above is all we can check
        if (ctx?.changes.length && (added.length !== 1 || !added[0].key.endsWith(`[${id}]`))) return no(`${plural(added.length, 'light')} were added, not one`);
        if (arg(a, 'throughWindow')) {
            const w = (cov.floorPlan.openings ?? []).find((o) => o.id === l.windowId);
            if (!w) return no(`the ${want.name} is not saved coming through a window`);
        }
        const c = insideRoom(cov.floorPlan, l) ? doorCheck(cov, arg(a, 'at'), l) : {};
        return c.problem ? no(`the ${want.name} — ${c.problem}`) : yes(`the ${want.name} is saved ${insideRoom(cov.floorPlan, l) ? spotWords(cov, l) : 'outside the room'}`, c.flaw);
    },

    placeCharacterOnFloorPlan: async (a, r) => {
        const g = covOf(r); if (isVerdict(g)) return g;
        const { S, cov } = g, p = cov.actorPositions[str(data(r).actorId)];
        if (!p) return no('that character is not on the saved plan');
        const at = arg(a, 'at'), want = point(a);
        if (a.facingDeg != null && String(a.facingDeg).trim() !== '' && !near(wrap(p.facingDeg), wrap(Number(a.facingDeg)), 0.1)) return no(`${p.name} is saved facing ${p.facingDeg}°, not ${a.facingDeg}°`);
        if (/^(?:script|the script|screenplay|the screenplay|where the (?:script|screenplay) says)$/i.test(at) || (!at && !want)) {
            const { onScript } = await import('@/lib/coverage/script-staging');
            const s = (await actions()).scriptSpotsOf(S).find((x) => x.id === p.id || x.name.toLowerCase() === p.name.toLowerCase());
            if (s?.spot && !onScript(s, p)) return no(`${p.name} is saved ${spotWords(cov, p, p.id)}, not where the script says (${s.where})`);
            return withAgreement(yes(`${(await actions()).personAtShot(S, p.id, p).words}${s?.spot ? ', where the script says' : ''}`), shotsOf(cov));
        }
        if (!at && want && (!near(p.x, want.x) || !near(p.y, want.y))) return no(`${p.name} is saved ${spotWords(cov, p, p.id)}, not where asked`);
        const c = doorCheck(cov, at, p, p.id);
        return c.problem ? no(`${p.name} — ${c.problem}`) : withAgreement(yes((await actions()).personAtShot(S, p.id, p).words, c.flaw), shotsOf(cov));
    },
};
