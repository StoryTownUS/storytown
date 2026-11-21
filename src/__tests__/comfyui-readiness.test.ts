/* ═══════════════════════════════════════════════════════════════
   t_07f05153 JOB 2 — readiness check against fixture /object_info + /models JSON.
   Proves checkRecipeReadiness/checkAllRecipesReadiness correctly classify
   ready vs missing-model vs missing-node-pack, using the exact wire shapes
   ComfyUI's /object_info and /models/<folder> endpoints return.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import type { WorkflowManifest } from '@/lib/ai/comfyui-loader';
import {
    checkRecipeReadiness, checkAllRecipesReadiness, foldersNeededBy,
    type ObjectInfo, type InstalledModelsByFolder,
} from '@/lib/ai/comfyui-readiness';

function recipe(overrides: Partial<WorkflowManifest>): WorkflowManifest {
    return {
        id: 'r1', capability: 'text-to-image', title: 'Recipe', workflowFile: 'r1/workflow.json',
        description: '', version: '1.0.0', inputs: [], outputs: [{ nodeId: '1', type: 'image', description: '' }],
        ...overrides,
    };
}

describe('checkRecipeReadiness — fixture /object_info + /models', () => {
    it('is ready when every declared model file and node pack is installed', () => {
        const manifest = recipe({
            models: [{ file: '4x-UltraSharp.pth', folder: 'upscale_models', url: 'https://example.com', sizeGB: 0.067 }],
            requiredNodes: [],
        });
        const objectInfo: ObjectInfo = { UpscaleModelLoader: {}, ImageUpscaleWithModel: {} };
        const installed: InstalledModelsByFolder = { upscale_models: ['4x-UltraSharp.pth', 'RealESRGAN_x4plus.pth'] };

        const result = checkRecipeReadiness(manifest, objectInfo, installed);
        expect(result.ready).toBe(true);
        expect(result.missingModels).toEqual([]);
        expect(result.missingNodes).toEqual([]);
    });

    it('flags a missing model file by name', () => {
        const manifest = recipe({
            models: [{ file: 'birefnet.safetensors', folder: 'background_removal', url: 'https://example.com/birefnet.safetensors', sizeGB: 0.42 }],
        });
        const objectInfo: ObjectInfo = {};
        const installed: InstalledModelsByFolder = { background_removal: [] }; // box has the folder but not the file

        const result = checkRecipeReadiness(manifest, objectInfo, installed);
        expect(result.ready).toBe(false);
        expect(result.missingModels).toHaveLength(1);
        expect(result.missingModels[0].file).toBe('birefnet.safetensors');
        expect(result.missingModels[0].url).toBe('https://example.com/birefnet.safetensors');
    });

    it('flags a missing required node pack by name+url, using the pack signature table', () => {
        const manifest = recipe({
            requiredNodes: [{ name: 'ComfyUI-LTXVideo', url: 'https://github.com/Lightricks/ComfyUI-LTXVideo' }],
        });
        // object_info WITHOUT the LTXVideo pack's signature node class
        const objectInfo: ObjectInfo = { CheckpointLoaderSimple: {}, KSampler: {} };

        const result = checkRecipeReadiness(manifest, objectInfo, {});
        expect(result.ready).toBe(false);
        expect(result.missingNodes).toEqual([{ name: 'ComfyUI-LTXVideo', url: 'https://github.com/Lightricks/ComfyUI-LTXVideo' }]);
    });

    it('recognizes an installed node pack via its signature node class', () => {
        const manifest = recipe({
            requiredNodes: [{ name: 'ComfyUI-LTXVideo', url: 'https://github.com/Lightricks/ComfyUI-LTXVideo' }],
        });
        const objectInfo: ObjectInfo = { LTXVAudioVAEEncode: {} }; // the pack's signature node IS present

        const result = checkRecipeReadiness(manifest, objectInfo, {});
        expect(result.ready).toBe(true);
        expect(result.missingNodes).toEqual([]);
    });

    it('matches an installed model filename under a backslash-joined subfolder path (Windows ComfyUI)', () => {
        const manifest = recipe({
            models: [{ file: 'mychar.safetensors', folder: 'loras', url: 'https://example.com', sizeGB: 0.1 }],
        });
        const installed: InstalledModelsByFolder = { loras: ['flux_trainer\\mychar.safetensors'] };

        const result = checkRecipeReadiness(manifest, {}, installed);
        expect(result.ready).toBe(true);
    });

    it('checkAllRecipesReadiness returns one entry per recipe, independently classified', () => {
        const ready = recipe({ id: 'ready-one', models: [] });
        const missing = recipe({ id: 'missing-one', models: [{ file: 'x.safetensors', folder: 'checkpoints', url: 'https://x', sizeGB: 1 }] });

        const results = checkAllRecipesReadiness([ready, missing], {}, { checkpoints: [] });
        expect(results.find(r => r.recipeId === 'ready-one')?.ready).toBe(true);
        expect(results.find(r => r.recipeId === 'missing-one')?.ready).toBe(false);
    });

    it('foldersNeededBy collects the distinct set of model folders across recipes', () => {
        const a = recipe({ models: [{ file: 'a', folder: 'checkpoints', url: 'x', sizeGB: 1 }] });
        const b = recipe({ models: [{ file: 'b', folder: 'loras', url: 'x', sizeGB: 1 }, { file: 'c', folder: 'checkpoints', url: 'x', sizeGB: 1 }] });
        expect(foldersNeededBy([a, b]).sort()).toEqual(['checkpoints', 'loras']);
    });
});
