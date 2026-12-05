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
import { keepHand } from './staging';
import { fold, overlap, tokens, type TechAnswer, type TechEntity } from './tech-script';
import { sceneScripts } from '@/lib/coverage/lining';
import { sceneShotLetters, shotLetterOf } from '@/lib/shot-letters';
import { bell } from '@/stores/error-log-store';
import { castOfLines, coverFields, nameOfAutoId, keepIds, linesOfShot, movedOf, partialRead, readLinesOf, remapped, sameCast, saysItsLines, scriptOrder, shootable, sourceHash, techCount, sourcesOfLines, wholeRun, wordsOfLines, writerIds, writerLineMap, type PartialRead } from './tech-lines';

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

/** shot-box-tie: the user's work a box holds, in plain words ("a picture and a video"); '' = none of these. */
export function workWords(r: ShotRow): string {
    const has = [
        (r.media?.imageRef || r.media?.imageVersions?.length) && 'a picture', r.media?.videoRef && 'a video',
        r.previsTakes?.length && 'a previs', r.notes?.trim() && 'notes',
    ].filter((x): x is string => !!x);
    return has.length < 2 ? (has[0] ?? '') : `${has.slice(0, -1).join(', ')} and ${has[has.length - 1]}`;
}
/** The box holds the user's work (picture, video, previs, notes, any hand-made choice) — never dropped without asking. */
const holdsWork = (r: ShotRow): boolean => shotHoldsUserWork(r) || !!r.previsTakes?.length || !!r.notes?.trim();

/** shot-box-tie Part 2: the flags a kept box gets (Coverage shows the words). */
export const CANT_FIND_WORDS = "can't find its words";
export const WORDS_CHANGED = 'its words changed — the picture may not match';
/** The writer rewrote the line completely (under half its words left). */
const rewritten = (was: readonly TechLine[], now: readonly TechLine[]): boolean =>
    !!was.length && overlap(tokens(wordsOfLines(was)), tokens(wordsOfLines(now))) < 0.5;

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
export function reattachRow(r: ShotRow, run: readonly string[], was: readonly TechLine[], f: ReturnType<typeof shotFieldsOfLines>, check: boolean | string = false): ShotRow {
    return {
        ...r, ...coverFields(run), sourceLineIds: f.sourceLineIds, scriptSpans: f.scriptSpans,
        ...(saysItsLines(r, was) ? { action: f.action } : {}),
        ...(!r.characterIds.length || sameCast(r.characterIds, castOfLines(was)) ? { characterIds: f.characterIds } : {}),
        ...(r.locationId ? {} : { locationId: f.locationId }),
        ...(check !== false ? { screenplaySyncStatus: 'needs_review' as const, ...(typeof check === 'string' && check ? { reviewNote: check } : {}) } : {}),
        updatedAt: Date.now(),
    };
}

