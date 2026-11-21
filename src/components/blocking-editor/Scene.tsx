/* ═══════════════════════════════════════════════════════════════
   Scene.tsx — R3F scene wrapper for the 3D blocking editor.

   - Neutral ground grid + flat lighting (no shadows, WO §2.1)
   - Actor + prop proxies (click to select)
   - TransformControls gizmo on the selected proxy (drag to move/rotate)
   - CameraCapture exposes the live ORBIT camera so "Set Key" can grab
     exactly what the user is framing — the viewport IS the lens.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useRef, useState, useEffect, useCallback } from 'react';
import { Grid, CameraControls, TransformControls } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type CameraControlsImpl from 'camera-controls';
import { getCheckerTexture } from './floor-texture';
import type { ActorProxy as ActorProxyT, PropProxy as PropProxyT, CameraKeyframe } from './types';
import type { MovementId } from '@/lib/camera-vocabulary';
import ActorProxy from './ActorProxy';
import PropProxyComp from './PropProxy';
import CameraRig from './CameraRig';

/** Exposes the live orbit camera so Set Key can capture the user's framing. */
function CameraCapture({ targetRef }: { targetRef: React.MutableRefObject<THREE.PerspectiveCamera | null> }) {
    const { camera } = useThree();
    useEffect(() => {
        targetRef.current = camera as THREE.PerspectiveCamera;
    }, [camera, targetRef]);
    return null;
}

/** Lock-camera-to-view (Blender-style): look THROUGH Camera A/B, and navigating
    the viewport moves that camera. Commits on controlend/rest. */
function LookThrough({ controlsRef, which, keyframesRef, onCommit }: {
    controlsRef: React.MutableRefObject<CameraControlsImpl | null>;
    which: 'start' | 'end' | null;
    keyframesRef: React.MutableRefObject<CameraKeyframe[]>;
    onCommit: (which: 'start' | 'end', position: [number, number, number], rotation: [number, number, number]) => void;
}) {
    const { camera } = useThree();
    useEffect(() => {
        const cc = controlsRef.current;
        if (!cc || !which) return;
        const kfs = keyframesRef.current;
        const kf = which === 'start' ? kfs[0] : kfs[kfs.length - 1];
        if (!kf) return;
        // Put the editor camera AT the shot camera, looking where it looks.
        const pos = new THREE.Vector3(...kf.position);
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...kf.rotation)));
        const tgt = pos.clone().add(fwd.multiplyScalar(5));
        // normalizeRotations() before setLookAt avoids the azimuth-jump documented
        // in camera-controls (issue #146) when snapping to a new orientation.
        (cc as unknown as { normalizeRotations?: () => void }).normalizeRotations?.();
        cc.setLookAt(pos.x, pos.y, pos.z, tgt.x, tgt.y, tgt.z, true);
        // After each navigation, write the editor camera back into the anchor.
        const commit = () => {
            const p = new THREE.Vector3();
            cc.getPosition(p);
            const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'XYZ');
            onCommit(which, [p.x, p.y, p.z], [e.x, e.y, e.z]);
        };
        (cc as unknown as { addEventListener: (t: string, l: () => void) => void }).addEventListener('controlend', commit);
        (cc as unknown as { addEventListener: (t: string, l: () => void) => void }).addEventListener('rest', commit);
        return () => {
            const r = cc as unknown as { removeEventListener: (t: string, l: () => void) => void };
            r.removeEventListener('controlend', commit);
            r.removeEventListener('rest', commit);
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [which]);
    return null;
}

interface SceneProps {
    actors: ActorProxyT[];
    props: PropProxyT[];
    cameraKeyframes: CameraKeyframe[];
    movement: MovementId;
    lookThrough: 'start' | 'end' | null;
    playheadSec: number;
    durationSec: number;
    selectedId: string | null;
    transformMode: 'translate' | 'rotate';
    viewCamRef: React.MutableRefObject<THREE.PerspectiveCamera | null>;
    onSelectActor: (id: string) => void;
    onSelectProp: (id: string) => void;
    onSelectCamera: (id: string) => void;
    onMoveActor: (id: string, position: [number, number, number]) => void;
    onMoveProp: (id: string, position: [number, number, number]) => void;
    onRotateActor: (id: string, rotation: [number, number, number]) => void;
    onRotateProp: (id: string, rotation: [number, number, number]) => void;
    onMoveCameraAnchor: (which: 'start' | 'end', position: [number, number, number], rotation: [number, number, number]) => void;
    isPlaying: boolean;
}

