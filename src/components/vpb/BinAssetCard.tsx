/* ═══════════════════════════════════════════════════════════════
   BinAssetCard — Thumbnail card for a single Bin asset.

   Resolves mediaKey → blob URL via media-url-cache.
   Displays: thumbnail, type badge, label.
   Phase 6: Draggable — HTML5 native drag with application/x-bin-asset payload.

   Phase 5b: Takes-grouping
     - Optional `takes` prop: all BinAssets in this group.
     - When takes.length > 1: renders a takes-strip with dots.
     - Clicking a dot swaps which take's thumbnail is displayed.
     - Take-count badge ("×3") shown top-right when grouped.
     - Lineage badge ("↱ Reframe") shown for derivation cards.

   Perf: async URL resolution is batched by the parent (BinDrawer)
   and passed in as `resolvedUrl` to avoid per-card waterfalls.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Clapperboard, Rotate3d } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { BinAsset } from '@/lib/schema';
import { activeTakeIndexOf } from '@/lib/bin-grouping';
import { binAssetKind } from '@/lib/bin-store';
import { binItemName, binItemLine, binGradeTag, binNoPreviewWords, type BinWhere } from './ltx/take-label';
import { getCachedMimeType } from '@/lib/media-url-cache';
import ResolutionBadge, { type ResolutionFixMode } from './ResolutionBadge';
import { useProjectStore } from '@/stores/project-store';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { isSet3dCard, isSetPicture, set3dBytes, set3dCardLine, set3dPartsOf } from '@/lib/bin-set3d';
import { isPrevisCard, previsCardLine, previsSiblingKey } from '@/lib/bin-previs';
import { resolveMediaUrl } from '@/lib/media-url-cache';
import './bin-previs.css';

/** bin-3d-sets: the engine's words from the saved model id ("World Labs Marble 1.1") — read from the Studio Bridge
 *  manifests, never a hard-wired engine name. Unknown id → the id itself; none → "". */
export function set3dEngineWord(model: string | undefined): string {
    if (!model) return '';
    for (const m of PROVIDERS) {
        const hit = m.models?.find((x) => x.id === model);
        if (hit) return `${m.organization ?? ''} ${hit.name}`.trim();
    }
    return model;
}

/** "360 + walk-in · World Labs Marble 1.1 · 42 MB" under a 3D set card's name. */
function Set3dLine({ asset }: { asset: BinAsset }) {
    const model = useProjectStore((s) => s.project?.bibleEntities.find((e) => e.id === asset.entityId)?.set3d?.model);
    const partKeys = useProjectStore((s) => set3dPartsOf(s.project?.binAssets ?? [], asset).map((a) => a.mediaKey).join('|'));
    const [bytes, setBytes] = useState<number | null>(null);
    useEffect(() => {
        let live = true;
        void set3dBytes(partKeys.split('|').filter(Boolean)).then((b) => { if (live) setBytes(b); });
        return () => { live = false; };
    }, [partKeys]);
    return <div className="bin-asset-card__set3d-line">{set3dCardLine(set3dEngineWord(model), bytes)}</div>;
}

/** previs-3-print: "4.0 s · 1280×704 · 24 fps" — read from the take saved on its shot (by the file's MediaKey). */
function PrevisLine({ asset }: { asset: BinAsset }) {
    const line = useProjectStore((s) => {
        const t = s.project?.shotRows.find((r) => r.id === asset.shotRowId)?.previsTakes?.find((x) => x.previsKey === asset.mediaKey);
        return t ? previsCardLine(t) : '';
    });
    return line ? <div className="bin-asset-card__set3d-line" data-previs-line="">{line}</div> : null;
}

