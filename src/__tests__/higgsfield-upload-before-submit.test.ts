/* ═══════════════════════════════════════════════════════════════
   t_6b699641 — Higgsfield can't read a Bin clip (blob/data/MediaKey):
   upload the bytes BEFORE submit so the model receives a public URL.

   Pins:
     • hostForHiggsfield: a data: clip → Higgsfield's own presigned upload
       (POST /files/generate-upload-url → PUT → public_url) and returns it;
     • the size guard throws a LOUD, plain error before any upload call;
     • already-public URLs pass through with no fetch;
     • a browser blob:/MediaKey source with no byte reader → loud, actionable;
     • the performance router maps a data: clip through the manifest's
       prepareRequest → the SUBMIT body carries the HOSTED https URL
       (never the data: URI) — the blob→https upload-then-submit path.
   NO paid calls: fetch is fully stubbed. Fake keys only.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    hostForHiggsfield,
    HIGGSFIELD_INPUT_MAX_BYTES,
} from '@/lib/studio-bridge/manifests/higgsfield-upload';
import { runPerfTransferCell as routePerfTransfer, type PerfTransferRequest } from '@/lib/ai/perf-transfer-router';

const HF_KEY = 'hf-fake-key-1234567890';
const HF_KEYS = { HIGGSFIELD_API_KEY: HF_KEY } as never;
const HOSTED_VIDEO = 'https://cdn.higgsfield.ai/input/clip.mp4';
const HOSTED_REF = 'https://cdn.higgsfield.ai/input/ref.jpg';

afterEach(() => vi.restoreAllMocks());

/** A tiny valid-looking data: URI (bytes are never really decoded by Higgsfield here). */
function videoDataUri(): string {
    return `data:video/mp4;base64,${Buffer.from([0, 0, 0, 1, 2, 3]).toString('base64')}`;
}
function imageDataUri(): string {
    return `data:image/jpeg;base64,${Buffer.from([9, 8, 7, 6]).toString('base64')}`;
}

