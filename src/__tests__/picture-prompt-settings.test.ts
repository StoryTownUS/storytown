import { describe, it, expect } from 'vitest';
import { picturePromptToSend, picturePromptRefusal, strengthToPos, posToStrength } from '@/lib/picture-prompt-settings';
import { getProviderById } from '@/lib/studio-bridge/registry';

describe('picture prompt settings (FLUX.1 Kontext)', () => {
    it("sends the maker's defaults when nothing is chosen — never leaves it to a hidden default", () => {
        expect(picturePromptToSend('fal-flux-kontext', undefined)).toEqual({ promptStrength: 3.5, promptRewrite: false });
        expect(picturePromptToSend('some-other-model', { promptStrength: 9 })).toBeNull();
    });
    it("sends the person's choice, and refuses out-of-range loudly", () => {
        expect(picturePromptToSend('fal-flux-kontext', { promptStrength: 7, promptRewrite: true })).toEqual({ promptStrength: 7, promptRewrite: true });
        expect(picturePromptRefusal('FLUX.1 Kontext [pro]', 'fal-flux-kontext', { promptStrength: 25 })).toMatch(/from 1 to 20/);
        expect(picturePromptRefusal('Nano Banana', 'fal-nano', { promptRewrite: true })).toMatch(/No picture settings are on record for Nano Banana/);
    });
    it('the Kontext request carries guidance_scale + enhance_prompt', async () => {
        const m = getProviderById('fal-flux-kontext')!;
        const tf = (m.models?.[0] as any)?.requestTransformer ?? (m as any).requestTransformer;
        const out = await tf({ type: 'image', capability: 'instruct-edit', prompt: 'make it night', image: 'data:image/png;base64,AA', providerOptions: { promptStrength: 6 } });
        const body = out.body ?? out;
        expect(body.guidance_scale).toBe(6);
        expect(body.enhance_prompt).toBe(false);
    });
});

describe('Prompt strength slider is centered on the maker default', () => {
    const k = { min: 1, max: 20, step: 0.5, def: 3.5 };
    it('3.5 sits in the middle; ends are 1 and 20; round-trips', () => {
        expect(strengthToPos(3.5, k)).toBe(50);
        expect(posToStrength(0, k)).toBe(1);
        expect(posToStrength(100, k)).toBe(20);
        expect(posToStrength(50, k)).toBe(3.5);
        expect(posToStrength(strengthToPos(7, k), k)).toBe(7);
    });
});
