import { describe, it, expect } from 'vitest';
import { applyMakerSettings, effectivePromptOf, resolveMakerValue, type MakerManifestPart } from '@/lib/maker-settings';

// Owner rule 2026-11-14 (handoffs/OWNER-RULE-maker-recipes.md): maker settings run at the user's choice or the
// MAKER default, loudly; the words that reached the model are read back, never assumed.
const m: MakerManifestPart = {
    id: 't',
    effectivePromptNode: '5544',
    settings: [
        { key: 'enhancePrompt', label: 'Prompt Enhance', makerDefault: true, doc: 'x', targets: [{ nodeId: '1', fieldName: 'switch' }] },
        { key: 'cfg', label: 'CFG', makerDefault: 1, min: 1, max: 1.5, doc: 'x', targets: [{ nodeId: '2', fieldName: 'cfg' }, { nodeId: '3', fieldName: 'cfg' }] },
        {
            key: 'modelBuild', label: 'Model build', makerDefault: 'bf16', doc: 'x', options: [
                { value: 'bf16', label: 'Full quality', writes: [{ nodeId: '4', fieldName: 'unet_name', value: 'a-bf16' }] },
                { value: 'int8', label: 'Low memory', writes: [{ nodeId: '4', fieldName: 'unet_name', value: 'a-int8' }] },
            ],
        },
    ],
};
const g = () => ({ '1': { inputs: {} }, '2': { inputs: {} }, '3': { inputs: {} }, '4': { inputs: {} } } as Record<string, { inputs: Record<string, unknown> }>);

describe('maker settings contract', () => {
    it('no choice = maker default, written to every target', () => {
        const w = g(); const used = applyMakerSettings(m, w);
        expect(used).toEqual({ enhancePrompt: true, cfg: 1, modelBuild: 'bf16' });
        expect(w['1'].inputs.switch).toBe(true);
        expect(w['2'].inputs.cfg).toBe(1); expect(w['3'].inputs.cfg).toBe(1);
        expect(w['4'].inputs.unet_name).toBe('a-bf16');
    });
    it('a choice wins; an option applies its own writes', () => {
        const w = g(); applyMakerSettings(m, w, { modelBuild: 'int8', enhancePrompt: false, cfg: 1.2 });
        expect(w['4'].inputs.unet_name).toBe('a-int8'); expect(w['1'].inputs.switch).toBe(false); expect(w['3'].inputs.cfg).toBe(1.2);
    });
    it('out of range / unknown option / missing node = loud', () => {
        expect(() => resolveMakerValue(m.settings![1], 3)).toThrow(/between 1 and 1.5/);
        expect(() => resolveMakerValue(m.settings![2], 'fp8')).toThrow(/isn't one of/);
        const w = g(); delete (w as Record<string, unknown>)['2'];
        expect(() => applyMakerSettings(m, w)).toThrow(/isn't in the graph/);
    });
    it('effective prompt is read from the PreviewAny output, undefined when the recipe has none', () => {
        expect(effectivePromptOf(m, { '5544': { text: ['A dog runs.'] } })).toBe('A dog runs.');
        expect(effectivePromptOf({ id: 'x' }, { '5544': { text: ['A'] } })).toBeUndefined();
    });
});
