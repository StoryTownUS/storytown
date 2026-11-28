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
    /** LTX Alpha Gen: the grayscale matte filed beside the cut-out (`<mediaKey>:matte`). */
    matteKey?: string;
    /** Alpha Gen: the playable WebM VP9 alpha copy the card shows (the cut-out itself is ProRes). */
    previewKey?: string;
    /** cutout-as-take: the clip the matte was made from — its RGB + `matteKey` make the playable copy (never the ProRes). */
    sourceKey?: string;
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
    /** ltx-alpha-gen-api: the engine a card with NO pick runs on — the first usable of the grid's Matte list
     *  (`toolEngines` order: LTX Alpha Gen fal → LTX direct → Bria → VEED). Default = `liveMatteDefaultEngine`. */
    defaultEngine?(): MatteEngine | undefined | Promise<MatteEngine | undefined>;
    /** An Alpha Gen cut-out is ProRes 4444 — no browser plays it. The card shows this playable see-through copy.
     *  Default = matte-alpha.ts `seeThroughFiles` (the SAME copy Send to timeline puts on the track). */
    seeThrough?(mediaKey: string, from?: import('./matte-alpha').SeeThroughFrom): Promise<import('./matte-alpha').SeeThroughFiles>;
}

/** Doors whose result is a ProRes 4444 cut-out (+ a grayscale matte) — the card needs a playable copy. */
export const ALPHA_GEN_DOORS: readonly string[] = ['fal-ltx-alpha-gen', 'ltx-direct-alpha-gen'];

/** The first engine this browser can run, in the grid's Matte order — never a hand list (tool-engines JOB_FIRST_CHOICE). */
export async function liveMatteDefaultEngine(): Promise<MatteEngine | undefined> {
    const [{ toolEngines }, { browserTruthContextNow }] = await Promise.all([import('@/lib/studio-bridge/tool-engines'), import('@/lib/studio-bridge/browser-truth')]);
    const e = toolEngines('video-matte', await browserTruthContextNow()).find(x => x.truth.usable);
    return e ? { manifestId: e.manifestId, modelId: e.modelId } : undefined;
}

/** The card patch for a landed result: the new version + (Alpha Gen) its matte key and playable preview copy.
 *  A failed preview copy keeps the made result (it is billed) and says so loudly on the card. */
async function landedPatch(card: MatteRunNode | undefined, engine: MatteEngine, result: { mediaKey?: string; matteKey?: string }, deps: Pick<MatteCardRunDeps, 'seeThrough'>, sourceKey?: string): Promise<Record<string, unknown>> {
    const mediaKey = result.mediaKey as string;
    let previewMediaKey: string | undefined;
    let proNote: string | undefined;
    let error: string | undefined;
    if (ALPHA_GEN_DOORS.includes(engine.manifestId)) {
        try {
            const see = deps.seeThrough ?? (async (k: string, from?: import('./matte-alpha').SeeThroughFrom) => (await import('./matte-alpha')).seeThroughFiles(k, undefined, from));
            const files = await see(mediaKey, { sourceKey, matteKey: result.matteKey });
            previewMediaKey = files.previewKey;
            proNote = await (await import('./matte-alpha')).proFileNote(files);
        } catch (e) {
            error = `Alpha Gen: the cut-out was made and saved, but its playable copy failed (${e instanceof Error ? e.message : String(e)}). Send to timeline will try again.`;
        }
    }
    const patch: Record<string, unknown> = {
        resultMediaKey: mediaKey,
        resultMatteKey: result.matteKey,
        resultSourceKey: sourceKey,
        previewMediaKey,
        proFileNote: proNote,
        versions: addVersion(card, mediaKey, result.matteKey, previewMediaKey, sourceKey),
        error,
        pending: undefined,
    };
    return patch;
}

/** The pop-up for a Matte run that failed for a KNOWN reason (no / bad key, out of credits) — the
 *  useful-error-popups shape (brain-offer.ts `aiFailurePopup`), with [Use Bria] as the other engine. Null = plain error. */
