/* ─── Story Town — "What can my ComfyUI run?" API (t_07f05153 JOB 2) ───
 * POST { comfyUrl } → { recipes: RecipeReadiness[] } — one entry per /workflows
 * recipe, ready ✅ or missing: [models]/[nodes]. The browser calls this (not the
 * server-driven path) when it can reach the box itself; this route exists for the
 * Settings panel, which may run server-side rendering first.
 */
import { NextRequest, NextResponse } from 'next/server';
import { discoverWorkflows } from '@/lib/ai/comfyui-loader';
import { fetchComfyReadiness } from '@/lib/ai/comfyui-readiness';
import { BlockedUrlError } from '@/lib/net-guard'; // comfyui-readiness.ts runs assertFetchableUrl itself
import { COMFY_PRIVATE_ON_LIVE_LINE } from '@/lib/studio-bridge/manifests/comfyui';

export async function POST(req: NextRequest) {
    try {
        const body = await req.json().catch(() => ({}));
        const comfyUrl = (body?.comfyUrl as string | undefined)?.trim();
        const comfyToken = (body?.comfyToken as string | undefined)?.trim() || undefined;
        if (!comfyUrl) {
            return NextResponse.json({ error: 'Missing comfyUrl' }, { status: 400 });
        }
        const manifests = await discoverWorkflows();
        const recipes = await fetchComfyReadiness(comfyUrl, manifests, undefined, comfyToken);
        return NextResponse.json({ recipes });
    } catch (err) {
        if (err instanceof BlockedUrlError) return NextResponse.json({ error: COMFY_PRIVATE_ON_LIVE_LINE }, { status: 400 });
        return NextResponse.json(
            { error: err instanceof Error ? err.message : String(err) },
            { status: 502 },
        );
    }
}
