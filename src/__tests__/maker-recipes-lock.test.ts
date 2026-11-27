/* MAKER RECIPES lock (owner rule 2026-11-14, handoffs/OWNER-RULE-maker-recipes.md: "the default is how the manufacturer
   says it is"). Every LTX recipe runs Lightricks' documented recipe by default and declares its documented settings:
   (a) every `settings` target / option write names a node that exists in its graph and can never be cut by an
       omitWhenMissing (settings run AFTER the cut — a cut target would throw);
   (b) every LTX-2.5 distilled recipe offers modelBuild BF16 (default, the docs' reference stack) / INT8 (the docs'
       lower-VRAM trio) with the exact file names, and its graph runs BF16;
   (c) a recipe whose official graph has Prompt Enhance has it too (TextGenerateLTX2Prompt + switch), an enhancePrompt
       setting, effectivePromptNode = a PreviewAny on the prompt switch, and its enhancer system prompt named;
   (d) a pinned table of the maker defaults (recipe · setting · default · doc) — a silent change fails;
   (e) Motion Track: a drawn path reaches LTXVSparseTrackEditor.points_store in canvas pixels;
   (f) Union Control: the size said before the run = the size made, stage 2 included. */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import type { MakerSetting } from '@/lib/maker-settings';

type Node = { class_type: string; inputs: Record<string, unknown> };
type Graph = Record<string, Node>;
type Manifest = {
    id: string; inputs: { nodeId: string; fieldName: string; role?: string; omitWhenMissing?: { remove: string[] } }[];
    settings?: MakerSetting[]; effectivePromptNode?: string; enhancerSystemPrompt?: string;
};
const read = (p: string) => readFileSync(p, 'utf8');
const LTX = readdirSync('workflows')
    .filter((d) => !d.startsWith('_') && existsSync(`workflows/${d}/workflow.json`) && existsSync(`workflows/${d}/manifest.json`))
    .filter((d) => /"LTX|LTXV|ltx-2/.test(read(`workflows/${d}/workflow.json`)))
    .sort();
const load = (d: string) => ({ g: JSON.parse(read(`workflows/${d}/workflow.json`)) as Graph, m: JSON.parse(read(`workflows/${d}/manifest.json`)) as Manifest });
const writesOf = (s: MakerSetting) => [...(s.targets ?? []), ...(s.options ?? []).flatMap((o) => o.writes ?? [])];

/** Ancestors of a node (every node that feeds it, through links [id, n]). */
function ancestors(g: Graph, id: string, seen = new Set<string>()): Set<string> {
    for (const v of Object.values(g[id]?.inputs ?? {})) {
        if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && g[v[0]] && !seen.has(v[0])) { seen.add(v[0]); ancestors(g, v[0], seen); }
    }
    return seen;
}

const BF16 = { transformer: 'ltx-2.5-22b-distilled-transformer-bf16.safetensors', encoder: 'gemma4-12b-with-proj-ltx-2.5-bf16.safetensors', vae: 'ltx-2.5-video-vae-bf16.safetensors' };
const DEV_TRANSFORMER = 'ltx-2.5-22b-dev-transformer-bf16.safetensors';
const DEV_BUILD = ['image-to-video', 'text-image-to-video', 'video-two-stage-hires'];
const INT8 = { transformer: 'ltx-2.5-22b-distilled-transformer-comfy-int8-convrot.safetensors', encoder: 'gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors', vae: 'ltx-2.5-video-vae-conv-bf16.safetensors' };

/** Recipes whose OFFICIAL graph carries Prompt Enhance (TextGenerateLTX2Prompt active in Lightricks' file / the ComfyUI
 *  template the docs name) — checked against the official files 2026-11-14 (maker-recipes job). */
// Not Alpha Gen: its graph has the official V2V enhancer, but the docs say "Leave the prompt empty" — locked off, empty words.
const ENHANCER_OFFICIAL = ["first-last-frame", "image-to-video", "image-to-video-draft", "ltx-cinemagraph", "ltx-clean-plate", "ltx-colorize", "ltx-day-to-night", "ltx-deblur", "ltx-decompress", "ltx-outpaint-25", "ltx-refine-details", "ltx-restore", "ltx-slow-motion", "ltx-tiled-fusion-4k", "ltx-upscale-2x", "ltx-upscale-x2", "ltx-water", "text-image-to-video", "text-image-to-video-draft", "video-audio-t2a", "video-lipsync-ltx25", "video-motion-track", "video-reimagine-combined", "video-two-stage-hires", "video-union-control"];

