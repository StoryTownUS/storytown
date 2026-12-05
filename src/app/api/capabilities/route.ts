/* ═══════════════════════════════════════════════════════════════
   Story Town — Capabilities Discovery API
   Returns all available AI capabilities based on configured API keys.
   The frontend calls this to show/enable UI elements dynamically.

   POST: Send providerKeys in body → full KeyBag resolution (preferred)
   GET:  Falls back to process.env only (for quick checks)
   ═══════════════════════════════════════════════════════════════ */

import { KeyBag, keyBagFromRequest, buildKeyBag, resolveKey } from '@/lib/ai/key-bag';
import { getAvailableVideoCapabilities } from '@/lib/ai/video-router';
import { getAvailableAudioCapabilities } from '@/lib/ai/audio-router';
import { getAvailableLipsyncCapabilities } from '@/lib/ai/lipsync-router';
import { getAvailablePerfTransferCapabilities } from '@/lib/ai/perf-transfer-router';
import { getAvailablePostProcessingCapabilities } from '@/lib/ai/post-processing-router';
import { discoverWorkflows } from '@/lib/ai/comfyui-loader';
import { getCapabilityStatus } from '@/lib/providers';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { accessFor } from '@/lib/studio-bridge/key-access';
import type { Capability } from '@/lib/studio-bridge/types';
import { VIDEO_PROVIDER_CATALOG } from './video-catalog';

/* BRIDGE-S5 (#8): "can my keys run this row?" asks key-access (the manifest's own key),
   not the row's hand envVar. Rows with no Bridge manifest (legacy-only engines, local
   ComfyUI) keep the envVar check until they become manifests. `proven` = the manifest has
   passed a real run (an unproven engine still runs when picked — picked = runs; auto = proven first). */
const CATALOG_TO_MANIFEST: Record<string, string> = { 'ltx-video': 'fal-ltx' };
function rowAccess(p: (typeof VIDEO_PROVIDER_CATALOG)[number], keyBag: KeyBag): { available: boolean; proven?: boolean } {
    const manifest = p.id.startsWith('comfyui') ? undefined : getProviderById(CATALOG_TO_MANIFEST[p.id] ?? p.id);
    const caps = manifest ? p.capabilities.filter(c => manifest.capabilities.includes(c as Capability)) : [];
    if (!manifest || caps.length === 0) return { available: !!(resolveKey(keyBag, p.envVar)?.length) };
    const access = caps.map(c => accessFor(c as Capability, keyBag));
    return {
        available: access.some(a => [...a.ready, ...a.unproven].some(m => m.id === manifest.id)),
        proven: access.some(a => a.ready.some(m => m.id === manifest.id)),
    };
}

/** Sizes + lengths come from the manifest's own videoControls (the ONE list) when it has them; the
 *  hand row only fills in for engines with no manifest controls. (2026-11-09: the hand rows said
 *  Higgsfield makes 1080p — Cinema Studio refuses it — and the MiniMax Reference door only 5–15 s.) */
function rowSizesAndLengths(p: (typeof VIDEO_PROVIDER_CATALOG)[number]): { resolutions: string[]; durations: number[] } {
    const vc = p.id.startsWith('comfyui') ? undefined : getProviderById(CATALOG_TO_MANIFEST[p.id] ?? p.id)?.videoControls;
    const secs = (vc?.durationsSec ?? []).filter((d): d is number => typeof d === 'number');
    return {
        resolutions: vc?.resolutions?.length ? [...vc.resolutions] : p.resolutions,
        durations: secs.length ? secs : p.durations,
    };
}

function getVideoProviders(keyBag: KeyBag) {
    return VIDEO_PROVIDER_CATALOG.map(p => ({
        id: p.id,
        name: p.name,
        desc: p.desc,
        capabilities: p.capabilities,
        ...rowAccess(p, keyBag),
        ...rowSizesAndLengths(p),  // M3.3 + #65 — from the manifest
    }));
}

async function buildResponse(keyBag: KeyBag) {
    const audio = getAvailableAudioCapabilities(keyBag);
    const postProc = getAvailablePostProcessingCapabilities(keyBag);

    // Discover ComfyUI workflows
    const comfyWorkflows = await discoverWorkflows();

    return {
        available: {
            video: getAvailableVideoCapabilities(keyBag),
            voice: audio.voice,
            sfx: audio.sfx,
            music: audio.music,
            lipsync: getAvailableLipsyncCapabilities(keyBag),
            perfTransfer: getAvailablePerfTransferCapabilities(keyBag),
            imageUpscale: postProc.imageUpscale,
            videoUpscale: postProc.videoUpscale,
            segmentation: postProc.segmentation,
        },
        videoProviders: getVideoProviders(keyBag),
        comfyWorkflows: comfyWorkflows.map(w => ({
            id: w.id,
            capability: w.capability,
            description: w.description,
            version: w.version,
        })),
        status: getCapabilityStatus(keyBag), // BYOK: the user's keys, never the server's env
    };
}

/** POST — preferred: receives providerKeys in body for full KeyBag resolution */
export async function POST(request: Request) {
    try {
        const body = await request.json();
        const keyBag = await resolveKeyBag(request, keyBagFromRequest(body)); // KEY-G1 guest pass
        return Response.json(await buildResponse(keyBag));
    } catch (err) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        console.error('[capabilities] POST failed:', err);
        return Response.json({ error: err instanceof Error ? err.message : 'Capabilities check failed' }, { status: 500 });
    }
}

/** GET — fallback: no client keys → empty bag → all providers show unavailable (BYOK correct) */
export async function GET(request: Request) {
    try {
        const keyBag = buildKeyBag(); // No client keys → no provider keys → nothing available
        return Response.json(await buildResponse(keyBag));
    } catch (err) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        console.error('[capabilities] GET failed:', err);
        return Response.json({ error: err instanceof Error ? err.message : 'Capabilities check failed' }, { status: 500 });
    }
}
