/* ═══════════════════════════════════════════════════════════════
   t_c78696a0 — render ONE picture of a location's 3D set from a shot's camera (browser only).

     renderSetViewInBrowser(req)  → PNG Blob, req.width × req.height, from the splat saved on the location
                                   (media.worldRef MediaKey, read with getMedia — never a signed URL, never a
                                   blob: saved). The camera is set-view.ts setCameraFor's answer.
     disposeSetViews()            → frees every loaded set (called when the Coverage page goes away + pagehide)

   The set is loaded the §6 way (copied from StepInside.tsx SplatViewer, which is NOT edited):
   quaternion (1,0,0,0) (SPZ is OpenCV y-down → flip 180° about X), scale = metricScaleFactor (→ metres),
   position.y = groundPlaneOffset (→ floor at y = 0). One offscreen WebGL renderer + Spark renderer + mesh per
   worldRef is kept in memory (a second shot of the same set does not reload 8 MB).

   Loud: no canvas / WebGL (node, a test) → thrown; the splat not in the Bin → thrown; load failure → thrown.
   ═══════════════════════════════════════════════════════════════ */

import { getMedia } from '@/lib/media-store';
import type { RenderSetView, SetViewRequest } from '@/lib/coverage/set-view';

/** Frames drawn after the splat has loaded, before the picture is read (Spark sorts splats over a few frames). */
export const SETTLE_FRAMES = 40;

/** Near clip, metres (t_2e5e889a). Splats nearer than this are dropped, so a pillar or chair right beside the
 *  lens does not smear the whole frame. Spark 2.1 culls a splat whose CENTRE is outside the camera's projection
 *  (splatVertex: abs(clipCenter.z) >= clipCenter.w), so camera.near IS the splat near clip — no Spark option.
 *  The scene is metres already (mesh scaled by metricScaleFactor; setCameraFor's position is metres): not divided. */
export const SET_VIEW_NEAR_M = 0.6;
/** Far clip, metres. */
export const SET_VIEW_FAR_M = 1000;

/** Put the shot camera on the three.js camera the renderer draws with (fov, aspect, near/far, position, aim). */
export function applySetViewCamera(camera: import('three').PerspectiveCamera, req: SetViewRequest): void {
    camera.fov = req.camera.vFovDeg;
    camera.aspect = req.width / req.height;
    camera.near = SET_VIEW_NEAR_M;
    camera.far = SET_VIEW_FAR_M;
    camera.position.set(...req.camera.position);
    camera.lookAt(...req.camera.look);
    camera.updateProjectionMatrix();
}

/* t_e80f0915 — never save a blank frame. With WebGL off (or the context lost) the set renders all black and that
   black picture used to be SAVED with a success message. Now the drawn picture is sampled at 32×32 and refused. */

/** The side of the square sample the blank check reads (32 × 32 = 1024 pixels). */
export const BLANK_SAMPLE = 32;
/** Mean luminance below this (0..255) = black. */
export const BLANK_MEAN_MAX = 3;
/** Luminance std-dev below this (0..255) = one flat colour. */
export const BLANK_STD_MAX = 2;
export const BLANK_SET_VIEW_WORDS = 'The 3D set view came out blank — 3D graphics may be off in this browser.';
/** AD-CRASH-1 #4: the ONE line when the browser can't start 3D drawing (no GPU / WebGL off). Never three.js's own
 *  "THREE.WebGLRenderer: Error creating WebGL context" — that reached the director three times live. */
export const NO_WEBGL_WORDS = "This browser can't draw the 3D set — the background crop needs it. Nothing was saved; trying again in this browser won't help (turn on hardware acceleration / 3D graphics, or use another browser).";

/** Set once WebGL failed to START in this tab: every later call says NO_WEBGL_WORDS at once, without making
 *  another context (each try is another failing GPU request — no retry loop). A page reload clears it. */
let webglCantStart = false;

/** Tests only. */
export function __resetWebglLatchForTests(): void { webglCantStart = false; }

/** Has this tab already found it can't start WebGL? */
export function webglKnownOff(): boolean { return webglCantStart; }

/** Make the renderer through `make`; a throw (three.js: "Error creating WebGL context") becomes NO_WEBGL_WORDS
 *  and is remembered for the tab. Exported for tests (they pass a throwing maker). */
export function startRenderer<R>(make: () => R): R {
    if (webglCantStart) throw new Error(NO_WEBGL_WORDS);
    try {
        return make();
    } catch {
        // The raw three.js words are dropped on purpose: the director (and the AD) only ever get the plain line.
        webglCantStart = true;
        throw new Error(NO_WEBGL_WORDS);
    }
}

/** PURE. RGBA pixels → true when almost all black (mean luma < 3/255) or one flat colour (std-dev < 2). No pixels → blank. */
export function pictureIsBlank(rgba: ArrayLike<number>): boolean {
    const n = Math.floor(rgba.length / 4);
    if (n === 0) return true;
    let sum = 0, sq = 0;
    for (let i = 0; i < n; i++) {
        const y = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
        sum += y; sq += y * y;
    }
    const mean = sum / n;
    const std = Math.sqrt(Math.max(0, sq / n - mean * mean));
    return mean < BLANK_MEAN_MAX || std < BLANK_STD_MAX;
}

/** PURE. Throws BLANK_SET_VIEW_WORDS when the sample is blank. */
export function assertSetViewNotBlank(rgba: ArrayLike<number>): void {
    if (pictureIsBlank(rgba)) throw new Error(BLANK_SET_VIEW_WORDS);
}

