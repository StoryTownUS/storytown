/* ═══════════════════════════════════════════════════════════════
   STEP 1b — reconnect the existing shots (cards/step1b-reconnect-shots.md; COVERAGE-PLAN.md §1b).
   PURE: no store, no React, no clock, no randomness. Same input = same output. Identity by id.

   The shot list is the boss. A script re-read that made a NEW copy of a scene left the real shots
   (pictures, Bible links, descriptions) on the OLD copy — the Storyboard filed them under "Not in the
   script anymore" and Coverage then made bare shots on the new copy. This puts them back together:
     1. `sceneForHeadingAt` — the pipeline's rule for a script heading: same heading → that scene; else the ONE
        left-over scene (not in the script, holding shots) in the same place between the neighbouring scenes.
     2. `reconnectShots` — on load / open: shots on a left-over scene whose heading matches a live scene move to
        it (by id; order, names, pictures, Bible links, text kept). The emptied copy goes.
     3. Bare shots Coverage made (no picture, no prompt, words = "<Size> on <names>") beside real shots: their
        Coverage lines/picks move to the matching real shot (same script lines, else same order), the bare row goes.
   ═══════════════════════════════════════════════════════════════ */

import type { Project, Scene, ShotRow } from '../schema';
import { headingKey, scriptSceneOrder } from '../script-scene-order';
import type { ScreenplayLine } from '../screenplay-model';
import type { SceneCoverage } from './model';
import { ALL_FRAMINGS, framingLabel, sceneScripts } from './lining';
import { shotScriptLines } from './shot-truth';
import { foldStrandedShots } from './fold-stranded';

/* ─── 1. The pipeline: which scene a script heading belongs to ─── */

/** A scene "has shots" — the user's shot list for it is not empty. */
const shotsOf = (shots: readonly ShotRow[], sceneId: string) => shots.filter((r) => r.sceneId === sceneId);

/**
 * The scene the script's heading number `index` (in `headings`, script order) belongs to:
 *   - a scene with the SAME heading (`headingKey`), first unused in project order — the same rule as
 *     scriptSceneOrder (shots stranded on another copy are moved over by `reconnectShots`);
 *   - else the ONE scene in the same place: not matched by any heading, holding shots, lying between the scenes
 *     of the nearest matched headings before and after it (project order) — and this heading the only
 *     unmatched one in that gap. That scene is the same scene with its heading edited: keep its id.
 *   - else null (a new heading: the caller makes its scene).
 * `rename` = the heading text differs (the caller writes the new heading on the kept scene).
 */
export function sceneForHeadingAt(
    scenes: readonly Scene[],
    shots: readonly ShotRow[],
    headings: readonly string[],
    index: number,
): { sceneId: string; rename: boolean } | null {
    const assigned = assignHeadings(scenes, shots, headings);
    const id = assigned[index];
    if (!id) return null;
    const scene = scenes.find((s) => s.id === id)!;
    return { sceneId: id, rename: scene.heading !== headings[index] };
}

/** Every script heading → its scene id (or null = new), by the rule in `sceneForHeadingAt`. */
export function assignHeadings(scenes: readonly Scene[], shots: readonly ShotRow[], headings: readonly string[]): (string | null)[] {
    const used = new Set<string>();
    const out: (string | null)[] = headings.map(() => null);
    // pass 1: same heading, first unused in project order — scriptSceneOrder's rule (never disagree with the
    // Storyboard); shots left on another same-heading copy are moved over by reconnectShots.
    headings.forEach((h, i) => {
        const k = headingKey(h);
        const pick = scenes.find((s) => !used.has(s.id) && !s.storyboardOnly && !s.loose && headingKey(s.heading) === k);
        if (pick) { used.add(pick.id); out[i] = pick.id; }
    });
    // pass 2: same place. Scenes whose heading is no longer in the script, holding shots.
    const inScript = new Set(headings.map(headingKey));
    const posOf = new Map(scenes.map((s, i) => [s.id, i]));
    const leftovers = scenes.filter((s) => !used.has(s.id) && !s.storyboardOnly && !s.loose && !inScript.has(headingKey(s.heading)) && shotsOf(shots, s.id).length > 0);
    headings.forEach((_, i) => {
        if (out[i]) return;
        let a = i - 1; while (a >= 0 && !out[a]) a--;
        let b = i + 1; while (b < headings.length && !out[b]) b++;
        const lo = a >= 0 ? posOf.get(out[a]!)! : -1;
        const hi = b < headings.length ? posOf.get(out[b]!)! : Infinity;
        const gapHeadings = headings.slice(a + 1, b).length;   // unmatched headings in this gap (incl. this one)
        const inGap = leftovers.filter((s) => !used.has(s.id) && posOf.get(s.id)! > lo && posOf.get(s.id)! < hi);
        if (gapHeadings === 1 && inGap.length === 1) { used.add(inGap[0].id); out[i] = inGap[0].id; }
    });
    return out;
}

