import { describe, it, expect } from 'vitest';
import { CAPABILITY_MAP } from '../lib/capability-map.data';
import { modelsForJob, rankModels, JOB_LABEL, TOOL_NAME, type Job, type KeyName } from '../lib/capability-map';
import { getProviderById } from '../lib/studio-bridge/registry';
import { FAL_FLUX_3_MAX_MANIFEST } from '../lib/studio-bridge/manifests/fal-flux-3-max';
import { FAL_FLUX3_MANIFEST } from '../lib/studio-bridge/manifests/fal-flux3';

// Card KF-B (bridgedev): the capability map learns the `keyframes` job for FLUX 3
// Max + FLUX 3, the FLUX 3 Max durations list is fixed to every whole second 5..20,
// and Kling 3.0 Pro reaches the shot menus. The map is GENERATED from
// ~/StoryTown/research/capability-map/*.json — these assertions are the guard that
// the research entry actually reached it.

const keys = (...k: KeyName[]) => new Set<KeyName>(k);

describe('capability map: the `keyframes` job (card KF-B)', () => {
    it("the job vocabulary has a Keyframes label", () => {
        expect(JOB_LABEL['keyframes' as Job]).toBe('Keyframes');
    });

    // KF-3b (owner wording 2026-10-22): the shot card foot + Properties head read
    // `TOOL_NAME[seg.job] ?? JOB_LABEL[seg.job]` — the tool name must be "Keyframes to Video".
    it("the card foot reads 'Keyframes to Video' (TOOL_NAME, not the film word)", () => {
        expect(TOOL_NAME['keyframes' as Job]).toBe('Keyframes to Video');
    });

    it('FLUX 3 Max exposes a keyframes job with the full 5..20 window', () => {
        const hit = modelsForJob(CAPABILITY_MAP, 'keyframes' as Job)
            .find(x => x.model.name === 'FLUX 3 Max');
        expect(hit, 'FLUX 3 Max has no keyframes job').toBeTruthy();
        const spec = hit!.spec;
        expect(spec.inputs.filter(i => i.startsWith('image')).length).toBeGreaterThanOrEqual(3);
        expect(spec.minSec).toBe(5);
        expect(spec.maxSec).toBe(20);
        // Every whole second 5..20 is legal (docs DurationEnum).
        expect(spec.durationsSec).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    });

    it('FLUX 3 exposes a keyframes job too (its own keyframes-to-video endpoint)', () => {
        const hit = modelsForJob(CAPABILITY_MAP, 'keyframes' as Job)
            .find(x => x.model.manifestId === 'fal-flux3');
        expect(hit, 'FLUX 3 has no keyframes job').toBeTruthy();
        expect(hit!.spec.minSec).toBe(5);
        expect(hit!.spec.maxSec).toBe(20);
    });

    it('keyframes is offered for a fal key', () => {
        const names = rankModels(CAPABILITY_MAP, 'keyframes' as Job, keys('fal')).map(r => r.model.name);
        expect(names).toContain('FLUX 3 Max');
    });
});

describe('FLUX 3 Max durations (card KF-B item 3)', () => {
    it('the manifest descriptor lists every whole second 5..20', () => {
        const d = FAL_FLUX_3_MAX_MANIFEST.videoControls!.durationsSec as number[];
        expect(d).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
        // The old bug: 11/13/14/16-19 were hidden.
        for (const n of [11, 13, 14, 16, 17, 18, 19]) expect(d).toContain(n);
    });
});

describe('FLUX 3 keyframes-to-video endpoint (card KF-B item 2)', () => {
    it('the FLUX 3 manifest advertises keyframed-multi and routes real keyframes', () => {
        expect(FAL_FLUX3_MANIFEST.capabilities).toContain('keyframed-multi');
        const out = FAL_FLUX3_MANIFEST.requestTransformer({
            type: 'video',
            capability: 'keyframed-multi',
            prompt: 'panda',
            keyframes: [
                { image_url: 'https://x/1.png', frame_index: 0 },
                { image_url: 'https://x/2.png', frame_index: 60 },
                { image_url: 'https://x/3.png', frame_index: 120 },
            ],
            duration: 5,
        } as never);
        expect(out.url).toContain('/keyframes-to-video');
        expect((out.body as { keyframes: unknown[] }).keyframes).toHaveLength(3);
    });
});

describe('Kling 3.0 Pro reaches the shot menus (card KF-B item 4)', () => {
    it('the capability map carries a Kling 3.0 Pro entry', () => {
        const entry = CAPABILITY_MAP.find(m => m.manifestId === 'fal-kling-v3');
        expect(entry, 'no fal-kling-v3 entry in the map').toBeTruthy();
        expect(entry!.name).toBe('Kling 3.0 Pro');
        expect(entry!.keyNeeded).toBe('fal');
        // Identity by id: the bridge registry must have the manifest, with a model id match.
        const manifest = getProviderById('fal-kling-v3');
        expect(manifest, 'no bridge manifest for fal-kling-v3').toBeTruthy();
        expect(manifest!.models.map(m => m.id)).toContain(entry!.modelId);
        expect(entry!.sources.length).toBeGreaterThan(0);
    });

    it('Kling 3.0 Pro shows for text-to-video / image-to-video with a fal key', () => {
        const t2v = rankModels(CAPABILITY_MAP, 'text-to-video', keys('fal')).map(r => r.model.name);
        expect(t2v).toContain('Kling 3.0 Pro');
        const i2v = rankModels(CAPABILITY_MAP, 'image-to-video', keys('fal')).map(r => r.model.name);
        expect(i2v).toContain('Kling 3.0 Pro');
    });
});
