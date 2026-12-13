/* ═══════════════════════════════════════════════════════════════
   Run Modifier — the single entry point for executing a tool.

   Contract (Step 2 of DIRECTIVE_MODIFIER_RUN.md):
     runModifier(tool, input, params)  →  Promise<ModifierResult>

   Dispatches on tool.runState:
     'client'  →  local handler (Crop, zero credits)
     'byok'    →  studio-bridge, BYOK key ONLY
     'shaper'  →  throws (not a run tool — shapes the prompt)
     'soon'    →  throws (engine not wired yet)

   HARD RULE ① — BYOK INVARIANT:
     The 'byok' path passes ONLY the user's key from providerStore.
     If the user has no key for the required provider, runModifier
     throws MissingModifierKeyError with the provider name and
     signup URL. It NEVER falls back to an env/server key.
     This is enforced here at the dispatcher, not assumed downstream.

   HARD RULE ② — NO SILENT RE-SPEND:
     runModifier is called only on explicit user action (Run button).
     It is never auto-fired on wire, hover, or drag.

   Spec: SPEC_MUYBRIDGE_CARD_STRUCTURE.md §3a/§8
   ═══════════════════════════════════════════════════════════════ */

import { TOOL_BY_KEY, type ToolDef } from './tool-manifest';
import { runWorkflow } from '@/lib/ai/comfyui-client';
import { splitEnginePick } from './tool-engine-picks';
import { takeFit, takeFitWords } from '@/lib/shape-fit';
import { observedMade } from '@/lib/studio-bridge/pixel-table';
import { cardGpuEngines, type ChangeCardKey } from '@/lib/clip-tools';

// ─── Helpers ───

/**
 * Build a full-frame white mask (data URL) the same pixel size as the source image.
 * White = "edit this region", so a full-white mask tells the inpaint engine to
 * reimagine the WHOLE image per the instruction (the describe-only protocol).
 */
async function makeFullFrameMask(imageDataUrl: string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || img.width || 1024;
            canvas.height = img.naturalHeight || img.height || 1024;
            const ctx = canvas.getContext('2d');
            if (!ctx) { reject(new Error('Could not create mask canvas.')); return; }
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/png'));
        };
        img.onerror = () => reject(new Error('Could not load image to build mask.'));
        img.src = imageDataUrl;
    });
}

// ─── Types ───

/** What the modifier receives as input. */
export interface ModifierInput {
    /** URL(s) of the source image(s) — data URI, blob URL, or HTTP. */
    imageUrl: string;
    /** The source asset's mediaKey — for Bin lineage. */
    sourceMediaKey: string;
    /** The source BinAsset.id — for lineage.sourceAssetId. */
    sourceAssetId?: string;
    /** The source card's shotRowId — for Bin grouping. */
    shotRowId?: string;
    /** Card type for context (still vs clip). */
    cardType?: 'still' | 'clip';
    /** Story Bible pictures the prompt's "@Sal" names (set by runModifier via lib/bible-mentions). */
    references?: Array<{ type: string; label: string; dataUrl: string }>;
}

/** What the modifier produces. */
export interface ModifierResult {
    /** One or more output images (Coverage fans multiple). */
    outputs: ModifierOutput[];
    /** Execution provenance — who/what/when. */
    provenance: ModifierProvenance;
}

export interface ModifierOutput {
    /** The result image as a data URL or blob URL. */
    imageUrl: string;
    /** The result image as base64 (when available from the engine). */
    imageBase64?: string;
}

export interface ModifierProvenance {
    /** Which tool ran. */
    toolKey: string;
    /** Resolved params at execution time. */
    params: Record<string, unknown>;
    /** Which engine handled the run ('client' or a provider ID). */
    engine: string;
    /** The source asset's mediaKey — traces back to the input. */
    sourceMediaKey: string;
    /** Estimated cost in USD (0 for client tools). */
    cost: number;
    /** Timestamp of the run. */
    timestamp: number;
}

// ─── Errors ───

/**
 * Thrown when a BYOK tool requires a key the user hasn't set.
 * The UI should surface this as a clear "add your key" prompt.
 * This is HARD RULE ① — no env fallback, no silent substitution.
 */
export class MissingModifierKeyError extends Error {
    public readonly providerName: string;
    public readonly signupUrl: string;

    constructor(providerName: string, signupUrl: string) {
        super(
            `${providerName} requires an API key. ` +
            `Add it in Settings before running this tool.`
        );
        this.name = 'MissingModifierKeyError';
        this.providerName = providerName;
        this.signupUrl = signupUrl;
    }
}

/**
 * Thrown when a tool with runState 'shaper' or 'soon' is passed to runModifier.
 * Shapers don't have a standalone run — they shape the prompt.
 * Soon tools are stubs waiting for their engine to be wired.
 */
export class NotARunToolError extends Error {
    constructor(toolKey: string, runState: string) {
        const reason = runState === 'shaper'
            ? 'is a prompt shaper (it shapes the generation prompt, not a standalone run)'
            : 'is not wired yet (engine coming soon)';
        super(`Tool "${toolKey}" ${reason}. It cannot be run directly.`);
        this.name = 'NotARunToolError';
    }
}

// ─── Tool → Provider mapping ───

/**
 * Maps a byok tool key to the provider it needs.
 * Each entry = { providerId, envVar, clientField, signupUrl }.
 * This is the CAPABILITY_MAP the directive references.
 *
 * Filled in as engines are wired (Steps 4-5).
 * Crop is absent — it's 'client', not 'byok'.
 */
interface ProviderMapping {
    providerId: string;
    envVar: string;
    clientField: string;
    signupUrl: string;
}

const TOOL_PROVIDER_MAP: Record<string, ProviderMapping> = {
    // ── Bridge-routed tools (edit, recreate, upscale) need no single-key gate ──
    // They send ALL keys via providerKeys: getProviderConfig() and let route() pick.
    // Add an entry here ONLY for a tool that can't go through the bridge yet.
};

// ─── The Dispatcher ───

/**
 * Run a modifier tool.
 *
 * Dispatches on tool.runState:
 * - 'client' → clientHandlers[tool.key](input, params)
 * - 'byok'   → resolves the user's BYOK key (no env fallback),
 *              then calls the engine via studio-bridge
 * - 'shaper' → throws NotARunToolError
 * - 'soon'   → throws NotARunToolError
 *
 * BYOK INVARIANT enforced here: if the user has no key for the
 * required provider, we throw MissingModifierKeyError immediately.
 * We never fall through to process.env or any server-side secret.
 */
export async function runModifier(
    tool: ToolDef,
    input: ModifierInput,
    params: Record<string, unknown>,
): Promise<ModifierResult> {
    // ── Gate: reject non-run tools immediately ──
    if (tool.runState === 'shaper' || tool.runState === 'soon') {
        throw new NotARunToolError(tool.key, tool.runState);
    }

    const t0 = Date.now();

    // "@Sal" in the card's words → the Story Bible entry (lib/bible-mentions — the ONE resolver, the AD's
    // words included): the words get the entry's current name + look, its saved picture rides as a
    // reference (tools that take one use input.references). A name that names nothing → a loud warning.
    if (typeof params.prompt === 'string' && params.prompt.includes('@')) {
        const [{ mentionReferenceImages }, { appToast }] = await Promise.all([import('@/lib/bible-mentions'), import('@/hooks/use-app-toast')]);
        // The card's saved picks (by id — Edit / Perf Reimagine save them as params.mentions) win over names.
        const m = await mentionReferenceImages(params.prompt, Array.isArray(params.mentions) ? params.mentions as import('@/lib/bible-mentions').MentionLink[] : undefined);
        for (const w of m.warnings) appToast.warning(w, 'muybridge');
        params = { ...params, prompt: m.words };
        if (m.refs.length) input = { ...input, references: m.refs.map(({ type, label, dataUrl }) => ({ type, label, dataUrl })) };
    }

    // ── CLIENT path: local handler, zero credits ──
    if (tool.runState === 'client') {
        const handler = CLIENT_HANDLERS[tool.key];
        if (!handler) {
            throw new Error(
                `No client handler registered for tool "${tool.key}". ` +
                `Register one in CLIENT_HANDLERS.`
            );
        }
        const outputs = await handler(input, params);
        return {
            outputs,
            provenance: {
                toolKey: tool.key,
                params,
                engine: 'client',
                sourceMediaKey: input.sourceMediaKey,
                cost: 0,
                timestamp: t0,
            },
        };
    }

    // ── BYOK path: user's key only, no env fallback ──
    if (tool.runState === 'byok') {
        // Check if the tool uses the legacy single-key mapping (TOOL_PROVIDER_MAP)
        // or the new bridge path (sends ALL keys, lets route() pick).
        const mapping = TOOL_PROVIDER_MAP[tool.key];
        const isBridgeRouted = BRIDGE_HANDLERS[tool.key] != null;

        if (isBridgeRouted) {
            // ── Bridge path: send ALL keys, let route() pick the provider ──
            const bridgeHandler = BRIDGE_HANDLERS[tool.key]!;
            const outputs = await bridgeHandler(input, params);
            return {
                outputs,
                provenance: {
                    toolKey: tool.key,
                    params,
                    engine: 'studio-bridge',  // bridge picked the provider
                    sourceMediaKey: input.sourceMediaKey,
                    cost: 0,  // cost comes from the bridge response if needed
                    timestamp: t0,
                },
            };
        }

        if (!mapping) {
            throw new Error(
                `Tool "${tool.key}" is marked 'byok' but has no provider mapping in TOOL_PROVIDER_MAP ` +
                `and no bridge handler in BRIDGE_HANDLERS. Wire it in run-modifier.ts before enabling it.`
            );
        }

        // HARD RULE ①: resolve the user's key from providerStore.
        // This reads localStorage directly — no env, no server, no fallback.
        const { getProviderConfig } = await import('@/lib/providerStore');
        const cfg = getProviderConfig();
        const userKey = (cfg as unknown as Record<string, string | undefined>)[mapping.clientField];

        if (!userKey || userKey.trim().length === 0) {
            throw new MissingModifierKeyError(
                mapping.providerId,
                mapping.signupUrl,
            );
        }

        // Dispatch to the legacy byok engine handler.
        const engineHandler = BYOK_HANDLERS[tool.key];
        if (!engineHandler) {
            throw new Error(
                `Tool "${tool.key}" is mapped to provider "${mapping.providerId}" ` +
                `but has no engine handler in BYOK_HANDLERS. Wire it in Steps 4-5.`
            );
        }
        const outputs = await engineHandler(input, params, userKey);
        return {
            outputs,
            provenance: {
                toolKey: tool.key,
                params,
                engine: mapping.providerId,
                sourceMediaKey: input.sourceMediaKey,
                cost: outputs.reduce((sum: number, o: ModifierOutput) => sum + ((o as unknown as Record<string, number>).cost ?? 0), 0),
                timestamp: t0,
            },
        };
    }

    // Should be unreachable — all runStates handled above.
    throw new Error(`Unknown runState "${tool.runState}" on tool "${tool.key}".`);
}