/* ─── 3. Bare shots Coverage made ─── */

/** Every size word Coverage wrote into an old title ("Shot" = no size). */
const SIZE_WORDS = new Set<string>([...ALL_FRAMINGS.map((f) => framingLabel(f)), 'Shot']);

/**
 * A shot row Coverage made on its own (before STEP 1b): the user's source, no picture, no prompt, and its words
 * are only Coverage's own "<Size> on <names>" / "<Size>". Such a row holds nothing a real shot doesn't.
 */
export function isBareCoverageRow(r: ShotRow): boolean {
    if (r.source !== 'user') return false;
    if (r.prompt?.trim() || r.media?.imageRef || r.media?.videoRef || r.imageUrl || r.imageHistory?.length) return false;
    if (r.subjectDescription?.trim() || r.setting?.trim()) return false;
    const m = /^(.+?)(?: on .+)?$/.exec((r.action ?? '').trim());
    return !!m && SIZE_WORDS.has(m[1]);
}

/**
 * The title Coverage wrote before 2026-12-03: "<Size> on <name> and <name>" or just "<Size>". Never the director's words.
 * Coverage saves its own rows as source 'user' too, so `source` can't tell them apart: on such a row the names must ALL be
 * names in the Story Bible ("Wide on the counter" is typed by a person and stays).
 */
export function isCoverageTitle(r: Pick<ShotRow, 'action' | 'source'>, entities: readonly { name?: string }[]): boolean {
    const m = /^(.+?)(?: on (.+))?$/.exec((r.action ?? '').trim());
    if (!m || !SIZE_WORDS.has(m[1])) return false;
    if (!m[2] || r.source !== 'user') return true;
    const names = entities.map((e) => e.name ?? '').filter(Boolean).sort((a, b) => b.length - a.length)
        .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    return !!names && new RegExp(`^(?:${names})(?: and (?:${names}))*$`).test(m[2]);
}

/** Pairs bare → real in one scene: same script lines first (by id sets), then the rest by shot-list order. */
export function bareShotPairs(shots: readonly ShotRow[], sceneId: string, scriptLineIds?: readonly string[] | null): { bareId: string; realId: string }[] {
    const rows = shotsOf(shots, sceneId).sort(byOrder);
    const bare = rows.filter(isBareCoverageRow);
    const real = rows.filter((r) => !isBareCoverageRow(r));
    if (!bare.length || !real.length) return [];
    const linesOf = (r: ShotRow) => {
        const own = scriptLineIds?.length ? shotScriptLines(r, scriptLineIds) : (r.sourceLineIds ?? []);
        return [...new Set(own)].sort().join('|');
    };
    const taken = new Set<string>();
    const pairs: { bareId: string; realId: string }[] = [];
    const left: ShotRow[] = [];
    for (const b of bare) {
        const k = linesOf(b);
        const r = k ? real.find((x) => !taken.has(x.id) && linesOf(x) === k) : undefined;
        if (r) { taken.add(r.id); pairs.push({ bareId: b.id, realId: r.id }); } else left.push(b);
    }
    const rest = real.filter((x) => !taken.has(x.id));
    left.forEach((b, i) => { if (rest[i]) pairs.push({ bareId: b.id, realId: rest[i].id }); });
    return pairs;
}

