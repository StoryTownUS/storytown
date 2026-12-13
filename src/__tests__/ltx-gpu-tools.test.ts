/* LOCK (owner, 2026-11-11): LTX GPU tools — official recipe, pod-checked, smoke-tested, then wired.
   A clip-menu "your GPU" tool runs only when its recipe is Lightricks' official graph, every node class and model
   file was on the rented GPU (workflows/ltx-pod-snapshot.json = its /object_info), and a smoke render through the
   app's own ComfyUI code PASSED (workflows/<recipe>/SMOKE.md). Anything else is grayed with its real reason.
   One runner for the menus and the AD (runGpuTool), $0 "your GPU time" usage, the export carries the master. */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { LTX_GPU_TOOLS, gpuToolInputs, tiledOutputSize, reframeInputs, freeSoundTrack, MASTER_KEY, gpuVideoPixels, gpuWireSize } from '@/lib/ltx-gpu-tools';
import { videoCell } from '@/components/vpb/ltx/video-cell';
import { comfyUIManifest } from '@/lib/studio-bridge/manifests/comfyui';
import { CLIP_TOOLS, cardGpuEngines } from '@/lib/clip-tools';
import { MEDIA_CHECKED } from '@/lib/assistant-director/ad-change-check';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { throwIfJobFailed } from '@/lib/ai/comfyui-run';

const ROOT = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const snap = JSON.parse(read('workflows/ltx-pod-snapshot.json')) as { nodes: string[]; models: Record<string, string[] | null> };
const podFiles = new Set(Object.values(snap.models).flat().filter(Boolean) as string[]);
const podNodes = new Set(snap.nodes);
const tools = Object.entries(LTX_GPU_TOOLS);
/** A recipe's folder: workflows/<recipe> for the ltx-* tools, else the folder whose manifest id is the recipe
 *  (the v2 video-to-video recipes live in workflows/video-union-control, video-reimagine-combined). */
const dirOf = (recipe: string): string => {
    if (fs.existsSync(path.join(ROOT, 'workflows', recipe, 'manifest.json'))) return `workflows/${recipe}`;
    const hit = fs.readdirSync(path.join(ROOT, 'workflows')).find((d) => {
        const f = path.join(ROOT, 'workflows', d, 'manifest.json');
        return fs.existsSync(f) && JSON.parse(fs.readFileSync(f, 'utf8')).id === recipe;
    });
    return `workflows/${hit ?? recipe}`;
};

