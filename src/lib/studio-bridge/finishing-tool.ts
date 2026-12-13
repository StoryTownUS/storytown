/* ═══════════════════════════════════════════════════════════════
   finishing-tool.ts — THE one door a Tool card / the AD calls to run a finishing
   job on an existing clip (TOOLS-C1, 2026-11-07, "Grid tie-in"; review fix
   2026-11-07, lost-paid-job: `runFinishingTool` used to throw a pending async job
   away even though fal had already billed it. Fixed per the app-wide lost-clip
   contract (see MAP.md "Lost paid clip fix") — a pending job is now RETURNED, never
   discarded, and `resumeFinishingTool` picks it back up through the SAME resume
   door `run-bridge-job.ts`'s `pollBridgeJobOnce` serves.).

   runFinishingTool({ job, modelId, door, inputMediaKey, settings }) resolves the
   EXACT grid cell named by {door, modelId} (never swaps engine — house law "identity
   by id"), sends the clip through runBridgeJob() (submit+poll for an async manifest,
   one-shot otherwise), and files the result in the Bin via putMediaToBin — the SAME
   chokepoint every other generated medium uses. No card keeps a copy of this logic.

   Jobs with a real door today: 'video-matte' (Bria Video BG Removal / VEED on fal,
   wireVerified:false — Axon proves each with one ≤$0.40 run). TOOLS-C2 (2026-11-07) added
   real doors for 'refine' (Topaz Upscale Video Generative/Starlight), 'decompress' (LTX 2.3
   Quality Decompression) and 'clean-plate' (Bria Video Eraser, mask-based) — all fal,
   wireVerified:false, same clip-in/clip-out shape, no new sender. 'hdr' is still a Job NAME
   ONLY (capability-map.ts) for the Tool pickers to read later — FINISHING_JOB_CAPABILITY below
   has no entry for it yet, so calling this for it throws loudly rather than silently no-op'ing.

   CLIENT-SAFE: no Node-only imports at module scope — bin-media/media-store/
   providerStore are all dynamic imports (mirrors bin-media.ts's own
   project-store dynamic import, for the same reason: avoid pulling Node/IDB-only
   code into a server bundle that merely imports this file's TYPES).
   BYOK: providerKeys come from the user's own key bag (providerStore), never
   process.env, never logged (house law 1).
   ═══════════════════════════════════════════════════════════════ */

import type { Capability, VideoCapability, VideoGenerationRequest } from './types';
import { CAPABILITY_CATEGORY } from './types';
import type { GridJob, GridCell } from './grid';
import { gridCellByMenuId } from './grid';
import { getProviderById } from './registry';
import { CAPABILITY_TO_JOB } from '../menu-models-builder';
import { runGate } from './key-access';
import { runBridgeJob, pollBridgeJobOnce } from './run-bridge-job';
import { LTX_GPU_TOOLS, gpuToolInputs, type LtxGpuTool, type GpuOutputSize } from '../ltx-gpu-tools';

/** Which Capability a finishing Job dispatches as, for the jobs that HAVE a single real
 *  capability. Grows one entry per job as it gets rows (see header). A job with NO entry here
 *  (today: 'grade') is resolved per-CELL instead — see `resolveWireCapability` below. */
const FINISHING_JOB_CAPABILITY: Partial<Record<GridJob, VideoCapability>> = {
    'video-matte': 'video-matte',
    // TOOLS-C2 (2026-11-07): the 3 jobs that were names-only now have real fal doors.
    'refine': 'refine',
    'decompress': 'decompress',
    'clean-plate': 'clean-plate',
    // TOOLS-H8 (2026-11-08) review fix: 'upscale-video' is NOT wired here any more — per
    // types.ts's own doc comment, it is a MODEL-level ability tag only (SeedVR2/FlashVSR/Bria
    // Video Upscaling all declare it on `ModelSpec.capabilities`, never on the manifest's
    // top-level `capabilities: ['video-to-video']`). Sending 'upscale-video' itself on the wire
    // is wrong (it isn't a real VideoCapability any manifest's requestTransformer expects), and
    // gating `canRun('upscale-video', ...)` against manifest-level capabilities finds ZERO
    // manifests (that was the exact "No engine in the app can do this yet" bug for a proven
    // SeedVR2 run). It now resolves per-cell via `resolveWireCapability`/`PER_CELL_CAPABILITY_JOBS`
    // below, same as 'grade'.
    // TOOLS-C3 (2026-11-07): 'colorize' is single-capability (LTX-2.3 Colorization + Topaz
    // Colorize Video both carry capability 'colorize') — safe to wire here. 'grade' is NOT
    // wired here on purpose: it spans THREE different capabilities (hdr-look, color-correction,
    // color-grade) across mixed media (pictures + video) — no single VideoCapability can name
    // it for every cell. See `resolveWireCapability` (TOOLS-C3 review fix) for how 'grade' picks
    // its capability from the PICKED cell instead.
    'colorize': 'colorize',
};

