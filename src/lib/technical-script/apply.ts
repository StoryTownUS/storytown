/* ═══════════════════════════════════════════════════════════════
   THE TECHNICAL SCRIPT — putting a checked answer into the project (Step 2, owner 2026-11-16).

   applyTechScript(projectId, answer, lines):
   1. Story Bible: every entity find-or-create by the ONE NAME RULE (findEntryByName / addBibleEntity — never a twin);
      its description fills ONLY EMPTY fields (owner: "character info from the screenplay fills in automatically";
      never over what the user wrote; pictures are never touched — selected-picture rule).
        character: looks + other → the "who they are" paragraph (profile, source 'script'), wardrobe → wardrobe,
                   innerLife → psychologicalProfile (Inner life), age → age
        place / prop: all of it → description
   2. scenes[].techLines (ids `tl-…`, kept across re-reads when kind + words are the same).
   3. Shots rebuilt FROM the tech lines (rebuildShotsFromTechLines — pure): every action/dialogue line ≥ 1 shot,
      REBUILT BY ID: a shot already on lines keeps them (Step 3: a run, an insert; a vanished line's shots move to the
      nearest kept line, "check this shot"); a shot with the user's work is KEPT and re-pointed (TAKES RULE — never
      deleted); the rules' machine shots are reused for the remaining lines, then dropped.
   Throws in plain words (the caller rings the Bell). Names → ids happen here, so the lock (tech-script.ts) stays pure.
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { BibleEntity, BibleEntityType, Project, Scene, ShotRow, TechLine, TechPresence } from '@/lib/schema';
import { createShotRow } from '@/lib/schema';
import { entityAutoId, entityNameKey, findEntryByName } from '@/lib/entity-name-key';
import { headingKey } from '@/lib/script-scene-order';
import { linkShotToScript, type ScriptSpan } from '@/lib/shot-script-link';
import { placeOfHeading } from '@/lib/screenplay-import';
import { sceneHoldsUserWork } from '@/lib/materialize-scenes';
import { currentProfile } from '@/lib/script-to-card';
import { reconcileProfile } from '@/lib/character-profile';
import { writeEntry, setEntryFacts } from '@/lib/bible-actions';
import { useProjectStore } from '@/stores/project-store';
import { fold, type TechAnswer, type TechEntity } from './tech-script';
import { bell } from '@/stores/error-log-store';
import { castOfLines, coverFields, nameOfAutoId, keepIds, linesOfShot, sameCast, saysItsLines, scriptOrder, shootable, sourceHash, techCount, sourcesOfLines, wholeRun, wordsOfLines } from './tech-lines';

export interface TechApplyReport {
    /** Action / dialogue lines (`techCount`) — the numbers Coverage shows. */
    techLines: number;
    /** Dividers / on-screen titles (never a shot), named apart (KR-14). */
    titles: number;
    shots: number;
    scenes: number;
    entriesCreated: string[];
    /** "MARIA: wardrobe, age" — the empty fields that were filled. */
    filled: string[];
    /** Shots with the user's work that were kept (re-pointed or left where they were). */
    keptUserShots: number;
}

const kindOf = (k: TechEntity['kind']): BibleEntityType => (k === 'prop' ? 'object' : k);
export const newTechId = () => `tl-${(globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 12)}`;

/** One shot = the user's work on it? (the SAME test the scene-level sceneHoldsUserWork makes, for this one row). */
export const shotHoldsUserWork = (row: ShotRow): boolean => sceneHoldsUserWork({ scenes: [], shotRows: [row] }, row.sceneId);

/** The script's scene headings → the project's scenes, the SAME way materialize-scenes pairs them (heading key, first
 *  unused scene in project order — so two scenes with one heading stay two). */
export function sceneOfHeadingLine(scenes: readonly Scene[], lines: readonly ScreenplayLine[]): Map<string, Scene> {
    const used = new Set<string>();
    const out = new Map<string, Scene>();
    for (const l of lines) {
        if (l.type !== 'scene-heading' || !l.text.trim()) continue;
        const sc = scenes.find((s) => !s.loose && !used.has(s.id) && headingKey(s.heading) === headingKey(l.text.trim()));
        if (sc) { used.add(sc.id); out.set(l.id, sc); }
    }
    return out;
}

/** The scene a tech-answer scene belongs to: its heading line; a scene with no/unknown heading line → the scene of
 *  the first heading at or after its first source line. */
