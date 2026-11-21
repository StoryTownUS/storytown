/* ═══════════════════════════════════════════════════════════════
   #36 — Test frame fixture data

   Two 1280×720 JPEG images for the bridge-test keyframed matrix.
   - First frame: red desert landscape (clearly red scene)
   - Last frame: blue arctic glacier (clearly blue scene)

   Amendment 1: 1280×720 16:9 aspect ratio matches the test
   request's aspectRatio, preventing provider-side crops/rejects.
   ═══════════════════════════════════════════════════════════════ */

import { readFileSync } from 'fs';
import { resolve } from 'path';

// Resolve paths relative to process.cwd() — stable in Next.js API routes
const FIXTURES_DIR = resolve(process.cwd(), 'src/app/api/bridge-test');

let _firstFrame: string | undefined;
let _lastFrame: string | undefined;

function loadFrame(filename: string): string {
    const path = resolve(FIXTURES_DIR, filename);
    const buf = readFileSync(path);
    return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

/**
 * First frame: red desert landscape, 1280×720 JPEG.
 * Visually distinct from last frame for in-UI verification.
 */
export function getTestFirstFrame(): string {
    if (!_firstFrame) _firstFrame = loadFrame('test-frame-first.jpg');
    return _firstFrame;
}

/**
 * Last frame: blue arctic glacier, 1280×720 JPEG.
 * Visually distinct from first frame for in-UI verification.
 */
export function getTestLastFrame(): string {
    if (!_lastFrame) _lastFrame = loadFrame('test-frame-last.jpg');
    return _lastFrame;
}
