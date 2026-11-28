// @vitest-environment jsdom
/* LOCK — SECURITY HARDENING 2 (owner 2026-11-27: "the three seem important, activate them"). See LOCKS.md.
 * 1. CSP is ENFORCED (Content-Security-Policy) + a stricter Report-Only copy (no bare https: in connect-src);
 *    connect-src allows data: and blob: (our own chunks fetch them); CSP_ENFORCE=false = back to report-only.
 * 2. Robot check: NEXT_PUBLIC_TURNSTILE_SITE_KEY set → the sign-in form shows Turnstile and its token reaches
 *    Supabase as captchaToken; unset (or the personal copy) → no widget, sign-in exactly as before. */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { NextRequest } from 'next/server';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fakeAuth = vi.hoisted(() => ({
    getSession: vi.fn(async () => ({ data: { session: null } })),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe() {} } } })),
    signInWithPassword: vi.fn(async (_a: unknown) => ({ error: null })),
    signUp: vi.fn(async (_a: unknown) => ({ error: null })),
}));
vi.mock('@/lib/supabase', async (orig) => ({ ...(await orig<object>()), supabase: { auth: fakeAuth } }));
// The real widget loads Cloudflare's script; stand-in answers at once with a fixed token.
vi.mock('@marsidev/react-turnstile', () => ({
    Turnstile: React.forwardRef(function T(p: { onSuccess?: (t: string) => void }, _r) {
        React.useEffect(() => { p.onSuccess?.('tok-123'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
        return <div data-testid="turnstile" />;
    }),
}));

const SAAS = () => {
    vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abcdefghijklmnop.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-test-key');
};
// Mounted pages are unmounted after each test: the Welcome page's typewriter keeps setting state on timers, and a
// root left mounted fires after the test page is gone ("window is not defined" on GitHub's runner).
const roots: Array<ReturnType<typeof createRoot>> = [];
afterEach(() => { act(() => { roots.splice(0).forEach((r) => r.unmount()); }); vi.unstubAllEnvs(); vi.clearAllMocks(); document.body.innerHTML = ''; });

const headersFor = async () => {
    vi.resetModules();
    const { middleware } = await import('@/middleware');
    return (await middleware(new NextRequest('https://app.example/write'))).headers;
};
const connectSrc = (csp: string | null) => csp?.split('; ').find(d => d.startsWith('connect-src ')) ?? '';

describe('LOCK 1: CSP enforced', () => {
    it('sends the enforced header + a stricter report-only copy; both report to /api/csp-report', async () => {
        SAAS();
        const h = await headersFor();
        const enforced = h.get('content-security-policy'), strict = h.get('content-security-policy-report-only');
        expect(enforced).toBeTruthy();
        expect(strict).toBeTruthy();
        for (const p of [enforced!, strict!]) {
            expect(p).toContain('report-uri /api/csp-report');
            expect(connectSrc(p).split(' ')).toEqual(expect.arrayContaining(['data:', 'blob:']));
            expect(p).toMatch(/script-src [^;]*https:\/\/challenges\.cloudflare\.com/);
            expect(p).toMatch(/frame-src [^;]*https:\/\/challenges\.cloudflare\.com/);
            expect(p).toMatch(/script-src [^;]*'wasm-unsafe-eval'/);
        }
        expect(connectSrc(enforced).split(' ')).toContain('https:');   // a rented GPU's typed https host
        expect(connectSrc(strict).split(' ')).not.toContain('https:');  // the learning copy names hosts
    });
    it('kill switch: CSP_ENFORCE=false → report-only only', async () => {
        SAAS(); vi.stubEnv('CSP_ENFORCE', 'false');
        const h = await headersFor();
        expect(h.get('content-security-policy')).toBeNull();
        expect(connectSrc(h.get('content-security-policy-report-only'))).toContain('blob:');
    });
});

async function submitEmailForm(): Promise<HTMLElement> {
    vi.resetModules();
    const { AuthProvider } = await import('@/lib/auth');
    const { I18nProvider } = await import('@/lib/i18n');
    const { default: WelcomePage } = await import('@/components/WelcomePage');
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host); roots.push(root);
    await act(async () => { root.render(<I18nProvider><AuthProvider><WelcomePage /></AuthProvider></I18nProvider>); });
    await act(async () => { (host.querySelector('.welcome-email-toggle') as HTMLButtonElement).click(); });
    const [email, pw] = Array.from(host.querySelectorAll('input')) as HTMLInputElement[];
    const set = (el: HTMLInputElement, v: string) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    await act(async () => { set(email, 'a@b.co'); set(pw, 'secret123'); });
    await act(async () => { (host.querySelector('form') as HTMLFormElement).requestSubmit(); });
    return host;
}

describe('LOCK 2: Turnstile at sign-in', () => {
    it('site key set → widget shown and its token reaches Supabase as captchaToken', async () => {
        SAAS(); vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
        const host = await submitEmailForm();
        expect(host.querySelector('[data-testid="turnstile"]')).toBeTruthy();
        expect(fakeAuth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.co', password: 'secret123', options: { captchaToken: 'tok-123' } });
    });
    it('site key unset → no widget, sign-in exactly as before', async () => {
        SAAS(); vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '');
        const host = await submitEmailForm();
        expect(host.querySelector('[data-testid="turnstile"]')).toBeNull();
        expect(fakeAuth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.co', password: 'secret123' });
    });
    it('personal copy → no widget even with a key', async () => {
        vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', 'personal'); vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
        const { turnstileSiteKey } = await import('@/lib/auth');
        expect(turnstileSiteKey()).toBeNull();
    });
});
