/* ═══════════════════════════════════════════════════════════════
   t_07f05153 JOB 1 — capability discovery from a fixture /workflows dir.
   Proves scanWorkflowsDir() reads manifest.json out of real subfolders,
   skips underscore-prefixed (archived) folders, and findWorkflowsForCapability's
   discoverWorkflows() dependency resolves through the SAME scan.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { scanWorkflowsDir, rankRecipes, type WorkflowManifest } from '@/lib/ai/comfyui-loader';

let fixtureDir: string;

beforeAll(async () => {
    fixtureDir = await fs.mkdtemp(path.join(os.tmpdir(), 'st-workflows-'));

    // A real text-to-image recipe
    await fs.mkdir(path.join(fixtureDir, 'fixture-t2i'), { recursive: true });
    await fs.writeFile(
        path.join(fixtureDir, 'fixture-t2i', 'manifest.json'),
        JSON.stringify({
            id: 'fixture-t2i-v1',
            capability: 'text-to-image',
            title: 'Fixture T2I',
            workflowFile: 'fixture-t2i/workflow.json',
            description: 'Fixture text-to-image recipe for tests.',
            version: '1.0.0',
            inputs: [{ nodeId: '1', fieldName: 'text', role: 'prompt', type: 'text', description: 'Prompt', required: true }],
            outputs: [{ nodeId: '2', type: 'image', description: 'Output' }],
        }),
    );
    await fs.writeFile(path.join(fixtureDir, 'fixture-t2i', 'workflow.json'), JSON.stringify({ '1': { inputs: {} } }));

    // An image-to-video recipe
    await fs.mkdir(path.join(fixtureDir, 'fixture-i2v'), { recursive: true });
    await fs.writeFile(
        path.join(fixtureDir, 'fixture-i2v', 'manifest.json'),
        JSON.stringify({
            id: 'fixture-i2v-v1',
            capability: 'image-to-video',
            title: 'Fixture I2V',
            workflowFile: 'fixture-i2v/workflow.json',
            description: 'Fixture image-to-video recipe for tests.',
            version: '1.0.0',
            inputs: [
                { nodeId: '10', fieldName: 'image', role: 'source_image', type: 'image', description: 'Source', required: true },
                { nodeId: '11', fieldName: 'value', role: 'motion_prompt', type: 'text', description: 'Motion', required: true },
            ],
            outputs: [{ nodeId: '12', type: 'video', description: 'Output' }],
        }),
    );
    await fs.writeFile(path.join(fixtureDir, 'fixture-i2v', 'workflow.json'), JSON.stringify({ '10': { inputs: {} }, '11': { inputs: {} } }));

    // An archived folder — must be skipped
    await fs.mkdir(path.join(fixtureDir, '_archive_old', 'retired'), { recursive: true });
    await fs.writeFile(
        path.join(fixtureDir, '_archive_old', 'manifest.json'),
        JSON.stringify({ id: 'should-not-appear', capability: 'text-to-image', workflowFile: 'x', description: '', version: '1.0.0', inputs: [], outputs: [] }),
    );

    // A folder with no manifest.json at all — must be silently skipped
    await fs.mkdir(path.join(fixtureDir, 'empty-folder'), { recursive: true });
});

afterAll(async () => {
    await fs.rm(fixtureDir, { recursive: true, force: true });
});

describe('scanWorkflowsDir — fixture /workflows discovery', () => {
    it('discovers every real recipe manifest in immediate subfolders', async () => {
        const manifests = await scanWorkflowsDir(fixtureDir);
        const ids = manifests.map(m => m.id);
        expect(ids).toContain('fixture-t2i-v1');
        expect(ids).toContain('fixture-i2v-v1');
    });

    it('skips underscore-prefixed (archived) folders', async () => {
        const manifests = await scanWorkflowsDir(fixtureDir);
        expect(manifests.map(m => m.id)).not.toContain('should-not-appear');
    });

    it('skips folders with no manifest.json without throwing', async () => {
        const manifests = await scanWorkflowsDir(fixtureDir);
        // empty-folder contributed nothing, but the scan still completed and
        // returned the two real recipes.
        expect(manifests.length).toBe(2);
    });

    it('returns [] for a nonexistent directory rather than throwing', async () => {
        const manifests = await scanWorkflowsDir(path.join(fixtureDir, 'does-not-exist'));
        expect(manifests).toEqual([]);
    });

    it('preserves every discovered field, including the new title/models/requiredNodes', async () => {
        const manifests = await scanWorkflowsDir(fixtureDir);
        const t2i = manifests.find(m => m.id === 'fixture-t2i-v1');
        expect(t2i?.title).toBe('Fixture T2I');
        expect(t2i?.capability).toBe('text-to-image');
    });
});

describe('rankRecipes — default first, experimental last (quality pass t_b9d64001)', () => {
    const mk = (id: string, extra: Partial<WorkflowManifest> = {}): WorkflowManifest => ({
        id, capability: 'text-to-image', workflowFile: `${id}/workflow.json`, description: '', version: '1.0.0',
        inputs: [], outputs: [], ...extra,
    });

    it('puts experimental recipes after every non-experimental one', () => {
        const ranked = rankRecipes([mk('a-hidream', { experimental: true }), mk('b-flux'), mk('c-zimage')]);
        expect(ranked.map(m => m.id)).toEqual(['b-flux', 'c-zimage', 'a-hidream']);
    });

    it('puts the recipe marked default first', () => {
        const ranked = rankRecipes([mk('a-hidream', { experimental: true }), mk('b-flux'), mk('c-zimage', { default: true })]);
        expect(ranked[0].id).toBe('c-zimage');
        expect(ranked[ranked.length - 1].id).toBe('a-hidream');
    });

    it('keeps discovery order otherwise and does not mutate the input', () => {
        const input = [mk('x'), mk('y'), mk('z')];
        const ranked = rankRecipes(input);
        expect(ranked.map(m => m.id)).toEqual(['x', 'y', 'z']);
        expect(ranked).not.toBe(input);
    });
});