/** What a re-read did to a scene's old lines (apply.ts → the rebuild): the lines before, and old id → kept line. */
export interface SceneReRead {
    before: readonly TechLine[];
    moved: ReadonlyMap<string, string>;
    /** shot-box-tie: old screenplay line id → new (a cut + paste). Present = the scene's lines were known at the last
     *  read (`Scene.readLines`) → its boxes live by the WRITER'S lines (Part 2). Absent = the older rule (by tech line). */
    remap?: ReadonlyMap<string, string>;
}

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
export function rebuildShotsFromTechLines(project: Pick<Project, 'scenes' | 'shotRows' | 'bibleEntities'>, sceneIds: readonly string[], lines: readonly ScreenplayLine[], reReads?: ReadonlyMap<string, SceneReRead>, remove?: ReadonlySet<string>): { shotRows: ShotRow[]; keptUserShots: number; lost: string[] } {
    let rows = project.shotRows.slice();
    let keptUserShots = 0;
    /** shot-box-tie: boxes with the user's work whose writer's lines are ALL gone and that were kept (flagged). */
    const lost: string[] = [];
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
        // (1) shots already on lines keep them (moved off a vanished line → "check this shot").
        // read-gone-shot-dup (owner 2026-11-30): ONLY a shot with the user's work (picture, notes, its own words…) is
        // moved off a vanished line; a machine shot keeps just its lines still there, and one whose lines are ALL gone
        // is gone — the question said "1 gone" (it used to land on the neighbour's line as a duplicate shot).
        const gone = new Set<string>();
        const byWriter = new Set<string>();
        const writerOf = (ids: readonly string[]) => writerIds(ids, lines);
        for (const r of existing) {
            const had = linesOfShot(r);
            if (!had.length) continue;
            const hadLines = before.filter((t) => had.includes(t.id));
            const mine = holdsWork(r) || !saysItsLines(r, hadLines);
            let check: boolean | string = false;
            let mapped: string[];
            if (rr?.remap) {
                // shot-box-tie Part 2 (owner 2026-11-30: "Tie each box to the writer's words, not the AI's notes"): the
                // box lives while ONE of its screenplay lines lives (a paste = the same line); its lines are the read's
                // lines on those screenplay lines. Only when they are ALL gone: a machine box goes; a box with the
                // user's work goes only when the director said so (`remove`) — else it stays, "can't find its words".
                const writer = writerOf(remapped([...(r.sourceLineIds ?? []), ...sourcesOfLines(hadLines)], rr.remap));
                const onWriter = (t: TechLine) => writerOf(t.sourceLineIds).some((id) => writer.includes(id));
                mapped = had.filter((id) => valid.has(id) && onWriter(tls.find((t) => t.id === id)!));
                if (!mapped.length && writer.length) {
                    const its = tls.filter(onWriter);
                    const free = its.filter((t) => !built.some((b) => linesOfShot(b).includes(t.id)));
                    mapped = (free.length ? free : its.slice(0, 1)).map((t) => t.id);
                }
                if (!mapped.length) {
                    if (!mine || remove?.has(r.id)) { gone.add(r.id); continue; }
                    lost.push(r.id);
                    const to = had.map((id) => rr.moved.get(id)).find((x): x is string => !!x && valid.has(x));
                    if (!to) continue; // stays, with no line (TAKES RULE)
                    mapped = [to];
                    check = CANT_FIND_WORDS;
                } else {
                    byWriter.add(r.id);
                    if (mine && rewritten(hadLines, tls.filter((t) => mapped.includes(t.id)))) check = WORDS_CHANGED;
                }
            } else {
                mapped = had.map((id) => (valid.has(id) ? id : mine && rr?.moved.get(id) ? (check = true, rr.moved.get(id)!) : null)).filter((x): x is string => !!x && valid.has(x));
                if (!mapped.length) { if (rr && !mine) gone.add(r.id); continue; }
            }
            const run = wholeRun(all, mapped);
            built.push(reattachRow(r, run, hadLines, fieldsOf(run), check));
            done.add(r.id);
        }
        const covered = new Set(built.flatMap((b) => linesOfShot(b)));
        const open = () => tls.filter((t) => !covered.has(t.id));
        // shot-box-tie Part 2: the read cut a writer's line into MORE lines than before → they join that line's box
        // (a box is only added when the writer's words gain a line, never because the AI cut differently)
        if (rr?.remap) for (const t of open()) {
            const w = writerOf(t.sourceLineIds);
            const i = built.findIndex((b) => byWriter.has(b.id) && writerOf(b.sourceLineIds ?? []).some((id) => w.includes(id)));
            if (i < 0) continue;
            const b = built[i];
            const run = wholeRun(all, [...linesOfShot(b), t.id]);
            built[i] = reattachRow(b, run, tls.filter((x) => linesOfShot(b).includes(x.id)), fieldsOf(run), b.screenplaySyncStatus === 'needs_review' && b.reviewNote ? b.reviewNote : false);
            covered.add(t.id);
        }
        // (2) the user's work with no line: re-pointed to the best open line (same words first, then shared screenplay lines)
        const work = existing.filter((r) => !done.has(r.id) && !gone.has(r.id) && shotHoldsUserWork(r));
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
        const spare = existing.filter((r) => !done.has(r.id) && !gone.has(r.id) && !shotHoldsUserWork(r));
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
        // the user's shots no line matched stay. script-read-locks lock 5 (owner 2026-11-30): SHOT NAMES NEVER MOVE —
        // every shot already there keeps its letter and its order among the others; NEW shots take the next letters.
        // read-question-and-place (owner 2026-12-01: "it needs to be where the actual screenplay section is, it cannot
        // just appear at the end"): the letters are given as if appended (1Q), then each new shot is SLOTTED right after
        // the shot holding the nearest line ABOVE its own (first in the scene if none) — stored letters keep the names.
        const placed = [...built, ...existing.filter((r) => !done.has(r.id) && !gone.has(r.id) && (shotHoldsUserWork(r) || lost.includes(r.id)))];
        const had = (b: ShotRow) => existing.some((r) => r.id === b.id);
        const old = placed.filter(had).sort((a, b) => a.order - b.order);
        const fresh = scriptOrder(placed.filter((b) => !had(b)), all);
        // (the shots leaving in this read count too: a new shot never takes the letter of one removed beside it)
        const letters = sceneShotLetters([...existing, ...fresh].map((r, i) => ({ ...r, order: i })));
        const at = new Map(all.map((t, i) => [t.id, i]));
        const slotted = old.slice();
        for (const f of fresh) {
            const mine = Math.min(Infinity, ...linesOfShot(f).map((id) => at.get(id) ?? Infinity));
            let after = -1, near = -1;
            slotted.forEach((r, i) => {
                const above = Math.max(-1, ...linesOfShot(r).map((id) => at.get(id) ?? -1).filter((p) => p < mine));
                if (above >= 0 && above >= near) { after = i; near = above; } // a tie → the later one (two new lines in a row)
            });
            slotted.splice(after + 1, 0, f);
        }
        const ordered = slotted.map((r, i) => (r.order === i && r.shotLetter ? r : { ...r, order: i, shotLetter: r.shotLetter ?? letters.get(r.id) }));
        rows = [...rows.filter((r) => r.sceneId !== sceneId), ...ordered];
    }
    return { shotRows: rows, keptUserShots, lost };
}

