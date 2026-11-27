// @vitest-environment jsdom
/* Brain menu: what the user CAN run sits on top (owner 2026-11-16) — "it should always show at the top what's
   available to the user instead of the user needing to navigate the whole list". Auto, then every maker the key bag
   can run (maker order kept), then "Needs a key". The chosen model is scrolled into view on open. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const state = vi.hoisted(() => ({ keys: {} as Record<string, string>, brain: undefined as string | undefined }));
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => state.keys }));
vi.mock('@/lib/llm/llm-keys-client', () => ({ getSelectedBrain: () => state.brain, setSelectedBrain: () => {} }));

import BrainPicker from '@/components/settings/BrainPicker';

let root: Root; let box: HTMLElement;
afterEach(() => { act(() => root.unmount()); box.remove(); });

async function openMenu() {
    box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box);
    await act(async () => { root.render(<BrainPicker />); });
    await act(async () => { box.querySelector<HTMLButtonElement>('.brain-picker__trigger')!.click(); });
    const menu = box.querySelector('[role="listbox"]')!;
    const labels = [...menu.querySelectorAll('.brain-picker__group-label')].map(e => e.textContent);
    const rows = [...menu.querySelectorAll<HTMLButtonElement>('[role="option"]')];
    return { labels, rows };
}

describe('Brain menu — runnable models on top', () => {
    it('fal key only → FAL.AI is the first group after Auto; every greyed key row comes after every runnable row', async () => {
        state.keys = { falKey: 'fk' }; state.brain = undefined;
        const { labels, rows } = await openMenu();
        expect(labels[0]).toBe('fal.ai');
        expect(labels[1]).toBe('Needs a key');
        expect(rows[0].textContent).toContain('Auto');
        const keyRows = rows.map((r, i) => [i, r.textContent ?? ''] as const).filter(([, t]) => /add an? .+ key/.test(t));
        const runRows = rows.slice(1).map((r, i) => [i + 1, r.textContent ?? ''] as const).filter(([, t]) => !/add an? .+ key/.test(t));
        expect(keyRows.length).toBeGreaterThan(0);
        expect(Math.min(...keyRows.map(([i]) => i))).toBeGreaterThan(Math.max(...runRows.map(([i]) => i)));
    });

    it('fal + anthropic keys → both on top, Anthropic before fal.ai (maker order)', async () => {
        state.keys = { falKey: 'fk', anthropicKey: 'ak' }; state.brain = undefined;
        const { labels } = await openMenu();
        expect(labels.slice(0, 3)).toEqual(['Anthropic', 'fal.ai', 'Needs a key']);
    });

    it('scrolls the chosen model into view on open', async () => {
        const spy = vi.fn();
        Element.prototype.scrollIntoView = spy;
        state.keys = { falKey: 'fk' };
        const { PROVIDERS } = await import('@/lib/studio-bridge/registry');
        const fal = PROVIDERS.find(m => m.auth.clientField === 'falKey' && m.capabilities.includes('llm-chat'))!;
        const model = fal.models[fal.models.length - 1];
        state.brain = `${fal.id.replace(/-llm$/, '')}:${model.id}`;
        const { rows } = await openMenu();
        const chosen = rows.find(r => r.getAttribute('aria-selected') === 'true')!;
        expect(chosen.textContent).toContain(model.name);
        expect(spy).toHaveBeenCalled();
        expect(spy.mock.instances[0]).toBe(chosen);
    });

    // inkling-brain (owner GO 2026-11-24): Inkling 2 Mini rides the OpenRouter door like every OpenRouter brain.
    it.each(['Inkling 2 Mini', 'Inkling 2 Small'])('OpenRouter key → "%s" is a pickable AD brain under OpenRouter (Direct · OpenRouter)', async (name) => {
        state.keys = { openrouterKey: 'ok' }; state.brain = undefined;
        const { labels, rows } = await openMenu();
        expect(labels[0]).toBe('OpenRouter');
        const row = rows.find(r => r.textContent?.includes(name))!;
        expect(row.disabled).toBe(false);
        expect(row.textContent).toContain('Direct · OpenRouter');
    });
});
