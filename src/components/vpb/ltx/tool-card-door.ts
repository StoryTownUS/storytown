/* ═══════════════════════════════════════════════════════════════
   tool-card-door.ts — TOOLS-D1 (2026-11-07): the PURE half of
   "timeline right-click → Tools (Matte/Merge) = the SAME card the
   canvas's own add-menu makes — one action, two doors."

   `planToolCardForClip(kind, clipId, nodes, segments)`:
     · finds the shot card wired to the timeline clip BY ID (the segment
       whose `clipId === clipId`, then its `segment-<id>` node — never
       array position);
     · builds the tool node through the SAME factory the canvas's add
       menu uses (`newMatteNode` / `newMergeNode`, muybridge-node-factory.ts),
       placed to the right of that shot card, in free space (new-picture `freeSpot`);
     · wires the cable from the shot's clip output into the tool's clip
       input through the SAME connect rule a user's drag uses
       (`resolveMatteConnection` / `resolveMergeConnection`,
       muybridge-connect.ts) — never a hand-written edge that skips it.
   A clip with no shot card (an imported file, or a shot not open on the
   canvas) is a plain-words refusal, never a silent/guessed card.

   No React, no store, no DOM — the canvas door (`ToolCardAdder` in
   `muybridge-handle.ts`, wired in `MuybridgeNodeGraph.tsx`) supplies the
   live nodes/segments and APPLIES the plan (setNodes/setEdges + one undo
   snapshot + `dressEdge`, same as every other connect path).
   ═══════════════════════════════════════════════════════════════ */
import { mediaCardType } from './media-export-door';

import type { Node, Edge } from '@xyflow/react';
import { newMatteNode, newMergeNode, newFinishingNode, newGradeNode } from '../muybridge-node-factory';
import {
    resolveMatteConnection, resolveMergeConnection, resolveFinishConnection, nodeKindFromType,
    MATTE_HANDLES, MERGE_HANDLES, FINISH_HANDLES,
    type ConnectNodeKind,
} from '../muybridge-connect';
import { FINISHING_KINDS, type FinishingKind } from '../finishing-cards';
import { freeSpot } from '../new-picture';

/* TOOLS-D3 (2026-11-07): widened from 'matte' | 'merge' to also take the three finishing
   kinds (FinishingKind, finishing-cards.ts) — ONE kind type, never a second hand list.
   TOOLS-H2: 'grade' added — the Grade card (grade-card.ts) shares the finishing cards'
   ports (muybridge-connect's `gradeNode` case → 'finishing'), so it reuses `FINISH_HANDLES` /
   `resolveFinishConnection` exactly like refine/upscale/decompress below. */
export type ToolCardKind = 'matte' | 'merge' | 'grade' | FinishingKind;
export const TOOL_CARD_KINDS: readonly ToolCardKind[] = ['matte', 'merge', 'grade', ...FINISHING_KINDS];

/** The minimal shot-card shape the planner needs — loose enough that a pure test can pass a
 *  plain object, with no React Flow runtime required. */
export interface ToolDoorNode {
    id: string;
    type?: string;
    data?: Record<string, unknown>;
    position: { x: number; y: number };
    measured?: { width?: number; height?: number };
}

/** The minimal segment shape the planner needs. Identity is `clipId`, never array position. */
export interface ToolDoorSegment {
    id: string;
    clipId?: string | null;
}

export interface ToolCardPlan {
    /** The new tool node, exactly as `newMatteNode`/`newMergeNode` built it. */
    node: Node;
    /** The cable from the shot card's clip output into the tool's clip input, resolved through
     *  the SAME connect rule a user's drag uses. The caller still `dressEdge`s it, same as
     *  every other connect path — this is the undressed shape. */
    edge: Edge;
}

export type ToolCardPlanResult =
    | ({ ok: true } & ToolCardPlan)
    | { ok: false; error: string };

/** Placement only (cosmetic) — mirrors `muybridge-row-layout.ts`'s `CARD_WIDTH`/`ARRANGE_GAP.x`
 *  without importing it, so this module stays dependency-free. Never used for any rule logic. */
const FALLBACK_CARD_WIDTH = 480;
/** A new tool card's box for the free-spot check (480 wide = the factories' `width`; height not measured yet).
 *  ponytail: a generous guess (picture frame + controls); the measured height takes over for cards already placed. */
