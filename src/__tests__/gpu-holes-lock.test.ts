// @vitest-environment jsdom
/* LOCK (owner plan 2026-11-13 step 1b): the GPU holes from the last AD GPU round (LTX-11 … LTX-15).
   LTX-13 SDR→HDR takes the HLG mp4 + EXR zip (no ProRes .mov) · LTX-15 the AD's Style LoRA = the shot card's slot
   function, LTX on your GPU only · LTX-12 a card's own frame cache is never an "unasked change" · LTX-14 the cable
   check reads THE cable by id from the live canvas; the run says which pictures really went · LTX-11 a take is
   resolved ONCE from its number to its id; a deleted take never shifts the target. */
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { LTX_GPU_TOOLS, gpuOutputFiles, takeIdForNumber, takeNumberForId } from '@/lib/ltx-gpu-tools';
import { styleLoraPatch, styleLoraEngineOk, setShotStyleLora } from '@/lib/style-lora';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { sentRefsLine } from '@/lib/assistant-director/ad-muybridge-tools';
import { confirmChange } from '@/lib/assistant-director/ad-change-check';
import { snapshotWorld, diffWorld } from '@/lib/assistant-director/ad-world';
import { registerCanvasEdgeReader, registerCanvasCardDoors, registerClipKeyReader, registerGpuToolRunner, type CanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';
import { useSegments } from '@/stores/segment-store';
import type { Segment } from '@/lib/segments';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
const view = (file: string) => ({ type: 'video', url: `http://gpu/view?filename=${encodeURIComponent(file)}&subfolder=storytown&type=output` });

describe('LTX-13: SDR to HDR keeps the HLG take + EXR zip — no ProRes master is asked of it', () => {
    it('one output rule: HDR (exr-zip) needs no .mov; Alpha Matte (prores-alpha) still does', () => {
        for (const t of [LTX_GPU_TOOLS.hdr!, LTX_GPU_TOOLS.hdr!.at4k!]) {
            expect(t.master).toBe('exr-zip');
            expect(gpuOutputFiles(t, [view('storytown/hdr_hlg_00001.mp4')])).toEqual({ preview: view('storytown/hdr_hlg_00001.mp4').url });
        }
        const alpha = LTX_GPU_TOOLS['alpha-gen']!;
        expect(gpuOutputFiles(alpha, [view('storytown/ltx-tool_00001.mp4')])).toEqual({ error: 'the GPU returned no ProRes 4444 master — nothing was saved' });
        expect(gpuOutputFiles(alpha, [view('storytown/ltx-alpha_00001.mov'), view('storytown/ltx-tool_00001.mp4')]))
            .toEqual({ preview: view('storytown/ltx-tool_00001.mp4').url, master: view('storytown/ltx-alpha_00001.mov').url });
        expect(gpuOutputFiles(LTX_GPU_TOOLS['clean-plate']!, [])).toEqual({ error: 'the GPU finished but returned no video' });
    });
    it('the runner (menu row AND AD) uses that one rule — the old "any master needs a .mov" line is gone', () => {
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner).toMatch(/const files = gpuOutputFiles\(spec, outs, location\.href\);/);
        expect(runner).not.toMatch(/spec\.master && !masterRaw/);
    });
});

const seg = (over: Partial<Segment>): Segment => ({ id: 's1', timelineId: 't', trackId: 'v1', start: 0, duration: 5, job: 'text-to-video', prompt: 'x', status: 'idle', source: {}, ...over } as unknown as Segment);

