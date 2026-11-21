/* Owner rule (2026-11-09): PICKED = runs; AUTO = proven first. "How can I test it if the option is off?" */
import { describe, it, expect } from 'vitest';
import { resolveManifestForCapability } from '@/lib/studio-bridge/routing';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { canReach, canRun } from '@/lib/studio-bridge/key-access';
import { resolveEnginePick, type EditorProviderOption } from '@/components/image-editor-providers';
import { catalogModels } from '@/lib/assistant-director/ad-model-catalog';
import { GRID } from '@/lib/studio-bridge/grid';

const FAL = { FAL_KEY: 'f' };

describe('picked = runs; auto = proven first', () => {
    it('a picked untested engine with its key resolves to itself; auto never lands on an untested one', () => {
        const higgs = getProviderById('higgsfield');
        expect(higgs?.wireVerified).toBe(false);
        const cap = higgs!.capabilities[0];
        expect(resolveManifestForCapability(cap, { HIGGSFIELD_API_KEY: 'h' }, 'higgsfield').id).toBe('higgsfield');
        expect(resolveManifestForCapability('image-to-video', FAL).wireVerified).toBe(true);
    });

    it('a tool whose keyed engines are only untested is reachable (never locked), but auto canRun stays false', () => {
        expect(canRun('video-matte', FAL)).toBe(false);
        expect(canReach('video-matte', FAL)).toBe(true);
    });

    it('the picture editor default never lands on an untested option; a stored pick of one is honoured', () => {
        const o = (id: string, untested?: boolean): EditorProviderOption => ({ providerId: id, modelId: id, modelName: id, route: 'via fal.ai', local: false, supportsMask: false, expandsByFrame: false, isDefault: false, reachable: true, ...(untested ? { untested } : {}) });
        const opts = [o('new', true), o('proven')];
        expect(resolveEnginePick(opts, undefined)?.providerId).toBe('proven');
        expect(resolveEnginePick(opts, 'new|new')?.providerId).toBe('new');
        expect(resolveEnginePick([o('new', true)], undefined)).toBeUndefined();
    });

    it("the AD's catalog carries videoReferencePlan's answer on video shot doors", () => {
        const ctx = { keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-09' };
        const doors = catalogModels(GRID, ctx, { medium: 'video' }).flatMap((m) => m.doors);
        expect(doors.some((d) => d.refs?.takes)).toBe(true);
        expect(doors.filter((d) => d.job === 'video-to-video').every((d) => d.refs === undefined)).toBe(true);
    });
});
