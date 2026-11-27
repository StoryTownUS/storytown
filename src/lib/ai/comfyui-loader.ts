/* ═══════════════════════════════════════════════════════════════
   Story Town — ComfyUI Workflow Loader
   Universal ComfyUI integration layer.
   Every router uses this when ComfyUI is the selected provider.

   Key design: workflows are stored as JSON files in /workflows/.
   Story Town doesn't build or understand workflows — it calls
   them as black boxes. Swapping the JSON upgrades the capability
   without code changes.
   ═══════════════════════════════════════════════════════════════ */

import fs from 'fs/promises';
import { safeJoin } from '@/lib/projectDisk';
import path from 'path';
import { runWorkflowGraph } from './comfyui-run';
import { parseComfyKey, assertComfyAuthorized } from '@/lib/studio-bridge/comfy-auth';
import { assertFetchableUrl } from '@/lib/net-guard';
import { toSettingInputs, type MakerChoices } from '@/lib/maker-settings';
import { readMadeWith, type MadeWith } from '@/lib/maker-readback';

// ============================================
// WORKFLOW REGISTRY
// ============================================

// Each workflow JSON lives in /workflows/{capability}/{name}.json
// The registry maps capability → workflow file + input/output contract

export interface WorkflowManifest {
    id: string;                          // e.g. "perf-transfer-v1"
    capability: string;                  // matches router capability type
    workflowFile: string;               // relative path from /workflows/
    description: string;                 // human-readable, shown in UI
    inputs: WorkflowInput[];            // what this workflow needs
    outputs: WorkflowOutput[];          // what it produces
    version: string;                    // semver for tracking upgrades
    /** Display name for pickers (e.g. "Z-Image Turbo"). Falls back to `id` when absent. */
    title?: string;
    /** Model files this recipe needs installed on the render box — readiness check (t_07f05153 JOB 2). */
    models?: Array<{ file: string; folder: string; url: string; sizeGB: number; license?: string }>;
    /** Custom node packs this recipe needs installed — readiness check (t_07f05153 JOB 2). */
    requiredNodes?: Array<{ name: string; url: string }>;
    /** This recipe is the default for its capability (ranked first). */
    default?: boolean;
    /** Kept installed but never the default: ranked after every non-experimental recipe. */
    experimental?: boolean;
    /** The recipe takes Story Bible reference pictures (Ingredients: roles reference_image, _2, _3) — copied onto the
     *  GPU's ModelSpec so the ONE reference plan (videoReferencePlan) offers it like any cloud engine. */
    referenceImages?: import('@/lib/studio-bridge/types').ReferenceImageSpec;
    /** Owner rule 2026-11-14: the maker's documented settings, user-choosable at the maker default (src/lib/maker-settings.ts). */
    settings?: import('@/lib/maker-settings').MakerSetting[];
    /** PreviewAny output node showing the words that actually reached the text encoder (after Prompt Enhance). */
    effectivePromptNode?: string;
    /** Which built-in LTX2 enhancer system prompt this recipe uses, so the app can show it. */
    enhancerSystemPrompt?: 'ltx2-t2v' | 'ltx2-i2v';
    /** PreviewAnys reporting the length that ran (maker-settings lengthOf). */
    lengthNodes?: { seconds?: string; frames?: string };
    /** Where the recipe comes from (lock maker-official-match.test.ts; plain line = maker-settings sourceLine). */
    source?: import('@/lib/maker-settings').MakerSource;
}

export interface WorkflowInput {
    nodeId: string;                     // ComfyUI node ID in the workflow JSON
    fieldName: string;                  // field within that node to replace
    type: 'image' | 'video' | 'audio' | 'text' | 'number' | 'lora';
    description: string;                // e.g. "Character reference image"
    required: boolean;
    /** Semantic role (#73): e.g. 'identity_image' (PuLID), 'style_image' (Redux).
     *  Injection keys off fieldName; role only drives UI affordances. */
    role?: string;
    /** Optional media inputs only: what to cut out of the graph when the caller sends no
     *  value. A LoadImage/LoadVideo node must never fall back to a file baked into the
     *  recipe (ComfyUI's stock example.png became the first frame of every IC-LoRA clip,
     *  t_e6f186ca). See applyOmitWhenMissing() in comfyui-run.ts. */
    omitWhenMissing?: OmitWhenMissing;
}

