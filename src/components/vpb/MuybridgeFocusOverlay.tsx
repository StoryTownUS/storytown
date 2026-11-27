'use client';

import { useCloseWhenCanvasHidden } from './ltx/CanvasHost';
import { useEffect, useRef, useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MuybridgeState, CameraMotionType } from '@/lib/imageTypes';
import GenerationProgress from '@/components/shared/GenerationProgress';
import { resolveClipSource } from '@/lib/clip-source';
import { useProjectStore } from '@/stores/project-store';
import { takeDisplayLabel, letterToTakeDisplay, buildShotVideoFilename } from '@/lib/transition-naming';
import { appToast } from '@/hooks/use-app-toast';
import { digitalSourceForMediaKey, saveExport } from '@/lib/authorship/app/export-door';

import { StSelect } from '@/components/ui/select';
/** Referentially-stable empty array — prevents Zustand selector infinite-loop
 *  (returning a new `[]` on each call makes useSyncExternalStore re-render forever). */
const EMPTY_VIDEO_VERSIONS: string[] = [];

/* ─── Resolve the correct portal target: fullscreen element or document.body ─── */
function usePortalTarget(): Element {
    const [target, setTarget] = useState<Element>(() =>
        (typeof document !== 'undefined' ? (document.fullscreenElement ?? document.body) : null) as Element
    );
    useEffect(() => {
        const update = () => setTarget(document.fullscreenElement ?? document.body);
        document.addEventListener('fullscreenchange', update);
        update();
        return () => document.removeEventListener('fullscreenchange', update);
    }, []);
    return target ?? document.body;
}

/* ─── Camera motion dropdown groups ─── */
const MOTION_GROUPS: { label: string; options: { value: CameraMotionType; label: string }[] }[] = [
    {
        label: 'Static',
        options: [{ value: 'static', label: 'Static (no movement)' }],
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
            { value: 'tracking', label: 'Tracking Shot' },
        ],
    },
];

interface MuybridgeFocusOverlayProps {
    shotIndex: number;
    shotLabel: string;
    shotCode?: string;
    approvedImageUrl: string;
    versionLetter: string;
    /** #58: Stable identity for durable key resolution */
    shotRowId?: string;
    state: MuybridgeState;
    onChange: (updates: Partial<MuybridgeState>) => void;
    onGenerate: () => void;
    onRetake?: (directorNote: string) => void;
    onGenerateVoice?: () => void;
    onGenerateSfx?: () => void;
    // #65: Provider-specific clip durations from capabilities catalog
    availableDurations?: number[];
    onClose: () => void;
}

