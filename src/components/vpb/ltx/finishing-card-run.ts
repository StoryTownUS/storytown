/* ═══════════════════════════════════════════════════════════════
   runFinishingCard / resumeFinishingCard / sendFinishingCardToTimeline —
   TOOLS-B4 (2026-11-07). The pure run functions for the three finishing tool
   cards (Refine Details, Upscale, Decompression — `finishing-cards.ts`).
   Same shape as `matte-card-run.ts`: no React, no React Flow import —
   `getNodes`/`getEdges`/`updateCardData` are injected (the canvas's
   `ToolCardRunDeps` fits as-is), so this is testable headless.

   Make it = the ONE shared finishing door `runFinishingTool` (TOOLS-C1) with
   the card's EXACT picked engine (no fallback — identity by id), which goes
   through the Bridge (`runBridgeJob` → route) and files the result in the Bin
   (`putMediaToBin`) → a MediaKey → the card's preview. Never a blob as durable.

   PENDING (house law "never resubmit"): a pending result is stored on the card
   and adds NO version; only `resumeFinishingCard` picks it back up.

   Send to timeline (TOOLS-A) = a NEW VERSION on the SOURCE shot's segment —
   `addSegmentVersion` is the one door. The source shot is found by walking the
   card's input cables upstream BY NODE ID (finishing → matte → merge's
   Foreground → … → the shot card), never by array position.
   ═══════════════════════════════════════════════════════════════ */
import { runFinishingTool, resumeFinishingTool, FinishingJobLinkLostError, FinishingToolBugError, type RunFinishingToolPending } from '@/lib/studio-bridge/finishing-tool';
import { BridgeJobFailedError } from '@/lib/studio-bridge/run-bridge-job';
import { saysRetiredByFal, retiredByFalWords } from '@/lib/studio-bridge/provider-job-failed';
import { gridCellByMenuId } from '@/lib/studio-bridge/grid';
import { currentEngine } from '@/lib/studio-bridge/retired-models';
import { EXR_KEY, MASTER_NAME } from '@/lib/ltx-gpu-tools';
import { madeWithRows, WORDS_SENT, MADE_WITH, type MadeWith } from '@/lib/maker-readback';
import { FINISH_HANDLES, MATTE_HANDLES, MERGE_HANDLES } from '../muybridge-connect';
import type { FinishingCardSpec } from '../finishing-cards';
import { sizeMismatch, sizeWords } from './made-size';
import { getProviderById } from '@/lib/studio-bridge/registry';
export { sizeMismatch } from './made-size';
/** What the run functions read off a card spec — also fits the Grade card (TOOLS-B7, grade-card.ts). */
export type FinishingRunSpec = Pick<FinishingCardSpec, 'name' | 'job'>;

export interface FinishingRunNode { id: string; type?: string; data?: Record<string, unknown> }
export interface FinishingRunEdge { source: string; target: string; targetHandle?: string | null }

export interface FinishingEngine { manifestId: string; modelId: string }
export interface FinishingVersion { id: string; mediaKey: string; at: number; note?: string; /** SHIP R-11: HDR's EXR frame zip beside the preview. */ exrKey?: string;
    /** The run's record: "Words sent to the model" + "Settings used" (maker-readback madeWithRows + what the card sent). */
    made?: Record<string, string> }

export interface FinishingCardRunDeps {
    getNodes(): FinishingRunNode[];
    getEdges(): FinishingRunEdge[];
    updateCardData(cardId: string, patch: Record<string, unknown>): void;
    /** The ONE clip resolver, `clipKeyOfToolInput` (ltx/tool-card-clip-key.ts), bound by the card. */
    clipKeyOfNode?(nodeId: string): string | undefined;
    /** The clip's REAL pixels/fps/length (t_cb54e38a, "true price quote") — keyed by the wired
     *  clip's durable MediaKey. Tests inject a stub; the real canvas path has none wired yet, so
     *  production runs fall back to `defaultClipSourceFacts` (a hidden <video> probe for
     *  width/height/duration — browsers expose no fps off a `<video>` element, so fps stays
     *  unset there; a future MediaKey-metadata/segment-fps source can fill it in by injecting
     *  this). Never invent a number here — missing facts stay missing (house law). */
    clipFactsOfKey?(mediaKey: string): Promise<ClipMeta> | ClipMeta;
}

/** What we know about a clip's real pixels/fps/length — from wherever it was read (MediaKey
 *  metadata, a live `<video>` probe, a segment's own `fps`). Every field is OPTIONAL: a field
 *  that could not be read must be left OUT, never guessed/defaulted (house law "never a fake
 *  exact number" — the engine then falls back to its OWN documented default, same as today). */
