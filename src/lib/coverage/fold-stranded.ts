/* ═══════════════════════════════════════════════════════════════
   Writer's Room fold — shots made BEFORE the screenplay find their place in it by their WORDS.
   PURE: no store, no React, no clock, no randomness. Same input = same output. Identity by id.

   How Klotho First broke (fixture __tests__/fixtures/klotho-oct25.json): the Writer's Room made 3 scenes with
   story-title headings and 18 shots (pictures, Bible links) tied to NO script line. The screenplay was imported
   later with ONE heading. No heading matched and no shot pointed at the script, so the shot list made the scene
   again with bare auto shots — the same film twice. The heading repair (reconnect.ts) can't see it (headings differ).

   This: a left-over scene (heading not in the script) whose shots point at NO script line is "stranded". Its
   shots are laid along the script in their own order (monotonic word match, no AI). If at least half of them
   clearly match (≥ 2 shared words), the film IS this script: each shot moves (by id, everything kept) to the
   script scene its words sit in, tied to those lines (`sourceLineIds`). A bare auto shot (the script read, nothing
   of the user's on it) on a line a folded shot now covers goes; its Coverage lines move to that shot. The emptied
   left-over scene goes. A different film (words don't match) is never touched.
   ═══════════════════════════════════════════════════════════════ */

import type { Project, Scene, ShotRow } from '../schema';
import type { ScreenplayLine } from '../screenplay-model';
import { scriptSceneOrder } from '../script-scene-order';
import { sceneScripts } from './lining';
import { moveCoverageToShot } from './reconnect';
import { alignShots, contentWords, MIN_SHARED_WORDS } from '../script-line-match';

// THE word matcher lives in lib/script-line-match.ts (shared with the Writer's Room commit). Re-exported for callers.
export { alignShots, contentWords };

export interface FoldReport {
    /** Writer's Room shot → the script scene it now lives in */
    folded: { shotId: string; fromSceneId: string; toSceneId: string }[];
    /** bare script-read shot → the folded shot that now covers its lines (the bare row is gone) */
    replaced: { autoId: string; byId: string }[];
    /** emptied left-over scenes removed */
    removedSceneIds: string[];
}

const byOrder = (a: ShotRow, b: ShotRow) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** A shot the script read made, holding nothing of the user's (no picture, no Bible link, no own words). */
export function isPlainScriptShot(r: ShotRow): boolean {
    return r.source !== 'user'
        && !r.media?.imageRef && !r.media?.videoRef && !r.imageHistory?.length
        && !r.characterIds?.length && !r.locationId && !r.propIds?.length
        && !r.subjectDescription?.trim() && !r.prompt?.trim() && r.cameraSetBy !== 'user'
        && !r.scriptSpans?.length && !(r.castChoice && Object.keys(r.castChoice).length) && !r.castExcludeIds?.length && !r.castAddIds?.length;
}

