/* Bridge S3 review (Axon, 2026-11-06): what the old Gemini-only picture path did must still
   happen now that every picture job goes through the Bridge. */
import { describe, it, expect } from 'vitest';
import { buildCompositePrompt } from '@/lib/ai/image-router';
import { nanoBananaManifest } from '@/lib/studio-bridge/manifests/nano-banana';

const PX = 'data:image/png;base64,AAAA';

describe('composite instruction (every engine, not just Gemini)', () => {
    it('character + location → place the exact person at the location', () => {
        const p = buildCompositePrompt('rainy night', true, true);
        expect(p).toContain('Place the EXACT person');
        expect(p).toContain('SCENE DESCRIPTION: rainy night');
    });
    it('character only → same person in a new scene', () => {
        expect(buildCompositePrompt('on a beach', true, false)).toBe('Show this exact character (same face, clothing, hair) in a new scene. on a beach');
    });
    it('no pictures → the words unchanged', () => {
        expect(buildCompositePrompt('a cat', false, false)).toBe('a cat');
    });
});

describe('Nano Banana masked edit carries the mask (Gemini has no mask field)', () => {
    it('sends the mask as a picture and says white = edit', () => {
        const wire = nanoBananaManifest.requestTransformer({
            type: 'image', capability: 'inpaint', prompt: 'make it red', image: PX, mask: PX,
        } as never);
        const parts = (wire.body as { contents: Array<{ parts: Array<Record<string, unknown>> }> }).contents[0].parts;
        expect(parts.filter((p) => p.inline_data).length).toBe(2);
        expect(String(parts[parts.length - 1].text)).toContain('Edit ONLY the white area: make it red');
    });
    it('without a mask the words go as they are', () => {
        const wire = nanoBananaManifest.requestTransformer({
            type: 'image', capability: 'inpaint', prompt: 'make it red', image: PX,
        } as never);
        const parts = (wire.body as { contents: Array<{ parts: Array<Record<string, unknown>> }> }).contents[0].parts;
        expect(parts[parts.length - 1].text).toBe('make it red');
    });
});
