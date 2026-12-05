/* ═══════════════════════════════════════════════════════════════
   Materialize scenes + shots from the screenplay — ONE action, every door.

   The script read that used to live only inside <ShotListPanel> (populateShotPipeline):
   screenplay lines → the project's scenes (one per heading, matched by `headingKey`) →
   the auto shots of each scene (extractShotClusters), each tied to its lines (sourceLineIds).
   Callers: ShotListPanel (on mount / edit), importScreenplayFile (every import door), and the
   Coverage / Storyboard pages when a screenplay has lines but the project has no scene yet.

   Idempotent: each scene stores the content hash it was read from (compiledContentHash); same
   lines + same style = nothing to do. Shots that already hold the writer's words (Writer's Room
   or the writer's own, source 'user') claim their sentences first, and reconnectShots re-ties a
   re-imported script (new line ids) — so a second call never makes a second set.
   No AI, no network, no randomness. Errors THROW (callers report them; never swallowed here).
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { Framing, Project, Scene, ShotRow, BibleEntity } from '@/lib/schema';
import { isMontageMarker } from '@/lib/montage';
import { extractShotClusters, DIRECTOR_PRESETS, resolveStyleVector } from '@/lib/beat-extractor';
import type { StyleVector } from '@/lib/beat-extractor';
import { scriptCharacterNames, sceneCharacterNames } from '@/lib/entity-extractor';
import { headingKey as headingKeyOf } from '@/lib/script-scene-order';
import { entityAutoId, entityNameKey, findEntryByName } from '@/lib/entity-name-key';
import { assignHeadings } from '@/lib/coverage/reconnect';
import { claimedSentenceKeys, resolveSpans, linkShotList, orderByScript, linkShotToScript, type ScriptSpan } from '@/lib/shot-script-link';
import { placeOfHeading } from '@/lib/screenplay-import';
import { useProjectStore } from '@/stores/project-store';
import { useShotLinkStore } from '@/stores/shot-link-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';

export interface MaterializeOptions {
    /** Directing style preset. Default: the preferred one (pipeline UI store) — the SAME one every shot list uses. */
    directingStyleId?: string;
    /** Slider style vector; default = the pipeline UI store's. */
    styleVector?: StyleVector | null;
    /** Character names known to the directing templates; default = from the lines + the writer's marks. */
    knownCharNames?: Set<string>;
    /** ShotListPanel's per-mount cache (heading key → content hash). */
    hashCache?: Map<string, string>;
    /** Scenes that bypass the "has pictures" lock once (Re-sync). Consumed ids are removed. */
    forceResyncSceneIds?: Set<string>;
    /** The writer just made a shot (shotDerivationVersion bumped): re-derive locked scenes too. */
    derivationChanged?: boolean;
}

export interface MaterializeReport {
    /** Scenes made new by this call (ids). */
    scenesCreated: string[];
    /** Scenes whose auto shots were (re)built. */
    scenesBuilt: string[];
    /** Scenes no longer in the script, holding nothing of the user's, removed. */
    scenesRemoved: string[];
}

/** The style key that goes into the content hash — the SAME one ShotListPanel uses. */
export function styleKeyOf(styleVector: StyleVector | null | undefined, directingStyleId?: string): string {
    return styleVector
        ? `${styleVector.changeSensitivity}-${styleVector.cutAggression}-${styleVector.subjectDistance}-${styleVector.reactionBias}`
        : directingStyleId || 'classical';
}

/** Boundary mapper: beat-extractor shotType string → parametric Framing */
function legacyShotTypeToFraming(shotType?: string): Framing {
    switch (shotType?.toUpperCase()) {
        case 'WIDE': case 'ESTABLISHING': return 'WS';
        case 'CU': return 'CU';
        case 'MCU': return 'MCU';
        case 'MS': case '2-SHOT': case 'TRACKING': return 'MS';
        case 'ECU': return 'ECU';
        default: return 'MCU';
    }
}