// ─── Handler registries ───

/**
 * Client-side handlers: tool.key → handler function.
 * Each handler takes the input + params and returns ModifierOutput[].
 * Crop is the first (and only current) client handler.
 * Wired in Step 3.
 */
type ClientHandler = (
    input: ModifierInput,
    params: Record<string, unknown>,
) => Promise<ModifierOutput[]>;

const CLIENT_HANDLERS: Record<string, ClientHandler> = {
    /**
     * Crop handler (client-side, zero credits).
     *
     * The actual pixel crop is done by the canvas in ReframeBody, which
     * produces a cropped data URL. This handler simply validates the
     * input exists and returns it as a ModifierOutput.
     *
     * The Bin write (slate name, lineage, putMediaToBin) is handled by
     * buildOnCropRun in MuybridgeNodeGraph.tsx — it owns the graph
     * context (edges, nodes, project) needed for source resolution.
     *
     * No API key needed. No env lookup. Zero credits.
     */
    crop: async (input: ModifierInput, _params: Record<string, unknown>): Promise<ModifierOutput[]> => {
        if (!input.imageUrl) {
            throw new Error('Crop requires an input image. Wire a still card to the modifier first.');
        }
        // The cropped data URL IS the output — canvas did the work.
        return [{ imageUrl: input.imageUrl }];
    },
};

/**
 * Bridge-routed handlers: tool.key → handler function.
 * These send ALL user keys via providerKeys and let the bridge pick.
 * No single-key gate — the bridge does the key check itself.
 * On MISSING_KEY response, throws MissingModifierKeyError.
 * Wired in Step 2 of HANDOFF_STUDIO_BRIDGE_WIRING.md.
 */
type BridgeHandler = (
    input: ModifierInput,
    params: Record<string, unknown>,
) => Promise<ModifierOutput[]>;

/** Helper: POST to /api/studio-bridge with all user keys. */
async function callStudioBridge(
    request: Record<string, unknown>,
    providerKeys: Record<string, unknown>,
    preferredProvider?: string,
): Promise<Record<string, unknown>> {
    const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
    const response = await fetch('/api/studio-bridge', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ request, providerKeys, preferredProvider }),
    });
    const data = await response.json();
    if (!response.ok) {
        // Bridge returned MISSING_KEY → surface as MissingModifierKeyError
        if (data.code === 'MISSING_KEY') {
            throw new MissingModifierKeyError(
                'an image provider (Google AI, fal, or OpenAI)',
                'https://aistudio.google.com/app/apikey',
            );
        }
        throw new Error(data.error || `Studio Bridge failed (${response.status}).`);
    }
    // Lost-clip fix follow-up (t_2185e90a, Hole #3): HTTP 200 {pending:true, ...} means
    // the job is still running and already billed — never a quiet "no output" result.
    if (data.pending) throw new Error(data.message as string);
    return data;
}

/**
 * Coverage shot = one camera setup. Pure → unit-checkable.
 * Carries BOTH a descriptive label (for the Google text-edit engine) and precise
 * camera coordinates (for the Qwen multi-angle engine):
 *   h = horizontal_angle (0 front, 90 right, 180 back, 270 left)
 *   v = vertical_angle   (-30 low, 0 eye, 60 high, 90 top-down)
 *   zoom                 (0 wide … 5 medium … 10 close-up)
 * Orbit is computed evenly across 360°; the others slice a fixed film-coverage list.
 */
export interface CoverageShot { label: string; h: number; v: number; zoom: number; }

export function coverageShots(preset: string, n: number): CoverageShot[] {
    const count = Math.max(2, Math.min(9, Math.round(n)));
    if (preset === 'Orbit 360°') {
        return Array.from({ length: count }, (_, i) => {
            const h = Math.round((i * 360) / count);
            return { label: `orbit ${h}° around the subject`, h, v: 0, zoom: 5 };
        });
    }
    const SETS: Record<string, CoverageShot[]> = {
        'Auto': [
            { label: 'wide establishing shot, front', h: 0, v: 0, zoom: 2 },
            { label: 'medium shot at eye level, front', h: 0, v: 0, zoom: 5 },
            { label: 'close-up, front', h: 0, v: 0, zoom: 9 },
            { label: 'three-quarter angle from the right', h: 45, v: 0, zoom: 5 },
            { label: 'low-angle hero shot', h: 0, v: -30, zoom: 4 },
            { label: 'high-angle shot', h: 0, v: 60, zoom: 4 },
            { label: 'right side profile', h: 90, v: 0, zoom: 5 },
            { label: 'left side profile', h: 270, v: 0, zoom: 5 },
            { label: 'rear view from behind', h: 180, v: 0, zoom: 6 },
        ],
        'Front-Back': [
            { label: 'front view at eye level', h: 0, v: 0, zoom: 5 },
            { label: 'rear view from directly behind', h: 180, v: 0, zoom: 6 },
            { label: 'right side profile', h: 90, v: 0, zoom: 5 },
            { label: 'left side profile', h: 270, v: 0, zoom: 5 },
            { label: 'front three-quarter angle', h: 45, v: 0, zoom: 5 },
            { label: 'back three-quarter angle', h: 135, v: 0, zoom: 5 },
            { label: 'low front angle', h: 0, v: -30, zoom: 4 },
            { label: 'high angle from behind', h: 180, v: 60, zoom: 4 },
            { label: 'tight front close-up', h: 0, v: 0, zoom: 9 },
        ],
        'Top-Down + Eye-Level': [
            { label: 'top-down birds-eye view', h: 0, v: 90, zoom: 3 },
            { label: 'eye-level medium shot', h: 0, v: 0, zoom: 5 },
            { label: 'high forty-five-degree angle', h: 0, v: 45, zoom: 4 },
            { label: 'low thirty-degree angle', h: 0, v: -30, zoom: 4 },
            { label: 'overhead three-quarter view', h: 45, v: 60, zoom: 3 },
            { label: 'eye-level close-up', h: 0, v: 0, zoom: 9 },
            { label: 'high-angle wide shot', h: 0, v: 60, zoom: 2 },
            { label: 'low-angle wide shot', h: 0, v: -30, zoom: 2 },
            { label: 'straight-down overhead', h: 0, v: 90, zoom: 2 },
        ],
    };
    const set = SETS[preset];
    if (!set) throw new Error(`Unknown coverage angle preset "${preset}".`); // no silent Auto fallback
    return set.slice(0, count);
}

/** Coverage engine. The user's EXPLICIT choice is authoritative — NO silent downgrade
 * (owner rule: work as designed or error, never quietly substitute). If they picked Qwen
 * without a fal key, the bridge errors loudly. Only 'auto' (no pick) defaults by key. */
export function resolveCoverageEngine(
    requested: unknown,
    keys: Record<string, string | undefined>,
): 'qwen' | 'google' {
    if (requested === 'qwen') return 'qwen';
    if (requested === 'google') return 'google';
    const hasFal = !!(keys.falKey && keys.falKey.trim());
    return hasFal ? 'qwen' : 'google'; // auto only
}

/** Coverage output resolution support per engine (owner: user picks, clamped per model). */
export const COVERAGE_RES_SUPPORT: Record<'qwen' | 'google', Array<'1K' | '2K' | '4K'>> = {
    qwen: ['1K', '2K'],          // Qwen multi-angle (fal) tops out ~2K
    google: ['1K', '2K', '4K'],  // Nano Banana honors imageConfig.imageSize up to 4K
};
export function clampCoverageRes(engine: 'qwen' | 'google', res: unknown): '1K' | '2K' | '4K' {
    const ok = COVERAGE_RES_SUPPORT[engine];
    const r = res as '1K' | '2K' | '4K';
    return ok.includes(r) ? r : ok[ok.length - 1]; // requested clamp (UI also hides unsupported)
}
const RES_LONG_EDGE: Record<'1K' | '2K' | '4K', number> = { '1K': 1024, '2K': 2048, '4K': 3840 };

/** Natural pixel size of an image URL/data-URI. Throws on failure (no silent default). */
function imageDimsFromUrl(url: string): Promise<{ w: number; h: number }> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => reject(new Error('Could not read the source image size.'));
        img.src = url;
    });
}