function sceneForAnswer(s: TechAnswer['scenes'][number], lines: readonly ScreenplayLine[], byHeading: Map<string, Scene>): Scene | undefined {
    if (byHeading.has(s.sceneHeadingLineId)) return byHeading.get(s.sceneHeadingLineId);
    const first = s.lines.flatMap((l) => l.sourceLineIds)[0];
    const at = lines.findIndex((l) => l.id === first);
    if (at < 0) return undefined;
    for (let i = at; i >= 0; i--) if (lines[i].type === 'scene-heading' && byHeading.has(lines[i].id)) return byHeading.get(lines[i].id);
    for (let i = at; i < lines.length; i++) if (lines[i].type === 'scene-heading' && byHeading.has(lines[i].id)) return byHeading.get(lines[i].id);
    return undefined;
}

/* ─── 1. Story Bible ─── */

function fillEntries(answer: TechAnswer, report: TechApplyReport): void {
    const st = () => useProjectStore.getState();
    for (const e of answer.entities) {
        const type = kindOf(e.kind);
        let entry = findEntryByName(st().project?.bibleEntities ?? [], type, e.name);
        if (!entry) {
            // Characters + places get the SAME 'auto-<key>' id the script merge and the scenes' cast already use;
            // a prop gets a plain id (the rules' merge would prune an 'auto-' prop it can't see).
            entry = st().addBibleEntity(type, e.name, '', type === 'object' ? { source: 'extracted', fromScriptRead: true } : { id: entityAutoId(type, e.name), source: 'extracted', fromScriptRead: true });
            report.entriesCreated.push(entry.name);
        }
        const d = e.description ?? {};
        const got: string[] = [];
        if (type === 'character') {
            const look = [d.looks, d.other].filter(Boolean).join(' ').trim();
            const cur = currentProfile(entry);
            if (look && !cur.text?.trim()) {
                const next = reconcileProfile(cur, look);
                if (next) { st().updateBibleEntity(entry.id, { profile: next }); got.push('look'); }
            }
            const words: { wardrobe?: string; innerLife?: string } = {};
            if (d.wardrobe && !entry.wardrobe?.trim()) words.wardrobe = d.wardrobe;
            if (d.innerLife && !entry.psychologicalProfile?.trim()) words.innerLife = d.innerLife;
            if (Object.keys(words).length) { writeEntry(entry.id, words); got.push(...Object.keys(words).map((k) => (k === 'innerLife' ? 'inner life' : k))); }
            if (d.age && !entry.age?.trim()) { setEntryFacts(entry.id, { age: d.age }); got.push('age'); }
        } else {
            const text = [d.looks, d.other, d.wardrobe, d.innerLife, d.age].filter(Boolean).join(' ').trim();
            if (text && !(typeof entry.description === 'string' && entry.description.trim())) { writeEntry(entry.id, { look: text }); got.push('description'); }
        }
        if (got.length) report.filled.push(`${entry.name}: ${got.join(', ')}`);
        // Step 3b: the read named it → the rules' merge never prunes it (one marker)
        if (!entry.fromScriptRead) st().updateBibleEntity(entry.id, { fromScriptRead: true });
    }
}

/** A character's Bible id by name (find-or-create, one name rule). */
function characterId(name: string, report: TechApplyReport): string {
    const st = useProjectStore.getState();
    const hit = findEntryByName(st.project?.bibleEntities ?? [], 'character', name);
    if (hit) {
        if (!hit.fromScriptRead) st.updateBibleEntity(hit.id, { fromScriptRead: true });
        return hit.id;
    }
    const made = st.addBibleEntity('character', name, '', { id: entityAutoId('character', name), source: 'extracted', fromScriptRead: true });
    report.entriesCreated.push(made.name);
    return made.id;
}

/* ─── 3. Shots from the tech lines (pure) ─── */

/** A tech line's shot: who is in it (present; the speaker unless only a voice), its words' spans, its place. */
export function shotFieldsOf(tl: TechLine, scene: Scene, lines: readonly ScreenplayLine[], bible: readonly BibleEntity[]) {
    const { action: _a, ...rest } = shotFieldsOfLines([tl], scene, lines, bible);
    void _a;
    return rest;
}

/** Step 3: the fields a shot gets from ALL the lines it covers (words " · ", cast = present on any, spans of each). */
export function shotFieldsOfLines(tls: readonly TechLine[], scene: Scene, lines: readonly ScreenplayLine[], bible: readonly BibleEntity[]) {
    const scriptSpans: ScriptSpan[] = [];
    for (const tl of tls) {
        const own = lines.filter((l) => tl.sourceLineIds.includes(l.id));
        const hit = linkShotToScript(tl.text, own as ScreenplayLine[]);
        scriptSpans.push(...(hit?.spans.length ? hit.spans : own.map((l) => ({ lineId: l.id, start: 0, end: l.text.length, quote: l.text }))));
    }
    const locationId = entityNameKey('location', scene.heading) ? (findEntryByName(bible, 'location', scene.heading)?.id ?? entityAutoId('location', scene.heading)) : undefined;
    return { action: wordsOfLines(tls), characterIds: castOfLines(tls), sourceLineIds: sourcesOfLines(tls), scriptSpans, locationId, setting: placeOfHeading(scene.heading) || undefined };
}

