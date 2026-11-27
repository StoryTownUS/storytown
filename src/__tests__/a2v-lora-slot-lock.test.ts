/* A2V LoRA SLOT LOCK (owner 2026-11-19, Klotho orchestra LoRA; docs/ad/a2v-music-shot.md). The LTX-2.5 audio-to-video
   recipe (workflows/video-lipsync-ltx25) carries the Style LoRA slot of text/image-to-video (node 9500
   LoraLoaderModelOnly, roles style_lora + lora_strength) feeding BOTH stages; a Muybridge shot made from sound reaches
   it through the ONE A2V reader (a2vRecipeInputs) + the ONE Style LoRA mapping (comfyui buildRecipeInputs); the sound
   is uploaded, never sent as a raw URL. No GPU, no paid call: the graph that would be POSTed to /prompt is read here. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { WorkflowManifest } from '@/lib/ai/comfyui-loader';
import { submitWorkflowGraph } from '@/lib/ai/comfyui-run';
import { comfyUIManifest } from '@/lib/studio-bridge/manifests/comfyui';
import { lipsyncRecipeInputs } from '@/lib/ai/lipsync-router';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const DIR = join(process.cwd(), 'workflows/video-lipsync-ltx25');
const manifest = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8')) as WorkflowManifest;
const graph = () => JSON.parse(readFileSync(join(DIR, 'workflow.json'), 'utf8')) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
const loraRole = (r: string) => manifest.inputs.find((i) => i.role === r)!;

const realFetch = globalThis.fetch;
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);
let posted: Record<string, { class_type: string; inputs: Record<string, unknown> }> = {};
const uploads: string[] = [];
beforeEach(() => {
    posted = {}; uploads.length = 0;
    mockFetch.mockReset();
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.startsWith('data:')) return realFetch(url);
        if (url.endsWith('/queue')) return { ok: true, json: async () => ({ queue_running: [], queue_pending: [] }) };
        if (url.endsWith('/upload/image')) {
            const f = (init!.body as FormData).get('image') as File;
            uploads.push(f.name);
            return { ok: true, json: async () => ({ name: f.name }) };
        }
        if (url.endsWith('/prompt')) { posted = JSON.parse(init!.body as string).prompt; return { ok: true, json: async () => ({ prompt_id: 'p1' }) }; }
        throw new Error(`unexpected fetch ${url}`);
    });
});

const MUSIC = `data:audio/mpeg;base64,${Buffer.from('ID3 music').toString('base64')}`;
const FRAME = `data:image/png;base64,${Buffer.from('png').toString('base64')}`;
/** A Muybridge shot made from sound, as routeVideo hands it to the Studio Bridge (providerOptions = shotProviderOptions). */
const shot = (opts: Record<string, unknown> = {}) => ({
    type: 'video', capability: 'audio-to-video', prompt: 'the conductor lifts both arms, the horns answer',
    aspectRatio: '16:9', duration: 7.3, audioDurationSec: 7.3, audio: MUSIC, firstFrame: FRAME,
    providerOptions: { model: 'ltx-2.5-lipsync-v1', width: 1920, height: 1088, ...opts },
}) as unknown as GenerationRequest;
const inputsOf = (req: GenerationRequest) => (comfyUIManifest.requestTransformer(req).body as { __comfyInputs: Record<string, string | number | boolean> }).__comfyInputs;

