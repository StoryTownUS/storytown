'use client';

/* ═══════════════════════════════════════════════════════════════
   Project Bin — Finder-style Asset Browser
   ═══════════════════════════════════════════════════════════════
   Shows all generated assets in the currently loaded project.
   Read-only view over existing data (shotRows + bibleStore).
   "Re-cook" triggers regeneration — result lands as a new version
   in the shot's media.imageVersions[]. Phase 3C: canonical reads.
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import ReactDOM from 'react-dom';
import { useProjectStore } from '@/stores/project-store';
import { getActiveImageVersionIdx } from '@/lib/shot-display';
import { buildShotLabelMap } from '@/lib/shot-label';
import { resolveTransitionDisplayLabel, takeDisplayLabel, letterToTakeDisplay, buildShotVideoFilename } from '@/lib/transition-naming';
import { getCachedMediaUrl } from '@/lib/media-url-cache';
import { resolveClipSource } from '@/lib/clip-source';
import { listKeys } from '@/lib/media-store';
import { useBibleCharacters, useBibleLocations, useBibleObjects } from '@/hooks/use-bible-view';
import type { ShotRow, GenerationRecipe, TransitionClip } from '@/lib/schema';
import JSZip from 'jszip';
import { StSelect } from '@/components/ui/select';
import './ProjectGallery.css';
import { LoadingLine } from '@/components/ui/loading-line';
import { useProjectStillLoading } from '@/hooks/use-project-hydration';

/* ─── Types ─── */

interface ProjectGalleryProps {
    isOpen: boolean;
    onClose: () => void;
    /** Fires "regenerate shot N" — wired to the VPB generation pipeline */
    onRecook?: (shotIndex: number) => void;
}

type SortMode = 'code' | 'date' | 'type';
type GroupMode = 'type' | 'scene';

/** Unified asset descriptor — one shape for every grid item */
interface GalleryAsset {
    id: string;
    kind: 'shot' | 'video' | 'transition' | 'audio' | 'bible';
    label: string;
    imageUrl?: string | null;
    videoUrl?: string | null;
    mediaKey?: string;
    shotIndex?: number;
    sceneIndex?: number;
    createdAt?: number;
}

/* ─── Icons ─── */

