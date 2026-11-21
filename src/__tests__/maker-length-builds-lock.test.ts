/* MAKER LENGTH + BUILDS lock (job maker-length-builds, 2026-11-15; owner rule handoffs/OWNER-RULE-maker-recipes.md):
   (a) AUTO DURATION is wired as the core node documents it (LTXVDurationPredictor ← ModelPatchLoader duration head,
       frame_rate = the recipe's fps, min/max = settings) behind a lazy switch whose default = the template's "set
       seconds" (Duration 5 @ 24 fps); the take's record + the AD's read-back show the PREDICTED seconds and the actual
       8n+1 length, read from the PreviewAnys that ran;
   (b) EXTEND frames = old + window − overlap = old + 8·ceil(N/8), on the 8n+1 grid — proven against LTXVExtendSampler's
       own latent arithmetic (easy_samplers.py), and the graph computes the same numbers;
   (c) the DEV build: its own sampler (LTXVScheduler steps, MultimodalGuider CFG/STG) at the documented ranges (docs
       pytorch-api "Sampling": Full Model steps 20–50, CFG 2.0–5.0) and the distilled LoRA on stage 2;
   (d) every LTX model file any recipe (graph or model-build option) names is in gpu-pod/ltx-package.tsv;
   (e) the AD's skill text carries LTX's prompt structure rules (docs usage-guides/prompting-guide). */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { extendFrames, ltxFramesFor, lengthOf, type MakerSetting } from '@/lib/maker-settings';
import { madeWithFromHistory, madeWithRows, madeWithLine, takeWordsOf, LENGTH_RAN } from '@/lib/maker-readback';
import { getADSkill } from '@/lib/assistant-director/ad-skills';
import { gpuTool, gpuToolMakes } from '@/lib/ltx-gpu-tools';