describe('LTX GPU tools: official recipe, pod-checked, smoke-tested, then wired', () => {
    // Ready tools must have one; a tool grayed at the pod check may not have its recipe built yet (its reason says why).
    it.each(tools.filter(([, t]) => t!.ready || fs.existsSync(path.join(ROOT, dirOf(t!.recipe), 'manifest.json'))))('%s has a recipe that is Lightricks\' official graph', (_id, t) => {
        const man = JSON.parse(read(`${dirOf(t!.recipe)}/manifest.json`));
        expect(man.id).toBe(t!.recipe);
        expect(man.officialRecipe).toMatch(/^https:\/\/(github\.com\/Lightricks\/ComfyUI-LTXVideo|huggingface\.co\/Lightricks)\//);
        const roles = ['source_video', 'source_image', ...(t!.sourceRole ? [t!.sourceRole] : [])];
        expect(man.inputs.some((i: { role?: string }) => roles.includes(i.role ?? ''))).toBe(true);
    });

    it.each(tools.filter(([, t]) => t!.ready))('%s (ready) — every node + model file is on the pod and its smoke PASSED', (_id, t) => {
        const dir = dirOf(t!.recipe);
        const g = JSON.parse(read(`${dir}/workflow.json`)) as Record<string, { class_type: string }>;
        const missingNodes = Object.values(g).map((n) => n.class_type).filter((c) => !podNodes.has(c));
        expect(missingNodes).toEqual([]);
        const man = JSON.parse(read(`${dir}/manifest.json`));
        const missingFiles = (man.models as { file: string }[]).map((m) => m.file).filter((f) => !podFiles.has(f));
        expect(missingFiles).toEqual([]);
        const smoke = read(`${dir}/SMOKE.md`).split('\n## ').pop()!; // the LATEST smoke decides
        expect(smoke).toMatch(/— PASS in \d+ s/);
        expect(smoke).toMatch(new RegExp(`Output \`[^\`]+\` \\([\\d.]+ MB, HTTP 200\\): .*codec_type=${t!.output === 'sound' ? 'audio' : 'video'}`));
        expect(smoke, 'a person looked at the frames / listened').toMatch(/- (Looked at|Listened)/);
    });

    it.each(tools)('%s — the clip row is live exactly when the tool is ready; a grayed tool says why', (id, t) => {
        const row = CLIP_TOOLS.find((c) => c.id === id);
        expect(row, `clip tool ${id}`).toBeDefined();
        // CHANGE-IT CARDS (2026-12-08): a "Change it" row lands its Canvas card (always live); the recipe is an ENGINE on
        // that card, usable exactly when ready (cardGpuEngines), greyed with the same reason.
        if (row!.modifier) {
            const e = cardGpuEngines(row!.modifier).find((g) => g.toolId === id);
            expect(e?.ready, `${id} engine on the ${row!.modifier} card`).toBe(t!.ready);
            if (!t!.ready) expect(e?.reason).toBe(t!.reason);
        } else expect(row!.wired).toBe(t!.ready);
        if (!t!.ready) expect((t!.reason ?? '').length).toBeGreaterThan(10);
    });

    it('the exact size reaches the model (clip size /32; Tiled Fusion ladder) and the card says the real W×H', () => {
        const clipTool = { recipe: 'x', ready: true, readBack: 'size' as const, size: 'clip' as const };
        expect(gpuToolInputs(clipTool, { width: 768, height: 384 }).short_side).toBe(384);
        expect(gpuToolInputs(clipTool, { width: 3840, height: 2160 }).short_side).toBe(1088);
        expect(gpuToolInputs({ ...clipTool, size: 'tiled' }, { width: 1920, height: 1080 }, { outputSize: '8K' }).output_size).toBe('8K');
        // Cinemagraph: the still's own shape at 768 long side (/32), the card's trigger words; Slow Motion keeps speed 0.5.
        const cine = gpuToolInputs(LTX_GPU_TOOLS.cinemagraph!, { width: 768, height: 384 }, { words: 'the sea water', seconds: 2 });
        expect([cine.width, cine.height, cine.duration, cine.speed]).toEqual([768, 384, 2, undefined]);
        // the trigger (CINEMAGRAPH_MOTION) is the recipe's triggerPhrase setting, joined in the graph after Prompt Enhance
        expect(cine.prompt).toMatch(/^tripod locked-off .* only the sea water moves, /);
        expect(gpuToolInputs(LTX_GPU_TOOLS['slow-motion']!, { width: 768, height: 384 }, { words: 'boat' }).speed).toBe(0.5);
        // LTX-4: the A100 made 3840×2176 (the /32 canvas); the recipe's tail T1 scales back to the EXACT size.
        expect(tiledOutputSize({ width: 1920, height: 1080 }, '4K')).toEqual({ width: 3840, height: 2160 });
        expect(tiledOutputSize({ width: 1920, height: 1080 }, '8K')).toEqual({ width: 7680, height: 4320 });
        expect(tiledOutputSize({ width: 1920, height: 1080 }, 'FullHD')).toEqual({ width: 1920, height: 1080 });
        expect(tiledOutputSize({ width: 768, height: 384 }, '4K')).toEqual({ width: 3840, height: 1920 });
        const tiled = gpuToolInputs({ ...clipTool, size: 'tiled' }, { width: 1920, height: 1080 }, { outputSize: '4K' });
        expect([tiled.out_width, tiled.out_height]).toEqual([3840, 2160]);
        const g = JSON.parse(read('workflows/ltx-tiled-fusion-4k/workflow.json'));
        expect(g.T1.class_type).toBe('ImageScale');
        expect(g['5518:4849'].inputs.images).toEqual(['T1', 0]);
        const roles = JSON.parse(read('workflows/ltx-tiled-fusion-4k/manifest.json')).inputs.filter((i: { nodeId: string }) => i.nodeId === 'T1').map((i: { role: string }) => i.role);
        expect(roles).toEqual(['out_width', 'out_height']);
        // Relight (the smoke's exact values): 768×384 → ball 86 px top-right, 13 px margin, 49 frames for 2 s.
        expect(gpuToolInputs(LTX_GPU_TOOLS.relight!, { width: 768, height: 384 }, { seconds: 2.04 })).toMatchObject(
            { width: 768, height: 384, short_side: 384, ball: 86, ball_h: 86, ball_x: 669, ball_y: 13, frames: 49 });
        // …and the official geometry at 1280×704 (143 px ball at x 1115, y 22), ≤ 121 frames (5 s).
        expect(gpuToolInputs(LTX_GPU_TOOLS.relight!, { width: 1920, height: 1056 }, { seconds: 9 })).toMatchObject(
            { width: 1280, height: 704, ball: 143, ball_x: 1115, ball_y: 22, frames: 121 });
        // Dub-It: the clip's shape /64, stage 1 = half (the smoke: 768×384 → 384×192).
        expect(gpuToolInputs(LTX_GPU_TOOLS['dub-it']!, { width: 768, height: 384 }, { words: 'Hello.' })).toMatchObject(
            { width: 768, height: 384, width1: 384, height1: 192, latent_w: 384, latent_h: 192, prompt: 'The person in the shot, speaking saying: "Hello."' });
        // Reframe: a 4:3 clip → 16:9 around it; a 16:9 clip → 2.39:1; short side ≤ 1088, rounded UP to /64 so the clip
        // fits unshrunk (maker-recipes: a 1920 long-side cap shrank a 1920×1080 clip to 800 px tall).
        expect(reframeInputs({ width: 512, height: 384 })).toEqual({ width: 704, height: 384, short_side: 384, 'setting:workingShortSide': 384 });
        expect(reframeInputs({ width: 1920, height: 1080 })).toEqual({ width: 2624, height: 1088, short_side: 1080, 'setting:workingShortSide': 1080 });
        expect(reframeInputs({ width: 3840, height: 2160 })).toMatchObject({ width: 2624, height: 1088, short_side: 1088 });
        // Foley: 1 + 8k frames at 24 fps, ≤ 169 (the official V2A graph).
        expect(gpuToolInputs(LTX_GPU_TOOLS.foley!, { width: 768, height: 384 }, { seconds: 2.04 }).frames).toBe(49);
        expect(gpuToolInputs(LTX_GPU_TOOLS.foley!, { width: 768, height: 384 }, { seconds: 30 }).frames).toBe(169);
    });

    it('Foley lands on a FREE sound track under its clip, never on top of a sound', () => {
        const tracks = [{ kind: 'video' }, { kind: 'audio' }, { kind: 'audio' }];
        expect(freeSoundTrack(tracks, [{ trackIndex: 1, startTime: 0, duration: 5 }], 2, 4)).toBe(2);
        expect(freeSoundTrack(tracks, [{ trackIndex: 1, startTime: 4, duration: 5 }], 0, 4)).toBe(1); // touching, not overlapping
        expect(freeSoundTrack(tracks, [{ trackIndex: 1, startTime: 0, duration: 9 }, { trackIndex: 2, startTime: 3, duration: 1 }], 2, 4)).toBe(-1);
    });

    it('a user LoRA reaches your GPU: shot card Style LoRA → request → the recipe\'s LoraLoaderModelOnly', async () => {
        const { shotProviderOptions } = await import('@/lib/ai/video-provider-options');
        expect(shotProviderOptions({ styleLora: 'storytown/x.safetensors', styleLoraStrength: 1 } as never)).toMatchObject({ styleLora: 'storytown/x.safetensors', styleLoraStrength: 1 });
        expect(read('src/lib/studio-bridge/manifests/comfyui.ts')).toMatch(/inputs\.style_lora = opts\.styleLora/);
        for (const r of ['text-image-to-video', 'image-to-video', 'first-last-frame']) {
            const man = JSON.parse(read(`workflows/${r}/manifest.json`));
            const roles = man.inputs.filter((i: { nodeId: string }) => i.nodeId === '9500').map((i: { role: string }) => i.role);
            expect(roles, r).toEqual(['style_lora', 'lora_strength']);
            expect(JSON.parse(read(`workflows/${r}/workflow.json`))['9500'].class_type).toBe('LoraLoaderModelOnly');
        }
        expect(read('src/components/vpb/SegmentSettings.tsx')).toMatch(/aria-label="Style LoRA"/);
    });

    it('one action, two doors: menus dispatch to the ONE runner the AD also calls; read back; $0 your GPU time', () => {
        const menu = read('src/components/vpb/ltx/StoryTownMenuItems.tsx');
        // maker transparency 2026-11-14: the row opens the GPU tool window (Prompt + maker settings), which dispatches to the ONE runner
        expect(menu).toMatch(/gpuTool\(t\.id\)[\s\S]{0,1000}openGpuToolWindow\(/);
        expect(read('src/components/vpb/ltx/GpuToolWindow.tsx')).toMatch(/'storytown:gpu-tool'/);
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner).toMatch(/registerGpuToolRunner\(\(toolId, clipId, opts\) => runGpuTool\(toolId, clipId, opts\)\)/);
        expect(runner).toMatch(/'storytown:gpu-tool'/);
        expect(runner).toMatch(/estimatedCost: 0[\s\S]{0,80}success/);
        expect(runner).toMatch(/your GPU time/);
        expect(runner).toMatch(/saveMakerResult\(previewRaw/); // durable: putMediaToBin + MediaKey
        expect(MEDIA_CHECKED.has('runGpuTool')).toBe(true);
        const tool = getADTool('runGpuTool');
        expect(tool?.classification).toBe('costly');
        expect(read('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/getGpuToolRunner\(\)/);
    });

    it('a job the GPU failed is said at once with its node + reason (ComfyUI: status_str "error"), never polled for an hour', () => {
        expect(() => throwIfJobFailed({ status: { status_str: 'error', messages: [['execution_start', {}], ['execution_error',
            { node_type: 'SamplerCustomAdvanced', node_id: '20', exception_message: "'AttentionTensorContainer' object has no attribute 'shape'\n" }]] } }))
            .toThrow(/at SamplerCustomAdvanced \(node 20\): 'AttentionTensorContainer'/);
        expect(() => throwIfJobFailed({ status: { status_str: 'success', messages: [] } })).not.toThrow();
        expect(() => throwIfJobFailed({})).not.toThrow(); // still running
    });

    it('a professional master (ProRes 4444 + alpha) is what the Premiere/DaVinci package carries', () => {
        const pkg = read('src/components/vpb/ltx/edit-package.ts');
        expect(pkg).toMatch(/settings\?\.\[MASTER_KEY\]/);
        expect(pkg).toMatch(/mediaKey: master \|\|/);
        expect(MASTER_KEY).toBe('Professional file key');
    });

    // LTX-1 (owner law, 2026-11-12 hole: asked 1280×704 → made 960×544 under a "720p preset").
    it('your GPU shot: the asked W×H reaches the recipe (snapped only to 32), the card says it before the run', async () => {
        expect(gpuVideoPixels('1280×704')).toEqual({ width: 1280, height: 704 });
        expect(gpuVideoPixels('1280x720')).toEqual({ width: 1280, height: 704 });   // 22.5 → tie goes down
        expect(gpuVideoPixels('720p', '16:9')).toEqual({ width: 1280, height: 704 });
        expect(gpuVideoPixels('1080p', '9:16')).toEqual({ width: 1088, height: 1920 });
        expect(gpuVideoPixels('cinematic')).toBeNull();
        // two-stage makes 2× its stage 1: made size snaps to 64; the graph halves it inside (official a/2), so the wire = made
        expect(gpuVideoPixels('1280×704', '16:9', 'ltx-2.5-two-stage-hires-v1')).toEqual({ width: 1280, height: 704 });
        expect(gpuVideoPixels('3840×2160', '16:9', 'ltx-2.5-text-image-to-video-v2')).toEqual({ width: 3840, height: 2176 });
        expect(gpuWireSize('ltx-2.5-two-stage-hires-v1', 1280, 704)).toEqual({ width: 1280, height: 704 });
        const ctx = { keyBag: new Set<string>(['comfyui']), gpuReachable: true, today: '2026-11-12' } as never;
        for (const want of ['comfyui|ltx-2.5-i2v-single-stage-distilled', 'comfyui|ltx-2.5-text-image-to-video-v2']) {
            const c = await videoCell({ job: 'image-to-video', want, seconds: 1, resolution: '1280×704', aspect: '16:9' }, { ctx, filmResolution: '1080p' });
            if ('error' in c) throw new Error(c.error);
            expect(c.local).toBe(true);
            expect([c.send.width, c.send.height, c.sizeText]).toEqual([1280, 704, '1280×704']);
            expect(c.notes).toEqual([]);
        }
        // the wire: exact pixels beat the old preset table (720p → 960×544)
        const body = comfyUIManifest.requestTransformer({ type: 'video', capability: 'image-to-video', prompt: 'p', aspectRatio: '16:9', resolution: '720p',
            firstFrame: 'data:image/png;base64,AA', duration: 1, providerOptions: { model: 'ltx-2.5-i2v-single-stage-distilled', width: 1280, height: 704 } } as never).body as { __comfyInputs: Record<string, unknown> };
        expect([body.__comfyInputs.width, body.__comfyInputs.height, body.__comfyInputs.use_image]).toEqual([1280, 704, true]);
    });
});

// LTX-2 (live 2026-11-12: the text-and-image LTX on your GPU refused a start picture — "comfyui can't do image to video").
describe('LTX-2: a start picture on the text-and-image LTX recipe runs image-to-video', () => {
    it('a fresh server reads the GPU recipes before the capability check, then sends the picture with use_image=true', async () => {
        const { installComfyUIServerHooks } = await import('@/lib/studio-bridge/manifests/comfyui');
        const { route } = await import('@/lib/studio-bridge/routing');
        const man = JSON.parse(read('workflows/text-image-to-video/manifest.json'));
        installComfyUIServerHooks({ discoverWorkflows: async () => [man], findWorkflowsForCapability: async () => [man], readWorkflowGraph: async () => ({}) });
        comfyUIManifest.capabilities = ['text-to-image']; // what a fresh server holds before the async read
        let sent: Record<string, unknown> | null = null;
        const real = comfyUIManifest.asyncLifecycle!.submit;
        comfyUIManifest.asyncLifecycle!.submit = async (body) => { sent = body; throw new Error('stopped by the test after the send'); };
        try {
            await expect(route({ type: 'video', capability: 'image-to-video', prompt: 'the boat moves', aspectRatio: '16:9', duration: 1,
                firstFrame: 'data:image/png;base64,AA', providerOptions: { model: 'ltx-2.5-text-image-to-video-v2', width: 768, height: 384 } } as never,
            { COMFYUI_URL: 'http://gpu.test:8188' } as never, { preferredProvider: 'comfyui' })).rejects.toThrow(/stopped by the test/);
        } finally { comfyUIManifest.asyncLifecycle!.submit = real; }
        const b = sent as unknown as { __comfyRecipeId: string; __comfyInputs: Record<string, unknown> };
        expect(b.__comfyRecipeId).toBe('ltx-2.5-text-image-to-video-v2');
        expect(b.__comfyInputs.use_image).toBe(true);
        expect(b.__comfyInputs.source_image).toBe('data:image/png;base64,AA');
    });
});

// INGREDIENTS (owner: "bring the characters into the location and make it a video") — a your-GPU engine that takes
// Story Bible pictures on the EXISTING reference path (no new card type).
describe('Ingredients: Story Bible pictures → one reference sheet → video on your GPU', () => {
    const man = JSON.parse(read('workflows/ltx-ingredients/manifest.json'));
    const graph = () => JSON.parse(read('workflows/ltx-ingredients/workflow.json'));

    it('is Lightricks\' official graph with the 2.5 LoRA, every node + file on the pod, never the default text→video recipe', () => {
        expect(man.officialRecipe).toMatch(/LTX-2\.5_ICLoRA_Ingredients_Single_Stage_Distilled\.json$/);
        expect(man.experimental).toBe(true);
        expect(man.referenceImages).toMatchObject({ field: 'reference_image', max: 3, jobs: ['text-to-video'] });
        const g = graph();
        expect(g['5004:5606'].inputs.lora_name).toBe('ltx-2.5-22b-ic-lora-ingredients-0.9.safetensors');
        expect(Object.values(g).map((n) => (n as { class_type: string }).class_type).filter((c) => !podNodes.has(c))).toEqual([]);
        expect((man.models as { file: string }[]).map((m) => m.file).filter((f) => !podFiles.has(f))).toEqual([]);
        expect(g['5014:9015'].inputs.images).toEqual(['P', 0]); // the sheet feeds the official guide path
    });

    it.each([[1, ['2004']], [2, ['2004', 'R2']], [3, ['2004', 'R2', 'R3']]])('%i picture(s) → a valid sheet graph', async (n, loaders) => {
        const { applyOmitWhenMissing } = await import('@/lib/ai/comfyui-run');
        const g = graph();
        const inputs: Record<string, string> = Object.fromEntries(['reference_image', 'reference_image_2', 'reference_image_3'].slice(0, n as number).map((k) => [k, 'x.png']));
        applyOmitWhenMissing(man, g, inputs);
        expect(['2004', 'R2', 'R3'].filter((id) => g[id])).toEqual(loaders);
        const sheetFrom = g.P.inputs.image[0];
        expect(sheetFrom).toBe(n === 1 ? '2004' : n === 2 ? 'S1' : 'S2');
    });

    it('the app sends the pictures as panels left→right with the README two-part words; uploads are named by role', async () => {
        const { ingredientsPrompt } = await import('@/lib/studio-bridge/manifests/comfyui');
        const body = comfyUIManifest.requestTransformer({ type: 'video', capability: 'text-to-video', prompt: 'They walk down the street.', aspectRatio: '16:9',
            duration: 2, providerOptions: { model: 'ltx-ingredients', width: 768, height: 448 },
            referenceImages: [{ url: 'https://x/maya.png', label: 'Maya', entityId: 'b1', role: 'picture' }, { url: 'https://x/joe.png', label: 'Joe', entityId: 'b2', role: 'picture' },
                { url: 'https://x/st.png', label: 'Main Street', entityId: 'b3', role: 'picture' }] } as never).body as { __comfyInputs: Record<string, unknown> };
        const i = body.__comfyInputs;
        expect([i.reference_image, i.reference_image_2, i.reference_image_3]).toEqual(['https://x/maya.png', 'https://x/joe.png', 'https://x/st.png']);
        expect([i.width, i.height, i.short_side]).toEqual([768, 448, 448]);
        expect(i.prompt).toBe(ingredientsPrompt(['Maya', 'Joe', 'Main Street'], 'They walk down the street.'));
        expect(i.prompt).toBe('### Reference Sheet Description **Top Row Left:** Maya. **Top Row Right:** Joe. **Bottom Row:** Main Street. ### Target Description They walk down the street.');
        expect(read('src/lib/ai/comfyui-run.ts')).toMatch(/uploadToComfyUI\(comfyUrl, value, inputDef\.role \?\? inputDef\.fieldName/);
    });

    it('the shot card + AD reference path offers it (videoReferencePlan reads the recipe), and the grid has the engine row', async () => {
        const { videoReferencePlan } = await import('@/lib/studio-bridge/reference-images');
        const { CAPABILITY_MAP } = await import('@/lib/capability-map.data');
        // An engine row (the shot card / AD can pick it) ONLY while the latest smoke PASSED and was looked at: both 2 s
        // smokes played the sheet back (the card needs >= 121 frames); the 5 s smoke (2026-11-12) passed by eye.
        const row = CAPABILITY_MAP.find((m) => m.manifestId === 'comfyui' && m.modelId === 'ltx-ingredients');
        const last = read('workflows/ltx-ingredients/SMOKE.md').split('\n## ').pop()!;
        const passed = /— PASS in/.test(last) && /PASS by eye/.test(last) && !/FAIL by eye/.test(last);
        if (!passed) expect(row).toBeUndefined();
        else {
            expect(last).toMatch(/nb_read_frames=(1[2-9]\d|[2-9]\d\d)\b/); // >= 121 frames, the LoRA card's floor
            expect(row?.jobs.map((j) => [j.job, j.minSec])).toEqual([['text-to-video', 5]]);
            const { gpuModelName } = await import('@/lib/capability-map');
            expect(gpuModelName(row!)).toBe('LTX-2.5 22B Distilled · Ingredients');
        }
        comfyUIManifest.models = [...comfyUIManifest.models.filter((m) => m.id !== man.id), { id: man.id, name: man.title, costPerUnit: 0, unit: 'free', referenceImages: man.referenceImages }];
        const plan = videoReferencePlan('comfyui', 'ltx-ingredients', 'text-to-video', ['Maya', 'Joe', 'Main Street'], 3);
        expect(plan.takes).toBe(true);
        expect(plan.max).toBe(3);
        expect(videoReferencePlan('comfyui', 'ltx-ingredients', 'text-to-video', ['A', 'B', 'C', 'D'], 4).line).toMatch(/Only the first 3 fit/);
    });
});

/* LOCK (owner, 2026-11-12): LTX GPU tools are full AD citizens — listed, skill page, read-back per kind, new seed per take.
   Every tool in the ONE table (LTX_GPU_TOOLS) is in the AD's GPU listing (ready = usable, the rest with its reason),
   has a skill page, a read-back kind that the runner AND the landing check apply to the SAVED file, says its real
   W×H + length before the click (menu row + ask card), and a new take gets a new random seed recorded on the take. */
describe('LTX GPU tools are full AD citizens: listed, skill page, read-back per kind, new seed per take', () => {
    const fx = (f: string) => new Uint8Array(fs.readFileSync(path.join(ROOT, 'src/__tests__/fixtures/ltx-readback', f)));

    it('LTX-6 discovery: the AD listing is built from the ONE table — every tool, ready ones usable, the rest with the real reason', async () => {
        const { gpuToolRows, gpuToolsLine } = await import('@/lib/clip-tools');
        expect(gpuToolRows().map((r) => r.id)).toEqual(Object.keys(LTX_GPU_TOOLS));
        const r = await getADTool('listGpuTools')!.run({});
        expect(r.ok).toBe(true);
        for (const [id, t] of tools) {
            const line = r.message.split('\n').find((l) => l.startsWith(`  ${id} — `));
            expect(line, id).toBeDefined();
            if (t!.ready) expect(line).toMatch(/: ready/); else expect(line).toContain(`NOT available — ${t!.reason}`);
        }
        // the shelves the AD reads for "what can my GPU do" name every tool too (listModels video shelf + short list, listVideoEngines)
        const { listModelsText } = await import('@/lib/assistant-director/ad-model-catalog');
        const ctx = { keyBag: new Set<string>(['comfyui']), gpuReachable: true, today: '2026-11-12' } as never;
        expect(listModelsText(ctx, {}).text).toContain(gpuToolsLine());
        const { gpuToolsCount } = await import('@/lib/clip-tools'); // the compact video shelf sits at its fold: a count + where to read them
        expect(listModelsText(ctx, { medium: 'video' }).text).toContain(gpuToolsCount());
        expect(gpuToolsCount()).toBe(`GPU clip tools: ${tools.filter(([, t]) => t!.ready).length} ready, ${tools.filter(([, t]) => !t!.ready).length} not yet (listGpuTools)`); // GPU smoke 2026-11-15: shortened so the video shelf keeps its fold with the LTX 2.5 Draft row
        for (const row of gpuToolRows()) expect(gpuToolsLine()).toContain(row.name.replace(' (your GPU)', ''));
        expect(read('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/NOT reachable right now \(off or not connected\)'\}\. \$\{gpuToolsLine\(\)\}/);
        expect(MEDIA_CHECKED.has('listGpuTools') || (await import('@/lib/assistant-director/ad-change-check')).READ_ONLY.has('listGpuTools')).toBe(true);
    });

    it('a skill page per tool family names every tool (openSkill gpu-…, runGpuTool tool=<id>)', async () => {
        const { AD_SKILLS } = await import('@/lib/assistant-director/ad-skills');
        const pages = AD_SKILLS.filter((s) => s.name.startsWith('gpu-'));
        expect(pages.length).toBeGreaterThanOrEqual(5);
        for (const [id] of tools) expect(pages.filter((p) => p.body.includes(`tool=${id}`)).length, `${id} has a skill page`).toBeGreaterThan(0);
        for (const p of pages) for (const h of ['## What it does', '## When a director wants it', '## Inputs', '## What it makes', '## Limits', '## How to check the result']) expect(p.body, `${p.name} ${h}`).toContain(h);
    });

    it('every tool has its read-back kind: 4K/8K exact, Alpha → alpha plane, HDR → 16-bit EXR, Sound Effects / New Lines → a sound stream', () => {
        const want: Record<string, string> = { 'tiled-4k': 'exact-size', restore: 'exact-size', 'gpu-refine': 'exact-size' /* the same Tiled Fusion graph + tail T1 */, 'alpha-gen': 'alpha', hdr: 'exr16', foley: 'sound', 'dub-it': 'sound' };
        for (const [id, t] of tools) expect(t!.readBack, id).toBe(want[id] ?? 'size');
    });

    it('the size it makes is said before the click — the run\'s own numbers (matches every smoke record)', async () => {
        const T = LTX_GPU_TOOLS;
        const { gpuToolMakes } = await import('@/lib/ltx-gpu-tools');
        expect(gpuToolMakes(T['tiled-4k']!, { width: 1920, height: 1080, seconds: 2.04 })).toEqual({ width: 3840, height: 2160, seconds: 2.04, exact: true });
        expect(gpuToolMakes(T['tiled-4k']!, { width: 1920, height: 1080 }, { outputSize: '8K' })).toMatchObject({ width: 7680, height: 4320, exact: true });
        // maker-recipes: Clean Plate works at its card's 576 short side; Alpha keeps the clip's pixels; Restore = the
        // clip's shape in the 1920×1088 box, exact (its tail), never smaller than the clip.
        expect(gpuToolMakes(T['clean-plate']!, { width: 768, height: 384, seconds: 2 })).toMatchObject({ width: 1152, height: 576, seconds: 2, exact: false });
        expect(gpuToolMakes(T['alpha-gen']!, { width: 768, height: 384 })).toMatchObject({ width: 768, height: 384 });
        expect(gpuToolMakes(T['alpha-gen']!, { width: 3840, height: 2160 })).toMatchObject({ width: 1920, height: 1080 });
        expect(gpuToolMakes(T.restore!, { width: 768, height: 384 })).toMatchObject({ width: 1920, height: 960, exact: true });
        expect(gpuToolMakes(T.restore!, { width: 640, height: 480 })).toMatchObject({ width: 1450, height: 1088 });
        expect(gpuToolMakes(T.restore!, { width: 3840, height: 2160 })).toMatchObject({ width: 3840, height: 2160 });
        expect(gpuToolMakes(T['slow-motion']!, { width: 768, height: 384, seconds: 2.04 })).toMatchObject({ width: 1920, height: 1088, seconds: 2 });
        expect(gpuToolMakes(T['clean-plate']!, { width: 1080, height: 1920 })).toMatchObject({ width: 576, height: 1024 });
        // the menu row (label + hint) and the AD ask card say it
        const { gpuRowWords } = await import('@/components/vpb/ltx/StoryTownMenuItems');
        const row = CLIP_TOOLS.find((c) => c.id === 'tiled-4k')!;
        expect(gpuRowWords(row, { width: 1920, height: 1080, seconds: 2 }).label).toBe('4K / 8K (your GPU) · → 3840×2160 · 2.0 s');
        // a grayed GPU row that RUNS says its reason (a card row — Remove or Replace — says only its name: card-rows-no-size-lock)
        expect(LTX_GPU_TOOLS['slow-motion']!.ready).toBe(false);
        expect(gpuRowWords(CLIP_TOOLS.find((c) => c.id === 'slow-motion')!).hint).toContain('not available yet');
        const { registerClipKeyReader } = await import('@/components/vpb/ltx/muybridge-handle');
        registerClipKeyReader((id) => (id === 'c1' ? { kind: 'video', mediaKey: 'k', width: 1920, height: 1080, seconds: 2 } : null));
        try {
            expect(getADTool('runGpuTool')!.ask!({ tool: 'tiled-4k', clipId: 'c1', outputSize: '8K' })).toContain('makes 7680×4320 · 2.0 s');
            const listed = await getADTool('listGpuTools')!.run({ clipId: 'c1' });
            expect(listed.message).toMatch(/tiled-4k — 4K \/ 8K \(your GPU\): ready, makes 3840×2160 · 2\.0 s/);
            expect(listed.message).toMatch(/clean-plate — Clean Plate: ready, makes ≈1024×576/);
        } finally { registerClipKeyReader(null); }
        expect(read('src/components/vpb/ltx/use-segment-runner.ts')).toMatch(/const makes = gpuToolMakes\(spec[\s\S]{0,300}gpuMakesText\(makes\)/);
        // ONE size truth: a maker-setting choice (output size / control type, and — maker-length-builds — Extend's / Long
        // shot's seconds) drives the said size + length AND the run.
        expect(read('src/components/vpb/ltx/use-segment-runner.ts')).toMatch(/gpuToolMakes\(spec, [^\n]*\{ outputSize: outSize, controlType, choices \}\)/);
    });

    it('read-back per kind on the SAVED file: a mismatch is a typed loud failure, never "done"', async () => {
        const { gpuReadBackProblems, gpuToolMakes, proresHasAlpha, mp4HasTrack, isHalfFloatExr } = await import('@/lib/ltx-gpu-tools');
        // container facts from real ffmpeg files (alpha.mov = ap4h depth 32, like the smoke's ltx-alpha_00002.mov)
        expect([proresHasAlpha(fx('alpha.mov')), proresHasAlpha(fx('noalpha.mov'))]).toEqual([true, false]);
        expect([mp4HasTrack(fx('sound.mp4'), 'soun'), mp4HasTrack(fx('nosound.mp4'), 'soun')]).toEqual([true, false]);
        expect([isHalfFloatExr(fx('half.exr')), isHalfFloatExr(fx('float.exr')), isHalfFloatExr(fx('alpha.mov'))]).toEqual([true, false, false]);
        const { exrHeader } = await import('@/lib/ltx-gpu-tools');
        expect(exrHeader(fx('half.exr'))).toEqual({ width: 8, height: 8, channels: ['B', 'G', 'R'], half: true }); // = exrheader's own reading
        const T = LTX_GPU_TOOLS;
        const k4 = gpuToolMakes(T['tiled-4k']!, { width: 1920, height: 1080, seconds: 2 });
        expect(gpuReadBackProblems(T['tiled-4k']!, k4, { width: 3840, height: 2160, seconds: 2.04 })).toEqual([]);
        expect(gpuReadBackProblems(T['tiled-4k']!, k4, { width: 3840, height: 2176, seconds: 2.04 })).toEqual(['it came out 3840×2176, not the 3840×2160 it should make']);
        const a = gpuToolMakes(T['alpha-gen']!, { width: 768, height: 384, seconds: 2 });
        const someone = { litShare: 0.3 };
        expect(gpuReadBackProblems(T['alpha-gen']!, a, { width: 768, height: 384, seconds: 2 }, { master: fx('alpha.mov'), matte: someone })).toEqual([]);
        expect(gpuReadBackProblems(T['alpha-gen']!, a, { width: 768, height: 384, seconds: 2 }, { master: fx('noalpha.mov'), matte: someone })).toEqual(['the saved ProRes 4444 master has no alpha plane']);
        // LTX-10: an alpha plane that is all clear (the Clean Plate take — no people) or all solid is NOT "saved"
        const alphaOf = (matte: { litShare?: number } | null) => gpuReadBackProblems(T['alpha-gen']!, a, { width: 768, height: 384, seconds: 2 }, { master: fx('alpha.mov'), matte });
        expect(alphaOf({ litShare: 0 })).toEqual(['the matte found no one — it is fully transparent']);
        expect(alphaOf({ litShare: 1 })).toEqual(['the matte found no one — it is fully opaque (nothing was cut out)']);
        expect(alphaOf(null)[0]).toMatch(/could not be looked at/);
        expect(alphaOf({ litShare: 0.007 })).toEqual([]); // a small figure far off still counts
        expect(read('src/components/vpb/ltx/use-segment-runner.ts')).toMatch(/spec\.readBack === 'alpha' \? \{ matte: await savedMatte\(url\) \}/);
        expect(gpuReadBackProblems(T['dub-it']!, a, { width: 768, height: 384, seconds: 2 }, { preview: fx('nosound.mp4') })).toEqual(['the saved clip has no sound stream']);
        expect(gpuReadBackProblems(T['dub-it']!, a, { width: 768, height: 384, seconds: 2 }, { preview: fx('sound.mp4') })).toEqual([]);
        // Foley makes a SOUND (an MP3, no picture): its length + a sound stream, no W×H.
        const fol = { width: 0, height: 0, seconds: 2.04, exact: false };
        const mp3 = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]);
        expect(gpuReadBackProblems(T.foley!, fol, { seconds: 2.01 }, { preview: mp3 })).toEqual([]);
        expect(gpuReadBackProblems(T.foley!, fol, { seconds: 2.01 }, { preview: fx('nosound.mp4') })).toEqual(['the saved sound has no sound stream']);
        expect(gpuReadBackProblems(T.foley!, fol, {}, { preview: mp3 })).toEqual(['the saved sound\'s length could not be read (it may not open)']);
        expect(gpuReadBackProblems(T.hdr!, a, { width: 768, height: 384, seconds: 2 }, { exr: null })).toEqual(['the saved EXR zip could not be opened']);
        expect(gpuReadBackProblems(T['clean-plate']!, a, { width: 768, height: 384, seconds: 1 })).toEqual(['it is 1.0 s long, not 2.0 s']);
        expect(gpuReadBackProblems(T['clean-plate']!, a, {})[0]).toMatch(/could not be read/);
        // the runner applies it before the take lands; the AD tool types it output-invalid
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner).toMatch(/gpuReadBackProblems\(spec, makes[\s\S]{0,900}'wrong-output'\); \}[\s\S]{0,200}pinAssetPath\(asset\.id, asset\.path\);\s+actions\.applyGeneratedTake/);
        expect(read('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/'wrong-output': 'output-invalid'/);
    });

    /* SDR to HDR (2026-11-12): the EXR frames are ONE zip take; the read-back opens it — ≥1 EXR, every frame 16-bit half,
       the preview's W×H, the clip's frame count (8k+1). A mismatch = a typed loud failure (runner + landing check). */
    const exrZip = async (files: Uint8Array[]) => {
        const JSZip = (await import('jszip')).default;
        const z = new JSZip();
        files.forEach((b, i) => z.file(`frame_${String(i).padStart(5, '0')}.exr`, b));
        return z.generateAsync({ type: 'uint8array' });
    };
    it('SDR to HDR: read-back kind exr16 opens the saved EXR zip (count, 16-bit, W×H); size + frames said before the click', async () => {
        const { exrZipFacts, gpuReadBackProblems, gpuToolMakes, gpuMakesText, ltxFrames } = await import('@/lib/ltx-gpu-tools');
        const T = LTX_GPU_TOOLS;
        expect([ltxFrames(49), ltxFrames(50), ltxFrames(121), ltxFrames(1)]).toEqual([49, 49, 121, 1]);
        const want = gpuToolMakes(T.hdr!, { width: 768, height: 384, seconds: 2.04, frames: 49 });
        expect(want).toMatchObject({ width: 768, height: 384, frames: 49 });
        // maker-recipes: the official mirror pad + freeze/trim → the clip's EXACT W×H and every frame (50 in → 50 out)
        expect(gpuMakesText(want)).toBe('makes 768×384 · 2.0 s · 49 EXR frames (16-bit) + an HDR preview');
        expect(gpuToolMakes(T.hdr!, { width: 770, height: 386, frames: 50 })).toMatchObject({ width: 770, height: 386, frames: 50, exact: true });
        const three = { width: 8, height: 8, seconds: 0.1, exact: false, frames: 3 }; // the 8×8 fixtures (a real clip: gpuToolMakes, above)
        const ok = await exrZipFacts(await exrZip([fx('half.exr'), fx('half.exr'), fx('half.exr')]));
        expect(ok).toMatchObject({ frames: 3, width: 8, height: 8, half: true, broken: [] });
        expect(gpuReadBackProblems(T.hdr!, three, { width: 8, height: 8, seconds: 0.1 }, { exr: ok })).toEqual([]);
        const float = await exrZipFacts(await exrZip([fx('half.exr'), fx('float.exr'), fx('half.exr')]));
        expect(gpuReadBackProblems(T.hdr!, three, { width: 8, height: 8, seconds: 0.1 }, { exr: float })).toEqual(['the EXR frames are not all 16-bit half float']);
        const short = await exrZipFacts(await exrZip([fx('half.exr'), fx('half.exr')]));
        expect(gpuReadBackProblems(T.hdr!, three, { width: 8, height: 8, seconds: 0.1 }, { exr: short })).toEqual(['the EXR zip holds 2 frames, not the clip\'s 3']);
        expect(gpuReadBackProblems(T.hdr!, three, { width: 16, height: 16, seconds: 0.1 }, { exr: ok })).toEqual(['the EXR frames are 8×8, not 16×16']);
        const broken = await exrZipFacts(await exrZip([fx('half.exr'), fx('alpha.mov'), fx('half.exr')]));
        expect(gpuReadBackProblems(T.hdr!, three, { width: 8, height: 8, seconds: 0.1 }, { exr: broken })[0]).toMatch(/1 EXR frame\(s\) in the zip do not open/);
        expect(gpuReadBackProblems(T.hdr!, three, { width: 8, height: 8, seconds: 0.1 }, { exr: await exrZipFacts(await exrZip([])) })).toEqual(['the saved EXR zip holds no EXR frame']);
        // the runner: EXR frames fetched by name → ONE zip in the vault (keepResult = putMediaToBin + MediaKey), read back
        // from the VAULT copy, the take's EXR_KEY, all BEFORE the take lands (the read-back above decides)
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner).toMatch(/fetchExrZip\(previewRaw[\s\S]{0,400}keepResult\(zip, 'video'[\s\S]{0,300}getMedia\(key\)[\s\S]{0,200}exrZipFacts[\s\S]{0,200}settings\[EXR_KEY\] = key/);
        expect(runner).toMatch(/type: 'application\/zip'/);
        expect(runner).toMatch(/inputs\.exr_dir = `storytown_hdr_exr\//); // one EXR folder per run
        const man = JSON.parse(read('workflows/ltx-sdr-to-hdr/manifest.json'));
        expect(man.inputs.find((i: { role: string }) => i.role === 'exr_dir')).toMatchObject({ nodeId: '9117', fieldName: 'output_dir' });
        const g = JSON.parse(read('workflows/ltx-sdr-to-hdr/workflow.json'));
        expect(g['9117'].inputs).toMatchObject({ save_exr: true, exr_color_space: 'acescg', half_precision: true }); // the official values
        expect(read('workflows/ltx-sdr-to-hdr/SMOKE.md').split('\n## ').pop()).toMatch(/EXR zip `hdr_exr\.zip` \(49 frames[\s\S]*"half":true[\s\S]*color_transfer=arib-std-b67\|color_primaries=bt2020|color_transfer=arib-std-b67\|color_primaries=bt2020[\s\S]*"half":true/);
    });

    it('SDR to HDR: the AD landing check opens the saved zip; the edit package carries the EXR frames', async () => {
        const { claimsIn, checkLanding } = await import('@/lib/assistant-director/ad-landing-check');
        const data = { ok: true, clipId: 'c1', take: 2, fileSeconds: 2, makes: { width: 8, height: 8, seconds: 2, exact: false, frames: 3 }, readBack: 'exr16', masterKey: 'z1' };
        const readers = (zip: Uint8Array) => ({
            readFile: async (k: string) => ({ size: 50_000, type: k === 'z1' ? 'application/zip' : 'video/mp4' }),
            binItem: () => null, shotPicture: () => null,
            timelineClip: () => ({ kind: 'video', mediaKey: 't1', savedMediaKey: 't1' }),
            probe: async () => ({ opens: true, width: 8, height: 8, durationS: 2, meanLuma: 90, litShare: 0.5 }),
            readBytes: async (k: string) => (k === 'z1' ? zip : new Uint8Array(0)),
        });
        const good = await checkLanding(claimsIn('runGpuTool', data), readers(await exrZip([fx('half.exr'), fx('half.exr'), fx('half.exr')])));
        expect(good.problems).toEqual([]);
        expect(good.checked.join(' ')).toContain('the 16-bit EXR frames (zip): 3 EXR frames, 16-bit half, 8×8');
        const bad = await checkLanding(claimsIn('runGpuTool', data), readers(await exrZip([fx('float.exr')])));
        expect(bad.problems).toEqual(['the 16-bit EXR frames (zip): the EXR frames are not all 16-bit half float', 'the 16-bit EXR frames (zip): the EXR zip holds 1 frames, not the clip\'s 3']);
        // the package unzips the EXR frames next to the clip: export-real-files.test.ts (jsdom: JSZip + Blob)
        expect(read('src/__tests__/export-real-files.test.ts')).toContain('SDR to HDR: the EXR frames ship in media/<clip>_EXR/');
        expect(read('src/components/vpb/ltx/edit-package.ts')).toMatch(/settings\?\.\[EXR_KEY\] \? \{ exrKey: settings\[EXR_KEY\] \}/);
    });

    it('the AD\'s landing check reads the timeline\'s SAVED file against the promise, and the master\'s alpha plane', async () => {
        const { claimsIn, checkLanding } = await import('@/lib/assistant-director/ad-landing-check');
        const data = { ok: true, clipId: 'c1', take: 2, fileSeconds: 2, makes: { width: 3840, height: 2160, seconds: 2, exact: true }, readBack: 'alpha', masterKey: 'm1' };
        const claims = claimsIn('runGpuTool', data);
        const readers = (w: number, h: number, master: Uint8Array) => ({
            readFile: async (k: string) => ({ size: 50_000, type: k === 'm1' ? 'video/quicktime' : 'video/mp4' }),
            binItem: () => null, shotPicture: () => null,
            timelineClip: () => ({ kind: 'video', mediaKey: 't1', savedMediaKey: 't1' }),
            probe: async () => ({ opens: true, width: w, height: h, durationS: 2, meanLuma: 90, litShare: 0.5 }),
            readBytes: async (k: string) => (k === 'm1' ? master : new Uint8Array(0)),
        });
        expect((await checkLanding(claims, readers(3840, 2160, fx('alpha.mov')))).ok).toBe(true);
        const off = await checkLanding(claims, readers(3840, 2176, fx('alpha.mov')));
        expect(off.problems.join(' ')).toContain('is 3840×2176, not the 3840×2160 promised before the run');
        const noAlpha = await checkLanding(claims, readers(3840, 2160, fx('noalpha.mov')));
        expect(noAlpha.problems).toEqual(['the professional master has no alpha plane']);
    });

    it('LTX-8: after a reload checkClipTakes reads each take from the SAVED file (vault key), not "for your eyes"', async () => {
        const { registerClipKeyReader } = await import('@/components/vpb/ltx/muybridge-handle');
        registerClipKeyReader((id) => (id === 'c1' ? { kind: 'video', mediaKey: 'k', takes: [
            { take: 1, key: null, active: false, settings: { Model: 'LTX Clean Plate (your GPU)', Seed: '7' } },
            { take: 2, key: 'gone', active: true, settings: { Model: 'LTX Day to Night (your GPU)', Seed: '9' } }] } : null));
        try {
            const r = await getADTool('checkClipTakes')!.run({ clipId: 'c1' });
            expect(r.ok).toBe(true);
            expect(r.message).toContain('take 1: NOT saved — no vault key (a reload loses it) [made by LTX Clean Plate (your GPU), seed 7]');
            expect(r.message).toContain('take 2 (showing): NOT saved — no file under its key');
            expect((await getADTool('checkClipTakes')!.run({ clipId: 'nope' })).errorKind).toBe('wrong-target');
        } finally { registerClipKeyReader(null); }
        expect(read('src/components/vpb/ltx/MuybridgeCanvasBridge.tsx')).toMatch(/takes: model \? durableTakeKeys\(model, clip\.id\)/);
    });

    it('LTX-7: a new take on your GPU = a NEW random seed unless pinned, recorded on the take', async () => {
        const { takeSeed } = await import('@/lib/ltx-gpu-tools');
        const seeds = new Set(Array.from({ length: 20 }, () => gpuToolInputs(LTX_GPU_TOOLS['clean-plate']!, { width: 768, height: 384 }).seed));
        expect(seeds.size).toBeGreaterThan(18);
        expect(seeds.has(42)).toBe(false); // the old fixed seed
        expect(gpuToolInputs(LTX_GPU_TOOLS['clean-plate']!, { width: 768, height: 384 }, { seed: 1234 }).seed).toBe(1234);
        expect(takeSeed(5)).toBe(5);
        expect(takeSeed()).not.toBe(takeSeed());
        const { withSeed } = await import('@/components/vpb/ltx/use-segment-runner');
        expect(withSeed({ Model: 'x' }, 77)).toEqual({ Model: 'x', Seed: '77' });
        expect(withSeed({ Model: 'x' }, undefined)).toEqual({ Model: 'x' });
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner).toMatch(/if \(cell\.local\) shot\.seed = takeSeed\(shot\.seed\);/); // shots on your GPU
        expect(runner).toMatch(/settings: \{ \.\.\.withRefs\(withSeed\(takeSettings\(seg, ranWords, size\), shot\.seed\), referenceImages\), \.\.\.madeWithRows\(r\.madeWith, words\)[^\n]* \}(, recipe: shotTakeRecipe\(seg, cell\.pick\))? \}, \{ modelName: ranWords, size: measuredSize\(size\) \}, existing\.id\)/); // + LTX-14 refs (+ UPRES maker-draft rows)
        expect(runner).toMatch(/withSeed\(takeSettings\(seg, `LTX \$\{name\} \(your GPU\)`, size\), Number\(inputs\.seed\)\)/);
    });

    it('LTX-11: the tool runs on the take the director NAMED, by number — the uploaded source key IS that take\'s key', async () => {
        const { gpuSourceTake } = await import('@/lib/ltx-gpu-tools');
        // Shot E: take 4 = the wide B&W counter shot; take 5 = the Clean Plate made after it (now the asset's path, showing).
        const takes = [1, 2, 3, 4, 5].map((n) => ({ path: `blob:take-${n}` }));
        const asset = { path: 'blob:take-5', activeTakeIndex: 4, takes };
        const vault: Record<string, string> = Object.fromEntries(takes.map((t, i) => [t.path, `media:take-${i + 1}`]));
        const keyOf = (p: string) => vault[p] ?? null;
        expect(gpuSourceTake({ takeIndex: 4 }, asset, 4, keyOf)).toEqual({ take: 4, path: 'blob:take-4', key: 'media:take-4' });
        // nothing named → the take THIS clip shows (its own takeIndex), never the asset's newest path
        expect(gpuSourceTake({ takeIndex: 1 }, asset, undefined, keyOf)).toEqual({ take: 2, path: 'blob:take-2', key: 'media:take-2' });
        expect(gpuSourceTake({}, asset, 9, keyOf)).toEqual({ error: 'this clip has no take 9 (it has 5)' });
        expect(gpuSourceTake({}, { path: 'blob:only' }, undefined, () => 'media:only')).toEqual({ take: 1, path: 'blob:only', key: 'media:only' });
        // the runner sends the bytes read from THAT key — asset.path is never the source
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        const body = runner.slice(runner.indexOf('const runGpuTool = useCallback'), runner.indexOf('registerGpuToolRunner((toolId'));
        expect(body).toMatch(/let named = opts\.take;/); // LTX-11 follow-up: or the take by id (gpu-holes-lock)
        expect(body).toMatch(/gpuSourceTake\(clip, asset, named,/);
        expect(body).toMatch(/from\.key \? await \(await import\('@\/lib\/media-url-cache'\)\)\.resolveMediaUrl\(from\.key\)/);
        expect(body).toMatch(/captureFrame\(srcUrl, 0, 'video'\)/);
        expect(body).toMatch(/loadTakeAsDataUri\(\{ videoUrl: srcUrl \}\)/);
        expect(body).toMatch(/countVideoFrames\(srcUrl\)/); // SDR to HDR counts the NAMED take's frames
        expect(body).not.toMatch(/(probeMedia|captureFrame|countVideoFrames|videoUrl:)\s*\(?\s*asset\.path/);
        expect(body).toMatch(/'Source take': String\(from\.take\)/);
        // the AD door passes the named take, and refuses a result made from any other take
        const { registerGpuToolRunner } = await import('@/components/vpb/ltx/muybridge-handle');
        const seen: unknown[] = [];
        const ok = (sourceTake: number) => ({ ok: true as const, clipId: 'c1', take: 6, engine: 'e', recipe: 'ltx-relight', width: 768, height: 384,
            makes: { width: 768, height: 384, exact: false }, seed: 1, readBack: 'size' as const, sourceTake, sourceKey: `media:take-${sourceTake}` });
        let made = ok(4);
        registerGpuToolRunner(async (_t, _c, o) => { seen.push(o?.take); return made; });
        const tool = getADTool('runGpuTool')!;
        expect(tool.ask!({ tool: 'relight', clipId: 'c1', take: 4 })).toContain('clip c1 take 4?');
        const r = await tool.run({ tool: 'relight', clipId: 'c1', take: 'take 4' }, {} as never);
        expect(seen).toEqual([4]);
        expect(r.ok).toBe(true);
        expect(r.message).toContain('done from take 4');
        made = ok(5);
        const bad = await tool.run({ tool: 'relight', clipId: 'c1', take: 4 }, {} as never);
        expect(bad).toMatchObject({ ok: false, errorKind: 'wrong-target' });
        registerGpuToolRunner(null);
    });
});

/* Owner 2026-11-12: (1) 4K HDR is offered as the 4K size choice of the SAME SDR to HDR row, said before the click, read
   back as 16-bit EXR at the exact 4K size; (2) Slow Motion must slow the director's ACTUAL clip — Lightricks' LoRA can't
   (image-to-video only), so it is grayed on clips with that reason, never a tool that makes different footage. */
describe('SDR to HDR · 4K and Slow Motion (owner 2026-11-12)', () => {
    it('Slow Motion is grayed on clips, the reason says it cannot slow the clip (image-to-video only)', () => {
        const t = LTX_GPU_TOOLS['slow-motion']!;
        expect(t.ready).toBe(false);
        expect(t.reason).toMatch(/image-to-video/);
        expect(t.reason).toMatch(/cannot slow down your clip/);
        expect(CLIP_TOOLS.find((c) => c.id === 'slow-motion')!.wired).toBe(false);
    });

    it('4K is the SAME row\'s size choice: 4K → the Tiled Fusion SDR→HDR recipe, no size → Normal, anything else refused', async () => {
        const { gpuToolSized } = await import('@/lib/ltx-gpu-tools');
        const hdr = LTX_GPU_TOOLS.hdr!;
        expect(gpuToolSized(hdr, undefined)).toBe(hdr);
        expect(gpuToolSized(hdr, '4K')).toBe(hdr.at4k);
        expect(gpuToolSized(hdr, '8K')).toMatchObject({ error: expect.stringMatching(/Normal .* or 4K/) });
        expect(gpuToolSized(LTX_GPU_TOOLS['tiled-4k']!, '8K')).toBe(LTX_GPU_TOOLS['tiled-4k']); // its own size input
        expect(hdr.at4k).toMatchObject({ recipe: 'ltx-sdr-to-hdr-4k', readBack: 'exr16', size: 'tiled', master: 'exr-zip' });
        // the menu shows both sizes on the HDR row, the click passes '4K' to the ONE runner; the AD passes outputSize=4K
        const menu = read('src/components/vpb/ltx/StoryTownMenuItems.tsx');
        expect(menu).toMatch(/at4k \? \[false, true\] : \[false\]/);
        expect(menu).toMatch(/openGpuToolWindow\(\{ toolId: t\.id, clipId, outputSize \}\)/);
        expect(read('src/components/vpb/ltx/GpuToolWindow.tsx')).toMatch(/detail: \{ \.\.\.a, words, settings/);
        expect(read('src/components/vpb/ltx/use-segment-runner.ts')).toMatch(/gpuToolSized\(base, opts\.outputSize\)/);
        expect(read('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/gpuToolSized\(t0, gpuOutputSize\(args\.outputSize\)\)/);
    });

    it('4K says its exact W×H + EXR frames before the click; the read-back holds the saved EXR zip to it', async () => {
        const { gpuToolMakes, gpuMakesText, gpuReadBackProblems } = await import('@/lib/ltx-gpu-tools');
        const { gpuRowWords } = await import('@/components/vpb/ltx/StoryTownMenuItems');
        const k = LTX_GPU_TOOLS.hdr!.at4k!;
        const want = gpuToolMakes(k, { width: 1920, height: 1080, seconds: 2.04, frames: 49 });
        expect(want).toEqual({ width: 3840, height: 2160, seconds: 2.04, exact: true, frames: 49 });
        expect(gpuMakesText(want)).toBe('makes 3840×2160 · 2.0 s · 49 EXR frames (16-bit) + an HDR preview');
        expect(gpuToolInputs(k, { width: 1920, height: 1080 }, { outputSize: '4K' })).toMatchObject({ out_width: 3840, out_height: 2160 });
        const row = CLIP_TOOLS.find((c) => c.id === 'hdr')!;
        expect(gpuRowWords(row, { width: 1920, height: 1080, seconds: 2 }).label).toMatch(/^SDR to HDR · Normal · → /);
        expect(gpuRowWords(row, { width: 1920, height: 1080, seconds: 2 }, true).label).toMatch(k.ready ? /^SDR to HDR · 4K · → 3840×2160 · 2\.0 s/ : /^SDR to HDR · 4K$/);
        const exr = (w: number, h: number) => ({ frames: 49, width: w, height: h, half: true, channels: ['B', 'G', 'R'], broken: [] });
        expect(gpuReadBackProblems(k, want, { width: 3840, height: 2160, seconds: 2.04 }, { exr: exr(3840, 2160) })).toEqual([]);
        // the /32 canvas (2176) is NOT 4K: the exact-size tail must have run
        expect(gpuReadBackProblems(k, want, { width: 3840, height: 2176, seconds: 2.04 }, { exr: exr(3840, 2176) })[0]).toMatch(/3840×2176, not the 3840×2160/);
    });

    it('the 4K recipe = the official graph\'s values + the exact-size tail before BOTH the EXR writer and the preview', () => {
        const g = JSON.parse(read('workflows/ltx-sdr-to-hdr-4k/workflow.json'));
        expect(g['9327'].inputs).toMatchObject({ save_exr: true, exr_color_space: 'acescg', half_precision: true, image: ['T1', 0] });
        expect(g['5518:9326'].inputs.image).toEqual(['T1', 0]);
        expect(g.T1.inputs).toMatchObject({ upscale_method: 'lanczos', image: ['5518:9316', 0] });
        expect(g['9002:9200'].inputs).toMatchObject({ tile_size: 'FullHD', output_size: '4K' });
        const roles = JSON.parse(read('workflows/ltx-sdr-to-hdr-4k/manifest.json')).inputs.map((i: { role: string }) => i.role);
        expect(roles).toEqual(expect.arrayContaining(['source_video', 'exr_dir', 'seed', 'out_width', 'out_height']));
    });

    it('4K ready ⇔ its smoke PASSED with 16-bit EXR at 4K + an HLG BT.2020 preview, looked at; grayed = a real reason', () => {
        const k = LTX_GPU_TOOLS.hdr!.at4k!;
        const smoke = fs.existsSync(path.join(ROOT, 'workflows/ltx-sdr-to-hdr-4k/SMOKE.md')) ? read('workflows/ltx-sdr-to-hdr-4k/SMOKE.md') : '';
        if (!k.ready) { expect((k.reason ?? '').length).toBeGreaterThan(10); return; }
        const last = smoke.split('\n## ').filter((s) => /— (PASS|FAIL) in/.test(s)).pop()!;
        expect(last).toMatch(/— PASS in \d+ s/);
        expect(last).toMatch(/width=3840\|height=2160\|pix_fmt=yuv420p10le\|color_transfer=arib-std-b67\|color_primaries=bt2020/);
        expect(last).toMatch(/app read-back \{"frames":49,"width":3840,"height":2160,"half":true/);
        expect(last).toMatch(/- Looked at/);
        const g = JSON.parse(read('workflows/ltx-sdr-to-hdr-4k/workflow.json')) as Record<string, { class_type: string }>;
        expect(Object.values(g).map((n) => n.class_type).filter((c) => !podNodes.has(c))).toEqual([]);
        const man = JSON.parse(read('workflows/ltx-sdr-to-hdr-4k/manifest.json'));
        expect((man.models as { file: string }[]).map((m) => m.file).filter((f) => !podFiles.has(f))).toEqual([]);
    });
});
