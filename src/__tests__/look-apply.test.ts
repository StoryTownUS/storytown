/* Directive #76 — a look reaches the render by its KIND, and the engine constrains it.
   The one check that fails if that logic breaks: a trained look must never quietly
   render on a frontier engine, and the shot's own words must survive every path. */
import { describe, it, expect, vi } from 'vitest';

// planLook only touches the vault on the reference path; every case below stops short
// of it, so an empty vault is the honest stand-in.
vi.mock('@/lib/media-store', () => ({ getMedia: async () => null }));

import { planLook, LookEngineError } from '@/lib/look-apply';
import type { LookPreset } from '@/stores/look-store';

const SHOT = 'wide on the chapel, dusk';
const SIZE = { width: 1920, height: 1080 };
const LOCAL = { isLocal: true, name: 'ComfyUI (Local)' };
const FRONTIER = { isLocal: false, name: 'Veo' };

const look = (p: Partial<LookPreset>): LookPreset => ({
    id: 'l1', name: 'Chapel Bleach', workflowId: 'w', capability: 'c',
    params: {}, createdAt: 0, ...p,
});

describe('planLook', () => {
    it('leaves the shot alone when the film has no look', async () => {
        expect(await planLook(null, SHOT, FRONTIER, SIZE)).toEqual({ prompt: SHOT });
    });

    it('signature words append and travel to a frontier engine', async () => {
        const plan = await planLook(
            look({ kind: 'signature', signature: '16mm, bleach bypass' }), SHOT, FRONTIER, SIZE);
        expect(plan.prompt).toBe(`${SHOT}, 16mm, bleach bypass`);
        expect(plan.graph).toBeUndefined();
    });

    it('a trained look loads its file, leads with its trigger, keeps the shot', async () => {
        const plan = await planLook(
            look({ kind: 'lora', loraName: 'chapel.safetensors', trigger: 'chplbl', signature: 'grainy' }),
            SHOT, LOCAL, SIZE);
        expect(plan.prompt).toBe(`chplbl, ${SHOT}, grainy`);
        expect(plan.graph).toEqual({
            workflowId: 'flux-lora-styled-v1',
            inputs: { text: `chplbl, ${SHOT}, grainy`, lora_name: 'chapel.safetensors', ...SIZE },
        });
    });

    it('refuses a trained look on a frontier engine instead of dropping it', async () => {
        await expect(planLook(
            look({ kind: 'lora', loraName: 'chapel.safetensors' }), SHOT, FRONTIER, SIZE),
        ).rejects.toBeInstanceOf(LookEngineError);
    });

    it('refuses a borrowed look on a frontier engine', async () => {
        await expect(planLook(
            look({ kind: 'reference', referenceKey: 'k' }), SHOT, FRONTIER, SIZE),
        ).rejects.toBeInstanceOf(LookEngineError);
    });

    it('says so when the reference picture is gone from the vault', async () => {
        await expect(planLook(
            look({ kind: 'reference', referenceKey: 'k' }), SHOT, LOCAL, SIZE),
        ).rejects.toThrow(/vault/);
    });

    it('reads a pre-#76 save as inert words, not as a broken recipe', async () => {
        const plan = await planLook(look({ kind: 'recipe' }), SHOT, FRONTIER, SIZE);
        expect(plan).toEqual({ prompt: SHOT });
    });
});
