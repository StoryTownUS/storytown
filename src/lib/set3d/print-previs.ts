/* ═══════════════════════════════════════════════════════════════
   previs-3-print (owner GO + autopilot 2026-11-30) — draw ONE take of a shot, frame by frame, OFFSCREEN (browser only).
   Its own renderer + canvas (render-set-view withLoadedSet — the same splat load + cache + one-at-a-time line as the
   shot pictures), NEVER the visible room's: the user keeps working, may close the room; the print still finishes.

     renderPrevisTake(job)   → { previs, guide } — two MP4 Blobs of the SAME frames (one take):
       Previs        the splat room + the people as coloured mannequins (blocking-figures buildPrintFigures: no rings,
                     chevrons, outlines, names, other cameras, frustums, walk-end copies — those are HTML or never added)
       Motion guide  depth of the same frames, greyscale, near = light. Spark splats write no depth, so the guide is the
                     room's SHAPE mesh (the collider, makeOccluder) + the mannequins (`guideOf` says which; no room
                     shape saved → people only).
   Each frame = previsFrameAt(cov, lineId, i / fps, ctx) — deterministic, not real time. Encoded by mp4-encode (ffmpeg.wasm,
   loaded on demand). Loud: no WebGL (NO_WEBGL_WORDS), blank first frame (BLANK_SET_VIEW_WORDS), movements not loaded,
   ffmpeg failed — thrown in plain words; never a file from a failed draw.
   ═══════════════════════════════════════════════════════════════ */

import type * as THREE_NS from 'three';
import type { SceneCoverage } from '@/lib/coverage/model';
import type { LocationSet3D } from '@/lib/coverage/location-set';
import type { RoomPerson } from '@/components/coverage/blocking-3d-actions';
import { previsFrameAt, type PrevisContext } from './previs';
import type { PrevisTake } from './previs-print';

export interface PrintJob {
    cov: SceneCoverage;
    lineId: string;
    ctx: PrevisContext;
    /** The set: its splat MediaKey, the set record, and its room-shape (collider) MediaKey if saved. */
    worldRef: string;
    set: LocationSet3D;
    roomShapeKey?: string;
    people: readonly RoomPerson[];
    width: number;
    height: number;
    fps: number;
    /** Frame times (printFrameTimes). */
    times: readonly number[];
    /** After each frame is handed to the encoder: which file, frames done of `times.length`. */
    onFrame?: (file: 'previs' | 'guide', done: number) => void;
}

/** Spark sorts its splats on a worker: a few turns of the event loop per frame let the sort catch up with the camera.
 *  ponytail: fixed turns per frame (timers, not animation frames — a hidden tab still prints, only slower); measure
 *  Spark's sort-done signal if a fast camera move shows smearing. */
export const PRINT_SETTLE_TURNS = 3;
/** The guide's depth runs from the near clip (white) to this far (black), metres. ponytail: one far for every room. */
export const GUIDE_FAR_M = 20;
const turn = () => new Promise<void>((r) => setTimeout(r, 0));

/** three.js's own MeshDepthMaterial (MIT), its one output line changed to LINEAR depth between near and far, near = white. */
export function linearDepthMaterial(THREE: typeof THREE_NS, near: number, far: number): THREE_NS.MeshDepthMaterial {
    const m = new THREE.MeshDepthMaterial();
    m.onBeforeCompile = (sh) => {
        sh.uniforms.uNear = { value: near };
        sh.uniforms.uFar = { value: far };
        sh.fragmentShader = sh.fragmentShader
            .replace('void main() {', 'uniform float uNear;\nuniform float uFar;\nvoid main() {')
            .replace('gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
                'float linD = ( -perspectiveDepthToViewZ( fragCoordZ, uNear, uFar ) - uNear ) / ( uFar - uNear );\n\t\tgl_FragColor = vec4( vec3( 1.0 - clamp( linD, 0.0, 1.0 ) ), 1.0 );');
    };
    m.customProgramCacheKey = () => `st-linear-depth-${near}-${far}`;
    return m;
}