export interface ClipMeta {
    width?: number;
    height?: number;
    fps?: number;
    duration?: number;
}

/** The wire shape the Studio Bridge manifests read (`fal-flashvsr.ts` etc.:
 *  `providerOptions.sourceWidth/sourceHeight/sourceFps/durationSec`). Pure: picks only the
 *  finite, positive fields `meta` actually carries — `sourceFactsFor(undefined)` and
 *  `sourceFactsFor({})` both return `{}`, never zeros or a hardcoded 1280×720. */
export interface ClipSourceFacts {
    sourceWidth?: number;
    sourceHeight?: number;
    sourceFps?: number;
    durationSec?: number;
}

function finitePositive(v: unknown): number | undefined {
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
}

export function sourceFactsFor(meta: ClipMeta | null | undefined): ClipSourceFacts {
    if (!meta) return {};
    const out: ClipSourceFacts = {};
    const w = finitePositive(meta.width);
    const h = finitePositive(meta.height);
    const fps = finitePositive(meta.fps);
    const dur = finitePositive(meta.duration);
    if (w !== undefined) out.sourceWidth = w;
    if (h !== undefined) out.sourceHeight = h;
    if (fps !== undefined) out.sourceFps = fps;
    if (dur !== undefined) out.durationSec = dur;
    return out;
}

/** Fallback prober when no `clipFactsOfKey` dep is wired: reads the clip's own blob (via the
 *  media-store, never a second media fetch path) and opens it in a hidden `<video>` element for
 *  `videoWidth`/`videoHeight`/`duration` — same approach `clip-ai.ts`'s `probeMedia` uses, keyed
 *  by MediaKey instead of a URL. fps is NEVER set here — there is no standard way to read a
 *  clip's frame rate off a `<video>` element, and inventing one would violate "never a fake
 *  exact number". Never throws: any failure (SSR, unreadable media, decode error) resolves `{}`
 *  so a run still goes through — the card shows the price as an estimate per the owner's rule. */
export async function defaultClipSourceFacts(mediaKey: string): Promise<ClipMeta> {
    if (typeof document === 'undefined') return {};
    try {
        const { getMedia } = await import('@/lib/media-store');
        const blob = await getMedia(mediaKey);
        if (!blob) return {};
        const url = URL.createObjectURL(blob);
        try {
            const v = document.createElement('video');
            v.preload = 'metadata';
            v.muted = true;
            v.src = url;
            await new Promise<void>((resolve) => {
                const t = setTimeout(() => resolve(), 8000);
                v.onloadedmetadata = () => { clearTimeout(t); resolve(); };
                v.onerror = () => { clearTimeout(t); resolve(); };
            });
            return {
                width: v.videoWidth || undefined,
                height: v.videoHeight || undefined,
                duration: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : undefined,
            };
        } finally {
            URL.revokeObjectURL(url);
        }
    } catch {
        return {};
    }
}

/** The ONE resolver every run function below calls: the injected dep first (tests, and any
 *  future real metadata/segment-fps source), else the hidden-`<video>` fallback. Never a second
 *  copy of this fallback-order rule — `matte-card-run.ts` imports this, never its own copy. */
export async function clipSourceFacts(mediaKey: string, deps: Pick<FinishingCardRunDeps, 'clipFactsOfKey'>): Promise<ClipSourceFacts> {
    const meta = await (deps.clipFactsOfKey ? deps.clipFactsOfKey(mediaKey) : defaultClipSourceFacts(mediaKey));
    return sourceFactsFor(meta);
}

/** G9: the Size a card sends when none is picked — `cardDefaultSize` on the film's shape (the SAME rule the card shows
 *  and the pay card prices). Lazy store import keeps this module light for its tests. */
export async function defaultSizeFor(spec: { kind?: unknown; size?: unknown }, facts: ClipSourceFacts, engine?: { manifestId: string; modelId: string }): Promise<{ w: number; h: number; target?: string } | undefined> {
    // ponytail: Upscale only — Refine's AD runs keep sending no Size (their engine's own default) until the owner says otherwise.
    if (spec.size !== true || spec.kind !== 'upscale') return undefined;
    const [{ cardDefaultSize, FINISHING_KINDS }, { useOutputAspect }] = await Promise.all([import('../finishing-cards'), import('@/stores/output-aspect-store')]);
    const kind = FINISHING_KINDS.find(k => k === spec.kind);
    // SOURCE-SIZE TRUTH: the picked engine's smallest real output from the clip's MEASURED pixels (its own shape).
    return kind ? cardDefaultSize(kind, useOutputAspect.getState().aspect, { w: facts.sourceWidth, h: facts.sourceHeight }, engine ? `${engine.manifestId}|${engine.modelId}` : undefined) : undefined;
}

