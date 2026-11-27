/* ═══════════════════════════════════════════════════════════════
   CameraMonitor.tsx — floating "what the camera sees" window.

   A draggable / resizable window whose view area is locked to the
   shot's aspect ratio, rendering the proxies THROUGH the shot camera
   (interpolated at the playhead). This is the viewfinder — the user
   frames by watching this, not by guessing from the orbit view.

   Read-only: no orbit, no gizmos, no frustum. Just the frame.
   Rule-of-thirds overlay for composition.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useRef, useState, useCallback, useEffect } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import { Grid } from '@react-three/drei';
import * as THREE from 'three';
import type { ActorProxy, PropProxy, CameraKeyframe } from './types';
import { parseAspectRatio } from './types';
import type { MovementId } from '@/lib/camera-vocabulary';
import { sampleShotCamera } from './cameraMoves';
import { getCheckerTexture } from './floor-texture';

/** focal length (mm) → vertical FOV (deg) for a 24mm-tall full-frame sensor. */
function focalLengthToFov(focalLength: number): number {
    return 2 * Math.atan(24 / (2 * Math.max(1, focalLength))) * (180 / Math.PI);
}

/** Drives the monitor camera. Shows the camera you're EDITING (A/B) when one is
    selected, otherwise the live shot camera at the playhead. */
function MonitorCamera({
    keyframesRef,
    movementRef,
    playheadRef,
    viewWhichRef,
}: {
    keyframesRef: React.MutableRefObject<CameraKeyframe[]>;
    movementRef: React.MutableRefObject<MovementId>;
    playheadRef: React.MutableRefObject<number>;
    viewWhichRef: React.MutableRefObject<'start' | 'end' | 'playhead'>;
}) {
    const { camera } = useThree();
    useFrame(() => {
        const kfs = keyframesRef.current;
        const w = viewWhichRef.current;
        let pos: THREE.Vector3, rot: THREE.Euler, focal: number;
        if (w === 'start' && kfs[0]) {
            pos = new THREE.Vector3(...kfs[0].position); rot = new THREE.Euler(...kfs[0].rotation); focal = kfs[0].focalLength;
        } else if (w === 'end' && kfs.length) {
            const kf = kfs[kfs.length - 1];
            pos = new THREE.Vector3(...kf.position); rot = new THREE.Euler(...kf.rotation); focal = kf.focalLength;
        } else {
            const s = sampleShotCamera(kfs, movementRef.current, playheadRef.current);
            pos = s.position; rot = s.rotation; focal = s.focalLength;
        }
        camera.position.copy(pos);
        camera.rotation.copy(rot);
        const persp = camera as THREE.PerspectiveCamera;
        persp.fov = focalLengthToFov(focal);
        persp.updateProjectionMatrix();
    });
    return null;
}

/** Read-only proxies — same geometry as the editor + export, no interaction. */
function MonitorProxies({ actors, props }: { actors: ActorProxy[]; props: PropProxy[] }) {
    return (
        <>
            <fog attach="fog" args={['#000000', 10, 50]} />
            <ambientLight intensity={0.6} />
            <hemisphereLight args={[new THREE.Color('#b0b0b0'), new THREE.Color('#404040'), 0.8]} />
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
                <planeGeometry args={[200, 200]} />
                <meshStandardMaterial map={getCheckerTexture()} color="#ffffff" roughness={1} metalness={0} />
            </mesh>
            <Grid
                args={[100, 100]}
                cellSize={1}
                cellThickness={0.5}
                cellColor="#333333"
                sectionSize={5}
                sectionThickness={1}
                sectionColor="#555555"
                fadeDistance={60}
                infiniteGrid
            />
            {actors.map((a) => {
                const bodyH = 1.4 * a.scale;
                const headR = 0.15 * a.scale;
                return (
                    <group key={a.id} position={[a.position[0], 0, a.position[2]]} rotation={a.rotation}>
                        <mesh position={[0, bodyH / 2, 0]}>
                            <boxGeometry args={[0.45 * a.scale, bodyH, 0.3 * a.scale]} />
                            <meshStandardMaterial color="#c2c2cc" roughness={0.85} metalness={0.05} />
                        </mesh>
                        <mesh position={[0, bodyH + headR + 0.05, 0]}>
                            <sphereGeometry args={[headR, 16, 16]} />
                            <meshStandardMaterial color="#c2c2cc" roughness={0.85} metalness={0.05} />
                        </mesh>
                    </group>
                );
            })}
            {props.map((p) => {
                const isPlane = p.shape === 'plane';
                const yOffset = isPlane ? 0 : p.scale[1] / 2;
                return (
                    <mesh key={p.id} position={[p.position[0], yOffset, p.position[2]]} rotation={p.rotation}>
                        {p.shape === 'cylinder' ? (
                            <cylinderGeometry args={[p.scale[0] / 2, p.scale[0] / 2, p.scale[1], 16]} />
                        ) : isPlane ? (
                            <planeGeometry args={[p.scale[0], p.scale[1]]} />
                        ) : (
                            <boxGeometry args={[p.scale[0], p.scale[1], p.scale[2]]} />
                        )}
                        <meshStandardMaterial color="#8f8f99" roughness={0.85} metalness={0.05} side={isPlane ? THREE.DoubleSide : THREE.FrontSide} />
                    </mesh>
                );
            })}
        </>
    );
}

