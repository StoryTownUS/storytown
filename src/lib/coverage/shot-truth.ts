/* ═══════════════════════════════════════════════════════════════
   STEP 1 (COVERAGE-PLAN.md §1b, §3, §4): ONE source of truth.

   The shot list (`project.shotRows`) is the boss for a shot's NAME, ORDER, SIZE and LENS.
   Coverage keeps no copy of them. This file is the only bridge:

     sceneShots(shots, sceneId)        the scene's shots in shot-list order (exactly the shot list's sort)
     shotListNames(scenes, shots, sl)  shotId → the name the SHOT LIST row shows. NO new naming: the shot list's
                                       rule — formatShotLabel(Sc.N, place) (via setupLabel, test-pinned equal) with
                                       the shot list's scene number (script order, scriptSceneOrder = ShotListPanel's
                                       Sc.N); getShotLabel's project-order number for a scene not in the script.
     withShotList(cov, shots, names)   the coverage AS SHOWN: every name/size/lens/order read from the shot row
     stripShotCopies(cov)              what is SAVED: Coverage's own additions only (no label/size/lens copy)
     linesWithoutShot(cov, shots)      margin lines with no live shot row (each one IS a shot → give it a row)
     shotRowForLine(line, setup, ids)  the new shot row's fields for such a line (its old saved size/lens move
                                       INTO the shot row — once — then the copy is gone; nothing invented)

   PURE: no React, no store, no randomness. Identity by id.
   ═══════════════════════════════════════════════════════════════ */

import type { Framing, Scene, ShotRow } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { scriptSceneOrder } from '@/lib/script-scene-order';
import { sceneShotLetters } from '@/lib/shot-letters';
import { sentenceOffsets, type ScriptSpan } from '@/lib/shot-script-link';
import { type CoverageLine, type SceneCoverage, type ScriptAnchor } from './model';
import { anchorsFromDrag, framingLabel, isCameraLine, simpleSizeOf } from './lining';
import { dialogueBlocks, insertWordIn } from './propose';
import { whomToHold } from './blocking';
import type { ShotRead } from '@/lib/shot-read';
import type { CameraSetup } from './types';
import { NON_FILMABLE_LINE_TYPES } from '@/lib/beat-extractor';

/** The scene's shots in shot-list order: by `order`, a stable sort (the shot list's `shotsForScene`). */
export function sceneShots(shots: readonly ShotRow[], sceneId: string): ShotRow[] {
    return shots.filter((r) => r.sceneId === sceneId).sort((a, b) => a.order - b.order);
}

/**
 * Every shot's name exactly as the shot list row shows it: `formatShotLabel(Sc.N, place)` where Sc.N is the
 * scene's number in the shot list (script order — Klotho's only scene is Sc.1 → 1A…1S, never 4A).
 * A scene whose heading is not in the script keeps getShotLabel's name (project scene order).
 * Nothing here invents a name: `setupLabel` IS formatShotLabel's rule (pinned equal by a test — coverage-model
 * "setup labels match the storyboard shot naming exactly" + coverage-step1 (a)). TRAP: lib/coverage must NOT
 * import '@/lib/shot-label' — it pulls posthog.tsx (via shot-display), which breaks the offline AD MCP server.
 */
export function shotListNames(scenes: Scene[], shots: ShotRow[], screenplayLines: ScreenplayLine[]): Map<string, string> {
    const names = new Map<string, string>();
    const numbered = new Map(scriptSceneOrder(scenes, screenplayLines).ordered.map((o) => [o.scene.id, o.number]));
    // getShotLabel's number for a scene not in the script: its place in project scene order
    const projectNumber = new Map([...scenes].sort((a, b) => a.order - b.order).map((s, i) => [s.id, i + 1]));
    for (const scene of scenes) {
        const n = numbered.get(scene.id) ?? projectNumber.get(scene.id)!;
        // shot-box-tie Part 3: the shot's STORED letter (lib/shot-letters is pure — safe for the AD MCP child)
        const rows = sceneShots(shots, scene.id);
        const letters = sceneShotLetters(rows);
        rows.forEach((r) => names.set(r.id, `${n}${letters.get(r.id)}`));
    }
    return names;
}