/** TOOLS-C3 review fix: for an ability TAG that is never itself sent on the wire (`color-grade`
 *  only exists so `toolEngines`/the Grade card can find a video-edit model under job 'grade'),
 *  this names the model's REAL capability to send instead. `hdr-look` has no entry — it IS its
 *  own real wire capability, sent as-is. Grows one entry per future tag-only ability. */
const ABILITY_TAG_WIRE_CAPABILITY: Partial<Record<Capability, VideoCapability>> = {
    'color-grade': 'video-to-video',
    // TOOLS-H8 (2026-11-08): 'upscale-video' is a MODEL-level ability tag (see
    // FINISHING_JOB_CAPABILITY's comment above) — its real wire capability is whatever the
    // manifest actually sends (today always 'video-to-video' for SeedVR2/FlashVSR/Bria Video
    // Upscaling; a future upscaler with a different manifest-level capability still resolves
    // correctly because the check below reads the MANIFEST's own capabilities, not a hardcoded
    // assumption).
    'upscale-video': 'video-to-video',
};

/** TOOLS-C3 review fix: resolves the capability to dispatch for a job that has NO single entry
 *  in `FINISHING_JOB_CAPABILITY` (today: only 'grade') from the PICKED cell's own declared
 *  `abilities` (the model's maker-docs capabilities, `GridCell.abilities` — see grid.ts/TOOLS-G2a).
 *  Picks the ability whose `CAPABILITY_TO_JOB` is this job AND whose `CAPABILITY_CATEGORY` is
 *  'video' (the Grade card is clip-only — `color-correction`, pictures-only, never matches here).
 *  `hdr-look` is sent as-is (a real wire capability); `color-grade` is an ability TAG ONLY — never
 *  sent — so it's translated through `ABILITY_TAG_WIRE_CAPABILITY` to the model's REAL capability
 *  (`video-to-video`), and that real capability must ALSO be present on the cell's own `abilities`
 *  or this throws loudly rather than guessing a capability the model never declared. No match at
 *  all (cell has no video-grade ability) → throws loudly, naming the door/model — never a silent
 *  fallback to "whatever the door's wide capability list says". */
/** rehearsal 3 G5 (2026-11-28): the ONE "can a tool card run this cell" check. The card's engine list (tool-engines
 *  `toolEngines`) greys exactly what `runFinishingTool` would refuse — live bug: a router-only row with no Bridge
 *  manifest was listed "Ready" and the run refused it (the old Topaz router rows, removed 2026-12-08 — one door).
 *  Fal's Topaz video upscale runs on the card as Topaz Precision / Topaz Creative (their own manifests). null = runs. */
export function cardCannotRun(job: GridJob, cell: GridCell): string | null {
    if (!FINISHING_JOB_CAPABILITY[job] && !PER_CELL_CAPABILITY_JOBS.includes(job)) return null; // not a card job
    try { resolveWireCapability(job, cell); return null; } catch (e) { return e instanceof Error ? e.message : String(e); }
}

/** The card jobs a your-GPU recipe runs as an ENGINE (owner 2026-12-08, FINISH vs UPSCALE "one row per job"): Upscale
 *  (x2 / x4 / Tiled Fusion), Matte (Alpha-Gen) and Refine Details — same recipe check + inputs as the clip menu's GPU run. */
const GPU_CARD_JOBS: ReadonlySet<GridJob> = new Set<GridJob>(['upscale-video', 'video-matte', 'refine']);

/** ONE-DOOR (owner 2026-12-08): a your-GPU Upscale engine. Its LTX_GPU_TOOLS row says whether it may run (smoke passed)
 *  and what it needs (gpuToolInputs); the GPU door is asked for the recipe's OWN capability (its manifest.json, read
 *  into the comfyui door's models as `capability:<x>`) and runs the recipe by id. Plain reasons, never a fake door. */
function gpuUpscaleRecipe(cell: GridCell): { tool: LtxGpuTool; capability: VideoCapability } {
    const name = cell.menuModel?.name ?? cell.doorModelId;
    const tool = Object.values(LTX_GPU_TOOLS).find((t) => t?.recipe === cell.doorModelId);
    if (!tool) throw new Error(`${name} has no live recipe on your GPU in StoryTown — pick another engine.`);
    if (!tool.ready) throw new Error(`${name} is not cleared to run yet: ${tool.reason ?? 'its GPU test has not passed'}.`);
    const feature = getProviderById('comfyui')?.models.find((m) => m.id === cell.doorModelId)?.supportedFeatures
        ?.find((f) => f.startsWith('capability:'));
    if (!feature) throw new Error(`Your GPU's recipe list has not been read yet, so ${name} can't be sent — connect your GPU (Settings → Keys), then try again.`);
    return { tool, capability: feature.slice('capability:'.length) as VideoCapability };
}

/** The recipe inputs the Upscale card sends to a your-GPU engine — the SAME numbers the clip menu's GPU run sends
 *  (gpuToolInputs): x2 = 2× the clip; Tiled Fusion = FullHD / 4K / 8K by the card's picked short edge. */
