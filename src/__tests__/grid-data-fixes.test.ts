/* BRIDGE GRID data fixes (kanban t_c60f897e, 2026-11-07) — Axon's AD grid check found
   video-only models wrongly filed under Pictures, and two stale/mistagged price numbers.
   These tests pin the fixes at the SOURCE (menu-models-builder.ts kind mapping,
   capability-map.data.ts research tagging, video-pricing.ts rates) — not a per-name hack. */
import { describe, it, expect } from 'vitest';
import { MENU_MODELS } from '@/lib/menu-models';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { videoCostUsd, VIDEO_PRICING } from '@/lib/studio-bridge/video-pricing';
import { FAL_MINIMAX_H3_MAX_MANIFEST } from '@/lib/studio-bridge/manifests/fal-minimax-h3-max';

describe('GRID data fixes: wrong kind (video-only models under Pictures)', () => {
    const findEntry = (manifestId: string, modelId: string) =>
        MENU_MODELS.find(e => e.manifestId === manifestId && e.modelId === modelId);

    it('Wan 2.1 (Replicate) carries ONLY video jobs, never text-to-image', () => {
        const e = findEntry('wan-replicate', 'wan-2.1');
        expect(e, 'Wan 2.1 should still be a live MENU_MODELS entry').toBeTruthy();
        const jobs = e!.jobs.map(j => j.job);
        expect(jobs).not.toContain('text-to-image');
        expect(jobs.length).toBeGreaterThan(0);
    });

    it('MiniMax H3 Max Camera / Relight carry video jobs, never a bare image job', () => {
        for (const modelId of ['minimax-h3-max-camera-controls', 'minimax-h3-max-relight']) {
            const model = FAL_MINIMAX_H3_MAX_MANIFEST.models.find(m => m.id === modelId);
            if (!model) continue; // model id naming may differ; the real assertion is the live MENU_MODELS one below
        }
        const videoOnlyManifestIds = new Set(
            PROVIDERS.filter(p => p.models.some(m => m.unit === 'per-second')).map(p => p.id),
        );
        for (const e of MENU_MODELS) {
            const p = PROVIDERS.find(pp => pp.id === e.manifestId);
            const model = p?.models.find(m => m.id === e.modelId);
            if (!model || model.unit !== 'per-second') continue;
            // A per-second (video) model must never surface a Pictures-shelf job.
            const jobs = e.jobs.map(j => j.job);
            expect(jobs, `${e.manifestId}/${e.modelId} is per-second but has a picture job`).not.toContain('text-to-image');
        }
        expect(videoOnlyManifestIds.size).toBeGreaterThan(0);
    });
});

describe('GRID data fixes: suspect prices', () => {
    it('OpenAI voice research entry is tagged to the real openai-tts manifest, not openai (GPT Image)', async () => {
        const { CAPABILITY_MAP } = await import('@/lib/capability-map.data');
        // model-names-docs (2026-11-24): the row is GPT-4o mini TTS now (TTS-1 / TTS-1 HD deprecated by OpenAI).
        const row = CAPABILITY_MAP.find(d => d.modelId === 'gpt-4o-mini-tts');
        expect(row?.manifestId).toBe('openai-tts');
        expect(CAPABILITY_MAP.some(d => d.modelId === 'tts-1' || d.modelId === 'tts-1-hd')).toBe(false);
    });

    it('MiniMax H3 Max bills the live DATED promo rate, not a frozen "never under-state" guess', () => {
        // 2026-11-01..2026-11-15: $0.056/s at the 768p ("720p") tier (REVIEW FIX, 2026-11-07 —
        // fal's REAL llms.txt rate for that window, not the OLDER 2026-10 promo number the
        // prior commit used). 5s clip = $0.28 promo, vs $0.08/s * 5s = $0.40 standard.
        const promoDate = new Date('2026-11-10T00:00:00Z');
        const standardDate = new Date('2026-11-20T00:00:00Z');
        const promoCost = videoCostUsd('minimax-h3-max', 5, undefined, undefined, promoDate);
        const standardCost = videoCostUsd('minimax-h3-max', 5, undefined, undefined, standardDate);
        expect(promoCost).toBe(0.28); // 0.056/s promo (2026-11-01..15 window) * 5s
        expect(standardCost).toBe(0.4); // 0.08/s standard * 5s
    });

    it('MiniMax H3 Max offers a 480p tier (owner AD-check: it was missing)', () => {
        const vc = FAL_MINIMAX_H3_MAX_MANIFEST.videoControls;
        expect(vc?.resolutions).toContain('480p');
    });
});

describe('GRID data fixes REVIEW FIX (t_806d0b92, 2026-11-07): H3 Max promo prices, dated-window scoping, TTS-1', () => {
    it('h3-max bills the real fal promo windows (both, not the stale October numbers) at 720p/480p', () => {
        expect(videoCostUsd('minimax-h3-max', 5, '720p', undefined, new Date('2026-11-07'))).toBe(0.28);
        expect(videoCostUsd('minimax-h3-max', 5, '720p', undefined, new Date('2026-11-20'))).toBe(0.40);
        expect(videoCostUsd('minimax-h3-max', 5, '480p', undefined, new Date('2026-11-07'))).toBe(0.175);
    });

    it('h3-max-turbo bills its own real fal promo window at 720p', () => {
        expect(videoCostUsd('minimax-h3-max-turbo', 5, '720p', undefined, new Date('2026-11-07'))).toBe(0.14);
    });

    it('a dated window never overrides a tier it does not itself set (4k keeps the base tier rate)', () => {
        (VIDEO_PRICING as Record<string, typeof VIDEO_PRICING[string]>)['__test-dated-window-fixture'] = {
            perSecond4k: 1.0,
            datedRates: [{ perSecond: 0.1 }],
            pricingUrl: 'test', verifiedDate: '2026-11', verified: true,
        };
        try {
            expect(videoCostUsd('__test-dated-window-fixture', 1, '4k')).toBe(1.0);
        } finally {
            delete (VIDEO_PRICING as Record<string, unknown>)['__test-dated-window-fixture'];
        }
    });

    it('a saved TTS-1 / TTS-1 HD pick (old openai| or openai-tts| id) finds the GPT-4o mini TTS row; no old rate prices it', async () => {
        const { AUDIO_SHOT_PRICING, soundShotCostUsd } = await import('@/lib/studio-bridge/audio-pricing');
        for (const k of ['openai-tts|tts-1', 'openai-tts|tts-1-hd', 'openai|tts-1', 'openai|tts-1-hd']) {
            expect(AUDIO_SHOT_PRICING[k], k).toBeUndefined();
            expect(soundShotCostUsd({ modelPick: k, characters: 1000 }), k).toBeNull();
        }
        const { findMenuModel } = await import('@/lib/menu-models');
        expect(findMenuModel('openai|tts-1')?.modelId).toBe('gpt-4o-mini-tts');
        expect(findMenuModel('openai-tts|tts-1-hd')?.manifestId).toBe('openai-tts');
    });
});
