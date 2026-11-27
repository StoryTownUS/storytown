/* ═══════════════════════════════════════════════════════════════
   runMergeCard — the ONE pure function both doors (the card's "Make it"
   button today; the AD tool / "Send to timeline" later, TOOLS-B2) call to
   actually run a Merge tool card (TOOLS-B1, 2026-11-07).

   Reads the card's wired inputs BY NODE ID via the graph's edges (never
   array position — house law), calls the EXISTING `mergeClips` engine
   (src/lib/compose-merge/merge-clips.ts — do not write a second ffmpeg
   path here), and stores the result (or a loud error) on the card's data.

   No React, no React Flow import — `getNodes`/`getEdges`/`updateCardData`
   are injected so this is testable headless and so the AD door (later)
   can hand it the SAME three facts without a canvas mount.
   ═══════════════════════════════════════════════════════════════ */
import { mergeClips, type MergeClipsResult } from '@/lib/compose-merge/merge-clips';
import { DEFAULT_MERGE_SETTINGS, type MergeSettings } from '@/lib/compose-merge/merge-graph';
import { MERGE_HANDLES } from '../muybridge-connect';
import { findSourceSegmentId } from './finishing-card-run';

/** The small slice of a React Flow node this module needs. */
export interface MergeRunNode {
    id: string;
    data?: Record<string, unknown>;
}

/** The small slice of a React Flow edge this module needs. */
export interface MergeRunEdge {
    source: string;
    target: string;
    targetHandle?: string | null;
}

export interface MergeCardRunDeps {
    getNodes(): MergeRunNode[];
    getEdges(): MergeRunEdge[];
    /** Patches the card's own node.data (by id) — e.g. `updateNodeData` from React Flow. */
    updateCardData(cardId: string, patch: Record<string, unknown>): void;
    /** TOOLS-B1 review fix (hole 1): resolves a wired SOURCE node's durable clip/picture key when
     *  the node carries no `mediaKey`-ish field of its own on `node.data` — a shot (segmentNode,
     *  whose clip lives on the SEGMENT, not the node) or a storyboard card (whose picture lives on
     *  `project.shotRows[].media.imageRef`). The card (`MuybridgeMergeNode`) supplies this from the
     *  SAME readers the timeline player / shot card foot use — never a second copy of that lookup
     *  here, which is what kept this module pure/headless. Returns undefined when unknown; a
     *  non-durable (`blob:`/`data:`) key is REJECTED by the caller below, never trusted. Optional so
     *  older callers/tests with no shot/storyboard sources keep working unchanged. */
    clipKeyOfNode?(nodeId: string): string | undefined;
}

export type RunMergeCardResult =
    | { ok: true; mediaKey: string; binAssetId: string; kind: MergeClipsResult['kind'] }
    | { ok: false; error: string };

/** A durable key — never a `blob:`/`data:` URL (house law). */
function isDurableKey(v: unknown): v is string {
    return typeof v === 'string' && v.trim() !== '' && !/^(blob:|data:)/.test(v);
}

/** A node's own durable clip key — the SAME fields the rest of the canvas reads a picture/clip
 *  from, PLUS `resultMediaKey` (TOOLS-B1 review fix, hole 4) so a Merge card's own OUTPUT can feed
 *  another Merge card's input — Nuke-style chaining. */
function mediaKeyOfNode(node: MergeRunNode | undefined): string | undefined {
    const d = node?.data;
    if (!d) return undefined;
    const key = (d.mediaKey ?? d.croppedMediaKey ?? d.videoKey ?? d.resultMediaKey) as unknown;
    return isDurableKey(key) ? key : undefined;
}

/** The media key wired into ONE Merge input port, found by NODE ID — never array position.
 *  Tries the injected `clipKeyOfNode` (the real shot/storyboard reader) FIRST; a shot
 *  (segmentNode) carries no `mediaKey`-ish field of its own, so without this it always read as
 *  "nothing" (TOOLS-B1 review fix, hole 1). Falls back to the node's own data fields — the
 *  original behaviour — for an import/modifier/merge card, or when no resolver is injected. */
function findWiredMediaKey(
    nodes: MergeRunNode[],
    edges: MergeRunEdge[],
    cardId: string,
    handle: string,
    clipKeyOfNode?: (nodeId: string) => string | undefined,
): string | undefined {
    const edge = edges.find(e => e.target === cardId && e.targetHandle === handle);
    if (!edge) return undefined;
    const injected = clipKeyOfNode?.(edge.source);
    if (isDurableKey(injected)) return injected;
    const source = nodes.find(n => n.id === edge.source);
    return mediaKeyOfNode(source);
}

/** Runs a Merge tool card: reads its wired Foreground/Background/Matte, calls `mergeClips`,
 *  and stores the result (or a loud error) on the card itself. */
