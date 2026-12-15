'use client';
/* ═══════════════════════════════════════════════════════════════
   Story Town — persist the LTX timeline.

   LTX already autosaves: it calls saveProject() on a debounce and again on
   unmount. Story Town was passing a no-op ("web: no persist yet") and building
   a fresh empty project on every mount, so walking away from Muybridge threw
   the cut away.

   The catch is durability. A clip's `path` is a session blob: URL handed out by
   the media cache — write that to disk and you get dead clips on reload. So we
   save the media VAULT KEY next to each asset and blank the blob path; on load
   we re-resolve the key into a fresh URL. Assets with a real http(s) path (an
   external render) keep it and need no key.

   Edit-first (2026-10-16): footage imported from the user's own drive is never
   uploaded. Its asset is saved with path `local:<id>` (a file handle kept by
   local-footage.ts) and its small preview under a vault key. On load the link is
   turned back into a playable URL — or, if Chrome needs the user's OK again /
   the file moved, it's reported (unresolvedLocal) so the editor can ask, loudly.

   BIG SAVE (2026-11-13): the cut, its earlier saves and the shots live in IndexedDB through
   `lib/project-data-store.ts` (sync memory + debounced IndexedDB), never localStorage — a 1000-clip
   cut is ~1 MB and localStorage's ~5 MB is shared with the whole site. Same key names as before.
   ═══════════════════════════════════════════════════════════════ */
import type { Project, Asset } from '@ltx-editor/types/project-model';
import { resolveMediaUrls } from '@/lib/media-url-cache';
import { LOCAL_PREFIX, isLocalPath, localIdOf, urlForLocal, linkState, getRecord, type LinkState } from '@/lib/local-footage';
import { bell } from '@/stores/error-log-store';
import { markProjectHasWork, syncMuybridgeCut, useProjectStore } from '@/stores/project-store';
import { segmentStorageKey, localSegmentsSavedAt, useSegments } from '@/stores/segment-store';
import { repairTakeFiles, type TakeFileRepairRecord } from './take-file-repair';
import { getProjectData, setProjectData, onProjectDataChange, openProjectData } from '@/lib/project-data-store';

const key = (projectId: string) => `st:ltx-project:${projectId}`;
/* Canvas SPEED (2026-11-13): a shot card's media read (`savedClipMedia`) parsed the WHOLE saved cut (~1 MB on a
   1000-shot film) once PER CARD — 6 s of an opening. The parsed cut is cached per project; every write in this
   module goes through `writeCut` (drops it), and another tab's write arrives through project-data-store (drops it). */
let cutCache: { projectId: string; saved: Saved | null } | null = null;
function readCut(projectId: string): Saved | null {
    if (cutCache?.projectId !== projectId) cutCache = { projectId, saved: JSON.parse(getProjectData(key(projectId)) || 'null') as Saved | null };
    return cutCache.saved;
}
function writeCut(projectId: string, raw: string): void {
    cutCache = null;
    setProjectData(key(projectId), raw);
}
onProjectDataChange((k) => { if (k.startsWith('st:ltx-project:')) cutCache = null; });
/* Earlier saves of each cut (2026-10-21, after Klotho First's cut was wiped by a blank save):
   one copy was all we kept, so one bad save lost everything. Now the last saves are kept too. */
const histKey = (projectId: string) => `st:ltx-history:${projectId}`;
/* The owner (2026-10-21): "the last three versions should be enough… with enough time in between…
   maybe this is a save that was three hours ago or an hour ago". So: three copies, one an hour —
   a day's editing reads as three points in time, not twelve near-identical ones. */
const MAX_VERSIONS = 3;
const VERSION_EVERY_MS = 60 * 60_000;

/* THE SAVE SIGNAL (Card F, 2026-10-22). A shot's card reads its media from the SAVED cut
   (`savedClipMedia`) — but the runner links segment↔clip and re-runs the card effect BEFORE the
   editor's autosave has written the new clip, so the card kept showing the prompt until a reload.
   Every successful save announces itself here; the canvas re-reads the cut when it hears it.
   ONE choke point (both callers — the editor's own save and MuybridgeAutosave — funnel through
   saveLtxProject), no polling. */
export const LTX_SAVED_EVENT = 'st:ltx-saved';

/** Announce a landed timeline save to whoever mirrors the saved cut (the Muybridge canvas).
 *  Best-effort: a save that LANDED must never be reported as failed because a listener blew up. */
function announceSaved(projectId: string): void {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    try { window.dispatchEvent(new CustomEvent(LTX_SAVED_EVENT, { detail: { projectId } })); }
    catch (e) { console.warn('[ltx-persist] could not announce the save (the cut is saved):', e); }
}

export interface TimelineVersion { at: number; clips: number; raw: string }

const clipsIn = (p: { timelines?: Array<{ clips?: unknown[] }> } | undefined | null) =>
    (p?.timelines ?? []).reduce((n, t) => n + (t.clips?.length ?? 0), 0);

export function listLtxVersions(projectId: string): TimelineVersion[] {
    if (typeof window === 'undefined') return [];
    try { return JSON.parse(getProjectData(histKey(projectId)) || '[]') as TimelineVersion[]; }
    catch (e) { console.warn('[ltx-persist] earlier saves unreadable', e); return []; }
}