/** Step 3: a shot moved onto `run` (whole lines, script order): its link follows the lines; its words / cast follow
 *  ONLY when it still says what its old lines (`was`) said — the user's own words and cast stay. `check` = it was
 *  moved off a vanished line ("check this shot", needs_review). Pure. */
export function reattachRow(r: ShotRow, run: readonly string[], was: readonly TechLine[], f: ReturnType<typeof shotFieldsOfLines>, check = false): ShotRow {
    return {
        ...r, ...coverFields(run), sourceLineIds: f.sourceLineIds, scriptSpans: f.scriptSpans,
        ...(saysItsLines(r, was) ? { action: f.action } : {}),
        ...(!r.characterIds.length || sameCast(r.characterIds, castOfLines(was)) ? { characterIds: f.characterIds } : {}),
        ...(r.locationId ? {} : { locationId: f.locationId }),
        ...(check ? { screenplaySyncStatus: 'needs_review' as const } : {}),
        updatedAt: Date.now(),
    };
}

/** What a re-read did to a scene's old lines (apply.ts → the rebuild): the lines before, and old id → kept line. */
export interface SceneReRead { before: readonly TechLine[]; moved: ReadonlyMap<string, string> }

/**
 * The project's shot rows with each listed scene's shots rebuilt from its techLines (pure; the store writes it once).
 * BY ID, never a duplicate, never a shot decision lost:
 * (1) a shot already on lines KEEPS them (Step 3: one line, a run, or an insert) — a line that vanished in a re-read
 *     hands its shots to the nearest kept line, marked "check this shot" (needs_review); words / cast follow the lines
 *     only where the shot still says what its lines said (the user's own words and cast stay);
 * (2) a shot holding the user's work with no line is re-pointed to the open line its words match best;
 * (3) the rules' machine shots are reused (same ids) for the lines still open; (4) new shots for the rest;
 *     leftover machine shots go; the user's shots no line matched stay (TAKES RULE).
 */