/** Browser: draw the rendered canvas down to 32×32 and read its pixels (a 2D canvas, so it works for WebGL too). */
export function samplePixels(src: HTMLCanvasElement): Uint8ClampedArray {
    const c = document.createElement('canvas');
    c.width = BLANK_SAMPLE; c.height = BLANK_SAMPLE;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('The 3D set view could not be checked (no 2D canvas) — nothing was saved.');
    ctx.drawImage(src, 0, 0, BLANK_SAMPLE, BLANK_SAMPLE);
    return ctx.getImageData(0, 0, BLANK_SAMPLE, BLANK_SAMPLE).data;
}

interface LoadedSet {
    canvas: HTMLCanvasElement;
    renderer: import('three').WebGLRenderer;
    scene: import('three').Scene;
    camera: import('three').PerspectiveCamera;
    dispose: () => void;
}

const loaded = new Map<string, Promise<LoadedSet>>();
let pagehideHooked = false;

function nextFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

async function loadSet(req: SetViewRequest): Promise<LoadedSet> {
    const bytes = await getMedia(req.worldRef);
    if (!bytes) throw new Error('The 3D set file is not in the Bin any more — build the 3D set again in the Story Bible.');
    const THREE = await import('three');
    const { addSpark, makeSplat } = await import('./set-scene');

    const canvas = document.createElement('canvas');
    canvas.width = req.width; canvas.height = req.height;
    // preserveDrawingBuffer so the picture reads true pixels
    // No WebGL ("Error creating WebGL context") → thrown in plain words (startRenderer), never a canvas that draws black
    const renderer = startRenderer(() => new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }));
    const gl = renderer.getContext();
    if (!gl || gl.isContextLost()) { renderer.dispose(); webglCantStart = true; throw new Error(NO_WEBGL_WORDS); }
    renderer.setPixelRatio(1);
    renderer.setSize(req.width, req.height, false);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(req.camera.vFovDeg, req.width / req.height, SET_VIEW_NEAR_M, SET_VIEW_FAR_M);
    const spark = await addSpark(renderer, scene);

    const fileBytes = new Uint8Array(await bytes.arrayBuffer());
    // §6: SPZ is OpenCV (y down, z forward) → 180° about X; then metres; then floor at y = 0 (the ONE setup: set-scene.ts)
    const mesh = await makeSplat({ fileBytes }, req.set);
    scene.add(mesh);
    await mesh.initialized;

    return {
        canvas, renderer, scene, camera,
        dispose: () => {
            mesh.dispose();
            spark.dispose();
            renderer.dispose();
        },
    };
}

/** One picture at a time (first + last frame share one camera on one renderer). */
let queue: Promise<unknown> = Promise.resolve();

/** The browser renderer (the default for makeShotBackgroundCrop). */
export const renderSetViewInBrowser: RenderSetView = (req) => {
    const run = queue.then(() => renderOne(req), () => renderOne(req));
    queue = run.catch(() => undefined); // the queue goes on; the error goes to THIS caller
    return run;
};

/** The loaded set for `req` (the cache), sized to req.width × req.height. Loud like renderOne. */
async function loadedFor(req: SetViewRequest): Promise<LoadedSet> {
    if (typeof document === 'undefined' || typeof requestAnimationFrame === 'undefined') {
        throw new Error('The 3D set view can only be rendered in the app (no canvas here).');
    }
    // AD-CRASH-1 #4: already known this tab can't draw 3D → say so at once; no new GPU context, no file read.
    if (webglCantStart) throw new Error(NO_WEBGL_WORDS);
    if (!pagehideHooked && typeof window !== 'undefined') {
        window.addEventListener('pagehide', disposeSetViews);
        pagehideHooked = true;
    }
    let p = loaded.get(req.worldRef);
    if (!p) {
        p = loadSet(req);
        loaded.set(req.worldRef, p);
        p.catch(() => loaded.delete(req.worldRef)); // a failed load is not cached (the caller gets the error below)
    }
    const s = await p;
    if (s.canvas.width !== req.width || s.canvas.height !== req.height) {
        s.renderer.setSize(req.width, req.height, false);
    }
    return s;
}

export type LoadedSetView = LoadedSet;
/** previs-3-print: run `use` on the loaded set (its own offscreen renderer — never the room's), in the SAME one-at-a-time
 *  line as the pictures. A lost context after `use` is not kept (the next call builds a new renderer). */
export function withLoadedSet<T>(req: SetViewRequest, use: (s: LoadedSet) => Promise<T>): Promise<T> {
    const go = async () => {
        const s = await loadedFor(req);
        try { return await use(s); } finally { if (s.renderer.getContext().isContextLost()) loaded.delete(req.worldRef); }
    };
    const run = queue.then(go, go);
    queue = run.catch(() => undefined); // the queue goes on; the error goes to THIS caller
    return run;
}

async function renderOne(req: SetViewRequest): Promise<Blob> {
    const s = await loadedFor(req);
    applySetViewCamera(s.camera, req);
    for (let i = 0; i < SETTLE_FRAMES; i++) {
        s.renderer.render(s.scene, s.camera);
        await nextFrame();
    }
    s.renderer.render(s.scene, s.camera);
    if (s.renderer.getContext().isContextLost()) {
        loaded.delete(req.worldRef); // a lost context is not kept: the next try builds a new renderer
        throw new Error(NO_WEBGL_WORDS);
    }
    assertSetViewNotBlank(samplePixels(s.canvas)); // t_e80f0915: a black / flat frame is never handed on to be saved
    return await new Promise<Blob>((resolve, reject) =>
        s.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The 3D set view could not be turned into a picture.'))), 'image/png'));
}

/** Free every loaded set (Coverage page leaves, or the tab is closed). */
export function disposeSetViews(): void {
    for (const p of loaded.values()) {
        p.then((s) => s.dispose(), () => { /* a failed load has nothing to free; its error went to its caller */ });
    }
    loaded.clear();
}
