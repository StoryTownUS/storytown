/* ═══════════════════════════════════════════════════════════════
   blocking-3d (2026-11-29) + blocking-3d-fix (Axon live check + owner "tell them apart without names", 2026-11-29) —
   the Blocking drawn INTO the 3D set (Shot mode of bible/SetViewer.tsx). Browser only: three.js is passed in (the
   viewer's lazy import). Plain three.js meshes (https://github.com/mrdoob/three.js, MIT), no new library:
     person   a matte mannequin (capsule body + head sphere a shade darker, a thin dark outline, real metres:
              FIGURE_HEIGHT_M tall, 0.44 m wide) in THE person colour (lib/coverage/person-colour — the same as their Blocking mark), a floor ring + a facing
              chevron in front of the feet in that colour. Walk END = a faint (0.35) copy + a dashed floor line.
     camera   the scene's OTHER cameras: a small (CAMERA_BOX_M, real size) see-through (CAMERA_OPACITY) slate body + short
              lens with a dark outline (EdgesGeometry) at the shot's height, a thin tripod line to the floor, a faint
              floor cone. A body within CAMERA_NEAR_HIDE_M of the viewer, or covering > 3% of its picture, is hidden
              (hideNearCameras, every frame) —
              polish 2026-11-29: they were "big dark panels" hiding the actors. Never a person colour or shape.
     lights   a hemisphere + one soft directional light inside the group — they light the figures only (Spark's
              splats use their own shader).
   Depth: every figure material is `transparent` with renderOrder FIGURE_ORDER, so it is drawn AFTER Spark's splats
   (transparent, order 0) and the set's collider occluder (makeOccluder, OCCLUDER_ORDER): a wall or counter in front
   of a person hides them.
   Positions are the actions' world spots (components/coverage/blocking-3d-actions roomFigures → set-view.ts
   worldPointOfPlan): metres, floor y 0, x East, z South, yaw 0 = North. Added to the scene ROOT (never under the
   splat's flipped / scaled node). Each pickable mesh carries userData { kind, id }.
   ═══════════════════════════════════════════════════════════════ */

import type * as THREE_NS from 'three';
import type { RoomCamera, RoomPerson } from '@/components/coverage/blocking-3d-actions';
import { movementOf, STAND_MOVEMENT_ID } from './movements';
import { bodyClip, bodyRigHeight, type MannequinRigs } from './mannequin';

const DEG = Math.PI / 180;
const CONE_M = 3;
/** Floor things lie ON the floor. */
export const FLOOR_Y = 0.01;
export const FIGURE_WIDTH_M = 0.44;
export const OCCLUDER_ORDER = 1;
export const FIGURE_ORDER = 2;
/** Walk-end copies. */
export const END_OPACITY = 0.35;
/** Head colour = body colour × this (a shade darker). */
export const HEAD_SHADE = 0.78;
/** The mannequin's thin dark outline. */
export const OUTLINE_M = 0.012;
export const OUTLINE_COLOUR = 0x15181c;
/** Cameras: dark body, slate lens + cone — no person colour is near these. */
export const CAMERA_BODY = 0x2a2f36;
export const CAMERA_SLATE = 0x7d8796;

export type FigureKind = 'person' | 'personEnd' | 'camera';
export interface FigureTag {
    kind: FigureKind; id: string; text: string;
    /** World point of the tag = the TOP of the body (the chip sits just above it). */
    at: [number, number, number];
    colour?: string; faint?: boolean;
}

/** three.js turns +y counter-clockwise from above; yaw turns clockwise (North → East). Local forward = −z. */
export const rotationOfYaw = (yawDeg: number) => -yawDeg * DEG;

function mats(THREE: typeof THREE_NS, opacity: number) {
    const all: THREE_NS.Material[] = [];
    const std = (color: THREE_NS.ColorRepresentation) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, transparent: true, opacity, depthWrite: opacity >= 1 }); all.push(m); return m; };
    const flat = (color: THREE_NS.ColorRepresentation, o = opacity) => { const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false }); all.push(m); return m; };
    return { std, flat };
}

