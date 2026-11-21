// @vitest-environment node
/* LOCK (owner law, Step 4b 2026-11-16): a shot card shows the REAL pixel size the picture will be made at
   ("2752×1536" — the same pixels the confirm shows), never a tier word (720p / 1080p / 2K / 4K). Live: the cards
   said "1080p" while the picture came back 2752×1536. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({ saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [] }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/storyboard' }));
// the picked picture engine: Nano Banana 2 on fal (the live run) — the size helper reads it
vi.mock('@/lib/image-tools/picture-actions', async (orig) => ({
    ...(await orig<typeof import('@/lib/image-tools/picture-actions')>()),
    pictureEngine: () => ({ engine: { providerId: 'fal-nano-banana', modelId: 'nano-banana-2' }, options: [] }),
}));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import VpbShotCard from '@/components/vpb/VpbShotCard';
import { filmPixels, sendPixels } from '@/lib/image-tools/picture-cell';
import { useOutputTarget } from '@/stores/output-target-store';
import { TARGET_MIN_EDGE } from '@/lib/resolution-floor';

const TIER = /\b(720p|1080p|2K|4K)\b/i;
const noop = () => {};

describe('Step 4b — the shot card says real pixels', () => {
    it('renders the picked engine\'s real size at the film target, and no tier word', () => {
        useOutputTarget.getState().setTarget('1080p');
        const want = sendPixels({ providerId: 'fal-nano-banana', modelId: 'nano-banana-2' }, { aspectRatio: '16:9', resolution: '2K' });
        const html = renderToStaticMarkup(
            <VpbShotCard shot={{ shotId: 's1', shotNumber: 1, shotType: 'WS', cameraMovement: 'Static', subjectDescription: 'Amanda wakes', action: 'Amanda wakes', duration: 3, imagePrompt: '', videoPrompt: '', audioDescription: '' } as never}
                index={0} state={{ status: 'idle' } as never} shotLabel="1A" cssAspect="16/9" generatingAll={false} hasActiveProvider
                regenFeedback="" showRegenInput={false} conceptTitle="QTD Test 4"
                onGenerateImage={noop} onUpdateStatus={noop} onUpdateFraming={noop} onUpdateAngle={noop} onToggleRegenInput={noop}
                onRegenFeedbackChange={noop} onOpenLightbox={noop} onUpdateShotStates={noop} onDownloadImage={noop} />,
        );
        const text = html.replace(/<[^>]+>/g, ' ');
        expect(text).not.toMatch(TIER);
        expect(want).toMatch(/^\d+×\d+$/);
        expect(text).toContain(want!);
    });

    it('filmPixels never falls back to a tier word', () => {
        for (const t of ['720p', '1080p', '4k'] as const) {
            expect(filmPixels(t, '16:9')).not.toMatch(TIER);
            expect(filmPixels(t, 'no-such-shape')).toMatch(new RegExp(`^(\\d+×\\d+|short side ${TARGET_MIN_EDGE[t]} px)$`));
        }
    });
});
