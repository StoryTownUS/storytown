'use client';

import { useInternalNode, EdgeLabelRenderer, type EdgeProps, type Edge } from '@xyflow/react';
import { floatingPoints, type Rect } from './floating-edge';
import { cableMetal, frameChoiceLabel } from './muybridge-edges';
import { usePrevisCableGreyed } from './PrevisCardNode';

/* ── Metallic wire palette (guitar-string register): each signal is a real metal,
   rendered as stacked strokes — soft halo → dark rim → metal body → bright core —
   so a wire reads as a lit, rounded metal cable, not a flat colored line.
   Colors + gauge from cascade-palette.ts (single source of truth, §3c). ── */

/** A React Flow internal node → a plain rectangle (its measured box in FLOW coords). */
function rectOf(node: { measured?: { width?: number; height?: number }; width?: number; height?: number; internals?: { positionAbsolute?: { x: number; y: number } } } | null | undefined): Rect | null {
    if (!node) return null;
    const width = node.measured?.width ?? node.width ?? 0;
    const height = node.measured?.height ?? node.height ?? 0;
    if (!width || !height) return null;
    // positionAbsolute is the box in the SAME coordinate space the edge's handle
    // coords live in (React Flow gives the edge its endpoints in flow coords).
    const pos = node.internals?.positionAbsolute;
    if (!pos) return null;
    return { x: pos.x, y: pos.y, width, height };
}

/**
 * Smooth metallic cable. t_f326192d: it FLOATS — each end attaches to the
 * NEAREST SIDE of its card (from the live measured boxes, so it re-routes the
 * moment a card moves), instead of being pinned to a handle's fixed point.
 * Falls back to the handle-supplied coordinates when a node isn't measured yet
 * (first paint), so a wire never vanishes.
 */
export default function SmoothBezierEdge({
    sourceX, sourceY, targetX, targetY,
    markerEnd, sourceHandleId, targetHandleId, source, target, data,
}: EdgeProps<Edge>) {
    // Live boxes — re-render on drag because React Flow re-renders edges as nodes move.
    const sourceNode = useInternalNode(source);
    const targetNode = useInternalNode(target);
    const sRect = rectOf(sourceNode);
    const tRect = rectOf(targetNode);

    let sx = sourceX, sy = sourceY, tx = targetX, ty = targetY;
    if (sRect && tRect) {
        const f = floatingPoints(sRect, tRect);
        sx = f.sx; sy = f.sy; tx = f.tx; ty = f.ty;
    }

    const dx = tx - sx;
    const dy = ty - sy;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    // A floating wire leaves perpendicular to the side it left from, so the curve
    // reads as coming OUT of the card edge. Pick the bend axis from which
    // separation dominates.
    const cpX = Math.max(absDx * 0.4, 60);
    const cpY = Math.min(absDy * 0.1, 30) * Math.sign(dy);

    const path = `M ${sx} ${sy} C ${sx + cpX} ${sy + cpY}, ${tx - cpX} ${ty - cpY}, ${tx} ${ty}`;

    // TOOLS-B5: `cableMetal` — a cable into a tool input wears THAT input's colour (purple clip /
    // dashed chalk matte), even when the drag began on a shot's gold `sequence-out`.
    const { metal: m, dashed } = cableMetal(sourceHandleId, targetHandleId);
    const w = m.w;
    const dash = dashed ? '6 4' : undefined;

    /* ── t_942a0de1 — the always-visible frame choice (VIDEO picture cables only) ──
       Owner: "a small label at the cable's middle with the current choice". The video
       test is the canvas's own (`sourceHandleId === 'image-out' && !!(data as
       {videoSource?: boolean}).videoSource` — MuybridgeNodeGraph stamps it in `dressEdge`
       from the SAME `isVideo` rule the right-click menu uses), so the label can never
       disagree with the menu.

       ⚠️ TRAP — the label MUST stay `pointer-events: none` (`.mb-edge-frame-label` in
       muybridge-nodes.css). It sits ON the cable, and the interaction path under it is
       what makes a plain CLICK cut. A label that took the pointer would silently make
       the middle third of a video cable uncuttable.
       ⚠️ TRAP — a `<div>` inside an `<svg>` is NOT rendered, so an inline `<text>` would
       be invisible. That is why this rides React Flow's `EdgeLabelRenderer` (a portal to
       the edge-label layer), never a bare `<text>` sibling of the paths. */
    // previs-4-card: a Previs cable whose Movement this shot's model can't take is DIMMED (kept, not sent, not cut).
    const greyed = usePrevisCableGreyed(sourceHandleId, target);
    const isVideoCable = sourceHandleId === 'image-out'
        && !!(data as { videoSource?: boolean } | undefined)?.videoSource;

    return (
        <>
            {/* wide invisible hit area so the edge stays clickable */}
            <path d={path} fill="none" stroke="transparent" strokeWidth={18} className="react-flow__edge-interaction" />
            <g opacity={greyed ? 0.3 : 1} data-previs-cable={greyed ? 'greyed' : undefined}>
            {/* soft glow halo — keeps it lit + translucent, not harsh */}
            <path d={path} fill="none" stroke={m.body} strokeWidth={w + 6} strokeLinecap="round" opacity={0.12} />
            {/* dark rim — gives the cable depth */}
            <path d={path} fill="none" stroke={m.rim} strokeWidth={w + 2.5} strokeLinecap="round" opacity={0.85} />
            {/* metal body — the wire's color; carries the marker */}
            <path d={path} fill="none" stroke={m.body} strokeWidth={w} strokeLinecap="round" strokeDasharray={dash} markerEnd={markerEnd} />
            {/* bright core highlight — the sheen running down the string */}
            <path d={path} fill="none" stroke={m.core} strokeWidth={Math.max(w * 0.3, 1)} strokeLinecap="round" strokeDasharray={dash} opacity={0.6} />
            </g>
            {isVideoCable && (
                /* The bezier's own midpoint: t = 0.5 on the cubic gives
                   (s + 3·c1 + 3·c2 + t)/8, which is exactly the four-term average below.
                   Plain small text, no box — see the pointer-events TRAP above. */
                <EdgeLabelRenderer>
                    <div
                        className="mb-edge-frame-label nodrag nopan"
                        style={{
                            position: 'absolute',
                            transform: `translate(-50%, -50%) translate(${(sx + 3 * (sx + cpX) + 3 * (tx - cpX) + tx) / 8}px, ${(sy + 3 * (sy + cpY) + 3 * (ty - cpY) + ty) / 8}px)`,
                            pointerEvents: 'none',
                        }}
                    >
                        {frameChoiceLabel((data as { frame?: string } | undefined)?.frame)}
                    </div>
                </EdgeLabelRenderer>
            )}
        </>
    );
}
