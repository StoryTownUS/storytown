/* ═══════════════════════════════════════════════════════════════
   AD Budget — the estimator + the cap verdict (logic only)
   ───────────────────────────────────────────────────────────────
   The per-project CAP lives in `@/stores/ad-budget-store` (capUsd +
   capSince, keyed by projectId). This module is the ONE place that
   turns a costly tool call into an ESTIMATE in USD and decides what
   the gate does with it:

     - no cap set          → today's behavior exactly (ask).
     - cap set, fits       → run WITHOUT asking ("treat as approved"),
                             step line: 'Within your $X project budget — $Y left'.
     - cap set, would cross→ needs-approval with the budget prompt.
     - unknown estimate    → ask (never auto-spend blind).

   ⚠️ SPEND IS NOT TALLIED HERE. We READ what the project already spent
   from the ONE usage door — `loadUsageEvents` + `sumProjectSpend`
   (@/hooks/usage-events), the SAME data Settings → Usage shows. That
   can never disagree with the bill; a second tally could.

   ⚠️ PRICE THE SHOT'S *REAL* ENGINE — NEVER A DEFAULT. The old version
   priced every video at one hard-coded id, so a shot pinned to FLUX 3
   Max estimated $0.50 (or $0 for any id outside the table) and the gate
   auto-spent past the cap. Now we resolve the SAME engine the send path
   will run (`resolveVideoProvider`, the shot's own length + resolution
   from the segment) and price it with THAT manifest's own `costEstimator`
   (`@/lib/studio-bridge/registry` — never the `@/lib/studio-bridge`
   index, which pulls `child_process` into the browser). Engine
   unresolvable, no estimator, or 0 for a paid engine → null → the gate
   ASKS.

   ⚠️ THE IMPORT BELOW MUST STAY ON THE PLAIN .ts DOOR. This module is
   pulled into the HEADLESS AD MCP server (scripts/ad-mcp-server.ts →
   ad-executor.ts → here). `@/hooks/useUsageData` is a React module that
   imports `@/lib/auth` (auth.tsx, 'use client'); the Node ESM loader can
   RESOLVE .tsx but has no LOAD hook for it, so importing the hook killed
   the MCP child on startup (ERR_UNKNOWN_FILE_EXTENSION). Keep this file
   (and everything it imports) free of React / .tsx. Anything that needs
   a store or a browser module is `await import(...)`-ed lazily, so this
   package stays importable in the headless test env.

   House laws honored:
     - BYOK: nothing here reads a key or process.env — it is arithmetic
       over the pricing map the app already ships.
     - Loud errors: an unreadable usage ledger (or an unknown price)
       degrades to ASK, never a silent auto-run / auto-spend.
     - Prices come from the shipped pricing tables ONLY — never hardcoded:
       images through the manifest's `costEstimator`, video through the
       resolved manifest's `costEstimator` (both delegate to
       `@/lib/llm/llmPricing` / `@/lib/studio-bridge/video-pricing`).
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool } from './ad-types';
import type { Capability } from '@/lib/studio-bridge/types';
// NOTE: the Studio Bridge registry is imported LAZILY (see getManifest) — it pulls
// in every manifest, and some reach modules that Node's ESM loader can't instantiate
// (e.g. src/lib/providers/comfyui.ts imports interfaces as VALUES). Importing it at
// the top killed the headless MCP child on startup. A lazy, guarded load keeps this
// module's own graph clean and degrades to ASK if the registry can't be loaded.
// Plain .ts door — NO React/auth (this module is loaded by the headless MCP server).
import { loadUsageEvents, sumProjectSpend } from '@/hooks/usage-events';
import { budgetFor, type ADBudgetEntry } from '@/stores/ad-budget-store';
import { bell } from '@/stores/error-log-store';
import { isBigJob, bigJobAsk, bigPriceAsk, quoteLine, quoteVideoJob, type JobQuote } from './ad-job-quote';

/**
 * Where the director changes the project cap — MONEY LIVES ONLY IN Settings → Usage
 * (the owner, 2026-10-24). One string, so the AD's refusal always names the real place;
 * the AD's own tools use the SAME wording (`BUDGET_SETTINGS_PLACE`, ad-budget-tools.ts).
 */
const BUDGET_PLACE = 'Settings → Usage';

/** A read of the current project's budget, plus the estimate for one call. */
export interface BudgetVerdict {
    /** 'none' = no cap set (today's behavior). 'fits' = run silently. 'over' = ask. */
    kind: 'none' | 'fits' | 'over';
    /** The estimate in USD, or null when it could not be known. */
    estimateUsd: number | null;
    /** The project's cap, or null when none. */
    capUsd: number | null;
    /** What is left under the cap right now (cap - spent), or null when no cap. */
    remainingUsd: number | null;
    /** What the project has already spent this window, in USD (0 when no cap). */
    spentUsd: number;
    /** The line the UI shows when the call runs under the cap. */
    withinLine: string;
    /** The approval question when the call would cross the cap. */
    overPrompt: string;
    /** The real size + length + price of this job (#55), when the engine and its size are known. */
    quote?: JobQuote | null;
    /** Owner rule (#55): this single job costs over $3 → it asks first, in every approval mode. */
    bigJob?: boolean;
    /** Pictures + video: the grid cell ("manifest|model") this price is for — the ask card / Generate sheet run THIS one (H-RUN-76). */
    cellId?: string;
    /** VIDEO-GRID: the decider's refusal — the executor returns it as an error, no card, nothing spent. */
    refusal?: string;
    /** S3-25 (owner 2026-11-13): pictures + sound — the decider's "can't run … Nothing was spent". Where a card WOULD
     *  ask, the executor returns it instead (a refusal card has no Go ahead); a run with no card refuses itself. */
    noRun?: string;
    /** The engine words the card names ("Kling 4.0 Flash · fal.ai"). */
    engine?: string;
    /** GRID-GAPS: "price not published by Hedra" — the maker publishes no price; the card ALWAYS asks (even with
     *  approval Off or a cap) so the director's click is the only way it runs. */
    mustClick?: string;
    /** The ask for a job over $3: size, length, price and the cheaper size option. */
    bigPrompt?: string;
    /** Cloud GPU rent / extend (owner 2026-11-14): the rent's OWN card (GPU · RunPod · live rate · most · setup) — the
     *  gate asks with it in every mode, plus the limit line. The ONE pinned NO-PRICES exception on an ask card. */
    card?: string;
    /** G-3: the job's own card lines (see JobEstimate.lines) — withEngine says them instead of "Engine: …". */
    lines?: string;
}

/** A price plus (when known) the real size + length behind it. */
export interface JobEstimate {
    usd: number | null;
    quote: JobQuote | null;
    /** The engine the run would really use, in words ("Nano Banana Pro · Direct · Google") — when it resolved. */
    engine?: string;
    /** That engine's model id as the Usage ledger logs it (pictures) — so recent spend reads THIS model only. */
    engineModel?: string;
    /** Pictures + video: the exact grid cell priced ("manifest|model"). */
    cellId?: string;
    /** VIDEO-GRID: the decider refused (a named engine the keys can't run…) — the executor stops, nothing spent. */
    refusal?: string;
    /** Length / size the engine can't make exactly — said on the card before the run. */
    notes?: string;
    /** "price not published by <maker>" — the gate always asks (see BudgetVerdict.mustClick). */
    mustClick?: string;
    /** H-RUN-88: pictures + sound — the decider's own refusal words (no engine your keys can run). evaluateBudget
     *  hands it on as `noRun` (S3-25: the executor never puts it on an ask card); lookUpPrice says it instead of a price. */
    noRun?: string;
    /** Cloud GPU rent / extend: the rent's own card (see BudgetVerdict.card). */
    card?: string;
    /** G-3: a batch's own card lines (Finish the film: "Runs: …\nShots: …") — said in place of "Engine: …". */
    lines?: string;
}

/**
 * What the estimator needs about one call that the raw args don't carry:
 * the shot's REAL engine (its manifest id) and its REAL length + resolution,
 * resolved from the segment before the gate runs. All optional — absent →
 * the gate treats the price as unknown (null) and ASKS.
 */
export interface EstimateContext {
    /** The Studio Bridge provider id the shot will really run on. */
    providerId?: string;
    /** The shot's real length in seconds (from the segment, not args defaults). */
    durationSec?: number;
    /** The shot's real resolution (from the segment, not args defaults). */
    resolution?: string;
    /** The capability the shot runs under (text-to-video, image-to-video, …). */
    capability?: string;
    /** For image tools: the engine's own costEstimator, pre-resolved. */
    imageCostUsd?: number;
    /** For video tools: the resolved engine's own costEstimator, pre-resolved. */
    videoCostUsd?: number;
}

/** Audio/voice/sfx/music and text-only costly tools have no documented per-call price
 *  in the pricing map → the estimate is UNKNOWN (null), so the gate ASKS. */