const sz12 = { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const sz14 = { ...sz12, width: 14, height: 14 };
const sz16 = { ...sz12, width: 16, height: 16 };

const CloseIcon = () => <svg {...sz16}><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>;
const ChevronIcon = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="6 9 12 15 18 9" /></svg>;
const RecookIcon = () => <svg {...sz12}><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></svg>;
const AudioIcon = () => <svg {...sz12}><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M19.07 4.93a10 10 0 0 1 0 14.14" /><path d="M15.54 8.46a5 5 0 0 1 0 7.07" /></svg>;
const PlayIcon = () => <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" stroke="none"><polygon points="5 3 19 12 5 21 5 3" /></svg>;
const PauseIcon = () => <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="6" y="4" width="4" height="16" /><rect x="14" y="4" width="4" height="16" /></svg>;
const DownloadIcon = () => <svg {...sz14}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>;
const InfoIcon = () => <svg {...sz14}><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>;
const TrashIcon = () => <svg {...sz14}><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>;
const ArrowLeftIcon = () => <svg {...sz16}><line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" /></svg>;
const ArrowRightIcon = () => <svg {...sz16}><line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" /></svg>;
const CanvasIcon = () => <svg {...sz14}><rect x="2" y="2" width="20" height="20" rx="2" /><line x1="2" y1="12" x2="22" y2="12" /><line x1="12" y1="2" x2="12" y2="22" /></svg>;

/* ─── Section Component ─── */

function GallerySection({
    label, count, children, defaultOpen = true,
}: {
    label: string; count: number; children: React.ReactNode; defaultOpen?: boolean;
}) {
    const [open, setOpen] = useState(defaultOpen);

    return (
        <div className="gallery-section">
            <div className="gallery-section-header" onClick={() => setOpen(!open)}>
                <span className={`gallery-section-chevron ${!open ? 'collapsed' : ''}`}>
                    <ChevronIcon />
                </span>
                <span className="gallery-section-label">{label}</span>
                <span className="gallery-section-count">{count}</span>
                <span className="gallery-section-line" />
            </div>
            {open && children}
        </div>
    );
}

/* ─── Shot Card ─── */

function GalleryShotCard({
    shot, index, onRecook, labelMap,
}: {
    shot: ShotRow; index: number; onRecook?: (i: number) => void;
    labelMap: Map<string, string>;
}) {
    // Phase 3C: read from canonical media.imageVersions
    const versionRefs = shot.media?.imageVersions ?? [];
    const versionMeta = shot.media?.imageVersionMeta ?? [];
    const activeIndex = getActiveImageVersionIdx(shot);
    const activeRef = versionRefs[activeIndex];
    const imageUrl = activeRef ? getCachedMediaUrl(activeRef) : null;
    const totalVersions = versionRefs.length;

    // Canonical shot code from buildShotLabelMap (1A, 2C, etc.)
    const shotCode = labelMap.get(shot.id) || `${index + 1}`;
    const metaParts: string[] = [];
    if (shot.focalLength && shot.focalLength !== 'none') metaParts.push(shot.focalLength);
    if (shot.aperture && shot.aperture !== 'none') metaParts.push(shot.aperture);
    if (shot.shotFraming) metaParts.push(shot.shotFraming);
    const metaStr = metaParts.join(' · ');

    // Count audio versions for this shot
    const audioCount = (shot.audioHistory || []).length;

    return (
        <div className="gallery-shot-card">
            {/* Thumbnail */}
            <div className="gallery-shot-thumb">
                {imageUrl ? (
                    <img src={imageUrl} alt={shotCode} />
                ) : (
                    <div className="gallery-shot-thumb-empty">No image yet</div>
                )}
                <span className="gallery-shot-number">{shotCode}</span>
                {audioCount > 0 && (
                    <span className="gallery-shot-audio-badge" title={`${audioCount} audio version${audioCount > 1 ? 's' : ''}`}>
                        <AudioIcon />
                        {audioCount}
                    </span>
                )}
            </div>

            {/* Info */}
            <div className="gallery-shot-info">
                {metaStr && (
                    <div className="gallery-shot-meta">
                        <span>{metaStr}</span>
                    </div>
                )}
            </div>

            {/* Actions: version badges + re-cook */}
            <div className="gallery-shot-actions">
                <div className="gallery-shot-versions">
                    {versionRefs.map((ref, vi) => (
                        <span
                            key={ref}
                            className={`gallery-version-badge ${activeIndex === vi ? 'active' : ''}`}
                            title={`Version ${takeDisplayLabel(vi)}${versionMeta[vi]?.provider ? ` (${versionMeta[vi].provider})` : ''}`}
                        >
                            {takeDisplayLabel(vi)}
                        </span>
                    ))}
                    {totalVersions === 0 && (
                        <span className="gallery-shot-meta" style={{ fontSize: 10 }}>No versions</span>
                    )}
                </div>
                {onRecook && (
                    <button
                        className="gallery-recook-btn"
                        onClick={(e) => { e.stopPropagation(); onRecook(index); }}
                        title="Regenerate this shot with current settings"
                    >
                        <RecookIcon />
                        <span className="gallery-recook-label">Re-cook</span>
                    </button>
                )}
            </div>
        </div>
    );
}

/* ─── Shot Video Card ─── */

function GalleryShotVideoCard({ shot, labelMap, onPlay }: {
    shot: ShotRow;
    labelMap: Map<string, string>;
    onPlay: (url: string, label: string) => void;
}) {
    const videoRef = shot.media?.videoRef;
    const videoVersions = shot.media?.videoVersions ?? [];
    const shotCode = labelMap.get(shot.id) || '?';
    const totalVersions = videoVersions.length || (videoRef ? 1 : 0);
    
    // Poster = approved still image (same source as canvas cards)
    const posterRef = shot.media?.imageVersions?.[getActiveImageVersionIdx(shot)];
    const stillPosterUrl = posterRef ? getCachedMediaUrl(posterRef) : (shot.imageUrl || undefined);
    
    // #59 A1: Async video resolution — same local-first path as transitions
    const [blobUrl, setBlobUrl] = useState<string | null>(null);
    const [videoPosterUrl, setVideoPosterUrl] = useState<string | null>(null);
    
    useEffect(() => {
        if (!videoRef) return;
        let cancelled = false;
        resolveClipSource({ mediaKey: videoRef }).then(url => {
            if (!cancelled && url) {
                setBlobUrl(url);
                // Extract first frame as poster if no still available
                if (!stillPosterUrl) {
                    const video = document.createElement('video');
                    video.muted = true;
                    video.preload = 'auto';
                    video.src = url;
                    video.onloadeddata = () => { video.currentTime = 0.05; };
                    video.onseeked = () => {
                        try {
                            const canvas = document.createElement('canvas');
                            canvas.width = video.videoWidth || 320;
                            canvas.height = video.videoHeight || 180;
                            const ctx = canvas.getContext('2d');
                            if (ctx) {
                                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                                if (!cancelled) setVideoPosterUrl(canvas.toDataURL('image/jpeg', 0.8));
                            }
                        } catch { /* ignore cross-origin */ }
                        video.remove();
                    };
                    video.onerror = () => video.remove();
                }
            }
        });
        return () => { cancelled = true; };
    }, [videoRef, stillPosterUrl]);
    
    const displayPoster = stillPosterUrl || videoPosterUrl;

    if (!videoRef && videoVersions.length === 0) return null;

    return (
        <div className="gallery-shot-card">
            <div
                className="gallery-shot-thumb gallery-thumb-playable"
                onClick={() => blobUrl && onPlay(blobUrl, `${shotCode} — Video`)}
            >
                {displayPoster ? (
                    <img src={displayPoster} alt={shotCode} />
                ) : (
                    <div className="gallery-shot-thumb-empty">🎥 Video</div>
                )}
                <span className="gallery-shot-number">{shotCode}</span>
                <span className="gallery-shot-video-badge">🎥</span>
                {blobUrl && (
                    <div className="gallery-play-icon" title="Play in overlay">
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="white">
                            <polygon points="6,3 20,12 6,21" />
                        </svg>
                    </div>
                )}
            </div>
            <div className="gallery-shot-info">
                <div className="gallery-shot-meta">
                    <span>{totalVersions} take{totalVersions !== 1 ? 's' : ''}</span>
                </div>
            </div>
            <div className="gallery-shot-actions">
                <div className="gallery-shot-versions">
                    {videoVersions.map((ref, vi) => (
                        <button
                            key={ref}
                            className={`gallery-version-badge gallery-version-badge--clickable${ref === videoRef ? ' active' : ''}`}
                            onClick={async (e) => {
                                e.stopPropagation();
                                const url = await resolveClipSource({ mediaKey: ref });
                                if (url) onPlay(url, `${shotCode} — ${takeDisplayLabel(vi)}`);
                            }}
                            title={`Play ${takeDisplayLabel(vi)}`}
                        >
                            {takeDisplayLabel(vi)}
                        </button>
                    ))}
                    {videoVersions.length === 0 && videoRef && (
                        <span className="gallery-version-badge active">T1</span>
                    )}
                </div>
            </div>
        </div>
    );
}

/* ─── Transition Card (#56) ─── */

function GalleryTransitionCard({ clip, displayLabel, onPlay }: {
    clip: TransitionClip;
    /** Frozen label with source-take provenance, e.g. "SC1: 1A T2→1B T3" */
    displayLabel: string;
    onPlay: (url: string, label: string) => void;
}) {
    const [blobUrl, setBlobUrl] = useState<string | null>(null);
    // Resolve poster: grab first frame from resolved blob, or show placeholder
    const [posterUrl, setPosterUrl] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        resolveClipSource({ mediaKey: clip.mediaKey }).then(url => {
            if (!cancelled && url) {
                setBlobUrl(url);
                // Extract first frame as poster
                const video = document.createElement('video');
                video.muted = true;
                video.preload = 'auto';
                video.src = url;
                video.onloadeddata = () => {
                    video.currentTime = 0.05;
                };
                video.onseeked = () => {
                    try {
                        const canvas = document.createElement('canvas');
                        canvas.width = video.videoWidth || 320;
                        canvas.height = video.videoHeight || 180;
                        const ctx = canvas.getContext('2d');
                        if (ctx) {
                            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                            if (!cancelled) setPosterUrl(canvas.toDataURL('image/jpeg', 0.8));
                        }
                    } catch { /* ignore cross-origin */ }
                    video.remove();
                };
                video.onerror = () => video.remove();
            }
        });
        return () => { cancelled = true; };
    }, [clip.mediaKey]);

    const timeAgo = formatTimeAgo(clip.generatedAt);

    return (
        <div className="gallery-transition-card">
            <div
                className="gallery-transition-preview gallery-thumb-playable"
                onClick={() => blobUrl && onPlay(blobUrl, displayLabel)}
            >
                {posterUrl ? (
                    <img src={posterUrl} alt={displayLabel} className="gallery-transition-poster" />
                ) : (
                    <div className="gallery-transition-empty">▶</div>
                )}
                <span className="gallery-transition-label-badge">{displayLabel}</span>
                {blobUrl && (
                    <div className="gallery-play-icon" title="Play in overlay">
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="white">
                            <polygon points="6,3 20,12 6,21" />
                        </svg>
                    </div>
                )}
            </div>
            <div className="gallery-transition-info">
                <div className="gallery-transition-meta">
                    <span className="gallery-transition-provider">{clip.provider}</span>
                    <span className="gallery-shot-meta-dot" />
                    <span>{clip.resolution}</span>
                    <span className="gallery-shot-meta-dot" />
                    <span>{clip.durationSec}s</span>
                </div>
                <div className="gallery-transition-time">
                    {letterToTakeDisplay(clip.takeLetter)} · {timeAgo}
                </div>
            </div>
        </div>
    );
}

