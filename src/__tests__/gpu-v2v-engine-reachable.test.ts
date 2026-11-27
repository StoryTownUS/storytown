// @vitest-environment jsdom
/* GPU TEST 2026-11-14 (owner, live on the A100): "Union Control, Motion Track, Reimagine can't be reached — fix it
   and lock it so it never comes back". A shot holding a SOURCE VIDEO sat in Text to Video (its engine can't take a
   video), and setVideoEngine refused every engine that CAN take it ("That engine can't make a text to video shot"),
   because it only listed the current mode's engines. Both orders deadlocked (plug first / pick first).
   Lock: picking a GPU video-to-video engine on a shot that holds a source video puts the shot on that engine AND in
   Video to Video (the same write as the Properties "Models that can…" row), read back. A shot WITHOUT the input gets the
   same move as the Model menu and is TOLD it still needs a source video (never a silent switch). */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/lib/capability-keys', () => ({ userKeySet: () => new Set(['fal']) }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'f-key', comfyUrl: 'https://pod.example', comfyActive: 'cloud' }) }));
vi.mock('@/lib/studio-bridge/browser-truth', async (orig) => ({ ...(await orig<object>()), browserTruthContextNow: async () => ({ gpuReachable: true }) }));

import { pickShotEngine } from '@/lib/assistant-director/ad-muybridge-tools';
import { registerMuybridgeReader, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { useSegments } from '@/stores/segment-store';
import type { Segment } from '@/lib/segments';

const UNION = 'LTX-2.5 local Union Control';

const seg = (over: Partial<Segment>): Segment => ({
    id: 'seg-F', trackId: 'V1', start: 0, duration: 2, job: 'text-to-video', prompt: 'the same dog running on a moonlit cloud',
    modelPick: 'comfyui|ltx-2.5-t2v-single-stage-distilled', ...over,
} as Segment);

beforeEach(() => {
    const snap: TimelineSnapshot = {
        shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [], clips: [], segments: [], pictures: [],
        drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0,
    };
    registerMuybridgeReader(() => ({ ...snap, segments: useSegments.getState().segments as never }));
});
afterEach(() => { registerMuybridgeReader(null); useSegments.setState({ segments: [] } as never); });

describe('GPU v2v engines are reachable from a text shot that holds a source video', () => {
    it('Union Control on a shot with a source video → engine + Video to Video, read back', async () => {
        useSegments.setState({ segments: [seg({ inputVideoKey: 'video:shotB' })] } as never);
        const r = await pickShotEngine('seg-F', UNION);
        expect(r.ok, r.message).toBe(true);
        const back = useSegments.getState().segments[0];
        expect(back.job).toBe('video-to-video');
        expect(back.modelPick).toMatch(/ltx-union-control/);
    });

    it('the same pick WITHOUT a source video: same move as the Model menu, and it SAYS it is made from a clip', async () => {
        useSegments.setState({ segments: [seg({})] } as never);
        const r = await pickShotEngine('seg-F', UNION);
        expect(r.ok, r.message).toBe(true);
        expect(useSegments.getState().segments[0].job).toBe('video-to-video');
        expect(r.message).toMatch(/made from a CLIP/);
    });

    it('a text-only engine name on a text shot is untouched by the new path', async () => {
        useSegments.setState({ segments: [seg({ modelPick: undefined })] } as never);
        const r = await pickShotEngine('seg-F', 'LTX-2.5 local t2v/i2v');
        expect(useSegments.getState().segments[0].job).toBe('text-to-video');
        expect(r.message).not.toMatch(/Video to Video/);
    });
});

describe('listing engines for a shot by an ASKED job (the AD looped on its own text list)', () => {
    it('segmentId + job video-to-video lists Union Control', async () => {
        const { getADTool } = await import('@/lib/assistant-director/ad-tools');
        useSegments.setState({ segments: [seg({})] } as never);
        const tool = getADTool('listVideoEngines') ?? getADTool('listShotEngines');
        expect(tool).toBeTruthy();
        const r = await tool!.run({ segmentId: 'seg-F', job: 'video-to-video' });
        expect(r.message).toMatch(/Union Control/);
    });
});

describe('Union Control + Reimagine are GPU clip tools on the proven runner', async () => {
    const { LTX_GPU_TOOLS, gpuToolInputs, gpuToolMakes } = await import('@/lib/ltx-gpu-tools');
    const { CLIP_TOOLS } = await import('@/lib/clip-tools');
    it('both rows exist, are ready, and show in the clip menu', () => {
        for (const id of ['union-control', 'gpu-reimagine'] as const) {
            expect(LTX_GPU_TOOLS[id]?.ready).toBe(true);
            expect(CLIP_TOOLS.find((t) => t.id === id)?.wired).toBe(true);
        }
    });
    it('the recipes are the shipped v2 graphs; Union Control feeds the clip as control_video', () => {
        expect(LTX_GPU_TOOLS['union-control']!.recipe).toBe('ltx-union-control-v2');
        expect(LTX_GPU_TOOLS['union-control']!.sourceRole).toBe('control_video');
        expect(LTX_GPU_TOOLS['gpu-reimagine']!.recipe).toBe('ltx-reimagine-combined-v2');
    });
    it('the director\'s words are the prompt; Reimagine = the official Union graph (no Motion-Track LoRA, no dead roles)', () => {
        const u = gpuToolInputs(LTX_GPU_TOOLS['union-control']!, { width: 2592, height: 1088 }, { words: 'a moonlit cloud' });
        expect(u.prompt).toBe('a moonlit cloud');
        const r = gpuToolInputs(LTX_GPU_TOOLS['gpu-reimagine']!, { width: 2592, height: 1088 }, { words: 'a fox' });
        expect(r.prompt).toBe('a fox');
        expect(r).not.toHaveProperty('motion_tracks'); // maker-recipes 2026-11-14: the Motion-Track LoRA + its guide are gone
        expect(LTX_GPU_TOOLS['gpu-reimagine']!.attention).toBeUndefined();
    });
    it('the size said before the run = what the recipe really makes (stage 1 = shorter side 544, /64; stage 2 = 2×)', () => {
        const m = gpuToolMakes(LTX_GPU_TOOLS['union-control']!, { width: 2592, height: 1088, seconds: 2 });
        // the owner's A100 (2026-11-14): 2592×1088 in → 1280×512 out = stage 1 only (stage 2 was missing). Now the official:
        // depth (default) caps the control picture at 960 → stage 1 960×384 → 1920×768; canny/pose → 1216×512 → 2432×1024.
        expect([m.width, m.height]).toEqual([1920, 768]);
        const c = gpuToolMakes(LTX_GPU_TOOLS['union-control']!, { width: 2592, height: 1088 }, { controlType: 'canny' });
        expect([c.width, c.height]).toEqual([2432, 1024]);
    });
});

describe('Sound Effects reads a small proxy of the clip, never the full 2.5K', async () => {
    const { LTX_GPU_TOOLS, gpuToolInputs } = await import('@/lib/ltx-gpu-tools');
    const fs = await import('node:fs');
    it('a 2592×1088 clip is loaded at 544 short side (the Foley card\'s 960×544 training size); the manifest maps the roles to VHS custom size', () => {
        const i = gpuToolInputs(LTX_GPU_TOOLS.foley!, { width: 2592, height: 1088 }, { words: 'paws on clouds', seconds: 6 });
        expect(i.load_height).toBe(544);
        expect(i.load_width).toBeLessThanOrEqual(1312);
        expect(i.load_width).toBeGreaterThanOrEqual(1280);
        const man = JSON.parse(fs.readFileSync('workflows/ltx-foley/manifest.json', 'utf8'));
        const roles = Object.fromEntries(man.inputs.map((x: { role: string; fieldName: string }) => [x.role, x.fieldName]));
        expect(roles).toMatchObject({ load_width: 'custom_width', load_height: 'custom_height' });
    });
});
