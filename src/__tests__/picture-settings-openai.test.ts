import { describe, it, expect } from 'vitest';
import { PICTURE_SPECS, pictureValuesToSend, pictureApiFields, pictureRefusal } from '@/lib/picture-settings';
import { openaiSpec } from '@/lib/picture-settings/openai';
import { openaiManifest } from '@/lib/studio-bridge/manifests/openai';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

// GPT Image 2 (provider 'openai') — every prompt-affecting setting visible,
// settable, and ALWAYS SENT explicitly (owner rule). Numbers come only from
// OpenAI's pages (generate/edit references + image guide, checked 2026-10-22):
//   quality low|medium|high (docs default 'auto'; spec pins 'high', see spec header)
//   moderation low|auto (default auto)
//   background transparent|opaque|auto (default auto; transparent = preview,
//     needs png/webp)
//   output_format png|jpeg|webp (guide: "The default format is png")

const MODEL_LABEL = 'GPT Image 2';

function req(providerOptions?: Record<string, unknown>): GenerationRequest {
    return {
        capability: 'text-to-image',
        prompt: 'a lighthouse at dusk',
        providerOptions,
    } as GenerationRequest;
}

describe('openai picture settings — spec shape', () => {
    it('is registered under the bridge provider id "openai"', () => {
        expect(openaiSpec.providerId).toBe('openai');
        expect(PICTURE_SPECS['openai']).toBe(openaiSpec);
    });

    it('exposes exactly the four sent settings + one info line', () => {
        const keys = openaiSpec.fields.map((f) => f.key);
        expect(keys).toEqual(['quality', 'moderation', 'background', 'outputFormat', 'promptHandling']);
        const info = openaiSpec.fields.find((f) => f.kind === 'info');
        expect(info?.label).toBe('Prompt handling');
        expect(info?.text).toMatch(/never rewrites/i);
    });

    it('info line carries the docs truth: no prompt rewrite, no revised_prompt', () => {
        const info = openaiSpec.fields.find((f) => f.kind === 'info');
        expect(info?.text).toMatch(/32,000 characters/);
        expect(info?.text).toMatch(/Responses API/);
    });
});

describe('openai picture settings — nothing left to a hidden maker default', () => {
    it('with nothing chosen, sends the documented defaults explicitly', () => {
        expect(pictureValuesToSend('openai', undefined)).toEqual({
            quality: 'high',
            moderation: 'auto',
            background: 'auto',
            outputFormat: 'png',
        });
        expect(pictureApiFields('openai', undefined)).toEqual({
            quality: 'high',
            moderation: 'auto',
            background: 'auto',
            output_format: 'png',
        });
    });

    it("the person's valid choice wins", () => {
        expect(pictureApiFields('openai', {
            quality: 'low',
            moderation: 'low',
            background: 'transparent',
            outputFormat: 'webp',
        })).toEqual({
            quality: 'low',
            moderation: 'low',
            background: 'transparent',
            output_format: 'webp',
        });
    });

    it('an invalid choice falls back to the default, never sent raw', () => {
        expect(pictureApiFields('openai', { quality: 'ultra', outputFormat: 'gif', moderation: 'none' })).toEqual({
            quality: 'high',
            moderation: 'auto',
            background: 'auto',
            output_format: 'png',
        });
    });

    it('the info line is never sent', () => {
        const sent = pictureApiFields('openai', { promptHandling: 'rewrite me' }) ?? {};
        expect(Object.keys(sent)).not.toContain('promptHandling');
        const byKey = pictureValuesToSend('openai', { promptHandling: 'x' }) ?? {};
        expect(Object.keys(byKey)).not.toContain('promptHandling');
    });
});

describe('openai picture settings — loud refusals for the AD', () => {
    it('rejects a quality that is not one of OpenAI\'s names, listing the options', () => {
        expect(pictureRefusal(MODEL_LABEL, 'openai', { quality: 'xhigh' })).toMatch(/must be one of: Low, Medium, High/);
    });

    it('rejects a wrong-type value in plain words', () => {
        expect(pictureRefusal(MODEL_LABEL, 'openai', { moderation: 5 })).toMatch(/must be one of: Auto, Low/);
        expect(pictureRefusal(MODEL_LABEL, 'openai', { outputFormat: 1 })).toMatch(/must be one of: PNG, JPEG, WebP/);
    });

    it('the info field cannot be changed', () => {
        expect(pictureRefusal(MODEL_LABEL, 'openai', { promptHandling: 'x' })).toMatch(/can't be changed/);
    });

    it('null when values are fine — or when nothing was given', () => {
        expect(pictureRefusal(MODEL_LABEL, 'openai', { quality: 'medium', background: 'opaque' })).toBeNull();
        expect(pictureRefusal(MODEL_LABEL, 'openai', {})).toBeNull();
    });
});

describe('openai manifest — the settings reach the wire', () => {
    it('request body carries all four settings explicitly (defaults)', () => {
        const mapped = openaiManifest.requestTransformer(req());
        const body = mapped.body as Record<string, unknown>;
        expect(mapped.url).toBe('https://api.openai.com/v1/images/generations');
        expect(body.model).toBe('gpt-image-2.6-sunburst'); // RETIRED-MODELS-SWAP: the default replaced gpt-image-2
        expect(body.prompt).toBe('a lighthouse at dusk');
        expect(body.n).toBe(1);
        expect(body.size).toBe('1536x1024'); // mapSize default
        expect(body.quality).toBe('high');
        expect(body.moderation).toBe('auto');
        expect(body.background).toBe('auto');
        expect(body.output_format).toBe('png');
    });

    it("the person's picks reach the wire", () => {
        const mapped = openaiManifest.requestTransformer(req({
            quality: 'medium',
            moderation: 'low',
            background: 'opaque',
            outputFormat: 'jpeg',
        }));
        const body = mapped.body as Record<string, unknown>;
        expect(body.quality).toBe('medium');
        expect(body.moderation).toBe('low');
        expect(body.background).toBe('opaque');
        expect(body.output_format).toBe('jpeg');
    });

    it('never sends a prompt-rewrite or input_fidelity field for gpt-image-2', () => {
        const mapped = openaiManifest.requestTransformer(req());
        const body = mapped.body as Record<string, unknown>;
        const keys = Object.keys(body);
        expect(keys).not.toContain('input_fidelity');
        for (const k of keys) expect(k).not.toMatch(/rewrit|revis/);
    });

    it('response data: URL mime matches the output_format that was sent', () => {
        const raw = { data: [{ b64_json: 'AAAA' }] };
        const png = openaiManifest.responseTransformer(raw, req())!;
        expect(png.outputUrl.startsWith('data:image/png;base64,')).toBe(true);
        const jpeg = openaiManifest.responseTransformer(raw, req({ outputFormat: 'jpeg' }))!;
        expect(jpeg.outputUrl.startsWith('data:image/jpeg;base64,')).toBe(true);
        const webp = openaiManifest.responseTransformer(raw, req({ outputFormat: 'webp' }))!;
        expect(webp.outputUrl.startsWith('data:image/webp;base64,')).toBe(true);
        expect(webp.outputBase64).toBe('AAAA');
    });

    it('cost stays the explicit quality tier actually sent', () => {
        const est = openaiManifest.costEstimator!(req({ quality: 'low' }))!;
        expect(est.unit).toContain('low');
        expect(est.min).toBe(0.006);
        expect(est.max).toBe(0.006);
    });
});
