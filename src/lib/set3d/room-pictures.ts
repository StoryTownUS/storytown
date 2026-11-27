/* ═══════════════════════════════════════════════════════════════
   "Read the room" pictures (t_6e5c9cf8) — drawn IN THE BROWSER on a canvas, sent to /api/read-set-room.

   heightMapPicture(collider, set, room)  top-down height map of the collider: 50 px per metre, plan coords
                                          (x 0 west → w east, y 0 north → d south), 1 m grid with metre numbers,
                                          colour by height above the floor, blue dot + arrow = the set camera
                                          looking north. Points come from measure-room's ONE reader (colliderMetres).
   panoramaPicture(pano)                  the 360° panorama with yellow direction lines + labels (ask2.py).
   Maths (pixels, colours, lines) = room-landmarks.ts (pure, tested); this file only paints.
   ═══════════════════════════════════════════════════════════════ */

import { colliderMetres, type SetRoom } from './measure-room';
import { HEIGHT_MAP_MARGIN_M, HEIGHT_MAP_PX_PER_M, heightMapDots, panoAzimuths } from './room-landmarks';

function canvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
    if (typeof document === 'undefined') throw new Error('The room pictures can only be drawn in the app.');
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    if (!g) throw new Error('This browser could not draw the room pictures.');
    return { c, g };
}

const jpeg = (c: HTMLCanvasElement, q = 0.88): string => {
    const url = c.toDataURL('image/jpeg', q);
    if (!url.startsWith('data:image/jpeg')) throw new Error('This browser could not save the room pictures.');
    return url;
};

/** The collider's top-down height map (a JPEG data URL). Loud when the set has no metric scale. */
export function heightMapPicture(collider: ArrayBuffer, set: { metricScaleFactor?: number }, room: SetRoom): string {
    const pts = colliderMetres(collider, set);
    const map = heightMapDots(pts, room);
    const S = HEIGHT_MAP_PX_PER_M, M = HEIGHT_MAP_MARGIN_M;
    const { c, g } = canvas(map.widthPx, map.heightPx);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    for (const d of map.dots) { g.fillStyle = d.colour; g.fillRect(d.px, d.py, 2, 2); }
    // 1 m grid + metre numbers (blue)
    g.strokeStyle = 'rgba(40,80,200,0.35)'; g.lineWidth = 1;
    g.fillStyle = '#1f3fb8'; g.font = '12px sans-serif';
    for (let x = 0; x <= Math.floor(room.w); x++) {
        const px = Math.round((x + M) * S) + 0.5;
        g.beginPath(); g.moveTo(px, 0); g.lineTo(px, c.height); g.stroke();
        g.fillText(String(x), px + 2, 12);
    }
    for (let y = 0; y <= Math.floor(room.d); y++) {
        const py = Math.round((y + M) * S) + 0.5;
        g.beginPath(); g.moveTo(0, py); g.lineTo(c.width, py); g.stroke();
        g.fillText(String(y), 2, py - 2);
    }
    // the measured box
    g.strokeStyle = '#1f3fb8'; g.lineWidth = 2;
    g.strokeRect(M * S, M * S, room.w * S, room.d * S);
    // the set camera: blue dot + arrow north
    const cx = (room.camX + M) * S, cy = (room.camY + M) * S;
    g.fillStyle = '#1f6fff'; g.strokeStyle = '#1f6fff'; g.lineWidth = 3;
    g.beginPath(); g.arc(cx, cy, 7, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - 40); g.stroke();
    g.beginPath(); g.moveTo(cx - 8, cy - 30); g.lineTo(cx, cy - 42); g.lineTo(cx + 8, cy - 30); g.stroke();
    return jpeg(c);
}

/** The panorama (any picture blob) with the yellow direction lines (a JPEG data URL, max 2048 px wide). */
export async function panoramaPicture(pano: Blob): Promise<string> {
    if (typeof createImageBitmap !== 'function') throw new Error('This browser could not open the 360° panorama.');
    const bmp = await createImageBitmap(pano);
    const w = Math.min(2048, bmp.width), h = Math.round(w * (bmp.height / bmp.width));
    const { c, g } = canvas(w, h);
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    g.strokeStyle = '#ffd400'; g.fillStyle = '#ffd400'; g.lineWidth = 2;
    g.font = `bold ${Math.max(14, Math.round(w / 90))}px sans-serif`;
    g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = 4;
    for (const a of panoAzimuths(w)) {
        const x = Math.min(w - 1, a.x) + 0.5;
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
        g.fillText(a.label, Math.min(x + 4, w - g.measureText(a.label).width - 4), 28);
    }
    return jpeg(c);
}
