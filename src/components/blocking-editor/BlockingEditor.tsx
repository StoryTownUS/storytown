/* ═══════════════════════════════════════════════════════════════
   BlockingEditor.tsx — Top-level 3D blocking editor component.

   Rendered inside a portal overlay (same pattern as ImageEditor,
   PerfReimagineBody). Hosts the R3F canvas, sidebar, timeline,
   and run button.

   State is stored on the modifier node via onBlockingDataChange
   so it survives close/reopen (blocking IS the recipe).

   WO-004 REVISED v1 SCOPE: Phase 1 = drag proxies + manual camera
   keyframes + scrub. Record mode is Phase 2.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import Scene from './Scene';
import BlockingTimeline from './BlockingTimeline';
import CameraMonitor from './CameraMonitor';
import { sampleShotCamera, proposeEndKeyframe } from './cameraMoves';
import type { BlockingData } from './types';
import { createDefaultBlockingData } from './types';
import {
    MOVEMENT_OPTIONS, FOCAL_LENGTH_OPTIONS, APERTURE_OPTIONS, CAMERA_ANGLE_OPTIONS, FOCAL_LENGTH_MAP,
} from '@/lib/camera-vocabulary';
import type { MovementId, FocalLengthId, ApertureId, CameraAngleId } from '@/lib/camera-vocabulary';
import { StSelect } from '@/components/ui/select';
import './blocking-editor.css';

interface BlockingEditorProps {
    /** Existing blocking data from the node (null = first open). */
    initialData: BlockingData | null;
    /** Callback to persist blocking data onto the modifier node. */
    onBlockingDataChange: (data: BlockingData) => void;
    /** Close the editor overlay. */
    onClose: () => void;
    /** Run the modifier (export → Seedance). */
    onRun: (data: BlockingData) => Promise<{ ok: boolean; error?: string }>;
    /** Source shot duration (from the card). */
    durationSec?: number;
    /** Source aspect ratio (from the card). */
    aspectRatio?: string;
}

/** Compact labelled dropdown. Mirrors the storyboard card's vocabulary. */
function Dropdown<T extends string>({ label, options, value, onPick }: {
    label: string;
    options: { value: T; label: string }[];
    value: T;
    onPick: (v: T) => void;
}) {
    return (
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            <span style={{ fontSize: 9, letterSpacing: 0.6, color: '#6f6f78', textTransform: 'uppercase' }}>{label}</span>
            <StSelect style={{ minWidth: 128 }}
                value={value}
                onChange={(e) => onPick(e.target.value as T)}
            >
                {options.map(o => (
                    <option key={o.value} value={o.value} style={{ background: '#17171b', color: '#e6e6ea' }}>
                        {o.label}
                    </option>
                ))}
            </StSelect>
        </label>
    );
}