describe('MAKER RECIPES: every LTX recipe runs the maker\'s documented recipe by default', () => {
    it('finds the LTX recipes', () => { expect(LTX.length).toBeGreaterThan(30); });

    it('(a) every setting target exists in its graph and is never cut by an omitWhenMissing', () => {
        for (const d of LTX) {
            const { g, m } = load(d);
            const cuttable = new Set(m.inputs.flatMap((i) => i.omitWhenMissing?.remove ?? []));
            for (const s of m.settings ?? []) {
                expect(s.doc, `${d} ${s.key} has no doc`).toBeTruthy();
                for (const w of writesOf(s)) {
                    expect(g[w.nodeId], `${d}: setting ${s.key} → node ${w.nodeId} missing`).toBeTruthy();
                    expect(cuttable.has(w.nodeId), `${d}: setting ${s.key} → node ${w.nodeId} can be cut by omitWhenMissing`).toBe(false);
                    expect(w.fieldName in (g[w.nodeId]?.inputs ?? {}), `${d}: setting ${s.key} → ${w.nodeId}.${w.fieldName} is no input of that node`).toBe(true);
                }
                if (s.targets?.length && !s.options) {
                    for (const t of s.targets) expect(g[t.nodeId].inputs[t.fieldName], `${d}: ${s.key} default not in the graph at ${t.nodeId}`).toEqual(s.makerDefault);
                }
            }
        }
    });

    it('(b) every LTX-2.5 distilled recipe offers BF16 (default) / INT8 with the docs\' exact files, and runs BF16', () => {
        let n = 0;
        for (const d of LTX) {
            const { g, m } = load(d);
            const loads = Object.values(g).flatMap((x) => Object.values(x.inputs)).filter((v): v is string => typeof v === 'string');
            if (!loads.some((v) => /^ltx-2\.5-22b-distilled-transformer-/.test(v))) continue;
            n++;
            const mb = m.settings?.find((s) => s.key === 'modelBuild');
            expect(mb, `${d} has no modelBuild`).toBeTruthy();
            expect(mb!.makerDefault).toBe('bf16');
            // maker-length-builds: the two-stage T2V/I2V recipes add the Dev / full build (docs pytorch-api "Full Model").
            expect(mb!.options!.map((o) => o.value)).toEqual(DEV_BUILD.includes(d) ? ['bf16', 'int8', 'dev'] : ['bf16', 'int8']);
            const files = (v: string) => new Set(mb!.options!.find((o) => o.value === v)!.writes!.map((w) => w.value));
            expect(files('bf16').has(BF16.transformer) && files('int8').has(INT8.transformer), d).toBe(true);
            if (DEV_BUILD.includes(d)) expect(files('dev').has(DEV_TRANSFORMER) && !files('dev').has(BF16.transformer), `${d} dev`).toBe(true);
            for (const k of ['encoder', 'vae'] as const) if (loads.some((v) => v === BF16[k] || v === INT8[k])) {
                expect(files('bf16').has(BF16[k]) && files('int8').has(INT8[k]), `${d} ${k}`).toBe(true);
            }
            for (const w of mb!.options![0].writes!) expect(g[w.nodeId].inputs[w.fieldName], `${d} runs ${w.value}`).toBe(w.value);
            expect(loads.some((v) => Object.values(INT8).includes(v) && v !== INT8.vae), `${d} still names an INT8 file by default`).toBe(false);
        }
        expect(n).toBeGreaterThan(20);
    });

    it('(c) official Prompt Enhance kept: enhancer + switch, a setting, the exact words read back from a PreviewAny', () => {
        for (const d of ENHANCER_OFFICIAL) {
            const { g, m } = load(d);
            expect(Object.values(g).some((x) => x.class_type === 'TextGenerateLTX2Prompt'), `${d} lost the enhancer`).toBe(true);
            expect(m.settings?.some((s) => s.key === 'enhancePrompt'), `${d} has no enhancePrompt setting`).toBe(true);
            const pv = g[m.effectivePromptNode ?? ''];
            expect(pv?.class_type, `${d} effectivePromptNode`).toBe('PreviewAny');
            // the PreviewAny reads EXACTLY what the text encoder gets (the prompt switch, or Cinemagraph's trigger join after it)
            const src = JSON.stringify(pv.inputs.source);
            expect(Object.values(g).some((x) => x.class_type === 'CLIPTextEncode' && JSON.stringify(x.inputs.text) === src), `${d}: the PreviewAny must read the encoder's words`).toBe(true);
            expect([...ancestors(g, m.effectivePromptNode!)].some((k) => g[k].class_type === 'TextGenerateLTX2Prompt'), `${d}: the enhancer feeds the shown words`).toBe(true);
            expect(['ltx2-t2v', 'ltx2-i2v']).toContain(m.enhancerSystemPrompt);
        }
    });

    it('(d) the maker defaults are pinned (recipe · setting · default · doc)', () => {
        const now = LTX.flatMap((d) => (load(d).m.settings ?? []).map((s) => [d, s.key, s.makerDefault, s.doc]));
        expect(now).toEqual(PINNED);
    });
});

describe('(e) Motion Track: a drawn path reaches points_store in pixels', () => {
    it('editor paths (0..1) → smoothPath → the official 544-short /64 canvas → role motion_tracks → LTXVSparseTrackEditor.points_store', async () => {
        const { motionTracksForRecipe, MOTION_TRACK_RECIPE } = await import('@/lib/motion-track-points');
        const { shortSideCanvas } = await import('@/lib/ltx-gpu-tools');
        // 1920×1080 → 967×544 (python round) → /64 cover (ComfyUI scale_to_multiple_cover): scaled 960×541, crop y0 14 → 960×512
        expect(shortSideCanvas(1920, 1080, 544, 64)).toEqual({ width: 960, height: 512, scaledW: 960, scaledH: 541, x0: 0, y0: 14 });
        const r = motionTracksForRecipe({ paths: [
            { pts: [{ x: 0.5, y: 0.5 }, { x: 0.75, y: 0.5 }], target: 'subject' },
            { pts: [{ x: 0.1, y: 0.1 }], target: 'camera' }, // < 2 points: dropped
        ] as never, smoothing: 0, strength: 0.8 }, 1920, 1080)!;
        const splines = JSON.parse(r.motionTracks);
        expect(splines).toEqual([[{ x: 480, y: 256.5 }, { x: 720, y: 256.5 }]]);
        expect(r.strength).toBe(0.8);
        expect(motionTracksForRecipe({ paths: [], smoothing: 0, strength: 1 }, 1920, 1080)).toBeNull();
        expect(() => motionTracksForRecipe({ paths: [{ pts: [{ x: 0, y: 0 }, { x: 1, y: 1 }], target: 'subject' }] as never, smoothing: 0, strength: 1 }, 0, 0)).toThrow(/no size/);

        const { g, m } = load('video-motion-track');
        expect(m.id).toBe(MOTION_TRACK_RECIPE);
        const role = m.inputs.find((i) => i.role === 'motion_tracks')!;
        expect(g[role.nodeId].class_type).toBe('LTXVSparseTrackEditor');
        expect(role.fieldName).toBe('points_store');
        // the editor's canvas IS the 544 / a*32 resize (what the pixels are measured on)
        const canvas = (g[role.nodeId].inputs.image as [string, number])[0];
        expect(g[canvas].class_type).toBe('ResizeImageMaskNode');
        expect(g[canvas].inputs.resize_type).toBe('scale to multiple');

        // the wire: shot → /api/generate-video → shotProviderOptions → comfyui inputs.motion_tracks (+ the strength setting)
        const { shotProviderOptions } = await import('@/lib/ai/video-provider-options');
        expect(shotProviderOptions({ motionTracks: r.motionTracks, motionTrackStrength: 0.8 } as never)).toMatchObject({ motionTracks: r.motionTracks, motionTrackStrength: 0.8 });
        const { comfyUIManifest } = await import('@/lib/studio-bridge/manifests/comfyui');
        const body = comfyUIManifest.requestTransformer({ type: 'video', capability: 'image-to-video', prompt: 'p', aspectRatio: '16:9', firstFrame: 'data:image/png;base64,AA',
            duration: 2, providerOptions: { model: MOTION_TRACK_RECIPE, motionTracks: r.motionTracks, motionTrackStrength: 0.8 } } as never).body as { __comfyInputs: Record<string, unknown> };
        expect(body.__comfyInputs.motion_tracks).toBe(r.motionTracks);
        expect(read('src/lib/studio-bridge/manifests/comfyui.ts')).toMatch(/inputs\['setting:guideStrength'\] = inputs\.motion_track_strength/);
        expect(m.settings?.some((s) => s.key === 'guideStrength')).toBe(true);
        expect(read('src/components/vpb/ltx/clip-ai.ts')).toMatch(/motionTracks: tracks\.motionTracks/);
        expect(read('src/components/vpb/ltx/use-segment-runner.ts')).toMatch(/motionTrack: seg\.motionTrack/);
    });
});

