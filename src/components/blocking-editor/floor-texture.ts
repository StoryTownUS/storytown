/* ═══════════════════════════════════════════════════════════════
   floor-texture.ts — procedural checker for the blocking floor.

   A textured ground is what lets the video model SEE the camera move:
   as the camera dollies/cranes, the checker slides → parallax/optical
   flow the model can follow. A flat floor gives it almost nothing.

   Cached singleton — built once, shared by editor, monitor, and export.
   ═══════════════════════════════════════════════════════════════ */

import * as THREE from 'three';

let cached: THREE.Texture | null = null;

export function getCheckerTexture(): THREE.Texture {
    if (cached) return cached;
    const s = 64;
    const c = document.createElement('canvas');
    c.width = c.height = s * 2;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#2a2a33';
    ctx.fillRect(0, 0, s * 2, s * 2);
    ctx.fillStyle = '#363642';
    ctx.fillRect(0, 0, s, s);
    ctx.fillRect(s, s, s, s);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(100, 100); // 200-unit floor → 2-unit cells
    tex.anisotropy = 4;
    cached = tex;
    return tex;
}
