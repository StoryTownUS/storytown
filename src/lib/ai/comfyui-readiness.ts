/* ═══════════════════════════════════════════════════════════════
   Story Town — "What can my ComfyUI run?" readiness check (t_07f05153 JOB 2)

   A pure function: given the render box's /object_info (installed node
   classes) and /models/<folder> (installed files) responses, decide — per
   recipe — whether it can run. No fs, no Node-only deps: this module is
   imported by both the server API route AND the browser (the box is on the
   user's own tailnet; the server often can't reach it in production — same
   reasoning as comfyui-run.ts).

   ComfyUI's /object_info is keyed by NODE CLASS name (e.g. "LTXVAudioVAEEncode"),
   not by the custom-node PACK name a manifest's requiredNodes names (e.g.
   "ComfyUI-LTXVideo"). There's no reliable "is pack X installed" endpoint, so
   readiness for custom packs is approximated: a pack is considered installed
   when at least one node class whose name matches a known signature for that
   pack is present in /object_info. Packs with no signature registered here
   are reported as an UNKNOWN-but-possibly-missing requirement (conservative:
   flagged as missing) rather than silently assumed present — house law:
   never a silent green "ready".
   ═══════════════════════════════════════════════════════════════ */

import type { WorkflowManifest } from './comfyui-loader';
import { comfyAuthHeaders } from '@/lib/studio-bridge/comfy-auth';
import { assertFetchableUrl } from '@/lib/net-guard';

export interface MissingModel {
    file: string;
    folder: string;
    url: string;
    sizeGB: number;
    license?: string;
}

export interface MissingNode {
    name: string;
    url: string;
}

export interface RecipeReadiness {
    recipeId: string;
    capability: string;
    title: string;
    ready: boolean;
    missingModels: MissingModel[];
    missingNodes: MissingNode[];
}

/** Shape of ComfyUI's GET /object_info response — keyed by node class name. */
export type ObjectInfo = Record<string, unknown>;

/** folder name (e.g. 'checkpoints', 'loras', 'upscale_models') → installed filenames on the box. */
export type InstalledModelsByFolder = Record<string, string[]>;

/**
 * A node-class name whose presence in /object_info proves a custom pack is
 * installed. Grow this table as render-dev adds packs with requiredNodes —
 * each entry's key is the pack name exactly as it appears in a manifest's
 * requiredNodes[].name.
 */
const PACK_SIGNATURE_NODE: Record<string, string> = {
    'ComfyUI-LTXVideo': 'LTXVAudioVAEEncode',
    // Confirmed live against the owner's 3090 box (t_07f05153, 2026-10-13 /object_info probe):
    'ComfyUI-KJNodes': 'LoraExtractKJ',
    'ComfyMath': 'ComfyMathExpression',
    'ComfyUI_essentials': 'ImageRemoveBackground+',
    'ComfyUI-PuLID-Flux-Enhanced': 'PulidFluxModelLoader',
    'ComfyUI-FluxTrainer': 'InitFluxLoRATraining',
};

function packIsInstalled(packName: string, objectInfo: ObjectInfo): boolean {
    const signature = PACK_SIGNATURE_NODE[packName];
    if (signature) return signature in objectInfo;
    // No known signature for this pack — conservative: cannot confirm, so
    // report as present only if a node class with the exact pack name exists
    // (some simple packs register one node with the same name as the repo).
    return packName in objectInfo;
}

/**
 * Checks one recipe's requiredNodes against the box's /object_info keys and its
 * declared `models[]` against the box's installed-file lists per folder.
 * Both checks are name-based (ComfyUI doesn't version node packs or models in a
 * machine-readable way) — a missing entry means "not installed", not "wrong version".
 */
export function checkRecipeReadiness(
    manifest: WorkflowManifest,
    objectInfo: ObjectInfo,
    installedByFolder: InstalledModelsByFolder,
): RecipeReadiness {
    const missingNodes = (manifest.requiredNodes || []).filter(pack => !packIsInstalled(pack.name, objectInfo));

    const missingModels = (manifest.models || []).filter(m => {
        const installed = installedByFolder[m.folder] || [];
        return !installed.some(f => f === m.file || f.replace(/\\/g, '/').endsWith(`/${m.file}`));
    });

    return {
        recipeId: manifest.id,
        capability: manifest.capability,
        title: manifest.title || manifest.id,
        ready: missingNodes.length === 0 && missingModels.length === 0,
        missingModels,
        missingNodes,
    };
}

/** Checks every recipe in `manifests` against one box's state. */
export function checkAllRecipesReadiness(
    manifests: WorkflowManifest[],
    objectInfo: ObjectInfo,
    installedByFolder: InstalledModelsByFolder,
): RecipeReadiness[] {
    return manifests.map(m => checkRecipeReadiness(m, objectInfo, installedByFolder));
}

/** Model folders referenced by at least one recipe — exactly the /models/<folder> calls needed. */
export function foldersNeededBy(manifests: WorkflowManifest[]): string[] {
    const folders = new Set<string>();
    for (const m of manifests) {
        for (const model of m.models || []) folders.add(model.folder);
    }
    return Array.from(folders);
}

/**
 * Fetches /object_info + /models/<folder> for every folder the recipes need, then
 * runs checkAllRecipesReadiness. Isomorphic (browser or server) — reachability of
 * the box is the caller's problem, same contract as comfyui-run.ts.
 * Throws a loud, specific error when the box can't be reached at all (house law:
 * never a silent catch behind a green "ready" state).
 */
export async function fetchComfyReadiness(
    comfyUrl: string,
    manifests: WorkflowManifest[],
    timeoutMs = 10_000,
    token?: string,
): Promise<RecipeReadiness[]> {
    const baseUrl = comfyUrl.replace(/\/+$/, '');
    // Server-side fetch of a user-given address: never the server's own private network on the live site.
    await assertFetchableUrl(baseUrl);

    let objectInfo: ObjectInfo;
    try {
        const res = await fetch(`${baseUrl}/object_info`, { headers: comfyAuthHeaders(token), signal: AbortSignal.timeout(timeoutMs) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        objectInfo = await res.json();
    } catch (err) {
        throw new Error(`Can't reach your ComfyUI at ${baseUrl}: ${err instanceof Error ? err.message : String(err)}`);
    }

    const installedByFolder: InstalledModelsByFolder = {};
    for (const folder of foldersNeededBy(manifests)) {
        try {
            const res = await fetch(`${baseUrl}/models/${encodeURIComponent(folder)}`, { headers: comfyAuthHeaders(token), signal: AbortSignal.timeout(timeoutMs) });
            installedByFolder[folder] = res.ok ? await res.json() : [];
        } catch {
            // A folder ComfyUI doesn't recognize (e.g. a pack isn't installed yet, so its
            // model folder doesn't exist) → empty list, not a hard failure for the whole check.
            installedByFolder[folder] = [];
        }
    }

    return checkAllRecipesReadiness(manifests, objectInfo, installedByFolder);
}