describe('(f) Union Control: the size said = the size made, stage 2 included', () => {
    it('stage 1 = the control picture (544 short → depth max 960 → /64), ×2 upsampled before the decode; the menu says 2× stage 1', async () => {
        const { LTX_GPU_TOOLS, gpuToolMakes } = await import('@/lib/ltx-gpu-tools');
        for (const [tool, dir] of [['union-control', 'video-union-control'], ['gpu-reimagine', 'video-reimagine-combined']] as const) {
            const m = gpuToolMakes(LTX_GPU_TOOLS[tool]!, { width: 2592, height: 1088, seconds: 2 });
            expect([m.width, m.height], tool).toEqual([1920, 768]); // live: 1280×512 came out (stage 1 only, the old /64 of 544)
            const { g } = load(dir);
            // follow the PICTURE: the video decode that feeds CreateVideo.images (the sound may take another path)
            const save = Object.keys(g).find((k) => g[k].class_type === 'SaveVideo')!;
            const create = (g[save].inputs.video as [string, number])[0];
            const decode = (g[create].inputs.images as [string, number])[0];
            expect(g[decode].class_type, dir).toMatch(/^VAEDecode/);
            const up = ancestors(g, decode);
            expect([...up].some((k) => g[k].class_type === 'LTXVLatentUpsampler'), `${dir}: no stage 2 before the decode`).toBe(true);
            expect([...up].filter((k) => g[k].class_type === 'SamplerCustomAdvanced').length, `${dir}: two samplers`).toBe(2);
        }
    });
});

/** (d) The maker defaults, pinned: recipe folder · setting · maker default · where it is documented. Regenerate ONLY when a
 *  default follows a new official source (and say which in the commit). */
