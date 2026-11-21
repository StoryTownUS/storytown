/* ═══════════════════════════════════════════════════════════════
   tool-card-clip-key.ts — TOOLS-D2b review fix (2026-11-07).

   ONE pure clip-key resolver for a tool card's (Matte/Merge) wired input.
   Before this file, `MuybridgeMatteNode.tsx`, `MuybridgeMergeNode.tsx` and
   `MuybridgeNodeGraph.tsx` each kept their OWN copy of this exact two-kind
   resolver — a segmentNode (shot) reads its CURRENT clip through the clip-key
   reader, a cardNode (storyboard) reads `shotRows[].media.imageRef` by
   `shotRowId`. Three copies WILL drift (the AD's "Make it" reading a
   different clip than the card's own button is exactly the bug this fixes).

   No React/store/DOM here — the caller hands in the live nodes list +
   `ClipKeyDeps` (segments, a clip-key reader fn, shotRows), so this is
   testable with plain objects. A non-durable key (`blob:`/`data:`) is
   refused → `undefined`, same as before. Unknown node kinds → `undefined`.
   ═══════════════════════════════════════════════════════════════ */

import { mediaCardType } from './media-export-door';

export interface ClipKeyNode {
    id: string;
    type?: string;
    data?: unknown;
}

export interface ClipKeySegment {
    id: string;
    clipId?: string;
}

export interface ClipKeyShotRow {
    id: string;
    media?: { imageRef?: string };
}

export interface ClipKeyDeps {
    /** Live segments list (`useSegments.getState().segments`). */
    segments: ReadonlyArray<ClipKeySegment>;
    /** Resolves a clip's durable media key — the SAME reader `getClipKeyReader()` returns. */
    getClipKey: (clipId: string) => { mediaKey?: string | null } | null | undefined;
    /** Live shot rows (`useProjectStore.getState().project?.shotRows`), already defaulted to `[]`. */
    shotRows: ReadonlyArray<ClipKeyShotRow>;
}

/** A durable key — never a `blob:`/`data:` URL (house law). */
function isDurableClipKey(v: unknown): v is string {
    return typeof v === 'string' && v.trim() !== '' && !/^(blob:|data:)/.test(v);
}

/** Resolves a wired SOURCE node's real clip/picture key for a node that carries NO
 *  `mediaKey`-ish field of its own on `node.data` —
 *   · a shot (`segmentNode`, id `segment-<segmentId>`): its clip is the segment's CURRENT
 *     clip — `segment.clipId` resolved through `deps.getClipKey`, the SAME door TOOLS-A's
 *     "Original" snapshot and the AD's clip-key check use;
 *   · a storyboard card (`cardNode`): its picture is `shotRows[].media.imageRef` by
 *     `data.shotRowId`.
 *  Returns undefined for any other kind (import/modifier/merge cards keep their own plain
 *  `mediaKey` field read in `merge-card-run.ts`/`matte-card-run.ts`'s fallback). A
 *  non-durable key is rejected here too. */
export function clipKeyOfToolInput(
    nodeId: string,
    nodes: ReadonlyArray<ClipKeyNode>,
    deps: ClipKeyDeps,
): string | undefined {
    const n = nodes.find(x => x.id === nodeId);
    if (!n) return undefined;
    if (n.type === 'segmentNode') {
        const segmentId = nodeId.replace(/^segment-/, '');
        const seg = deps.segments.find(s => s.id === segmentId);
        if (!seg?.clipId) return undefined;
        const read = deps.getClipKey(seg.clipId);
        return isDurableClipKey(read?.mediaKey) ? (read!.mediaKey as string) : undefined;
    }
    // A4 (2026-11-08): a loose Bin / imported VIDEO card carries its own durable key.
    if (n.type === 'importNode') {
        const d = (n.data ?? {}) as Record<string, unknown>;
        const key = mediaCardType(n as { type?: string; data?: Record<string, unknown> }) === 'clip' ? d.mediaKey as string | undefined : undefined;
        return isDurableClipKey(key) ? key : undefined;
    }
    if (n.type === 'cardNode') {
        const rowId = (n.data as Record<string, unknown> | undefined)?.shotRowId as string | undefined;
        const ref = rowId ? deps.shotRows.find(r => r.id === rowId)?.media?.imageRef : undefined;
        return isDurableClipKey(ref) ? ref : undefined;
    }
    return undefined;
}

export interface WireSigEdge {
    id: string;
    source: string;
    target: string;
    targetHandle?: string | null;
}

/** The ONE signature of "what is wired INTO this card" (review fix, t_4f6c05db).
 *  A `useMemo` over `useReactFlow()`'s `getNodes`/`getEdges` NEVER recomputes — those
 *  getters are stable references, so a card wired AFTER mount never re-priced until
 *  reload. Subscribe to the live edges with React Flow's `useStore` instead, selecting
 *  THIS string (never the raw edges array — that re-renders on every unrelated edge
 *  change/position drag). Sorted (`source:targetHandle`, joined by '|') so the SAME set
 *  of wires in a different array order still matches. Identity is by edge/node id, never
 *  array position. Empty / no match → ''. */
export function wiredInputSignature(edges: ReadonlyArray<WireSigEdge>, cardId: string): string {
    return edges
        .filter(e => e.target === cardId)
        .map(e => `${e.source}:${e.targetHandle ?? ''}`)
        .sort()
        .join('|');
}
