/* ONE-DOOR (owner 2026-12-08): "the rule is just one door — we must eliminate the old upscaler".
   (1) the old Upscale Video modifier door is gone (tool, runner case, route, router);
   (2) a saved old modifier loads as the Upscale card — same id, same wires, its Target kept;
   (3) the old door's local GPU path lives on as Upscale card engines that really run (or say plainly why not). */
import { describe, it, expect, beforeAll } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import '@/lib/studio-bridge/manifests/comfyui-server-wiring';
import { syncComfyUICapabilities, comfyUIManifest } from '@/lib/studio-bridge/manifests/comfyui';
import { migrateOldUpscalers } from '@/components/vpb/old-upscaler-migration';
import { TOOL_BY_KEY } from '@/components/vpb/tool-manifest';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import { keyFieldSet } from '@/lib/studio-bridge/cell-truth';
import { cardCannotRun, gpuUpscaleOptions } from '@/lib/studio-bridge/finishing-tool';
import { gridCellByMenuId } from '@/lib/studio-bridge/grid';
import { upscaleMaxShortEdgeOf } from '@/lib/studio-bridge/upres-ladder';
import type { VideoGenerationRequest } from '@/lib/studio-bridge/types';

describe('the old door is gone', () => {
    it('no tool, no runner case, no route, no router', () => {
        expect(TOOL_BY_KEY['upscale-video']).toBeUndefined();
        expect(readFileSync('src/components/vpb/run-modifier.ts', 'utf8')).not.toMatch(/'upscale-video'|route-upscale-video/);
        expect(existsSync('src/app/api/route-upscale-video/route.ts')).toBe(false);
        expect(readFileSync('src/lib/ai/post-processing-router.ts', 'utf8')).not.toMatch(/routeVideoUpscale|topazlabs\/video-upscale/);
        expect(readFileSync('src/lib/capability-map.data.ts', 'utf8')).not.toMatch(/post-processing-router:/);
    });
});

describe('a saved old upscaler loads as the Upscale card', () => {
    const extras = [
        { id: 'reframe-1', type: 'reframeNode', position: { x: 10, y: 20 }, data: { toolKey: 'upscale-video', toolParams: { targetResolution: '1080p' } } },
        { id: 'reframe-2', type: 'reframeNode', position: { x: 0, y: 0 }, data: { toolKey: 'upscale-video' } },
        { id: 'fx-1', type: 'fxNode', position: { x: 0, y: 0 }, data: { toolKey: 'restyle' } },
    ];
    const edges = [
        { id: 'e1', source: 'shot-0', target: 'reframe-1', sourceHandle: 'image-out', targetHandle: 'image-in' },
        { id: 'e2', source: 'reframe-1', target: 'reframe-2', sourceHandle: 'image-out', targetHandle: 'image-in' },
        { id: 'e3', source: 'shot-0', target: 'fx-1', sourceHandle: 'image-out', targetHandle: 'image-in' },
    ];

    it('same id + place, Upscale card type, the picked Target as the card Size at the film shape; nothing dropped', () => {
        const m = migrateOldUpscalers(extras, edges, '2.39:1');
        expect(m.moved).toBe(2);
        expect(m.extras).toHaveLength(3);
        expect(m.extras![0]).toEqual({ id: 'reframe-1', type: 'upscaleNode', position: { x: 10, y: 20 }, data: { settings: { width: 2582, height: 1080 } } });
        expect(m.extras![1]).toMatchObject({ id: 'reframe-2', type: 'upscaleNode', data: {} }); // no pick → the card's own default
        expect(m.extras![2]).toBe(extras[2]);
    });

    it('wires land on the card\'s clip in / clip out by the drag rule; other wires untouched', () => {
        const m = migrateOldUpscalers(extras, edges, '16:9');
        expect(m.edges).toEqual([
            { id: 'e1', source: 'shot-0', target: 'reframe-1', sourceHandle: 'out', targetHandle: 'finish-clip-in' },
            { id: 'e2', source: 'reframe-1', target: 'reframe-2', sourceHandle: 'finish-clip-out', targetHandle: 'finish-clip-in' },
            edges[2],
        ]);
    });

    it('a project without one is handed back as it was', () => {
        const r = migrateOldUpscalers([extras[2]], [edges[2]]);
        expect(r.moved).toBe(0);
        expect(r.extras![0]).toBe(extras[2]);
    });

    it('the canvas restore runs it', () => {
        expect(readFileSync('src/components/vpb/MuybridgeNodeGraph.tsx', 'utf8')).toMatch(/migrateOldUpscalers\(savedExtras, savedEdges/);
    });
});

describe('your GPU upscalers are Upscale card engines', () => {
    beforeAll(async () => { await syncComfyUICapabilities(); });
    const ctx = { keyBag: keyFieldSet(['comfyui']), gpuReachable: true, today: '2026-12-08' } as never;
    const row = (id: string) => toolEngines('upscale-video', ctx).find((r) => r.manifestId === 'comfyui' && r.modelId === id);

    it('x2 and Tiled Fusion run; x4 says plainly why not; each says its biggest short edge', () => {
        for (const id of ['ltx-upscale-x2', 'ltx-tiled-fusion-4k']) {
            expect(row(id)?.truth.usable, `${id}: ${row(id)?.truth.reason}`).toBe(true);
            expect(cardCannotRun('upscale-video', row(id)!.cell)).toBeNull();
        }
        expect(row('ltx-upscale-x4')?.truth.usable).toBe(false);
        expect(cardCannotRun('upscale-video', row('ltx-upscale-x4')!.cell)).toMatch(/not cleared to run yet: .*540p/);
        expect(upscaleMaxShortEdgeOf(row('ltx-tiled-fusion-4k')!.cell)).toBe(4320);
        expect(upscaleMaxShortEdgeOf(row('ltx-upscale-x2')!.cell)).toBe(2176);
    });

    it('the card sends what each recipe needs: the clip, the recipe by id, its own size inputs', () => {
        const tiled = gridCellByMenuId('comfyui|ltx-tiled-fusion-4k')!;
        const o = gpuUpscaleOptions(tiled, { sourceWidth: 1920, sourceHeight: 1080, width: 7680, height: 4320, seed: 7 }, '');
        expect(o).toMatchObject({ comfyRecipeId: 'ltx-tiled-fusion-4k', recipeInputs: { output_size: '8K', out_width: 7680, out_height: 4320, seed: 7 } });
        const x2 = gpuUpscaleOptions(gridCellByMenuId('comfyui|ltx-upscale-x2')!, { sourceWidth: 640, sourceHeight: 360 }, '');
        expect(x2).toMatchObject({ comfyRecipeId: 'ltx-upscale-x2', recipeInputs: { short_side: 736 } }); // 2 × 360, /32 (gpuToolInputs)
        expect(() => gpuUpscaleOptions(tiled, {}, '')).toThrow(/nothing was sent/);
        // The GPU door puts the clip on source_video and the card's inputs over the generic ones.
        const req = { type: 'video', capability: 'video-upscale-tiled-fusion', prompt: '', sourceVideo: 'data:video/mp4;base64,AA', providerOptions: { ...o, width: 7680, height: 4320 } } as unknown as VideoGenerationRequest;
        const body = comfyUIManifest.requestTransformer(req).body as { __comfyRecipeId: string; __comfyInputs: Record<string, unknown> };
        expect(body.__comfyRecipeId).toBe('ltx-tiled-fusion-4k');
        expect(body.__comfyInputs).toMatchObject({ source_video: 'data:video/mp4;base64,AA', output_size: '8K', out_width: 7680 });
    });
});
