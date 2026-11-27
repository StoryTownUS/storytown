// @vitest-environment jsdom
/* H-RUN-79 (live 2026-11-11): the AD said "Nano Banana 2 · OpenRouter · 16:9 HD, exact pixels after · $0.15",
   then its Generate sheet opened with nothing picked: '"OpenRouter" is not a Make an image engine'. Guard:
   ONE resolution — the AD's quote (lookUpPrice) → the ask card's args → the sheet's opening cell are the SAME
   cellId, and the quote's price text = the sheet's price text, with the real pixels said before paying. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const KEYS = { googleKey: 'g-key', falKey: 'f-key', openrouterKey: 'o-key', openaiKey: 'k-key' };
vi.mock('@/stores/ad-budget-store', async (orig) => ({ ...(await orig<object>()), currentProjectId: () => 'p1' }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ ...KEYS }), getUserApiKey: () => undefined }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { GenerateSheet } from '@/components/assistant-director/GenerateSheet';
import { lookUpPrice } from '@/lib/assistant-director/ad-price-tool';
import { pictureCell, makeImageSend } from '@/lib/image-tools/picture-cell';

let el: HTMLDivElement; let root: Root;
beforeEach(() => {
    document.body.innerHTML = '';
    el = document.createElement('div'); document.body.appendChild(el);
    root = createRoot(el);
});

describe('AD picture quote → card args → sheet: one cell, one price', () => {
    for (const want of ['OpenRouter', 'Nano Banana 2 through OpenRouter', 'OpenRouter / Nano Banana 2']) {
        it(want, async () => {
            // 1. The AD's spoken quote.
            const q = await lookUpPrice.run({ model: want, job: 'text-to-image', resolution: '16:9 HD' });
            const data = q.data as { cellId: string; price: string; size: string; generateImage: Record<string, unknown> };
            expect(data.cellId, q.message).toMatch(/^openrouter-image\|/);
            expect(data.size, 'real pixels before paying').toBe('2752×1536');
            expect(data.price, 'HD = 2K = 1680 tokens × $0.00006').toBe('$0.101');
            expect(q.message).toContain('2752×1536');
            expect(q.message).not.toMatch(/after/);

            // 2. The ask card (the AD calls generateImage with its own loose words).
            const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
            const { useADSettingsStore } = await import('@/stores/ad-settings-store');
            useADSettingsStore.getState().setApprovalMode('p1', 'manual');
            const out = await executeADTool({ tool: 'generateImage', args: { prompt: 'A neon OPEN sign glowing in a rainy diner window.', providerId: want, aspectRatio: '16:9', quality: 'hd' } });
            expect(out.status, JSON.stringify(out).slice(0, 400)).toBe('needs-approval');
            if (out.status !== 'needs-approval') return;
            expect(out.args.providerId, 'card carries the priced cell').toBe(data.cellId);
            expect(makeImageSend(String(out.args.aspectRatio), out.args.quality as 'hd')).toEqual(makeImageSend('16:9', 'hd'));
            expect(out.prompt).toContain('2752×1536');

            // 3. The sheet opens on that cell with the same price text.
            await act(async () => { root.render(<GenerateSheet initialPrompt="A neon OPEN sign." want={String(out.args.providerId)} aspectRatio="16:9" onGenerate={() => {}} onClose={() => {}} />); });
            expect((document.querySelector('.ad-gen-sheet [aria-pressed="true"]') as HTMLElement | null)?.dataset.cell).toBe(data.cellId);
            // NO-PRICES lock (owner 2026-11-11): the sheet shows the real pixels, no price.
            expect(document.querySelector('[data-testid="ad-gen-price"]')).toBeNull();
            expect(document.querySelector('[data-testid="ad-gen-pixels"]')?.textContent).toBe(data.size);
            await act(async () => { root.unmount(); });
        });
    }

    it('a provider with several engines asks which (never picks one)', () => {
        const c = pictureCell('text-to-image', 'fal');
        expect('error' in c && c.error).toMatch(/is \d+ engines: .*Say which one/);
    });
});