/** SOURCE-SIZE TRUTH: checks the card's size against what the engine makes from the MEASURED clip (upscale-outputs) and
 *  writes the row's maker size (`upscaleTarget`) + whether its pixels are pinned (`sizeAfterRun`) into the send. */
async function upscalePick(name: string, engine: FinishingEngine, facts: ClipSourceFacts, settings: Record<string, unknown>): Promise<{ ok: true } | { error: string }> {
    const [{ upscaleOutputs, upscaleRowOf }, { SIZE_UNREAD }] = await Promise.all([import('@/lib/studio-bridge/upscale-outputs'), import('./source-size')]);
    if (!facts.sourceWidth || !facts.sourceHeight) return { error: `${name}: ${SIZE_UNREAD}. Nothing was sent.` };
    const src = { w: facts.sourceWidth, h: facts.sourceHeight };
    const rows = upscaleOutputs(`${engine.manifestId}|${engine.modelId}`, src);
    const w = Number(settings.width), h = Number(settings.height);
    const row = w > 0 && h > 0 ? upscaleRowOf(rows, { w, h, target: settings.upscaleTarget }) : rows[0] ?? null;
    if (!row) {
        const list = rows.map(r => r.label).join(' / ');
        return { error: `${name}: this engine can't make ${w > 0 && h > 0 ? `${w} × ${h}` : 'anything bigger'} from this ${src.w} × ${src.h} clip${list ? ` — it makes: ${list}. Pick one of those on the card` : ''}. Nothing was sent.` };
    }
    settings.width = row.w; settings.height = row.h;
    if (row.target) settings.upscaleTarget = row.target; else delete settings.upscaleTarget;
    if (!row.confirmed) settings.sizeAfterRun = true; else delete settings.sizeAfterRun;
    return { ok: true };
}

export type RunFinishingCardResult =
    /** `made` = the result file's REAL pixels (read from the saved file); absent = it could not be read.
     *  SOURCE-SIZE TRUTH: `promise` = what the engine was asked to make from the MEASURED clip (`sizeAfterRun` = the
     *  maker doesn't pin the pixels); `off` = the result check's plain words when the made file misses it (null = done). */
    | { ok: true; mediaKey: string; made?: { w: number; h: number }; promise?: { w: number; h: number; sizeAfterRun?: boolean }; off?: string | null }
    | { ok: 'pending' }
    | { ok: false; error: string };

/* ───────────────────────────────────────────────────────────────
   TOOLS-H11 (2026-11-08) — the SHARED in-flight registry for every tool-card
   run (Finishing, Grade, Matte all import THIS one, never a per-file copy).
   Module-level, in MEMORY ONLY — never stored on card data/project state, so
   a reload/reopen can never leave a stale "making" badge behind. It exists so
   the AD's `makeToolCard` door (which calls `runFinishingCard`/`runGradeCard`/
   `runMatteCard` directly, bypassing the button's own `useState busy`) and the
   card's own button can never both bill a job for the same card at once.
   ─────────────────────────────────────────────────────────────── */
const runningCardIds = new Set<string>();
const runningListeners = new Set<() => void>();

function notifyCardRunningListeners(): void {
    for (const fn of runningListeners) fn();
}

export function markCardRunning(cardId: string): void {
    runningCardIds.add(cardId);
    notifyCardRunningListeners();
}

export function clearCardRunning(cardId: string): void {
    runningCardIds.delete(cardId);
    notifyCardRunningListeners();
}

export function isCardRunning(cardId: string): boolean {
    return runningCardIds.has(cardId);
}

/** `useSyncExternalStore` subscribe fn — the card components read `isCardRunning(id)` as the
 *  snapshot and subscribe here so a run started by the AD (no React state involved) still
 *  flips the card to "Making it…" without a reload. */
export function subscribeCardRunning(fn: () => void): () => void {
    runningListeners.add(fn);
    return () => runningListeners.delete(fn);
}

/** Guards the card's OWN-data fallback below (and Send to timeline). The resolver keeps its check
    private, so this is not a copy of it — it never resolves a shot/storyboard clip. */
function isDurableKey(v: unknown): v is string {
    return typeof v === 'string' && v.trim() !== '' && !/^(blob:|data:)/.test(v);
}