/** Stub Higgsfield's presign + PUT: returns the given public_url for any upload. */
function stubHiggsfieldUpload(publicUrl: string) {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        const u = String(url);
        if (init?.method === 'POST' && u.endsWith('/files/generate-upload-url')) {
            return new Response(JSON.stringify({
                public_url: publicUrl,
                upload_url: 'https://storage.example.com/presigned-put',
                content_type: 'video/mp4',
                upload_headers: { 'Content-Type': 'video/mp4', 'x-amz-tagging': 'retention=temporary' },
            }), { status: 200 });
        }
        if (init?.method === 'PUT' && u === 'https://storage.example.com/presigned-put') {
            return new Response('', { status: 200 });
        }
        throw new Error(`unexpected fetch: ${init?.method || 'GET'} ${u}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

describe('hostForHiggsfield — upload a data: clip to Higgsfield', () => {
    it('presigns, PUTs the bytes, and returns the public URL', async () => {
        const fetchMock = stubHiggsfieldUpload(HOSTED_VIDEO);
        const out = await hostForHiggsfield(videoDataUri(), 'video', { higgsfieldKey: HF_KEY });
        expect(out).toBe(HOSTED_VIDEO);

        const presign = fetchMock.mock.calls.find(c => String(c[0]).endsWith('/files/generate-upload-url'));
        expect(presign, 'must call Higgsfield generate-upload-url').toBeTruthy();
        expect((presign![1] as RequestInit).headers as Record<string, string>)
            .toMatchObject({ Authorization: `Key ${HF_KEY}` });
        expect(JSON.parse(String((presign![1] as RequestInit).body)).content_type).toBe('video/mp4');

        const put = fetchMock.mock.calls.find(c => (c[1] as RequestInit)?.method === 'PUT');
        expect(put, 'must PUT the bytes to the presigned URL').toBeTruthy();
        // The key is NEVER sent to the storage URL.
        expect(JSON.stringify((put![1] as RequestInit).headers)).not.toContain(HF_KEY);
    });

    it('passes an already-public URL straight through (no fetch at all)', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        const out = await hostForHiggsfield('https://cdn.example.com/v.mp4', 'video', { higgsfieldKey: HF_KEY });
        expect(out).toBe('https://cdn.example.com/v.mp4');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('throws a LOUD size error before any upload when the clip is too big', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        // One byte over the limit.
        const big = Buffer.alloc(HIGGSFIELD_INPUT_MAX_BYTES + 1).toString('base64');
        await expect(
            hostForHiggsfield(`data:video/mp4;base64,${big}`, 'video', { higgsfieldKey: HF_KEY }),
        ).rejects.toThrow(/limit is 50MB/i);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('a blob: source with no byte reader is loud and actionable', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        await expect(
            hostForHiggsfield('blob:https://app.local/abc', 'video', { higgsfieldKey: HF_KEY }),
        ).rejects.toThrow(/blob|not a public HTTPS URL/i);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('reads bytes from the caller for a blob:/MediaKey source and uploads them', async () => {
        const fetchMock = stubHiggsfieldUpload(HOSTED_VIDEO);
        const out = await hostForHiggsfield('blob:https://app.local/abc', 'video', {
            higgsfieldKey: HF_KEY,
            readBytes: async () => ({ bytes: new Uint8Array([1, 2, 3, 4]), mime: 'video/mp4' }),
        });
        expect(out).toBe(HOSTED_VIDEO);
        expect(fetchMock.mock.calls.some(c => String(c[0]).endsWith('/files/generate-upload-url'))).toBe(true);
    });
});

describe('performance router — a Bin clip (data:) is uploaded, then submitted as https', () => {
    it('submits Genjutsu with the HOSTED video URL, never the data: URI', async () => {
        const hostedByUrl = new Map<string, string>();
        const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
            const u = String(url);
            // Higgsfield presign.
            if (init?.method === 'POST' && u.endsWith('/files/generate-upload-url')) {
                const ct = JSON.parse(String((init as RequestInit).body)).content_type as string;
                const publicUrl = ct.startsWith('video/') ? HOSTED_VIDEO : HOSTED_REF;
                hostedByUrl.set(ct, publicUrl);
                return new Response(JSON.stringify({
                    public_url: publicUrl,
                    upload_url: `https://storage.example.com/put-${encodeURIComponent(ct)}`,
                    upload_headers: { 'Content-Type': ct },
                }), { status: 200 });
            }
            if (init?.method === 'PUT' && u.startsWith('https://storage.example.com/put-')) {
                return new Response('', { status: 200 });
            }
            // Genjutsu submit.
            if (init?.method === 'POST' && u.includes('/higgsfield/genjutsu/motion-transfer/')) {
                return new Response(JSON.stringify({
                    status: 'queued', request_id: 'REQ-1',
                    status_url: 'https://api.higgsfield.ai/requests/REQ-1/status',
                }), { status: 200 });
            }
            if (u.includes('/requests/REQ-1/status')) {
                return new Response(JSON.stringify({
                    status: 'completed', request_id: 'REQ-1',
                    video: { url: 'https://cdn.example.com/out.mp4' }, usd: 0.42,
                }), { status: 200 });
            }
            // Durability re-download of the finished clip.
            if (u === 'https://cdn.example.com/out.mp4') {
                return new Response(new Uint8Array([0, 0, 0, 1]), { status: 200 });
            }
            throw new Error(`unexpected fetch: ${init?.method || 'GET'} ${u}`);
        });
        vi.stubGlobal('fetch', fetchMock);

        const req: PerfTransferRequest = {
            cell: 'higgsfield|higgsfield/genjutsu/motion-transfer/v1.0',
            // A Bin clip arrives as base64 (the client read the blob: URL's bytes in-page).
            drivingVideoUrl: videoDataUri(),
            characterImageUrl: imageDataUri(),
        };
        const result = await routePerfTransfer(req, HF_KEYS);
        expect(result.cell).toBe('higgsfield|higgsfield/genjutsu/motion-transfer/v1.0');

        // ── The Genjutsu submit body must carry the HOSTED https URLs, not data: URIs ──
        const submit = fetchMock.mock.calls.find(
            c => (c[1] as RequestInit | undefined)?.method === 'POST'
                && String(c[0]).includes('/higgsfield/genjutsu/motion-transfer/'),
        );
        expect(submit, 'must submit to the Genjutsu endpoint').toBeTruthy();
        const body = JSON.parse(String((submit![1] as RequestInit).body));
        expect(body.video_url).toBe(HOSTED_VIDEO);
        expect(body.image_urls).toEqual([HOSTED_REF]);
        expect(String(body.video_url)).not.toMatch(/^data:/);
        expect(JSON.stringify(body)).not.toContain('blob:');
        // BYOK: the key rides only in the Authorization header.
        expect(JSON.stringify(body)).not.toContain(HF_KEY);
    });
});