export interface OmitWhenMissing {
    /** Node ids deleted from the graph (the loader + everything that only exists to feed it). */
    remove: string[];
    /** Links into removed nodes are repointed: every [from[0], from[1]] becomes [to[0], to[1]].
     *  E.g. a bypassed img→video node is replaced by its own latent input. */
    rewire?: Array<{ from: [string, number]; to: [string, number] }>;
    /** Literal values written after pruning (e.g. force a "use image" toggle to false). */
    set?: Array<{ nodeId: string; fieldName: string; value: string | number | boolean }>;
    /** OPTIONAL node inputs dropped (their link into a removed node goes away, e.g. the Long shot's opening frame). */
    unset?: Array<{ nodeId: string; fieldName: string }>;
}

export interface WorkflowOutput {
    nodeId: string;                     // ComfyUI node that produces output
    type: 'image' | 'video' | 'audio';
    description: string;
}

// ============================================
// WORKFLOW DISCOVERY
// ============================================

const WORKFLOWS_DIR = path.join(process.cwd(), 'workflows');

/**
 * Scan /workflows/ directory for manifest files.
 * Each capability subfolder contains:
 *   - manifest.json (the WorkflowManifest)
 *   - workflow.json (the actual ComfyUI workflow)
 *   - README.md (optional: notes for the user)
 *
 * Directory structure:
 *   /workflows/
 *     /video-generation/
 *       manifest.json
 *       workflow.json
 *     /perf-transfer/
 *       manifest.json
 *       workflow.json
 *     /lipsync/
 *       manifest.json
 *       workflow.json
 *     /upscale-image/
 *       manifest.json
 *       workflow.json
 *     ...
 */
// ponytail: discovery is a dozen small fs reads every time a router/the bridge asks "what
// capabilities exist" — cheap individually, but the Studio Bridge's capability check now runs
// on every getProvidersForCapability() call (t_07f05153 JOB 1). A short TTL cache keeps disk
// I/O bounded without risking staleness beyond a few seconds after a render-dev drops a new
// recipe folder in — far shorter than any human notices.
const DISCOVERY_CACHE_TTL_MS = 10_000;
let _discoveryCache: { at: number; manifests: WorkflowManifest[] } | null = null;

/**
 * Pure directory scan — reads manifest.json out of every immediate subdirectory
 * of `dir`, skipping underscore-prefixed (archived/retired) folders. No caching,
 * no default-path assumption — this is what makes discovery unit-testable against
 * a fixture directory (discoverWorkflows() below is the cached, WORKFLOWS_DIR-bound
 * convenience wrapper feature code actually calls).
 */
export async function scanWorkflowsDir(dir: string): Promise<WorkflowManifest[]> {
    const manifests: WorkflowManifest[] = [];
    try {
        const dirs = await fs.readdir(dir, { withFileTypes: true });
        for (const entry of dirs) {
            if (!entry.isDirectory()) continue;
            // Archived/retired recipe folders (convention: leading underscore, e.g.
            // _archive_ltx23/) still contain real manifest.json files from before a
            // migration — never surface them as live capability options.
            if (entry.name.startsWith('_')) continue;
            const manifestPath = path.join(dir, entry.name, 'manifest.json');
            try {
                const raw = await fs.readFile(manifestPath, 'utf-8');
                manifests.push(JSON.parse(raw) as WorkflowManifest);
            } catch {
                // No manifest in this folder — skip
                continue;
            }
        }
    } catch {
        // directory doesn't exist yet — that's fine
    }
    return manifests;
}

export async function discoverWorkflows(): Promise<WorkflowManifest[]> {
    if (_discoveryCache && Date.now() - _discoveryCache.at < DISCOVERY_CACHE_TTL_MS) {
        return _discoveryCache.manifests;
    }
    const manifests = await scanWorkflowsDir(WORKFLOWS_DIR);
    _discoveryCache = { at: Date.now(), manifests };
    return manifests;
}

/** Forget the cached discovery (call after writing/removing a recipe mid-session, e.g. tests). */
export function clearDiscoveryCache(): void {
    _discoveryCache = null;
}

/**
 * Find workflows that support a specific capability.
 */
/**
 * ponytail: the app's routers ask for capability names that predate the workflows
 * actually installed on the ComfyUI box, and the match below is exact — so a real,
 * working workflow reads as "not found". One table here fixes every router at once.
 * Alias only applies when NOTHING matches exactly, so an exact manifest always wins.
 * Add a row when you install a workflow whose manifest id differs from the ask.
 */
