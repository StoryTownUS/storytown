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
    const src = nodes.find(n => n.id === edge.source);
    if (handle === MERGE_HANDLES.matteIn && isMatteCard(src)) {
        // merge-over (owner 2026-11-27): a Matte card into the Matte port gives its GRAYSCALE matte — never the cut-out
        // (an Alpha Gen cut-out is a ProRes 4444 the browser can't open). No matte yet → nothing (the run says so).
        const k = src?.data?.resultMatteKey;
        return isDurableKey(k) ? k : undefined;
    }
    const injected = clipKeyOfNode?.(edge.source);
    if (isDurableKey(injected)) return injected;
    const source = nodes.find(n => n.id === edge.source);
    return mediaKeyOfNode(source);
}

const isMatteCard = (n: MergeRunNode | undefined) => !!n && /^matte-/.test(n.id);

/** merge-over: what a merged shot was built from — the EXPORT rebuilds it from these at full quality (edit-package). */
export interface MergeRecipe {
    foreground: string; background: string; matte?: string;
    /** The Matte card's see-through pro file (ProRes 4444 alpha) — the package's disabled V3 layer. */
    cutout?: string;
    settings: MergeSettings;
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
    const matteEdge = edges.find(e => e.target === cardId && e.targetHandle === MERGE_HANDLES.matteIn);
    const matteCard = matteEdge ? nodes.find(n => n.id === matteEdge.source) : undefined;
    if (isMatteCard(matteCard) && !matte) {
        const error = 'Merge: the Matte card wired into the Matte port has no grayscale matte yet — press "Merge over…" on the Matte card (it makes one), or make the Matte again.';
        deps.updateCardData(cardId, { error, resultMediaKey: undefined });
        return { ok: false, error };
    }
    if (!background) {
        const error = 'Merge: this card needs a background clip — connect one to the Background port.';
        deps.updateCardData(cardId, { error, resultMediaKey: undefined });
        return { ok: false, error };
    }