type Node = { class_type: string; inputs: Record<string, unknown> };
type Graph = Record<string, Node>;
type Manifest = { id: string; settings?: MakerSetting[]; lengthNodes?: { seconds?: string; frames?: string }; source?: string };
const read = (p: string) => readFileSync(p, 'utf8');
const load = (d: string) => ({ g: JSON.parse(read(`workflows/${d}/workflow.json`)) as Graph, m: JSON.parse(read(`workflows/${d}/manifest.json`)) as Manifest });
const link = (v: unknown) => (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' ? v as [string, number] : null);
const setting = (m: Manifest, key: string) => m.settings!.find((s) => s.key === key)!;

const AUTO = ['text-image-to-video', 'image-to-video', 'video-two-stage-hires', 'text-image-to-video-draft', 'image-to-video-draft'];
const DEV = ['text-image-to-video', 'image-to-video', 'video-two-stage-hires'];
const HEAD = 'ltx-2.5-duration-head-bf16.safetensors';
const DOCS_AUTO_LINE = 'the model interprets the event or motion described in the prompt and predicts the appropriate clip duration before diffusion starts';

describe('(a) Auto duration: wired as the core node documents it, default = the template\'s set seconds', () => {
    for (const d of AUTO) {
        it(`${d}: predictor ← duration head, frames switch, read-back PreviewAnys, setting at the maker default`, () => {
            const { g, m } = load(d);
            const pred = Object.entries(g).find(([, n]) => n.class_type === 'LTXVDurationPredictor');
            expect(pred, `${d} has no LTXVDurationPredictor`).toBeTruthy();
            const [pid, p] = pred!;
            const head = g[link(p.inputs.duration_head)![0]];
            expect(head.class_type).toBe('ModelPatchLoader');
            expect(head.inputs.name).toBe(HEAD);
            const fps = link(p.inputs.frame_rate)!;
            expect(link(g['5014:5017'].inputs.value)![0], 'frame_rate = the recipe fps').toBe('5511');
            expect(fps[0]).toBe('5014:5017');
            // the frame count the latents use = the switch: Auto → predictor num_frames, Set → the template's own math
            const frames = g[link(g['5014:4988'].inputs.value)![0]];
            expect(frames.class_type).toBe('ComfySwitchNode');
            expect(link(frames.inputs.on_true)).toEqual([pid, 0]);
            expect(g[link(frames.inputs.on_false)![0]].inputs.expression).toBe('1 + floor(a*b/8)*8');
            const sw = link(frames.inputs.switch)![0];
            expect(g[sw].inputs.value, 'the graph runs set seconds by default').toBe(false);
            // read-back: seconds (predicted on Auto) + frames, both PreviewAny on what ran
            const secs = g[m.lengthNodes!.seconds!], fr = g[m.lengthNodes!.frames!];
            expect(secs.class_type).toBe('PreviewAny');
            expect(fr.class_type).toBe('PreviewAny');
            const secSw = g[link(secs.inputs.source)![0]];
            expect(link(secSw.inputs.on_true)).toEqual([pid, 1]); // the predictor's seconds output
            expect(link(fr.inputs.source)).toEqual(link(g['5014:4988'].inputs.value));
            // the setting: maker default = set seconds (template Duration 5 @ 24), Auto writes the switch, the docs' line in its note
            const len = setting(m, 'lengthMode');
            expect(len.makerDefault).toBe('set');
            expect(len.options!.map((o) => o.value)).toEqual(['set', 'auto']);
            expect(len.options!.find((o) => o.value === 'auto')!.writes).toEqual([{ nodeId: sw, fieldName: 'value', value: true }]);
            expect(len.note).toContain(DOCS_AUTO_LINE);
            expect(len.doc).toMatch(/video_ltx2_5_t2v\.json[\s\S]*Duration 5, Frame Rate 24/);
            expect(len.doc).toMatch(/built from the node docs/);
            for (const [k, v] of [['minSeconds', 1], ['maxSeconds', 20]] as const) {
                const s = setting(m, k);
                expect(s.makerDefault).toBe(v);
                expect(s.onlyWhen).toEqual({ key: 'lengthMode', value: 'auto' });
                expect(link(p.inputs[k === 'minSeconds' ? 'min_seconds' : 'max_seconds'])![0]).toBe(s.targets![0].nodeId);
            }
            expect(g['5512'].inputs.value).toBe(5);
            expect(setting(m, 'fps').makerDefault).toBe(24);
        });
    }

    it('the take\'s record and the AD read-back say the PREDICTED seconds and the actual 8n+1 length, from what ran', () => {
        const { g, m } = load('text-image-to-video');
        const ran = structuredClone(g);
        ran.S_lengthAuto.inputs.value = true;
        const entry = { prompt: [0, 'p', ran], outputs: { L_secondsOut: { text: ['6.31'] }, L_framesOut: { text: ['153'] }, 5544: { text: ['the words'] } } };
        const mw = madeWithFromHistory(m as never, entry);
        expect(mw.length).toEqual({ auto: true, seconds: 6.31, frames: 153, fps: 24 });
        const rows = madeWithRows(mw, { typed: 'x', sent: 'x', rewrites: [] });
        expect(rows[LENGTH_RAN]).toBe('Auto — LTX picked 6.31 s · actual: 6.38 s (153 frames)');
        expect(takeWordsOf(rows).length).toBe(rows[LENGTH_RAN]);
        expect(madeWithLine(mw)).toContain('length: Auto — LTX picked 6.31 s · actual: 6.38 s (153 frames)');
        // Set seconds (the default): the set value + the actual 8n+1 length, never hidden
        const set = madeWithFromHistory(m as never, { prompt: [0, 'p', g], outputs: { L_secondsOut: { text: ['5'] }, L_framesOut: { text: ['121'] } } });
        expect(madeWithRows(set, { typed: '', sent: '', rewrites: [] })[LENGTH_RAN]).toBe('Set 5 s · actual: 5.04 s (121 frames)');
        expect(lengthOf(m as never, {})).toBeUndefined(); // nothing reported → no length invented
    });

    it('the app\'s 8n+1 rule = the template\'s node 5561 (5 s @ 24 → 121 frames = 5.04 s)', () => {
        expect(ltxFramesFor(5, 24)).toBe(121);
        expect(ltxFramesFor(4, 24)).toBe(97);
        expect(ltxFramesFor(10, 25)).toBe(249);
    });
});

/** LTXVExtendSampler.sample (ComfyUI-LTXVideo easy_samplers.py), in latent frames: overlap = frame_overlap // 8; the new
 *  latent = EmptyLTXVLatentVideo(overlap*8 + N) → ((len − 1) // 8) + 1 frames, its first dropped, then
 *  LinearOverlapLatentTransition(old, new, overlap − 1) → T_old + T_new − (overlap − 1). Pixels = 8·(T − 1) + 1. */
function nodeExtendPixels(oldFrames: number, n: number, frameOverlap: number): number {
    const tIn = (oldFrames - 1) / 8 + 1;
    const ov = Math.floor(frameOverlap / 8);
    const tNew = Math.floor((ov * 8 + n - 1) / 8) + 1 - 1;
    const tOut = tIn + tNew - (ov - 1);
    return 8 * (tOut - 1) + 1;
}

describe('(b) Extend: frames = old + window − overlap, on the 8n+1 grid', () => {
    it('extendFrames = the node\'s own latent arithmetic, for every overlap and length', () => {
        for (const old of [9, 49, 121, 241]) for (const ov of [16, 24, 32, 64, 128]) for (const sec of [0.5, 1, 3.33, 5, 10.2]) for (const fps of [24, 25, 30]) {
            const f = extendFrames(old, sec, fps, ov);
            expect(f.window, 'window = overlap + new').toBe(ov + f.added);
            expect(f.total, 'total = old + window − overlap').toBe(f.old + f.window - ov);
            expect((f.total - 1) % 8, 'on the 8n+1 grid').toBe(0);
            expect(f.total, `node math old ${old} ov ${ov} ${sec}s@${fps}`).toBe(nodeExtendPixels(f.old, f.added, ov));
        }
        expect(extendFrames(121, 3.33, 24, 16)).toEqual({ old: 121, added: 80, window: 96, total: 201 }); // node default 80 new frames
        expect(extendFrames(124, 1, 24).old).toBe(121); // a clip off the grid is trimmed to 1 + 8k first
    });

    it('the graph computes those numbers and the app says them before the run', () => {
        const { g, m } = load('ltx-extend');
        expect(m.source).toMatchObject({ basis: 'node-docs', note: 'built from node docs — no official LTX example' });
        const ext = Object.values(g).find((n) => n.class_type === 'LTXVExtendSampler')!;
        expect(g[link(ext.inputs.num_new_frames)![0]].inputs.expression).toBe('8 * ceil(a * b / 8)');
        expect(g[link(ext.inputs.frame_overlap)![0]].inputs.value).toBe(16);
        expect(ext.inputs.strength).toBe(0.5);
        expect(g[link(ext.inputs.guider)![0]].class_type).toBe('STGGuiderAdvanced');
        expect(g.X_n.inputs.expression).toBe('1 + floor((a - 1) / 8) * 8');
        expect(g[link(g[m.lengthNodes!.frames!].inputs.source)![0]].inputs.expression).toBe('a + b'); // read-back = old + new
        for (const [k, v] of [['extendSeconds', 3.33], ['frameOverlap', 16], ['overlapStrength', 0.5]] as const) expect(setting(m, k).makerDefault).toBe(v);
        const said = gpuToolMakes(gpuTool('extend')!, { width: 1280, height: 704, seconds: 121 / 24, frames: 121 }, { choices: { extendSeconds: 2 } });
        expect(said.seconds! * 24).toBeCloseTo(extendFrames(121, 2, 24).total); // 121 + 48 = 169 frames
        const long = load('ltx-long-shot');
        expect(long.m.source).toMatchObject({ basis: 'node-docs', note: 'built from node docs — no official LTX example' });
        const loop = Object.values(long.g).find((n) => n.class_type === 'LTXVLoopingSampler')!;
        expect([loop.inputs.temporal_tile_size, loop.inputs.temporal_overlap, loop.inputs.temporal_overlap_cond_strength, loop.inputs.adain_factor]).toEqual([80, 24, 0.5, 0]);
        expect(long.g[link(loop.inputs.optional_positive_conditionings)![0]].class_type).toBe('MultiPromptProvider');
    });
});

describe('(c) the Dev / full build: its own sampler at the documented ranges', () => {
    for (const d of DEV) {
        it(`${d}: steps 20–50 (30), CFG 2–5 (3.0), dev transformer + distilled LoRA on stage 2`, () => {
            const { g, m } = load(d);
            const mb = setting(m, 'modelBuild');
            const dev = mb.options!.find((o) => o.value === 'dev')!;
            expect(dev.writes!.some((w) => w.value === 'ltx-2.5-22b-dev-transformer-bf16.safetensors')).toBe(true);
            expect(dev.writes).toContainEqual({ nodeId: 'S_dev', fieldName: 'value', value: true });
            const steps = setting(m, 'steps'), cfg = setting(m, 'videoCfg');
            expect([steps.makerDefault, steps.min, steps.max]).toEqual([30, 20, 50]);
            expect([cfg.makerDefault, cfg.min, cfg.max]).toEqual([3, 2, 5]);
            expect(cfg.note).toMatch(/3\.0-3\.5/);
            for (const s of [steps, cfg, setting(m, 'stgScale'), setting(m, 'cfgRescale'), setting(m, 'modalityScale')]) expect(s.onlyWhen).toEqual({ key: 'modelBuild', value: 'dev' });
            expect(g[steps.targets![0].nodeId].class_type).toBe('LTXVScheduler');
            expect(g[cfg.targets![0].nodeId].class_type).toBe('GuiderParameters');
            expect(g.D_guider.class_type).toBe('MultimodalGuider');
            expect(g.D_lora.inputs).toMatchObject({ lora_name: 'ltx-2.5-22b-distilled-lora-450-bf16.safetensors', strength_model: 1 });
            const s1 = Object.values(g).find((n) => n.class_type === 'SamplerCustomAdvanced' && JSON.stringify(n.inputs.latent_image) === '["5514:4528",0]')!;
            expect(link(s1.inputs.guider)![0]).toBe('D_swG');
            expect(g.S_dev.inputs.value, 'the default run is the distilled build').toBe(false);
        });
    }
});

describe('(d) every LTX model file a recipe names is in the pod package', () => {
    it('graphs + model-build options ⊆ gpu-pod/ltx-package.tsv (the new dev / duration-head / adapter files included)', () => {
        const tsv = new Set(read('gpu-pod/ltx-package.tsv').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.split('\t')[3]?.trim()));
        for (const f of [HEAD, 'ltx-2.5-22b-dev-transformer-bf16.safetensors', 'ltx-2.5-22b-distilled-lora-450-bf16.safetensors',
            'ltx-2.3-22b-ic-lora-instant-shave-0.9.safetensors', 'ltx-2.3-22b-ic-lora-cross-eyed-0.9.safetensors']) expect(tsv.has(f), f).toBe(true);
        const missing: string[] = [];
        for (const d of readdirSync('workflows').filter((x) => !x.startsWith('_') && existsSync(`workflows/${x}/workflow.json`) && existsSync(`workflows/${x}/manifest.json`))) {
            const { g, m } = load(d);
            const files = [...Object.values(g).flatMap((n) => Object.values(n.inputs)), ...(m.settings ?? []).flatMap((s) => (s.options ?? []).flatMap((o) => (o.writes ?? []).map((w) => w.value)))]
                .filter((v): v is string => typeof v === 'string' && /^ltx-2\.[35]-.*\.safetensors$/.test(v));
            for (const f of new Set(files)) if (!tsv.has(f)) missing.push(`${d}: ${f}`);
        }
        expect(missing).toEqual([]);
    });
});