export function gpuUpscaleOptions(cell: GridCell, settings: Record<string, unknown>, prompt: string): Record<string, unknown> {
    const { tool } = gpuUpscaleRecipe(cell);
    const w = Number(settings.sourceWidth), h = Number(settings.sourceHeight);
    if (!(w > 0 && h > 0)) throw new Error('the clip\'s size could not be read, so your GPU can\'t be told what to make — nothing was sent.');
    if (tool.fromDraft && !prompt) throw new Error('this engine re-runs an LTX take with its own words — type the words the take was made with in the card\'s Prompt. Nothing was sent.');
    const short = Math.min(Number(settings.width), Number(settings.height));
    const outputSize: GpuOutputSize | undefined = short > 0 ? (short > 2160 ? '8K' : short > 1080 ? '4K' : 'FullHD') : undefined;
    const seed = typeof settings.seed === 'number' ? settings.seed : undefined;
    return { comfyRecipeId: cell.doorModelId, recipeInputs: gpuToolInputs(tool, { width: w, height: h }, { words: prompt, outputSize, seed }) };
}

function resolveWireCapability(job: GridJob, cell: GridCell): VideoCapability {
    if (!getProviderById(cell.door.manifestId)) {
        throw new Error(`${cell.menuModel?.name ?? cell.doorModelId} on ${cell.door.doorName} is not connected to the tool cards in StoryTown yet — pick another engine.`);
    }
    if (cell.door.manifestId === 'comfyui' && GPU_CARD_JOBS.has(job)) return gpuUpscaleRecipe(cell).capability;
    const direct = FINISHING_JOB_CAPABILITY[job];
    if (direct) return direct;

    // `cell.abilities` is only set when the MODEL narrows the door's capability list (see
    // GridCell.abilities doc, grid.ts). Absent = "the model can do everything the manifest
    // lists" (same doc) — so fall back to the door's own wide `capabilities` list, never an
    // empty list, or every model-agnostic door (LTX HDR, Topaz, …) would wrongly throw "no
    // video capability wired" even though its (single) capability is exactly this job's.
    const manifestCapabilities = getProviderById(cell.door.manifestId)?.capabilities ?? [];
    const abilities = cell.abilities ?? manifestCapabilities;
    const candidates = abilities.filter(a => CAPABILITY_TO_JOB[a] === job && CAPABILITY_CATEGORY[a] === 'video');
    for (const ability of candidates) {
        const tagTarget = ABILITY_TAG_WIRE_CAPABILITY[ability];
        if (!tagTarget) return ability as VideoCapability; // a real wire capability (e.g. hdr-look) — send as-is
        // TOOLS-H8 review fix: the real wire capability (e.g. 'video-to-video') is checked
        // against BOTH the model's own narrowed abilities (the 'grade' case — a model that
        // narrows still redeclares its full real capability alongside the tag, e.g.
        // ['video-to-video', 'color-grade']) AND the manifest's top-level capabilities (the
        // 'upscale-video' case — SeedVR2/FlashVSR/Bria narrow their model abilities to
        // ['upscale-video', ...] ONLY, never redeclaring 'video-to-video' there; the manifest's
        // own wide `capabilities: ['video-to-video']` is where that real capability actually
        // lives). Either source proving the manifest genuinely sends that capability is enough —
        // never invent one neither source names.
        if (abilities.includes(tagTarget) || manifestCapabilities.includes(tagTarget)) return tagTarget;
        throw new Error(`"${cell.door.manifestId}|${cell.doorModelId}" declares the "${ability}" ability tag for job "${job}" but not its real "${tagTarget}" capability — refusing to guess.`);
    }
    throw new Error(`"${cell.door.manifestId}|${cell.doorModelId}" has no video capability wired for job "${job}" (abilities: ${abilities.join(', ') || 'none'}).`);
}

export interface RunFinishingToolArgs {
    /** The grid Job this call is for (e.g. 'video-matte'). */
    job: GridJob;
    /** The door's doorModelId (the GridCell's `doorModelId` — the exact id the door sends). */
    modelId: string;
    /** The door's manifestId (the GridCell's `door.manifestId`, e.g. 'fal-bria-video-matte'). */
    door: string;
    /** media-store key of the source clip to run the job on. */
    inputMediaKey: string;
    /** Passed straight through to the manifest as providerOptions — never reinterpreted here. */
    settings?: Record<string, unknown>;
    /** TOOLS-H12b: called ONCE, right after the job is SUBMITTED — before the internal poll loop
     *  even takes its first look. Lets the caller (a Tool card's run function) write `pending`
     *  onto durable card data THE MOMENT the paid job exists, instead of only when this whole
     *  call eventually returns (which can be up to 10 minutes later, long enough for a page
     *  change/reload to lose it — see MAP.md "TOOLS-H12b"). Forwarded straight from
     *  `runBridgeJob`'s `onSubmitted`, mapped to this module's own `RunFinishingToolPending`
     *  shape (`resumeToken = pollToken`) so a card only ever deals with ONE pending shape. */
    onPending?: (p: RunFinishingToolPending) => void;
}

/** Lost-paid-job fix: a job fal already billed that our poll loop (or the server's own
 *  deadline) gave up on. NOT an error — the caller must persist this and resume with
 *  `resumeFinishingTool`, never resubmit (that would double-bill the same clip). */