function mediaKeyOfNode(node: FinishingRunNode | undefined): string | undefined {
    const d = node?.data;
    if (!d) return undefined;
    const key = (d.mediaKey ?? d.croppedMediaKey ?? d.videoKey ?? d.resultMediaKey) as unknown;
    return isDurableKey(key) ? key : undefined;
}

/** The durable key wired into the card's ONE clip input (by node id). */
export function findFinishingInputKey(
    nodes: FinishingRunNode[], edges: FinishingRunEdge[], cardId: string,
    clipKeyOfNode?: (nodeId: string) => string | undefined,
): string | undefined {
    const edge = edges.find(e => e.target === cardId && e.targetHandle === FINISH_HANDLES.clipIn);
    if (!edge) return undefined;
    // SOURCE-SIZE TRUTH (owner 2026-12-08): a card pinned to ONE take by id (the AD's "upscale take 2", addUpscaleCard
    // takeKey) runs THAT take's file — the shot's shown take is never switched to get it.
    const pinned = nodes.find(n => n.id === cardId)?.data?.sourceTakeKey;
    if (isDurableKey(pinned)) return pinned;
    const injected = clipKeyOfNode?.(edge.source);
    if (isDurableKey(injected)) return injected;
    return mediaKeyOfNode(nodes.find(n => n.id === edge.source));
}

/** The input handles a tool card's "source shot" is traced through, in priority order —
 *  Merge's FOREGROUND is the shot being finished (mockup: green-screen shot → Alpha Gen →
 *  Merge over a plate → Refine Details → back onto ITS OWN segment). */
const UPSTREAM_HANDLES: readonly string[] = [FINISH_HANDLES.clipIn, MATTE_HANDLES.clipIn, MERGE_HANDLES.fgIn, MERGE_HANDLES.bgIn];

/** The segment id of the SHOT this card's clip came from — walk the input cables upstream by
 *  node id until a shot card (`segment-<id>`). null = no shot upstream (e.g. an imported clip). */
export function findSourceSegmentId(nodes: FinishingRunNode[], edges: FinishingRunEdge[], cardId: string): string | null {
    const seen = new Set<string>();
    let cur: string | undefined = cardId;
    while (cur && !seen.has(cur)) {
        seen.add(cur);
        const node = nodes.find(n => n.id === cur);
        if (node && node.type === 'segmentNode' && cur.startsWith('segment-')) return cur.slice('segment-'.length);
        const into = edges.filter(e => e.target === cur);
        let next: string | undefined;
        for (const h of UPSTREAM_HANDLES) {
            const e = into.find(x => x.targetHandle === h);
            if (e) { next = e.source; break; }
        }
        cur = next;
    }
    return null;
}