describe('(e) the AD writes LTX-style prompts for LTX engines (LTX\'s prompting guide in its skill text)', () => {
    it('ltx-prompts carries the structure rules; the video page sends the AD there for LTX', () => {
        const t = getADSkill('ltx-prompts')!.body;
        for (const must of [
            /The 6 elements/, /\*\*The shot\*\*/, /\*\*The scene\*\*/, /\*\*The action\*\*/, /\*\*The character\(s\)\*\*/, /\*\*The camera\*\*/, /\*\*The sound\*\*/,
            /One flowing paragraph, present tense/, /4–8 sentences/,
            /\*\*2–4 shots\*\*/, /\*\*name the cut\*\*/, /\*\*re-identify each subject\*\*/, /\*\*say the sound across the cut\*\*/,
            /Picture → video \(first frame\): ONE continuous take/, /"quotation marks"/,
            /\[Speaker\] is speaking \[Language\/Accent\], saying: "\[Dialogue\]"/,
            /\*\*on\*\* for a short or rough prompt/, /\*\*off\*\* when the prompt already\s+follows the structure/,
            /When it is\s+on, say so/, /Words sent to the model/,
        ]) expect(t, String(must)).toMatch(must);
        expect(getADSkill('video')!.body).toMatch(/An LTX engine[\s\S]{0,120}openSkill with name ltx-prompts/);
    });
});
