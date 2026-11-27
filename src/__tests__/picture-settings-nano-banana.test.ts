import { describe, it, expect } from 'vitest';
import { PICTURE_SPECS, pictureValuesToSend, pictureApiFields, pictureRefusal } from '@/lib/picture-settings';
import type { PictureValues } from '@/lib/picture-settings';
import { nanoBananaManifest } from '@/lib/studio-bridge/manifests/nano-banana';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const spec = PICTURE_SPECS['nano-banana'];

describe('nano-banana picture spec', () => {
    it('is registered with the maker docs page as its source', () => {
        expect(spec).toBeDefined();
        expect(spec!.source).toBe('https://ai.google.dev/gemini-api/docs/image-generation');
    });

    it('sends the maker default when nothing is chosen (no hidden default)', () => {
        expect(pictureValuesToSend('nano-banana', undefined)).toEqual({ thinkingLevel: 'minimal' });
        expect(pictureApiFields('nano-banana', undefined)).toEqual({ thinking_level: 'minimal' });
        expect(pictureApiFields('nano-banana', {})).toEqual({ thinking_level: 'minimal' });
    });

    it("the person's choice wins, keyed by the spec's sendAs", () => {
        expect(
            pictureApiFields('nano-banana', { thinkingLevel: 'high' } as PictureValues),
        ).toEqual({ thinking_level: 'high' });
        expect(
            pictureApiFields('nano-banana', { thinkingLevel: 'minimal' } as PictureValues),
        ).toEqual({ thinking_level: 'minimal' });
    });

    it('falls back to the maker default on an invalid choice (never an unknown shape on the wire)', () => {
        expect(
            pictureValuesToSend('nano-banana', { thinkingLevel: 'ultra' } as PictureValues),
        ).toEqual({ thinkingLevel: 'minimal' });
    });

    it('sends ONLY the spec fields', () => {
        const sent = pictureApiFields('nano-banana', undefined);
        expect(Object.keys(sent!).sort()).toEqual(['thinking_level']);
    });

    it('refuses an off-menu choice in plain words, with the model name and the allowed labels', () => {
        const msg = pictureRefusal('Nano Banana', 'nano-banana', { thinkingLevel: 'medium' });
        expect(msg).toMatch(/Nano Banana's Thinking level must be one of: Minimal, High/);
    });

    it('refuses a setting Nano Banana does not have by listing what it has (e.g. seed)', () => {
        const msg = pictureRefusal('Nano Banana', 'nano-banana', { seed: 123 });
        expect(msg).toMatch(/no 'seed' setting/);
        expect(msg).toMatch(/Thinking level/);
        // Job 22: the developer-only info notes (Thinking scope, Grounding display rule) and the
        // unwired Search grounding choice are gone — this is the ONLY field left on the spec.
        expect(msg).toMatch(/has: Thinking level\./);
    });

    it("pictureRefusal judges only the values it is given (null when nothing passed)", () => {
        expect(pictureRefusal('Nano Banana', 'nano-banana', {})).toBeNull();
        expect(pictureRefusal('Nano Banana', 'nano-banana', undefined)).toBeNull();
    });
});

// ─── Manifest wiring: the settings must actually reach the wire ───
// Wire shapes from the generateContent REST reference
// (https://ai.google.dev/api/generate-content, read 2026-10-22):
//   generationConfig.thinkingConfig.thinkingLevel — enum MINIMAL/HIGH.
// Job 22 (t_8ddb57e4): search grounding (tools.googleSearch) is NOT wired — removed until a
// search_suggestions display exists in the image editor (the maker's ToS requires showing it).

function imgReq(providerOptions?: Record<string, unknown>): GenerationRequest {
    return {
        capability: 'text-to-image',
        prompt: 'a lighthouse at dusk',
        aspectRatio: '16:9',
        resolution: '2K',
        providerOptions,
    } as GenerationRequest;
}

describe('nano-banana manifest — settings reach the wire', () => {
    it('sends the maker default thinking level EXPLICITLY (MINIMAL) and no tools', () => {
        // model-names-1: no pick = Nano Banana Pro now, so Thinking level (Nano Banana 2 only) is asked for by model.
        const wire = nanoBananaManifest.requestTransformer(imgReq({ model: 'gemini-3.1-flash-image' })) as { body: Record<string, unknown> };
        const gen = wire.body.generationConfig as Record<string, unknown>;
        expect(gen.responseModalities).toEqual(['TEXT', 'IMAGE']); // untouched
        expect(gen.imageConfig).toEqual({ aspectRatio: '16:9', imageSize: '2K' }); // untouched
        expect(gen.thinkingConfig).toEqual({ thinkingLevel: 'MINIMAL' });
        expect(wire.body.tools).toBeUndefined();
    });

    it("the person's thinking-level choice lands on the maker's wire shape", () => {
        const wire = nanoBananaManifest.requestTransformer(imgReq({
            model: 'gemini-3.1-flash-image',
            thinkingLevel: 'high',
        })) as { body: Record<string, unknown> };
        const gen = wire.body.generationConfig as Record<string, unknown>;
        expect(gen.thinkingConfig).toEqual({ thinkingLevel: 'HIGH' });
        expect(wire.body.tools).toBeUndefined();
    });

    it('never sends tools (google search) — no display UI for search_suggestions yet', () => {
        const wire = nanoBananaManifest.requestTransformer(imgReq({ model: 'gemini-3-pro-image' })) as { body: Record<string, unknown> };
        expect(wire.body.tools).toBeUndefined();
    });

    it("Nano Banana Pro gets NO thinking_level — it's not in the maker's table", () => {
        const wire = nanoBananaManifest.requestTransformer(imgReq({
            model: 'gemini-3-pro-image',
            thinkingLevel: 'high',
        })) as { body: Record<string, unknown> };
        const gen = wire.body.generationConfig as Record<string, unknown>;
        expect(gen.thinkingConfig).toBeUndefined();
        expect(wire.body.tools).toBeUndefined();
    });

    it('the original Nano Banana is gone: a saved pick of it is never sent to Google (owner, 2026-11-06)', () => {
        const wire = nanoBananaManifest.requestTransformer(imgReq({
            model: 'gemini-2.5-flash-image',
        })) as { url: string };
        expect(wire.url).not.toContain('gemini-2.5-flash-image');
    });
});