/** A known character's Story Bible id: the existing entity by name, else the SAME 'auto-<name>'
 *  convention `use-entity-extraction.ts`'s charEntityToBible uses — so a scene filled before the
 *  Bible entity exists (debounce race) still agrees with the id the Bible creates moments later.
 *  TRAP: this is name-matched (case-insensitive); a user who renames the Bible entity away from
 *  the script's spelling breaks the link — rename is a user action, not a re-read bug. */
function charIdFor(name: string, bibleEntities: readonly BibleEntity[]): string {
    return findEntryByName(bibleEntities, 'character', name)?.id ?? entityAutoId('character', name);
}

/** A scene's place as a Story Bible location id — the ONE NAME RULE: the entry already there (any spelling, old id
 *  kept), else the SAME 'auto-<key>' id the Bible's script merge mints for it. */
function locationIdFor(heading: string, bibleEntities: readonly BibleEntity[]): string | undefined {
    if (!entityNameKey('location', heading)) return undefined;
    return findEntryByName(bibleEntities, 'location', heading)?.id ?? entityAutoId('location', heading);
}

/** A shot's exact words: its description found in ITS OWN lines (linkShotToScript), else each of its lines whole. */
function spansOfShot(action: string, lineIds: readonly string[], sceneLines: readonly ScreenplayLine[]): ScriptSpan[] {
    const own = sceneLines.filter((l) => lineIds.includes(l.id) && l.text.trim());
    if (own.length === 0) return [];
    const hit = linkShotToScript(action, own as ScreenplayLine[]);
    if (hit?.spans.length) return hit.spans;
    return own.map((l) => ({ lineId: l.id, start: 0, end: l.text.length, quote: l.text }));
}

/** A scene holds the user's work (pictures, their own shot, words, cast…) → never auto-removed. */
export function sceneHoldsUserWork(project: { scenes: Scene[]; shotRows: ShotRow[] }, sceneId: string): boolean {
    const scene = project.scenes.find((s) => s.id === sceneId);
    // A Storyboard-only scene never came from the script, so it is never a script leftover (schema: storyboardOnly) —
    // e.g. the scene a location's floor plan lives in (Job 2, vpb/location-steps.ts) has no shots but holds the plan.
    if (scene?.storyboardOnly || scene?.loose) return true;   // Job 3: a loose (Muybridge canvas) scene is never a leftover
    if (scene?.media && Object.values(scene.media).some(Boolean)) return true;
    return project.shotRows.some((sr) => sr.sceneId === sceneId && (
        sr.source === 'user'
        || !!sr.media?.imageRef || !!sr.media?.videoRef
        || !!sr.subjectDescription?.trim()
        || sr.cameraSetBy === 'user'
        || !!(sr.castChoice && Object.keys(sr.castChoice).length)
        || !!sr.castExcludeIds?.length
        || !!sr.castAddIds?.length
        || !!sr.aspectRatioOverride
        || (sr.source !== 'auto' && !!sr.scriptSpans?.length)   // an auto shot is BORN with its spans (R5) — not user work
        || !!sr.shotDescription?.text?.trim()
    ));
}

/** The screenplay has lines but the project has no scene yet (a fresh import before this fix). */
export function needsMaterialize(project: Pick<Project, 'scenes'> | null | undefined, lines: readonly ScreenplayLine[] | null | undefined): boolean {
    return !!project && !!lines && lines.some((l) => l.text.trim()) && project.scenes.length === 0;
}

/**
 * Coverage / Storyboard on open: a screenplay with lines but a project with no scene (imported before the
 * importer made them) gets its scenes + shots now. Returns null when nothing is missing. Throws on failure.
 */