/* ── Route helper for the video/audio tools that ride the app's existing routers ──
   Every one of these POSTs the same /api/route-* the rest of the app already uses;
   the router picks the provider — local ComfyUI first (priority 0/10, no key), then
   the BYOK clouds. HARD RULE ①: the ONLY keys that leave here are the user's own,
   read from providerStore. The server adds no key of its own (see key-bag.ts).
   ponytail: one helper, not one fetch per tool. */
async function routePost(path: string, body: Record<string, unknown>, what?: string): Promise<Record<string, unknown>> {
    const [{ getAuthHeaders }, { getProviderConfig }] = await Promise.all([
        import('@/lib/getAuthHeaders'),
        import('@/lib/providerStore'),
    ]);
    const res = await fetch(path, {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ ...body, providerKeys: getProviderConfig() }),
    });
    // Owner 2026-12-09 ("Restyle failed" with no reason): a non-JSON page (a host's timeout / size limit) is said in words.
    const { readAnswer } = await import('@/lib/http-fail-words');
    const { data, fail } = await readAnswer(res, what ?? path);
    if (fail) throw new Error(fail);
    return data;
}

/** A Change it card's clip, readable by the server: https / data: as is, a blob: or Bin MediaKey read into a data: URI
 *  (the perf door's own reader). A read failure is loud (Bell + thrown) and nothing is sent or spent. */
async function sendableClip(clip: string, engine: string): Promise<string> {
    if (!clip) throw new Error('Connect a clip to this card first. Nothing was spent.');
    try {
        const { toReadableMedia } = await import('@/lib/performance-actions');
        return (await toReadableMedia(clip, 'video')) || clip;
    } catch (e) {
        const msg = `Couldn't send the clip to ${engine}: ${e instanceof Error ? e.message : String(e)}. Nothing was spent.`;
        (await import('@/stores/error-log-store')).bell(msg, 'error', undefined, 'change-card');
        throw new Error(msg);
    }
}

/** change-it-polish-3: the SENT copy of a clip scaled to `to` (same shape) as a data: URL — lib/take-fit `scaleClipTo`
 *  (THE browser ffmpeg + encode the landing uses). Loud: nothing is sent when it can't be made. */
async function sendScaledUp(clip: string, to: { w: number; h: number; minPx: number }, engine: string): Promise<string> {
    try {
        const { scaleClipTo } = await import('@/lib/take-fit');
        const blob = await scaleClipTo(await (await fetch(clip)).blob(), to);
        return await new Promise<string>((ok, bad) => {
            const fr = new FileReader();
            fr.onload = () => ok(String(fr.result));
            fr.onerror = () => bad(new Error('the scaled copy could not be read'));
            fr.readAsDataURL(blob);
        });
    } catch (e) {
        throw new Error(`${engine} needs a clip at least ${to.minPx} px tall, and the copy scaled to ${to.w} × ${to.h} couldn't be made: ${e instanceof Error ? e.message : String(e)}. Nothing was sent or spent.`);
    }
}

/** Pull the one media URL a route returned, whatever it called the field. */
function mediaFromRoute(data: Record<string, unknown>, path: string): ModifierOutput[] {
    const url = (data.videoUrl || data.audioUrl || data.outputUrl || data.imageUrl) as string | undefined;
    if (!url) throw new Error(`${path} returned no media.`);
    return [{ imageUrl: url }];
}

/** The live GPU Reimagine recipe (workflows/video-reimagine-combined/manifest.json "id"). */
export const REIMAGINE_GPU_RECIPE = 'ltx-reimagine-combined-v2';

/* ─── CHANGE-CARDS-HONEST (owner 2026-12-08, live read on shot 1A Take 1 = 1472 × 624): the Change it cards (Restyle, Edit
   Video, Replace Background, Relight, VFX, Replace Character) said "Resolution 720p" and a 1280×720 footer for a 1472 × 624
   clip. ONE ask of the video decider (`videoCell`) per card — its Size rows, its line and its Make it read the SAME answer.
   Sizes are the real pixels the decider says for each size the picked engine offers (pixel-sizes `pixelOffers`, the list
   videoCell clamps to), in pixels, with the shape change said against the clip's MEASURED size (ltx/source-size). ─── */
type VideoAsk = import('./ltx/video-cell').VideoAsk;

/** THE decider ask of a Change it card: the engine picked on the card (Auto = the decider's best), the clip's length,
 *  the Size row's setting (none = the engine's own default). Replace Character asks only performance-transfer cells. */
export function changeCardAsk(toolKey: string, params: Record<string, unknown>, seconds?: number, source?: { w: number; h: number }): VideoAsk {
    const want = String(params.cell || params.engine || params.preferredProvider || '');
    const resolution = String(params.resolution || '');
    return {
        // the card's own GRID ability (manifest `gridAbility`: Replace Character + Reimagine = performance-transfer) — the
        // SAME filter its Model list uses, so the engine a fresh card starts on is always on that list (live 2026-12-09:
        // Reimagine started on a Restyle engine → "not available any more — pick another").
        // CHANGE-CARDS-SETTINGS: every Change it card has its own ability now; its your-GPU engines ride beside it.
        job: 'video-to-video', ...(TOOL_BY_KEY[toolKey]?.gridAbility ? { ability: TOOL_BY_KEY[toolKey]!.gridAbility, gpuEngines: cardGpuEngines(toolKey as ChangeCardKey).map(g => g.engine) } : {}),
        ...(want && want !== 'auto' ? { want } : {}), seconds: seconds && seconds > 0 ? seconds : 5, ...(resolution ? { resolution } : {}),
        // change-it-polish-3: the SENT copy's pixels (a take scaled up to the engine's floor) — the price door prices THAT
        ...(source ? { source } : {}),
    };
}

/** LTX-FIX (live 2026-12-10: the Go-ahead priced a 5.1 s clip "at the engine's 5 s default"): THE length of a Change it
 *  card's clip — the card's saved length, else its wired clip probed (the SAME probe Make it uses). Nothing on the canvas
 *  writes `clipDuration` onto a Change it card, so the card, the AD's price and the run all read it here. */
export async function changeCardSeconds(data: Record<string, unknown> | undefined): Promise<number | undefined> {
    const saved = Number(data?.clipDuration ?? data?.sourceClipDuration);
    if (saved > 0) return saved;
    const url = String(data?.sourceVideoUrl ?? '');
    return url ? clipSeconds(url, (data?.toolParams ?? {}) as Record<string, unknown>) : undefined;
}

/** TAKE SHAPE FIT: the pixels of a Change it card's wired clip (probed, the SAME probe the card's Size rows fall back to)
 *  — the Go-ahead promises the take's final size against it. null = unread (the promise then says the made size only). */
export async function changeCardSourceSize(data: Record<string, unknown> | undefined): Promise<{ w: number; h: number } | null> {
    const url = String(data?.sourceVideoUrl ?? '');
    if (!url) return null;
    const { probeMedia } = await import('./ltx/clip-ai');
    const p = await probeMedia(url, 'video').catch(() => ({ width: undefined, height: undefined }));
    return p.width && p.height ? { w: p.width, h: p.height } : null;
}

/** The clip's real length: the card's duration, else the file's own (probed). */
async function clipSeconds(url: string, params: Record<string, unknown>): Promise<number | undefined> {
    if (Number(params.duration) > 0) return Number(params.duration);
    const { probeMedia } = await import('./ltx/clip-ai');
    return (await probeMedia(url, 'video').catch(() => ({ duration: undefined }))).duration;
}

