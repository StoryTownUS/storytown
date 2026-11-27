/* ═══════════════════════════════════════════════════════════════
   runMatteCard / resumeMatteCard — the Matte ("Alpha Gen") tool card's pure
   run functions (TOOLS-B2, 2026-11-07). Mirrors `merge-card-run.ts`'s shape
   exactly: no React, no React Flow import — `getNodes`/`getEdges`/
   `updateCardData` are injected so this is testable headless and so the AD
   door (later) can hand it the SAME facts without a canvas mount.

   Reads the card's wired clip BY NODE ID via the graph's edges (never array
   position — house law), calls the ONE Bridge door `runFinishingTool`
   (src/lib/studio-bridge/finishing-tool.ts) for job 'video-matte' with the
   EXACT engine the card picked (no fallback to another engine — house law
   "exact engine"), and stores the result (a new version) or a loud error on
   the card's data. Do NOT fetch any provider directly, do NOT read keys —
   the door does both.

   PENDING (house law, "never resubmit"): a `{pending:true}` result from the
   door means fal already billed the job — `runMatteCard` stores
   `{jobId, resumeToken}` on the card and adds NO version. `resumeMatteCard`
   polls the SAME job via `resumeFinishingTool` and is the ONLY way to pick a
   pending job back up.
   ═══════════════════════════════════════════════════════════════ */
import { runFinishingTool, resumeFinishingTool, FinishingJobLinkLostError, FinishingToolBugError, type RunFinishingToolPending } from '@/lib/studio-bridge/finishing-tool';
import { BridgeJobFailedError } from '@/lib/studio-bridge/run-bridge-job';
import { gridCellByMenuId } from '@/lib/studio-bridge/grid';
import { MATTE_HANDLES } from '../muybridge-connect';
import { clipSourceFacts, isCardRunning, markCardRunning, clearCardRunning, type ClipMeta } from './finishing-card-run';

/** The small slice of a React Flow node this module needs. */
export interface MatteRunNode {
    id: string;
    data?: Record<string, unknown>;
}

/** The small slice of a React Flow edge this module needs. */
export interface MatteRunEdge {
    source: string;
    target: string;
    targetHandle?: string | null;
}

/** The exact engine a Matte card picked — identity by {manifestId, modelId}, never a label. */
export interface MatteEngine {
    manifestId: string;
    modelId: string;
}

/** A landed Matte result, as a version on the card (new run = new version, by id). */
export interface MatteVersion {
    id: string;
    mediaKey: string;
    at: number;
}

export interface MatteCardRunDeps {
    getNodes(): MatteRunNode[];
    getEdges(): MatteRunEdge[];
    /** Patches the card's own node.data (by id) — e.g. `updateNodeData` from React Flow. */
    updateCardData(cardId: string, patch: Record<string, unknown>): void;
    /** Resolves a wired SOURCE node's durable clip/picture key when the node carries no
     *  `mediaKey`-ish field of its own on `node.data` — a shot (segmentNode) or a storyboard
     *  card. The card supplies this from the SAME readers the rest of the canvas uses — never
     *  a second copy of that lookup here. Returns undefined when unknown; a non-durable
     *  (`blob:`/`data:`) key is REJECTED below, never trusted. */
    clipKeyOfNode?(nodeId: string): string | undefined;
    /** The clip's REAL pixels/fps/length (t_cb54e38a, "true price quote") — same resolver shape
     *  as `finishing-card-run.ts`'s `FinishingCardRunDeps.clipFactsOfKey`: tests inject a stub,
     *  production falls back to `defaultClipSourceFacts` (hidden `<video>` probe, fps never
     *  guessed). Never a second copy of the fallback order — see `finishing-card-run.ts`. */
    clipFactsOfKey?(mediaKey: string): Promise<ClipMeta> | ClipMeta;
}

export type RunMatteCardResult =
    | { ok: true; mediaKey: string }
    | { ok: 'pending' }
    | { ok: false; error: string };

/** A durable key — never a `blob:`/`data:` URL (house law). */
function isDurableKey(v: unknown): v is string {
    return typeof v === 'string' && v.trim() !== '' && !/^(blob:|data:)/.test(v);
}