export function foldStrandedShots(project: Project, scriptLines: readonly ScreenplayLine[]): { project: Project; report: FoldReport } {
    const report: FoldReport = { folded: [], replaced: [], removedSceneIds: [] };
    const none = { project, report };
    if (!scriptLines.some((l) => l.type === 'scene-heading' && (l.text ?? '').trim())) return none;
    const { ordered, orphans } = scriptSceneOrder(project.scenes, scriptLines as ScreenplayLine[]);
    if (!ordered.length || !orphans.length) return none;

    // the script body, in order, each line with the script scene it belongs to
    const sections = sceneScripts(ordered.map((o) => o.scene), scriptLines);
    const body: { id: string; sceneId: string; words: Set<string> }[] = [];
    for (const s of sections) for (const l of s.lines) if (l.type !== 'scene-heading') body.push({ id: l.id, sceneId: s.sceneId, words: contentWords(l.text) });
    if (!body.length) return none;
    const inScript = new Set(scriptLines.map((l) => l.id));

    // stranded = a left-over scene holding shots, none of which points at the script
    const sceneIndex = new Map(project.scenes.map((s, i) => [s.id, i]));
    // AD-F1: a shot already tied to script lines that are now GONE is not a Writer's Room shot made before the
    // screenplay — its scene was deleted from the script. Folding it re-tied it by loose words to ANOTHER scene and
    // threw that scene's own shots away (import → delete a scene lost shots, and Ctrl+Z came back one short).
    const tiedToLines = (r: ShotRow) => !!r.sourceLineIds?.length || !!r.scriptSpans?.length;
    const stranded = [...orphans].sort((a, b) => sceneIndex.get(a.id)! - sceneIndex.get(b.id)!).filter((o) => {
        const rows = project.shotRows.filter((r) => r.sceneId === o.id);
        return rows.length > 0
            && !rows.some((r) => [...(r.sourceLineIds ?? []), ...(r.scriptSpans ?? []).map((sp) => sp.lineId)].some((id) => inScript.has(id)))
            && !rows.some(tiedToLines);
    });
    if (!stranded.length) return none;
    const shots = stranded.flatMap((o) => project.shotRows.filter((r) => r.sceneId === o.id).sort(byOrder));
    const words = shots.map((r) => contentWords([r.action, r.subjectDescription].filter(Boolean).join(' ')));
    const placed = alignShots(words, body.map((b) => b.words));
    const clear = placed.filter((p) => p.score >= MIN_SHARED_WORDS).length;
    if (clear === 0 || clear * 2 < shots.length) return none;   // not this film

    // each shot's line: its own match, else the next matched shot's, else the previous one's
    const matched = placed.map((p) => p.score >= 1);
    const at = placed.map((p, i) => {
        if (matched[i]) return p.at;
        for (let k = i + 1; k < placed.length; k++) if (matched[k]) return placed[k].at;
        for (let k = i - 1; k >= 0; k--) if (matched[k]) return placed[k].at;
        return 0;
    });
    // a matched shot covers its line up to the next matched shot's line (same script scene only)
    const linesOf = new Map<string, string[]>();
    shots.forEach((r, i) => {
        if (!matched[i]) return;
        let end = body.length;
        for (let k = i + 1; k < shots.length; k++) if (matched[k] && at[k] > at[i]) { end = at[k]; break; }
        const ids: string[] = [];
        for (let j = at[i]; j < end && body[j].sceneId === body[at[i]].sceneId; j++) ids.push(body[j].id);
        linesOf.set(r.id, ids);
    });

    const lineIdx = new Map(body.map((b, i) => [b.id, i]));
    const foldedAt = new Map(shots.map((r, i) => [r.id, { at: at[i], seq: i, to: body[at[i]].sceneId }]));
    // bare script-read shots on a line a folded shot now covers
    const lineOwner = new Map<string, string>();
    for (const r of shots) for (const id of linesOf.get(r.id) ?? []) if (!lineOwner.has(id)) lineOwner.set(id, r.id);
    const replacedBy = new Map<string, string>();
    for (const r of project.shotRows) {
        if (foldedAt.has(r.id) || !isPlainScriptShot(r)) continue;
        const first = (r.sourceLineIds ?? []).find((id) => lineOwner.has(id));
        if (first && foldedAt.get(lineOwner.get(first)!)!.to === r.sceneId) replacedBy.set(r.id, lineOwner.get(first)!);
    }

    let shotRows = project.shotRows
        .filter((r) => !replacedBy.has(r.id))
        .map((r) => {
            const f = foldedAt.get(r.id);
            if (!f) return r;
            report.folded.push({ shotId: r.id, fromSceneId: r.sceneId, toSceneId: f.to });
            const ids = linesOf.get(r.id);
            return { ...r, sceneId: f.to, ...(ids?.length ? { sourceLineIds: ids } : {}) };
        });
    for (const [autoId, byId] of replacedBy) report.replaced.push({ autoId, byId });
    report.replaced.sort((a, b) => (a.autoId < b.autoId ? -1 : 1));

    // order in each scene that took shots: script order (folded shots in their own order on a shared line)
    const touched = new Set(report.folded.map((f) => f.toSceneId));
    for (const sid of touched) {
        const rows = shotRows.filter((r) => r.sceneId === sid);
        const key = new Map<string, [number, number]>();
        let last = -1;   // a scene's own shot with no script line stays after the one before it
        for (const r of rows.filter((x) => !foldedAt.has(x.id)).sort(byOrder)) {
            const own = Math.min(...(r.sourceLineIds ?? []).map((id) => lineIdx.get(id) ?? Infinity));
            if (Number.isFinite(own)) last = own;
            key.set(r.id, [Number.isFinite(own) ? own : last, 10_000 + r.order]);
        }
        for (const r of rows) { const f = foldedAt.get(r.id); if (f) key.set(r.id, [f.at, f.seq]); }
        const order = new Map([...rows].sort((a, b) => {
            const ka = key.get(a.id)!, kb = key.get(b.id)!;
            return ka[0] - kb[0] || ka[1] - kb[1] || (a.id < b.id ? -1 : 1);
        }).map((r, i) => [r.id, i]));
        shotRows = shotRows.map((r) => (order.has(r.id) && r.order !== order.get(r.id) ? { ...r, order: order.get(r.id)! } : r));
    }

    // Coverage that pointed at a removed bare shot → the folded shot on its line
    let coverage = project.coverage;
    if (coverage && replacedBy.size) {
        coverage = Object.fromEntries(Object.entries(coverage).map(([sid, c]) => [sid, moveCoverageToShot(c, replacedBy)]));
    }

    // emptied left-overs (no shots, no Coverage, no scene pictures) go
    const remove = new Set<string>();
    for (const o of stranded) {
        const hasMedia = !!(o.media && Object.values(o.media).some(Boolean));
        if (!hasMedia && !coverage?.[o.id] && !shotRows.some((r) => r.sceneId === o.id)) remove.add(o.id);
    }
    report.removedSceneIds = [...remove].sort();
    const scenes: Scene[] = remove.size ? project.scenes.filter((s) => !remove.has(s.id)) : project.scenes;
    return { project: { ...project, scenes, shotRows, coverage }, report };
}
