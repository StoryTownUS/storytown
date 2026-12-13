/* ═══════════════════════════════════════════════════════════════
   BinDrawer — Right-side slide-out panel for the Bin asset library.

   Reads from project.binAssets via the useBinAssets / useBinFolders
   selectors in bin-store.ts. Resolves media keys to blob URLs via
   media-url-cache (batched on mount + asset changes).

   Positioned fixed on the right edge of the viewport (app-shell level).
   Does NOT steal space from ReactFlow — it floats above with z-index.

   Phase 2: Resizable via left-edge drag handle.
     - Width persisted to localStorage, restored on mount.
     - Drag updates CSS variable (ref), NOT React state (perf invariant).
     - Committed to state + localStorage on mouseup only.

   Phase 3: Nested folder tree.
     - BinFolder.parentId → real tree, any depth.
     - Folder CRUD: create / rename / delete (reparent on delete).
     - Folder selection filters the asset grid.
     - Asset context menu: "Move to…" folder picker.
     - Expand/collapse state persisted to localStorage.

   Phase 5b: Takes-grouping.
     - Re-rolls of the same (owner, role) grouped into one card.
     - Derivations (lineage.modifier) shown as separate cards with badge.
     - Header shows "N assets · M takes" when applicable.

   Phase 7: Bin as Finder.
     7a — Quick Look: double-click opens full-screen preview overlay
          (portaled, ESC/←/→ navigation, scoped events).
     7b — Finder context menu: right-click shows Quick Look, Send to Canvas,
          Download, Get Info, Move to…, Delete.
     7c — Thumbnail sizing: S/M/L toggle in sort row, persisted to localStorage.
          Drives --bin-thumb-min CSS variable for responsive grid columns.

   ── Phase 5 will add: drag-start on BinAssetCard for canvas drops.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useBinAssets, useBinFolders, buildFolderTree, collectDescendantIds, binAssetKind, renameBinAsset } from '@/lib/bin-store';
import { fillBinFacts } from '@/lib/bin-file-facts';
import { binItemName, binItemLine, binNoPreviewWords, type BinWhere } from './ltx/take-label';
import { setBinQuickLookOpener } from './bin-quicklook-handle';
import { handleBinUndoKey } from '@/lib/undo/bin-undo';
import type { BinAsset, BinFolder } from '@/lib/schema';
import { resolveMediaUrls, resolveThumbUrl, getCachedMediaUrl, getCachedMimeType } from '@/lib/media-url-cache';
import { useTimelineSinkStore, useBinTimelines } from './ltx/timeline-sink';
import { useProjectStore } from '@/stores/project-store';
import BinAssetCard from './BinAssetCard';
import BinFolderTree from './BinFolderTree';
import BinQuickLook from './BinQuickLook';
import type { BinQuickLookAsset } from './BinQuickLook';
import BinContextMenu from './BinContextMenu';
import NewPictureTool from './NewPictureTool';
import BibleShelf from './BibleShelf';
import BinInfoPanel from './BinInfoPanel';
import { useBinItemActions, addBinAssetToTimeline, openBinSet } from './use-bin-item-actions';
import { isHiddenSetPart, isSet3dFile, thumbKeyOf } from '@/lib/bin-set3d';
import { isHiddenPrevisPart } from '@/lib/bin-previs';
import { groupBinAssets, groupSiblingIds, formatBinCount, isComposePart } from '@/lib/bin-grouping';
import { editResultName, isCropRecipe } from '@/lib/bin-naming';
import { getCanvasCardDoors, mediaWhereMap } from './ltx/muybridge-handle';
import { saveExport } from '@/lib/authorship/app/export-door';
import { ImageEditor } from '@/components/ImageEditor';
import { putMediaToBin } from '@/lib/bin-media';
import { importFilesToBin, importFailureLine } from '@/lib/bin-import';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { isImageRecipe, recipeLine, type ImageRecipe } from '@/lib/image-recipe';
import { appToast } from '@/hooks/use-app-toast';
import { StSelect } from '@/components/ui/select';
import './BinDrawer.css';
import { LoadingLine } from '@/components/ui/loading-line';
import { useProjectStillLoading } from '@/hooks/use-project-hydration';

/* ─── Filter chip definitions ───
 * Pills are multi-selectable (OR semantics). 'All' is exclusive — picking it
 * clears the rest; picking any specific pill clears 'All'. Stills/Videos split
 * by actual blob MIME type (video/* vs image/*), with fallbacks for unresolved blobs. */
/** An asset whose label ends with "(recovered)" came from a repair pass that
 *  couldn't re-link the original bytes. If resolution still finds nothing for
 *  it, it's a dead placeholder — not a picture — and should render as a small
 *  removable "Missing file" tile instead of a broken image. */
const isRecoveredLabel = (a: BinAsset): boolean => (a.label || '').trim().endsWith('(recovered)');

/* The Stills/Videos/Audio classification is the SHARED `binAssetKind` (bin-store.ts) —
   the panel passes the blob MIME cache so a resolved clip beats a stale key prefix,
   and the AD's listBin passes none. ONE rule, two doors (never a local copy). */
const isVideoAsset = (a: BinAsset): boolean => binAssetKind(a, getCachedMimeType) === 'video';

type FilterKey = 'all' | 'stills' | 'videos' | 'uhd' | 'shots' | 'transitions' | 'edits' | 'bible' | 'sets3d' | 'previs' | 'wardrobe' | 'props' | 'audio' | 'imports';

const TYPE_FILTERS: Array<{ key: FilterKey; label: string; match: (a: BinAsset) => boolean }> = [
    { key: 'all',         label: 'All',         match: () => true },
    { key: 'stills',      label: 'Stills',      match: a => binAssetKind(a, getCachedMimeType) === 'still' },
    { key: 'videos',      label: 'Videos',      match: a => isVideoAsset(a) },
    // bin-labels (owner 2026-12-08): the file's REAL pixels (bin-file-facts), short side ≥ 2160.
    { key: 'uhd',         label: '4K and up',   match: a => !!a.width && !!a.height && Math.min(a.width, a.height) >= 2160 },
    { key: 'shots',       label: 'Shots',       match: a => a.type === 'shot' },
    { key: 'transitions', label: 'Transitions', match: a => a.type === 'transition' },
    { key: 'edits',       label: 'Edits',       match: a => a.type === 'edit' || a.type === 'reframe' || a.type === 'upscale' },
    { key: 'bible',       label: 'Bible',       match: a => a.type === 'bible' },
    { key: 'sets3d',      label: '3D sets',     match: a => a.type === 'set3d' },   // bin-3d-sets: a location's 3D set, ONE card each
    { key: 'previs',      label: 'Previs',      match: a => a.type === 'previs' },  // previs-3-print: printed previs takes
    { key: 'wardrobe',    label: 'Wardrobe',    match: a => (a.tags || []).includes('wardrobe') },
    { key: 'props',       label: 'Props',       match: a => (a.tags || []).includes('prop') },
    { key: 'audio',       label: 'Audio',       match: a => a.type === 'audio' },
    { key: 'imports',     label: 'Imports',     match: a => a.type === 'import' },
];

/* ─── Sort modes ─── */
type SortMode = 'newest' | 'oldest' | 'biggest' | 'type' | 'name';

/* ─── Thumbnail size presets (Phase 7c) ─── */
type ThumbSize = 'S' | 'M' | 'L';
const THUMB_SIZE_MIN: Record<ThumbSize, string> = { S: '90px', M: '120px', L: '170px' };
const THUMB_SIZE_STORAGE_KEY = 'storytown-bin-thumb-size';

/** m:ss for a timeline's length. ponytail: two lines beats importing a duration lib. */
function formatTimelineDuration(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function readPersistedThumbSize(): ThumbSize {
    if (typeof window === 'undefined') return 'M';
    try {
        const raw = localStorage.getItem(THUMB_SIZE_STORAGE_KEY);
        if (raw === 'S' || raw === 'M' || raw === 'L') return raw;
    } catch { /* ignore */ }
    return 'M';
}

/* ─── Resize constants ─── */
const BIN_MIN_WIDTH = 220;
const BIN_MAX_WIDTH = 600;
const BIN_DEFAULT_WIDTH = 300;
const BIN_WIDTH_STORAGE_KEY = 'storytown-bin-width';
const BIN_EXPANDED_STORAGE_KEY = 'storytown-bin-expanded';

/** Read persisted width from localStorage (sync, called once) */
function readPersistedWidth(): number {
    if (typeof window === 'undefined') return BIN_DEFAULT_WIDTH;
    try {
        const raw = localStorage.getItem(BIN_WIDTH_STORAGE_KEY);
        if (raw) {
            const n = Number(raw);
            if (n >= BIN_MIN_WIDTH && n <= BIN_MAX_WIDTH) return n;
        }
    } catch { /* ignore */ }
    return BIN_DEFAULT_WIDTH;
}

/** Read persisted expanded folder IDs */
function readPersistedExpanded(): Set<string> {
    if (typeof window === 'undefined') return new Set();
    try {
        const raw = localStorage.getItem(BIN_EXPANDED_STORAGE_KEY);
        if (raw) {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) return new Set(arr);
        }
    } catch { /* ignore */ }
    return new Set();
}

