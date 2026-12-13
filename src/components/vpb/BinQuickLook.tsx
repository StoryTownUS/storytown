/* ═══════════════════════════════════════════════════════════════
   BinQuickLook — Full-screen Quick Look preview for Bin assets.

   Phase 7a: Modeled after GalleryQuickLook in ProjectGallery.tsx.
   Portal-mounted to document.body for z-index isolation.

   Features:
   - Centered overlay with full-res image or video preview
   - ← / → arrow navigation through the current filtered asset list
   - ESC closes only THIS overlay (scoped, never closes BinDrawer)
   - Backdrop click closes the overlay
   - Auto-play + loop for video assets
   - Counter badge (e.g. "3 / 12")
   - Toolbar: Download · Send to Canvas · Info · Loupe · Move to… · Remove

   REGRESSION CHECKLIST — same rules as GalleryQuickLook:
   ✓ Scoped X   — close button closes THIS layer only
   ✓ Scoped ESC — Escape closes THIS layer; BinDrawer only reacts when no child
   ✓ Arrow nav  — ← / → always navigate, even when <video controls> is focused
   ✓ One-layer  — backdrop click closes THIS layer, event does NOT bubble
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import ReactDOM from 'react-dom';
import ResolutionBadge from './ResolutionBadge';
import { getGlobalMute, setGlobalMute } from './binQuickLookMute';
import { withoutIds } from '@/lib/assistant-director/ad-plain-names';
import { realPixelZoom, realPixelWords } from '@/lib/real-pixels';

export interface BinQuickLookAsset {
    /** Unique ID for keying */
    id: string;
    /** Display label */
    label: string;
    /** Image blob URL (for images) */
    imageUrl?: string | null;
    /** Video blob URL (for transitions / video assets) */
    videoUrl?: string | null;
    /** bin-labels: the file's REAL pixels (read from its bytes) — the 100% view draws it 1:1. */
    realSize?: { w: number; h: number };
    /** bin-labels: a file this browser can't show (ProRes) — said plainly instead of a blank player. */
    noPreview?: string;
    /** Asset type badge text (e.g. "Still" / "Clip") */
    typeBadge?: string;
    /** The asset's takes (re-rolls) — full-res switcher inside Quick Look. >1 = show strip. */
    takes?: BinQuickLookAsset[];
    /** Human-readable provenance ("Cropped to 16:9 from 1H" / "Edit from …") — shown in the caption. */
    recipeLine?: string;
    /** Recook payload — present when this take was made by an editable modifier. */
    recook?: {
        tool: string;
        prompt: string;
        sourceAssetId?: string;
        /** True when this recipe is an image-editor ImageRecipe — Recook must open the
         *  ImageEditor (via onRecookInEditor) instead of the MuyBridge canvas-node event. */
        openInEditor?: boolean;
    };
}

/** Minimal folder descriptor passed into the Quick Look folder picker. */
export interface BinQLFolder {
    id: string;
    label: string;
    parentId?: string;
}

export interface BinQuickLookProps {
    assets: BinQuickLookAsset[];
    startIndex: number;
    onClose: () => void;
    /** Toolbar actions — receive the current asset's id. */
    onDownload?: (id: string) => void;
    onSendToCanvas?: (id: string) => void;
    onGetInfo?: (id: string) => void;
    /** Move to folder — receives (assetId, folderId | undefined for root). */
    onMoveToFolder?: (id: string, folderId: string | undefined) => void;
    /** Remove from Bin — index-only removal (§9b: never deletes the shared blob). */
    onRemoveFromBin?: (id: string) => void;
    /** Folder list for the "Move to…" picker flyout. */
    folders?: BinQLFolder[];
    /** Current folder ID for the active asset (to highlight in the picker). */
    currentFolderId?: string;
    /** Resolution-floor fix — open the editor in Upscale/Expand for the active take. */
    onFixResolution?: (id: string, mode: 'upscale' | 'expand') => void;
    /** Recook for an image-editor recipe (recook.openInEditor) — opens the ImageEditor
     *  on this asset with its saved recipe pre-loaded. Non-editor recipes keep dispatching
     *  the 'muybridge:recook' canvas event, unchanged. */
    onRecookInEditor?: (id: string) => void;
    /** Optional z-index override for the overlay root. The viewer portals to <body>, so a
     *  caller that shows it ON TOP of another layer (e.g. the Image editor, z 10000) must
     *  lift it explicitly; omit to keep the stylesheet default (--z-modal + 1000, above the Bin — bin-viewer-top lock). Never lower the
     *  default in BinDrawer.css below the Bin (.bin-drawer 10001). */
    overlayZIndex?: number;
}