export default function Scene({
    actors,
    props,
    cameraKeyframes,
    movement,
    lookThrough,
    playheadSec,
    durationSec,
    selectedId,
    transformMode,
    viewCamRef,
    onSelectActor,
    onSelectProp,
    onSelectCamera,
    onMoveActor,
    onMoveProp,
    onRotateActor,
    onRotateProp,
    onMoveCameraAnchor,
    isPlaying,
}: SceneProps) {
    // Registry of proxy id → Object3D so the gizmo can grab the selected one.
    const registry = useRef<Map<string, THREE.Object3D>>(new Map());
    const [selectedObject, setSelectedObject] = useState<THREE.Object3D | null>(null);
    const ccRef = useRef<CameraControlsImpl | null>(null);
    const keyframesRef = useRef(cameraKeyframes);
    keyframesRef.current = cameraKeyframes;

    // Double-click an object → smoothly frame it (camera-controls fitToSphere).
    const focusObject = useCallback((id: string) => {
        const o = registry.current.get(id);
        if (o && ccRef.current) {
            (ccRef.current as unknown as { fitToSphere: (o: THREE.Object3D, t: boolean) => void }).fitToSphere(o, true);
        }
    }, []);

    const onRegister = useCallback((id: string, obj: THREE.Object3D | null) => {
        if (obj) registry.current.set(id, obj);
        else registry.current.delete(id);
    }, []);

    // Recompute the gizmo target whenever the selection (or the proxy set) changes.
    useEffect(() => {
        setSelectedObject(selectedId ? registry.current.get(selectedId) ?? null : null);
    }, [selectedId, actors, props]);

    // Write a gizmo edit back to the data model.
    const handleGizmoChange = useCallback(() => {
        const o = selectedObject;
        if (!o) return;
        const id = o.userData.proxyId as string | undefined;
        const kind = o.userData.kind as 'actor' | 'prop' | 'camera' | undefined;
        if (!id || !kind) return;
        const p: [number, number, number] = [o.position.x, o.position.y, o.position.z];
        const r: [number, number, number] = [o.rotation.x, o.rotation.y, o.rotation.z];
        if (kind === 'camera') {
            // Moving/aiming a camera object writes its anchor (position + aim together).
            onMoveCameraAnchor(id === 'camera-start' ? 'start' : 'end', p, r);
            return;
        }
        if (transformMode === 'translate') {
            kind === 'actor' ? onMoveActor(id, p) : onMoveProp(id, p);
        } else {
            kind === 'actor' ? onRotateActor(id, r) : onRotateProp(id, r);
        }
    }, [selectedObject, transformMode, onMoveActor, onMoveProp, onRotateActor, onRotateProp, onMoveCameraAnchor]);

    return (
        <>
            {/* Distance fog — floor + grid recede into darkness for depth. */}
            <fog attach="fog" args={['#0c0c0e', 12, 60]} />

            {/* Lighting */}
            <ambientLight intensity={0.6} />
            <hemisphereLight args={[new THREE.Color('#b0b0b0'), new THREE.Color('#404040'), 0.8]} />

            {/* Default solid floor — actors/props always have a ground to reference,
                and the gray-box conditioning render gets a real surface. */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
                <planeGeometry args={[200, 200]} />
                <meshStandardMaterial map={getCheckerTexture()} color="#ffffff" roughness={1} metalness={0} />
            </mesh>

            {/* Ground grid */}
            <Grid
                args={[100, 100]}
                cellSize={1}
                cellThickness={0.5}
                cellColor="#333333"
                sectionSize={5}
                sectionThickness={1}
                sectionColor="#555555"
                fadeDistance={50}
                infiniteGrid
                position={[0, 0, 0]}
            />

            {/* Actors */}
            {actors.map((actor) => (
                <ActorProxy
                    key={actor.id}
                    actor={actor}
                    selected={selectedId === actor.id}
                    onSelect={() => onSelectActor(actor.id)}
                    onFocus={() => focusObject(actor.id)}
                    onRegister={onRegister}
                    isPlaying={isPlaying}
                />
            ))}

            {/* Props */}
            {props.map((prop) => (
                <PropProxyComp
                    key={prop.id}
                    prop={prop}
                    selected={selectedId === prop.id}
                    onSelect={() => onSelectProp(prop.id)}
                    onFocus={() => focusObject(prop.id)}
                    onRegister={onRegister}
                    isPlaying={isPlaying}
                />
            ))}

            {/* Camera path visualization (frustum + spline) */}
            <CameraRig
                keyframes={cameraKeyframes}
                movement={movement}
                playheadSec={playheadSec}
                durationSec={durationSec}
                isPlaying={isPlaying}
                selectedId={selectedId}
                lookThrough={lookThrough}
                onSelectCamera={onSelectCamera}
                onRegister={onRegister}
            />

            {/* Drag gizmo on the selected proxy — translate locked to the floor (XZ),
                rotate locked to facing (Y). drei auto-disables OrbitControls while dragging. */}
            {selectedObject && !isPlaying && !lookThrough && (
                <TransformControls
                    object={selectedObject}
                    mode={transformMode}
                    showY={transformMode === 'translate' ? false : true}
                    showX={transformMode === 'rotate' ? false : true}
                    showZ={transformMode === 'rotate' ? false : true}
                    onObjectChange={handleGizmoChange}
                    size={0.8}
                />
            )}

            {/* Capture the live orbit camera for Set Key */}
            <CameraCapture targetRef={viewCamRef} />

            {/* Smooth camera controls — orbit / truck / dolly, zoom-to-cursor. */}
            <CameraControls ref={ccRef} makeDefault enabled={!isPlaying} dollyToCursor smoothTime={0.12} />

            {/* Lock-camera-to-view: when looking through A/B, navigation moves that camera. */}
            <LookThrough controlsRef={ccRef} which={lookThrough} keyframesRef={keyframesRef} onCommit={onMoveCameraAnchor} />
        </>
    );
}
