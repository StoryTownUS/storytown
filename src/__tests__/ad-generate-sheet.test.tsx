// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   The AD's "Generate image" sheet (live 2026-11-11, H-RUN-72/73/75):
   (a) opened from an AD quote it preselects EXACTLY the quoted grid cell — "Nano Banana 2 · via OpenRouter",
       not the same-named Google door — every row names its provider, the price beside Generate is the pay
       card's price, and a new pick re-prices + runs the new cell.
   (b) the prompt is the picture description only — the AD's "engine — $price" title line never goes in.
   (c) Cancel closes the sheet once and the page settles: a bounded number of commits, one decline.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { act, Profiler } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const KEYS = { googleKey: 'g-key', falKey: 'f-key', openrouterKey: 'o-key', openaiKey: 'k-key' };
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ ...KEYS }), getUserApiKey: () => undefined }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { GenerateSheet } from '@/components/assistant-director/GenerateSheet';
import { AssistantDirectorOverlay } from '@/components/assistant-director/AssistantDirectorOverlay';
import { pictureCell, engineWords, makeImageSend, sendPixels } from '@/lib/image-tools/picture-cell';
import { pictureWordsOnly } from '@/lib/assistant-director/ad-media';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import type { EditorProviderOption } from '@/components/image-editor-providers';

const cellOf = (o: EditorProviderOption) => `${o.providerId}|${o.modelId}`;

/** Two cells with the SAME model name on different providers (the live case: Nano Banana 2, Google vs OpenRouter). */
function twins(): { openrouter: EditorProviderOption; other: EditorProviderOption } {
    const c = pictureCell('text-to-image', '');
    if ('error' in c) throw new Error(c.error);
    const opts = c.options ?? [];
    const base = (o: EditorProviderOption) => o.modelName.replace(/\s*\(via [^)]*\)\s*$/i, '');
    const openrouter = opts.find((o) => o.providerId === 'openrouter-image' && opts.some((x) => x !== o && base(x) === base(o)));
    if (!openrouter) throw new Error(`no OpenRouter model shares a name with another door: ${opts.map(engineWords).join(', ')}`);
    return { openrouter, other: opts.find((x) => x !== openrouter && base(x) === base(openrouter) && /google/i.test(x.route))! };
}

let el: HTMLDivElement; let root: Root;
beforeEach(() => {
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as unknown as typeof fetch;
    document.body.innerHTML = '';
    el = document.createElement('div'); document.body.appendChild(el);
    root = createRoot(el);
});
const mount = async (node: React.ReactNode) => { await act(async () => { root.render(node); }); };
const click = async (b: Element | null | undefined) => { expect(b).toBeTruthy(); await act(async () => { (b as HTMLElement).click(); }); };
const active = () => document.querySelector('.ad-gen-sheet [aria-pressed="true"]') as HTMLElement | null;

