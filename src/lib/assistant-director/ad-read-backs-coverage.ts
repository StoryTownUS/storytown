/** Read-backs (CONFIRMS) — see ad-read-back-kit.ts and docs/ad/truth-checks.md.
 *  Coverage / shot list / background cast / storyboard-shot tools: each reads the SAVED app state after the
 *  step, BY ID, and compares it with what was ASKED (args) where the args name the value — never the tool's
 *  own words. `ctx.changes` (ad-world diff) gives "exactly one added", before-values and side effects. */
import type { BibleEntity, ShotRow } from '@/lib/schema';
import type { CoverageLine, SceneCoverage } from '@/lib/coverage/model';
import type { WorldChange } from './ad-world';
import { cameraMoveOf, holdsStill } from '@/lib/coverage/dance';
import {
    type Confirm, type ConfirmCtx, withAgreement, yes, no, arg, data, str, project, savedCoverage, plural, near, settle, parse,
} from './ad-read-back-kit';

const actions = () => import('@/components/coverage/coverage-actions');
const shotOutsideOf = async (id: string) => (await import('./ad-shot-agreement')).shotOutsideOf(id);
const rowActions = () => import('@/components/coverage/shot-row-actions');
const lib = () => import('@/lib/coverage');

/* ── small readers, all by id ── */
const row = (id: unknown): ShotRow | undefined => project()?.shotRows.find((r) => r.id === str(id));
const entity = (id: unknown): BibleEntity | undefined => project()?.bibleEntities.find((e) => e.id === str(id));
const lineIn = (cov: SceneCoverage | undefined, id: unknown) => cov?.lines.find((l) => l.id === str(id));
const sceneOf = (r: Parameters<Confirm>[1]) => str(data(r).sceneId);
/** Changes whose key starts with this exact prefix (no regex: ids may hold any character). */
const under = (ctx: ConfirmCtx | undefined, prefix: string): WorldChange[] => (ctx?.changes ?? []).filter((c) => c.key.startsWith(prefix));
const added = (ctx: ConfirmCtx | undefined, prefix: string) => under(ctx, prefix).filter((c) => c.before === undefined);
const removed = (ctx: ConfirmCtx | undefined, prefix: string) => under(ctx, prefix).filter((c) => c.after === undefined);
const idOfKey = (key: string) => /\[([^\]]+)\]$/.exec(key)?.[1] ?? key;
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
const LINES = (s: string) => `project.coverage{${s}}.lines[`;
const SHOTS = 'project.shotRows[';

/** "1C" as the shot list shows it, else the id (never throws: a read-back must not crash on a name). */
async function shotName(shotId: string | undefined): Promise<string> {
    if (!shotId) return 'a line with no shot';
    try { return (await actions()).currentShotNames().get(shotId) ?? shotId; } catch { return shotId; }
}

/** The asked people ("Orchestra, ELENA" / Bible ids / "" / "nobody") match the saved subject ids? null = yes, else words. */
function subjectsDiffer(asked: string, saved: readonly string[]): string | null {
    const want = /^(nobody|none|no one)( in particular)?$/i.test(asked) ? [] : asked.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const names = saved.map((id) => ({ id: id.toLowerCase(), name: (entity(id)?.name ?? '').trim().toLowerCase() }));
    const savedWords = names.map((n) => n.name || n.id).join(', ') || 'nobody';
    if (want.length !== saved.length) return `the shot is on ${savedWords}, not "${asked || 'nobody'}"`;
    const miss = want.filter((w) => !names.some((n) => n.id === w || n.name === w));
    return miss.length ? `the shot is on ${savedWords} — "${miss.join(', ')}" is not among them` : null;
}

/** The span the app would give a drag from → to (Rule −1 snaps edges inward) — what was ASKED, as saved ids. */
async function askedSpan(sceneId: string, from: string, to: string) {
    const a = await actions(), L = await lib();
    const span = L.anchorsFromDrag(from, to, a.sceneScriptOf(sceneId).lines);
    return { start: span.start.lineId, end: span.end.lineId };
}

/* ── background cast ── */
const seatOf = (groupId: unknown, seatId: unknown) => (entity(groupId)?.seats ?? []).find((s) => s.id === str(seatId));
function featuredBack(args: Record<string, unknown>, r: Parameters<Confirm>[1]) {
    const d = data(r), c = entity(d.characterId), seat = seatOf(d.groupId, d.seatId);
    if (!c) return { bad: no('the new character is not in the Story Bible') };
    if (c.groupLink?.groupId !== str(d.groupId) || c.groupLink?.seatId !== str(d.seatId)) return { bad: no(`${c.name} is not linked to that seat`) };
    if (!seat) return { bad: no('that seat is not on the group any more') };
    if (seat.featuredId !== c.id) return { bad: no(`the seat ${seat.label} is not marked featured for ${c.name}`) };
    const name = arg(args, 'name');
    if (name && c.name.trim() !== name) return { bad: no(`the character is called "${c.name}", not "${name}"`) };
    const prop = arg(args, 'prop');
    if (prop && str(c.prop).trim() !== prop) return { bad: no(`${c.name} carries "${str(c.prop) || 'nothing'}", not "${prop}"`) };
    return { c, seat };
}