export interface RunFinishingToolPending {
    jobId: string;
    /** Opaque resume handle — this IS `runBridgeJob`'s `pollToken`, renamed here only to
     *  describe its role to a finishing-tool caller; never parse/decode it, just hand it back. */
    resumeToken: unknown;
    message: string;
}

export interface RunFinishingToolResult {
    /** media-store key the result was filed under (new asset — the source clip is untouched).
     *  Absent ONLY when `pending` is set — nothing has been filed yet. */
    mediaKey?: string;
    /** What the manifest actually billed for this run (null only if a manifest truly reports none,
     *  or while still `pending`). */
    priceQuoted: number | null;
    /** Set instead of `mediaKey` when the job outlived our poll loop but is already submitted and
     *  billed. Resume with `resumeFinishingTool(args, result.pending)` — never throw this away. */
    pending?: RunFinishingToolPending;
    /** SHIP R-11: an HDR result's 16-bit EXR frame zip, filed in the Bin beside the preview (the take). */
    exrKey?: string;
    /** LTX Alpha Gen: the grayscale matte, filed in the Bin beside the cut-out (the take) as `<mediaKey>:matte`. */
    matteKey?: string;
    /** Your GPU: the settings that ran + the words that reached the model (the comfyui result's metadata.madeWith). */
    madeWith?: import('@/lib/maker-readback').MadeWith;
}

/** Jobs with NO single `FINISHING_JOB_CAPABILITY` entry that are STILL wired — their capability
 *  is resolved per-cell by `resolveWireCapability` instead. A job in neither this list nor
 *  `FINISHING_JOB_CAPABILITY` (e.g. 'hdr', still a Job NAME ONLY — capability-map.ts) has no
 *  finishing door at all and must fail BEFORE even looking up a grid cell. */
const PER_CELL_CAPABILITY_JOBS: GridJob[] = ['grade', 'upscale-video'];

/**
 * AISDK-2 (owner 2026-11-08): per-manifest flag for routing the fal finishing door
 * (video-matte / refine / decompress / clean-plate / colorize / grade) through the Vercel AI
 * SDK sender instead of this file's native `runBridgeJob` path. Default OFF, per the house
 * stop rule ("flagged, proven before ON") — and it STAYS off, because there is today no AI SDK
 * sender for it to flip to:
 *
 * Every finishing job dispatched here is `type: 'video'` with a `sourceVideo` (an EXISTING
 * clip going back out edited) — genuine video-to-video. `@ai-sdk/fal`'s `FalVideoModel`
 * (node_modules/@ai-sdk/fal/dist/index.js, `FalVideoModel.getArgs`) only ever sets an `image`
 * field on the wire body (`options.image.type === 'url' | 'file'` → `image_url`) — there is no
 * `video`/`sourceVideo` input anywhere in its request shape, and ai7's
 * `experimental_startVideo` options type mirrors that (prompt + optional `image`, nothing else).
 * The package can start a video from TEXT or an IMAGE seed, never edit a video that already
 * exists. So none of today's finishing jobs are a call the AI SDK can carry — this is not a
 * "not wired yet" gap, it is a real capability hole in `@ai-sdk/fal@3.0.77`.
 *
 * Per house law ("never a silent fallback at runtime — loud error"): if this is ever flipped
 * true before a real aisdk-finishing sender exists, `runFinishingTool` throws immediately
 * naming the exact reason, rather than silently keeping the native path (which would make the
 * flag a lie) or silently trying a call that would reject the clip. Axon flips this only after
 * writing a real sender AND proving one run — see MAP.md "AISDK-2 finishing door" section.
 */
export let AISDK_FINISHING_ENABLED = false;

/** Test-only escape hatch — same pattern as fal-minimax-h3-max's `__setAisdkT2vEnabledForTest`
 *  (a `let` export can't be assigned from outside its module). Flipping this true in a test
 *  must hit the loud guard below, never a silent no-op — that IS the behaviour under test. */
export function __setAisdkFinishingEnabledForTest(v: boolean): void {
    AISDK_FINISHING_ENABLED = v;
}

/** Resolves EXACTLY the grid cell named by {door, modelId} — same `manifestId|modelId` key the
 *  rest of the bridge uses (grid.ts gridCellByMenuId). No fallback/best-match: a miss is a loud
 *  error, never a silent swap to "whatever's cheapest". Shared by run + resume so both dispatch
 *  through the identical identity check. Capability resolution (single-entry jobs vs. per-cell
 *  jobs like 'grade') happens AFTER this, in `resolveWireCapability` — the cell must exist first
 *  so a per-cell job can read the model's own `abilities`. */
function resolveFinishingCell(args: Pick<RunFinishingToolArgs, 'job' | 'modelId' | 'door'>): GridCell {
    if (!FINISHING_JOB_CAPABILITY[args.job] && !PER_CELL_CAPABILITY_JOBS.includes(args.job)) {
        throw new Error(`"${args.job}" has no finishing door yet — it is a name only (capability-map.ts), not wired to a manifest.`);
    }
    const menuId = `${args.door}|${args.modelId}`;
    const cell = gridCellByMenuId(menuId);
    if (!cell) throw new Error(`No grid row for "${menuId}" (job "${args.job}"). Check the door/modelId.`);
    if (!cell.jobs.includes(args.job)) {
        throw new Error(`"${menuId}" does not do "${args.job}" (it does: ${cell.jobs.join(', ') || 'nothing'}).`);
    }
    return cell;
}

