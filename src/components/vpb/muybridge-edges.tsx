import {
    getBezierPath,
    MarkerType,
    type Edge,
    type ConnectionLineComponentProps,
} from '@xyflow/react';
import { metalForHandle, bodyColor, GOLD, PURPLE, type Metal } from './cascade-palette';
import { cableKindForDrag, isHubSourceHandle, MATTE_HANDLES, toolInputKindOf } from './muybridge-connect';

/* ── TOOLS-B2: the Matte card's own output is a dashed chalk cable, wherever it lands —
   a matte never shares a colour with pictures/clips/sound/sequence (see muybridge-connect.ts's
   `resolveMergeConnection` matte branch for why this handle is dedicated, never the hub). */
export const MATTE_CABLE_COLOR = '#ece6d8';
/** TOOLS-B5: the CLIP cable (mockup legend `--purple`) — any cable into a tool's clip input. */
export const CLIP_CABLE_COLOR = PURPLE.body;
/** TOOLS-B5: the matte cable as a metal (the painted cable in SmoothBezierEdge), dashed. */
export const CHALK: Metal = { body: MATTE_CABLE_COLOR, rim: '#3a3830', core: '#ffffff', w: 3.6 };

/**
 * TOOLS-B5 — the ONE answer to "what does this cable look like", for the PAINTED cable
 * (SmoothBezierEdge) and `dressEdge`'s style alike. A cable INTO a tool input wears that
 * input's colour (clip → purple, matte → dashed chalk) whatever grab spot it started on;
 * the Matte card's own output is chalk anywhere; everything else keeps its source metal.
 */
export function cableMetal(sourceHandle?: string | null, targetHandle?: string | null): { metal: Metal; dashed: boolean } {
    const toolIn = toolInputKindOf(targetHandle);
    if (toolIn === 'clip') return { metal: PURPLE, dashed: false };
    if (toolIn === 'matte' || sourceHandle === MATTE_HANDLES.matteOut) return { metal: CHALK, dashed: true };
    return { metal: metalForHandle(sourceHandle ?? targetHandle ?? null), dashed: false };
}

/* ── Cascade palette: edge color by DATA KIND (module scope so the live drag-line can use it too) ── */
// Uses cascade-palette.ts as the single source of truth (§3c).
export function edgeKindColor(sourceHandle?: string | null): string {
    if (!sourceHandle) return 'rgba(255,255,255,0.15)';
    if (sourceHandle === MATTE_HANDLES.matteOut) return MATTE_CABLE_COLOR;
    return bodyColor(metalForHandle(sourceHandle), 0.95);
}

/* ── The frame choice a picture cable carries, as the OWNER's words (t_942a0de1).
   The always-visible label at the cable's middle reads this; the right-click
   "Which frame" menu writes the same four keys. One vocabulary, two readers. ── */
export function frameChoiceLabel(frame?: string | null): string {
    if (frame === 'mid') return 'Mid frame';
    if (frame === 'last') return 'Last frame';
    if (frame === 'custom') return 'Picked frame';
    return 'First frame';
}

/* ── #67v2: Edge label by handle type (module scope for dressEdge) ── */
export function edgeLabelForHandle(sourceHandle?: string | null, edgeData?: Record<string, unknown>): string {
    if (!sourceHandle) return '';
    if (sourceHandle === 'sequence-out') return 'seq';
    if (sourceHandle === 'image-out') {
        // §3c REVISED: show the chosen frame
        const f = (edgeData?.frame as string) || 'first';
        if (f === 'mid')    return 'mid';
        if (f === 'last')   return 'last';
        if (f === 'custom') return 'pin';
        return '1st';
    }
    // Legacy handles
    if (sourceHandle === 'first-frame') return '1st';
    if (sourceHandle === 'mid-frame') return 'mid';
    if (sourceHandle === 'last-frame') return 'last';
    if (sourceHandle === 'audio-out') return 'audio';
    if (sourceHandle === 'prompt-out') return 'prompt';
    if (sourceHandle === 'style-out') return 'style';
    if (sourceHandle === 'grab-out') return 'pin';
    if (sourceHandle === 'video-out') return 'video';
    return '';
}

/* ── #67v2: Dress a minimal persisted edge with full visual treatment.
 * Used by BOTH onConnect (create-time) and the hydration restore effect (load-time).
 * Persisted schema stays minimal (id, source, target, sourceHandle, targetHandle, type).
 * This function adds: style, markerEnd, label, labelStyle, labelBgStyle, data.pathOptions. ── */
