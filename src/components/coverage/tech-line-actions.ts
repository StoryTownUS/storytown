/* ═══════════════════════════════════════════════════════════════
   STEP 3 (owner 2026-11-16) — Coverage shows the TECHNICAL SCRIPT; shots are built ON TOP of its lines.
   THE actions (one action, two doors): the tech script's right-click / double-click on the Coverage page AND the AD
   tools in lib/assistant-director/ad-tech-line-tools.ts call THESE — never a copy. Each change is ONE Ctrl+Z step
   (coverage-undo watches shotRows + every scene's techLines), reads itself back and throws in plain words.

   Shots:  newShotOverLines (one line, or a run = a sequence / long take) · addInsertOnLine (a second shot over the
           same line, Insert size) · mergeShotWithNext · splitShotAtLine (only at a line boundary).
   Lines:  editTechLine · splitTechLine (only at a sentence end) · joinTechLineWithNext · setWhoIsOnLine ·
           removeTechLine (the page/AD ask first; its shots move to the neighbour line — never deleted).
   Read:   rereadScene (ONE AI call for that scene — lib/technical-script/run, the same read as import).
   A shot is never inside half a line: every shot covers WHOLE lines (`wholeRun`). Shots stay attached BY ID through
   every line change; their words / cast follow the lines only where the user did not write their own.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createShotRow, type Framing, type Scene, type ShotRow, type TechLine, type TechPresence, type TechStaging } from '@/lib/schema';
import { coverageStep } from '@/lib/undo/coverage-undo';
import { sentenceRangeOf } from '@/lib/shot-script-link';
import { newTechId, reattachRow, shotFieldsOfLines } from '@/lib/technical-script/apply';
import {
    PRESENCE_CHOICES, castOfLines, coverFields, linesOfShot, scriptOrder, shootable, sourceHash, splitAtSentence, techLinesOfShot,
    techNumbers, techRange, wholeRun, changedTechLines,
} from '@/lib/technical-script/tech-lines';
import { fitStaging, stagingWordsProblem, withStaging } from '@/lib/technical-script/staging';
import { currentShotNames } from './coverage-actions';
import { deleteShot } from './shot-row-actions';

function project() {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    return p;
}
const screenplay = () => useScreenplayStore.getState().document?.lines ?? [];

/** The scene and its technical lines. Throws when it has not been read. */
export function techSceneOf(sceneId: string): Scene & { techLines: TechLine[] } {
    const sc = project().scenes.find((s) => s.id === sceneId);
    if (!sc) throw new Error('That scene is not in this project any more.');
    if (!sc.techLines?.length) throw new Error(`"${sc.heading}" hasn't been read yet — read the script first (Coverage's "Read the script", or the AD's readScriptAgain).`);
    return sc as Scene & { techLines: TechLine[] };
}

/** "line 3" (its number on the page), or the divider. */
export function lineWords(sceneId: string, lineId: string): string {
    const n = techNumbers(techSceneOf(sceneId).techLines).get(lineId);
    return n ? `line ${n}` : 'the divider';
}

function lineOf(sc: { techLines: TechLine[] }, lineId: string): TechLine {
    const t = sc.techLines.find((x) => x.id === lineId);
    if (!t) throw new Error('That line is not in the scene\'s technical script any more.');
    return t;
}
function rowOf(shotId: string): ShotRow {
    const r = project().shotRows.find((x) => x.id === shotId);
    if (!r) throw new Error('That shot is not in this project any more.');
    return r;
}
const nameOf = (shotId: string) => currentShotNames().get(shotId) ?? 'that shot';

/** Margin lines of a shot follow its new screenplay span (sentence ends), so the margin and the row agree. */
function followMargin(sceneId: string, rows: readonly ShotRow[]): void {
    const st = useProjectStore.getState();
    const cov = st.project?.coverage?.[sceneId];
    if (!cov) return;
    const lines = screenplay();
    for (const r of rows) {
        const sp = r.scriptSpans ?? [];
        if (!sp.length) continue;
        const a = sp[0], b = sp[sp.length - 1];
        const la = lines.find((l) => l.id === a.lineId), lb = lines.find((l) => l.id === b.lineId);
        if (!la || !lb) continue;
        const start = { lineId: a.lineId, sentenceIndex: sentenceRangeOf(la.text, a.start, a.end)?.[0] ?? 0 };
        const end = { lineId: b.lineId, sentenceIndex: sentenceRangeOf(lb.text, b.start, b.end)?.[1] ?? 0 };
        for (const l of cov.lines) if (l.shotId === r.id) st.updateCoverageLine(sceneId, l.id, { start, end });
    }
}

