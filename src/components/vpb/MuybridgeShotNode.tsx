'use client';

import { memo, useState, useEffect, useCallback } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';
import MuybridgeCard from './MuybridgeCard';
import type { MuybridgeState } from '@/lib/imageTypes';
import { DEFAULT_MUYBRIDGE_STATE } from '@/lib/imageTypes';
import type { ShotDisplayInput } from '@/lib/shot-display';

export interface ShotNodeData {
    shotIndex: number;
    shotLabel: string;
    /** Canonical shot code from buildShotLabelMap (1A, 2C, etc.) */
    shotCode?: string;
    approvedImageUrl: string;
    versionLetter: string;
    cssAspect: string;
    shotRowId?: string;
    motionState: MuybridgeState;
    shot?: ShotDisplayInput;
    performanceVideo?: string;
    isFirst: boolean;
    isLast: boolean;
    transferMode: boolean;
    isTransferSource: boolean;
    isChainBroken: boolean;
    // Callbacks (stable refs from panel)
    onChange: (shotIndex: number, updates: Partial<MuybridgeState>) => void;
    onGenerate: (shotIndex: number) => void;
    onRetake: (shotIndex: number, note: string) => void;
    onGenerateVoice: (shotIndex: number) => void;
    onGenerateSfx: (shotIndex: number) => void;
    onGenerateTalkingHead: (shotIndex: number) => void;
    onFocus: (shotIndex: number) => void;
    onStartTransfer: (shotIndex: number) => void;
    onApplyTransfer: (shotIndex: number) => void;
    onApplyTransferAll: () => void;
    onDuplicate: (shotIndex: number) => void;
    onRemove: (shotIndex: number) => void;
    onPerformanceUpload: (shotIndex: number, file: File) => void;
    onPerformanceRemove: (shotIndex: number) => void;
    onGeneratePerfTransfer: (shotIndex: number) => void;
    isGeneratingPerfTransfer?: boolean;
    onToggleChainBreak?: (shotIndex: number) => void;
    // M3.2k: Frame flow — callbacks to publish frames to node data
    onFramesExtracted?: (nodeId: string, frames: { first?: string; mid?: string; last?: string }) => void;
    onGrabFrame?: (nodeId: string, frame: string) => void;
    extractedFrames?: { first?: string; mid?: string; last?: string };
    grabbedFrame?: string;
    // #65: Provider-specific clip durations
    availableDurations?: number[];
    [key: string]: unknown;
}

/** Extract a single frame from a video URL at a given time */
function extractFrame(videoUrl: string, seekTime: number): Promise<string> {
    return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        video.crossOrigin = 'anonymous';
        video.muted = true;
        video.preload = 'auto';

        video.onloadedmetadata = () => {
            video.currentTime = Math.min(seekTime, video.duration - 0.05);
        };
        video.onseeked = () => {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = 80;
                canvas.height = 45;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.drawImage(video, 0, 0, 80, 45);
                    resolve(canvas.toDataURL('image/jpeg', 0.6));
                } else {
                    reject(new Error('No 2d context'));
                }
            } catch (err) {
                reject(err);
            } finally {
                video.remove();
            }
        };
        video.onerror = () => { video.remove(); reject(new Error('Video load failed')); };
        video.src = videoUrl;
    });
}