function person(THREE: typeof THREE_NS, p: Pick<RoomPerson, 'heightM' | 'colour'>, opacity: number, kind: FigureKind, id: string) {
    const g = new THREE.Group();
    const { std, flat } = mats(THREE, opacity);
    const r = FIGURE_WIDTH_M / 2;
    const headR = 0.12;
    const bodyTop = p.heightM - 2 * headR - 0.03; // a neck gap
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.2, bodyTop - 2 * r), 6, 16), std(p.colour));
    body.position.y = bodyTop / 2;
    // the head a shade darker than the body, so face vs body reads
    const head = new THREE.Mesh(new THREE.SphereGeometry(headR, 20, 14), std(new THREE.Color(p.colour).multiplyScalar(HEAD_SHADE)));
    head.position.y = p.heightM - headR;
    head.name = 'head';
    // a thin dark outline (the "inverted hull": the back faces of a slightly bigger copy) so a person in front of a
    // same-coloured wall still reads
    const hull = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOUR, side: THREE.BackSide, transparent: true, opacity: opacity * 0.9, depthWrite: false });
    const outlines = [body, head].map((m) => {
        const o = new THREE.Mesh(m.geometry, hull);
        o.position.copy(m.position);
        const bb = (m.geometry.computeBoundingBox(), m.geometry.boundingBox!);
        o.scale.set(1 + (2 * OUTLINE_M) / (bb.max.x - bb.min.x), 1 + (2 * OUTLINE_M) / (bb.max.y - bb.min.y), 1 + (2 * OUTLINE_M) / (bb.max.z - bb.min.z));
        o.name = 'outline';
        return o;
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.36, 40), flat(p.colour, Math.min(0.9, opacity)));
    ring.rotation.x = -Math.PI / 2;
    ring.name = 'ring'; // previs-3-print: PRINT_DROP_NAMES
    ring.position.y = FLOOR_Y;
    // the facing chevron on the floor in front of the feet (local −z = forward)
    const chev = new THREE.Shape();
    chev.moveTo(0, 0.62); chev.lineTo(-0.16, 0.4); chev.lineTo(0, 0.47); chev.lineTo(0.16, 0.4); chev.closePath();
    const chevron = new THREE.Mesh(new THREE.ShapeGeometry(chev), flat(p.colour, Math.min(0.95, opacity)));
    chevron.rotation.x = -Math.PI / 2; // shape +y → world −z
    chevron.name = 'chevron';
    chevron.position.y = FLOOR_Y + 0.002;
    for (const m of [body, head, ...outlines, ring, chevron]) { m.userData = { kind, id }; m.renderOrder = FIGURE_ORDER; g.add(m); }
    body.name = 'body';
    g.userData = { kind, id };
    return g;
}

/** previs-1-movements: in the mannequin's file, everything above this (bind pose, metres) is the head — tinted
 *  HEAD_SHADE darker in the shader, since the body is one skinned mesh. */
export const MANNEQUIN_HEAD_FROM_Y = 1.55;

/** The body material: the person's colour, the head a shade darker (one skinned mesh, so by the bind-pose height). */
function headShaded(m: THREE_NS.MeshStandardMaterial): THREE_NS.MeshStandardMaterial {
    m.onBeforeCompile = (sh) => {
        sh.vertexShader = 'varying float vStHead;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\nvStHead = step(${MANNEQUIN_HEAD_FROM_Y.toFixed(3)}, position.y);`);
        sh.fragmentShader = 'varying float vStHead;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb *= mix(1.0, ${HEAD_SHADE.toFixed(3)}, vStHead);`);
    };
    m.customProgramCacheKey = () => 'st-mannequin-head';
    return m;
}

/** The thin dark outline of a skinned body: back faces pushed out along the (skinned) normal. */
function outlineOf(THREE: typeof THREE_NS, opacity: number, widthInRig: number): THREE_NS.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOUR, side: THREE.BackSide, transparent: true, opacity: opacity * 0.9, depthWrite: false });
    m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <skinning_vertex>', `#include <skinning_vertex>\ntransformed += normalize(objectNormal) * ${widthInRig.toFixed(4)};`);
    };
    m.customProgramCacheKey = () => `st-mannequin-outline-${widthInRig.toFixed(4)}`;
    return m;
}