export function matteFailurePopup(engine: MatteEngine | undefined, error: string, o: {
    useEngine: (e: MatteEngine) => void; openSettings: () => void; openUrl: (url: string) => void; billingUrl?: string; maker: string;
}) {
    const reason = /credit|insufficient|funds|balance/i.test(error) ? 'credits' : /\bkey\b/i.test(error) ? 'key' : undefined;
    if (!reason || !engine) return null;
    const bria = { manifestId: 'fal-bria-video-matte', modelId: 'bria-video-matte' };
    const offers = engine.manifestId === bria.manifestId ? [] : [{ brain: 'bria', label: 'Bria', maker: 'fal.ai' }];
    return import('@/lib/llm/brain-offer').then(({ aiFailurePopup }) => {
        const p = aiFailurePopup({
            what: 'Alpha Gen could not run', message: error, offers,
            fix: { reason, why: error, maker: o.maker, ...(o.billingUrl ? { billingUrl: o.billingUrl } : {}) },
            useBrain: () => o.useEngine(bria), openSettings: o.openSettings, openUrl: o.openUrl,
        });
        // owner 2026-11-27: "[Add LTX key]" — the key button names the key it needs.
        return { ...p, buttons: p.buttons.map(b => b.label === 'Fix key in Settings' ? { ...b, label: `Add ${o.maker} key` } : b) };
    });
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

function addVersion(card: MatteRunNode | undefined, mediaKey: string, matteKey?: string, previewKey?: string, sourceKey?: string): MatteVersion[] {
    const existing = (card?.data?.versions as MatteVersion[] | undefined) ?? [];
    return [...existing, { id: `matte-v-${Date.now()}`, mediaKey, at: Date.now(), ...(matteKey ? { matteKey } : {}), ...(previewKey ? { previewKey } : {}), ...(sourceKey ? { sourceKey } : {}) }];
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

    // A director's pick is never switched; only a card with NO pick takes the first usable engine (and shows it).
    let engine = card.data?.engine as MatteEngine | undefined;
    if (!engine?.manifestId || !engine?.modelId) {
        engine = await (deps.defaultEngine ?? liveMatteDefaultEngine)();
        if (engine) deps.updateCardData(cardId, { engine });
    }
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
        deps.updateCardData(cardId, await landedPatch(card, engine, result, deps, inputMediaKey));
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
        deps.updateCardData(cardId, await landedPatch(card, engine, result, deps, findWiredClipKey(nodes, deps.getEdges(), cardId, deps.clipKeyOfNode)));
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

/* ─── Send to timeline (matte-to-timeline, owner 2026-11-27) ─────────────────────────────────────
   The Matte card's "Send to timeline" and the AD's sendToolCardToTimeline — ONE function, two doors.
   A cut-out is a LAYER: its own clip on the track ABOVE its source clip, same start, same length, through the SAME
   door as the badge menu's "Put this version on a track above" (`getVersionTrackAboveCopier`, MuybridgeCanvasBridge).
   The source clip is never touched. (merge-over, owner 2026-11-27: the way to put a cut-out over a BACKGROUND is the
   Merge card — `mergeOverFromMatte` below; this layer stays as the secondary option. The "new take of the green clip"
   of cutout-as-take is reverted.) Files = `seeThroughFiles`: WebM VP9 alpha plays (made from the source clip + matte
   for Alpha Gen, never by decoding the ProRes), ProRes 4444 alpha rides along as the clip's Professional file. */
export interface SendMatteDeps {
    getNodes(): MatteRunNode[];
    getEdges(): MatteRunEdge[];
    updateCardData(cardId: string, patch: Record<string, unknown>): void;
    clipKeyOfNode?(nodeId: string): string | undefined;
    /** The shot's clip on the open timeline (segment id → clip id). */
    clipOfSegment(segmentId: string): string | null | undefined;
    putAbove: import('./muybridge-handle').VersionTrackAboveCopier;
    seeThrough(mediaKey: string, from?: import('./matte-alpha').SeeThroughFrom): Promise<import('./matte-alpha').SeeThroughFiles>;
    bell?(line: string): void;
}
export type SendMatteResult = { ok: true; segmentId: string; clipId?: string; trackName?: string; previewKey: string; masterKey: string } | { ok: false; error: string };

/** What the cut-out was made from (source clip + grayscale matte) — the playable copy is made from these. */
function cutoutFrom(card: MatteRunNode, nodes: MatteRunNode[], edges: MatteRunEdge[], clipKeyOfNode?: (id: string) => string | undefined) {
    const mediaKey = card.data?.resultMediaKey;
    const versions = (card.data?.versions as MatteVersion[] | undefined) ?? [];
    const n = versions.findIndex(v => v.mediaKey === mediaKey);
    const v = versions[n];
    return {
        n, versions,
        from: {
            sourceKey: v?.sourceKey ?? (card.data?.resultSourceKey as string | undefined) ?? findWiredClipKey(nodes, edges, card.id, clipKeyOfNode),
            matteKey: v?.matteKey ?? (card.data?.resultMatteKey as string | undefined),
        },
    };
}

/* ─── Make the preview again (rehearsal 3 G2, 2026-11-28) ───
   A Matte card whose PAID result is saved but whose playable copy is missing or failed (rehearsal 2's LTX card stuck on
   the OLD path's "memory access out of bounds") rebuilds ONLY the playable copy, from the saved source clip + matte_video,
   through today's `seeThroughFiles` (alphamerge, never decoding the ProRes). FREE — it never calls the maker.
   The card's button and the AD's makeToolCard({cardId, previewOnly:true}) = this ONE function. */
export type RemakePreviewResult = { ok: true; previewKey: string } | { ok: false; error: string };
export async function remakeMattePreview(cardId: string, deps: Pick<MatteCardRunDeps, 'getNodes' | 'getEdges' | 'updateCardData' | 'clipKeyOfNode' | 'seeThrough'>): Promise<RemakePreviewResult> {
    const nodes = deps.getNodes();
    const card = nodes.find(n => n.id === cardId);
    if (!card) return { ok: false, error: `Matte: the card "${cardId}" isn't on the canvas any more.` };
    const fail = (error: string) => { deps.updateCardData(cardId, { error }); return { ok: false as const, error }; };
    const mediaKey = card.data?.resultMediaKey;
    if (!isDurableKey(mediaKey)) return fail('Matte: there is no saved result on this card, so there is no preview to make again — Make it runs a new (paid) job.');
    const { n, versions, from } = cutoutFrom(card, nodes, deps.getEdges(), deps.clipKeyOfNode);
    const alphaGen = ALPHA_GEN_DOORS.includes((card.data?.engine as MatteEngine | undefined)?.manifestId ?? '') || /alpha-gen/.test(mediaKey);
    if (alphaGen && !isDurableKey(from.matteKey)) return fail('Matte: this card\'s grayscale matte (the maker\'s matte_video) was not saved, so its preview cannot be made again for free. Only Make it (a new paid job) can give it one.');
    if (alphaGen && !isDurableKey(from.sourceKey)) return fail('Matte: the clip this cut-out was made from is not wired in or not saved, so its preview cannot be made again — wire the shot back in.');
    const see = deps.seeThrough ?? (async (k: string, f?: import('./matte-alpha').SeeThroughFrom) => (await import('./matte-alpha')).seeThroughFiles(k, undefined, f));
    let files: import('./matte-alpha').SeeThroughFiles;
    try { files = await see(mediaKey, from); } catch (e) { return fail(`Matte: the preview could not be made again (${e instanceof Error ? e.message : String(e)}). Nothing was charged.`); }
    const nextVersions = n >= 0 ? versions.map((v, i) => i === n ? { ...v, previewKey: files.previewKey, ...(from.matteKey ? { matteKey: from.matteKey } : {}), ...(from.sourceKey ? { sourceKey: from.sourceKey } : {}) } : v) : versions;
    deps.updateCardData(cardId, { error: undefined, previewMediaKey: files.previewKey, resultSourceKey: from.sourceKey, proFileNote: await (await import('./matte-alpha')).proFileNote(files), versions: nextVersions });
    // read-back: the card now shows the new copy
    const shown = deps.getNodes().find(x => x.id === cardId)?.data?.previewMediaKey;
    if (shown !== files.previewKey) return { ok: false, error: 'Matte: the preview was made but the card did not take it — try again.' };
    return { ok: true, previewKey: files.previewKey };
}

export async function sendMatteCardToTimeline(cardId: string, deps: SendMatteDeps): Promise<SendMatteResult> {
    const nodes = deps.getNodes();
    const card = nodes.find(n => n.id === cardId);
    const fail = (error: string) => {
        if (card) deps.updateCardData(cardId, { error });
        deps.bell?.(error);
        return { ok: false as const, error };
    };
    if (!card) return fail(`Matte: the card "${cardId}" isn't on the canvas any more.`);
    const mediaKey = card.data?.resultMediaKey;
    if (!isDurableKey(mediaKey)) return fail('Matte: nothing made yet — press Make it first.');
    const { findSourceSegmentId } = await import('./finishing-card-run');
    const segmentId = findSourceSegmentId(nodes as Parameters<typeof findSourceSegmentId>[0], deps.getEdges(), cardId);
    if (!segmentId) return fail('Matte: no shot is wired in — wire a shot\'s clip into the card so the cut-out knows which clip to sit above.');
    const clipId = deps.clipOfSegment(segmentId);
    if (!clipId) return fail('Matte: the shot this card came from has no clip on the timeline, so there is nothing to put the cut-out above.');
    const { n, versions, from } = cutoutFrom(card, nodes, deps.getEdges(), deps.clipKeyOfNode);
    let files: import('./matte-alpha').SeeThroughFiles;
    try { files = await deps.seeThrough(mediaKey, from); } catch (e) { return fail(`Matte: ${e instanceof Error ? e.message : String(e)}`); }
    const r = await deps.putAbove({ clipId, mediaKey: files.previewKey, name: `Alpha Gen v${n >= 0 ? n + 1 : versions.length || 1} (cut-out)`, alpha: { masterKey: files.masterKey } });
    if (r.ok === false) return fail(`Matte: ${r.error}`);
    deps.updateCardData(cardId, { error: undefined, previewMediaKey: files.previewKey, proFileNote: await (await import('./matte-alpha')).proFileNote(files) });
    return { ok: true, segmentId, clipId: r.clipId, trackName: r.trackName, ...files };
}

/** The live deps (card button + AD): the canvas's run deps + the open timeline's doors. */
export async function liveSendMatteDeps(run: Pick<SendMatteDeps, 'getNodes' | 'getEdges' | 'updateCardData' | 'clipKeyOfNode'>): Promise<SendMatteDeps> {
    const [{ getVersionTrackAboveCopier }, { useSegments }, { seeThroughFiles }, { bell }] = await Promise.all([
        import('./muybridge-handle'), import('@/stores/segment-store'), import('./matte-alpha'), import('@/stores/error-log-store')]);
    return {
        ...run,
        clipOfSegment: (id) => useSegments.getState().segments.find(s => s.id === id)?.clipId,
        putAbove: async (a) => {
            const copy = getVersionTrackAboveCopier();
            return copy ? copy(a) : { ok: false, error: 'Muybridge is not open — open it to put the cut-out on the timeline.' };
        },
        seeThrough: (k, from) => seeThroughFiles(k, undefined, from),
        bell: (line) => bell(line, 'error', undefined, 'Matte'),
    };
}

/* ─── Merge over… (merge-over, owner 2026-11-27: "the way to put a cut-out over a background is the MERGE card") ───
   The Matte card's "Merge over…" button and the AD's addToolCard({kind:'merge', matteCardId, background}) — ONE function.
   Adds a Merge card (the canvas's own `newMergeNode` + connect rules, `planMergeOver` in tool-card-door.ts) wired:
     Foreground = the ORIGINAL clip wired into the Matte card (the green-screen shot) — never the ProRes cut-out,
     Matte      = this Matte card (its Matte port gives the GRAYSCALE matte `resultMatteKey`; merge-card-run reads it),
     Background = the shot the director names; the Merge card's Send lands on THAT shot as a new version.
   LTX Alpha Gen keeps LTX's own matte_video. VEED / Bria give a WebM with alpha: its matte is derived ONCE
   (`matteFromAlpha`, FFmpeg alphaextract) and kept on the card. Nothing is decoded from ProRes. */
export interface MergeOverDeps {
    getNodes(): MatteRunNode[];
    getEdges(): MatteRunEdge[];
    updateCardData(cardId: string, patch: Record<string, unknown>): void;
    clipKeyOfNode?(nodeId: string): string | undefined;
    /** Background words ("Shot 1J", "1J" or a segment id) → the shot's segment id, or a plain refusal. */
    findShot(words: string): { ok: true; segmentId: string; name: string } | { ok: false; error: string };
    /** The canvas door (MuybridgeNodeGraph): adds + wires the planned Merge card (one undo step). */
    addMergeOver: import('./muybridge-handle').MergeOverAdder | null;
    seeThrough(mediaKey: string, from?: import('./matte-alpha').SeeThroughFrom): Promise<import('./matte-alpha').SeeThroughFiles>;
    matteFromAlpha(previewKey: string): Promise<string>;
}
export type MergeOverResult = { ok: true; cardId: string; backgroundSegmentId: string; backgroundName: string; matteKey: string; masterKey: string } | { ok: false; error: string };

export async function mergeOverFromMatte(matteCardId: string, background: string, deps: MergeOverDeps): Promise<MergeOverResult> {
    const nodes = deps.getNodes();
    const card = nodes.find(n => n.id === matteCardId);
    if (!card) return { ok: false, error: `Merge over: the Matte card "${matteCardId}" isn't on the canvas any more.` };
    const fail = (error: string) => { deps.updateCardData(matteCardId, { error }); return { ok: false as const, error }; };
    const mediaKey = card.data?.resultMediaKey;
    if (!isDurableKey(mediaKey)) return fail('Merge over: nothing made on this Matte card yet — press Make it first.');
    if (!deps.getEdges().some(e => e.target === matteCardId && e.targetHandle === MATTE_HANDLES.clipIn)) return fail('Merge over: no clip is wired into this Matte card, so there is no original clip to put in front.');
    const shot = deps.findShot(background);
    if (shot.ok === false) return fail(`Merge over: ${shot.error}`);
    if (!deps.addMergeOver) return fail('Merge over: the Muybridge canvas is not open — open it, then try again.');
    let matteKey = card.data?.resultMatteKey as string | undefined;
    let masterKey: string = mediaKey;
    try {
        if (!isDurableKey(matteKey)) {
            // VEED / Bria: a WebM with alpha — its ProRes master + a grayscale matte made from its alpha, once.
            const { from } = cutoutFrom(card, nodes, deps.getEdges(), deps.clipKeyOfNode);
            const files = await deps.seeThrough(mediaKey, from);
            masterKey = files.masterKey;
            matteKey = await deps.matteFromAlpha(files.previewKey);
            deps.updateCardData(matteCardId, { resultMatteKey: matteKey });
        }
    } catch (e) { return fail(`Merge over: ${e instanceof Error ? e.message : String(e)}`); }
    deps.updateCardData(matteCardId, { resultMasterKey: masterKey });
    const r = deps.addMergeOver(matteCardId, shot.segmentId);
    if (r.ok === false) return fail(`Merge over: ${r.error}`);
    deps.updateCardData(matteCardId, { error: undefined });
    return { ok: true, cardId: r.cardId, backgroundSegmentId: shot.segmentId, backgroundName: shot.name, matteKey: matteKey as string, masterKey };
}

/** The live deps (card button + AD). */
export async function liveMergeOverDeps(run: Pick<MergeOverDeps, 'getNodes' | 'getEdges' | 'updateCardData' | 'clipKeyOfNode'>): Promise<MergeOverDeps> {
    const [{ getMergeOverAdder }, { seeThroughFiles, matteFromAlpha }, { findShotByWords }] = await Promise.all([
        import('./muybridge-handle'), import('./matte-alpha'), import('./merge-over-shot')]);
    return { ...run, findShot: findShotByWords, addMergeOver: getMergeOverAdder(), seeThrough: (k, from) => seeThroughFiles(k, undefined, from), matteFromAlpha: (k) => matteFromAlpha(k) };
}
