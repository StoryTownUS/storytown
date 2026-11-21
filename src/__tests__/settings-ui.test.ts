/**
 * Settings window (Job 48) — the pure rules behind the redesigned Settings.
 * Honest key status, added-first order, plain capability words, window size,
 * local AD model fit, and the source-level shape of the window (tab order, no "Billing",
 * no orange, BYOK save path unchanged).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    plainCapabilities, overviewItems, keyTail, keyStatus, parseKeyChecks, recordKeyCheck, loadKeyChecks,
    sortAddedFirst, clampWindowSize, parseWindowSize, saveWindowSize, loadWindowSize, WINDOW_MIN,
    LOCAL_AD_MODELS, bestFitModel, isDedicatedGpu, describeComputer, cleanGpuName, isNetworkReason,
    KEY_CHECKS_STORAGE,
} from '@/lib/settings-ui';
import { DEFAULT_LOCAL_MODEL } from '@/lib/assistant-director/local-ai-config';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { groupManifestsByOrg } from '@/components/settings/OrgCard';

// A tiny in-memory localStorage (this suite runs in node).
if (typeof globalThis.localStorage === 'undefined') {
    const mem = new Map<string, string>();
    (globalThis as { localStorage?: Storage }).localStorage = {
        getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
        setItem: (k: string, v: string) => { mem.set(k, String(v)); },
        removeItem: (k: string) => { mem.delete(k); },
        clear: () => mem.clear(),
        key: (i: number) => [...mem.keys()][i] ?? null,
        get length() { return mem.size; },
    } as Storage;
}

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('plain capability words', () => {
    it('turns ids into deduped plain words in a fixed order', () => {
        expect(plainCapabilities(['llm-chat', 'text-to-video', 'text-to-image', 'image-edit'])).toEqual(['Pictures', 'Video', 'Writing']);
        expect(plainCapabilities(['upscale', 'text-to-speech', 'text-to-image', 'image-to-video'])).toEqual(['Pictures', 'Video', 'Voice', 'Upscale']);
    });
    it('never shows a raw id', () => {
        expect(plainCapabilities(['some-new-cap'])).toEqual([]);
    });
    it('every live provider in the registry gets at least one plain word', () => {
        for (const g of groupManifestsByOrg(PROVIDERS).filter(g => !g.comingSoon)) {
            const words = plainCapabilities(g.manifests.flatMap(m => m.capabilities));
            expect(words.length, g.organization).toBeGreaterThan(0);
        }
    });
});

describe('overview line', () => {
    it('lists only covered categories with their provider counts', () => {
        const items = overviewItems([
            { category: 'image', available: true, providers: ['a', 'b'] },
            { category: 'video', available: false, providers: [] },
            { category: 'llm', available: true, providers: ['c'] },
        ]);
        expect(items).toEqual([{ label: 'Image', count: 2 }, { label: 'Writing', count: 1 }]);
    });
});

describe('key status — honest', () => {
    beforeEach(() => localStorage.clear());
    const KEY = 'sk-test-1234567890BEQA';

    it('no key → Not added', () => {
        expect(keyStatus(undefined, undefined)).toEqual({ kind: 'none', text: 'Not added' });
        expect(keyStatus('   ', undefined).kind).toBe('none');
    });
    it('a saved key that was never checked says Added, never Working', () => {
        const st = keyStatus(KEY, undefined);
        expect(st.kind).toBe('added');
        expect(st.text).toBe('Added · ••••BEQA');
    });
    it('Working only when THIS key passed', () => {
        const checks = recordKeyCheck({}, 'googleKey', KEY, true);
        expect(keyStatus(KEY, checks.googleKey)).toEqual({ kind: 'working', text: 'Working · ••••BEQA' });
        // a different key in the same field → the old check doesn't count
        expect(keyStatus('sk-other-99999999ZZZZ', checks.googleKey).kind).toBe('added');
    });
    it('a refused key says why', () => {
        const checks = recordKeyCheck({}, 'falKey', KEY, false, 'Invalid API key');
        expect(keyStatus(KEY, checks.falKey)).toEqual({ kind: 'failed', text: "Didn't work — Invalid API key" });
    });
    it("a check that couldn't reach the provider is NOT a bad key", () => {
        const checks = recordKeyCheck({}, 'falKey', KEY, false, 'Validation error: Failed to fetch');
        const st = keyStatus(KEY, checks.falKey);
        expect(st.kind).toBe('unchecked');
        expect(st.text).toContain("couldn't check");
        expect(isNetworkReason('TypeError: NetworkError when attempting to fetch resource.')).toBe(true);
        expect(isNetworkReason('Invalid API key')).toBe(false);
    });
    it('checking shows Checking…', () => {
        expect(keyStatus(KEY, undefined, true).kind).toBe('checking');
    });
    it('the check record never holds the key itself — only its last 4', () => {
        recordKeyCheck({}, 'googleKey', KEY, true, undefined, 1000);
        const raw = localStorage.getItem(KEY_CHECKS_STORAGE)!;
        expect(raw).not.toContain(KEY);
        expect(raw).not.toContain('sk-test');
        expect(loadKeyChecks()).toEqual({ googleKey: { ok: true, tail: 'BEQA', at: 1000 } });
    });
    it('short keys get no tail (nothing to recognise them by)', () => {
        expect(keyTail('abc')).toBe('');
    });
    it('bad stored data reads as empty, not a crash', () => {
        expect(parseKeyChecks('nope')).toEqual({});
        expect(parseKeyChecks('[]')).toEqual({});
        expect(parseKeyChecks('{"x":{"ok":"yes"}}')).toEqual({});
    });
});

describe('key line order', () => {
    it('added keys first, otherwise registry order (stable)', () => {
        const rows = ['Google', 'fal.ai', 'OpenAI', 'BFL', 'Kling'];
        const added = new Set(['BFL', 'Google']);
        expect(sortAddedFirst(rows, r => added.has(r))).toEqual(['Google', 'BFL', 'fal.ai', 'OpenAI', 'Kling']);
    });
});

describe('window size', () => {
    beforeEach(() => localStorage.clear());
    it('clamps between the minimum and the screen', () => {
        expect(clampWindowSize({ width: 100, height: 100 }, { width: 1440, height: 900 })).toEqual(WINDOW_MIN);
        expect(clampWindowSize({ width: 5000, height: 5000 }, { width: 1440, height: 900 })).toEqual({ width: 1392, height: 852 });
        expect(clampWindowSize({ width: 800.4, height: 700.6 }, { width: 1440, height: 900 })).toEqual({ width: 800, height: 701 });
    });
    it('remembers the size', () => {
        expect(loadWindowSize()).toBeNull();
        saveWindowSize({ width: 900.2, height: 700 });
        expect(loadWindowSize()).toEqual({ width: 900, height: 700 });
    });
    it('ignores junk', () => {
        expect(parseWindowSize('{"width":-1,"height":5}')).toBeNull();
        expect(parseWindowSize('x')).toBeNull();
    });
});

describe('local Assistant Director models', () => {
    it('the list includes the model the AD uses by default', () => {
        expect(LOCAL_AD_MODELS.map(m => m.id)).toContain(DEFAULT_LOCAL_MODEL);
    });
    it('picks the big model only for 8+ GB AND a real graphics card', () => {
        const big = LOCAL_AD_MODELS.reduce((a, b) => (a.needsMemoryGb > b.needsMemoryGb ? a : b));
        const small = LOCAL_AD_MODELS.reduce((a, b) => (a.needsMemoryGb < b.needsMemoryGb ? a : b));
        expect(bestFitModel(LOCAL_AD_MODELS, 8, true)?.id).toBe(big.id);
        expect(bestFitModel(LOCAL_AD_MODELS, 8, false)?.id).toBe(small.id);
        expect(bestFitModel(LOCAL_AD_MODELS, 4, true)?.id).toBe(small.id);
        expect(bestFitModel(LOCAL_AD_MODELS, null, true)?.id).toBe(small.id);
        expect(bestFitModel([], 8, true)).toBeNull();
    });
    it('knows a graphics card of its own', () => {
        expect(isDedicatedGpu('NVIDIA GeForce RTX 3090')).toBe(true);
        expect(isDedicatedGpu('AMD Radeon RX 7900 XTX')).toBe(true);
        expect(isDedicatedGpu('Intel(R) UHD Graphics 620')).toBe(false);
        expect(isDedicatedGpu(null)).toBe(false);
    });
    it('describes the computer without inventing numbers', () => {
        expect(describeComputer(8, 'NVIDIA GeForce RTX 3090')).toBe('8+ GB memory · NVIDIA GeForce RTX 3090');
        expect(describeComputer(4, null)).toBe('4 GB memory');
        expect(describeComputer(undefined, null)).toContain("can't read");
    });
    it('cleans the WebGL renderer string', () => {
        expect(cleanGpuName('ANGLE (NVIDIA, NVIDIA GeForce RTX 3090 Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('NVIDIA GeForce RTX 3090');
        expect(cleanGpuName('NVIDIA GeForce RTX 3090/PCIe/SSE2')).toBe('NVIDIA GeForce RTX 3090');
        expect(cleanGpuName('')).toBeNull();
    });
});

describe('Settings window — shape (source)', () => {
    const panel = src('src/components/SettingsPanel.tsx');
    const css = src('src/styles/settings-window.css');

    it('tabs are shown alphabetically by label (owner 2026-11-05), whatever order they are listed in', () => {
        // H-RUN-60: the tab list lives in lib/settings-tabs.ts (one list for the panel; the AD's openSettings was removed by owner 2026-11-11).
        const labels = [...src('src/lib/settings-tabs.ts').matchAll(/\{ id: '[a-z]+', label: '([^']+)' \}/g)].map(m => m[1]);
        expect(labels).toHaveLength(8); // + Training (owner 2026-11-19: Training lives in Settings, not the Visualize menu)
        expect(panel).toMatch(/\.sort\(\(a, b\) => a\.label\.localeCompare\(b\.label\)\)/);
        expect([...labels].sort((a, b) => a.localeCompare(b))).toEqual(
            ['Access', 'Appearance', 'Assistant Director', 'Authorship', 'Plan', 'Profile', 'Training', 'Usage']);
    });
    it('never calls a tab "Billing"', () => {
        expect(panel).not.toMatch(/label: 'Billing'/);
    });
    it('no orange in the window palette', () => {
        expect(css).not.toMatch(/#f76b15|#ff9030|#e8823a|#f5a623|:\s*orange\b/i);
        expect(src('src/components/settings/ADSettingsTab.tsx')).not.toMatch(/#e8823a/i);
    });
    it('the window is resizable and remembers its size', () => {
        expect(css).toMatch(/resize:\s*both/);
        expect(panel).toContain('useSettingsWindowSize');
    });
    it('keys still save through the same BYOK path (saveProviderConfig) with the loud unmapped-key error', () => {
        expect(panel).toMatch(/const saveGroupKey[\s\S]*resolveGroupConfigField[\s\S]*appToast\.error[\s\S]*saveProviderConfig\(updated\)/);
    });
    it('Usage: the four sections start collapsed', () => {
        for (const name of ['By provider', 'By project', 'Recent calls']) {
            const m = panel.match(new RegExp(`<Fold name="${name}"[^>]*>`));
            expect(m, name).toBeTruthy();
            expect(m![0]).not.toContain('defaultOpen');
        }
        expect(src('src/components/settings/CloudStorageMeter.tsx')).toMatch(/<Fold name="Cloud storage"(?![^>]*defaultOpen)/);
    });
});

import { windowPlacement } from '@/lib/settings-ui';
describe('windowPlacement: pinned top-left so the corner follows the pointer', () => {
    it('centres once, max size reaches the screen edge from where it sits', () => {
        const p = windowPlacement({ width: 760, height: 640 }, { width: 1440, height: 900 });
        expect(p).toEqual({ left: 340, top: 130, maxWidth: 1440 - 340 - 24, maxHeight: 900 - 130 - 24 });
    });
    it('a window as big as the screen sits at the margin', () => {
        const p = windowPlacement({ width: 1392, height: 852 }, { width: 1440, height: 900 });
        expect(p.left).toBe(24); expect(p.top).toBe(24); expect(p.maxWidth).toBe(1392); expect(p.maxHeight).toBe(852);
    });
});

import { clampWindowPosition } from '@/lib/settings-ui';
describe('clampWindowPosition: a moved window stays reachable', () => {
    const vp = { width: 1440, height: 900 }, size = { width: 760, height: 640 };
    it('free inside the screen', () => expect(clampWindowPosition({ left: 100, top: 50 }, size, vp)).toEqual({ left: 100, top: 50 }));
    it('top bar never goes above the screen', () => expect(clampWindowPosition({ left: 100, top: -300 }, size, vp).top).toBe(0));
    it('keeps a grab-able strip on the left and right', () => {
        expect(clampWindowPosition({ left: -5000, top: 0 }, size, vp).left).toBe(80 - 760);
        expect(clampWindowPosition({ left: 5000, top: 0 }, size, vp).left).toBe(1440 - 80);
    });
});
