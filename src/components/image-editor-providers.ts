'use client';

/* ═══════════════════════════════════════════════════════════════
   Image Editor — provider option builder (capability-aware, honest naming)

   The redesigned Image Editor is CAPABILITY-BASED and MODEL-AGNOSTIC. Each tool
   (Generate, Inpaint, Erase, Expand, Upscale, Remove BG) declares a Studio-Bridge
   capability; this helper turns that capability + the user's BYOK keys into the real,
   verified list of picker options — nothing faked.

   NAMING RULE (the owner): a MODEL is not the same as the API-KEY that reaches it.
   "fal.ai" is an AGGREGATOR, not a model. So each option's PRIMARY label is the MODEL
   name (e.g. "Nano Banana Pro", "GPT Image 1") and the SECONDARY line is the ACCESS
   ROUTE (e.g. "Direct · Google", "via fal.ai", "Local · ComfyUI"). The same model can
   legitimately appear twice under different routes — the route label disambiguates.

   Source of truth = the Studio-Bridge registry (already client-reachable). We use
   every key-backed provider shows (owner 2026-11-09: picked = runs; auto = proven first) — proven
   engines first, an untested one carries `untested: true` (the quiet "Not yet test-run" note) and is
   never the default.
   The chosen option's provider id is sent to /api/studio-bridge as `preferredProvider`.
   ═══════════════════════════════════════════════════════════════ */

import type { Capability } from '@/lib/studio-bridge/types';
import { CAPABILITY_CATEGORY } from '@/lib/studio-bridge/types';
import { getProvidersForCapability, getVerifiedProvidersForCapability, PROVIDERS } from '@/lib/studio-bridge/registry';
import { buildKeyBag, resolveKey } from '@/lib/ai/key-bag';
import { getProviderConfig } from '@/lib/providerStore';
import { getCachedComfyReachable, kickoffComfyReachabilityProbe } from '@/lib/studio-bridge/comfy-reachability';
import { retiredPick } from '@/lib/studio-bridge/retired-models';
import { DEFAULT_PICTURE_MODEL } from '@/lib/studio-bridge/default-picture-model';
import { makesPictures } from '@/lib/menu-models-builder';

/** One selectable engine in the editor's model picker. */
export interface EditorProviderOption {
    /** Studio-Bridge provider id — sent as `preferredProvider`. */
    providerId: string;
    /** Concrete model id within that provider (metadata / future model sub-pick). */
    modelId: string;
    /** PRIMARY label — the MODEL name (never the aggregator). */
    modelName: string;
    /** SECONDARY label — HOW you reach it ("Direct · Google", "via fal.ai", "Local · ComfyUI"). */
    route: string;
    /** True for a local ($0) provider (ComfyUI). */
    local: boolean;
    /** Whether this model accepts an explicit MASK (mask brush lights up only for these). */
    supportsMask: boolean;
    /** No-mask outpaint: the engine wants the expand FRAME geometry (canvas size + where the
     *  original sits) instead of a mask (e.g. Bria Expand). Marked by the manifest's model via
     *  `supportedFeatures: ['frame-geometry']` — never a provider-id check. Drives expandPicture's
     *  bridge-dispatch branch in lib/image-tools/picture-actions.ts. */
    expandsByFrame: boolean;
    /** Cheapest price of one run in USD, from the manifest's own costEstimator — set for frame-geometry
     *  engines only, so the "nothing picked" Expand default can take the cheapest (AD-F4). */
    costMin?: number;
    /** Largest supported output size label if the model advertises one (e.g. "4K", "2K"). */
    maxRes?: string;
    /** Hard per-side pixel cap the maker enforces (ModelSpec.maxDimension — BRIDGE hole #43:
     *  an oversized Expand canvas sent past this cap comes back silently shrunk). Undeclared =
     *  no known cap. expandPicture refuses loudly before paying when the frame would exceed it. */
    maxDimension?: number;
    /** True when this is the capability's default (priority 0/1). */
    isDefault: boolean;
    /** No real run on StoryTown yet — still offered and runs when picked; never the default. */
    untested?: boolean;
    /**
     * Live reachability. Always true for a keyed cloud provider (if it's listed here,
     * the key resolved — treat it as reachable). For a local ($0, `local: true`) option
     * this is a REAL probe of the user's ComfyUI box: false means the render PC is off/
     * unreachable right now. House law: never hide it for that — keep it visible, just
     * flagged, so the picker/AD can say "not reachable now — start the PC" instead of
     * letting the user pick it and fail downstream.
     */
    reachable: boolean;
}