/** previs-3-print: the Motion guide (depth) of the take, playing in the card (display only — never saved). */
function PrevisGuideVideo({ previsKey }: { previsKey: string }) {
    const [url, setUrl] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        let live = true;
        const key = previsSiblingKey(previsKey);
        if (!key) { setFailed(true); return; }
        resolveMediaUrl(key).then((u) => { if (live) { setUrl(u); setFailed(!u); } }, () => { if (live) setFailed(true); });
        return () => { live = false; };
    }, [previsKey]);
    if (failed) return <div className="bin-asset-card__placeholder" data-previs-guide-missing="">Motion guide not found</div>;
    return url ? <video src={url} className="bin-asset-card__img" muted loop playsInline autoPlay data-previs-guide="" /> : null;
}

export interface BinAssetCardProps {
    asset: BinAsset;
    /** Pre-resolved blob URL (parent batches resolution for perf) */
    resolvedUrl?: string | null;
    /** True when this card is selected */
    selected?: boolean;
    /** Called on click (passes event for multi-select detection) */
    onClick?: (asset: BinAsset, event: React.MouseEvent) => void;
    /** Called on double-click (Quick Look / send to canvas) */
    onDoubleClick?: (asset: BinAsset) => void;
    /** Called on right-click / context menu */
    onContextMenu?: (asset: BinAsset, event: React.MouseEvent) => void;
    /* ── Phase 5b: Takes-grouping props ── */
    /** All takes in this group (including the primary). When length > 1, shows takes-strip. */
    takes?: BinAsset[];
    /** Lineage badge text (e.g. "↱ Reframe") for derivation cards */
    lineageBadge?: string;
    /** Callback when user clicks a different take in the strip (swaps displayed thumbnail) */
    onTakeSelect?: (asset: BinAsset) => void;
    /** URL resolver: given a mediaKey, returns the cached blob URL or undefined */
    resolveUrl?: (mediaKey: string) => string | undefined;
    /** Resolution-floor fix — open the editor in Upscale/Expand for this asset. */
    onFixResolution?: (asset: BinAsset, mode: ResolutionFixMode) => void;
    /* ── Rename (double-click the NAME, like Premiere; the card itself double-click = Quick Look) ── */
    /** True while THIS card's name is being edited (the drawer owns which id, by id). */
    renaming?: boolean;
    /** Double-click on the name → start editing this asset's name. */
    onRenameStart?: (asset: BinAsset) => void;
    /** Enter / leaving the box → commit. Returns false when the name was refused (stay editing on Enter). */
    onRenameCommit?: (asset: BinAsset, name: string) => boolean;
    /** Escape (or a refused commit on leaving the box) → stop editing, keep the old name. */
    onRenameCancel?: () => void;
    /** bin-labels: where each file plays on the open timeline, by vault key (muybridge-handle `mediaWhereMap`). */
    whereMap?: ReadonlyMap<string, BinWhere>;
}

/** The inline name box. Commits once (Enter or blur); Escape cancels without bubbling to the drawer. */
function RenameBox({ asset, onCommit, onCancel }: {
    asset: BinAsset;
    onCommit?: (asset: BinAsset, name: string) => boolean;
    onCancel?: () => void;
}) {
    const [draft, setDraft] = useState(asset.label || '');
    const done = useRef(false);
    const stop = (e: React.SyntheticEvent) => e.stopPropagation();
    return (
        <Input
            size="xs"
            autoFocus
            aria-label="Bin item name"
            className="bin-asset-card__rename"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onClick={stop}
            onDoubleClick={stop}
            onMouseDown={stop}
            onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                    e.preventDefault();
                    if (onCommit?.(asset, draft)) done.current = true;
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    done.current = true;
                    onCancel?.();
                }
            }}
            onBlur={() => {
                if (done.current) return;
                done.current = true;
                if (!onCommit?.(asset, draft)) onCancel?.();
            }}
        />
    );
}

/** H-RUN-10: the name a Bin card shows = the item's own label (what rename writes), else its file name.
 *  bin-labels (2026-12-08): through take-label `binItemName` — an auto name (code word, prompt) becomes plain words. */
