import { describe, it, expect } from 'vitest';
import { rankModels, type KeyName } from '../lib/capability-map';
import { CAPABILITY_MAP } from '../lib/capability-map.data';
import { VIDEO_PROVIDERS } from '../lib/ai/video-router';

// t_34ad99f9 — Klotho run 1, holes #9/#16/#17: the AD's engine list (capability map)
// said "LTX-2.5 local t2v/i2v" and "two-stage hi-res" were READY for text-to-video,
// but /api/capabilities only declared image-to-video for comfyui-ltx, so the shot
// maker (which reads /api/capabilities) couldn't route text-to-video to the rented
// GPU. These tests pin down that the two lists agree, and that an 8 s shot — the
// AD's own probe length — fits in one clip on both LTX recipes.

const keys = (...k: KeyName[]) => new Set<KeyName>(k);

describe('comfyui-ltx text-to-video capability (bridge <-> capability map agreement)', () => {
    it('video-router.ts declares text-to-video for comfyui-ltx (the bridge path the app actually executes)', () => {
        expect(VIDEO_PROVIDERS['comfyui-ltx'].capabilities).toContain('text-to-video');
        expect(VIDEO_PROVIDERS['comfyui-ltx'].capabilities).toContain('image-to-video');
    });

    it('the capability map lists comfyui models for text-to-video, matching the router', () => {
        const comfyT2vModels = CAPABILITY_MAP
            .filter(m => m.manifestId === 'comfyui' && m.jobs.some(j => j.job === 'text-to-video'))
            .map(m => m.modelId);
        expect(comfyT2vModels).toContain('ltx-2.5-text-image-to-video-v2');
        expect(comfyT2vModels).toContain('ltx-2.5-two-stage-hires-v1');
    });

    it('an 8 s text-to-video shot fits in one clip on both LTX recipes (frames = round(8*24)+1 = 193, divisible-by-8 check holds)', () => {
        const ranked = rankModels(CAPABILITY_MAP, 'text-to-video', keys('comfyui'), 8);
        const byId = new Map(ranked.map(r => [r.model.modelId, r]));

        for (const id of ['ltx-2.5-text-image-to-video-v2', 'ltx-2.5-two-stage-hires-v1']) {
            const r = byId.get(id);
            expect(r, `expected ${id} to be in the ranked list`).toBeTruthy();
            expect(r!.unlocked).toBe(true);
            expect(r!.fit).not.toBeNull();
            expect(['fits', 'rounds']).toContain(r!.fit!.kind); // makesThisLength in ad-muybridge-tools.ts
        }

        // 8 s * 24 fps + 1 = 193 frames; 193 - 1 = 192, divisible by 8 (recipe constraint).
        expect(Math.round(8 * 24) + 1).toBe(193);
        expect((193 - 1) % 8).toBe(0);
    });

    it('a text-to-video shot longer than maxSec (10 s) is reported as needing a split, never silently cut', () => {
        const ranked = rankModels(CAPABILITY_MAP, 'text-to-video', keys('comfyui'), 25);
        const r = ranked.find(x => x.model.modelId === 'ltx-2.5-text-image-to-video-v2');
        expect(r?.fit?.kind).toBe('split');
    });
});
