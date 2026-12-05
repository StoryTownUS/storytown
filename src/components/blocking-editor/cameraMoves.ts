/* ═══════════════════════════════════════════════════════════════
   cameraMoves.ts — precooked camera movements.

   The whole "pick a move, get a shot" model lives here. Each of the 11
   movements (names + count mirror lib/camera-vocabulary MOVEMENT_MAP) is
   one entry with:
     - ease:    its bezier feel (how the move accelerates)
     - noise:   handheld instability flag
     - propose: given the START frame + shot duration, where the END frame
                goes. The CONSTRAINT (zoom only changes focal, pan only
                rotation, dolly only position) is encoded by which channel
                propose touches — sampling is then a generic lerp/slerp.

   To tune a move, edit its entry. To add one, add an entry.
   ═══════════════════════════════════════════════════════════════ */

import * as THREE from 'three';
import type { CameraKeyframe } from './types';
import type { MovementId } from '@/lib/camera-vocabulary';
// previs-2-play: easeInOut lives in lib/set3d/previs.ts now (one copy — the 3D room's Play uses it too)
import { easeInOut } from '@/lib/set3d/previs';

/* ─── Easing ─── */
const linear = (t: number) => t;
const easeInOutPow = (t: number, p: number) =>
    t < 0.5 ? Math.pow(2, p - 1) * Math.pow(t, p) : 1 - Math.pow(-2 * t + 2, p) / 2;
const easeWhip = (t: number) => easeInOutPow(t, 4); // slow → very fast → slow

/* ─── Vector helpers ─── */
function dirVectors(rot: [number, number, number]) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    return { forward, right };
}
function offsetKey(a: CameraKeyframe, delta: THREE.Vector3, durationSec: number): CameraKeyframe {
    return {
        time: durationSec,
        position: [a.position[0] + delta.x, a.position[1] + delta.y, a.position[2] + delta.z],
        rotation: [...a.rotation] as [number, number, number],
        focalLength: a.focalLength,
    };
}
function rotateKey(a: CameraKeyframe, dRot: [number, number, number], durationSec: number): CameraKeyframe {
    return {
        time: durationSec,
        position: [...a.position] as [number, number, number],
        rotation: [a.rotation[0] + dRot[0], a.rotation[1] + dRot[1], a.rotation[2] + dRot[2]],
        focalLength: a.focalLength,
    };
}

interface Move {
    ease: (t: number) => number;
    noise?: boolean;
    /** Where the END frame sits, given START + shot duration. */
    propose: (a: CameraKeyframe, durationSec: number) => CameraKeyframe;
}

const D = (deg: number) => (deg * Math.PI) / 180;

export const MOVES: Record<MovementId, Move> = {
    'static':   { ease: linear,    propose: (a, d) => ({ ...a, time: d }) },
    'push-in':  { ease: easeInOut, propose: (a, d) => offsetKey(a, dirVectors(a.rotation).forward.multiplyScalar(2.5), d) },
    'pull-out': { ease: easeInOut, propose: (a, d) => offsetKey(a, dirVectors(a.rotation).forward.multiplyScalar(-2.5), d) },
    'pan':      { ease: easeInOut, propose: (a, d) => rotateKey(a, [0, D(30), 0], d) },
    'tilt':     { ease: easeInOut, propose: (a, d) => rotateKey(a, [D(-18), 0, 0], d) },
    'tracking': { ease: easeInOut, propose: (a, d) => offsetKey(a, dirVectors(a.rotation).right.multiplyScalar(3), d) },
    'dolly':    { ease: linear,    propose: (a, d) => offsetKey(a, dirVectors(a.rotation).right.multiplyScalar(-3), d) },
    'crane':    { ease: easeInOut, propose: (a, d) => { const k = offsetKey(a, new THREE.Vector3(0, 3, 0), d); k.rotation = [a.rotation[0] + D(18), a.rotation[1], a.rotation[2]]; return k; } },
    'handheld': { ease: easeInOut, noise: true, propose: (a, d) => offsetKey(a, dirVectors(a.rotation).forward.multiplyScalar(0.8), d) },
    'whip-pan': { ease: easeWhip,  propose: (a, d) => rotateKey(a, [0, D(85), 0], d) },
    'zoom':     { ease: easeInOut, propose: (a, d) => ({ ...a, time: d, focalLength: Math.min(300, a.focalLength * 2) }) },
};

/** Deterministic small jitter for handheld (seeded by time). */
function handheldJitter(t: number) {
    const s = t * 6.2831853;
    return {
        pos: new THREE.Vector3(Math.sin(s * 1.7) * 0.04, Math.sin(s * 2.3 + 1) * 0.03, Math.sin(s * 1.1 + 2) * 0.04),
        rot: new THREE.Euler(Math.sin(s * 2.1) * 0.012, Math.sin(s * 1.5 + 0.5) * 0.015, Math.sin(s * 1.9 + 1) * 0.01),
    };
}

/**
 * Sample the shot camera at a time, using the movement's curve between the
 * first (START) and last (END) keyframe. Drop-in shape match for the old
 * interpolateKeyframes return.
 */
export function sampleShotCamera(
    keyframes: CameraKeyframe[],
    movement: MovementId,
    timeSec: number,
): { position: THREE.Vector3; rotation: THREE.Euler; focalLength: number } {
    if (keyframes.length === 0) {
        return { position: new THREE.Vector3(0, 1.6, 5), rotation: new THREE.Euler(), focalLength: 50 };
    }
    const a = keyframes[0];
    const b = keyframes[keyframes.length - 1];
    const span = b.time - a.time;
    const tNorm = span > 0 ? Math.max(0, Math.min(1, (timeSec - a.time) / span)) : 0;
    const move = MOVES[movement] ?? MOVES['static'];
    const e = move.ease(tNorm);

    const position = new THREE.Vector3(...a.position).lerp(new THREE.Vector3(...b.position), e);
    const qa = new THREE.Quaternion().setFromEuler(new THREE.Euler(...a.rotation));
    const qb = new THREE.Quaternion().setFromEuler(new THREE.Euler(...b.rotation));
    const rotation = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().slerpQuaternions(qa, qb, e));
    const focalLength = a.focalLength + (b.focalLength - a.focalLength) * e;

    if (move.noise) {
        const j = handheldJitter(timeSec);
        position.add(j.pos);
        rotation.x += j.rot.x; rotation.y += j.rot.y; rotation.z += j.rot.z;
    }
    return { position, rotation, focalLength };
}

/** Recompute the END keyframe when a movement is picked (auto-propose). */
export function proposeEndKeyframe(
    start: CameraKeyframe,
    movement: MovementId,
    durationSec: number,
): CameraKeyframe {
    const move = MOVES[movement] ?? MOVES['static'];
    return move.propose(start, durationSec);
}