/** Coverage data that pointed at a bare shot now points at its real shot (lines' shotId). The old Plays picks
 *  (playsBySceneLine) are retired 2026-11-25 and ignored — passed through untouched. */
export function moveCoverageToShot(cov: SceneCoverage, shotMap: ReadonlyMap<string, string>): SceneCoverage {
    if (!shotMap.size) return cov;
    const to = (id: string | undefined) => (id && shotMap.has(id) ? shotMap.get(id)! : id);
    const next: SceneCoverage = { ...cov, lines: cov.lines.map((l) => (l.shotId && shotMap.has(l.shotId) ? { ...l, shotId: to(l.shotId) } : l)) };
    return next;
}

/* ─── 2. The repair (load / open) ─── */

export interface ReconnectReport {
    /** shot id → the live scene it moved to */
    moved: { shotId: string; fromSceneId: string; toSceneId: string }[];
    /** bare shot id → the real shot that took its Coverage data (the bare row is gone) */
    merged: { bareId: string; realId: string }[];
    /** bare shots removed with no Coverage data on them and no real shot to match */
    dropped: string[];
    /** emptied left-over copies removed */
    removedSceneIds: string[];
    /** Writer's Room fold: bare script-read shot → the folded shot that now covers its lines (fold-stranded.ts) */
    replaced: { autoId: string; byId: string }[];
    /** shots whose exact words were found again on the re-imported script's new line ids (`retieMovedWords`) */
    retied?: string[];
}

const byOrder = (a: ShotRow, b: ShotRow) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * The one-time repair, by id (never position for the move): every left-over scene (no heading in the script)
 * whose heading matches a LIVE scene gives its shots to that live scene — the moved shots first, in their own
 * order, then the live scene's own. Its Coverage moves too when the live scene has none. The emptied copy (no
 * shots, no Coverage, no scene media) is removed. Then, in every scene those shots came back to, bare Coverage-made
 * shots hand their Coverage data to the matching real shot and go (`bareShotPairs`); an unmatched bare shot
 * that no Coverage line uses goes too. No change = the SAME project object (idempotent: a second run = no-op).
 */
export function reconnectShots(project: Project, scriptLines: readonly ScreenplayLine[]): { project: Project; report: ReconnectReport } {
    // 1. same heading (below), then 2. shots made before the screenplay, found by their words (fold-stranded.ts),
    // then 3. shots whose exact words moved to NEW line ids (the same screenplay imported again) re-tied to them
    const a = reconnectByHeading(project, scriptLines);
    const b = foldStrandedShots(a.project, scriptLines);
    const c = retieMovedWords(b.project, scriptLines);
    if (c.project === a.project) return a;
    const report: ReconnectReport = {
        moved: [...a.report.moved, ...b.report.folded],
        merged: a.report.merged,
        dropped: a.report.dropped,
        removedSceneIds: [...a.report.removedSceneIds, ...b.report.removedSceneIds].sort(),
        replaced: b.report.replaced,
        ...(c.retied.length ? { retied: c.retied } : {}),
    };
    return { project: c.project, report };
}

/**
 * 3. The same screenplay imported (or pasted) again gives every line a NEW id. A shot that holds its exact
 * words (`scriptSpans`, e.g. a Writer's Room shot tied at creation) whose lines are gone is re-tied to the SAME
 * words in its scene's script, in shot order. Exact text only — words not found → the shot is left as it is
 * (never a guess). No change = the SAME project object.
 */