const NO_PRICE = null;

/** Jobs whose engine is a video provider (the send path's resolveVideoProvider).
 *  Everything else (voice/sfx/music/text) has no per-call price → null → ask. */
export const VIDEO_TOOLS = new Set(['generateVideo', 'makeSegment', 'changeClip', 'perfTransfer', 'runPictureToolCard']);

/**
 * The job→capability rule, resolved from the ONE door the send path uses.
 *
 *  ⚠️ THIS IS A DELEGATE, NOT A SECOND MAP. `clipCapabilityForJob`
 *  (`@/components/vpb/ltx/segment-provider-pick`) is the exact rule the send path itself
 *  runs (`use-segment-runner` → `resolveVideoProvider`). The old version kept its own
 *  switch that knew neither the 'keyframes' job nor the 'keyframed' spelling the catalog
 *  matches, so a Keyframes shot (3 pictures) resolved to `undefined` → the estimate came
 *  back unknown → the gate said "This has no clear price yet" for a shot the run would
 *  happily have billed (the live bug).
 *
 *  Loaded LAZILY and cached: the provider-pick module reaches the segment store and the
 *  key bag, which the headless MCP child must not pull in at startup (see the header).
 *  If it can't load, we return undefined → the gate ASKS, never a silent $0.
 */
let pickModule: Promise<{ clipCapabilityForJob: (job: string) => string }> | null = null;
async function capabilityForJobAsync(job: unknown): Promise<string | undefined> {
    const j = String(job ?? '').trim();
    if (!j) return undefined;
    try {
        pickModule ??= import('@/components/vpb/ltx/segment-provider-pick');
        const { clipCapabilityForJob } = await pickModule;
        return clipCapabilityForJob(j);
    } catch (err) {
        console.warn('[AD budget] could not load the shot→capability rule — the AD will ask', err);
        return undefined;
    }
}

/**
 * Look a provider manifest up by id, LAZILY and guarded. The Studio Bridge
 * registry is a heavy module (every manifest); loading it eagerly killed the
 * headless MCP child at startup (see the header note). Returns undefined when
 * the registry can't be loaded — the caller then treats the price as unknown
 * and ASKS, never auto-spends.
 */
async function getManifest(id: string) {
    try {
        const { getProviderById } = await import('@/lib/studio-bridge/registry');
        return getProviderById(id);
    } catch (err) {
        console.warn(`[AD budget] could not load the provider registry for "${id}" — the AD will ask`, err);
        return undefined;
    }
}

/**
 * Price a resolved video engine with ITS OWN manifest costEstimator — the
 * ONE door the app already bills through (`manifest.costEstimator(req)`,
 * see @/lib/studio-bridge/cost.ts). Returns null when the provider is
 * unknown, has no estimator, or the estimator can't put a number on it.
 * NEVER returns 0 for a paid engine — 0 means "free" (local ComfyUI) and
 * only a local provider may claim it.
 */
async function priceResolvedVideoAsync(
    providerId: string,
    ctx: EstimateContext,
): Promise<number | null> {
    const manifest = await getManifest(providerId);
    if (!manifest || typeof manifest.costEstimator !== 'function') return null;
    const durationSec = Number(ctx.durationSec);
    const req = {
        capability: (ctx.capability ?? 'text-to-video') as never,
        prompt: '',
        ...(Number.isFinite(durationSec) && durationSec > 0 ? { duration: durationSec } : {}),
        ...(ctx.resolution ? { resolution: ctx.resolution } : {}),
    } as never;
    let cost: number;
    try {
        const est = manifest.costEstimator(req);
        cost = Number(est?.min ?? est?.max);
    } catch {
        return null;
    }
    if (!Number.isFinite(cost)) return null;
    // A local provider's $0 is a real price; a PAID provider returning 0 means
    // we could not price it → ASK rather than auto-spend blind.
    if (cost <= 0 && !manifest.local) return null;
    return cost;
}

/**
 * VIDEO-GRID (owner 2026-11-11: "Video and sound go through the grid"): every video tool prices through THE one
 * decider (`videoCell`, components/vpb/ltx/video-cell) with the SAME ask its runner sends — so the engine +
 * provider + real size + real length + price on the card are the ones that run and the ones Usage records.
 * A named engine the keys can't run → `refusal` (the executor stops before any card; nothing is spent).
 * Live misses this fixes (2026-11-11): generateVideo had no engine arg (Cinema Studio asked → fal MiniMax ran);
 * the card priced the shot's resolution while the run sent the film's (Cinema Studio quoted ≈$1.05, billed
 * $2.3112 = 5 s at 720p); Kling 4.0 Flash "ready" in the list, refused by the hand catalog at run time.
 */
export async function videoAskFor(tool: Pick<ADTool, 'key'>, args: Record<string, unknown>): Promise<(import('@/components/vpb/ltx/video-cell').VideoAsk & { note?: string }) | { error: string }> {
    const num = (v: unknown) => (v != null && v !== '' && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : undefined);
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
    const film = (await import('@/stores/output-aspect-store')).useOutputAspect.getState().aspect ?? '16:9';
    if (tool.key === 'generateVideo' && !str(args.segmentId)) { // F-11a: with segmentId = the shot's card (below)
        return { job: 'text-to-video', want: str(args.cell) ?? str(args.engine), seconds: num(args.durationSeconds) ?? 5, aspect: str(args.aspectRatio) ?? film, ...(str(args.resolution) ? { resolution: str(args.resolution) } : {}) };
    }
    if (tool.key === 'changeClip' || tool.key === 'perfTransfer' || tool.key === 'runPictureToolCard') {
        const given = num(args.duration) ?? num(args.durationSeconds);
        const facts = given == null || tool.key === 'changeClip' ? await clipFactsFor(tool as ADTool, args) : null;
        const seconds = given ?? facts?.seconds ?? null;
        if (tool.key === 'changeClip' && seconds == null) return { error: `There is no clip "${String(args.clipId ?? '')}" on the open timeline (readTimeline lists them). Nothing was spent.` };
        return {
            job: 'video-to-video', want: str(args.cell) ?? str(args.engine), seconds: seconds ?? 5,
            // The source's pixels: a source-sized restyle (LTX-2 19B) prices + names them — changeClip sends the same.
            ...(tool.key === 'changeClip' && facts?.source ? { source: facts.source } : {}),
            ...(seconds == null ? { note: 'Priced for 5 s — the clip\'s own length is what is billed.' } : {}),
            ...(tool.key === 'changeClip' ? {} : { ability: 'performance-transfer' as const }),
            // H-RT-13: an edit keeps its SOURCE's shape (Runway picks the size, not our ratio) — the pixel table is
            // looked up on that shape, never the film's (a 2.39:1 film made a 1280×720 clip "exact size … first take").
            ...(str(args.resolution) ? { resolution: str(args.resolution) } : {}), aspect: tool.key === 'changeClip' && facts?.source ? shapeOf(facts.source) : film,
        };
    }
    // makeSegment: an existing shot (a new take) reads the shot itself, exactly as the runner will.
    const segmentId = str(args.segmentId);
    if (segmentId) {
        const { useSegments } = await import('@/stores/segment-store');
        const saved = useSegments.getState().segments.find((s) => s.id === segmentId);
        if (!saved) return { error: `There is no shot "${segmentId}". Nothing was spent.` };
        const seg = (await import('@/components/vpb/canvas-cables')).segmentWithCables(saved).seg;
        const { canonicalLength } = await import('@/lib/segments');
        let names: string[] = [];
        if (seg.prompt?.includes('@')) {
            const [{ mentionsIn }, { useProjectStore }] = await Promise.all([import('@/lib/bible-mentions'), import('@/stores/project-store')]);
            names = mentionsIn(seg.prompt, seg.mentions, useProjectStore.getState().project?.bibleEntities ?? []).found.map((f) => f.entity.name);
        }
        // H-RUN-97: a named engine wins over the shot's last pick (makeSegment's precheck already switched the pick to it).
        const [{ shotHasStartPicture, shotTakeRecords }, { shotStartKey, startPictureSize, planVideoAsk }] = await Promise.all([import('@/lib/make-box/make-fill'), import('@/components/vpb/ltx/shot-video-plan-now')]);
        // FIX P1 (KC11-3): the shown take's real pixels say the size — only at the shot's own size (no size asked now)
        // GUARD Q2 (KC12-2): every take of the shot — the card's engine's own take says the real size (takeMadeSize)
        const take = str(args.resolution) ? undefined : shotTakeRecords(saved);
        // AD-FIX K2 (MT-7): a Storyboard shot's card prices its PLAN (the runner's own send) — the asked tool, else its own.
        const sf = args.startFrom === 'first-frame' || args.startFrom === 'ingredients' ? args.startFrom : undefined;
        const fromPlan = planVideoAsk(sf ? { ...saved, startFrom: sf } : saved);
        return { ...(take ? { take } : {}), startPicture: shotHasStartPicture(saved), startPictureSize: startPictureSize(shotStartKey(saved)), job: seg.job,
            ...(fromPlan ?? {}), want: str(args.cell) ?? str(args.engine) ?? str(args.model) ?? seg.modelPick, seconds: canonicalLength(seg.job, seg.duration), resolution: str(args.resolution) ?? seg.size ?? seg.resolution, aspect: seg.aspect || film, fps: seg.fps, names: fromPlan?.names ?? names, ...(seg.dfrSpatial ? { spatial: seg.dfrSpatial } : {}), shotId: segmentId };
    }
    const wired = str(args.pictureShotId) || str(args.pictureKey);
    const job = str(args.job) ?? (wired ? 'image-to-video' : 'text-to-video');
    // S3-26/27 (owner ship bar 2026-11-13): a NEW shot's card prices the engine the director NAMED (`engine`), the
    // same one placeAndMake pins on the placed shot — it once read only `model`, so every new a2v / Happy Horse ask
    // fell to the best available (LTX 2.5 Fast · LTX, MiniMax H3 Max). An a2v shot is as long as its sound clip
    // (SHIP R-14: placeAndMake now PLACES it that long too — a2vShotSeconds, the one length for card and run).
    let soundSec: number | undefined;
    if (job === 'audio-to-video') {
        // SHIP R-5: a voice SHOT's id resolves to its sound clip (the same resolver the run uses).
        const { a2vShotSeconds } = await import('@/lib/assistant-director/ad-muybridge-tools');
        soundSec = a2vShotSeconds(args) ?? undefined;
    }
    // S25 size truth: the start picture's real pixels (a Storyboard shot's selected picture, or the key named).
    let startKey = str(args.pictureKey);
    if (!startKey && str(args.pictureShotId)) {
        const { useProjectStore } = await import('@/stores/project-store');
        startKey = useProjectStore.getState().project?.shotRows?.find((r) => r.id === str(args.pictureShotId))?.media?.imageRef ?? undefined;
    }
    const startPictureSize = startKey ? (await import('@/components/vpb/ltx/shot-video-plan-now')).startPictureSize(startKey) : null;
    return { ...(wired ? { startPicture: true, startPictureSize } : {}), job, want: str(args.cell) ?? str(args.engine) ?? str(args.model), seconds: soundSec ?? num(args.duration) ?? 5, aspect: str(args.aspect) ?? film, ...(str(args.resolution) ? { resolution: str(args.resolution) } : {}) };
}