/** Write a scene's lines + its shots in script order (ONE store change each), then read back. */
function writeScene(sceneId: string, techLines: TechLine[] | null, sceneRows: ShotRow[], touched: readonly string[]): void {
    const st = useProjectStore.getState();
    if (techLines) st.updateScene(sceneId, { techLines });
    const all = techLines ?? techSceneOf(sceneId).techLines;
    const ordered = scriptOrder(sceneRows, all);
    st.restoreProjectFields({ shotRows: [...project().shotRows.filter((r) => r.sceneId !== sceneId), ...ordered] });
    followMargin(sceneId, ordered.filter((r) => touched.includes(r.id)));
    const back = project();
    const sc = back.scenes.find((s) => s.id === sceneId);
    if (techLines && JSON.stringify(sc?.techLines) !== JSON.stringify(techLines)) throw new Error('The technical script did not save.');
    for (const id of touched) if (!back.shotRows.some((r) => r.id === id)) throw new Error('A shot did not save.');
}

/** Every shot of the scene re-attached after a LINE change: `map` = old line id → the line ids it became. */
function reattachAll(sceneId: string, before: readonly TechLine[], after: TechLine[], map: (id: string) => string[]): { rows: ShotRow[]; touched: string[] } {
    const p = project();
    const sc = { ...techSceneOf(sceneId), techLines: after };
    const lines = screenplay();
    const touched: string[] = [];
    const rows = p.shotRows.filter((r) => r.sceneId === sceneId).map((r) => {
        const had = linesOfShot(r);
        if (!had.length) return r;
        const run = wholeRun(after, had.flatMap(map));
        if (!run.length) return r;
        const was = before.filter((t) => had.includes(t.id));
        const now = after.filter((t) => run.includes(t.id));
        if (run.join() === had.join() && JSON.stringify(was) === JSON.stringify(now)) return r;
        touched.push(r.id);
        return reattachRow(r, run, was, shotFieldsOfLines(now, sc, lines, p.bibleEntities));
    });
    return { rows, touched };
}

/* ═════ shots on lines ═════ */

/** A NEW shot over one line or a run of lines (a sequence / long take). Lines snap to whole lines; dividers are skipped. */
export function newShotOverLines(sceneId: string, lineIds: readonly string[], opts: { framing?: Framing } = {}): { shot: ShotRow; name: string; lines: string[] } {
    return coverageStep('New shot over lines', () => {
        const sc = techSceneOf(sceneId);
        const run = wholeRun(sc.techLines, lineIds);
        if (!run.length) throw new Error('Pick one or more lines of the technical script first (dividers are not shots).');
        const p = project();
        const f = shotFieldsOfLines(sc.techLines.filter((t) => run.includes(t.id)), sc, screenplay(), p.bibleEntities);
        const shot = createShotRow(sceneId, 1e9, f.action, {
            ...f, ...coverFields(run), source: 'user', status: 'draft',
            shotFraming: opts.framing ?? (run.length > 1 ? 'WS' : 'MS'), basedOnSceneRevision: sc.revision ?? 1,
        });
        writeScene(sceneId, null, [...p.shotRows.filter((r) => r.sceneId === sceneId), shot], [shot.id]);
        return { shot: rowOf(shot.id), name: nameOf(shot.id), lines: run };
    });
}

