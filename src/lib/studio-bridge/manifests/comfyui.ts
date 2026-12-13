/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: comfyui (Local GPU / BYO-server)

   Provider: ComfyUI on the user's own machine (Directive #68)
   Capabilities: EVERY image/video/audio capability that has ≥1 recipe
   registered in /workflows (server-side discovery via comfyui-loader.ts).
   t_07f05153: the Studio Bridge now sees ALL of renderdev's /workflows
   recipes, not just a single hard-coded text-to-image graph.
   Auth: none — auth.envVar carries the SERVER URL, not a secret.
         Resolution order: user's stored comfyUrl (via key-bag) only —
         NO process.env.COMFYUI_URL fallback (BYOK house law: the user's own
         config is the only source for a server address that isn't ours).
   Cost: $0 — the user's electricity bill is not our ledger.

   CONTRACT with renderdev (workflows/README.md): each recipe's manifest.json
   `capability` is either an exact Studio Bridge capability id, or an older
   name mapped via comfyui-loader's CAPABILITY_ALIASES. `title` is the
   display name shown in the model picker (no prices — it's free/local).

   Request flow (requestTransformer + execute):
     1. Pick the recipe for the requested capability (+ optional recipe id
        override via providerOptions.comfyRecipeId).
     2. Fill the recipe's declared inputs from the GenerationRequest (prompt,
        negative, seed, width/height from aspect+resolution, source image,
        mask, duration/frames for video) via the role-keyed injection in
        comfyui-run.ts (submitWorkflowGraph/runWorkflowGraph).
     3. Submit through comfy-serial (ONE job at a time; house law).
     4. Video recipes (and anything whose render time can exceed the 110s
        server budget) use asyncLifecycle's submit/poll — the 15-min poll
        ceiling this manifest already declares.
   Output: a direct ComfyUI /view URL on the user's server. The CALLER
   (feature code, not this manifest) fetches it and saves through the normal
   durable path (putMediaToBin + MediaKey) — exactly like every other
   provider's outputUrl; this manifest never touches Node-only storage APIs
   so it stays usable from both server and browser bundles.

   Fallback: when /workflows has no recipe at all for 'text-to-image' (a
   fresh render box, or renderdev's folder temporarily empty), the OLD
   in-code graph (comfyWorkflows.ts, RealVisXL) still works — nothing
   regresses for a user who hasn't pulled renderdev's new recipes yet.
   ═══════════════════════════════════════════════════════════════ */

import { STYLE_LORA_DEFAULT_STRENGTH } from '@/lib/project-lora';
import type {
    ProviderManifest,
    GenerationRequest,
    ImageGenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
    Capability,
    ModelSpec,
} from '../types';
import { checkComfyUIConnection } from '@/lib/providers/comfyui';
import { getComfyWorkflow, injectPromptIntoWorkflow } from '@/lib/comfyWorkflows';
import { submitSerial } from '@/lib/comfy-serial';
import type { WorkflowManifest } from '@/lib/ai/comfyui-loader';
import { submitWorkflowGraph, checkWorkflowHistoryOnce, type ComfyOutput } from '@/lib/ai/comfyui-run';
import { parseComfyKey, assertComfyAuthorized, comfyAuthHeaders, onVercelServer } from '@/lib/studio-bridge/comfy-auth';
import { GPU_SIZE_SCALE, gpuWireSize } from '@/lib/ltx-gpu-tools';
import { a2vRecipeInputs } from '@/lib/ai/a2v-recipe-inputs';
import { toSettingInputs, type MakerChoices } from '@/lib/maker-settings';
import { checkChoices, choicesFromInputs, readMadeWith, type MadeWith } from '@/lib/maker-readback';

// ── Server hooks (NOT a static or dynamic import of comfyui-loader.ts here) ──
// comfyui-loader.ts is fs-backed (reads /workflows off disk). This manifest file
// bundles CLIENT-SIDE too — registry.ts is imported from 'use client' components
// (SettingsPanel.tsx, BrainPicker.tsx, …) — and in `next dev` (no production
// dead-code elimination yet) even a dynamic `import('@/lib/ai/comfyui-loader')`
// guarded by `typeof window === 'undefined'` is still eagerly resolved for the
// BROWSER bundle target, which fails hard ("Module not found: Can't resolve 'fs'").
// Proven live 2026-10-13 (t_07f05153): a `loader()` dynamic-import helper broke
// `next dev` with exactly that error, confirming the module header's original
// warning ("that module is fs-backed... wire it inside submit() when the need
// arrives" — turns out even inside submit() isn't safe).
//
// Fix: comfyui.ts never references comfyui-loader.ts at all. Instead it exposes
// a settable hook object; a SEPARATE file (comfyui-server-wiring.ts) that DOES
// import comfyui-loader is imported ONLY (side-effect) from Next.js Route Handler
// files — which are unambiguously server-only and never bundled for the browser —
// and installs the real implementations once per server process.
export interface ComfyUIServerHooks {
    discoverWorkflows: () => Promise<WorkflowManifest[]>;
    findWorkflowsForCapability: (capability: string) => Promise<WorkflowManifest[]>;
    readWorkflowGraph: (manifest: WorkflowManifest) => Promise<Record<string, unknown>>;
    /** net-guard.ts assertFetchableUrl (node:dns — server only, so it rides in through the wiring file). */
    assertFetchableUrl?: (raw: string) => Promise<unknown>;
}
let _serverHooks: ComfyUIServerHooks | null = null;
/** Called once (side effect) by comfyui-server-wiring.ts, imported from server-only route files. */
export function installComfyUIServerHooks(hooks: ComfyUIServerHooks): void {
    _serverHooks = hooks;
}
/** Loud, specific error — never a silent no-op — when a server-only path runs before wiring. */
function requireServerHooks(): ComfyUIServerHooks {
    if (!_serverHooks) {
        throw new Error(
            "ComfyUI recipe execution needs server hooks installed first — import '@/lib/studio-bridge/manifests/comfyui-server-wiring' (side effect) at the top of the calling API route.",
        );
    }
    return _serverHooks;
}

/** Isomorphic manifest fetch: the installed server hook on the server (once wired),
 *  the JSON API route in the browser (comfyui-loader can't run client-side there).
 *  Used by discovery helpers that BOTH the server (capability routing) and the
 *  client (model picker) need live. Returns [] gracefully, never throws, when the
 *  server hasn't wired hooks yet (e.g. a page SSR pass before any API route ran) —
 *  discovery is best-effort display data, not an execution path (which DOES throw
 *  via requireServerHooks when actually needed, in asyncLifecycle.submit/poll). */
async function fetchAllManifests(): Promise<WorkflowManifest[]> {
    if (typeof window === 'undefined') {
        if (!_serverHooks) return [];
        return _serverHooks.discoverWorkflows();
    }
    try {
        const res = await fetch('/api/comfyui-workflows', { signal: AbortSignal.timeout(5000) });
        if (!res.ok) return [];
        const data = await res.json() as { manifests?: WorkflowManifest[] };
        return data.manifests || [];
    } catch {
        return []; // offline/unreachable dev server → no recipes discovered, never a crash
    }
}

const LEGACY_FALLBACK_WORKFLOW = 'civic-standard-v1';

/** SSRF guard (security hardening 2026-11-27): on Vercel the SERVER must not call a private-network ComfyUI
 *  (cloud metadata, 10.x…). Off Vercel (personal / local install) localhost, LAN and tailnet stay reachable —
 *  that is the point there. The browser calls the user's own box directly and is never checked here. */
export const COMFY_PRIVATE_ON_LIVE_LINE = "The live site's servers can't reach a ComfyUI on a private network. Use a public https address with an access token, or run Story Town on your own computer.";
async function guardComfyUrl(baseUrl: string): Promise<void> {
    if (!onVercelServer()) return;
    const check = requireServerHooks().assertFetchableUrl;
    if (!check) throw new Error('ComfyUI address check is not wired on this server (comfyui-server-wiring.ts) — refusing to call it.');
    try {
        await check(baseUrl);
    } catch (e) {
        if (e instanceof Error && e.name === 'BlockedUrlError') throw new Error(COMFY_PRIVATE_ON_LIVE_LINE);
        throw e;
    }
}

/** Base URL + optional bearer token: the key IS "server URL[#token]" (user's comfyUrl
 *  + comfyToken, via key-bag → encodeComfyKey) → localhost with no token.
 *  BYOK: no process.env.COMFYUI_URL fallback — the user's own Settings value is the
 *  only source. (comfyui-client.ts's browser-side NEXT_PUBLIC_COMFYUI_URL fallback is
 *  a separate, pre-existing convenience for a single-user dev install; left alone —
 *  reported to Axon per t_07f05153's instructions, not touched here.) */
function resolveComfy(key?: string): { baseUrl: string; token?: string } {
    const { baseUrl, token } = parseComfyKey(key || '');
    const resolvedUrl = baseUrl.trim() || 'http://localhost:8188';
    return { baseUrl: resolvedUrl.replace(/\/+$/, ''), token }; // no trailing slash — we append /prompt etc.
}


// ─── "Key" Validation — a reachability probe (the key IS the server URL[#token]) ───
async function validateComfyUrl(key: string): Promise<ValidationResult> {
    const { baseUrl, token } = resolveComfy(key);
    try { await guardComfyUrl(baseUrl); } catch (e) { return { ok: false, reason: (e as Error).message }; }
    const result = await checkComfyUIConnection(baseUrl, token);
    return result.connected
        ? { ok: true }
        : { ok: false, reason: result.error || 'ComfyUI server unreachable' };
}

// ─── Error Mapping ───
function mapComfyError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 400 && (b.includes('node') || b.includes('prompt') || b.includes('ckpt'))) {
        return {
            category: 'invalid_request',
            userMessage: `ComfyUI rejected the workflow: ${(body || '').slice(0, 200)}. Check that the checkpoint and nodes exist on your server.`,
            retryable: false,
        };
    }
    return {
        category: 'unknown',
        userMessage: `ComfyUI error (${status}): ${(body || 'Is your ComfyUI server running?').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

/** Loud, specific "can't reach your box" error — house law: name the address. */
function unreachableError(baseUrl: string, cause: unknown): Error {
    return new Error(`Can't reach your ComfyUI at ${baseUrl}. ${cause instanceof Error ? cause.message : String(cause)}`);
}

// ─── Capability-aware recipe discovery (server-side, cached by comfyui-loader) ───

/** Every capability that has ≥1 recipe registered in /workflows, server-side. */
async function discoveredCapabilities(): Promise<Capability[]> {
    const manifests = await fetchAllManifests();
    const caps = new Set<string>();
    for (const m of manifests) {
        caps.add(m.capability);
        // LTX-2: a text→video recipe with a start-picture input (text-and-image LTX: source_image + use_image) also
        // does image→video — pickRecipe runs it by id when it is the picked engine.
        if (m.capability === 'text-to-video' && m.inputs?.some(i => i.role === 'source_image')) caps.add('image-to-video');
    }
    // The in-code fallback graph always covers text-to-image, even with an
    // empty/missing /workflows dir (a fresh clone, or render-dev mid-upload).
    caps.add('text-to-image');
    return Array.from(caps) as Capability[];
}

/** One ModelSpec per discovered recipe, named by its `title` (t_07f05153 contract).
 *  No prices — it's free/local, same as the original single-model entry. */
async function discoveredModels(): Promise<ModelSpec[]> {
    const manifests = await fetchAllManifests();
    const specs: ModelSpec[] = manifests.map(m => ({
        id: m.id,
        name: m.title || m.id,
        technicalName: m.description,
        costPerUnit: 0,
        unit: 'free',
        supportedFeatures: ['locked-workflow', `capability:${m.capability}`],
        ...(m.referenceImages ? { referenceImages: m.referenceImages } : {}),
    }));
    if (specs.length === 0 || !specs.some(s => s.id === LEGACY_FALLBACK_WORKFLOW)) {
        specs.push({
            id: LEGACY_FALLBACK_WORKFLOW,
            name: 'RealVisXL V5.0 Lightning', // the maker's name (SG161222); was the door's name 'ComfyUI' (model-names-docs)
            technicalName: 'RealVisXL V5.0 Lightning (built-in fallback)',
            sourceUrl: 'https://huggingface.co/SG161222/RealVisXL_V5.0_Lightning',
            checkedAt: '2026-11-24',
            costPerUnit: 0,
            unit: 'free',
            supportedFeatures: ['negative-prompt', 'locked-workflow'],
            supportedAspectRatios: ['16:9', '9:16', '1:1', '4:3', '2.39:1'],
            supportedSizes: ['1024x576', '576x1024', '1024x1024', '1024x768', '1024x428'],
        });
    }
    return specs;
}

/** Picks the recipe to run for a capability. Picked = run (GPU-APP-FIXES, 2026-11-11): the recipe the
 *  director picked (providerOptions.comfyRecipeId, else providerOptions.model — the engine row's model id
 *  IS the recipe id) runs, or the call refuses loudly naming the installed recipes. Nothing picked → the
 *  first-ranked recipe (alias-aware). Never a silent swap to the first one. */
export async function pickRecipe(capability: string, requestedId?: string): Promise<WorkflowManifest | null> {
    const { findWorkflowsForCapability, discoverWorkflows } = requireServerHooks();
    const candidates = await findWorkflowsForCapability(capability);
    if (requestedId) {
        // The grid offered this recipe for this job (e.g. the text+image LTX recipe for image-to-video):
        // run THAT recipe even when its manifest files it under a sibling capability.
        const match = candidates.find(c => c.id === requestedId) ?? (await discoverWorkflows()).find(m => m.id === requestedId);
        if (match) return match;
        throw new Error(
            `The GPU recipe you picked ("${requestedId}") is not installed for "${capability}" — nothing was run. ` +
            `Installed: ${candidates.map(c => c.title || c.id).join(', ') || 'none'}. Pick one of those.`,
        );
    }
    return candidates[0] ?? null;
}

// ─── Platform → base resolution (image), same ~1MP SDXL-class target as the
// legacy in-code graph (comfyWorkflows.ts PLATFORM_SIZES) — diffusion models
// degrade well above native res; going higher is the dedicated 'upscale'
// recipe's job, not this one's. ───
const IMAGE_BASE_SIZES: Record<string, { width: number; height: number }> = {
    '9:16': { width: 768, height: 1344 },
    '16:9': { width: 1344, height: 768 },
    '1:1': { width: 1024, height: 1024 },
    '4:3': { width: 1152, height: 896 },
    '3:4': { width: 896, height: 1152 },
    '2.39:1': { width: 1536, height: 640 },
};

// ─── Platform → video resolution (short-edge driven, divisible by 32 for LTX). ───
const VIDEO_RESOLUTION_HEIGHT: Record<string, number> = {
    '720p': 544,     // LTX base-res convention used by renderdev's recipes (960x544 -> upscale 1920x1088)
    '1080p': 1088,
    '1440p': 1440,
    '4k': 2144,
};

function videoDims(aspectRatio: string | undefined, resolution: string | undefined): { width: number; height: number } {
    const h = VIDEO_RESOLUTION_HEIGHT[resolution || '1080p'] ?? VIDEO_RESOLUTION_HEIGHT['1080p'];
    const portrait = aspectRatio === '9:16';
    const w = Math.round((portrait ? h * (9 / 16) : h * (16 / 9)) / 32) * 32;
    return portrait ? { width: w, height: h } : { width: h === w ? h : Math.round(h * (16 / 9) / 32) * 32, height: h };
}

/** The Ingredients prompt in the LoRA card's own format (its HF examples): each sheet panel by its place on the
 *  grid the recipe builds (1 | 2 on the top row, 3 = the full-width bottom row), then the shot. */
export function ingredientsPrompt(labels: readonly string[], action: string): string {
    const pos = labels.length === 1 ? ['Sheet'] : labels.length === 2 ? ['Left', 'Right'] : ['Top Row Left', 'Top Row Right', 'Bottom Row'];
    return `### Reference Sheet Description ${labels.map((l, i) => `**${pos[i]}:** ${l}.`).join(' ')} ### Target Description ${action}`;
}

/** Builds the `inputs` map submitWorkflowGraph expects, from a GenerationRequest.
 *  Only fields the recipe actually DECLARES get used (submitWorkflowGraph skips
 *  anything whose role/fieldName isn't present in manifest.inputs) — this function
 *  can offer every role it knows about; unused ones are simply ignored. */
function buildRecipeInputs(req: GenerationRequest): Record<string, string | number | boolean> {
    const opts = (req.providerOptions ?? {}) as Record<string, unknown>;
    const inputs: Record<string, string | number | boolean> = {
        prompt: req.prompt,
        text: req.prompt,
    };
    if (typeof opts.negativePrompt === 'string') {
        inputs.negative_prompt = opts.negativePrompt;
        inputs.negativePrompt = opts.negativePrompt;
        inputs['setting:negativePrompt'] = opts.negativePrompt; // the recipe's negativePrompt setting runs last (maker-recipes)
    }
    if (typeof opts.seed === 'number') inputs.seed = opts.seed;
    // Maker settings (owner rule 2026-11-14): the shot's choices for this recipe → `setting:<key>` (submitWorkflowGraph applies them).
    if (opts.makerSettings && typeof opts.makerSettings === 'object') Object.assign(inputs, toSettingInputs(opts.makerSettings as MakerChoices));
    // The shot's Style LoRA → the recipe's LoraLoaderModelOnly after the model loader (roles style_lora + lora_strength).
    if (typeof opts.styleLora === 'string' && opts.styleLora) {
        inputs.style_lora = opts.styleLora;
        inputs.lora_strength = typeof opts.styleLoraStrength === 'number' ? opts.styleLoraStrength : STYLE_LORA_DEFAULT_STRENGTH; // Lightricks' default 1.0
    }
    // Motion Track: the drawn paths as the official LTXVSparseTrackEditor.points_store (role motion_tracks) and their
    // strength (the recipe's guideStrength setting, set in execute only for a recipe that declares motion_tracks).
    if (typeof opts.motionTracks === 'string') {
        inputs.motion_tracks = opts.motionTracks;
        if (typeof opts.motionTrackStrength === 'number') inputs.motion_track_strength = opts.motionTrackStrength;
    }

    if (req.type === 'image') {
        const imgReq = req as ImageGenerationRequest;
        const dims = IMAGE_BASE_SIZES[req.aspectRatio || '16:9'] || IMAGE_BASE_SIZES['16:9'];
        inputs.width = dims.width;
        inputs.height = dims.height;
        if (imgReq.image) inputs.source_image = imgReq.image;
        else if (imgReq.imageUrl) inputs.source_image = imgReq.imageUrl;
        if (imgReq.mask) inputs.mask = imgReq.mask;
        else if (imgReq.maskUrl) inputs.mask = imgReq.maskUrl;
        inputs.image = inputs.source_image as string | number | boolean ?? '';
        if (!inputs.image) delete inputs.image;
        if (!inputs.source_image) delete inputs.source_image;
    } else if (req.type === 'video') {
        const vidReq = req as VideoGenerationRequest;
        // LTX-1: the exact pixels asked (videoCell's send.width/height) win over the preset table.
        const exact = Number(opts.width) > 0 && Number(opts.height) > 0;
        const dims = exact ? { width: Number(opts.width), height: Number(opts.height) } : videoDims(req.aspectRatio, vidReq.resolution);
        inputs.width = dims.width;
        inputs.height = dims.height;
        inputs.motion_prompt = req.prompt;
        if (vidReq.firstFrame) inputs.source_image = vidReq.firstFrame;
        if (vidReq.duration) inputs.duration = vidReq.duration;
        if (vidReq.fps) { inputs.fps = vidReq.fps; inputs['setting:fps'] = vidReq.fps; } // a recipe's fps setting runs last; off its list = loud
        // A shot made FROM sound (Klotho: the music + a First frame + the Style LoRA above): the ONE A2V reader the lip-sync
        // door uses too (docs/ad/a2v-music-shot.md) — the sound, the first frame, the length on LTX's frame grid.
        if (req.capability === 'audio-to-video') {
            const audio = vidReq.audio || vidReq.audioUrl || (vidReq.audioBase64 ? `data:${vidReq.audioMimeType || 'audio/mpeg'};base64,${vidReq.audioBase64}` : undefined);
            Object.assign(inputs, a2vRecipeInputs({ audio, image: vidReq.firstFrame, seconds: vidReq.audioDurationSec ?? vidReq.duration }));
        }
        if (typeof opts.useImage === 'boolean') inputs.use_image = opts.useImage;
        else if (vidReq.firstFrame) inputs.use_image = true;
        inputs.short_side = Math.min(dims.width, dims.height); // a recipe whose official resize is "scale shorter side" keeps the size
        // INGREDIENTS (owner: "bring the characters into the location"): Story Bible pictures = the reference sheet's
        // panels, left to right; the words follow the LoRA README's two-part prompt. Only a recipe that declares
        // referenceImages gets them (videoReferencePlan decides before anything is sent).
        const refs = vidReq.referenceImages ?? [];
        if (refs.length) {
            refs.slice(0, 3).forEach((r, i) => { inputs[i ? `reference_image_${i + 1}` : 'reference_image'] = r.url; });
            inputs.prompt = ingredientsPrompt(refs.slice(0, 3).map(r => r.label), req.prompt);
            inputs.text = inputs.prompt;
        }
        // ONE-DOOR (owner 2026-12-08): a clip-in GPU engine on a tool card (the Upscale card) — the clip goes to the
        // recipe's source_video role, and the card's recipe inputs (finishing-tool gpuUpscaleOptions = gpuToolInputs)
        // win over the generic ones above (short_side, prompt, output size).
        if (vidReq.sourceVideo) inputs.source_video = vidReq.sourceVideo;
        if (opts.recipeInputs && typeof opts.recipeInputs === 'object') Object.assign(inputs, opts.recipeInputs as Record<string, string | number>);
    }

    return inputs;
}

// ─── Async-job encoding: pollUrl carries "baseUrl|||promptId|||recipeId". NEVER put
// the comfy token here — pollUrl rides inside the pollToken that /api/studio-bridge
// returns to and later re-accepts from the CLIENT (route.ts encodePollToken/decodePollToken),
// so anything placed here is visible in the browser/network tab. The token is instead
// re-resolved from the `key` parameter asyncLifecycle.poll already receives — it's
// re-read from keyBag on every poll call because the client always resends providerKeys
// fresh (BYOK invariant, route.ts's comment above keyBagFromRequest). ───
function encodePollUrl(baseUrl: string, promptId: string, recipeId: string): string {
    return `${baseUrl}|||${promptId}|||${recipeId}`;
}
function decodePollUrl(pollUrl: string): { baseUrl: string; promptId: string; recipeId: string } {
    const [baseUrl, promptId, recipeId] = pollUrl.split('|||');
    return { baseUrl, promptId, recipeId };
}

async function findManifestById(recipeId: string): Promise<WorkflowManifest | null> {
    const { discoverWorkflows } = requireServerHooks();
    const all = await discoverWorkflows();
    return all.find(m => m.id === recipeId) || null;
}

function outputsToResult(outputs: ComfyOutput[], req: GenerationRequest): GenerationResult {
    const primary = outputs[0];
    if (!primary?.url) throw new Error('ComfyUI returned no output');
    return {
        provider: 'comfyui',
        capability: req.capability,
        // Direct /view URL on the user's server. The browser fetches it client-side
        // (CSP connect-src allows localhost / *.ts.net / the dev tailnet IP). No
        // public CDN URL exists for a local machine.
        outputUrl: primary.url,
        cdnUrl: undefined,
        cost: 0,
        metadata: { model: primary.type === 'video' ? 'comfyui-recipe' : 'comfyui-recipe', outputs },
    };
}

// ─── The Manifest ───

export const comfyUIManifest: ProviderManifest = {
    id: 'comfyui',
    name: 'ComfyUI (Local)',
    organization: 'ComfyUI',
    description: 'Your own GPU via ComfyUI — free, private. Point Story Town at your server (Tailscale MagicDNS or localhost). Advertises every image/video capability that has a recipe installed on your box.',

    brandColor: 'hsl(150, 50%, 45%)',

    // Surface 1: Capabilities — t_07f05153: discovered server-side from /workflows,
    // NOT a hard-coded single-entry list. getProvidersForCapability() calls into
    // registry.ts synchronously, so this starts with the safe default (text-to-image,
    // the one capability the in-code fallback always covers) and the ASYNC accessor
    // below (comfyuiDiscoveredCapabilities) is what callers that can await should use
    // to get the full discovered set. See registry.ts's comfyui-aware wrapper.
    capabilities: ['text-to-image'],
    priority: 0, // local beats every cloud provider when enabled

    resolutions: ['720p', '1080p', '1440p', '4k'],
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '2.39:1'],
    wireVerified: true, // local is deterministic (§2.1)
    local: true,

    // Surface 2: Auth — none. envVar carries the server URL.
    auth: {
        type: 'none',
        envVar: 'COMFYUI_URL',
        clientField: 'comfyUrl',
        signupUrl: 'https://www.comfy.org/',
        validate: validateComfyUrl,
        injectAuth: (url, headers) => ({ url, headers }), // no credentials
    },

    // Surface 3: Models — one per discovered recipe + the legacy fallback.
    // Synchronous default (registry init can't await fs) — discoveredModels() above
    // is the live, async source of truth; getComfyModels() below exposes it.
    models: [
        {
            id: LEGACY_FALLBACK_WORKFLOW,
            name: 'ComfyUI',
            sourceUrl: 'https://huggingface.co/SG161222/RealVisXL_V5.0_Lightning',
            checkedAt: '2026-11-24',
            technicalName: 'RealVisXL V5.0 Lightning',
            costPerUnit: 0,
            unit: 'free',
            supportedFeatures: ['negative-prompt', 'locked-workflow'],
            supportedAspectRatios: ['16:9', '9:16', '1:1', '4:3', '2.39:1'],
            supportedSizes: ['1024x576', '576x1024', '1024x1024', '1024x768', '1024x428'],
        },
    ],

    // Surface 4: Request Transformer — pick the recipe (or the legacy in-code
    // graph when no /workflows recipe exists for this capability), build its
    // declared inputs. NOTE: because recipe discovery is async and this
    // interface is sync, the actual input-building happens in `execute` below
    // (asyncLifecycle.submit / the sync fetch path); this transformer's job is
    // only to produce a STABLE, inspectable body for buildSentInfo/"Also sent".
    requestTransformer: (req: GenerationRequest) => {
        const opts = (req.providerOptions ?? {}) as { comfyWorkflow?: string; comfyRecipeId?: string; model?: string; negativePrompt?: string };
        // Picked = run: the engine row's model id is the recipe id (GPU-APP-FIXES).
        const recipeId = opts.comfyRecipeId || opts.model;
        // Legacy text-to-image graph path (no recipe discovery needed — kept as the
        // guaranteed synchronous fallback described in the module header).
        if (req.capability === 'text-to-image' && (opts.comfyWorkflow || recipeId === LEGACY_FALLBACK_WORKFLOW)) {
            const workflowName = opts.comfyWorkflow || LEGACY_FALLBACK_WORKFLOW;
            const template = getComfyWorkflow(workflowName);
            if (!template) throw new Error(`ComfyUI workflow '${workflowName}' not found`);
            const workflow = injectPromptIntoWorkflow(
                template,
                req.prompt,
                req.aspectRatio || '16:9',
                opts.negativePrompt,
                req.type === 'image' ? (req as ImageGenerationRequest).resolution : undefined,
            );
            return {
                url: '/prompt',
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: { prompt: workflow, __comfyRecipeId: LEGACY_FALLBACK_WORKFLOW },
            };
        }

        // Recipe path: inputs are built honestly (buildRecipeInputs), the actual
        // workflow-graph injection + submit happens in execute()/asyncLifecycle —
        // this body is what "Also sent" displays.
        const inputs = buildRecipeInputs(req);
        return {
            url: '/prompt', // relative — asyncLifecycle.submit resolves against the base URL
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: {
                prompt: inputs.prompt,
                negative_prompt: inputs.negative_prompt,
                image: inputs.source_image ?? inputs.image,
                __comfyRecipeId: recipeId,
                __comfyCapability: req.capability,
                __comfyInputs: inputs,
            },
        };
    },

    // Surface 5: Response Transformer — poll result → GenerationResult
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { url?: string; outputs?: ComfyOutput[]; madeWith?: MadeWith };
        if (data?.outputs?.length) {
            const r = outputsToResult(data.outputs, req);
            return data.madeWith ? { ...r, metadata: { ...r.metadata, madeWith: data.madeWith } } : r;
        }
        if (!data?.url) throw new Error('ComfyUI returned no output');
        return {
            provider: 'comfyui',
            capability: req.capability,
            outputUrl: data.url,
            cdnUrl: undefined,
            cost: 0,
        };
    },

    // Surface 6: Async Lifecycle — submit via the recipe path (or the legacy
    // graph when the body carries __comfyRecipeId === LEGACY_FALLBACK_WORKFLOW
    // / a raw { prompt: workflow } body), poll /history/{prompt_id}.
    // Video recipes (and anything whose render exceeds the server's 110s
    // single-request budget) MUST go through this path — one 3090, one job,
    // waiting is free (§2.1).
    asyncLifecycle: {
        // One local GPU runs jobs serially; a video job ahead can hold the queue
        // for minutes. Waiting is free — 15 min, matching the MAX_POLL_ATTEMPTS
        // precedent in src/lib/providers/comfyui.ts.
        pollTimeoutMs: 15 * 60 * 1000,

        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const { baseUrl, token } = resolveComfy(key);
            assertComfyAuthorized(baseUrl, token);
            await guardComfyUrl(baseUrl);

            // ── Legacy in-code graph: body already carries the full ComfyUI prompt. ──
            if (reqBody.__comfyRecipeId === LEGACY_FALLBACK_WORKFLOW && reqBody.prompt) {
                let res: Response;
                try {
                    res = await submitSerial(baseUrl, () => fetch(`${baseUrl}/prompt`, {
                        method: 'POST',
                        headers: comfyAuthHeaders(token, { 'Content-Type': 'application/json' }),
                        body: JSON.stringify({ prompt: reqBody.prompt }),
                    }), comfyAuthHeaders(token));
                } catch (err) {
                    throw unreachableError(baseUrl, err);
                }
                if (!res.ok) {
                    const err = await res.text();
                    throw new Error(mapComfyError(res.status, err).userMessage);
                }
                const data = await res.json() as { prompt_id?: string };
                if (!data.prompt_id) throw new Error('ComfyUI returned no prompt_id');
                return {
                    jobId: data.prompt_id,
                    pollUrl: encodePollUrl(baseUrl, data.prompt_id, LEGACY_FALLBACK_WORKFLOW),
                };
            }

            // ── Recipe path: resolve the manifest + graph, inject declared inputs, submit. ──
            const capability = (reqBody.__comfyCapability as string) || 'text-to-image';
            const requestedId = reqBody.__comfyRecipeId as string | undefined;
            const recipe = await pickRecipe(capability, requestedId);
            if (!recipe) {
                throw new Error(
                    `No ComfyUI recipe installed for "${capability}". Ask render-dev to add a workflow to /workflows with capability: "${capability}" in its manifest.json.`,
                );
            }
            const { readWorkflowGraph } = requireServerHooks();
            const graph = await readWorkflowGraph(recipe);
            const inputs = { ...((reqBody.__comfyInputs as Record<string, string | number | boolean>) || {}) };
            if (typeof inputs.motion_track_strength === 'number' && recipe.inputs.some((i) => i.role === 'motion_tracks')) {
                inputs['setting:guideStrength'] = inputs.motion_track_strength;
            }
            // LTX-1: width/height are the MADE size (a two-stage graph halves it for stage 1 inside — gpuWireSize = identity).
            if (typeof inputs.width === 'number' && typeof inputs.height === 'number' && GPU_SIZE_SCALE[recipe.id]) {
                Object.assign(inputs, gpuWireSize(recipe.id, inputs.width, inputs.height));
            }

            checkChoices(recipe, choicesFromInputs(inputs)); // a refused choice is loud, before the GPU sees anything
            let submitted: { promptId: string };
            try {
                submitted = await submitWorkflowGraph(baseUrl, recipe, graph, inputs, undefined, token);
            } catch (err) {
                if (err instanceof TypeError) throw unreachableError(baseUrl, err); // fetch() network failure
                throw err; // manifest-level errors (missing required input, ComfyUI /prompt validation) stay loud + specific
            }
            return {
                jobId: submitted.promptId,
                pollUrl: encodePollUrl(baseUrl, submitted.promptId, recipe.id),
            };
        },

        // Terminal-state handling (poll law #67v2): error status / completed-without-output
        // → throw; transient HTTP failures → { done: false } and the dispatcher's
        // wall-clock ceiling caps retries.
        poll: async (pollUrl: string, key: string) => {
            const { baseUrl, promptId, recipeId } = decodePollUrl(pollUrl);
            const { token } = resolveComfy(key);
            await guardComfyUrl(baseUrl); // pollUrl can come back from the browser — check its address too

            if (recipeId === LEGACY_FALLBACK_WORKFLOW) {
                const { checkComfyHistoryOnce } = await import('@/lib/providers/comfyui');
                const check = await checkComfyHistoryOnce(baseUrl, promptId, token);
                return check.done ? { done: true, result: check } : { done: false };
            }

            const recipe = await findManifestById(recipeId);
            if (!recipe) throw new Error(`ComfyUI recipe "${recipeId}" is no longer registered — cannot poll its outputs.`);
            const check = await checkWorkflowHistoryOnce(baseUrl, promptId, recipe.outputs, token);
            // Maker transparency: the settings that RAN + the words that reached the model, from the GPU's own record.
            return check.done ? { done: true, result: { outputs: check.outputs, madeWith: await readMadeWith(baseUrl, promptId, recipe, token) } } : { done: false };
        },
    },

    // Surface 7: Cost — local GPU, $0
    costEstimator: (): CostEstimate => ({ min: 0, max: 0, unit: 'free (local GPU)' }),

    // Surface 8: Error Mapper
    errorMapper: mapComfyError,
};