/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): what Make it sends of the card's `settings` — ONLY the picked engine's
 *  own keys (its manifest cardSettings; another engine's leftovers never travel), each media key read from the Bin into
 *  bytes here (loud when it can't be read). A required picture not given stops here with its plain reason. `undefined` =
 *  the engine declares no settings (nothing sent); `{}` = it does, none set (the maker's defaults run). */
export async function changeCardSettings(pick: string, settings: unknown, guidePins?: { pins: unknown; clip: string; frames?: SourceFrames }): Promise<Record<string, unknown> | undefined> {
    const [{ engineSettings, engineName }, { cardSettingsMissing }, gf, { guideFramesOf }] = await Promise.all([import('./change-card-facts'), import('@/lib/studio-bridge/card-settings'),
        import('@/lib/studio-bridge/guide-frames'), import('@/lib/studio-bridge/grid')]);
    const fields = engineSettings(pick);
    if (!fields.length) return undefined;
    let values = (settings && typeof settings === 'object' ? settings : {}) as Record<string, unknown>;
    // GUIDE FRAMES (owner GO 2026-12-09): the card's pins, as the PICKED model takes them (ModelSpec.guideFrames). A pin
    // with no new look, too many, or the maker's "can't combine" setting stops here — the same words the card shows.
    const spec = guideFramesOf(pick);
    const pins = gf.guidePinsOf(guidePins?.pins);
    const blocked = gf.guideBlock(spec, pins, values, engineName(pick));
    if (blocked) throw new Error(`${blocked} Nothing was sent or spent.`);
    if (spec?.kind === 'start-end') values = { ...values, ...gf.startEndSettings(spec, pins) };
    const missing = cardSettingsMissing(fields, values);
    if (missing) throw new Error(`${missing} Nothing was spent.`);
    const out: Record<string, unknown> = {};
    for (const f of fields) {
        const v = values[f.key];
        if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
        if (f.kind !== 'media') { out[f.key] = v; continue; }
        const { toReadableMedia } = await import('@/lib/performance-actions');
        const keys = (Array.isArray(v) ? v : [v]) as string[];
        out[f.key] = await Promise.all(keys.map((k) => toReadableMedia(k, f.media).catch((e) => {
            throw new Error(`Couldn't read "${f.label}" from the Bin: ${e instanceof Error ? e.message : String(e)}. Nothing was spent.`);
        })));
    }
    if (spec?.kind === 'pinned' && gf.pinsForSpec(spec, pins).length) {
        // the index = the pin's time × the SOURCE's real fps (read from the file), unique + inside the clip — Luma's rule
        const src = guidePins?.frames ?? await sourceFrames(guidePins?.clip ?? '');
        const { looks, indexes } = gf.pinnedWire(pins, src.fps, src.frames, spec.max);
        const { toReadableMedia } = await import('@/lib/performance-actions');
        const read = await Promise.all(looks.map((k) => toReadableMedia(k, 'image').catch((e) => {
            throw new Error(`Couldn't read a guide frame's picture from the Bin: ${e instanceof Error ? e.message : String(e)}. Nothing was spent.`);
        })));
        // LTX-RUN-FIX-2 (live 2026-12-10, Shot Edit 422 "Keyframe is too large: 15.1 MB as PNG"): each look goes at the
        // SOURCE clip's pixels (its shape kept, JPEG) — under every guide-frame maker's limit, whatever size it was made at.
        const { fitPictureToSize } = await import('@/lib/shape-fit');
        out.keyframes = src.w && src.h ? await Promise.all(read.map((u) => (u ? fitPictureToSize(u, src.w!, src.h!) : Promise.reject(new Error('the Bin gave no file for it'))).catch((e) => {
            throw new Error(`Couldn't fit a guide frame's picture to the clip's ${src.w}×${src.h}: ${e instanceof Error ? e.message : String(e)}. Nothing was sent or spent.`);
        }))) : read;
        out.keyframe_indexes = indexes;
        // LTX 2.5 Shot Edit takes each look's TIME in seconds (fal: "Rounded to the nearest source frame") — the pinned frame's own time.
        out.keyframe_times = indexes.map((i) => +(i / src.fps).toFixed(4));
    }
    return out;
}

export interface SourceFrames { fps: number; frames: number; /** the clip's display pixels (guide-frame looks are sent at this size) */ w?: number; h?: number }
/** GUIDE FRAMES: the source take's REAL frame rate + frame count, read from the file itself (mediabunny packet stats —
 *  the library the edit package already reads lengths with). Loud: a clip it can't read stops the run (nothing spent). */
export async function sourceFrames(clip: string): Promise<SourceFrames> {
    if (!clip) throw new Error('Connect a clip to this card first — guide frames are pinned on its frames. Nothing was spent.');
    try {
        // a blob: / Bin MediaKey / https clip → readable bytes, by the SAME reader the run sends with
        const { toReadableMedia } = await import('@/lib/performance-actions');
        const url = (await toReadableMedia(clip, 'video')) || clip;
        const blob = await fetch(url).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); });
        const { Input, BlobSource, ALL_FORMATS } = await import('mediabunny');
        const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
        try {
            const track = await input.getPrimaryVideoTrack();
            if (!track) throw new Error('the file has no picture track');
            const stats = await track.computePacketStats();
            if (!(stats.averagePacketRate > 0) || !(stats.packetCount > 0)) throw new Error('no frames found');
            return { fps: stats.averagePacketRate, frames: stats.packetCount, w: track.displayWidth, h: track.displayHeight };
        } finally { input.dispose?.(); }
    } catch (e) {
        throw new Error(`Couldn't read the clip's frame rate (${e instanceof Error ? e.message : String(e)}) — guide frames need it to pin exact frames. Nothing was spent.`);
    }
}

type Decide = (a: VideoAsk) => Promise<import('./ltx/video-cell').VideoCellAnswer>;
/** The decider's cell for a Change it card — refused when the decider would run ANOTHER engine than the one picked on the
 *  card (only the SAME model on another door is allowed, said by the decider's own door line). Card and Make it both. */
export async function changeCardCell(toolKey: string, params: Record<string, unknown>, seconds?: number, decide?: Decide, source?: { w: number; h: number }): Promise<import('./ltx/video-cell').VideoCellAnswer> {
    const ask = changeCardAsk(toolKey, params, seconds, source);
    const c = await (decide ?? (await import('./ltx/video-cell')).videoCell)(ask);
    if ('error' in c || !ask.want?.includes('|') || c.pick === ask.want) return c;
    const { sameModelCells } = await import('@/lib/studio-bridge/same-model-doors');
    if (sameModelCells(ask.want).includes(c.pick)) return c;
    const { gridCellByMenuId } = await import('@/lib/studio-bridge/grid');
    const name = gridCellByMenuId(ask.want)?.menuModel?.name ?? ask.want;
    return { error: `${name} can't do this card's job (it would run ${c.words} instead) — pick another engine. Nothing was sent or spent.` };
}

export interface ChangeSizeRow { /** The size setting sent ('' = the engine's own default). */ setting: string; label: string; w?: number; h?: number }
export interface ChangeSizes { rows: ChangeSizeRow[]; /** The setting of the row Make it sends. */ shown?: string; /** The decider's line for that row. */ line?: string; error?: string }

/** TAKE SHAPE FIT (owner GO 2026-12-10): the FINAL pixels the take lands at — "1280 × 720 (made at 1152 × 704, cropped to
 *  your shot)" / "854 × 480 — comes back smaller than your shot's 1280 × 720 (never stretched up)" — shape-fit
 *  `takeFitWords`, the SAME plan the landing runs (lib/take-fit), so the promise = the saved take. */
export function changeSizeLabel(px: { w: number; h: number } | null, src: { w: number; h: number } | null): string {
    if (!px) return `size follows the engine — ${SIZE_SHOWN_AFTER}`;
    return takeFitWords(px, src);
}
const SIZE_SHOWN_AFTER = 'exact size shown after the first take';

/** take-shape-fit-2 (live 2026-12-10: the Go-ahead said "exact size shown after the first take" for Day to Night): the
 *  size the picked engine makes — the price door's own W×H, else a measured run of THIS model from a source of this size
 *  (pixel-table `observedMade`). The card's Size rows and the Go-ahead both call it, then `changeSizeLabel`. */
export function changeMadeSize(c: { sizeText?: string | null; run: { manifestId: string; modelId?: string }; send: { resolution?: string } }, src: { w: number; h: number } | null): { w: number; h: number } | null {
    const m = c.sizeText?.match(/^(\d+)×(\d+)$/);
    return m ? { w: Number(m[1]), h: Number(m[2]) } : observedMade(c.run.manifestId, c.run.modelId, src, c.send.resolution);
}

/** change-it-polish-3: the card's Size row + the Go-ahead when the take is SENT scaled up to the engine's floor (video-cell
 *  `sourceSendUp`): "sent at 1698 × 720 — Kling 3.0 Omni Edit needs 720 px high; comes back 1472 × 624". `made` unknown =
 *  the maker keeps the sent pixels (Kling O3 Edit proof 2026-12-10: 1280 × 720 in → 1280 × 720 out); the final pixels are
 *  the take-fit plan of THAT (shape-fit `takeFit`, the SAME plan the landing runs). */
export function changeSentUpWords(engine: string, up: { w: number; h: number; minPx: number }, src: { w: number; h: number }, made?: { w: number; h: number } | null): string {
    const m = made ?? up;
    const out = takeFit(m, src)?.out ?? m;
    return `sent at ${up.w} × ${up.h} — ${engine.split(' · ')[0].replace(/\s*\([^)]*\)$/, '')} needs ${up.minPx} px high; comes back ${out.w} × ${out.h}${made ? ` (made at ${made.w} × ${made.h})` : ''}`;
}

/** Every size the PICKED engine makes from this clip, one row per real size (no two rows share words), + the decider
 *  line for the row picked. `src` = the clip's measured pixels (ltx/source-size), null = unread. */
export async function changeCardSizes(toolKey: string, params: Record<string, unknown>, seconds: number | undefined, src: { w: number; h: number } | null,
    decide?: Decide): Promise<ChangeSizes> {
    const [{ videoCellLine, cellSizeWords, sourceSendUp }, { pixelOffers }] = await Promise.all([import('./ltx/video-cell'), import('@/lib/studio-bridge/pixel-sizes')]);
    const base = { ...params, resolution: '' };
    const first = await changeCardCell(toolKey, base, seconds, decide);
    if ('error' in first) return { rows: [], error: first.error };
    // change-it-polish-3: a take under the engine's height floor (Kling O3 Edit: 720) is SENT scaled up (same shape), and
    // the take comes back fitted to its own pixels — said on the Size row, never a refusal or a fal 422.
    const up = src ? sourceSendUp(first.run.manifestId, src) : null;
    const settings = pixelOffers().find((o) => o.manifestId === first.run.manifestId && o.modelId === first.run.modelId)?.settings ?? [];
    const rows: ChangeSizeRow[] = [];
    const lines = new Map<string, string>();
    // Asked with the picked engine pinned (Auto = the decider's first answer) so every row is the SAME engine.
    const pinned = { ...base, cell: first.pick };
    // An engine with no sizes of its own = one row (its default); else one ask per size it offers (videoCell clamps).
    const asked = settings.length ? await Promise.all(settings.map((s) => changeCardCell(toolKey, { ...pinned, resolution: s }, seconds, decide))) : [first];
    for (const c of asked) {
        if ('error' in c || c.pick !== first.pick) continue;
        const size = changeMadeSize(c, up ?? src);
        const label = up && src ? changeSentUpWords(c.words, up, src, size) : changeSizeLabel(size, src);
        if (rows.some((r) => r.label === label)) continue;
        const setting = settings.length ? c.send.resolution ?? '' : '';
        rows.push({ setting, label, ...(size ? size : {}) });
        // the decider's own line, its size words said the card's way (pixels + shape change; never "720p at 16:9")
        lines.set(setting, videoCellLine(c).replace(cellSizeWords(c), label));
    }
    // The row Make it really sends: the saved size, or the one the decider clamps an old saved size to (a card saved
    // with "720p" on an engine that doesn't make it), else the engine's own default (the first row).
    const asked0 = String(params.resolution || '');
    let sent = asked0 && !settings.includes(asked0) && settings.length ? await changeCardCell(toolKey, { ...pinned, resolution: asked0 }, seconds, decide) : null;
    if (sent && 'error' in sent) sent = null;
    const row = rows.find((r) => r.setting === (sent?.send.resolution ?? asked0)) ?? rows[0];
    return { rows, ...(row ? { shown: row.setting, line: lines.get(row.setting) } : {}) };
}