export const TOOL_CARD_W = 480;
export const TOOL_CARD_H = 480;
const TOOL_CARD_GAP_X = 120;

/**
 * Finds the shot card wired to `clipId`, builds the `kind` tool card beside it, and wires the
 * cable from the shot's clip output into the tool's one clip input — through the SAME connect
 * rule a user's drag uses (`resolveMatteConnection` / `resolveMergeConnection`).
 */
export function planToolCardForClip(
    kind: ToolCardKind,
    clipId: string,
    nodes: ReadonlyArray<ToolDoorNode>,
    segments: ReadonlyArray<ToolDoorSegment>,
): ToolCardPlanResult {
    const shot = shotNodeForClip(clipId, nodes, segments);
    return shot.ok ? planToolCardFrom(kind, shot.node, 'shot', nodes) : shot;
}

/** The shot card wired to a timeline clip, BY ID (segment `clipId` → its `segment-<id>` node) — the ONE lookup the tool
 *  cards and the Change-it modifier cards (MuybridgeNodeGraph `handleAddModifierCardForClip`) share. */
export function shotNodeForClip<N extends ToolDoorNode>(clipId: string, nodes: ReadonlyArray<N>, segments: ReadonlyArray<ToolDoorSegment>):
    { ok: true; node: N; segmentId: string } | { ok: false; error: string } {
    const seg = segments.find((s) => s.clipId === clipId);
    if (!seg) {
        return { ok: false, error: 'This clip has no shot card — only a shot (not an imported file) can take a tool.' };
    }
    const shotNode = nodes.find((n) => n.id === `segment-${seg.id}`);
    if (!shotNode) {
        return { ok: false, error: 'This shot isn’t open on the canvas — open Muybridge to add a tool to it.' };
    }
    return { ok: true, node: shotNode, segmentId: seg.id };
}

/**
 * A4 (2026-11-08): the SAME tool card, wired to a loose VIDEO card on the canvas (an imported or
 * Bin clip that isn't a shot) — the video card's own "+" menu calls this. Same placement, same
 * connect rule as a user's drag (a cardNode is a 'picture' source to the tool rules).
 */
export function planToolCardForCard(
    kind: ToolCardKind,
    cardNodeId: string,
    nodes: ReadonlyArray<ToolDoorNode>,
): ToolCardPlanResult {
    const card = nodes.find((n) => n.id === cardNodeId);
    if (!card) return { ok: false, error: 'That card isn’t on the canvas any more.' };
    // A loose Bin/imported clip lands as an importNode (mediaType 'video'); a picture card that was
    // made to move is a cardNode with a motion video — the SAME still/clip rule as the card's own menu.
    // Finish the film (2026-11-23): a finishing / Grade card's OWN result feeds the next card of the chain
    // (Decompression → Refine Details → Upscale → Grade) — the same connect rule a drag from its clip out uses.
    if (nodeKindFromType(card.type) === 'finishing') return planToolCardFrom(kind, card, 'finishing', nodes);
    if (mediaCardType(card) !== 'clip') return { ok: false, error: 'Only a video card on the canvas can take this tool — a picture goes through Edit picture….' };
    return planToolCardFrom(kind, card, 'picture', nodes);
}