export default function BlockingEditor({
    initialData,
    onBlockingDataChange,
    onClose,
    onRun,
    durationSec = 5,
    aspectRatio = '16:9',
}: BlockingEditorProps) {
    // ── State ──
    const [data, setData] = useState<BlockingData>(
        () => initialData ?? createDefaultBlockingData(durationSec, aspectRatio),
    );
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [playheadSec, setPlayheadSec] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);
    const [runStatus, setRunStatus] = useState<'idle' | 'exporting' | 'running' | 'done' | 'error'>('idle');
    const [runMsg, setRunMsg] = useState<string | null>(null);
    const [transformMode, setTransformMode] = useState<'translate' | 'rotate'>('translate');
    const [lookThrough, setLookThrough] = useState<'start' | 'end' | null>(null);
    const playRef = useRef<number | null>(null);
    const lastTimeRef = useRef(0);
    // The live orbit camera — captured by Scene so Set Key grabs the user's framing.
    const viewCamRef = useRef<THREE.PerspectiveCamera | null>(null);

    // Persist data changes. NOTE: never notify the parent INSIDE the setData updater —
    // that runs during render and calling the parent's setState there is the
    // setState-in-render bug. We notify post-commit via the effect below.
    const updateData = useCallback((updater: (prev: BlockingData) => BlockingData) => {
        setData(updater);
    }, []);

    // Notify the parent AFTER commit, with the latest callback (kept in a ref so the
    // effect doesn't re-fire when the parent callback identity changes). Skip the first
    // run so we don't echo the initial data straight back up.
    const onChangeRef = useRef(onBlockingDataChange);
    onChangeRef.current = onBlockingDataChange;
    const skipFirstNotify = useRef(true);
    useEffect(() => {
        if (skipFirstNotify.current) { skipFirstNotify.current = false; return; }
        onChangeRef.current(data);
    }, [data]);

    // ── Playback loop ──
    useEffect(() => {
        if (!isPlaying) {
            if (playRef.current) cancelAnimationFrame(playRef.current);
            return;
        }
        lastTimeRef.current = performance.now();
        const tick = (now: number) => {
            const dt = (now - lastTimeRef.current) / 1000;
            lastTimeRef.current = now;
            setPlayheadSec(prev => {
                const next = prev + dt;
                if (next >= data.durationSec) {
                    setIsPlaying(false);
                    return 0;
                }
                return next;
            });
            playRef.current = requestAnimationFrame(tick);
        };
        playRef.current = requestAnimationFrame(tick);
        return () => { if (playRef.current) cancelAnimationFrame(playRef.current); };
    }, [isPlaying, data.durationSec]);

    // ── Actor handlers ──
    const onMoveActor = useCallback((id: string, pos: [number, number, number]) => {
        updateData(prev => ({
            ...prev,
            actors: prev.actors.map(a => a.id === id ? { ...a, position: pos } : a),
        }));
    }, [updateData]);

    const onRotateActor = useCallback((id: string, rot: [number, number, number]) => {
        updateData(prev => ({
            ...prev,
            actors: prev.actors.map(a => a.id === id ? { ...a, rotation: rot } : a),
        }));
    }, [updateData]);

    const addActor = useCallback(() => {
        const id = `actor-${Date.now()}`;
        const label = `Actor ${data.actors.length + 1}`;
        const spread = data.actors.length * 1.5;
        updateData(prev => ({
            ...prev,
            actors: [...prev.actors, {
                id, label,
                position: [spread, 0, 0],
                rotation: [0, 0, 0],
                scale: 1.0,
            }],
        }));
    }, [data.actors.length, updateData]);

    // ── Prop handlers ──
    const onMoveProp = useCallback((id: string, pos: [number, number, number]) => {
        updateData(prev => ({
            ...prev,
            props: prev.props.map(p => p.id === id ? { ...p, position: pos } : p),
        }));
    }, [updateData]);

    const onRotateProp = useCallback((id: string, rot: [number, number, number]) => {
        updateData(prev => ({
            ...prev,
            props: prev.props.map(p => p.id === id ? { ...p, rotation: rot } : p),
        }));
    }, [updateData]);

    const addProp = useCallback((shape: 'box' | 'cylinder' | 'plane') => {
        const id = `prop-${Date.now()}`;
        const label = `${shape.charAt(0).toUpperCase() + shape.slice(1)} ${data.props.length + 1}`;
        updateData(prev => ({
            ...prev,
            props: [...prev.props, {
                id, label, shape,
                position: [2 + data.props.length * 1.5, 0, -2],
                rotation: shape === 'plane' ? [-Math.PI / 2, 0, 0] : [0, 0, 0],
                scale: shape === 'plane' ? [3, 3, 1] : [1, 1, 1],
            }],
        }));
    }, [data.props.length, updateData]);

    // ── Camera keyframe handlers ──
    // The VIEWPORT is the lens: Set Key captures wherever the user has orbited the
    // view to. Falls back to the interpolated camera if the live cam isn't ready.
    const setKeyframe = useCallback(() => {
        const cam = viewCamRef.current;
        let position: [number, number, number];
        let rotation: [number, number, number];
        let focalLength: number;
        if (cam) {
            const e = new THREE.Euler().setFromQuaternion(cam.quaternion, 'XYZ');
            position = [cam.position.x, cam.position.y, cam.position.z];
            rotation = [e.x, e.y, e.z];
            // vertical-FOV (deg) → focal length on a 24mm-tall full-frame sensor.
            const fovRad = (cam.fov * Math.PI) / 180;
            focalLength = 24 / (2 * Math.tan(fovRad / 2));
        } else {
            const s = sampleShotCamera(data.cameraKeyframes, data.movement, playheadSec);
            position = [s.position.x, s.position.y, s.position.z];
            rotation = [s.rotation.x, s.rotation.y, s.rotation.z];
            focalLength = s.focalLength;
        }
        // Two-anchor model: Set Key updates START (first half of the shot) or END.
        updateData(prev => {
            const kfs = [...prev.cameraKeyframes];
            if (kfs.length < 2) return { ...prev, cameraKeyframes: [{ time: 0, position, rotation, focalLength }] };
            if (playheadSec <= prev.durationSec / 2) {
                kfs[0] = { time: 0, position, rotation, focalLength };
            } else {
                kfs[kfs.length - 1] = { time: prev.durationSec, position, rotation, focalLength };
            }
            return { ...prev, cameraKeyframes: kfs };
        });
    }, [playheadSec, updateData]);

    // ── Movement / lens / DOF handlers ──
    const setMovement = useCallback((movement: MovementId) => {
        updateData(prev => {
            const start = prev.cameraKeyframes[0];
            const end = proposeEndKeyframe(start, movement, prev.durationSec);
            return { ...prev, movement, cameraKeyframes: [start, end] };
        });
    }, [updateData]);

    const setFocal = useCallback((id: FocalLengthId) => {
        const mm = FOCAL_LENGTH_MAP[id].mm || 50;
        updateData(prev => {
            // Zoom changes focal across the move, so only set the START; otherwise lock both.
            const kfs = prev.cameraKeyframes.map((kf, i) =>
                prev.movement === 'zoom' && i > 0 ? kf : { ...kf, focalLength: mm });
            return { ...prev, cameraKeyframes: kfs };
        });
    }, [updateData]);

    const setAperture = useCallback((aperture: ApertureId) => updateData(prev => ({ ...prev, aperture })), [updateData]);
    const setCameraAngle = useCallback((cameraAngle: CameraAngleId) => updateData(prev => ({ ...prev, cameraAngle })), [updateData]);

    // Move/aim a camera object (A=start, B=end) — its position IS the keyframe.
    const onMoveCameraAnchor = useCallback((which: 'start' | 'end', position: [number, number, number], rotation: [number, number, number]) => {
        updateData(prev => {
            const kfs = [...prev.cameraKeyframes];
            if (kfs.length < 2) return prev;
            const idx = which === 'start' ? 0 : kfs.length - 1;
            kfs[idx] = { ...kfs[idx], position, rotation };
            return { ...prev, cameraKeyframes: kfs };
        });
    }, [updateData]);

    // Camera info at playhead
    const cameraAtPlayhead = useMemo(
        () => sampleShotCamera(data.cameraKeyframes, data.movement, playheadSec),
        [data.cameraKeyframes, data.movement, playheadSec],
    );

    // Which focal chip is active (match the START anchor's focal to a vocabulary id).
    const activeFocalId = useMemo<FocalLengthId>(() => {
        const mm = data.cameraKeyframes[0]?.focalLength ?? 50;
        let best: FocalLengthId = '50mm'; let bestD = Infinity;
        for (const o of FOCAL_LENGTH_OPTIONS) {
            const d = Math.abs((FOCAL_LENGTH_MAP[o.value].mm || 50) - mm);
            if (d < bestD) { bestD = d; best = o.value; }
        }
        return best;
    }, [data.cameraKeyframes]);

    // ── Run ──
    const handleRun = useCallback(async () => {
        setRunStatus('exporting');
        setRunMsg('Exporting gray-box video…');
        try {
            const result = await onRun(data);
            if (result.ok) {
                setRunStatus('done');
                setRunMsg('Video generated — added to canvas.');
                setTimeout(() => setRunStatus('idle'), 2000);
            } else {
                setRunStatus('error');
                setRunMsg(result.error || 'Run failed.');
            }
        } catch (err) {
            setRunStatus('error');
            setRunMsg(err instanceof Error ? err.message : 'Run failed.');
        }
    }, [data, onRun]);

    // ESC to close
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    return (
        <div className="blocking-editor-overlay">
            {/* Top bar */}
            <div className="blocking-editor__topbar">
                <span className="blocking-editor__title">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 2L2 7l10 5 10-5-10-5z" />
                        <path d="M2 17l10 5 10-5" />
                        <path d="M2 12l10 5 10-5" />
                    </svg>
                    3D Blocking
                </span>
                <span className="blocking-editor__spacer" />
                <button className="blocking-editor__close-btn" onClick={onClose}>
                    Done (Esc)
                </button>
            </div>

            {/* Main: sidebar + canvas */}
            <div className="blocking-editor__main">
                {/* Sidebar */}
                <div className="blocking-editor__sidebar">
                    {/* Actors */}
                    <div className="blocking-editor__sidebar-section">
                        <div className="blocking-editor__sidebar-title">Actors</div>
                        {data.actors.map(actor => (
                            <div
                                key={actor.id}
                                className={`blocking-editor__sidebar-item ${selectedId === actor.id ? 'is-selected' : ''}`}
                                onClick={() => setSelectedId(actor.id)}
                            >
                                <span className="blocking-editor__sidebar-item-icon">🧍</span>
                                {actor.label}
                            </div>
                        ))}
                        <button className="blocking-editor__sidebar-add" onClick={addActor}>
                            + Add actor
                        </button>
                    </div>

                    {/* Props */}
                    <div className="blocking-editor__sidebar-section">
                        <div className="blocking-editor__sidebar-title">Props / Set</div>
                        {data.props.map(prop => (
                            <div
                                key={prop.id}
                                className={`blocking-editor__sidebar-item ${selectedId === prop.id ? 'is-selected' : ''}`}
                                onClick={() => setSelectedId(prop.id)}
                            >
                                <span className="blocking-editor__sidebar-item-icon">
                                    {prop.shape === 'box' ? '◻' : prop.shape === 'cylinder' ? '◯' : '▭'}
                                </span>
                                {prop.label}
                            </div>
                        ))}
                        <button className="blocking-editor__sidebar-add" onClick={() => addProp('box')}>
                            + Box
                        </button>
                        <button className="blocking-editor__sidebar-add" onClick={() => addProp('cylinder')}>
                            + Cylinder
                        </button>
                        <button className="blocking-editor__sidebar-add" onClick={() => addProp('plane')}>
                            + Wall / Plane
                        </button>
                    </div>

                    {/* Camera — A/B are objects you select + move in 3D */}
                    <div className="blocking-editor__sidebar-section">
                        <div className="blocking-editor__sidebar-title">Camera</div>
                        <div
                            className={`blocking-editor__sidebar-item ${selectedId === 'camera-start' ? 'is-selected' : ''}`}
                            onClick={() => setSelectedId('camera-start')}
                        >
                            <span className="blocking-editor__sidebar-item-icon" style={{ color: '#5fcf7a' }}>●</span>
                            Camera A · Start
                        </div>
                        <div
                            className={`blocking-editor__sidebar-item ${selectedId === 'camera-end' ? 'is-selected' : ''}`}
                            onClick={() => setSelectedId('camera-end')}
                        >
                            <span className="blocking-editor__sidebar-item-icon" style={{ color: '#ff6b5f' }}>●</span>
                            Camera B · End
                        </div>
                    </div>
                </div>

                {/* Canvas */}
                <div className="blocking-editor__canvas-wrap">
                    <Canvas
                        camera={{ position: [4, 3, 6], fov: 60, near: 0.1, far: 200 }}
                        gl={{ preserveDrawingBuffer: true, antialias: true }}
                        style={{ background: '#111114' }}
                    >
                        <Scene
                            actors={data.actors}
                            props={data.props}
                            cameraKeyframes={data.cameraKeyframes}
                            movement={data.movement}
                            lookThrough={lookThrough}
                            playheadSec={playheadSec}
                            durationSec={data.durationSec}
                            selectedId={selectedId}
                            transformMode={transformMode}
                            viewCamRef={viewCamRef}
                            onSelectActor={setSelectedId}
                            onSelectProp={setSelectedId}
                            onSelectCamera={setSelectedId}
                            onMoveActor={onMoveActor}
                            onMoveProp={onMoveProp}
                            onRotateActor={onRotateActor}
                            onRotateProp={onRotateProp}
                            onMoveCameraAnchor={onMoveCameraAnchor}
                            isPlaying={isPlaying}
                        />
                    </Canvas>

                    {/* Camera HUD */}
                    <div className="blocking-editor__camera-hud">
                        <span>
                            <strong>{cameraAtPlayhead.focalLength.toFixed(0)}mm</strong>
                        </span>
                        <span>
                            x:{cameraAtPlayhead.position.x.toFixed(1)}{' '}
                            y:{cameraAtPlayhead.position.y.toFixed(1)}{' '}
                            z:{cameraAtPlayhead.position.z.toFixed(1)}
                        </span>
                    </div>

                    {/* Gizmo mode toggle + Fly toggle + context hint */}
                    <div style={{ position: 'absolute', top: 12, left: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
                        <div style={{ display: 'flex', background: 'rgba(0,0,0,0.5)', borderRadius: 6, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.12)' }}>
                            {(['translate', 'rotate'] as const).map(m => (
                                <button
                                    key={m}
                                    onClick={() => setTransformMode(m)}
                                    style={{
                                        padding: '5px 10px', fontSize: 11, border: 'none', cursor: 'pointer',
                                        background: transformMode === m ? 'rgba(210,162,60,0.85)' : 'transparent',
                                        color: transformMode === m ? '#111' : '#cfcfd4', fontWeight: 600,
                                    }}
                                >
                                    {m === 'translate' ? 'Move' : 'Rotate'}
                                </button>
                            ))}
                        </div>
                        {(selectedId === 'camera-start' || selectedId === 'camera-end') && (() => {
                            const which = selectedId === 'camera-start' ? 'start' : 'end';
                            const on = lookThrough === which;
                            return (
                                <button
                                    onClick={() => setLookThrough(on ? null : which)}
                                    style={{
                                        padding: '5px 12px', fontSize: 11, borderRadius: 6, cursor: 'pointer',
                                        border: '1px solid ' + (on ? 'rgba(110,150,230,0.95)' : 'rgba(255,255,255,0.12)'),
                                        background: on ? 'rgba(90,130,220,0.9)' : 'rgba(0,0,0,0.5)',
                                        color: on ? '#0a0a0a' : '#cfcfd4', fontWeight: 600,
                                    }}
                                >
                                    👁 Look Through {selectedId === 'camera-start' ? 'A' : 'B'} {on ? 'ON' : ''}
                                </button>
                            );
                        })()}
                        <span style={{ fontSize: 11, color: '#8a8a92' }}>
                            Drag to orbit · scroll to zoom · double-click to frame · select <strong style={{ color: '#cfcfd4' }}>Camera A/B</strong> → <strong style={{ color: '#cfcfd4' }}>Look Through</strong> to move it
                        </span>
                    </div>
                </div>
            </div>

            {/* Live "what the camera sees" monitor */}
            <CameraMonitor
                actors={data.actors}
                props={data.props}
                cameraKeyframes={data.cameraKeyframes}
                movement={data.movement}
                viewWhich={selectedId === 'camera-start' ? 'start' : selectedId === 'camera-end' ? 'end' : 'playhead'}
                playheadSec={playheadSec}
                aspectRatio={data.aspectRatio}
                focalLength={
                    selectedId === 'camera-start' ? (data.cameraKeyframes[0]?.focalLength ?? 50)
                        : selectedId === 'camera-end' ? (data.cameraKeyframes[data.cameraKeyframes.length - 1]?.focalLength ?? 50)
                            : cameraAtPlayhead.focalLength
                }
            />

            {/* Bottom — camera bar + timeline + run */}
            <div className="blocking-editor__bottom">
                {/* Camera language — same names + counts as the storyboard card */}
                <div style={{
                    display: 'flex', gap: 14, padding: '10px 14px', flexWrap: 'wrap',
                    borderBottom: '1px solid rgba(255,255,255,0.06)', alignItems: 'flex-end',
                }}>
                    <Dropdown label="Movement" options={MOVEMENT_OPTIONS} value={data.movement} onPick={setMovement} />
                    <Dropdown label="Lens" options={FOCAL_LENGTH_OPTIONS} value={activeFocalId} onPick={setFocal} />
                    <Dropdown label="DOF" options={APERTURE_OPTIONS} value={data.aperture} onPick={setAperture} />
                    <Dropdown label="Angle" options={CAMERA_ANGLE_OPTIONS} value={data.cameraAngle} onPick={setCameraAngle} />
                    <span style={{ flex: 1 }} />
                    <span style={{ fontSize: 11, color: '#6f6f78', alignSelf: 'center' }}>
                        Pick a movement → it proposes the end · orbit + Set Key to reframe
                    </span>
                </div>

                <BlockingTimeline
                    durationSec={data.durationSec}
                    fps={data.fps}
                    keyframes={data.cameraKeyframes}
                    playheadSec={playheadSec}
                    isPlaying={isPlaying}
                    onChange={(kfs) => updateData(prev => ({ ...prev, cameraKeyframes: kfs }))}
                    onSeek={setPlayheadSec}
                    onTogglePlay={() => setIsPlaying(p => !p)}
                    onSetKeyframe={setKeyframe}
                />

                <div className="blocking-editor__run-bar">
                    <button
                        className={`blocking-editor__run-btn ${runStatus === 'exporting' || runStatus === 'running' ? 'is-busy' : ''}`}
                        onClick={handleRun}
                        disabled={runStatus === 'exporting' || runStatus === 'running' || runStatus === 'done'}
                    >
                        {runStatus === 'done'
                            ? '✓ Done'
                            : runStatus === 'exporting'
                                ? 'Exporting…'
                                : runStatus === 'running'
                                    ? 'Generating…'
                                    : '▶ Run Blocking'}
                    </button>
                    {runMsg && (
                        <span className={`blocking-editor__run-status ${runStatus === 'error' ? 'is-error' : ''}`}>
                            {runMsg}
                        </span>
                    )}
                    <span className="blocking-editor__spacer" />
                    <span style={{ fontSize: 11, color: '#555' }}>
                        {data.actors.length} actors · {data.props.length} props · {data.cameraKeyframes.length} keyframes · {data.aspectRatio}
                    </span>
                </div>
            </div>
        </div>
    );
}