/** An INSERT on one line: a second shot over the same line (default size Insert, a close detail), after the others. */
export function addInsertOnLine(sceneId: string, lineId: string): { shot: ShotRow; name: string } {
    return coverageStep('Add an insert', () => {
        const sc = techSceneOf(sceneId);
        if (lineOf(sc, lineId).kind === 'divider') throw new Error('A divider is not a shot — pick an action or dialogue line.');
        const p = project();
        const f = shotFieldsOfLines([lineOf(sc, lineId)], sc, screenplay(), p.bibleEntities);
        const shot = createShotRow(sceneId, 1e9, f.action, {
            ...f, ...coverFields([lineId]), source: 'user', status: 'draft',
            shotFraming: 'INS', viewType: 'insert', shotFunction: 'insert-detail', basedOnSceneRevision: sc.revision ?? 1,
        });
        writeScene(sceneId, null, [...p.shotRows.filter((r) => r.sceneId === sceneId), shot], [shot.id]);
        return { shot: rowOf(shot.id), name: nameOf(shot.id) };
    });
}

/** The shot right after this one in the scene (script order). */
function nextShot(r: ShotRow): ShotRow | null {
    const rows = project().shotRows.filter((x) => x.sceneId === r.sceneId).sort((a, b) => a.order - b.order);
    return rows[rows.findIndex((x) => x.id === r.id) + 1] ?? null;
}

/** A shot with a picture, a video or takes (TAKES RULE: never deleted). */
const hasTakes = (r: ShotRow) => !!(r.media?.imageRef || r.media?.videoRef || r.imageHistory?.length || r.audioHistory?.length);

/** Merge a shot with the next one: it covers both runs (they must touch). The next shot must have no pictures or
 *  takes (TAKES RULE: never deleted) — its own camera settings go with it. */
export function mergeShotWithNext(shotId: string): { shot: ShotRow; name: string; removed: string } {
    return coverageStep('Merge with the next shot', () => {
        const r = rowOf(shotId);
        const sc = techSceneOf(r.sceneId);
        const name = nameOf(r.id);
        const next = nextShot(r);
        if (!next) throw new Error(`${name} is the last shot of the scene — there is no next shot to merge with.`);
        const nextName = nameOf(next.id);
        if (hasTakes(next)) throw new Error(`${nextName} has pictures or takes, so it is not merged away (takes are never deleted). Nothing changed.`);
        const both = [...new Set([...linesOfShot(r), ...linesOfShot(next)])];
        const run = wholeRun(sc.techLines, both);
        if (!linesOfShot(r).length || !linesOfShot(next).length) throw new Error(`${linesOfShot(r).length ? nextName : name} is on no line of the technical script, so there is nothing to merge.`);
        if (run.length !== both.length) {
            const n = techNumbers(sc.techLines);
            const gap = run.filter((id) => !both.includes(id)).map((id) => n.get(id)).join(', ');
            throw new Error(`${nextName} does not start where ${name} ends (line ${gap} is between them). Nothing changed.`);
        }
        const p = project();
        const merged = reattachRow(r, run, techLinesOfShot(r, sc.techLines), shotFieldsOfLines(sc.techLines.filter((t) => run.includes(t.id)), sc, screenplay(), p.bibleEntities));
        writeScene(r.sceneId, null, p.shotRows.filter((x) => x.sceneId === r.sceneId).map((x) => (x.id === r.id ? merged : x)), [r.id]);
        deleteShot(next.id, { keepMedia: true });
        if (project().shotRows.some((x) => x.id === next.id)) throw new Error(`${nextName} is still in the shot list.`);
        return { shot: rowOf(r.id), name: nameOf(r.id), removed: nextName };
    });
}

/** Split a shot covering several lines at a line: the shot keeps the lines before it, a NEW shot (same camera) takes
 *  that line and the rest. Only at a line boundary — never inside a line. */
