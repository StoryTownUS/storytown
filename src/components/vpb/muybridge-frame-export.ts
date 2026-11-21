/* ── t_2f9dcdbe — EXPORT A SHOT'S FRAME as a PICTURE (the ONE door) ────────────────────────
   THE CHAIN IS GONE: to build on a frame you EXPORT it. The menu item and the AD tool both
   call `exportShotFrame` (ltx/muybridge-handle), which delegates to the canvas half registered
   here. This module owns the canvas-independent half of the export so it can be exercised for
   real (no React Flow mount) and so `MuybridgeNodeGraph.tsx` stays thin:

     shot's clip video ─► draw ONE frame at FULL RES ─► putMediaToBin (MediaKey, never blob:)
       ─► build an `importNode` picture card NEXT TO the shot's card (first → LEFT,
          last → RIGHT, clear of it) ─► the CANVAS applies it (setNodes + ONE undo snapshot).

   No cable is made — the user wires the picture themselves. House laws honoured here:
     • durable media only — the node's ONLY name is the MediaKey; `imageUrl` is null.
     • identity by id — the node id is generated, never derived from array position.
     • loud refusal — every miss returns null and the CALLER speaks the reason.
     • LOUD GUARD (t_18f6aaa4) — a 1×1 / all-one-colour grab is a SILENT FAILURE behind a green
       success. It is refused here (no Bin write, no card) with a sentence the caller repeats. */

/** The two ways to grab a frame. */
/** GPU TEST H4 (2026-11-14: "save a MIDDLE frame" — only first/last existed): 'middle' = half way through the take;
 *  a number = that many seconds into the take (the editor's playhead grab, `captureFrame` at any time). */
export type FrameExportSide = 'first' | 'last' | 'middle' | number;
/** The plain word for a side: "first" / "last" / "middle" / "2.50 s". */
export const sideWord = (which: FrameExportSide): string => (typeof which === 'number' ? `${which.toFixed(2)} s` : which);

/** Everything the canvas must supply — the parts only the live graph knows. The pure half
 *  (draw + persist + place geometry) lives here and is driven through these seams. */
export interface FrameExportSurface {
    /** Resolve a shot's clip video URL, or null when the shot has no video yet. */
    resolveShotVideoUrl(segmentId: string): Promise<string | null>;
    /** The shot's node on the canvas (its position + measured width place the new card). */
    getShotNode(segmentId: string): { position: { x: number; y: number }; measured?: { width?: number } } | null;
    /** The project id — part of the MediaKey. */
    getProjectId(): string;
    /** Draw ONE frame of the video at `atSec` at FULL resolution. */
    captureFrame(videoUrl: string, atSec: number): Promise<Blob>;
    /** Probe the video's duration (only the LAST frame needs it). */
    probeDuration(videoUrl: string): Promise<number | null>;
    /** Read a grabbed frame's REAL pixels: its width × height and whether every pixel is one colour.
     *  The live canvas decodes the blob; the pure half only judges the numbers (house law: a
     *  1×1 / one-colour grab must be refused, never saved behind a green success). */
    inspectFrame(blob: Blob): Promise<FrameInspection>;
    /** Persist the frame as durable media; returns after the Bin has it. */
    putMediaToBin(blob: Blob, meta: { mediaKey: string; type: 'edit'; label: string }): Promise<unknown>;
    /** Build the MediaKey for a grabbed frame (injected so the schema stays the one source). */
    frameExportKey(projectId: string, segmentId: string, which: FrameExportSide, takeId: string): string;
    /** Place the card on the canvas: ONE undo snapshot, then the node join the graph. */
    placeNode(node: ImportPictureNode): void;
}

/** The picture card this module builds and the canvas places. */
export interface ImportPictureNode {
    id: string;
    type: 'importNode';
    position: { x: number; y: number };
    data: Record<string, unknown>;
}

/** Gap between the video card and the frame card, and the import card's own width
 *  (`.muybridge-import-card` in muybridge-nodes.css) — together they keep the two clear. */
export const FRAME_CARD_GAP = 80;
export const IMPORT_CARD_WIDTH = 460;
/** Fallback video-card width when the measured width isn't known yet. */
export const DEFAULT_SHOT_CARD_WIDTH = 360;

/** The last frame seeks just shy of the end so the draw lands on a real frame. */
export const LAST_FRAME_EPSILON = 0.05;

/** Pure (tested): the seek time for a side of a take `duration` s long — a time asked past the end lands on the last frame. */
export function frameTime(which: FrameExportSide, duration: number): number {
    const last = Math.max(0, duration - LAST_FRAME_EPSILON);
    if (which === 'first') return 0;
    if (which === 'middle') return duration / 2;
    if (typeof which === 'number') return Math.min(last, Math.max(0, which));
    return last;
}

/** Where a grabbed frame's card goes: FIRST frame to the LEFT of the video, LAST to the RIGHT —
 *  a frame you grab to START on sits before the shot, one you grab to CONTINUE from sits after. */
export function frameCardPosition(
    shotPos: { x: number; y: number },
    shotWidth: number,
    which: FrameExportSide,
): { x: number; y: number } {
    return which === 'first'
        ? { x: shotPos.x - IMPORT_CARD_WIDTH - FRAME_CARD_GAP, y: shotPos.y }
        : { x: shotPos.x + shotWidth + FRAME_CARD_GAP, y: shotPos.y };
}

