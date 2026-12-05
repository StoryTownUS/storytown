/* ═══════════════════════════════════════════════════════════════
   previs-1-movements (owner GO 2026-11-29) — the jointed mannequin of the 3D room. Browser only, three.js passed in.
   ONE shared load per motion library (MOTION_LIBRARIES in movements.ts — a LIST, one today), on demand when the room's
   Shot mode opens (the .glb lives in public/motion/, never in the bundle). Uses three.js's own GLTFLoader +
   SkeletonUtils.clone (one skeleton per person) + AnimationMixer — https://github.com/mrdoob/three.js (MIT), unchanged.
   The rig + clips: Quaternius "Universal Animation Library" Standard, CC0 —
   https://quaternius.com/packs/universalanimationlibrary.html (licence text beside the file).
   ═══════════════════════════════════════════════════════════════ */

import type * as THREE_NS from 'three';
import { MOTION_LIBRARIES, type MotionLibrary } from './movements';
import { BODY_BONES, bodyBoneScales, type BodyKindId } from './bodies';

export interface MannequinRig {
    library: MotionLibrary;
    /** The rigged mannequin as loaded — never added to a scene; each person gets `clone(scene)`. */
    scene: THREE_NS.Object3D;
    clips: ReadonlyMap<string, THREE_NS.AnimationClip>;
    /** The mannequin's own height in its file (bind pose, the M_Main body), metres — scaled to the person's height. */
    heightM: number;
    clone: (o: THREE_NS.Object3D) => THREE_NS.Object3D;
}
/** Library id → its loaded rig. */
export type MannequinRigs = ReadonlyMap<string, MannequinRig>;

/** Plain words when the file can't be read: the room shows the old capsules and says this (never silent). */
export const MOVEMENTS_DID_NOT_LOAD_WORDS = 'Movements didn\'t load — showing simple stand-ins.';

/** The rig's own height from its geometry (bind pose): the tallest mesh's bounding box. */
export function rigHeight(root: THREE_NS.Object3D): number {
    let h = 0;
    root.traverse((o) => {
        const g = (o as THREE_NS.Mesh).geometry;
        if (!g) return;
        g.computeBoundingBox();
        h = Math.max(h, g.boundingBox!.max.y - g.boundingBox!.min.y);
    });
    return h;
}

/** Read one library file (a .glb's bytes) into a rig. Exported for the tests (node reads the file). */
export async function rigFromBytes(bytes: ArrayBuffer, library: MotionLibrary): Promise<MannequinRig> {
    const [{ GLTFLoader }, { clone }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/utils/SkeletonUtils.js'),
    ]);
    const gltf = await new GLTFLoader().parseAsync(bytes, '');
    if (!gltf.animations.length) throw new Error(`${library.name} has no movements in it.`);
    const heightM = rigHeight(gltf.scene);
    if (!(heightM > 0.5)) throw new Error(`${library.name}'s mannequin has no body.`);
    return { library, scene: gltf.scene, clips: new Map(gltf.animations.map((c) => [c.name, c])), heightM, clone };
}

let cache: Promise<MannequinRigs> | null = null;

/** Every motion library, loaded ONCE and shared by every person and every open of the room. A failed load is not
 *  kept (the next open tries again); its error goes to the caller (loud). */
export function loadMannequinRigs(): Promise<MannequinRigs> {
    cache ??= (async () => {
        const rigs = new Map<string, MannequinRig>();
        for (const lib of MOTION_LIBRARIES) {
            const res = await fetch(lib.url);
            if (!res.ok) throw new Error(`${lib.name} could not be read (${res.status}).`);
            rigs.set(lib.id, await rigFromBytes(await res.arrayBuffer(), lib));
        }
        return rigs;
    })().catch((err: unknown) => { cache = null; throw err; });
    return cache;
}