export function rebuildShotsFromTechLines(project: Pick<Project, 'scenes' | 'shotRows' | 'bibleEntities'>, sceneIds: readonly string[], lines: readonly ScreenplayLine[], reReads?: ReadonlyMap<string, SceneReRead>): { shotRows: ShotRow[]; keptUserShots: number } {
    let rows = project.shotRows.slice();
    let keptUserShots = 0;
    for (const sceneId of sceneIds) {
        const scene = project.scenes.find((s) => s.id === sceneId);
        if (!scene?.techLines?.length) continue;
        const all = scene.techLines;
        const tls = shootable(all);
        const valid = new Set(tls.map((t) => t.id));
        const rr = reReads?.get(sceneId);
        const before = rr?.before ?? all;
        const existing = rows.filter((r) => r.sceneId === sceneId).sort((a, b) => a.order - b.order);
        const built: ShotRow[] = [];
        const done = new Set<string>();
        const fieldsOf = (ids: readonly string[]) => shotFieldsOfLines(tls.filter((t) => ids.includes(t.id)), scene, lines, project.bibleEntities);
        // (1) shots already on lines keep them (moved off a vanished line → "check this shot")
        for (const r of existing) {
            const had = linesOfShot(r);
            if (!had.length) continue;
            let check = false;
            const mapped = had.map((id) => (valid.has(id) ? id : rr?.moved.get(id) ? (check = true, rr.moved.get(id)!) : null)).filter((x): x is string => !!x && valid.has(x));
            if (!mapped.length) continue;
            const run = wholeRun(all, mapped);
            built.push(reattachRow(r, run, before.filter((t) => had.includes(t.id)), fieldsOf(run), check));
            done.add(r.id);
        }
        const covered = new Set(built.flatMap((b) => linesOfShot(b)));
        const open = () => tls.filter((t) => !covered.has(t.id));
        // (2) the user's work with no line: re-pointed to the best open line (same words first, then shared screenplay lines)
        const work = existing.filter((r) => !done.has(r.id) && shotHoldsUserWork(r));
        for (const r of work) {
            const said = fold(r.action);
            const score = (t: TechLine) => (said && (said.includes(fold(t.text)) || fold(t.text).includes(said)) ? 100 : 0)
                + t.sourceLineIds.filter((id) => (r.sourceLineIds ?? []).includes(id) || (r.scriptSpans ?? []).some((s) => s.lineId === id)).length;
            const best = open().map((t) => ({ t, s: score(t) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)[0];
            if (!best) continue;
            const f = fieldsOf([best.t.id]);
            built.push({ ...r, ...coverFields([best.t.id]), sourceLineIds: f.sourceLineIds, scriptSpans: f.scriptSpans, ...(r.characterIds.length ? {} : { characterIds: f.characterIds }), ...(r.locationId ? {} : { locationId: f.locationId }), updatedAt: Date.now() });
            covered.add(best.t.id);
            done.add(r.id);
        }
        keptUserShots += work.length;
        // (3) machine shots reused for the open lines, in order; (4) new ones for the rest
        const spare = existing.filter((r) => !done.has(r.id) && !shotHoldsUserWork(r));
        for (const t of open()) {
            const f = fieldsOf([t.id]);
            const fresh = { ...f, ...coverFields([t.id]), updatedAt: Date.now() };
            const base = spare.shift();
            const row: ShotRow = base
                ? { ...base, ...fresh, beatType: undefined, beatLabel: undefined, dramaticQuestion: undefined, sourceSentenceIndex: undefined, sourceSentenceEndIndex: undefined, screenplaySyncStatus: 'synced' }
                : createShotRow(sceneId, 0, f.action, { ...fresh, source: 'auto', status: 'suggested', basedOnSceneRevision: scene.revision ?? 1 });
            built.push(row);
            done.add(row.id);
        }
        // the user's shots no line matched stay (right after the shot they followed); then script order
        const placed = [...built, ...existing.filter((r) => !done.has(r.id) && shotHoldsUserWork(r))];
        const ordered = scriptOrder(placed.map((b) => (existing.some((r) => r.id === b.id) ? b : { ...b, order: 1e9 })), all);
        rows = [...rows.filter((r) => r.sceneId !== sceneId), ...ordered];
    }
    return { shotRows: rows, keptUserShots };
}

/* ─── The whole apply ─── */

/**
 * Put a CHECKED answer (real line ids) into the open project. `projectId` must still be the open project (a read that
 * finishes after the director opened another project never lands there). Throws in plain words.
 */
export function applyTechScript(projectId: string, answer: TechAnswer, lines: readonly ScreenplayLine[], sent?: readonly ScreenplayLine[]): TechApplyReport {
    const st = () => useProjectStore.getState();
    if (st().project?.id !== projectId) throw new Error('another project is open now, so the script read was not put in');
    const report: TechApplyReport = { techLines: 0, titles: 0, shots: 0, scenes: 0, entriesCreated: [], filled: [], keptUserShots: 0 };

    // leo-script-read (seen by eye): every answer scene must land BEFORE anything is written — a read that says
    // "failed" changes nothing (it used to fill the Story Bible, then throw on the scenes).
    const scenesNow = sceneOfHeadingLine(st().project!.scenes, lines);
    for (const s of answer.scenes) {
        if (!sceneForAnswer(s, lines, scenesNow)) throw new Error(`the read's scene at "${lines.find((l) => l.id === s.sceneHeadingLineId)?.text ?? s.sceneHeadingLineId}" matches no scene of this project`);
    }
    fillEntries(answer, report);

    // tech lines per scene (names → ids). Step 3: ids kept by words, then by place inside a changed area
    // (keepIds); a vanished line's shots move to the nearest kept line ("check this shot"). Each line keeps a hash of
    // its screenplay words, so Coverage can say when the screenplay changed after the read.
    const byHeading = sceneOfHeadingLine(st().project!.scenes, lines);
    const fresh = new Map<string, Omit<TechLine, 'id'>[]>();
    const names = new Map<string, Record<string, string>>();
    for (const s of answer.scenes) {
        const scene = sceneForAnswer(s, lines, byHeading);
        if (!scene) throw new Error(`the read's scene at "${lines.find((l) => l.id === s.sceneHeadingLineId)?.text ?? s.sceneHeadingLineId}" matches no scene of this project`);
        const list = fresh.get(scene.id) ?? [];
        const named = names.get(scene.id) ?? { ...scene.techNames };
        const idOf = (who: string) => { const id = characterId(who, report); named[id] = who; return id; };
        for (const l of s.lines) {
            const presence: Record<string, TechPresence> = {};
            for (const [who, state] of Object.entries(l.presence ?? {})) presence[idOf(who)] = state;
            const speaker = l.kind === 'dialogue' && l.speaker ? idOf(l.speaker) : undefined;
            list.push({ kind: l.kind, text: l.text, ...(speaker ? { speaker } : {}), sourceLineIds: l.sourceLineIds, presence, sourceHash: sourceHash(lines, l.sourceLineIds) });
        }
        fresh.set(scene.id, list);
        names.set(scene.id, named);
    }
    const perScene = new Map<string, TechLine[]>();
    const reReads = new Map<string, SceneReRead>();
    for (const [sceneId, list] of fresh) {
        const before = st().project!.scenes.find((x) => x.id === sceneId)?.techLines ?? [];
        const kept = keepIds(before, list);
        const made = list.map((l, i) => ({ id: kept.ids[i] ?? newTechId(), ...l }));
        // a ONE-scene re-read (Step 3) never sees a divider that sits before its heading ("EPISODE 2:"): it stays
        const out = new Set((sent ?? lines).map((l) => l.id));
        const lead = before.filter((t, i) => t.kind === 'divider' && t.sourceLineIds.every((id) => !out.has(id)) && before.slice(0, i).every((x) => x.kind === 'divider'));
        perScene.set(sceneId, [...lead.filter((t) => !made.some((m) => m.id === t.id)), ...made]);
        reReads.set(sceneId, { before, moved: kept.moved });
    }
    for (const [sceneId, techLines] of perScene) st().updateScene(sceneId, { techLines, techNames: names.get(sceneId) });

    const live = st().project!;
    const { shotRows, keptUserShots } = rebuildShotsFromTechLines(live, [...perScene.keys()], lines, reReads);
    st().restoreProjectFields({ shotRows });

    // read back: every scene holds its lines, every action/dialogue line has at least one shot on it
    const back = st().project!;
    for (const [sceneId, techLines] of perScene) {
        const sc = back.scenes.find((s) => s.id === sceneId);
        if (sc?.techLines?.length !== techLines.length) throw new Error(`the technical lines of "${sc?.heading ?? sceneId}" did not save`);
        for (const t of techLines.filter((x) => x.kind !== 'divider')) {
            if (!back.shotRows.some((r) => r.sceneId === sceneId && linesOfShot(r).includes(t.id))) throw new Error(`technical line "${t.text.slice(0, 40)}" has no shot after the rebuild`);
        }
        const c = techCount(techLines);
        report.techLines += c.lines;
        report.titles += c.titles;
        report.shots += back.shotRows.filter((r) => r.sceneId === sceneId).length;
    }
    report.scenes = perScene.size;
    report.keptUserShots = keptUserShots;
    return report;
}

/* ─── Step 3b: cards the read named that went missing come back ─── */

/**
 * Every Bible id a read scene's lines name (presence / speaker) that is NOT in the Story Bible comes back as a
 * character card — the read's name (`Scene.techNames`, else the name in its auto id), marked `fromScriptRead`. Said in
 * the Bell (never silent). An id with no name to go on stays missing and is said in red. Returns the names brought back.
 */
export function restoreReadCards(): string[] {
    const st = useProjectStore.getState();
    const p = st.project;
    if (!p) return [];
    const have = new Set(p.bibleEntities.map((e) => e.id));
    const want = new Map<string, string>();
    for (const sc of p.scenes) {
        for (const t of sc.techLines ?? []) {
            for (const id of [...Object.keys(t.presence ?? {}), ...(t.speaker ? [t.speaker] : [])]) {
                if (!have.has(id) && !want.has(id)) want.set(id, sc.techNames?.[id] || nameOfAutoId(id));
            }
        }
    }
    if (!want.size) return [];
    const back: string[] = [];
    const lost: string[] = [];
    for (const [id, name] of want) {
        if (!name) { lost.push(id); continue; }
        // ponytail: a same-name card with ANOTHER id is returned by the one-name rule and the line keeps the old id
        // (shown by the read's name); re-pointing the lines to that card = add when it is seen live.
        const made = st.addBibleEntity('character', name, '', { id, source: 'extracted', fromScriptRead: true });
        if (made.id === id) back.push(made.name);
    }
    if (back.length) bell(`Brought back ${back.length} Story Bible card${back.length > 1 ? 's' : ''} that ${back.length > 1 ? 'were' : 'was'} removed by mistake: ${back.join(', ')}`, 'warning', undefined, 'Story Bible');
    if (lost.length) bell(`The technical script names ${lost.length} Story Bible card${lost.length > 1 ? 's' : ''} that are missing and have no name to bring back (${lost.join(', ')})`, 'error', undefined, 'Story Bible');
    return back;
}