export function retieMovedWords(project: Project, scriptLines: readonly ScreenplayLine[]): { project: Project; retied: string[] } {
    const live = new Set(scriptLines.map((l) => l.id));
    const dead = (r: ShotRow) => !!r.scriptSpans?.length && r.scriptSpans.some((s) => !live.has(s.lineId));
    if (!project.shotRows.some(dead)) return { project, retied: [] };
    const fixed = new Map<string, ShotRow>();
    for (const sc of sceneScripts(project.scenes, scriptLines)) {
        const lines = sc.lines;
        const find = (quote: string, from: number) => {
            for (let j = from; j < lines.length; j++) if (lines[j].type !== 'scene-heading' && lines[j].text.includes(quote)) return j;
            for (let j = 0; j < Math.min(from, lines.length); j++) if (lines[j].type !== 'scene-heading' && lines[j].text.includes(quote)) return j;
            return -1;
        };
        let cursor = 0;
        for (const r of shotsOf(project.shotRows, sc.sceneId).sort(byOrder)) {
            const spans = r.scriptSpans;
            if (!spans?.length) continue;
            if (!dead(r)) {
                const k = lines.findIndex((l) => l.id === spans[spans.length - 1].lineId);
                if (k >= 0) cursor = k;
                continue;
            }
            let at = cursor;
            const out: NonNullable<ShotRow['scriptSpans']> = [];
            for (const s of spans) {
                const k = s.quote ? find(s.quote, at) : -1;
                if (k < 0) { out.length = 0; break; }
                const start = lines[k].text.indexOf(s.quote);
                out.push({ ...s, lineId: lines[k].id, start, end: start + s.quote.length });
                at = k;
            }
            if (!out.length) continue;
            cursor = at;
            const ids = [...new Set(out.map((s) => s.lineId))];
            const keepSource = r.sourceLineIds?.length && r.sourceLineIds.every((id) => live.has(id));
            fixed.set(r.id, { ...r, scriptSpans: out, sourceLineIds: keepSource ? r.sourceLineIds : ids });
        }
    }
    if (!fixed.size) return { project, retied: [] };
    return { project: { ...project, shotRows: project.shotRows.map((r) => fixed.get(r.id) ?? r) }, retied: [...fixed.keys()].sort() };
}