/** "16:9" for 1280×720 / 854×480 (within 1%), else the exact "w:h" — never snapped to a shape it isn't. */
export function shapeOf({ w, h }: { w: number; h: number }): string {
    const known = (['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'] as const).find((a) => { const [x, y] = a.split(':').map(Number); return Math.abs(w / h - x / y) / (x / y) < 0.01; });
    if (known) return known;
    const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
    const g = gcd(Math.round(w), Math.round(h)) || 1;
    return `${Math.round(w) / g}:${Math.round(h) / g}`;
}

/** The source clip's real length for a clip job (changeClip / perfTransfer / Replace Character): the timeline clip,
 *  else the Bin/vault media probed, else null (priced at 5 s and said so on the card). changeClip also gets the
 *  file's pixels (`source`) — what use-clip-ai changeClip probes and sends. */
async function clipFactsFor(tool: ADTool, args: Record<string, unknown>): Promise<{ seconds: number | null; source?: { w: number; h: number } } | null> {
    try {
        if (tool.key === 'changeClip') {
            const { getMuybridgeReader, getClipKeyReader } = await import('@/components/vpb/ltx/muybridge-handle');
            const id = String(args.clipId ?? '');
            const clip = getMuybridgeReader()?.().clips.find((c) => c.id === id);
            if (!clip) return null;
            // H-RUN-105 (live: Aleph 2.0 made 6.1 s for a 5 s clip): changeClip sends the clip's WHOLE media file
            // (its current take), and "a video edit uses the source video's length as the output duration"
            // (https://docs.dev.runwayml.com/guides/pricing/). The card says that file's real length, not the cut.
            // SOURCE-SIZE TRUTH: a take named by id (takeId / "take 2") is THAT take's file — the one changeClip sends.
            const rec = getClipKeyReader()?.(id);
            const n = Number(String(args.take ?? '').replace(/^\s*take\s*/i, ''));
            const named = typeof args.takeId === 'string' && args.takeId ? args.takeId : Number.isInteger(n) && n >= 1 ? rec?.takes?.find((t) => t.take === n)?.key ?? undefined : undefined;
            const key = named ?? rec?.mediaKey;
            const { probeVideoFacts } = await import('./ad-media');
            const f = key ? await probeVideoFacts(key) : null;
            return { seconds: f?.seconds ?? clip.duration, ...(f?.w && f.h ? { source: { w: f.w, h: f.h } } : {}) };
        }
        const ref = String(args.drivingVideoRef ?? '').trim();
        if (tool.key === 'perfTransfer' && ref) {
            const { probeVideoSeconds } = await import('./ad-media');
            return { seconds: await probeVideoSeconds(ref) };
        }
    } catch (err) {
        console.warn(`[AD budget] could not read the clip length for ${tool.key} — the card says 5 s`, err);
    }
    return null;
}

async function resolveAndPriceVideo(
    tool: ADTool,
    args: Record<string, unknown>,
): Promise<JobEstimate | null> {
    try {
        const ask = await videoAskFor(tool, args);
        if ('error' in ask) return { usd: null, quote: null, refusal: ask.error };
        const { videoCell, cellSizeWords, cellEngineWords } = await import('@/components/vpb/ltx/video-cell');
        const cell = await videoCell(ask);
        if ('error' in cell) return { usd: null, quote: null, refusal: cell.error };
        const lengthNote = [...cell.notes, ...(ask.note ? [ask.note] : [])].join(' ') || undefined;
        const quote: JobQuote | null = cell.usd == null ? null : {
            // SOURCE-SIZE TRUTH: a clip job says the clip's MEASURED pixels first ("1472 × 624 → …"), never only the setting.
            usd: cell.usd, sizeText: `${ask.source ? `${ask.source.w} × ${ask.source.h} → ` : ''}${cellSizeWords(cell)}`, seconds: cell.send.seconds, engine: cellEngineWords(cell),
            ...(cell.send.resolution ? { setting: cell.send.resolution } : {}), ...(lengthNote ? { lengthNote } : {}),
        };
        // No money price (the maker publishes none, e.g. Akool / LivePortrait): the card says so and ALWAYS asks.
        return { usd: cell.usd, quote, engine: cell.usd == null && cell.priceNote ? `${cellEngineWords(cell)} · ${cell.priceNote}` : cellEngineWords(cell), engineModel: cell.modelId, cellId: cell.pick,
            ...(lengthNote ? { notes: lengthNote } : {}), ...(cell.usd == null && !cell.local ? { mustClick: cell.priceNote ?? 'no published price for this send' } : {}),
            // DFR: $0 but it holds your GPU for a long time — the card always asks (never approval Off, never "free").
            ...(cell.send.dfr ? { mustClick: 'Fidelity (DFR) spends your GPU time and is slow by design' } : {}) };
    } catch (err) {
        // Loud: an unresolvable engine is not a $0 shot — say so and ask.
        console.warn(`[AD budget] could not resolve the video engine for "${tool.key}" — the AD will ask`, err);
        bell(
            'AD budget: could not match a video to its engine — it will ask first',
            'warning',
            `tool=${tool.key} · ${err instanceof Error ? err.message : String(err)}`,
            'ad-budget',
        );
        return null;
    }
}

/**
 * Estimate what ONE costly AD tool call will cost, in USD.
 * Returns null when the price is unknown (the gate must then ask).
 *
 * One function, next to the gate — the caller in `ad-executor.ts`.
 *
 * Costs are NEVER hardcoded here (house law): images and video are priced by
 * the resolved engine's own manifest `costEstimator`, the SAME table the app
 * bills with.
 */