/**
 * The coverage AS SHOWN. For every line whose shot row exists: the line's size is the shot's size
 * (`undefined` = no size yet — never a default). Each setup takes the name, size, lens and cut order of its
 * FIRST shot in shot-list order. A setup/line with no live shot row has no name ('') and no size.
 * Lines come back in shot-list order (lines without a shot row last, by id).
 */
export function withShotList(cov: SceneCoverage, shots: readonly ShotRow[], names: ReadonlyMap<string, string>): SceneCoverage {
    const ordered = sceneShots(shots, cov.sceneId);
    const rank = new Map(ordered.map((r, i) => [r.id, i]));
    const byId = new Map(ordered.map((r) => [r.id, r]));
    const shotOf = (l: CoverageLine) => (l.shotId ? byId.get(l.shotId) : undefined);

    const lines = cov.lines.map((l): CoverageLine => {
        const { size: _copy, ...rest } = l;
        const shot = shotOf(l);
        return shot?.shotFraming ? { ...rest, size: shot.shotFraming } : rest;
    }).sort((a, b) => {
        const ra = a.shotId !== undefined ? rank.get(a.shotId) : undefined;
        const rb = b.shotId !== undefined ? rank.get(b.shotId) : undefined;
        if (ra !== undefined && rb !== undefined) return ra - rb || (a.id < b.id ? -1 : 1);
        if (ra !== undefined) return -1;
        if (rb !== undefined) return 1;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    const setups = cov.setups.map((s): CameraSetup => {
        const { framing: _f, lens: _l, ...rest } = s;
        const idx = lines.findIndex((l) => l.setupId === s.id && shotOf(l));
        const first = idx >= 0 ? shotOf(lines[idx]) : undefined;
        if (!first) return { ...rest, label: '' };
        const view: CameraSetup = { ...rest, label: names.get(first.id) ?? '', order: (rank.get(first.id) ?? 0) + 1 };
        if (first.shotFraming) view.framing = first.shotFraming;
        if (first.focalLength) view.lens = first.focalLength;
        return view;
    });
    return { ...cov, setups, lines };
}

/** What is SAVED: no copied name, size or lens (the shot list holds them). Everything Coverage adds stays. */
export function stripShotCopies(cov: SceneCoverage): SceneCoverage {
    const { ticks: _clock, ...saved } = cov;
    return {
        ...saved,
        setups: cov.setups.map((s) => {
            const { framing: _f, lens: _l, ...rest } = s;
            return { ...rest, label: '' };
        }),
        lines: cov.lines.map((l) => {
            const { size: _s, ...rest } = l;
            return rest;
        }),
    };
}

/** Margin lines with no live shot row (no shotId, or its shot is gone): each one IS a shot and needs a row. By id. */
export function linesWithoutShot(cov: SceneCoverage, shots: readonly ShotRow[]): CoverageLine[] {
    const live = new Set(sceneShots(shots, cov.sceneId).map((r) => r.id));
    return cov.lines.filter((l) => !l.shotId || !live.has(l.shotId)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * The new shot row for a line that has none: linked to the script lines it covers. `scriptLineIds` = the
 * scene's script line ids in order when known; otherwise the setup's own lineIds (when this is its only line)
 * or just the line's two ends. An OLD saved size/lens on the line or its setup moves into the shot row here —
 * the only place it is read — and nothing is invented: no saved size = no size (`shotFraming: undefined`).
 */
export function shotRowForLine(line: CoverageLine, setup: CameraSetup | undefined, scriptLineIds?: readonly string[] | null, onlyLineOfSetup = false): Partial<ShotRow> {
    let sourceLineIds: string[];
    const span = scriptLineIds ? lineSpanIds(line, scriptLineIds) : null;
    if (span) sourceLineIds = span;
    else if (onlyLineOfSetup && setup?.lineIds.length) sourceLineIds = [...setup.lineIds];
    else sourceLineIds = [...new Set([line.start.lineId, line.end.lineId].filter(Boolean))];
    const framing = line.size ?? setup?.framing;
    const lens = setup?.lens && setup.lens !== 'none' ? setup.lens : undefined;
    return {
        sourceLineIds,
        shotFraming: framing,
        ...(lens ? { focalLength: lens } : {}),
        characterIds: [...(setup?.subjectIds ?? [])],
        source: 'user',
    };
}

/** True when saved coverage still carries a copied name, size or lens (an old save) — stripShotCopies cleans it. */
export function hasShotCopies(cov: SceneCoverage): boolean {
    return cov.setups.some((s) => s.label !== '' || s.framing !== undefined || s.lens !== undefined)
        || cov.lines.some((l) => l.size !== undefined);
}

/**
 * THE Coverage page guard: does opening this already-covered scene need `openSceneCoverage`? Yes when it carries
 * old copies, a line has no shot row, or (with the scene's script lines) a line edge breaks Film Rule −1 / a row's
 * link disagrees with its line (`lineLinkSync`). No script lines yet → the first two only (never a guess).
 * TRAP (t_d1b7e586, Maya 1F): the guard once skipped the third — a clean save whose Wide started on the heading
 * never reached the 2026-10-30 migration on a reload. Every open-time fix the page relies on must be asked here.
 */
export function coverageNeedsOpen(cov: SceneCoverage, shots: ShotRow[], sceneLines: readonly ScreenplayLine[] | null): boolean {
    if (hasShotCopies(cov) || linesWithoutShot(cov, shots).length > 0) return true;
    if (!sceneLines) return false;
    const sync = lineLinkSync(cov, shots, sceneLines);
    return sync.lineEnds.length > 0 || sync.rows.length > 0;
}

/**
 * The shot rows Coverage must ADD so every margin line is a shot (linesWithoutShot), by line id, with their
 * fields (shotRowForLine). The caller makes the rows (ids, order = after the scene's last shot — appended,
 * so no existing shot is renamed or moved) and links each line by `shotId`.
 */
export function shotRowsToAdd(cov: SceneCoverage, shots: readonly ShotRow[], scriptLineIds?: readonly string[] | null): { lineId: string; fields: Partial<ShotRow> }[] {
    return linesWithoutShot(cov, shots).map((l) => {
        const setup = cov.setups.find((s) => s.id === l.setupId);
        const only = cov.lines.filter((x) => x.setupId === l.setupId).length === 1;
        return { lineId: l.id, fields: shotRowForLine(l, setup, scriptLineIds, only) };
    });
}

/* ─── STEP 2 note 6: an old margin-only line that DUPLICATES an existing shot joins that shot ─── */

/** One join: margin line `lineId` (no shot row) becomes part of shot `shotId`. `same` = it covers exactly that
 *  shot's script lines and the shot had no margin line on the script (its placeholder lines `dropLineIds` go);
 *  `inside` = it lies fully inside that shot's script lines. */
export interface MarginJoin { lineId: string; shotId: string; kind: 'same' | 'inside'; dropLineIds: string[] }

const isPlaced = (l: CoverageLine) => l.start.lineId !== '' && l.end.lineId !== '';

/**
 * The script lines a shot ROW covers (its sourceLineIds, else its exact-word spans' lines).
 * TRAP (Film Rule −1, owner 2026-10-30): NO heading fallback. An establishing row with no lines covers
 * nothing — a heading is never a shot (the directing engine now gives that row real lines).
 */
export function shotScriptLines(shot: ShotRow, scriptLineIds: readonly string[]): string[] {
    const own = shot.sourceLineIds?.length ? shot.sourceLineIds : [...new Set((shot.scriptSpans ?? []).map((s) => s.lineId))];
    return own.filter((id) => scriptLineIds.includes(id));
}

/* ─── 2026-10-30 (owner): the shot row's script link FOLLOWS its margin line ─── */

/** Every script line from a line's start to its end (script order, both ends in), or null when an end is not
 *  among `scriptLineIds` (an unplaced line, or a scene not in the screenplay). The ONE slice shotRowForLine uses. */
export function lineSpanIds(line: Pick<CoverageLine, 'start' | 'end'>, scriptLineIds: readonly string[]): string[] | null {
    const a = scriptLineIds.indexOf(line.start.lineId), b = scriptLineIds.indexOf(line.end.lineId);
    if (a < 0 || b < 0) return null;
    return scriptLineIds.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** The words of a sentence range of one line (same splitter as the anchors), else the whole line, trimmed. */
function spanOfLine(l: ScreenplayLine, fromSentence: number | null, toSentence: number | null): ScriptSpan | null {
    const text = l.text ?? '';
    const lead = text.length - text.trimStart().length;
    let start = lead, end = text.trimEnd().length;
    if (fromSentence !== null || toSentence !== null) {
        const ss = sentenceOffsets(text);
        if (ss.length) {
            if (fromSentence !== null) start = ss[Math.min(Math.max(0, fromSentence), ss.length - 1)].start;
            if (toSentence !== null) end = ss[Math.min(Math.max(0, toSentence), ss.length - 1)].end;
        }
    }
    if (end <= start) return null;
    return { lineId: l.id, start, end, quote: text.slice(start, end) };
}

/**
 * A margin line's moment as a shot row's script link: `sourceLineIds` = every script line from start to end,
 * `scriptSpans` = their exact words (the start / end sentence on the edge lines). Same shape the shot list,
 * its hover and the picture already read — so the row text and the highlight ARE the line. null = the line is
 * not on this scene's script (unplaced, or an end id is gone).
 */
export function lineScriptLink(line: Pick<CoverageLine, 'start' | 'end'>, sceneLines: readonly ScreenplayLine[]): { sourceLineIds: string[]; scriptSpans: ScriptSpan[] } | null {
    const ids = sceneLines.map((l) => l.id);
    const span = lineSpanIds(line, ids);
    if (!span) return null;
    const a = ids.indexOf(line.start.lineId), b = ids.indexOf(line.end.lineId);
    const [top, bottom] = a <= b ? [line.start, line.end] : [line.end, line.start];
    const scriptSpans: ScriptSpan[] = [];
    for (const id of span) {
        const l = sceneLines[ids.indexOf(id)];
        const s = spanOfLine(l, id === top.lineId ? top.sentenceIndex : null, id === bottom.lineId ? bottom.sentenceIndex : null);
        if (s) scriptSpans.push(s);
    }
    return { sourceLineIds: span, scriptSpans };
}

const sameIds = (a: readonly string[] | undefined, b: readonly string[]) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);
const sameSpans = (a: readonly ScriptSpan[] | undefined, b: readonly ScriptSpan[]) =>
    !!a && a.length === b.length && a.every((s, i) => s.lineId === b[i].lineId && s.start === b[i].start && s.end === b[i].end && s.quote === b[i].quote);

/** What to write so every placed margin line obeys Film Rule −1 at its edges and its shot row's link = the line. */
export interface LineLinkSync {
    /** Lines whose start/end sat on a heading / cue / parenthetical / transition → their snapped ends. */
    lineEnds: { lineId: string; start: ScriptAnchor; end: ScriptAnchor }[];
    /** Shot rows whose link disagreed with their line → the line's link. */
    rows: { shotId: string; sourceLineIds: string[]; scriptSpans: ScriptSpan[] }[];
}

/**
 * The load migration + the after-every-edit sync (pure, by id). For each PLACED line with a live shot row (in
 * line-id order): snap its ends (Rule −1, `anchorsFromDrag`'s rule: inward to action / dialogue) and re-link its
 * row to it. A row with no margin line is never touched; a line with nothing a camera can see is left as it is
 * (never re-linked to a heading). A shot with two lines follows the first by id. Already in step → empty.
 */
export function lineLinkSync(cov: SceneCoverage, shots: readonly ShotRow[], sceneLines: readonly ScreenplayLine[]): LineLinkSync {
    const out: LineLinkSync = { lineEnds: [], rows: [] };
    const live = new Map(sceneShots(shots, cov.sceneId).map((r) => [r.id, r]));
    const ids = sceneLines.map((l) => l.id);
    const done = new Set<string>();
    for (const l of [...cov.lines].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))) {
        if (!isPlaced(l) || !lineSpanIds(l, ids)) continue;
        let ends = { start: l.start, end: l.end };
        const a = sceneLines[ids.indexOf(l.start.lineId)], b = sceneLines[ids.indexOf(l.end.lineId)];
        if (!isCameraLine(a) || !isCameraLine(b)) {
            // nothing a camera can see inside: leave it as it is (never re-linked to a heading)
            if (!(lineSpanIds(l, ids) ?? []).some((id) => isCameraLine(sceneLines[ids.indexOf(id)]))) continue;
            const snapped = anchorsFromDrag(l.start.lineId, l.end.lineId, sceneLines);
            // keep a filmable edge's own sentence; only the bad edge moves
            ends = {
                start: isCameraLine(a) && snapped.start.lineId === l.start.lineId ? l.start : snapped.start,
                end: isCameraLine(b) && snapped.end.lineId === l.end.lineId ? l.end : snapped.end,
            };
            out.lineEnds.push({ lineId: l.id, ...ends });
        }
        const row = l.shotId ? live.get(l.shotId) : undefined;
        if (!row || done.has(row.id)) continue;
        done.add(row.id);
        const link = lineScriptLink(ends, sceneLines);
        if (!link || (sameIds(row.sourceLineIds, link.sourceLineIds) && sameSpans(row.scriptSpans, link.scriptSpans))) continue;
        out.rows.push({ shotId: row.id, ...link });
    }
    return out;
}

/**
 * `lineLinkSync` applied (pure, by id): the scene's coverage with the snapped line ends + the shot rows with
 * their lines' links. Nothing out of step → the SAME objects (callers write nothing). The store calls this
 * inside ONE change (`syncCoverageLineLinks`, and `addCoverageProposal` with the scene's lines).
 */
export function withLineLinks(cov: SceneCoverage, shots: ShotRow[], sceneLines: readonly ScreenplayLine[]): { coverage: SceneCoverage; shotRows: ShotRow[] } {
    const sync = lineLinkSync(cov, shots, sceneLines);
    if (!sync.lineEnds.length && !sync.rows.length) return { coverage: cov, shotRows: shots };
    const ends = new Map(sync.lineEnds.map((e) => [e.lineId, e]));
    const links = new Map(sync.rows.map((r) => [r.shotId, r]));
    const coverage = ends.size
        ? { ...cov, lines: cov.lines.map((l) => { const e = ends.get(l.id); return e ? { ...l, start: e.start, end: e.end } : l; }) }
        : cov;
    // a row that still says its own line's words keeps saying them when the script's words change (a hand-written one never moves)
    const typeOf = new Map(sceneLines.map((l) => [l.id, l.type]));
    const said = (spans: readonly ScriptSpan[] | undefined) => (spans ?? []).filter((s) => !['character', 'transition', 'scene-heading'].includes(typeOf.get(s.lineId) ?? ''))
        .map((s) => s.quote).join(' ').replace(/\s+/g, ' ').trim();
    const follow = (r: ShotRow, next: readonly ScriptSpan[]) => {
        const was = said(r.scriptSpans), now = said(next);
        return was && now && was === r.action.replace(/\s+/g, ' ').trim() ? { action: now } : {};
    };
    const shotRows = links.size
        ? shots.map((r) => { const k = links.get(r.id); return k ? { ...r, ...follow(r, k.scriptSpans), sourceLineIds: k.sourceLineIds, scriptSpans: k.scriptSpans } : r; })
        : shots;
    return { coverage, shotRows };
}

/**
 * Which shotless margin lines JOIN an existing shot instead of getting a new row (owner, 2026-10-27: "1T" and
 * "1U" duplicated 1A and 1C). Needs the scene's REAL script line ids — none = no joins (never guess).
 *   1. same lines as a shot that has no margin line on the script → join it (its unplaced placeholder line goes);
 *   2. fully inside a shot's lines → join it (the tightest shot; ties by shot-list order, then id).
 * Only lines that cover real script lines join. Pure; by id; each shot takes at most one `same` join.
 */
export function marginJoins(cov: SceneCoverage, shots: readonly ShotRow[], scriptLineIds?: readonly string[] | null): MarginJoin[] {
    if (!scriptLineIds?.length) return [];
    const ordered = sceneShots(shots, cov.sceneId);
    const covered = new Map(ordered.map((r) => [r.id, shotScriptLines(r, scriptLineIds)]));
    const placedShots = new Set(cov.lines.filter((l) => l.shotId && isPlaced(l)).map((l) => l.shotId!));
    const takenSame = new Set<string>();
    const out: MarginJoin[] = [];
    for (const l of linesWithoutShot(cov, shots)) {
        if (!isPlaced(l)) continue;
        const span = shotRowForLine(l, undefined, scriptLineIds).sourceLineIds ?? [];
        if (!span.length || !span.every((id) => scriptLineIds.includes(id))) continue;
        const same = ordered.find((r) => {
            const c = covered.get(r.id)!;
            return !placedShots.has(r.id) && !takenSame.has(r.id) && c.length === span.length && span.every((id) => c.includes(id));
        });
        if (same) {
            takenSame.add(same.id);
            const dropLineIds = cov.lines.filter((x) => x.shotId === same.id && !isPlaced(x)).map((x) => x.id).sort();
            out.push({ lineId: l.id, shotId: same.id, kind: 'same', dropLineIds });
            continue;
        }
        const inside = ordered
            .map((r, i) => ({ r, i, c: covered.get(r.id)! }))
            .filter(({ c }) => c.length > 0 && span.every((id) => c.includes(id)))
            .sort((a, b) => a.c.length - b.c.length || a.i - b.i || (a.r.id < b.r.id ? -1 : 1))[0];
        if (inside) out.push({ lineId: l.id, shotId: inside.r.id, kind: 'inside', dropLineIds: [] });
    }
    return out;
}

/** Apply the joins: each line links to its shot (`shotId`); a `same` join's unplaced placeholder lines are removed
 *  (with a setup left holding no line). The joined line keeps its own setup, camera and moves. */
export function applyMarginJoins(cov: SceneCoverage, joins: readonly MarginJoin[]): SceneCoverage {
    if (!joins.length) return cov;
    const shotOf = new Map(joins.map((j) => [j.lineId, j.shotId]));
    const drop = new Set(joins.flatMap((j) => j.dropLineIds));
    const lines = cov.lines
        .filter((l) => !drop.has(l.id))
        .map((l) => (shotOf.has(l.id) ? { ...l, shotId: shotOf.get(l.id)! } : l));
    const emptied = new Set(cov.lines.filter((l) => drop.has(l.id)).map((l) => l.setupId).filter((sid) => !lines.some((l) => l.setupId === sid)));
    const strip = <T,>(rec: Record<string, T> | undefined) =>
        rec ? Object.fromEntries(Object.entries(rec).filter(([k]) => !drop.has(k))) : rec;
    const next: SceneCoverage = { ...cov, lines, setups: cov.setups.filter((s) => !emptied.has(s.id)) };
    if (cov.cameraMoves) next.cameraMoves = strip(cov.cameraMoves);
    if (cov.actorMoves) next.actorMoves = strip(cov.actorMoves);
    if (cov.actorStarts) next.actorStarts = strip(cov.actorStarts);
    if (cov.offSet) next.offSet = strip(cov.offSet);
    if (cov.actorActions) next.actorActions = strip(cov.actorActions);
    if (cov.actorSteps) next.actorSteps = strip(cov.actorSteps);
    if (cov.cameraKeys) next.cameraKeys = strip(cov.cameraKeys);
    return next;
}

/**
 * A shot row Coverage made for a margin line (STEP 1's settle: source 'user', its action = the words Coverage
 * writes — `autoAction`) that nobody has touched since: no prompt, no picture, never edited.
 */
export function isUntouchedCoverageRow(r: ShotRow, autoAction: string): boolean {
    // created and updated stamps come from two Date.now() calls: equal within a second = never edited since
    return r.source === 'user' && r.action === autoAction && !r.prompt && !r.media && !r.imageUrl
        && !r.imageHistory?.length && Math.abs((r.updatedAt ?? 0) - (r.createdAt ?? 0)) < 1000;
}

/**
 * Existing data (Klotho, saved after STEP 1): a margin line already got its OWN row ("1T") although it covers
 * exactly the script lines of a shot with no margin line (1A, the heading shot). That row is dropped and the line
 * joins the shot — ONLY when the row is untouched (`isAuto`) and the join is `same`. A row inside another shot is
 * NOT dropped here: a Close drawn inside a Wide looks the same and is a real shot (never guess).
 */
export function staleMarginRows(cov: SceneCoverage, shots: readonly ShotRow[], scriptLineIds: readonly string[] | null | undefined, isAuto: (r: ShotRow) => boolean): { joins: MarginJoin[]; dropRowIds: string[] } {
    if (!scriptLineIds?.length) return { joins: [], dropRowIds: [] };
    const rows = sceneShots(shots, cov.sceneId);
    const linked = (id: string) => cov.lines.filter((l) => l.shotId === id);
    const auto = new Set(rows.filter((r) => isAuto(r) && linked(r.id).length === 1).map((r) => r.id));
    if (!auto.size) return { joins: [], dropRowIds: [] };
    const freed: SceneCoverage = { ...cov, lines: cov.lines.map((l) => (l.shotId && auto.has(l.shotId) ? { ...l, shotId: undefined } : l)) };
    const rowOfLine = new Map(cov.lines.filter((l) => l.shotId && auto.has(l.shotId)).map((l) => [l.id, l.shotId!]));
    const joins = marginJoins(freed, shots.filter((r) => !auto.has(r.id)), scriptLineIds).filter((j) => j.kind === 'same' && rowOfLine.has(j.lineId));
    return { joins, dropRowIds: joins.map((j) => rowOfLine.get(j.lineId)!).sort() };
}

/**
 * t_8ca711a6: the dim "why" line of one shot row, read from its margin line (deterministic, film words):
 *   Wide                          → "Wide: shows the room and everyone in it."
 *   starts ON the turn            → "Close on the turn." (any size: "Medium on the turn.")
 *   starts on the line after it   → "Close: Sal reacts to the turn."
 *   one person who speaks in it   → "Medium: Maya speaks."
 *   nobody, on a prop / the door  → "Close: the cup."
 *   people who do not speak       → "Medium: stays with Maya."
 * `read` = the shot's readShot (Step 6): the people = whom the shot means to hold, the speakers = its OWN lines'. Absent
 * (a line with no shot) = the setup's people and the speeches inside the margin line.
 * `size` = the shot list's size for the row (the boss); absent = the line's own. `nameOf` = Bible names by id.
 */
export function whyThisShot(
    cov: SceneCoverage, lineId: string, sceneLines: readonly ScreenplayLine[],
    nameOf: (id: string) => string | undefined, size?: Framing | null, read?: Pick<ShotRead, 'meant' | 'words'> | null,
): string {
    const line = cov.lines.find((l) => l.id === lineId);
    if (!line) throw new Error(`That line is not in this scene's coverage (${lineId}).`);
    const f = size ?? line.size;
    const simple = f ? simpleSizeOf(f) : null;
    // H-RT-4 nit (owner 2026-11-13): the row's word is the SAVED size itself ("Full"), the same word the camera card's
    // "Size:" line shows — never its group ("Wide") next to "Size: Full".
    const word = f ? framingLabel(f) : '';
    const lead = (rest: string) => (word ? `${word}: ${rest}` : rest[0].toUpperCase() + rest.slice(1));
    if (simple === 'wide') return `${word}: shows the room and everyone in it.`;
    const ids = sceneLines.map((l) => l.id);
    const turn = cov.turnLineId;
    const on = cov.setups.find((s) => s.id === line.setupId)?.subjectIds ?? [];
    const people = (read ? whomToHold(read, on) : on).map((id) => ({ id, name: nameOf(id) ?? '' })).filter((c) => c.name);
    if (turn && line.start.lineId === turn) return `${word || 'Shot'} on the turn.`;
    const t = turn ? ids.indexOf(turn) : -1;
    const after = t >= 0 ? sceneLines.slice(t + 1).find((l) => isCameraLine(l)) : undefined;
    if (after && line.start.lineId === after.id && people.length === 1) return lead(`${people[0].name} reacts to the turn.`);
    const a = ids.indexOf(line.start.lineId), b = ids.indexOf(line.end.lineId);
    const span = a >= 0 && b >= a ? sceneLines.slice(a, b + 1) : [];
    const spanIds = new Set(span.map((l) => l.id));
    const speakers = new Set(read?.words.from === 'tech-lines'
        ? read.words.speakers.filter((id) => people.some((c) => c.id === id))
        : dialogueBlocks(sceneLines, people).filter((x) => spanIds.has(x.endLineId)).map((x) => x.speakerId));
    if (people.length === 1 && speakers.has(people[0].id)) return lead(`${people[0].name} speaks.`);
    if (!people.length) {
        const thing = span.filter((l) => l.type === 'action').map((l) => insertWordIn(l.text)).find(Boolean);
        return lead(thing ? `the ${thing}.` : 'a detail.');
    }
    const names = people.map((c) => c.name);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
    return lead(speakers.size ? `${list} talk.` : `stays with ${list}.`);
}

/* ─── Job 14 (t_4ebb0498): "Rebuild shot list" — rows a camera cannot film (saved before Film Rule −1) ─── */

const headingKey = (t: string) => t.toUpperCase().replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim();
const ESTABLISH = /^\s*establish(?:ing)?(?:\s+shot)?(?:\s+of)?\s*[:\-\u2013\u2014]?\s*/i;
const HEADING_LIKE = /^(?:INT|EXT|I\/E|INT\.?\s*\/\s*EXT)[.\s]/;

/** True when a row's moment (its action text) is only a scene heading: this scene's heading words, or
 *  "Establish INT./EXT. …" in capitals with nothing after the heading. */
function actionIsOnlyHeading(action: string | undefined, sceneLines: readonly ScreenplayLine[]): boolean {
    const text = (action ?? '').trim();
    if (!text) return false;
    const m = ESTABLISH.exec(text);
    const rest = m ? text.slice(m[0].length).trim() : text;
    if (!rest) return false;
    const key = headingKey(rest);
    if (sceneLines.some((l) => l.type === 'scene-heading' && headingKey(l.text) === key)) return true;
    return !!m && HEADING_LIKE.test(rest) && rest === rest.toUpperCase();
}

const REASON_OF_TYPE: Record<string, string> = {
    'scene-heading': 'only the scene heading', character: 'only a character name',
    parenthetical: 'only a parenthetical', transition: 'only a transition',
};

/** Why a shot row is NOT a filmable moment (plain words for the message), or null when it is one.
 *  Film Rule −1: its moment is just the heading, or its script lines in this scene are none, or only
 *  non-filmable types (beat-extractor's `NON_FILMABLE_LINE_TYPES` — the ONE set). PURE. */
export function unfilmableReason(shot: ShotRow, sceneLines: readonly ScreenplayLine[]): string | null {
    if (actionIsOnlyHeading(shot.action, sceneLines)) return 'only the scene heading';
    const ids = shotScriptLines(shot, sceneLines.map((l) => l.id));
    if (!ids.length) return 'no script lines';
    const types = ids.map((id) => sceneLines.find((l) => l.id === id)?.type ?? '');
    if (types.some((t) => !NON_FILMABLE_LINE_TYPES.has(t))) return null;
    const kinds = [...new Set(types)];
    return (kinds.length === 1 && REASON_OF_TYPE[kinds[0]]) || 'nothing a camera can see';
}

/** The ids (never positions) of the shot rows that are not a filmable moment (see `unfilmableReason`).
 *  Pass ONE scene's rows and that scene's script lines. In the given order. PURE. */
export function unfilmableShots(shots: readonly ShotRow[], sceneLines: readonly ScreenplayLine[]): string[] {
    return shots.filter((s) => unfilmableReason(s, sceneLines) !== null).map((s) => s.id);
}

/** True when a shot row holds a picture or a video take — removing it loses work. PURE. */
export function shotHasTake(shot: ShotRow): boolean {
    const m = shot.media;
    return !!(m?.imageRef || m?.imageVersions?.length || m?.videoRef || m?.videoVersions?.length || m?.videoCdnUrl);
}
