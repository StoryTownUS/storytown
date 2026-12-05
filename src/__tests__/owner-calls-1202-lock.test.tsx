// @vitest-environment jsdom
/* LOCKS — two owner decisions, 2026-12-02: (1) a guest account has no research switch and the database refuses turning
   it off; (2) the Run map's "Failed only" lists real failures only (level error). */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import type { ReactElement } from 'react';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const h = vi.hoisted(() => ({ guest: false, rpcError: null as string | null, toasts: [] as string[], user: { id: 'u1', email: 'a@b.c', user_metadata: {} } }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ planKnown: true, user: h.user, tier: 'free', refreshTier: async () => 'free' }) }));
vi.mock('@/lib/guest-pass-client', () => ({ getCachedGuestPassStatus: () => ({ guest: h.guest }) }));
vi.mock('@/components/settings/CloudStorageMeter', () => ({ default: () => null }));
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { research_consent: true }, error: null }) }) }) }),
    rpc: async () => ({ data: h.rpcError ? null : 0, error: h.rpcError ? { message: h.rpcError } : null }),
}) }));
vi.mock('sonner', () => ({ toast: { error: (m: string) => h.toasts.push(m), success: () => {} } }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));
vi.mock('@/vendor/langfuse/trace-graph-view/components/TraceGraphView', () => ({ TraceGraphView: () => null }));

import PlanTab from '@/components/settings/PlanTab';
import { GUEST_RECORD_LINE } from '@/lib/assistant-director/recorded-accounts';
import { RESEARCH_CONSENT_LABEL } from '@/lib/research-consent';
import { RunMapView } from '@/app/observability/RunMapView';
import { adTurnCounts, type RunTurnLine } from '@/lib/observability/run-map';

let host: HTMLDivElement;
let root: Root;
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function mount(el: ReactElement) {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => { root.render(el); });
    await flush();
}
const q = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); h.guest = false; h.rpcError = null; h.toasts = []; });

describe('guests have no research switch', () => {
    it('guest → no switch, only the line', async () => {
        h.guest = true;
        await mount(<PlanTab />);
        expect(q('plan-research-toggle')).toBeNull();
        expect(q('plan-research')?.textContent).toBe(GUEST_RECORD_LINE);
    });
    it('normal account → the switch as before, no guest line', async () => {
        await mount(<PlanTab />);
        expect(q('plan-research-toggle')?.getAttribute('aria-checked')).toBe('true');
        expect(q('plan-research')?.textContent).toContain(RESEARCH_CONSENT_LABEL);
        expect(q('plan-guest-recorded')).toBeNull();
    });
    it('the guest status arriving after the tab opened removes the switch', async () => {
        await mount(<PlanTab />);
        h.guest = true;
        await act(async () => { window.dispatchEvent(new CustomEvent('provider-keys-changed')); });
        expect(q('plan-research-toggle')).toBeNull();
    });
    it('a refused call is said in plain words (on the line and as a toast); the switch stays on', async () => {
        h.rpcError = 'A guest account cannot turn research off';
        await mount(<PlanTab />);
        await act(async () => { q('plan-research-toggle')!.click(); });
        await flush();
        expect(q('plan-research-error')?.textContent).toContain(h.rpcError);
        expect(h.toasts).toEqual([expect.stringContaining(h.rpcError)]);
        expect(q('plan-research-toggle')?.getAttribute('aria-checked')).toBe('true');
    });
    it('migration 036: the RPC refuses before it deletes; a direct update is refused too; on/off guests alike', () => {
        const sql = readFileSync('supabase/migrations/036_guest_research_stays_on.sql', 'utf8');
        const rpc = sql.slice(sql.indexOf('FUNCTION public.set_research_consent'), sql.indexOf('$$;'));
        expect(rpc).toMatch(/p_on IS NOT TRUE AND EXISTS \(SELECT 1 FROM public\.guest_passes g WHERE g\.user_id = uid\) THEN\s+RAISE EXCEPTION 'A guest account cannot turn research off'/);
        expect(rpc.indexOf('A guest account')).toBeLessThan(rpc.indexOf('DELETE FROM'));
        expect(sql).toMatch(/auth\.uid\(\) = OLD\.id\s+AND EXISTS \(SELECT 1 FROM public\.guest_passes/);
        expect(sql).toMatch(/BEFORE UPDATE OF research_consent ON public\.user_tiers/);
        expect(sql).not.toMatch(/g\.active/);
        // Everything 018's RPC did is still there, unchanged.
        const old = readFileSync('supabase/migrations/018_ad_full_record.sql', 'utf8');
        const oldFn = old.slice(old.indexOf('FUNCTION public.set_research_consent'));
        for (const l of oldFn.slice(0, oldFn.indexOf('$$;')).split('\n')) expect(rpc).toContain(l);
    });
});

describe('Run map "Failed only" = real failures only', () => {
    const at = (ms: number) => new Date(Date.now() - ms).toISOString();
    const turns: RunTurnLine[] = [
        { sessionId: 's1', turn: 1, at: at(3_600_000), words: 'A warning', level: 'warning', ended: true },
        { sessionId: 's2', turn: 1, at: at(3_700_000), words: 'A question', level: 'question', ended: true, asked: 1 },
        { sessionId: 's3', turn: 1, at: at(3_800_000), words: 'A failure', level: 'error', ended: true },
    ];
    it('shows the error turn; hides the warning-only and question-only turns; the X-Ray counts the same', async () => {
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(
            new URL(url, 'http://x').searchParams.get('session')
                ? { ok: true, sessionId: 's1', turn: 1, turnId: 't', code: { repo: null, sha: null, note: null }, steps: [] }
                : { ok: true, turns, note: null }), { status: 200 })));
        await mount(<RunMapView days={7} />);
        await act(async () => { [...host.querySelectorAll('button')].find((b) => b.textContent === 'Failed only')!.click(); });
        await flush();
        const shown = [...host.querySelectorAll('[data-testid="rm-turn"]')].map((b) => b.textContent);
        expect(shown).toEqual([expect.stringContaining('A failure')]);
        expect(adTurnCounts(turns).failed).toBe(1);
    });
});