/* ─── Icons (inline, same style as GalleryQuickLook) ─── */

const CloseIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
    </svg>
);

const ArrowLeftIcon = () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="15 18 9 12 15 6" />
    </svg>
);

const ArrowRightIcon = () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="9 6 15 12 9 18" />
    </svg>
);

const DownloadIcon = () => (<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>);
const CanvasIcon = () => (<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" /><line x1="3" y1="9" x2="21" y2="9" /><line x1="9" y1="21" x2="9" y2="9" /></svg>);
const InfoIcon = () => (<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>);
const LoupeIcon = () => (<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /><line x1="11" y1="8" x2="11" y2="14" /><line x1="8" y1="11" x2="14" y2="11" /></svg>);
const FolderMoveIcon = () => (<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" /><polyline points="12 11 12 17" /><polyline points="9 14 12 17 15 14" /></svg>);
const TrashIcon = () => (<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-2 14H7L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></svg>);

const LOUPE_SIZE = 220;   // px diameter
const LOUPE_ZOOM = 2.6;   // magnification

export default function BinQuickLook({
    assets, startIndex, onClose,
    onDownload, onSendToCanvas, onGetInfo,
    onMoveToFolder, onRemoveFromBin, folders, currentFolderId, onFixResolution, onRecookInEditor,
    overlayZIndex,
}: BinQuickLookProps) {
    const [currentIdx, setCurrentIdx] = useState(startIndex);
    const videoRef = useRef<HTMLVideoElement>(null);
    const overlayRef = useRef<HTMLDivElement>(null);
    const imgRef = useRef<HTMLImageElement>(null);
    const asset = assets[currentIdx];

    /* ── True pixel resolution of the shown image (owner: show it, fast to see) ── */
    const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
    /* ── Loupe (magnifier for stills) ── */
    const [loupeOn, setLoupeOn] = useState(false);
    const [loupe, setLoupe] = useState<{ x: number; y: number; bgPos: string; bgSize: string } | null>(null);
    /* ── Move-to folder picker flyout ── */
    const [folderPickerOpen, setFolderPickerOpen] = useState(false);
    const folderBtnRef = useRef<HTMLButtonElement>(null);
    /* ── Active take (full-res switcher); resets to the primary when the asset changes ── */
    const [takeIdx, setTakeIdx] = useState(0);
    /* ── Playback quality tracking (diagnose choppy video) ── */
    const [playbackStats, setPlaybackStats] = useState<{ dropped: number; total: number } | null>(null);
    useEffect(() => { setTakeIdx(0); setFolderPickerOpen(false); setDims(null); setPlaybackStats(null); }, [currentIdx]);
    /* ── 100% VIEW (owner GO 2026-12-08): real pixels (lib/real-pixels, same rule as the main viewer), drag to pan, Fit returns ── */
    const [zoom, setZoom] = useState<number | null>(null);   // null = Fit
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const panRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
    useEffect(() => { setZoom(null); setPan({ x: 0, y: 0 }); }, [currentIdx, takeIdx]);
    const onImgMove = useCallback((e: React.MouseEvent<HTMLImageElement>) => {
        const img = imgRef.current;
        if (!img || !img.naturalWidth) { setLoupe(null); return; }
        const r = img.getBoundingClientRect();
        // object-fit: contain → compute the actual rendered content rect (letterboxed)
        const natRatio = img.naturalWidth / img.naturalHeight;
        const boxRatio = r.width / r.height;
        let cw: number, ch: number, ox: number, oy: number;
        if (natRatio > boxRatio) { cw = r.width; ch = r.width / natRatio; ox = 0; oy = (r.height - ch) / 2; }
        else { ch = r.height; cw = r.height * natRatio; oy = 0; ox = (r.width - cw) / 2; }
        const fx = (e.clientX - (r.left + ox)) / cw;
        const fy = (e.clientY - (r.top + oy)) / ch;
        if (fx < 0 || fx > 1 || fy < 0 || fy > 1) { setLoupe(null); return; }   // cursor off the image content
        const bgW = cw * LOUPE_ZOOM, bgH = ch * LOUPE_ZOOM;
        const bgX = -(fx * bgW - LOUPE_SIZE / 2);
        const bgY = -(fy * bgH - LOUPE_SIZE / 2);
        setLoupe({ x: e.clientX, y: e.clientY, bgPos: `${bgX}px ${bgY}px`, bgSize: `${bgW}px ${bgH}px` });
    }, []);

    const goTo = useCallback((idx: number) => {
        if (idx >= 0 && idx < assets.length) {
            setCurrentIdx(idx);
            setLoupe(null);   // clear stale magnifier when the asset changes
        }
    }, [assets.length]);

    // ── Keyboard: capture phase so we intercept BEFORE <video controls> swallows arrows ──
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                onClose();
                return;
            }
            // Z (or L) toggles the loupe — no trek to the toolbar button.
            if (e.key === 'z' || e.key === 'Z' || e.key === 'l' || e.key === 'L') {
                e.preventDefault();
                setLoupeOn(v => !v);
                setLoupe(null);
                return;
            }
            if (e.key === 'ArrowLeft') {
                e.preventDefault();
                e.stopPropagation();
                goTo(currentIdx - 1);
                return;
            }
            if (e.key === 'ArrowRight') {
                e.preventDefault();
                e.stopPropagation();
                goTo(currentIdx + 1);
                return;
            }
        };
        // CAPTURE phase — fires before the video element's native key handling
        window.addEventListener('keydown', handler, true);
        document.body.style.overflow = 'hidden';
        return () => {
            window.removeEventListener('keydown', handler, true);
            document.body.style.overflow = '';
        };
    }, [onClose, goTo, currentIdx]);

    useEffect(() => { setCurrentIdx(startIndex); }, [startIndex]);

    // Focus moves INTO the viewer on open, and back to where it was (the Bin card) on close.
    useEffect(() => {
        const before = document.activeElement as HTMLElement | null;
        overlayRef.current?.focus();
        return () => { if (before?.isConnected) before.focus(); };
    }, []);

    // Auto-play video but immediately blur it so arrow keys don't get captured
    useEffect(() => {
        const video = videoRef.current;
        if (video) {
            // Apply shared mute state
            video.muted = getGlobalMute();
            
            // Playback quality tracking
            const trackQuality = () => {
                const quality = video.getVideoPlaybackQuality();
                setPlaybackStats({ dropped: quality.droppedVideoFrames, total: quality.totalVideoFrames });
            };
            
            video.play().catch(() => {});
            video.blur();
            overlayRef.current?.focus();
            
            // Sample quality every 500ms
            const interval = setInterval(trackQuality, 500);
            return () => clearInterval(interval);
        }
    }, [currentIdx]);

    if (!asset) return null;

    const takes = asset.takes;
    const activeTake = (takes && takes[takeIdx]) ? takes[takeIdx] : asset;
    const imageUrl = activeTake.imageUrl;
    const videoUrl = activeTake.videoUrl;
    const isVideo = !!videoUrl;
    /* 100% VIEW: the file's real size (its own bytes, else what the element decoded) and the 1:1 zoom of the fitted box. */
    const fileSize = activeTake.realSize ?? dims;
    const showRealPixels = () => {
        const el = isVideo ? videoRef.current : imgRef.current;
        const r = el?.getBoundingClientRect();
        const z = fileSize && r ? realPixelZoom(fileSize, { w: r.width, h: r.height }, window.devicePixelRatio) : null;
        if (z) { setPan({ x: 0, y: 0 }); setZoom(z); }
    };
    const zoomStyle: React.CSSProperties | undefined = zoom !== null
        ? { transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom / 100})`, transformOrigin: 'center center', cursor: 'grab' }
        : undefined;
    const panHandlers = zoom !== null ? {
        onMouseDown: (e: React.MouseEvent) => { e.preventDefault(); panRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }; },
        onMouseMove: (e: React.MouseEvent) => { const p = panRef.current; if (p) setPan({ x: p.px + e.clientX - p.x, y: p.py + e.clientY - p.y }); },
        onMouseUp: () => { panRef.current = null; },
        onMouseLeave: () => { panRef.current = null; setLoupe(null); },
    } : {};
    const hasPrev = currentIdx > 0;
    const hasNext = currentIdx < assets.length - 1;

    // Scoped close: closes only THIS overlay, not the BinDrawer
    const handleScopedClose = (e: React.MouseEvent) => {
        e.stopPropagation();
        onClose();
    };

    return ReactDOM.createPortal(
        <div
            ref={overlayRef}
            className="bin-ql-overlay"
            /* H-RUN-8: the AD's showBinItem reads the viewer back by id (the item + its takes), never by trust. */
            data-asset-ids={[asset.id, ...(takes ?? []).map(t => t.id)].join(' ')}
            data-has-media={imageUrl || videoUrl ? 'yes' : 'no'}
            style={overlayZIndex != null ? { zIndex: overlayZIndex } : undefined}
            onClick={handleScopedClose}
            onMouseMove={(e) => { if (loupe && e.target !== imgRef.current) setLoupe(null); }}   /* clear the loupe when the cursor isn't over the image */
            onContextMenu={(e) => {
                e.preventDefault();   /* block native "Save Image As…" — downloads go through our Download (correct filename) */
                if (e.target === imgRef.current) { setLoupeOn(v => !v); setLoupe(null); }   /* right-click the image = toggle loupe */
            }}
            onDragStart={(e) => e.preventDefault()}      /* and block drag-to-save */
            tabIndex={-1}
        >
            {/* Content */}
            <div className="bin-ql-overlay__content" onClick={(e) => e.stopPropagation()}>
                {/* Close button at top-right of media */}
                <button
                    className="bin-ql-overlay__close"
                    onClick={handleScopedClose}
                >
                    <CloseIcon />
                </button>

                {/* Mute button for video */}
                {isVideo && (
                    <button
                        className="bin-ql-mute-btn"
                        onClick={(e) => {
                            e.stopPropagation();
                            const newMuted = !getGlobalMute();
                            setGlobalMute(newMuted);
                            if (videoRef.current) {
                                videoRef.current.muted = newMuted;
                            }
                        }}
                        title={getGlobalMute() ? 'Unmute' : 'Mute'}
                    >
                        {getGlobalMute() ? (
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>
                        ) : (
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                        )}
                    </button>
                )}
                {/* The picture + its arrows: ‹ previous on the LEFT, › next on the RIGHT, centred on the picture
                    (2026-11-10: the CSS had them swapped, and a stray 2nd "next" sat outside the box). */}
                <div className="bin-ql-stage" style={zoom !== null ? { overflow: 'hidden' } : undefined}>
                {hasPrev && (
                    <button type="button" className="bin-ql-arrow bin-ql-arrow--left" aria-label="Previous item" title="Previous item (←)"
                        onClick={(e) => { e.stopPropagation(); goTo(currentIdx - 1); }}>
                        <ArrowLeftIcon />
                    </button>
                )}
                {activeTake.noPreview ? (
                    <div className="bin-ql-overlay__empty" data-no-preview="">{activeTake.noPreview}</div>
                ) : isVideo ? (
                    <video
                        key={videoUrl}
                        ref={videoRef}
                        src={videoUrl!}
                        controls
                        controlsList="nodownload"
                        autoPlay
                        loop
                        muted={getGlobalMute()}
                        playsInline
                        tabIndex={-1}
                        className="bin-ql-overlay__media"
                        style={zoomStyle}
                        {...panHandlers}
                        onLoadedMetadata={(e) => setDims({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })}
                        onFocus={(e) => (e.target as HTMLVideoElement).blur()}
                    />
                ) : imageUrl ? (
                    <img
                        ref={imgRef}
                        src={imageUrl}
                        alt={withoutIds(activeTake.label)}
                        className="bin-ql-overlay__media"
                        style={{ objectFit: 'contain', cursor: loupeOn ? 'crosshair' : 'default', ...zoomStyle }}
                        draggable={false}
                        onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                        onMouseMove={loupeOn ? onImgMove : undefined}
                        onMouseLeave={() => setLoupe(null)}
                        {...panHandlers}
                    />
                ) : (
                    <div className="bin-ql-overlay__empty">No preview available</div>
                )}
                {hasNext && (
                    <button type="button" className="bin-ql-arrow bin-ql-arrow--right" aria-label="Next item" title="Next item (→)"
                        onClick={(e) => { e.stopPropagation(); goTo(currentIdx + 1); }}>
                        <ArrowRightIcon />
                    </button>
                )}
                </div>
                <div className="bin-ql-overlay__label">
                    {withoutIds(activeTake.label)}
                    {asset.typeBadge && (
                        <span className="bin-ql-overlay__type-badge">{asset.typeBadge}</span>
                    )}
                    {dims && !isVideo && (
                        <ResolutionBadge
                            w={dims.w}
                            h={dims.h}
                            variant="chip"
                            showWhenOk
                            onFix={onFixResolution ? (mode) => onFixResolution(activeTake.id, mode) : undefined}
                        />
                    )}
                    <span className="bin-ql-overlay__counter">{currentIdx + 1} / {assets.length}</span>
                    {asset.recipeLine && (
                        <span className="bin-ql-overlay__provenance">· {activeTake.recipeLine}</span>
                    )}
                    {playbackStats && isVideo && (
                        <span className="bin-ql-overlay__playback-stats" title={`Dropped: ${playbackStats.dropped} / Total: ${playbackStats.total}`}>
                            {playbackStats.dropped}/{playbackStats.total} dropped
                        </span>
                    )}
                </div>

                {/* Toolbar — the sanctioned actions (download goes through our function = correct filename) */}
                <div className="bin-ql-overlay__toolbar" onClick={(e) => e.stopPropagation()}>
                    {onDownload && (
                        <button className="bin-ql-tool" title="Download (correct filename)" onClick={() => onDownload(activeTake.id)}>
                            <DownloadIcon /><span>Download</span>
                        </button>
                    )}
                    {onSendToCanvas && (
                        <button className="bin-ql-tool" title="Send to Canvas" onClick={() => onSendToCanvas(activeTake.id)}>
                            <CanvasIcon /><span>Send to Canvas</span>
                        </button>
                    )}
                    {activeTake.recook && (
                        <button
                            className="bin-ql-tool"
                            title="Recook — rebuild the edit node from this recipe to tweak & re-run"
                            onClick={() => {
                                if (activeTake.recook!.openInEditor) {
                                    onRecookInEditor?.(activeTake.id);
                                } else {
                                    window.dispatchEvent(new CustomEvent('muybridge:recook', { detail: activeTake.recook }));
                                }
                                onClose();
                            }}
                        >
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 4v6h6M23 20v-6h-6" /><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15" /></svg>
                            <span>Recook</span>
                        </button>
                    )}
                    {onGetInfo && (
                        <button className="bin-ql-tool" title="Get Info" onClick={() => onGetInfo(activeTake.id)}>
                            <InfoIcon /><span>Info</span>
                        </button>
                    )}
                    {/* 100% VIEW: Fit | 100% (real pixels) — the real size said beside it */}
                    {(isVideo || imageUrl) && (<>
                        <button className={`bin-ql-tool ${zoom === null ? 'bin-ql-tool--active' : ''}`} title="Fit the window" onClick={() => { setZoom(null); setPan({ x: 0, y: 0 }); }}>
                            <span>Fit</span>
                        </button>
                        <button className={`bin-ql-tool ${zoom !== null ? 'bin-ql-tool--active' : ''}`} disabled={!fileSize}
                            title={fileSize ? 'Real pixels — 1 file pixel = 1 screen pixel (drag to look around)' : 'Its real size is not known yet'}
                            onClick={showRealPixels}>
                            <span>{zoom !== null && fileSize ? realPixelWords(fileSize) : '100%'}</span>
                        </button>
                    </>)}
                    {!isVideo && imageUrl && (
                        <button
                            className={`bin-ql-tool ${loupeOn ? 'bin-ql-tool--active' : ''}`}
                            title="Loupe — magnify detail (hover the image)"
                            onClick={() => { setLoupeOn(v => !v); setLoupe(null); }}
                        >
                            <LoupeIcon /><span>Loupe</span>
                        </button>
                    )}

                    {/* ── Separator ── */}
                    {(onMoveToFolder || onRemoveFromBin) && (
                        <span className="bin-ql-tool-sep" />
                    )}

                    {/* ── Move to folder ── */}
                    {onMoveToFolder && folders && (
                        <span className="bin-ql-tool-wrap">
                            <button
                                ref={folderBtnRef}
                                className={`bin-ql-tool ${folderPickerOpen ? 'bin-ql-tool--active' : ''}`}
                                title="Move to folder…"
                                onClick={() => setFolderPickerOpen(v => !v)}
                            >
                                <FolderMoveIcon /><span>Move to…</span>
                            </button>
                            {folderPickerOpen && (
                                <div className="bin-ql-folder-picker" onClick={(e) => e.stopPropagation()}>
                                    <button
                                        className={`bin-ql-folder-item ${!currentFolderId ? 'bin-ql-folder-item--current' : ''}`}
                                        onClick={() => { onMoveToFolder(activeTake.id, undefined); setFolderPickerOpen(false); }}
                                    >
                                        Root
                                        {!currentFolderId && <span className="bin-ql-folder-check">✓</span>}
                                    </button>
                                    {folders.map(f => (
                                        <button
                                            key={f.id}
                                            className={`bin-ql-folder-item ${currentFolderId === f.id ? 'bin-ql-folder-item--current' : ''}`}
                                            onClick={() => { onMoveToFolder(activeTake.id, f.id); setFolderPickerOpen(false); }}
                                            style={{ paddingLeft: f.parentId ? '20px' : '10px' }}
                                        >
                                            {f.label}
                                            {currentFolderId === f.id && <span className="bin-ql-folder-check">✓</span>}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </span>
                    )}

                    {/* ── Remove from Bin (§9b: index-only, blob untouched) ── */}
                    {onRemoveFromBin && (
                        <button
                            className="bin-ql-tool bin-ql-tool--danger"
                            title="Remove from Bin (index only — blob is preserved)"
                            onClick={() => { onRemoveFromBin(activeTake.id); onClose(); }}
                        >
                            <TrashIcon /><span>Remove</span>
                        </button>
                    )}
                </div>

                {/* Takes — switch between re-rolls at full res */}
                {takes && takes.length > 1 && (
                    <div className="bin-ql-takes" onClick={(e) => e.stopPropagation()}>
                        {takes.map((t, i) => (
                            <button
                                key={t.id}
                                className={`bin-ql-take ${i === takeIdx ? 'bin-ql-take--active' : ''}`}
                                onClick={() => { setTakeIdx(i); setLoupe(null); }}
                                title={t.label}
                            >
                                T{i + 1}
                            </button>
                        ))}
                    </div>
                )}

            </div>

            {/* Loupe magnifier — follows the cursor over a still */}
            {loupeOn && loupe && imageUrl && (
                <div
                    className="bin-ql-loupe"
                    style={{
                        left: loupe.x - LOUPE_SIZE / 2,
                        top: loupe.y - LOUPE_SIZE / 2,
                        width: LOUPE_SIZE,
                        height: LOUPE_SIZE,
                        backgroundImage: `url(${imageUrl})`,
                        backgroundSize: loupe.bgSize,
                        backgroundPosition: loupe.bgPos,
                    }}
                />
            )}

        </div>,
        document.body
    );
}