export function binCardName(asset: Pick<BinAsset, 'label' | 'mediaKey'> & Partial<BinAsset>, where?: BinWhere): string {
    // ad-drawer-4: an old saved label ("New Lines — clip-17…") shows without its code ids; the stored label is untouched.
    return binItemName({ id: '', createdAt: 0, ...asset }, where);
}

function BinAssetCard({
    asset,
    resolvedUrl,
    selected,
    onClick,
    onDoubleClick,
    onContextMenu,
    takes,
    lineageBadge,
    onTakeSelect,
    resolveUrl,
    onFixResolution,
    renaming,
    onRenameStart,
    onRenameCommit,
    onRenameCancel,
    whereMap,
}: BinAssetCardProps) {
    const [imgError, setImgError] = useState(false);
    /* ── Real pixel dims of the displayed still (for the resolution-floor badge) ── */
    const [dims, setDims] = useState<{ w: number; h: number } | null>(null);

    /* ── Phase 6: dragging state ── */
    const [isDragging, setIsDragging] = useState(false);

    const hasTakes = takes && takes.length > 1;
    const isSet = isSet3dCard(asset);
    const fromSet = !isSet && isSetPicture(asset);
    /* previs-3-print: a printed previs take — the Previs file is the card, its Motion guide shows on the switch */
    const [previsView, setPrevisView] = useState<'previs' | 'guide'>('previs');

    /* #34: the chosen take is persisted on the group's primary, so it survives a reload,
       a filter change and a remount. Stale or unset id → newest take. */
    const activeTakeIndex = activeTakeIndexOf(asset, takes);

    // Determine which asset to display (active take or the prop asset)
    const displayAsset = hasTakes ? (takes[activeTakeIndex] ?? asset) : asset;
    // Resolve URL for the displayed take
    const displayUrl = hasTakes
        ? (resolveUrl?.(displayAsset.mediaKey) ?? resolvedUrl)
        : resolvedUrl;

    // bin-labels (Axon 2026-12-08): the kind the FILE said (binAssetKind: fileKind → MIME → key) — the key prefix
    // alone filed an Upscale MP4 ('finishing:upscale-video:…') as a still with a broken picture.
    const role = binAssetKind(displayAsset, getCachedMimeType);
    const isAudio = role === 'audio';
    const isVideo = role === 'video';
    const where = whereMap?.get(displayAsset.mediaKey);
    const tag = binGradeTag(displayAsset, where);
    // A ProRes master can't be decoded by the browser — say so on the tile instead of a blank picture (loud, not silent).
    const noPreview = binNoPreviewWords(displayAsset);
    // Clips now resolve to a poster THUMB (JPEG) in the grid — render those as
    // <img> (no video decoder per card). Only a raw clip URL mounts a <video>.
    const displayIsStill = !isVideo
        || (getCachedMimeType(`thumb:${displayAsset.mediaKey}`) || '').startsWith('image/');
    const isPrevis = isPrevisCard(displayAsset);

    const handleClick = useCallback((e: React.MouseEvent) => onClick?.(displayAsset, e), [onClick, displayAsset]);
    const handleDblClick = useCallback(() => onDoubleClick?.(displayAsset), [onDoubleClick, displayAsset]);
    const handleContext = useCallback(
        (e: React.MouseEvent) => {
            e.preventDefault();
            onContextMenu?.(displayAsset, e);
        },
        [onContextMenu, displayAsset],
    );

    /* ── Phase 5b: take dot click ── */
    const handleTakeDotClick = useCallback(
        (_index: number, take: BinAsset, e: React.MouseEvent) => {
            e.stopPropagation(); // Don't trigger card click
            setImgError(false); // Reset error state for new take
            setDims(null);      // Re-measure resolution for the new take
            onTakeSelect?.(take);
        },
        [onTakeSelect],
    );

    /* ── Phase 6: drag start — set dataTransfer with asset payload ── */
    const handleDragStart = useCallback(
        (e: React.DragEvent) => {
            const payload = JSON.stringify({
                assetId: displayAsset.id,
                mediaKey: displayAsset.mediaKey,
                label: displayAsset.label || '',
                type: displayAsset.type,
                imageUrl: displayUrl || '',
            });
            e.dataTransfer.setData('application/x-bin-asset', payload);
            e.dataTransfer.setData('text/plain', displayAsset.label || displayAsset.mediaKey);
            e.dataTransfer.effectAllowed = 'move';
            setIsDragging(true);
        },
        [displayAsset, displayUrl],
    );

    const handleDragEnd = useCallback(() => {
        setIsDragging(false);
    }, []);

    return (
        <div
            className={`bin-asset-card ${isSet ? 'bin-asset-card--set3d' : ''} ${selected ? 'bin-asset-card--selected' : ''} ${isDragging ? 'bin-asset-card--dragging' : ''}`}
            data-asset-id={displayAsset.id}
            onClick={(e) => handleClick(e)}
            onDoubleClick={handleDblClick}
            onContextMenu={handleContext}
            draggable={!renaming}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            title={binCardName(displayAsset, where)}
            role="button"
            tabIndex={0}
        >
            {/* Thumbnail area */}
            <div className="bin-asset-card__thumb">
                {isPrevis && previsView === 'guide' ? (
                    <PrevisGuideVideo previsKey={displayAsset.mediaKey} />
                ) : isAudio ? (
                    <div className="bin-asset-card__audio-icon">♪</div>
                ) : isVideo && (noPreview || imgError) ? (
                    <div className="bin-asset-card__placeholder" data-no-preview="">
                        {noPreview ?? 'No preview — this browser can\'t show this file'}
                    </div>
                ) : displayUrl && !imgError ? (
                    isVideo && !displayIsStill ? (
                        <video
                            src={displayUrl}
                            className="bin-asset-card__img"
                            muted
                            playsInline
                            preload="metadata"
                            onError={() => setImgError(true)}
                        />
                    ) : (
                        <img
                            src={displayUrl}
                            alt={displayAsset.label || ''}
                            className="bin-asset-card__img"
                            loading="lazy"
                            onError={() => setImgError(true)}
                            onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                        />
                    )
                ) : (
                    <div className="bin-asset-card__placeholder">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.3">
                            <rect x="3" y="3" width="18" height="18" rx="2" />
                            <circle cx="8.5" cy="8.5" r="1.5" />
                            <polyline points="21 15 16 10 5 21" />
                        </svg>
                    </div>
                )}

                {tag && <span className="bin-asset-card__set3d-badge" data-grade-tag="">{tag}</span>}
                {/* bin-3d-sets: its own mark — a 3D set card / a picture taken inside a 3D set */}
                {isSet && (
                    <span className="bin-asset-card__set3d-badge" title="3D set — 360° + walk-in">
                        <Rotate3d size={12} aria-hidden /> 3D set
                    </span>
                )}
                {isPrevis && (
                    <span className="bin-asset-card__set3d-badge" title="A printed previs take (the 3D room's Print)" data-previs-badge="">
                        <Clapperboard size={12} aria-hidden /> Previs
                    </span>
                )}
                {isPrevis && (
                    <span className="bin-previs-switch" role="group" aria-label="Previs or Motion guide" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                        {(['previs', 'guide'] as const).map((v) => (
                            <button key={v} type="button" className={`bin-previs-switch__opt${previsView === v ? ' is-on' : ''}`} aria-pressed={previsView === v}
                                title={v === 'previs' ? 'The room + coloured mannequins' : 'Motion guide — depth of the same frames (near = light)'}
                                onClick={() => setPrevisView(v)} data-previs-view={v}>
                                {v === 'previs' ? 'Previs' : 'Guide'}
                            </button>
                        ))}
                    </span>
                )}
                {fromSet && (
                    <span className="bin-asset-card__set3d-badge bin-asset-card__set3d-badge--from" title="A picture taken inside the 3D set">
                        <Rotate3d size={11} aria-hidden /> from the 3D set
                    </span>
                )}

                {/* Resolution-floor warning (stills only; quiet when at/above the output floor) */}
                {!isVideo && !isAudio && !isSet && dims && (
                    <span className="bin-asset-card__res">
                        <ResolutionBadge
                            w={dims.w}
                            h={dims.h}
                            variant="dot"
                            onFix={onFixResolution ? (mode) => onFixResolution(displayAsset, mode) : undefined}
                        />
                    </span>
                )}

                {/* Phase 5b: Take count badge (replaces used-on-timeline when grouped) */}
                {hasTakes ? (
                    <span className="bin-asset-card__take-count" title={`${takes.length} takes`}>
                        ×{takes.length}
                    </span>
                ) : (
                    /* Used-on-timeline indicator (only shown for non-grouped cards) */
                    displayAsset.usedOnTimeline && (
                        <span className="bin-asset-card__used" title="Used on timeline">✓</span>
                    )
                )}

                {/* Phase 5b: Lineage badge for derivation cards */}
                {lineageBadge && (
                    <span className="bin-asset-card__lineage-badge" title={lineageBadge}>
                        {lineageBadge}
                    </span>
                )}

                {/* Actions (kebab) — opens the same context menu WITHOUT needing right-click */}
                {onContextMenu && (
                    <button
                        className="bin-asset-card__menu-btn"
                        onClick={(e) => { e.stopPropagation(); onContextMenu(displayAsset, e); }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        title="Actions"
                        aria-label="Asset actions"
                    >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                            <circle cx="12" cy="5" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="12" cy="19" r="1.7" />
                        </svg>
                    </button>
                )}
            </div>

            {/* Phase 5b: Takes strip (dots) — only when multiple takes */}
            {hasTakes && (
                <div className="bin-asset-card__takes-strip">
                    {takes.map((take, i) => (
                        <button
                            key={take.id}
                            className={`bin-asset-card__take-dot ${i === activeTakeIndex ? 'bin-asset-card__take-dot--active' : ''}`}
                            onClick={(e) => handleTakeDotClick(i, take, e)}
                            title={`Take ${i + 1}${take.label ? ` — ${take.label}` : ''}`}
                        />
                    ))}
                    <span className="bin-asset-card__takes-label">
                        T{activeTakeIndex + 1}/{takes.length}
                    </span>
                </div>
            )}

            {/* Label — double-click the NAME = rename (Premiere); the rest of the card = Quick Look.
                H-RUN-10: the name is the ITEM's own name (the one listBin / the AD / Rename write), never the active
                take's label — the AD renamed the item and the card kept showing "Take 15 — …". Take names stay on
                the take dots. */}
            {renaming ? (
                <div className="bin-asset-card__label bin-asset-card__label--editing">
                    <RenameBox asset={asset} onCommit={onRenameCommit} onCancel={onRenameCancel} />
                </div>
            ) : (
                <div
                    className="bin-asset-card__label"
                    title={onRenameStart ? 'Double-click to rename' : undefined}
                    onDoubleClick={onRenameStart ? (e) => { e.stopPropagation(); onRenameStart(asset); } : undefined}
                >
                    {binCardName(asset, whereMap?.get(asset.mediaKey))}
                </div>
            )}
            {!isSet && !isPrevis && <div className="bin-asset-card__set3d-line" data-bin-line="">{binItemLine(displayAsset, where)}</div>}
            {isSet && <Set3dLine asset={asset} />}
            {isPrevis && <PrevisLine asset={displayAsset} />}
        </div>
    );
}

/* ── PERF INVARIANT (§4): React.memo ──
 * A BinAssetCard re-renders ONLY when its own props change (asset object,
 * resolvedUrl, selected, callbacks). Combined with the stable-selector
 * fix in bin-store.ts, this stops the entire grid from re-rendering on
 * unrelated project churn during generation. */
export default React.memo(BinAssetCard);