/** Keep `raw` (a whole saved cut) as an earlier save. Drops the oldest when the browser is full. */
function keepVersion(projectId: string, raw: string, clips: number, force = false): void {
    const list = listLtxVersions(projectId);
    const last = list[0];
    if (last && last.raw === raw) return;
    // At most one earlier save an hour. `force` is the destructive-save path (clips just went away)
    // and always keeps a copy; a restore also forces, so putting an earlier save back can be undone.
    if (!force && last && Date.now() - last.at < VERSION_EVERY_MS) return;
    // A failed IndexedDB write is reported once, loudly, by project-data-store (Bell + save indicator).
    setProjectData(histKey(projectId), JSON.stringify([{ at: Date.now(), clips, raw }, ...list].slice(0, MAX_VERSIONS)));
}

/** Put an earlier save back. The cut showing now is kept as an earlier save first, so this can be undone. */
export function restoreLtxVersion(projectId: string, at: number): boolean {
    const v = listLtxVersions(projectId).find((x) => x.at === at);
    if (!v) { bell('That earlier save is no longer there.', 'error'); return false; }
    const cur = getProjectData(key(projectId));
    if (cur) { try { keepVersion(projectId, cur, clipsIn(JSON.parse(cur).project), true); } catch { /* unreadable current: nothing worth keeping */ } }
    try { writeCut(projectId, v.raw); }
    catch (e) { bell('Could not put the earlier save back.', 'error', String(e)); return false; }
    bell(`Timeline put back to the save from ${new Date(at).toLocaleString()} (${v.clips} clips).`, 'success');
    return true;
}

/* The lookup tables below live on globalThis, not in module scope: a module reload (an app
   update, or a dev hot-reload) must never forget which clip is which file — the next autosave
   would otherwise write dead session URLs over a good saved cut (found 2026-10-16). */
type PersistMaps = {
    /** assetId → media vault key, for assets that came from the Bin, the canvas, or the editor */
    assetMediaKeys: Map<string, string>;
    /** assetId → local footage id (file on the user's drive) */
    assetLocalIds: Map<string, string>;
    /** assetId → vault key of its small preview picture */
    assetThumbKeys: Map<string, string>;
    /** session URL → vault key, for results made in the editor */
    pathKeys: Map<string, string>;
};
const G = globalThis as unknown as { __stLtxPersist?: PersistMaps };
const maps: PersistMaps = G.__stLtxPersist ??= {
    assetMediaKeys: new Map(), assetLocalIds: new Map(), assetThumbKeys: new Map(), pathKeys: new Map(),
};
const { assetMediaKeys, assetLocalIds, assetThumbKeys } = maps;

export function rememberAssetMediaKey(assetId: string, mediaKey?: string): void {
    if (mediaKey) assetMediaKeys.set(assetId, mediaKey);
}
/** session URL → vault key, for results made in the editor (takes, edited pictures). The saver
 *  stores the KEY wherever that URL appears (asset path or any take), never the URL. */
const pathKeys = maps.pathKeys;
export function rememberPathKey(url: string, mediaKey: string): void {
    if (url && mediaKey) pathKeys.set(url, mediaKey);
}
/** Before adding a take, pin what the asset shows now (a vault drop) so take 0 survives a reload.
 *  take-maker-honest (2026-12-11): a path that already has its OWN key is never re-pinned — the asset's path follows
 *  its newest take (vendor addAssetTake) while assetMediaKeys still holds the key from load, so overwriting saved
 *  the earlier take of a session under ANOTHER take's key (after reload it played that take's file). */
export function pinAssetPath(assetId: string, currentPath: string | undefined): void {
    const mk = assetMediaKeys.get(assetId);
    if (mk && currentPath && !pathKeys.has(currentPath)) pathKeys.set(currentPath, mk);
}
/** A preview picture for a result made in the editor (a segment's shot): stored by vault key. */
export function rememberAssetThumbKey(assetId: string, thumbKey?: string | null): void {
    if (thumbKey) assetThumbKeys.set(assetId, thumbKey);
}
export function rememberAssetLocal(assetId: string, localId: string, thumbKey?: string | null): void {
    assetLocalIds.set(assetId, localId);
    if (thumbKey) assetThumbKeys.set(assetId, thumbKey);
}

export type Saved = {
    project: Project;
    mediaKeys: Record<string, string>;
    localIds?: Record<string, string>;
    thumbKeys?: Record<string, string>;
    /** assetId → { takeIndex → vault key } for takes made in the editor. */
    takeKeys?: Record<string, Record<number, string>>;
    /** MUYB-CLOUD step 2: when this save landed — the ONE clock `reconcileCloudMuybridgeCut`
     *  compares against the cloud copy's `muybridgeCut.savedAt` to decide which is newer. */
    savedAt?: number;
    /** take-file-repair: the one-time repair's flag + its change log (every re-point and every flag, with evidence). */
    takeFileRepair?: TakeFileRepairRecord;
};

/** The vault key behind an asset RIGHT NOW, from the live maps (no localStorage read):
 *  a result made in the editor is known by its path, a dropped/imported file by its asset id.
 *  Used by the sound door to point a card at the SAME media as a timeline clip (no copy). */
export function liveMediaKeyFor(path: string | undefined, assetId: string | undefined, projectId: string, clipId?: string): string | null {
    if (path) { const k = pathKeys.get(path); if (k) return k; }
    if (assetId) { const k = assetMediaKeys.get(assetId); if (k) return k; }
    // imported-clips-are-shots: the director's own file linked from their drive → its `local:<id>` link (media-store
    // getMedia reads it from the drive for a tool send) — never the session blob: URL.
    if (isLocalPath(path)) return path;
    if (assetId) { const l = assetLocalIds.get(assetId); if (l) return `${LOCAL_PREFIX}${l}`; }
    // Nothing live for a fresh clip? Fall back to the saved cut (established path for cards).
    if (projectId && clipId) return savedClipMedia(projectId, clipId)?.videoKey ?? null;
    return null;
}