function planToolCardFrom(
    kind: ToolCardKind,
    shotNode: ToolDoorNode,
    sourceKind: ConnectNodeKind,
    nodes: ReadonlyArray<ToolDoorNode>,
): ToolCardPlanResult {
    const shotNodeId = shotNode.id;

    const width = shotNode.measured?.width ?? FALLBACK_CARD_WIDTH;
    const x = shotNode.position.x + width + TOOL_CARD_GAP_X;
    // M-TOOLS-WIRE (2026-11-08): a second tool on the same shot used to land EXACTLY on top of the
    // first (live: three Upscale cards stacked, only the top one visible). Step down past any card
    // already sitting at that spot.
    // card-lands-clear (2026-12-08, Leo: a card landed ON two other cards): the same corner test missed big cards —
    // the spot is now the canvas's ONE free-spot rule (new-picture `freeSpot`): whole boxes, never overlapping.
    const { y } = freeSpot({ x, y: shotNode.position.y }, nodes, TOOL_CARD_W, TOOL_CARD_H);
    const node: Node = kind === 'matte' ? newMatteNode(x, y)
        : kind === 'merge' ? newMergeNode(x, y)
        : kind === 'grade' ? newGradeNode(x, y)
        : newFinishingNode(kind, x, y);

    const targetHandle = kind === 'matte' ? MATTE_HANDLES.clipIn : kind === 'merge' ? MERGE_HANDLES.fgIn : FINISH_HANDLES.clipIn;
    const resolved = kind === 'matte'
        ? resolveMatteConnection({ sourceNodeId: shotNodeId, targetNodeId: node.id, sourceKind, targetHandle })
        : kind === 'merge'
        ? resolveMergeConnection({ sourceNodeId: shotNodeId, targetNodeId: node.id, sourceKind, targetHandle })
        : resolveFinishConnection({ sourceNodeId: shotNodeId, targetNodeId: node.id, sourceKind, targetHandle });
    if (!resolved.ok) {
        return { ok: false, error: resolved.message };
    }

    const edge: Edge = {
        id: `edge-tool-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        source: shotNodeId,
        target: node.id,
        sourceHandle: resolved.sourceHandle,
        targetHandle: resolved.targetHandle,
    };

    return { ok: true, node, edge };
}

/**
 * merge-over (owner 2026-11-27): the Matte card's "Merge over…" — a Merge card beside the Matte card, wired through the
 * SAME connect rule a user's drag uses: Foreground = the clip wired INTO the Matte card (the original green clip),
 * Matte = the Matte card (its matte output), Background = the named shot's card. The card remembers the background
 * shot (`landOnSegmentId`) so its Send lands there as a new version.
 */
export function planMergeOver(
    matteCardId: string,
    backgroundSegmentId: string,
    nodes: ReadonlyArray<ToolDoorNode>,
    edges: ReadonlyArray<{ source: string; target: string; targetHandle?: string | null }>,
): { ok: true; node: Node; edges: Edge[] } | { ok: false; error: string } {
    const matte = nodes.find((n) => n.id === matteCardId);
    if (!matte) return { ok: false, error: 'That Matte card isn’t on the canvas any more.' };
    const inEdge = edges.find((e) => e.target === matteCardId && e.targetHandle === MATTE_HANDLES.clipIn);
    const fgNode = inEdge ? nodes.find((n) => n.id === inEdge.source) : undefined;
    if (!fgNode) return { ok: false, error: 'No clip is wired into this Matte card, so there is no original clip to put in front.' };
    const bgNode = nodes.find((n) => n.id === `segment-${backgroundSegmentId}`);
    if (!bgNode) return { ok: false, error: 'The background shot isn’t open on the canvas — open its card, then try again.' };
    if (bgNode.id === fgNode.id) return { ok: false, error: 'The background is the same shot as the green clip — pick another shot.' };
    // Placement (cosmetic): right of the Matte card, below any card already there — the same rule as planToolCardFrom.
    const x = matte.position.x + (matte.measured?.width ?? FALLBACK_CARD_WIDTH) + TOOL_CARD_GAP_X;
    const { y } = freeSpot({ x, y: matte.position.y }, nodes, TOOL_CARD_W, TOOL_CARD_H);
    const node: Node = newMergeNode(x, y);
    node.data = { ...(node.data ?? {}), landOnSegmentId: backgroundSegmentId, mergeOverMatteId: matteCardId };
    const wires: Array<[ToolDoorNode, string]> = [[fgNode, MERGE_HANDLES.fgIn], [matte, MERGE_HANDLES.matteIn], [bgNode, MERGE_HANDLES.bgIn]];
    const out: Edge[] = [];
    for (const [src, targetHandle] of wires) {
        const r = resolveMergeConnection({ sourceNodeId: src.id, targetNodeId: node.id, sourceKind: nodeKindFromType(src.type, false, src.data), targetHandle });
        if (!r.ok) return { ok: false, error: r.message };
        out.push({ id: `e-${src.id}-${node.id}-${targetHandle}`, source: src.id, target: node.id, sourceHandle: r.sourceHandle, targetHandle: r.targetHandle });
    }
    return { ok: true, node, edges: out };
}
