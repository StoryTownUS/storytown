/* ═══════════════════════════════════════════════════════════════
   bin-3d-sets-followups (2026-11-29) — a 3D set's Bin card picture = a STRAIGHT slice of its 360° picture, not the
   whole pano squashed into the card (fisheye look). Browser only (WebGL).
   It IS the set viewer's flat view (bible/SetViewer.tsx), imported, never copied: the same decode (createImageBitmap
   flipY + texture.flipY off), the same sphere (set3d/set-scene makePanoramaSphere), the same lens maths
   (coverage/geometry verticalFov), the same blank check (set3d/render-set-view) and the same aim (set3d/set-files lookDir(0, 0) = the Main-picture direction, North).
   Made once by media-url-cache resolveThumbUrl and kept like every Bin thumbnail (local-only `thumb:` MediaKey, the
   Blob saved with putMedia — never a blob: URL saved).
   ═══════════════════════════════════════════════════════════════ */

/** 18 mm on the 36 mm frame = exactly 90° wide (horizontalFov(18)). */
export const SLICE_LENS_MM = 18;
/** The Bin card's picture shape (`.bin-asset-card__thumb` aspect-ratio 16 / 9), 320 px wide like every Bin thumb. */
export const SLICE_W = 320;
export const SLICE_H = 180;

/** The 360° picture → a JPEG of the Main-picture direction, 90° wide, SLICE_W × SLICE_H. Throws when it can't draw. */
export async function panoSliceThumb(pano: Blob): Promise<Blob> {
    const THREE = await import('three');
    const { makePanoramaSphere } = await import('@/lib/set3d/set-scene');
    const { lookDir } = await import('@/lib/set3d/set-files');
    const { verticalFov } = await import('@/lib/coverage/geometry');
    const canvas = document.createElement('canvas');
    canvas.width = SLICE_W; canvas.height = SLICE_H;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    const bmp = await createImageBitmap(pano, { imageOrientation: 'flipY' });
    const tex = new THREE.Texture(bmp);
    try {
        tex.flipY = false;
        tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        const scene = new THREE.Scene();
        const sphere = makePanoramaSphere(THREE, tex);
        scene.add(sphere);
        const aspect = SLICE_W / SLICE_H;
        const camera = new THREE.PerspectiveCamera(verticalFov(SLICE_LENS_MM, aspect), aspect, 0.1, 1000);
        camera.lookAt(...lookDir(0, 0));
        renderer.render(scene, camera);
        const { assertSetViewNotBlank, samplePixels } = await import('@/lib/set3d/render-set-view');
        assertSetViewNotBlank(samplePixels(canvas)); // WebGL off draws black — never kept as the card picture
        const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
        sphere.geometry.dispose(); (sphere.material as import('three').Material).dispose();
        if (!out) throw new Error('The 3D set\'s card picture could not be made.');
        return out;
    } finally {
        tex.dispose(); bmp.close(); renderer.dispose(); renderer.forceContextLoss();
    }
}