function reconnectByHeading(project: Project, scriptLines: readonly ScreenplayLine[]): { project: Project; report: ReconnectReport } {
    const report: ReconnectReport = { moved: [], merged: [], dropped: [], removedSceneIds: [], replaced: [] };
    const headings = scriptLines.filter((l) => l.type === 'scene-heading' && (l.text ?? '').trim()).map((l) => l.text);
    if (!headings.length) return { project, report };
    const { ordered, orphans } = scriptSceneOrder(project.scenes, scriptLines as ScreenplayLine[]);
    const liveByKey = new Map<string, Scene>();
    for (const { scene } of ordered) if (!liveByKey.has(headingKey(scene.heading))) liveByKey.set(headingKey(scene.heading), scene);

    let shotRows = project.shotRows;
    let coverage = project.coverage;
    const removeScene = new Set<string>();
    const touchedLive = new Set<string>();

    for (const o of orphans) {
        const live = liveByKey.get(headingKey(o.heading));
        if (!live) continue;
        const theirs = shotsOf(shotRows, o.id).sort(byOrder);
        const oCov = coverage?.[o.id];
        if (!theirs.length && !oCov) continue;
        if (theirs.length) {
            const mine = shotsOf(shotRows, live.id).sort(byOrder);
            const order = new Map([...theirs, ...mine].map((r, i) => [r.id, i]));
            shotRows = shotRows.map((r) => (order.has(r.id) ? { ...r, sceneId: live.id, order: order.get(r.id)! } : r));
            for (const r of theirs) report.moved.push({ shotId: r.id, fromSceneId: o.id, toSceneId: live.id });
            touchedLive.add(live.id);
        }
        let covMoved = !oCov;
        if (oCov && !coverage?.[live.id]) {
            const { [o.id]: _gone, ...rest } = coverage ?? {};
            void _gone;
            coverage = { ...rest, [live.id]: { ...oCov, sceneId: live.id, lines: oCov.lines.map((l) => ({ ...l, sceneId: live.id })) } };
            covMoved = true;
        }
        const hasMedia = !!(o.media && Object.values(o.media).some(Boolean));
        if (covMoved && !hasMedia) removeScene.add(o.id);
    }

    // 3. bare Coverage-made shots beside real ones — ONLY in a scene the stranded real shots just came back to.
    //    That is how the bare ones were born (Coverage made them while the real shots sat on an old copy), and
    //    it makes the merge one-time: a shot drawn today looks the same ("Medium on Maya") but is a NEW shot.
    const scriptIdsOf = new Map(sceneScripts(project.scenes, scriptLines).map((x) => [x.sceneId, x.lines.map((l) => l.id)]));
    const dropRows = new Set<string>();
    const cameBack = new Set(report.moved.map((m) => m.toSceneId));
    for (const { scene } of ordered) {
        if (!cameBack.has(scene.id)) continue;
        const pairs = bareShotPairs(shotRows, scene.id, scriptIdsOf.get(scene.id));
        const map = new Map(pairs.map((p) => [p.bareId, p.realId]));
        const cov = coverage?.[scene.id];
        if (map.size && cov) coverage = { ...coverage, [scene.id]: moveCoverageToShot(cov, map) };
        for (const p of pairs) { dropRows.add(p.bareId); report.merged.push(p); }
        // an unmatched bare shot no Coverage line uses: Coverage made it, nothing points at it → it goes
        const hasReal = shotsOf(shotRows, scene.id).some((r) => !isBareCoverageRow(r));
        if (hasReal) {
            const used = new Set((coverage?.[scene.id]?.lines ?? []).map((l) => l.shotId).filter(Boolean) as string[]);
            for (const r of shotsOf(shotRows, scene.id)) {
                if (isBareCoverageRow(r) && !map.has(r.id) && !used.has(r.id)) { dropRows.add(r.id); report.dropped.push(r.id); }
            }
        }
        if (shotsOf(shotRows, scene.id).some((r) => dropRows.has(r.id))) touchedLive.add(scene.id);
    }
    if (dropRows.size) shotRows = shotRows.filter((r) => !dropRows.has(r.id));
    report.dropped.sort();

    if (!report.moved.length && !report.merged.length && !report.dropped.length && !removeScene.size) return { project, report };

    // order inside each touched scene = 0..n-1, same relative order (names follow the shot list's order)
    for (const sid of touchedLive) {
        const order = new Map(shotsOf(shotRows, sid).sort(byOrder).map((r, i) => [r.id, i]));
        shotRows = shotRows.map((r) => (order.has(r.id) && r.order !== order.get(r.id) ? { ...r, order: order.get(r.id)! } : r));
    }
    // a removed copy must hold nothing any more
    for (const sid of removeScene) {
        if (shotsOf(shotRows, sid).length === 0) report.removedSceneIds.push(sid);
    }
    report.removedSceneIds.sort();
    const gone = new Set(report.removedSceneIds);
    const scenes = gone.size ? project.scenes.filter((s) => !gone.has(s.id)) : project.scenes;
    if (gone.size && coverage) coverage = Object.fromEntries(Object.entries(coverage).filter(([k]) => !gone.has(k)));
    return { project: { ...project, scenes, shotRows, coverage }, report };
}

/** Plain words for the bell after a repair ("Moved 18 shots back to INT. HALL - NIGHT …"). '' = nothing done. */
export function reconnectWords(report: ReconnectReport, sceneName: (id: string) => string): string {
    const parts: string[] = [];
    const byScene = new Map<string, number>();
    for (const m of report.moved) byScene.set(m.toSceneId, (byScene.get(m.toSceneId) ?? 0) + 1);
    for (const [sid, n] of byScene) parts.push(`moved ${n} shot${n === 1 ? '' : 's'} back to ${sceneName(sid)}`);
    if (report.merged.length) parts.push(`joined ${report.merged.length} extra shot${report.merged.length === 1 ? '' : 's'} into the real one${report.merged.length === 1 ? '' : 's'}`);
    if (report.dropped.length) parts.push(`removed ${report.dropped.length} empty extra shot${report.dropped.length === 1 ? '' : 's'}`);
    const r = report.replaced?.length ?? 0;
    if (r) parts.push(`replaced ${r} script-read shot${r === 1 ? '' : 's'} with the ones already made for those lines`);
    const t = report.retied?.length ?? 0;
    if (t) parts.push(`tied ${t} shot${t === 1 ? '' : 's'} to ${t === 1 ? 'its' : 'their'} words in the new script`);
    if (!parts.length) return '';
    const s = parts.join('; ');
    return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}
