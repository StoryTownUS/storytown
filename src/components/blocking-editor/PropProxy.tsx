/* ═══════════════════════════════════════════════════════════════
   PropProxy.tsx — Generic prop/set proxy for the 3D blocking scene.

   Box, cylinder, or plane. Click to select; movement is via the
   TransformControls gizmo in Scene. The group sits on the ground
   (position y = 0); the ground offset is baked into the inner mesh so
   the gizmo writes back a clean ground-plane position.

   WO-004 §2.1: "reference boxes, planes for walls, simple cylinders"
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useRef, useCallback, useEffect } from 'react';
import { Html } from '@react-three/drei';
import { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { PropProxy as PropProxyT } from './types';

/* Mid clay — props sit between the light actors and the dark floor. */
const MATCAP_COLOR = new THREE.Color('#8f8f99');

interface PropProxyProps {
    prop: PropProxyT;
    selected: boolean;
    onSelect: () => void;
    onFocus: () => void;
    onRegister: (id: string, obj: THREE.Object3D | null) => void;
    isPlaying: boolean;
}

function PropGeometry({ shape, scale }: { shape: PropProxyT['shape']; scale: [number, number, number] }) {
    switch (shape) {
        case 'cylinder':
            return <cylinderGeometry args={[scale[0] / 2, scale[0] / 2, scale[1], 16]} />;
        case 'plane':
            return <planeGeometry args={[scale[0], scale[1]]} />;
        case 'box':
        default:
            return <boxGeometry args={[scale[0], scale[1], scale[2]]} />;
    }
}

export default function PropProxyComp({
    prop,
    selected,
    onSelect,
    onFocus,
    onRegister,
    isPlaying,
}: PropProxyProps) {
    const groupRef = useRef<THREE.Group>(null);
    const yOffset = prop.shape === 'plane' ? 0 : prop.scale[1] / 2;

    useEffect(() => {
        const g = groupRef.current;
        if (g) {
            g.userData.proxyId = prop.id;
            g.userData.kind = 'prop';
            onRegister(prop.id, g);
        }
        return () => onRegister(prop.id, null);
    }, [prop.id, onRegister]);

    const handleSelect = useCallback((e: ThreeEvent<PointerEvent>) => {
        if (isPlaying) return;
        e.stopPropagation();
        onSelect();
    }, [isPlaying, onSelect]);

    return (
        <group
            ref={groupRef}
            position={[prop.position[0], prop.position[1], prop.position[2]]}
            rotation={[prop.rotation[0], prop.rotation[1], prop.rotation[2]]}
            onPointerDown={handleSelect}
            onDoubleClick={(e) => { e.stopPropagation(); onFocus(); }}
        >
            <mesh position={[0, yOffset, 0]}>
                <PropGeometry shape={prop.shape} scale={prop.scale} />
                <meshStandardMaterial
                    color={selected ? '#6699cc' : MATCAP_COLOR}
                    roughness={0.85}
                    metalness={0.05}
                    side={prop.shape === 'plane' ? THREE.DoubleSide : THREE.FrontSide}
                />
            </mesh>

            <Html
                position={[0, yOffset + prop.scale[1] / 2 + 0.3, 0]}
                center
                distanceFactor={8}
                style={{ pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' }}
            >
                <div style={{
                    background: selected ? 'rgba(60, 120, 200, 0.85)' : 'rgba(30, 30, 30, 0.8)',
                    color: '#ffffff', padding: '2px 8px', borderRadius: '4px',
                    fontSize: '10px', fontFamily: 'Inter, system-ui, sans-serif', fontWeight: 500,
                    border: `1px solid ${selected ? 'rgba(100, 160, 255, 0.5)' : 'rgba(255,255,255,0.15)'}`,
                }}>
                    {prop.label}
                </div>
            </Html>
        </group>
    );
}