export default function MuybridgeFocusOverlay({ shotLabel, shotCode, approvedImageUrl, versionLetter,
    shotRowId, state, onChange, onGenerate, onRetake,
    availableDurations, onClose,
}: MuybridgeFocusOverlayProps) {
    const overlayRef = useRef<HTMLDivElement>(null);
    useCloseWhenCanvasHidden(true, onClose);
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [showRetakeInput, setShowRetakeInput] = useState(false);
    const [showClipDropdown, setShowClipDropdown] = useState(false);
    const portalTarget = usePortalTarget();

    const isGenerating = state.status === 'generating';
    const isDone = state.status === 'done';
    const clipTakeLabel = state.clipHistory.length > 0
        ? takeDisplayLabel(state.activeClip >= 0 ? state.activeClip : state.clipHistory.length - 1)
        : '';

    /* ─── Durable video versions from project store ─── */
    const videoVersions = useProjectStore(s => {
        if (!shotRowId) return EMPTY_VIDEO_VERSIONS;
        const row = s.project?.shotRows.find((r: { id: string }) => r.id === shotRowId);
        return row?.media?.videoVersions ?? EMPTY_VIDEO_VERSIONS;
    });
    const hasMultipleVideoTakes = videoVersions.length > 1;
    const [activeVideoTakeIdx, setActiveVideoTakeIdx] = useState(-1);

    const handleSwitchVideoTake = useCallback(async (idx: number) => {
        setActiveVideoTakeIdx(idx);
        const ref = videoVersions[idx];
        if (ref) {
            const url = await resolveClipSource({ mediaKey: ref });
            if (url) {
                setResolvedUrl(url);
                setShowClipDropdown(false);
            }
        }
    }, [videoVersions]);

    /* ─── #58: Resolve video from durable key, not session blob ─── */
    const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
    const [resolving, setResolving] = useState(false);

    // Authorship 5b: export door — notice + Content Credentials. The active clip's mediaKey
    // mirrors the resolve effect below (clipHistory[activeIdx].mediaKey, else videoRef); when
    // neither exists this clip still finished generating HERE, so it's stamped AI-made.
    const handleDownload = useCallback(async () => {
        const url = resolvedUrl || state.videoUrl;
        if (!url) return;
        try {
            const res = await fetch(url);
            if (!res.ok) throw new Error(`could not read the clip (${res.status})`);
            const blob = await res.blob();
            const project = useProjectStore.getState().project;
            const projectName = project?.name || 'Project';
            const code = shotCode || shotLabel || 'shot';
            const activeIdx = state.activeClip >= 0 ? state.activeClip : Math.max(0, state.clipHistory.length - 1);
            const fileName = buildShotVideoFilename(projectName, code, activeIdx + 1, '1080p');
            const shotRow = shotRowId ? project?.shotRows.find((r: { id: string }) => r.id === shotRowId) : undefined;
            const mediaKey = state.clipHistory[activeIdx]?.mediaKey || shotRow?.media?.videoRef;
            // Made by Motion here → AI-made unless its Bin item says more precisely (review fix, Axon).
            await saveExport(blob, fileName, { mediaKey: mediaKey ?? null, digitalSource: digitalSourceForMediaKey(mediaKey) ?? 'trainedAlgorithmicMedia' });
        } catch (e) {
            appToast.error('Download failed: ' + (e instanceof Error ? e.message : String(e)));
        }
    }, [resolvedUrl, state.videoUrl, state.activeClip, state.clipHistory, shotCode, shotLabel, shotRowId]);

    // A9: Resolve the ACTIVE clip's video, not always the latest.
    // state.activeClip: -1 = latest/live, 0+ = specific history entry
    useEffect(() => {
        let cancelled = false;
        const project = useProjectStore.getState().project;
        const shotRow = shotRowId
            ? project?.shotRows.find((r: { id: string }) => r.id === shotRowId)
            : undefined;
        const videoVersions = shotRow?.media?.videoVersions ?? [];
        const activeIdx = state.activeClip;

        // Determine which clip's key to resolve
        let mediaKey: string | undefined;
        let sessionUrl: string | undefined;
        if (activeIdx >= 0 && state.clipHistory[activeIdx]) {
            // Specific clip selected — use its mediaKey or positional videoVersion
            mediaKey = state.clipHistory[activeIdx].mediaKey || videoVersions[activeIdx] || undefined;
            sessionUrl = state.clipHistory[activeIdx].videoUrl;
        } else {
            // Latest / no selection — use canonical videoRef
            mediaKey = shotRow?.media?.videoRef;
            sessionUrl = state.videoUrl || undefined;
        }
        const cdnUrl = shotRow?.media?.videoCdnUrl;

        if (!mediaKey && !cdnUrl && !sessionUrl) {
            setResolvedUrl(null);
            return;
        }

        setResolving(true);
        resolveClipSource({ mediaKey, cdnUrl: cdnUrl || undefined, sessionUrl })
            .then(url => { if (!cancelled) { setResolvedUrl(url); setResolving(false); } })
            .catch(() => { if (!cancelled) { setResolvedUrl(sessionUrl || null); setResolving(false); } });

        return () => { cancelled = true; };
    }, [shotRowId, state.videoUrl, state.activeClip, state.clipHistory]);

    const hasVideo = !!resolvedUrl || !!state.videoUrl;

    /* ─── #58: Resolve clip history take URLs from durable keys ─── */
    const [resolvedClipUrls, setResolvedClipUrls] = useState<Map<number, string>>(new Map());

    useEffect(() => {
        if (state.clipHistory.length === 0) return;
        let cancelled = false;
        const project = useProjectStore.getState().project;
        const shotRow = shotRowId
            ? project?.shotRows.find((r: { id: string }) => r.id === shotRowId)
            : undefined;
        const videoVersions = shotRow?.media?.videoVersions ?? [];

        Promise.all(
            state.clipHistory.map(async (clip, i) => {
                // Try clip.mediaKey first, then match position to videoVersions
                const key = clip.mediaKey || videoVersions[i] || undefined;
                const url = await resolveClipSource({ mediaKey: key, sessionUrl: clip.videoUrl });
                return { i, url };
            })
        ).then(results => {
            if (cancelled) return;
            const map = new Map<number, string>();
            for (const { i, url } of results) {
                if (url) map.set(i, url);
            }
            setResolvedClipUrls(map);
        });

        return () => { cancelled = true; };
    }, [state.clipHistory, shotRowId]);

    /* ─── ESC to close ─── */
    const handleKeyDown = useCallback((e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
    }, [onClose]);

    useEffect(() => {
        document.addEventListener('keydown', handleKeyDown);
        document.body.style.overflow = 'hidden';
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = '';
        };
    }, [handleKeyDown]);

    useEffect(() => {
        overlayRef.current?.focus();
    }, []);

    return createPortal(
        <div
            ref={overlayRef}
            className="muybridge-focus-overlay"
            onClick={onClose}
            role="dialog"
            tabIndex={0}
        >
            <button className="muybridge-focus-close" onClick={onClose}>✕</button>

            <div className="muybridge-focus-content" onClick={(e) => e.stopPropagation()}>

                {/* LEFT: Large preview */}
                <div className="muybridge-focus-preview">
                    {resolving ? (
                        <div className="muybridge-focus-loading">
                            <div className="vpb-spinner-sm" />
                            <span style={{ marginTop: 8, opacity: 0.6, fontSize: 12 }}>Loading clip…</span>
                        </div>
                    ) : hasVideo ? (
                        <video
                            src={resolvedUrl || state.videoUrl!}
                            controls
                            controlsList="nodownload"
                            autoPlay
                            loop
                            muted
                            className="muybridge-focus-video"
                        />
                    ) : (
                        <img
                            src={approvedImageUrl}
                            alt={`Shot ${shotLabel}`}
                            className="muybridge-focus-image"
                        />
                    )}
                    {isGenerating && (
                        <GenerationProgress
                            status="running"
                            targetId={shotRowId}
                            startedAt={state.generationStartedAt}
                            accentColor="#5eead4"
                        />
                    )}
                    {state.status === 'error' && state.errorMessage && (
                        <GenerationProgress
                            status="failed"
                            targetId={shotRowId}
                            statusText="Generation failed"
                            error={state.errorMessage}
                            onRetry={onGenerate}
                            accentColor="#ef4444"
                        />
                    )}
                </div>

                {/* RIGHT: Controls panel */}
                <div className="muybridge-focus-controls">
                    {/* Header */}
                    <div className="muybridge-focus-header">
                        <span className="muybridge-focus-shot-num">{shotCode || shotLabel}</span>
                        {versionLetter && <span className="vpb-version-badge">{letterToTakeDisplay(versionLetter)}</span>}
                        {clipTakeLabel && state.clipHistory.length > 1 ? (
                            <span
                                className="muybridge-clip-badge muybridge-clip-badge--clickable"
                                onClick={() => setShowClipDropdown(!showClipDropdown)}
                                title="Click to switch clip take"
                            >
                                {clipTakeLabel} ▾
                                {showClipDropdown && (
                                    <div className="muybridge-clip-dropdown" onClick={(e) => e.stopPropagation()}>
                                        {state.clipHistory.map((clip, i) => {
                                            const clipUrl = resolvedClipUrls.get(i) || clip.videoUrl;
                                            return (
                                                <button
                                                    key={i}
                                                    className={`muybridge-clip-dropdown-item${state.activeClip === i ? ' active' : ''}`}
                                                    onClick={() => {
                                                        setResolvedUrl(clipUrl);
                                                        onChange({ activeClip: i, videoUrl: clipUrl });
                                                        setShowClipDropdown(false);
                                                    }}
                                                >
                                                    {takeDisplayLabel(i)}
                                                    {clip.directorNote && <span className="muybridge-clip-dropdown-note">{clip.directorNote}</span>}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </span>
                        ) : clipTakeLabel ? (
                            <span className="muybridge-clip-badge">{clipTakeLabel}</span>
                        ) : null}
                        {/* Durable video takes dropdown — from media.videoVersions (survives reload) */}
                        {hasMultipleVideoTakes && (
                            <span
                                className="muybridge-clip-badge muybridge-clip-badge--clickable"
                                onClick={() => setShowClipDropdown(!showClipDropdown)}
                                title="Click to switch video take"
                            >
                                {takeDisplayLabel(activeVideoTakeIdx === -1 ? videoVersions.length - 1 : activeVideoTakeIdx)} ▾
                                {showClipDropdown && (
                                    <div className="muybridge-clip-dropdown" onClick={(e) => e.stopPropagation()}>
                                        {videoVersions.map((ref, i) => (
                                            <button
                                                key={ref}
                                                className={`muybridge-clip-dropdown-item${(activeVideoTakeIdx === i || (activeVideoTakeIdx === -1 && i === videoVersions.length - 1)) ? ' active' : ''}`}
                                                onClick={() => handleSwitchVideoTake(i)}
                                            >
                                                {takeDisplayLabel(i)}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </span>
                        )}
                    </div>

                    {/* Camera Motion */}
                    <div className="muybridge-focus-section">
                        <label className="muybridge-focus-label">Camera Motion</label>
                        <StSelect style={{ width: '100%' }}
                            value={state.cameraMotion}
                            onChange={(e) => onChange({ cameraMotion: e.target.value as CameraMotionType })}
                        >
                            {MOTION_GROUPS.map((group) => (
                                <optgroup key={group.label} label={group.label}>
                                    {group.options.map((opt) => (
                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                    ))}
                                </optgroup>
                            ))}
                        </StSelect>
                    </div>

                    {/* Intensity */}
                    <div className="muybridge-focus-section">
                        <label className="muybridge-focus-label">
                            Intensity
                            <span className="muybridge-focus-value">{state.motionIntensity}</span>
                        </label>
                        <input
                            type="range" min={1} max={10}
                            value={state.motionIntensity}
                            onChange={(e) => onChange({ motionIntensity: Number(e.target.value) })}
                            className="muybridge-focus-slider"
                        />
                    </div>

                    {/* Duration */}
                    <div className="muybridge-focus-section">
                        <label className="muybridge-focus-label">Duration</label>
                        <div className="muybridge-duration-picker">
                            {(availableDurations ?? [5]).map((dur) => (
                                <button
                                    key={dur}
                                    className={`muybridge-duration-btn${state.duration === dur ? ' active' : ''}`}
                                    onClick={() => onChange({ duration: dur as any })}
                                >
                                    {dur}s
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="muybridge-focus-divider" />

                    {/* Actor Notes */}
                    <div className="muybridge-focus-section">
                        <label className="muybridge-focus-label">Actor Direction</label>
                        <textarea
                            className="muybridge-focus-textarea"
                            placeholder="e.g. 'She turns toward camera, expression shifts to surprise'"
                            value={state.actorNotes}
                            onChange={(e) => onChange({ actorNotes: e.target.value })}
                            rows={2}
                        />
                    </div>

                    {/* Dialogue */}
                    <div className="muybridge-focus-section">
                        <label className="muybridge-focus-label">Dialogue (for TTS)</label>
                        <textarea
                            className="muybridge-focus-textarea"
                            placeholder="e.g. 'I never thought I'd see you again.'"
                            value={state.dialogue}
                            onChange={(e) => onChange({ dialogue: e.target.value })}
                            rows={2}
                        />
                    </div>

                    {/* Step 4: Advanced Toggle */}
                    <button
                        className="muybridge-details-toggle muybridge-advanced-toggle"
                        onClick={() => setShowAdvanced(!showAdvanced)}
                        style={{ marginTop: '4px' }}
                    >
                        {showAdvanced ? '▾' : '▸'} Advanced Tools
                    </button>

                    {showAdvanced && (
                        <div className="muybridge-advanced-panel muybridge-advanced-panel--overlay">
                            <button className="muybridge-tool-btn" disabled title="Coming soon">
                                <span>🎙</span> Voice Gen
                            </button>
                            <button className="muybridge-tool-btn" disabled title="Coming soon">
                                <span>🗣</span> Talking Head
                            </button>
                            <button className="muybridge-tool-btn" disabled title="Coming soon">
                                <span>🎬</span> Image → Video
                            </button>
                            <button className="muybridge-tool-btn" disabled title="Coming soon">
                                <span>🎯</span> First/Last Frame
                            </button>
                            <button className="muybridge-tool-btn" disabled title="Coming soon">
                                <span>📷</span> Camera Transfer
                            </button>
                            <button className="muybridge-tool-btn" disabled title="Coming soon">
                                <span>🎵</span> SFX / Ambient
                            </button>
                        </div>
                    )}

                    <div style={{ flex: 1 }} />

                    {/* Clip version history — MOVED to header dropdown */}

                    {/* Action buttons */}
                    <div className="muybridge-focus-actions">
                        {!isDone && (
                            <button
                                className="muybridge-focus-btn-generate"
                                onClick={onGenerate}
                                disabled={isGenerating}
                            >
                                {isGenerating ? (
                                    <><div className="vpb-spinner-sm" /><span>Generating…</span></>
                                ) : (
                                    <>
                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
                                        <span>Generate Motion</span>
                                    </>
                                )}
                            </button>
                        )}

                        {/* Step 6: Retake */}
                        {isDone && hasVideo && !showRetakeInput && (
                            <div className="muybridge-focus-done-row">
                                <div className="muybridge-focus-done">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                                    <span>Motion Ready</span>
                                </div>
                                <div style={{ display: 'flex', gap: '6px' }}>
                                    {/* A8: Visible Download button — wired through the authorship export door */}
                                    <button
                                        onClick={(e) => { e.stopPropagation(); void handleDownload(); }}
                                        className="muybridge-retake-btn"
                                        style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                    >
                                        ⬇ Download
                                    </button>
                                    <button
                                        className="muybridge-retake-btn"
                                        onClick={() => setShowRetakeInput(true)}
                                    >
                                        ↻ Re-generate
                                    </button>
                                </div>
                            </div>
                        )}

                        {showRetakeInput && isDone && (
                            <div className="muybridge-retake-input-row">
                                <input
                                    type="text"
                                    className="muybridge-focus-textarea"
                                    placeholder="Director's note: slower camera, more dramatic..."
                                    value={state.retakeNote}
                                    onChange={(e) => onChange({ retakeNote: e.target.value })}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && state.retakeNote.trim()) {
                                            onRetake?.(state.retakeNote);
                                            setShowRetakeInput(false);
                                        }
                                    }}
                                    style={{ flex: 1, resize: 'none' }}
                                />
                                <button
                                    className="muybridge-retake-go"
                                    disabled={!state.retakeNote.trim()}
                                    onClick={() => {
                                        if (state.retakeNote.trim()) {
                                            onRetake?.(state.retakeNote);
                                            setShowRetakeInput(false);
                                        }
                                    }}
                                >
                                    ⚡
                                </button>
                            </div>
                        )}

                        {state.status === 'error' && (
                            <div className="muybridge-focus-error">
                                {state.errorMessage}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>,
        portalTarget,
    );
}