/** A fresh, collision-free node id — identity by generation, never array position. */
export function newImportPictureId(now: number, rand: string): string {
    return `import-pic-${now}-${rand}`;
}

/** A fresh take id for the MediaKey (each grab is its own durable asset). */
export function newFrameTakeId(now: number, rand: string): string {
    return `${now}-${rand}`;
}

/* ── THE LOUD GUARD (t_18f6aaa4) ────────────────────────────────────────────────────────────
   A 317-byte PNG at 1×1 pure black was written to the Bin while the AD said "full-resolution
   picture … saved in the Bin" — a silent failure behind a green success. A grab is only a real
   picture if it has real pixels: at least `MIN_FRAME_SIDE` on each side AND more than one colour.
   Both halves are judged here (pure, unit-tested); the canvas decodes the blob and reports the
   numbers. Anything less is REFUSED — no Bin write, no card — and the caller speaks `reason`. */

/** Below this on either side the grab is not a picture (the real floor for a 1×1/black read). */
export const MIN_FRAME_SIDE = 16;

/** What the canvas decoded out of the frame blob. */
export interface FrameInspection {
    /** The frame's REAL pixel width. */
    width: number;
    /** The frame's REAL pixel height. */
    height: number;
    /** True when every sampled pixel is the same colour (a blank/black grab). */
    uniform: boolean;
}

/** Judge a decoded frame. Returns null when the grab is a real, usable picture; otherwise the
 *  caller-facing sentence that says exactly what was wrong (never a bare "it failed"). */
export function frameRefusal(which: FrameExportSide, segmentId: string, ins: FrameInspection): string | null {
    const where = sideWord(which);
    if (!Number.isFinite(ins.width) || !Number.isFinite(ins.height) || ins.width < MIN_FRAME_SIDE || ins.height < MIN_FRAME_SIDE) {
        return `Couldn't read the ${where} frame of shot ${segmentId} — the grab came back ${Math.max(0, Math.round(ins.width) || 0)}×${Math.max(0, Math.round(ins.height) || 0)} px, not a picture. Check the shot's video plays on the timeline, then try again.`;
    }
    if (ins.uniform) {
        return `Couldn't read the ${where} frame of shot ${segmentId} — the grab is one flat colour (${Math.round(ins.width)}×${Math.round(ins.height)} px), not a picture. Check the shot's video plays on the timeline, then try again.`;
    }
    return null;
}

export interface FrameExportOutcome {
    key: string;
    nodeId: string;
    node: ImportPictureNode;
    /** The saved picture's REAL pixel size — the AD states it ("1920x1080"), never a guess. */
    width: number;
    height: number;
}

/** Why an export refused, in words the CALLER repeats verbatim (house law: a reason, never silence). */
export class FrameExportRefused extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'FrameExportRefused';
    }
}

/**
 * The canvas-independent export: resolve the video, draw one FULL-RES frame, get it into the
 * Bin under a MediaKey, build the picture card. Returns null (loudly, via the caller) when the
 * shot has no video, the duration is unknown, or the frame can't be drawn.
 *
 * The caller (the graph effect) supplies the surface; the real code runs either way.
 */
export async function runFrameExport(
    surface: FrameExportSurface,
    segmentId: string,
    which: FrameExportSide,
): Promise<FrameExportOutcome | null> {
    const shotNode = surface.getShotNode(segmentId);
    if (!shotNode) return null;

    const videoUrl = await surface.resolveShotVideoUrl(segmentId);
    if (!videoUrl) return null;

    let atSec = 0;
    if (which !== 'first') {
        const duration = await surface.probeDuration(videoUrl);
        if (!duration) return null;
        atSec = frameTime(which, duration);
    }

    const blob = await surface.captureFrame(videoUrl, atSec);

    // LOUD GUARD (t_18f6aaa4): a 1×1 / all-one-colour grab is not a picture. Refuse BEFORE the
    // Bin write and BEFORE any card is placed, so a silent failure can never wear a green success.
    const ins = await surface.inspectFrame(blob);
    const refusal = frameRefusal(which, segmentId, ins);
    if (refusal) throw new FrameExportRefused(refusal);

    // Durable media (house law): blob → Bin, the MediaKey is the node's ONLY name.
    const now = Date.now();
    const rand = Math.random().toString(36).slice(2, 10);
    const projectId = surface.getProjectId();
    const takeId = newFrameTakeId(now, rand);
    const key = surface.frameExportKey(projectId, segmentId, which, takeId);
    const label = `Shot ${segmentId} · ${typeof which === 'number' || which === 'middle' ? `frame at ${atSec.toFixed(2)} s` : `${which} frame`}`;
    await surface.putMediaToBin(blob, { mediaKey: key, type: 'edit', label });

    // Place the picture card NEXT TO the shot's card, clear of it.
    const shotWidth = (shotNode.measured?.width as number | undefined) ?? DEFAULT_SHOT_CARD_WIDTH;
    const nodeId = newImportPictureId(now, Math.random().toString(36).slice(2, 7));
    const node: ImportPictureNode = {
        id: nodeId,
        type: 'importNode',
        position: frameCardPosition(shotNode.position, shotWidth, which),
        data: {
            label: which === 'first' ? 'First frame' : which === 'last' ? 'Last frame' : `Frame at ${(atSec).toFixed(2)} s`,
            mediaKey: key,
            imageUrl: null,
        },
    };

    surface.placeNode(node);
    return { key, nodeId, node, width: ins.width, height: ins.height };
}
