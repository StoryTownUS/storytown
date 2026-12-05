// @vitest-environment jsdom
/* Owner choice A (2026-12-02): an X-Ray viewer whose sign-in check can't reach the cloud sees the plain
   "try again" line, never "page not found"; an outsider still gets "page not found". fetch is a stub. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ Authorization: 'Bearer t' }) }));
const nf = vi.hoisted(() => ({ n: 0 }));
vi.mock('next/navigation', () => ({ notFound: () => { nf.n++; throw new Error('NEXT_NOT_FOUND'); }, useRouter: () => ({ push() {}, replace() {} }), useSearchParams: () => new URLSearchParams(), usePathname: () => '/observability' }));
vi.mock('@/vendor/langfuse/trace-graph-view/components/TraceGraphView', () => ({ TraceGraphView: () => null }));
import ObservabilityClient from '@/app/observability/ObservabilityClient';

let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

async function mountWith(xray: () => Promise<Response>) {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        if (String(url).startsWith('/api/observability/ad?')) return new Response('Not Found', { status: 404 });
        if (String(url).startsWith('/api/observability/xray')) return xray();
        return new Response('{}', { status: 200 });
    }));
    await act(async () => { root.render(<ObservabilityClient />); });
    for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    return host.textContent ?? '';
}

describe('X-Ray viewer during a sign-in outage (owner choice A)', () => {
    it('503 from the X-Ray check → the plain "can\'t reach sign-in" line, not "page not found"', async () => {
        const t = await mountWith(async () => new Response(JSON.stringify({ ok: false, error: "StoryTown can't reach sign-in right now — your data is safe" }), { status: 503 }));
        expect(t).toContain("can't reach sign-in");
        expect(t.toLowerCase()).not.toContain('not found');
    });
    it('the request never reaches the server → "check your connection", not "page not found"', async () => {
        const t = await mountWith(async () => { throw new TypeError('Failed to fetch'); });
        expect(t).toContain("Couldn't reach StoryTown");
        expect(t.toLowerCase()).not.toContain('not found');
    });
    it('an outsider (404 from both) still gets Next\'s own "page not found"', async () => {
        nf.n = 0;
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        let t = '';
        try { t = await mountWith(async () => new Response('Not Found', { status: 404 })); } catch { /* the 404 throw */ }
        err.mockRestore();
        expect(nf.n).toBeGreaterThan(0);
        expect(t).not.toContain("can't reach sign-in");
    });
});