/* ─── The plan: the answer → each scene's tech lines (pure; the question and the write both run it) ─── */

export interface TechApplyOpts {
    /** shot-box-tie Part 1: the WHOLE scene's lines, when the answer read only its changed lines (`partialRead`). */
    scene?: readonly ScreenplayLine[];
    /** shot-box-tie Part 2: boxes with the user's work whose lines are gone that the director said to REMOVE
     *  (their takes stay in the Bin — never deleted). Any other such box is kept, "can't find its words". */
    remove?: ReadonlySet<string>;
}

interface TechPlan { perScene: Map<string, TechLine[]>; names: Map<string, Record<string, string>>; reReads: Map<string, SceneReRead>; readLines: Map<string, Array<[string, string]>> }

/** Fresh lines (from a read of ONLY the changed lines) merged with the kept ones: a fresh line takes the id of an old
 *  line on the SAME screenplay line (same words first), else a new id; all in screenplay order. */
function mergePartial(part: PartialRead, list: readonly Omit<TechLine, 'id'>[], scene: readonly ScreenplayLine[]): TechLine[] {
    const used = new Set<string>();
    const w = (ids: readonly string[]) => writerIds(ids, scene);
    const made = list.map((l) => {
        const mine = w(l.sourceLineIds);
        const cands = part.dirty.filter((d) => !used.has(d.id) && w(remapped(d.sourceLineIds, part.remap)).some((id) => mine.includes(id)));
        const pick = cands.find((d) => d.kind === l.kind && fold(d.text) === fold(l.text)) ?? cands.find((d) => d.kind === l.kind) ?? cands[0];
        if (pick) used.add(pick.id);
        return { id: pick?.id ?? newTechId(), ...l };
    });
    const pos = new Map(scene.map((l, i) => [l.id, i]));
    const key = (t: TechLine) => Math.max(-1, ...t.sourceLineIds.map((id) => pos.get(id) ?? -1));
    return [...part.keep.map((t, i) => ({ t, s: i })), ...made.map((t, i) => ({ t, s: 1e6 + i }))]
        .sort((a, b) => key(a.t) - key(b.t) || a.s - b.s).map((x) => x.t);
}