export function repairScenesIfEmpty(lines: readonly ScreenplayLine[] | null | undefined, opts: MaterializeOptions = {}): MaterializeReport | null {
    if (!lines || !needsMaterialize(useProjectStore.getState().project, lines)) return null;
    const report = materializeScenesFromScreenplay(lines, opts);
    if ((useProjectStore.getState().project?.scenes.length ?? 0) === 0) throw new Error('no scene was made from the screenplay');
    return report;
}

/**
 * Screenplay lines → scenes + their auto shots, in the project store. See the file header.
 * Throws on failure (no project open, a store action failing) — the caller says so out loud.
 */
export function materializeScenesFromScreenplay(screenplayLines: readonly ScreenplayLine[], opts: MaterializeOptions = {}): MaterializeReport {
    // Every door builds with the shot list's directing style (H-RUN-53: the import made 5 shots with no style,
    // then the shot list rebuilt the scene with the preferred style into 6 — two counts for one script).
    opts = { ...opts, directingStyleId: opts.directingStyleId ?? usePipelineUIStore.getState().preferredDirectingStyle };
    const report: MaterializeReport = { scenesCreated: [], scenesBuilt: [], scenesRemoved: [] };
    const store = () => useProjectStore.getState();
    const project = store().project;
    if (!project) throw new Error('No project is open — the scenes have nowhere to go.');
    const lines = screenplayLines as ScreenplayLine[];
    if (lines.length === 0) return report;

    const styleVector = opts.styleVector !== undefined ? opts.styleVector : usePipelineUIStore.getState().styleVector;
    const styleVectorHash = styleKeyOf(styleVector, opts.directingStyleId);
    const knownCharNames = opts.knownCharNames ?? (() => {
        const concept = project.concepts?.find((c) => c.id === project.selectedConceptId);
        return scriptCharacterNames(lines, concept?.screenplayDoc?.characterMarks ?? []);
    })();
    const hashCache = opts.hashCache ?? new Map<string, string>();
    const derivationChanged = !!opts.derivationChanged;

    // Build scene boundaries from screenplay lines
    const sceneBoundaries: Array<{ heading: string; startIdx: number; endIdx: number }> = [];
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].type === 'scene-heading' && lines[i].text.trim()) {
            sceneBoundaries.push({ heading: lines[i].text.trim(), startIdx: i, endIdx: lines.length });
        }
    }
    for (let s = 0; s < sceneBoundaries.length - 1; s++) sceneBoundaries[s].endIdx = sceneBoundaries[s + 1].startIdx;
    // If no scene headings, treat entire document as one scene
    if (sceneBoundaries.length === 0) sceneBoundaries.push({ heading: 'UNTITLED SCENE', startIdx: 0, endIdx: lines.length });

    // ── v1.19.6: the shot list MIRRORS the screenplay's scenes (the owner) ──
    // (a) A heading that was edited is the SAME scene renamed — not a new scene.
    // (b) Scenes no longer in the script that hold nothing of the user's are removed below.
    const realHeadings = sceneBoundaries.filter((b) => b.heading !== 'UNTITLED SCENE');
    // STEP 1b: shots stranded on an old copy of a scene (same heading), Writer's Room shots found by their words,
    // and shots whose words moved to new line ids (re-import) go back to the script — BEFORE anything reads the scenes.
    if (realHeadings.length > 0) {
        const fixed = store().reconnectShots(lines);
        if (fixed.moved.length || fixed.merged.length) console.log(`[ShotPipeline] reconnected ${fixed.moved.length} stranded shots, joined ${fixed.merged.length} extra`);
    }
    {
        const live = store().project;
        if (live && realHeadings.length > 0) {
            const H = headingKeyOf;
            // STEP 1b: same place → same scene (a heading edited where no shot points at the script)
            const placed = assignHeadings(live.scenes, live.shotRows, realHeadings.map((b) => b.heading));
            const work = (sceneId: string) => sceneHoldsUserWork(live, sceneId);
            const sectionOfLine = new Map<string, number>();
            realHeadings.forEach((bd, k) => {
                for (let li = bd.startIdx; li < bd.endIdx; li++) {
                    const id = lines[li]?.id; if (id) sectionOfLine.set(id, k);
                }
            });
            const sectionVotes = (sceneId: string, k: number) => live.shotRows
                .filter((sr) => sr.sceneId === sceneId)
                .flatMap((sr) => [...(sr.sourceLineIds ?? []), ...(sr.scriptSpans ?? []).map((sp) => sp.lineId)])
                .filter((id) => sectionOfLine.get(id) === k).length;
            const claimed = new Set<string>();
            realHeadings.forEach((bd, k) => {
                const exact = live.scenes.find((sc) => !sc.loose && !claimed.has(sc.id) && H(sc.heading) === H(bd.heading));
                if (exact && work(exact.id)) { claimed.add(exact.id); return; }
                const elsewhere = live.scenes
                    .filter((sc) => !sc.loose && !claimed.has(sc.id) && sc.id !== exact?.id
                        && !realHeadings.some((o) => H(o.heading) === H(sc.heading)))
                    .map((sc) => ({ sc, votes: sectionVotes(sc.id, k), work: work(sc.id) }))
                    .filter((x) => x.votes > 0)
                    .sort((x, y) => Number(y.work) - Number(x.work) || y.votes - x.votes || (y.sc.updatedAt ?? 0) - (x.sc.updatedAt ?? 0));
                const best = elsewhere[0] ?? (() => {
                    const id = placed[k];
                    const sc = id && id !== exact?.id && !claimed.has(id) ? live.scenes.find((x) => x.id === id && !x.loose) : undefined;
                    return sc && H(sc.heading) !== H(bd.heading) ? { sc, votes: 0, work: work(sc.id) } : undefined;
                })();
                if (exact && !(best?.work)) { claimed.add(exact.id); return; }
                if (!best) return; // a brand-new heading → created below
                if (exact) {
                    console.log(`[ShotPipeline] "${bd.heading}": keeping the scene with your work (${best.sc.id.slice(-6)}), removing an empty stand-in`);
                    store().deleteScene(exact.id);
                }
                console.log(`[ShotPipeline] heading edited: "${best.sc.heading}" → "${bd.heading}" (same scene ${best.sc.id.slice(-6)})`);
                store().updateScene(best.sc.id, { heading: bd.heading });
                claimed.add(best.sc.id);
            });
        }
    }

    // PHASE 1: Collect all replacements (pure computation; only missing scenes are created)
    type Pending = { sceneId: string; headingKey: string; contentHash: string; newShots: Parameters<ReturnType<typeof store>['bulkReplaceAutoShots']>[0][number]['newShots'] };
    const pending: Pending[] = [];
    // T4 (2026-11-16): two scenes may share a heading ("INT. AMANDA'S LIVING ROOM - DAY" twice) — each script heading
    // takes the FIRST UNUSED project scene with that heading (script-scene-order's rule), and the hash cache is keyed
    // by heading + its occurrence, so the second never collapses into the first.
    const usedSceneIds = new Set<string>();
    const occurrence = new Map<string, number>();

    for (const boundary of sceneBoundaries) {
        const headingOnlyKey = headingKeyOf(boundary.heading);
        const nth = occurrence.get(headingOnlyKey) ?? 0;
        occurrence.set(headingOnlyKey, nth + 1);
        const headingKey = nth === 0 ? headingOnlyKey : `${headingOnlyKey}#${nth + 1}`;
        // v1.20: BEGIN/END MONTAGE are labels for the reader, never a shot
        const sceneLines = lines.slice(boundary.startIdx + 1, boundary.endIdx).filter((l) => !isMontageMarker(l));
        const contentHash = `v4-${[...knownCharNames].sort().join(',')}-${styleVectorHash}||${sceneLines.map((l) => `${l.type}:${l.text}`).join('|')}`;

        // PRIMARY GUARD: the PERSISTED scene.compiledContentHash (survives remounts + reloads)
        const liveScenes = store().project?.scenes ?? [];
        const existingScene = liveScenes.find((s) => !s.loose && !usedSceneIds.has(s.id) && headingKeyOf(s.heading) === headingOnlyKey);
        if (existingScene) usedSceneIds.add(existingScene.id);
        const cachedHash = hashCache.get(headingKey) || existingScene?.compiledContentHash;
        if (cachedHash === contentHash) { hashCache.set(headingKey, contentHash); continue; }

        let sceneId: string;
        if (existingScene) sceneId = existingScene.id;
        else {
            const scene = store().addScene(boundary.heading);
            if (!scene?.id) throw new Error(`Could not make the scene "${boundary.heading}".`);
            sceneId = scene.id;
            usedSceneIds.add(sceneId);
            report.scenesCreated.push(sceneId);
        }

        // ── Scene cast, extras included (owner 2026-10-30): every character the scene NAMES —
        // a cue, a CAPS intro ("DEKE (40s)"), or a later plain-name mention — by id, script order.
        // Runs even for a LOCKED scene (cast is metadata, not a shot; it never re-derives a shot).
        // Never drops a hand-added id: this is a union, so anything already on the scene survives.
        {
            const names = sceneCharacterNames(sceneLines, knownCharNames);
            const liveBible = store().project?.bibleEntities ?? [];
            const computedIds = names.map((n) => charIdFor(n, liveBible));
            const priorIds = store().project?.scenes.find((s) => s.id === sceneId)?.characterIds ?? [];
            const mergedIds = [...computedIds, ...priorIds.filter((id) => !computedIds.includes(id))];
            if (mergedIds.join('\x00') !== priorIds.join('\x00')) {
                store().updateScene(sceneId, { characterIds: mergedIds });
            }
        }

        const existingShots = store().shotsForScene(sceneId);
        // A7: a scene LOCKS once it has been visualized — screenplay edits must not re-derive it.
        const isLocked = existingShots.some((s) => s.media?.imageRef || s.media?.videoRef);
        // Step 2 (owner 2026-11-16): a scene with a TECHNICAL SCRIPT has its shots built from those lines
        // (lib/technical-script) — the rules never rebuild it; the next script read (import / readScriptAgain) does.
        const techOwned = !!store().project?.scenes.find((s) => s.id === sceneId)?.techLines?.length;
        if (techOwned || (isLocked && !opts.forceResyncSceneIds?.has(sceneId) && !derivationChanged)) {
            hashCache.set(headingKey, contentHash);
            store().updateScene(sceneId, { compiledContentHash: contentHash });
            continue;
        }
        opts.forceResyncSceneIds?.delete(sceneId);

        // ── Claim/skip: the writer's (and the Writer's Room's) shots claim the sentences their EXACT words cover ──
        const userShots = existingShots.filter((s) => s.source === 'user');
        const knownLinks = useShotLinkStore.getState().spans;
        const userWords = userShots.map((us) => us.scriptSpans?.length
            ? resolveSpans(us.scriptSpans, lines)
            : (knownLinks.get(us.id) ?? null));
        const claimedSentences = claimedSentenceKeys(userWords, lines);
        for (let ui = 0; ui < userShots.length; ui++) {
            const us = userShots[ui];
            if (userWords[ui]) continue;
            // Older writer shots (before v1.9): their recorded sentence range.
            if (us.sourceLineIds?.length && us.sourceSentenceIndex != null) {
                const endIdx = us.sourceSentenceEndIndex ?? us.sourceSentenceIndex;
                for (let si = us.sourceSentenceIndex; si <= endIdx; si++) claimedSentences.add(`${us.sourceLineIds[0]}:${si}`);
                for (let li = 1; li < us.sourceLineIds.length; li++) {
                    for (let si = 0; si < 100; si++) claimedSentences.add(`${us.sourceLineIds[li]}:${si}`);
                }
            }
        }

        const directorConfig = opts.directingStyleId ? DIRECTOR_PRESETS[opts.directingStyleId] : undefined;
        const styleVec = resolveStyleVector(styleVector || opts.directingStyleId || undefined);
        const clusters = extractShotClusters(sceneLines, knownCharNames, boundary.heading, directorConfig, styleVec, claimedSentences, opts.directingStyleId);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const flatShots = clusters.flatMap((c) => c.shots) as any[];
        // R5/R6 (script shelf, 2026-11-16): every shot is born tied to its words (scriptSpans) and its place (locationId).
        const locationId = boundary.heading === 'UNTITLED SCENE' ? undefined : locationIdFor(boundary.heading, store().project?.bibleEntities ?? []);
        const place = boundary.heading === 'UNTITLED SCENE' ? undefined : placeOfHeading(boundary.heading) || undefined;
        pending.push({
            sceneId,
            headingKey,
            contentHash,
            newShots: flatShots.map((s) => ({
                action: s.action,
                shotFraming: legacyShotTypeToFraming(s.shotType),
                characterIds: [],
                sourceLineIds: s.sourceLineIds,
                sourceSentenceIndex: s.sourceSentenceIndex,
                beatType: s.beatType,
                dramaticQuestion: s.dramaticQuestion,
                beatLabel: s.beatLabel,
                emotion: s.emotion,
                movement: s.shotMovement || s.movement,
                cameraAngle: s.cameraAngle,
                shotComposition: s.shotComposition,
                viewType: s.viewType,
                setupId: s.setupId,
                setupType: s.setupType,
                setupSide: s.setupSide,
                scriptSpans: spansOfShot(s.action, s.sourceLineIds ?? [], sceneLines),
                locationId,
                setting: place,
            })),
        });
    }

    // PHASE 2: ONE single store mutation for ALL scenes
    if (pending.length > 0) {
        store().bulkReplaceAutoShots(pending.map((r) => ({ sceneId: r.sceneId, newShots: r.newShots })));
        // v1.9: every scene's shots (the writer's + the template's) in SCRIPT order — where their words sit.
        {
            const st = store();
            const proj = st.project;
            if (proj) {
                const { spans: fresh } = linkShotList(proj.scenes, proj.shotRows, lines);
                for (const r of pending) {
                    const rows = proj.shotRows.filter((sr) => sr.sceneId === r.sceneId);
                    const ordered = orderByScript(rows, fresh, lines);
                    const current = [...rows].sort((a, b) => a.order - b.order).map((sr) => sr.id);
                    if (ordered.join() !== current.join()) st.reorderShotsInScene(r.sceneId, ordered);
                }
            }
        }
        // Record hashes AFTER the mutation — the cache AND the persisted scene
        for (const r of pending) {
            hashCache.set(r.headingKey, r.contentHash);
            store().updateScene(r.sceneId, { compiledContentHash: r.contentHash });
            report.scenesBuilt.push(r.sceneId);
            // A7: shots just re-derived from the current screenplay are synced
            for (const shot of store().shotsForScene(r.sceneId)) {
                if (shot.screenplaySyncStatus === 'needs_review') store().updateShotRow(shot.id, { screenplaySyncStatus: 'synced' } as Partial<ShotRow>);
            }
        }
    }
    // (b) v1.19.6: leftovers — scenes no longer in the script holding nothing of the user's — are removed.
    if (realHeadings.length > 0) {
        const live = store().project;
        if (live) {
            const inScript = new Set(realHeadings.map((b) => headingKeyOf(b.heading)));
            const leftovers = live.scenes.filter((s) => !inScript.has(headingKeyOf(s.heading)) && !sceneHoldsUserWork(live, s.id));
            for (const s of leftovers) { store().deleteScene(s.id); report.scenesRemoved.push(s.id); }
        }
    }
    return report;
}