/** Free the shared rigs (the room closed). The next open loads again. */
export function disposeMannequinRigs(): void {
    const was = cache;
    cache = null;
    void was?.then((rigs) => rigs.forEach((r) => r.scene.traverse((o) => {
        const m = o as THREE_NS.Mesh;
        m.geometry?.dispose?.();
        const mat = m.material as THREE_NS.Material | THREE_NS.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.();
    }))).catch(() => { /* a failed load holds nothing to free */ });
}

/* ─── previs-1b-bodies: a body kind on the SAME rig (lib/set3d/bodies BODY_KINDS) ───
   Every clip sets every bone's scale + the hips' place each frame, so a body's proportions go INTO its own copy of
   the clip: each scaled bone's scale track × its factor, the hips' position track × the legs (feet stay on the
   floor). One copy per rig × body × clip, kept with the rig (freed with it). */
const bodyClips = new WeakMap<MannequinRig, Map<string, THREE_NS.AnimationClip>>();
const bodyHeights = new WeakMap<MannequinRig, Map<string, number>>();

/** `clip` as `kind`'s body plays it. The adult man (no proportions) = the file's own clip. */
export function bodyClip(THREE: typeof THREE_NS, rig: MannequinRig, kind: BodyKindId, clip: THREE_NS.AnimationClip): THREE_NS.AnimationClip {
    const { scales, hipsLift } = bodyBoneScales(kind);
    if (!Object.keys(scales).length && hipsLift === 1) return clip;
    const memo = bodyClips.get(rig) ?? new Map<string, THREE_NS.AnimationClip>();
    bodyClips.set(rig, memo);
    const key = `${kind}|${clip.name}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const byNode = new Map(Object.entries(scales).map(([b, f]) => [THREE.PropertyBinding.sanitizeNodeName(b), f]));
    const hips = THREE.PropertyBinding.sanitizeNodeName(BODY_BONES.hips);
    const out = clip.clone();
    for (const t of out.tracks) {
        const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(t.name);
        const f = propertyName === 'scale' ? byNode.get(nodeName) : propertyName === 'position' && nodeName === hips ? hipsLift : undefined;
        if (f !== undefined) for (let i = 0; i < t.values.length; i++) t.values[i] *= f;
    }
    memo.set(key, out);
    return out;
}

/** `kind`'s own height on this rig at rest (its proportions applied), in the rig's metres — the whole body is then
 *  scaled to the person's height, so the head top (and the Tab face chip) sit at their real height. */
export function bodyRigHeight(THREE: typeof THREE_NS, rig: MannequinRig, kind: BodyKindId): number {
    const memo = bodyHeights.get(rig) ?? new Map<string, number>();
    bodyHeights.set(rig, memo);
    const hit = memo.get(kind);
    if (hit !== undefined) return hit;
    const measure = (k: BodyKindId) => {
        const o = rig.clone(rig.scene);
        const { scales, hipsLift } = bodyBoneScales(k);
        o.traverse((b) => {
            const f = scales[b.name] ?? Object.entries(scales).find(([n]) => THREE.PropertyBinding.sanitizeNodeName(n) === b.name)?.[1];
            if (f !== undefined) b.scale.multiplyScalar(f);
            if (b.name === THREE.PropertyBinding.sanitizeNodeName(BODY_BONES.hips)) b.position.multiplyScalar(hipsLift);
        });
        o.updateMatrixWorld(true);
        const box = new THREE.Box3();
        o.traverse((m) => { if ((m as THREE_NS.SkinnedMesh).isSkinnedMesh) { const s = m as THREE_NS.SkinnedMesh; s.computeBoundingBox(); box.union(s.boundingBox!.clone().applyMatrix4(s.matrixWorld)); } });
        return box.max.y - box.min.y;
    };
    // as a share of the plain mannequin, so the adult man is exactly the file's own height
    const h = kind === 'adult-man' ? rig.heightM : rig.heightM * (measure(kind) / measure('adult-man'));
    memo.set(kind, h);
    return h;
}
