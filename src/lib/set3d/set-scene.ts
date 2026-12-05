/* ═══════════════════════════════════════════════════════════════
   set-viewer (2026-11-29) — THE one Spark splat setup + the 360° sphere. Browser only.
   Extracted from components/vpb/StepInside.tsx SplatViewer (the first copy) so StepInside, render-set-view.ts
   (offscreen shot backgrounds) and the set viewer (bible/SetViewer.tsx) share ONE setup — never a second copy.

     addSpark(renderer, scene)       Spark's renderer in the scene (Spark: https://github.com/sparkjsdev/spark, MIT)
     makeSplat(source, set?)         a SplatMesh from a URL or file bytes. Always the Marble SPZ turn (OpenCV y-down
                                     → 180° about X). With `set` the §6 load too: scale metricScaleFactor (→ metres),
                                     position.y groundPlaneOffset (→ floor y 0). Await `mesh.initialized`.
     makePanoramaSphere(THREE, tex)  the 360° picture on the inside of a sphere — three.js's own panorama example
                                     (examples/webgl_panorama_equirectangular.html, MIT: SphereGeometry(500, 60, 40) +
                                     geometry.scale(-1, 1, 1)), turned so the picture's CENTRE is FORWARD (−z, North).
   ═══════════════════════════════════════════════════════════════ */

import type * as THREE_NS from 'three';
import type { SplatMesh } from '@sparkjsdev/spark';

export async function addSpark(renderer: THREE_NS.WebGLRenderer, scene: THREE_NS.Scene) {
    const { SparkRenderer } = await import('@sparkjsdev/spark');
    const spark = new SparkRenderer({ renderer });
    scene.add(spark);
    return spark;
}

export async function makeSplat(
    source: { url: string } | { fileBytes: Uint8Array },
    set?: { metricScaleFactor?: number; groundPlaneOffset?: number },
): Promise<SplatMesh> {
    const { SplatMesh } = await import('@sparkjsdev/spark');
    const mesh = 'url' in source ? new SplatMesh({ url: source.url }) : new SplatMesh({ fileBytes: source.fileBytes, fileName: 'set.spz' });
    // Marble SPZ convention: their viewer applies a 180° rotation about X.
    mesh.quaternion.set(1, 0, 0, 0);
    if (set) {
        mesh.scale.setScalar(set.metricScaleFactor ?? 1);
        mesh.position.y = set.groundPlaneOffset ?? 0;
    }
    return mesh;
}

/** three.js SphereGeometry, x flipped: the picture's centre (u 0.5) faces −x. A −90° turn about y puts it at −z
 *  (North, the Main picture), and the picture's right (u 0.75, "+90 = right = plan east") at +x (East). */
export const PANO_TURN_Y = -Math.PI / 2;

export function makePanoramaSphere(THREE: typeof THREE_NS, texture: THREE_NS.Texture): THREE_NS.Mesh {
    const geometry = new THREE.SphereGeometry(500, 60, 40);
    geometry.scale(-1, 1, 1);
    texture.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture }));
    mesh.rotation.y = PANO_TURN_Y;
    return mesh;
}
