/* ═══════════════════════════════════════════════════════════════
   Motion Track (picture → video): the director's drawn paths → the official graph's sparse tracks.
   The editor (MuybridgeMotionTrackEditor) stores strokes as 0..1 points on the first picture. Lightricks' Motion
   Track graph (LTX-2.5_ICLoRA_Motion_Track_Distilled.json) draws the tracks on the picture AFTER its own resize:
   "scale shorter dimension" 544 → "scale to multiple" a*32 = 64 for the ref0.5 LoRA (ComfyUI core ResizeImageMaskNode), and its
   LTXVSparseTrackEditor.points_store takes a JSON list of splines of {x, y} control points in THOSE pixels
   (ComfyUI-LTXVideo sparse_tracks.py re-interpolates them, Catmull-Rom). So: smoothPath (the editor's own),
   drop strokes with < 2 points, 0..1 → pixels of that canvas. Pure; the caller passes the picture's real W×H.
   Lock: src/__tests__/maker-recipes-lock.test.ts (a drawn path reaches points_store in pixels).
   ═══════════════════════════════════════════════════════════════ */
import { smoothPath, type MotionTrackData } from '@/components/vpb/MuybridgeMotionTrackEditor';
import { shortSideCanvas, IC_REF05_MULTIPLE } from '@/lib/ltx-gpu-tools';

export { MOTION_TRACK_RECIPE } from '@/lib/ltx-gpu-tools';

/** The recipe's `motion_tracks` (JSON splines in canvas px) + the track strength (guideStrength setting), or null when
 *  nothing usable was drawn. Throws on a picture with no size (never a guess). */
export function motionTracksForRecipe(track: Pick<MotionTrackData, 'paths' | 'smoothing' | 'strength'> | undefined,
    srcW: number, srcH: number): { motionTracks: string; strength: number } | null {
    if (!track?.paths?.length) return null;
    if (!(srcW > 0 && srcH > 0)) throw new Error('Motion Track: the first picture has no size, so the drawn paths cannot be placed on it.');
    const c = shortSideCanvas(srcW, srcH, 544, IC_REF05_MULTIPLE); // the official graph's 4990 (544) + 5562 (a*32 = 64)
    const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
    const splines = track.paths
        .map((p) => smoothPath(p.pts ?? [], track.smoothing ?? 0))
        .filter((pts) => pts.length >= 2)
        .map((pts) => pts.map((q) => ({
            x: Math.round(clamp(q.x * c.scaledW - c.x0, c.width - 1) * 100) / 100,
            y: Math.round(clamp(q.y * c.scaledH - c.y0, c.height - 1) * 100) / 100,
        })));
    if (!splines.length) return null;
    return { motionTracks: JSON.stringify(splines), strength: track.strength };
}
