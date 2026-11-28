/* ═══════════════════════════════════════════════════════════════
   PerfReimagineBody — Full control surface for Performance Reimagination

   The "power window" for the performance-reimagine modifier. Mirrors the
   ImageEditor (ImageEditLightbox) language: a big MONITOR on top, a keyframe
   timeline strip beneath it, then a bottom control bar. Colors track the Edit
   tool's media-blue palette (rgba(127,159,196,…)) — NOT purple — so every
   "same tool, different stance" window reads as one family.

   Layout (top→bottom):
     Header (icon + title)
     Engine pills · "by your key"
     Source label + hosted/local badge
     MONITOR (video preview + play)         ← was missing
     Keyframe timeline (always visible)      ← was hidden behind a toggle
     Reimagine-into prompt
     Preservation pills + Fine control (gear)
     Bottom bar: HDR · EXR · resolution · Reimagine

   DIRECTIVE_PERFORMANCE_REIMAGINATION_UI §4.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import type { VideoEditStrength, VideoKeyframe } from '@/lib/ai/perf-transfer-router';
import { NEEDS_KEY_ICON } from './modifier-icons';
import KeyframeTimeline from './KeyframeTimeline';
import { toolEngines, type ToolEngine } from '@/lib/studio-bridge/tool-engines';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { ENGINE_TO_MANIFEST_ID } from './useToolAvailability';
import { sameModelCells, sameModelName } from '@/lib/studio-bridge/same-model-doors';
import './PerfReimagineBody.css';
import { useBibleMentionBox } from '@/components/BibleMentions';
import type { MentionLink } from '@/lib/bible-mentions';

// ─── Types ───

type PreservationMode = 'auto' | 'adhere' | 'flex' | 'reimagine';
type BandLevel = '1' | '2' | '3';

interface PerfReimagineBodyProps {
    nodeId: string;
    params: Record<string, unknown>;
    onParamChange: (id: string, value: unknown) => void;
    sourceClipUrl?: string;
    sourceClipDuration?: number;
    /** Optional human label for the source, e.g. "1E · T1". */
    sourceLabel?: string;
    characterImageUrl?: string;
    onRun?: () => void;
    running?: boolean;
    disabled?: boolean;
}

// ─── Engine pills — TOOLS-G2b (owner, 2026-11-07): the pills come from the GRID via
//     toolEngines('video-to-video', ctx, {ability:'performance-transfer'}), never a hand-kept
//     id-to-label lookup. canonicalEngineId is the id a pill writes to `preferredProvider`
//     going forward (`manifestId|modelId`, same shape as GridCell.menuId). A saved OLD id
//     (saved on pre-grid shots) is resolved through `ENGINE_TO_MANIFEST_ID` (the ONE copy,
//     useToolAvailability.ts) → matched against the LIVE `toolEngines` cell for that
//     manifest, so the model id itself is never hand-typed here — only the manifest alias
//     table exists, and it lives outside this file. ───

function canonicalEngineId(manifestId: string, modelId: string): string {
    return `${manifestId}|${modelId}`;
}

export interface RecastPill {
    /** 'auto' or the canonical `manifestId|modelId` this pill writes to `preferredProvider`. */
    id: string;
    label: string;
    usable: boolean;
    reason?: string;
    selected: boolean;
}

/** Pure: every `toolEngines` cell becomes a pill (Auto first), the saved id (old manifest
 *  alias or already-canonical) selects the matching pill, and an unmatched saved id stays
 *  selected as its own extra pill flagged "not available with your keys" — never silently
 *  switched to Auto. */
