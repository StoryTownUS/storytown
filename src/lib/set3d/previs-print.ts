/* ═══════════════════════════════════════════════════════════════
   previs-3-print (owner GO + autopilot 2026-11-30) — PRINT a previs take: the PURE rules (no three.js, no store).
   "There is no exporting… it's an asset, an actual MP4: never deleted, take 1, take 2, take 3."

     previsPixels(aspect)        THE file size: long side PRINT_LONG_SIDE (1280, LTX's official 1280×704), the short side
                                 floored to /32 (video models' block size) — 16:9 = 1280×704, 9:16 = 704×1280. Exact pixels.
     printFrameTimes(len, fps)   frame i at i / fps, count = round(length × fps) — deterministic (previsFrameAt per frame)
     nextPrevisTakeNumber(row)   never reuses a number (the row's counter survives a take leaving the list)
     pickedPrevisTake(row)       the picked take (by number), else the newest
     previsTakeName(name, n)     "Previs 1A · take 3" — the BIRTH shot's storyboard name, stored on the take
     previsBlockingKey(...)      a hash of WHAT THE TAKE SHOWS: every printed frame's previsFrameAt pose + pixels / fps /
                                 room / bodies. A step / camera key / lens / length change moves it; viewing never does.
     changedSinceWords(take,k)   "Blocking changed since take 3 — Print to update" (quiet hint; never blocks, never prints)
   The take lives ON the shot row (by shot id): `ShotRow.previsTakes` + `previsPicked` + `previsNextTake`.
   ═══════════════════════════════════════════════════════════════ */

import type { SceneCoverage } from '@/lib/coverage/model';
import { shortHash } from '@/lib/coverage/background-crop';
import { shapeRatio } from '@/lib/shape-fit';
import { previsFrameAt, previsLengthOf, type PrevisContext } from './previs';

/** The printed file's long side (px). */
export const PRINT_LONG_SIDE = 1280;
/** Both sides are whole blocks of this (video models work in 32-px blocks). */
export const PRINT_BLOCK = 32;
/** A shot / project with no frame rate of its own prints at this. */
export const PREVIS_DEFAULT_FPS = 24;

/** One printed take — both files are ONE take (the model step picks which it sends). */
export interface PrevisTake {
    /** Take number: 1, 2, 3… never reused. */
    n: number;
    /** The Previs MP4 (room + coloured mannequins) and the Motion guide MP4 (depth): MediaKeys + their Bin ids. */
    previsKey: string;
    guideKey: string;
    previsAssetId: string;
    guideAssetId: string;
    /** The birth shot: its storyboard name AT PRINT ("1A" — the name forever) and its Coverage line. */
    shotName: string;
    sceneId: string;
    lineId: string;
    madeAt: number;
    width: number;
    height: number;
    fps: number;
    frames: number;
    lengthS: number;
    /** previsBlockingKey at print time ("Blocking changed since take N"). */
    blockingKey: string;
    /** What the Motion guide's depth is of: the room's shape mesh + the mannequins, or the mannequins only (no room shape saved). */
    guideOf: 'room-shape' | 'people-only';
}

/** The take fields on a shot row. */
export interface PrevisTakesRow { previsTakes?: PrevisTake[]; previsPicked?: number; previsNextTake?: number }

export const GUIDE_OF_WORDS: Record<PrevisTake['guideOf'], string> = {
    'room-shape': 'depth of the room\'s shape + the people (near = light)',
    'people-only': 'depth of the people only — this set has no room shape saved (near = light)',
};

/** "16:9" → { width: 1280, height: 704 }. A shape that can't be read = 16:9. */
export function previsPixels(aspect: string | null | undefined): { width: number; height: number } {
    let r = shapeRatio(aspect ?? '');
    if (!Number.isFinite(r) || r <= 0) r = 16 / 9;
    const short = (long: number, ratio: number) => Math.max(PRINT_BLOCK, Math.floor(long / ratio / PRINT_BLOCK) * PRINT_BLOCK);
    return r >= 1 ? { width: PRINT_LONG_SIDE, height: short(PRINT_LONG_SIDE, r) } : { width: short(PRINT_LONG_SIDE, 1 / r), height: PRINT_LONG_SIDE };
}

/** A real frame rate, else PREVIS_DEFAULT_FPS. */
export function previsFps(fps: number | null | undefined): number {
    const n = Number(fps);
    return Number.isFinite(n) && n > 0 ? n : PREVIS_DEFAULT_FPS;
}

/** Each frame's time (seconds): i / fps, count = round(lengthS × fps) (at least 1). */
export function printFrameTimes(lengthS: number, fps: number): number[] {
    const n = Math.max(1, Math.round(lengthS * fps));
    return Array.from({ length: n }, (_, i) => i / fps);
}

/** The next take number: above every take ever printed on the row (the counter) AND every take in the list. */
export function nextPrevisTakeNumber(row: PrevisTakesRow | null | undefined): number {
    const top = Math.max(0, ...(row?.previsTakes ?? []).map((t) => t.n));
    return Math.max(top + 1, row?.previsNextTake ?? 1);
}

/** The picked take (by number), else the newest; none = undefined. */
export function pickedPrevisTake(row: PrevisTakesRow | null | undefined): PrevisTake | undefined {
    const takes = row?.previsTakes ?? [];
    if (!takes.length) return undefined;
    return takes.find((t) => t.n === row?.previsPicked) ?? takes.reduce((a, b) => (b.n > a.n ? b : a));
}

/** The row after a new take: added, picked (newest = picked), counter moved on. Nothing removed. */
export function withPrevisTake(row: PrevisTakesRow, take: PrevisTake): Required<PrevisTakesRow> {
    return { previsTakes: [...(row.previsTakes ?? []), take], previsPicked: take.n, previsNextTake: take.n + 1 };
}

export const previsTakeName = (shotName: string, n: number) => `Previs ${shotName} · take ${n}`;

/** What the take shows, as one short hash. `look` = the things the frames can't see: pixels, fps, the room file, bodies. */
export function previsBlockingKey(
    cov: SceneCoverage, lineId: string, ctx: PrevisContext,
    look: { width: number; height: number; fps: number; worldRef: string; bodies: Readonly<Record<string, string>> },
): string {
    const r = (v: number) => Math.round(v * 1e4) / 1e4;
    // ponytail: one previsFrameAt per printed frame (a 30 s shot at 24 fps = 720 calls) on each edit; sample if it lags
    const frames = printFrameTimes(previsLengthOf(ctx).seconds, look.fps).map((t) => {
        const f = previsFrameAt(cov, lineId, t, ctx);
        return [f.camera.pos.map(r), f.camera.aim.map(r), r(f.camera.vFovDeg),
            f.people.map((p) => [p.id, r(p.pos.x), r(p.pos.z), r(p.facing), p.movementId, r(p.clipTimeS), p.fade ? [p.fade.movementId, r(p.fade.clipTimeS), r(p.fade.weight)] : 0])];
    });
    const bodies = Object.keys(look.bodies).sort().map((k) => [k, look.bodies[k]]);
    return shortHash(JSON.stringify([look.width, look.height, look.fps, look.worldRef, bodies, frames]));
}

/** The quiet hint, or null when the picked take still shows the Blocking. */
export function changedSinceWords(take: Pick<PrevisTake, 'n' | 'blockingKey'> | undefined, nowKey: string | null): string | null {
    if (!take || !nowKey || take.blockingKey === nowKey) return null;
    return `Blocking changed since take ${take.n} — Print to update`;
}