export async function runMergeCard(cardId: string, deps: MergeCardRunDeps): Promise<RunMergeCardResult> {
    const nodes = deps.getNodes();
    const edges = deps.getEdges();

    const card = nodes.find(n => n.id === cardId);
    if (!card) {
        const error = `Merge: the card "${cardId}" isn't on the canvas any more.`;
        return { ok: false, error };
    }

    const settings: MergeSettings = {
        ...DEFAULT_MERGE_SETTINGS,
        ...(card.data?.settings as Partial<MergeSettings> | undefined),
    };

    const foreground = findWiredMediaKey(nodes, edges, cardId, MERGE_HANDLES.fgIn, deps.clipKeyOfNode);
    const background = findWiredMediaKey(nodes, edges, cardId, MERGE_HANDLES.bgIn, deps.clipKeyOfNode);
    const matte = findWiredMediaKey(nodes, edges, cardId, MERGE_HANDLES.matteIn, deps.clipKeyOfNode);

    if (!foreground) {
        const error = 'Merge: this card needs a foreground clip — connect one to the Foreground port.';
        deps.updateCardData(cardId, { error, resultMediaKey: undefined });
        return { ok: false, error };
    }
    if (!background) {
        const error = 'Merge: this card needs a background clip — connect one to the Background port.';
        deps.updateCardData(cardId, { error, resultMediaKey: undefined });
        return { ok: false, error };
    }

    try {
        const result = await mergeClips({
            foreground,
            background,
            matte,
            mode: settings.mode,
            opacity: settings.opacity,
            edgeSoften: settings.edgeSoften,
            edgeGrow: settings.edgeGrow,
            x: settings.x,
            y: settings.y,
            scale: settings.scale,
            size: settings.size,
        });
        deps.updateCardData(cardId, {
            resultMediaKey: result.mediaKey,
            resultKind: result.kind,
            error: undefined,
        });
        return { ok: true, mediaKey: result.mediaKey, binAssetId: result.binAssetId, kind: result.kind };
    } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        deps.updateCardData(cardId, { error, resultMediaKey: undefined });
        return { ok: false, error };
    }
}

/* ═══════════════════════════════════════════════════════════════
   sendMergeResultToTimeline — TOOLS-M1 (2026-11-08). The Merge card's "Send to
   timeline" door, same shape/pattern as `sendFinishingCardToTimeline`
   (finishing-card-run.ts): the card's CURRENT result becomes a NEW VERSION on
   the segment of the shot wired into Merge's own FOREGROUND port (the "base
   (A) clip") — found by `findSourceSegmentId`, which already walks THROUGH a
   merge card's Foreground-before-Background (`MERGE_HANDLES.fgIn` is checked
   before `bgIn` in its `UPSTREAM_HANDLES`), so starting the walk AT a merge
   card lands on the Foreground's shot with no change needed there. ONE
   function for both doors: the card's own button and the AD tool
   (`sendToolCardToTimeline`) call this SAME export — never a copy.
   ═══════════════════════════════════════════════════════════════ */

export interface SendMergeToTimelineDeps extends MergeCardRunDeps {
    /** `addSegmentVersion` (muybridge-handle.ts) — the ONE TOOLS-A door. Injected for tests. */
    addSegmentVersion(segmentId: string, opts: { mediaKey: string; name: string; madeBy: string }): Promise<{ ok: true } | { ok: false; error: string }>;
}

/** Send to timeline: refuses loudly (and patches the card's `error`) when there's no result
 *  yet or no shot upstream — never a silent no-op. */
export async function sendMergeResultToTimeline(cardId: string, deps: SendMergeToTimelineDeps): Promise<{ ok: true; segmentId: string } | { ok: false; error: string }> {
    const nodes = deps.getNodes();
    const card = nodes.find(n => n.id === cardId);
    if (!card) return { ok: false, error: `Merge: the card "${cardId}" isn't on the canvas any more.` };
    const fail = (error: string) => { deps.updateCardData(cardId, { error }); return { ok: false as const, error }; };
    const mediaKey = card.data?.resultMediaKey;
    if (!isDurableKey(mediaKey)) return fail('Merge: nothing made yet — press Make it first.');
    const segmentId = findSourceSegmentId(nodes, deps.getEdges(), cardId);
    if (!segmentId) return fail("Merge: no shot is wired upstream — wire the Foreground to a shot to send it back to its segment.");
    const res = await deps.addSegmentVersion(segmentId, { mediaKey, name: 'Merge', madeBy: 'Merge' });
    if (res.ok === false) return fail(`Merge: ${res.error}`);
    deps.updateCardData(cardId, { error: undefined });
    return { ok: true, segmentId };
}