// ─── Live capability/model discovery — exported for registry.ts to merge into
// the synchronous PROVIDERS list at startup (and refreshed per the loader's
// short TTL cache so a render-dev drop-in shows up without a server restart). ───
export async function getComfyUIDiscoveredCapabilities(): Promise<Capability[]> {
    return discoveredCapabilities();
}
export async function getComfyUIDiscoveredModels(): Promise<ModelSpec[]> {
    return discoveredModels();
}

/**
 * Mutates comfyUIManifest.capabilities/models IN PLACE from the current /workflows
 * discovery. `capabilities`/`models` on the exported const are plain arrays — every
 * importer holds the SAME manifest object (registry.ts included), so this is the one
 * place that needs to run before a capability lookup to make "discovered server-side"
 * real rather than aspirational. Cheap: comfyui-loader's own TTL cache means this is a
 * no-op fs read on every call except once per ~10s. Isomorphic (fetchAllManifests
 * branches server vs browser) — safe to call from either side.
 */
export async function syncComfyUICapabilities(): Promise<void> {
    const [caps, models] = await Promise.all([discoveredCapabilities(), discoveredModels()]);
    comfyUIManifest.capabilities = caps;
    comfyUIManifest.models = models;
}

// Fire a sync immediately on module load (server: real fs read; browser: the API
// route) so the FIRST capability lookup of a session already sees discovered
// recipes — registry.ts also re-triggers this (debounced) on every lookup so a
// render-dev drop-in surfaces without a restart, but we don't want the very first
// render to race an empty capabilities array.
let _syncing: Promise<void> | null = null;
export function kickoffComfyUISync(): void {
    if (_syncing) return;
    _syncing = syncComfyUICapabilities()
        .catch(err => console.warn('[comfyui manifest] capability discovery failed (non-fatal):', err))
        .finally(() => { _syncing = null; });
}
kickoffComfyUISync();