export function estimateADToolCost(
    tool: ADTool,
    args: Record<string, unknown>,
    ctx: EstimateContext = {},
): number | null {
    // TOOLS-AD5: a call the tool itself says is free (runs on this computer) is a $0 job.
    try {
        if (tool.freeCall?.(args)) return 0;
    } catch (err) {
        console.warn(`[AD budget] free-call check failed for "${tool.key}" — pricing it as usual`, err);
    }
    try {
        switch (tool.key) {
            case 'generateImage':
            case 'makeShotPicture':
            case 'editShotPictureArea':
            case 'makeBiblePicture':
            case 'makeBackgroundSeatPicture': // H-RT-11: resolved like a Bible picture, but fell to NO_PRICE ("no clear price yet")
            case 'expandPicture':
            case 'upscalePicture':
            case 'editPicture':
            case 'anglePicture':
            case 'enhanceFace':
            case 'recreatePicture': {
                // The engine the tool will really use → its manifest costEstimator.
                // The executor resolves that engine; when it couldn't, the price is
                // unknown → ASK (never a hardcoded default).
                if (typeof ctx.imageCostUsd !== 'number' || !Number.isFinite(ctx.imageCostUsd)) {
                    return NO_PRICE;
                }
                return ctx.imageCostUsd;
            }

            case 'storyboardQuickPiece':
                // Lays out shot rows with picture PROMPTS; it makes no picture (each shot picture is its own paid call).
                return 0;

            case 'composeShotPicture': {
                // Only Cut out spends (THE remove-background engine, once per cutOut step).
                // No cutOut → free. With cutOut and no resolved price → unknown → ASK.
                const n = cutOutCount(args);
                if (n === 0) return 0;
                if (typeof ctx.imageCostUsd !== 'number' || !Number.isFinite(ctx.imageCostUsd)) return NO_PRICE;
                return ctx.imageCostUsd * n;
            }

            case 'generateVideo':
            case 'makeSegment':
            case 'changeClip':
                // The sync door only knows a price the async resolver already put
                // in ctx (it needs the manifest registry, an async load). Absent
                // → unknown → ASK, never a hardcoded default.
                return typeof ctx.videoCostUsd === 'number' && Number.isFinite(ctx.videoCostUsd)
                    ? ctx.videoCostUsd
                    : NO_PRICE;

            default:
                // voice, sfx, music, lipsync, concepts, ingest*, renameProject,
                // importScreenplay, runFilmCheck → no documented price. (perfTransfer /
                // replaceCharacter are priced by THE video decider — see estimateADJobAsync.)
                return NO_PRICE;
        }
    } catch (err) {
        // Loud: report and treat as unknown so the gate ASKS rather than auto-spends.
        console.warn(`[AD budget] estimate failed for "${tool.key}" — the AD will ask`, err);
        // ...and to the Bell, so a failed price lookup is visible, not just a console line.
        bell(
            'AD budget: could not price a costly call — it will ask first',
            'warning',
            `tool=${tool.key} · ${err instanceof Error ? err.message : String(err)}`,
            'ad-budget',
        );
        return null;
    }
}

/**
 * MONEY-GRID (2026-11-11): every picture tool prices through THE one decider (`pictureCell`,
 * lib/image-tools/picture-cell) with the SAME engine arg and the SAME price fields its sender puts on the
 * wire — so the engine + provider + price on the card are the ones that run and the ones Usage records.
 * Live misses this fixes: generateImage priced/ran the picked engine when the named one didn't match;
 * editShotPictureArea priced the text-to-image pick (it runs the edit pick); multi-model doors priced
 * their default model; Bible pictures priced 1K while 2K was sent. A named engine the keys can't run →
 * usd null + the refusal words (the tool itself refuses with the same words before spending).
 */
/** Which Story Bible picture this is (a seat is a person) — the card's shape follows it. */
async function biblePictureKind(toolKey: string, args: Record<string, unknown>): Promise<import('@/lib/resolution-floor').BiblePictureKind> {
    if (toolKey === 'makeBackgroundSeatPicture') return 'character';
    const { useProjectStore } = await import('@/stores/project-store');
    const { findBibleCard } = await import('@/lib/entity-name-key');   // G1: `card` = a name or an id (the ONE finder)
    const hit = findBibleCard(useProjectStore.getState().project?.bibleEntities ?? [], args.card ?? args.cardId);
    const t = 'entry' in hit ? hit.entry.type : undefined;
    return t === 'location' || t === 'object' ? t : 'character';
}

/** leftovers-ad 11 (live: the ask card said "2× the picture's size"): the result's REAL W×H = the picture's saved pixel size
 *  (bin-store binStillSize — the size the Bin and listBin say) × the scale. Unreadable → said so, never a guess. */
export async function upscaledSize(args: Record<string, unknown>): Promise<string> {
    const scale = Number(args.scale) === 4 ? 4 : 2;
    try {
        const { thePicture } = await import('./ad-picture-tools');
        const pic = await thePicture(args);
        if (!('error' in pic)) {
            pic.release();
            const { binStillSize } = await import('@/lib/bin-store');
            const px = await binStillSize(pic.asset);
            if (px) return `${px.width * scale}×${px.height * scale} (${px.width}×${px.height} × ${scale})`;
        }
    } catch (e) {
        console.warn('[AD budget] could not read the picture\'s size for the upscale card', e);
    }
    return `${scale}× the picture's size (its size could not be read)`;
}

async function resolveAndPricePictureCell(tool: ADTool, args: Record<string, unknown>): Promise<JobEstimate | null> {
    try {
        const pc = await import('@/lib/image-tools/picture-cell');
        const want = String(args.engine ?? args.providerId ?? '').trim();
        const aspect = args.aspectRatio ? String(args.aspectRatio) : undefined;
        let capability: Capability;
        let send: import('@/lib/image-tools/picture-cell').PricedSend = {};
        let sizeText: string | null = null;
        let cell: import('@/lib/image-tools/picture-cell').PictureCellAnswer;
        if (tool.key === 'editShotPictureArea') {
            // The SAME chooser the run uses (inpaint pick → edit pick → mask), with the named engine.
            const { chooseFixEngine } = await import('@/lib/shot-picture-edit');
            const choice = chooseFixEngine(want || undefined);
            capability = choice.path;
            send = { resolution: pc.defaultPictureResolution(choice.engine) };
            const p = pc.priceOfSend(capability, choice.engine, send);
            cell = { engine: choice.engine, cellId: `${choice.engine.providerId}|${choice.engine.modelId}`, words: pc.engineWords(choice.engine), usd: p.usd, listed: p.listed };
            sizeText = 'the shot picture\'s own size';
        } else if (tool.key === 'makeBiblePicture' || tool.key === 'makeBackgroundSeatPicture') {
            // H-RUN-106: the SAME send the maker makes (biblePictureSend) — a portrait card for a person, never 16:9.
            const { biblePictureSend } = await import('@/lib/resolution-floor');
            capability = 'text-to-image';
            // AD-FIX H3 (KR4-11): an asked `size` → the same target the run sends (bibleAskedSize; refused in precheck)
            const { bibleAskedSize } = await import('./ad-bible-tools');
            const sized = tool.key === 'makeBiblePicture' ? await bibleAskedSize(args) : null;
            // Shape-not-resolution: the asked size, else the engine's TOP size — the same size bible-auto-roll sends.
            const kind = await biblePictureKind(tool.key, args);
            const first = pc.pictureCell(capability, want, biblePictureSend(kind), 'Story Bible picture');
            send = biblePictureSend(kind, sized && 'resolution' in sized ? sized.resolution : pc.defaultPictureResolution('error' in first ? undefined : first.engine));
            cell = pc.pictureCell(capability, want, send, 'Story Bible picture');
        } else if (tool.key in PICTURE_TOOL_CAPS) {
            capability = PICTURE_TOOL_CAPS[tool.key];
            if (tool.key === 'upscalePicture') send = { providerOptions: { scale: Number(args.scale) === 4 ? 4 : 2 } };
            cell = pc.pictureCell(capability, want, send, tool.label);
            // leftovers-bridge (2026-11-26): Recreate now sends the engine's top size too (picture-actions.recreatePicture).
            if (tool.key === 'editPicture' && !('error' in cell)) {
                // LTX-RUN-FIX-2: the SAME size the run asks — the smallest that covers the source picture (sourcePictureResolution)
                const pic = await (await import('./ad-picture-tools')).thePicture(args, { measure: true });
                send = { resolution: pc.sourcePictureResolution(cell.engine, 'error' in pic ? undefined : pic.width, 'error' in pic ? undefined : pic.height) };
                if (!('error' in pic)) pic.release();
                cell = pc.pictureCell(capability, cell.cellId, send, tool.label);
            } else if (tool.key === 'recreatePicture' && !('error' in cell)) {
                send = { resolution: pc.defaultPictureResolution(cell.engine) };   // the engine's TOP size, as the run sends
                cell = pc.pictureCell(capability, cell.cellId, send, tool.label);
            }
            sizeText = tool.key === 'upscalePicture' ? await upscaledSize(args) : tool.key === 'expandPicture' ? 'the bigger frame' : 'the picture\'s own size';
            if (capability === 'outpaint' && !('error' in cell)) {
                const { expandRoute } = await import('@/lib/image-tools/picture-actions');
                // Expand's legacy Google mask route has no engine cell → no honest price (the gate asks).
                if (expandRoute(cell.engine, !!cell.engine.supportsMask) === 'google') return { usd: null, quote: null, engine: 'Google Gemini (mask route)' };
            }
        } else if (tool.key === 'makeShotPicture') {
            // Step 4c (live: the confirm said 2752×1536 while the film was 2.39:1): the storyboard's OWN send —
            // filmPictureSize at the engine's top size + the shot's shape, the same answer the shot card and the request use.
            capability = 'text-to-image';
            const [{ useProjectStore }, { useOutputAspect }, { resolveShotArgs, shotPictureArgs }, { pictureEngine }] = await Promise.all([
                import('@/stores/project-store'), import('@/stores/output-aspect-store'), import('./ad-shot-picture'),
                import('@/lib/image-tools/picture-actions'),
            ]);
            const r = resolveShotArgs(args);
            const row = 'error' in r ? undefined : useProjectStore.getState().project?.shotRows.find((x) => x.id === r.id);
            const filmAspect = row?.aspectRatioOverride || useOutputAspect.getState().aspect || '16:9';
            // AD-FIX F1 (H8): the size the director asked for — the engine's real one, or the refusal (never dropped).
            const engine = pictureEngine('text-to-image').engine;
            const asked = shotPictureArgs(args).size;
            const fit = asked ? pc.shotPictureSize(engine, filmAspect, asked) : null;
            if (fit && 'error' in fit) return { usd: null, quote: null, noRun: fit.error };
            const film = pc.filmPictureSize(engine, filmAspect, fit?.resolution);
            send = film.send;
            sizeText = film.text;
            cell = pc.pictureCell(capability, want, send, tool.label);
        } else {
            capability = 'text-to-image';
            // Step 4d: the engine's closest shape + the notice in the size words, BEFORE spending.
            const made = pc.makeImageCell(want, aspect, args.quality === '4k' ? '4k' : undefined);
            ({ cell, send } = made);
            sizeText = made.text;
        }
        // Not runnable → no engine resolved (the tool refuses with cell.error, listing what the keys can run).
        if ('error' in cell) return { usd: null, quote: null, noRun: cell.error };
        if (cell.usd == null) return { usd: null, quote: null, engine: cell.words, engineModel: cell.engine.modelId, cellId: cell.cellId };
        // The real pixels of THIS send (the same object priced above) — "2752×1536", never a tier label.
        // RETIRED-MODELS-SWAP: a retired pick's note ("GPT-Image-2 was deprecated by OpenAI …; now using …") rides the card.
        const quote: JobQuote = { usd: cell.usd, sizeText: sizeText ?? pc.sendPixels(cell.engine, send), seconds: null, ...(cell.notes?.length ? { lengthNote: cell.notes.join('; ') } : {}) };
        return { usd: cell.usd, engine: cell.words, engineModel: cell.engine.modelId, cellId: cell.cellId, quote: { ...quote, engine: cell.words } };
    } catch (err) {
        console.warn(`[AD budget] could not price ${tool.key} — the AD will ask`, err);
        bell(
            'AD budget: could not match a picture to its engine — it will ask first',
            'warning',
            `tool=${tool.key} · ${err instanceof Error ? err.message : String(err)}`,
            'ad-budget',
        );
        return null;
    }
}

