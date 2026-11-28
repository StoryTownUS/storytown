/* ═══════════════════════════════════════════════════════════════
   ltx-direct-alpha-gen.ts — LTX Alpha Gen on the LTX key (Studio Bridge manifest).

   The SAME model as fal-ltx-alpha-gen.ts (one grid row "LTX Alpha Gen", two doors). Submit/poll
   = ltx-direct.ts's own V2 lifecycle (`ltxAsyncLifecycle`, `__ltxEndpoint` marker), its error
   mapper and key check — imported, never copied a second time. Price/result = fal-ltx-alpha-gen.ts.

   Key:      the user's `ltxDirectKey` from the key bag ONLY (BYOK, house law 1).
   Maker docs (read 2026-11-27):
     https://docs.ltx.io/api-documentation/api-reference/async-video-generation/submit-video-alpha-gen.md
       POST https://api.ltx.io/v2/video-alpha-gen { video_uri } → 202 { id, created_at }
       GET  /v2/video-alpha-gen/{id} → status pending|processing|completed|failed;
            completed: result { matte_video_url (grayscale MP4), cutout_video_url (ProRes 4444 .mov,
            straight alpha) } — signed URLs expire 1 h after the check (the finishing door downloads at once).
       Limits: long side ≤3840, short ≤2160, ≤32:9; ≤3072 frames (short ≤1080), 2800 (≤1440), 720 (4K);
       request body ≤32 MB.
     https://docs.ltx.io/api-documentation/api-reference/upload/create-upload.md
       POST https://api.ltx.io/v1/upload (no body) → { upload_url, storage_uri, required_headers, expires_at };
       PUT the bytes to upload_url with Content-Type + every required_headers entry; use storage_uri as video_uri.
       (Every clip goes this way — never a data URI near the 32 MB body cap.)
     https://docs.ltx.io/pricing — Alpha Gen per second of input by short side: $0.10 ≤1080 (below too),
       $0.25 ≤1440, $1.00 ≤2160.
   wireVerified: FALSE until one real run.
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderManifest, GenerationRequest, VideoGenerationRequest } from '../types';
import { ltxAsyncLifecycle, mapLtxError, validateLtxKey } from './ltx-direct';
import { alphaGenEstimate, alphaGenResult } from './fal-ltx-alpha-gen';

const LTX_BASE = 'https://api.ltx.io';
const ENDPOINT = 'video-alpha-gen';

/** docs.ltx.io create-upload: a data: clip → the maker's own storage, returns `storage_uri` for `video_uri`. */
export async function ltxUpload(dataUrl: string, key: string, doFetch: typeof fetch = fetch): Promise<string> {
    const blob = await (await doFetch(dataUrl)).blob();
    const res = await doFetch(`${LTX_BASE}/v1/upload`, { method: 'POST', headers: { 'Authorization': `Bearer ${key}` } });
    if (!res.ok) throw new Error(mapLtxError(res.status, await res.text()).userMessage);
    const up = await res.json() as { upload_url?: string; storage_uri?: string; required_headers?: Record<string, string> };
    if (!up.upload_url || !up.storage_uri) throw new Error('LTX upload returned no upload_url / storage_uri.');
    const put = await doFetch(up.upload_url, {
        method: 'PUT',
        headers: { 'Content-Type': /^data:([^;,]+)/.exec(dataUrl)?.[1] || 'video/mp4', ...(up.required_headers ?? {}) },
        body: blob,
    });
    if (!put.ok) throw new Error(`LTX upload of the clip failed (HTTP ${put.status}).`);
    return up.storage_uri;
}

export const ltxDirectAlphaGenManifest: ProviderManifest = {
    id: 'ltx-direct-alpha-gen',
    name: 'LTX Alpha Gen · Direct API',
    organization: 'LTX',
    description: 'LTX Alpha Gen on your LTX key — any clip in, a ProRes 4444 cut-out with alpha + a grayscale matte out. No green screen. $0.10/s at 1080p.',

    brandColor: 'hsl(45, 70%, 50%)',
    capabilities: ['video-matte'],
    priority: 1, // behind the fal door (owner 2026-11-27: fal first)
    resolutions: [],
    wireVerified: false,

    auth: {
        type: 'apiKey',
        envVar: 'LTX_DIRECT_API_KEY',
        clientField: 'ltxDirectKey',
        signupUrl: 'https://console.ltx.io',
        validate: validateLtxKey,
        injectAuth: (url, headers, key) => ({ url, headers: { ...headers, 'Authorization': `Bearer ${key}` } }),
    },

    models: [
        {
            id: 'ltx-alpha-gen',
            name: 'LTX Alpha Gen',
            sourceUrl: 'https://docs.ltx.io/api-documentation/api-reference/async-video-generation/submit-video-alpha-gen.md',
            checkedAt: '2026-11-27',
            technicalName: 'LTX Video Alpha Gen (LTX direct API)',
            costPerUnit: 0.10, // 1080p tier; 1440p $0.25, 2160p $1.00 (costEstimator)
            unit: 'per-second',
            supportedFeatures: ['video-matte', 'alpha-output'],
            supportedSizes: [],
            // No outputOptions: the maker offers no format choice (always ProRes 4444 cut-out + MP4 matte).
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const videoUri = vid.sourceVideo || vid.firstFrame || '';
        if (!videoUri) throw new Error('LTX Alpha Gen needs the clip to matte (no source video was sent).');
        return {
            url: `${LTX_BASE}/v2/${ENDPOINT}`,
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: { video_uri: videoUri, __ltxEndpoint: ENDPOINT },
        };
    },

    // poll returns `result` = { matte_video_url, cutout_video_url }
    responseTransformer: (raw: unknown, req: GenerationRequest) => alphaGenResult('ltx-direct-alpha-gen', raw, req),
    responseType: 'json',

    asyncLifecycle: {
        ...ltxAsyncLifecycle,
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            if (typeof reqBody.video_uri === 'string' && reqBody.video_uri.startsWith('data:')) {
                reqBody.video_uri = await ltxUpload(reqBody.video_uri, key);
            }
            return ltxAsyncLifecycle.submit(reqBody, key);
        },
    },

    costEstimator: alphaGenEstimate,
    errorMapper: mapLtxError,
};

export default ltxDirectAlphaGenManifest;