/** previs-1-movements: the jointed mannequin (its own skeleton, SkeletonUtils.clone) in the person's body kind
 *  (previs-1b-bodies) scaled to the person's height,
 *  in their colour (joints + head a shade darker), the thin outline, playing `movementId` IN PLACE — a loop goes round,
 *  a one-off (Sit down, Stand up) holds its last frame. Floor ring + chevron as the capsule's. null = no rig / clip. */
function mannequin(
    THREE: typeof THREE_NS, rigs: MannequinRigs, p: Pick<RoomPerson, 'heightM' | 'colour' | 'body'>, movementId: string, opacity: number, kind: FigureKind, id: string,
    /** previs-2c-steps: the other clips their steps play (weight 0 until poseMannequin gives them one). */
    more: readonly string[] = [],
): { g: THREE_NS.Group; mixer: THREE_NS.AnimationMixer } | null {
    const mv = movementOf(movementId) ?? movementOf(STAND_MOVEMENT_ID)!;
    const rig = rigs.get(mv.library);
    const fileClip = rig?.clips.get(mv.clip);
    if (!rig || !fileClip) return null;
    // previs-1b-bodies: the person's body kind = its proportions baked into its copy of the clip (same rig: every
    // movement plays on every body). ponytail: BodyKind.mesh is the movements' own library today; a body on another
    // rig would need a retarget here.
    const clip = bodyClip(THREE, rig, p.body, fileClip);
    const g = new THREE.Group();
    const { std, flat } = mats(THREE, opacity);
    const body = rig.clone(rig.scene);
    const scale = p.heightM / bodyRigHeight(THREE, rig, p.body);
    body.scale.setScalar(scale);
    body.name = 'body';
    const main = headShaded(std(p.colour) as THREE_NS.MeshStandardMaterial);
    const joints = std(new THREE.Color(p.colour).multiplyScalar(HEAD_SHADE));
    const hull = outlineOf(THREE, opacity, OUTLINE_M / scale);
    const skinned: THREE_NS.SkinnedMesh[] = [];
    body.traverse((o) => { if ((o as THREE_NS.SkinnedMesh).isSkinnedMesh) skinned.push(o as THREE_NS.SkinnedMesh); });
    for (const m of skinned) {
        const was = m.material as THREE_NS.Material;
        m.material = was.name === 'M_Joints' ? joints : main;
        const o = new THREE.SkinnedMesh(m.geometry, hull);
        o.bind(m.skeleton, m.bindMatrix);
        o.name = 'outline';
        o.userData = { kind, id, shared: true };
        o.frustumCulled = false; o.renderOrder = FIGURE_ORDER;
        m.parent!.add(o);
        // geometry is the rig's (shared by every person): disposeFigures leaves it to disposeMannequinRigs
        m.userData = { kind, id, shared: true };
        m.frustumCulled = false; m.renderOrder = FIGURE_ORDER;
    }
    const mixer = new THREE.AnimationMixer(body);
    const actions = new Map<string, THREE_NS.AnimationAction>();
    for (const id2 of [mv.id, ...more]) {
        const m2 = id2 === mv.id ? mv : movementOf(id2);
        const c2 = m2 && m2.library === mv.library ? rig.clips.get(m2.clip) : undefined;
        if (!m2 || !c2 || actions.has(m2.id)) continue;
        const act = mixer.clipAction(m2 === mv ? clip : bodyClip(THREE, rig, p.body, c2));
        if (!m2.loops) { act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; }
        act.play();
        if (m2 !== mv) act.setEffectiveWeight(0);
        actions.set(m2.id, act);
    }
    mixer.update(0);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.36, 40), flat(p.colour, Math.min(0.9, opacity)));
    ring.rotation.x = -Math.PI / 2;
    ring.name = 'ring'; // previs-3-print: PRINT_DROP_NAMES
    ring.position.y = FLOOR_Y;
    const chev = new THREE.Shape();
    chev.moveTo(0, 0.62); chev.lineTo(-0.16, 0.4); chev.lineTo(0, 0.47); chev.lineTo(0.16, 0.4); chev.closePath();
    const chevron = new THREE.Mesh(new THREE.ShapeGeometry(chev), flat(p.colour, Math.min(0.95, opacity)));
    chevron.rotation.x = -Math.PI / 2;
    chevron.name = 'chevron';
    chevron.position.y = FLOOR_Y + 0.002;
    for (const m of [ring, chevron]) { m.userData = { kind, id }; m.renderOrder = FIGURE_ORDER; }
    // Pick target (live 2026-11-30: clicking / right-clicking a mannequin's BODY did nothing — a SkinnedMesh's raycast
    // tests its bind-pose bounds, which miss once the rig is scaled / posed). An invisible column the person's height:
    // never drawn into a picture (colorWrite / depthWrite off), only hit by the pointer ray.
    const pick = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.3, p.heightM, 12),
        new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, transparent: true, opacity: 0 }),
    );
    pick.position.y = FLOOR_Y + p.heightM / 2;
    pick.name = 'pick';
    pick.userData = { kind, id };
    // the file's mannequin faces +z; our figures face local −z (North at yaw 0)
    body.rotation.y = Math.PI;
    g.add(body, ring, chevron, pick);
    g.userData = { kind, id, movement: mv.id, body: p.body, clipActions: actions };
    return { g, mixer };
}

