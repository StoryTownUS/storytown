// @vitest-environment jsdom
/* H-RUN-77 (live 2026-11-11): the Generate sheet said $0.067, OpenRouter billed $0.1008 — the quote priced 1K,
   the run sent 2K (2752×1536). Guard: for EVERY "Make an image" cell × quality × shape, the request
   adGenerateImage hands makePicture IS the one the pay card priced (makeImageSend), and the card's price =
   that cell's estimator on exactly that request. */
import { describe, it, expect, vi } from 'vitest';

const KEYS = { googleKey: 'g-key', falKey: 'f-key', openrouterKey: 'o-key', openaiKey: 'k-key', replicateKey: 'r-key' };
vi.mock('@/stores/ad-budget-store', async (orig) => ({ ...(await orig<object>()), currentProjectId: () => 'p1' }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ ...KEYS }), getUserApiKey: () => undefined }));

const sent: Array<Record<string, unknown>> = [];
vi.mock('@/lib/image-make', () => ({
    makePicture: async (input: Record<string, unknown>) => { sent.push(input); throw new Error('captured'); },
}));

import { pictureCell, priceOfSend, makeImageSend } from '@/lib/image-tools/picture-cell';
import { adGenerateImage } from '@/lib/assistant-director/ad-media';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { getADTool } from '@/lib/assistant-director/ad-tools';

const cells = () => {
    const c = pictureCell('text-to-image', '');
    return ('error' in c ? c.options : c.options) ?? [];
};

describe('generateImage: the priced request == the sent request (every cell × quality × shape)', () => {
    it('has cells to check', () => expect(cells().filter((o) => !o.local).length).toBeGreaterThan(1));

    for (const quality of ['hd', '4k'] as const) {
        for (const aspectRatio of ['16:9', '9:16', '1:1']) {
            it(`${quality} · ${aspectRatio}`, async () => {
                for (const o of cells().filter((x) => !x.local)) {
                    const cellId = `${o.providerId}|${o.modelId}`;
                    sent.length = 0;
                    await expect(adGenerateImage('A rainy diner window at night.', { providerId: cellId, aspectRatio, quality })).rejects.toThrow('captured');
                    const wire = sent[0];
                    const send = makeImageSend(aspectRatio, quality);
                    expect({ aspectRatio: wire.aspectRatio, resolution: wire.resolution }, cellId).toEqual(send);
                    const card = await estimateADJobAsync(getADTool('generateImage')!, { prompt: 'x', providerId: cellId, aspectRatio, quality });
                    const billed = priceOfSend('text-to-image', o, { aspectRatio: String(wire.aspectRatio), resolution: wire.resolution as '1K' | '2K' | '4K' });
                    expect(card.usd, `${cellId} card vs the request sent`).toBe(billed.usd);
                }
            });
        }
    }

    it('OpenRouter Nano Banana 2 at the live send (2K, 16:9) quotes the bill: $0.1008', () => {
        const o = cells().find((x) => x.providerId === 'openrouter-image')!;
        expect(priceOfSend('text-to-image', o, { aspectRatio: '16:9', resolution: '2K' }).usd).toBe(0.1008);
    });
});

describe('H-RUN-76: the ask card carries the CELL it priced, not the AD\'s words', () => {
    it('"OpenRouter / Nano Banana 2" → the pending call runs openrouter-image|…', async () => {
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        const { useADSettingsStore } = await import('@/stores/ad-settings-store');
        useADSettingsStore.getState().setApprovalMode('p1', 'manual');   // always ask → the card
        const out = await executeADTool({ tool: 'generateImage', args: { prompt: 'A rainy diner window at night.', providerId: 'OpenRouter / Nano Banana 2' } });
        expect(out.status, JSON.stringify(out).slice(0, 400)).toBe('needs-approval');
        if (out.status !== 'needs-approval') return;
        expect(String(out.args.providerId)).toMatch(/^openrouter-image\|/);
        expect(out.prompt).toContain('Nano Banana 2 · via OpenRouter');
    });
});

describe('H-RUN-78: a made picture is named from its content, never the engine', () => {
    it('short title of the description', async () => {
        const { pictureTitle } = await import('@/lib/assistant-director/ad-media');
        expect(pictureTitle('A plain photoreal still of a rainy diner window at night, neon on wet glass.')).toBe('Rainy diner window at night');
        expect(pictureTitle('Rainy diner window. Neon.')).toBe('Rainy diner window');
        expect(pictureTitle('A red fox in fresh snow at dawn, low sun')).toBe('Red fox in fresh snow');
        expect(pictureTitle('')).toBe('New picture');
    });
});
