/* GET /api/observability/xray — the X-Ray tab's data. Who: the X-Ray viewers (admins + the X-Ray developer,
   src/lib/admin-accounts.ts), verified on the server from the sign-in token. Anyone else: the same plain 404.
   It never touches users' data and never uses the service key. Data: src/lib/xray/tab-data.ts (X-Ray lane). */

import { NextResponse } from 'next/server';
import { isXRayViewerRequest, notFoundResponse } from '@/lib/observability/owner';
import { loadXRayTabData } from '@/lib/xray/tab-data';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    if (!(await isXRayViewerRequest(req))) return notFoundResponse(req);
    try {
        return NextResponse.json({ ok: true, tab: await loadXRayTabData() }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (e) {
        const error = `The X-Ray data could not load: ${e instanceof Error ? e.message : String(e)}`;
        console.error(`[observability/xray] ${error}`);
        return NextResponse.json({ ok: false, error }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
    }
}