async function providerKeyBag(): Promise<Record<string, string | undefined>> {
    const { getProviderConfig } = await import('@/lib/providerStore');
    return getProviderConfig() as unknown as Record<string, string | undefined>;
}

/** Shared tail: turns a DONE bridge-job result into a filed Bin asset. One copy — both
 *  `runFinishingTool`'s own-poll-landed path and `resumeFinishingTool`'s resumed-poll-landed
 *  path call this, never a second copy of the download/putMediaToBin logic. */
async function fileFinishingResult(
    result: Record<string, unknown>,
    args: Pick<RunFinishingToolArgs, 'job' | 'modelId' | 'door' | 'settings'>,
    cell: GridCell,
): Promise<RunFinishingToolResult> {
    const outUrl = (result.cdnUrl ?? result.outputUrl ?? result.url) as string | undefined;
    if (!outUrl) throw new Error(`"${cell.door.manifestId}" returned no output for "${args.job}".`);

    const outRes = await fetch(outUrl);
    if (!outRes.ok) throw new Error(`Could not download the finished clip (HTTP ${outRes.status}).`);
    const outBlob = await outRes.blob();

    const { putMediaToBin } = await import('@/lib/bin-media');
    const mediaKey = `finishing:${args.job}:${args.modelId}:${Date.now()}`;
    // SHIP R-11: an HDR answer = a playable preview (the take, below) + a 16-bit EXR frame zip. The zip is kept
    // first as its own durable Bin file (same split as the GPU's SDR to HDR: preview = take, EXR zip beside it);
    // a failed download is loud and nothing is filed (the finished job is kept for a no-charge retry).
    const exrZipUrl = (result.metadata as { exrZipUrl?: string } | undefined)?.exrZipUrl;
    let exrKey: string | undefined;
    if (exrZipUrl) {
        const zr = await fetch(exrZipUrl);
        if (!zr.ok) throw new Error(`Could not download the 16-bit EXR frames (HTTP ${zr.status}).`);
        const zip = new Blob([await zr.blob()], { type: 'application/zip' });
        exrKey = `${mediaKey}:exr`;
        await putMediaToBin(zip, {
            mediaKey: exrKey,
            type: 'gen',
            label: `${args.job} (${cell.door.doorName}) — 16-bit EXR frames (zip)`,
            lineage: { modifier: args.job, recipe: { tool: 'runFinishingTool', params: { job: args.job, modelId: args.modelId, door: args.door, previewKey: mediaKey }, engine: cell.door.manifestId, timestamp: Date.now() } },
        });
    }
    // ltx-alpha-gen-api (owner 2026-11-27): LTX Alpha Gen answers TWO frame-matched files — the cut-out (the take,
    // ProRes 4444 alpha) and its grayscale matte, kept as its own durable Bin file `<key>:matte`. Same split as the
    // EXR zip above: a failed download is loud and nothing is filed (the finished job stays for a no-charge retry).
    const matteUrl = (result.metadata as { matteUrl?: string } | undefined)?.matteUrl;
    let matteKey: string | undefined;
    if (matteUrl) {
        const mr = await fetch(matteUrl);
        if (!mr.ok) throw new Error(`Could not download the grayscale matte (HTTP ${mr.status}).`);
        matteKey = `${mediaKey}:matte`;
        await putMediaToBin(new Blob([await mr.blob()], { type: 'video/mp4' }), {
            mediaKey: matteKey,
            type: 'gen',
            label: `${args.job} (${cell.door.doorName}) — grayscale matte (white = kept)`,
            lineage: { modifier: args.job, recipe: { tool: 'runFinishingTool', params: { job: args.job, modelId: args.modelId, door: args.door, cutoutKey: mediaKey }, engine: cell.door.manifestId, timestamp: Date.now() } },
        });
    }
    await putMediaToBin(outBlob, {
        mediaKey,
        type: 'gen',
        label: `${args.job} (${cell.door.doorName})`,
        lineage: {
            modifier: args.job,
            recipe: {
                tool: 'runFinishingTool',
                params: { job: args.job, modelId: args.modelId, door: args.door, settings: args.settings ?? {} },
                engine: cell.door.manifestId,
                timestamp: Date.now(),
            },
        },
    });

    const priceQuoted = typeof result.cost === 'number' ? result.cost : cell.price;
    return { mediaKey, priceQuoted, ...(exrKey ? { exrKey } : {}), ...(matteKey ? { matteKey } : {}) };
}

/** TOOLS-H9 Job 2: a `resumeToken` carrying an ALREADY-DONE provider result whose filing
 *  (download/putMediaToBin) failed — never a real pollToken, so `resumeFinishingTool` must
 *  retry ONLY `fileFinishingResult`, never call the provider/poll door again (that job is
 *  finished and billed; there is nothing left to check). Tagged so it is never confused with
 *  a real opaque pollToken string. */