function techPlan(project: Pick<Project, 'scenes'>, answer: TechAnswer, lines: readonly ScreenplayLine[], sent: readonly ScreenplayLine[] | undefined, idOf: (name: string) => string, opts: TechApplyOpts): TechPlan {
    const byHeading = sceneOfHeadingLine(project.scenes, lines);
    const fresh = new Map<string, Omit<TechLine, 'id'>[]>();
    const names = new Map<string, Record<string, string>>();
    for (const s of answer.scenes) {
        const scene = sceneForAnswer(s, lines, byHeading);
        if (!scene) throw new Error(`the read's scene at "${lines.find((l) => l.id === s.sceneHeadingLineId)?.text ?? s.sceneHeadingLineId}" matches no scene of this project`);
        const list = fresh.get(scene.id) ?? [];
        const named = names.get(scene.id) ?? { ...scene.techNames };
        const who = (n: string) => { const id = idOf(n); named[id] = n; return id; };
        for (const l of s.lines) {
            const presence: Record<string, TechPresence> = {};
            for (const [n, state] of Object.entries(l.presence ?? {})) presence[who(n)] = state;
            const speaker = l.kind === 'dialogue' && l.speaker ? who(l.speaker) : undefined;
            list.push({ kind: l.kind, text: l.text, ...(speaker ? { speaker } : {}), sourceLineIds: l.sourceLineIds, presence, ...(l.staging?.length ? { staging: l.staging.map((x) => ({ ...x, who: who(x.who) })) } : {}), sourceHash: sourceHash(lines, l.sourceLineIds) });
        }
        fresh.set(scene.id, list);
        names.set(scene.id, named);
    }
    const scripts = sceneScripts([...project.scenes].sort((a, b) => a.order - b.order), lines);
    const perScene = new Map<string, TechLine[]>();
    const reReads = new Map<string, SceneReRead>();
    const readLines = new Map<string, Array<[string, string]>>();
    for (const [sceneId, list] of fresh) {
        const sc = project.scenes.find((x) => x.id === sceneId);
        const before = sc?.techLines ?? [];
        const own = opts.scene ?? scripts.find((x) => x.sceneId === sceneId)?.lines ?? [];
        const part = opts.scene ? partialRead(before, sc?.readLines, opts.scene) : null;
        let made: TechLine[];
        let remap: Map<string, string> | undefined;
        if (part) {
            made = mergePartial(part, list, opts.scene!);
            remap = part.remap;
        } else {
            const kept = keepIds(before, list);
            const ids = list.map((l, i) => ({ id: kept.ids[i] ?? newTechId(), ...l }));
            // a ONE-scene re-read (Step 3) never sees a divider that sits before its heading ("EPISODE 2:"): it stays
            const out = new Set((sent ?? lines).map((l) => l.id));
            const lead = before.filter((t, i) => t.kind === 'divider' && t.sourceLineIds.every((id) => !out.has(id)) && before.slice(0, i).every((x) => x.kind === 'divider'));
            made = [...lead.filter((t) => !ids.some((m) => m.id === t.id)), ...ids];
            if (sc?.readLines?.length && own.length) remap = writerLineMap(sc.readLines, own).remap;
        }
        made = keepHand(before, made);
        perScene.set(sceneId, made);
        reReads.set(sceneId, { before, moved: movedOf(before, new Set(made.map((t) => t.id))), ...(remap ? { remap } : {}) });
        if (own.length) readLines.set(sceneId, readLinesOf(own));
    }
    return { perScene, names, reReads, readLines };
}

/* ─── script-read-locks lock 4: what a read WOULD change (pure — the automatic read asks before it lands) ─── */

export interface TechPreview {
    /** One per answer scene that changes: "Scene 1" (its number) or the new heading; counts of its BOXES (shots). */
    scenes: Array<{ name: string; added: number; changed: number; gone: number }>;
    newCards: string[];
    /** Cards whose EMPTY fields the read would fill. */
    fills: string[];
    /** shot-box-tie Part 2: boxes with the user's work whose lines are gone — asked one by one (remove / keep). */
    lost: Array<{ id: string; code: string; has: string; scene: string }>;
    /** read-question-and-place: what will happen, one plain line per shot / card, in the script's own words. */
    items: string[];
}