/** Shot cards on the canvas: the vault keys of a clip's current take + its preview picture, read
 *  from the saved cut (so the card's front shows the real shot). Null when not made/saved yet. */
export function savedClipMedia(projectId: string, clipId: string): { videoKey?: string; posterKey?: string } | null {
    if (typeof window === 'undefined' || !projectId) return null;
    try {
        const saved = readCut(projectId);
        return saved ? clipKeysIn(saved, clipId) : null;
    } catch { /* unreadable save: the card shows its words instead */ }
    return null;
}

/** The vault keys a SAVED cut holds for a clip (its current take + preview). A clip-only asset is read from the clip. */
function clipKeysIn(saved: Pick<Saved, 'project' | 'mediaKeys' | 'thumbKeys' | 'takeKeys'>, clipId: string): { videoKey?: string; posterKey?: string } | null {
    for (const t of saved.project?.timelines ?? []) {
        const c = t.clips?.find((x) => x.id === clipId);
        if (!c?.assetId) continue;
        const a = saved.project.assets?.find((x) => x.id === c.assetId) ?? c.asset ?? undefined;
        const tk = saved.takeKeys?.[c.assetId];
        const takeIdx = c.takeIndex ?? a?.activeTakeIndex ?? 0;
        // One still per ASSET is only ever the first take's picture: with several takes it would put take 1's
        // still on take 3. Then show no still — the card's own video shows the active take's first frame.
        const manyTakes = (a?.takes?.length ?? 1) > 1;
        // imported-clips-are-shots: a take / file linked from the drive is saved as `local:<id>` — that link IS its key.
        const local = [a?.takes?.length ? a.takes[takeIdx]?.path : a?.path].find((p) => isLocalPath(p));
        return { videoKey: tk?.[takeIdx] ?? saved.mediaKeys?.[c.assetId] ?? local, posterKey: manyTakes ? undefined : saved.thumbKeys?.[c.assetId] };
    }
    return null;
}

/** H-RUN-109: the vault key the SAVER would write for this clip right now (same resolution as saveLtxProject),
 *  or null when a reload would lose it. The AD's result check reads this — never the live session URL. */
export function durableClipKey(project: Pick<Project, 'assets' | 'timelines'>, clipId: string): string | null {
    const r = resolveForSave(project);
    return clipKeysIn({ project: { ...project, assets: r.assets, timelines: r.timelines } as Project, mediaKeys: r.mediaKeys, takeKeys: r.takeKeys }, clipId)?.videoKey ?? null;
}

/** LTX-8: every take of a clip with the vault key the SAVER writes (null = a reload loses it) — what the AD reads
 *  after a reload to say whether each take is really there (checkClipTakes), never "for your eyes". Take = 1-based. */
export function durableTakeKeys(project: Pick<Project, 'assets' | 'timelines'>, clipId: string): Array<{ take: number; key: string | null; active: boolean; settings?: Record<string, string>; width?: number; height?: number }> {
    const r = resolveForSave(project);
    for (const t of r.timelines) {
        const c = t.clips?.find((x) => x.id === clipId);
        if (!c?.assetId) continue;
        const a = r.assets.find((x) => x.id === c.assetId) ?? c.asset ?? undefined;
        const active = c.takeIndex ?? a?.activeTakeIndex ?? 0;
        return (a?.takes ?? []).map((tk, i) => ({ take: i + 1, key: r.takeKeys[c.assetId!]?.[i] ?? (isLocalPath(tk.path) ? tk.path : null), active: i === active,
            ...(tk.settings ? { settings: tk.settings as Record<string, string> } : {}),
            ...(tk.recipe ? { recipe: tk.recipe } : {}), // take-reuse: the shot request that made it
            ...(tk.repairedFrom ? { repairedFrom: tk.repairedFrom } : {}), // take-file-repair: the key it was saved under before
            ...(tk.width && tk.height ? { width: tk.width, height: tk.height } : {}) })); // SOURCE-SIZE TRUTH: its measured pixels
    }
    return [];
}

const isEphemeral = (path: string | undefined) => !!path && (path.startsWith('blob:') || path.startsWith('data:'));

/** Assets that live ONLY inside a timeline clip (`clip.asset`, not in `project.assets`), one per id. */
function clipOnlyAssets(project: Pick<Project, 'assets' | 'timelines'> | undefined): Asset[] {
    const known = new Set((project?.assets ?? []).map((a) => a.id));
    const out = new Map<string, Asset>();
    for (const t of project?.timelines ?? []) for (const c of t.clips ?? []) {
        if (c.asset && !known.has(c.asset.id) && !out.has(c.asset.id)) out.set(c.asset.id, c.asset);
    }
    return [...out.values()];
}

/** What the saver writes: every asset (project list AND clip-only copies) with its vault keys, never a blob:.
 *  Pure over the live key maps. The AD's result check reads THIS (`durableClipKey`), not the live URL. */