/* ─── Audio Card — inline player for a single audio generation ─── */

function GalleryAudioCard({
    entry, shotLabel,
}: {
    entry: { url: string; generatedAt: number; provider?: string; type: 'vo' | 'sfx' | 'music'; recipe?: GenerationRecipe };
    shotLabel: string;
}) {
    const audioRef = useRef<HTMLAudioElement>(null);
    const [playing, setPlaying] = useState(false);

    const toggle = useCallback(() => {
        if (!audioRef.current) return;
        if (audioRef.current.paused) {
            audioRef.current.play();
            setPlaying(true);
        } else {
            audioRef.current.pause();
            setPlaying(false);
        }
    }, []);

    const typeLabel = entry.type === 'vo' ? 'Voiceover' : entry.type === 'sfx' ? 'SFX' : 'Music';
    const timeAgo = formatTimeAgo(entry.generatedAt);
    const dialoguePreview = entry.recipe?.dialogueText
        ? (entry.recipe.dialogueText.length > 60
            ? entry.recipe.dialogueText.slice(0, 60) + '...'
            : entry.recipe.dialogueText)
        : null;

    return (
        <div className="gallery-audio-card">
            <audio
                ref={audioRef}
                src={entry.url}
                onEnded={() => setPlaying(false)}
                preload="none"
            />
            <button className="gallery-audio-play" onClick={toggle} title={playing ? 'Pause' : 'Play'}>
                {playing ? <PauseIcon /> : <PlayIcon />}
            </button>
            <div className="gallery-audio-info">
                <div className="gallery-audio-label">
                    <span className="gallery-audio-type">{typeLabel}</span>
                    <span className="gallery-shot-meta-dot" />
                    <span>{shotLabel}</span>
                    {entry.provider && (
                        <>
                            <span className="gallery-shot-meta-dot" />
                            <span>{entry.provider}</span>
                        </>
                    )}
                </div>
                {dialoguePreview && (
                    <div className="gallery-audio-dialogue">{dialoguePreview}</div>
                )}
                <div className="gallery-audio-time">{timeAgo}</div>
            </div>
            {entry.recipe?.voiceId && (
                <span className="gallery-audio-voice-badge">{entry.recipe.voiceId}</span>
            )}
        </div>
    );
}

/* ─── Bible Card ─── */