const BRIDGE_HANDLERS: Record<string, BridgeHandler> = {
    /* ── ComfyUI-backed clip tools ────────────────────────────────────────────
       These are live because the workflows are installed on the user's ComfyUI box
       (video-reimagine-combined, video-audio-t2a) AND the
       capability names now resolve — see CAPABILITY_ALIASES in comfyui-loader.ts.
       input.imageUrl carries the CLIP's video URL for these tools (tool.inputMedia). */

    /** Restyle / reimagine a clip — LTX-2.3 "Reimagine" graph, or a BYOK cloud. */
    restyle: async (input, params): Promise<ModifierOutput[]> => {
        const prompt = String(params.prompt ?? '').trim();
        if (!prompt) throw new Error('Describe the change in the card\'s words before you press Make it.');
        // CHANGE-CARDS-HONEST (owner 2026-12-08): THE video decider picks the cell — the SAME ask the card's Size rows and
        // line made (changeCardAsk), so the engine, size and price the card showed are what is sent. Auto = the decider's
        // named best, never a door route() picks later. A cell it refuses is refused here too (nothing sent, nothing spent).
        // LTX-FIX (live 2026-12-10, Day to Night → "only runs Render to Real"): the CARD's own key — every Change it card rides
        // this handler, and the restyle ability matched the LTX 2.3 Quality door to its Render to Real model.
        const seconds = await clipSeconds(input.imageUrl, params);
        const cell = await changeCardCell(String(params.__toolKey ?? 'restyle'), params, seconds);
        if ('error' in cell) throw new Error(cell.error);
        // TOOLS-M2 fix 1: BOTH halves of the cell — the manifestId is the door the router tries first, the modelId is the
        // EXACT model to run on that door. Sending only the door lets the door's own default model run = a silent swap.
        const { manifestId: preferredProvider, modelId } = splitEnginePick(cell.pick);
        // CHANGE-CARDS-SEND-CLIP (live 2026-12-08: Runway got a blob: address → "Provide an HTTPS URL"): the take is read into
        // bytes HERE by the SAME reader the perf door uses (performance-actions toReadableMedia: blob:/MediaKey → data:);
        // the server's door hosts a data: clip on a signed https link (host-frame hostMedia) for an engine that needs one.
        let clip = await sendableClip(input.imageUrl, cell.words);
        // change-it-polish-3 (live 2026-12-10: fal 422 "Minimum height is 720 pixels" on a 1472 × 624 take): a take under the
        // engine's height floor is SENT as a copy scaled up to the floor, same shape (video-cell sourceSendUp; ffmpeg.wasm via
        // lib/take-fit scaleClipTo). The landing fits the result back to the TAKE's pixels (buildOnModifierRun's sentSrc =
        // the take, probed). Unreadable size = fal's own loud refusal stays the guard.
        if ((await import('@/lib/studio-bridge/registry')).getProviderById(cell.run.manifestId)?.sourceMinPx) {
            const vc = await import('./ltx/video-cell');
            const srcPx = await changeCardSourceSize({ sourceVideoUrl: clip });
            const up = vc.sourceSendUp(cell.run.manifestId, srcPx);
            if (up) clip = await sendScaledUp(clip, up, cell.words);
            const small = vc.sourceRefusal(cell.words, cell.run.manifestId, up ?? srcPx);
            if (small) throw new Error(small);
        }
        // CHANGE-CARDS-ONE-FACE: Draft (the maker's own draft) and the extra picture go only when the PICKED engine takes
        // them — the SAME answer the card used to draw the row (change-card-facts). A picture that can't be read is loud.
        const { engineHasDraft, extraPictureSlot } = await import('./change-card-facts');
        const draft = params.quality === 'draft' && engineHasDraft(cell.pick);
        const slot = extraPictureSlot(String(params.__toolKey ?? 'restyle'), cell.pick);
        const picKey = slot ? String(params[slot.id] ?? '') : '';
        let referenceImages: Array<{ url: string; label: string; entityId: string; role: 'picture' }> | undefined;
        if (picKey) {
            const { toReadableMedia } = await import('@/lib/performance-actions');
            const url = await toReadableMedia(picKey, 'image').catch((e) => { throw new Error(`Couldn't read the ${slot!.label.toLowerCase()} from the Bin: ${e instanceof Error ? e.message : String(e)}. Nothing was spent.`); });
            if (url) referenceImages = [{ url, label: slot!.label, entityId: `bin:${picKey}`, role: 'picture' }];
        }
        const cardSettings = await changeCardSettings(cell.pick, params.settings, { pins: params.guidePins, clip: input.imageUrl });
        const data = await routePost('/api/route-video', {
            ...(draft ? { makerDraft: true } : {}),
            ...(referenceImages ? { referenceImages } : {}),
            ...(cardSettings ? { cardSettings } : {}),
            capability: 'video-to-video',
            prompt,
            drivingVideo: clip,
            duration: params.duration,
            // LTX-FIX: the clip's real length — the doors that bill by frames (LTX-2.3 22B, LTX 2.3 Quality) price THIS, as the card did.
            ...(seconds ? { sourceSeconds: seconds } : {}),
            ...(cell.send.resolution ? { resolution: cell.send.resolution } : {}),
            preferredProvider,
            modelId,
            task: 'restyle',
        }, cell.words).catch((err) => {
            // the engine's own words, naming the engine the card showed (never a bare "Restyle failed")
            const m = err instanceof Error ? err.message : String(err);
            throw new Error(m.includes(cell.words) ? m : `${cell.words} failed: ${m}`);
        });
        return mediaFromRoute(data, 'Restyle');
    },

    /** Replace Character — same video-to-video graph, driven by a reference face. */
    'replace-char': async (input, params): Promise<ModifierOutput[]> => {
        const prompt = String(params.prompt ?? '').trim();
        // CHANGE-CARDS-HONEST: the card's Character picture is a Bin MediaKey (picked / dropped) — transferPerformance reads
        // a MediaKey's bytes itself. `characterImageUrl` stays for cards saved before the picture slot.
        const characterImage = (params.characterImageKey as string | undefined) || (params.characterImageUrl as string | undefined) || '';
        // CHANGE-CARDS-SETTINGS: an engine whose own settings carry its required pictures (Recast's Characters) is checked
        // by those (changeCardSettings) — the Character slot is not on its card.
        const { extraPictureSlot } = await import('./change-card-facts');
        const pickNow = String(params.cell || params.engine || params.preferredProvider || '');
        if (!prompt && !characterImage && extraPictureSlot('replace-char', pickNow)) {
            throw new Error('Pick a character picture (from the Bin), or describe the replacement.');
        }
        // VIDEO-GRID (live 2026-11-11: the engine was auto-picked at run time among five priced $0.06–$0.32/s — the
        // price was unknowable before). THE video decider picks ONE grid cell (named engine `engine`/`cell`, else the
        // named best available), runGate inside; the run sends exactly that cell, a failure is loud, never another.
        const cell = await changeCardCell('replace-char', params, await clipSeconds(input.imageUrl, params));
        if ('error' in cell) throw new Error(cell.error);
        if (params.cell && params.cell !== cell.pick) throw new Error(`The card you approved showed ${params.cell}, but this would now run ${cell.words}. Nothing was spent.`);
        const words = prompt || 'Replace the character with the reference character, same performance';
        try {
            // Every performance cell goes through the ONE perf door (performance-actions → /api/route-perf-transfer →
            // route() on exactly this cell); the usage row + ranAnotherCell check happen there.
            const { transferPerformance } = await import('@/lib/performance-actions');
            const cardSettings = await changeCardSettings(cell.pick, params.settings, { pins: params.guidePins, clip: input.imageUrl });
            const made = await transferPerformance({ cell, drivingVideoUrl: input.imageUrl, characterImageUrl: characterImage || undefined, prompt: words, task: 'replace-char', ...(cardSettings ? { extra: { cardSettings } } : {}) });
            return [{ imageUrl: made.videoUrl }];
        } catch (err) {
            const m = err instanceof Error ? err.message : String(err);
            throw new Error(m.includes(cell.words) ? m : `${cell.words} failed: ${m}`);
        }
    },

    /** SFX Generate — text → sound. Output lands as an audio node. */
    'sfx-gen': async (_input, params): Promise<ModifierOutput[]> => {
        const prompt = String(params.prompt ?? '').trim();
        if (!prompt) throw new Error('Describe the sound before running SFX Generate.');
        const data = await routePost('/api/route-sfx', {
            capability: 'text-to-sfx',
            prompt,
            durationSec: Number(params.durationSec ?? 5),
            task: 'sfx-gen',
        });
        return mediaFromRoute(data, 'SFX Generate');
    },

    /** Music Generate — text → score. Output lands as an audio node. */
    'music-gen': async (_input, params): Promise<ModifierOutput[]> => {
        const prompt = String(params.prompt ?? '').trim();
        if (!prompt) throw new Error('Describe the music before running Music Generate.');
        const data = await routePost('/api/route-music', {
            capability: 'text-to-music',
            prompt,
            genre: params.genre,
            durationSec: Number(params.durationSec ?? 15),
            instrumental: String(params.instrumental ?? 'on') === 'on',
            task: 'music-gen',
        });
        return mediaFromRoute(data, 'Music Generate');
    },


    /**
     * Coverage handler — multi-cam fan-out. ponytail: reuses the bridge inpaint
     * (describe-edit) path once per angle instead of a dedicated multi-angle engine;
     * swap to the Qwen 96-pose model when it's wired. Keeps subject identity via a
     * fixed preamble; returns every angle that succeeded (partial set still useful).
     */
    coverage: async (input, params): Promise<ModifierOutput[]> => {
        const viewCount = Math.max(2, Math.min(9, Number(params.viewCount ?? 4)));
        const preset = String(params.anglePreset ?? 'Auto');
        const [{ imageUrlToDataUrlForApi, ensureDataUrl }, { getProviderConfig }] = await Promise.all([
            import('@/lib/image-utils'),
            import('@/lib/providerStore'),
        ]);
        const existingImage = await imageUrlToDataUrlForApi(input.imageUrl);
        const allKeys = getProviderConfig() as unknown as Record<string, string | undefined>;
        const engine = resolveCoverageEngine(params.engine, allKeys);
        const outputRes = clampCoverageRes(engine, params.outputRes ?? '2K');
        const shots = coverageShots(preset, viewCount);

        // Qwen takes explicit pixel dims (scale the SOURCE aspect to the chosen long edge);
        // Nano Banana takes the imageConfig.imageSize tier ('1K'/'2K'/'4K') via `resolution`.
        let qDims: { width: number; height: number } | undefined;
        if (engine === 'qwen') {
            const s = await imageDimsFromUrl(existingImage);
            const longEdge = RES_LONG_EDGE[outputRes];
            const ratio = s.w / s.h;
            const w = ratio >= 1 ? longEdge : Math.round(longEdge * ratio);
            const h = ratio >= 1 ? Math.round(longEdge / ratio) : longEdge;
            qDims = { width: Math.max(8, Math.round(w / 8) * 8), height: Math.max(8, Math.round(h / 8) * 8) };
        }

        // ── Qwen 96-pose (consistency): camera rotates around a locked subject ──
        // Routes through the bridge with capability 'character-angle' (fal-qwen-angles
        // manifest) — metered like every other engine, never a hardwired fetch.
        const runQwen = async (shot: CoverageShot): Promise<ModifierOutput> => {
            const data = await callStudioBridge(
                {
                    type: 'image',
                    capability: 'character-angle',
                    prompt: '',
                    image: existingImage,
                    providerOptions: { horizontal_angle: shot.h, vertical_angle: shot.v, zoom: shot.zoom, ...(qDims ?? {}) },
                },
                allKeys,
                'fal-qwen-angles', // force the multi-angle specialist (don't fall back to nano-banana)
            );
            const imageUrl = data.outputBase64
                ? ensureDataUrl(data.outputBase64 as string)
                : ((data.cdnUrl || data.outputUrl || '') as string);
            if (!imageUrl) throw new Error('no image');
            return { imageUrl, imageBase64: data.outputBase64 as string | undefined };
        };

        // ── Google Nano Banana (quality): re-imagine the scene per angle via inpaint ──
        // Also through the bridge (capability 'inpaint') — metered.
        const PREAMBLE = 'Keep the exact same subject, wardrobe, lighting, and setting — do not change identity, costume, or scene. Re-photograph the same moment from a new camera setup: ';
        const mask = engine === 'google' ? await makeFullFrameMask(existingImage) : '';
        const runGoogle = async (shot: CoverageShot): Promise<ModifierOutput> => {
            const data = await callStudioBridge(
                { type: 'image', capability: 'inpaint', prompt: PREAMBLE + shot.label, image: existingImage, resolution: outputRes, providerOptions: { mask } },
                allKeys,
            );
            const imageUrl = data.outputBase64
                ? ensureDataUrl(data.outputBase64 as string)
                : ((data.cdnUrl || data.outputUrl || '') as string);
            if (!imageUrl) throw new Error('no image');
            return { imageUrl, imageBase64: data.outputBase64 as string | undefined };
        };

        // No partial drop (owner rule): if any angle fails, the whole run errors so the
        // user knows — we don't silently return a subset. Promise.all rejects on the
        // first failure; the error surfaces on the Run button.
        const run = engine === 'qwen' ? runQwen : runGoogle;
        try {
            return await Promise.all(shots.map(run));
        } catch (err) {
            const why = err instanceof Error ? err.message : String(err);
            throw new Error(engine === 'qwen'
                ? `Coverage (Qwen) failed: ${why} — check your fal.ai key and credits.`
                : `Coverage failed: ${why} — check your image-model key and try again.`);
        }
    },

    /**
     * Skin / Face Detail — 3 engines so the owner can compare on the same image.
     * Each forces its provider (no silent cross-provider fallback). All via the bridge.
     *   faceenh → fal Face Enhancement (retouch, keeps size)
     *   recraft → fal Recraft Crisp Upscale (natural skin)
     *   clarity → fal Clarity Upscaler (vivid detail; scale derived from the target res)
     */
    skin: async (input, params): Promise<ModifierOutput[]> => {
        const [{ imageUrlToDataUrlForApi, ensureDataUrl }, { getProviderConfig }] = await Promise.all([
            import('@/lib/image-utils'),
            import('@/lib/providerStore'),
        ]);
        const existingImage = await imageUrlToDataUrlForApi(input.imageUrl);
        const allKeys = getProviderConfig() as unknown as Record<string, string | undefined>;
        const engine = String(params.engine ?? 'recraft');

        let capability: 'image-edit' | 'upscale';
        let provider: string;
        const providerOptions: Record<string, unknown> = {};
        if (engine === 'faceenh') {
            capability = 'image-edit'; provider = 'fal-face-enhance';
        } else if (engine === 'clarity') {
            capability = 'upscale'; provider = 'fal-clarity-upscale';
            // Clarity scales by a factor → derive it from the source size + target finish.
            const target = String(params.outputRes ?? '4K');
            const s = await imageDimsFromUrl(existingImage);
            const longSrc = Math.max(s.w, s.h);
            const longTgt = target === '4K' ? 3840 : 2048;
            // ceil so we REACH the target finish (Clarity scales by a factor; clamp 1–4).
            providerOptions.scale = Math.max(1, Math.min(4, Math.ceil(longTgt / Math.max(1, longSrc))));
        } else {
            capability = 'upscale'; provider = 'fal-recraft-upscale'; // fixed crisp upscale
        }

        const data = await callStudioBridge(
            { type: 'image', capability, prompt: '', image: existingImage, providerOptions },
            allKeys,
            provider,
        );
        const url = data.outputBase64
            ? ensureDataUrl(data.outputBase64 as string)
            : ((data.cdnUrl || data.outputUrl || '') as string);
        if (!url) throw new Error('Skin / Face Detail returned no image — check your fal.ai key and credits.');
        return [{ imageUrl: url, imageBase64: data.outputBase64 as string | undefined }];
    },

    /**
     * Edit handler — now routes through Studio Bridge.
     *
     * Two branches per Step 3 interim:
     *   • WITH mask (Area Edit) → stays on /api/generate-image (bridge has no mask field yet).
     *   • WITHOUT mask (Describe) → routes through /api/studio-bridge with capability 'inpaint'
     *     + a full-frame white mask synthesized client-side.
     *
     * In BOTH cases, ALL user keys are sent (not one hardcoded provider).
     */
    edit: async (input, params): Promise<ModifierOutput[]> => {
        const prompt = String(params.prompt ?? '').trim();
        if (!prompt) {
            throw new Error('Describe the edit before running (e.g. "change the jacket to camel leather").');
        }
        const [{ imageUrlToDataUrlForApi, ensureDataUrl }, { getProviderConfig }] = await Promise.all([
            import('@/lib/image-utils'),
            import('@/lib/providerStore'),
        ]);
        const existingImage = await imageUrlToDataUrlForApi(input.imageUrl);
        const allKeys = getProviderConfig() as unknown as Record<string, string | undefined>;

        const paintedMask = (params.mask as string | undefined)?.trim();

        if (paintedMask && paintedMask.length > 0) {
            // ── Area Edit (WITH mask) — stays on legacy route until bridge gets mask support ──
            // Step 3 interim: /api/generate-image handles the mask field properly.
            // Still sends ALL keys via the user's Google key for now (this route only supports nano-banana).
            const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
            const googleKey = allKeys.googleKey;
            if (!googleKey || googleKey.trim().length === 0) {
                throw new MissingModifierKeyError(
                    'Google AI (required for masked Area Edit until bridge mask support)',
                    'https://aistudio.google.com/app/apikey',
                );
            }
            const response = await fetch('/api/generate-image', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    shotPrompt: prompt,
                    existingImage,
                    mask: paintedMask,
                    stage: 'storyboard-edit',
                    config: { provider: 'nano-banana', model: 'gemini-3.1-flash-image-preview', size: '16:9' },
                    userApiKey: googleKey,
                }),
            });
            if (!response.ok) {
                const err = await response.json().catch(() => ({}));
                throw new Error(err.error || `Area Edit failed (${response.status}).`);
            }
            const data = await response.json();
            const imageUrl = data.base64 ? ensureDataUrl(data.base64) : (data.url || '');
            if (!imageUrl) throw new Error('Area Edit returned no image data.');
            return [{ imageUrl, imageBase64: data.base64 }];
        }

        // ── Describe Edit (NO mask) — routes through Studio Bridge ──
        // Full-frame white mask synthesized client-side so the inpaint capability
        // reimagines the whole image per the instruction.
        const mask = await makeFullFrameMask(existingImage);

        // Build bridge request. Note: mask is sent as providerOptions since
        // ImageGenerationRequest has no mask field yet (Step 3 gap). The nano-banana
        // requestTransformer handles it via the existing inpaint path.
        const data = await callStudioBridge(
            {
                type: 'image',
                capability: 'inpaint',
                prompt,
                image: existingImage,
                ...(input.references?.length ? { allReferenceImages: input.references } : {}),
                providerOptions: { mask },
            },
            allKeys,
        );

        // GenerationResult fields: outputBase64, outputUrl, cdnUrl
        const imageUrl = data.outputBase64
            ? ensureDataUrl(data.outputBase64 as string)
            : ((data.cdnUrl || data.outputUrl || '') as string);
        if (!imageUrl) throw new Error('Edit returned no image data.');
        return [{ imageUrl, imageBase64: data.outputBase64 as string | undefined }];
    },

    /**
     * Recreate handler — now routes through Studio Bridge.
     *
     * Uses the source as a visual reference + instruction → model recreates.
     * Routes through capability 'character-composite' with the source as a
     * reference image. The bridge picks the best provider (nano-banana or fal).
     */
    recreate: async (input, params): Promise<ModifierOutput[]> => {
        const prompt = String(params.prompt ?? '').trim();
        if (!prompt) {
            throw new Error('Describe how to recreate the image first.');
        }
        const [{ imageUrlToDataUrlForApi, ensureDataUrl }, { getProviderConfig }] = await Promise.all([
            import('@/lib/image-utils'),
            import('@/lib/providerStore'),
        ]);
        const ref = await imageUrlToDataUrlForApi(input.imageUrl);
        const allKeys = getProviderConfig() as unknown as Record<string, string | undefined>;

        const data = await callStudioBridge(
            {
                type: 'image',
                capability: 'character-composite',
                prompt,
                allReferenceImages: [{ type: 'character', label: 'reference', dataUrl: ref }],
            },
            allKeys,
        );

        const imageUrl = data.outputBase64
            ? ensureDataUrl(data.outputBase64 as string)
            : ((data.cdnUrl || data.outputUrl || '') as string);
        if (!imageUrl) throw new Error('Recreate returned no image data.');
        return [{ imageUrl, imageBase64: data.outputBase64 as string | undefined }];
    },

    /**
     * Upscale handler — now routes through Studio Bridge (capability 'upscale').
     * The bridge picks an upscaler by whatever key the user has (fal Real-ESRGAN
     * today via the fal-esrgan manifest; a Replicate manifest can slot in later).
     * scale + face travel in providerOptions; ALL keys are sent (no hardcoded key).
     */
    upscale: async (input, params): Promise<ModifierOutput[]> => {
        const raw = String(params.scale ?? '2×');
        const scale: 2 | 4 = raw.startsWith('4') ? 4 : 2;
        const face = params.face === true;
        const [{ imageUrlToDataUrlForApi, ensureDataUrl }, { getProviderConfig }] = await Promise.all([
            import('@/lib/image-utils'),
            import('@/lib/providerStore'),
        ]);
        const image = await imageUrlToDataUrlForApi(input.imageUrl);
        const allKeys = getProviderConfig() as unknown as Record<string, string | undefined>;
        // TOOLS-M2 fix 1: the Engine row writes `preferredProvider` as `${manifestId}|${modelId}`
        // (same canonical id as Recast). manifestId is the door callStudioBridge takes;
        // modelId must ALSO travel (in providerOptions.model, same key video-router uses) or
        // the door runs its own default model instead of the one the user picked.
        const { manifestId: preferredProvider, modelId } = splitEnginePick(params.preferredProvider as string | undefined);

        const data = await callStudioBridge(
            {
                type: 'image',
                capability: 'upscale',
                prompt: '',                 // upscale needs no prompt (field is required by GenerationRequest)
                image,
                providerOptions: { scale, face, ...(modelId ? { model: modelId } : {}) },
            },
            allKeys,
            preferredProvider,
        );

        const out = data.outputBase64
            ? ensureDataUrl(data.outputBase64 as string)
            : ((data.cdnUrl || data.outputUrl || '') as string);
        if (!out) throw new Error('Upscale returned no image data.');
        return [{ imageUrl: out, imageBase64: data.outputBase64 as string | undefined }];
    },

    /**
     * Performance Reimagination — DIRECTIVE_PERFORMANCE_REIMAGINATION_UI §5.
     *
     * Takes a clip card's video URL as a driving video, maps flat power-window
     * params into the normalized PerfTransferRequest, sends to /api/route-perf-transfer.
     * Source resolution: public URL → source.url; small data URI → sourceData base64;
     * else "host first" error. Builds controls/strength from poseEnabled, depthBlur, etc.
     */
    'performance-reimagine': async (input, params): Promise<ModifierOutput[]> => {
        const prompt = String(params.prompt ?? '').trim();
        if (!prompt) {
            throw new Error('Describe the reimagination before running (e.g. "moonlit medieval courtyard, leather armor").');
        }

        // ── Engine selection ──
        const preferredProvider = (params.preferredProvider as string) || undefined;

        // ── LOCAL path: ltx-control → the combined reimagine graph on the box.
        //    One render ($0): Structure (union) + Lips (lipdub) preserved from the clip,
        //    identity reimagined (the official Union Control graph). ──
        if (preferredProvider === 'ltx-control') {
            const clip = input.imageUrl;
            if (!clip) throw new Error('Drop a performance clip on this card first.');
            // executeWorkflow uploads the clip to the box; it can fetch http(s) or a data URI,
            // but not a blob:/local URL — resolve those in-page first.
            let fileValue = clip;
            if (!/^https?:\/\//i.test(clip) && !clip.startsWith('data:')) {
                const blob = await (await fetch(clip)).blob();
                if (blob.size > 50_000_000) throw new Error('Clip too large to send inline (>50MB). Use a hosted clip.');
                fileValue = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(String(reader.result));
                    reader.onerror = () => reject(new Error('Could not read the clip bytes.'));
                    reader.readAsDataURL(blob);
                });
            }
            // GPU-APP-FIXES: the live recipe is ltx-reimagine-combined-v2 (LTX-2.5). The v1 id only lives in
            // workflows/_archive_ltx23 (the loader skips it) → it was a 404. v2 has NO lips guide (no LTX-2.5
            // lip IC-LoRA yet, see its manifest notes) — a lips request is refused loudly, never dropped silently.
            if (String(params.faceEnabled || 'off') === 'on') {
                throw new Error('Keep the lips is not in the GPU Reimagine recipe yet (LTX-2.5 has no lip guide). Turn Lips off, or pick a cloud engine. Nothing was run.');
            }
            const structure = Number(params.structureStrength ?? 1);       // structure is the core of Reimagine
            const inputs: Record<string, string | number> = {
                file: fileValue,                                        // role source_video
                text: prompt,
                // maker-recipes 2026-11-14: the graph = the official Union Control graph (the Motion-Track LoRA was not an
                // official combination and is gone). Structure strength = the guide's strength setting (applied last).
                'setting:guideStrength': structure,
                noise_seed: Number(params.seed ?? Math.floor(Math.random() * 2_000_000_000)),
            };
            const character = (params.characterImageUrl as string) || '';
            if (character) inputs.image = character;                    // reference_image — who to become
            // Browser → box, direct (see comfyui-run.ts): the render is ~17 min and the
            // box is only reachable from this machine, so no API route can carry it.
            // The official guide (LTXAddVideoICLoRAGuide) has no attention_strength input: nothing else to write.
            const out = (await runWorkflow(REIMAGINE_GPU_RECIPE, inputs))[0];
            if (!out?.url) throw new Error('Reimagine produced no output.');
            return [{ imageUrl: out.url as string }];
        }

        // BYOK: which keys can run it is THE video decider's answer below (a loud refusal listing what IS ready) —
        // the old hand list here (Luma/Runway/Kling/LTX) refused fal / Higgsfield / Replicate / Akool keys.

        // ── Source resolution ──
        const clipUrl = input.imageUrl;  // clip cards store video URL in imageUrl
        if (!clipUrl) {
            throw new Error('No clip video found on this card. Drop a performance clip first.');
        }

        // Determine source format: public URL → source.url; small inline → sourceData; else error.
        let drivingVideoUrl = '';
        let sourceData: string | undefined;
        let sourceMediaType: string | undefined;

        if (/^https?:\/\//i.test(clipUrl)) {
            // Public URL — engine can fetch it server-side
            drivingVideoUrl = clipUrl;
        } else if (clipUrl.startsWith('data:')) {
            // Data URI — extract base64 for inline source
            const match = clipUrl.match(/^data:(video\/[^;]+);base64,(.+)$/);
            if (!match) throw new Error('Invalid clip data URI format.');
            sourceMediaType = match[1];
            sourceData = match[2];
            // Size check: inline data URIs > ~50MB are too large for Luma's inline source
            if (sourceData.length > 50_000_000) {
                throw new Error(
                    'This clip is too large for inline upload. Host it first (use a CDN-backed clip).',
                );
            }
        } else {
            // blob:/local URL — the engine can't fetch it server-side, but WE can read the
            // bytes in-page and inline them as base64 (Luma source.data). Works for any clip.
            try {
                const blob = await (await fetch(clipUrl)).blob();
                if (blob.size > 50_000_000) {
                    throw new Error('This clip is too large to send inline (>50MB). Host it first (cdn-backed clip).');
                }
                sourceMediaType = blob.type || 'video/mp4';
                sourceData = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(String(reader.result).split(',')[1] || '');
                    reader.onerror = () => reject(new Error('Could not read the clip bytes.'));
                    reader.readAsDataURL(blob);
                });
            } catch (e) {
                throw new Error(
                    e instanceof Error && e.message.includes('too large')
                        ? e.message
                        : 'Could not read this clip for the engine. Try a hosted clip (showing the "cdn" badge).',
                );
            }
        }

        // ── Build normalized conditioning from flat power-window params ──
        const preservationMode = String(params.preservationMode || 'auto');
        const bandLevel = String(params.bandLevel || '2');
        const band = /^(adhere|flex|reimagine)(?:[ _]([123]))?$/.exec(preservationMode);

        // Fine controls → structured VideoEditControls
        const poseEnabled = String(params.poseEnabled || 'off');
        const depthEnabled = String(params.depthEnabled || 'off');
        const normalsEnabled = String(params.normalsEnabled || 'off');
        const trajectoryEnabled = String(params.trajectoryEnabled || 'off');
        const faceEnabled = String(params.faceEnabled || 'off');
        const anyFineControl = poseEnabled !== 'off' || depthEnabled !== 'off' ||
            normalsEnabled !== 'off' || trajectoryEnabled !== 'off' || faceEnabled !== 'off';

        let effectiveMode: 'auto' | 'strength' | 'controls' = 'auto';
        let strength: string | undefined;
        let controls: Record<string, unknown> | undefined;

        if (anyFineControl) {
            effectiveMode = 'controls';
            controls = {};
            if (poseEnabled !== 'off') (controls as Record<string, unknown>).pose = { enabled: true, strength: poseEnabled };
            if (depthEnabled === 'on') (controls as Record<string, unknown>).depth = { enabled: true, blur: Number(params.depthBlur ?? 0) };
            if (normalsEnabled === 'on') (controls as Record<string, unknown>).normals = { enabled: true, augmentation: Number(params.normalsAugmentation ?? 0) };
            if (trajectoryEnabled === 'on') (controls as Record<string, unknown>).trajectory = { enabled: true, sparsity: Number(params.trajectorySparsity ?? 0) };
            if (faceEnabled === 'on') (controls as Record<string, unknown>).face = { enabled: true };
        } else if (band) { // "flex 2" (the card) or an old saved "flex" + Level; anything else = Luma's own default
            effectiveMode = 'strength';
            strength = `${band[1]}_${band[2] ?? bandLevel}`;
        }

        // Delivery (the size = the card's Size row, '' = the engine's own default — changeCardCell below)
        const hdr = String(params.hdr || 'off') === 'on';
        const exr = String(params.exr || 'off') === 'on' && hdr;

        // Keyframes (from the KeyframeTimeline component, if populated)
        const keyframes = params.keyframes as Array<{ frameIndex: number; imageUrl?: string; imageData?: string; mediaType?: string }> | undefined;

        // The ONE performance-transfer action (lib/performance-actions) — the shot panel and the AD use it too.
        // This node adds its fine controls (strength, pose/depth/normals/trajectory/face, keyframes, HDR/EXR).
        // VIDEO-GRID: THE video decider — the engine the card's line showed (PerfReimagineBody asks it with the same
        // engine pill, clip length and size); the server runs only that cell, a swap is refused.
        const [{ videoCell }, { probeMedia }] = await Promise.all([import('./ltx/video-cell'), import('./ltx/clip-ai')]);
        const seconds = Number(params.duration) > 0 ? Number(params.duration) : (await probeMedia(clipUrl, 'video').catch(() => ({ duration: undefined }))).duration;
        // A pre-grid saved engine id resolves to its cell exactly as the card's pills do (recastPills — one rule).
        let want = preferredProvider;
        if (want && !want.includes('|')) {
            const [{ recastPills }, { toolEngines }, { browserTruthContext }] = await Promise.all([
                import('./PerfReimagineBody'), import('@/lib/studio-bridge/tool-engines'), import('@/lib/studio-bridge/browser-truth')]);
            want = recastPills(toolEngines('video-to-video', browserTruthContext(), { ability: 'performance-transfer' }), want).find((p) => p.selected && p.id !== 'auto')?.id ?? want;
        }
        // THE card's ask (changeCardCell): the engine + Size row the card showed; a swap to another engine is refused.
        const cell = await changeCardCell('performance-reimagine', { ...params, preferredProvider: want }, seconds, (a) => videoCell(a));
        if ('error' in cell) throw new Error(cell.error);
        const { transferPerformance } = await import('@/lib/performance-actions');
        const cardSettings = await changeCardSettings(cell.pick, params.settings, { pins: params.guidePins, clip: clipUrl });
        let videoUrl: string;
        try {
            ({ videoUrl } = await transferPerformance({
                cell, drivingVideoUrl: drivingVideoUrl || clipUrl, characterImageUrl: (params.characterImageUrl as string) || undefined, prompt,
                task: 'performance-reimagine',
                extra: { sourceData, sourceMediaType, preservationMode: effectiveMode, strength, controls, keyframes, hdr, exr, ...(cardSettings ? { cardSettings } : {}) },
            }));
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            if (msg.includes('No performance transfer provider available')) {
                throw new MissingModifierKeyError(
                    'Luma, Runway, Kling, or LTX (required for Performance Reimagination)',
                    'https://lumalabs.ai/api',
                );
            }
            throw e;
        }

        // The server already downloaded the presigned URL and returned a durable data URI.
        return [{ imageUrl: videoUrl }];
    },

    /**
     * 3D Blocking — WO-004.
     *
     * Takes the blocking data (actors + props + camera keyframes) from the node,
     * exports a gray-box MP4 via the offline renderer (export-blocking-video.ts),
     * then routes the MP4 through Studio Bridge as video-conditioning input to
     * Seedance 2.0. The returned styled video fans onto the canvas.
     *
     * HARD RULE: gray-box MP4 → Studio Bridge → Seedance. No direct API call.
     * No silent fallback: the engine runs or it errors to the Error Log.
     */
    blocking: async (input, params): Promise<ModifierOutput[]> => {
        const { getProviderConfig } = await import('@/lib/providerStore');
        const allKeys = getProviderConfig() as unknown as Record<string, string | undefined>;

        if (!allKeys.falKey || !allKeys.falKey.trim()) {
            throw new MissingModifierKeyError(
                'fal.ai (required for 3D Blocking → Seedance 2.0)',
                'https://fal.ai/dashboard/keys',
            );
        }

        // 1. Extract blocking data from params
        const blockingData = params.blockingData as import('@/components/blocking-editor/types').BlockingData | undefined;
        if (!blockingData || !blockingData.cameraKeyframes || blockingData.cameraKeyframes.length < 2) {
            throw new Error('Set at least 2 camera keyframes before running 3D Blocking.');
        }

        // 2. Export gray-box MP4
        const { exportBlockingVideo } = await import('@/components/blocking-editor/export-blocking-video');
        const mp4DataUrl = await exportBlockingVideo(blockingData);

        // 3. Route through Studio Bridge → Seedance (video-conditioning)
        const prompt = String(params.prompt ?? '').trim();
        const referenceImage = (params.referenceImage as string | undefined) ?? (input.imageUrl || undefined);

        const data = await callStudioBridge(
            {
                type: 'video',
                capability: 'video-conditioning',
                prompt: prompt || 'A cinematic shot matching the camera blocking',
                providerOptions: {
                    conditioningVideo: mp4DataUrl,
                    referenceImage,
                    durationSec: blockingData.durationSec,
                    aspectRatio: blockingData.aspectRatio,
                },
            },
            allKeys,
            'fal-seedance',
        );

        const videoUrl = (data.outputUrl || data.cdnUrl || '') as string;
        if (!videoUrl) throw new Error('3D Blocking → Seedance returned no video. Check your fal.ai credits.');

        return [{ imageUrl: videoUrl }];
    },
};