function resolveForSave(project: Pick<Project, 'assets' | 'timelines'>, prevAsset: Map<string, Asset> = new Map()) {
    const mediaKeys: Record<string, string> = {};
    const localIds: Record<string, string> = {};
    const thumbKeys: Record<string, string> = {};
    const takeKeys: Record<string, Record<number, string>> = {};
    const saveAsset = (a: Asset): Asset => {
        let out = a;
        const lid = assetLocalIds.get(a.id) ?? (isLocalPath(a.path) ? localIdOf(a.path) : undefined);
        if (lid) localIds[a.id] = lid;
        // Takes: each one is stored as a vault key (made in the editor) or as the local link
        // (the original file from the user's drive). Never as a session URL.
        if (a.takes?.length) {
            const tk: Record<number, string> = {};
            const takes = a.takes.map((t, i) => {
                const k = pathKeys.get(t.path);
                let next = t;
                if (k) { tk[i] = k; next = { ...t, path: '' }; }
                else if (lid && (isEphemeral(t.path) || isLocalPath(t.path))) next = { ...t, path: `${LOCAL_PREFIX}${lid}` };
                else if (t.path?.startsWith('blob:')) next = { ...t, path: '' };   // never save a blob: (H-RUN-109)
                if (isEphemeral(next.smallThumbnailPath) || isEphemeral(next.bigThumbnailPath)) next = { ...next, smallThumbnailPath: undefined, bigThumbnailPath: undefined };
                return next;
            });
            if (Object.keys(tk).length) takeKeys[a.id] = tk;
            out = { ...out, takes };
        }
        // The asset's own path: a result made in the editor wins, then a vault drop, then the local link.
        const mk = (a.path ? pathKeys.get(a.path) : undefined) ?? assetMediaKeys.get(a.id);
        if (mk) {
            mediaKeys[a.id] = mk;
            if (isEphemeral(a.path)) out = { ...out, path: '' };    // never persist a blob:/data: pointer
        } else if (lid) {
            out = { ...out, path: `${LOCAL_PREFIX}${lid}` };
        }
        // A picture made in the editor uses itself as its preview: store the same vault key.
        const tk = assetThumbKeys.get(a.id) ?? (a.smallThumbnailPath ? pathKeys.get(a.smallThumbnailPath) : undefined);
        if (tk) thumbKeys[a.id] = tk;
        if (isEphemeral(out.smallThumbnailPath) || isEphemeral(out.bigThumbnailPath)) {
            out = { ...out, smallThumbnailPath: undefined, bigThumbnailPath: undefined };
        }
        if (isEphemeral(out.path)) {
            // Still a session URL nobody can place: keep the last good saved path rather than a dead one.
            const old = prevAsset.get(a.id)?.path;
            out = { ...out, path: old && !isEphemeral(old) ? old : '' };
        }
        return out;
    };
    const assets = (project.assets ?? []).map(saveAsset);
    // Timeline clips keep their own copy of the asset — scrub dead blob: pointers there too. A clip whose asset is
    // NOT in project.assets (a sound placed with insertAssetsToTimeline only) is resolved the same way, by its
    // own copy: H-RUN-109 — those copies were written with their raw blob: path and no vault key, lost on reload.
    const byId = new Map(assets.map((a) => [a.id, a]));
    const timelines = (project.timelines ?? []).map((t) => ({
        ...t,
        clips: (t.clips ?? []).map((c) => (!c.asset ? c : c.assetId && byId.has(c.assetId) ? { ...c, asset: byId.get(c.assetId)! } : { ...c, asset: saveAsset(c.asset) })),
    }));
    return { assets, timelines, mediaKeys, localIds, thumbKeys, takeKeys };
}

export function saveLtxProject(projectId: string, project: Project): boolean {
    if (typeof window === 'undefined' || !projectId) return false;
    // Safety net: anything we can't place right now keeps what the last good save said about it.
    let prev: Saved | null;
    const prevRaw = getProjectData(key(projectId));
    try { prev = JSON.parse(prevRaw || 'null'); } catch { prev = null; }
    const prevClips = clipsIn(prev?.project);
    const nextClips = clipsIn(project);
    // GUARD 1 — identity: a timeline only ever saves under its own project. (Klotho First, 2026-10-21:
    // the editor kept the last project's timeline after a switch and saved it under the new name.)
    if (prev?.project?.id && project.id && prev.project.id !== project.id) {
        bell('A timeline from another project tried to save over this one — blocked. Nothing was changed.', 'error',
            `kept: ${prev.project.id} · refused: ${project.id}`, 'Timeline');
        return false;
    }
    // GUARD 2 — never let an empty timeline replace one with clips, whichever way it saves.
    if (nextClips === 0 && prevClips > 0) {
        bell(`Kept your saved timeline (${prevClips} clips) — an empty timeline tried to save over it.`, 'warning',
            'If you cleared it on purpose, use File → Earlier Saves to pick what to keep.', 'Timeline');
        return false;
    }
    // Keep the cut we are about to replace as an earlier save (always when clips go away).
    if (prevRaw && prevClips > 0) keepVersion(projectId, prevRaw, prevClips, nextClips < prevClips);
    const prevAsset = new Map([...clipOnlyAssets(prev?.project), ...(prev?.project?.assets ?? [])].map((a) => [a.id, a]));
    for (const a of [...(project.assets ?? []), ...clipOnlyAssets(project)]) {
        if (!assetMediaKeys.has(a.id) && prev?.mediaKeys?.[a.id]) assetMediaKeys.set(a.id, prev.mediaKeys[a.id]);
        if (!assetLocalIds.has(a.id) && prev?.localIds?.[a.id]) assetLocalIds.set(a.id, prev.localIds[a.id]);
        if (!assetThumbKeys.has(a.id) && prev?.thumbKeys?.[a.id]) assetThumbKeys.set(a.id, prev.thumbKeys[a.id]);
        const pt = prev?.takeKeys?.[a.id];
        if (pt && a.takes) a.takes.forEach((t, i) => { if (pt[i] && t.path && !pathKeys.has(t.path)) pathKeys.set(t.path, pt[i]); });
    }
    const { assets, timelines, mediaKeys, localIds, thumbKeys, takeKeys } = resolveForSave(project, prevAsset);
    const savedAt = Date.now();
    const savedBlob: Saved = { project: { ...project, assets, timelines }, mediaKeys, localIds, thumbKeys, takeKeys, savedAt, ...((repairFlag.get(projectId) ?? prev?.takeFileRepair) ? { takeFileRepair: repairFlag.get(projectId) ?? prev?.takeFileRepair } : {}) /* this load's flag wins: a v1 flag in prev must not undo v2 */ };
    try {
        writeCut(projectId, JSON.stringify(savedBlob));
    } catch (e) {
        // Never let a save crash the editor — and never fail quietly either.
        bell('Your timeline could not be saved — this browser\'s storage is full.', 'error', String(e), 'Timeline');
        return false;
    }
    // Owner 2026-11-14: a routine save is NOT a Bell notice (the save indicator covers saving; a failed save stays loud).
    // MUYB-CLOUD step 1: ≥1 clip counts as real work, even if nothing was ever touched outside
    // Muybridge — tells project-store so the project leaves the unsaved list and gets a cloud row.
    markProjectHasWork(projectId, nextClips);
    // MUYB-CLOUD step 2: the cut travels with the project (project_data), not just this browser's
    // localStorage. segment-store.ts's `save` supplies the `segments` half.
    syncMuybridgeCut(projectId, { cut: savedBlob });
    // The cut is on disk: tell the canvas so a card whose shot just finished shows its video NOW
    // (before this, the card only caught up on a reload — Card F, 2026-10-22).
    announceSaved(projectId);
    return true;
}