/** Perf-transfer tools (performance reimagination / motion transfer). */
const PERF_TOOLS = new Set(['perfTransfer']);

/** AD-T4 picture tools (ad-picture-tools) → the editor job each runs. Priced from the engine the picture
 *  editor's Model menu has picked for THAT job (pictureEngine — the same pick the tool runs with). */
const PICTURE_TOOL_CAPS: Record<string, 'outpaint' | 'upscale' | 'instruct-edit' | 'character-angle' | 'image-edit' | 'character-composite'> = {
    expandPicture: 'outpaint',
    upscalePicture: 'upscale',
    editPicture: 'instruct-edit',
    anglePicture: 'character-angle',
    enhanceFace: 'image-edit', // AD-T4b: the editor's Face tool; AD-F2: a named model is priced as itself
    recreatePicture: 'character-composite', // AD-DOOR-3: the editor's Recreate button
};

/** composeShotPicture: how many steps are a (paid) Cut out. */
function cutOutCount(args: Record<string, unknown>): number {
    const steps = args.steps;
    return Array.isArray(steps) ? steps.filter((s) => !!s && typeof s === 'object' && (s as { op?: unknown }).op === 'cutOut').length : 0;
}

/**
 * Price ONE Cut out: the Remove BG engine the Layers panel / AD will really use
 * (`pickedImageEngine('remove-background')`, the same pick `pickedRemoveBackgroundOpts` makes)
 * → that manifest's own costEstimator. Unknown → null (the gate asks), never guessed.
 */
async function resolveAndPriceRemoveBackground(): Promise<number | null> {
    try {
        const { pickedImageEngine } = await import('@/lib/image-make');
        const engine = pickedImageEngine('remove-background');
        if (!engine) return null;
        const manifest = await getManifest(engine.providerId);
        if (!manifest || typeof manifest.costEstimator !== 'function') return null;
        const est = manifest.costEstimator({ capability: 'remove-background', prompt: '' } as never);
        const cost = Number(est?.min ?? est?.max);
        return Number.isFinite(cost) && (cost > 0 || manifest.local) ? cost : null;
    } catch (err) {
        console.warn('[AD budget] could not price Remove background — the AD will ask', err);
        return null;
    }
}

/** Tools that make a still picture (one, or N via storyboardQuickPiece). */
// storyboardQuickPiece is NOT here: it only lays out shot rows and makes no picture (MONEY-GRID: it was priced as N pictures).
export const IMAGE_TOOLS = new Set(['generateImage', 'makeShotPicture', 'editShotPictureArea', 'makeBiblePicture', 'makeBackgroundSeatPicture']);

/** Sound tools: voice / music / SFX shots and lip-sync. SOUND-GRID: priced by THE sound decider through
 *  `adSoundCell` — the same call the tool's run makes — so the card's cell, words and price are the run's. */
const SOUND_TOOLS = new Set(['generateVoice', 'generateSfx', 'generateMusic', 'lipsync']);

/**
 * Price a sound / lip-sync call before it runs: the decided cell + the price of its exact send
 * (engine · provider · characters or seconds · price). null = not a sound call. A refusal (no engine can run,
 * no published price, length unknown) → usd null with the reason as the engine words → the gate ASKS.
 */
async function resolveAndPriceSound(tool: ADTool, args: Record<string, unknown>): Promise<JobEstimate | null> {
    try {
        const { adSoundCell } = await import('./ad-sound-cell');
        const d = await adSoundCell(tool.key, args);
        if (!d) return null;
        if ('error' in d.answer) return { usd: null, quote: null, engine: d.answer.error, noRun: d.answer.error };
        const c = d.answer;
        // GRID-GAPS: a cell whose maker publishes no price runs only on the director's click, its words on the card.
        if (c.usd == null) return { usd: null, quote: null, engine: c.quote, engineModel: c.model, cellId: c.cellId, mustClick: c.priceNote ?? 'no published price' };
        return {
            usd: c.usd, engine: c.words, engineModel: c.model, cellId: c.cellId,
            // H-RUN-95: the card line = the decider's own (engine · provider · length/characters · size · price + notes).
            quote: { usd: c.usd, engine: c.words, ...(c.send.characters != null ? { amount: c.amountWords, sizeText: null, seconds: null, noSize: true } : { sizeText: c.sizeText ?? null, seconds: c.send.seconds ?? null, ...(c.sizeText ? {} : { noSize: true }) }),
                ...(c.notes.length ? { lengthNote: c.notes.join('; ') } : {}) },
        };
    } catch (err) {
        // Loud: an unresolvable sound engine is not a $0 shot — say so and ask.
        console.warn(`[AD budget] could not price the sound call "${tool.key}" — the AD will ask`, err);
        return null;
    }
}


/**
 * H-RUN-98 (live: makeIt4k → SeedVR2 · fal card said "no clear price yet" twice): a tool card's run (makeToolCard on an
 * Upscale / finishing / Matte / Grade card) is priced like the card's own Make it sends it — the card's engine (or the
 * call's `engine`), the card's settings + the call's, and the wired clip's REAL facts (clipSourceFacts) — through
 * THAT manifest's `costEstimator`. The line names engine · provider · length · W×H · price. null = no honest number.
 */
