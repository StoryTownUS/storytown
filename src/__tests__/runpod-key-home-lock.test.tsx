// @vitest-environment jsdom
/**
 * LOCK — "The RunPod key's ONE home is the Cloud GPU panel" (owner, 2026-11-13: "the place for the API key should be in
 * the same place as the rent cloud GPU, as it is a different kind"). Settings → Run your own server → Cloud GPU shows
 * the RunPod key row (same KeyLines row, same key bag field, same Check) + the Secret name FIRST; with no Working key
 * the GPU list is never read and the picker + Rent stay grayed. The Access → Keys list does NOT list RunPod.
 */
import React from 'react';
import { readFileSync } from 'fs';
import path from 'path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const listGpus = vi.hoisted(() => vi.fn(async () => [{ id: 'NVIDIA A100-SXM4-80GB', name: 'A100 SXM', memoryGb: 80, pricePerHour: 1.79, fit: 'proven' }]));
vi.mock('@/lib/cloud-gpu/cloud-gpu', async (orig) => ({
    ...(await orig<object>()), canRentGpu: () => true, listGpus,
}));
vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn(), success: vi.fn() } }));

import RentGpuPanel from '@/components/settings/RentGpuPanel';
import { KEY_CHECKS_STORAGE, keyTail } from '@/lib/settings-ui';
import type { UserProviderConfig } from '@/lib/providerStore';

const ROOT = path.resolve(__dirname, '../..');
const KEY = 'rpa_TESTKEY_abcd1234WXYZ';
let root: Root | null = null;
let host: HTMLDivElement;

async function show(config: UserProviderConfig) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(React.createElement(RentGpuPanel, { config, onChange: () => {} })); });
    return host;
}
const rentButton = () => [...host.querySelectorAll('button')].find(b => /Rent a cloud GPU/.test(b.textContent ?? ''))!;

afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); localStorage.clear(); listGpus.mockClear(); });

describe('RunPod key: one home, the Cloud GPU panel', () => {
    it('no key → the RunPod key row + Secret name come first; no GPU list read; picker + Rent grayed with one plain line', async () => {
        const el = await show({});
        const row = el.querySelector('[data-testid="key-line-RunPod"]');
        expect(row?.textContent).toContain('Not added');
        expect(row?.textContent).toContain('Get key ↗');
        expect(el.querySelector('[data-testid="runpod-hf-secret"]')).not.toBeNull();
        // key row sits above the GPU picker
        expect(row!.compareDocumentPosition(el.querySelector('button.st-select')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(el.querySelector('[data-testid="rent-needs-key"]')?.textContent).toBe('Add your RunPod key above to rent.');
        expect(listGpus).not.toHaveBeenCalled();
        expect(el.querySelector('fieldset')!.disabled).toBe(true);
        expect(rentButton().closest('fieldset')?.disabled).toBe(true);
    });

    it('key added but not Working yet → still grayed, still no GPU list read', async () => {
        const el = await show({ runpodKey: KEY });
        expect(el.querySelector('[data-testid="key-line-RunPod"]')?.textContent).toContain('Added · ••••WXYZ');
        expect(el.querySelector('[data-testid="rent-needs-key"]')).not.toBeNull();
        expect(listGpus).not.toHaveBeenCalled();
    });

    it('Working key → the GPU list is read and Rent opens', async () => {
        localStorage.setItem(KEY_CHECKS_STORAGE, JSON.stringify({ runpodKey: { ok: true, tail: keyTail(KEY), at: 1 } }));
        const el = await show({ runpodKey: KEY });
        expect(el.querySelector('[data-testid="key-line-RunPod"]')?.textContent).toContain('Working · ••••WXYZ');
        expect(el.querySelector('[data-testid="rent-needs-key"]')).toBeNull();
        expect(listGpus).toHaveBeenCalledTimes(1);
        expect(el.querySelector('fieldset')!.disabled).toBe(false);
        expect(el.textContent).not.toContain(KEY);
    });

    it('the Access → Keys list does NOT list RunPod (never two copies)', () => {
        const src = readFileSync(path.join(ROOT, 'src/components/SettingsPanel.tsx'), 'utf8');
        expect(src).not.toMatch(/CLOUD_GPU_PROVIDERS|cloud-gpu\/providers|runpodHfSecret|RunPod/);
        // and nothing still sends people to the old place
        for (const f of ['src/lib/cloud-gpu/runpod.ts', 'src/lib/cloud-gpu/cloud-gpu.ts', 'src/lib/cloud-gpu/runpod-key-check.ts', 'src/app/api/cloud-gpu/gpus/route.ts']) {
            const s = readFileSync(path.join(ROOT, f), 'utf8');
            expect(s, f).not.toMatch(/Settings → Keys/);
            expect(s, f).toContain('Settings → Run your own server → Cloud GPU');
        }
    });
});