/* ─── MUYB-CLOUD step 2: the cloud copy of the cut restores into this browser on open ─── */

/** The local fast-cache's own save clock (0 when nothing is saved locally yet). */
function localLtxSavedAt(projectId: string): number {
    if (typeof window === 'undefined' || !projectId) return 0;
    try {
        const raw = getProjectData(key(projectId));
        if (!raw) return 0;
        return (JSON.parse(raw) as Saved).savedAt ?? 0;
    } catch { return 0; }
}

/** Writes a cloud-restored cut into localStorage, through the SAME guards `saveLtxProject` uses
 *  (identity, never-empty-over-clips, history ring) — just skipping the live-map resolution,
 *  because the cloud blob already carries its own mediaKeys/localIds/thumbKeys/takeKeys and
 *  `loadLtxProject` will re-prime the live maps from THIS copy the moment it reads it back. */
function restoreCloudLtxCut(projectId: string, cloud: Saved): boolean {
    if (typeof window === 'undefined' || !projectId || !cloud?.project) return false;
    const prevRaw = getProjectData(key(projectId));
    let prev: Saved | null;
    try { prev = JSON.parse(prevRaw || 'null'); } catch { prev = null; }
    // GUARD 1 — identity: a cut only ever restores under its own project.
    if (prev?.project?.id && cloud.project.id && prev.project.id !== cloud.project.id) {
        bell('A cloud timeline from another project tried to restore over this one — blocked.', 'error',
            `kept: ${prev.project.id} · refused: ${cloud.project.id}`, 'Timeline');
        return false;
    }
    const prevClips = clipsIn(prev?.project);
    const nextClips = clipsIn(cloud.project);
    // GUARD 2 — never let an empty cloud cut replace a local one that has clips.
    if (nextClips === 0 && prevClips > 0) {
        bell(`Kept your local timeline (${prevClips} clips) — the cloud copy was empty.`, 'warning', undefined, 'Timeline');
        return false;
    }
    // Keep the cut we are about to replace as an earlier save.
    if (prevRaw && prevClips > 0) keepVersion(projectId, prevRaw, prevClips, nextClips < prevClips);
    try {
        writeCut(projectId, JSON.stringify(cloud));
    } catch (e) {
        bell('Could not restore your timeline from the cloud — this browser\'s storage is full.', 'error', String(e), 'Timeline');
        return false;
    }
    bell(`Timeline restored from the cloud (${nextClips} clip${nextClips === 1 ? '' : 's'}).`, 'success', undefined, 'Timeline');
    return true;
}

/** Called once per project, BEFORE the editor (or segment store) reads localStorage: pulls the
 *  cloud copy (`project.muybridgeCut`, from `project_data`) down into the local fast cache —
 *  the CUT and the SHOTS are two independent parts, each restored only when ITS OWN local copy
 *  is missing or older, never gated on the other part's clock:
 *    - cut: via `restoreCloudLtxCut` (all its guards) when `cloud.savedAt` is newer than this
 *      browser's own cut save clock (`localLtxSavedAt`) — unchanged from before.
 *    - shots: restored when local shots are missing/empty, OR when the cloud's OWN shots clock
 *      (`cloud.segmentsSavedAt`) is strictly newer than this browser's own shots-save clock
 *      (`localSegmentsSavedAt`, stamped by segment-store's `save` path) — independent of the
 *      cut's `savedAt` (MUYB-CLOUD fix 3: the two halves save at different times, so piggybacking
 *      the shots' freshness on the cut's clock, or on a raw count comparison, either stranded a
 *      newer local edit or let a stale-but-bigger cloud copy win). A cloud copy with FEWER shots
 *      than local never wins, regardless of either clock ("never fewer-over-more stays").
 *  `local:` footage stays `local:` (never uploaded) — it shows up as needing relink via the
 *  existing unresolvedLocal path.
 *  Also promotes an OLD cloud project that has Muybridge shots/cut but was saved before
 *  MUYB-CLOUD step 1 (so `project.muybridge.clipCount` was never written) into a real project —
 *  `markProjectHasWork` is idempotent and a no-op when the count already matches. */