/** previs-2c-steps: a mannequin at one frame of previsFrameAt — its clip at its time (weight 1), and the clip before it
 *  fading out (`fade`, weight → 0 over STEP_FADE_S). Deterministic (each action's time is SET, then mixer.update(0)):
 *  the same t draws the same pose (Print). A clip the figure wasn't built with falls back to its own. */
export function poseMannequin(
    figure: THREE_NS.Object3D, mixer: THREE_NS.AnimationMixer,
    now: { movementId: string; clipTimeS: number }, fade?: { movementId: string; clipTimeS: number; weight: number },
): void {
    const acts = figure.userData.clipActions as Map<string, THREE_NS.AnimationAction> | undefined;
    if (!acts?.size) { mixer.setTime(now.clipTimeS); return; }
    const main = acts.get(now.movementId) ?? acts.get(figure.userData.movement as string)!;
    const out = fade ? acts.get(fade.movementId) : undefined;
    for (const a of acts.values()) { a.enabled = true; a.setEffectiveWeight(0); }
    const w = out && out !== main ? Math.max(0, Math.min(1, fade!.weight)) : 0;
    if (out && out !== main) { out.time = Math.max(0, fade!.clipTimeS); out.setEffectiveWeight(w); }
    main.time = Math.max(0, now.clipTimeS);
    main.setEffectiveWeight(1 - w);
    mixer.update(0);
}

/** A camera marker's body (m: wide × high × long, lens along −z) — real size, so it never fills the view. */
export const CAMERA_BOX_M = { w: 0.12, h: 0.15, d: 0.25 } as const;
export const CAMERA_LENS_M = { r: 0.04, len: 0.08 } as const;
/** Camera markers are see-through: they never hide a person. */
export const CAMERA_OPACITY = 0.55;
/** A camera body closer than this to where you stand is not drawn (only its floor cone). */
export const CAMERA_NEAR_HIDE_M = 1.2;