export function splitShotAtLine(shotId: string, lineId: string): { first: ShotRow; second: ShotRow; name: string } {
    return coverageStep('Split a shot at a line', () => {
        const r = rowOf(shotId);
        const sc = techSceneOf(r.sceneId);
        const name = nameOf(r.id);
        const own = wholeRun(sc.techLines, linesOfShot(r));
        const k = own.indexOf(lineId);
        if (k < 0) throw new Error(`${name} does not cover that line.`);
        if (k === 0) throw new Error(`${name} starts on that line — split it at one of its later lines.`);
        const p = project(), lines = screenplay();
        const head = own.slice(0, k), tail = own.slice(k);
        const pick = (ids: string[]) => sc.techLines.filter((t) => ids.includes(t.id));
        const first = reattachRow(r, head, pick(own), shotFieldsOfLines(pick(head), sc, lines, p.bibleEntities));
        const ft = shotFieldsOfLines(pick(tail), sc, lines, p.bibleEntities);
        const second = createShotRow(r.sceneId, r.order + 0.5, ft.action, {
            ...ft, ...coverFields(tail), source: 'user', status: 'draft', basedOnSceneRevision: r.basedOnSceneRevision,
            ...(r.shotFraming ? { shotFraming: r.shotFraming } : {}), ...(r.shotComposition ? { shotComposition: r.shotComposition } : {}),
            ...(r.cameraAngle ? { cameraAngle: r.cameraAngle } : {}), ...(r.movement ? { movement: r.movement } : {}),
            ...(r.focalLength ? { focalLength: r.focalLength } : {}), ...(r.aperture ? { aperture: r.aperture } : {}),
        });
        writeScene(r.sceneId, null, [...p.shotRows.filter((x) => x.sceneId === r.sceneId).map((x) => (x.id === r.id ? first : x)), second], [r.id, second.id]);
        return { first: rowOf(r.id), second: rowOf(second.id), name: nameOf(second.id) };
    });
}

/* ═════ the lines themselves ═════ */

/** Change a line's words (the user's own). Its shots stay on it; their words follow where they still said the line. */
export function editTechLine(sceneId: string, lineId: string, text: string): TechLine {
    return coverageStep('Edit a line', () => {
        const sc = techSceneOf(sceneId);
        const words = text.replace(/\s+/g, ' ').trim();
        if (!words) throw new Error('A line cannot be empty — to take it out, use "Remove this line".');
        const old = lineOf(sc, lineId);
        if (old.text === words) return old;
        const after = sc.techLines.map((t) => (t.id === lineId ? { ...withStaging(t, fitStaging(t.staging, words)), text: words } : t));
        const { rows, touched } = reattachAll(sceneId, sc.techLines, after, (id) => [id]);
        writeScene(sceneId, after, rows, touched);
        const back = lineOf(techSceneOf(sceneId), lineId);
        if (back.text !== words) throw new Error('The line did not save its new words.');
        return back;
    });
}

/** Split a line in two at `at` (a character offset) — ONLY where a sentence ends. Its shots cover both halves. */
export function splitTechLine(sceneId: string, lineId: string, at: number): { first: TechLine; second: TechLine } {
    return coverageStep('Split a line', () => {
        const sc = techSceneOf(sceneId);
        const old = lineOf(sc, lineId);
        if (old.kind === 'divider') throw new Error('A divider is not split.');
        const cut = splitAtSentence(old.text, at);
        if (!cut.ok) throw new Error(cut.why);
        const second: TechLine = { ...withStaging(old, fitStaging(old.staging, cut.parts[1])), id: newTechId(), text: cut.parts[1], presence: { ...old.presence }, sourceLineIds: [...old.sourceLineIds] };
        const after = sc.techLines.flatMap((t) => (t.id === lineId ? [{ ...withStaging(t, fitStaging(t.staging, cut.parts[0])), text: cut.parts[0] }, second] : [t]));
        const { rows, touched } = reattachAll(sceneId, sc.techLines, after, (id) => (id === lineId ? [id, second.id] : [id]));
        writeScene(sceneId, after, rows, touched);
        const back = techSceneOf(sceneId);
        return { first: lineOf(back, lineId), second: lineOf(back, second.id) };
    });
}