/** A node's own durable clip key — the SAME fields the rest of the canvas reads a
 *  picture/clip from, PLUS `resultMediaKey` so a tool card's own OUTPUT can feed another
 *  card's input. */
function mediaKeyOfNode(node: MatteRunNode | undefined): string | undefined {
    const d = node?.data;
    if (!d) return undefined;
    const key = (d.mediaKey ?? d.croppedMediaKey ?? d.videoKey ?? d.resultMediaKey) as unknown;
    return isDurableKey(key) ? key : undefined;
}

/** The media key wired into the Matte card's ONE clip input, found by NODE ID — never array
 *  position. Tries the injected `clipKeyOfNode` (the real shot/storyboard reader) FIRST, falls
 *  back to the source node's own data fields (import/modifier/merge/matte card). */
export function findWiredClipKey(
    nodes: MatteRunNode[],
    edges: MatteRunEdge[],
    cardId: string,
    clipKeyOfNode?: (nodeId: string) => string | undefined,
): string | undefined {
    const edge = edges.find(e => e.target === cardId && e.targetHandle === MATTE_HANDLES.clipIn);
    if (!edge) return undefined;
    const injected = clipKeyOfNode?.(edge.source);
    if (isDurableKey(injected)) return injected;
    const source = nodes.find(n => n.id === edge.source);
    return mediaKeyOfNode(source);
}

function addVersion(card: MatteRunNode | undefined, mediaKey: string): MatteVersion[] {
    const existing = (card?.data?.versions as MatteVersion[] | undefined) ?? [];
    return [...existing, { id: `matte-v-${Date.now()}`, mediaKey, at: Date.now() }];
}

/** Runs a Matte tool card: reads its wired clip, calls `runFinishingTool` for the card's
 *  EXACT picked engine, and stores the result (a new version) or a loud error on the card. */
export async function runMatteCard(cardId: string, deps: MatteCardRunDeps): Promise<RunMatteCardResult> {
    // TOOLS-H11: shared registry (finishing-card-run.ts) — stops the AD door and the card's
    // own button from ever billing two jobs for the same card at once.
    if (isCardRunning(cardId)) {
        return { ok: false, error: 'Matte: already being made — wait for it (no second charge).' };
    }
    const nodes = deps.getNodes();
    const edges = deps.getEdges();

    const card = nodes.find(n => n.id === cardId);
    if (!card) {
        const error = `Matte: the card "${cardId}" isn't on the canvas any more.`;
        return { ok: false, error };
    }

    const engine = card.data?.engine as MatteEngine | undefined;
    if (!engine?.manifestId || !engine?.modelId) {
        const error = 'Matte: pick an engine first.';
        deps.updateCardData(cardId, { error });
        return { ok: false, error };
    }

    const inputMediaKey = findWiredClipKey(nodes, edges, cardId, deps.clipKeyOfNode);
    if (!inputMediaKey) {
        const error = 'Matte: connect a clip first.';
        deps.updateCardData(cardId, { error, resultMediaKey: undefined });
        return { ok: false, error };
    }

    const settings = (card.data?.settings as Record<string, unknown> | undefined) ?? {};
    markCardRunning(cardId);
    try {
        const facts = await clipSourceFacts(inputMediaKey, deps);
        const result = await runFinishingTool({
            job: 'video-matte',
            door: engine.manifestId,
            modelId: engine.modelId,
            inputMediaKey,
            settings: { ...facts, ...settings },
            // TOOLS-H12b: write `pending` onto the card THE MOMENT the job is submitted — before
            // the internal poll loop even starts — so a page change mid-poll never loses it.
            onPending: (p) => deps.updateCardData(cardId, { pending: p, error: undefined }),
        });
        if (result.pending) {
            deps.updateCardData(cardId, { pending: result.pending, error: undefined });
            return { ok: 'pending' };
        }
        const mediaKey = result.mediaKey as string;
        deps.updateCardData(cardId, {
            resultMediaKey: mediaKey,
            versions: addVersion(card, mediaKey),
            error: undefined,
            pending: undefined,
        });
        return { ok: true, mediaKey };
    } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        // SHIP R-8: a job the maker failed for good is never checked again (onPending had saved it on the card).
        deps.updateCardData(cardId, { error, resultMediaKey: undefined, ...(e instanceof BridgeJobFailedError ? { pending: undefined } : {}) });
        return { ok: false, error };
    } finally {
        clearCardRunning(cardId);
    }
}