/**
 * Map a provider's auth env-var to a human ACCESS-ROUTE label. This is the model-vs-key
 * distinction: the env-var is the KEY that grants access; the label names the route.
 */
function routeLabel(envVar: string, local: boolean): string {
    if (local) return 'Local · your computer';
    switch (envVar) {
        case 'GOOGLE_AI_API_KEY': return 'Direct · Google';
        case 'OPENAI_API_KEY':    return 'Direct · OpenAI';
        case 'BFL_API_KEY':       return 'Direct · BFL';
        case 'FAL_KEY':           return 'via fal.ai';
        case 'REPLICATE_API_TOKEN': return 'via Replicate';
        case 'OPENROUTER_API_KEY': return 'via OpenRouter';
        case 'COMFYUI_URL':       return 'Local · your computer';
        default:                  return 'Direct';
    }
}

/** Derive the biggest resolution the model advertises, as a short label. */
function maxResLabel(sizes?: string[]): string | undefined {
    if (!sizes || sizes.length === 0) return undefined;
    let bestPx = 0;
    for (const s of sizes) {
        const m = /(\d+)\s*[x×]\s*(\d+)/i.exec(s);
        if (m) bestPx = Math.max(bestPx, Math.max(+m[1], +m[2]));
    }
    if (bestPx >= 3840) return '4K';
    if (bestPx >= 2560) return '2K+';
    if (bestPx >= 2048) return '2K';
    if (bestPx >= 1536) return '1.5K';
    if (bestPx >= 1024) return '1K';
    return undefined;
}

/** One run's lowest price from the manifest's own costEstimator (the price the bridge would quote), else the
 *  model's listed costPerUnit. A failing estimator is logged and the listed price used — it only ranks. */
function manifestCostMin(m: (typeof PROVIDERS)[number], capability: Capability, listed?: number): number | undefined {
    try {
        const est = m.costEstimator({ type: 'image', capability, prompt: '' } as never);
        const n = Number(est?.min ?? est?.max);
        if (Number.isFinite(n)) return n;
    } catch (err) {
        console.warn(`[image-editor-providers] ${m.name}: its price could not be estimated, using the listed price`, err);
    }
    return Number.isFinite(listed) ? listed : undefined;
}

/**
 * Build the verified, honestly-named option list for a capability, filtered to the keys
 * the user actually holds (BYOK). Returns [] when nothing is wired/keyed for the
 * capability — the editor then shows an inline "coming soon", never a fake option.
 *
 * Each manifest can advertise multiple models; we flatten to one option per model so the
 * picker can show "Nano Banana 2" and "Nano Banana Pro" as distinct picks under Google.
 */
