/* ─── Story Town — API Route: /api/providers ─── */

import { NextRequest, NextResponse } from 'next/server';
import { getAvailableProviders, checkComfyAvailability } from '@/lib/providers';
import { apiError } from '@/lib/apiResponse';
import { assertFetchableUrl, BlockedUrlError } from '@/lib/net-guard';
import { COMFY_KEY_HEADER, parseComfyKey } from '@/lib/studio-bridge/comfy-auth';

export async function GET(request: NextRequest) {
    try {
        // BYOK (ai-switch-offer 2026-11-29): a GET carries no keys, so nothing is "available" here (the server's env never
        // counts). The live reader (use-vpb-generation) reads only `comfyui`; the engine lists come from the Bridge grid.
        const providers = getAvailableProviders();

        // Directive #68: honor the user-configured ComfyUI URL (?url=...) over env.
        // Only accept a well-formed http(s) origin — this route fetches the URL
        // server-side, so don't let it become a general-purpose proxy.
        let urlOverride: string | undefined;
        // GPU-APP-FIXES: the browser names its machine (address + token) in a header; ?url= stays for old callers.
        const comfyKey = request.headers.get(COMFY_KEY_HEADER);
        const fromHeader = comfyKey ? parseComfyKey(comfyKey) : undefined;
        const rawUrl = fromHeader?.baseUrl || request.nextUrl.searchParams.get('url');
        if (rawUrl) {
            try {
                const parsed = new URL(rawUrl);
                if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                    await assertFetchableUrl(parsed.origin);
                    // Keep a path prefix (a pod gate may serve ComfyUI under one), never a query.
                    urlOverride = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
                }
            } catch (err) {
                if (err instanceof BlockedUrlError) {
                    return NextResponse.json({ error: err.message }, { status: 400 });
                }
                /* malformed URL — ignore, fall back to env */
            }
        }

        // Check ComfyUI connection status in parallel
        const comfyStatus = await checkComfyAvailability(urlOverride, fromHeader?.token);

        return NextResponse.json({
            providers,
            comfyui: comfyStatus,
        });
    } catch (error) {
        return apiError(error, 'Provider check failed');
    }
}