function camera(THREE: typeof THREE_NS, c: RoomCamera) {
    const g = new THREE.Group();
    const { std, flat } = mats(THREE, CAMERA_OPACITY);
    const marker = new THREE.Group(); // body + lens + outline + tripod: hidden when you stand next to it
    marker.name = 'camera-marker';
    marker.position.y = c.heightM;
    const bodyGeo = new THREE.BoxGeometry(CAMERA_BOX_M.w, CAMERA_BOX_M.h, CAMERA_BOX_M.d);
    const body = new THREE.Mesh(bodyGeo, std(CAMERA_SLATE));
    const lensGeo = new THREE.CylinderGeometry(CAMERA_LENS_M.r, CAMERA_LENS_M.r * 1.2, CAMERA_LENS_M.len, 16);
    const lens = new THREE.Mesh(lensGeo, std(CAMERA_SLATE));
    lens.rotation.x = Math.PI / 2;
    lens.position.z = -(CAMERA_BOX_M.d + CAMERA_LENS_M.len) / 2;
    // the outline (three's EdgesGeometry) so it reads as an object, not a slab
    const edgeMat = new THREE.LineBasicMaterial({ color: CAMERA_BODY, transparent: true, opacity: 0.9, depthWrite: false });
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeo), edgeMat);
    const lensEdges = new THREE.LineSegments(new THREE.EdgesGeometry(lensGeo, 30), edgeMat.clone());
    lensEdges.rotation.copy(lens.rotation); lensEdges.position.copy(lens.position);
    // a thin tripod line to the floor: it is standing there
    const tripod = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -CAMERA_BOX_M.h / 2, 0), new THREE.Vector3(0, FLOOR_Y - c.heightM, 0)]),
        new THREE.LineBasicMaterial({ color: CAMERA_SLATE, transparent: true, opacity: CAMERA_OPACITY, depthWrite: false }),
    );
    marker.add(body, lens, edges, lensEdges, tripod);
    const half = (c.hFovDeg / 2) * DEG;
    const fan = new THREE.Shape();
    fan.moveTo(0, 0);
    fan.lineTo(Math.sin(-half) * CONE_M, Math.cos(half) * CONE_M);
    fan.lineTo(Math.sin(half) * CONE_M, Math.cos(half) * CONE_M);
    fan.closePath();
    const cone = new THREE.Mesh(new THREE.ShapeGeometry(fan), flat(CAMERA_SLATE, 0.12));
    cone.rotation.x = -Math.PI / 2; // shape +y → world −z (forward)
    cone.position.y = FLOOR_Y;
    for (const m of [body, lens, edges, lensEdges, tripod, cone]) { m.userData = { kind: 'camera', id: c.lineId }; m.renderOrder = FIGURE_ORDER; }
    g.add(marker, cone);
    g.userData = { kind: 'camera', id: c.lineId };
    return g;
}

/** The most of the picture a camera marker may cover (owner 2026-11-29: "never block the view"). */
export const CAMERA_MAX_FRAME_SHARE = 0.03;

/** A screen box in NDC (−1..1) of some meshes, + how far the nearest corner is from the eye; null when any corner
 *  reaches behind the lens. */
function screenBox(THREE: typeof THREE_NS, meshes: readonly THREE_NS.Object3D[], view: THREE_NS.Camera): { x0: number; y0: number; x1: number; y1: number; near: number } | null {
    const box = new THREE.Box3();
    for (const m of meshes) { m.updateWorldMatrix(true, false); box.expandByObject(m); }
    if (box.isEmpty()) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, near = Infinity;
    const v = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
        const z = v.clone().applyMatrix4(view.matrixWorldInverse).z;
        if (z >= 0) return null;
        near = Math.min(near, -z);
        v.project(view);
        x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    }
    return { x0, y0, x1, y1, near };
}

const meshesOf = (o: THREE_NS.Object3D) => o.children.filter((m) => (m as THREE_NS.Mesh).isMesh);

/** How much of `view`'s picture (0..1) a camera marker's body + lens covers (its screen box, clipped to the frame). */
export function cameraFrameShare(THREE: typeof THREE_NS, marker: THREE_NS.Object3D, view: THREE_NS.Camera): number {
    const b = screenBox(THREE, meshesOf(marker), view);
    if (!b) return 1; // reaches behind the lens = all over you
    const w = Math.max(0, Math.min(1, b.x1) - Math.max(-1, b.x0)), h = Math.max(0, Math.min(1, b.y1) - Math.max(-1, b.y0));
    return (w * h) / 4;
}

/** set-viewer-loading (owner 2026-11-29): a camera marker drawn IN FRONT of a person (screen boxes overlap, the marker
 *  nearer) fades to this opacity while it overlaps — "camera markers step aside". */
export const CAMERA_STEP_ASIDE_OPACITY = 0.15;

/** Hide each camera body (its floor cone stays) standing closer than CAMERA_NEAR_HIDE_M to the viewing camera, or
 *  that would cover more than CAMERA_MAX_FRAME_SHARE of its picture (a long lens); fade one that sits in front of a
 *  person to CAMERA_STEP_ASIDE_OPACITY. The viewer calls it every frame. */