export async function renderPrevisTake(job: PrintJob): Promise<{ previs: Blob; guide: Blob; guideOf: PrevisTake['guideOf'] }> {
    const THREE = await import('three');
    const [{ withLoadedSet, applySetViewCamera, SETTLE_FRAMES, SET_VIEW_NEAR_M, samplePixels, assertSetViewNotBlank, NO_WEBGL_WORDS }, { buildPrintFigures, disposeFigures, makeOccluder, poseMannequin, rotationOfYaw }, { loadMannequinRigs }, { encodeFramesToMp4, loadMp4Ffmpeg }, { getMedia }] = await Promise.all([
        import('./render-set-view'), import('./blocking-figures'), import('./mannequin'), import('./mp4-encode'), import('@/lib/media-store'),
    ]);
    const first = previsFrameAt(job.cov, job.lineId, job.times[0] ?? 0, job.ctx).camera;
    const req = { worldRef: job.worldRef, set: job.set, width: job.width, height: job.height, camera: { position: first.pos, look: first.aim, vFovDeg: first.vFovDeg } };
    // loud before any drawing: the movements and the video maker (both on demand)
    const [rigs, ffmpeg] = await Promise.all([loadMannequinRigs(), loadMp4Ffmpeg()]);
    // the room's shape for the guide (+ hiding people behind walls in the Previs) — optional: no shape = people only
    let occluder: THREE_NS.Object3D | null = null;
    if (job.roomShapeKey) {
        const glb = await getMedia(job.roomShapeKey);
        if (glb?.size) {
            const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
            occluder = makeOccluder(THREE, (await new GLTFLoader().parseAsync(await glb.arrayBuffer(), '')).scene, job.set);
        }
    }
    return withLoadedSet(req, async (s) => {
        const figs = buildPrintFigures(THREE, job.people, rigs);
        const ours = [figs.group, ...(occluder ? [occluder] : [])];
        s.scene.add(...ours);
        const depth = linearDepthMaterial(THREE, SET_VIEW_NEAR_M, GUIDE_FAR_M);
        const wasBg = s.scene.background;
        try {
            const drawAt = async (i: number, settle: number) => {
                const f = previsFrameAt(job.cov, job.lineId, job.times[i], job.ctx);
                for (const p of f.people) {
                    const o = figs.personObj.get(p.id);
                    if (!o) continue;
                    o.position.set(p.pos.x, 0, p.pos.z);
                    o.rotation.y = rotationOfYaw(p.facing);
                    const mx = figs.mixerOf.get(p.id);
                    if (mx) poseMannequin(o, mx, p, p.fade);
                }
                applySetViewCamera(s.camera, { ...req, camera: { position: f.camera.pos, look: f.camera.aim, vFovDeg: f.camera.vFovDeg } });
                for (let k = 0; k < settle; k++) { s.renderer.render(s.scene, s.camera); await turn(); }
                s.renderer.render(s.scene, s.camera);
                if (s.renderer.getContext().isContextLost()) throw new Error(NO_WEBGL_WORDS);
            };
            const grab = () => new Promise<Uint8Array>((resolve, reject) => s.canvas.toBlob(
                (b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject) : reject(new Error('A previs frame could not be read from the 3D drawing.'))),
                'image/jpeg', 0.92));
            async function* frames(file: 'previs' | 'guide') {
                for (let i = 0; i < job.times.length; i++) {
                    await drawAt(i, i === 0 && file === 'previs' ? SETTLE_FRAMES : file === 'previs' ? PRINT_SETTLE_TURNS : 0);
                    if (i === 0 && file === 'previs') assertSetViewNotBlank(samplePixels(s.canvas)); // a black room is never printed
                    yield await grab();
                }
            }
            const previs = await encodeFramesToMp4(frames('previs'), { fps: job.fps, ext: 'jpg', ffmpeg, onFrame: (n) => job.onFrame?.('previs', n) });
            // the Motion guide: only the people + the room's shape, every surface its linear depth, on black (far)
            const hidden = s.scene.children.filter((c) => !ours.includes(c) && c.visible);
            for (const c of hidden) c.visible = false;
            s.scene.overrideMaterial = depth;
            s.scene.background = new THREE.Color(0x000000);
            try {
                const guide = await encodeFramesToMp4(frames('guide'), { fps: job.fps, ext: 'jpg', ffmpeg, onFrame: (n) => job.onFrame?.('guide', n) });
                return { previs, guide, guideOf: occluder ? 'room-shape' as const : 'people-only' as const };
            } finally {
                for (const c of hidden) c.visible = true;
            }
        } finally {
            s.scene.overrideMaterial = null;
            s.scene.background = wasBg;
            s.scene.remove(...ours);
            disposeFigures(figs.group);
            if (occluder) disposeFigures(occluder);
            depth.dispose();
        }
    });
}
