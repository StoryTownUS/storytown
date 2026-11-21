/* fal storage — client upload (initiate → PUT). Lives beside the fal manifests (like
   higgsfield-upload.ts) so the one door owns every fal host.
   Real run 2026-11-06 (Axon): the owner's ordinary fal API key gets 403 "not permitted" from
   api.fal.ai/v1/serverless/files/upload (admin-scope only) but this path — the one fal's own
   client library uses — works with it and returns a public https://v3b.fal.media URL.
   H-RUN-96 (live 2026-11-11: Shot 1's 1280×720 5 s clip → fal said "too large" on the simple upload):
   the SAME path fal's own client (@fal-ai/client storage.js, read 2026-11-11) uses for big files —
   above 90 MB it is multipart: `initiate-multipart` → PUT 10 MB parts to `<upload_url>/<n>` → POST
   `<upload_url>/complete` with {parts:[{partNumber, etag}]}. fal's CDN docs (fal.ai/docs/documentation/
   model-apis/fal-cdn) state no upload size limit ("no file type restrictions at the upload level"). */

const BASE = 'https://rest.alpha.fal.ai/storage/upload';
/** fal's own client: multipart above 90 MB, 10 MB parts. */
export const FAL_MULTIPART_OVER_BYTES = 90 * 1024 * 1024;
const PART_BYTES = 10 * 1024 * 1024;

async function initiate(kind: 'initiate' | 'initiate-multipart', mimeType: string, fileName: string, apiKey: string, f: typeof fetch): Promise<{ upload_url: string; file_url: string }> {
    const init = await f(`${BASE}/${kind}?storage_type=fal-cdn-v3`, {
        method: 'POST',
        headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ content_type: mimeType, file_name: fileName }),
    });
    if (!init.ok) {
        throw new Error(`fal CDN upload failed: your fal key isn't allowed to upload files (HTTP ${init.status}).`);
    }
    const { upload_url, file_url } = await init.json() as { upload_url?: string; file_url?: string };
    if (!upload_url || !file_url) throw new Error('fal CDN upload failed: fal returned no upload address.');
    return { upload_url, file_url };
}

async function multipart(bytes: Uint8Array, mimeType: string, fileName: string, apiKey: string, f: typeof fetch): Promise<string> {
    const { upload_url, file_url } = await initiate('initiate-multipart', mimeType, fileName, apiKey, f);
    const u = new URL(upload_url);
    const parts: Array<{ partNumber: number; etag: string }> = [];
    for (let i = 0, n = 1; i < bytes.length; i += PART_BYTES, n++) {
        const put = await f(`${u.origin}${u.pathname}/${n}${u.search}`, { method: 'PUT', body: bytes.slice(i, i + PART_BYTES) });
        if (!put.ok) throw new Error(`fal CDN upload failed on part ${n} (PUT ${put.status}).`);
        const p = await put.json() as { partNumber?: number; etag?: string };
        if (!p.etag) throw new Error(`fal CDN upload failed: part ${n} came back without an etag.`);
        parts.push({ partNumber: p.partNumber ?? n, etag: p.etag });
    }
    const done = await f(`${u.origin}${u.pathname}/complete${u.search}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parts }),
    });
    if (!done.ok) throw new Error(`fal CDN upload failed to finish (HTTP ${done.status}).`);
    console.log(`[fal-cdn-upload] OK via multipart (${parts.length} parts) → ${file_url.slice(0, 60)}…`);
    return file_url;
}

export async function falClientUpload(bytes: Buffer | Uint8Array, mimeType: string, fileName: string, apiKey: string, f: typeof fetch = fetch): Promise<string> {
    const data = new Uint8Array(bytes);
    if (data.length > FAL_MULTIPART_OVER_BYTES) return multipart(data, mimeType, fileName, apiKey, f);
    const { upload_url, file_url } = await initiate('initiate', mimeType, fileName, apiKey, f);
    const put = await f(upload_url, { method: 'PUT', headers: { 'Content-Type': mimeType }, body: data });
    if (!put.ok) throw new Error(`fal CDN upload failed (PUT ${put.status}).`);
    console.log(`[fal-cdn-upload] OK via client upload → ${file_url.slice(0, 60)}…`);
    return file_url;
}
