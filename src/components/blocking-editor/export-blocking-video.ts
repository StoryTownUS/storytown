/* ═══════════════════════════════════════════════════════════════
   export-blocking-video.ts — Gray-box scene → MP4 via ffmpeg.wasm.

   Renders the 3D blocking scene through the animated camera at the
   target aspect ratio and frame rate, captures each frame, encodes
   to H.264 MP4 using the existing @ffmpeg/ffmpeg installation.

   Output: a data URL (base64 MP4) ready to send as video-conditioning
   input to Studio Bridge → Seedance 2.0.

   WO-004 §2.4: "The viewport renders a VIDEO FILE (MP4 or WebM)
   of the wireframe scene viewed through the moving camera."
   ═══════════════════════════════════════════════════════════════ */

import * as THREE from 'three';
import type { BlockingData } from './types';
import { parseAspectRatio } from './types';
import { sampleShotCamera } from './cameraMoves';
import { getCheckerTexture } from './floor-texture';

/** Resolution for the exported video (long edge). Matcap scene is simple
 *  enough that 720p is plenty for motion conditioning — keeps the MP4 small. */
const EXPORT_LONG_EDGE = 720;

/** Build a Three.js scene matching the BlockingData for offline rendering. */
function buildOfflineScene(data: BlockingData): THREE.Scene {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c0c0e');
    // Distance fog so the floor recedes into dark — gives the conditioning video depth.
    scene.fog = new THREE.Fog(0x0c0c0e, 12, 60);

    // Lighting — flat ambient
    scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const hemi = new THREE.HemisphereLight(0xb0b0b0, 0x404040, 0.8);
    scene.add(hemi);

    // Default solid floor — matches editor + monitor so the conditioning video
    // has a real ground surface for the model to read.
    const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(200, 200),
        new THREE.MeshStandardMaterial({ map: getCheckerTexture(), roughness: 1, metalness: 0 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.01;
    scene.add(floor);

    // Ground grid — simple plane with lines
    const gridHelper = new THREE.GridHelper(20, 20, 0x555555, 0x333333);
    scene.add(gridHelper);

    // Shared material — flat gray matcap-style
    const actorMat = new THREE.MeshStandardMaterial({
        color: 0xc2c2cc, // light clay — actors pop off the dark floor
        roughness: 0.85,
        metalness: 0.05,
    });
    const propMat = new THREE.MeshStandardMaterial({
        color: 0x8f8f99, // mid clay
        roughness: 0.85,
        metalness: 0.05,
    });

    // Actors
    for (const actor of data.actors) {
        const group = new THREE.Group();
        group.position.set(actor.position[0], 0, actor.position[2]);
        group.rotation.set(actor.rotation[0], actor.rotation[1], actor.rotation[2]);

        const bodyW = 0.45 * actor.scale;
        const bodyH = 1.4 * actor.scale;
        const bodyD = 0.3 * actor.scale;
        const headR = 0.15 * actor.scale;
        const headY = bodyH + headR + 0.05;

        // Body
        const bodyGeo = new THREE.BoxGeometry(bodyW, bodyH, bodyD);
        const body = new THREE.Mesh(bodyGeo, actorMat);
        body.position.y = bodyH / 2;
        group.add(body);

        // Head
        const headGeo = new THREE.SphereGeometry(headR, 16, 16);
        const head = new THREE.Mesh(headGeo, actorMat);
        head.position.y = headY;
        group.add(head);

        scene.add(group);
    }

    // Props
    for (const prop of data.props) {
        let geo: THREE.BufferGeometry;
        switch (prop.shape) {
            case 'cylinder':
                geo = new THREE.CylinderGeometry(prop.scale[0] / 2, prop.scale[0] / 2, prop.scale[1], 16);
                break;
            case 'plane':
                geo = new THREE.PlaneGeometry(prop.scale[0], prop.scale[1]);
                break;
            default:
                geo = new THREE.BoxGeometry(prop.scale[0], prop.scale[1], prop.scale[2]);
        }
        const mesh = new THREE.Mesh(geo, propMat.clone());
        if (prop.shape === 'plane') {
            (mesh.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
        }
        const yOffset = prop.shape === 'plane' ? 0 : prop.scale[1] / 2;
        mesh.position.set(prop.position[0], yOffset, prop.position[2]);
        mesh.rotation.set(prop.rotation[0], prop.rotation[1], prop.rotation[2]);
        scene.add(mesh);
    }

    return scene;
}

/** Export the blocking scene as a base64-encoded MP4. */
export async function exportBlockingVideo(
    data: BlockingData,
    onProgress?: (pct: number, msg: string) => void,
): Promise<string> {
    const ratio = parseAspectRatio(data.aspectRatio);
    const width = ratio >= 1
        ? EXPORT_LONG_EDGE
        : Math.round(EXPORT_LONG_EDGE * ratio);
    const height = ratio >= 1
        ? Math.round(EXPORT_LONG_EDGE / ratio)
        : EXPORT_LONG_EDGE;

    // Round to even (H.264 requires even dimensions)
    const w = width % 2 === 0 ? width : width + 1;
    const h = height % 2 === 0 ? height : height + 1;

    const totalFrames = Math.max(1, Math.round(data.durationSec * data.fps));

    // Build offline scene + renderer
    const scene = buildOfflineScene(data);
    const camera = new THREE.PerspectiveCamera(50, w / h, 0.1, 200);
    const renderer = new THREE.WebGLRenderer({
        antialias: true,
        preserveDrawingBuffer: true,
    });
    renderer.setSize(w, h);
    renderer.setPixelRatio(1); // fixed 1:1 for export

    onProgress?.(0, 'Rendering frames…');

    // Capture frames as PNGs
    const frames: Uint8Array[] = [];
    for (let i = 0; i < totalFrames; i++) {
        const t = (i / totalFrames) * data.durationSec;
        const s = sampleShotCamera(data.cameraKeyframes, data.movement, t);
        camera.position.copy(s.position);
        camera.rotation.copy(s.rotation);
        camera.fov = focalLengthToFov(s.focalLength, 24); // 24mm sensor height (full-frame is 36×24)
        camera.updateProjectionMatrix();

        renderer.render(scene, camera);

        // Read pixels
        const canvas = renderer.domElement;
        const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(
                b => b ? resolve(b) : reject(new Error('Frame capture failed')),
                'image/png',
            );
        });
        const buf = new Uint8Array(await blob.arrayBuffer());
        frames.push(buf);

        if (i % 10 === 0) {
            onProgress?.(Math.round((i / totalFrames) * 50), `Rendered ${i}/${totalFrames} frames`);
        }
    }

    renderer.dispose();

    onProgress?.(50, 'Encoding MP4…');

    // Encode with ffmpeg.wasm
    const { FFmpeg } = await import('@ffmpeg/ffmpeg');
    const { toBlobURL } = await import('@ffmpeg/util');

    const ffmpeg = new FFmpeg();
    // Load ffmpeg core
    await ffmpeg.load({
        coreURL: await toBlobURL('/ffmpeg/ffmpeg-core.js', 'text/javascript'),
        wasmURL: await toBlobURL('/ffmpeg/ffmpeg-core.wasm', 'application/wasm'),
    });

    // Write frames
    for (let i = 0; i < frames.length; i++) {
        await ffmpeg.writeFile(`frame_${String(i).padStart(5, '0')}.png`, frames[i]);
    }

    // Encode
    await ffmpeg.exec([
        '-framerate', String(data.fps),
        '-i', 'frame_%05d.png',
        '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p',
        '-preset', 'ultrafast',
        '-crf', '23',
        'output.mp4',
    ]);

    onProgress?.(90, 'Reading output…');

    const outputData = await ffmpeg.readFile('output.mp4');
    // ffmpeg.readFile returns FileData (string | Uint8Array). For binary files it's Uint8Array.
    // Use .slice() to get a proper ArrayBuffer that satisfies BlobPart.
    const outputBytes = typeof outputData === 'string'
        ? new TextEncoder().encode(outputData).buffer.slice(0)
        : outputData.buffer.slice(outputData.byteOffset, outputData.byteOffset + outputData.byteLength);
    const outputBlob = new Blob([outputBytes as ArrayBuffer], { type: 'video/mp4' });

    // Convert to base64 data URL
    const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(outputBlob);
    });

    // Clean up ffmpeg files
    for (let i = 0; i < frames.length; i++) {
        try { await ffmpeg.deleteFile(`frame_${String(i).padStart(5, '0')}.png`); } catch { /* ignore */ }
    }
    try { await ffmpeg.deleteFile('output.mp4'); } catch { /* ignore */ }

    onProgress?.(100, 'Done');
    return dataUrl;
}

/** Convert focal length (mm) to vertical FOV (degrees) for a given sensor height (mm). */
function focalLengthToFov(focalLength: number, sensorHeight: number): number {
    return 2 * Math.atan(sensorHeight / (2 * Math.max(1, focalLength))) * (180 / Math.PI);
}