/** Persist expanded folder IDs */
function persistExpanded(ids: Set<string>): void {
    try {
        localStorage.setItem(BIN_EXPANDED_STORAGE_KEY, JSON.stringify([...ids]));
    } catch { /* ignore */ }
}

export interface BinDrawerProps {
    /** Whether the drawer is open */
    open: boolean;
    /** Called when user requests close (ESC, backdrop click, close btn) */
    onClose: () => void;
    /** Called when user double-clicks an asset (send to canvas) */
    onSendToCanvas?: (asset: BinAsset, url: string) => void;
}

export default function BinDrawer({ open, onClose, onSendToCanvas }: BinDrawerProps) {
    /* ── Pick mode (Muybridge references / audio / clip). When `binPick` is null this
       component behaves exactly as before — every pick-mode branch is additive. ── */
    const binPick = usePipelineUIStore(s => s.binPick);
    const completeBinPick = usePipelineUIStore(s => s.completeBinPick);
    const cancelBinPick = usePipelineUIStore(s => s.cancelBinPick);
    const handleClose = useCallback(() => {
        if (usePipelineUIStore.getState().binPick) cancelBinPick();
        onClose();
    }, [cancelBinPick, onClose]);
    /* Story Bible shelf (Job 1): a second tab of this drawer. A Bin pick always shows the Bin. */
    const [shelf, setShelf] = useState<'bin' | 'bible'>('bin');
    const showBible = shelf === 'bible' && !binPick;
    /* ── Filter / sort state ── */
    const binTimelines = useBinTimelines();   // #34
    const [activeKeys, setActiveKeys] = useState<Set<FilterKey>>(() => new Set<FilterKey>(['all']));
    const toggleFilter = useCallback((key: FilterKey) => {
        setActiveKeys(prev => {
            if (key === 'all') return new Set<FilterKey>(['all']);
            const next = new Set(prev);
            next.delete('all');               // picking a specific pill drops 'All'
            if (next.has(key)) next.delete(key); else next.add(key);
            if (next.size === 0) next.add('all'); // never empty → fall back to 'All'
            return next;
        });
    }, []);
    const [sortMode, setSortMode] = useState<SortMode>('newest');
    const [searchQuery, setSearchQuery] = useState('');
    const searchRef = useRef<HTMLInputElement>(null);

    /* ── Folder selection state ── */
    const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
    const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(() => new Set<string>());
    const [showFolderTree, setShowFolderTree] = useState(true);

    /* ── Phase 7a: Quick-Look preview state ── */
    const [previewState, setPreviewState] = useState<{ assets: BinQuickLookAsset[]; index: number } | null>(null);

    /* ── Phase 7b: Enhanced context menu state ── */
    const [assetContextMenu, setAssetContextMenu] = useState<{
        /** null = right-click on the empty grid (only "New picture"). */
        asset: BinAsset | null;
        x: number;
        y: number;
    } | null>(null);

    /* New picture (empty-grid right-click): the Image tool EMPTY on Generate (NewPictureTool). */
    const [newPictureOpen, setNewPictureOpen] = useState(false);

    /* ── Phase 7b: Delete / Download / Get Info / Move to… — the SAME handlers the AD drawer's right-click runs (use-bin-item-actions). ── */
    const binItem = useBinItemActions();
    const { infoAsset, setInfoAsset } = binItem;

    /* ── Phase 7c: Thumbnail size state ── */
    const [thumbSize, setThumbSize] = useState<ThumbSize>('M');

    /* ── DIRECTIVE_UNIFY_IMAGE_EDITOR Lane B: Bin edit state ── */
    // toCanvas: a Recook crop — the result lands as a picture card too (the Bin drop's door), like every canvas edit.
    const [editState, setEditState] = useState<{ asset: BinAsset; url: string; mode?: 'describe' | 'area' | 'recreate' | 'upscale' | 'expand' | 'crop'; initialRecipe?: ImageRecipe; toCanvas?: boolean } | null>(null);

    /* ── Multi-select state ── */
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const lastClickedIdRef = useRef<string | null>(null);

    /* ── Resize state ──
     * `width` = committed width (used for initial render + post-drag).
     * During drag: the CSS variable is updated via drawerRef (ref-only, no renders).
     * On mouseup: committed here + persisted to localStorage. */
    const [width, setWidth] = useState(BIN_DEFAULT_WIDTH);
    const drawerRef = useRef<HTMLDivElement>(null);
    const resizingRef = useRef(false);

    /* ── Hydration-safe persisted prefs ──
     * localStorage doesn't exist on the server, so reading it in a useState
     * initializer makes the client's first render disagree with the server HTML
     * (the React hydration mismatch). Initialize to defaults (matching SSR), then
     * load the saved width / thumb-size / expanded folders AFTER mount. */
    useEffect(() => {
        setWidth(readPersistedWidth());
        setThumbSize(readPersistedThumbSize());
        setExpandedFolderIds(readPersistedExpanded());
    }, []);

    /* ── Store actions ── */
    const addBinFolder = useProjectStore(s => s.addBinFolder);
    const removeBinFolder = useProjectStore(s => s.removeBinFolder);
    const renameBinFolder = useProjectStore(s => s.renameBinFolder);
    const moveBinAssetToFolder = useProjectStore(s => s.moveBinAssetToFolder);
    const updateBinAsset = useProjectStore(s => s.updateBinAsset);   // #34: persist the chosen take

    /* ── Resize drag handler ──
     * Perf invariant: mousemove writes ONLY to a CSS variable on the DOM element.
     * No React setState until mouseup. No per-frame renders. */
    const onResizeStart = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();

        const startX = e.clientX;
        const startWidth = drawerRef.current?.getBoundingClientRect().width ?? width;
        resizingRef.current = true;

        // Visual feedback
        document.body.classList.add('bin-drawer-resizing');
        drawerRef.current?.classList.add('bin-drawer--resizing');

        const onMove = (ev: MouseEvent) => {
            // Drawer grows LEFT (right-anchored), so delta is inverted
            const delta = startX - ev.clientX;
            const newWidth = Math.min(BIN_MAX_WIDTH, Math.max(BIN_MIN_WIDTH, startWidth + delta));
            drawerRef.current?.style.setProperty('--bin-width', `${newWidth}px`);
            document.documentElement.style.setProperty('--bin-width', `${newWidth}px`);
        };

        const onUp = (_ev: MouseEvent) => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
            document.body.classList.remove('bin-drawer-resizing');
            drawerRef.current?.classList.remove('bin-drawer--resizing');
            resizingRef.current = false;

            // Commit final width
            const finalWidth = drawerRef.current?.getBoundingClientRect().width ?? startWidth;
            const clamped = Math.min(BIN_MAX_WIDTH, Math.max(BIN_MIN_WIDTH, finalWidth));
            try { localStorage.setItem(BIN_WIDTH_STORAGE_KEY, String(Math.round(clamped))); } catch { /* ignore */ }
            // Update CSS variable to the committed value (already set, but ensure consistency)
            drawerRef.current?.style.setProperty('--bin-width', `${Math.round(clamped)}px`);
            document.documentElement.style.setProperty('--bin-width', `${Math.round(clamped)}px`);
        };

        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
    }, [width]);

    /* ── Set initial width CSS variable on mount ── */
    useEffect(() => {
        drawerRef.current?.style.setProperty('--bin-width', `${width}px`);
        // Page-level too: the image editor (and anything else that must make room for the Bin) reads it.
        document.documentElement.style.setProperty('--bin-width', `${width}px`);
    }, [width]);

    /* ── Data from store (raw stable references — §4 invariant) ──
     * Compose parts (layer pictures / masks / the JSON doc saved by Flatten) are hidden here — ONE filter,
     * so the grid, every count and pick mode never show them. They stay in the store (never deleted). */
    const storeAssets = useBinAssets();
    const projectLoading = useProjectStillLoading(); // the project is still being read: wait, never "Bin is empty"
    // bin-3d-sets: a 3D set's splat + collider are parts of its ONE card (the 360° picture) — hidden the same way.
    const allAssets = useMemo(() => storeAssets.filter(a => !isComposePart(a) && !isHiddenSetPart(a) && !isHiddenPrevisPart(a)), [storeAssets]);
    const folders = useBinFolders();

    /* ── Build folder tree (useMemo for perf) ── */
    const folderTree = useMemo(() => buildFolderTree(folders), [folders]);

    /* ── Honest counts: "N items · M versions" everywhere the Bin shows a number ──
     * Grouping (incl. the content-hash dedupe inside bin-grouping) is the single
     * source of truth for what the user actually SEES as a tile. A raw
     * `binAssets.length` double-counts duplicate takes of the same picture and
     * confused the user ("All Assets 8" while 2 tiles were on screen). Group the
     * FULL unfiltered asset list (ignoring folder/search/type filters) once, then
     * derive every "whole view" count from it. */
    const allAssetGroups = useMemo(() => groupBinAssets(allAssets), [allAssets]);
    const totalItems = allAssetGroups.length;
    const totalVersions = useMemo(() => {
        let sum = 0;
        for (const g of allAssetGroups) sum += g.takeCount;
        return sum;
    }, [allAssetGroups]);
    const totalCountLabel = formatBinCount(totalItems, totalVersions);

    /* ── Asset counts per folder — grouped (de-duped), not raw asset count ── */
    const assetCounts = useMemo(() => {
        const byFolder = new Map<string, BinAsset[]>();
        for (const a of allAssets) {
            const fid = a.folderId ?? '__root__';
            if (!byFolder.has(fid)) byFolder.set(fid, []);
            byFolder.get(fid)!.push(a);
        }
        const counts = new Map<string, number>();
        for (const [fid, list] of byFolder) counts.set(fid, groupBinAssets(list).length);
        return counts;
    }, [allAssets]);

    /* ── Resolved URLs (declared before assets memo so it can trigger re-filter) ── */
    const [urlMap, setUrlMap] = useState<Map<string, string>>(new Map());

    /* ── Media keys we've actually tried to resolve and got nothing back for.
     * Drives the "Missing file" placeholder tile — only once resolution has been
     * attempted and failed, never speculatively while a resolve is still in flight. */
    const [unresolvedKeys, setUnresolvedKeys] = useState<Set<string>>(() => new Set());

    /* ── Folder-filtered + type-filtered + search-filtered assets ── */
    const assets = useMemo(() => {
        let result = allAssets;

        // Folder filter: show assets in selected folder + all descendants
        if (selectedFolderId) {
            const folderIds = collectDescendantIds(selectedFolderId, folders);
            result = result.filter(a => a.folderId !== undefined && folderIds.has(a.folderId));
        }

        // Type filter — OR across every selected pill. 'All' bypasses filtering.
        if (!activeKeys.has('all')) {
            const defs = TYPE_FILTERS.filter(f => activeKeys.has(f.key));
            result = result.filter(a => defs.some(f => f.match(a)));
        }

        // Search filter
        if (searchQuery) {
            const q = searchQuery.toLowerCase();
            result = result.filter(a => (a.label || '').toLowerCase().includes(q));
        }
        return result;
    }, [allAssets, selectedFolderId, folders, activeKeys, searchQuery, urlMap]);


    /* Batch-resolve media keys whenever assets change.
     * ── PERF INVARIANT (§4): Gate on `open`. ──
     * A closed Bin MUST do zero work — no IDB reads, no Map allocations,
     * no blob URL creation. The drawer stays mounted for the CSS slide
     * animation, but all heavy effects are dormant while closed. */
    // Stable content signature so the effect below re-runs only when the asset
    // SET changes — not on every render when the parent passes a fresh array ref.
    const assetSig = useMemo(() => assets.map(a => a.mediaKey).join('|'), [assets]);

    /* bin-labels (owner 2026-12-08): each file's real facts, read ONCE from its bytes and saved on it (fillBinFacts —
       serial, skips files already read), so tiles / 4K chip / Biggest / Get Info / the AD all say the same. Open only. */
    const allSig = useMemo(() => allAssets.filter(a => !a.facts?.checked).map(a => a.id).join('|'), [allAssets]);
    useEffect(() => {
        if (!open) return;
        for (const a of allAssets) if (!a.facts?.checked && a.type !== 'set3d') void fillBinFacts(a);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, allSig]);
    /* Where each file plays on the open timeline ("Shot 1A · Take 4"), by vault key — read when the Bin opens / changes. */
    const whereMap = useMemo(() => (open ? mediaWhereMap() : new Map<string, BinWhere>()), [open, assetSig]);
    useEffect(() => {
        if (!open) return;                     // ← Fix #2: closed = zero work
        if (assets.length === 0) return;

        // First pass: collect already-cached URLs (sync, no IDB hit)
        const newMap = new Map<string, string>();
        const needsResolve: string[] = [];
        for (const a of assets) {
            // Grid shows THUMBS (poster frame for clips) — full-res loads only in Quick Look
            // bin-3d-sets-followups: a set's card = its slice thumb only (its full 360 would show squashed)
            const cached = getCachedMediaUrl(thumbKeyOf(a.mediaKey)) || (isSet3dFile(a) ? undefined : getCachedMediaUrl(a.mediaKey));
            if (cached) {
                newMap.set(a.mediaKey, cached);
            } else {
                needsResolve.push(a.mediaKey);
            }
        }

        // Sync update with cached URLs
        if (newMap.size > 0) setUrlMap(prev => {
            // Only update if we actually have new entries
            let changed = false;
            for (const [k, v] of newMap) {
                if (prev.get(k) !== v) { changed = true; break; }
            }
            if (!changed && prev.size === newMap.size) return prev;
            return new Map([...prev, ...newMap]);
        });

        // Async resolve remaining — thumbnails, not full-res blobs. Opening
        // the Bin used to pin EVERY asset's full image/video in memory at once.
        if (needsResolve.length > 0) {
            Promise.all(
                needsResolve.map(async k => [k, await resolveThumbUrl(k)] as const)
            ).then(entries => {
                const resolved = new Map(entries.filter((e): e is [string, string] => !!e[1]));
                const failed = entries.filter(e => !e[1]).map(e => e[0]);
                if (resolved.size > 0) {
                    setUrlMap(prev => {
                        // Only update if resolved brings genuinely new entries. Returning a
                        // fresh Map unconditionally here re-renders forever (Max update depth).
                        let changed = false;
                        for (const [k, v] of resolved) {
                            if (prev.get(k) !== v) { changed = true; break; }
                        }
                        if (!changed) return prev;
                        return new Map([...prev, ...resolved]);
                    });
                }
                setUnresolvedKeys(prev => {
                    let changed = false;
                    const next = new Set(prev);
                    for (const k of failed) { if (!next.has(k)) { next.add(k); changed = true; } }
                    for (const k of resolved.keys()) { if (next.has(k)) { next.delete(k); changed = true; } }
                    return changed ? next : prev;
                });
            });
        }
        // Depend on the stable content signature, not the `assets` array reference.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, assetSig]);

    /* ── Sorted assets ── */
    const sortedAssets = useMemo(() => {
        const arr = [...assets];
        switch (sortMode) {
            case 'newest':
                return arr.sort((a, b) => b.createdAt - a.createdAt);
            case 'oldest':
                return arr.sort((a, b) => a.createdAt - b.createdAt);
            case 'biggest':   // bin-labels: by real pixel count; a size not read yet goes last
                return arr.sort((a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0));
            case 'type':
                return arr.sort((a, b) => a.type.localeCompare(b.type));
            case 'name':
                return arr.sort((a, b) => (a.label || '').localeCompare(b.label || ''));
            default:
                return arr;
        }
    }, [assets, sortMode]);

    /* ── Phase 5b: Group sorted assets by (owner, role) ── */
    const assetGroups = useMemo(() => groupBinAssets(
        // bin-labels: a pick filters by the FILE's kind (an Upscale MP4 is a clip, whatever its key says)
        binPick ? sortedAssets.filter(a => { const k = binAssetKind(a, getCachedMimeType); return (k === 'still' ? 'image' : k) === binPick.role; }) : sortedAssets
    ), [sortedAssets, binPick]);

    /* ── Phase 5b: Total takes count (for header display) ── */
    const totalTakes = useMemo(() => {
        let sum = 0;
        for (const g of assetGroups) sum += g.takeCount;
        return sum;
    }, [assetGroups]);

    /* ── Keyboard ── */
    useEffect(() => {
        if (!open) return;
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                // Phase 7a: Quick-Look handles its own ESC (capture phase)
                if (previewState) return;
                if (infoAsset) { setInfoAsset(null); return; }
                if (assetContextMenu) {
                    setAssetContextMenu(null);
                    return;
                }
                handleClose();
            }
            // Cmd/Ctrl+F to focus search
            if ((e.metaKey || e.ctrlKey) && e.key === 'f' && open) {
                e.preventDefault();
                searchRef.current?.focus();
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [open, handleClose, assetContextMenu, previewState, infoAsset]);

    /* ── Phase 7a: Build flat Quick-Look asset list from current filtered groups ── */
    // Builds Quick Look entries from a given ref→URL map. The grid's urlMap
    // holds thumbs (fine for index/labels); Quick Look resolves FULL-res on open.
    const buildQuickLookAssets = useCallback((urls: Map<string, string>): BinQuickLookAsset[] => {
        const toEntry = (a: BinAsset): BinQuickLookAsset => {
            const kind = binAssetKind(a, getCachedMimeType);   // bin-labels: the FILE's kind, never the key prefix
            const role = kind === 'still' ? 'image' : kind;
            const where = whereMap.get(a.mediaKey);
            const url = urls.get(a.mediaKey);
            // A clip's grid URL may be its poster THUMB (a JPEG) — that must go in
            // imageUrl, not videoUrl, or Quick Look mounts a <video> on a JPEG.
            const isThumb = !!url && url === getCachedMediaUrl(`thumb:${a.mediaKey}`);
            return {
                id: a.id,
                // bin-labels: the tile's own one line ("Shot 1A · Take 4 · 4420 × 1872 · Kling O3 4K Edit"), never a file name.
                label: where?.shot ? binItemLine(a, where, { from: true }) : [binItemName(a, where), binItemLine(a, where)].filter(Boolean).join(' · '),
                ...(a.width && a.height ? { realSize: { w: a.width, h: a.height } } : {}),
                ...(binNoPreviewWords(a) ? { noPreview: binNoPreviewWords(a)! } : {}),
                imageUrl: role === 'video' ? (isThumb ? url : undefined) : url,
                videoUrl: role === 'video' && !isThumb ? url : undefined,
                typeBadge: role === 'video' ? 'Clip' : role === 'audio' ? 'Audio' : 'Still',
                recipeLine: a.lineage?.recipeLine,   // "Made by …" provenance for the Info caption
                // Two Recook paths, chosen by the recipe shape: an image-editor ImageRecipe
                // (params passes isImageRecipe) reopens the ImageEditor with initialRecipe;
                // anything else (a MuyBridge modifier recipe) keeps the existing canvas-node event.
                recook: a.lineage?.recipe
                    ? {
                        tool: a.lineage.recipe.tool,
                        prompt: String((a.lineage.recipe.params as Record<string, unknown> | undefined)?.prompt ?? ''),
                        sourceAssetId: a.lineage.sourceAssetId,
                        // A crop of ANY shape (old Crop card, cropOnCanvas, editor) → the Image editor's Crop, never a Crop card.
                        openInEditor: isImageRecipe(a.lineage.recipe.params) || isCropRecipe(a.lineage.recipe),
                    }
                    : undefined,
            };
        };
        return assetGroups.map(g => ({
            ...toEntry(g.primary),
            takes: g.takes.length > 1 ? g.takes.map(toEntry) : undefined,   // full-res take switcher
        }));
    }, [assetGroups, whereMap]);

    const quickLookAssets = useMemo<BinQuickLookAsset[]>(
        () => buildQuickLookAssets(urlMap),
        [buildQuickLookAssets, urlMap],
    );

    /* ── Phase 7a: Double-click opens Quick Look (not send-to-canvas) ── */
    const openQuickLookFor = useCallback((asset: BinAsset) => {
        // Match by GROUP, not just primary id. quickLookAssets is keyed by each
        // group's primary; when a non-primary take is active, asset.id is a take id
        // not in that list — so resolve the group it belongs to. assetGroups and
        // quickLookAssets are parallel (same order), so the index lines up.
        let idx = quickLookAssets.findIndex(a => a.id === asset.id);
        if (idx < 0) idx = assetGroups.findIndex(g => g.takes.some(t => t.id === asset.id));
        if (idx < 0) {
            // H-RUN-8: never a silent no-op — the viewer has no entry for this item, so say so.
            console.error('[BinDrawer] Quick Look: no viewer entry for', asset.id);
            appToast.error("Couldn't show that Bin item", `"${asset.label ?? asset.id}" has no picture the viewer can open.`, 'Bin');
            return;
        }
        // Show instantly with grid thumbs, then upgrade to FULL-res in place.
        // (The grid only holds thumbnails now — videos need their real blobs here.)
        setPreviewState({ assets: quickLookAssets, index: idx });
        (async () => {
            const keys = [...new Set(assetGroups.flatMap(g => [g.primary.mediaKey, ...g.takes.map(t => t.mediaKey)]))];
            const full = await resolveMediaUrls(keys);
            setPreviewState(prev => prev ? { assets: buildQuickLookAssets(full), index: prev.index } : prev);
        })();
    }, [quickLookAssets, assetGroups, buildQuickLookAssets]);

    /* bin-3d-sets: double-click a 3D set = open the set viewer (the SAME door as the Bible's "Open the set" / the AD's openLocationSet). */
    const handleDoubleClick = useCallback((asset: BinAsset) => {
        if (asset.type === 'set3d') openBinSet(asset); else openQuickLookFor(asset);
    }, [openQuickLookFor]);


    /* ── Outside door to the SAME viewer (bin-quicklook-handle; addev's showBinItem) ──
       Asked BY ID: unknown id (or a hidden compose part) throws. Never opens the drawer (the viewer sits
       above it on its own, bin-viewer-top); an item hidden by the folder/type/search filters clears those filters first, so the
       grid shows it. The open itself runs in the effect below, through openQuickLookFor. */
    const [pendingQuickLookId, setPendingQuickLookId] = useState<string | null>(null);
    const visibleIdsRef = useRef<Set<string>>(new Set());
    visibleIdsRef.current = useMemo(() => new Set(assets.map(a => a.id)), [assets]);
    useEffect(() => {
        setBinQuickLookOpener((assetId: string) => {
            const asset = useProjectStore.getState().project?.binAssets?.find(a => a.id === assetId);
            if (!asset) throw new Error(`There is no Bin item with id "${assetId}" — Quick Look could not open.`);
            if (isComposePart(asset)) throw new Error(`Bin item "${assetId}" is a hidden layer part, not shown in the Bin — Quick Look could not open.`);
            // bin-viewer-top (owner 2026-11-15): the viewer never opens the Bin — it sits on top by itself.
            if (!visibleIdsRef.current.has(assetId)) {
                setSelectedFolderId(null);
                setActiveKeys(new Set<FilterKey>(['all']));
                setSearchQuery('');
            }
            setPendingQuickLookId(assetId);
            return true;
        });
        return () => setBinQuickLookOpener(null);
    }, []);
    useEffect(() => {
        if (!pendingQuickLookId) return;
        const id = pendingQuickLookId;
        setPendingQuickLookId(null);
        const asset = allAssets.find(a => a.id === id);
        const shown = !!asset && assetGroups.some(g => g.primary.id === id || g.takes.some(t => t.id === id));
        if (!asset || !shown) {
            // e.g. a pick mode (Choose a reference) limits the grid to one media kind
            console.error('[BinDrawer] Quick Look door: item not shown in the Bin grid', id);
            appToast.error("Couldn't show that Bin item", `"${asset?.label ?? id}" is not shown in the Bin right now.`, 'Bin');
            return;
        }
        openQuickLookFor(asset);
    }, [pendingQuickLookId, allAssets, assetGroups, openQuickLookFor]);

    /* ── Rename: ONE function (bin-store renameBinAsset) behind both doors —
       context menu "Rename" and double-click on the card NAME. Identity by id. ── */
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const startRename = useCallback((asset: BinAsset) => setRenamingId(asset.id), []);
    const cancelRename = useCallback(() => setRenamingId(null), []);
    const commitRename = useCallback((asset: BinAsset, name: string): boolean => {
        try {
            renameBinAsset(asset.id, name);
            setRenamingId(null);
            return true;
        } catch (err) {
            appToast.error("Couldn't rename", err instanceof Error ? err.message : String(err), 'Bin');
            return false;
        }
    }, []);

    /* ── The Bin's Ctrl+Z door (a rename by hand) — ALWAYS on, not gated on `open`: a rename
       step marked in the undo order must be undoable wherever the user presses Ctrl+Z. ── */
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            handleBinUndoKey(e, (r) => {
                if (r.ok) appToast.success(r.message);
                else appToast.error("Couldn't undo the rename", r.message, 'Bin');
            });
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, []);

    /* ── Phase 7b: Context menu Send-to-Canvas ── */
    const handleCtxSendToCanvas = useCallback((asset: BinAsset) => {
        const url = urlMap.get(asset.mediaKey);
        if (url && onSendToCanvas) {
            onSendToCanvas(asset, url);
        }
    }, [urlMap, onSendToCanvas]);

    const handleCtxDownload = binItem.download;

    /* ── Story Town: send a Bin clip straight to the LTX timeline (video → V1, audio → A1).
       Resolves the FULL blob, not the grid thumb — a clip's grid URL is its poster JPEG. */
    const handleCtxAddToTimeline = useCallback((asset: BinAsset) => {
        addBinAssetToTimeline(asset).then((line) => appToast.success(line, undefined, 'Bin'), (e) => appToast.error("Couldn't put it on the timeline", e instanceof Error ? e.message : String(e), 'Bin'));
    }, []);

    const handleCtxGetInfo = binItem.getInfo;

    /* ── Quick-Look toolbar actions: resolve the QL id → BinAsset, reuse ctx handlers ── */
    const handleQLDownload = useCallback((id: string) => {
        const a = allAssets.find(x => x.id === id); if (a) handleCtxDownload(a);
    }, [allAssets, handleCtxDownload]);
    const handleQLSendToCanvas = useCallback((id: string) => {
        const a = allAssets.find(x => x.id === id); if (a) handleCtxSendToCanvas(a);
    }, [allAssets, handleCtxSendToCanvas]);
    const handleQLGetInfo = useCallback((id: string) => {
        const a = allAssets.find(x => x.id === id);
        if (a) { setPreviewState(null); setInfoAsset(a); }   // close QL, then open Info
    }, [allAssets]);
    /** §9b safety: index-only removal — the shared blob is NEVER deleted. */
    const handleQLRemoveFromBin = useCallback((id: string) => {
        const store = useProjectStore.getState();
        if (store.removeBinAsset) {
            store.removeBinAsset(id);
        }
        setPreviewState(null);
    }, []);

    const handleCtxDelete = binItem.remove;

    /** Removable "Missing file" tile — an unresolved "(recovered)" placeholder with
     *  no picture behind it. One click, no auto-delete (the user decides). Loud error
     *  if the store can't honor it, per house law. */
    const handleRemoveMissing = useCallback((asset: BinAsset) => {
        try {
            const store = useProjectStore.getState();
            if (!store.removeBinAsset) throw new Error('removeBinAsset unavailable');
            store.removeBinAsset(asset.id);
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            appToast.error("Couldn't remove the missing-file tile", msg, 'Bin');
        }
    }, []);

    /* ── DIRECTIVE_UNIFY_IMAGE_EDITOR Lane B: Edit asset via unified editor ── */
    const handleCtxEdit = useCallback((asset: BinAsset) => {
        const url = urlMap.get(asset.mediaKey);
        if (url) setEditState({ asset, url });
    }, [urlMap]);

    /* ── Resolution-floor fix: open the editor straight in Upscale/Expand ── */
    const handleFixResolution = useCallback((asset: BinAsset, mode: 'upscale' | 'expand') => {
        const url = urlMap.get(asset.mediaKey);
        if (url) setEditState({ asset, url, mode });
    }, [urlMap]);
    const handleQLFixResolution = useCallback((id: string, mode: 'upscale' | 'expand') => {
        const asset = allAssets.find(a => a.id === id);
        if (asset) { setPreviewState(null); handleFixResolution(asset, mode); }   // the editor opens under the viewer's layer
    }, [allAssets, handleFixResolution]);

    /** Recook (image-editor path): open the ImageEditor on this asset with its saved
     *  recipe pre-loaded. Resolves the asset by id (never array position). */
    const handleQLRecookInEditor = useCallback(async (id: string) => {
        const asset = allAssets.find(a => a.id === id);
        if (!asset) return;
        const recipe = asset.lineage?.recipe?.params;
        const crop = isCropRecipe(asset.lineage?.recipe);
        if (isImageRecipe(recipe)) {
            const url = urlMap.get(asset.mediaKey);
            if (url) setEditState({ asset, url, initialRecipe: recipe, toCanvas: crop });
            return;
        }
        if (!crop) return;
        // A crop recipe (old Crop card / cropOnCanvas): re-crop the ORIGINAL picture in the Image editor's Crop.
        const src = (useProjectStore.getState().project?.binAssets ?? []).find(a => a.id === asset.lineage?.sourceAssetId);
        if (!src) {
            appToast.error("Can't recook this crop", "The picture it was cropped from isn't in the Bin any more. Double-click this crop to open it in the Image editor instead.", 'Bin');
            return;
        }
        const url = (await resolveMediaUrls([src.mediaKey])).get(src.mediaKey) || urlMap.get(src.mediaKey);
        if (!url) {
            appToast.error("Can't recook this crop", `The picture it was cropped from ("${src.label || src.mediaKey}") isn't saved on this computer.`, 'Bin');
            return;
        }
        setEditState({ asset: src, url, mode: 'crop', toCanvas: true });
    }, [allAssets, urlMap]);

    /** Handle editor result: save as a new Bin take with lineage to the source asset.
     *  When the editor hands back a recipe (ImageRecipe), it rides along on the new
     *  asset's lineage.recipe so Recook + the Info caption work for image-editor edits. */
    const handleEditorResult = useCallback(async (newUrl: string, meta?: { recipe?: unknown }) => {
        if (!editState) return;
        const src = editState.asset;
        const recipe = meta?.recipe;

        // Convert the result URL (data URI or blob URL) to a Blob for putMediaToBin
        try {
            const resp = await fetch(newUrl);
            const blob = await resp.blob();
            const ts = Date.now();
            const mediaKey = `edit:${src.mediaKey.split(':').pop() || 'asset'}-${ts}`;

            const newId = await putMediaToBin(blob, {
                mediaKey,
                type: 'edit',
                label: editResultName(src.label || src.mediaKey.split('/').pop(), isImageRecipe(recipe) ? recipe : { mode: editState.mode }),
                shotRowId: src.shotRowId,
                folderId: src.folderId,
                lineage: isImageRecipe(recipe)
                    ? {
                        sourceAssetId: src.id,
                        modifier: 'edit',
                        recipe: {
                            tool: recipe.tool,
                            params: recipe as unknown as Record<string, unknown>,
                            engine: recipe.providerId || 'unknown',
                            timestamp: recipe.createdAt,
                        },
                        recipeLine: recipeLine(recipe),
                    }
                    : {
                        sourceAssetId: src.id,
                        modifier: 'edit',
                    },
            });
            if (editState.toCanvas) {
                // The SAME door as dragging it from the Bin onto the canvas (placeBinAssetCard).
                const doors = getCanvasCardDoors();
                const placed = doors ? doors.putBinAsset(newId, { free: true }) : null;
                if (!placed) appToast.warning('Saved in the Bin. The canvas isn\'t open, so no picture card was added — drag it from the Bin.', 'Bin');
                else if (!placed.ok) appToast.error('Saved in the Bin, but it didn\'t land on the canvas', placed.error, 'Bin');
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            appToast.error("Couldn't save the edited image to the Bin", msg, 'Bin');
        }

        setEditState(null);
    }, [editState]);

    /* ── Bulk media import: bring external images / videos / audio into the Bin ── */
    const importInputRef = useRef<HTMLInputElement>(null);
    const [importing, setImporting] = useState(false);

    const handleImportFiles = useCallback(async (files: FileList | File[] | null) => {
        if (!files || (files instanceof FileList && files.length === 0) || (Array.isArray(files) && files.length === 0)) return;
        setImporting(true);
        try {
            // ONE import function for the Bin button AND the AD chat (AD-T5): '@/lib/bin-import'.
            // Keep going past a failed file, then say so ONCE (never a silent console line).
            const batch = await importFilesToBin(Array.from(files), { folderId: selectedFolderId || undefined });
            const warn = importFailureLine(batch);
            if (warn) {
                console.error('[BinDrawer] import failed:', batch.failed);
                appToast.warning(`${warn.message} — ${warn.detail}`, 'bin');
            }
        } finally {
            setImporting(false);
            if (importInputRef.current) importInputRef.current.value = ''; // allow re-importing the same file
        }
    }, [selectedFolderId]);

    /* ── Drag-and-drop file import ── */
    const [isDragOver, setIsDragOver] = useState(false);
    const dragCounterRef = useRef(0); // track enter/leave balance (child elements fire events too)

    const handleDragEnter = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        dragCounterRef.current++;
        // Only show the drop zone for external files (not internal bin asset drags)
        if (e.dataTransfer.types.includes('Files')) {
            setIsDragOver(true);
        }
    }, []);

    const handleDragOver = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer.types.includes('Files')) {
            e.dataTransfer.dropEffect = 'copy';
        }
    }, []);

    const handleDragLeave = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        dragCounterRef.current--;
        if (dragCounterRef.current <= 0) {
            dragCounterRef.current = 0;
            setIsDragOver(false);
        }
    }, []);

    const handleFileDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        dragCounterRef.current = 0;
        setIsDragOver(false);

        const files = e.dataTransfer.files;
        if (!files || files.length === 0) return;

        // Filter to accepted media types
        const accepted = Array.from(files).filter(f => {
            const mime = f.type || '';
            return mime.startsWith('image/') || mime.startsWith('video/') || mime.startsWith('audio/');
        });

        if (accepted.length > 0) {
            handleImportFiles(accepted);
        }
    }, [handleImportFiles]);

    /* ── Phase 7b: Quick Look from context menu (same group-aware resolution) ── */
    const handleCtxQuickLook = openQuickLookFor;

    /* ── Phase 7c: Thumb size change ── */
    const handleThumbSizeChange = useCallback((size: ThumbSize) => {
        setThumbSize(size);
        try { localStorage.setItem(THUMB_SIZE_STORAGE_KEY, size); } catch { /* ignore */ }
    }, []);

    /* ── Phase 7b: Enhanced asset context menu handler ── */
    const handleAssetContextMenu = useCallback((asset: BinAsset, event: React.MouseEvent) => {
        // If right-clicking an unselected asset while multi-select is active,
        // add it to the selection (mimics Finder behavior)
        if (selectedIds.size > 0 && !selectedIds.has(asset.id)) {
            setSelectedIds(prev => { const next = new Set(prev); next.add(asset.id); return next; });
        }
        setAssetContextMenu({ asset, x: event.clientX, y: event.clientY });
    }, [selectedIds]);

    /* ── Multi-select click handler ── */
    const handleAssetClick = useCallback((asset: BinAsset, event?: React.MouseEvent) => {
        // Pick mode: one click returns the asset to whoever called requestBinPick.
        // Resolves the URL the same way the send-to-canvas path does (urlMap).
        if (binPick) {
            const url = urlMap.get(asset.mediaKey);
            if (url) completeBinPick([{ mediaKey: asset.mediaKey, url, label: asset.label }]);
            return;
        }
        const metaKey = event?.metaKey || event?.ctrlKey;
        const shiftKey = event?.shiftKey;

        if (metaKey) {
            // Cmd/Ctrl+click: toggle single item
            setSelectedIds(prev => {
                const next = new Set(prev);
                if (next.has(asset.id)) next.delete(asset.id);
                else next.add(asset.id);
                return next;
            });
            lastClickedIdRef.current = asset.id;
        } else if (shiftKey && lastClickedIdRef.current) {
            // Shift+click: range select between last-clicked and current
            const flatIds = assetGroups.map(g => g.primary.id);
            const lastIdx = flatIds.indexOf(lastClickedIdRef.current);
            const currIdx = flatIds.indexOf(asset.id);
            if (lastIdx >= 0 && currIdx >= 0) {
                const [start, end] = lastIdx < currIdx ? [lastIdx, currIdx] : [currIdx, lastIdx];
                const rangeIds = flatIds.slice(start, end + 1);
                setSelectedIds(prev => {
                    const next = new Set(prev);
                    for (const id of rangeIds) next.add(id);
                    return next;
                });
            }
        } else {
            // Plain click: select only this item (or deselect if it was the only one)
            if (selectedIds.size === 1 && selectedIds.has(asset.id)) {
                setSelectedIds(new Set());
            } else {
                setSelectedIds(new Set([asset.id]));
            }
            lastClickedIdRef.current = asset.id;
        }
    }, [binPick, urlMap, completeBinPick, assetGroups, selectedIds]);

    /* ── Clear selection on Escape ── */
    useEffect(() => {
        if (!open || selectedIds.size === 0 || previewState) return;   // the viewer's Esc closes the viewer ONLY (bin-viewer-top)
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && selectedIds.size > 0) {
                setSelectedIds(new Set());
                e.stopPropagation();
            }
        };
        window.addEventListener('keydown', handler, true); // capture phase to beat drawer ESC
        return () => window.removeEventListener('keydown', handler, true);
    }, [open, selectedIds, previewState]);

    /* ── Spacebar Quick Look (macOS Finder-style) ── */
    useEffect(() => {
        if (!open) return;
        const handler = (e: KeyboardEvent) => {
            if (e.key !== ' ') return;
            // Don't trigger if typing in a text input
            const tag = (e.target as HTMLElement)?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

            e.preventDefault();
            e.stopPropagation();

            // If Quick Look is already open, close it
            if (previewState) {
                setPreviewState(null);
                return;
            }

            // Open Quick Look for the selected asset (or first selected if multi)
            if (selectedIds.size > 0) {
                const firstId = selectedIds.values().next().value as string;
                const asset = allAssets.find(a => a.id === firstId);
                if (asset) openQuickLookFor(asset);
            }
        };
        window.addEventListener('keydown', handler, true);
        return () => window.removeEventListener('keydown', handler, true);
    }, [open, selectedIds, previewState, allAssets, openQuickLookFor]);


    /* ── Folder CRUD handlers ── */
    const handleCreateFolder = useCallback((parentId?: string) => {
        const id = `bf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const folder: BinFolder = {
            id,
            label: 'New Bin',
            type: 'manual',
            parentId,
            createdAt: Date.now(),
        };
        addBinFolder(folder);
        // Auto-expand parent if creating a sub-folder
        if (parentId) {
            setExpandedFolderIds(prev => {
                const next = new Set(prev);
                next.add(parentId);
                persistExpanded(next);
                return next;
            });
        }
        // Select the new folder
        setSelectedFolderId(id);
    }, [addBinFolder]);

    const handleToggleExpand = useCallback((id: string) => {
        setExpandedFolderIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            persistExpanded(next);
            return next;
        });
    }, []);

    const handleDeleteFolder = useCallback((id: string) => {
        // If the deleted folder was selected, go back to "All"
        if (selectedFolderId === id) {
            setSelectedFolderId(null);
        }
        removeBinFolder(id);
    }, [removeBinFolder, selectedFolderId]);

    const handleMoveAssetToFolder = binItem.moveToFolder;
    const handleQLMoveToFolder = useCallback((id: string, folderId: string | undefined) => {
        handleMoveAssetToFolder(id, folderId);
    }, [handleMoveAssetToFolder]);

    /* ── Bulk move handler ── */
    const [showBulkFolderPicker, setShowBulkFolderPicker] = useState(false);

    const handleBulkMoveToFolder = useCallback((folderId: string | undefined) => {
        for (const id of selectedIds) {
            handleMoveAssetToFolder(id, folderId);
        }
        setSelectedIds(new Set());
        setShowBulkFolderPicker(false);
    }, [selectedIds, handleMoveAssetToFolder]);

    /* ── Bulk delete ── */
    const handleBulkDelete = useCallback(() => {
        const store = useProjectStore.getState();
        for (const id of selectedIds) {
            store.removeBinAsset?.(id);
        }
        setSelectedIds(new Set());
    }, [selectedIds]);

    /* ── Marquee (rubber-band) selection ──
     * Click-drag on empty grid space draws a rectangle; all cards whose
     * bounding boxes intersect are added to the selection. Uses a ref for
     * the grid container to compute relative coordinates. */
    const gridRef = useRef<HTMLDivElement>(null);
    const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
    const marqueeStartRef = useRef<{ x: number; y: number; scrollTop: number } | null>(null);

    const handleGridMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        // Only start marquee from the grid itself (not from a card)
        const target = e.target as HTMLElement;
        if (target.closest('.bin-asset-card') || target.closest('.bin-drawer__drop-zone') || target.closest('.bin-drawer__empty')) return;
        // Only left button
        if (e.button !== 0) return;

        const grid = gridRef.current;
        if (!grid) return;
        const rect = grid.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top + grid.scrollTop;
        marqueeStartRef.current = { x, y, scrollTop: grid.scrollTop };

        // If not holding Cmd/Ctrl, clear previous selection
        if (!e.metaKey && !e.ctrlKey) {
            setSelectedIds(new Set());
        }

        const onMove = (ev: MouseEvent) => {
            if (!marqueeStartRef.current || !gridRef.current) return;
            const r = gridRef.current.getBoundingClientRect();
            const mx = ev.clientX - r.left;
            const my = ev.clientY - r.top + gridRef.current.scrollTop;
            const start = marqueeStartRef.current;

            // Only start showing marquee after a small threshold (5px) to avoid accidental triggers
            if (Math.abs(mx - start.x) < 5 && Math.abs(my - start.y) < 5) return;

            const box = {
                x1: Math.min(start.x, mx),
                y1: Math.min(start.y, my),
                x2: Math.max(start.x, mx),
                y2: Math.max(start.y, my),
            };
            setMarquee(box);

            // Find all card elements that intersect the marquee
            const cards = gridRef.current.querySelectorAll('.bin-asset-card');
            const hitIds = new Set<string>();
            cards.forEach(card => {
                const cr = card.getBoundingClientRect();
                // Convert card rect to grid-relative coordinates
                const cardX1 = cr.left - r.left;
                const cardY1 = cr.top - r.top + gridRef.current!.scrollTop;
                const cardX2 = cardX1 + cr.width;
                const cardY2 = cardY1 + cr.height;

                // AABB intersection test
                if (cardX1 < box.x2 && cardX2 > box.x1 && cardY1 < box.y2 && cardY2 > box.y1) {
                    // Get the asset id from the card's data or title
                    const cardEl = card as HTMLElement;
                    const assetId = cardEl.dataset.assetId;
                    if (assetId) hitIds.add(assetId);
                }
            });

            setSelectedIds(prev => {
                if (ev.metaKey || ev.ctrlKey) {
                    // Additive: keep previous + add new hits
                    const next = new Set(prev);
                    for (const id of hitIds) next.add(id);
                    return next;
                }
                return hitIds;
            });
        };

        const onUp = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
            marqueeStartRef.current = null;
            setMarquee(null);
        };

        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
    }, []);

    /* ── Format time ── */

    return (
        <div
            ref={drawerRef}
            className={`bin-drawer ${open ? 'bin-drawer--open' : ''}${showBible ? ' bin-drawer--bible' : ''}`}
            style={{ '--bin-width': `${width}px` } as React.CSSProperties}
        >
            {/* ── Resize handle (left edge) ── */}
            <div
                className="bin-drawer__resize-handle"
                onMouseDown={onResizeStart}
                data-nodrag=""
                data-nowheel=""
                title="Drag to resize"
            />
            {/* ── Header ── */}
            <div className="bin-drawer__header">
                {binPick && (
                    <div className="bin-drawer__pick-banner">
                        Pick a reference {binPick.role === 'image' ? 'image' : binPick.role === 'video' ? 'clip' : 'audio'} — click an asset
                        <button type="button" className="bin-drawer__pick-cancel" onClick={handleClose}>Cancel</button>
                    </div>
                )}
                <div className="bin-drawer__title-row">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" opacity="0.6">
                        <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
                        <rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
                    </svg>
                    <span className="bin-drawer__title">Bin</span>
                    <span className="bin-drawer__shelf-tabs" role="tablist">
                        <button type="button" role="tab" aria-selected={!showBible} className={`bin-drawer__chip ${!showBible ? 'bin-drawer__chip--active' : ''}`} onClick={() => setShelf('bin')}>Media</button>
                        <button type="button" role="tab" aria-selected={showBible} className={`bin-drawer__chip ${showBible ? 'bin-drawer__chip--active' : ''}`} onClick={() => setShelf('bible')}
                            title="Characters, locations and props from the Story Bible — drag one onto the canvas">Story Bible</button>
                    </span>
                    <span className="bin-drawer__count">
                        {totalCountLabel}
                    </span>
                    {/* Folder tree toggle */}
                    <button
                        className={`bin-drawer__tree-toggle ${showFolderTree ? 'bin-drawer__tree-toggle--active' : ''}`}
                        onClick={() => setShowFolderTree(v => !v)}
                        title={showFolderTree ? 'Hide folders' : 'Show folders'}
                    >
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                        </svg>
                    </button>
                    {/* Bulk import — many files at once */}
                    <input
                        ref={importInputRef}
                        type="file"
                        accept="image/*,video/*,audio/*"
                        multiple
                        style={{ display: 'none' }}
                        onChange={e => handleImportFiles(e.target.files)}
                    />
                    <button
                        className="bin-drawer__import"
                        onClick={() => importInputRef.current?.click()}
                        disabled={importing}
                        title="Import images, videos, or audio into the Bin (select multiple)"
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
                        </svg>
                        {importing ? 'Importing…' : 'Import'}
                    </button>
                    <button className="bin-drawer__close" onClick={handleClose} title="Close Bin (Esc)">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                    </button>
                </div>

                {/* ── Search ── */}
                <div className="bin-drawer__search">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.35">
                        <circle cx="11" cy="11" r="7" /><line x1="16.5" y1="16.5" x2="21" y2="21" />
                    </svg>
                    <input
                        ref={searchRef}
                        type="text"
                        className="bin-drawer__search-input"
                        placeholder="Search assets..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                    {searchQuery && (
                        <button className="bin-drawer__search-clear" onClick={() => setSearchQuery('')}>✕</button>
                    )}
                </div>

                {/* ── Filter chips ── */}
                <div className="bin-drawer__filters">
                    {TYPE_FILTERS.map((f) => (
                        <button
                            key={f.key}
                            className={`bin-drawer__chip ${activeKeys.has(f.key) ? 'bin-drawer__chip--active' : ''}`}
                            onClick={() => toggleFilter(f.key)}
                            aria-pressed={activeKeys.has(f.key)}
                        >
                            {f.label}
                        </button>
                    ))}
                </div>

                {/* ── Sort row + Thumb size toggle (Phase 7c) ── */}
                <div className="bin-drawer__sort-row">
                    <span className="bin-drawer__result-count">
                        {formatBinCount(assetGroups.length, totalTakes)}
                        {selectedFolderId && ` in folder`}
                    </span>
                    <div className="bin-drawer__sort-controls">
                        {/* Thumb size S/M/L */}
                        <div className="bin-drawer__thumb-size-toggle">
                            {(['S', 'M', 'L'] as ThumbSize[]).map(s => (
                                <button
                                    key={s}
                                    className={`bin-drawer__thumb-size-btn ${thumbSize === s ? 'bin-drawer__thumb-size-btn--active' : ''}`}
                                    onClick={() => handleThumbSizeChange(s)}
                                    title={`${s === 'S' ? 'Small' : s === 'M' ? 'Medium' : 'Large'} thumbnails`}
                                >
                                    {s}
                                </button>
                            ))}
                        </div>
                        <StSelect
                            value={sortMode}
                            onChange={(e) => setSortMode(e.target.value as SortMode)}
                        >
                            <option value="newest">Newest</option>
                            <option value="oldest">Oldest</option>
                            <option value="biggest">Biggest</option>
                            <option value="type">By type</option>
                            <option value="name">By name</option>
                        </StSelect>
                    </div>
                </div>
            </div>

            {showBible && <BibleShelf />}

            {/* ── Folder Tree (collapsible) ── */}
            {showFolderTree && (
                <BinFolderTree
                    nodes={folderTree}
                    selectedId={selectedFolderId}
                    expandedIds={expandedFolderIds}
                    assetCounts={assetCounts}
                    totalAssetCount={totalItems}
                    onSelect={setSelectedFolderId}
                    onToggleExpand={handleToggleExpand}
                    onCreateFolder={handleCreateFolder}
                    onRenameFolder={renameBinFolder}
                    onDeleteFolder={handleDeleteFolder}
                    onDropAsset={handleMoveAssetToFolder}
                />
            )}

            {/* ── #34: Timelines — LTX's timelines[] as a Bin category. One bin, and it's
                   this one, so the cuts live beside the media they're made of. Empty (and
                   therefore hidden) whenever the editor shell isn't mounted. ── */}
            {showFolderTree && binTimelines.length > 0 && (
                <div className="bin-drawer__timelines">
                    <div className="bin-drawer__timelines-head">Timelines</div>
                    {binTimelines.map(t => (
                        <button
                            key={t.id}
                            type="button"
                            className={`bin-drawer__timeline-row${t.isActive ? ' is-active' : ''}`}
                            onClick={() => useTimelineSinkStore.getState().openTimeline?.(t.id)}
                            title={`${t.name} — ${t.clipCount} clip${t.clipCount === 1 ? '' : 's'}`}
                        >
                            <span className="bin-drawer__timeline-name">{t.name}</span>
                            <span className="bin-drawer__timeline-meta">
                                {t.clipCount} · {formatTimelineDuration(t.duration)}
                            </span>
                        </button>
                    ))}
                </div>
            )}

            {/* ── Grid (Phase 5b: renders grouped cards, Phase 7c: variable thumb size) ── */}
            <div
                ref={gridRef}
                className={`bin-drawer__grid ${isDragOver ? 'bin-drawer__grid--drag-over' : ''}`}
                style={{ '--bin-thumb-min': THUMB_SIZE_MIN[thumbSize], position: 'relative' } as React.CSSProperties}
                onDragEnter={handleDragEnter}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleFileDrop}
                onMouseDown={handleGridMouseDown}
                onContextMenu={(e) => {
                    if ((e.target as Element).closest('.bin-asset-card')) return; // a card's own menu
                    e.preventDefault();
                    setAssetContextMenu({ asset: null, x: e.clientX, y: e.clientY });
                }}
            >
                {/* Marquee selection rectangle */}
                {marquee && (
                    <div
                        className="bin-drawer__marquee"
                        style={{
                            left: marquee.x1,
                            top: marquee.y1 - (gridRef.current?.scrollTop ?? 0),
                            width: marquee.x2 - marquee.x1,
                            height: marquee.y2 - marquee.y1,
                        }}
                    />
                )}
                {/* Drag-and-drop overlay */}
                {isDragOver && (
                    <div className="bin-drawer__drop-zone">
                        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="17 8 12 3 7 8" />
                            <line x1="12" y1="3" x2="12" y2="15" />
                        </svg>
                        <span>Drop files to import</span>
                        <span className="bin-drawer__drop-zone-hint">Images, videos, or audio</span>
                    </div>
                )}
                {projectLoading ? (
                    <div className="bin-drawer__empty"><LoadingLine text="Opening your project…" /></div>
                ) : assetGroups.length === 0 ? (
                    <div className="bin-drawer__empty">
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" opacity="0.2">
                            <rect x="3" y="3" width="18" height="18" rx="2" />
                            <line x1="3" y1="9" x2="21" y2="9" />
                            <line x1="9" y1="21" x2="9" y2="9" />
                        </svg>
                        <span>{searchQuery ? 'No matching assets' : selectedFolderId ? 'This bin is empty' : 'Bin is empty'}</span>
                        <span className="bin-drawer__empty-hint">
                            {searchQuery
                                ? 'Try a different search term'
                                : selectedFolderId
                                    ? 'Move assets here from the context menu'
                                    : 'Drag files here or click Import'}
                        </span>
                    </div>
                ) : (
                    assetGroups.map((group) => {
                        // Empty "(recovered)" placeholder: media never resolved AND the label
                        // marks it as a repair-pass stub — show a removable tile, not a broken image.
                        const isMissing = isRecoveredLabel(group.primary)
                            && !urlMap.get(group.primary.mediaKey)
                            && unresolvedKeys.has(group.primary.mediaKey);
                        if (isMissing) {
                            return (
                                <div key={group.groupKey} className="bin-asset-card bin-asset-card--missing" title={group.primary.label}>
                                    <div className="bin-asset-card__thumb">
                                        <div className="bin-asset-card__placeholder">
                                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.4">
                                                <rect x="3" y="3" width="18" height="18" rx="2" />
                                                <line x1="8" y1="8" x2="16" y2="16" />
                                                <line x1="16" y1="8" x2="8" y2="16" />
                                            </svg>
                                        </div>
                                    </div>
                                    <div className="bin-asset-card__label">Missing file</div>
                                    <button
                                        type="button"
                                        className="bin-asset-card__missing-remove"
                                        onClick={() => handleRemoveMissing(group.primary)}
                                    >
                                        Remove
                                    </button>
                                </div>
                            );
                        }
                        return (
                            <BinAssetCard
                                key={group.groupKey}
                                asset={group.primary}
                                resolvedUrl={urlMap.get(group.primary.mediaKey)}
                                selected={selectedIds.has(group.primary.id)}
                                onClick={(asset, event) => handleAssetClick(asset, event)}
                                onDoubleClick={handleDoubleClick}
                                onContextMenu={handleAssetContextMenu}
                                takes={group.takes}
                                onTakeSelect={(take) => updateBinAsset(group.primary.id, { activeTakeId: take.id })}
                                lineageBadge={group.lineageBadge}
                                resolveUrl={(key) => urlMap.get(key)}
                                onFixResolution={handleFixResolution}
                                renaming={renamingId !== null && (group.primary.id === renamingId || group.takes.some(t => t.id === renamingId))}
                                onRenameStart={binPick ? undefined : startRename}
                                onRenameCommit={commitRename}
                                onRenameCancel={cancelRename}
                                whereMap={whereMap}
                            />
                        );
                    })
                )}
            </div>

            {/* ── Multi-select bulk action bar ── */}
            {selectedIds.size > 1 && (
                <div className="bin-drawer__bulk-bar">
                    <span className="bin-drawer__bulk-count">{selectedIds.size} selected</span>
                    <div className="bin-drawer__bulk-actions">
                        <div className="bin-drawer__bulk-move-wrap">
                            <button
                                className="bin-drawer__bulk-btn"
                                onClick={() => setShowBulkFolderPicker(!showBulkFolderPicker)}
                            >
                                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                                </svg>
                                Move to…
                            </button>
                            {showBulkFolderPicker && (
                                <div className="bin-drawer__bulk-folder-picker">
                                    <button
                                        className="bin-drawer__bulk-folder-option"
                                        onClick={() => handleBulkMoveToFolder(undefined)}
                                    >
                                        All Assets (unfiled)
                                    </button>
                                    {folders.map(f => (
                                        <button
                                            key={f.id}
                                            className="bin-drawer__bulk-folder-option"
                                            onClick={() => handleBulkMoveToFolder(f.id)}
                                        >
                                            {f.label}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                        <button
                            className="bin-drawer__bulk-btn bin-drawer__bulk-btn--danger"
                            onClick={handleBulkDelete}
                        >
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                                <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                            </svg>
                            Delete
                        </button>
                        <button
                            className="bin-drawer__bulk-btn bin-drawer__bulk-btn--ghost"
                            onClick={() => setSelectedIds(new Set())}
                        >
                            ✕
                        </button>
                    </div>
                </div>
            )}

            {/* ── Phase 7b: Enhanced Finder-style Context Menu ── */}
            {assetContextMenu && (
                <BinContextMenu
                    x={assetContextMenu.x}
                    y={assetContextMenu.y}
                    asset={assetContextMenu.asset}
                    resolvedUrl={assetContextMenu.asset ? urlMap.get(assetContextMenu.asset.mediaKey) : undefined}
                    onNewPicture={() => setNewPictureOpen(true)}
                    onClose={() => setAssetContextMenu(null)}
                    onQuickLook={handleCtxQuickLook}
                    onSendToCanvas={handleCtxSendToCanvas}
                    onDownload={handleCtxDownload}
                    onGetInfo={handleCtxGetInfo}
                    onDelete={handleCtxDelete}
                    onRename={startRename}
                    onEdit={handleCtxEdit}
                    onAddToTimeline={handleCtxAddToTimeline}
                    onOpenSet={openBinSet}
                    folders={folders}
                    onMoveToFolder={handleMoveAssetToFolder}
                />
            )}

            {/* ── Phase 7a: Quick Look overlay ── */}
            {previewState && (
                <BinQuickLook
                    assets={previewState.assets}
                    startIndex={previewState.index}
                    onClose={() => setPreviewState(null)}
                    onDownload={handleQLDownload}
                    onSendToCanvas={handleQLSendToCanvas}
                    onGetInfo={handleQLGetInfo}
                    onMoveToFolder={handleQLMoveToFolder}
                    onRemoveFromBin={handleQLRemoveFromBin}
                    onFixResolution={handleQLFixResolution}
                    onRecookInEditor={handleQLRecookInEditor}
                    folders={folders}
                    currentFolderId={
                        (() => {
                            const qlAsset = previewState.assets[previewState.index];
                            if (!qlAsset) return undefined;
                            const binAsset = allAssets.find(x => x.id === qlAsset.id);
                            return binAsset?.folderId;
                        })()
                    }
                />
            )}

            {/* ── Phase 7b: Get Info panel ── */}
            {infoAsset && (
                <BinInfoPanel
                    asset={infoAsset}
                    resolvedUrl={urlMap.get(infoAsset.mediaKey)}
                    folderLabel={folders.find(f => f.id === infoAsset.folderId)?.label}
                    onClose={() => setInfoAsset(null)}
                />
            )}

            {/* New picture — lands through landNewPicture (Bin item + a card on the canvas when it is open). */}
            {newPictureOpen && <NewPictureTool onClose={() => setNewPictureOpen(false)} />}

            {/* ── DIRECTIVE_UNIFY_IMAGE_EDITOR Lane B: Image Editor overlay ── */}
            {editState && (
                <div className="bin-editor-overlay" onClick={() => setEditState(null)} role="dialog">
                    <div
                        className="bin-editor-overlay__content"
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                    >
                        <ImageEditor
                            sourceUrl={editState.url}
                            context="bin"
                            label={editState.asset.label || undefined}
                            initialMode={editState.mode}
                            initialRecipe={editState.initialRecipe}
                            onResult={handleEditorResult}
                            onClose={() => setEditState(null)}
                        />
                    </div>
                </div>
            )}
        </div>
    );
}