/* CHANGE-IT CARDS (owner GO 2026-12-08): Edit Video / Replace Background / Relight / VFX are the SAME job as Restyle —
   the card's words + the clip → the GRID video-to-video engine picked on the card. One door, never a copy. */
// The card's own key rides along (its extra-picture slot is named per card — change-card-facts extraPictureSlot).
for (const k of ['edit-video', 'replace-bg-video', 'relight', 'vfx']) {
    const restyle = BRIDGE_HANDLERS.restyle!;
    BRIDGE_HANDLERS[k] = (input, params) => restyle(input, { ...params, __toolKey: k });
}

/**
 * Legacy BYOK handlers: tool.key → handler function.
 * Each handler takes the input + params + the user's BYOK key
 * and returns ModifierOutput[].
 * The key has already been validated as present by the dispatcher.
 * Used for tools still on legacy single-provider routes (e.g. upscale).
 */
type ByokHandler = (
    input: ModifierInput,
    params: Record<string, unknown>,
    apiKey: string,
) => Promise<ModifierOutput[]>;

const BYOK_HANDLERS: Record<string, ByokHandler> = {
    // (empty) — all wired tools now route through BRIDGE_HANDLERS (Studio Bridge),
    // which sends ALL keys and lets route() pick the provider. Legacy single-key
    // handlers go here only if a tool can't go through the bridge.
};
