/* ════════════════════════════════════════════════════════════════
   /api/local-ai/status — is a local Ollama server reachable?
   Used by Settings to show live status + the installed model list,
   and to power the "Test connection" button for the local AD.
   ════════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { assertFetchableUrl } from '@/lib/net-guard';

export async function POST(req: NextRequest) {
    let baseUrl = 'http://localhost:11434';
    try {
        const body = await req.json().catch(() => ({}));
        if (body?.baseUrl && typeof body.baseUrl === 'string') baseUrl = body.baseUrl;
    } catch { /* use default */ }

    const url = `${baseUrl.replace(/\/$/, '')}/api/tags`;
    try {
        await assertFetchableUrl(url);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);

        if (!res.ok) {
            return NextResponse.json({ ok: false, error: `Server responded ${res.status}` }, { status: 200 });
        }
        const data = (await res.json()) as { models?: Array<{ name?: string; details?: { parameter_size?: string } }> };
        const models = (data.models || []).map((m) => ({
            name: m.name || 'unknown',
            size: m.details?.parameter_size,
        }));
        return NextResponse.json({ ok: true, baseUrl, models }, { status: 200 });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'unreachable';
        // Loud, honest failure — the UI shows "not running", never a fake green.
        return NextResponse.json({ ok: false, error: message }, { status: 200 });
    }
}