/** “the script's words”, cut at ~60 characters. */
const quote = (t: string) => { const w = t.replace(/\s+/g, ' ').trim(); return `\u201c${w.length > 60 ? `${w.slice(0, 57).trimEnd()}…` : w}\u201d`; };

/** What `applyTechScript` would do to the storyboard + Story Bible — read only: the SAME plan and rebuild the write
 *  runs, so the question's counts are the shots that really come / go. Nothing to change = every list empty. */
export function previewTechScript(project: Pick<Project, 'scenes' | 'bibleEntities' | 'shotRows'>, answer: TechAnswer, lines: readonly ScreenplayLine[], opts: TechApplyOpts & { sent?: readonly ScreenplayLine[] } = {}): TechPreview {
    const sorted = [...project.scenes].sort((a, b) => a.order - b.order);
    const idOf = (n: string) => findEntryByName(project.bibleEntities, 'character', n)?.id ?? entityAutoId('character', n);
    const byHeading = sceneOfHeadingLine(project.scenes, lines);
    const newScenes = answer.scenes.filter((s) => !sceneForAnswer(s, lines, byHeading));
    const plan = techPlan(project, { ...answer, scenes: answer.scenes.filter((s) => !newScenes.includes(s)) }, lines, opts.sent, idOf, opts);
    const after = { ...project, scenes: project.scenes.map((s) => (plan.perScene.has(s.id) ? { ...s, techLines: plan.perScene.get(s.id)! } : s)) };
    const { shotRows, lost } = rebuildShotsFromTechLines(after, [...plan.perScene.keys()], lines, plan.reReads, opts.remove);
    const scenes: TechPreview['scenes'] = [];
    const items: string[] = [];
    const num = (sceneId: string) => sorted.findIndex((s) => s.id === sceneId) + 1;
    const code = (id: string, rows: readonly ShotRow[] = project.shotRows) => { const r = rows.find((x) => x.id === id)!; return `${num(r.sceneId)}${shotLetterOf(id, rows)}`; };
    for (const sceneId of plan.perScene.keys()) {
        const was = project.shotRows.filter((r) => r.sceneId === sceneId).sort((a, b) => a.order - b.order);
        const now = shotRows.filter((r) => r.sceneId === sceneId).sort((a, b) => a.order - b.order);
        const name = `Scene ${num(sceneId)}`;
        let added = 0, changed = 0;
        // in storyboard order: each new / changed shot, then each one that goes
        now.forEach((r, i) => {
            const w = was.find((x) => x.id === r.id);
            if (!w) {
                added++;
                items.push(`${name} \u00b7 new line ${quote(r.action)} \u2192 new shot ${code(r.id, shotRows)}, ${i ? `after ${code(now[i - 1].id, shotRows)}` : 'first in the scene'}`);
            } else if (lost.includes(r.id)) {
                items.push(`${name} \u00b7 line deleted ${quote(w.action)} \u2192 ${code(r.id)} has ${workWords(w) || 'your work'}: you choose next to keep or remove it`);
            } else if (fold(w.action) !== fold(r.action)) {
                changed++;
                items.push(`${name} \u00b7 line changed ${quote(r.action)} \u2192 shot ${code(r.id)} is updated`);
            }
        });
        const gone = was.filter((w) => !now.some((r) => r.id === w.id));
        for (const w of gone) items.push(`${name} \u00b7 line deleted ${quote(w.action)} \u2192 shot ${code(w.id)} is removed${holdsWork(w) ? '' : ' (nothing was made for it yet)'}`);
        if (added || changed || gone.length) scenes.push({ name, added, changed, gone: gone.length });
    }
    for (const s of newScenes) {
        const heading = lines.find((l) => l.id === s.sceneHeadingLineId)?.text.trim() ?? '?';
        const added = s.lines.filter((l) => l.kind !== 'divider').length;
        scenes.push({ name: `New scene "${heading}"`, added, changed: 0, gone: 0 });
        items.push(`New scene ${quote(heading)} \u2192 ${added} new shot${added === 1 ? '' : 's'}`);
    }
    const newCards: string[] = [];
    const fills: string[] = [];
    for (const e of answer.entities) {
        const type = kindOf(e.kind);
        const entry = findEntryByName(project.bibleEntities, type, e.name);
        if (!entry) { newCards.push(e.name); items.push(`Story Bible \u00b7 new card: ${e.name}`); continue; }
        const d = e.description ?? {};
        const fields = type === 'character'
            ? [!!(d.looks || d.other) && !currentProfile(entry).text?.trim() && 'look', !!d.wardrobe && !entry.wardrobe?.trim() && 'wardrobe', !!d.innerLife && !entry.psychologicalProfile?.trim() && 'inner life', !!d.age && !entry.age?.trim() && 'age']
            : [!![d.looks, d.other, d.wardrobe, d.innerLife, d.age].filter(Boolean).join('').trim() && !(typeof entry.description === 'string' && entry.description.trim()) && 'description'];
        const f = fields.filter((x): x is string => !!x);
        if (!f.length) continue;
        fills.push(entry.name);
        items.push(`Story Bible \u00b7 ${entry.name}: ${f.length < 2 ? f[0] : `${f.slice(0, -1).join(', ')} and ${f[f.length - 1]}`} filled in`);
    }
    const sceneName = (id: string) => `Scene ${num(project.shotRows.find((r) => r.id === id)!.sceneId)}`;
    return { scenes, newCards, fills, items, lost: lost.map((id) => ({ id, code: code(id), has: workWords(project.shotRows.find((r) => r.id === id)!) || 'your work', scene: sceneName(id) })) };
}

