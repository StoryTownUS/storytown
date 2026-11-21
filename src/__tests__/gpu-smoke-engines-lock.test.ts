// @vitest-environment jsdom
/* LOCK (live GPU test 2026-11-15, T1 / R2c / R1 / R1d — ~/StoryTown/handoffs/gpu-smoke-2026-11-15.md):
   - the engine once named "LTX-2.5 22B Distilled · Single-Stage · your GPU" ran LTX's TWO-STAGE template (latent x2
     upsampler, 2560×1088 like Two-Stage Hi-Res) → it is named for what it runs; the real single-stage drafts
     (workflows/text-image-to-video-draft, image-to-video-draft, 960×544 default) are engines "LTX 2.5 Draft · your GPU";
   - "our cloud GPU" / "the GPU I rented" = the your-GPU engines, never ltx-direct (LTX's paid online service). */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/capability-keys', () => ({ userKeySet: () => new Set(['fal', 'ltx']) }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'f-key', ltxKey: 'l-key', comfyUrl: 'https://pod.example', comfyActive: 'cloud' }) }));
vi.mock('@/lib/studio-bridge/browser-truth', async (orig) => ({ ...(await orig<object>()), browserTruthContextNow: async () => ({ gpuReachable: true }) }));
import fs from 'node:fs';
import { rankModels, truthContextOf, plainModelName, type Job } from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/menu-models';
import { matchVideoRows, videoCell } from '@/components/vpb/ltx/video-cell';

const ctx = { ...truthContextOf(new Set(['fal', 'ltx', 'comfyui']) as never), gpuReachable: true };
const idOf = (r?: { model: { manifestId: string; modelId: string } }) => (r ? `${r.model.manifestId}|${r.model.modelId}` : undefined);
const nameOf = (id: string) => plainModelName(CAPABILITY_MAP.find((m) => `${m.manifestId}|${m.modelId}` === id)!);
const graph = (dir: string) => JSON.parse(fs.readFileSync(`workflows/${dir}/workflow.json`, 'utf8')) as Record<string, { class_type?: string }>;
const upsamplers = (dir: string) => Object.values(graph(dir)).filter((n) => n.class_type === 'LTXVLatentUpsampler').length;

describe('T1 — each LTX GPU engine is named for the graph it runs', () => {
    it('the template rows run the two-stage graph → "Two-Stage Template", never "Single-Stage"', () => {
        expect(upsamplers('text-image-to-video')).toBe(1);
        expect(upsamplers('image-to-video')).toBe(1);
        expect(nameOf('comfyui|ltx-2.5-text-image-to-video-v2')).toBe('LTX-2.5 22B Distilled · Two-Stage Template · your GPU');
        expect(nameOf('comfyui|ltx-2.5-i2v-single-stage-distilled')).toBe('LTX-2.5 22B Distilled · Two-Stage Template · picture only · your GPU');
        for (const m of CAPABILITY_MAP) if (m.manifestId === 'comfyui') expect(plainModelName(m), m.modelId).not.toMatch(/Single-Stage/);
    });
    it('the drafts are single stage (no upsampler, 960×544 default); the text-or-picture draft is pickable: "LTX 2.5 Draft · your GPU"', async () => {
        for (const d of ['text-image-to-video-draft', 'image-to-video-draft']) {
            expect(upsamplers(d)).toBe(0);
            const w = graph(d)['5514:3059'] as { inputs?: { width?: number; height?: number } };
            expect([w.inputs?.width, w.inputs?.height]).toEqual([960, 544]);
        }
        expect(nameOf('comfyui|ltx-2.5-text-image-to-video-v2-draft')).toBe('LTX 2.5 Draft · your GPU');
        // ONE draft engine for both jobs (the draft file's use_image switch); image-to-video-draft stays a recipe only — a 2nd row
        // pushed the AD's video shelf / image-to-video engine list over their fold limits.
        expect(CAPABILITY_MAP.some((m) => m.modelId === 'ltx-2.5-i2v-single-stage-distilled-draft')).toBe(false);
        for (const job of ['text-to-video', 'image-to-video'] as Job[]) {
            expect(matchVideoRows(rankModels(CAPABILITY_MAP, job, ctx), 'LTX 2.5 Draft').map(idOf)).toEqual(['comfyui|ltx-2.5-text-image-to-video-v2-draft']);
        }
        const cell = await videoCell({ job: 'text-to-video', want: 'comfyui|ltx-2.5-text-image-to-video-v2-draft', seconds: 5, resolution: '960×544' }, { ctx: ctx as never });
        expect('error' in cell ? cell.error : cell.words).toBe('LTX 2.5 Draft · your GPU');
        if (!('error' in cell)) expect(cell.sizeText).toBe('960×544'); // single stage: made at the size sent
    });
});

describe('R1 — "our cloud GPU" / "the GPU I rented" = the your-GPU engines, never LTX\'s paid online service', () => {
    const t2v = () => rankModels(CAPABILITY_MAP, 'text-to-video', ctx);
    it.each(['our cloud GPU', 'the GPU I rented', 'LTX on our cloud GPU', 'LTX 2.5 on the GPU I rented', 'LTX on my GPU', 'cloud GPU'])('"%s" → only your-GPU rows', (w) => {
        const hits = matchVideoRows(t2v(), w).map(idOf);
        expect(hits.length).toBeGreaterThan(0);
        for (const h of hits) expect(h).toMatch(/^comfyui\|/);
    });
    it('a GPU engine named with the GPU words lands on that one row; plain "LTX" still means LTX\'s own service', () => {
        expect(matchVideoRows(t2v(), 'LTX 2.5 Draft on our cloud GPU').map(idOf)).toEqual(['comfyui|ltx-2.5-text-image-to-video-v2-draft']);
        expect(matchVideoRows(t2v(), 'LTX-2.5 22B Distilled · Two-Stage on the GPU I rented').map(idOf)).toEqual(['comfyui|ltx-2.5-two-stage-hires-v1']);
        for (const h of matchVideoRows(t2v(), 'LTX').map(idOf)) expect(h).toMatch(/^ltx-direct\|/);
    });
});