const MuybridgeShotNode = memo(function MuybridgeShotNode({ id, data }: NodeProps) {
    const d = data as ShotNodeData;
    const motionState = d.motionState ?? { ...DEFAULT_MUYBRIDGE_STATE, shotIndex: d.shotIndex };

    // Frame thumbnail extraction — also lifts frames to node data (M3.2k)
    const [frames, setFrames] = useState<{ first?: string; mid?: string; last?: string }>({});
    useEffect(() => {
        if (motionState.status !== 'done' || !motionState.videoUrl) {
            setFrames({});
            return;
        }
        const url = motionState.videoUrl;
        (async () => {
            try {
                const video = document.createElement('video');
                video.muted = true;
                video.preload = 'metadata';
                video.src = url;
                await new Promise<void>((res, rej) => { video.onloadedmetadata = () => res(); video.onerror = () => rej(); });
                const dur = video.duration;
                video.remove();

                const [first, mid, last] = await Promise.allSettled([
                    extractFrame(url, 0.05),
                    extractFrame(url, dur / 2),
                    extractFrame(url, Math.max(dur - 0.1, 0)),
                ]);
                const extracted = {
                    first: first.status === 'fulfilled' ? first.value : undefined,
                    mid: mid.status === 'fulfilled' ? mid.value : undefined,
                    last: last.status === 'fulfilled' ? last.value : undefined,
                };
                setFrames(extracted);
                // M3.2k: Publish to node data so the container can read them
                d.onFramesExtracted?.(id, extracted);
            } catch { /* ignore extraction failures */ }
        })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [motionState.status, motionState.videoUrl]);

    // M3.2k: Grab-frame — scrub to a time, grab that exact frame
    const [grabTime, setGrabTime] = useState(0);
    const [videoDuration, setVideoDuration] = useState(0);
    const [grabPreview, setGrabPreview] = useState<string | null>(null);
    const [isGrabbing, setIsGrabbing] = useState(false);

    // Get video duration when available
    useEffect(() => {
        if (motionState.status !== 'done' || !motionState.videoUrl) {
            setVideoDuration(0);
            setGrabTime(0);
            setGrabPreview(null);
            return;
        }
        const v = document.createElement('video');
        v.muted = true;
        v.preload = 'metadata';
        v.src = motionState.videoUrl;
        v.onloadedmetadata = () => { setVideoDuration(v.duration); v.remove(); };
        v.onerror = () => v.remove();
    }, [motionState.status, motionState.videoUrl]);

    const handleGrab = useCallback(async () => {
        if (!motionState.videoUrl || isGrabbing) return;
        setIsGrabbing(true);
        try {
            const frame = await extractFrame(motionState.videoUrl, grabTime);
            setGrabPreview(frame);
            d.onGrabFrame?.(id, frame);
        } catch { /* ignore */ }
        setIsGrabbing(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [motionState.videoUrl, grabTime, isGrabbing, id]);

    return (
        <div className={`muybridge-rf-node ${motionState.status === 'generating' ? 'muybridge-rf-node--generating' : ''} ${motionState.status === 'done' ? 'muybridge-rf-node--done' : ''}`}>
            {/* ── TOP EDGE — Inputs (spread evenly: left 25% / 50% / 75%) ── */}

            {/* Sequence In — GOLD, LEFT edge, vertically centred (owner rule
                t_b6b33bef): SIDE = "what comes next" = story order; the gold wire
                runs straight across from the previous shot's right edge. */}
            <Handle
                type="target"
                position={Position.Left}
                id="sequence-in"
                title="Sequence In — connect from previous shot's Sequence Out"
                style={{ top: '50%' }}
                className="muybridge-rf-handle muybridge-rf-handle--input"
            />

            {/* Frame In — accepts a frame reference from another shot's first/last frame */}
            <Handle
                type="target"
                position={Position.Top}
                id="frame-in"
                title="Frame Reference In — connect a First/Last Frame from another shot to use as starting image"
                style={{ left: '50%' }}
                className="muybridge-rf-handle muybridge-rf-handle--input muybridge-rf-handle--top muybridge-rf-handle--frame-in"
            />

            {/* Prompt In — accepts text from a Prompt Modifier node */}
            <Handle
                type="target"
                position={Position.Top}
                id="prompt-in"
                title="Prompt In — connect a Prompt Modifier node to append text to this shot's generation prompt"
                style={{ left: '75%' }}
                className="muybridge-rf-handle muybridge-rf-handle--input muybridge-rf-handle--top muybridge-rf-handle--prompt"
            />

            {/* ── CARD ── */}
            <MuybridgeCard
                shotIndex={d.shotIndex}
                shotLabel={d.shotLabel}
                shotCode={d.shotCode}
                approvedImageUrl={d.approvedImageUrl}
                versionLetter={d.versionLetter}
                cssAspect={d.cssAspect}
                state={motionState}
                onChange={(updates) => d.onChange(d.shotIndex, updates)}
                onGenerate={() => d.onGenerate(d.shotIndex)}
                onRetake={(note) => d.onRetake(d.shotIndex, note)}
                onGenerateVoice={() => d.onGenerateVoice(d.shotIndex)}
                onGenerateSfx={() => d.onGenerateSfx(d.shotIndex)}
                onGenerateTalkingHead={() => d.onGenerateTalkingHead(d.shotIndex)}
                onFocus={() => d.onFocus(d.shotIndex)}
                transferMode={d.transferMode}
                isTransferSource={d.isTransferSource}
                onStartTransfer={() => d.onStartTransfer(d.shotIndex)}
                onApplyTransfer={() => d.onApplyTransfer(d.shotIndex)}
                onApplyTransferAll={d.onApplyTransferAll}
                onDuplicate={() => d.onDuplicate(d.shotIndex)}
                onRemove={() => d.onRemove(d.shotIndex)}
                shot={d.shot}
                performanceVideo={d.performanceVideo}
                onPerformanceUpload={(file) => d.onPerformanceUpload(d.shotIndex, file)}
                onPerformanceRemove={() => d.onPerformanceRemove(d.shotIndex)}
                onGeneratePerfTransfer={() => d.onGeneratePerfTransfer(d.shotIndex)}
                isGeneratingPerfTransfer={d.isGeneratingPerfTransfer}
                isChainBroken={d.isChainBroken}
                onToggleChainBreak={d.onToggleChainBreak ? () => d.onToggleChainBreak!(d.shotIndex) : undefined}
                shotRowId={d.shotRowId}
                availableDurations={d.availableDurations}
            />

            {/* ── Progress indicator ── */}
            {motionState.status === 'generating' && (
                <div className="muybridge-rf-progress">
                    <div className="muybridge-rf-progress-bar" />
                    <span className="muybridge-rf-progress-label">⏳ Generating...</span>
                </div>
            )}
            {motionState.status === 'done' && (
                <div className="muybridge-rf-status-badge muybridge-rf-status-badge--done">✓ Done</div>
            )}
            {motionState.status === 'error' && (
                <div className="muybridge-rf-status-badge muybridge-rf-status-badge--error">✕ Error</div>
            )}

            {/* ── Audio Status ── */}
            <div className="muybridge-rf-audio-pills">
                {motionState.audioUrl && <span className="muybridge-rf-audio-pill" title="Voice generated">🎤</span>}
                {motionState.sfxUrl && <span className="muybridge-rf-audio-pill" title="SFX generated">🔊</span>}
                {motionState.dialogue && !motionState.audioUrl && <span className="muybridge-rf-audio-pill muybridge-rf-audio-pill--pending" title="Has dialogue, voice not yet generated">💬</span>}
            </div>

            {/* ── Audio Waveform Visualization ── */}
            {(motionState.audioUrl || motionState.sfxUrl) && (
                <div className="muybridge-rf-waveform" title="Audio generated">
                    {[1, 2, 3, 4, 5].map(i => (
                        <div key={i} className="muybridge-rf-waveform-bar" style={{ animationDelay: `${i * 0.1}s` }} />
                    ))}
                </div>
            )}

            {/* ── BOTTOM EDGE — Outputs (spread evenly: left 12% / 30% / 50% / 70% / 88%) ── */}

            {/* First Frame — extract first frame from generated video */}
            <Handle
                type="source"
                position={Position.Bottom}
                id="first-frame"
                title="First Frame — outputs the first frame of this clip's video. Connect to another shot's Frame In or Output's First port"
                style={{ left: '12%' }}
                className="muybridge-rf-handle muybridge-rf-handle--frame"
            />
            {frames.first && (
                <img className="muybridge-rf-frame-thumb" style={{ top: 'calc(100% + 22px)', left: '12%' }} src={frames.first} alt="First frame" title="First frame extracted" />
            )}

            {/* Sequence Out — GOLD, RIGHT edge, vertically centred. */}
            <Handle
                type="source"
                position={Position.Right}
                id="sequence-out"
                title="Sequence Out — connect to next shot's Sequence In for timeline order"
                style={{ top: '50%' }}
                className="muybridge-rf-handle muybridge-rf-handle--output"
            />

            {/* Mid Frame — extract middle frame */}
            <Handle
                type="source"
                position={Position.Bottom}
                id="mid-frame"
                title="Mid Frame — outputs a middle frame from this clip's video"
                style={{ left: '50%' }}
                className="muybridge-rf-handle muybridge-rf-handle--output muybridge-rf-handle--bottom muybridge-rf-handle--frame"
            />
            {frames.mid && (
                <img className="muybridge-rf-frame-thumb" style={{ top: 'calc(100% + 22px)', left: '50%' }} src={frames.mid} alt="Mid frame" title="Mid frame extracted" />
            )}

            {/* Last Frame — extract last frame */}
            <Handle
                type="source"
                position={Position.Bottom}
                id="last-frame"
                title="Last Frame — outputs the last frame of this clip's video. Connect to next shot's Frame In for continuity"
                style={{ left: '70%' }}
                className="muybridge-rf-handle muybridge-rf-handle--frame"
            />
            {frames.last && (
                <img className="muybridge-rf-frame-thumb" style={{ top: 'calc(100% + 22px)', left: '70%' }} src={frames.last} alt="Last frame" title="Last frame extracted" />
            )}

            {/* M3.2k: Grab-frame output */}
            {motionState.status === 'done' && motionState.videoUrl && (
                <>
                    <Handle
                        type="source"
                        position={Position.Bottom}
                        id="grab-out"
                        title="Grabbed Frame — outputs a user-selected frame from this clip"
                        style={{ left: '88%' }}
                        className={`muybridge-rf-handle muybridge-rf-handle--frame${d.grabbedFrame ? ' muybridge-rf-handle--grabbed' : ''}`}
                    />
                    {d.grabbedFrame && (
                        <img className="muybridge-rf-frame-thumb" style={{ top: 'calc(100% + 22px)', left: '88%' }} src={d.grabbedFrame} alt="Grabbed" title="Grabbed frame" />
                    )}
                </>
            )}

            {/* Audio Out — bottom center */}
            <Handle
                type="source"
                position={Position.Bottom}
                id="audio-out"
                title="Audio Out — outputs voice/SFX audio. Connect to Output's SFX port"
                style={{ left: '50%', top: 'auto' }}
                className="muybridge-rf-handle muybridge-rf-handle--audio"
            />

            {/* M3.2k: Grab-frame strip (below card, only when video exists) */}
            {motionState.status === 'done' && motionState.videoUrl && videoDuration > 0 && (
                <div className="muybridge-grab-strip">
                    <div className="muybridge-grab-strip-row">
                        <input
                            type="range"
                            className="muybridge-grab-scrubber"
                            min={0}
                            max={videoDuration}
                            step={0.05}
                            value={grabTime}
                            onChange={(e) => setGrabTime(Number(e.target.value))}
                            title={`Scrub: ${grabTime.toFixed(1)}s`}
                        />
                        <span className="muybridge-grab-time">{grabTime.toFixed(1)}s</span>
                        <button
                            className={`muybridge-grab-btn${isGrabbing ? ' muybridge-grab-btn--busy' : ''}`}
                            onClick={handleGrab}
                            disabled={isGrabbing}
                            title="Grab this frame"
                        >
                            {isGrabbing ? '⏳' : '📌 Grab'}
                        </button>
                    </div>
                    {grabPreview && (
                        <img className="muybridge-grab-preview" src={grabPreview} alt="Grabbed" />
                    )}
                </div>
            )}
        </div>
    );
}, (prev, next) => {
    const pd = prev.data as ShotNodeData;
    const nd = next.data as ShotNodeData;
    return (
        pd.shotIndex === nd.shotIndex &&
        pd.approvedImageUrl === nd.approvedImageUrl &&
        pd.motionState === nd.motionState &&
        pd.cssAspect === nd.cssAspect &&
        pd.transferMode === nd.transferMode &&
        pd.isTransferSource === nd.isTransferSource &&
        pd.isChainBroken === nd.isChainBroken &&
        pd.performanceVideo === nd.performanceVideo &&
        pd.isGeneratingPerfTransfer === nd.isGeneratingPerfTransfer &&
        pd.shotLabel === nd.shotLabel &&
        pd.shotCode === nd.shotCode &&
        pd.extractedFrames === nd.extractedFrames &&
        pd.grabbedFrame === nd.grabbedFrame
    );
});

export default MuybridgeShotNode;
