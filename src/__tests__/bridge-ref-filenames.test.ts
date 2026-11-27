/* ─── Owner #15 / job 5 — every reference picture's FILE NAME reaches the model ───

   The storyboard sends each reference with a name (`allReferenceImages[i].filename`,
   e.g. "sal.jpg", "maya.jpg"). Before this work the name never reached the model:
   fal manifests pushed the raw `data:` URI into `image_urls`, and Google direct sent
   bare `inline_data` parts. A `data:` URI carries NO name, so the model could never
   tell the pictures apart.

   This verifies the bridge half:
   - fal: a NAMED data: ref is uploaded to fal's CDN (multipart filename = the name)
     and the returned URL is pushed, order preserved; a failed upload is LOUD and
     names the file — the picture is never silently dropped.
   - Google: a NAMED ref gets a `{ text: "<filename>:" }` part right before its image.
   - Unnamed refs produce exactly today's payload (byte-for-byte behaviour).

   No paid calls: `fetch` is mocked for every test.
*/

import { describe, it, expect, vi, afterEach } from 'vitest';
import { uploadToFalCdn } from '@/lib/ai/provider-utils';
import { falNanoBananaManifest } from '@/lib/studio-bridge/manifests/fal-nano-banana';
import { googleNanoBanana21Manifest } from '@/lib/studio-bridge/manifests/google-nano-banana-21';
import { executeManifest } from '@/lib/studio-bridge/routing';
import type { ImageGenerationRequest } from '@/lib/studio-bridge/types';
import type { KeyBag } from '@/lib/ai/key-bag';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const png = (marker: string) => `data:image/png;base64,${marker}`;
const ref = (label: string, dataUrl: string, filename?: string) =>
    ({ type: 'character', label, dataUrl, ...(filename ? { filename } : {}) });
const keyBag = { FAL_KEY: '«redacted:fal_…»' } as unknown as KeyBag;

/** Decode a multipart body Buffer/string into text so we can grep the filename. */
function bodyText(body: unknown): string {
    if (typeof body === 'string') return body;
    if (body instanceof Uint8Array) return Buffer.from(body).toString('utf8');
    if (Buffer.isBuffer(body)) return body.toString('utf8');
    return String(body);
}

// ─── (a) uploadToFalCdn sends the caller's filename in the multipart body ───