export function hideNearCameras(THREE: typeof THREE_NS, group: THREE_NS.Object3D | null, view: THREE_NS.Camera): void {
    if (!group) return;
    const eye = view.getWorldPosition(new THREE.Vector3());
    const people = group.children
        .filter((g) => g.userData.kind === 'person' || g.userData.kind === 'personEnd')
        .map((g) => screenBox(THREE, g.children.filter((m) => m.name === 'body' || m.name === 'head'), view))
        .filter((b): b is NonNullable<typeof b> => !!b);
    group.traverse((o) => {
        if (o.name !== 'camera-marker') return;
        o.visible = o.getWorldPosition(new THREE.Vector3()).distanceTo(eye) >= CAMERA_NEAR_HIDE_M && cameraFrameShare(THREE, o, view) <= CAMERA_MAX_FRAME_SHARE;
        const b = o.visible ? screenBox(THREE, meshesOf(o), view) : null;
        const aside = !!b && people.some((p) => b.near < p.near && b.x0 < p.x1 && p.x0 < b.x1 && b.y0 < p.y1 && p.y0 < b.y1);
        o.traverse((m) => {
            const mat = (m as THREE_NS.Mesh).material as THREE_NS.Material | undefined;
            if (!mat || Array.isArray(mat)) return;
            if (mat.userData.baseOpacity === undefined) mat.userData.baseOpacity = mat.opacity;
            mat.opacity = aside ? Math.min(mat.userData.baseOpacity as number, CAMERA_STEP_ASIDE_OPACITY) : (mat.userData.baseOpacity as number);
        });
    });
}

/** The figures of one shot as one group (dispose with disposeFigures). Tags = where the HTML chips go (names are an
 *  extra: hover / Tab). */
export function buildBlockingFigures(
    THREE: typeof THREE_NS, figs: { people: readonly RoomPerson[]; cameras: readonly RoomCamera[]; labels: boolean },
    /** previs-1-movements: the loaded mannequin rigs; null / missing = the capsule stand-ins (loading, or it failed). */
    rigs?: MannequinRigs | null,
): { group: THREE_NS.Group; tags: FigureTag[]; mixers: THREE_NS.AnimationMixer[] } {
    const group = new THREE.Group();
    const tags: FigureTag[] = [];
    const mixers: THREE_NS.AnimationMixer[] = [];
    const figure = (p: RoomPerson, movementId: string, opacity: number, kind: FigureKind) => {
        const m = rigs ? mannequin(THREE, rigs, p, movementId, opacity, kind, p.id, kind === 'person' ? p.moves ?? [] : []) : null;
        if (m) { mixers.push(m.mixer); return m.g; }
        return person(THREE, p, opacity, kind, p.id);
    };
    const hemi = new THREE.HemisphereLight(0xffffff, 0x6b6257, 1.6);
    const sun = new THREE.DirectionalLight(0xffffff, 1.1);
    sun.position.set(2, 5, 3);
    group.add(hemi, sun);
    for (const p of figs.people) {
        const g = figure(p, p.action, 1, 'person');
        g.position.set(p.at.x, 0, p.at.z);
        g.rotation.y = rotationOfYaw(p.yawDeg);
        group.add(g);
        tags.push({ kind: 'person', id: p.id, text: p.name, colour: p.colour, at: [p.at.x, p.heightM, p.at.z] });
        if (p.end) {
            const e = figure(p, STAND_MOVEMENT_ID, END_OPACITY, 'personEnd'); // they arrived: the end copy stands
            e.position.set(p.end.x, 0, p.end.z);
            e.rotation.y = rotationOfYaw(p.end.yawDeg);
            group.add(e);
            const line = new THREE.Line(
                new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(p.at.x, FLOOR_Y, p.at.z), new THREE.Vector3(p.end.x, FLOOR_Y, p.end.z)]),
                new THREE.LineDashedMaterial({ color: p.colour, dashSize: 0.2, gapSize: 0.12, transparent: true, opacity: 0.8, depthWrite: false }),
            );
            line.computeLineDistances();
            line.renderOrder = FIGURE_ORDER;
            group.add(line);
            tags.push({ kind: 'personEnd', id: p.id, text: `${p.name} (ends)`, colour: p.colour, at: [p.end.x, p.heightM, p.end.z], faint: true });
        }
    }
    for (const c of figs.cameras) {
        const g = camera(THREE, c);
        g.position.set(c.at.x, 0, c.at.z);
        g.rotation.y = rotationOfYaw(c.yawDeg);
        group.add(g);
        tags.push({ kind: 'camera', id: c.lineId, text: c.name, at: [c.at.x, c.heightM + 0.1, c.at.z] });
    }
    return { group, tags, mixers };
}