async function resolveAndPriceToolCard(args: Record<string, unknown>): Promise<JobEstimate | null> {
    try {
        if (args.checkOnly === true) return { usd: 0, quote: null };
        const { getToolCardRunDeps } = await import('@/components/vpb/ltx/muybridge-handle');
        const deps = getToolCardRunDeps();
        const cardId = String(args.cardId ?? '').trim();
        const node = deps?.getNodes().find((n) => n.id === cardId);
        if (!deps || !node) return null;
        if (node.data?.pending) return { usd: 0, quote: null }; // a kept, already-paid job — checking it is free
        // AD-CHANGE-IT: a Change it card is priced by THE decider its own card + Make it use (run-modifier changeCardCell).
        const change = await import('./ad-change-card');
        const ctool = await change.changeToolOf(node);
        if (ctool) {
            const p = (node.data?.toolParams ?? {}) as Record<string, unknown>;
            const rm = await import('@/components/vpb/run-modifier');
            const seconds = await rm.changeCardSeconds(node.data as Record<string, unknown> | undefined); // the clip's real length (LTX-FIX)
            let c = await rm.changeCardCell(ctool.key, p, seconds);
            if ('error' in c) return null;
            // TAKE SHAPE FIT (owner GO 2026-12-10): the Go-ahead promises the take's FINAL pixels (cropped to the shot) —
            // the SAME words as the card's Size row (changeSizeLabel), so the promise = the saved take.
            const src = await rm.changeCardSourceSize(node.data as Record<string, unknown> | undefined);
            // change-it-polish-3: a take under the engine's height floor is SENT scaled up (video-cell sourceSendUp) — priced
            // and sized on the SENT copy (live 2026-12-10 the Go-ahead priced Kling on the 624-px take), said in words.
            const up = src ? (await import('@/components/vpb/ltx/video-cell')).sourceSendUp(c.run.manifestId, src) : null;
            if (up) c = await rm.changeCardCell(ctool.key, p, seconds, undefined, up);
            if ('error' in c || c.usd == null) return null;
            const made = rm.changeMadeSize(c, up ?? src);
            const sizeText = up && src ? rm.changeSentUpWords(c.words, up, src, made) : made ? rm.changeSizeLabel(made, src) : c.sizeText;
            const quote: JobQuote = { usd: c.usd, engine: c.words, seconds: seconds != null ? Math.round(seconds * 10) / 10 : null, sizeText,
                ...(seconds == null ? { lengthNote: 'the clip\'s length could not be read — priced at the engine\'s 5 s default' } : {}) };
            return { usd: c.usd, quote, engine: c.words, cellId: c.pick };
        }
        // G6: the engine the run WILL use — a named engine (name or id) matched like the run matches it.
        const pick = (await import('./ad-tool-card-picks')).engineToRun(node, args.engine);
        if (!pick) return null;
        const { manifestId, modelId } = pick;
        const [{ getProviderById }, { gridCellByMenuId, GRID }, fc] = await Promise.all([
            import('@/lib/studio-bridge/registry'), import('@/lib/studio-bridge/grid'), import('@/components/vpb/ltx/finishing-card-run'),
        ]);
        const manifest = getProviderById(manifestId);
        if (!manifest?.costEstimator) return null;
        const key = fc.findFinishingInputKey(deps.getNodes(), deps.getEdges(), cardId, deps.clipKeyOfNode);
        const facts = key ? await fc.clipSourceFacts(key, {}) : {};
        const settings: Record<string, unknown> = { ...((node.data?.settings as Record<string, unknown>) ?? {}), ...((args.settings as Record<string, unknown>) ?? {}), ...facts, model: modelId };
        // rehearsal 4: a Size given by one side (720p = height 720) → the other from the clip's real shape, so the card
        // prices the size the director chose (the SAME fill writeToolCardPicks puts on the card), never the default.
        const [sw, sh, w1, h1] = [Number(facts.sourceWidth), Number(facts.sourceHeight), Number(settings.width), Number(settings.height)];
        const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
        if (sw > 0 && sh > 0 && (w1 > 0) !== (h1 > 0)) { if (h1 > 0) settings.width = even(h1 * sw / sh); else settings.height = even(w1 * sh / sw); }
        // G9: no Size picked → the size the run WILL send (the card's own default), so the price is for that output.
        if (!(Number(settings.width) > 0 && Number(settings.height) > 0)) {
            const { finishingSpecForNodeType } = await import('@/components/vpb/finishing-cards');
            const spec = finishingSpecForNodeType(node.type);
            const size = spec ? await fc.defaultSizeFor(spec, facts, { manifestId, modelId }) : undefined;
            if (size) { settings.width = size.w; settings.height = size.h; if (size.target) settings.upscaleTarget = size.target; }
        }
        const est = manifest.costEstimator({ type: 'video', capability: 'video-to-video', prompt: '', ...(facts.durationSec ? { duration: facts.durationSec } : {}), providerOptions: settings } as never);
        const usd = Number(est?.min ?? est?.max);
        if (!Number.isFinite(usd) || (usd <= 0 && !manifest.local)) return null;
        const cell = gridCellByMenuId(`${manifestId}|${modelId}`);
        const row = cell ? GRID.find((r) => r.cells.includes(cell))?.name : undefined;
        const engine = `${row ?? manifest.name} · ${cell?.door.doorName ?? manifest.organization}`;
        const w = Number(settings.width), h = Number(settings.height);
        const out = est?.sizeText ?? (w > 0 && h > 0 ? `${w}×${h}` : null); // the maker's real output size when it knows it
        // SOURCE-SIZE TRUTH: real pixels both sides — the clip's MEASURED size → what the engine makes ("1472 × 624 → 2548 × 1080").
        const quote: JobQuote = { usd, engine, seconds: facts.durationSec != null ? Math.round(facts.durationSec * 10) / 10 : null,
            sizeText: out && sw > 0 && sh > 0 ? `${sw} × ${sh} → ${out.replace('×', ' × ')}` : out,
            ...(facts.durationSec == null ? { lengthNote: 'the clip\'s length could not be read — priced at the engine\'s 5 s default' } : {}) };
        return { usd, quote, engine, cellId: `${manifestId}|${modelId}` };
    } catch (err) {
        console.warn('[AD budget] could not price the tool card run — the AD will ask', err);
        return null;
    }
}

/** Job 2: a location's World Labs world (buildLocationSet3D, the Bible card's "Build the world"). The published
 *  price of one world (WORLDLABS_USD_PER_WORLD); finishing a saved build is free (same job → no second charge). */
async function priceLocationSet(args: Record<string, unknown>): Promise<number> {
    const { WORLDLABS_USD_PER_WORLD } = await import('@/lib/studio-bridge/manifests/world-labs');
    if (args.rebuild === true) return WORLDLABS_USD_PER_WORLD;
    const a = await import('@/components/coverage/location-set-actions');
    const { setCanResumeFree } = await import('@/lib/coverage/location-set');
    let set;
    // An unknown location is refused by the tool itself (plain words); price it as a fresh world, never as free.
    try { set = a.readLocationSet(a.locationIdOf(args.location)).set; } catch { return WORLDLABS_USD_PER_WORLD; }
    return setCanResumeFree(set) || set?.status === 'building' ? 0 : WORLDLABS_USD_PER_WORLD;
}

/**
 * MONEY-GRID: per-token TEXT runs (the only place a single price can't be known before). The range comes from
 * the model the task's TIER resolves to for the user's keys (getModelPlan — or the brain they picked), its
 * per-token rates (llmPricing), the input read (~4 characters a token) and the call's own output cap:
 * lo = input + 500 output tokens, hi = input + the cap. usd = hi, so the gate never under-counts.
 * Input unknown before the run → null (the gate asks "no clear price yet", the only place that may stay).
 */
const TEXT_RUNS: Record<string, { task: import('@/lib/llm/llmTypes').AITask; maxOut: number; inputChars: (args: Record<string, unknown>) => Promise<number | null> }> = {
    // film-spell-check route: maxTokens 6000; the text = the SAME script runFilmCheck sends (filmCheckScript).
    runFilmCheck: { task: 'film-spell-check', maxOut: 6000, inputChars: async () => (await (await import('./ad-script-tools')).filmCheckScript()).text.length },
    // extract-document route: maxTokens 8000; prose import sends the text it was given.
    ingestDocument: { task: 'document-extractor', maxOut: 8000, inputChars: async (a) => (typeof a.text === 'string' ? a.text.length : null) },
};

/** H-RT-10/11: AI text jobs → the task their route sends (one door: the route names the task, the Bridge picks). */
const TEXT_TASKS: Record<string, import('@/lib/llm/llmTypes').AITask> = {
    runFilmCheck: 'film-spell-check', ingestDocument: 'document-extractor',
    generateConcepts: 'story-writer', // /api/generate (generateConceptsFromProject) → task 'story-writer' + the picked brain
};
const PROVIDER_WORDS: Record<string, string> = {
    openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google', openrouter: 'OpenRouter', fal: 'fal.ai', ollama: 'your computer (Ollama)',
};

/**
 * H-RT-10/11: the writer that WILL answer a text task, as the card's "engine · provider". The run sends the brain the
 * director picked (getSelectedBrain) and the task; the writer door (llmClient resolveManifestLLM) takes that brain on its
 * own key, else the same model through fal.ai / OpenRouter, else Auto = the task's tier on the keys (getModelPlan).
 */