export function getEditorProviderOptions(capability: Capability): EditorProviderOption[] {
    const keyBag = buildKeyBag(getProviderConfig() as unknown as Record<string, string | undefined>);
    // Proven first (stable), so the default and every "nothing picked" fallback stays on a proven engine.
    // A video manifest sharing a capability id (fal-minimax-h3-max-relight: video 'relight') is not a picture engine.
    // S3-1 (owner ship bar 2026-11-13): a MIXED manifest (Higgsfield: Soul 2 pictures + Cinema Studio video) keeps its
    // per-image models — dropping the whole manifest hid Soul 2 and the AD said "needs its Higgsfield key" with the key in the bag.
    // models-page-fixes (2026-12-11): and never a model whose own jobs are all video (Wan2.1 / Wan 2.2 Animate Replace on
    // wan-replicate, whose door also claims 'text-to-image') — `makesPictures` reads the menus' own per-model job list.
    const pictureModels = (m: ReturnType<typeof getProvidersForCapability>[number]) => (m.videoControls ? m.models.filter(x => x.unit === 'per-image') : m.models).filter(x => makesPictures(m, x));
    const manifests = getProvidersForCapability(capability, keyBag)
        .filter(m => !m.videoControls || pictureModels(m).length > 0)
        .sort((a, b) => Number(b.wireVerified) - Number(a.wireVerified));

    const opts: EditorProviderOption[] = [];
    manifests.forEach((m, mi) => {
        const local = !!m.local;
        const route = routeLabel(m.auth.envVar, local);
        const allModels = m.models.length > 0
            ? pictureModels(m)
            : [{ id: m.id, name: m.name, costPerUnit: 0, unit: 'per-image', supportedFeatures: [], supportedSizes: [] } as (typeof m.models)[number]];
        // Point 1: a local (ComfyUI) manifest's `models` list is EVERY recipe discovered
        // across /workflows, not just the ones for THIS capability (comfyui.ts tags each
        // discovered model with `capability:<id>` in supportedFeatures; the hand-coded
        // legacy fallback carries no tag at all but only ever serves text-to-image — see
        // comfyui.ts's requestTransformer). Keep only recipes that actually DO this job —
        // an LTX video / lip-sync / upscale / LoRA-trainer recipe must never show up in the
        // "make a picture" list. Cloud manifests are already capability-scoped by the
        // registry (one manifest per endpoint), so this filter is a no-op for them.
        const models = local
            ? allModels.filter(model => {
                const tags = model.supportedFeatures || [];
                if (tags.includes(`capability:${capability}`)) return true;
                // The hand-coded fallback graph (comfyui.ts LEGACY_FALLBACK_WORKFLOW) carries
                // no `capability:*` tag — it predates recipe discovery — but only ever serves
                // text-to-image (see comfyui.ts's requestTransformer/asyncLifecycle.submit).
                return model.id === 'civic-standard-v1' && capability === 'text-to-image';
            })
            : allModels;
        // Point 2: live reachability. A local box that's off must stay VISIBLE (house
        // law: never hide a tool — say what's missing) but flagged so the caller can
        // say "not reachable now — start the PC" instead of letting the user pick it
        // and find out only after the generator fails. Fire the (debounced) real probe
        // for next time and read whatever the cache currently knows — never optimistic.
        let reachable = true;
        if (local) {
            const url = resolveKey(keyBag, m.auth.envVar);
            kickoffComfyReachabilityProbe(url);
            reachable = getCachedComfyReachable(url);
        }
        models.forEach((model, si) => {
            const expandsByFrame = (model.supportedFeatures || []).includes('frame-geometry');
            opts.push({
                providerId: m.id,
                modelId: model.id,
                modelName: model.name,
                route,
                local,
                supportsMask: (model.supportedFeatures || []).includes('mask'),
                expandsByFrame,
                ...(expandsByFrame ? { costMin: manifestCostMin(m, capability, model.costPerUnit) } : {}),
                maxRes: maxResLabel(model.supportedSizes),
                ...(model.maxDimension ? { maxDimension: model.maxDimension } : {}),
                // First model of the highest-priority (first) manifest = the capability default.
                isDefault: mi === 0 && si === 0 && m.wireVerified,
                ...(m.wireVerified ? {} : { untested: true }),
                reachable,
            });
        });
    });
    return opts;
}


/* ─── Stored-pick identity (headdev, 2026-10-15): "Nano Banana Pro" and "Nano Banana 2"
   are both Google and share providerId 'nano-banana' — storing/resolving by providerId
   ALONE silently resolves a Pro pick back to the first (2) option. Honesty law: the model
   named is the model that ran. So every store/resolve of a picked engine now round-trips
   providerId + modelId, encoded as "providerId|modelId" (the SAME separator ImageEditLightbox
   already used for its own local state). Old stored values are a bare providerId with no
   '|' — encodeEnginePick never produces that shape, so decodeEnginePick's `storedModel`
   comes back undefined for them and falls through to the first model under that provider,
   i.e. the exact behavior before this fix. Nothing stored before this change breaks. ─── */

/** Encode a picked option into the one string the store persists. */
export function encodeEnginePick(o: EditorProviderOption): string {
    return `${o.providerId}|${o.modelId}`;
}

/** Resolve a stored pick (old bare-providerId shape OR the new "providerId|modelId" shape)
 *  against the live option list. Falls back to the capability default, then the first
 *  option, same precedence every caller used before this fix. */
