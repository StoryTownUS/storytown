/* ═══════════════════════════════════════════════════════════════
   Bin Store — Derived selectors & migration helpers

   This module provides:
     1. Zustand-compatible hook selectors for filtering/sorting Bin assets
     2. `indexExistingMedia()` — one-time migration that scans shotRows,
        transitionClips, and bibleEntities to mint BinAsset entries for
        each existing mediaKey

   The actual data lives on `project.binAssets[]` / `project.binFolders[]`
   in the project-store. This file never owns state — it only reads it.

   ── OVERLAY INVARIANT (HEAD_DEV_BRIEFING dual-store trap) ──
   BinAsset is a METADATA OVERLAY, never a copy.
   The physical blob lives in media-store (IDB/cloud), keyed by mediaKey.
   Both BinAsset.mediaKey and ShotRow.media.imageVersions[i] reference
   the SAME key. There is ONE blob, TWO views.
   Sync rule:
     • binAssets[] is the canonical index (Bin reads, drawer browses).
     • imageVersions[] is the legacy per-shot accessor (ShotCards, Finish).
     • putMediaToBin (Phase 4) writes blob + creates BinAsset + writes
       to imageVersions[] — atomically. Neither index without the other.
     • Delete must clear BOTH + call deleteMedia(mediaKey).
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { mediaRole } from '@/lib/bin-grouping';
import { binSlateName } from '@/lib/bin-naming';
import { isHiddenSetPart, isSet3dCard, set3dBytes, set3dCardLine, set3dPartsOf } from '@/lib/bin-set3d';
import { isHiddenPrevisPart } from '@/lib/bin-previs';
import { recordBinRename } from '@/lib/undo/bin-undo';
import type { Project, BinAsset, BinFolder, BinAssetType } from '@/lib/schema';

/* ─── ID Mint ─── */