describe('the A2V recipe has the Style LoRA slot (same pattern as text/image-to-video node 9500)', () => {
    it('declares style_lora (type lora) + lora_strength on ONE LoraLoaderModelOnly, blank at 0 by default', () => {
        const g = graph();
        expect(loraRole('style_lora')).toMatchObject({ type: 'lora', fieldName: 'lora_name', required: false });
        expect(loraRole('lora_strength')).toMatchObject({ fieldName: 'strength_model', nodeId: loraRole('style_lora').nodeId });
        const n = g[loraRole('style_lora').nodeId];
        expect(n.class_type).toBe('LoraLoaderModelOnly');
        expect(n.inputs).toMatchObject({ lora_name: 'lora_blank.safetensors', strength_model: 0 });
        expect(g[(n.inputs.model as [string])[0]].class_type).toBe('UNETLoader');
    });
    it('feeds BOTH stage guiders (the graph loads the model once) — nothing still reads the bare model', () => {
        const g = graph();
        const id = loraRole('style_lora').nodeId;
        const guiders = Object.entries(g).filter(([, n]) => n.class_type === 'CFGGuider');
        expect(guiders.length).toBe(2);
        for (const [, n] of guiders) expect(n.inputs.model).toEqual([id, 0]);
        const unet = (g[id].inputs.model as [string])[0];
        const readers = Object.entries(g).filter(([, n]) => Object.values(n.inputs).some((v) => Array.isArray(v) && v[0] === unet)).map(([k]) => k);
        expect(readers).toEqual([id]);
    });
    it('the maker-diff names the added node with its reason (official-map check stays green)', () => {
        const rows = (JSON.parse(readFileSync(join(DIR, 'maker-diff.json'), 'utf8')) as { differences: { nodeId: string; ours: string }[] }).differences;
        expect(rows.some((r) => r.nodeId === loraRole('style_lora').nodeId && r.ours === 'LoraLoaderModelOnly')).toBe(true);
    });
});

describe('a Muybridge shot from sound → the graph that would run', () => {
    it('styleLora set → that lora_name + strength in the slot; the music + first frame are uploaded; length on LTX\'s grid', async () => {
        const inputs = inputsOf(shot({ styleLora: 'storytown/train-abc-step2000.safetensors', styleLoraStrength: 0.9 }));
        await submitWorkflowGraph('http://box:8188', manifest, graph(), inputs);
        const slot = posted[loraRole('style_lora').nodeId].inputs;
        expect(slot.lora_name).toBe('storytown/train-abc-step2000.safetensors');
        expect(slot.strength_model).toBe(0.9);
        const audioNode = posted[loraRole('driving_audio').nodeId].inputs.audio as string;
        expect(audioNode).toMatch(/^storytown_driving_audio_\d+\.mp3$/);
        expect(uploads).toContain(audioNode);
        expect(posted[loraRole('source_image').nodeId].inputs.image).toMatch(/^storytown_source_image_\d+\.png$/);
        expect(posted[loraRole('prompt').nodeId].inputs.value).toBe('the conductor lifts both arms, the horns answer');
        expect(posted[loraRole('duration').nodeId].inputs.value).toBeCloseTo(177 / 24, 6); // 7.3 s → 177 frames (8n+1)
    });
    it('styleLora unset → the slot stays blank at 0 (no style)', async () => {
        await submitWorkflowGraph('http://box:8188', manifest, graph(), inputsOf(shot()));
        expect(posted[loraRole('style_lora').nodeId].inputs).toMatchObject({ lora_name: 'lora_blank.safetensors', strength_model: 0 });
    });
    it('ONE reader: the shot door and the lip-sync door map sound / picture / length the same way', () => {
        const a = inputsOf(shot());
        const b = lipsyncRecipeInputs({ audioUrl: MUSIC, imageUrl: FRAME, duration: 7.3 });
        for (const k of ['driving_audio', 'source_image', 'duration'] as const) expect(a[k]).toEqual(b[k]);
    });
    it('loud, before the GPU: no First frame / no sound → refused with plain words', () => {
        expect(() => inputsOf({ ...shot(), firstFrame: undefined } as GenerationRequest)).toThrow(/First frame.*Nothing was sent/);
        expect(() => inputsOf({ ...shot(), audio: undefined } as GenerationRequest)).toThrow(/needs the sound/);
    });
    it('the lip-sync door (no words) still runs: the prompt is optional, the graph keeps its own words', async () => {
        await submitWorkflowGraph('http://box:8188', manifest, graph(), lipsyncRecipeInputs({ audioUrl: MUSIC, imageUrl: FRAME, duration: 4 }));
        expect(String(posted[loraRole('prompt').nodeId].inputs.value)).toMatch(/speaking/);
    });
});