/** THE question of an automatic read (one wording, one place: the pop-up, the Bell and the AD chat). null = nothing
 *  changes. Long lists: the first 6 lines + "and N more". */
export const READ_QUESTION_TITLE = 'Your script changed \u2014 update the storyboard?';
export const READ_NOT_NOW = 'Nothing changed. The storyboard and Story Bible stay as they were.';
export function readQuestion(previews: readonly TechPreview[]): string | null {
    const all = previews.flatMap((p) => p.items);
    if (!all.length) return null;
    const MAX = 6;
    return [...all.slice(0, MAX), ...(all.length > MAX ? [`and ${all.length - MAX} more`] : [])].join('\n');
}

/** The per-box question (shot-box-tie Part 2): a shot with the director's work whose line was deleted. */
export function lostShotQuestion(x: { code: string; has: string }): { title: string; message: string; remove: string; keep: string } {
    return { title: `The line for ${x.code} was deleted`, message: `The line for ${x.code} was deleted. ${x.code} has ${x.has}. Remove shot ${x.code}, or keep it?`, remove: `Remove ${x.code}`, keep: 'Keep it' };
}

/* ─── The whole apply ─── */

/**
 * Put a CHECKED answer (real line ids) into the open project. `projectId` must still be the open project (a read that
 * finishes after the director opened another project never lands there). Throws in plain words.
 */
export function applyTechScript(projectId: string, answer: TechAnswer, lines: readonly ScreenplayLine[], sent?: readonly ScreenplayLine[], opts: TechApplyOpts = {}): TechApplyReport {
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

    // tech lines per scene (names → ids). Step 3: ids kept by words, then by place inside a changed area (keepIds);
    // shot-box-tie: a read of only the changed lines keeps every other line as it was (mergePartial). Each line keeps a
    // hash of its screenplay words, so Coverage can say when the screenplay changed after the read.
    const { perScene, names, reReads, readLines } = techPlan(st().project!, answer, lines, sent, (n) => characterId(n, report), opts);
    for (const [sceneId, techLines] of perScene) st().updateScene(sceneId, { techLines, techNames: names.get(sceneId), ...(readLines.has(sceneId) ? { readLines: readLines.get(sceneId) } : {}) });

    const live = st().project!;
    const { shotRows, keptUserShots } = rebuildShotsFromTechLines(live, [...perScene.keys()], lines, reReads, opts.remove);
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
