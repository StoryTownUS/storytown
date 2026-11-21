/* ─── Story Town — ComfyUI recipe discovery, raw JSON (t_07f05153 JOB 1) ───
 * Unfiltered dump of every /workflows manifest.json (capability, title, inputs,
 * outputs, models, requiredNodes — everything). Used by the Studio Bridge's
 * comfyui.ts manifest so the BROWSER side (image-editor-providers.ts,
 * ImageEngineSelect) can discover real capabilities/models the same way the
 * server does — comfyui-loader.ts is fs-backed and can't run client-side, so
 * the client fetches this instead of importing the loader directly.
 * Distinct from /api/look/workflows (which filters to IMAGE-output recipes
 * only, for the Look Workshop picker) — this one is unfiltered, for the bridge.
 */
import { NextResponse } from 'next/server';
import { discoverWorkflows } from '@/lib/ai/comfyui-loader';

export async function GET() {
    const manifests = await discoverWorkflows();
    return NextResponse.json({ manifests });
}
