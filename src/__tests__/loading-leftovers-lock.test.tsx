// @vitest-environment jsdom
/**
 * LOCK (muybridge-menus-one-action, owner GO 2026-11-29) — two leftovers of loading-everywhere + the see-through pop-ups:
 *  1. ui/popover · tooltip · hover-card · navigation-menu paint with bg-popover. The --popover tokens lived only inside
 *     .edit-page-container AND Tailwind v4 had no --color-popover, so the class drew nothing anywhere (see-through).
 *     Now: the tokens at :root in BOTH themes + the @theme inline mapping.
 *  2. Settings → Usage: a failed usage read shows the plain error line, never "no calls" (useUsageData `error`).
 *  3. Training Studio: a failed plan read shows only PLAN_READ_ERROR_LINE (the detail → console.error).
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/usage-events', () => ({
    loadUsageEvents: vi.fn(async () => { throw new Error('fetch failed: ECONNRESET'); }),
    sumProjectSpend: vi.fn(),
}));
import { useUsageData, USAGE_READ_ERROR_LINE } from '@/hooks/useUsageData';

const css = readFileSync('src/app/globals.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const blocks = (sel: string) => [...css.matchAll(new RegExp(`(^|[}\\s])${sel.replace(/[[\]"]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'gm'))].map((m) => m[2]).join('\n');
const POPUP_TOKENS = ['--popover', '--popover-foreground', '--card', '--card-foreground', '--muted-foreground', '--border', '--background', '--foreground'];

describe('pop-ups are solid in the whole app, both themes', () => {
    it.each([':root[data-theme="dark"]', ':root[data-theme="light"]'])('%s defines the pop-up tokens', (sel) => {
        const b = blocks(sel);
        for (const t of POPUP_TOKENS) expect(b, `${sel} ${t}`).toMatch(new RegExp(`${t}\\s*:`));
    });
    it('Tailwind has bg-popover / text-popover-foreground / bg-card (an @theme entry, else the class draws nothing)', () => {
        const theme = [...css.matchAll(/@theme[^{]*\{([^}]*)\}/g)].map((m) => m[1]).join('\n');
        for (const t of ['popover', 'popover-foreground', 'card', 'card-foreground']) expect(theme).toMatch(new RegExp(`--color-${t}\\s*:\\s*var\\(--${t}\\)`));
    });
    it('the app\'s orange --accent is NOT turned into the shadcn grey at :root', () => {
        expect(blocks(':root[data-theme="dark"]')).not.toMatch(/(^|\s)--accent\s*:/);
    });
});

let root: Root | null = null;
afterEach(() => { if (root) { act(() => root!.unmount()); root = null; } });

describe('Settings → Usage says when the read failed', () => {
    it('useUsageData: a failed read = the plain error line, no stats (never "no calls")', async () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        let out: ReturnType<typeof useUsageData> | null = null;
        function Probe() { out = useUsageData('all', 'month'); return null; }
        const host = document.createElement('div');
        root = createRoot(host);
        await act(async () => { root!.render(<Probe />); });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        expect(out!.loading).toBe(false);
        expect(out!.error).toBe(USAGE_READ_ERROR_LINE);
        expect(out!.stats).toBeNull();
        expect(USAGE_READ_ERROR_LINE).not.toMatch(/ECONNRESET|fetch/);
        expect(err).toHaveBeenCalled(); // the detail goes to the console
        err.mockRestore();
    });
    it('the Usage tab shows that line (alert) and uses it in its empty lists', () => {
        const panel = readFileSync('src/components/SettingsPanel.tsx', 'utf8');
        expect(panel).toMatch(/usageError && !aiLoading && <p className="stw-err" role="alert" data-testid="usage-read-error">\{usageError\}<\/p>/);
        expect(panel.match(/usageEmpty\('/g)?.length).toBe(3);
    });
});

describe('Training Studio plan-read error', () => {
    it('shows only PLAN_READ_ERROR_LINE; the technical detail goes to console.error', () => {
        const ts = readFileSync('src/components/training/TrainingStudio.tsx', 'utf8');
        expect(ts).toMatch(/\{PLAN_READ_ERROR_LINE\}/);
        expect(ts).not.toMatch(/\(\{tierError\}\)/);
        expect(ts).toMatch(/console\.error\([^)]*tierError\)/);
    });
});
