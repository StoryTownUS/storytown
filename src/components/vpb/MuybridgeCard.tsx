'use client';

import { useCloseWhenCanvasHidden } from './ltx/CanvasHost';
import React, { useState, useRef, memo, useCallback, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import type { MuybridgeState, CameraMotionType, VoiceId, EndFrameMode } from '@/lib/imageTypes';
import { LIGHTING_OPTIONS, VOICE_PRESETS } from '@/lib/imageTypes';
import type { ShotDisplayInput } from '@/lib/shot-display';
import type { ClipQualityReport } from '@/engine/muybridge-quality';
import GenerationProgress from '@/components/shared/GenerationProgress';
import { useProjectStore } from '@/stores/project-store';
import { useThumbUrl } from '@/hooks/use-media-url';
import { takeDisplayLabel, letterToTakeDisplay } from '@/lib/transition-naming';
import { StCardHead } from './card/StCard';
import { CardMedia } from './card/CardMedia';
import { askedAspect } from './card-media-shape';
import { CardZones } from './muybridge-card-zones';

import { StSelect } from '@/components/ui/select';
import { MakerSettingsFold } from './MakerSettingsRows';
import { TakeWords } from './TakeSettingsList';
import { lipsyncRunId } from '@/lib/performance-actions';
interface MuybridgeCardProps {
    shotIndex: number;
    shotLabel: string;
    /** Canonical shot code from buildShotLabelMap (1A, 2C, etc.) */
    shotCode?: string;
    approvedImageUrl: string;
    versionLetter: string;
    cssAspect: string;
    state: MuybridgeState;
    onChange: (updates: Partial<MuybridgeState>) => void;
    onGenerate: () => void;
    onRetake?: (directorNote: string) => void;
    onGenerateVoice?: () => void;
    onGenerateSfx?: () => void;
    onGenerateTalkingHead?: () => void;
    onFocus?: () => void;
    // Camera Transfer
    transferMode?: boolean;
    isTransferSource?: boolean;
    onStartTransfer?: () => void;
    onApplyTransfer?: () => void;
    onApplyTransferAll?: () => void;
    // Duplicate + Remove (Phase 7)
    onDuplicate?: () => void;
    onRemove?: () => void;
    // Performance Transfer (Phase 6)
    shot?: ShotDisplayInput;
    performanceVideo?: string;
    onPerformanceUpload?: (file: File) => void;
    onPerformanceRemove?: () => void;
    onGeneratePerfTransfer?: () => void;
    isGeneratingPerfTransfer?: boolean;
    // Drag to reorder
    draggable?: boolean;
    onDragStart?: (e: React.DragEvent) => void;
    onDragEnd?: () => void;
    onDragOver?: (e: React.DragEvent) => void;
    isDragOver?: boolean;
    // Quality gate
    qualityReport?: ClipQualityReport;
    // Chain break (frame anchoring)
    isChainBroken?: boolean;
    onToggleChainBreak?: () => void;
    // Extend clip (LTX-2.3 extend-video)
    onExtend?: () => void;
    // A8b: shotRowId for reading persistent video versions
    shotRowId?: string;
    // #65: Provider-specific clip durations from capabilities catalog
    availableDurations?: number[];
    // Phase 1: Card-structure redesign — hide pill/action/retake controls
    hideControls?: boolean;
}

// Group camera motions — used for motion label lookup
const MOTION_GROUPS: { label: string; options: { value: CameraMotionType; label: string }[] }[] = [
    {
        label: 'Static',
        options: [{ value: 'static', label: 'Static' }],
    },
    {
        label: 'Pan & Tilt',
        options: [
            { value: 'pan-left', label: 'Pan Left' },
            { value: 'pan-right', label: 'Pan Right' },
            { value: 'tilt-up', label: 'Tilt Up' },
            { value: 'tilt-down', label: 'Tilt Down' },
        ],
    },
    {
        label: 'Zoom & Dolly',
        options: [
            { value: 'zoom-in', label: 'Zoom In' },
            { value: 'zoom-out', label: 'Zoom Out' },
            { value: 'dolly-in', label: 'Dolly In' },
            { value: 'dolly-out', label: 'Dolly Out' },
        ],
    },
    {
        label: 'Dynamic',
        options: [
            { value: 'orbit-cw', label: 'Orbit CW' },
            { value: 'orbit-ccw', label: 'Orbit CCW' },
            { value: 'crane-up', label: 'Crane Up' },
            { value: 'crane-down', label: 'Crane Down' },
            { value: 'tracking', label: 'Tracking' },
        ],
    },
];

// ─── Inline SVG Icons (Lucide-style, 14×14, stroke) ───
const sz = { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const I = {
    camera:   <svg {...sz}><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>,
    text:     <svg {...sz}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>,
    volume:   <svg {...sz}><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>,
    flag:     <svg {...sz}><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>,
    settings: <svg {...sz}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>,
    bolt:     <svg {...sz}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>,
    check:    <svg {...sz}><polyline points="20 6 9 17 4 12"/></svg>,
    refresh:  <svg {...sz}><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>,
    play:     <svg {...sz}><polygon points="5 3 19 12 5 21 5 3"/></svg>,
    copy:     <svg {...sz}><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>,
    x:        <svg {...sz}><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>,
    link:     <svg {...sz}><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>,
    unlink:   <svg {...sz}><path d="M18.84 12.25l1.72-1.71a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M5.16 11.75l-1.72 1.71a5 5 0 0 0 7.07 7.07l1.72-1.71"/><line x1="8" y1="2" x2="8" y2="5"/><line x1="2" y1="8" x2="5" y2="8"/><line x1="16" y1="19" x2="16" y2="22"/><line x1="19" y1="16" x2="22" y2="16"/></svg>,
    mic:      <svg {...sz}><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/></svg>,
    music:    <svg {...sz}><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>,
    transfer: <svg {...sz}><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 2l4 5-4 5"/><path d="M20 7H9"/></svg>,
    clipbd:   <svg {...sz}><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg>,
    user:     <svg {...sz}><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>,
    masks:    <svg {...sz}><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>,
    video:    <svg {...sz}><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>,
    loader:   <svg {...sz} className="mv2-spin"><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"/><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/></svg>,
    checkCircle: <svg {...sz}><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>,
    plus:     <svg {...sz}><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>,
};

/* ═══════════════════════════════════════════════════════════════
   #61 — Muybridge Card v2
   "The card is for READING the shot; popover menus are for DIRECTING it."
   ═══════════════════════════════════════════════════════════════ */

function MuybridgeCardInner({
    shotIndex, shotLabel, shotCode, approvedImageUrl, versionLetter,
    cssAspect,
    state, onChange, onGenerate, onRetake, onGenerateVoice, onGenerateSfx, onGenerateTalkingHead, onFocus,
    transferMode, isTransferSource, onStartTransfer, onApplyTransfer, onApplyTransferAll,
    onDuplicate, onRemove,
    shot, performanceVideo, onPerformanceUpload, onPerformanceRemove, onGeneratePerfTransfer, isGeneratingPerfTransfer,
    draggable, onDragStart, onDragEnd, onDragOver, isDragOver, isChainBroken, onToggleChainBreak, onExtend, shotRowId,
    availableDurations, hideControls,
}: MuybridgeCardProps) {
    // ─── State ───
    const [openPopover, setOpenPopover] = useState<string | null>(null);
    const [showRetakeInput, setShowRetakeInput] = useState(false);
    const [headerRevealed, setHeaderRevealed] = useState(false);
    const [isVoiceLoading, setIsVoiceLoading] = useState(false);
    const [isSfxLoading, setIsSfxLoading] = useState(false);
    const [showFinetune, setShowFinetune] = useState(false);
    // GRID-GAPS: the lip-sync engine menu — every lip-sync cell onto a picture, with its ready answer from the ONE
    // sound decider (sound-cell `soundOptions`). Read when the Advanced menu opens (keys can change in between).
    const [lipsyncEngines, setLipsyncEngines] = useState<Array<{ cellId: string; words: string; ready: boolean; reason: string; proven: boolean }>>([]);
    useEffect(() => {
        if (openPopover !== 'advanced') return;
        let live = true;
        void (async () => {
            const [{ soundOptions }, { browserTruthContextNow }] = await Promise.all([import('@/lib/studio-bridge/sound-cell'), import('@/lib/studio-bridge/browser-truth')]);
            const opts = soundOptions('lipsync', { seconds: 8, onto: 'image', resolution: '720p' }, await browserTruthContextNow());
            if (live) setLipsyncEngines(opts);
        })().catch((e) => console.warn('[Muybridge] could not read the lip-sync engines', e));
        return () => { live = false; };
    }, [openPopover]);
    const audioRef = useRef<HTMLAudioElement>(null);
    const sfxAudioRef = useRef<HTMLAudioElement>(null);
    const endFrameInputRef = useRef<HTMLInputElement>(null);
    const perfVideoInputRef = useRef<HTMLInputElement>(null);
    const popoverRef = useRef<HTMLDivElement>(null);
    const cardRef = useRef<HTMLDivElement>(null);
    const portalRef = useRef<HTMLDivElement>(null);

    // Portal positioning — positions popover below card or flips above pill row
    const [portalStyle, setPortalStyle] = useState<React.CSSProperties>({});
    useLayoutEffect(() => {
        if (!openPopover || !cardRef.current) return;
        const card = cardRef.current;
        const rect = card.getBoundingClientRect();
        const pillRow = popoverRef.current;
        const pillRect = pillRow?.getBoundingClientRect();
        const viewH = window.innerHeight;
        const popoverHeight = 320; // estimated max
        const spaceBelow = viewH - rect.bottom;

        if (spaceBelow > popoverHeight || !pillRect) {
            // Open below card
            setPortalStyle({
                position: 'fixed',
                top: rect.bottom + 6,
                left: rect.left,
                width: rect.width,
                zIndex: 9999,
                maxHeight: spaceBelow - 12,
                overflowY: 'auto',
            });
        } else {
            // Flip: open above pill row
            setPortalStyle({
                position: 'fixed',
                bottom: viewH - pillRect.top + 6,
                left: rect.left,
                width: rect.width,
                zIndex: 9999,
                maxHeight: pillRect.top - 12,
                overflowY: 'auto',
            });
        }
    }, [openPopover]);

    const isGenerating = state.status === 'generating';
    const isDone = state.status === 'done';
    const hasVideo = !!state.videoUrl;

    // ─── Durable video versions from project store ───
    const shotRow = useProjectStore(s => {
        if (!shotRowId) return null;
        return s.project?.shotRows.find(r => r.id === shotRowId) ?? null;
    });
    // Poster displays a ≤320px thumbnail instead of decoding the full-res
    // original (a 2K image ≈ 16 MB decoded). approvedImageUrl stays full-res
    // in node data for generation; this only changes what the <img> shows.
    const posterThumbUrl = useThumbUrl(shotRow?.media?.imageRef);

    const videoVersions = shotRow?.media?.videoVersions ?? [];
    const videoVersionMeta = shotRow?.media?.videoVersionMeta ?? [];
    const hasMultipleVideoTakes = videoVersions.length > 1;
    const [activeVideoTakeIdx, setActiveVideoTakeIdx] = useState(-1);

    const resolveMediaUrl = useCallback(async (ref: string): Promise<string | null> => {
        try {
            const { getMedia } = await import('@/lib/media-store');
            const blob = await getMedia(ref);
            if (blob) return URL.createObjectURL(blob);
        } catch { /* ignore */ }
        return null;
    }, []);

    const [, setOverrideVideoUrl] = useState<string | null>(null);
    const handleSwitchVideoTake = useCallback(async (idx: number) => {
        setActiveVideoTakeIdx(idx);
        if (idx === -1 || idx === videoVersions.length - 1) {
            setOverrideVideoUrl(null);
        } else {
            const ref = videoVersions[idx];
            if (ref) {
                const url = await resolveMediaUrl(ref);
                setOverrideVideoUrl(url);
            }
        }
    }, [videoVersions, resolveMediaUrl]);

    // ─── Transfer click handler ───
    const handleCardClick = () => {
        if (transferMode && !isTransferSource && onApplyTransfer) {
            onApplyTransfer();
        }
    };

    // ─── Close popover on ESC or click-outside (pill row + portal) ───
    const closePopover = useCallback(() => setOpenPopover(null), []);
    useCloseWhenCanvasHidden(!!openPopover, closePopover);
    useEffect(() => {
        if (!openPopover) return;
        const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closePopover(); };
        const handleClick = (e: MouseEvent) => {
            const target = e.target as Node;
            // Keep open if click is inside pill row or inside portal
            if (popoverRef.current?.contains(target)) return;
            if (portalRef.current?.contains(target)) return;
            closePopover();
        };
        document.addEventListener('keydown', handleKey);
        const timeout = setTimeout(() => document.addEventListener('mousedown', handleClick), 10);
        return () => {
            document.removeEventListener('keydown', handleKey);
            document.removeEventListener('mousedown', handleClick);
            clearTimeout(timeout);
        };
    }, [openPopover, closePopover]);

    // ─── Derived state ───
    const activeTakeIdx = activeVideoTakeIdx === -1 ? videoVersionMeta.length - 1 : activeVideoTakeIdx;
    const takeLabel = hasMultipleVideoTakes
        ? takeDisplayLabel(activeTakeIdx)
        : (versionLetter ? letterToTakeDisplay(versionLetter) : takeDisplayLabel(0));
    const isMotion = hasVideo || isDone;
    const typeTag = isMotion ? 'MOTION' : 'STILL';
    const motionLabel = MOTION_GROUPS.flatMap(g => g.options).find(o => o.value === state.cameraMotion)?.label || 'Static';

    // Status dot
    const dotStatus = state.status === 'generating' ? 'generating'
        : state.status === 'error' ? 'error'
        : (isDone && hasVideo) ? 'ready'
        : 'idle';

    // Facts string (hidden for stills)
    const factsStr = isMotion ? `${state.duration}s · 1080p` : '';

    // Pill lit states — lights orange when content exists
    const textLit = !!(state.actorNotes.trim() || state.dialogue.trim());
    const audioLit = !!(state.sfxPrompt.trim() || state.sfxUrl);
    const endFrameLit = state.endFrameMode !== 'none';
    const advancedLit = state.cameraNoise > 0 || !!state.seed || !!performanceVideo;

    // Card classes
    const cardClasses = [
        'mv2-card vpb-shot-card vpb-shot-approved',
        dotStatus === 'ready' ? 'mv2-card--done' : '',
        dotStatus === 'generating' ? 'mv2-card--generating' : '',
        dotStatus === 'error' ? 'mv2-card--error' : '',
        state.bypassed ? 'mv2-card--bypassed' : '',
        isDragOver ? 'muybridge-drag-over' : '',
        isTransferSource ? 'muybridge-card--transfer-source' : '',
        transferMode && !isTransferSource ? 'muybridge-card--transfer-target' : '',
        hideControls ? 'mv2-card--hide-controls' : '',
    ].filter(Boolean).join(' ');

    const togglePopover = (id: string) => setOpenPopover(prev => prev === id ? null : id);

    return (
        <div
            ref={cardRef}
            className={cardClasses}
            draggable={draggable && !transferMode}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onDragOver={onDragOver}
            onClick={handleCardClick}
            style={{ '--card-i': shotIndex } as React.CSSProperties}
        >
            {/* ═══ HEADER ═══ */}
            <StCardHead
                className={`mv2-header${headerRevealed ? ' mv2-header--revealed' : ''}`}
                onClick={() => setHeaderRevealed(!headerRevealed)}
            >
                <span className="mv2-shot-code" title={shotLabel}>{shotCode || shotLabel}</span>
                <span className="mv2-take-chip">{takeLabel}</span>
                <span className="mv2-type-tag">{typeTag}</span>

                {/* Hover-reveal: facts + action buttons */}
                <div className="mv2-hover-group">
                    {factsStr && <span className="mv2-facts">{factsStr}</span>}
                    {onToggleChainBreak && (
                        <button
                            className="mv2-action-btn"
                            onClick={(e) => { e.stopPropagation(); onToggleChainBreak(); }}
                            title={isChainBroken ? 'Chain broken — click to reconnect' : 'Chain linked — click to break'}
                        >
                            {isChainBroken ? I.unlink : I.link}
                        </button>
                    )}
                    {hasVideo && (
                        <button
                            className="mv2-action-btn"
                            onClick={(e) => { e.stopPropagation(); onFocus?.(); }}
                            title="Play in overlay"
                        >
                            {I.play}
                        </button>
                    )}
                    {onDuplicate && (
                        <button
                            className="mv2-action-btn"
                            onClick={(e) => { e.stopPropagation(); onDuplicate(); }}
                            title="Duplicate clip"
                        >
                            {I.copy}
                        </button>
                    )}
                    {onRemove && (
                        <button
                            className="mv2-action-btn mv2-action-btn--remove"
                            onClick={(e) => { e.stopPropagation(); onRemove(); }}
                            title="Remove clip"
                        >
                            {I.x}
                        </button>
                    )}
                </div>

                {/* Status dot — always visible */}
                <div className={`mv2-status-dot mv2-status-dot--${dotStatus}`} />
            </StCardHead>

            {/* ═══ POSTER ═══ */}
            {/* ONE CARD (owner GO 2026-11-13): the poster is the ONE frame (CardMedia) — it wears the picture's REAL
                shape (measured on load), the project's shape only until then; never cropped. */}
            <CardMedia
                className="mv2-poster"
                kind="image"
                src={posterThumbUrl || approvedImageUrl || undefined}
                shapeKey={shotRow?.media?.imageRef || undefined}
                asked={askedAspect(cssAspect)}
                alt={`Shot ${shotLabel}`}
                style={{ '--shot-aspect': cssAspect } as React.CSSProperties}
                onDoubleClick={(e) => { e.stopPropagation(); onFocus?.(); }}
            >
                {/* t_b69416f6 — MOVE in the centre, CABLE on the sides, OVER THE PICTURE
                    ONLY (this poster box). The CARD FRAME — the header strip above and the
                    pill row / popovers below — is untouched: no zone reaches it. Buttons
                    that live INSIDE this picture (the take chips) keep `nodrag` and ride
                    above the zones (z 10 vs the zones' z 3). */}
                <CardZones />
                {hasVideo && <div className="mv2-play-circle">{I.play}</div>}
                <span className="mv2-slate">
                    {isMotion ? (state.lastVideoProvider || 'Veo') : `still · ${takeLabel}`}
                </span>
                {hasMultipleVideoTakes && (
                    <div className="mv2-poster-takes">
                        {videoVersionMeta.map((meta, i) => (
                            <button
                                key={meta.ref}
                                className={`mv2-poster-take nodrag${(activeVideoTakeIdx === i || (activeVideoTakeIdx === -1 && i === videoVersionMeta.length - 1)) ? ' mv2-poster-take--active' : ''}`}
                                onClick={(e) => { e.stopPropagation(); handleSwitchVideoTake(i); }}
                                title={meta.label || `Take ${takeDisplayLabel(i)}`}
                            >
                                {takeDisplayLabel(i)}
                            </button>
                        ))}
                        <button
                            className="mv2-poster-take mv2-poster-take--retake nodrag"
                            onClick={(e) => { e.stopPropagation(); setShowRetakeInput(true); }}
                            title="New take"
                        >
                            +
                        </button>
                    </div>
                )}
                {isGenerating && (
                    <div className="mv2-gen-overlay">
                        <GenerationProgress
                            status="running"
                            targetId={shotRowId}
                            startedAt={state.generationStartedAt}
                            accentColor="#5eead4"
                            size="compact"
                        />
                    </div>
                )}
                {state.status === 'error' && state.errorMessage && (
                    <div className="mv2-gen-overlay">
                        <GenerationProgress
                            status="failed"
                            targetId={shotRowId}
                            statusText="Generation failed"
                            error={state.errorMessage}
                            onRetry={onGenerate}
                            accentColor="#ef4444"
                            size="compact"
                        />
                    </div>
                )}
            </CardMedia>

            {/* ═══ PILL ROW + POPOVERS ═══ */}
            <div className="mv2-pills mv2-popover-anchor" ref={popoverRef}>
                <button
                    className={`mv2-pill mv2-pill--wide${openPopover === 'motion' ? ' mv2-pill--active' : ''}`}
                    onClick={(e) => { e.stopPropagation(); togglePopover('motion'); }}
                >
                    {I.camera} {motionLabel}{state.duration ? ` · ${state.duration}s` : ''}
                </button>
                <button
                    className={`mv2-pill${textLit ? ' mv2-pill--lit' : ''}${openPopover === 'text' ? ' mv2-pill--active' : ''}`}
                    onClick={(e) => { e.stopPropagation(); togglePopover('text'); }}
                >
                    {I.text}
                </button>
                <button
                    className={`mv2-pill${audioLit ? ' mv2-pill--lit' : ''}${openPopover === 'audio' ? ' mv2-pill--active' : ''}`}
                    onClick={(e) => { e.stopPropagation(); togglePopover('audio'); }}
                >
                    {I.volume}
                </button>
                <button
                    className={`mv2-pill${endFrameLit ? ' mv2-pill--lit' : ''}${openPopover === 'endframe' ? ' mv2-pill--active' : ''}`}
                    onClick={(e) => { e.stopPropagation(); togglePopover('endframe'); }}
                >
                    {I.flag}
                </button>
                <button
                    className={`mv2-pill${advancedLit ? ' mv2-pill--lit' : ''}${openPopover === 'advanced' ? ' mv2-pill--active' : ''}`}
                    onClick={(e) => { e.stopPropagation(); togglePopover('advanced'); }}
                >
                    {I.settings}
                </button>
            </div>

            {/* ─── POPOVER PORTAL — renders outside card to never cover Generate ─── */}
            {openPopover && typeof document !== 'undefined' && createPortal(
                <div
                    ref={portalRef}
                    className="mv2-popover mv2-popover--portal"
                    style={portalStyle}
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* ─── MOTION POPOVER ─── */}
                    {openPopover === 'motion' && (
                        <>
                            <p className="mv2-popover-label">Camera Movement</p>
                            <div className="mv2-chip-grid">
                                <button className={`mv2-chip${state.cameraMotion === 'static' ? ' mv2-chip--active' : ''}`} onClick={() => onChange({ cameraMotion: 'static' })}>Static</button>
                                <span />
                                {MOTION_GROUPS.map(g => (
                                    <React.Fragment key={g.label}>
                                        <p className="mv2-popover-group-label">{g.label.toUpperCase()}</p>
                                        {g.options.map(o => (
                                            <button key={o.value} className={`mv2-chip${state.cameraMotion === o.value ? ' mv2-chip--active' : ''}`} onClick={() => onChange({ cameraMotion: o.value as CameraMotionType })}>{o.label}</button>
                                        ))}
                                    </React.Fragment>
                                ))}
                            </div>
                            <div className="mv2-duration-section">
                                <div className="mv2-duration-header">
                                    <span className="mv2-popover-label" style={{ margin: 0 }}>DURATION</span>
                                    <span className="mv2-duration-value">{state.duration}s</span>
                                </div>
                                {/* #65: Manifest-driven slider — reads from provider catalog durations */}
                                {(() => {
                                    const durOpts = (availableDurations ?? [5]).map(d => ({ value: d, label: `${d}s` }));
                                    return (
                                        <div className="mv2-duration-slider-row">
                                            <input
                                                type="range"
                                                className="mv2-duration-range"
                                                min={0}
                                                max={durOpts.length - 1}
                                                step={1}
                                                value={Math.max(0, durOpts.findIndex(o => o.value === state.duration))}
                                                onChange={(e) => {
                                                    const idx = Number(e.target.value);
                                                    const opt = durOpts[idx];
                                                    if (opt) onChange({ duration: opt.value as any });
                                                }}
                                            />
                                            <div className="mv2-duration-labels">
                                                {durOpts.map(opt => (
                                                    <span
                                                        key={opt.value}
                                                        className={`mv2-duration-label${state.duration === opt.value ? ' mv2-duration-label--active' : ''}`}
                                                        onClick={() => onChange({ duration: opt.value as any })}
                                                    >
                                                        {opt.label}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    );
                                })()}
                            </div>
                            <div className="mv2-finetune" onClick={() => setShowFinetune(!showFinetune)}>
                                <span className="mv2-finetune-label">{showFinetune ? '▾' : '▸'} Fine-tune (intensity)</span>
                                <span className="mv2-finetune-value">{state.motionIntensity}</span>
                            </div>
                            {showFinetune && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px' }}>
                                    <input type="range" min={1} max={10} value={state.motionIntensity} onChange={(e) => onChange({ motionIntensity: Number(e.target.value) })} style={{ flex: 1, height: '3px' }} />
                                    <span style={{ fontSize: '10px', color: 'var(--mbx-text-sec)', minWidth: '18px' }}>{state.motionIntensity}</span>
                                </div>
                            )}
                        </>
                    )}

                    {/* ─── TEXT POPOVER ─── */}
                    {openPopover === 'text' && (
                        <>
                            <p className="mv2-popover-label">Actor Direction</p>
                            <textarea className="mv2-field" placeholder="e.g. She turns toward camera, expression shifts to surprise" value={state.actorNotes} onChange={(e) => onChange({ actorNotes: e.target.value })} rows={2} />
                            <p className="mv2-popover-label">Dialogue (TTS)</p>
                            <textarea className="mv2-field" placeholder={"e.g. 'I never thought I'd see you again.'"} value={state.dialogue} onChange={(e) => onChange({ dialogue: e.target.value })} rows={2} />
                            {state.dialogue.trim() && (
                                <div style={{ display: 'flex', gap: '4px', marginBottom: '10px' }}>
                                    <StSelect style={{ flex: 1, marginBottom: 0 }} value={state.voiceId || 'nova'} onChange={(e) => onChange({ voiceId: e.target.value as VoiceId })}>
                                        {VOICE_PRESETS.map(v => (<option key={v.value} value={v.value}>{v.label} — {v.description}</option>))}
                                    </StSelect>
                                    <button className="mv2-retake-go" onClick={async () => { setIsVoiceLoading(true); await onGenerateVoice?.(); setIsVoiceLoading(false); }} disabled={isVoiceLoading} title="Generate voice" style={{ fontSize: '11px', padding: '4px 8px' }}>
                                        {isVoiceLoading ? I.loader : I.mic}
                                    </button>
                                </div>
                            )}
                            {state.audioUrl && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '10px' }}>
                                    <audio ref={audioRef} src={state.audioUrl} />
                                    <button className="mv2-action-btn" onClick={() => { if (audioRef.current) { audioRef.current.paused ? audioRef.current.play() : audioRef.current.pause(); } }}>{I.play}</button>
                                    <span style={{ fontSize: '11px', color: 'var(--mbx-text-sec)', flex: 1 }}>{VOICE_PRESETS.find(v => v.value === (state.voiceId || 'nova'))?.label || 'Nova'}</span>
                                    <button className="mv2-action-btn mv2-action-btn--remove" onClick={() => onChange({ audioUrl: null })} title="Remove" style={{ width: '20px', height: '20px', fontSize: '10px' }}>{I.x}</button>
                                </div>
                            )}
                            <p className="mv2-popover-label">Motion Prompt <span style={{ color: 'var(--mbx-text-muted)' }}>— compiled · tap to override</span></p>
                            <div className="mv2-field mv2-field--compiled">
                                {`${motionLabel} camera, ${state.actorNotes || 'subject centered'}${state.dialogue ? `, dialogue: "${state.dialogue.slice(0, 40)}…"` : ''}`}
                            </div>
                        </>
                    )}

                    {/* ─── AUDIO POPOVER ─── */}
                    {openPopover === 'audio' && (
                        <>
                            <p className="mv2-popover-label">SFX / Ambient</p>
                            <input className="mv2-field" type="text" placeholder="city traffic, birds chirping, gentle wind..." value={state.sfxPrompt} onChange={(e) => onChange({ sfxPrompt: e.target.value })} style={{ marginBottom: '6px' }} />
                            {state.sfxPrompt.trim() && (
                                <button className="mv2-btn mv2-btn--generate" style={{ marginBottom: '8px', padding: '6px 0' }} onClick={async () => { setIsSfxLoading(true); await onGenerateSfx?.(); setIsSfxLoading(false); }} disabled={isSfxLoading}>
                                    {isSfxLoading ? I.loader : <>{I.music} Generate SFX</>}
                                </button>
                            )}
                            {state.sfxUrl && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <audio ref={sfxAudioRef} src={state.sfxUrl} />
                                    <button className="mv2-action-btn" onClick={() => { if (sfxAudioRef.current) { sfxAudioRef.current.paused ? sfxAudioRef.current.play() : sfxAudioRef.current.pause(); } }}>{I.play}</button>
                                    <span style={{ fontSize: '11px', color: 'var(--mbx-text-sec)', flex: 1 }}>SFX</span>
                                    <button className="mv2-action-btn mv2-action-btn--remove" onClick={() => onChange({ sfxUrl: null })} title="Remove SFX" style={{ width: '20px', height: '20px', fontSize: '10px' }}>{I.x}</button>
                                </div>
                            )}
                        </>
                    )}

                    {/* ─── END-FRAME POPOVER ─── */}
                    {openPopover === 'endframe' && (
                        <>
                            <p className="mv2-popover-label">End Frame</p>
                            <div className="mv2-chip-grid">
                                {(['none', 'upload', 'generate', 'mirror'] as EndFrameMode[]).map(mode => (
                                    <button key={mode} className={`mv2-chip${state.endFrameMode === mode ? ' mv2-chip--active' : ''}`} onClick={() => {
                                        onChange({ endFrameMode: mode });
                                        if (mode === 'mirror') onChange({ endFrameMode: mode, endFrameUrl: approvedImageUrl + '#mirror' });
                                        if (mode === 'none') onChange({ endFrameMode: mode, endFrameUrl: null });
                                    }}>
                                        {mode === 'none' ? 'None' : mode === 'upload' ? 'Upload' : mode === 'generate' ? 'AI Gen' : 'Mirror'}
                                    </button>
                                ))}
                            </div>
                            {state.endFrameMode === 'upload' && (
                                <div style={{ marginTop: '8px', display: 'flex', gap: '4px', alignItems: 'center' }}>
                                    <input ref={endFrameInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) { const r = new FileReader(); r.onload = () => onChange({ endFrameUrl: r.result as string }); r.readAsDataURL(f); } }} />
                                    <button className="mv2-btn mv2-btn--sm" onClick={() => endFrameInputRef.current?.click()}>{state.endFrameUrl ? 'Replace' : 'Choose image'}</button>
                                    {state.endFrameUrl && <button className="mv2-action-btn mv2-action-btn--remove" onClick={() => onChange({ endFrameUrl: null })} style={{ width: '20px', height: '20px', fontSize: '10px' }}>{I.x}</button>}
                                </div>
                            )}
                            {state.endFrameMode === 'generate' && (
                                <input className="mv2-field" type="text" placeholder="Describe the end frame..." value={state.endFramePrompt} onChange={(e) => onChange({ endFramePrompt: e.target.value })} style={{ marginTop: '8px' }} />
                            )}
                            {state.endFrameMode !== 'none' && state.endFrameUrl && (
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '8px' }}>
                                    <div style={{ flex: 1, textAlign: 'center' }}>
                                        <CardMedia kind="image" src={approvedImageUrl || undefined} alt="Start" style={{ borderRadius: '4px', height: '60px' }} />
                                        <span style={{ fontSize: '9px', color: 'var(--mbx-text-muted)' }}>Start</span>
                                    </div>
                                    <span style={{ color: 'var(--mbx-text-muted)' }}>→</span>
                                    <div style={{ flex: 1, textAlign: 'center' }}>
                                        <CardMedia kind="image" src={state.endFrameUrl.replace('#mirror', '')} alt="End" style={{ borderRadius: '4px', height: '60px', ...(state.endFrameMode === 'mirror' ? { transform: 'scaleX(-1)' } : {}) }} />
                                        <span style={{ fontSize: '9px', color: 'var(--mbx-text-muted)' }}>End</span>
                                    </div>
                                </div>
                            )}
                        </>
                    )}

                    {/* ─── ADVANCED POPOVER ─── */}
                    {openPopover === 'advanced' && (
                        <>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                                <span className="mv2-popover-label" style={{ margin: 0 }}>Lighting</span>
                                <span style={{ fontSize: '11px', color: 'var(--mbx-text-sec)' }}>
                                    {LIGHTING_OPTIONS.find(o => o.value === state.lighting)?.label || state.lighting}
                                    <span style={{ fontSize: '9px', opacity: 0.5, marginLeft: '4px' }}>(scene)</span>
                                </span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                                <span className="mv2-popover-label" style={{ margin: 0, minWidth: '60px' }}>Handheld</span>
                                <input type="range" min={0} max={10} step={1} value={Math.round(state.cameraNoise * 100)} onChange={(e) => onChange({ cameraNoise: Number(e.target.value) / 100 })} style={{ flex: 1, height: '3px' }} />
                                <span style={{ fontSize: '10px', color: 'var(--mbx-text-sec)', minWidth: '28px' }}>{Math.round(state.cameraNoise * 100)}%</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                                <span className="mv2-popover-label" style={{ margin: 0, minWidth: '60px' }}>Seed</span>
                                <input type="number" className="mv2-field" placeholder="Random" value={state.seed ?? ''} onChange={(e) => onChange({ seed: e.target.value ? Number(e.target.value) : undefined })} style={{ maxWidth: '80px', textAlign: 'right', marginBottom: 0 }} />
                            </div>
                            <div style={{ height: '1px', background: 'var(--mbx-hairline)', margin: '8px 0' }} />
                            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                <button className={`mv2-btn mv2-btn--sm${isTransferSource ? ' mv2-btn--generate' : ''}`} onClick={onStartTransfer} title={isTransferSource ? 'Cancel transfer' : 'Copy motion settings'}>
                                    {I.transfer} {isTransferSource ? 'Cancel' : 'Transfer'}
                                </button>
                                {isTransferSource && (
                                    <button className="mv2-btn mv2-btn--sm mv2-btn--generate" onClick={onApplyTransferAll} title="Apply to all">{I.clipbd} Apply All</button>
                                )}
                                <StSelect style={{ marginBottom: 0, maxWidth: '180px' }} aria-label="Lip-sync engine" title="Lip-sync engine — the card names it and its price before the run"
                                    value={state.lipsyncEngine ?? ''} onChange={(e) => onChange({ lipsyncEngine: e.target.value || undefined })}>
                                    <option value="">Lip-sync: best available</option>
                                    {lipsyncEngines.map((o) => (
                                        <option key={o.cellId} value={o.cellId} disabled={!o.ready}>{o.words}{o.ready ? (o.proven ? '' : ' — not yet test-run on StoryTown') : ` — ${o.reason}`}</option>
                                    ))}
                                </StSelect>
                                <button className="mv2-btn mv2-btn--sm" disabled={!state.audioUrl || state.talkingHeadStatus === 'generating'} onClick={onGenerateTalkingHead} title={!state.audioUrl ? 'Generate voice first' : 'Lip-sync'}>
                                    {state.talkingHeadStatus === 'generating' ? I.loader : state.talkingHeadStatus === 'done' ? I.checkCircle : I.user} Talking Head
                                </button>
                            </div>
                            {/* GPU lip-sync (maker-length-builds 7c): the recipe's maker settings (same rows + saved choices, by
                                this shot's id) and, after a run, the words + settings that really ran. */}
                            {shotRowId && state.lipsyncEngine?.startsWith('comfyui|') && (
                                <MakerSettingsFold recipe={state.lipsyncEngine.split('|')[1]} target={{ runId: lipsyncRunId(shotRowId) }} heading="Lip-sync settings (your GPU)" />
                            )}
                            {state.talkingHeadWords && <TakeWords settings={state.talkingHeadWords} />}
                            {shot?.performanceRequired && (
                                <>
                                    <div style={{ height: '1px', background: 'rgba(200,120,255,0.15)', margin: '8px 0' }} />
                                    <p className="mv2-popover-label" style={{ color: '#c878ff' }}>{I.masks} Performance Transfer</p>
                                    <input ref={perfVideoInputRef} type="file" accept="video/*" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f && onPerformanceUpload) onPerformanceUpload(f); }} />
                                    {performanceVideo ? (
                                        <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                            <button className="mv2-btn mv2-btn--sm" onClick={() => perfVideoInputRef.current?.click()}>Replace</button>
                                            <button className="mv2-action-btn mv2-action-btn--remove" onClick={onPerformanceRemove} style={{ width: '20px', height: '20px', fontSize: '10px' }}>{I.x}</button>
                                            <button className="mv2-btn mv2-btn--sm mv2-btn--generate" onClick={onGeneratePerfTransfer} disabled={isGeneratingPerfTransfer}>{isGeneratingPerfTransfer ? I.loader : I.masks} Generate</button>
                                        </div>
                                    ) : (
                                        <button className="mv2-btn mv2-btn--generate" onClick={() => perfVideoInputRef.current?.click()} style={{ padding: '6px 0' }}>{I.video} Upload Acting Reference</button>
                                    )}
                                </>
                            )}
                        </>
                    )}
                </div>,
                document.body
            )}


            {/* ═══ ACTION ROW ═══ */}
            <div className="mv2-actions">
                {!isDone && !isGenerating && (
                    <button className="mv2-btn mv2-btn--generate" onClick={onGenerate}>{I.bolt} Generate motion</button>
                )}
                {isGenerating && (
                    <button className="mv2-btn" disabled><div className="vpb-spinner-sm" /> Generating...</button>
                )}
                {isDone && hasVideo && (
                    <>
                        <span className="mv2-btn mv2-btn--ready">{I.check} Motion ready</span>
                        {onExtend && <button className="mv2-btn mv2-btn--sm" onClick={() => onExtend()} title="Extend +3s">+3s</button>}
                        <button className="mv2-btn mv2-btn--sm" onClick={() => setShowRetakeInput(!showRetakeInput)}>{I.refresh} Retake</button>
                    </>
                )}
            </div>

            {/* Retake input */}
            {showRetakeInput && isDone && (
                <div className="mv2-retake-row">
                    <input className="mv2-retake-input" type="text" placeholder="Director's note: slower camera, more dramatic..." value={state.retakeNote} onChange={(e) => onChange({ retakeNote: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && state.retakeNote.trim()) { onRetake?.(state.retakeNote); setShowRetakeInput(false); } }} />
                    <button className="mv2-retake-go" disabled={!state.retakeNote.trim()} onClick={() => { if (state.retakeNote.trim()) { onRetake?.(state.retakeNote); setShowRetakeInput(false); } }}>{I.bolt}</button>
                </div>
            )}

            {state.status === 'error' && (
                <div className="vpb-shot-error" style={{ fontSize: '10px', padding: '4px 8px' }}>{state.errorMessage}</div>
            )}
        </div>
    );
}

export default memo(MuybridgeCardInner, (prev, next) => {
    return (
        prev.shotIndex === next.shotIndex &&
        prev.approvedImageUrl === next.approvedImageUrl &&
        prev.state === next.state &&
        prev.cssAspect === next.cssAspect &&
        prev.transferMode === next.transferMode &&
        prev.isTransferSource === next.isTransferSource &&
        prev.isDragOver === next.isDragOver &&
        prev.isChainBroken === next.isChainBroken &&
        prev.performanceVideo === next.performanceVideo &&
        prev.isGeneratingPerfTransfer === next.isGeneratingPerfTransfer &&
        prev.shotLabel === next.shotLabel &&
        prev.shotCode === next.shotCode &&
        prev.qualityReport === next.qualityReport
    );
});
