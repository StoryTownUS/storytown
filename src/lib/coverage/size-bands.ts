/* t_bf38c5aa: SIZE = LENS + DISTANCE, the math alone (from shot-size.ts, unchanged; it re-exports this). PURE, no scene. */
import type { Framing } from '@/lib/schema';

/** Full-frame sensor height in mm. */
export const SENSOR_HEIGHT_MM = 24;

/** THE bands, tight → wide: a size holds every frame height below its `maxH` (metres). */
export const SIZE_BANDS: readonly { framing: Framing; maxH: number; aimH: number }[] = [
    { framing: 'ECU', maxH: 0.3, aimH: 0.2 },
    { framing: 'CU', maxH: 0.55, aimH: 0.42 },
    { framing: 'MCU', maxH: 0.9, aimH: 0.72 },
    { framing: 'MS', maxH: 1.3, aimH: 1.1 },
    { framing: 'FS', maxH: 2.0, aimH: 1.65 },
    { framing: 'WS', maxH: 5, aimH: 3.2 },
    { framing: 'EWS', maxH: Infinity, aimH: 7 },
];

/** How tall the frame is (metres) where the subject stands. */
export function frameHeightAt(lensMmValue: number, distanceM: number): number {
    if (!(lensMmValue > 0) || !Number.isFinite(lensMmValue)) throw new Error(`A lens of ${lensMmValue} mm is not a lens.`);
    if (!(distanceM >= 0) || !Number.isFinite(distanceM)) throw new Error(`${distanceM} m is not a distance.`);
    return (distanceM * SENSOR_HEIGHT_MM) / lensMmValue;
}

/** THE size of a shot from its lens (mm) and the camera's distance (m) to the subject. */
export function sizeFromLensAndDistance(lensMmValue: number, distanceM: number): Framing {
    const h = frameHeightAt(lensMmValue, distanceM);
    return SIZE_BANDS.find((b) => h < b.maxH)!.framing;
}

/** The inverse: how far (m) the camera stands for this size on this lens (the middle of the size's band).
 *  null = a size the lens + distance never gives (Master, Medium Wide, Big CU, Insert, Macro). */
export function distanceForSize(lensMmValue: number, framing: Framing): number | null {
    const band = SIZE_BANDS.find((b) => b.framing === framing);
    if (!band) return null;
    return (band.aimH * lensMmValue) / SENSOR_HEIGHT_MM;
}

/** A camera never stands nearer than this to the subject (m). */
export const MIN_SUBJECT_GAP_M = 0.4;