interface FiledResultToken {
    __tools_h9_filed_result: true;
    result: Record<string, unknown>;
}
function isFiledResultToken(v: unknown): v is FiledResultToken {
    return typeof v === 'object' && v !== null && (v as Record<string, unknown>).__tools_h9_filed_result === true;
}

/** TOOLS-H14: a card whose saved `pending` already has the OLD (pre-TOOLS-H13) broken shape —
 *  a filed-result token wrapping a still-running `{done:false}` poll body, saved back when a
 *  re-check of a running job was mistaken for a finished one. That body carries no usable output
 *  AND no real provider job id (the bug never kept one), so the real job can never be found again
 *  — "Check again" is a false promise forever. `resumeFinishingTool` must catch this BEFORE
 *  calling `filingResultOrPending` (whose own `done===false` guard is a defensive last resort,
 *  never the detection point a user-facing message comes from). A real TOOLS-H9 Job 2 token
 *  (filing failed on an ACTUALLY done job) always carries a real output url or a real
 *  jobId/generationId, so this never misfires on it. */
export class FinishingJobLinkLostError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'FinishingJobLinkLostError';
    }
}

/** TOOLS-H14: tags the defensive "caller bug" throw below so a caller can tell it apart from a
 *  real provider/network failure and NEVER show its code words ("done:false", "caller bug") on
 *  screen — map it to a plain line + an automatic error report instead. Reaching this in
 *  production means the broken-token guard above missed a case; never trust its message as
 *  user-facing. */
export class FinishingToolBugError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'FinishingToolBugError';
    }
}

function isBrokenFiledResultToken(token: FiledResultToken, fallbackJobId: string): boolean {
    const r = token.result;
    const hasOutput = !!(r.cdnUrl ?? r.outputUrl ?? r.url);
    const hasJobId = !!((r.generationId as string | undefined) || (r.jobId as string | undefined) || fallbackJobId);
    return r.done === false || (!hasOutput && !hasJobId);
}

/** Shared tail for the DONE branch of both `runFinishingTool` and `resumeFinishingTool`:
 *  files the result, and if filing itself throws, converts that into `{pending}` instead of
 *  letting it escape — see Job 2 fix note at both call sites. The job is ALREADY billed by
 *  this point, so this is the one place that must never turn "couldn't file it" into "the
 *  job never happened". */
async function filingResultOrPending(
    result: Record<string, unknown>,
    args: Pick<RunFinishingToolArgs, 'job' | 'modelId' | 'door' | 'settings'>,
    cell: GridCell,
    fallbackJobId?: string,
): Promise<RunFinishingToolResult> {
    // TOOLS-H13 guard: a result that isn't actually DONE must never be wrapped as a
    // filed-result token (that would tell a future resume "just retry filing, no second
    // provider call" on a job that is still cooking). Caller must have already excluded
    // this case (checked `result.done !== true`) before calling here — this is a defensive
    // belt-and-suspenders throw, never a silent fallthrough.
    if (result.done === false) {
        throw new FinishingToolBugError('filingResultOrPending: called with an unfinished result (done:false) — caller bug.');
    }
    try {
        return await fileFinishingResult(result, args, cell);
    } catch (e) {
        // TOOLS-H13: a filed-result token must always keep the REAL jobId — fall back to
        // the caller's own pending jobId (never '', which `resumeFinishingTool` cannot resume).
        const jobId = (result.generationId as string | undefined) ?? (result.jobId as string | undefined) ?? fallbackJobId ?? '';
        return {
            priceQuoted: null,
            pending: {
                jobId,
                resumeToken: { __tools_h9_filed_result: true, result } satisfies FiledResultToken,
                message: `"${args.job}" finished but could not be filed (${e instanceof Error ? e.message : String(e)}) — it is still saved, press Check again.`,
            },
        };
    }
}

/** THE single door — see header. Never swaps the model/door asked for. On a job that outlives
 *  our poll loop, returns `{pending}` instead of throwing — fal already billed it, so the clip
 *  is never discarded. Resume with `resumeFinishingTool`. */
/** H-RUN-85/98: job ids already written to the usage list (this browser) — a finished job is written EXACTLY once,
 *  whichever door saw it finish (the run's own poll, the card's resume, the AD's check, a reload). */
const RECORDED_KEY = 'st:finishing-recorded-jobs';
function recordedJobs(): string[] {
    try { return JSON.parse(globalThis.localStorage?.getItem(RECORDED_KEY) ?? '[]') as string[]; } catch { return []; }
}

/** The finished job → ONE row in the browser's usage list (the AD budget + Settings → Usage read it). Uses the
 *  server's `_usage`; when a finished body carries none (an old resume token, a filed-result retry), the row is
 *  built from the job's own cost + the cell, never skipped. Loud in the console on failure. Exported for the test. */