export function recastPills(engines: ToolEngine[], savedId: string): RecastPill[] {
    const legacyManifestId = ENGINE_TO_MANIFEST_ID[savedId];
    const legacyMatch = legacyManifestId ? engines.find(e => e.manifestId === legacyManifestId) : undefined;
    const targetId = !savedId || savedId === 'auto'
        ? 'auto'
        : legacyMatch
            ? canonicalEngineId(legacyMatch.manifestId, legacyMatch.modelId)
            : savedId;

    const pills: RecastPill[] = [{ id: 'auto', label: 'Auto', usable: true, selected: targetId === 'auto' }];

    let matched = targetId === 'auto';
    const pilled = new Set<string>();
    for (const engine of engines) {
        const id = canonicalEngineId(engine.manifestId, engine.modelId);
        if (pilled.has(id)) continue;
        // same-model-doors-tools: ONE pill per model sold on several doors ("Wan 2.2 Animate Replace (fal.ai · Replicate)");
        // engines come usable-first, so the pill's id is a door the keys reach. The run moves door only for the SAME model.
        const doors = sameModelCells(id).map((c) => engines.find((e) => canonicalEngineId(e.manifestId, e.modelId) === c)).filter((e): e is ToolEngine => !!e);
        doors.forEach((e) => pilled.add(canonicalEngineId(e.manifestId, e.modelId)));
        const selected = id === targetId || doors.some((e) => canonicalEngineId(e.manifestId, e.modelId) === targetId);
        if (selected) matched = true;
        const sameNameCount = engines.filter(e => e.name === engine.name).length;
        const name = doors.length > 1 ? `${sameModelName(id) ?? engine.name} (${doors.map((e) => e.doorName).join(' · ')})`
            : sameNameCount > 1 ? `${engine.name} (${engine.doorName})` : engine.name;
        pills.push({
            id,
            label: `${name}${engine.truth.usable ? '' : ` — ${engine.truth.unlock ?? engine.truth.label}`}`,
            usable: engine.truth.usable,
            reason: engine.truth.reason,
            selected,
        });
    }

    if (!matched && targetId !== 'auto') {
        pills.push({ id: targetId, label: savedId, usable: false, reason: 'not available with your keys', selected: true });
    }

    return pills;
}

// ─── Component ───

