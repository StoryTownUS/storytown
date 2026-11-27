/* t_88288b47 — prove Nano Banana Pro really ran (mocked, no paid calls).
   1. Picking Nano Banana Pro puts the Pro id in the request the bridge sends to Google.
   2. The take's recipe records the model the RESPONSE says answered (Gemini `modelVersion`),
      never the one we asked for; asked ≠ answered → a plain warning on the take.

   Model id note: the request id is the GA `gemini-3-pro-image`. The card asked for
   `gemini-3-pro-image-preview`, but that id was shut down 2026-06-25 (model-registry.ts,
   nano-banana.ts) and the bridge would silently run Nano Banana 2 for it — pinned below. */
import { describe, it, expect } from 'vitest';
import { pickedModelOptions } from '@/lib/picture-settings';
import { nanoBananaManifest } from '@/lib/studio-bridge/manifests/nano-banana';
import { takeModelFromResponse } from '@/lib/shot-take-model';
import { takeModel } from '@/lib/shot-take-prompt';
import type { GenerationRequest } from '@/lib/studio-bridge/types';
import type { ShotMedia } from '@/lib/schema';

const NB_PRO = { providerId: 'nano-banana', modelId: 'gemini-3-pro-image' };
const NB_2 = { providerId: 'nano-banana', modelId: 'gemini-3.1-flash-image' };

function reqFor(providerOptions: Record<string, unknown> | undefined): GenerationRequest {
    return { type: 'image', capability: 'text-to-image', prompt: 'a diner at night', ...(providerOptions ? { providerOptions } : {}) } as unknown as GenerationRequest;
}
function urlOf(req: GenerationRequest): string {
    return (nanoBananaManifest.requestTransformer(req) as { url: string }).url;
}
/** A mocked Gemini generateContent reply (shape from the REST docs). */
function geminiReply(modelVersion?: string) {
    return {
        candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' } }] } }],
        ...(modelVersion ? { modelVersion } : {}),
    };
}

describe('Nano Banana Pro — the request', () => {
    it('picking Pro sends the Pro model id to Google', () => {
        const opts = pickedModelOptions(NB_PRO);
        expect(opts?.model).toBe('gemini-3-pro-image');
        expect(urlOf(reqFor(opts))).toContain('/models/gemini-3-pro-image:generateContent');
    });

    it('picking Nano Banana 2 does NOT send Pro', () => {
        expect(urlOf(reqFor(pickedModelOptions(NB_2)))).toContain('/models/gemini-3.1-flash-image:generateContent');
    });

    it('an unknown (retired -preview) id runs THE one default — so the menu sends the GA id', () => {
        // model-names-1: the default is Nano Banana Pro on every door (studio-bridge/default-picture-model).
        expect(urlOf(reqFor({ model: 'gemini-3-pro-image-preview' }))).toContain('/models/gemini-3-pro-image:');
    });
});

describe('Nano Banana Pro — the take records who ANSWERED', () => {
    it('Pro asked, Pro answered → recipe says Pro, no warning', () => {
        const result = nanoBananaManifest.responseTransformer(geminiReply('gemini-3-pro-image'), reqFor({ model: 'gemini-3-pro-image' }));
        const rec = takeModelFromResponse(result, 'gemini-3-pro-image');
        expect(rec).toEqual({ modelAsked: 'gemini-3-pro-image', modelAnswered: 'gemini-3-pro-image' });
    });

    it('Pro asked, Nano Banana 2 answered → recipe says what answered + a plain warning', () => {
        const result = nanoBananaManifest.responseTransformer(geminiReply('gemini-3.1-flash-image'), reqFor({ model: 'gemini-3-pro-image' }));
        const rec = takeModelFromResponse(result, 'gemini-3-pro-image');
        expect(rec.modelAnswered).toBe('gemini-3.1-flash-image');
        expect(rec.modelWarning).toBe('Asked for gemini-3-pro-image, but gemini-3.1-flash-image answered.');
    });

    it('a "models/" prefix on the answer is the same model (no false warning)', () => {
        const rec = takeModelFromResponse({ metadata: { model: 'models/gemini-3-pro-image' } }, 'gemini-3-pro-image');
        expect(rec.modelAnswered).toBe('gemini-3-pro-image');
        expect(rec.modelWarning).toBeUndefined();
    });

    it('a response that names no model is never filled in with the asked id', () => {
        const rec = takeModelFromResponse({ outputUrl: 'x' }, 'gemini-3-pro-image');
        expect(rec.modelAnswered).toBeUndefined();
        expect(rec.modelWarning).toMatch(/didn't say which model answered/);
    });

    it('no model asked (provider with one model) → record the answer, no warning', () => {
        expect(takeModelFromResponse({ metadata: { model: 'fal-ai/flux' } }, undefined)).toEqual({ modelAnswered: 'fal-ai/flux' });
    });

    it('the card reads the take by ref (not position)', () => {
        const media = {
            imageRef: 'k2',
            imageVersionMeta: [
                { ref: 'k1', generatedAt: 1, modelAnswered: 'gemini-3-pro-image' },
                { ref: 'k2', generatedAt: 2, modelAsked: 'gemini-3-pro-image', modelAnswered: 'gemini-3.1-flash-image', modelWarning: 'w' },
            ],
        } as unknown as ShotMedia;
        expect(takeModel(media, 'k2')).toEqual({ asked: 'gemini-3-pro-image', answered: 'gemini-3.1-flash-image', warning: 'w' });
        expect(takeModel(media, 'k1')?.answered).toBe('gemini-3-pro-image');
        expect(takeModel(media, 'nope')).toBeUndefined();
    });
});

describe('the generation hook uses the response, not the request (source contract)', () => {
    it('use-vpb-generation saves takeModelFromResponse on the take and never falls back to the asked id', async () => {
        const { readFileSync } = await import('node:fs');
        const src = readFileSync('src/hooks/use-vpb-generation.ts', 'utf8');
        expect(src).toContain('takeModelFromResponse(bridgeData, pickedOptions?.model');
        expect(src).toContain('...takeModelRec,');
        expect(src).not.toContain("model: bridgeData.model || model?.id");
    });
});
