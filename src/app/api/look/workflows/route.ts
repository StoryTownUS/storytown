/* Look Workshop (#72 B): list registered ComfyUI workflows + server status. */
import { NextRequest, NextResponse } from 'next/server';
import { discoverWorkflows, readWorkflowGraph } from '@/lib/ai/comfyui-loader';
import { COMFY_KEY_HEADER, comfyAuthHeaders, isPublicComfyHost, parseComfyKey } from '@/lib/studio-bridge/comfy-auth';
import { assertFetchableUrl } from '@/lib/net-guard';

export async function GET(req: NextRequest) {
    /* ?graph=<id> — hand the browser the manifest plus the raw graph so it can run
       the render itself. The server owns the workflows/ directory; it does not own
       the network path to the box. See comfyui-run.ts. */
    const graphId = req.nextUrl.searchParams.get('graph');
    if (graphId) {
        const manifest = (await discoverWorkflows()).find(m => m.id === graphId);
        if (!manifest) {
            return NextResponse.json({ error: `Workflow '${graphId}' not registered.` }, { status: 404 });
        }
        try {
            return NextResponse.json({ manifest, workflow: await readWorkflowGraph(manifest) });
        } catch (e) {
            return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
        }
    }

    const all = await discoverWorkflows();
    // Look Space is the IMAGE workshop — keep video/upscaler recipes (text-image-to-video,
    // two-stage, pixel-upscaler) out of the recipe picker. They belong to Muybridge.
    const workflows = all.filter(m => m.outputs?.some(o => o.type === 'image'));

    // GPU-APP-FIXES: the user's own machine + token (header) — the server env only for a dev box.
    const key = req.headers.get(COMFY_KEY_HEADER);
    const { baseUrl: comfyUrl, token } = key ? parseComfyKey(key) : { baseUrl: process.env.COMFYUI_URL || 'http://localhost:8188', token: undefined };
    let connected = false;
    try {
        if (isPublicComfyHost(comfyUrl) && !token) throw new Error('public address with no token — never probed');
        await assertFetchableUrl(comfyUrl);
        const res = await fetch(`${comfyUrl}/system_stats`, { headers: comfyAuthHeaders(token), signal: AbortSignal.timeout(3000) });
        connected = res.ok;
    } catch { /* unreachable / refused → connected stays false (never a false green) */ }

    return NextResponse.json({ workflows, comfyUrl, connected });
}