/** previs-3-print: what a Print never draws — the floor ring, the facing chevron, the outline, the pick column. */
export const PRINT_DROP_NAMES: readonly string[] = ['ring', 'chevron', 'outline', 'pick'];

/** previs-3-print: the figures a printed take draws = the shot's people as coloured mannequins ONLY (+ the figure
 *  lights): no walk-end copy, no dashed line, no other cameras, no PRINT_DROP_NAMES. Each person's figure + mixer by
 *  id. No rigs → thrown (a print is never capsules). */
export function buildPrintFigures(
    THREE: typeof THREE_NS, people: readonly RoomPerson[], rigs: MannequinRigs | null | undefined,
): { group: THREE_NS.Group; personObj: Map<string, THREE_NS.Object3D>; mixerOf: Map<string, THREE_NS.AnimationMixer> } {
    if (!rigs) throw new Error('The movements did not load — a previs can\'t be printed without them.');
    const built = buildBlockingFigures(THREE, { people: people.map((p) => ({ ...p, end: undefined })), cameras: [], labels: false }, rigs);
    const drop: THREE_NS.Object3D[] = [];
    built.group.traverse((o) => { if (PRINT_DROP_NAMES.includes(o.name)) drop.push(o); });
    for (const o of drop) o.removeFromParent();
    const personObj = new Map<string, THREE_NS.Object3D>();
    for (const c of built.group.children) if (c.userData.kind === 'person') personObj.set(c.userData.id, c);
    const mixerOf = new Map<string, THREE_NS.AnimationMixer>();
    for (const m of built.mixers) { const g = (m.getRoot() as THREE_NS.Object3D).parent; if (g?.userData.kind === 'person') mixerOf.set(g.userData.id, m); }
    built.group.name = 'previs-print';
    return { group: built.group, personObj, mixerOf };
}

/** previs-2b: how far THIS shot's frame outline reaches (m) in Free view — what the lens sees, see-through. */
export const FRUSTUM_M = 1.5;
/** previs-2b: the END keyframe camera is drawn this faint (the START is solid). */
export const KEY_END_OPACITY = 0.35;
export interface KeyCamera { pos: readonly [number, number, number]; aim: readonly [number, number, number]; vFovDeg: number; hFovDeg: number }

/** previs-2b: Free view — THIS shot's camera keyframes: START = the small slate camera (the same marker as the other
 *  cameras) + its frame outline (three's own CameraHelper of a camera FRUSTUM_M deep, MIT); END = the same, faint
 *  (KEY_END_OPACITY); a dashed line between. A still shot = the start only. Group name 'shot-camera-keys'. */
export function buildShotCameraKeys(THREE: typeof THREE_NS, keys: { lineId: string; name: string; start: KeyCamera; end?: KeyCamera | null; aspect: number }): THREE_NS.Group {
    const group = new THREE.Group();
    group.name = 'shot-camera-keys';
    const one = (k: KeyCamera, faint: boolean) => {
        const yawDeg = Math.atan2(k.aim[0] - k.pos[0], -(k.aim[2] - k.pos[2])) / DEG; // 0 = North (−z), 90 = East
        const g = camera(THREE, { lineId: keys.lineId, name: keys.name, at: { x: k.pos[0], z: k.pos[2] }, yawDeg, hFovDeg: k.hFovDeg, heightM: k.pos[1] });
        g.position.set(k.pos[0], 0, k.pos[2]);
        g.rotation.y = rotationOfYaw(yawDeg);
        g.userData = { kind: 'shotCamera', id: keys.lineId, end: faint };
        g.traverse((o) => { o.userData = { kind: 'shotCamera', id: keys.lineId }; });
        const lens = new THREE.PerspectiveCamera(k.vFovDeg, keys.aspect, 0.05, FRUSTUM_M);
        lens.position.set(k.pos[0], k.pos[1], k.pos[2]);
        lens.lookAt(k.aim[0], k.aim[1], k.aim[2]);
        lens.updateMatrixWorld(true);
        const frame = new THREE.CameraHelper(lens);
        frame.setColors(new THREE.Color(CAMERA_SLATE), new THREE.Color(CAMERA_SLATE), new THREE.Color(CAMERA_SLATE), new THREE.Color(CAMERA_SLATE), new THREE.Color(CAMERA_BODY));
        frame.update();
        frame.renderOrder = FIGURE_ORDER;
        const fm = frame.material as THREE_NS.LineBasicMaterial;
        fm.transparent = true; fm.opacity = faint ? KEY_END_OPACITY : 0.9; fm.depthWrite = false;
        if (faint) g.traverse((o) => {
            const m = (o as THREE_NS.Mesh).material as THREE_NS.Material | undefined;
            if (m && 'opacity' in m) { m.transparent = true; m.opacity *= KEY_END_OPACITY; }
        });
        group.add(g, frame);
    };
    one(keys.start, false);
    if (keys.end) {
        one(keys.end, true);
        const line = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...keys.start.pos), new THREE.Vector3(...keys.end.pos)]),
            new THREE.LineDashedMaterial({ color: CAMERA_SLATE, dashSize: 0.15, gapSize: 0.1, transparent: true, opacity: 0.8, depthWrite: false }),
        );
        line.computeLineDistances();
        line.renderOrder = FIGURE_ORDER;
        group.add(line);
    }
    return group;
}