export async function textWriter(task: import('@/lib/llm/llmTypes').AITask): Promise<{ model: string; words: string } | null> {
    const [{ getModelPlan, MODEL_LABELS, resolveModelForTask, getKeyForProvider }, { getLLMKeyBag, getSelectedBrain }] = await Promise.all([
        import('@/lib/llm/model-tiers'), import('@/lib/llm/llm-keys-client'),
    ]);
    const keys = getLLMKeyBag();
    const brain = getSelectedBrain();
    const label = (m: string) => MODEL_LABELS[m] ?? m;
    if (brain) {
        const i = brain.indexOf(':');
        const p = (i < 0 ? brain : brain.slice(0, i)) as import('@/lib/llm/llmTypes').LLMProvider;
        const m = i < 0 ? undefined : brain.slice(i + 1);
        if (p in PROVIDER_WORDS) {
            if (getKeyForProvider(keys, p)) { const model = m || resolveModelForTask(p, task); return { model, words: `${label(model)} · ${PROVIDER_WORDS[p]}` }; }
            if (m) {
                const door = (['fal', 'openrouter'] as const).find((d) => d !== p && getKeyForProvider(keys, d));
                return { model: m, words: `${label(m)} · ${door ? PROVIDER_WORDS[door] : `no ${PROVIDER_WORDS[p]}, fal.ai or OpenRouter key — it will not run`}` };
            }
        }
    }
    const row = getModelPlan(keys).find((r) => r.task === task);
    return row ? { model: row.model, words: `${row.modelLabel} · ${PROVIDER_WORDS[row.provider] ?? row.provider}` } : null;
}

/** L-5: who the script read (/api/technical-script) will ask — techModelPick, the route's own pick. */
export async function scriptReader(): Promise<{ model: string; words: string } | null> {
    const [{ techModelPick }, { MODEL_LABELS }, { getLLMKeyBag, getSelectedBrain }] = await Promise.all([
        import('@/lib/technical-script/server'), import('@/lib/llm/model-tiers'), import('@/lib/llm/llm-keys-client'),
    ]);
    const pick = techModelPick(getLLMKeyBag(), getSelectedBrain() ?? undefined);
    if (!pick) return null;
    const p = pick.providerId.replace(/-llm$/, '');
    return { model: pick.model, words: `${MODEL_LABELS[pick.model] ?? pick.model} · ${PROVIDER_WORDS[p] ?? p}` };
}

/** H-RT-26: who the continuity route (/api/continuity-check) will ask — the picked brain's provider first, its
 *  'continuity-eye' model; no key for it → the task's Auto row. Same order as the route's `seers` sort. */
async function continuityLooker(): Promise<{ model: string; words: string } | null> {
    const [{ resolveModelForTask, getKeyForProvider, MODEL_LABELS }, { getLLMKeyBag, getSelectedBrain }] = await Promise.all([
        import('@/lib/llm/model-tiers'), import('@/lib/llm/llm-keys-client'),
    ]);
    const p = getSelectedBrain()?.split(':')[0] as import('@/lib/llm/llmTypes').LLMProvider | undefined;
    if (p && p in PROVIDER_WORDS && getKeyForProvider(getLLMKeyBag(), p)) {
        const model = resolveModelForTask(p, 'continuity-eye');
        return { model, words: `${MODEL_LABELS[model] ?? model} · ${PROVIDER_WORDS[p]}` };
    }
    return textWriter('continuity-eye');
}

async function textRunQuote(key: string, args: Record<string, unknown>): Promise<JobQuote | null> {
    try {
        const run = TEXT_RUNS[key];
        const chars = await run.inputChars(args);
        if (chars == null) return null;
        const { getLLMPricing } = await import('@/lib/llm/llmPricing');
        const writer = await textWriter(run.task);
        const p = writer ? getLLMPricing(writer.model) : null;
        if (!writer || !p) return null;
        const inTok = Math.ceil(chars / 4);
        const lo = (inTok * p.input + 500 * p.output) / 1e6;
        const hi = (inTok * p.input + run.maxOut * p.output) / 1e6;
        // A text job has no picture size: noSize keeps "exact size shown after the first take" off its card (H-RT-10).
        return { usd: hi, sizeText: null, noSize: true, seconds: null, range: { lo, hi }, engine: writer.words };
    } catch (err) {
        console.warn(`[AD budget] could not range the text run "${key}" — the AD will ask`, err);
        return null;
    }
}

/**
 * Price ONE costly call end to end: resolve the shot's real engine when the tool
 * makes video or a picture (async), then estimate. This is the async door
 * `evaluateBudget` uses — `estimateADToolCost` stays sync for callers that
 * already hold a context.
 */
export async function estimateADToolCostAsync(
    tool: ADTool,
    args: Record<string, unknown>,
): Promise<number | null> {
    return (await estimateADJobAsync(tool, args)).usd;
}

/**
 * The price of ONE costly call PLUS the real size + length behind it (#55), when known.
 * `estimateADToolCostAsync` is this, price only. Same rules: unknown → usd null → the gate asks.
 */
export async function estimateADJobAsync(
    tool: ADTool,
    args: Record<string, unknown>,
): Promise<JobEstimate> {
    const bare = (usd: number | null): JobEstimate => ({ usd, quote: null });
    // TOOLS-AD5: a call the tool itself says is free (runs on this computer) is a $0 job.
    try {
        if (tool.freeCall?.(args)) return bare(0);
    } catch (err) {
        console.warn(`[AD budget] free-call check failed for "${tool.key}" — pricing it as usual`, err);
    }
    // makeSegment makes ANY shot — including a sound shot (voice / music / SFX). Price a sound
    // job through the audio table FIRST, so the live bug (AD made a 10 s ElevenLabs Music cue on
    // project d7c5dec3 → estimatedCost 0, and it said "no clear price yet" before running) is gone.
    if (tool.key === 'makeSegment') {
        const audio = await resolveAndPriceSound(tool, args);
        if (audio) return audio;
        // Not a sound shot → fall through to the video resolution below.
    }
    if (VIDEO_TOOLS.has(tool.key)) {
        // Could not resolve/price the shot's engine → unknown → the gate asks.
        return (await resolveAndPriceVideo(tool, args)) ?? bare(null);
    }
    if (SOUND_TOOLS.has(tool.key)) {
        return (await resolveAndPriceSound(tool, args)) ?? bare(null);
    }
    if (IMAGE_TOOLS.has(tool.key) || tool.key in PICTURE_TOOL_CAPS) {
        const est = await resolveAndPricePictureCell(tool, args);
        if (est?.usd == null) return { ...bare(null), ...(est?.engine ? { engine: est.engine, engineModel: est.engineModel, cellId: est.cellId } : {}), ...(est?.noRun ? { noRun: est.noRun } : {}) };
        return { usd: estimateADToolCost(tool, args, { imageCostUsd: est.usd }), quote: est.quote, engine: est.engine, engineModel: est.engineModel, cellId: est.cellId };
    }
    if (tool.key === 'buildLocationSet3D') return bare(await priceLocationSet(args));
    // S24: voice preview / line reads — the grid's Eleven v3 (fal) price for the EXACT words sent; a stop (no voice) = noRun.
    if (tool.key === 'previewVoice' || tool.key === 'makeLineRead' || tool.key === 'makeSceneReads') return (await import('./ad-voice-tools')).lineReadEstimate(tool.key, args);
    // Cloud GPU (owner 2026-11-14): THE pick the rent runs × RunPod's live rate × hours; unreadable market → refusal.
    if (tool.key === 'rentCloudGpu' || tool.key === 'extendCloudGpu') return (await import('./ad-cloud-gpu-tools')).gpuAskEstimate(tool.key, args);
    if (tool.key === 'makeToolCard') {
        // ad-approval-loop-2: `cardIds` = several cards behind ONE Go-ahead card — each card priced by its own run, summed;
        // one line per card. Any card with no honest number → no number at all (the gate asks "no clear price yet").
        const { cardIdsOf, oneCardArgs } = await import('./ad-muybridge-tools');
        const ids = cardIdsOf(args);
        if (!ids.length) return (await resolveAndPriceToolCard(args)) ?? bare(null);
        const each = await Promise.all(ids.map((id) => resolveAndPriceToolCard(oneCardArgs(args, id))));
        const lines = ids.map((id, i) => `${i + 1}. card ${id}: ${each[i]?.quote ? quoteLine(each[i]!.quote!) : each[i]?.usd === 0 ? 'no charge' : 'no clear price yet'}`).join('\n');
        if (each.some((e) => e?.usd == null)) return { ...bare(null), lines };
        return { usd: each.reduce((n, e) => n + e!.usd!, 0), quote: null, engine: [...new Set(each.map((e) => e!.engine).filter(Boolean))].join(', '), lines };
    }
    // Finish the film: the plan's ONE total — each step's engine's own estimate for each shot's real size + length, summed.
    if (tool.key === 'finishFilm') {
        const e = await (await import('./ad-finish-film-tool')).finishFilmEstimate(args).catch((err) => { console.warn('[AD budget] could not price Finish the film — the AD will ask', err); return null; });
        return e ? { usd: e.usd, quote: null, engine: e.engine, lines: e.lines } : bare(null);
    }
    // makeIt4k bills nothing itself: an LTX take re-renders on the director's GPU, any other shot gets an Upscale card
    // whose own run (makeToolCard) is priced on ITS card. $0 here is the truth, never "no clear price yet".
    if (tool.key === 'makeIt4k') return { usd: 0, quote: null, engine: 'no charge — it adds an Upscale card (its run is priced on its own card) or re-renders on your GPU' };
    // LTX GPU tools run on the director's rented GPU: $0 per job (the rental's own time row comes later).
    if (tool.key === 'runGpuTool') return { usd: 0, quote: null, engine: 'your GPU time' };
    if (tool.key in TEXT_RUNS) {
        const q = await textRunQuote(tool.key, args);
        if (q) return { usd: q.usd, quote: q, engine: q.engine };
    }
    if (tool.key === 'bibleStatus' || tool.key === 'lookAtPicture' || tool.key === 'lookAtTimelineFrame' || tool.key === 'sendToolCardToTimeline') { // rehearsal 5 G3: a Matte / Merge-over send's own look
        // H-RT-26: only its PAID lookAtAll reaches the gate (paidWhen). The card names who will look the way the
        // continuity route picks: the picked brain's provider (on its key) with the 'continuity-eye' tier model, else Auto.
        const w = await continuityLooker().catch((e) => { console.warn('[AD budget] could not name the continuity looker', e); return null; });
        return { usd: NO_PRICE, quote: null, ...(w ? { engine: w.words, engineModel: w.model } : {}) };
    }
    if (tool.key === 'readScriptAgain' || tool.key === 'rereadScene') {
        // L-5 (live 2026-11-23: the card said "Engine: not known", the read ran Claude Opus 5.5 via fal): the card names
        // the engine through THE read's own pick (technical-script/server techModelPick) on the same keys + brain run.ts sends.
        const w = await scriptReader().catch((e) => { console.warn('[AD budget] could not name the script reader', e); return null; });
        return { usd: estimateADToolCost(tool, args), quote: null, ...(w ? { engine: w.words, engineModel: w.model } : {}) };
    }
    if (tool.key in TEXT_TASKS) {
        // No price before the run (concepts: the input is built server-side) — the card still names the writer (H-RT-11).
        const w = await textWriter(TEXT_TASKS[tool.key]).catch((e) => { console.warn(`[AD budget] could not name the writer for "${tool.key}"`, e); return null; });
        return { usd: estimateADToolCost(tool, args), quote: null, ...(w ? { engine: w.words, engineModel: w.model } : {}) };
    }
    if (tool.key === 'composeShotPicture') {
        if (cutOutCount(args) === 0) return bare(0); // no Cut out = free
        const cost = await resolveAndPriceRemoveBackground();
        if (cost == null) return bare(null);
        return bare(estimateADToolCost(tool, args, { imageCostUsd: cost }));
    }
    return bare(estimateADToolCost(tool, args));
}