export function addVersion(card: FinishingRunNode | undefined, mediaKey: string, note?: string, exrKey?: string, made?: Record<string, string>): FinishingVersion[] {
    const existing = (card?.data?.versions as FinishingVersion[] | undefined) ?? [];
    return [...existing, { id: `finish-v-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, mediaKey, at: Date.now(), ...(note ? { note } : {}), ...(exrKey ? { exrKey } : {}), ...(made ? { made } : {}) }];
}

/** A finishing run's record: the words that reached the model (the GPU's own read-back when it ran there) + every
 *  plain setting the card sent (engine first). Never the typed words dressed as what ran. */
export function finishingRecord(engine: FinishingEngine, settings: Record<string, unknown>, madeWith: MadeWith | undefined): Record<string, string> {
    const words = typeof settings.prompt === 'string' ? settings.prompt.trim() : '';
    const sent: Record<string, string> = { Engine: `${engine.manifestId}|${engine.modelId}` };
    for (const [k, v] of Object.entries(settings)) {
        if (k === 'prompt' || k === 'makerSettings') continue;
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') sent[k] = String(v);
    }
    const rows = madeWithRows(madeWith, { typed: words, sent: words, rewrites: [] });
    if (!madeWith && !words) rows[WORDS_SENT] = 'none — this tool sends no words';
    return { ...rows, ...sent };
}

/* ─── F-1 (paid live run 2026-11-23): what a result was REALLY made with ───
   A card's result may only be reused (Finish the film's "already finished — skip") when the engine, every asked
   setting AND the source clip are the same as now. `ranWith` is written when the job is sent (so a kept job has it
   too) and stays with the result; `resultSize` = the made file's real pixels. */
export interface RanWith { engine: string; settings: Record<string, string | number | boolean>; sourceKey: string }
export function ranWithOf(engine: FinishingEngine, asked: Record<string, unknown>, sourceKey: string): RanWith {
    const settings: RanWith['settings'] = {};
    for (const [k, v] of Object.entries(asked)) if (k !== 'makerSettings' && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')) settings[k] = v;
    return { engine: `${engine.manifestId}|${engine.modelId}`, settings, sourceKey };
}

/** The made file's real pixels — the SAME reader as the source facts (the injected dep, else a hidden <video>). */
async function madeSize(mediaKey: string, deps: Pick<FinishingCardRunDeps, 'clipFactsOfKey'>): Promise<{ w: number; h: number } | undefined> {
    const f = await clipSourceFacts(mediaKey, deps).catch(() => ({} as ClipSourceFacts));
    return f.sourceWidth && f.sourceHeight ? { w: f.sourceWidth, h: f.sourceHeight } : undefined;
}
/** The record + card patch of a finished result (run and resume share it — one way). */
async function resultPatch(card: FinishingRunNode, mediaKey: string, exrKey: string | undefined, record: Record<string, string>, deps: FinishingCardRunDeps) {
    const made = await madeSize(mediaKey, deps);
    const rec = { ...record, 'Made size': made ? sizeWords(made) : 'could not be read from the file' };
    return { made, patch: { resultMediaKey: mediaKey, resultSize: made, versions: addVersion(card, mediaKey, undefined, exrKey, rec), error: undefined, pending: undefined } };
}

/** Make it. `defaults` = the values the card SHOWS for untouched rows (e.g. the Size row's
 *  3840 × 2160), merged under the card's own `settings` so the engine gets what the card says. */
export async function runFinishingCard(
    spec: FinishingRunSpec, cardId: string, deps: FinishingCardRunDeps,
    defaults: Record<string, unknown> = {},
): Promise<RunFinishingCardResult> {
    // TOOLS-H11: the AD door and the card's own button both land here with no shared React
    // state between them — this registry check is what stops a second paid job while one is
    // already in flight (never submit, never touch the card's data on this branch).
    if (isCardRunning(cardId)) {
        return { ok: false, error: `${spec.name}: already being made — wait for it (no second charge).` };
    }
    const nodes = deps.getNodes();
    const edges = deps.getEdges();
    const card = nodes.find(n => n.id === cardId);
    if (!card) return { ok: false, error: `${spec.name}: the card "${cardId}" isn't on the canvas any more.` };

    const fail = (error: string, patch: Record<string, unknown> = {}): RunFinishingCardResult => {
        deps.updateCardData(cardId, { error, ...patch });
        return { ok: false, error };
    };

    // The wire first: "nothing wired" is the commonest miss and must say so plainly.
    const inputMediaKey = findFinishingInputKey(nodes, edges, cardId, deps.clipKeyOfNode);
    if (!inputMediaKey) return fail(`${spec.name}: connect a clip first.`);

    const saved = card.data?.engine as FinishingEngine | undefined;
    if (!saved?.manifestId || !saved?.modelId) return fail(`${spec.name}: pick an engine first.`);
    // UPRES LADDER: a saved pick of a maker-retired engine runs its named replacement (the card says the note).
    const engine = currentEngine(saved);

    markCardRunning(cardId);
    try {
        const facts = await clipSourceFacts(inputMediaKey, deps);
        // SOURCE-SIZE TRUTH (owner 2026-12-08): the clip's MEASURED pixels always win — a saved/asked sourceWidth on the
        // card never beats the file (live: Gemini refused, Crystal off-size, because the app mis-judged the source).
        const settings: Record<string, unknown> = { ...defaults, ...((card.data?.settings as Record<string, unknown> | undefined) ?? {}), ...facts };
        // TOOLS-H9 Job 3 fix ("quote = what is sent"): `durationSec`/`sourceFps` describe the REAL
        // temporal length of the file about to be sent on the wire — nothing here ever trims the
        // clip to a shorter timeline segment before sending it (finishing-tool.ts always sends the
        // whole stored source blob). Unlike sourceWidth/sourceHeight (a card setting MAY legitimately
        // override those — see finishing-card-run-source-facts.test.ts's "card's OWN settings win on
        // a collision"), there is no legitimate override of how long the uploaded clip actually is:
        // a stale settings.durationSec (left over from a shorter trimmed segment) must never beat the
        // freshly-probed real facts, or `seedvrCostFor(target, frameCount(req))` prices the clip the
        // user THINKS they're sending, not the one actually uploaded — exactly the 1s-quoted/5s-billed
        // mismatch (Axon live evidence, 2026-11-08). Only override when `facts` actually resolved one
        // (never clobber with `undefined` when the probe failed).
        // G9: no Size picked (the AD's run passes no card defaults) → the card's OWN default, the size its price showed.
        if (!(Number(settings.width) > 0 && Number(settings.height) > 0)) {
            const size = await defaultSizeFor(spec as { kind?: unknown; size?: unknown }, facts, engine);
            if (size) { settings.width = size.w; settings.height = size.h; if (size.target) settings.upscaleTarget = size.target; }
        }
        // SOURCE-SIZE TRUTH: an Upscale runs only a size its engine REALLY makes from this measured clip — never a guess.
        if (spec.job === 'upscale-video') {
            const sized = await upscalePick(spec.name, engine, facts, settings);
            if ('error' in sized) return fail(sized.error);
        }
        if (facts.durationSec !== undefined) settings.durationSec = facts.durationSec;
        if (facts.sourceFps !== undefined) settings.sourceFps = facts.sourceFps;
        // MAKER SETTINGS: a your-GPU engine runs its recipe with the card's saved choices (by card id) — the card's
        // "Maker settings" rows and the AD's setRecipeSetting cardId write the same place.
        if (engine.manifestId === 'comfyui') {
            const { cardRecipeId, choicesFor } = await import('@/lib/maker-choices'); // lazy: keeps this module light for its tests
            const recipe = cardRecipeId(card.data as Record<string, unknown> | undefined);
            if (recipe) { const c = choicesFor({ runId: cardId }, recipe); if (Object.keys(c).length) settings.makerSettings = c; }
        }
        const ranWith = ranWithOf(engine, { ...defaults, ...((card.data?.settings as Record<string, unknown> | undefined) ?? {}) }, inputMediaKey);
        const result = await runFinishingTool({
            job: spec.job, door: engine.manifestId, modelId: engine.modelId, inputMediaKey, settings,
            // TOOLS-H12b: write `pending` onto the card THE MOMENT the job is submitted — before
            // the internal poll loop even starts — so a page change mid-poll never loses it.
            onPending: (p) => deps.updateCardData(cardId, { pending: p, ranWith, error: undefined }),
        });
        if (result.pending) {
            const chatProjectId = await adJobProject();
            deps.updateCardData(cardId, { pending: { ...result.pending, ...(chatProjectId ? { chatProjectId } : {}) }, ranWith, error: undefined });
            return { ok: 'pending' };
        }
        const mediaKey = result.mediaKey as string;
        const { made, patch } = await resultPatch(card, mediaKey, result.exrKey, finishingRecord(engine, settings, result.madeWith), deps);
        deps.updateCardData(cardId, { ...patch, ranWith });
        const w = Number(settings.width), h = Number(settings.height);
        const promise = w > 0 && h > 0 ? { w, h, ...(settings.sizeAfterRun === true ? { sizeAfterRun: true } : {}) } : undefined;
        return { ok: true, mediaKey, ...(made ? { made } : {}), ...(promise ? { promise, off: sizeMismatch(settings, made, gridCellByMenuId(`${engine.manifestId}|${engine.modelId}`)?.menuModel?.name) } : {}) };
    } catch (e) {
        // SHIP R-8: the maker failed the job for good → red with its reason, and the kept job is cleared so
        // nothing checks it again (onPending had already saved it on the card).
        if (e instanceof BridgeJobFailedError) return fail(failedWords(spec, engine, e), { pending: undefined });
        const msg = e instanceof Error ? e.message : String(e);
        const retired = retiredWords(spec, engine, msg); // a 410 on submit: nothing was made, the card is back on Make it
        if (retired) return fail(retired, { pending: undefined });
        return fail(`${spec.name}: ${msg}`);
    } finally {
        clearCardRunning(cardId);
    }
}

/* ─── H-RUN-103: a kept job the AD started belongs to ONE project's AD chat ───
   A 15-min SeedVR2 4K run outlives runBridgeJob's 10-min poll → the AD's step ends "still being made" and the
   card's own 15 s check finishes it later — the result never reached the chat. A job started or checked while
   the AD works carries `chatProjectId`; when a check finishes it, the line goes to THAT project's chat
   (addTurn by project id), never to whatever project is open. */
type KeptJob = RunFinishingToolPending & { chatProjectId?: string };

async function adJobProject(): Promise<string | undefined> {
    try {
        const { useADConversationStore } = await import('@/stores/ad-conversation-store');
        const s = useADConversationStore.getState();
        return s.busy ? (s.jobProjectId ?? s.activeProjectId ?? undefined) : undefined;
    } catch { return undefined; }
}

async function tellADChat(projectId: string | undefined, message: string, ok: boolean): Promise<void> {
    if (!projectId) return;
    try {
        const { useADConversationStore } = await import('@/stores/ad-conversation-store');
        const s = useADConversationStore.getState();
        s.addTurn({ role: 'assistant', content: '', action: { message, ok } }, projectId);
        s.addTurn({ role: 'user', hidden: true, content: `[studio] ${message}` }, projectId);
    } catch (e) {
        console.error('[finishing-card-run] could not post the finished job to the AD chat', e); // loud, never silent
    }
}

/** One wording for a job the maker failed for good (run's own poll AND a resume). A finished-but-unusable paid
 *  job (SHIP R-11) already says it was charged — never "Nothing was made" on top of that. */
function failedWords(spec: FinishingRunSpec, engine: FinishingEngine, e: BridgeJobFailedError): string {
    const retired = retiredWords(spec, engine, e.reason);
    if (retired) return retired;
    const maker = gridCellByMenuId(`${engine.manifestId}|${engine.modelId}`)?.door.doorName ?? engine.manifestId;
    if (/was charged/.test(e.reason)) return `${spec.name}: ${e.reason}`;
    return `${spec.name}: ${maker} says the job failed: ${e.reason}. Nothing was made; you can press Make it again.`;
}

/** RETIRED (upscale-retired-honest, live 2026-12-08): fal answered 410 "This endpoint is deprecated and no longer
 *  available" — the job is over for good. Said with the engine's own name, never "Check again", and rung on the Bell
 *  (the error log) so it is loud. null = not a retirement. */
function retiredWords(spec: FinishingRunSpec, engine: FinishingEngine, text: string): string | null {
    if (!saysRetiredByFal(text)) return null;
    const name = gridCellByMenuId(`${engine.manifestId}|${engine.modelId}`)?.menuModel?.name ?? getProviderById(engine.manifestId)?.name ?? engine.modelId;
    const line = `${spec.name}: ${retiredByFalWords(name)}`;
    void import('@/stores/error-log-store')
        .then(({ bell }) => bell(line, 'error', text, 'Finishing tool'))
        .catch((err) => console.error('[finishing-card-run] could not ring the Bell for a retired engine', line, err));
    return line;
}

/** Resume a pending job — NEVER resubmits (that would bill twice). */
export async function resumeFinishingCard(spec: FinishingRunSpec, cardId: string, deps: FinishingCardRunDeps): Promise<RunFinishingCardResult> {
    if (isCardRunning(cardId)) {
        return { ok: false, error: `${spec.name}: already being made — wait for it (no second charge).` };
    }
    const card = deps.getNodes().find(n => n.id === cardId);
    if (!card) return { ok: false, error: `${spec.name}: the card "${cardId}" isn't on the canvas any more.` };
    const pending = card.data?.pending as KeptJob | undefined;
    const savedEngine = card.data?.engine as FinishingEngine | undefined;
    const engine = savedEngine && currentEngine(savedEngine); // UPRES LADDER: a retired pick resumes on its replacement
    if (!pending || !engine?.manifestId || !engine?.modelId) return { ok: false, error: `${spec.name}: nothing to resume.` };
    const chatProjectId = pending.chatProjectId ?? await adJobProject();
    const settings = (card.data?.settings as Record<string, unknown> | undefined) ?? {};
    markCardRunning(cardId);
    try {
        const result = await resumeFinishingTool({ job: spec.job, door: engine.manifestId, modelId: engine.modelId, settings }, pending);
        if (result.pending) {
            deps.updateCardData(cardId, { pending: { ...result.pending, ...(chatProjectId ? { chatProjectId } : {}) } });
            return { ok: 'pending' };
        }
        const mediaKey = result.mediaKey as string;
        const { made, patch } = await resultPatch(card, mediaKey, result.exrKey, finishingRecord(engine, settings, result.madeWith), deps);
        deps.updateCardData(cardId, patch);
        const off = sizeMismatch(settings, made);
        await tellADChat(chatProjectId, `${spec.name} is done — the result is on the card (card ${cardId}) as a new version${made ? ` (${sizeWords(made)})` : ''}.${off ? ` Not as asked: ${off}.` : ''}`, true);
        return { ok: true, mediaKey, ...(made ? { made } : {}) };
    } catch (e) {
        if (e instanceof FinishingJobLinkLostError) {
            // TOOLS-H14: the real job is unrecoverable (lost by the old pre-H13 bug) — clear
            // `pending` so the card goes back to a plain makeable state. No "Check again": that
            // button can never work once the real job id is gone.
            deps.updateCardData(cardId, { error: e.message, pending: undefined });
            return { ok: false, error: e.message };
        }
        if (e instanceof BridgeJobFailedError) {
            const error = failedWords(spec, engine, e);
            deps.updateCardData(cardId, { error, pending: undefined });
            await tellADChat(chatProjectId, error, false);
            return { ok: false, error };
        }
        if (e instanceof FinishingToolBugError) {
            // TOOLS-H14: never show the internal "done:false"/"caller bug" words on screen —
            // a plain line + an automatic error report (Bell logs feed the error reporter).
            const error = `${spec.name}: couldn't check this job — something went wrong in the app; it's been reported.`;
            deps.updateCardData(cardId, { error, pending });
            void import('@/stores/error-log-store').then(({ bell }) => bell(error, 'error', e.message, 'Finishing tool')).catch(() => {});
            return { ok: false, error };
        }
        const msg = e instanceof Error ? e.message : String(e);
        // RETIRED: a 410 is final — the kept job is cleared (the card is back on Make it), never "press Check again".
        const retired = retiredWords(spec, engine, msg);
        if (retired) {
            deps.updateCardData(cardId, { error: retired, pending: undefined });
            await tellADChat(chatProjectId, retired, false);
            return { ok: false, error: retired };
        }
        // Any other error keeps the billed job — never throw a paid job away.
        const error = `${spec.name}: couldn't check the job just now (${msg}) — it is still saved, press Check again.`;
        deps.updateCardData(cardId, { error, pending });
        return { ok: false, error };
    } finally {
        clearCardRunning(cardId);
    }
}

export interface SendToTimelineDeps extends FinishingCardRunDeps {
    /** `addSegmentVersion` (muybridge-handle.ts) — the ONE TOOLS-A door. Injected for tests. */
    addSegmentVersion(segmentId: string, opts: { mediaKey: string; name: string; madeBy: string; settings?: Record<string, string>; targetClipId?: string }): Promise<{ ok: true } | { ok: false; error: string }>;
}

/** Send to timeline: the card's CURRENT result becomes a new version on the SOURCE shot's
 *  segment. Every refusal is a loud error on the card (and the caller toasts it). */
/** `target.clipId` (Finish the film, 2026-11-23): land it on that clip of the OPEN timeline (the shot's copy in the
 *  Finished timeline) instead of as a new version on the shot's own clip — same checks, same words, one door. */
export async function sendFinishingCardToTimeline(spec: FinishingRunSpec, cardId: string, deps: SendToTimelineDeps, target?: { clipId: string }): Promise<{ ok: true; segmentId: string } | { ok: false; error: string }> {
    const nodes = deps.getNodes();
    const card = nodes.find(n => n.id === cardId);
    if (!card) return { ok: false, error: `${spec.name}: the card "${cardId}" isn't on the canvas any more.` };
    const fail = (error: string) => { deps.updateCardData(cardId, { error }); return { ok: false as const, error }; };
    const mediaKey = card.data?.resultMediaKey;
    if (!isDurableKey(mediaKey)) return fail(`${spec.name}: nothing made yet — press Make it first.`);
    const segmentId = findSourceSegmentId(nodes, deps.getEdges(), cardId);
    if (!segmentId) return fail(`${spec.name}: no shot is wired upstream — wire a shot's clip in to send it back to its segment.`);
    const versions = (card.data?.versions as FinishingVersion[] | undefined) ?? [];
    const n = versions.findIndex(v => v.mediaKey === mediaKey);
    // SHIP R-11: an HDR version's EXR zip rides onto the take under the GPU's own key (EXR_KEY) — one way for both.
    const exrKey = n >= 0 ? versions[n].exrKey : undefined;
    // take-label: the take says which tool + model made it ("Upscaled with SeedVR2") — the model's own manifest name.
    const [em, eid] = (n >= 0 ? versions[n].made?.Engine ?? '' : '').split('|');
    const model = getProviderById(em)?.models.find(m => m.id === eid)?.name;
    const settings = { ...(model ? { Model: model, [MADE_WITH]: spec.name } : {}), ...(exrKey ? { [EXR_KEY]: exrKey, [MASTER_NAME]: '16-bit EXR frames (zip, from fal)' } : {}) };
    const res = await deps.addSegmentVersion(segmentId, { mediaKey, name: `${spec.name} v${n >= 0 ? n + 1 : versions.length || 1}`, madeBy: spec.name,
        ...(Object.keys(settings).length ? { settings } : {}),
        ...(target ? { targetClipId: target.clipId } : {}) });
    if (res.ok === false) return fail(`${spec.name}: ${res.error}`);
    deps.updateCardData(cardId, { error: undefined });
    return { ok: true, segmentId };
}

export function shouldPollFinishing(data: { pending?: unknown } | undefined, busy: boolean): boolean {
    return !!data?.pending && !busy;
}
