/* ═══════════════════════════════════════════════════════════════
   ActorProxy.tsx — Human-figure proxy for the 3D blocking scene.

   Matcap-shaded box+sphere (~0.5×1.8×0.3 units — human proportions).
   Label billboard above the head. Click to select; movement is via the
   TransformControls gizmo in Scene (registered through onRegister).

   WO-004 REVISED: "solid flat-gray SHADED (clay/matcap)"
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useRef, useCallback, useEffect } from 'react';
import { Html } from '@react-three/drei';
import { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { ActorProxy as ActorProxyT } from './types';

/* Light clay — actors read brightest so they pop off the dark floor. */
const MATCAP_COLOR = new THREE.Color('#c2c2cc');

interface ActorProxyProps {
    actor: ActorProxyT;
    selected: boolean;
    onSelect: () => void;
    /** Double-click → frame this proxy. */
    onFocus: () => void;
    /** Register this proxy's Object3D with the scene so the gizmo can grab it. */
    onRegister: (id: string, obj: THREE.Object3D | null) => void;
    isPlaying: boolean;
}

export default function ActorProxy({
    actor,
    selected,
    onSelect,
    onFocus,
    onRegister,
    isPlaying,
}: ActorProxyProps) {
    const groupRef = useRef<THREE.Group>(null);

    /* Body dimensions — human-ish proportions scaled by actor.scale */
    const bodyW = 0.45 * actor.scale;
    const bodyH = 1.4 * actor.scale;
    const bodyD = 0.3 * actor.scale;
    const headR = 0.15 * actor.scale;
    const headY = bodyH + headR + 0.05;
    const totalH = headY + headR;

    // Register with the scene's gizmo registry; tag for routing transforms back.
    useEffect(() => {
        const g = groupRef.current;
        if (g) {
            g.userData.proxyId = actor.id;
            g.userData.kind = 'actor';
            onRegister(actor.id, g);
        }
        return () => onRegister(actor.id, null);
    }, [actor.id, onRegister]);

    const handleSelect = useCallback((e: ThreeEvent<PointerEvent>) => {
        if (isPlaying) return;
        e.stopPropagation();
        onSelect();
    }, [isPlaying, onSelect]);

    return (
        <group
            ref={groupRef}
            position={[actor.position[0], actor.position[1], actor.position[2]]}
            rotation={[actor.rotation[0], actor.rotation[1], actor.rotation[2]]}
            onPointerDown={handleSelect}
            onDoubleClick={(e) => { e.stopPropagation(); onFocus(); }}
        >
            {/* Body */}
            <mesh position={[0, bodyH / 2, 0]}>
                <boxGeometry args={[bodyW, bodyH, bodyD]} />
                <meshStandardMaterial color={selected ? '#6699cc' : MATCAP_COLOR} roughness={0.85} metalness={0.05} />
            </mesh>

            {/* Head */}
            <mesh position={[0, headY, 0]}>
                <sphereGeometry args={[headR, 16, 16]} />
                <meshStandardMaterial color={selected ? '#6699cc' : MATCAP_COLOR} roughness={0.85} metalness={0.05} />
            </mesh>

            {/* Direction indicator — small nose on the front face (+Z) */}
            <mesh position={[0, bodyH * 0.65, bodyD / 2 + 0.04]}>
                <sphereGeometry args={[0.04 * actor.scale, 8, 8]} />
                <meshStandardMaterial color="#aaaaaa" roughness={0.8} metalness={0} />
            </mesh>

            {/* Label billboard */}
            <Html
                position={[0, totalH + 0.3, 0]}
                center
                distanceFactor={8}
                style={{ pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' }}
            >
                <div style={{
                    background: selected ? 'rgba(60, 120, 200, 0.85)' : 'rgba(30, 30, 30, 0.8)',
                    color: '#ffffff', padding: '2px 8px', borderRadius: '4px',
                    fontSize: '11px', fontFamily: 'Inter, system-ui, sans-serif', fontWeight: 500,
                    border: `1px solid ${selected ? 'rgba(100, 160, 255, 0.5)' : 'rgba(255,255,255,0.15)'}`,
                }}>
                    {actor.label}
                </div>
            </Html>

            {/* Selection ring */}
            {selected && (
                <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
                    <ringGeometry args={[0.35 * actor.scale, 0.4 * actor.scale, 32]} />
                    <meshBasicMaterial color="#4488cc" transparent opacity={0.6} side={THREE.DoubleSide} />
                </mesh>
            )}
        </group>
    );
}