    try {
        // rehearsal 5: every card setting rides (incl. Remove green spill + screen edge shrink).
        const result = await mergeClips({ ...settings, foreground, background, matte });
        const cutout = isMatteCard(matteCard) ? matteCard?.data?.resultMasterKey ?? matteCard?.data?.resultMediaKey : undefined;
        // rehearsal 5: the recipe keeps what the merge REALLY ran with (Auto spill resolved) — the export rebuild = the preview.
        const recipe: MergeRecipe = { foreground, background, ...(matte ? { matte } : {}), ...(isDurableKey(cutout) ? { cutout } : {}), settings: result.settings ?? settings };
        deps.updateCardData(cardId, {
            resultMediaKey: result.mediaKey,
            resultKind: result.kind,
            resultRecipe: recipe,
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
    addSegmentVersion(segmentId: string, opts: { mediaKey: string; name: string; madeBy: string; settings?: Record<string, string> }): Promise<{ ok: true } | { ok: false; error: string }>;
    /** rehearsal 4: the open timeline's edit door (read + setClipsEnabled) and shot lookups. Absent = nothing switched off. */
    editDoor?(): import('./timeline-edit-door').TimelineEditDoor | null;
    clipOfSegment?(segmentId: string): string | null | undefined;
    shotName?(segmentId: string): string;
}

/** rehearsal 4 (Leo test: the program still showed green Leo after a Merge-over send): the FOREGROUND shot's own clip and
 *  its "put above" cut-out copies (asset `version-<fgClipId>-…`) that are ON, picture, on a HIGHER track than the
 *  background shot's clip and overlap it in time. Pure; by clip id, never position. */
export function greenClipsAbove(view: Pick<import('./timeline-edit-door').TimelineEditView, 'clips' | 'tracks'>, bgClipId: string, fgClipId: string): string[] {
    const row = (trackId: string | null) => view.tracks.findIndex(t => t.id === trackId);
    const bg = view.clips.find(c => c.id === bgClipId);
    if (!bg) return [];
    return view.clips.filter(c => c.on && (c.kind === 'video' || c.kind === 'image') && row(c.trackId) > row(bg.trackId)
        && c.start < bg.end && c.end > bg.start
        && (c.id === fgClipId || (c.assetId ?? '').startsWith(`version-${fgClipId}-`))).map(c => c.id);
}

/** Send to timeline: refuses loudly (and patches the card's `error`) when there's no result
 *  yet or no shot upstream — never a silent no-op. */
export async function sendMergeResultToTimeline(cardId: string, deps: SendMergeToTimelineDeps): Promise<{ ok: true; segmentId: string; turnedOff?: string[]; turnedOffLine?: string } | { ok: false; error: string }> {
    const nodes = deps.getNodes();
    const card = nodes.find(n => n.id === cardId);
    if (!card) return { ok: false, error: `Merge: the card "${cardId}" isn't on the canvas any more.` };
    const fail = (error: string) => { deps.updateCardData(cardId, { error }); return { ok: false as const, error }; };
    const mediaKey = card.data?.resultMediaKey;
    if (!isDurableKey(mediaKey)) return fail('Merge: nothing made yet — press Make it first.');
    // merge-over (owner 2026-11-27): a card made by "Merge over…" lands on its BACKGROUND shot (the green-screen beat).
    const landOn = card.data?.landOnSegmentId;
    const segmentId = typeof landOn === 'string' && landOn ? landOn : findSourceSegmentId(nodes, deps.getEdges(), cardId);
    if (!segmentId) return fail("Merge: no shot is wired upstream — wire the Foreground to a shot to send it back to its segment.");
    // The take carries its recipe: the edit package rebuilds the shot from these masters (never the preview).
    const recipe = card.data?.resultRecipe as MergeRecipe | undefined;
    const { MERGE_RECIPE_KEY } = await import('@/lib/ltx-gpu-tools');
    const res = await deps.addSegmentVersion(segmentId, { mediaKey, name: 'Merge', madeBy: 'Merge', ...(recipe ? { settings: { [MERGE_RECIPE_KEY]: JSON.stringify(recipe) } } : {}) });
    if (res.ok === false) return fail(`Merge: ${res.error}`);
    deps.updateCardData(cardId, { error: undefined });
    // rehearsal 4: the foreground's own green clip (and its old cut-out) above the background now hides the Merge —
    // switch them OFF (one Ctrl+Z, never deleted) and say so in one line. Read back: they really are off.
    const fgSeg = typeof landOn === 'string' && landOn ? findSourceSegmentId(nodes, deps.getEdges(), cardId) : null;
    const door = deps.editDoor?.();
    const bgClip = deps.clipOfSegment?.(segmentId), fgClip = fgSeg && fgSeg !== segmentId ? deps.clipOfSegment?.(fgSeg) : null;
    if (!door || !bgClip || !fgClip) return { ok: true, segmentId };
    const ids = greenClipsAbove(door.read(), bgClip, fgClip);
    if (!ids.length) return { ok: true, segmentId };
    door.setClipsEnabled(ids, false);
    const stillOn = door.read().clips.filter(c => ids.includes(c.id) && c.on);
    const fg = deps.shotName?.(fgSeg!) ?? 'the foreground shot', bg = deps.shotName?.(segmentId) ?? 'the shot';
    if (stillOn.length) return { ok: true, segmentId, turnedOffLine: `Could not turn off ${fg}'s green-screen clip above ${bg} — it still covers the Merge; switch it off in its clip menu (Disable).` };
    const what = ids.length === 1 ? `${fg}'s green-screen clip` : `${fg}'s green-screen clip and its cut-out`;
    return { ok: true, segmentId, turnedOff: ids, turnedOffLine: `Turned off ${what} above — it's now inside ${bg}'s Merge.` };
}

/** rehearsal 4: the live extras for sendMergeResultToTimeline — the SAME for the card's Send button and the AD. */
export async function liveMergeSendExtras(): Promise<Pick<SendMergeToTimelineDeps, 'editDoor' | 'clipOfSegment' | 'shotName'>> {
    const [{ getTimelineEditDoor }, { useSegments }, { shotName }] = await Promise.all([
        import('./muybridge-handle'), import('@/stores/segment-store'), import('@/lib/assistant-director/ad-plain-names')]);
    return {
        editDoor: getTimelineEditDoor,
        clipOfSegment: (id) => useSegments.getState().segments.find(s => s.id === id)?.clipId,
        shotName: (id) => shotName(id, useSegments.getState().segments),
    };
}