export default function PerfReimagineBody({
    params,
    onParamChange,
    sourceClipUrl,
    sourceClipDuration = 0,
    sourceLabel,
    characterImageUrl,
    onRun,
    running = false,
    disabled = false,
}: PerfReimagineBodyProps) {
    const [showFineControls, setShowFineControls] = useState(false);
    const [keyframes, setKeyframes] = useState<VideoKeyframe[]>([]);
    const [loadedDuration, setLoadedDuration] = useState(0);
    const [playheadSec, setPlayheadSec] = useState(0);
    const videoRef = useRef<HTMLVideoElement>(null);

    // ── Read params ──

    const prompt = String(params.prompt ?? '');
    // "@" picks kept by id on the card (params.mentions → run-modifier) so a renamed Bible entry still resolves.
    const perfMention = useBibleMentionBox({
        value: prompt,
        setValue: v => onParamChange('prompt', v),
        links: Array.isArray(params.mentions) ? params.mentions as MentionLink[] : undefined,
        setLinks: l => onParamChange('mentions', l),
        note: 'sent as name + look',
    });
    const preservationMode = (params.preservationMode as PreservationMode) || 'auto';
    const bandLevel = (params.bandLevel as BandLevel) || '2';
    const resolution = String(params.resolution || '1080p');
    const engineId = String(params.preferredProvider || 'auto');

    // ── Engine pills — TOOLS-G2b: read from the GRID, never a hand-kept list ──
    const truthCtx = useMemo(() => browserTruthContext(), []);
    const engines = useMemo(
        () => toolEngines('video-to-video', truthCtx, { ability: 'performance-transfer' }),
        [truthCtx],
    );
    const pills = useMemo(() => recastPills(engines, engineId), [engines, engineId]);
    const selectedPill = pills.find(p => p.selected);
    // A model that renders ONTO a character (Kling, Genjutsu) — by the selected cell's OWN
    // manifestId, never a string literal on the raw saved engine id.
    const selectedManifestId = selectedPill && selectedPill.id !== 'auto' ? selectedPill.id.split('|')[0] : undefined;
    const showCharacterSlot = selectedManifestId === 'kling' || selectedManifestId === 'higgsfield';

    const poseEnabled = String(params.poseEnabled || 'off');
    const depthEnabled = String(params.depthEnabled || 'off');
    const depthBlur = Number(params.depthBlur ?? 0);
    const normalsEnabled = String(params.normalsEnabled || 'off');
    const normalsAugmentation = Number(params.normalsAugmentation ?? 0);
    const trajectoryEnabled = String(params.trajectoryEnabled || 'off');
    const trajectorySparsity = Number(params.trajectorySparsity ?? 0);
    const faceEnabled = String(params.faceEnabled || 'off');
    const hdr = String(params.hdr || 'off');
    const exr = String(params.exr || 'off');

    // ── Mutual-exclusivity detection ──
    const anyFineControlOn = poseEnabled !== 'off' || depthEnabled !== 'off' ||
        normalsEnabled !== 'off' || trajectoryEnabled !== 'off' || faceEnabled !== 'off';


    const strengthValue: VideoEditStrength | undefined = preservationMode !== 'auto' && !anyFineControlOn
        ? `${preservationMode}_${bandLevel}` as VideoEditStrength
        : undefined;

    // ── Source state ──
    const effectiveDuration = sourceClipDuration > 0 ? sourceClipDuration : loadedDuration;
    const sourceExceeds30s = effectiveDuration > 30;
    const sourceState: 'hosted' | 'local' | 'missing' = sourceClipUrl
        ? (sourceClipUrl.startsWith('http') ? 'hosted' : 'local')
        : 'missing';

    // HDR needs 720p/1080p; EXR needs HDR
    const hdrAvailable = resolution === '720p' || resolution === '1080p';
    const exrAvailable = hdr === 'on' && hdrAvailable;

    // ── The card line — VIDEO-GRID: THE video decider names the engine · provider · size · length · price of
    // exactly what Run will send (run-modifier 'performance-reimagine' asks it again with the same inputs and the
    // server runs only that cell). Was a hand-kept "~$0.30–0.50" range. ──
    const [cellLine, setCellLine] = useState<{ text: string; error: boolean } | null>(null);
    const wantCell = engineId === 'auto' ? undefined : (selectedPill?.id ?? engineId);
    useEffect(() => {
        let live = true;
        void (async () => {
            const { videoCell, videoCellLine } = await import('./ltx/video-cell');
            const c = await videoCell({ job: 'video-to-video', ability: 'performance-transfer', want: wantCell,
                seconds: effectiveDuration || 5, resolution });
            if (live) setCellLine('error' in c ? { text: c.error, error: true } : { text: videoCellLine(c), error: false });
        })().catch((e) => { if (live) setCellLine({ text: e instanceof Error ? e.message : String(e), error: true }); });
        return () => { live = false; };
    }, [wantCell, effectiveDuration, resolution]);

    const canRun = !!prompt.trim() && !!sourceClipUrl && !sourceExceeds30s && !running && !disabled && !!cellLine && !cellLine.error;

    // ── Handlers ──
    const handleKeyframeChange = useCallback((kfs: VideoKeyframe[]) => setKeyframes(kfs), []);

    // Seek the video when the user clicks the timeline (playhead then follows playback).
    const handleSeek = useCallback((sec: number) => {
        const v = videoRef.current;
        if (v) { try { v.currentTime = sec; } catch { /* noop */ } }
        setPlayheadSec(sec);
    }, []);

    // "Add" a guide frame: grab the CURRENT video frame at the playhead as the keyframe
    // image (Luma guide frames need an image pinned to a frame index).
    const handleRequestAdd = useCallback((frameIndex: number) => {
        const v = videoRef.current;
        if (!v || !v.videoWidth) return;
        try {
            const canvas = document.createElement('canvas');
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const imageData = canvas.toDataURL('image/jpeg', 0.9).split(',')[1] || '';
            setKeyframes(prev => {
                if (prev.some(k => k.frameIndex === frameIndex)) return prev;
                return [...prev, { frameIndex, imageData, mediaType: 'image/jpeg' }];
            });
        } catch { /* canvas capture failed (tainted/unsupported) — noop */ }
    }, []);

    // Reset readouts when the source changes
    useEffect(() => { setLoadedDuration(0); setPlayheadSec(0); }, [sourceClipUrl]);

    const durLabel = effectiveDuration > 0 ? `${effectiveDuration.toFixed(effectiveDuration < 10 ? 1 : 0)}s` : '—';
    const srcDesc = [sourceLabel, durLabel !== '—' ? durLabel : null].filter(Boolean).join(' · ');

    return (
        <div className="perf-body">
            {/* ── Header ── */}
            <div className="perf-body__header">
                <span className="perf-body__title">
                    <svg className="perf-body__title-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3z" />
                    </svg>
                    Performance reimagination
                </span>
            </div>

            {/* ── Engine pills ── */}
            <div className="perf-body__engine-row">
                <span className="perf-body__engine-label">engine</span>
                <div className="perf-body__pill-group">
                    {pills.map(p => (
                        <button
                            key={p.id}
                            className={`perf-body__pill ${p.selected ? 'perf-body__pill--active' : ''} ${!p.usable ? 'perf-body__pill--no-key' : ''}`}
                            onClick={() => {
                                if (!p.usable) {
                                    window.dispatchEvent(new CustomEvent('open-settings', { detail: { tab: 'keys' } }));
                                    return;
                                }
                                onParamChange('preferredProvider', p.id === 'auto' ? '' : p.id);
                            }}
                            title={!p.usable ? (p.reason || 'Add API key in Settings') : p.label}
                        >
                            {p.label}
                            {!p.usable && <span className="perf-body__pill-key-icon">{NEEDS_KEY_ICON}</span>}
                        </button>
                    ))}
                </div>
                <span className="perf-body__by-key">by your key</span>
            </div>

            {/* ── Monitor (source preview) ── */}
            <div className="perf-body__monitor">
                <div className="perf-body__monitor-bar">
                    <span className="perf-body__source-tag">
                        source{srcDesc ? <> · <b>{srcDesc}</b></> : null}
                    </span>
                    {sourceState !== 'missing' && (
                        <span className={`perf-body__source-badge perf-body__source-badge--${sourceState}`}>
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                {sourceState === 'hosted'
                                    ? <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
                                    : <><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></>}
                            </svg>
                            {sourceState}
                        </span>
                    )}
                </div>
                <div className="perf-body__screen">
                    {sourceClipUrl ? (
                        <video
                            key={sourceClipUrl}
                            ref={videoRef}
                            className="perf-body__video"
                            src={sourceClipUrl}
                            controls
                            playsInline
                            preload="metadata"
                            onLoadedMetadata={e => {
                                const d = (e.target as HTMLVideoElement).duration;
                                if (Number.isFinite(d)) setLoadedDuration(d);
                            }}
                            onTimeUpdate={e => setPlayheadSec((e.target as HTMLVideoElement).currentTime)}
                        />
                    ) : (
                        <div className="perf-body__screen-empty">Wire a clip to reimagine its performance</div>
                    )}
                </div>
                {/* Keyframe timeline — always visible, mounted to the monitor */}
                <KeyframeTimeline
                    durationSec={effectiveDuration || 10}
                    keyframes={keyframes}
                    maxKeyframes={64}
                    onChange={handleKeyframeChange}
                    onRequestAdd={handleRequestAdd}
                    playheadSec={playheadSec}
                    onSeek={handleSeek}
                    disabled={disabled || !sourceClipUrl}
                />
            </div>

            {/* ── Character slot (engines that render onto a character: Kling, Genjutsu) ── */}
            {showCharacterSlot && (
                <div className="perf-body__char-row">
                    <span className="perf-body__field-label">Character</span>
                    {characterImageUrl
                        ? <img className="perf-body__char-thumb" src={characterImageUrl} alt="Character" />
                        : <span className="perf-body__char-empty">drag a character image from the Bin</span>}
                </div>
            )}

            {/* ── Prompt ── */}
            <div className="perf-body__field">
                <span className="perf-body__field-label">Reimagine into</span>
                <textarea
                    className="perf-body__prompt nodrag"
                    value={prompt}
                    onChange={perfMention.onChange}
                    onKeyDown={perfMention.onKeyDown}
                    onBlur={perfMention.onBlur}
                    placeholder="moonlit medieval courtyard, leather armor — performance unchanged"
                    rows={2}
                    disabled={disabled}
                />
                {perfMention.menu}
                {perfMention.sends}
            </div>

            {/* ── Preservation + Fine control ── */}
            <div className="perf-body__preserve-row">
                <span className="perf-body__field-label">Preservation</span>
                <div className="perf-body__pill-group">
                    {(['auto', 'adhere', 'flex', 'reimagine'] as PreservationMode[]).map(mode => (
                        <button
                            key={mode}
                            className={`perf-body__pill ${preservationMode === mode && !anyFineControlOn ? 'perf-body__pill--active' : ''} ${anyFineControlOn ? 'perf-body__pill--dim' : ''}`}
                            onClick={() => { if (!anyFineControlOn) onParamChange('preservationMode', mode); }}
                            disabled={anyFineControlOn}
                        >
                            {mode.charAt(0).toUpperCase() + mode.slice(1)}
                        </button>
                    ))}
                </div>
                <button
                    className={`perf-body__gear ${showFineControls ? 'perf-body__gear--open' : ''} ${anyFineControlOn ? 'perf-body__gear--active' : ''}`}
                    onClick={() => setShowFineControls(v => !v)}
                >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                    </svg>
                    Fine control
                    {anyFineControlOn && <span className="perf-body__gear-dot" />}
                </button>
            </div>
            <p className="perf-body__hint">
                Auto = newbie default. Bands + Fine control (pose · depth · normals · trajectory · face) = the pro cockpit, tucked behind the gear.
            </p>

            {/* band sub-level */}
            {preservationMode !== 'auto' && !anyFineControlOn && (
                <div className="perf-body__sublevel">
                    <span className="perf-body__field-label">Band</span>
                    {(['1', '2', '3'] as BandLevel[]).map(lvl => (
                        <button
                            key={lvl}
                            className={`perf-body__level ${bandLevel === lvl ? 'perf-body__level--active' : ''}`}
                            onClick={() => onParamChange('bandLevel', lvl)}
                        >{lvl}</button>
                    ))}
                    <span className="perf-body__strength">→ {strengthValue}</span>
                </div>
            )}

            {/* ── Fine controls panel ── */}
            {showFineControls && (
                <div className="perf-body__fine">
                    <div className="perf-body__ctrl perf-body__ctrl--face">
                        <label className="perf-body__ctrl-label">Face identity lock</label>
                        <button
                            className={`perf-body__toggle ${faceEnabled === 'on' ? 'perf-body__toggle--on' : ''}`}
                            onClick={() => onParamChange('faceEnabled', faceEnabled === 'on' ? 'off' : 'on')}
                        >{faceEnabled === 'on' ? 'Locked' : 'Off'}</button>
                    </div>
                    <div className="perf-body__ctrl">
                        <label className="perf-body__ctrl-label">Pose</label>
                        <div className="perf-body__pill-group">
                            {['off', 'precise', 'coarse'].map(v => (
                                <button key={v} className={`perf-body__pill perf-body__pill--sm ${poseEnabled === v ? 'perf-body__pill--active' : ''}`} onClick={() => onParamChange('poseEnabled', v)}>{v}</button>
                            ))}
                        </div>
                    </div>
                    {([['Depth', depthEnabled, 'depthEnabled', depthBlur, 'depthBlur'],
                       ['Normals', normalsEnabled, 'normalsEnabled', normalsAugmentation, 'normalsAugmentation'],
                       ['Trajectory', trajectoryEnabled, 'trajectoryEnabled', trajectorySparsity, 'trajectorySparsity']] as const).map(([label, on, key, sliderVal, sliderKey]) => (
                        <div className="perf-body__ctrl" key={key}>
                            <label className="perf-body__ctrl-label">{label}</label>
                            <button
                                className={`perf-body__toggle ${on === 'on' ? 'perf-body__toggle--on' : ''}`}
                                onClick={() => onParamChange(key, on === 'on' ? 'off' : 'on')}
                            >{on === 'on' ? 'On' : 'Off'}</button>
                            {on === 'on' && (
                                <input className="perf-body__slider" type="range" min="0" max="1" step="0.05"
                                    value={sliderVal} onChange={e => onParamChange(sliderKey, parseFloat(e.target.value))} />
                            )}
                        </div>
                    ))}
                </div>
            )}

            {/* ── Bottom bar ── */}
            <div className="perf-body__bottom">
                <div className="perf-body__bottom-left">
                    <button
                        className={`perf-body__pill perf-body__pill--sm ${hdr === 'on' ? 'perf-body__pill--active' : ''}`}
                        onClick={() => {
                            if (!hdrAvailable) return;
                            const next = hdr === 'on' ? 'off' : 'on';
                            onParamChange('hdr', next);
                            if (next === 'off') onParamChange('exr', 'off');
                        }}
                        disabled={!hdrAvailable}
                        title={!hdrAvailable ? 'HDR requires 720p or 1080p' : ''}
                    >HDR</button>
                    <button
                        className={`perf-body__pill perf-body__pill--sm ${exr === 'on' ? 'perf-body__pill--active' : ''}`}
                        onClick={() => { if (exrAvailable) onParamChange('exr', exr === 'on' ? 'off' : 'on'); }}
                        disabled={!exrAvailable}
                        title={!exrAvailable ? 'EXR requires HDR' : ''}
                    >EXR</button>
                    <span className="perf-body__divider" />
                    {['540p', '720p', '1080p'].map(r => (
                        <button key={r} className={`perf-body__pill perf-body__pill--sm ${resolution === r ? 'perf-body__pill--active' : ''}`} onClick={() => onParamChange('resolution', r)}>{r}</button>
                    ))}
                </div>
                <div className="perf-body__bottom-right">
                    {!sourceExceeds30s && <span className={cellLine?.error ? 'perf-body__warn' : 'perf-body__cost'} data-testid="recast-cell-line">{cellLine?.text ?? 'Checking the engine…'}</span>}
                    {sourceExceeds30s && <span className="perf-body__warn">⚠ clip exceeds 30s</span>}
                    <button className="perf-body__run" onClick={onRun} disabled={!canRun}>
                        {running
                            ? <span className="perf-body__spin" />
                            : <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4" /></svg>}
                        {running ? 'Reimagining…' : 'Reimagine'}
                    </button>
                </div>
            </div>
        </div>
    );
}
