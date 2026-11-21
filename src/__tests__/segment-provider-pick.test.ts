// "Make it" must never silently fall back to a paid engine when the shot has an explicit
// pick (Klotho run 1, 2026-10-18: comfyui pick never matched the bridge's comfyui-ltx id,
// so the AD's LTX pick rendered on Google Veo instead — twice, on the user's paid key).
import { describe, it, expect } from 'vitest';
import { resolveVideoProvider } from '@/components/vpb/ltx/segment-provider-pick';
import type { ClipToolAvailability, VideoProviderInfo } from '@/components/vpb/ltx/clip-ai';
import type { Segment } from '@/lib/segments';

const provider = (p: Partial<VideoProviderInfo> & { id: string }): VideoProviderInfo => ({
    name: p.id, desc: '', capabilities: ['text-to-video'], available: true, ...p,
});

const av = (providers: VideoProviderInfo[]): ClipToolAvailability => ({
    videoProviders: providers, video: new Set(), videoUpscale: false, lipsync: new Set(),
});

const seg = (p: Partial<Pick<Segment, 'modelPick' | 'job' | 'duration'>>): Pick<Segment, 'modelPick' | 'job' | 'duration'> => ({
    job: 'text-to-video', duration: 5, ...p,
});

describe('resolveVideoProvider (Make it never silently falls back to a paid engine)', () => {
    it('an explicit comfyui pick maps to the bridge\u2019s comfyui-ltx provider', () => {
        const availability = av([
            provider({ id: 'google-veo', available: true }),
            provider({ id: 'comfyui-ltx', available: true }),
        ]);
        const picked = resolveVideoProvider(availability, seg({ modelPick: 'comfyui|ltx-2.5-two-stage-hires-v1' }), 'text-to-video');
        expect(picked.id).toBe('comfyui-ltx');
    });

    it('an explicit pick that is not found/available throws loudly \u2014 no fallback to any other engine', () => {
        const availability = av([
            provider({ id: 'google-veo', available: true }),   // only a different (paid) engine is up
        ]);
        expect(() => resolveVideoProvider(availability, seg({ modelPick: 'comfyui|ltx-2.5-two-stage-hires-v1' }), 'text-to-video'))
            .toThrow(/isn.t available for text-to-video.*nothing was made/);
        // and it must NOT have silently returned the paid provider
        try {
            resolveVideoProvider(availability, seg({ modelPick: 'comfyui|ltx-2.5-two-stage-hires-v1' }), 'text-to-video');
        } catch {
            // expected
        }
    });

    it('no pick with preferredPick follows Properties\u2019 best-available even if a different engine is listed first', () => {
        const availability = av([
            provider({ id: 'google-veo', available: true }),
            provider({ id: 'comfyui-ltx', available: true }),
        ]);
        const picked = resolveVideoProvider(availability, seg({}), 'text-to-video', 'comfyui|ltx-2.5-two-stage-hires-v1');
        expect(picked.id).toBe('comfyui-ltx');
    });

    it('no pick and no named best-available → refuses (VIDEO-GRID: never "the first provider that can", unnamed)', () => {
        const availability = av([
            provider({ id: 'google-veo', available: true }),
            provider({ id: 'comfyui-ltx', available: true }),
        ]);
        expect(() => resolveVideoProvider(availability, seg({}), 'text-to-video', undefined)).toThrow();
    });

    it('a best available that is not in the list → refuses, naming it (never a fallback)', () => {
        const availability = av([provider({ id: 'google-veo', available: true })]);
        expect(() => resolveVideoProvider(availability, seg({}), 'text-to-video', 'fal-kling-v4-flash|x')).toThrow(/nothing was made/);
    });

    it('an explicit fal-ltx pick maps to the bridge\u2019s ltx-video provider', () => {
        const availability = av([
            provider({ id: 'google-veo', available: true }),
            provider({ id: 'ltx-video', available: true }),
        ]);
        const picked = resolveVideoProvider(availability, seg({ modelPick: 'fal-ltx|some-model-id' }), 'text-to-video');
        expect(picked.id).toBe('ltx-video');
    });
});