/** Join a line with the next one (same kind; dialogue = same speaker). Shots of both cover the joined line. */
export function joinTechLineWithNext(sceneId: string, lineId: string): TechLine {
    return coverageStep('Join two lines', () => {
        const sc = techSceneOf(sceneId);
        const i = sc.techLines.findIndex((t) => t.id === lineId);
        const a = lineOf(sc, lineId), b = sc.techLines[i + 1];
        if (!b) throw new Error('That is the last line of the scene — there is no next line to join.');
        if (a.kind === 'divider' || b.kind === 'divider') throw new Error('A divider is never joined with a line.');
        if (a.kind !== b.kind) throw new Error(`An ${a.kind} line joins only with another ${a.kind} line (the next one is ${b.kind}).`);
        if (a.kind === 'dialogue' && a.speaker !== b.speaker) throw new Error('Two dialogue lines join only when the same person says both.');
        const lines = screenplay();
        const sources = [...new Set([...a.sourceLineIds, ...b.sourceLineIds])];
        const clean = !changedTechLines([a, b], lines).length;
        const joined: TechLine = {
            ...a, text: `${a.text.trim()} ${b.text.trim()}`, sourceLineIds: sources, presence: { ...a.presence, ...b.presence },
            ...(a.staging || b.staging ? { staging: [...(a.staging ?? []), ...(b.staging ?? [])] } : {}),
            ...(a.presenceByHand || b.presenceByHand ? { presenceByHand: { ...a.presenceByHand, ...b.presenceByHand } } : {}),
            // a change in either half stays visible after the join
            ...(a.sourceHash || b.sourceHash ? { sourceHash: clean ? sourceHash(lines, sources) : `${a.sourceHash ?? ''}|${b.sourceHash ?? ''}` } : {}),
        };
        const after = sc.techLines.filter((t) => t.id !== b.id).map((t) => (t.id === a.id ? joined : t));
        const { rows, touched } = reattachAll(sceneId, sc.techLines, after, (id) => (id === b.id ? [a.id] : [id]));
        writeScene(sceneId, after, rows, touched);
        return lineOf(techSceneOf(sceneId), a.id);
    });
}

/** Who is on a line: present / mentioned / photo / memory / voice, or null = not on this line. The cast of shots on
 *  the line follows (only where the shot's cast was still the lines' own — your cast edits stay). */
export function setWhoIsOnLine(sceneId: string, lineId: string, personId: string, state: TechPresence | null): TechLine {
    return coverageStep('Who is on a line', () => {
        const sc = techSceneOf(sceneId);
        const old = lineOf(sc, lineId);
        if (old.kind === 'divider') throw new Error('A divider has nobody on it.');
        if (state && !PRESENCE_CHOICES.some((c) => c.id === state)) throw new Error(`"${state}" is not one of: ${PRESENCE_CHOICES.map((c) => c.id).join(', ')}.`);
        if (!project().bibleEntities.some((e) => e.id === personId && e.type === 'character')) throw new Error('That person is not a character in the Story Bible.');
        const presence = { ...old.presence };
        if (state) presence[personId] = state; else delete presence[personId];
        const after = sc.techLines.map((t) => (t.id === lineId ? { ...t, presence, presenceByHand: { ...t.presenceByHand, [personId]: state } } : t));
        const { rows, touched } = reattachAll(sceneId, sc.techLines, after, (id) => [id]);
        writeScene(sceneId, after, rows, touched);
        const back = lineOf(techSceneOf(sceneId), lineId);
        if ((back.presence[personId] ?? null) !== state) throw new Error('Who is on the line did not save.');
        return back;
    });
}

/** Where a person is on a line and how (Step 5): the director's own — a re-read keeps it. null = the line says nothing
 *  about them. One per person; only someone in the room on that line. */
export function setStagingOnLine(sceneId: string, lineId: string, personId: string, staged: Pick<TechStaging, 'does' | 'place'> | null): TechLine {
    return coverageStep('Where someone is on a line', () => {
        const sc = techSceneOf(sceneId);
        const old = lineOf(sc, lineId);
        const who = project().bibleEntities.find((e) => e.id === personId && e.type === 'character');
        if (!who) throw new Error('That person is not a character in the Story Bible.');
        if (!castOfLines([old]).includes(personId)) throw new Error(`${who.name} is not in the room on ${lineWords(sceneId, lineId)} — set who is on the line first.`);
        const bad = staged && stagingWordsProblem(staged, project().bibleEntities.filter((e) => e.type === 'character').map((e) => e.name));
        if (bad) throw new Error(`${bad[0].toUpperCase()}${bad.slice(1)}. Nothing changed.`);
        const mine: TechStaging = {
            who: personId, ...(staged?.does ? { does: staged.does } : {}),
            ...(staged?.place ? { place: { noun: staged.place.noun.trim(), relation: staged.place.relation } } : {}),
            quote: old.staging?.find((s) => s.who === personId)?.quote ?? old.text, by: 'hand',
        };
        const after = sc.techLines.map((t) => (t.id === lineId ? { ...t, staging: [...(t.staging ?? []).filter((s) => s.who !== personId), mine] } : t));
        writeScene(sceneId, after, project().shotRows.filter((r) => r.sceneId === sceneId), []);
        const back = lineOf(techSceneOf(sceneId), lineId);
        if (JSON.stringify(back.staging?.filter((s) => s.who === personId)) !== JSON.stringify([mine])) throw new Error('Where they are on the line did not save.');
        return back;
    });
}

