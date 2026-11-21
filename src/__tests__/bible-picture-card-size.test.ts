// @vitest-environment jsdom
/* H-RUN-106 (live 2026-11-11): the Story Bible character picture card said "Nano Banana 2 · via OpenRouter ·
   2752×1536" and a portrait 1792×2400 was made. ONE decider (biblePictureSend) feeds the card, the send and the
   ledger: card W×H == the W×H of the request bible-auto-roll puts on the wire — person, place, prop and seat. */
import { describe, it, expect, vi } from 'vitest';

const KEYS = { googleKey: 'g-key', falKey: 'f-key', openrouterKey: 'o-key', openaiKey: 'k-key' };
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ ...KEYS }), getUserApiKey: () => undefined }));
const sent: Array<{ aspectRatio?: string; resolution?: string }> = [];
vi.mock('@/lib/studio-bridge', async (orig) => ({
    ...(await orig<object>()),
    route: vi.fn(async (r: { aspectRatio?: string; resolution?: string }) => { sent.push(r); return { provider: 'x', outputUrl: 'http://example.com/a.png', cost: 0.1 }; }),
}));
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => {} }));

import { getADTool } from '@/lib/assistant-director/ad-tools';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { pictureCell } from '@/lib/image-tools/picture-cell';
import { pixelSize } from '@/lib/studio-bridge/pixel-sizes';
import { useProjectStore } from '@/stores/project-store';

const CASES = [
    { tool: 'makeBiblePicture', kind: 'character', body: { characters: [{ id: 'e1', name: 'Sal' }] } },
    { tool: 'makeBiblePicture', kind: 'location', body: { locations: [{ id: 'e1', name: 'The Booth', keyFeatures: [] }] } },
    { tool: 'makeBiblePicture', kind: 'object', body: { objects: [{ id: 'e1', name: 'Mug' }] } },
    { tool: 'makeBackgroundSeatPicture', kind: 'character', body: { characters: [{ id: 'e1', name: 'Diner 1' }] } },
] as const;

describe('Story Bible picture: card size == size sent (H-RUN-106)', () => {
    it.each(CASES)('$tool · $kind', async ({ tool, kind, body }) => {
        useProjectStore.setState({ project: { id: 'p1', name: 'AD Full Run', bibleEntities: [{ id: 'e1', name: 'X', type: kind }], shotRows: [], binAssets: [] } as never });
        const cell = pictureCell('text-to-image', '');
        if ('error' in cell) throw new Error(cell.error);
        const engine = cell.cellId;
        const est = await estimateADJobAsync(getADTool(tool)!, { cardId: 'e1', group: 'g', seat: 's', engine });
        const cardSize = est.quote?.sizeText;
        expect(cardSize, 'the card says a real size').toMatch(/^\d+×\d+$/);

        sent.length = 0;
        const { POST } = await import('@/app/api/bible-auto-roll/route');
        const { NextRequest } = await import('next/server');
        await POST(new NextRequest('http://localhost/api/bible-auto-roll', { method: 'POST', body: JSON.stringify({ ...body, providerId: cell.engine.providerId, modelId: cell.engine.modelId, providerKeys: KEYS }) }));
        expect(sent).toHaveLength(1);
        const p = pixelSize(cell.engine.providerId, cell.engine.modelId, sent[0].resolution, sent[0].aspectRatio);
        expect(`${p!.w}×${p!.h}`, 'card W×H == sent W×H').toBe(cardSize);
        const [w, h] = cardSize!.split('×').map(Number);
        if (kind === 'character') expect(h, 'a person is a portrait').toBeGreaterThan(w);
        if (kind === 'location') expect(w).toBeGreaterThan(h);
    });
});