const CAPABILITY_ALIASES: Record<string, string> = {
    // post-processing-router
    'video-upscale': 'video-pixel-upscaler-4k',
    'upscale-video': 'video-pixel-upscaler-4k',
    // audio-router — the live LTX-2.5 text→audio recipe (workflows/video-audio-t2a, capability
    // 'text-to-audio') covers sfx and music; 'video-audio-t2a' was the archived 2.3 capability name.
    'text-to-sfx': 'text-to-audio',
    'text-to-music': 'text-to-audio',
    // Speech = the same LTX T2A recipe (its prompt quotes the line). 'video-audio-t2a' was a dead name (no recipe has it).
    // A recipe with capability 'text-to-sfx' (the LTX-2.3 Foley T2A) wins for sound effects by exact match.
    'text-to-speech': 'text-to-audio',
    'voice': 'text-to-audio',
    // lipsync-router — audio + portrait → talking video = the LTX-2.5 lip-sync recipe (capability 'video-lipsync').
    // 'video-lipdub' was a dead name (no recipe has it); 'video-dub' (New Lines) rewrites a clip's words — not lip-sync.
    'audio-to-lipsync': 'video-lipsync',
    'lip-sync': 'video-lipsync',
    'lipsync': 'video-lipsync',
    // video-router
    'video': 'text-image-to-video',
    'text-to-video': 'text-image-to-video',
    'image-to-video': 'text-image-to-video',
    'keyframed-start-end': 'text-image-to-video',
    'video-to-video': 'video-reimagine-combined',
    'reimagine': 'video-reimagine-combined',
    'video-conditioning': 'video-union-control',
    // perf-transfer-router
    'full-body-transfer': 'video-motion-track',
    'motion-transfer': 'video-motion-track',
    // image — PuLID face-consistent portrait = "change a character"
    'character-composite': 'character-consistent',
    'character-angle': 'character-consistent',
    'face-consistent': 'character-consistent',
};

/** Order a capability's recipes: `default: true` first, `experimental: true` last,
 *  discovery order otherwise (stable). Callers that take candidates[0] get the default. */
export function rankRecipes(recipes: WorkflowManifest[]): WorkflowManifest[] {
    const rank = (m: WorkflowManifest) => (m.default ? 0 : m.experimental ? 2 : 1);
    return [...recipes].sort((a, b) => rank(a) - rank(b));
}

export async function findWorkflowsForCapability(capability: string): Promise<WorkflowManifest[]> {
    const all = await discoverWorkflows();
    const exact = all.filter(m => m.capability === capability);
    if (exact.length) return rankRecipes(exact);
    const alias = CAPABILITY_ALIASES[capability];
    return alias ? rankRecipes(all.filter(m => m.capability === alias)) : [];
}

// ============================================
// WORKFLOW EXECUTION
// ============================================

interface ComfyUIConfig {
    url: string;       // e.g. "http://localhost:8188" or remote URL
    // Auth can be added later for remote ComfyUI instances
}

function getComfyUIConfig(): ComfyUIConfig | null {
    const url = process.env.COMFYUI_URL;
    if (!url?.length) return null;
    return { url };
}

/** Read a registered workflow's raw graph off disk. The browser runner fetches this
 *  over HTTP; the server can't reach the box itself in production. */
export async function readWorkflowGraph(manifest: WorkflowManifest): Promise<Record<string, unknown>> {
    return JSON.parse(await fs.readFile(safeJoin(WORKFLOWS_DIR, manifest.workflowFile), 'utf-8'));
}

/**
 * Load a workflow JSON, inject inputs, and execute on ComfyUI.
 *
 * @param manifest - which workflow to run
 * @param inputs - map of fieldName → value (matching manifest.inputs)
 * @returns the output file URLs
 */