export function dressEdge(edge: Edge): Edge {
    /* TOOLS-B5: a cable INTO a tool card wears THAT INPUT's colour (clip = purple, matte =
       dashed chalk), whatever grab spot it started on — even a shot's gold `sequence-out`.
       The input decides, so a cable can never look like order (gold) once it feeds a tool. */
    const toolIn = toolInputKindOf(edge.targetHandle);
    const isMatte = toolIn === 'matte' || edge.sourceHandle === MATTE_HANDLES.matteOut;
    const color = toolIn === 'clip' ? CLIP_CABLE_COLOR : isMatte ? MATTE_CABLE_COLOR : edgeKindColor(edge.sourceHandle);
    const data = edge.data as Record<string, unknown> | undefined;
    const label = toolIn ? '' : edgeLabelForHandle(edge.sourceHandle, data);
    const isSequence = !toolIn && edge.sourceHandle === 'sequence-out';
    /* ── t_942a0de1: does this cable carry a VIDEO's frames?
       `onEdgeContextMenu` decides whether to open "Which frame" from the LIVE source node
       (a video source, or an import node whose media is a video), and it stamps that answer
       here. `SmoothBezierEdge` then draws the always-visible frame label from THIS flag, so
       the label and the menu read ONE fact — they can never disagree. It is a canvas-only
       hint: never persisted, ignored by every wiring reader. */
    // Sequence (gold) wires run SIDE-to-SIDE (Right out → Left in across
    // neighbours), so they must be a STRAIGHT horizontal line — never a bezier
    // that loops back over the pictures (the t_e0461fa0 regression). `straight`
    // with the side handles gives a clean left-to-right line (owner rule t_b6b33bef).
    return {
        ...edge,
        type: isSequence ? 'straight' : (edge.type || 'smoothBezier'),
        // Cursor tier by what the wire carries:
        //  · sequence (gold)  → pure direction, no menu      → wavy cursor
        //  · image w/ frames  → RIGHT-click opens frame menu → "open content" (folder-photo) cursor
        //  · everything else  → just a connection            → plain cursor
        // (A hover cursor can't tier this: cutting a cable is the same plain click for every
        //  family — t_942a0de1 — so the hover cursor is the ONE cut cursor for all of them.)
        // `mb-cuttable` is the HOVER arm (red + cut pointer) every cable carries — see the
        // t_942a0de1 TRAP block in muybridge-nodes.css. It is a SEPARATE class from the
        // cursor tier above on purpose: the tier is what a hover cursor could be, the
        // cuttable class is what a plain click DOES.
        className: [
            toolIn
                ? `muybridge-edge--${toolIn}`
                : isSequence
                ? 'muybridge-edge--sequence'
                : (['image-out', 'first-frame', 'mid-frame', 'last-frame', 'grab-out'].includes(edge.sourceHandle ?? '')
                    ? 'muybridge-edge--editable'
                    : 'muybridge-edge--plain'),
            'mb-cuttable',
        ].join(' '),
        style: { stroke: color, strokeWidth: isSequence ? 3 : 4, ...(isMatte ? { strokeDasharray: '6 4' } : {}) },
        label: label || undefined,
        labelStyle: { fill: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: 700 },
        labelBgStyle: { fill: 'rgba(14,12,22,0.8)', rx: 4, ry: 4 },
        labelBgPadding: [4, 6] as [number, number],
        // borderRadius only applies to bezier paths; a straight sequence wire ignores it.
        data: { ...edge.data, ...(isSequence ? {} : { pathOptions: { borderRadius: 40 } }) },
        markerEnd: { type: MarkerType.ArrowClosed, color },
    };
}

/* ── #67v4: Cardinality law — the cut is a single chain. ──
 * Input slots listed here accept exactly ONE cable; a new cable into an
 * occupied slot RE-PATCHES (the old cable is removed, never two at once).
 * Sequence is also single-producer: ONE outgoing sequence cable per node.
 * Shared by onConnect (create-time) and the restore sanitizer (load-time)
 * so the two can never drift. */
export const SINGLE_CONSUMER_INPUTS = new Set([
    'sequence-in',  // the cut chain — one predecessor
    'frame-in',     // image slot
    'image-in',     // A1 Phase 2: reframe node image slot
    'first', 'mid', 'last', // keyframe slots
    'prompt-in', 'prompt',  // prompt slots
    'sfx',          // audio slot
]);

/* ── M3.2l: live connection line colored by the source handle's kind (blue from the first pixel) ──
   t_db1fc890 — THE COMPASS: while a cable is dragged out of a NEUTRAL hub source (the `out`
   pip / a picture-zone CABLE STRIP) its colour reads the DIRECTION of the hand, not the source:
   SIDEWAYS (|angle| ≤ 35°) paints GOLD (the sequence colour — the same `#d2a23c` `GOLD.body`
   paints `muybridge-edge--sequence` with, never a new gold), UP/DOWN stays today's blue.
   A legacy dot-to-dot drag (a real source handle) keeps the handle's own colour — unchanged. */
export function KindConnectionLine({ fromX, fromY, toX, toY, fromHandle }: ConnectionLineComponentProps) {
    const [path] = getBezierPath({ sourceX: fromX, sourceY: fromY, targetX: toX, targetY: toY });
    const compassGold = isHubSourceHandle(fromHandle?.id)
        && cableKindForDrag(toX - fromX, toY - fromY) === 'sequence';
    const stroke = compassGold ? GOLD.body : edgeKindColor(fromHandle?.id);
    return <path d={path} fill="none" stroke={stroke} strokeWidth={4} strokeLinecap="round" />;
}