/** Resumes a Matte card's `pending` job — NEVER resubmits. Polls the SAME job via
 *  `resumeFinishingTool` and lands the result through the SAME version-add path
 *  `runMatteCard` uses. Still pending → stores the refreshed resume handle, no version added. */
export async function resumeMatteCard(cardId: string, deps: MatteCardRunDeps): Promise<RunMatteCardResult> {
    if (isCardRunning(cardId)) {
        return { ok: false, error: 'Matte: already being made — wait for it (no second charge).' };
    }
    const nodes = deps.getNodes();
    const card = nodes.find(n => n.id === cardId);
    if (!card) {
        const error = `Matte: the card "${cardId}" isn't on the canvas any more.`;
        return { ok: false, error };
    }

    const pending = card.data?.pending as RunFinishingToolPending | undefined;
    const engine = card.data?.engine as MatteEngine | undefined;
    if (!pending || !engine?.manifestId || !engine?.modelId) {
        const error = 'Matte: nothing to resume.';
        return { ok: false, error };
    }
    const settings = (card.data?.settings as Record<string, unknown> | undefined) ?? {};

    markCardRunning(cardId);
    try {
        const result = await resumeFinishingTool(
            { job: 'video-matte', door: engine.manifestId, modelId: engine.modelId, settings },
            pending,
        );
        if (result.pending) {
            deps.updateCardData(cardId, { pending: result.pending });
            return { ok: 'pending' };
        }
        const mediaKey = result.mediaKey as string;
        deps.updateCardData(cardId, {
            resultMediaKey: mediaKey,
            versions: addVersion(card, mediaKey),
            error: undefined,
            pending: undefined,
        });
        return { ok: true, mediaKey };
    } catch (e) {
        if (e instanceof FinishingJobLinkLostError) {
            // TOOLS-H14: the real job is unrecoverable (lost by the old pre-H13 bug) — clear
            // `pending` so the card goes back to a plain makeable state. No "Check again": that
            // button can never work once the real job id is gone.
            deps.updateCardData(cardId, { error: e.message, pending: undefined });
            return { ok: false, error: e.message };
        }
        if (e instanceof BridgeJobFailedError) {
            // The MAKER itself terminally failed the job (jobFailed:true from the route's
            // mode:'poll' leg) — the pending job is dead, nothing was made. Clear `pending`
            // (never leave a dead job "still being made" forever) so "Make it" is free again.
            const makerName = gridCellByMenuId(`${engine.manifestId}|${engine.modelId}`)?.door.doorName ?? engine.manifestId;
            const error = `Matte: ${makerName} says the job failed: ${e.reason}. Nothing was made; you can press Make it again.`;
            deps.updateCardData(cardId, { error, pending: undefined });
            return { ok: false, error };
        }
        if (e instanceof FinishingToolBugError) {
            // TOOLS-H14: never show the internal "done:false"/"caller bug" words on screen —
            // a plain line + an automatic error report (Bell logs feed the error reporter).
            const error = `Matte: couldn't check this job — something went wrong in the app; it's been reported.`;
            deps.updateCardData(cardId, { error, pending });
            void import('@/stores/error-log-store').then(({ bell }) => bell(error, 'error', e.message, 'Finishing tool')).catch(() => {});
            return { ok: false, error };
        }
        // Any OTHER error (network blip, laptop waking up, a 5xx from our own /api) must NEVER
        // throw away a billed job — KEEP the same `pending` handle so it can still be resumed;
        // only a landed result (above) or a confirmed maker failure (above) clears it.
        const reason = e instanceof Error ? e.message : String(e);
        const error = `Matte: couldn't check the job just now (${reason}) — it is still saved, press Check again.`;
        deps.updateCardData(cardId, { error, pending });
        return { ok: false, error };
    } finally {
        clearCardRunning(cardId);
    }
}

/** Should the card poll its pending job NOW? True only while a job is actually pending and no
 *  poll is already in flight — used by both the mount-resume effect and the 15 s re-poll timer
 *  so the two can never race and fire twice at once. */
export function shouldPollMatte(data: { pending?: unknown } | undefined, busy: boolean): boolean {
    return !!data?.pending && !busy;
}
