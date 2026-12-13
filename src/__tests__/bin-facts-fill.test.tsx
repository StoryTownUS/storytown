// @vitest-environment jsdom
/**
 * LOCK — bin-facts-fill (live bug 2026-12-08): an open Bin reads every unread file's real size by itself — no Get Info
 * needed — and ONE vault read that never answers can't stop the others: it times out, says so loudly, and is marked
 * "couldn't read".
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('@/components/ImageEditor', () => ({ ImageEditor: () => null }));
vi.mock('@/lib/media-url-cache', () => ({
    resolveMediaUrls: async () => new Map(),
    resolveThumbUrl: async () => null,
    getCachedMediaUrl: () => undefined,
    getCachedMimeType: () => undefined,
}));
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);
const vault = new Map<string, Blob | 'hang'>();
vi.mock('@/lib/media-store', async (orig) => ({
    ...(await orig<object>()),
    getMedia: (k: string) => { const v = vault.get(k); return v === 'hang' ? new Promise(() => {}) : Promise.resolve(v ?? null); },
}));

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import BinDrawer from '@/components/vpb/BinDrawer';
import { useProjectStore } from '@/stores/project-store';
import { BIN_FACTS_TIMEOUT_MS } from '@/lib/bin-file-facts';
import type { BinAsset } from '@/lib/schema';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const sizes: Record<number, [number, number]> = { 11: [1914, 810], 12: [4420, 1872], 13: [1280, 720] };
(globalThis as Record<string, unknown>).createImageBitmap = async (b: Blob) => {
    const [width, height] = sizes[b.size]; return { width, height, close() {} };
};

const ps = () => useProjectStore.getState();
let root: Root | null = null;
let host: HTMLDivElement;
const tick = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const lines = () => [...document.querySelectorAll('[data-bin-line]')].map((e) => e.textContent);

function mount(ids: string[]) {
    ps().newProject('Facts fill');
    ids.forEach((id, i) => ps().addBinAsset({ id, mediaKey: `gen:${id}`, type: 'gen', label: `File ${id}`, createdAt: i + 1 } as BinAsset));
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    return act(async () => { root!.render(<BinDrawer open onClose={() => {}} />); });
}

beforeEach(() => { vi.useFakeTimers(); vault.clear(); });
afterEach(async () => { await act(async () => { root?.unmount(); }); root = null; host.remove(); vi.useRealTimers(); });

describe('an open Bin fills every tile size by itself', () => {
    it('3 unread files → all 3 tiles say W × H, no Get Info', async () => {
        ['a1', 'a2', 'a3'].forEach((id, i) => vault.set(`gen:${id}`, new Blob([PNG.slice(0, 11 + i)], { type: 'image/png' })));
        await mount(['a1', 'a2', 'a3']);
        for (let i = 0; i < 10; i++) await tick(10);
        expect(lines().sort()).toEqual(['1280 × 720', '1914 × 810', '4420 × 1872']);
        expect(ps().project!.binAssets!.every((a) => a.facts?.checked)).toBe(true);
    });

    it('one vault read that never answers: the others still fill; that one times out loudly as "couldn\'t read"', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vault.set('gen:h1', 'hang');
        vault.set('gen:h2', new Blob([PNG.slice(0, 11)], { type: 'image/png' }));
        vault.set('gen:h3', new Blob([PNG.slice(0, 12)], { type: 'image/png' }));
        await mount(['h1', 'h2', 'h3']);
        await tick(BIN_FACTS_TIMEOUT_MS + 10);
        for (let i = 0; i < 10; i++) await tick(10);
        expect(lines().sort()).toEqual(['1914 × 810', '4420 × 1872', "couldn't read the file"]);
        const hung = ps().project!.binAssets!.find((a) => a.id === 'h1')!;
        expect(hung.facts).toMatchObject({ checked: true, unread: true });
        expect(warn.mock.calls.some((c) => /File h1.*couldn't read/i.test(String(c[0])))).toBe(true);
        warn.mockRestore();
    });
});