describe('LTX-15: the AD\'s Style LoRA is the shot card\'s slot — LTX on your GPU only', () => {
    beforeEach(() => useSegments.setState({ segments: [seg({ modelPick: 'comfyui|ltx-2.5-distilled' })] }));

    it('the slot rule: your-GPU LTX takes it; fal / DFR refuse in plain words; only a file on the GPU; strength 0–2', () => {
        expect(styleLoraEngineOk('comfyui|ltx-2.5-distilled')).toBe(true);
        expect(styleLoraEngineOk('comfyui|ltx-2.5-dfr')).toBe(false);
        expect(styleLoraEngineOk('fal|ltx-2.5-fast')).toBe(false);
        expect(styleLoraPatch('fal|ltx-2.5-fast', 'LTX 2.5 Fast', { lora: 'storytown/sal.safetensors' }, {})).toEqual({ error: expect.stringContaining('LTX 2.5 Fast can\'t load a Style LoRA — a LoRA only runs with LTX on your GPU') });
        expect(styleLoraPatch('comfyui|x', 'LTX', { lora: 'storytown/nope.safetensors' }, {}, ['storytown/sal.safetensors'])).toEqual({ error: expect.stringContaining('is not on your GPU now. Style LoRAs on it: storytown/sal.safetensors') });
        expect(styleLoraPatch('comfyui|x', 'LTX', { lora: '../etc.safetensors' }, {})).toHaveProperty('error');
        expect(styleLoraPatch('comfyui|x', 'LTX', { strength: 3 }, { styleLora: 'a.safetensors' })).toHaveProperty('error');
        expect(styleLoraPatch('comfyui|x', 'LTX', { strength: 1 }, {})).toEqual({ error: expect.stringContaining('no Style LoRA on this shot') });
        expect(styleLoraPatch('comfyui|x', 'LTX', { lora: 'storytown/sal.safetensors', strength: 1.2 }, {}, ['storytown/sal.safetensors']))
            .toEqual({ patch: { styleLora: 'storytown/sal.safetensors', styleLoraStrength: 1.2 } });
        // owner 2026-11-19 (project LoRAs): "None" is a real choice that beats the project default; '' / null = back to the default
        expect(styleLoraPatch('comfyui|x', 'LTX', { lora: 'none' }, { styleLora: 'a.safetensors' })).toEqual({ patch: { styleLora: 'none', styleLoraStrength: undefined } });
        expect(styleLoraPatch('comfyui|x', 'LTX', { lora: null }, { styleLora: 'a.safetensors' })).toEqual({ patch: { styleLora: undefined, styleLoraStrength: undefined } });
    });

    it('setShotStyleLora writes the shot by id and reads it back; another engine changes nothing', async () => {
        // read back through the ONE resolver (lib/project-lora shotLora): 'ltx-2.5-distilled' is no recipe with a LoRA slot → said, never silent
        expect(await setShotStyleLora('s1', { lora: 'storytown/sal.safetensors', strength: 0.6 })).toEqual({ ok: true, styleLora: 'storytown/sal.safetensors', strength: 0.6, name: 'sal',
            line: 'This engine can\'t use a LoRA — it will run without it.' });
        expect(useSegments.getState().segments[0]).toMatchObject({ styleLora: 'storytown/sal.safetensors', styleLoraStrength: 0.6 });
        useSegments.setState({ segments: [seg({ modelPick: 'fal|ltx-2.5-fast' })] });
        expect((await setShotStyleLora('s1', { lora: 'storytown/sal.safetensors' }, { engineName: 'LTX 2.5 Fast' })).ok).toBe(false);
        expect(useSegments.getState().segments[0].styleLora).toBeUndefined();
    });

    it('one action, two doors: the card slot and every AD video door call setShotStyleLora', async () => {
        expect(read('src/components/vpb/SegmentSettings.tsx')).toMatch(/setShotStyleLora\(seg\.id, ask, \{ engineName: name \}\)/);
        expect(read('src/components/vpb/SegmentSettings.tsx')).not.toMatch(/update\(seg\.id, \{ styleLora/);
        for (const k of ['setShotSettings', 'makeSegment', 'generateVideo']) {
            const ids = getADTool(k)!.params.map((p) => p.id);
            expect(ids, k).toEqual(expect.arrayContaining(['styleLora', 'styleLoraStrength']));
        }
        const tools = read('src/lib/assistant-director/ad-muybridge-tools.ts');
        expect(tools).toMatch(/return setShotStyleLora\(segmentId,/);
        expect(tools.match(/applyStyleLoraArgs\(segmentId, args/g)?.length).toBe(2); // setShotSettings + placeAndMake (makeSegment / generateVideo)
        // setShotSettings refuses on a non-GPU engine with the plain line, nothing written
        useSegments.setState({ segments: [seg({ modelPick: 'fal|ltx-2.5-fast' })] });
        const r = await getADTool('setShotSettings')!.run({ segmentId: 's1', styleLora: 'storytown/sal.safetensors' });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('a LoRA only runs with LTX on your GPU');
    });
});

describe('LTX-12: a card\'s own frame cache is never an "unasked change"', () => {
    it('extractedFrames written by a shot Picture card mounting mid-run → no change; a real data change still is one', async () => {
        let data: Record<string, unknown> = { shotIndex: 0, shotLabel: 'Diner wide' };
        registerCanvasCardDoors({ list: () => ({ nodes: [{ id: 'shot-0', type: 'cardNode', position: { x: 0, y: 0 }, data }], edges: [] }) } as unknown as CanvasCardDoors);
        try {
            const before = await snapshotWorld();
            data = { ...data, extractedFrames: { first: 'data:image/jpeg;base64,AAA', last: 'data:image/jpeg;base64,BBB' } };
            expect(diffWorld(before, await snapshotWorld()).filter((c) => c.key.startsWith('canvas.'))).toEqual([]);
            data = { ...data, shotLabel: 'Diner close' };
            expect(diffWorld(before, await snapshotWorld()).map((c) => c.key)).toContain('canvas.nodes[shot-0]');
        } finally { registerCanvasCardDoors(null); }
        // the GPU runner never writes canvas cards
        expect(read('src/components/vpb/ltx/use-segment-runner.ts')).not.toMatch(/setNodes|updateNodeData/);
    });
});

describe('LTX-14: the cable check reads THE cable by id from the live canvas; the run says which pictures went', () => {
    it('a cable that commits on the next render passes (it waits ≤1 s) and is read by its id', async () => {
        const asked: Array<string | undefined> = [];
        let there = false;
        setTimeout(() => { there = true; }, 150);
        registerCanvasEdgeReader((s, t, id) => { asked.push(id); return there && s === 'bible-sal' && t === 'segment-s1' && id === 'edge-1'; });
        try {
            const r = await confirmChange('connectNodes', { sourceNodeId: 'bible-sal', targetNodeId: 'segment-s1' },
                { ok: true, message: 'Wired.', data: { sourceNodeId: 'bible-sal', targetNodeId: 'segment-s1', meaning: 'reference', edgeId: 'edge-1' } });
            expect(r.ok).toBe(true);
            expect(r.message).toContain('the cable edge-1 is on the canvas');
            expect(asked.every((id) => id === 'edge-1')).toBe(true);
        } finally { registerCanvasEdgeReader(null); }
        const graph = read('src/components/vpb/MuybridgeNodeGraph.tsx');
        expect(graph).toMatch(/registerCanvasEdgeReader\(\(s, t, id\) => \(rfInstance\.current\?\.getEdges\(\) \?\? edgesRef\.current\)/);
        expect(graph).toMatch(/return \{ ok: true, message: `Connected them with \$\{words\}\.\$\{swap\}`, meaning: res\.meaning, edgeId \};/);
        expect(graph).toMatch(/return \{ ok: true, message, edgeId \};/);
    });

    it('the receipt lists the pictures the runner REALLY sent, and any wired Bible card that did not go', () => {
        const ents = [{ id: 'sal', name: 'Sal' }, { id: 'diner', name: 'Diner' }];
        expect(sentRefsLine('LTX 2.5 · Ingredients', [{ entityId: 'sal', label: 'Sal', role: 'picture' }, { entityId: 'diner', label: 'Diner', role: 'picture' }], ['sal', 'diner'], ents))
            .toBe('Pictures sent to LTX 2.5 · Ingredients: Sal (picture), Diner (picture).');
        expect(sentRefsLine('Kling', [], ['sal'], ents)).toBe('Wired but NOT sent as pictures: Sal — Kling takes no reference pictures (words only).');
        expect(sentRefsLine('X', [], [], ents)).toBe('');
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner.match(/refs: sentRefs\(referenceImages\)/g)?.length).toBe(2);
        expect(runner.match(/settings: \{ \.\.\.withRefs\(withSeed\(takeSettings\(seg, ranWords, size\), shot\.seed\), referenceImages\)/g)?.length).toBe(2);
    });
});

describe('LTX-11 follow-up: a take is picked by ID — the number is only the director\'s words, resolved once', () => {
    const takes = [{ take: 1, key: 'k1' }, { take: 2, key: 'k2' }, { take: 3, key: 'k3' }, { take: 4, key: 'k4' }];
    it('number → id once; after take 2 is deleted the same id is now take 3; a deleted take = loud', () => {
        expect(takeIdForNumber(takes, 4)).toEqual({ id: 'k4' });
        expect(takeIdForNumber(takes, 9)).toEqual({ error: 'this clip has no take 9 (it has 4)' });
        expect(takeIdForNumber([{ take: 1, key: null }], 1)).toHaveProperty('error');
        const afterDelete = [{ take: 1, key: 'k1' }, { take: 2, key: 'k3' }, { take: 3, key: 'k4' }];
        expect(takeNumberForId(afterDelete, 'k4')).toBe(3);
        expect(takeNumberForId(afterDelete, 'k2')).toEqual({ error: expect.stringContaining('no longer on this clip') });
    });

    it('the AD resolves "take 4" before the ask card and runs the runner by that id', async () => {
        const seen: Array<Record<string, unknown> | undefined> = [];
        registerClipKeyReader((id) => (id === 'c1' ? { kind: 'video', mediaKey: 'k4', width: 1280, height: 704, seconds: 4, takes: takes.map((t) => ({ ...t, active: t.take === 4 })) } : null));
        registerGpuToolRunner(async (_tool, clipId, opts) => {
            seen.push(opts as Record<string, unknown>);
            return { ok: true, clipId, take: 5, engine: 'LTX Relight (your GPU)', recipe: 'ltx-relight', width: 1280, height: 704, fileSeconds: 4,
                makes: { width: 1280, height: 704, seconds: 4, exact: true }, seed: 1, readBack: 'size', sourceTake: 3, sourceKey: 'x', sourceTakeId: 'k4' };
        });
        try {
            const tool = getADTool('runGpuTool')!;
            const args: Record<string, unknown> = { tool: 'clean-plate', clipId: 'c1', take: 4 };
            expect(await tool.precheck!(args)).toBeNull();
            expect(args.takeId).toBe('k4');
            // take 2 deleted between the ask and the yes: the id still names the same take (now number 3)
            const r = await tool.run(args);
            expect(seen[0]).toMatchObject({ takeId: 'k4' });
            expect(seen[0]).not.toHaveProperty('take');
            expect(r.ok).toBe(true);
            expect(await tool.precheck!({ tool: 'clean-plate', clipId: 'c1', take: 9 })).toContain('this clip has no take 9');
        } finally { registerClipKeyReader(null); registerGpuToolRunner(null); }
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner).toMatch(/takeNumberForId\(durableTakeKeys\(model, clipId\), opts\.takeId\)/);
    });
});