export function reconcileCloudMuybridgeCut(projectId: string, cloud: { savedAt: number; cut: unknown; segments?: unknown[]; segmentsSavedAt?: number } | null | undefined): void {
    if (typeof window === 'undefined' || !projectId || !cloud) return;
    const cloudCut = cloud.cut as Saved | null;
    if (cloud.savedAt > localLtxSavedAt(projectId) && cloudCut?.project) {
        restoreCloudLtxCut(projectId, { ...cloudCut, savedAt: cloud.savedAt });
    }
    const cloudClipCount = clipsIn(cloudCut?.project);
    if (cloudClipCount > 0) markProjectHasWork(projectId, cloudClipCount);
    const segs = Array.isArray(cloud.segments) ? cloud.segments : [];
    if (!segs.length) return;
    let localCount = 0;
    try { localCount = (JSON.parse(getProjectData(segmentStorageKey(projectId)) || '[]') as unknown[]).length; } catch { /* unreadable → treat as empty */ }
    if (segs.length < localCount) return; // never let fewer cloud shots replace more local ones
    if (localCount > 0 && (cloud.segmentsSavedAt ?? 0) <= localSegmentsSavedAt(projectId)) return; // local shots are current — not older, don't touch them
    setProjectData(segmentStorageKey(projectId), JSON.stringify(segs));
}

/* ─── Footage that couldn't be reopened on load (Chrome wants the OK again, or the file moved) ─── */

/** 'offline' = the clip points at no file this browser can open (an XML import whose file wasn't
 *  found, a bare disk path). It needs a Relink — the player can't guess where the file is. */
/** 'lost' = a recording made in the app whose file was never saved (H-RUN-109): nothing to relink, remake it. */
export interface UnresolvedFootage { assetId: string; localId: string; name: string; state: LinkState | 'offline' | 'lost' }

/** Can the player actually open this path? (blob/http/data = yes; a disk path or nothing = no) */
export const isPlayablePath = (p: string | undefined | null): boolean =>
    !!p && /^(blob:|https?:|data:|\/api\/|\/media\/)/.test(p);
const fileNameOf = (p: string) => p.split(/[\\/]/).pop() || p;

/** Clips with no openable file → the offline bar + the Bell. Called after import and on every open. */
export function reportOfflineFootage(assets: Asset[], alsoMissing: UnresolvedFootage[] = []): UnresolvedFootage[] {
    const seen = new Set(alsoMissing.map((m) => m.assetId));
    const offline: UnresolvedFootage[] = [];
    for (const a of assets) {
        if (seen.has(a.id) || isLocalPath(a.path) || isPlayablePath(a.path)) continue;
        if (a.type !== 'video' && a.type !== 'audio' && a.type !== 'image') continue;
        offline.push({ assetId: a.id, localId: '', name: a.path ? fileNameOf(a.path) : a.prompt.replace(/^Imported: /, ''), state: 'offline' });
    }
    const all = [...alsoMissing, ...offline];
    setUnresolved(all);
    const gone = all.filter((m) => m.state === 'offline' || m.state === 'missing');
    lastOfflineCheck = { at: Date.now(), gone: gone.length };
    if (gone.length) {
        bell(`${gone.length} file${gone.length === 1 ? ' is' : 's are'} offline — these clips won't play until you relink them.`, 'warning',
            gone.slice(0, 6).map((m) => m.name).join(', ') + (gone.length > 6 ? ` and ${gone.length - 6} more` : '') + ' · use "Relink offline media" above the timeline.', 'Timeline');
    }
    const lost = all.filter((m) => m.state === 'lost');
    if (lost.length) {
        bell(`${lost.length} recording${lost.length === 1 ? ' was' : 's were'} never saved and ${lost.length === 1 ? 'is' : 'are'} lost — remake ${lost.length === 1 ? 'it' : 'them'}.`, 'error',
            lost.slice(0, 6).map((m) => m.name).join(', ') + ' · the clip says "LOST" on the timeline.', 'Timeline');
    }
    return all;
}
/* RECORDING HOLES (owner 2026-12-08): a clip whose FILE TYPE no browser can play (an MXF from an XML import) used to sit
   on the timeline as a silent black clip. ONE pure rule (`cantPlayWords` — by the file's own name: XML imports keep it in
   `prompt`, media imports as "Imported: <name>"), shown ON the clip (VideoEditorTimelineEditingPanel) and said once per
   file in the Bell (`reportUnplayableFootage`, beside the offline check — import + project load). */