export async function recordFinishedJob(data: Record<string, unknown>, jobId?: string, cell?: Pick<GridCell, 'doorModelId' | 'door'>): Promise<void> {
    const id = String(data.generationId || jobId || data.jobId || ''); // the maker's own id first: the same for run, resume and a filed retry
    try {
        if (id && recordedJobs().includes(id)) return;
        const f = await import('@/lib/fetchAI');
        if (data._usage) f.recordUsageFromResponse(data);
        else {
            (await import('@/lib/usageStore')).recordUsageEvent({
                channel: 'video', task: 'video-to-video', provider: cell?.door.manifestId ?? String(data.provider ?? 'unknown'),
                model: cell?.doorModelId ?? (data.metadata as { model?: string } | undefined)?.model,
                latencyMs: 0, estimatedCost: typeof data.cost === 'number' ? data.cost : 0, success: true,
                ...(id ? { generationId: id } : {}),
            });
        }
        if (id) globalThis.localStorage?.setItem(RECORDED_KEY, JSON.stringify([...recordedJobs(), id].slice(-200)));
    } catch (err) {
        console.warn('[finishing-tool] could not write the finished job to the usage list', err);
    }
}

export async function runFinishingTool(args: RunFinishingToolArgs): Promise<RunFinishingToolResult> {
    const cell = resolveFinishingCell(args);
    const capability = resolveWireCapability(args.job, cell);

    // AISDK-2: loud guard, never a silent fallback — see AISDK_FINISHING_ENABLED's doc above.
    if (AISDK_FINISHING_ENABLED) {
        throw new Error(
            'AISDK_FINISHING_ENABLED is on but no AI SDK finishing sender exists: @ai-sdk/fal\'s ' +
            'FalVideoModel has no video-to-video input (only text/image→video) — it cannot carry ' +
            `"${args.job}" (a video-to-video job). Flip this flag back off; see finishing-tool.ts.`,
        );
    }

    const providerKeys = await providerKeyBag();
    // TOOLS-H8 (2026-11-08): the capability-wide `canRun` gate is GONE — it matched against
    // manifest-level `capabilities` only, so a picked model whose "upscale-video" ability lives
    // ONLY at the model level (never the manifest's top-level list) found ZERO manifests and
    // refused "No engine in the app can do this yet" even for a proven SeedVR2 cell. The ONE
    // per-cell run gate the shot run already uses (`runGate`, GRID-HONEST) answers the real
    // question for THIS exact {door, modelId} pick instead: a cell that can't run here is refused,
    // honestly worded (`gate.reason`); a keyed cell runs, proven or not yet test-run (picked = runs).
    const { browserTruthContextNow } = await import('./browser-truth');
    const ctx = await browserTruthContextNow();
    const gate = runGate(cell.door.manifestId, cell.doorModelId, ctx);
    if (!gate.allowed) throw new Error(gate.reason);

    const { getMedia } = await import('@/lib/media-store');
    const sourceBlob = await getMedia(args.inputMediaKey);
    if (!sourceBlob) throw new Error(`Finishing tool: no media stored under "${args.inputMediaKey}".`);
    const sourceVideo = await blobToDataUrl(sourceBlob);

    // S3-13 (owner ship bar 2026-11-13): the card's Prompt IS the request prompt — the prompt-guided engines
    // (LTX Detailer, LTX HDR, Bria prompt eraser…) read `req.prompt`, never providerOptions.
    const prompt = typeof args.settings?.prompt === 'string' ? args.settings.prompt.trim() : '';
    const request: VideoGenerationRequest = {
        type: 'video',
        capability,
        prompt,
        sourceVideo,
        providerOptions: cell.door.manifestId === 'comfyui' && GPU_CARD_JOBS.has(args.job)
            ? { ...args.settings, ...gpuUpscaleOptions(cell, args.settings ?? {}, prompt) }
            : args.settings,
    };

    const result = await runBridgeJob({ request, providerKeys, preferredProvider: cell.door.manifestId }, {
        onSubmitted: args.onPending
            ? (p) => args.onPending!({ jobId: p.jobId, resumeToken: p.pollToken, message: p.message })
            : undefined,
    });
    // VIDEO-GRID ledger: a finished paid job is written to the browser's usage list too (the AD budget reads it) —
    // live 2026-11-11 a 15-min SeedVR2 4K run left no row there. Exactly once: here or on its resume, never both.
    if (!result.pending) await recordFinishedJob(result, result.jobId as string | undefined, cell);
    if (result.pending) {
        // Lost-paid-job fix: fal already submitted (and billed) this job — hand the resume
        // handle back instead of throwing it away. Never resubmit on a retry.
        return {
            priceQuoted: null,
            pending: {
                jobId: (result.jobId as string | undefined) ?? '',
                resumeToken: result.pollToken,
                message: (result.message as string | undefined) || `"${args.job}" is still being made — it is already submitted and billed. Resume it, don't retry.`,
            },
        };
    }
    // TOOLS-H9 Job 2 fix: the maker's job IS done (fal already billed it) — `result` is a
    // real DONE GenerationResult-ish body at this point, never a "still running" shape. Any
    // throw from here on (no usable cdnUrl, a download blip, a putMediaToBin failure) is OUR
    // filing step failing, NOT the maker failing the job, so it must NEVER be allowed to
    // propagate and drop the billed job on the floor (that was exactly this card's bug — a
    // completed, billed fal job vanished with no pending state, so "Make it again" submitted
    // a SECOND paid run). Wrap it in the SAME "never discard a paid job" contract
    // `resumeFinishingCard`'s catch already applies — carry the already-done `result` itself
    // as the resume token (never a pollToken: the provider job is finished, there is nothing
    // left to poll) so `resumeFinishingTool` can retry ONLY the filing step, no second bill.
    return withMadeWith(await filingResultOrPending(result, args, cell, (result.jobId as string | undefined)), result);
}