export async function executeWorkflow(
    manifest: WorkflowManifest,
    inputs: Record<string, string | number | boolean>,
    transformWorkflow?: (workflow: Record<string, unknown>) => void,
    comfyKey?: string,
): Promise<{ promptId: string; outputs: Array<{ type: string; url: string }> }> {
    // GPU-APP-FIXES: the user's own machine (key bag "url#x-storytown-token=…") with its token;
    // the server env COMFYUI_URL only when the request named no machine (local dev box).
    const { baseUrl, token } = comfyKey ? parseComfyKey(comfyKey) : { baseUrl: getComfyUIConfig()?.url, token: undefined };
    if (!baseUrl) {
        throw new Error('No GPU address set. Open Settings → Run Locally and enter your GPU\u2019s address.');
    }
    assertComfyAuthorized(baseUrl, token);
    await assertFetchableUrl(baseUrl); // live site: never the server's own private network
    const config = { url: baseUrl };

    const workflowPath = safeJoin(WORKFLOWS_DIR, manifest.workflowFile);
    const workflow = JSON.parse(await fs.readFile(workflowPath, 'utf-8'));

    // ponytail: injection, submit and polling moved to comfyui-run.ts so the browser can
    // run the identical path. Server-side execution only survives where the server can
    // actually reach the box (local dev); from Vercel it cannot — see comfyui-run.ts.
    return runWorkflowGraph(config.url, manifest, workflow, inputs, transformWorkflow, undefined, undefined, token);
}

// ============================================
// HELPER: Create ComfyUI provider entry for any router
// ============================================

/**
 * Generic factory: creates a provider execute function that runs a ComfyUI workflow.
 * Use this in each router to add ComfyUI as a provider without duplicating code.
 *
 * Usage in a router:
 *   execute: createComfyUIExecute('full-body-transfer', (req) => ({
 *       character_image: req.characterImageUrl,
 *       driving_video: req.drivingVideoUrl,
 *   }), (url) => ({
 *       provider: 'comfyui',
 *       videoUrl: url,
 *       durationSec: 5,
 *       cost: 0,
 *   }))
 */
export function createComfyUIExecute<TReq, TResult>(
    capabilityOrFn: string | ((req: TReq) => string),
    mapInputs: (req: TReq) => Record<string, string | number | boolean>,
    mapOutput: (outputUrl: string, outputType: string, req: TReq) => TResult,
    transformWorkflow?: (req: TReq) => ((workflow: Record<string, unknown>) => void) | undefined,
): (req: TReq, apiKey: string) => Promise<TResult & { madeWith?: MadeWith }> {
    return async (req: TReq, apiKey: string): Promise<TResult & { madeWith?: MadeWith }> => {
        const capability = typeof capabilityOrFn === 'function'
            ? capabilityOrFn(req)
            : capabilityOrFn;
        const workflows = await findWorkflowsForCapability(capability);
        if (workflows.length === 0) {
            throw new Error(
                `No ComfyUI workflow found for "${capability}". ` +
                `Add a workflow to /workflows/ with capability: "${capability}" in its manifest.json.`,
            );
        }

        // The recipe the caller's cell names runs EXACTLY (a sound cell `comfyui|<recipe>`); else the capability's first.
        const ask = req as { recipeId?: string; makerSettings?: MakerChoices };
        const manifest = ask.recipeId
            ? workflows.find((w) => w.id === ask.recipeId) ?? (await discoverWorkflows()).find((w) => w.id === ask.recipeId)
            : workflows[0];
        if (!manifest) throw new Error(`There is no GPU recipe "${ask.recipeId}" installed — nothing was sent.`);
        // Maker settings (owner rule 2026-11-14): the user's choices run last (submitWorkflowGraph applies `setting:<key>`).
        const inputs = { ...mapInputs(req), ...toSettingInputs(ask.makerSettings) };
        const transform = transformWorkflow?.(req);
        const result = await executeWorkflow(manifest, inputs, transform, apiKey || undefined);

        if (result.outputs.length === 0) {
            throw new Error(`ComfyUI workflow produced no output for "${capability}"`);
        }

        const primary = result.outputs[0];
        // Transparency: what REALLY ran (settings + the words the encoder read), from this run's own /history entry.
        const { baseUrl, token } = apiKey ? parseComfyKey(apiKey) : { baseUrl: getComfyUIConfig()?.url, token: undefined };
        const madeWith: MadeWith = baseUrl ? await readMadeWith(baseUrl, result.promptId, manifest, token)
            : { recipe: manifest.id, settings: [], reportsWords: !!manifest.effectivePromptNode, error: 'no GPU address to read the run back from' };
        const out = mapOutput(primary.url, primary.type, req);
        // A result object carries the read-back; a bare value (a URL) is returned as it was.
        return (out !== null && typeof out === 'object' ? { ...out, madeWith } : out) as TResult & { madeWith?: MadeWith };
    };
}