const BROWSER_CANT_PLAY = new Set(['mxf', 'r3d', 'braw', 'ari', 'avi', 'wmv', 'flv', 'dpx', 'gxf', 'lxf']);
export function cantPlayWords(a: Pick<Asset, 'type' | 'path' | 'prompt'> | null | undefined): string | null {
    if (!a || a.type !== 'video') return null;
    const name = (a.prompt || '').replace(/^Imported: /, '') || (a.path && !/^(blob|data|local):/.test(a.path) ? fileNameOf(a.path) : '');
    const ext = /\.([a-z0-9]{2,5})$/i.exec(name.trim())?.[1]?.toLowerCase();
    return ext && BROWSER_CANT_PLAY.has(ext) ? `can't play this file type in the browser (.${ext}) — convert it to MP4 or MOV (H.264) and relink` : null;
}
const saidUnplayable = new Set<string>();
export function reportUnplayableFootage(assets: readonly Asset[]): string[] {
    const fresh = assets.filter((a) => cantPlayWords(a) && !saidUnplayable.has(a.id));
    for (const a of fresh) saidUnplayable.add(a.id);
    if (fresh.length) {
        const names = fresh.map((a) => a.prompt.replace(/^Imported: /, '') || a.id);
        bell(`${fresh.length} clip${fresh.length === 1 ? '' : 's'} can't play in the browser (file type) — the clip says so on the timeline.`, 'warning',
            names.slice(0, 6).join(', ') + (names.length > 6 ? ` and ${names.length - 6} more` : '') + ' · convert to MP4 / MOV (H.264), then relink.', 'Timeline');
    }
    return fresh.map((a) => a.id);
}
let unresolved: UnresolvedFootage[] = [];
/** KR-3: the last offline check (bell-recheck clears the "files are offline" Bell line once a newer check finds none). */
let lastOfflineCheck = { at: 0, gone: 0 };
export const offlineCheck = (): { at: number; gone: number } => lastOfflineCheck;
const listeners = new Set<() => void>();
export function getUnresolvedFootage(): UnresolvedFootage[] { return unresolved; }
export function onUnresolvedFootageChange(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
function setUnresolved(next: UnresolvedFootage[]) { unresolved = next; listeners.forEach((f) => f()); }

/** Words on a clip whose made recording is gone (H-RUN-109). */
export const LOST_RECORDING = 'Recording lost — remake';

/** Load-time repair (H-RUN-109): a saved `blob:` path is dead in a new page session. Older saves wrote one for
 *  made sounds with no vault key. If this session still knows its key (pathKeys), it is kept and the key is
 *  remembered so the next save stores it; otherwise the clip is marked LOST (loud, on the clip) — never a silent
 *  empty clip. Pure apart from the key maps; `missing` collects the lost item. */
export function lostRecordingRepair(saved: Asset, loaded: Asset, hasLocalFile: boolean, missing: UnresolvedFootage[]): Asset {
    const dead = new Set<string>();
    for (const p of [saved.path, ...(saved.takes ?? []).map((t) => t.path)]) {
        if (!p?.startsWith('blob:')) continue;
        const known = pathKeys.get(p);
        if (known) { if (p === saved.path) rememberAssetMediaKey(saved.id, known); } else dead.add(p);
    }
    let out = loaded;
    if (dead.size && out.takes?.length) out = { ...out, takes: out.takes.map((t) => (dead.has(t.path) ? { ...t, path: '' } : t)) };
    const isMedia = out.type === 'audio' || out.type === 'video' || out.type === 'image';
    if (isMedia && !hasLocalFile && dead.size && (!out.path || dead.has(out.path))) {
        out = { ...out, path: '' };
        const what = out.prompt?.replace(/^Imported: /, '').slice(0, 40);
        missing.push({ assetId: out.id, localId: '', name: `${LOST_RECORDING}${what ? `: ${what}` : ''}`, state: 'lost' });
    }
    return out;
}

/** take-file-repair (owner GO 2026-12-11): ONCE per project (flag in the saved cut), before the keys resolve — takes the
 *  old pinAssetPath bug saved under another take's key are pointed back at their own file, or flagged. Evidence = the
 *  shots' version records + the Bin (both loaded before the cut: LtxEditorMount). Saved at once + logged (Bell + X-Ray). */
let repairedNow: Array<{ assetId: string; takeCreatedAt: number }> = [];
const repairFlag = new Map<string, TakeFileRepairRecord>();
function runTakeFileRepair(projectId: string, saved: Saved): Saved {
    const segs = useSegments.getState().segments;
    const { cut, record } = repairTakeFiles(saved, {
        versions: segs.flatMap((s) => (s.versions ?? []).map((v) => ({ ...v, clipId: s.clipId }))),
        binKeys: (useProjectStore.getState().project?.binAssets ?? []).map((b) => b.mediaKey),
    });
    if (!record) return saved;
    const pass2 = !!record.restamped, r2 = record.restamped ?? [];
    const n = pass2 ? 0 : record.changed.length, f = pass2 ? 0 : record.flagged.length;  // a v2 pass re-points nothing
    // Nothing to fix → the stored cut is not rewritten by opening it (big-save-lock); the flag rides the next save.
    repairFlag.set(projectId, record);
    if (n || f || r2.length) {
        try { writeCut(projectId, JSON.stringify(cut)); } catch (e) {
            bell('The take file repair could not be saved — it runs again next time.', 'error', String(e), 'Timeline');
            return saved;
        }
        repairedNow = (pass2 ? r2 : record.changed).map((c) => ({ assetId: c.assetId, takeCreatedAt: c.takeCreatedAt }));
        console.info('[take-file-repair]', record);
        if (pass2) bell(`${r2.length} repaired take${r2.length > 1 ? 's' : ''}: maker set from ${r2.length > 1 ? 'their' : 'its'} own record, size measured again from the right file.`,
            'info', r2.map((c) => `Take ${c.take} (${c.assetId}): ${c.evidence}`).join('\n'), 'Timeline');
        else bell(`${n ? `${n} take${n > 1 ? 's' : ''} pointed back at ${n > 1 ? 'their' : 'its'} own file` : ''}${n && f ? '; ' : ''}${f ? `${f} take${f > 1 ? 's' : ''} marked "file may be wrong — check"` : ''}.`,
            f ? 'warning' : 'info', [...record.changed.map((c) => `Take ${c.take} (${c.assetId}): ${c.from} → ${c.to} — ${c.evidence}`),
                ...record.flagged.map((c) => `Take ${c.take} (${c.assetId}) check: ${c.evidence}`)].join('\n'), 'Timeline');
        // X-Ray: one action row (counts only); lazy — the app-events host pulls the AD recorder in
        if (n || f) void import('@/lib/app-events/host').then((m) => m.noteTakeFileRepair({ changed: n, flagged: f }))
            .catch((e) => bell('The take file repair could not be noted in the app record.', 'warning', String(e), 'Timeline'));
    }
    return cut as Saved;
}
/** The repaired takes of this load (asset id + the take's createdAt), once — use-clip-ai re-measures them (+ the strict
 *  maker filler where the evidence named no maker). `ready` = the take is in the editor now; the rest wait for the next drain. */
export function drainRepairedTakes(ready: (r: { assetId: string; takeCreatedAt: number }) => boolean): Array<{ assetId: string; takeCreatedAt: number }> {
    const r = repairedNow.filter(ready); repairedNow = repairedNow.filter((x) => !r.includes(x)); return r;
}

/** Returns null when nothing is stored, so the caller falls back to a blank timeline. */
export async function loadLtxProject(projectId: string): Promise<Project | null> {
    if (typeof window === 'undefined' || !projectId) return null;
    // This film's saved data into memory (+ the one-time move off localStorage). Unreadable → throw: the caller
    // must not open a blank editor that would save over the cut it couldn't read.
    if (!(await openProjectData(projectId))) throw new Error('the saved timeline could not be read from this computer');
    cutCache = null;
    let saved: Saved;
    try {
        const raw = getProjectData(key(projectId));
        if (!raw) { setUnresolved([]); return null; }
        saved = JSON.parse(raw);
    } catch { setUnresolved([]); return null; }
    if (!saved?.project?.timelines?.length) { setUnresolved([]); return null; }
    saved = runTakeFileRepair(projectId, saved);

    const wanted = [
        ...Object.values(saved.mediaKeys ?? {}), ...Object.values(saved.thumbKeys ?? {}),
        ...Object.values(saved.takeKeys ?? {}).flatMap((m) => Object.values(m)),
    ];
    const urls = wanted.length ? await resolveMediaUrls(wanted) : new Map<string, string>();

    const missing: UnresolvedFootage[] = [];
    const loadAsset = async (a: Asset): Promise<Asset> => {
        let out: Asset = a;
        const mk = saved.mediaKeys?.[a.id];
        if (mk) {
            rememberAssetMediaKey(a.id, mk);          // so the next save still knows
            out = { ...out, path: urls.get(mk) ?? a.path };
        }
        const tk = saved.thumbKeys?.[a.id];
        const thumb = tk ? urls.get(tk) : undefined;
        const lid = saved.localIds?.[a.id] ?? (isLocalPath(a.path) ? localIdOf(a.path) : undefined);
        if (lid) {
            rememberAssetLocal(a.id, lid, tk);
            const live = await urlForLocal(lid);
            if (live) out = { ...out, path: live };
            else {
                const rec = await getRecord(lid);
                missing.push({ assetId: a.id, localId: lid, name: rec?.name ?? a.prompt.replace(/^Imported: /, ''), state: await linkState(lid) });
                // keep the local: link as the path — the player shows nothing, the bar says why
                out = { ...out, path: `${LOCAL_PREFIX}${lid}` };
            }
        }
        if (thumb) out = { ...out, smallThumbnailPath: thumb, bigThumbnailPath: thumb };
        const tks = saved.takeKeys?.[a.id];
        if (out.takes?.length) {
            const liveLocal = lid && !isLocalPath(out.path) ? out.path : undefined;   // the file, if it reopened
            out = { ...out, takes: out.takes.map((t, i) => {
                const k = tks?.[i];
                if (k) {
                    const u = urls.get(k);
                    if (u) rememberPathKey(u, k);
                    return { ...t, path: u ?? '' };
                }
                if (isLocalPath(t.path) && liveLocal) return { ...t, path: liveLocal };
                return t;
            }) };
            // the asset's own path follows its active take
            const act = out.takes?.[out.activeTakeIndex ?? out.takes.length - 1];
            if (act?.path && !isLocalPath(act.path)) out = { ...out, path: act.path };
        }
        if (mk && out.path && !isLocalPath(out.path)) rememberPathKey(out.path, mk);
        return lostRecordingRepair(a, out, !!lid, missing);
    };
    const assets: Asset[] = [];
    for (const a of saved.project.assets ?? []) assets.push(await loadAsset(a));
    // Clip-only assets (a sound placed straight on the timeline) load through the same door (H-RUN-109).
    const clipOnly = new Map<string, Asset>();
    for (const a of clipOnlyAssets(saved.project)) clipOnly.set(a.id, await loadAsset(a));
    reportOfflineFootage([...assets, ...clipOnly.values()], missing);
    reportUnplayableFootage([...assets, ...clipOnly.values()]);
    const byId = new Map(assets.map((a) => [a.id, a]));
    const timelines = (saved.project.timelines ?? []).map((t) => ({
        ...t,
        clips: (t.clips ?? []).map((c) => (!c.asset ? c : c.assetId && byId.has(c.assetId) ? { ...c, asset: byId.get(c.assetId)! } : clipOnly.has(c.asset.id) ? { ...c, asset: clipOnly.get(c.asset.id)! } : c)),
    }));
    return { ...saved.project, assets, timelines };
}
