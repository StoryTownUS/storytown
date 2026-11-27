/* ─── Story Town — API Route: /api/look/references ─── */
/* The Look Space reference browser — visual IDEAS, not film titles.
 *   POST  → search Pexels photos by query + palette (color) + orientation.
 *           Key is BYOK (user-only, via keyBag). TMDB film stills were dropped:
 *           the room needs mood/visual references, not specific movies (posters
 *           are reserved for the future Key Art feature, #73).
 *   GET ?proxy=<url> → CORS-safe image-byte proxy (Pexels CDN doesn't guarantee
 *           CORS), so a picked photo → File → drops into the canvas pipeline.
 */

import { NextRequest, NextResponse } from 'next/server';
import { keyBagFromRequest, resolveKey } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';

const HOST_ALLOW = new Set(['images.pexels.com']);
const PEXELS_COLORS = new Set(['red', 'orange', 'yellow', 'green', 'turquoise', 'blue',
    'violet', 'pink', 'brown', 'black', 'gray', 'white']);
const PEXELS_ORIENTATIONS = new Set(['landscape', 'portrait', 'square']);

interface Ref {
    id: string;
    title: string;
    thumbUrl: string;
    fullUrl: string;
}

async function searchPexels(q: string, key: string, color?: string, orientation?: string): Promise<Ref[]> {
    const params = new URLSearchParams({ query: q, per_page: '40' });
    if (orientation && PEXELS_ORIENTATIONS.has(orientation)) params.set('orientation', orientation);
    // color accepts a Pexels name or a #hex — pass names we know; hex if it looks like one.
    if (color && (PEXELS_COLORS.has(color) || /^#?[0-9a-f]{6}$/i.test(color))) params.set('color', color);
    const r = await fetch(`https://api.pexels.com/v1/search?${params.toString()}`, {
        headers: { Authorization: key },
    });
    if (!r.ok) throw new Error(`Pexels search failed (${r.status})`);
    const d = await r.json();
    return (d.photos || [])
        .map((p: any): Ref => ({
            id: `pexels-${p.id}`,
            title: p.alt || p.photographer || 'Photo',
            thumbUrl: p.src?.medium,
            fullUrl: p.src?.large2x || p.src?.large || p.src?.original,
        }))
        .filter((r: Ref) => r.thumbUrl && r.fullUrl);
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json() as {
            q?: string; color?: string; orientation?: string; providerKeys?: Record<string, string>;
        };
        const q = (body.q || '').trim();
        if (!q) return NextResponse.json({ error: 'Type something to search.' }, { status: 400 });

        const keyBag = await resolveKeyBag(request, keyBagFromRequest(body));
        const pexelsKey = resolveKey(keyBag, 'PEXELS_API_KEY');
        if (!pexelsKey) {
            return NextResponse.json(
                { error: 'Add your Pexels key in Settings to browse references.', needKeys: ['Pexels'] },
                { status: 400 },
            );
        }

        const refs = await searchPexels(q, pexelsKey, body.color, body.orientation);
        return NextResponse.json({ refs });
    } catch (error) {
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        const message = error instanceof Error ? error.message : 'Reference search failed';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}

export async function GET(request: NextRequest) {
    const target = request.nextUrl.searchParams.get('proxy');
    if (!target) return NextResponse.json({ error: 'Missing proxy url' }, { status: 400 });

    let host: string;
    try { host = new URL(target).host; } catch { return NextResponse.json({ error: 'Bad url' }, { status: 400 }); }
    if (!HOST_ALLOW.has(host)) return NextResponse.json({ error: 'Host not allowed' }, { status: 403 });

    const r = await fetch(target);
    if (!r.ok) return NextResponse.json({ error: `Fetch failed (${r.status})` }, { status: 502 });

    const buf = await r.arrayBuffer();
    return new NextResponse(buf, {
        status: 200,
        headers: {
            'Content-Type': r.headers.get('content-type') || 'image/jpeg',
            'Cache-Control': 'public, max-age=3600',
        },
    });
}
