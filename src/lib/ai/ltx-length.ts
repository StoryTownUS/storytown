/** LTX makes 8n+1 frames. The length in seconds that COVERS `seconds` at `fps` (never shorter — a voice is never cut):
 *  frames = 8·ceil((seconds·fps − 1) / 8) + 1, seconds = frames / fps (unrounded, so frames·fps math lands exactly).
 *  4.0 s at 24 fps → 97 frames → 4.0417 s. */
export function ltxSeconds(seconds: number, fps = 24): number {
    return (8 * Math.max(0, Math.ceil((seconds * fps - 1) / 8 - 1e-9)) + 1) / fps;
}