/**
 * Read what a project has already spent this cap window, in USD — from the
 * ONE usage ledger (never a private tally). A read failure returns null so
 * the caller can ASK instead of assuming "$0 spent" on a stale cap.
 *
 * @param projectId  the project (x-project-id identity); null → 0 spent
 * @param entry      the project's cap line (supplies capSince)
 */
export async function readProjectSpend(
    projectId: string | null | undefined,
    entry: ADBudgetEntry,
): Promise<number | null> {
    const id = String(projectId || '').trim();
    if (!id) return 0; // no project → nothing can be attributed to it
    try {
        const events = await loadUsageEvents({ throwOnError: true });
        return sumProjectSpend(events, id, entry.capSince);
    } catch (err) {
        // Loud: a failed usage read must not read as "$0 spent".
        console.warn('[AD budget] usage read failed — the AD will ask', err);
        // ...and to the Bell: an unreadable ledger silently reads as "$0 spent",
        // which is the exact way a cap gets blown. Make it visible.
        bell(
            'AD budget: could not read your usage ledger — the AD will ask first',
            'warning',
            `project=${id} · ${err instanceof Error ? err.message : String(err)}`,
            'ad-budget',
        );
        return null;
    }
}

/**
 * Ask-first tools that spend NOTHING: they are 'costly' because they CHANGE the project, not because
 * they cost money (rename = a store write; importScreenplay = a file read on our own server;
 * landTreatment = files text the AD already wrote; reportBug = sends the director's words + screen
 * picture OUTSIDE the app, to the Story Town team — REPORTS-C). The gate skips the money question for these and
 * asks the plain yes/no — and NEVER lets a budget pre-approve them (a $0 "fits" would run them
 * without the director's yes). Live 2026-10-26: "Rename it" asked "This has no clear price yet".
 */
export const NO_SPEND_ASK_FIRST: ReadonlySet<string> = new Set(['renameProject', 'importScreenplay', 'landTreatment', 'reportBug', 'storyboardQuickPiece', 'ingestVisualBible', 'setApproval']); // ingestVisualBible: H-RUN-65 (free look book showed a "no clear price" pay card)

/**
 * Decide what the gate does for one costly call. Pure w.r.t. the estimate and
 * the cap (never mutates anything — spend comes from the ledger, above).
 *
 * @param spentUsd  what the project already spent this window; null = the
 *                  ledger could not be read → treat as a would-cross (ASK).
 */
export function budgetVerdict(
    _tool: ADTool,
    _args: Record<string, unknown>,
    entry: ADBudgetEntry,
    estimateUsd: number | null,
    spentUsd: number | null,
    quote: JobQuote | null = null,
): BudgetVerdict {
    const capUsd = entry.capUsd;
    // #55: a single job over $3 asks first (size, length, price, the cheaper size) — in every mode.
    const bigJob = isBigJob(estimateUsd);
    const big = {
        quote,
        bigJob,
        bigPrompt: bigJob ? (quote ? bigJobAsk(quote) : bigPriceAsk(estimateUsd as number)) : '',
    };
    // NO-PRICES lock (owner 2026-11-11): the cap cards carry no amounts — "This would pass your project spending limit".
    const capAsk = `This would pass your project spending limit — go ahead anyway? Change it in ${BUDGET_PLACE}.`;

    // No cap → today's behavior exactly; the lines still carry a shape the UI can ignore.
    if (capUsd == null) {
        return {
            kind: 'none',
            estimateUsd,
            capUsd: null,
            remainingUsd: null,
            spentUsd: 0,
            withinLine: '',
            overPrompt: '',
            ...big,
        };
    }

    // Ledger unreadable, or unknown estimate → ASK; never auto-spend blind.
    if (spentUsd == null || estimateUsd == null) {
        const why = estimateUsd == null
            ? 'This has no clear price yet'
            : 'I could not read your usage ledger';
        return {
            kind: 'over',
            estimateUsd,
            capUsd,
            remainingUsd: null,
            spentUsd: spentUsd ?? 0,
            withinLine: '',
            overPrompt: `${why}, so I can't tell whether it fits your project spending limit — go ahead anyway? Change it in ${BUDGET_PLACE}.`,
            ...big,
        };
    }

    const remaining = Math.max(0, capUsd - spentUsd);

    // LTX-9: a $0 job can't pass a limit (your GPU's time is billed per hour, not per job) — even when already over it.
    const fits = estimateUsd === 0 || spentUsd + estimateUsd <= capUsd;
    if (fits) {
        return {
            kind: 'fits',
            estimateUsd,
            capUsd,
            remainingUsd: remaining,
            spentUsd,
            withinLine: 'Within your project spending limit',
            overPrompt: '',
            ...big,
        };
    }

    return {
        kind: 'over',
        estimateUsd,
        capUsd,
        remainingUsd: remaining,
        spentUsd,
        withinLine: '',
        overPrompt: quote ? `${capAsk} (${quoteLine(quote)})` : capAsk,
        ...big,
    };
}

/**
 * Convenience: read the current project's cap line AND its live spend, then
 * decide — the whole gate in one async call. `projectId` null → no cap.
 */
export async function evaluateBudget(
    tool: ADTool,
    args: Record<string, unknown>,
    projectId: string | null,
): Promise<BudgetVerdict> {
    const entry = budgetFor(projectId);
    const { usd: estimateUsd, quote, cellId, refusal, noRun, engine, mustClick, card, lines } = await estimateADJobAsync(tool, args);
    const spentUsd = entry.capUsd == null ? 0 : await readProjectSpend(projectId, entry);
    const verdict = budgetVerdict(tool, args, entry, estimateUsd, spentUsd, quote);
    return { ...verdict, ...(cellId ? { cellId } : {}), ...(refusal ? { refusal } : {}), ...(noRun ? { noRun } : {}), ...(engine ? { engine } : {}), ...(mustClick ? { mustClick } : {}), ...(card ? { card } : {}), ...(lines ? { lines } : {}) };
}