/** "x,y; x,y" → points (same split as the tool). */
const pointsOf = (raw: string) => raw.split(';').map((s) => { const [x, y] = s.split(',').map((v) => Number(v.trim())); return { x, y }; });

/** The scene's coverage did not exist before this step (every change under it is new) — its first open built lines. */
const firstOpen = (ctx: ConfirmCtx | undefined, sceneId: string) => {
    const mine = (ctx?.changes ?? []).filter((c) => c.key.startsWith(`project.coverage{${sceneId}}`));
    return mine.length > 0 && mine.every((c) => c.before === undefined);
};

export const COVERAGE_READ_BACKS: Readonly<Record<string, Confirm>> = {
    /* LIVE LIE: drawLine never looked for a twin, and a throw after the write kept the line → a retry duplicated it. */
    addCoverageLine: async (args, r, ctx) => {
        const s = sceneOf(r), d = data(r), L = await lib(), a = await actions();
        const newLines = added(ctx, LINES(s));
        if (newLines.length !== 1) return no(`${plural(newLines.length, 'line')} were added to the scene, not one`);
        if (idOfKey(newLines[0].key) !== str(d.lineId)) return no('the line that was added is not the one the tool names');
        const shown = a.readSceneCoverage(s);   // sizes as the shot list shows them (withShotList)
        const line = lineIn(shown ?? undefined, d.lineId);
        if (!line) return no('the new line is not in the saved lined script');
        if (!line.shotId || !row(line.shotId)) return no('the new line has no shot in the shot list');
        const newRows = added(ctx, SHOTS);
        if (newRows.length > 1) return no(`${plural(newRows.length, 'shot')} were added to the shot list, not one`);
        const want = await askedSpan(s, arg(args, 'fromLineId'), arg(args, 'toLineId'));
        if (line.start.lineId !== want.start || line.end.lineId !== want.end) {
            return no(`the line runs from script line ${line.start.lineId} to ${line.end.lineId}, not ${want.start} to ${want.end}`);
        }
        const size = L.parseLineSize(arg(args, 'size'));
        const framing = size ? L.framingOfSize(size) : undefined;
        if (framing && line.size !== framing) return no(`the new shot is ${L.framingLabel(line.size)}, not ${L.framingLabel(framing)}`);
        // Same span + size AND on the same people = a twin (two Mediums on different speakers is real coverage).
        const who = (setupId: string) => [...(shown?.setups.find((x) => x.id === setupId)?.subjectIds ?? [])].sort().join(',');
        const twin = (shown?.lines ?? []).find((l) => l.id !== line.id && l.start.lineId === line.start.lineId && l.end.lineId === line.end.lineId && l.size === line.size && who(l.setupId) === who(line.setupId));
        if (twin) return no(`the scene now has TWO ${L.framingLabel(line.size)} lines on the same script lines (${await shotName(twin.shotId)} was already there) — a duplicate`);
        const setup = shown?.setups.find((x) => x.id === line.setupId);
        if (arg(args, 'subjects') && setup) { const off = subjectsDiffer(arg(args, 'subjects'), setup.subjectIds); if (off) return no(off); }
        return yes(`one new solid ${L.framingLabel(line.size)} line ${await shotName(line.shotId)} from ${want.start} to ${want.end}, no other line like it`);
    },

    setShotSubjects: async (args, r) => {
        const d = data(r), setup = savedCoverage(d.sceneId)?.setups.find((x) => x.id === str(d.setupId));
        if (!setup) return no('that camera is not in the scene\'s saved coverage');
        const off = subjectsDiffer(arg(args, 'subjects'), setup.subjectIds);
        if (off) return no(off);
        // shot-agrees-words (A7): "on" is a label — who the FIRST FRAME sees is shotAgreement's answer
        const shotIds = [...new Set((savedCoverage(d.sceneId)?.lines ?? []).flatMap((l) => (l.setupId === setup.id && l.shotId ? [l.shotId] : [])))];
        const { shotAgreementWords } = await actions();
        const unseen = [...new Set(shotIds.flatMap((id) => { const a = shotAgreementWords(id).agreement; return a ? setup.subjectIds.filter((x) => entity(x)?.type === 'character' && !entity(x)?.isGroup && !a.cameraSees.includes(x)) : []; }))];
        const v = yes(`the saved camera is on ${setup.subjectIds.map((id) => entity(id)?.name ?? 'someone').join(', ') || 'nobody in particular'}`,
            unseen.length ? `the first frame does not see ${unseen.map((id) => entity(id)?.name ?? 'someone').join(', ')} — they are named on the camera but not in the shot` : undefined);
        return withAgreement(v, shotIds);
    },

    removeCoverageLine: (_a, r) => {
        const d = data(r);
        if (lineIn(savedCoverage(d.sceneId), d.lineId)) return no('the line is still on the saved lined script');
        return yes('the line is gone from the saved lined script');
    },

    resizeCoverageLine: async (args, r, ctx) => {
        const d = data(r), s = sceneOf(r), line = lineIn(savedCoverage(s), d.lineId);
        if (!line) return no('that line is not in the scene\'s saved lined script');
        const before = parse<CoverageLine>(ctx?.changes.find((c) => c.key === `${LINES(s)}${str(d.lineId)}]`)?.before) ?? line;
        // the edge that stays = otherLineId when given (H-RT-18), else the old OTHER edge (the start for edge=end)
        const startEdge = arg(args, 'edge').toLowerCase() === 'start';
        const want = await askedSpan(s, arg(args, 'otherLineId') || (startEdge ? before.end.lineId : before.start.lineId), arg(args, 'toLineId'));
        if (line.start.lineId !== want.start || line.end.lineId !== want.end) {
            return no(`the saved line runs from ${line.start.lineId} to ${line.end.lineId}, not ${want.start} to ${want.end}`);
        }
        return yes(`the saved line runs from script line ${line.start.lineId} to ${line.end.lineId}`);
    },

    coverScene: (_a, r, ctx) => {
        const d = data(r), s = sceneOf(r), cov = savedCoverage(s);
        const ids = (d.lineIds ?? []) as string[];
        const n = added(ctx, LINES(s)).length;
        // A scene opened for the FIRST time in this step builds its lines from the shots too (openSceneCoverage):
        // then only "every named line is among the new ones" can be asked, not the exact count.
        if (n !== ids.length && !firstOpen(ctx, s)) return no(`${plural(n, 'line')} were added to the scene, but the tool names ${ids.length}`);
        const newIds = new Set(added(ctx, LINES(s)).map((c) => idOfKey(c.key)));
        if (ids.some((id) => !newIds.has(id))) return no('a line the tool names was not added to the scene');
        if (!ids.length) return yes('nothing was added — the scene already had every line it would suggest');
        const bad = ids.filter((id) => !lineIn(cov, id));
        return bad.length ? no(`${plural(bad.length, 'new line')} missing in the saved lined script`) : yes(`${plural(ids.length, 'new line')} in the saved lined script`);
    },

    rebuildShotList: (_a, r, ctx) => {
        const d = data(r), s = sceneOf(r);
        const gone = removed(ctx, SHOTS), names = (d.removed ?? []) as string[];
        if (gone.length !== names.length) return no(`${plural(gone.length, 'shot')} left the shot list, but the tool names ${names.length}`);
        const back = gone.filter((c) => row(idOfKey(c.key)));
        if (back.length) return no(`${plural(back.length, 'removed shot')} still in the shot list`);
        const n = added(ctx, LINES(s)).length;
        if (n !== Number(d.added ?? 0) && !firstOpen(ctx, s)) return no(`${plural(n, 'line')} were added to the scene, but the tool says ${Number(d.added ?? 0)}`);
        return yes(`${plural(gone.length, 'shot')} removed and ${plural(n, 'line')} added in the saved scene`);
    },

    setSceneTurn: (args, r) => {
        const s = sceneOf(r), raw = arg(args, 'line');
        const want = !raw || /^(none|no turn|clear)$/i.test(raw) ? undefined : raw;
        const got = savedCoverage(s)?.turnLineId ?? undefined;
        if (got !== want) return no(want ? `the saved turn is ${got ?? 'not set'}, not ${want}` : `the scene still turns on ${got}`);
        const answer = arg(args, 'answer');
        if (answer && project()?.scenes.find((x) => x.id === s)?.dramaticPurpose !== answer) return no('the scene\'s dramatic purpose did not save');
        return yes(want ? `the saved scene turns on script line ${want}` : 'the saved scene has no turn');
    },

    addToSceneCast: (args, r) => {
        const d = data(r), c = entity(d.characterId), want = arg(args, 'character').toLowerCase();
        if (!c || (c.id.toLowerCase() !== want && c.name.trim().toLowerCase() !== want)) return no(`the character added is not "${arg(args, 'character')}"`);
        const cast = project()?.scenes.find((x) => x.id === sceneOf(r))?.characterIds ?? [];
        return cast.includes(c.id) ? yes(`${c.name} is in the scene's saved cast`) : no(`${c.name} is not in the scene's saved cast`);
    },

    /* LIVE LIE: the old check read only the target shot; followSize moves other shots' app-chosen sizes. */
    setShotCamera: async (args, r, ctx) => {
        const L = await lib(), d = data(r), shot = row(d.shotId);
        if (!shot) return no('that shot is not in the shot list');
        const off: string[] = [];
        for (const k of ['size', 'inFrame', 'angle', 'move', 'lens', 'aperture'] as const) {
            const w = arg(args, k);
            if (!w) continue;
            let want: string | null;
            try { want = L.chosenValue(L.cameraPatch(k, w) as never, k, 'advanced'); } catch {
                const sz = k === 'size' ? L.parseLineSize(w) : null;   // a Simple word ("Close") the card's parser lacks
                want = sz ? L.framingOfSize(sz) : null;
            }
            const got = L.chosenValue(shot, k, 'advanced');
            if (want !== null && got !== want) off.push(`${k} is ${k === 'size' ? L.framingLabel(got as never) : got ?? 'not set'}, not ${w}`);
        }
        if (off.length) return no(`the saved shot's ${off.join('; ')}`);
        const others: string[] = [];
        for (const c of under(ctx, SHOTS)) {
            const id = idOfKey(c.key);
            if (id === shot.id || !c.before || !c.after) continue;
            const b = parse<ShotRow>(c.before)!, a = parse<ShotRow>(c.after)!;
            if (b.shotFraming !== a.shotFraming) others.push(`shot ${await shotName(id)}'s size also changed from ${L.framingLabel(b.shotFraming)} to ${L.framingLabel(a.shotFraming)}`);
        }
        const checked = `the saved shot reads as ${L.readsAs(shot)}`;
        return withAgreement(others.length ? yes(checked, `${others.join('; ')}.`) : yes(checked), [shot.id]);
    },

    deleteShot: (args, r, ctx) => {
        const id = str(data(r).shotId), want = arg(args, 'shot');
        const gone = removed(ctx, SHOTS);
        if (row(id)) return no('the shot is still in the shot list');
        if (gone.length !== 1 || idOfKey(gone[0].key) !== id) return no(`${plural(gone.length, 'shot')} left the shot list, not just the one asked`);
        if (want !== id && row(want)) return no(`the shot deleted is ${id}, but the asked shot ${want} is still in the shot list`);
        const still = Object.entries(project()?.coverage ?? {}).filter(([, cov]) => cov.lines.some((l) => l.shotId === id)).length;
        return still ? no(`the shot's line is still in ${plural(still, 'scene')}'s lined script`) : yes('the shot and its margin line are gone');
    },

    duplicateShot: async (args, r, ctx) => {
        const copy = row(data(r).shotId), want = arg(args, 'shot');
        if (!copy) return no('the copy is not in the shot list');
        const fresh = added(ctx, SHOTS);
        if (fresh.length !== 1 || idOfKey(fresh[0].key) !== copy.id) return no(`${plural(fresh.length, 'shot')} were added, not one copy`);
        const names = await (async () => { try { return (await actions()).currentShotNames(); } catch { return new Map<string, string>(); } })();
        const src = row(want) ?? project()?.shotRows.find((x) => x.id !== copy.id && names.get(x.id)?.toUpperCase() === want.toUpperCase());
        if (!src) return yes(`the copy ${names.get(copy.id) ?? copy.id} is in the shot list`, `the shot "${want}" could not be found again to compare the copy with.`);
        const atMove = String(args.atTheMove) === 'true', split = String(args.forWhatCameraSees) === 'true';
        // Step 7: at the move, each still's app-chosen size follows its own camera
        if (src.sceneId !== copy.sceneId || src.action !== copy.action || (!atMove && src.shotFraming !== copy.shotFraming)) return no(`the copy is not the same shot as ${names.get(src.id) ?? src.id} (scene, words or size differ)`);
        if (atMove || split) {
            if (JSON.stringify(src.techLineIds ?? []) !== JSON.stringify(copy.techLineIds ?? [])) return no('the two shots are not on the same script lines');
            const moving = [src.id, copy.id].filter((id) => Object.values(project()?.coverage ?? {}).some((c) => c.lines.some((l) => l.shotId === id && c.cameraMoves?.[l.id] && !holdsStill(cameraMoveOf(c, l.id)))));
            if (atMove && moving.length) return no(`${moving.map((id) => names.get(id) ?? 'a shot').join(' and ')} still moves, so the split did not make two stills`);
            const { shotAgreementWords } = await actions();
            const sees = shotAgreementWords(copy.id).agreement?.cameraSees.map((id) => entity(id)?.name ?? 'someone').join(', ');
            return withAgreement(yes(`${names.get(copy.id) ?? 'the new shot'} is right after ${names.get(src.id) ?? 'the shot'} on the same script lines with the same words; its first frame sees ${sees || 'nobody'}`), [src.id, copy.id]);
        }
        return yes(`the copy ${names.get(copy.id) ?? copy.id} is in the same scene with the same words and size as ${names.get(src.id) ?? src.id}`);
    },

    giveShotACamera: async (args, r) => {
        const d = data(r), s = sceneOf(r), cov = savedCoverage(s), line = lineIn(cov, d.lineId), want = arg(args, 'shot');
        if (!line) return no('the shot has no line in the scene\'s saved lined script');
        if (line.shotId !== str(d.shotId)) return no('that line belongs to another shot');
        const name = await shotName(line.shotId);
        if (want !== line.shotId && name.toUpperCase() !== want.toUpperCase()) return no(`the camera went to shot ${name}, not ${want}`);
        if (!cov?.setups.some((x) => x.id === line.setupId)) return no(`shot ${name}'s line has no camera in the saved coverage`);
        return yes(`shot ${name} has its line and camera in the saved coverage`);
    },

    markCoverageRuleOnPurpose: async (args, r) => {
        const d = data(r), cov = savedCoverage(d.sceneId);
        if (d.shotId) {   // Step 7: a shot's own warning
            const m = row(d.shotId)?.agreementOnPurpose?.find((x) => x.id === str(d.markId)), f = (await rowActions()).findingsOf(str(d.shotId), await shotOutsideOf(str(d.shotId))).find((x) => x.finding === d.finding);
            if (!m || m.finding !== d.finding) return no('the "on purpose" mark is not saved on the shot');
            if (m.reason !== arg(args, 'reason')) return no('the saved mark does not hold the director\'s reason');
            if (f?.mark?.id !== m.id) return no('the shot still warns');
            return yes(`${await shotName(str(d.shotId))} holds the mark with the director's reason, and that warning is quiet`);
        }
        const b = (cov?.ruleBreaks ?? []).find((x) => x.id === str(d.breakId));
        if (!b) return no('the "on purpose" mark is not in the saved coverage');
        if (b.ruleId !== str(d.ruleId) || !sameSet(b.setupIds, (d.setupIds ?? []) as string[])) return no('the saved mark is for another rule or other cameras');
        const missing = b.setupIds.filter((id) => !cov?.setups.some((x) => x.id === id));
        if (missing.length) return no(`the mark names ${plural(missing.length, 'camera')} not in the scene`);
        if (arg(args, 'reason') && b.reason !== arg(args, 'reason')) return no('the saved mark does not hold the director\'s reason');
        return yes(`the "${b.ruleId}" mark is saved on ${plural(b.setupIds.length, 'camera')} with the director's reason`);
    },

    undoCoverageRuleOnPurpose: async (_a, r, ctx) => {
        const d = data(r), s = sceneOf(r);
        if (d.shotId) {   // Step 7: a shot's own warning
            const f = (await rowActions()).findingsOf(str(d.shotId), await shotOutsideOf(str(d.shotId))).find((x) => x.finding === d.finding);
            if (row(d.shotId)?.agreementOnPurpose?.some((x) => x.finding === d.finding)) return no('the "on purpose" mark is still on the shot');
            if (!f || f.mark) return no('the shot does not warn again');
            return withAgreement(yes(`${await shotName(str(d.shotId))} warns again`), [str(d.shotId)]);
        }
        const gone = removed(ctx, `project.coverage{${s}}.ruleBreaks[`).map((c) => parse<{ id: string; ruleId: string; setupIds: string[] }>(c.before)!);
        if (!gone.length) return no('no "on purpose" mark left the saved coverage');
        const left = (savedCoverage(s)?.ruleBreaks ?? []).filter((b) => gone.some((g) => g.id === b.id || (b.ruleId === g.ruleId && sameSet(b.setupIds, g.setupIds))));
        if (left.length) return no('the "on purpose" mark is still in the saved coverage');
        if (gone.some((g) => g.ruleId !== str(d.ruleId))) return no('a mark for a different rule was taken off');
        return yes(`the "${str(d.ruleId)}" mark is gone from the saved coverage`);
    },

    createBackgroundGroup: async (args, r) => {
        const g = entity((data(r).group as { id?: string } | undefined)?.id);
        const { isBackgroundGroup } = await import('@/lib/background-cast');
        if (!g || !isBackgroundGroup(g)) return no('the group is not in the Story Bible');
        if (g.name.trim() !== arg(args, 'name')) return no(`the group is called "${g.name}", not "${arg(args, 'name')}"`);
        if (args.headcount !== undefined && g.headcount !== Number(args.headcount)) return no(`the group has ${g.headcount ?? 0} people, not ${Number(args.headcount)}`);
        if (arg(args, 'look') && str(g.look).trim() !== arg(args, 'look')) return no('the group\'s look did not save as given');
        return yes(`the Story Bible holds ${g.name} (${plural(g.headcount ?? 0, 'person')})`);
    },

    addBackgroundSeats: async (args, r, ctx) => {
        const d = data(r), g = entity(d.groupId);
        if (!g) return no('the group is not in the Story Bible');
        const { makeSeats } = await import('@/lib/background-cast');
        const want = makeSeats({ section: arg(args, 'section'), rows: Number(args.rows), perRow: Number(args.perRow), ...(args.firstRow !== undefined ? { firstRow: Number(args.firstRow) } : {}) });
        const have = new Set((g.seats ?? []).map((s) => s.id));
        const lost = want.filter((s) => !have.has(s.id));
        if (lost.length) return no(`${plural(lost.length, 'seat')} asked for not on the group (${lost[0].label})`);
        const before = parse<BibleEntity>(ctx?.changes.find((c) => c.key === `project.bibleEntities[${g.id}]`)?.before);
        const gone = (before?.seats ?? []).filter((s) => !have.has(s.id));
        if (gone.length) return no(`${plural(gone.length, 'seat')} that were there before are gone`);
        return yes(`all ${plural(want.length, 'seat')} asked for are on ${g.name}`);
    },

    featureFromGroup: async (args, r) => {
        const f = featuredBack(args, r);
        return f.bad ?? yes(`${f.c!.name} is linked to ${f.seat!.label}, and the seat is marked featured. ${(await import('@/lib/bible-actions')).readBibleEntry(f.c!.id)}`);
    },

    unfeatureToGroup: (_a, r) => {
        const c = entity(data(r).characterId);
        if (!c) return no('the character\'s Story Bible card is gone');
        if (c.groupLink) return no(`${c.name} is still linked to a seat`);
        const seat = (project()?.bibleEntities ?? []).flatMap((e) => e.seats ?? []).find((s) => s.featuredId === c.id);
        return seat ? no(`the seat ${seat.label} is still marked featured for ${c.name}`) : yes(`${c.name} keeps their card; no seat is linked to them`);
    },

    placeGroupOnFloorPlan: (args, r) => {
        const d = data(r), area = savedCoverage(d.sceneId)?.groupAreas?.[str(d.groupId)];
        if (!area || area.points.length < 3) return no('the group has no area on the saved floor plan');
        const raw = arg(args, 'corners');
        if (raw) {
            const want = pointsOf(raw);
            if (want.length !== area.points.length || want.some((p, i) => !near(p.x, area.points[i].x) || !near(p.y, area.points[i].y))) return no('the saved area does not have the corners asked for');
        }
        return yes(`the group's area (${plural(area.points.length, 'corner')}) is on the saved floor plan`);
    },

    addGroupWalkPath: (args, r) => {
        const d = data(r), id = str((d.path as { id?: string } | undefined)?.id);
        const p = (savedCoverage(d.sceneId)?.paths ?? []).find((x) => x.id === id);
        if (!p) return no('the walk path is not on the saved floor plan');
        const g = arg(args, 'group');
        const ge = entity(p.groupId);
        if (g && p.groupId !== g && ge?.name.trim().toLowerCase() !== g.toLowerCase()) return no(`the walk is for ${ge?.name ?? p.groupId}, not ${g}`);
        if (arg(args, 'start')) {
            const [s] = pointsOf(arg(args, 'start')), [e] = pointsOf(arg(args, 'end'));
            if (!near(s.x, p.start.x) || !near(s.y, p.start.y) || !near(e.x, p.end.x) || !near(e.y, p.end.y)) return no('the saved walk does not start and end where asked');
        }
        if (arg(args, 'lineId') && p.lineId !== arg(args, 'lineId')) return no('the saved walk is not tied to that script line');
        return yes('the walk path is on the saved floor plan');
    },

    breakApartGroupSection: async (_a, r, ctx) => {
        const d = data(r), g = entity(d.groupId);
        if (!g) return no('the group is not in the Story Bible');
        const { sectionOfSeat } = await import('@/lib/background-cast');
        const sec = str(d.sectionId);
        const inSec = (g.seats ?? []).filter((s) => sectionOfSeat(s).id === sec);
        if (!inSec.length) return no('the section has no seats on the group');
        const bare = inSec.filter((s) => !s.card);
        if (bare.length) return no(`${plural(bare.length, 'seat')} of the section ${bare.length === 1 ? 'has' : 'have'} no person card`);
        const before = parse<BibleEntity>(ctx?.changes.find((c) => c.key === `project.bibleEntities[${g.id}]`)?.before);
        const was = new Map((before?.seats ?? []).map((s) => [s.id, JSON.stringify(s)]));
        const touched = before ? (g.seats ?? []).filter((s) => sectionOfSeat(s).id !== sec && was.get(s.id) !== JSON.stringify(s)) : [];
        if (touched.length) return no(`${plural(touched.length, 'seat')} outside the section also changed (${touched[0].label})`);
        return yes(`all ${plural(inSec.length, 'seat')} of the section have a person card; no other seat changed`);
    },

    setBackgroundSeatLook: (args, r) => {
        const d = data(r), s = seatOf(d.groupId, d.seatId);
        if (!s?.card) return no('that seat has no person card');
        return str(s.card.look) === arg(args, 'look') ? yes(`${s.label}'s card holds the asked look`) : no(`${s.label}'s card says "${str(s.card.look)}", not the asked look`);
    },

    featureFromPersonCard: async (args, r) => {
        const f = featuredBack(args, r);
        if (f.bad) return f.bad;
        const key = f.seat!.card?.pictureKey;
        if (key && f.c!.media?.imageRef !== key) return no(`${f.c!.name} is featured but does not carry the card's picture`);
        return yes(`${f.c!.name} is linked to ${f.seat!.label}, featured${key ? ', with the card\'s picture' : ''}. ${(await import('@/lib/bible-actions')).readBibleEntry(f.c!.id)}`);
    },

    makeBackgroundSeatPicture: async (_a, r) => {
        const d = data(r), s = seatOf(d.groupId, d.seatId), key = s?.card?.pictureKey;
        if (!key) return no('the person card holds no picture');
        const { isDurablePictureKey } = await import('@/lib/background-cast');
        if (!isDurablePictureKey(key)) return no('the card\'s picture is not a saved file (a temporary link)');
        if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return yes(`${s!.label}'s card holds a saved picture key (file not checked: no browser)`);
        const file = await (await (await import('./ad-landing-check')).liveReaders()).readFile(key);
        return file?.size ? yes(`${s!.label}'s card holds the picture and its file is in the media vault`) : no(`${s!.label}'s card names a picture whose file is not in the media vault`);
    },

    buildLocationSet3D: (_a, r) => {
        const loc = entity(data(r).locationId), set = loc?.set3d;
        if (!loc) return no('the location is not in the Story Bible');
        if (!set) return no(`${loc.name} has no 3D set saved`);
        if (set.status === 'failed') return no(`${loc.name}'s 3D set failed: ${set.error || 'no reason given'}`);
        if (set.status === 'building' && !set.operationId) return no(`${loc.name}'s 3D set has no World Labs job saved — it is not really under way`);
        return yes(`${loc.name}'s 3D set is saved as ${set.status === 'ready' ? 'ready' : 'under way (World Labs job saved)'}`);
    },

    /* set-viewer: the picture is a Bin item (by its key) with its file in the vault, its pose kept, and on the
       location's reference pictures unless the tool SAID the list was full. */
    takeSetPicture: async (_a, r) => {
        const d = data(r), key = str(d.mediaKey), loc = entity(d.locationId);
        if (!key) return no('the tool gave no picture key');
        if (!loc) return no('the location is not in the Story Bible');
        const item = project()?.binAssets?.find((b) => b.mediaKey === key);
        if (!item) return no('the picture is not in the Bin');
        const pose = (item.lineage?.recipe?.params as { pose?: { locationId?: string } } | undefined)?.pose;
        if (pose?.locationId !== loc.id) return no('the Bin item does not keep the camera pose for this location');
        const onRefs = (loc.media?.locationRefs ?? []).includes(key);
        if (d.onRefs === true && !onRefs) return no(`the picture is not on ${loc.name}'s reference pictures`);
        if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return yes(`the set picture is in the Bin${onRefs ? ` and on ${loc.name}'s reference pictures` : ''} (file not checked: no browser)`);
        const file = await (await (await import('./ad-landing-check')).liveReaders()).readFile(key);
        return file?.size ? yes(`the set picture is in the Bin with its file${onRefs ? ` and on ${loc.name}'s reference pictures` : ''}`) : no('the Bin item names a picture whose file is not in the media vault');
    },

    makeShotBackgroundCrop: (_a, r) => {
        const d = data(r), frame = (str(d.frame) || 'start') as 'start' | 'end';
        const crop = savedCoverage(d.sceneId)?.backgroundCrops?.[str(d.lineId)]?.[frame];
        if (!d.mediaKey) return no('the tool gave no picture key');
        if (!crop) return no(`no ${frame}-frame background is saved for that shot`);
        if (crop.mediaKey !== d.mediaKey) return no(`the shot keeps a different ${frame}-frame background than the one made`);
        return crop.cleanError ? yes(`the shot keeps its ${frame}-frame background (raw 3D set view)`, `Clean-up didn't run: ${crop.cleanError}`) : yes(`the shot keeps its ${frame}-frame background`);
    },

    setShotIngredient: (args) => {
        const shot = row(arg(args, 'shotId')), id = arg(args, 'ingredientId'), on = args.on === true;
        if (!shot) return no('that shot is not on the storyboard');
        const isOn = !(shot.ingredientsOff ?? []).includes(id);
        return isOn === on ? yes(`${id} is ${on ? 'on' : 'off'} on the saved shot`) : no(`${id} is still ${isOn ? 'on' : 'off'} on the saved shot`);
    },

    writeShotDescription: (args, r) => {
        const shot = row(arg(args, 'shotId')), want = str(data(r).shotDescription);
        const saved = shot?.shotDescription?.text;
        if (!shot) return no('that shot is not on the storyboard');
        if (!saved?.trim()) return no('the shot holds no description');
        if (saved !== want) return no('the shot holds a different paragraph than the one returned');
        if (arg(args, 'text') && saved.trim() !== arg(args, 'text')) return yes('the shot holds the paragraph', 'the saved paragraph is not word for word the director\'s text.');
        return yes('the shot holds the paragraph shown');
    },

    /* The storyboard card draws its React state (shotStates, synced on render) — read THAT, after React commits. */
    clearScenePictures: async (_a, r) => {
        const ids = ((data(r).shotIds ?? []) as string[]);
        if (!ids.length) return no('no shot was cleared');
        const { getVpbStates } = await import('@/hooks/use-auto-save');
        type St = { shotRowId?: string; image: unknown; imageHistory?: unknown[] };
        const still = () => {
            const st = getVpbStates().shotStates as St[];
            return ids.filter((id) => { const x = st.find((s) => s.shotRowId === id); return !x || !!x.image || !!x.imageHistory?.length; });
        };
        const ok = await settle(() => still().length === 0);
        if (ok) return yes(`${plural(ids.length, 'storyboard card')} show no picture`);
        const left = still();
        return no(`${plural(left.length, 'storyboard card')} still ${left.length === 1 ? 'shows' : 'show'} a picture (or could not be read)`);
    },
    // coverage-page (2026-11-25): the Floor plan's Remove area / walk N × — read the saved plan by id.
    removeGroupArea: (_a, r) => {
        const d = data(r), cov = savedCoverage(d.sceneId);
        if (!cov) return no('the scene has no saved coverage');
        return cov.groupAreas?.[str(d.groupId)] ? no('the group\'s area is still on the saved floor plan') : yes('the group has no area on the saved floor plan');
    },
    removeGroupWalk: (_a, r) => {
        const d = data(r), cov = savedCoverage(d.sceneId);
        if (!cov) return no('the scene has no saved coverage');
        if ((cov.paths ?? []).some((p) => p.id === str(d.pathId))) return no('the walk is still on the saved floor plan');
        return yes(`the walk is gone; the group has ${plural((cov.paths ?? []).filter((p) => p.groupId === str(d.groupId)).length, 'walk')} left`);
    },
    // coverage-page (2026-11-25): each picked shot's saved Size · Angle · Lens = the proposal, marked set by the Cinematographer;
    // and no other shot's camera moved (ctx.changes, by id).
    useCinematographerPicks: (_a, r, ctx) => {
        const picks = (data(r).picks ?? []) as { id: string; shot: string; shotFraming: string; cameraAngle: string; focalLength: string }[];
        if (!picks.length) return no('no shot came back as changed');
        const wrong = picks.filter((p) => { const x = row(p.id); return !x || x.shotFraming !== p.shotFraming || x.cameraAngle !== p.cameraAngle || x.focalLength !== p.focalLength || x.cameraSetBy !== 'cinematographer'; });
        if (wrong.length) return no(`${wrong.map((p) => p.shot).join(', ')} ${wrong.length === 1 ? 'does' : 'do'} not hold the Cinematographer's camera`);
        const ids = new Set(picks.map((p) => p.id));
        const others = new Set(under(ctx, SHOTS).map((c) => /^project\.shotRows\[([^\]]+)\]/.exec(c.key)?.[1]).filter((id): id is string => !!id && !ids.has(id)));
        const said = picks.map((p) => p.shot).join(', ');
        return others.size ? yes(`${said} hold the Cinematographer's camera`, `${plural(others.size, 'other shot')} changed too`) : yes(`${said} hold the Cinematographer's camera; no other shot changed`);
    },
};
