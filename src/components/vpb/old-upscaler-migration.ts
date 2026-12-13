/* ═══════════════════════════════════════════════════════════════
   old-upscaler-migration.ts — ONE-DOOR (owner 2026-12-08: "the rule is just one door — we must eliminate the old
   upscaler"). The old Upscale Video modifier (tool-manifest 'upscale-video', a `reframeNode` with
   data.toolKey 'upscale-video') is gone. A saved project that still has one loads it as the Upscale card
   (`upscaleNode`) with the SAME id and the same wires: the cable into it lands on the card's clip input, a cable out
   of it leaves from the card's clip output. A picked "Target" (1080p / 4K) becomes the card's Size at the film's
   shape. Never drops a node. Pure — the canvas restore (MuybridgeNodeGraph) calls it on the saved extras + edges.
   Lock: src/__tests__/old-upscaler-migration.test.ts.
   ═══════════════════════════════════════════════════════════════ */
import { FINISHING_CARDS, finishingSizes } from './finishing-cards';
import { FINISH_HANDLES, nodeKindFromType, toolSourceHandle } from './muybridge-connect';

export const OLD_UPSCALER_TOOL_KEY = 'upscale-video';

type SavedNode = { id: string; type: string; position: { x: number; y: number }; data: Record<string, unknown> };
type SavedEdge = { id: string; source: string; target: string; sourceHandle?: string; targetHandle?: string };

const isOldUpscaler = (n: SavedNode) => n.data?.toolKey === OLD_UPSCALER_TOOL_KEY;

/** The old modifier's Target words → the Upscale card's short edge. */
const TARGET_SHORT: Record<string, number> = { '1080p': 1080, '4K': 2160, '4k': 2160 };

export function migrateOldUpscalers<N extends SavedNode, E extends SavedEdge>(
    extras: N[] | null, edges: E[] | null, aspect?: string | null,
): { extras: N[] | null; edges: E[] | null; moved: number } {
    const oldIds = new Set((extras ?? []).filter(isOldUpscaler).map((n) => n.id));
    if (!oldIds.size) return { extras, edges, moved: 0 };
    const typeOf = new Map((extras ?? []).map((n) => [n.id, n.type]));
    const nextExtras = (extras ?? []).map((n) => {
        if (!oldIds.has(n.id)) return n;
        const params = (n.data?.toolParams ?? {}) as Record<string, unknown>;
        const short = TARGET_SHORT[String(params.targetResolution ?? '')];
        const size = short ? finishingSizes(aspect, [short])[0] : undefined;
        return { ...n, type: FINISHING_CARDS.upscale.nodeType, data: size ? { settings: { width: size.w, height: size.h } } : {} };
    });
    const nextEdges = (edges ?? []).map((e) => {
        if (oldIds.has(e.target)) {
            // The source's clip output, by the same rule a user's drag uses (a chained old upscaler = a finishing card now).
            const srcType = oldIds.has(e.source) ? FINISHING_CARDS.upscale.nodeType : typeOf.get(e.source);
            return { ...e, targetHandle: FINISH_HANDLES.clipIn, sourceHandle: toolSourceHandle(nodeKindFromType(srcType)) };
        }
        if (oldIds.has(e.source)) return { ...e, sourceHandle: FINISH_HANDLES.clipOut };
        return e;
    });
    return { extras: nextExtras, edges: edges ? nextEdges : edges, moved: oldIds.size };
}
