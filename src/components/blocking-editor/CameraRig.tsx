/* ═══════════════════════════════════════════════════════════════
   CameraRig.tsx — the shot camera AS TWO MOVABLE OBJECTS.

   Camera A (start) and Camera B (end) are real objects in the scene:
   click one to select it, then the Move/Rotate gizmo drags it in 3D
   space. Where A and B sit IS the motion — the movement curve
   interpolates between them and the monitor plays it back.

   A dim marker shows where the camera is at the current playhead.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useMemo, useEffect, useRef } from 'react';
import { Line, Html } from '@react-three/drei';
import { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { CameraKeyframe } from './types';
import type { MovementId } from '@/lib/camera-vocabulary';
import { sampleShotCamera } from './cameraMoves';

/** @deprecated kept for back-compat; the rig now uses sampleShotCamera. */
export function interpolateKeyframes(keyframes: CameraKeyframe[], time: number) {
    return sampleShotCamera(keyframes, 'static' as MovementId, time);
}

/** A single camera frustum gizmo — click to select, drag with the gizmo. */
function CamFrustum({
    id, label, color, position, rotation, selected, onSelect, onRegister,
}: {
    id: string;
    label: string;
    color: string;
    position: [number, number, number];
    rotation: [number, number, number];
    selected: boolean;
    onSelect: (id: string) => void;
    onRegister: (id: string, obj: THREE.Object3D | null) => void;
}) {
    const ref = useRef<THREE.Group>(null);

    useEffect(() => {
        const g = ref.current;
        if (g) {
            g.userData.proxyId = id;
            g.userData.kind = 'camera';
            onRegister(id, g);
        }
        return () => onRegister(id, null);
    }, [id, onRegister]);

    const sel = selected ? '#ffffff' : color;
    const frustumLines: [number, number, number][][] = [
        [[0, 0, 0], [-0.3, -0.2, -0.6]],
        [[0, 0, 0], [0.3, -0.2, -0.6]],
        [[0, 0, 0], [-0.3, 0.2, -0.6]],
        [[0, 0, 0], [0.3, 0.2, -0.6]],
        [[-0.3, -0.2, -0.6], [0.3, -0.2, -0.6]],
        [[0.3, -0.2, -0.6], [0.3, 0.2, -0.6]],
        [[0.3, 0.2, -0.6], [-0.3, 0.2, -0.6]],
        [[-0.3, 0.2, -0.6], [-0.3, -0.2, -0.6]],
    ];

    return (
        <group
            ref={ref}
            position={position}
            rotation={rotation}
            onPointerDown={undefined}
            onPointerOver={undefined}
        >
            {/* Body — clickable target */}
            <mesh
                scale={[0.18, 0.12, 0.24]}
                onPointerDown={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onSelect(id); }}
            >
                <boxGeometry />
                <meshStandardMaterial color={sel} roughness={0.6} metalness={0.1} />
            </mesh>
            {/* Lens */}
            <mesh position={[0, 0, -0.22]} rotation={[Math.PI / 2, 0, 0]}>
                <coneGeometry args={[0.08, 0.16, 10]} />
                <meshStandardMaterial color={sel} roughness={0.6} metalness={0.1} />
            </mesh>
            {frustumLines.map((pts, i) => (
                <Line key={i} points={pts} color={sel} lineWidth={1.2} transparent opacity={0.6} />
            ))}
            <Html position={[0, 0.35, 0]} center distanceFactor={9} style={{ pointerEvents: 'none', userSelect: 'none' }}>
                <div style={{
                    background: selected ? 'rgba(255,255,255,0.9)' : 'rgba(20,20,24,0.85)',
                    color: selected ? '#111' : color, padding: '1px 7px', borderRadius: 4,
                    fontSize: 10, fontWeight: 700, fontFamily: 'Inter, system-ui, sans-serif',
                    border: `1px solid ${color}`,
                }}>{label}</div>
            </Html>
        </group>
    );
}

interface CameraRigProps {
    keyframes: CameraKeyframe[];
    movement: MovementId;
    playheadSec: number;
    durationSec: number;
    isPlaying: boolean;
    selectedId: string | null;
    lookThrough: 'start' | 'end' | null;
    onSelectCamera: (id: string) => void;
    onRegister: (id: string, obj: THREE.Object3D | null) => void;
}

export default function CameraRig({
    keyframes,
    movement,
    playheadSec,
    durationSec,
    selectedId,
    lookThrough,
    onSelectCamera,
    onRegister,
}: CameraRigProps) {
    const liveRef = useRef<THREE.Group>(null);

    const start = keyframes[0];
    const end = keyframes[keyframes.length - 1];

    // Path spline = the actual movement sampled across the shot.
    const pathPoints = useMemo(() => {
        if (keyframes.length < 2 || durationSec <= 0) return [];
        const pts: [number, number, number][] = [];
        for (let i = 0; i <= 48; i++) {
            const t = (i / 48) * durationSec;
            const s = sampleShotCamera(keyframes, movement, t);
            pts.push([s.position.x, s.position.y, s.position.z]);
        }
        return pts;
    }, [keyframes, movement, durationSec]);

    // Dim live marker at the playhead position.
    useEffect(() => {
        if (!liveRef.current) return;
        const s = sampleShotCamera(keyframes, movement, playheadSec);
        liveRef.current.position.copy(s.position);
        liveRef.current.rotation.copy(s.rotation);
    }, [keyframes, movement, playheadSec]);

    return (
        <>
            {pathPoints.length > 1 && (
                <Line points={pathPoints} color="#ccaa33" lineWidth={2} dashed dashSize={0.2} gapSize={0.1} />
            )}

            {start && lookThrough !== 'start' && (
                <CamFrustum
                    id="camera-start" label="A · Start" color="#5fcf7a"
                    position={start.position} rotation={start.rotation}
                    selected={selectedId === 'camera-start'}
                    onSelect={onSelectCamera} onRegister={onRegister}
                />
            )}
            {end && end !== start && lookThrough !== 'end' && (
                <CamFrustum
                    id="camera-end" label="B · End" color="#ff6b5f"
                    position={end.position} rotation={end.rotation}
                    selected={selectedId === 'camera-end'}
                    onSelect={onSelectCamera} onRegister={onRegister}
                />
            )}

            {/* Dim live position marker (non-interactive) */}
            <group ref={liveRef}>
                <mesh scale={0.08}>
                    <sphereGeometry args={[1, 12, 12]} />
                    <meshBasicMaterial color="#ffcc66" transparent opacity={0.5} />
                </mesh>
            </group>
        </>
    );
}