describe('(a) the sheet opens on the quoted cell', () => {
    it('OpenRouter, not the same-named Google door; price = the pay card; a new pick re-prices and runs', async () => {
        const { openrouter, other } = twins();
        const args = { prompt: 'A red fox in fresh snow at dawn, low sun, mist.', providerId: cellOf(openrouter) };
        const card = await estimateADJobAsync(getADTool('generateImage')!, args);
        expect(card.engine).toBe(engineWords(openrouter));
        const onGenerate = vi.fn();
        await mount(<GenerateSheet initialPrompt={args.prompt} want={args.providerId} onGenerate={onGenerate} onClose={() => {}} />);

        expect(active()?.dataset.cell, 'preselected = the quoted cell').toBe(cellOf(openrouter));
        expect(active()?.textContent).toContain('OpenRouter');
        const rows = [...document.querySelectorAll('.ad-gen-sheet [data-cell]')].map((b) => b.textContent);
        expect(new Set(rows).size, 'same-named models are told apart by provider').toBe(rows.length);
        expect(rows).toContain(engineWords(other));
        expect(card.usd).not.toBeNull();
        // NO-PRICES lock (owner 2026-11-11): no price beside Generate; the real pixels of the send = the card's size (H-RUN-77).
        expect(document.querySelector('[data-testid="ad-gen-price"]')).toBeNull();
        expect(document.querySelector('[data-testid="ad-gen-pixels"]')?.textContent).toBe(sendPixels(openrouter, makeImageSend('16:9')));
        expect(document.querySelector('[data-testid="ad-gen-pixels"]')?.textContent).toBe(card.quote?.sizeText);
        expect(card.quote?.sizeText).toMatch(/^\d+×\d+$/);

        await click(document.querySelector(`.ad-gen-sheet [data-cell="${cellOf(other)}"]`));
        await click([...document.querySelectorAll('.ad-gen-sheet button')].find((b) => b.textContent?.includes('Generate') && !b.textContent.includes('image')));
        expect(onGenerate).toHaveBeenCalledWith(expect.objectContaining({ providerId: cellOf(other) }));
    });

    it('H-RUN-76: the AD\'s own WORDS for a cell ("OpenRouter / Nano Banana 2") preselect it; rows/card say "Nano Banana 2 · via OpenRouter"', async () => {
        const { openrouter } = twins();
        expect(engineWords(openrouter)).toBe('Nano Banana 2 · via OpenRouter');
        for (const words of ['OpenRouter / Nano Banana 2', 'Nano Banana 2 · via OpenRouter', 'Nano Banana 2 (via OpenRouter)']) {
            const c = pictureCell('text-to-image', words);
            expect('error' in c ? c.error : c.cellId, words).toBe(cellOf(openrouter));
        }
        await mount(<GenerateSheet initialPrompt="A red fox in snow." want="OpenRouter / Nano Banana 2" onGenerate={() => {}} onClose={() => {}} />);
        expect(active()?.dataset.cell).toBe(cellOf(openrouter));
        expect(active()?.textContent).toBe('Nano Banana 2 · via OpenRouter');
    });

    it('H-RUN-76: the refusal names engines in plain words only — never an internal id', async () => {
        await mount(<GenerateSheet initialPrompt="A red fox in snow." want="Imaginary Engine 9" onGenerate={() => {}} onClose={() => {}} />);
        const text = document.querySelector('.ad-gen-sheet [role="alert"]')?.textContent ?? '';
        expect(text).toContain('Nano Banana 2 · via OpenRouter');
        expect(text).not.toMatch(/engine "|\||openrouter-image|google\//);
    });

    it('a quoted name the keys can\'t run → nothing preselected + the loud refusal, Generate off', async () => {
        await mount(<GenerateSheet initialPrompt="A red fox in snow." want="Imaginary Engine 9" onGenerate={() => {}} onClose={() => {}} />);
        expect(active()).toBeNull();
        expect(document.querySelector('.ad-gen-sheet [role="alert"]')?.textContent).toMatch(/Nothing was spent/);
    });
});

describe('(b) the prompt is the description only', () => {
    const TITLE = 'Nano Banana 2 through OpenRouter — $0. 067.\n\nA red fox in fresh snow at dawn, low sun, mist.';
    it('drops the engine/price title line', () => {
        expect(pictureWordsOnly(TITLE, ['Nano Banana 2'])).toBe('A red fox in fresh snow at dawn, low sun, mist.');
        expect(pictureWordsOnly('Using Nano Banana 2 via OpenRouter:\nA fox.', ['Nano Banana 2'])).toBe('A fox.');
        expect(pictureWordsOnly('A long shot of a fox crossing a frozen river at dawn, mist on the water.', ['Nano Banana 2']))
            .toBe('A long shot of a fox crossing a frozen river at dawn, mist on the water.');
    });
    it('the sheet pre-fills without it (call prompt and conversation fallback)', async () => {
        await mount(<GenerateSheet initialPrompt={TITLE} onGenerate={() => {}} onClose={() => {}} />);
        expect((document.querySelector('.ad-gen-sheet textarea') as HTMLTextAreaElement).value).toBe('A red fox in fresh snow at dawn, low sun, mist.');
        await act(async () => { root.unmount(); }); root = createRoot(el);
        await mount(<GenerateSheet initialPrompt="" conversation={[{ role: 'assistant', content: TITLE }]} onGenerate={() => {}} onClose={() => {}} />);
        const v = (document.querySelector('.ad-gen-sheet textarea') as HTMLTextAreaElement).value;
        expect(v).not.toMatch(/\$|OpenRouter/);
        expect(v).toContain('red fox');
    });
});

describe('(c) Cancel closes without a re-render loop', () => {
    it('one decline, the sheet gone, commits bounded', async () => {
        const { openrouter } = twins();
        useADConversationStore.setState({
            overlayOpen: true, overlayMode: 'converse', busy: false, streaming: '',
            turns: [
                { role: 'user', content: 'Make a fox picture with Nano Banana 2 through OpenRouter' },
                { role: 'assistant', content: 'Nano Banana 2 through OpenRouter — $0. 067.\n\nA red fox in fresh snow at dawn.' },
            ],
            pending: { call: { tool: 'generateImage', args: { prompt: 'A red fox in fresh snow at dawn.', providerId: cellOf(openrouter) } }, prompt: `${engineWords(openrouter)} · $0.067` },
        } as never);
        let commits = 0;
        await mount(<Profiler id="ad" onRender={() => { commits += 1; }}><AssistantDirectorOverlay /></Profiler>);
        await click([...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Generate image')));
        expect(active()?.dataset.cell, 'opened from the pending card on the quoted cell').toBe(cellOf(openrouter));

        commits = 0;
        const cancel = document.querySelector('.ad-gen-cancel') as HTMLElement;
        await act(async () => { cancel.click(); cancel.click(); }); // a double press must still decline once
        await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
        expect(document.querySelector('.ad-gen-sheet')).toBeNull();
        expect(useADConversationStore.getState().pending).toBeNull();
        expect(useADConversationStore.getState().turns.filter((t) => t.content.startsWith('Okay — I won')).length).toBe(1);
        expect(commits, `commits after Cancel: ${commits}`).toBeLessThan(10);
    });
});