export function resolveEnginePick(
    options: EditorProviderOption[],
    stored: string | undefined,
): EditorProviderOption | undefined {
    if (stored) {
        // RETIRED-MODELS-SWAP: a saved pick of a retired model opens on its maker's replacement (never the default —
        // that would be a silent swap); pictureCell says the note on the card.
        const [storedProvider, storedModel] = (retiredPick(stored)?.to ?? stored).split('|');
        const match = options.find(
            (o) => o.providerId === storedProvider && (!storedModel || o.modelId === storedModel),
        );
        if (match) return match;
    }
    // Nothing picked (or the pick is gone): the default — but never a local GPU flagged as not reachable
    // right now (switched off) while a model that can actually run is on offer. A picked GPU is still
    // honoured above, so a real pick fails loudly instead of being swapped.
    // Auto never lands on an untested engine (owner 2026-11-09) — it runs only when picked.
    const proven = options.filter((o) => !o.untested);
    const usable = proven.filter((o) => o.reachable !== false);
    // Owner rule: Nano Banana Pro is the default when no stored pick matches — THE one default (model-names-1:
    // studio-bridge/default-picture-model, the same model every Nano Banana door sends when none is picked).
    const nanoBananaPro = usable.find((o) => (DEFAULT_PICTURE_MODEL.byDoor as Record<string, string>)[o.providerId] === o.modelId
        || o.modelName === DEFAULT_PICTURE_MODEL.name);
    if (nanoBananaPro) return nanoBananaPro;
    // AD-F4: nothing picked for an Expand → the cheapest frame-capable engine (no mask needed, answers the exact
    // frame; e.g. Bria Expand) before the mask default (FLUX.1 Fill). Read from manifest flags + costEstimator.
    const byFrame = usable.filter((o) => o.expandsByFrame);
    if (byFrame.length > 0) {
        const price = (o: EditorProviderOption) => (Number.isFinite(o.costMin) ? (o.costMin as number) : Infinity);
        return byFrame.reduce((best, o) => (price(o) < price(best) ? o : best));
    }
    return usable.find((o) => o.isDefault) || usable[0] || proven.find((o) => o.isDefault) || proven[0];
}

/* ─── v1.22 "This tool needs a … key" — the owner: a tool no key can do stays visible and says,
   in plain words, which provider's key unlocks it. Never hidden, never a fake option.
   Derived from the bridge registry (all verified models for the job, ignoring the user's keys),
   so it stays true when bridgedev adds or removes a model. ─── */

/** Human name of the provider/route a key belongs to ("fal.ai", "Google", "OpenAI"…). */
function keyOwnerName(envVar: string, organization: string): string {
    switch (envVar) {
        case 'GOOGLE_AI_API_KEY': return 'Google';
        case 'OPENAI_API_KEY': return 'OpenAI';
        case 'FAL_KEY': return 'fal.ai';
        case 'REPLICATE_API_TOKEN': return 'Replicate';
        case 'OPENROUTER_API_KEY': return 'OpenRouter';
        case 'BFL_API_KEY': return 'Black Forest Labs';
        default: return organization;
    }
}

/** The providers whose key would unlock this job (local ComfyUI excluded — it's a setting, not a key). */
export function keysThatUnlock(capability: Capability): string[] {
    const names: string[] = [];
    for (const m of getVerifiedProvidersForCapability(capability)) {
        if (m.local) continue;
        const n = keyOwnerName(m.auth.envVar, m.organization);
        if (!names.includes(n)) names.push(n);
    }
    return names;
}

const orList = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);

/** Short chip for the top bar: "Needs a fal.ai key". */
export function needsKeyChip(capability: Capability): string {
    const ks = keysThatUnlock(capability);
    return ks.length ? `Needs a ${orList(ks)} key` : 'No model for this yet';
}

/** Full sentence for the tool panel. Says when the user's OTHER keys can't do this job. */
export function missingKeyLine(capability: Capability, toolName: string): string {
    const ks = keysThatUnlock(capability);
    if (!ks.length) return `No model can do ${toolName} yet. It appears here the moment one is added.`;
    // the image keys the user DOES have, so we can say "Google can't do this one"
    const bag = buildKeyBag(getProviderConfig() as unknown as Record<string, string | undefined>) as unknown as Record<string, string | undefined>;
    const have = new Set<string>();
    for (const m of PROVIDERS) {
        if (m.local || m.comingSoon) continue;
        if (!m.capabilities.some((c) => CAPABILITY_CATEGORY[c] === 'image')) continue; // image keys only
        if (bag[m.auth.envVar]) have.add(keyOwnerName(m.auth.envVar, m.organization));
    }
    const yours = [...have].filter((h) => !ks.includes(h));
    const cant = yours.length ? ` ${orList(yours)} can\u2019t do this one.` : '';
    return `${toolName} needs a ${orList(ks)} key.${cant} Add it in Settings \u2192 API keys.`;
}