const PINNED: [string, string, string | number | boolean, string][] = [
    ["audio-t2a-foley-23", "loraStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.3-22b-LoRA-Foley-V2A (LoRA strength 0.8-1.0, demos at full strength)"],
    ["audio-t2a-foley-23", "negativePrompt", "music, melody, song, singing, vocals, score, soundtrack, beat, rhythm bed, instrumental backing, speech, dialogue, talking, narration, tinny, thin, harsh, clipped, distorted, low bitrate", "https://huggingface.co/Lightricks/LTX-2.3-22b-LoRA-Foley-V2A (example negative prompt; docs feature-guides/audio/video-to-audio-foley)"],
    ["audio-t2a-foley-23", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["first-last-frame", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["first-last-frame", "enhancePrompt", true, "https://docs.ltx.io/open-source-model/usage-guides/image-to-video (First-Frame / Last-Frame) + ComfyUI template video_ltx2_5_flf2v.json (node 250 Enable Prompt Enhance = true; docs: \"on by default here too\")"],
    ["first-last-frame", "imageStrength", 0.7, "video_ltx2_5_flf2v.json nodes 206 (frame 0) + 204 (frame -1), strength 0.7"],
    ["first-last-frame", "imageCompression", 18, "video_ltx2_5_flf2v.json nodes 199 + 195 (LTXVPreprocess 18)"],
    ["first-last-frame", "fps", 24, "https://docs.ltx.io/open-source-model/usage-guides/image-to-video (First-Frame / Last-Frame) + ComfyUI template video_ltx2_5_flf2v.json (Frame Rate 205 = 24)"],
    ["first-last-frame", "negativePrompt", "blurry, out of focus, overexposed, underexposed, low contrast, washed out colors, excessive noise, grainy texture, poor lighting, flickering, motion blur, distorted proportions, unnatural skin tones, deformed facial features, asymmetrical face, missing facial features, extra limbs, disfigured hands, wrong hand count, artifacts around text, unreadable text on shirt or hat, incorrect lettering on cap (“PNTR”), incorrect t-shirt slogan (“JUST DO IT”), missing microphone, misplaced microphone, inconsistent perspective, camera shake, incorrect depth of field, background too sharp, background clutter, distracting reflections, harsh shadows, inconsistent lighting direction, color banding, cartoonish rendering, 3D CGI look, unrealistic materials, uncanny valley effect, incorrect ethnicity, wrong gender, exaggerated expressions, smiling, laughing, exaggerated sadness, wrong gaze direction, eyes looking at camera, mismatched lip sync, silent or muted audio, distorted voice, robotic voice, echo, background noise, off-sync audio, missing sniff sounds, incorrect dialogue, added dialogue, repetitive speech, jittery movement, awkward pauses, incorrect timing, unnatural transitions, inconsistent framing, tilted camera, missing door or shelves, missing shallow depth of field, flat lighting, inconsistent tone, cinematic oversaturation, stylized filters, or AI artifacts.", "video_ltx2_5_flf2v.json node 217"],
    ["first-last-frame", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["image-to-video", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["image-to-video", "enhancePrompt", true, "https://docs.ltx.io/open-source-model/usage-guides/image-to-video + ComfyUI template video_ltx2_5_i2v.json (node 383 Enable Prompt Enhance = true; docs: \"on by default\")"],
    ["image-to-video", "imageStrength", 0.7, "video_ltx2_5_i2v.json node 357 (stage 1 strength 0.7; stage 2 re-injects at 1.0, node 349)"],
    ["image-to-video", "imageCompression", 18, "video_ltx2_5_i2v.json node 350 (LTXVPreprocess 18)"],
    ["image-to-video", "fps", 24, "https://docs.ltx.io/open-source-model/usage-guides/image-to-video + ComfyUI template video_ltx2_5_i2v.json (Frame Rate 361 = 24)"],
    ["image-to-video", "lengthMode", "set", "ComfyUI template video_ltx2_5_t2v.json / video_ltx2_5_i2v.json (Duration 5, Frame Rate 24 = set seconds); Auto = https://docs.ltx.io/open-source-model/getting-started/overview (\"Auto duration\") + https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor — built from the node docs, no official LTX workflow wires it"],
    ["image-to-video", "minSeconds", 1.0, "https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor min_seconds (default 1.0, 0.5-120); ltx-pipelines duration_predictor.py \"the defaults are 1s and 20s\""],
    ["image-to-video", "maxSeconds", 20.0, "https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor max_seconds (default 20.0, 0.5-120)"],
    ["image-to-video", "negativePrompt", "pc game, console game, video game, cartoon, childish, ugly", "video_ltx2_5_i2v.json node 373"],
    ["image-to-video", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["image-to-video", "steps", 30, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Sampling\": Full Model) 20-50; default 30 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py LTX_2_4_PARAMS"],
    ["image-to-video", "videoCfg", 3.0, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Sampling\": Full Model) CFG 2.0-5.0, recommended 3.0-3.5; default 3.0 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py"],
    ["image-to-video", "stgScale", 1.0, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Guidance Parameters\") stg_scale 0.5-1.5, 0 = off; default 1.0 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py"],
    ["image-to-video", "cfgRescale", 0.7, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Guidance Parameters\") rescale_scale ~0.7; default 0.7 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py"],
    ["image-to-video", "modalityScale", 3.0, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Guidance Parameters\") modality_scale 1.0-3.0; default 3.0 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py"],
    ["image-to-video-draft", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["image-to-video-draft", "enhancePrompt", true, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (Input Parameters: enhance = on, temperature 0.01)"],
    ["image-to-video-draft", "imageStrength", 0.7, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (LTXVImgToVideoInplace 3159, strength 0.7)"],
    ["image-to-video-draft", "imageCompression", 18, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (LTXVPreprocess 3336, 18)"],
    ["image-to-video-draft", "fps", 24, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (fps 24); https://docs.ltx.io/open-source-model/usage-guides/text-to-video"],
    ["image-to-video-draft", "lengthMode", "set", "ComfyUI template video_ltx2_5_t2v.json / video_ltx2_5_i2v.json (Duration 5, Frame Rate 24 = set seconds); Auto = https://docs.ltx.io/open-source-model/getting-started/overview (\"Auto duration\") + https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor — built from the node docs, no official LTX workflow wires it"],
    ["image-to-video-draft", "minSeconds", 1.0, "https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor min_seconds (default 1.0, 0.5-120); ltx-pipelines duration_predictor.py \"the defaults are 1s and 20s\""],
    ["image-to-video-draft", "maxSeconds", 20.0, "https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor max_seconds (default 20.0, 0.5-120)"],
    ["image-to-video-draft", "negativePrompt", "", "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (negative prompt \"\")"],
    ["image-to-video-draft", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-alpha-gen", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-alpha-gen", "loraStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Alpha-Gen (\"Recommended Settings\": LoRA strength)"],
    ["ltx-alpha-gen", "guideStrength", 1, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 9002:5012 LTXAddVideoICLoRAGuide strength 1"],
    ["ltx-alpha-gen", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-cinemagraph", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-cinemagraph", "enhancePrompt", true, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (Input Parameters cond = true) — the graph the card names"],
    ["ltx-cinemagraph", "triggerPhrase", "CINEMAGRAPH_MOTION", "https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Cinemagraph (step 6: include CINEMAGRAPH_MOTION in the positive prompt)"],
    ["ltx-cinemagraph", "loraStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Cinemagraph (strength 0.5-1.5, sweet spot 1.0-1.2)"],
    ["ltx-cinemagraph", "imageStrength", 0.7, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (LTXVImgToVideoInplace 3159, strength 0.7)"],
    ["ltx-cinemagraph", "imageCompression", 18, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (LTXVPreprocess 3336, 18)"],
    ["ltx-cinemagraph", "fps", 24, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (fps 24)"],
    ["ltx-cinemagraph", "negativePrompt", "cars moving, camera movement, pan, tilt, zoom, parallax, whole image moving, background sliding, person moving, flicker on entire image, noisy texture, crawling texture, distorted, blurry, low quality", "https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Cinemagraph (example negative prompt)"],
    ["ltx-cinemagraph", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-clean-plate", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-clean-plate", "loraStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Clean-Plate (\"Recommended Settings\": LoRA strength)"],
    ["ltx-clean-plate", "enhancePrompt", false, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5014 widget \"cond\" = False (switch 5014:5556)"],
    ["ltx-clean-plate", "negativePrompt", "person, people, human, figure, limb, arm, hand, leg, body part, backpack, shadow of a person, leftover people, leftover figures, ghosting, semi-transparent remnants, blurry, soft, distorted, inconsistent motion, jitter, worst quality, cartoon, video game, ugly", "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Clean-Plate (\"Example negative prompt\")"],
    ["ltx-clean-plate", "workingShortSide", 576, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Clean-Plate (\"Recommended Settings\": resolution); LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5548:5026 (544)"],
    ["ltx-clean-plate", "fps", 25, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Clean-Plate (trained / reference at 25 fps; \"resample the frame rate if the source differs\")"],
    ["ltx-clean-plate", "guideStrength", 1, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 9002:5012 LTXAddVideoICLoRAGuide strength 1"],
    ["ltx-clean-plate", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-colorize", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-colorize", "loraStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Colorization (\"Recommended Settings\": LoRA strength)"],
    ["ltx-colorize", "triggerPhrase", "COLORIZE", "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Colorization (\"How It Works\": the trained prompt convention)"],
    ["ltx-colorize", "enhancePrompt", false, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5014 widget \"cond\" = False (switch 5014:5556)"],
    ["ltx-colorize", "negativePrompt", "", "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Colorization (\"no negative prompt\" (distilled recipe))"],
    ["ltx-colorize", "workingShortSide", 544, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Colorization (\"Recommended Settings\": resolution); LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5548:5026 (544)"],
    ["ltx-colorize", "guideStrength", 1, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 9002:5012 LTXAddVideoICLoRAGuide strength 1"],
    ["ltx-colorize", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-cross-eyed", "loraStrength", 1, "LTX-2.3_V2V_ICLoRA_Single_Stage_Distilled.json node 5011 (IC-LoRA strength 1; the card gives none)"],
    ["ltx-cross-eyed", "negativePrompt", "worst quality, inconsistent motion, blurry, jittery, distorted, normal eyes, straight eyes, corrected eyes, gaze correction", "https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Cross-Eyed (\"Example Prompts\": Negative)"],
    ["ltx-cross-eyed", "workingShortSide", 544, "https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Cross-Eyed (resolution buckets 960x544 / 544x960); LTX-2.3_V2V_ICLoRA_Single_Stage_Distilled.json node 5101 (544)"],
    ["ltx-cross-eyed", "guideStrength", 1, "LTX-2.3_V2V_ICLoRA_Single_Stage_Distilled.json node 5012 LTXAddVideoICLoRAGuide strength 1"],
    ["ltx-cross-eyed", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-day-to-night", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-day-to-night", "loraStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Day-To-Night (\"Recommended Settings\": LoRA strength)"],
    ["ltx-day-to-night", "enhancePrompt", false, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5014 widget \"cond\" = False (switch 5014:5556)"],
    ["ltx-day-to-night", "negativePrompt", "daytime, bright sunlight, blue sky, overexposed, worst quality, inconsistent motion, blurry, jittery, distorted", "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Day-To-Night (\"Recommended negative prompt\")"],
    ["ltx-day-to-night", "workingShortSide", 448, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Day-To-Night (\"Recommended Settings\": resolution); LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5548:5026 (544)"],
    ["ltx-day-to-night", "fps", 24, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Day-To-Night (trained / reference at 24 fps; \"resample the frame rate if the source differs\")"],
    ["ltx-day-to-night", "guideStrength", 1, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 9002:5012 LTXAddVideoICLoRAGuide strength 1"],
    ["ltx-day-to-night", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-deblur", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-deblur", "loraStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Deblur (\"Recommended Settings\": LoRA strength)"],
    ["ltx-deblur", "triggerPhrase", "DEBLUR", "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Deblur (\"How It Works\": the trained prompt convention)"],
    ["ltx-deblur", "enhancePrompt", false, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5014 widget \"cond\" = False (switch 5014:5556)"],
    ["ltx-deblur", "negativePrompt", "worst quality, blurry, out of focus, defocused, soft, hazy, smeared, low detail, jittery, distorted, oversharpened, haloing, ringing", "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Deblur (\"Suggested negative prompt\")"],
    ["ltx-deblur", "workingShortSide", 544, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Deblur (\"Recommended Settings\": resolution); LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5548:5026 (544)"],
    ["ltx-deblur", "guideStrength", 1, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 9002:5012 LTXAddVideoICLoRAGuide strength 1"],
    ["ltx-deblur", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-decompress", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-decompress", "loraStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Decompression (\"Recommended Settings\": LoRA strength)"],
    ["ltx-decompress", "triggerPhrase", "ENHANCE QUALITY", "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Decompression (\"How It Works\": the trained prompt convention)"],
    ["ltx-decompress", "enhancePrompt", false, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5014 widget \"cond\" = False (switch 5014:5556)"],
    ["ltx-decompress", "negativePrompt", "", "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Decompression (\"no negative prompt\" (distilled recipe))"],
    ["ltx-decompress", "workingShortSide", 544, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Decompression (\"Recommended Settings\": resolution); LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5548:5026 (544)"],
    ["ltx-decompress", "guideStrength", 1, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 9002:5012 LTXAddVideoICLoRAGuide strength 1"],
    ["ltx-decompress", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-dub-it", "loraStrength", 1, "LTX-2.3_ICLoRA_DubIt_Two_Stage_Distilled.json node 5012 (strength 1)"],
    ["ltx-dub-it", "guideStrength", 1, "https://docs.ltx.io/open-source-model/feature-guides/audio/dub-it-beta (--reference-strength default 1.0); DubIt graph nodes 5004/5014 (strength 1)"],
    ["ltx-dub-it", "negativePrompt", "pc game, console game, video game, cartoon, childish, ugly", "https://docs.ltx.io/open-source-model/feature-guides/audio/dub-it-beta (Workflow Details: Negative prompt)"],
    ["ltx-dub-it", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-extend", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-extend", "extendSeconds", 3.33, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/easy_samplers.py LTXVExtendSampler num_new_frames default 80 (= 3.33 s at 24 fps)"],
    ["ltx-extend", "frameOverlap", 16, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/easy_samplers.py LTXVExtendSampler frame_overlap default 16 (16–128, step 8)"],
    ["ltx-extend", "overlapStrength", 0.5, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/easy_samplers.py LTXVExtendSampler strength default 0.5 (0–1)"],
    ["ltx-extend", "negativePrompt", "pc game, console game, video game, cartoon, childish, ugly", "ComfyUI template video_ltx2_5_t2v.json node 373"],
    ["ltx-extend", "cfg", "1", "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled: \"CFG 1 for both video and audio\"); up to 1.5: usage-guides/two-stage-generation (\"stay in the 1.0–1.5 range\")"],
    ["ltx-foley", "loraStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.3-22b-LoRA-Foley-V2A (Recommended Settings): \"LoRA strength 0.8–1.0 (demos used full strength)\""],
    ["ltx-foley", "cfg", 6, "https://huggingface.co/Lightricks/LTX-2.3-22b-LoRA-Foley-V2A (Recommended Settings): \"Guidance scale 6.0 (prefer 6–8 over 4)\"; foley.json node 14 (AUDIO cfg 6)"],
    ["ltx-foley", "attentionStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.3-22b-LoRA-Foley-V2A (Recommended Settings): \"STG: scale 1.0, block [29], mode stg_av\"; foley.json nodes 14/15 (stg 1.0)"],
    ["ltx-foley", "fps", 24, "https://huggingface.co/Lightricks/LTX-2.3-22b-LoRA-Foley-V2A (Recommended Settings): \"Use 960×544 video at 24 fps\"; foley.json node 6 (force_rate 24)"],
    ["ltx-foley", "negativePrompt", "music, melody, song, singing, vocals, score, soundtrack, beat, instrumental backing, speech, dialogue, talking, narration, tinny, thin, harsh, clipped, distorted, low bitrate, static, noise, room tone", "foley.json node 5 (the card's music/speech negative)"],
    ["ltx-ingredients", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-ingredients", "loraStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Ingredients (start at strength 1.0, adjust to taste)"],
    ["ltx-ingredients", "fps", 24, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Ingredients (trained at 24 fps)"],
    ["ltx-ingredients", "negativePrompt", "worst quality, inconsistent motion, blurry, jittery, distorted", "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Ingredients (README negative)"],
    ["ltx-ingredients", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-instant-shave", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-instant-shave", "loraStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Instant-Shave (\"Recommended Settings\": LoRA strength)"],
    ["ltx-instant-shave", "triggerPhrase", "REMOVEBEARD", "https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Instant-Shave (\"How It Works\": the trained prompt convention)"],
    ["ltx-instant-shave", "enhancePrompt", false, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5014 widget \"cond\" = False (switch 5014:5556)"],
    ["ltx-instant-shave", "negativePrompt", "beard, mustache, facial hair, stubble, worst quality, inconsistent motion, blurry, jittery, distorted", "https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Instant-Shave (\"Recommended negative prompt\")"],
    ["ltx-instant-shave", "workingShortSide", 544, "https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Instant-Shave (\"Recommended Settings\": resolution); LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5548:5026 (544)"],
    ["ltx-instant-shave", "fps", 25, "https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Instant-Shave (trained / reference at 25 fps; \"resample the frame rate if the source differs\")"],
    ["ltx-instant-shave", "guideStrength", 1, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 9002:5012 LTXAddVideoICLoRAGuide strength 1"],
    ["ltx-instant-shave", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-layout-to-render", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-layout-to-render", "loraStrength", 1, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Layout-To-Render (strength 1.0, \"full strength is the intended default\")"],
    ["ltx-layout-to-render", "negativePrompt", "", "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Layout-To-Render/blob/main/LTX-2.5_ICLoRA_Layout_To_Render_Two_Stage_Distilled.json (empty)"],
    ["ltx-layout-to-render", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-long-shot", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-long-shot", "seconds", 20.0, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/looping_sampler.md LTXVLoopingSampler (\"Long Videos (> 15 seconds)\"); 20 s = one run's ceiling (core LTXVDurationPredictor max_seconds default)"],
    ["ltx-long-shot", "fps", 24, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (24 / 25 / 30)"],
    ["ltx-long-shot", "temporalTileSize", 80, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/looping_sampler.md LTXVLoopingSampler temporal_tile_size default 80"],
    ["ltx-long-shot", "temporalOverlap", 24, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/looping_sampler.md LTXVLoopingSampler temporal_overlap default 24"],
    ["ltx-long-shot", "overlapCondStrength", 0.5, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/looping_sampler.md LTXVLoopingSampler temporal_overlap_cond_strength default 0.5"],
    ["ltx-long-shot", "condImageStrength", 1.0, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/looping_sampler.md LTXVLoopingSampler cond_image_strength default 1.0"],
    ["ltx-long-shot", "adainFactor", 0.0, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/looping_sampler.md LTXVLoopingSampler adain_factor default 0.0"],
    ["ltx-long-shot", "horizontalTiles", 1, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/looping_sampler.md LTXVLoopingSampler horizontal_tiles default 1"],
    ["ltx-long-shot", "verticalTiles", 1, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/looping_sampler.md LTXVLoopingSampler vertical_tiles default 1"],
    ["ltx-long-shot", "spatialOverlap", 1, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/looping_sampler.md LTXVLoopingSampler spatial_overlap default 1"],
    ["ltx-long-shot", "negativePrompt", "pc game, console game, video game, cartoon, childish, ugly", "ComfyUI template video_ltx2_5_t2v.json node 373"],
    ["ltx-long-shot", "cfg", "1", "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled: \"CFG 1 for both video and audio\"); up to 1.5: usage-guides/two-stage-generation (\"stay in the 1.0–1.5 range\")"],
    ["ltx-outpaint", "loraStrength", 1, "LTX-2.3_ICLoRA_Outpaint_Two_Stage_Distilled.json node 5011 (strength 1)"],
    ["ltx-outpaint", "negativePrompt", "pc game, console game, video game, cartoon, childish, ugly", "LTX-2.3_ICLoRA_Outpaint_Two_Stage_Distilled.json node 2612"],
    ["ltx-outpaint", "workingShortSide", 1024, "LTX-2.3_ICLoRA_Outpaint_Two_Stage_Distilled.json node 5393 (shorter side 1024)"],
    ["ltx-outpaint", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-outpaint-25", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-outpaint-25", "enhancePrompt", true, "new_LTX-2.5_ICLoRA_Outpaint_Two_Stage_Distilled.json node 5408:5610 (switch true = on)"],
    ["ltx-outpaint-25", "loraStrength", 1, "new_LTX-2.5_ICLoRA_Outpaint_Two_Stage_Distilled.json node 5407:5607 (strength 1)"],
    ["ltx-outpaint-25", "negativePrompt", "", "new_LTX-2.5_ICLoRA_Outpaint_Two_Stage_Distilled.json node 9008 (empty)"],
    ["ltx-outpaint-25", "workingShortSide", 1024, "new_LTX-2.5_ICLoRA_Outpaint_Two_Stage_Distilled.json node 5408:5399 (shorter side 1024)"],
    ["ltx-outpaint-25", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-refine-details", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-refine-details", "tileSize", "1024x576", "https://docs.ltx.io/open-source-model/vfx-post-production/refine-and-restore (Refine Details: \"trained for a 1024 × 576 working tile\")"],
    ["ltx-refine-details", "outputSize", "4K", "https://docs.ltx.io/open-source-model/vfx-post-production/refine-and-restore (\"a 1024 × 576 sampling tile, and the 4K output size\"; 8K: \"refine to 4K first, resize that result to 8K with Lanczos\")"],
    ["ltx-refine-details", "loraStrength", 1, "LTX-2.5_V2V_TiledFusion_Upscale.json node 5004:5606 (strength 1)"],
    ["ltx-refine-details", "negativePrompt", "", "LTX-2.5_V2V_TiledFusion_Upscale.json node 5509 (empty)"],
    ["ltx-refine-details", "enhancePrompt", false, "LTX-2.5_V2V_TiledFusion_Upscale.json node 5014:5556 (switch false = off)"],
    ["ltx-refine-details", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-relight", "loraStrength", 1, "https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Relight (\"LoRA strength / weight: 1.0\")"],
    ["ltx-relight", "negativePrompt", "pc game, console game, video game, cartoon, childish, ugly, blurry, deformed\n", "HF LTX-2.3_Relight_ICLoRA_SingleStage_Distilled.json node 2612"],
    ["ltx-relight", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-restore", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-restore", "tileSize", "qHD", "https://docs.ltx.io/open-source-model/vfx-post-production/refine-and-restore (Restore: \"using a 960 × 544 sampling tile\")"],
    ["ltx-restore", "outputSize", "FullHD", "https://docs.ltx.io/open-source-model/vfx-post-production/refine-and-restore (Restore: \"1440 × 1056 or 1440 × 1088 for 4:3 material and 1920 × 1088 for 16:9\")"],
    ["ltx-restore", "loraStrength", 1, "LTX-2.5_V2V_TiledFusion_Upscale.json node 5004:5606 (strength 1) + Restore card (1.0 only, per the 2026-11-14 audit)"],
    ["ltx-restore", "negativePrompt", "", "LTX-2.5_V2V_TiledFusion_Upscale.json node 5509 (empty); https://docs.ltx.io/open-source-model/vfx-post-production/refine-and-restore step 4"],
    ["ltx-restore", "enhancePrompt", false, "LTX-2.5_V2V_TiledFusion_Upscale.json node 5014:5556 (switch false = off)"],
    ["ltx-restore", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-sdr-to-hdr", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-sdr-to-hdr", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-sdr-to-hdr-4k", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-sdr-to-hdr-4k", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-slow-motion", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-slow-motion", "enhancePrompt", true, "https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Slow-Motion-Control/blob/main/LTX-2.5_I2V_Speed_Control_flow.json (Prompt Enhance on)"],
    ["ltx-slow-motion", "speed", 0.2, "https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Slow-Motion-Control (speed node ships at 0.2; table 1.0 real time … 0.025 = 40x slow)"],
    ["ltx-slow-motion", "loraStrength", 1, "https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Slow-Motion-Control (LoRA strength 1.0)"],
    ["ltx-slow-motion", "imageStrength", 0.7, "https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Slow-Motion-Control flow node 5514:3159 (strength 0.7; stage 2 = 1.0)"],
    ["ltx-slow-motion", "imageCompression", 18, "https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Slow-Motion-Control flow node 5514:3336 (18)"],
    ["ltx-slow-motion", "fps", 24, "https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Slow-Motion-Control (playback fps \"always 24\")"],
    ["ltx-slow-motion", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-tiled-fusion-4k", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-tiled-fusion-4k", "tileSize", "FullHD", "LTX-2.5_V2V_TiledFusion_Native_4K_8K.json node 9002:9200 (tile FullHD, canvas FullHD, output 4K)"],
    ["ltx-tiled-fusion-4k", "outputSize", "4K", "LTX-2.5_V2V_TiledFusion_Native_4K_8K.json node 9002:9200 (output 4K)"],
    ["ltx-tiled-fusion-4k", "enhancePrompt", false, "LTX-2.5_V2V_TiledFusion_Native_4K_8K.json node 5014:5556 (switch false = off)"],
    ["ltx-tiled-fusion-4k", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-upscale-2x", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-upscale-2x", "enhancePrompt", true, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json (Input Parameters cond = true, temperature 0.01)"],
    ["ltx-upscale-2x", "imageStrength", 1, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json node 5517 (stage-2 LTXVImgToVideoInplace strength 1)"],
    ["ltx-upscale-2x", "imageCompression", 18, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json node 5514 (img_compression 18)"],
    ["ltx-upscale-2x", "negativePrompt", "", "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json node 5509 (empty)"],
    ["ltx-upscale-2x", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-upscale-x2", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-upscale-x2", "loraStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Pixel-Spatial-Upscaler (\"Recommended Settings\": LoRA strength)"],
    ["ltx-upscale-x2", "enhancePrompt", false, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5014 widget \"cond\" = False (switch 5014:5556)"],
    ["ltx-upscale-x2", "negativePrompt", "", "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Pixel-Spatial-Upscaler (official V2V graph node 5509 (empty))"],
    ["ltx-upscale-x2", "guideStrength", 1, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 9002:5012 LTXAddVideoICLoRAGuide strength 1"],
    ["ltx-upscale-x2", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-upscale-x4", "loraStrength", 1, "LTX-2.3_ICLoRA_Pixel_Spatial_Upscaler_Distilled.json node 5016 (strength 1); https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Pixel-Spatial-Upscaler (\"Lower strength keeps the output closer to the reference\")"],
    ["ltx-upscale-x4", "negativePrompt", "pc game, console game, video game, cartoon, childish, ugly", "LTX-2.3_ICLoRA_Pixel_Spatial_Upscaler_Distilled.json node 2612"],
    ["ltx-upscale-x4", "workingShortSide", 1088, "LTX-2.3_ICLoRA_Pixel_Spatial_Upscaler_Distilled.json node 5007 (shorter side 1088)"],
    ["ltx-upscale-x4", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["ltx-water", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["ltx-water", "loraStrength", 1.0, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Water-Simulation (\"Recommended Settings\": LoRA strength)"],
    ["ltx-water", "triggerPhrase", "ADD WATER", "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Water-Simulation (\"How It Works\": the trained prompt convention)"],
    ["ltx-water", "enhancePrompt", false, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5014 widget \"cond\" = False (switch 5014:5556)"],
    ["ltx-water", "negativePrompt", "", "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Water-Simulation (\"CFG 1.0 (distilled path; no negative prompt)\")"],
    ["ltx-water", "workingShortSide", 1088, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Water-Simulation (\"Recommended Settings\": resolution); LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 5548:5026 (544)"],
    ["ltx-water", "fps", 24, "https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Water-Simulation (trained / reference at 24 fps; \"resample the frame rate if the source differs\")"],
    ["ltx-water", "guideStrength", 1, "LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json node 9002:5012 LTXAddVideoICLoRAGuide strength 1"],
    ["ltx-water", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["text-image-to-video", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["text-image-to-video", "enhancePrompt", true, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video + ComfyUI template video_ltx2_5_t2v.json (node 383 Enable Prompt Enhance = true; docs: \"on by default\")"],
    ["text-image-to-video", "imageStrength", 0.7, "video_ltx2_5_t2v.json node 357 (stage 1 strength 0.7; stage 2 re-injects at 1.0, node 349)"],
    ["text-image-to-video", "imageCompression", 18, "video_ltx2_5_t2v.json node 350 (LTXVPreprocess 18)"],
    ["text-image-to-video", "fps", 24, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video + ComfyUI template video_ltx2_5_t2v.json (Frame Rate 361 = 24)"],
    ["text-image-to-video", "lengthMode", "set", "ComfyUI template video_ltx2_5_t2v.json / video_ltx2_5_i2v.json (Duration 5, Frame Rate 24 = set seconds); Auto = https://docs.ltx.io/open-source-model/getting-started/overview (\"Auto duration\") + https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor — built from the node docs, no official LTX workflow wires it"],
    ["text-image-to-video", "minSeconds", 1.0, "https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor min_seconds (default 1.0, 0.5-120); ltx-pipelines duration_predictor.py \"the defaults are 1s and 20s\""],
    ["text-image-to-video", "maxSeconds", 20.0, "https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor max_seconds (default 20.0, 0.5-120)"],
    ["text-image-to-video", "negativePrompt", "pc game, console game, video game, cartoon, childish, ugly", "video_ltx2_5_t2v.json node 373"],
    ["text-image-to-video", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["text-image-to-video", "steps", 30, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Sampling\": Full Model) 20-50; default 30 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py LTX_2_4_PARAMS"],
    ["text-image-to-video", "videoCfg", 3.0, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Sampling\": Full Model) CFG 2.0-5.0, recommended 3.0-3.5; default 3.0 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py"],
    ["text-image-to-video", "stgScale", 1.0, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Guidance Parameters\") stg_scale 0.5-1.5, 0 = off; default 1.0 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py"],
    ["text-image-to-video", "cfgRescale", 0.7, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Guidance Parameters\") rescale_scale ~0.7; default 0.7 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py"],
    ["text-image-to-video", "modalityScale", 3.0, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Guidance Parameters\") modality_scale 1.0-3.0; default 3.0 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py"],
    ["text-image-to-video-draft", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["text-image-to-video-draft", "enhancePrompt", true, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (Input Parameters: enhance = on, temperature 0.01)"],
    ["text-image-to-video-draft", "imageStrength", 0.7, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (LTXVImgToVideoInplace 3159, strength 0.7)"],
    ["text-image-to-video-draft", "imageCompression", 18, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (LTXVPreprocess 3336, 18)"],
    ["text-image-to-video-draft", "fps", 24, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (fps 24); https://docs.ltx.io/open-source-model/usage-guides/text-to-video"],
    ["text-image-to-video-draft", "lengthMode", "set", "ComfyUI template video_ltx2_5_t2v.json / video_ltx2_5_i2v.json (Duration 5, Frame Rate 24 = set seconds); Auto = https://docs.ltx.io/open-source-model/getting-started/overview (\"Auto duration\") + https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor — built from the node docs, no official LTX workflow wires it"],
    ["text-image-to-video-draft", "minSeconds", 1.0, "https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor min_seconds (default 1.0, 0.5-120); ltx-pipelines duration_predictor.py \"the defaults are 1s and 20s\""],
    ["text-image-to-video-draft", "maxSeconds", 20.0, "https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor max_seconds (default 20.0, 0.5-120)"],
    ["text-image-to-video-draft", "negativePrompt", "", "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (negative prompt \"\")"],
    ["text-image-to-video-draft", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["video-audio-t2a", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["video-audio-t2a", "enhancePrompt", false, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2A_Single_Stage_Distilled.json (Input Parameters 5556 = false) + https://docs.ltx.io/open-source-model/usage-guides/text-to-audio (\"enable the enhancer\")"],
    ["video-audio-t2a", "negativePrompt", "", "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2A_Single_Stage_Distilled.json node 7 (empty)"],
    ["video-audio-t2a", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["video-lipsync-ltx25", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["video-lipsync-ltx25", "enhancePrompt", true, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_A2V_Two_Stage_Distilled.json (Input Parameters cond = true, temperature 0.01)"],
    ["video-lipsync-ltx25", "imageStrength", 0.7, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_A2V_Two_Stage_Distilled.json node 5514 (Preprocess strength 0.7; stage 2 = 1.0)"],
    ["video-lipsync-ltx25", "imageCompression", 18, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_A2V_Two_Stage_Distilled.json node 5514 (img_compression 18)"],
    ["video-lipsync-ltx25", "fps", 24, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_A2V_Two_Stage_Distilled.json node 5511 (24)"],
    ["video-lipsync-ltx25", "negativePrompt", "", "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_A2V_Two_Stage_Distilled.json node 5509 (empty)"],
    ["video-lipsync-ltx25", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["video-motion-track", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["video-motion-track", "enhancePrompt", true, "LTX-2.5_ICLoRA_Motion_Track_Distilled.json Input Parameters (5014) \"enhance positive prompt\" = on (switch 5556)"],
    ["video-motion-track", "imageStrength", 0.7, "LTX-2.5_ICLoRA_Motion_Track_Distilled.json Preprocess node 3159 LTXVImgToVideoInplace (strength 0.7)"],
    ["video-motion-track", "loraStrength", 1.0, "https://docs.ltx.io/open-source-model/feature-guides/structural-control/motion-control (\"loads the Motion Control IC-LoRA at strength 1.0\"); LTX-2.5_ICLoRA_Motion_Track_Distilled.json node 5606"],
    ["video-motion-track", "guideStrength", 1.0, "LTX-2.5_ICLoRA_Motion_Track_Distilled.json Preprocess node 5012 LTXAddVideoICLoRAGuide (strength 1)"],
    ["video-motion-track", "fps", 24, "LTX-2.5_ICLoRA_Motion_Track_Distilled.json node 9007 \"fps (frames per second)\" = 24"],
    ["video-motion-track", "negativePrompt", "", "LTX-2.5_ICLoRA_Motion_Track_Distilled.json node 5509 \"Prompt (negative)\" = empty"],
    ["video-motion-track", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["video-reimagine-combined", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["video-reimagine-combined", "enhancePrompt", false, "LTX-2.5_ICLoRA_Union_Control_Distilled.json Input Parameters (5014) \"enhance positive prompt\" = off (switch 5556)"],
    ["video-reimagine-combined", "controlType", "depth", "https://docs.ltx.io/open-source-model/feature-guides/structural-control/union-control (\"Depth (Video Depth Anything) is wired by default\"; Canny 4991 92/200, DWPose 4986)"],
    ["video-reimagine-combined", "imageStrength", 1.0, "LTX-2.5_ICLoRA_Union_Control_Distilled.json Preprocess node 3159 LTXVImgToVideoInplace (strength 1.0)"],
    ["video-reimagine-combined", "loraStrength", 1.0, "https://docs.ltx.io/open-source-model/feature-guides/structural-control/union-control (IC-LoRA strength: \"loads at strength 1.0 ... 0.5-0.8 produces a softer guide\"); LTX-2.5_ICLoRA_Union_Control_Distilled.json node 5607 (LoRA strength 1)"],
    ["video-reimagine-combined", "guideStrength", 1.0, "LTX-2.5_ICLoRA_Union_Control_Distilled.json Preprocess node 5012 LTXAddVideoICLoRAGuide (strength 1)"],
    ["video-reimagine-combined", "negativePrompt", "", "LTX-2.5_ICLoRA_Union_Control_Distilled.json node 5509 \"Prompt (negative)\" = empty"],
    ["video-reimagine-combined", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["video-two-stage-hires", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["video-two-stage-hires", "enhancePrompt", true, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json (Input Parameters cond = true, temperature 0.01)"],
    ["video-two-stage-hires", "imageStrength", 0.7, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json node 5514 (Preprocess strength 0.7; stage 2 = 1.0)"],
    ["video-two-stage-hires", "imageCompression", 18, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json node 5514 (img_compression 18)"],
    ["video-two-stage-hires", "fps", 24, "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json node 5511 (24)"],
    ["video-two-stage-hires", "lengthMode", "set", "ComfyUI template video_ltx2_5_t2v.json / video_ltx2_5_i2v.json (Duration 5, Frame Rate 24 = set seconds); Auto = https://docs.ltx.io/open-source-model/getting-started/overview (\"Auto duration\") + https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor — built from the node docs, no official LTX workflow wires it"],
    ["video-two-stage-hires", "minSeconds", 1.0, "https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor min_seconds (default 1.0, 0.5-120); ltx-pipelines duration_predictor.py \"the defaults are 1s and 20s\""],
    ["video-two-stage-hires", "maxSeconds", 20.0, "https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py LTXVDurationPredictor max_seconds (default 20.0, 0.5-120)"],
    ["video-two-stage-hires", "negativePrompt", "", "https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json node 5509 (empty)"],
    ["video-two-stage-hires", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
    ["video-two-stage-hires", "steps", 30, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Sampling\": Full Model) 20-50; default 30 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py LTX_2_4_PARAMS"],
    ["video-two-stage-hires", "videoCfg", 3.0, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Sampling\": Full Model) CFG 2.0-5.0, recommended 3.0-3.5; default 3.0 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py"],
    ["video-two-stage-hires", "stgScale", 1.0, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Guidance Parameters\") stg_scale 0.5-1.5, 0 = off; default 1.0 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py"],
    ["video-two-stage-hires", "cfgRescale", 0.7, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Guidance Parameters\") rescale_scale ~0.7; default 0.7 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py"],
    ["video-two-stage-hires", "modalityScale", 3.0, "https://docs.ltx.io/open-source-model/integration-tools/pytorch-api (\"Guidance Parameters\") modality_scale 1.0-3.0; default 3.0 = https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py"],
    ["video-union-control", "modelBuild", "bf16", "https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility (\"Standard ComfyUI model files (BF16)\" = the reference stack; \"Lower-VRAM ComfyUI configuration\" = the three INT8/conv files together)"],
    ["video-union-control", "enhancePrompt", false, "LTX-2.5_ICLoRA_Union_Control_Distilled.json Input Parameters (5014) \"enhance positive prompt\" = off (switch 5556)"],
    ["video-union-control", "controlType", "depth", "https://docs.ltx.io/open-source-model/feature-guides/structural-control/union-control (\"Depth (Video Depth Anything) is wired by default\"; Canny 4991 92/200, DWPose 4986)"],
    ["video-union-control", "imageStrength", 1.0, "LTX-2.5_ICLoRA_Union_Control_Distilled.json Preprocess node 3159 LTXVImgToVideoInplace (strength 1.0)"],
    ["video-union-control", "loraStrength", 1.0, "https://docs.ltx.io/open-source-model/feature-guides/structural-control/union-control (IC-LoRA strength: \"loads at strength 1.0 ... 0.5-0.8 produces a softer guide\"); LTX-2.5_ICLoRA_Union_Control_Distilled.json node 5607 (LoRA strength 1)"],
    ["video-union-control", "guideStrength", 1.0, "LTX-2.5_ICLoRA_Union_Control_Distilled.json Preprocess node 5012 LTXAddVideoICLoRAGuide (strength 1)"],
    ["video-union-control", "negativePrompt", "", "LTX-2.5_ICLoRA_Union_Control_Distilled.json node 5509 \"Prompt (negative)\" = empty"],
    ["video-union-control", "cfg", 1, "https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: \"CFG 1 for both video and audio\")"],
];
