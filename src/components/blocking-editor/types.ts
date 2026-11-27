/* ═══════════════════════════════════════════════════════════════
   Blocking Editor — Type definitions
   
   Data shape stored ON THE NODE via onToolParamsChange.
   The blocking IS the recipe — it survives close/reopen.
   
   WO-004 §2 + REVISED v1 SCOPE.
   ═══════════════════════════════════════════════════════════════ */

/** A single actor proxy in the 3D scene. */
export interface ActorProxy {
    id: string;
    /** Human-readable label from the screenplay/bible (e.g. "Maya", "Actor 2"). */
    label: string;
    /** World-space position [x, y, z]. Y is up. */
    position: [number, number, number];
    /** Euler rotation in radians [x, y, z]. */
    rotation: [number, number, number];
    /** Height multiplier (default 1.0 = ~1.8m human). */
    scale: number;
}

/** A single prop/set proxy in the 3D scene. */
export interface PropProxy {
    id: string;
    label: string;
    shape: 'box' | 'cylinder' | 'plane';
    position: [number, number, number];
    rotation: [number, number, number];
    /** Per-axis scale [width, height, depth]. */
    scale: [number, number, number];
}

/** A single camera keyframe on the shot timeline. */
export interface CameraKeyframe {
    /** Time in seconds into the shot. */
    time: number;
    /** Camera world-space position [x, y, z]. */
    position: [number, number, number];
    /** Camera Euler rotation [x, y, z] in radians. */
    rotation: [number, number, number];
    /** Focal length in mm (default 50). */
    focalLength: number;
}

/** Complete blocking data stored on the modifier node. */
export interface BlockingData {
    actors: ActorProxy[];
    props: PropProxy[];
    /** Two anchors: [0] = START frame, [last] = END frame. The movement shapes between. */
    cameraKeyframes: CameraKeyframe[];
    /** Precooked camera movement (mirrors lib/camera-vocabulary MovementId). */
    movement: import('@/lib/camera-vocabulary').MovementId;
    /** Aperture / depth-of-field tag (feeds the prompt). */
    aperture: import('@/lib/camera-vocabulary').ApertureId;
    /** Camera angle tag (feeds the prompt). */
    cameraAngle: import('@/lib/camera-vocabulary').CameraAngleId;
    /** Shot duration in seconds. */
    durationSec: number;
    /** Target aspect ratio string (e.g. "16:9", "2.39:1"). */
    aspectRatio: string;
    /** Frames per second (default 24). */
    fps: number;
}

/** Default blocking data for a new node. */
export function createDefaultBlockingData(
    durationSec = 5,
    aspectRatio = '16:9',
): BlockingData {
    return {
        actors: [
            {
                id: 'actor-1',
                label: 'Actor 1',
                position: [0, 0, 0],
                rotation: [0, 0, 0],
                scale: 1.0,
            },
        ],
        props: [],
        cameraKeyframes: [
            {
                time: 0,
                position: [0, 1.6, 5],
                rotation: [0, 0, 0],
                focalLength: 50,
            },
            {
                time: durationSec,
                position: [0, 1.6, 2.5],
                rotation: [0, 0, 0],
                focalLength: 50,
            },
        ],
        movement: 'push-in',
        aperture: 'f/2.8',
        cameraAngle: 'eye-level',
        durationSec,
        aspectRatio,
        fps: 24,
    };
}

/** Parse an aspect ratio string (e.g. "16:9") into a numeric ratio. */
export function parseAspectRatio(ratio: string): number {
    const parts = ratio.split(/[:/]/);
    if (parts.length === 2) {
        const w = parseFloat(parts[0]);
        const h = parseFloat(parts[1]);
        if (w > 0 && h > 0) return w / h;
    }
    return 16 / 9; // fallback
}