describe('#15 — uploadToFalCdn carries the caller-supplied filename', () => {
    it('puts filename="sal.jpg" in the multipart body when a name is given', async () => {
        const fetchMock = vi.fn(async () => new Response(
            JSON.stringify({ url: 'https://v3b.fal.media/files/sal.png' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
        ));
        vi.stubGlobal('fetch', fetchMock);

        const url = await uploadToFalCdn(png('SAL'), 'fal-key-123', 'sal.jpg');

        expect(url).toBe('https://v3b.fal.media/files/sal.png');
        const [calledUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(calledUrl).toContain('api.fal.ai');
        expect(bodyText((init as RequestInit).body)).toContain('filename="sal.jpg"');
    });

    it('falls back to the generated name when no filename is given (existing callers)', async () => {
        const fetchMock = vi.fn(async () => new Response(
            JSON.stringify({ url: 'https://v3b.fal.media/files/x.png' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
        ));
        vi.stubGlobal('fetch', fetchMock);

        await uploadToFalCdn(png('X'), 'fal-key-123');

        const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(bodyText((init as RequestInit).body)).toMatch(/filename="storyboard-frame-\d+\.png"/);
    });
});

// ─── (b) + (c) fal-nano-banana hosts named refs before the wire body is built ───

describe('#15 — fal Nano Banana Pro hosts NAMED refs (prepareRequest)', () => {
    it('two named refs → two uploads, image_urls order = refs order', async () => {
        const uploaded = ['https://v3b.fal.media/files/background.png', 'https://v3b.fal.media/files/sal.png'];
        let uploads = 0;
        const fetchMock = vi.fn(async (url: string | URL) => {
            const href = String(url);
            if (href.includes('api.fal.ai/v1/serverless/files/upload')) {
                const next = uploaded[uploads++];
                return new Response(JSON.stringify({ url: next }), {
                    status: 200, headers: { 'content-type': 'application/json' },
                });
            }
            // final generation POST
            return new Response(
                JSON.stringify({ images: [{ url: 'https://v3b.fal.media/files/out.png' }] }),
                { status: 200, headers: { 'content-type': 'application/json' } },
            );
        });
        vi.stubGlobal('fetch', fetchMock);

        const refs = [
            ref('bg', png('BG'), 'background.jpg'),
            ref('sal', png('SAL'), 'sal.jpg'),
        ];
        const req = {
            type: 'image', capability: 'text-to-image',
            prompt: 'a lighthouse at dusk', allReferenceImages: refs,
        } as unknown as ImageGenerationRequest;

        await executeManifest(falNanoBananaManifest, req, keyBag);

        // Two uploads ran (each with the right multipart name) + one generation.
        const uploadCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('files/upload'));
        expect(uploadCalls).toHaveLength(2);
        expect(bodyText((uploadCalls[0][1] as RequestInit).body)).toContain('filename="background.jpg"');
        expect(bodyText((uploadCalls[1][1] as RequestInit).body)).toContain('filename="sal.jpg"');

        const genCall = fetchMock.mock.calls.find(([u]) => String(u).includes('nano-banana-pro/edit'));
        expect(genCall).toBeTruthy();
        const genBody = JSON.parse(bodyText((genCall![1] as RequestInit).body)) as { image_urls?: string[] };
        // The URLs sent are exactly the uploaded ones, in refs order.
        expect(genBody.image_urls).toEqual(uploaded);
    });

    it('a failed upload throws LOUDLY with the file name (never silently drops)', async () => {
        const fetchMock = vi.fn(async (url: string | URL) => {
            if (String(url).includes('files/upload')) {
                return new Response('nope', { status: 500 });
            }
            return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
        });
        vi.stubGlobal('fetch', fetchMock);

        const req = {
            type: 'image', capability: 'text-to-image',
            prompt: 'a lighthouse at dusk',
            allReferenceImages: [ref('sal', png('SAL'), 'sal.jpg')],
        } as unknown as ImageGenerationRequest;

        await expect(executeManifest(falNanoBananaManifest, req, keyBag))
            .rejects.toThrow(/Couldn't upload sal\.jpg to fal/);
    });
});

// ─── (d) Google direct labels each named reference with a text part ───

describe('#15 — Google direct labels NAMED refs with a text part', () => {
    it('parts = [text "background.jpg:", image, text "sal.jpg:", image, …]', () => {
        const req = {
            type: 'image', capability: 'text-to-image', prompt: 'compose the shot',
            allReferenceImages: [
                ref('bg', png('BG'), 'background.jpg'),
                ref('sal', png('SAL'), 'sal.jpg'),
            ],
        } as unknown as ImageGenerationRequest;

        const out = googleNanoBanana21Manifest.requestTransformer(req);
        const body = out.body as { input?: Array<{ type: string; text?: string; data?: string }> };
        expect(Array.isArray(body.input)).toBe(true);

        // Two labelled refs → [text:<name>:, image] × 2, then the prompt text.
        expect(body.input!.slice(0, 4).map((p) => p.type)).toEqual(['text', 'image', 'text', 'image']);
        expect(body.input![0]).toMatchObject({ type: 'text', text: 'background.jpg:' });
        expect(body.input![2]).toMatchObject({ type: 'text', text: 'sal.jpg:' });
        expect(body.input![1]).toMatchObject({ type: 'image', data: 'BG' });
        expect(body.input![3]).toMatchObject({ type: 'image', data: 'SAL' });
        // The prompt is still the trailing text part.
        expect(body.input![body.input!.length - 1]).toMatchObject({ type: 'text', text: 'compose the shot' });
    });
});

// ─── (e) refs WITHOUT a filename keep exactly today's behaviour ───

describe('#15 — unnamed refs are byte-for-byte unchanged', () => {
    it('fal: unnamed refs go straight into image_urls (no upload)', async () => {
        const fetchMock = vi.fn(async () => new Response(
            JSON.stringify({ images: [{ url: 'https://v3b.fal.media/files/out.png' }] }),
            { status: 200, headers: { 'content-type': 'application/json' } },
        ));
        vi.stubGlobal('fetch', fetchMock);

        const refs = [ref('bg', png('BG')), ref('sal', png('SAL'))];
        const req = {
            type: 'image', capability: 'text-to-image',
            prompt: 'a lighthouse at dusk', allReferenceImages: refs,
        } as unknown as ImageGenerationRequest;

        await executeManifest(falNanoBananaManifest, req, keyBag);

        // No upload requests at all — only the generation POST.
        expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('files/upload'))).toHaveLength(0);
        const genCall = fetchMock.mock.calls.find(([u]) => String(u).includes('nano-banana-pro/edit'));
        const genBody = JSON.parse(bodyText((genCall![1] as RequestInit).body)) as { image_urls?: string[] };
        expect(genBody.image_urls).toEqual(refs.map((r) => r.dataUrl));
    });

    it('Google: unnamed refs produce bare image parts (no text labels)', () => {
        const req = {
            type: 'image', capability: 'text-to-image', prompt: 'compose the shot',
            allReferenceImages: [ref('bg', png('BG')), ref('sal', png('SAL'))],
        } as unknown as ImageGenerationRequest;

        const out = googleNanoBanana21Manifest.requestTransformer(req);
        const body = out.body as { input?: Array<{ type: string; text?: string; data?: string }> };
        // [image, image, prompt-text] — no `<filename>:` parts.
        expect(body.input!.map((p) => p.type)).toEqual(['image', 'image', 'text']);
        expect(body.input!.filter((p) => p.type === 'text')).toHaveLength(1);
    });
});
