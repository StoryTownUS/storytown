/* X-Ray tab data — what the /observability X-Ray tab shows. SERVER ONLY.
   OWNED BY THE X-RAY DEVELOPER (src/lib/xray/). The route GET /api/observability/xray calls this
   ONLY after the X-Ray viewer check passed (src/lib/observability/owner.ts → isXRayViewerRequest).

   Two sources:
   - On a developer's computer (`npm run dev`): the evidence files themselves (loadXRayData), so a new recording
     shows on the next refresh.
   - On the live site: xray/snapshot.json, the frozen copy shipped with the release (the live site can only read
     files that ship with it, and never records). Refresh it with `node --experimental-strip-types xray/tools/snapshot.mts`. */

import type { XRayData } from './xray-data';

export type XRayTabData =
    | { ready: false; note: string }
    | { ready: true; data: XRayData; source: 'live' | 'snapshot' };

export async function loadXRayTabData(): Promise<XRayTabData> {
    if (process.env.NODE_ENV === 'development') {
        const { loadXRayData } = await import('./xray-data');
        return { ready: true, data: loadXRayData(), source: 'live' };
    }
    const snapshot = (await import('../../../xray/snapshot.json')).default as unknown as XRayData;
    if (!snapshot?.systems?.length) return { ready: false, note: 'This release ships without an X-Ray snapshot (xray/snapshot.json is empty).' };
    return { ready: true, data: snapshot, source: 'snapshot' };
}
