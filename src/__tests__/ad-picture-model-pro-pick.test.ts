/* Maya test hole (2026-10-30): asking the AD for "Nano Banana Pro via Google" landed on
   Nano Banana 2 — both share providerId 'nano-banana'. The AD's model tools must use the
   menu's own "providerId|modelId" pick so Pro stays Pro. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const OPTS = [
    { providerId: 'fal-nano-banana', modelId: 'fal-ai/nano-banana-pro', modelName: 'Nano Banana Pro', route: 'fal.ai' },
    { providerId: 'nano-banana', modelId: 'gemini-3.1-flash-image', modelName: 'Nano Banana 2', route: 'Direct · Google' },
    { providerId: 'nano-banana', modelId: 'gemini-3-pro-image', modelName: 'Nano Banana Pro', route: 'Direct · Google' },
];
let stored: string | undefined;

vi.mock('@/components/image-editor-providers', () => ({
    getEditorProviderOptions: () => OPTS,
    encodeEnginePick: (o: { providerId: string; modelId: string }) => `${o.providerId}|${o.modelId}`,
}));
vi.mock('@/stores/image-engine-store', () => ({
    useImageEngine: { getState: () => ({ byCapability: { 'text-to-image': stored }, setEngine: (_c: string, v: string) => { stored = v; } }) },
}));
vi.mock('@/components/vpb/ImageEngineSelect', () => ({
    resolveImageEngine: () => {
        if (!stored) return OPTS[0];
        const [p, m] = stored.split('|');
        return OPTS.find((o) => o.providerId === p && (!m || o.modelId === m));
    },
}));

import { listPictureModels, setPictureModel } from '@/lib/assistant-director/ad-picture-models';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tool = (k: string): any => (k === 'listPictureModels' ? listPictureModels : setPictureModel);

describe('AD picture model pick keeps Pro vs 2 apart', () => {
    beforeEach(() => { stored = undefined; });

    it('lists one id per model (no two models share an id)', async () => {
        const r = await tool('listPictureModels').run({}, {} as never);
        const ids = r.data.models.map((m: { id: string }) => m.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toContain('nano-banana|gemini-3-pro-image');
    });

    it('picking Google Pro stores Pro, not 2', async () => {
        const r = await tool('setPictureModel').run({ modelId: 'nano-banana|gemini-3-pro-image' }, {} as never);
        expect(r.ok).toBe(true);
        expect(stored).toBe('nano-banana|gemini-3-pro-image');
        expect(r.message).toContain('Nano Banana Pro');
    });

    it('a bare provider id that names two models refuses loudly', async () => {
        const r = await tool('setPictureModel').run({ modelId: 'nano-banana' }, {} as never);
        expect(r.ok).toBe(false);
        expect(stored).toBeUndefined();
    });
});
