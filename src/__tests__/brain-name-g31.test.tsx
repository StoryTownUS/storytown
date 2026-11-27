// @vitest-environment jsdom
/* G-31 (Axon 2026-11-24, boards/brain-compare-inkling-small.txt): with localStorage 'storytown-selected-brain' =
   'openrouter:thinkingmachines/inkling-2-small' the AD panel's brain button said "Gemini 3.6 Flash" while every call
   went to inkling-2-small. The shown name must come from the SAME saved pick + lookup the call uses. */
import { describe, it, expect, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import BrainPicker from '@/components/settings/BrainPicker';
import { brainName } from '@/lib/llm/brain-name';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { retiredPick } from '@/lib/studio-bridge/retired-models';

const KEY = 'storytown-selected-brain';
let root: Root | undefined; let box: HTMLElement | undefined;
afterEach(() => { if (root) act(() => root!.unmount()); box?.remove(); root = undefined; localStorage.clear(); });

function render(el: React.ReactElement) {
    box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box);
    act(() => { root!.render(el); });
}
const label = () => box!.querySelector('.brain-picker__label')!.textContent;

describe('G-31 — the brain button names the brain the call uses', () => {
    it('every OpenRouter / Google / fal brain row shows its own name', () => {
        const ms = PROVIDERS.filter((m) => m.capabilities.includes('llm-chat') && ['openrouter-llm', 'google-llm', 'fal-llm'].includes(m.id));
        expect(ms.length).toBe(3);
        for (const m of ms) for (const model of m.models) {
            if (retiredPick(`${m.id}|${model.id}`)) continue; // a retired id shows its replacement (retired-models)
            expect(brainName(`${m.id.replace(/-llm$/, '')}:${model.id}`)).toBe(model.name);
        }
    });

    it('Inkling 2 Small and Mini by name; an unknown brain shows its real id, never another model', () => {
        expect(brainName('openrouter:thinkingmachines/inkling-2-small')).toBe('Inkling 2 Small');
        expect(brainName('openrouter:thinkingmachines/inkling-2-mini')).toBe('Inkling 2 Mini');
        expect(brainName('openrouter:somelab/new-model-9')).toBe('somelab/new-model-9');
        expect(brainName(undefined)).toBe('Auto');
    });

    it('the picker shows the saved pick, and follows it when it changes without a reload (the live miss)', () => {
        localStorage.setItem(KEY, 'google:gemini-3.6-flash');
        const Host = ({ n }: { n: number }) => <div data-n={n}><BrainPicker compact /></div>;
        render(<Host n={0} />);
        expect(label()).toBe('Gemini 3.6 Flash');
        localStorage.setItem(KEY, 'openrouter:thinkingmachines/inkling-2-small'); // what brain-compare.sh did
        act(() => { root!.render(<Host n={1} />); }); // the AD panel re-renders on the next send
        expect(label()).toBe('Inkling 2 Small');
    });
});