function GalleryBibleCard({
    name, imageUrl, landscape, angles,
}: {
    name: string;
    imageUrl?: string;
    landscape?: boolean;
    angles?: Array<{ label: string; imageUrl?: string }>;
}) {
    return (
        <div className="gallery-bible-card">
            <div className={`gallery-bible-thumb ${landscape ? 'landscape' : ''}`}>
                {imageUrl ? (
                    <img src={imageUrl} alt={name} />
                ) : (
                    <div className="gallery-bible-thumb-empty">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.3">
                            <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                            <circle cx="8.5" cy="8.5" r="1.5" />
                            <polyline points="21 15 16 10 5 21" />
                        </svg>
                    </div>
                )}
            </div>
            <div className="gallery-bible-name">{name}</div>
            {/* Angle variant chips for locations */}
            {angles && angles.some(a => a.imageUrl) && (
                <div className="gallery-bible-angles">
                    {angles.filter(a => a.imageUrl).map((a, ai) => (
                        <div key={ai} className="gallery-angle-chip" title={a.label}>
                            <img src={a.imageUrl!} alt={a.label} />
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

/* ─── Quick-Look Preview (replaces INTERIM GalleryVideoOverlay) ───
 * Unified preview for images AND videos. Supports ← / → navigation through
 * the current asset list. ESC returns to grid (never closes Gallery — A2 rule).
 * This is the future home of the Clip Inspector (#57).
 *
 * ═══════════════════════════════════════════════════════════════════
 *  REGRESSION CHECKLIST — any overlay MUST comply:
 *  ✓ Scoped X   — close button closes THIS layer only, never the parent
 *  ✓ Scoped ESC — Escape closes THIS layer; parent only reacts when no child
 *  ✓ Arrow nav  — ← / → always navigate, even when <video controls> is focused
 *  ✓ One-layer  — backdrop click closes THIS layer, event does NOT bubble
 *                 to the Gallery overlay (stopPropagation on every handler)
 * ═══════════════════════════════════════════════════════════════════ */

function GalleryQuickLook({ assets, startIndex, onClose, onNavigate }: {
    assets: GalleryAsset[];
    startIndex: number;
    onClose: () => void;
    onNavigate: (index: number) => void;
}) {
    const [currentIdx, setCurrentIdx] = useState(startIndex);
    const videoRef = useRef<HTMLVideoElement>(null);
    const overlayRef = useRef<HTMLDivElement>(null);
    const asset = assets[currentIdx];

    const goTo = useCallback((idx: number) => {
        if (idx >= 0 && idx < assets.length) {
            setCurrentIdx(idx);
            onNavigate(idx);
        }
    }, [assets.length, onNavigate]);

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

    // Auto-play video but immediately blur it so arrow keys don't get captured
    useEffect(() => {
        if (videoRef.current) {
            videoRef.current.play().catch(() => {});
            // Blur the video so native controls don't swallow keyboard events
            videoRef.current.blur();
            // Focus the overlay container instead for keyboard capture
            overlayRef.current?.focus();
        }
    }, [currentIdx]);

    if (!asset) return null;

    const isVideo = !!asset.videoUrl;
    const hasPrev = currentIdx > 0;
    const hasNext = currentIdx < assets.length - 1;

    // Scoped close: closes only THIS overlay, not the Gallery
    const handleScopedClose = (e: React.MouseEvent) => {
        e.stopPropagation(); // prevent bubbling through portal to Gallery overlay
        onClose();
    };

    return ReactDOM.createPortal(
        <div
            ref={overlayRef}
            className="gallery-video-overlay"
            onClick={handleScopedClose}
            tabIndex={-1}
        >
            <button
                className="gallery-video-overlay-close"
                onClick={handleScopedClose}
            >
                <CloseIcon />
            </button>

            {/* ← Arrow */}
            {hasPrev && (
                <button className="gallery-ql-arrow gallery-ql-arrow--left" onClick={(e) => { e.stopPropagation(); goTo(currentIdx - 1); }}>
                    <ArrowLeftIcon />
                </button>
            )}

            {/* Content */}
            <div className="gallery-video-overlay-content" onClick={(e) => e.stopPropagation()}>
                {isVideo ? (
                    <video
                        key={asset.videoUrl}
                        ref={videoRef}
                        src={asset.videoUrl!}
                        controls
                        controlsList="nodownload"
                        autoPlay
                        loop
                        muted
                        playsInline
                        tabIndex={-1}
                        className="gallery-video-overlay-player"
                        onFocus={(e) => (e.target as HTMLVideoElement).blur()}
                    />
                ) : asset.imageUrl ? (
                    <img
                        src={asset.imageUrl}
                        alt={asset.label}
                        className="gallery-video-overlay-player"
                        style={{ objectFit: 'contain' }}
                    />
                ) : (
                    <div className="gallery-ql-empty">No preview available</div>
                )}
                <div className="gallery-video-overlay-label">
                    {asset.label}
                    <span className="gallery-ql-counter">{currentIdx + 1} / {assets.length}</span>
                </div>
            </div>

            {/* → Arrow */}
            {hasNext && (
                <button className="gallery-ql-arrow gallery-ql-arrow--right" onClick={(e) => { e.stopPropagation(); goTo(currentIdx + 1); }}>
                    <ArrowRightIcon />
                </button>
            )}
        </div>,
        document.body
    );
}

/* ─── Context Menu ─── */

function GalleryContextMenu({ x, y, asset, onClose, onRecook, onDownload, onGetInfo, onDelete }: {
    x: number; y: number;
    asset: GalleryAsset;
    onClose: () => void;
    onRecook?: (shotIndex: number) => void;
    onDownload: (asset: GalleryAsset) => void;
    onGetInfo: (asset: GalleryAsset) => void;
    onDelete: (asset: GalleryAsset) => void;
}) {
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as globalThis.Node)) onClose();
        };
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        setTimeout(() => document.addEventListener('mousedown', handler), 10);
        document.addEventListener('keydown', esc);
        return () => { document.removeEventListener('mousedown', handler); document.removeEventListener('keydown', esc); };
    }, [onClose]);

    return (
        <div ref={ref} className="gallery-ctx-menu" style={{ top: y, left: x }}>
            {(asset.imageUrl || asset.videoUrl) && (
                <button className="gallery-ctx-item" onClick={() => { onDownload(asset); onClose(); }}>
                    <DownloadIcon /> Download
                </button>
            )}
            {/* Send to Canvas — vault-to-workbench bridge (B2) */}
            {asset.imageUrl && (
                <button className="gallery-ctx-item" onClick={() => {
                    window.dispatchEvent(new CustomEvent('gallery:send-to-canvas', {
                        detail: { imageUrl: asset.imageUrl, label: asset.label, mediaKey: asset.mediaKey },
                    }));
                    onClose();
                }}>
                    <CanvasIcon /> Send to Canvas
                </button>
            )}
            {asset.kind === 'shot' && asset.shotIndex !== undefined && onRecook && (
                <button className="gallery-ctx-item" onClick={() => { onRecook(asset.shotIndex!); onClose(); }}>
                    <RecookIcon /> Re-cook
                </button>
            )}
            <button className="gallery-ctx-item" onClick={() => { onGetInfo(asset); onClose(); }}>
                <InfoIcon /> Get Info
            </button>
            <div className="gallery-ctx-sep" />
            <button className="gallery-ctx-item gallery-ctx-item--danger" onClick={() => { onDelete(asset); onClose(); }}>
                <TrashIcon /> Delete
            </button>
        </div>
    );
}

/* ─── Get Info Panel ─── */

function GalleryInfoPanel({ asset, onClose }: { asset: GalleryAsset; onClose: () => void }) {
    return ReactDOM.createPortal(
        <div className="gallery-info-overlay" onClick={onClose}>
            <div className="gallery-info-panel" onClick={(e) => e.stopPropagation()}>
                <div className="gallery-info-header">
                    <span className="gallery-info-title">Get Info</span>
                    <button className="gallery-close" onClick={onClose}><CloseIcon /></button>
                </div>
                <table className="gallery-info-table">
                    <tbody>
                        <tr><td>Name</td><td>{asset.label}</td></tr>
                        <tr><td>Type</td><td>{asset.kind}</td></tr>
                        {asset.mediaKey && <tr><td>Media Key</td><td className="gallery-info-mono">{asset.mediaKey}</td></tr>}
                        {asset.shotIndex !== undefined && <tr><td>Shot Index</td><td>{asset.shotIndex}</td></tr>}
                        {asset.sceneIndex !== undefined && <tr><td>Scene</td><td>SC{asset.sceneIndex + 1}</td></tr>}
                        {asset.createdAt && <tr><td>Created</td><td>{new Date(asset.createdAt).toLocaleString()}</td></tr>}
                    </tbody>
                </table>
                {asset.imageUrl && (
                    <div className="gallery-info-preview">
                        <img src={asset.imageUrl} alt={asset.label} />
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}

/* ─── Delete Confirmation ─── */

function GalleryDeleteConfirm({ asset, onConfirm, onCancel }: {
    asset: GalleryAsset;
    onConfirm: () => void;
    onCancel: () => void;
}) {
    return ReactDOM.createPortal(
        <div className="gallery-info-overlay" onClick={onCancel}>
            <div className="gallery-delete-panel" onClick={(e) => e.stopPropagation()}>
                <p className="gallery-delete-title">Delete &ldquo;{asset.label}&rdquo;?</p>
                <p className="gallery-delete-desc">This action cannot be undone.</p>
                <div className="gallery-delete-actions">
                    <button className="gallery-delete-btn gallery-delete-btn--cancel" onClick={onCancel}>Cancel</button>
                    <button className="gallery-delete-btn gallery-delete-btn--confirm" onClick={onConfirm}>Delete</button>
                </div>
            </div>
        </div>,
        document.body
    );
}

/* ─── Helpers ─── */

function formatTimeAgo(ts: number): string {
    if (!ts) return '';
    const now = Date.now();
    const diffMs = now - ts;
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays}d ago`;
    return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/* ─── Main Gallery ─── */

export default function ProjectGallery({ isOpen, onClose, onRecook }: ProjectGalleryProps) {
    // ── Data sources ──
    const project = useProjectStore(s => s.project);
    const projectLoading = useProjectStillLoading(); // still reading the project: wait, never "no shots yet"
    const shotRows = project?.shotRows ?? [];
    const scenes = project?.scenes ?? [];

    // ── Browse controls ──
    const [thumbSize, setThumbSize] = useState(200);
    const [groupMode, setGroupMode] = useState<GroupMode>('type');
    const [sortMode, setSortMode] = useState<SortMode>('code');

    // ── Selection ──
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const lastClickedRef = useRef<string | null>(null);

    // ── Context menu ──
    const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; asset: GalleryAsset } | null>(null);

    // ── Info panel ──
    const [infoAsset, setInfoAsset] = useState<GalleryAsset | null>(null);

    // ── Delete confirm ──
    const [deleteAsset, setDeleteAsset] = useState<GalleryAsset | null>(null);

    // ── Quick-Look preview ──
    const [previewState, setPreviewState] = useState<{ assets: GalleryAsset[]; index: number } | null>(null);

    const characters = useBibleCharacters();
    const locations = useBibleLocations();
    const objects = useBibleObjects();

    // ── Canonical label map — single source of truth for shot codes ──
    const labelMap = useMemo(() => buildShotLabelMap(shotRows, scenes), [shotRows, scenes]);

    // ── Shots with images first, then without ──
    const sortedShots = useMemo(() => {
        return [...shotRows].sort((a, b) => {
            const aHas = a.imageUrl ? 1 : 0;
            const bHas = b.imageUrl ? 1 : 0;
            if (aHas !== bHas) return bHas - aHas;
            return (a.order || 0) - (b.order || 0);
        });
    }, [shotRows]);

    // ── Collect all audio entries across all shots ──
    const allAudio = useMemo(() => {
        const entries: Array<{
            entry: { url: string; generatedAt: number; provider?: string; type: 'vo' | 'sfx' | 'music'; recipe?: GenerationRecipe };
            shotLabel: string;
            shotIndex: number;
        }> = [];
        shotRows.forEach((shot, i) => {
            const label = labelMap.get(shot.id) || `${i + 1}`;
            for (const entry of (shot.audioHistory || [])) {
                entries.push({ entry, shotLabel: label, shotIndex: i });
            }
        });
        entries.sort((a, b) => (b.entry.generatedAt || 0) - (a.entry.generatedAt || 0));
        return entries;
    }, [shotRows, labelMap]);

    // ── Shots with video (#56) ──
    const shotsWithVideo = useMemo(() => {
        return shotRows.filter(s => s.media?.videoRef || (s.media?.videoVersions && s.media.videoVersions.length > 0));
    }, [shotRows]);

    // ── Transition clips (#56) — from canonical project registry ──
    const transitionClips = useMemo(() => {
        return [...(project?.transitionClips || [])].sort((a, b) => b.generatedAt - a.generatedAt);
    }, [project?.transitionClips]);

    // ── Build flat asset list for Quick-Look navigation ──
    const allAssets = useMemo<GalleryAsset[]>(() => {
        const list: GalleryAsset[] = [];
        sortedShots.forEach((shot, idx) => {
            const code = labelMap.get(shot.id) || `${idx + 1}`;
            const activeRef = shot.media?.imageVersions?.[getActiveImageVersionIdx(shot)];
            const imgUrl = activeRef ? getCachedMediaUrl(activeRef) : null;
            list.push({
                id: `shot:${shot.id}`,
                kind: 'shot',
                label: code,
                imageUrl: imgUrl,
                shotIndex: shotRows.findIndex(s => s.id === shot.id),
                sceneIndex: shot.sceneId ? scenes.findIndex(s => s.id === shot.sceneId) : undefined,
                mediaKey: activeRef,
            });
        });
        return list;
    }, [sortedShots, labelMap, shotRows]);

    // ── Selection handlers ──
    const handleSelect = useCallback((assetId: string, e: React.MouseEvent) => {
        if (e.metaKey || e.ctrlKey) {
            setSelectedIds(prev => {
                const next = new Set(prev);
                if (next.has(assetId)) next.delete(assetId); else next.add(assetId);
                return next;
            });
        } else {
            setSelectedIds(new Set([assetId]));
        }
        lastClickedRef.current = assetId;
    }, []);

    const handleContextMenu = useCallback((e: React.MouseEvent, asset: GalleryAsset) => {
        e.preventDefault();
        e.stopPropagation();
        setCtxMenu({ x: e.clientX, y: e.clientY, asset });
    }, []);

    const handlePlayVideo = useCallback((url: string, label: string) => {
        // Find or create asset for Quick-Look
        setPreviewState({
            assets: [{ id: `play:${Date.now()}`, kind: 'video', label, videoUrl: url }],
            index: 0,
        });
    }, []);

    const handleQuickLook = useCallback((assets: GalleryAsset[], index: number) => {
        setPreviewState({ assets, index });
    }, []);

    const handleDownload = useCallback((asset: GalleryAsset) => {
        const url = asset.videoUrl || asset.imageUrl;
        if (!url) return;
        const a = document.createElement('a');
        a.href = url;
        a.download = `${asset.label.replace(/[^a-zA-Z0-9_-]/g, '_')}.${asset.videoUrl ? 'mp4' : 'png'}`;
        a.click();
    }, []);

    const handleDelete = useCallback((asset: GalleryAsset) => {
        setDeleteAsset(asset);
    }, []);

    const confirmDelete = useCallback(() => {
        // TODO: wire to project store removal per asset kind
        setDeleteAsset(null);
    }, []);

    // ── Batch download as ZIP ──
    const [downloading, setDownloading] = useState(false);
    const handleBatchDownload = useCallback(async () => {
        if (selectedIds.size === 0) return;
        setDownloading(true);
        try {
            const zip = new JSZip();
            const projectName = project?.name || 'Project';
            let fileIdx = 0;

            for (const assetId of selectedIds) {
                const asset = allAssets.find(a => a.id === assetId);
                if (!asset) continue;
                const url = asset.imageUrl || asset.videoUrl;
                if (!url) continue;

                let filename: string;
                if (asset.kind === 'shot') {
                    const ext = asset.videoUrl ? 'mp4' : 'png';
                    filename = `${projectName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${asset.label}_T1.${ext}`;
                } else if (asset.kind === 'video') {
                    filename = buildShotVideoFilename(projectName, asset.label, 1, '1080p');
                } else {
                    filename = `${asset.label.replace(/[^a-zA-Z0-9_-]/g, '_')}_${fileIdx}.${asset.videoUrl ? 'mp4' : 'png'}`;
                }

                try {
                    const resp = await fetch(url);
                    if (resp.ok) {
                        const blob = await resp.blob();
                        zip.file(filename, blob);
                    }
                } catch { /* skip failed fetches */ }
                fileIdx++;
            }

            const content = await zip.generateAsync({ type: 'blob' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(content);
            a.download = `${projectName.replace(/[^a-zA-Z0-9_-]/g, '_')}_Bin_Export.zip`;
            a.click();
            URL.revokeObjectURL(a.href);
        } catch (err) {
            console.error('[Bin] Batch download failed:', err);
        } finally {
            setDownloading(false);
        }
    }, [selectedIds, allAssets, project?.name]);

    // ── Escape to close ──
    useEffect(() => {
        if (!isOpen) return;
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (previewState) return;
                if (ctxMenu) { setCtxMenu(null); return; }
                if (selectedIds.size > 0) { setSelectedIds(new Set()); return; }
                onClose();
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [isOpen, onClose, previewState, ctxMenu, selectedIds]);

    // ── Backfill: register legacy output-video keys into transitionClips[] ──
    // Idempotent: skips keys already registered. Runs once on Gallery open.
    const backfillRan = useRef(false);
    useEffect(() => {
        if (!isOpen || !project?.id || backfillRan.current) return;
        backfillRan.current = true;
        const pid = project.id;
        const prefix = `output-video:${pid}:`;
        listKeys(prefix).then(legacyKeys => {
            if (legacyKeys.length === 0) return;
            const existing = project.transitionClips || [];
            const existingMediaKeys = new Set(existing.map(c => c.legacyMediaKey).filter(Boolean));
            const unregistered = legacyKeys.filter(k => !existingMediaKeys.has(k));
            if (unregistered.length === 0) return;
            const store = useProjectStore.getState();
            for (const key of unregistered) {
                const nodeId = key.replace(prefix, '');
                const serial = `T-${store.getNextTransitionSerial()}`;
                store.addTransitionClip({
                    id: `backfill-${nodeId}-${Date.now()}`,
                    containerSerial: serial,
                    provider: 'legacy',
                    resolution: 'unknown',
                    durationSec: 5,
                    generatedAt: Date.now(),
                    mediaKey: key, // reuse legacy key as canonical for backfilled clips
                    legacyMediaKey: key,
                    label: serial,
                    takeLetter: 'A',
                });
            }
            console.log(`[#56 backfill] Registered ${unregistered.length} legacy transition clips`);
        }).catch(err => {
            console.warn('[#56 backfill] Failed:', err);
        });
    }, [isOpen, project?.id, project?.transitionClips]);

    // ── Counts ──
    const charCount = characters.length;
    const locCount = locations.length;
    const objCount = objects.length;
    const audioCount = allAudio.length;

    if (!isOpen) return null;
    if (typeof window === 'undefined') return null;

    const projectName = project?.name || 'Untitled';

    return ReactDOM.createPortal(
        <div className="gallery-overlay" onClick={onClose}>
            <div className="gallery-container" onClick={(e) => e.stopPropagation()} style={{ '--gallery-card-size': `${thumbSize}px` } as React.CSSProperties}>
                {/* Header */}
                <div className="gallery-header">
                    <h2 className="gallery-title">
                        {projectName}
                        <span className="gallery-title-muted">Bin</span>
                    </h2>
                    <button className="gallery-close" onClick={onClose} aria-label="Close bin">
                        <CloseIcon />
                    </button>
                </div>

                {/* ── Toolbar ── */}
                <div className="gallery-toolbar">
                    <div className="gallery-toolbar-group">
                        <label className="gallery-toolbar-label">Size</label>
                        <input
                            type="range" min={100} max={300} step={10} value={thumbSize}
                            onChange={(e) => setThumbSize(Number(e.target.value))}
                            className="gallery-toolbar-slider"
                        />
                    </div>
                    <div className="gallery-toolbar-group">
                        <label className="gallery-toolbar-label">Group</label>
                        <StSelect value={groupMode} onChange={(e) => setGroupMode(e.target.value as GroupMode)}>
                            <option value="type">By Type</option>
                            <option value="scene">By Scene</option>
                        </StSelect>
                    </div>
                    <div className="gallery-toolbar-group">
                        <label className="gallery-toolbar-label">Sort</label>
                        <StSelect value={sortMode} onChange={(e) => setSortMode(e.target.value as SortMode)}>
                            <option value="code">Code</option>
                            <option value="date">Date</option>
                            <option value="type">Type</option>
                        </StSelect>
                    </div>
                    {selectedIds.size > 0 && (
                        <span className="gallery-toolbar-selection">
                            {selectedIds.size} selected
                            <button
                                className="gallery-toolbar-download"
                                onClick={handleBatchDownload}
                                disabled={downloading}
                            >
                                <DownloadIcon />
                                {downloading ? 'Zipping…' : `Download ${selectedIds.size}`}
                            </button>
                            <button className="gallery-toolbar-clear" onClick={() => setSelectedIds(new Set())}>Clear</button>
                        </span>
                    )}
                </div>

                {/* ── Shot Images ── */}
                <GallerySection
                    label="Shot Images"
                    count={shotRows.length}
                    defaultOpen={true}
                >
                    {shotRows.length > 0 ? (
                        <div className="gallery-shot-grid">
                            {sortedShots.map((shot, idx) => {
                                const originalIdx = shotRows.findIndex(s => s.id === shot.id);
                                const assetId = `shot:${shot.id}`;
                                const asset = allAssets.find(a => a.id === assetId);
                                return (
                                    <div
                                        key={shot.id}
                                        className={selectedIds.has(assetId) ? 'gallery-shot-card--selected' : ''}
                                        onClick={(e) => handleSelect(assetId, e)}
                                        onDoubleClick={() => asset && handleQuickLook(allAssets, allAssets.indexOf(asset))}
                                        onContextMenu={(e) => asset && handleContextMenu(e, asset)}
                                    >
                                        <GalleryShotCard
                                            shot={shot}
                                            index={originalIdx >= 0 ? originalIdx : idx}
                                            onRecook={onRecook}
                                            labelMap={labelMap}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="gallery-empty">{projectLoading ? <LoadingLine text="Opening your project…" /> : 'No shots in this project yet'}</div>
                    )}
                </GallerySection>

                {/* ── Shot Videos (#56) ── */}
                {shotsWithVideo.length > 0 && (
                    <GallerySection label="Shot Videos" count={shotsWithVideo.length} defaultOpen={true}>
                        <div className="gallery-shot-grid">
                            {shotsWithVideo.map((shot) => (
                                <GalleryShotVideoCard
                                    key={shot.id}
                                    shot={shot}
                                    labelMap={labelMap}
                                    onPlay={handlePlayVideo}
                                />
                            ))}
                        </div>
                    </GallerySection>
                )}

                {/* ── Transitions (#56) ── */}
                {transitionClips.length > 0 && (
                    <GallerySection label="Transitions" count={transitionClips.length} defaultOpen={true}>
                        <div className="gallery-transition-grid">
                            {transitionClips.map((clip) => (
                                <GalleryTransitionCard
                                    key={clip.id}
                                    clip={clip}
                                    displayLabel={resolveTransitionDisplayLabel(clip, shotRows, scenes)}
                                    onPlay={handlePlayVideo}
                                />
                            ))}
                        </div>
                    </GallerySection>
                )}

                {/* ── Audio ── */}
                {audioCount > 0 && (
                    <GallerySection label="Audio" count={audioCount} defaultOpen={true}>
                        <div className="gallery-audio-list">
                            {allAudio.map((item, ai) => (
                                <GalleryAudioCard
                                    key={`${item.shotIndex}-${ai}`}
                                    entry={item.entry}
                                    shotLabel={item.shotLabel}
                                />
                            ))}
                        </div>
                    </GallerySection>
                )}

                {/* ── Characters ── */}
                {charCount > 0 && (
                    <GallerySection label="Characters" count={charCount}>
                        <div className="gallery-bible-grid">
                            {characters.map((c: any) => (
                                <GalleryBibleCard
                                    key={c.id}
                                    name={c.name}
                                    imageUrl={c.imageUrl}
                                />
                            ))}
                        </div>
                    </GallerySection>
                )}

                {/* ── Locations ── */}
                {locCount > 0 && (
                    <GallerySection label="Locations" count={locCount}>
                        <div className="gallery-bible-grid">
                            {locations.map((l: any) => (
                                <GalleryBibleCard
                                    key={l.id}
                                    name={l.name}
                                    imageUrl={l.imageUrl}
                                    landscape={true}
                                    angles={l.angles}
                                />
                            ))}
                        </div>
                    </GallerySection>
                )}

                {/* ── Props / Objects ── */}
                {objCount > 0 && (
                    <GallerySection label="Props" count={objCount}>
                        <div className="gallery-bible-grid">
                            {objects.map((o: any) => (
                                <GalleryBibleCard
                                    key={o.id}
                                    name={o.name}
                                    imageUrl={o.imageUrl}
                                />
                            ))}
                        </div>
                    </GallerySection>
                )}

                {/* ── Total empty state ── */}
                {!projectLoading && shotRows.length === 0 && charCount === 0 && locCount === 0 && objCount === 0 && (
                    <div className="gallery-empty" style={{ padding: '80px 0' }}>
                        No assets generated yet. Start creating in the storyboard.
                    </div>
                )}
            </div>

            {/* Quick-Look preview */}
            {previewState && (
                <GalleryQuickLook
                    assets={previewState.assets}
                    startIndex={previewState.index}
                    onClose={() => setPreviewState(null)}
                    onNavigate={() => {}}
                />
            )}

            {/* Context menu */}
            {ctxMenu && (
                <GalleryContextMenu
                    x={ctxMenu.x}
                    y={ctxMenu.y}
                    asset={ctxMenu.asset}
                    onClose={() => setCtxMenu(null)}
                    onRecook={onRecook}
                    onDownload={handleDownload}
                    onGetInfo={(a) => setInfoAsset(a)}
                    onDelete={handleDelete}
                />
            )}

            {/* Info panel */}
            {infoAsset && (
                <GalleryInfoPanel asset={infoAsset} onClose={() => setInfoAsset(null)} />
            )}

            {/* Delete confirmation */}
            {deleteAsset && (
                <GalleryDeleteConfirm
                    asset={deleteAsset}
                    onConfirm={confirmDelete}
                    onCancel={() => setDeleteAsset(null)}
                />
            )}
        </div>,
        document.body
    );
}
