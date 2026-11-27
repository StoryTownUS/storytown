/**
 * Live 2026-11-10: "resolution 768p" on MiniMax H3 Max → the AD said "768p landed as 720p". The app stores the 768P
 * floor as the shared '720p'; the AD read that internal value. Tool results now carry the size NAME the app's menu
 * shows (resolutionLabel, shot-choices — one source), so 768p stays 768p; never 720p.
 */
import { describe, it, expect, vi } from 'vitest';

const H = vi.hoisted(() => ({ segments: [] as Array<Record<string, unknown>> }));
vi.mock('@/stores/segment-store', () => ({
    useSegments: {
        getState: () => ({
            segments: H.segments,
            update: (id: string, patch: Record<string, unknown>) => { Object.assign(H.segments.find((x) => x.id === id) ?? {}, patch); },
        }),
    },
    // LENGTH LOCK (2026-11-13): the store's rule hook + its notice (no engine change in these tests).
    setShotLengthRule: () => {}, takeLengthNotice: () => '',
}));

import { setShotFormat } from '@/lib/assistant-director/ad-muybridge-tools';
import { resolutionLabel, resolutionFromWord } from '@/lib/shot-choices';

describe('size names: the engine\'s real name, never the internal floor label', () => {
    it('MiniMax H3 Max: setting 768p → the tool result says 768p, never 720p', async () => {
        H.segments = [{
            id: 'seg-mm', timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video',
            source: { kind: 'words' }, prompt: '', status: 'done', createdAt: 1, updatedAt: 1, aspect: '16:9',
            modelPick: 'fal-minimax-h3-max|minimax-h3-max',
        }];
        const r = await setShotFormat.run({ segmentId: 'seg-mm', resolution: '768p' });
        expect(r.ok, r.message).toBe(true);
        expect(H.segments[0].resolution).toBe('720p'); // stored floor (sent as 768P), unchanged
        expect((r.data as { resolution: string }).resolution).toBe('768p');
        expect(JSON.stringify(r)).not.toMatch(/720p/i);
    });

    it('every engine with the 768P floor names it 768p (the menu and the AD read the same helper)', () => {
        for (const m of ['fal-minimax-h3-max', 'fal-minimax-h3', 'fal-minimax-h3-max-recast']) {
            expect(resolutionLabel(m, '720p')).toBe('768p');
            expect(resolutionFromWord(m, '768P')).toBe('720p');
        }
        expect(resolutionLabel('openrouter-video', '720p', 'minimax/hailuo-3-max')).toBe('768p');
        expect(resolutionLabel('openrouter-video', '720p', 'x-ai/grok-imagine-video-1.5')).toBe('720p');
        expect(resolutionLabel('ltx-direct', '720p')).toBe('720p');
    });
});