/** Take a line out of the technical script (the caller ASKS first). Its shots move to the line before (else after) —
 *  shots are never deleted. The scene's only line cannot go. */
export function removeTechLine(sceneId: string, lineId: string): { movedShots: string[]; to: string | null } {
    return coverageStep('Remove a line', () => {
        const sc = techSceneOf(sceneId);
        const old = lineOf(sc, lineId);
        const i = sc.techLines.indexOf(old);
        const cams = shootable(sc.techLines);
        const to = old.kind === 'divider' ? null
            : (sc.techLines.slice(0, i).reverse().find((t) => t.kind !== 'divider') ?? sc.techLines.slice(i + 1).find((t) => t.kind !== 'divider'))?.id ?? null;
        if (old.kind !== 'divider' && (!to || cams.length < 2)) throw new Error('It is the only line of the scene — it stays (its shots need a line).');
        const after = sc.techLines.filter((t) => t.id !== lineId);
        const onIt = project().shotRows.filter((r) => r.sceneId === sceneId && linesOfShot(r).includes(lineId)).map((r) => r.id);
        const { rows, touched } = reattachAll(sceneId, sc.techLines, after, (id) => (id === lineId ? (to ? [to] : []) : [id]));
        writeScene(sceneId, after, rows, touched);
        const back = project();
        for (const id of onIt) if (!back.shotRows.some((r) => r.id === id)) throw new Error('A shot was lost while removing the line.');
        return { movedShots: onIt.map(nameOf), to: to ? lineWords(sceneId, to) : null };
    });
}

/** Re-read ONE scene with the AI (the screenplay changed there): the same read as import, for that scene only.
 *  Matching lines keep their ids; shots on vanished lines move to the nearest line, marked "check this shot". */
export async function rereadScene(sceneId: string) {
    const { readTechnicalScript } = await import('@/lib/technical-script/run');
    return readTechnicalScript({ sceneId });
}

/** The scene's lines whose screenplay words changed since the read (ids). */
export function changedLinesOf(sceneId: string): string[] {
    const sc = project().scenes.find((s) => s.id === sceneId);
    return changedTechLines(sc?.techLines ?? [], screenplay());
}

/** Line references from the AD: "3", "line 3", "3-5", a tech line id → ids (whole lines). Throws in plain words. */
export function techLineIdsOf(sceneId: string, ref: string): string[] {
    const sc = techSceneOf(sceneId);
    const want = String(ref ?? '').trim();
    const byNumber = (n: number) => {
        const id = [...techNumbers(sc.techLines)].find(([, k]) => k === n)?.[0];
        if (!id) throw new Error(`The scene's technical script has no line ${n} (it has ${shootable(sc.techLines).length}).`);
        return id;
    };
    const m = /^(?:lines?\s*)?(\d+)\s*(?:[-–to]+\s*(\d+))?$/i.exec(want);
    if (m) return techRange(sc.techLines, byNumber(Number(m[1])), byNumber(Number(m[2] ?? m[1])));
    const ids = want.split(/[\s,]+/).filter(Boolean);
    if (ids.length && ids.every((id) => sc.techLines.some((t) => t.id === id))) return wholeRun(sc.techLines, ids);
    throw new Error(`"${want}" is not a line of this scene — use its number (3, or 3-5) or its id from readTechScript.`);
}