/** The set's collider (room shape .glb, already parsed by three's GLTFLoader) as an INVISIBLE depth-only occluder,
 *  placed like the splat (set-scene makeSplat: 180° about X, metricScaleFactor, groundPlaneOffset). Drawn after the
 *  splats, before the figures. */
export function makeOccluder(THREE: typeof THREE_NS, root: THREE_NS.Object3D, set: { metricScaleFactor?: number; groundPlaneOffset?: number }): THREE_NS.Object3D {
    const mat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true, side: THREE.DoubleSide });
    root.traverse((o) => {
        const m = o as THREE_NS.Mesh;
        if (!m.isMesh) return;
        m.material = mat;
        m.renderOrder = OCCLUDER_ORDER;
    });
    const holder = new THREE.Group();
    holder.add(root);
    holder.quaternion.set(1, 0, 0, 0);
    holder.scale.setScalar(set.metricScaleFactor ?? 1);
    holder.position.y = set.groundPlaneOffset ?? 0;
    holder.name = 'set-occluder';
    return holder;
}

/** Where a tag's world point lands on the stage (px, same camera as the render), or null when it is behind the
 *  camera or off the picture. */
export function tagScreenSpot(THREE: typeof THREE_NS, camera: THREE_NS.Camera, at: readonly [number, number, number], w: number, h: number): { x: number; y: number } | null {
    const v = new THREE.Vector3(...at);
    if (v.clone().applyMatrix4(camera.matrixWorldInverse).z >= 0) return null; // behind the camera (it looks down −z)
    v.project(camera);
    if (Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) return null;
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
}

/** Free every geometry / material of a figures group. */
export function disposeFigures(group: THREE_NS.Object3D): void {
    group.traverse((o) => {
        const m = o as THREE_NS.Mesh;
        if (!m.userData.shared) m.geometry?.dispose?.(); // a mannequin's geometry is the shared rig's (disposeMannequinRigs)
        const mat = m.material as THREE_NS.Material | THREE_NS.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.();
    });
    group.removeFromParent();
}

/** The picked figure under a ray (the nearest mesh with userData.kind), or null. */
export function figureUnder(hits: readonly THREE_NS.Intersection[]): { kind: FigureKind; id: string } | null {
    // Live 2026-11-30: clicks on people did nothing — three.js picks LINES within 1 m of the ray (Raycaster's default
    // Line threshold), so the camera markers' outlines / frame lines and the shot camera you look through (right in
    // front of you) always came first. Only solid surfaces count, and a person under the pointer wins over a camera.
    let camera: { kind: FigureKind; id: string } | null = null;
    for (const h of hits) {
        const o = h.object as THREE_NS.Object3D & { isLine?: boolean; isPoints?: boolean };
        if (o.isLine || o.isPoints || o.type === 'CameraHelper') continue;
        const d = o.userData as { kind?: FigureKind; id?: string };
        if ((d.kind === 'person' || d.kind === 'personEnd') && d.id) return { kind: d.kind, id: d.id };
        if (d.kind === 'camera' && d.id && !camera) camera = { kind: d.kind, id: d.id };
    }
    return camera;
}
