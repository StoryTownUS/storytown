/* ─── Maya test #42 (bridge side) — the model the user picked is the model that RUNS ───

   Live proof: storyboard engine = `nano-banana|gemini-3-pro-image` and the request carries
   `providerOptions.model = 'gemini-3-pro-image'`, but the card's Prompt-sent line still read
   `nano-banana · gemini-3.1-flash-image` — the picked model was replaced.

   House law "loud errors": a fallback must NEVER swap the model silently. Either run the
   requested model, or fail LOUDLY. These tests mock fetch and assert the URL/body actually sent.

   The bug: executeManifest's tier-fallback branch hardcoded `preferredModel: manifest.models[0].id`
   — the manifest's DEFAULT model — so a caller who picked Pro was billed/run as Nano Banana 2.
*/

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { executeManifest } from '@/lib/studio-bridge/routing';
import { nanoBananaManifest } from '@/lib/studio-bridge/manifests/nano-banana';
import type { ImageGenerationRequest } from '@/lib/studio-bridge/types';
import type { KeyBag } from '@/lib/ai/key-bag';

/** A minimal generateContent reply carrying one inline PNG. `modelVersion` = the real
 *  wire ground truth (the model that ran), which the manifest prefers over the request's intent. */
function geminiOk(model: string) {
    return {
        modelVersion: model,
        candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aGk=' } }] } }],
    };
}

function geminiBodyText(init?: RequestInit): string {
    return String(init?.body ?? '');
}

describe('#42 — bridge runs the model the caller picked', () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        // Echo the model the URL asked for — like the real API's modelVersion.
        fetchMock = vi.fn(async (url: string) => {
            const m = /\/models\/([^:/?#]+):/.exec(String(url))?.[1] ?? 'gemini-3.1-flash-image';
            return new Response(JSON.stringify(geminiOk(m)), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            });
        });
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const keyBag = { GOOGLE_AI_API_KEY: 'AIzaTESTKEY000000000000000000000' } as unknown as KeyBag;

    it('dispatches gemini-3-pro-image when providerOptions.model says so (URL + body) — not the manifest default', async () => {
        const req = {
            type: 'image',
            capability: 'text-to-image',
            prompt: 'a lighthouse at dusk',
            providerOptions: { model: 'gemini-3-pro-image' },
        } as unknown as ImageGenerationRequest;

        const result = await executeManifest(nanoBananaManifest, req, keyBag);

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
        // The Gemini URL encodes the model — the picked model must be on the wire.
        expect(url).toContain('/models/gemini-3-pro-image:generateContent');
        expect(url).not.toContain('gemini-3.1-flash-image');
        // No model field leaks a different id into the body.
        expect(geminiBodyText((fetchMock.mock.calls[0] as [string, RequestInit])[1])).not.toContain('gemini-3.1-flash-image');
        // Reported honestly.
        expect(result.metadata?.model).toBe('gemini-3-pro-image');
        expect((result.metadata as { sent?: { model?: string } })?.sent?.model).toBe('gemini-3-pro-image');
    });

    it('runs THE one default (Nano Banana Pro) when no model is picked (model-names-1)', async () => {
        const req = {
            type: 'image',
            capability: 'text-to-image',
            prompt: 'a lighthouse at dusk',
        } as unknown as ImageGenerationRequest;

        const result = await executeManifest(nanoBananaManifest, req, keyBag);

        const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toContain('/models/gemini-3-pro-image:generateContent');
        expect(result.metadata?.model).toBe('gemini-3-pro-image');
    });

    it('a billing-gated PICKED model fails LOUDLY — it is never silently swapped for the free-tier fallback', async () => {
        // The picked Pro is billing-gated. House law "loud errors": the pick runs, or it fails
        // loudly. It must NOT quietly retry with the free-tier Nano Banana (image).
        fetchMock.mockResolvedValue(new Response(
            JSON.stringify({ error: { message: 'Requires a billing account to access this model.' } }),
            { status: 403, headers: { 'content-type': 'application/json' } },
        ));

        const req = {
            type: 'image',
            capability: 'text-to-image',
            prompt: 'a lighthouse at dusk',
            providerOptions: { model: 'gemini-3-pro-image' },
        } as unknown as ImageGenerationRequest;

        await expect(executeManifest(nanoBananaManifest, req, keyBag))
            .rejects.toThrow(/billing/i);

        // Only the picked model was ever attempted — no silent Pro → free-tier swap.
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toContain('/models/gemini-3-pro-image:generateContent');
    });
});