interface CameraMonitorProps {
    actors: ActorProxy[];
    props: PropProxy[];
    cameraKeyframes: CameraKeyframe[];
    movement: MovementId;
    viewWhich: 'start' | 'end' | 'playhead';
    playheadSec: number;
    aspectRatio: string;
    focalLength: number;
}

export default function CameraMonitor({
    actors,
    props,
    cameraKeyframes,
    movement,
    viewWhich,
    playheadSec,
    aspectRatio,
    focalLength,
}: CameraMonitorProps) {
    const ratio = parseAspectRatio(aspectRatio);
    const [pos, setPos] = useState({ x: 24, y: 80 });
    const [width, setWidth] = useState(320);
    const [collapsed, setCollapsed] = useState(false);
    const viewH = Math.round(width / ratio);

    // Live refs so the in-canvas frame loop reads the latest values without re-mounting.
    const keyframesRef = useRef(cameraKeyframes);
    keyframesRef.current = cameraKeyframes;
    const movementRef = useRef(movement);
    movementRef.current = movement;
    const playheadRef = useRef(playheadSec);
    playheadRef.current = playheadSec;
    const viewWhichRef = useRef(viewWhich);
    viewWhichRef.current = viewWhich;

    // Default to the bottom-right of the viewport on first mount.
    useEffect(() => {
        setPos({ x: Math.max(24, window.innerWidth - width - 32), y: Math.max(80, window.innerHeight - viewH - 160) });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const startDrag = useCallback((e: React.PointerEvent) => {
        e.preventDefault();
        const ox = e.clientX - pos.x;
        const oy = e.clientY - pos.y;
        const move = (ev: PointerEvent) => setPos({ x: ev.clientX - ox, y: ev.clientY - oy });
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    }, [pos]);

    const startResize = useCallback((e: React.PointerEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const startW = width;
        const move = (ev: PointerEvent) => setWidth(Math.max(200, Math.min(680, startW + (ev.clientX - startX))));
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    }, [width]);

    return (
        <div
            style={{
                position: 'fixed',
                left: pos.x,
                top: pos.y,
                width,
                background: '#0c0c0e',
                border: '1px solid rgba(255,255,255,0.14)',
                borderRadius: 8,
                boxShadow: '0 12px 40px rgba(0,0,0,0.55)',
                zIndex: 10050,
                userSelect: 'none',
                overflow: 'hidden',
            }}
        >
            {/* Title bar — drag handle */}
            <div
                onPointerDown={startDrag}
                style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    padding: '6px 10px', cursor: 'move',
                    background: 'rgba(255,255,255,0.04)',
                    borderBottom: '1px solid rgba(255,255,255,0.08)',
                    fontSize: 11, fontFamily: 'Inter, system-ui, sans-serif', color: '#cfcfd4',
                }}
            >
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#ff5f57' }} />
                <strong style={{ letterSpacing: 0.5 }}>MONITOR</strong>
                <span style={{ color: viewWhich === 'playhead' ? '#ffcc66' : '#8fb6ff' }}>
                    {viewWhich === 'start' ? 'Cam A' : viewWhich === 'end' ? 'Cam B' : 'Live'}
                </span>
                <span style={{ color: '#7a7a82' }}>{focalLength.toFixed(0)}mm · {aspectRatio}</span>
                <span style={{ flex: 1 }} />
                <button
                    onClick={() => setCollapsed(c => !c)}
                    style={{ background: 'none', border: 'none', color: '#9a9aa2', cursor: 'pointer', fontSize: 13, lineHeight: 1, padding: 2 }}
                    title={collapsed ? 'Expand' : 'Collapse'}
                >
                    {collapsed ? '▢' : '—'}
                </button>
            </div>

            {/* Aspect-locked view = the actual frame */}
            {!collapsed && (
                <div style={{ position: 'relative', width: '100%', height: viewH, background: '#000' }}>
                    <Canvas
                        camera={{ fov: 40, near: 0.05, far: 200 }}
                        gl={{ antialias: true }}
                        style={{ width: '100%', height: '100%' }}
                    >
                        <MonitorCamera keyframesRef={keyframesRef} movementRef={movementRef} playheadRef={playheadRef} viewWhichRef={viewWhichRef} />
                        <MonitorProxies actors={actors} props={props} />
                    </Canvas>

                    {/* Rule-of-thirds overlay */}
                    <svg
                        viewBox="0 0 90 60" preserveAspectRatio="none"
                        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
                    >
                        <g stroke="rgba(255,255,255,0.22)" strokeWidth="0.4">
                            <line x1="30" y1="0" x2="30" y2="60" />
                            <line x1="60" y1="0" x2="60" y2="60" />
                            <line x1="0" y1="20" x2="90" y2="20" />
                            <line x1="0" y1="40" x2="90" y2="40" />
                        </g>
                    </svg>

                    {/* Subtle viewfinder vignette */}
                    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', boxShadow: 'inset 0 0 50px 8px rgba(0,0,0,0.5)' }} />

                    {/* Resize handle */}
                    <div
                        onPointerDown={startResize}
                        style={{
                            position: 'absolute', right: 0, bottom: 0, width: 16, height: 16,
                            cursor: 'nwse-resize',
                            background: 'linear-gradient(135deg, transparent 50%, rgba(255,255,255,0.35) 50%)',
                        }}
                    />
                </div>
            )}
        </div>
    );
}