function binUid(): string {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return `ba-${crypto.randomUUID().slice(0, 12)}`;
    }
    return `ba-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/* ─── Selector Hooks ─── */

export interface BinFilter {
    /** Filter by asset type(s) */
    types?: BinAssetType[];
    /** Filter by folder ID (undefined = all folders) */
    folderId?: string;
    /** Filter by tag (any match) */
    tag?: string;
    /** Filter by "used on timeline" flag */
    usedOnTimeline?: boolean;
    /** Text search in label */
    search?: string;
}

/**
 * Zustand selector: returns the RAW binAssets array from the store.
 *
 * ── PERF INVARIANT (§4 churn prevention) ──
 * This selector returns the STABLE reference `s.project?.binAssets`.
 * It MUST NOT call .filter() / .map() / spread inside the selector —
 * those allocate a new array on every store tick, defeating Object.is
 * equality and causing re-render on every unrelated project mutation.
 *
 * Filtering belongs in the consumer via useMemo, keyed on the stable
 * array + the filter fields. BinDrawer does this correctly.
 */
export function useBinAssets(): BinAsset[] {
    return useProjectStore((s) => s.project?.binAssets ?? EMPTY_ASSETS);
}

/** Stable empty array — avoids allocating [] on every call when binAssets is undefined */
const EMPTY_ASSETS: BinAsset[] = [];

/**
 * Plain (non-React) accessor for the SAME array `useBinAssets()` reads.
 *
 * ONE ACTION, TWO DOORS: the Bin panel's grid and the AD's `listBin` tool both
 * come through here, so the two can never list different media. Headless callers
 * (the AD tool, tests) can't use the hook — this is the hook's own data source.
 */
export function readBinAssets(): BinAsset[] {
    return useProjectStore.getState().project?.binAssets ?? EMPTY_ASSETS;
}
const EMPTY_FOLDERS: BinFolder[] = [];

/** Zustand selector: returns all Bin folders */
export function useBinFolders(): BinFolder[] {
    return useProjectStore((s) => s.project?.binFolders ?? EMPTY_FOLDERS);
}

/** Zustand selector: count of Bin assets */
export function useBinAssetCount(): number {
    return useProjectStore((s) => (s.project?.binAssets ?? []).length);
}

/* ─── Kind + listing (ONE door for the panel chips AND the AD's listBin) ─── */

/** The three kinds the Bin's chips speak — a still, a clip, or sound. */
export type BinKind = 'still' | 'video' | 'audio';

/**
 * Classify a Bin asset as still / video / audio.
 *
 * `mediaRole(mediaKey)` (bin-grouping.ts) is the app's ONE role signal — the key
 * PREFIX, because a shot's image and video takes are both `type:'shot'` and only
 * the prefix tells them apart. The Bin panel's Stills/Videos chips additionally
 * prefer the resolved blob's MIME when it is known (`mimeOf` = `getCachedMimeType`),
 * so a freshly-resolved video beats a stale prefix; the AD tool passes no `mimeOf`
 * and gets the same answer by prefix. ONE rule, two doors.
 */
export function binAssetKind(asset: BinAsset, mimeOf?: (mediaKey: string) => string | undefined): BinKind {
    // bin-labels (owner 2026-12-08, Axon's trace): the kind the FILE said when it was filed / read (putMediaToBin,
    // bin-file-facts fillBinFacts) wins — a 'finishing:upscale-video:…' MP4 was a "still" by its key prefix.
    if (asset.fileKind) return asset.fileKind;
    const mime = mimeOf?.(asset.mediaKey);
    if (mime) return mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'still';
    const role = mediaRole(asset.mediaKey);
    return role === 'video' ? 'video' : role === 'audio' ? 'audio' : 'still';
}

/** One asset, described for a reader — name, kind, the durable key, size/duration. */
export interface BinListRow {
    name: string;
    kind: BinKind;
    mediaKey: string;
    /** The asset's own id — target THIS, never a position in the list. */
    id: string;
    sizeBytes: number | null;
    /** Seconds, when it could be read from the media itself — else null (never guessed). */
    durationSec: number | null;
    /** A still's pixel size (AD-F13): saved on the asset, else from its recipe, else read once from the file and
     *  saved. Null for clips/sound, and for a still whose file couldn't be read (`sizeUnreadable` then says so). */
    width: number | null;
    height: number | null;
    /** A still whose picture couldn't be decoded (or whose file is gone): its size is unknown, said plainly. */
    sizeUnreadable?: true;
    /** bin-3d-sets: this row IS a 3D set (ONE row per set, like the Bin card) — the card's line
     *  ("360 + walk-in · 21 MB"); sizeBytes = every file of the set. Its splat / collider get no row of their own. */
    set3dLine?: string;
    /** bin-labels (owner 2026-12-08): the SAME words as the Bin tile — `plainName` ("Upscaled with SeedVR2 · Shot 1A ·
     *  Take 4") and `line` ("4420 × 1872 · SeedVR2"), from the file's own facts (take-label binItemName / binItemLine). */
    plainName?: string;
    line?: string;
}

export interface BinListFilter {
    /** Only assets of this kind. */
    kind?: BinKind;
    /** Only assets filed in this folder (id or label, e.g. "Coverage from 1A"). */
    bin?: string;
}

/** Resolve a folder argument (id or label) to a folder id; throws loudly if unmatched. */
function resolveFolderId(bin: string, folders: BinFolder[]): string {
    const byId = folders.find((f) => f.id === bin);
    if (byId) return byId.id;
    const byLabel = folders.filter((f) => f.label.toLowerCase() === bin.toLowerCase());
    if (byLabel.length === 1) return byLabel[0].id;
    if (byLabel.length > 1) throw new Error(`There is more than one folder called "${bin}" — pass its id instead.`);
    throw new Error(`There is no Bin folder called "${bin}".`);
}

/**
 * List the Bin's assets, one row each — name, kind, MediaKey, size/duration.
 *
 * ONE ACTION, TWO DOORS: reads `readBinAssets()` — the SAME array the Bin
 * panel's grid renders — so the panel and the AD can never disagree about what
 * is in the Bin. `kind` filters Stills/Videos/Audio (the panel's own classification,
 * `binAssetKind`); `bin` filters to one folder by id or label. Reversible and free.
 *
 * Size comes from the stored blob (a cheap metadata read); duration is read from
 * the media only when the environment can decode it (a browser) — otherwise null,
 * never a guess. A key whose blob is gone reports `sizeBytes: null` and its row
 * still appears: the Bin owns the index, the blob may be elsewhere.
 */
export async function listBinAssets(filter: BinListFilter = {}): Promise<BinListRow[]> {
    const assets = readBinAssets();
    const project = useProjectStore.getState().project;

    let folderId: string | undefined;
    if (filter.bin) folderId = resolveFolderId(filter.bin, project?.binFolders ?? []);

    // Filter BEFORE any I/O so we only touch the blobs we will report.
    const wanted = assets.filter((a) => {
        if (isHiddenPrevisPart(a)) return false; // previs-3-print: a take's Motion guide is part of its Previs row
        if (isHiddenSetPart(a)) return false; // bin-3d-sets: the SAME hide as the Bin drawer — parts of the set row
        if (folderId !== undefined && a.folderId !== folderId) return false;
        if (filter.kind && binAssetKind(a) !== filter.kind) return false;
        return true;
    });

    const { getMedia } = await import('@/lib/media-store');
    // bin-labels: the tile's own words (lazy — take-label / muybridge-handle are UI-side modules).
    const [{ binItemName, binItemLine }, { mediaWhereMap }] = await Promise.all([import('@/components/vpb/ltx/take-label'), import('@/components/vpb/ltx/muybridge-handle')]);
    const where = mediaWhereMap();

    return Promise.all(wanted.map(async (a): Promise<BinListRow> => {
        const kind = binAssetKind(a);
        let sizeBytes: number | null = null;
        let blob: Blob | null = null;
        try {
            blob = await getMedia(a.mediaKey);
            if (blob) sizeBytes = blob.size;
        } catch {
            // A missing blob is not a listing failure: the row still reports the
            // index entry, with size null. The Bin's own index is the truth here.
            sizeBytes = null;
        }
        const durationSec = blob && kind !== 'still'
            ? await probeDurationSec(blob, kind).catch(() => null)
            : null;
        const px = kind === 'still' ? await binStillSize(a, blob) : null;
        if (isSet3dCard(a)) {
            const total = await set3dBytes(set3dPartsOf(assets, a).map((p) => p.mediaKey));
            return {
                name: project ? binSlateName(a, project) : (a.label || a.mediaKey),
                kind, mediaKey: a.mediaKey, id: a.id, sizeBytes: total, durationSec: null,
                width: px?.width ?? null, height: px?.height ?? null, set3dLine: set3dCardLine('', total),
            };
        }
        if (!a.facts?.checked && blob && typeof document !== 'undefined') await (await import('./bin-file-facts')).fillBinFacts(a);
        const live = readBinAssets().find((x) => x.id === a.id) ?? a;
        return {
            name: project ? binSlateName(a, project) : (a.label || a.mediaKey),
            plainName: binItemName(live, where.get(a.mediaKey)),
            line: binItemLine(live, where.get(a.mediaKey), { from: true }),
            kind,
            mediaKey: a.mediaKey,
            id: a.id,
            sizeBytes,
            durationSec,
            width: px?.width ?? live.width ?? null,
            height: px?.height ?? live.height ?? null,
            ...(kind === 'still' && !px ? { sizeUnreadable: true as const } : {}),
        };
    }));
}

const goodPx = (w: unknown, h: unknown) => {
    const W = Number(w), H = Number(h);
    return Number.isInteger(W) && Number.isInteger(H) && W > 0 && H > 0 ? { width: W, height: H } : null;
};

/** A still's pixel size WITHOUT decoding: the saved `width/height`, else what a picture tool kept in its recipe. */
export function knownStillSize(a: BinAsset): { width: number; height: number } | null {
    const p = a.lineage?.recipe?.params as { width?: unknown; height?: unknown } | undefined;
    return goodPx(a.width, a.height) ?? goodPx(p?.width, p?.height);
}

/**
 * AD-F13 · a still's real width×height, read ONCE. Known (saved / recipe) → returned, no decode. Else the file
 * is decoded with the app's one size reader (`readImageSize`, image-recipe) and the size is SAVED on the Bin
 * asset through `updateBinAsset`, so the Bin panel and the AD's listBin read the same value and the next list
 * stays cheap. Null when the file is gone or can't be decoded — callers say "size unknown", never a blank.
 * The object URL lives only for the decode (never saved: durable media = MediaKey).
 */
export async function binStillSize(a: BinAsset, blob?: Blob | null): Promise<{ width: number; height: number } | null> {
    const known = knownStillSize(a);
    if (known) return known;
    if (blob === undefined) {
        const { getMedia } = await import('@/lib/media-store');
    // bin-labels: the tile's own words (lazy — take-label / muybridge-handle are UI-side modules).
    const [{ binItemName, binItemLine }, { mediaWhereMap }] = await Promise.all([import('@/components/vpb/ltx/take-label'), import('@/components/vpb/ltx/muybridge-handle')]);
    const where = mediaWhereMap();
        blob = await getMedia(a.mediaKey).catch(() => null);
    }
    if (!blob) return null;
    const { readImageSize } = await import('@/lib/image-recipe');
    const url = URL.createObjectURL(blob);
    let got: { w: number; h: number } | null;
    try { got = await readImageSize(url); } finally { URL.revokeObjectURL(url); }
    const px = got ? goodPx(got.w, got.h) : null;
    if (px) useProjectStore.getState().updateBinAsset(a.id, px);
    return px;
}

/**
 * Best-effort seconds for a clip/sound blob, via a media element's metadata event.
 * Returns null when there is no DOM (headless/tests) or metadata never loads —
 * never a guessed number (house law: loud, not invented).
 */
function probeDurationSec(blob: Blob, kind: BinKind): Promise<number | null> {
    if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
        return Promise.resolve(null);
    }
    return new Promise<number | null>((resolve) => {
        const el = document.createElement(kind === 'audio' ? 'audio' : 'video');
        const url = URL.createObjectURL(blob);
        let done = false;
        const finish = (v: number | null) => {
            if (done) return;
            done = true;
            URL.revokeObjectURL(url);
            el.removeAttribute('src');
            resolve(v);
        };
        const timer = setTimeout(() => finish(null), 4000);
        el.preload = 'metadata';
        el.onloadedmetadata = () => {
            clearTimeout(timer);
            const d = el.duration;
            finish(Number.isFinite(d) && d > 0 ? d : null);
        };
        el.onerror = () => { clearTimeout(timer); finish(null); };
        el.src = url;
    });
}

/* ─── Rename (ONE function, every door: context menu, card name double-click, the AD) ─── */

export interface BinRenameResult { id: string; from: string | undefined; to: string; changed: boolean }

/**
 * Rename one Bin item BY ID (never by position). Trims the name; an empty name or an
 * unknown id THROWS (loud — never a silent no-op). Writes through `updateBinAsset(id, {label})`
 * and records a Ctrl+Z step (bin-undo; inside an AD step the AD's own undo keeps it instead).
 * The same name again = no write, no undo step (`changed: false`).
 */
export function renameBinAsset(id: string, name: string): BinRenameResult {
    const st = useProjectStore.getState();
    if (!st.project) throw new Error('No project is open — nothing to rename.');
    const to = (name ?? '').trim();
    if (!to) throw new Error('A Bin item needs a name — an empty name was refused.');
    const asset = st.project.binAssets?.find((a) => a.id === id);
    if (!asset) throw new Error(`There is no Bin item with id "${id}".`);
    const from = asset.label;
    if (from === to) return { id, from, to, changed: false };
    st.updateBinAsset(id, { label: to, labelTyped: true });
    const now = useProjectStore.getState().project?.binAssets?.find((a) => a.id === id)?.label;
    if (now !== to) throw new Error(`Tried to rename "${from ?? id}" to "${to}" but the Bin did not take the new name.`);
    recordBinRename(id, from, to);
    return { id, from, to, changed: true };
}

/* ─── Migration: Index Existing Media ─── */

/**
 * Scans a project's shotRows, transitionClips, and bibleEntities
 * to mint BinAsset entries for each existing mediaKey.
 *
 * Idempotent: skips mediaKeys that already have a BinAsset entry.
 * Called by schema-migrations.ts on v2→v3 upgrade.
 *
 * Returns the list of newly minted BinAsset entries (caller writes
 * them to `project.binAssets`).
 */
export function indexExistingMedia(project: Project): BinAsset[] {
    const existing = new Set((project.binAssets || []).map(a => a.mediaKey));
    const newAssets: BinAsset[] = [];
    const now = Date.now();

    // ── Shot images ──
    // Guarded iterations: a non-essential index must NEVER throw and brick a load.
    for (const shot of project.shotRows ?? []) {
        const versions = shot.media?.imageVersions ?? [];
        for (const ref of versions) {
            if (existing.has(ref)) continue;
            existing.add(ref);
            newAssets.push({
                id: binUid(),
                mediaKey: ref,
                type: 'shot',
                label: shot.beatLabel || shot.action?.slice(0, 40) || ref,
                usedOnTimeline: false,
                shotRowId: shot.id,
                createdAt: shot.createdAt || now,
            });
        }

        // ── Shot video ──
        const videoRef = shot.media?.videoRef;
        if (videoRef && !existing.has(videoRef)) {
            existing.add(videoRef);
            newAssets.push({
                id: binUid(),
                mediaKey: videoRef,
                type: 'shot',
                label: `Video — ${shot.beatLabel || shot.action?.slice(0, 30) || videoRef}`,
                usedOnTimeline: false,
                shotRowId: shot.id,
                createdAt: shot.createdAt || now,
            });
        }

        // ── Shot video versions ──
        for (const vRef of (shot.media?.videoVersions ?? [])) {
            if (existing.has(vRef)) continue;
            existing.add(vRef);
            newAssets.push({
                id: binUid(),
                mediaKey: vRef,
                type: 'shot',
                label: `Video take — ${shot.beatLabel || vRef}`,
                usedOnTimeline: false,
                shotRowId: shot.id,
                createdAt: shot.createdAt || now,
            });
        }
    }

    // ── Transition clips ──
    for (const clip of (project.transitionClips || [])) {
        if (existing.has(clip.mediaKey)) continue;
        existing.add(clip.mediaKey);
        newAssets.push({
            id: binUid(),
            mediaKey: clip.mediaKey,
            type: 'transition',
            label: clip.label || clip.containerSerial || clip.id,
            usedOnTimeline: false,
            transitionClipId: clip.id,
            createdAt: clip.generatedAt || now,
        });
    }

    // ── Bible entities ──
    for (const entity of project.bibleEntities ?? []) {
        const imageVersions = entity.media?.imageVersions ?? [];
        for (const ref of imageVersions) {
            if (existing.has(ref)) continue;
            existing.add(ref);
            newAssets.push({
                id: binUid(),
                mediaKey: ref,
                type: 'bible',
                label: entity.name || ref,
                usedOnTimeline: false,
                entityId: entity.id,
                createdAt: entity.createdAt || now,
            });
        }
        // Wardrobe ref
        const wardrobeRef = entity.media?.wardrobeRef;
        if (wardrobeRef && !existing.has(wardrobeRef)) {
            existing.add(wardrobeRef);
            newAssets.push({
                id: binUid(),
                mediaKey: wardrobeRef,
                type: 'bible',
                label: `${entity.name} — Wardrobe`,
                usedOnTimeline: false,
                entityId: entity.id,
                createdAt: entity.createdAt || now,
            });
        }
    }

    if (newAssets.length > 0) {
        console.log(`[bin-store] indexExistingMedia: minted ${newAssets.length} BinAsset entries`);
    }

    return newAssets;
}

/**
 * Map an orphaned media-store key to a Bin asset type + label.
 * Mirrors the mediaKey conventions used by putMediaToBin / the modifier runners.
 *
 * EXHAUSTIVE by design (house law: ANY media in storage must surface in the Bin —
 * generated, uploaded, or unknown). Known prefixes get a nice label; everything
 * else falls back to a role-based classification via mediaRole() so it is STILL
 * adopted, never skipped. Returns null only for non-media/system keys.
 */
function classifyOrphanKey(key: string): { type: BinAssetType; label: string } | null {
    // Never index transient/system keys.
    if (key.startsWith('thumb:') || key.startsWith('export-') || key.startsWith('cas:')) return null;

    // Modifier outputs: `mod-<tool>:<pid>:<node>:t…`
    if (key.startsWith('mod-')) {
        const colon = key.indexOf(':');
        const tool = colon > 4 ? key.slice(4, colon) : '';
        if (tool === 'upscale')  return { type: 'upscale', label: 'Recovered upscale' };
        if (tool === 'recreate') return { type: 'reframe', label: 'Recovered recreate' };
        if (tool === 'crop')     return { type: 'reframe', label: 'Recovered crop' };
        if (tool === 'edit')     return { type: 'edit',    label: 'Recovered edit' };
        return { type: 'reframe', label: 'Recovered edit' };
    }
    if (key.startsWith('reframe-'))         return { type: 'reframe',    label: 'Recovered reframe' };
    if (key.startsWith('shot-video:'))      return { type: 'shot',       label: 'Recovered video' };
    if (key.startsWith('shot-img:'))        return { type: 'shot',       label: 'Recovered shot' };
    if (key.startsWith('bible-img:'))       return { type: 'bible',      label: 'Recovered reference' };
    if (key.startsWith('bible-world:'))     return { type: 'set3d',      label: 'Recovered 3D set file' };   // bin-3d-sets
    if (key.startsWith('shot-previs-video:')) return { type: 'previs',   label: 'Recovered previs take' };   // previs-3-print
    if (key.startsWith('shot-audio:'))      return { type: 'audio',      label: 'Recovered audio' };
    // Video outputs the old classifier ignored (this is the LTX-clip-not-in-Bin bug).
    if (key.startsWith('output-video:'))    return { type: 'transition', label: 'Recovered video' };
    if (key.startsWith('transition-video:'))return { type: 'transition', label: 'Recovered transition' };
    // Assistant Director generated media.
    if (key.startsWith('ad-gen-video:'))    return { type: 'transition', label: 'AD video' };
    if (key.startsWith('ad-gen-voice:'))    return { type: 'audio',      label: 'AD voice' };
    if (key.startsWith('ad-gen-sfx:'))      return { type: 'audio',      label: 'AD sound effect' };
    if (key.startsWith('ad-gen:'))          return { type: 'gen',        label: 'AD image' };
    // User uploads / imports.
    if (key.startsWith('import') || key.includes('upload')) {
        const role = mediaRoleForKey(key);
        return { type: role === 'audio' ? 'audio' : 'gen', label: 'Imported media' };
    }

    // ── Exhaustive fallback ──
    // Anything else that is real media (has a project id segment) is adopted by
    // ROLE so it is never invisible. Only truly unclassifiable keys are skipped.
    const role = mediaRoleForKey(key);
    const noun = role === 'video' ? 'Recovered video' : role === 'audio' ? 'Recovered audio' : 'Recovered image';
    const type: BinAssetType = role === 'video' ? 'transition' : role === 'audio' ? 'audio' : 'gen';
    return { type, label: noun };
}

/** Local copy of mediaRole (avoids importing the whole bin-grouping module here). */
function mediaRoleForKey(key: string): 'image' | 'video' | 'audio' {
    const prefix = (key || '').split(':')[0];
    if (prefix.includes('video')) return 'video';
    if (/audio|music|sfx|track|ambient|voice|-vo$/.test(prefix)) return 'audio';
    return 'image';
}

/**
 * Async safety-net re-index. Scans media-store for blobs that belong to THIS
 * project but have NO BinAsset pointing at them (orphans), and mints entries so
 * they resurface in the Bin.
 *
 * Why this exists separately from `indexExistingMedia`: that one only walks
 * domain refs (shotRows/transitions/bible) and runs ONCE on the v2→v3 migration.
 * It can never catch an edit/upscale/recreate result whose index write was lost
 * after the project already had binAssets — the blob persists in media-store but
 * nothing references it. This walks the actual media-store and is meant to run on
 * EVERY load. Idempotent: once an orphan is minted + persisted it's referenced
 * next load, so it's adopted exactly once.
 *
 * Strictly scoped to keys containing this project's id, so it never pulls another
 * project's media into the Bin. Returns the newly minted assets (caller appends
 * + persists). Never throws — a non-essential index must not brick a load.
 */
export async function reindexOrphanMedia(project: Project): Promise<BinAsset[]> {
    try {
        const { listKeys } = await import('@/lib/media-store');
        const allKeys = await listKeys();
        const referenced = new Set((project.binAssets || []).map(a => a.mediaKey));
        const knownHashes = new Set((project.binAssets || []).map(a => a.contentHash).filter(Boolean) as string[]);
        const { getContentHash } = await import('@/lib/media-store');
        const pid = project.id;
        const now = Date.now();
        const minted: BinAsset[] = [];

        for (const key of allKeys) {
            if (typeof key !== 'string' || referenced.has(key)) continue;
            if (!key.includes(pid)) continue; // only adopt THIS project's media
            const cls = classifyOrphanKey(key);
            if (!cls) continue;
            // A name whose file is already in the Bin is a pointer, not an orphan.
            const hash = await getContentHash(key).catch(() => null);
            if (hash && knownHashes.has(hash)) continue;
            if (hash) knownHashes.add(hash);
            referenced.add(key);
            minted.push({
                id: binUid(),
                mediaKey: key,
                type: cls.type,
                label: cls.label,
                usedOnTimeline: false,
                lineage: { recipeLine: `${cls.label} · re-linked from media-store` },
                createdAt: now,
            });
        }

        if (minted.length > 0) {
            console.log(`[bin-store] reindexOrphanMedia: re-linked ${minted.length} orphaned blob(s) into the Bin`);
        }
        return minted;
    } catch (err) {
        console.warn('[bin-store] reindexOrphanMedia failed (non-fatal):', err);
        return [];
    }
}

/* ─── Folder Tree Builder ─── */

/** A node in the bin folder tree */
export interface FolderTreeNode {
    folder: BinFolder;
    children: FolderTreeNode[];
}

/**
 * Build a tree from the flat folder list.
 * O(n) two-pass: first indexes by id, then wires parent→child.
 * Returns root-level nodes (those with no parentId).
 */
export function buildFolderTree(folders: BinFolder[]): FolderTreeNode[] {
    if (folders.length === 0) return EMPTY_TREE;

    // Pass 1: create a node for each folder
    const nodeMap = new Map<string, FolderTreeNode>();
    for (const f of folders) {
        nodeMap.set(f.id, { folder: f, children: [] });
    }

    // Pass 2: wire children to parents
    const roots: FolderTreeNode[] = [];
    for (const f of folders) {
        const node = nodeMap.get(f.id)!;
        if (f.parentId && nodeMap.has(f.parentId)) {
            nodeMap.get(f.parentId)!.children.push(node);
        } else {
            roots.push(node);
        }
    }

    return roots;
}

/** Stable empty array for tree builder */
const EMPTY_TREE: FolderTreeNode[] = [];

/**
 * Collect all descendant folder IDs (recursive) for a given folder.
 * Useful for filtering assets that belong to a folder OR any of its sub-folders.
 */
export function collectDescendantIds(folderId: string, folders: BinFolder[]): Set<string> {
    const result = new Set<string>([folderId]);
    // BFS/iterative expansion
    const queue = [folderId];
    while (queue.length > 0) {
        const current = queue.pop()!;
        for (const f of folders) {
            if (f.parentId === current && !result.has(f.id)) {
                result.add(f.id);
                queue.push(f.id);
            }
        }
    }
    return result;
}