/** The GPU's read-back (settings that ran + words sent) rides on the result, for the card's record. */
function withMadeWith(r: RunFinishingToolResult, raw: unknown): RunFinishingToolResult {
    const mw = (raw as { metadata?: { madeWith?: RunFinishingToolResult['madeWith'] } } | undefined)?.metadata?.madeWith;
    return mw && !r.pending ? { ...r, madeWith: mw } : r;
}

/** Resumes a job `runFinishingTool` previously reported as `pending` — polls the SAME job via
 *  the same run-bridge-job resume path (`pollBridgeJobOnce`, the one `mode:'poll'` door every
 *  other resumable Bridge caller uses) and files the result through the SAME `fileFinishingResult`
 *  helper `runFinishingTool` uses — no copy of the filing logic. Still pending → returns another
 *  `{pending}` (never throws for "not done yet"); done → files into the Bin exactly once. */
export async function resumeFinishingTool(
    args: Pick<RunFinishingToolArgs, 'job' | 'modelId' | 'door' | 'settings'>,
    pending: RunFinishingToolPending,
): Promise<RunFinishingToolResult> {
    const cell = resolveFinishingCell(args);

    // TOOLS-H9 Job 2: the job already finished and billed — ONLY filing failed last time.
    // There is nothing to poll (the provider is done); retry filing on the SAME result,
    // never a second provider check, let alone a second submit.
    if (isFiledResultToken(pending.resumeToken)) {
        // TOOLS-H14: a token saved by the OLD (pre-H13) bug wraps a still-running `{done:false}`
        // body with no real job id — the actual provider job is unrecoverable. Say so plainly
        // and let the caller clear `pending` (no more "Check again" on a link that is gone for
        // good) instead of calling filing, which would otherwise hit the defensive throw below
        // and leak code words to the screen.
        if (isBrokenFiledResultToken(pending.resumeToken, pending.jobId)) {
            throw new FinishingJobLinkLostError(
                'The link to this job was lost by an old bug (now fixed). Nothing more will be charged — make it again.',
            );
        }
        // A filed-result retry: the job finished earlier — its row is written once (a no-op if it already was).
        await recordFinishedJob(pending.resumeToken.result, pending.jobId, cell);
        return withMadeWith(await filingResultOrPending(pending.resumeToken.result, args, cell, pending.jobId), pending.resumeToken.result);
    }

    const providerKeys = await providerKeyBag();

    // BRIDGE (t_98e415b6): `pollBridgeJobOnce` throws `BridgeJobFailedError` when the MAKER
    // reports the job terminally failed, and a plain `Error` for every other failure (network,
    // 5xx, auth — "couldn't check right now"). This call is intentionally NOT wrapped in a
    // try/catch here: both error kinds must pass through to the caller UNCHANGED, never
    // re-wrapped into a generic Error, so a Tool card can tell "the job is dead, stop polling"
    // (BridgeJobFailedError) apart from "keep this pending job, try again later" (plain Error).
    const result = await pollBridgeJobOnce(pending.resumeToken as string, providerKeys);
    if (result.pending) {
        return {
            priceQuoted: null,
            pending: {
                jobId: (result.jobId as string | undefined) ?? pending.jobId,
                resumeToken: result.pollToken ?? pending.resumeToken,
                message: (result.message as string | undefined) || pending.message,
            },
        };
    }
    // TOOLS-H13: the route's `mode:'poll'` leg answers a STILL-RUNNING job with
    // `{ done: false }` (no `pending` field at all — see app/api/studio-bridge/route.ts
    // ~line 122). The check above only catches `result.pending`, so without this guard
    // `{done:false}` fell straight through to `filingResultOrPending` as if the job had
    // finished — which then wrapped `{done:false}` as a "filed result" token with `jobId:''`,
    // OVERWRITING the real pollToken/jobId. The job becomes permanently unresumable (every
    // future "Check again" just re-files the same empty `{done:false}` body forever) even
    // though the maker is still actually working on it. Never call filing here — hand back
    // the EXACT SAME pending the caller already had, unchanged, so the real token survives.
    if (result.done !== true) {
        return { priceQuoted: null, pending };
    }
    await recordFinishedJob(result, pending.jobId || (result.jobId as string | undefined), cell);
    // TOOLS-H9 Job 2 fix: same contract as runFinishingTool's DONE branch above — a filing
    // throw here must never drop an already-billed job either.
    return withMadeWith(await filingResultOrPending(result, args, cell, pending.jobId), result);
}

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('Could not read the source clip.'));
        reader.readAsDataURL(blob);
    });
}
