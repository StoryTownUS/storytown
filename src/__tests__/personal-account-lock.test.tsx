// @vitest-environment jsdom
/* LOCK — PERSONAL COPY = ONE FREE STORY TOWN SIGN-IN AT FIRST LAUNCH (owner 2026-11-24: "it's free, but you gotta
 * sign in … just once you install it"). Never locks the user out afterwards (signed out, token dead, server down,
 * offline → the app still opens, Settings says "not connected (reason)"). With the account, the authorship log +
 * witness go to OUR live server with the account token (forwarded by this copy's own server). The live site is
 * unchanged. See LOCKS.md. */
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));
// requireUser's SaaS branch asks Supabase who the token is — a fake that answers for an OAuth token.
const getUser = vi.hoisted(() => vi.fn());
const updateUserById = vi.hoisted(() => vi.fn());
vi.mock('@supabase/supabase-js', async (orig) => ({
    ...(await orig<object>()),
    createClient: () => ({ auth: { getUser, admin: { updateUserById } } }),
}));

import PersonalAccountGate from '@/components/personal-account/PersonalAccountGate';
import { accountLine, accountStatus, accountToken, everSignedIn, finishSignIn, signOutAccount, startSignIn, NOT_CONNECTED_TAIL } from '@/lib/personal-account/account';
import { redirectUriFor } from '@/lib/personal-account/config';
import { POST as logPOST } from '@/app/api/authorship/log/route';
import { POST as witnessPOST } from '@/app/api/authorship/witness/route';
import { POST as acctPOST, GET as acctGET } from '@/app/api/personal-account/route';
import { requireUser } from '@/lib/auth-guard';
import { agreeLicence, licenceAgreement, licenceLine, recordLicence } from '@/lib/personal-account/licence';
import { LICENCE_VERSION } from '@/lib/personal-account/config';
import { GET as licGET, POST as licPOST } from '@/app/api/personal-account/licence/route';

const ROOT = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

const PERSONAL = () => {
    vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', 'personal');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_STORYTOWN_OAUTH_CLIENT_ID', 'client-123');
    vi.stubEnv('NEXT_PUBLIC_STORYTOWN_ACCOUNT_URL', 'https://live.example');
    vi.stubEnv('NEXT_PUBLIC_STORYTOWN_ACCOUNT_AUTH_URL', 'https://auth.example');
};
const SAAS = () => {
    vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abcdefghijklmnop.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-test-key');
};

/** A token shaped like Supabase's (payload readable; the signature is not checked on this computer). */
const fakeJwt = (claims: object) => `x.${btoa(JSON.stringify(claims)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.y`;
const signIn = (expiresInMs = 3600_000) => localStorage.setItem('storytown-account', JSON.stringify({
    access_token: fakeJwt({ email: 'maya@example.com', user_metadata: { full_name: 'Maya' } }), refresh_token: 'r1',
    expires_at: Date.now() + expiresInMs, email: 'maya@example.com', name: 'Maya',
}));

async function mount(): Promise<{ host: HTMLElement; unmount: () => void }> {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(<PersonalAccountGate><div data-testid="the-app">app</div></PersonalAccountGate>); });
    return { host, unmount: () => { act(() => root.unmount()); host.remove(); } };
}

const logItem = { projectId: 'p1', chain: 'abcdefghijklmnop', seq: 0, hash: `sha256:${'a'.repeat(64)}` };
const post = (url: string, body: unknown, token?: string) => new NextRequest(url, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
});

const memStore = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)); }, removeItem: (k: string) => { m.delete(k); }, clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
beforeEach(() => { vi.stubGlobal('localStorage', memStore()); vi.stubGlobal('sessionStorage', memStore()); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('personal copy: one sign-in, at first launch only', () => {
    it('no account ever → the first-launch screen BEFORE the app (sign in + create account + the plain line)', async () => {
        PERSONAL();
        const { host, unmount } = await mount();
        expect(host.querySelector('[data-testid="the-app"]')).toBeNull();
        expect(host.querySelector('[data-testid="personal-sign-in"]')?.textContent).toBe('Sign in with Story Town (free)');
        expect(host.querySelector('[data-testid="personal-create-account"]')?.textContent).toBe('Create a free account');
        expect(host.textContent).toContain('Your work stays on this computer. The account is used for your proof of authorship and for updates — it records which version you run and the last day you opened Story Town.');
        unmount();
    });

    it('NEVER LOCKS OUT: signed in once → the app opens; after Sign out, a dead token or our server down it still opens', async () => {
        PERSONAL();
        signIn(-60_000); // token expired
        agreeLicence();
        vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); })); // nothing answers
        let m = await mount();
        expect(m.host.querySelector('[data-testid="the-app"]')).not.toBeNull();
        m.unmount();
        const st = await accountStatus();
        expect(st).toMatchObject({ signedIn: true, connected: false, email: 'maya@example.com' });
        expect(accountLine(st)).toMatch(/^Story Town account: not connected \(.+\)\. Your record and Bitcoin stamps still work\.$/);
        // Owner 2026-11-27: signing out sends you back to the welcome screen (shared computer, one person one account).
        signOutAccount();
        expect(everSignedIn()).toBe(false);
        expect(localStorage.getItem('storytown-licence')).toBeNull();
        m = await mount();
        expect(m.host.querySelector('[data-testid="the-app"]')).toBeNull();
        expect(m.host.querySelector('[data-testid="personal-first-launch"]')).not.toBeNull();
        m.unmount();
    });

    it('server down (503 from this copy’s own forward) → plain "not connected (can\'t reach Story Town …)"', async () => {
        PERSONAL();
        signIn(-60_000);
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: "can't reach Story Town sign-in (fetch failed)" }), { status: 503 })));
        const st = await accountStatus();
        expect(st.connected).toBe(false);
        expect(st.reason).toMatch(/can't reach Story Town/);
        expect(accountLine(st)).toContain(NOT_CONNECTED_TAIL);
        expect(localStorage.getItem('storytown-account')).not.toBeNull(); // never thrown away for being offline
    });

    it('sign-in = authorization code + PKCE (S256), public client, redirect to this copy’s own localhost page; state checked', async () => {
        PERSONAL();
        const url = new URL(await startSignIn('http://localhost:3000'));
        expect(`${url.origin}${url.pathname}`).toBe('https://auth.example/auth/v1/oauth/authorize');
        expect(Object.fromEntries(url.searchParams)).toMatchObject({
            response_type: 'code', client_id: 'client-123', redirect_uri: 'http://localhost:3000/account/callback', code_challenge_method: 'S256',
        });
        expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
        await expect(finishSignIn('?code=c1&state=WRONG', 'http://localhost:3000')).rejects.toThrow(/doesn't match/);
        expect(() => redirectUriFor('http://localhost:3100')).toThrow(/localhost:3000–3004/);
        vi.stubEnv('NEXT_PUBLIC_STORYTOWN_OAUTH_CLIENT_ID', '');
        // No env override → the built-in id the owner registered (2026-11-26) is used.
        expect(new URL(await startSignIn('http://localhost:3000')).searchParams.get('client_id')).toBe('6f229333-1882-4e81-a10e-b9d184077c48');
    });

    it('callback exchange → kept on this computer (email/name from the token); refresh keeps a rotated refresh token', async () => {
        PERSONAL();
        const url = new URL(await startSignIn('http://localhost:3000'));
        const access = fakeJwt({ email: 'maya@example.com', user_metadata: { full_name: 'Maya Lopez' } });
        const f = vi.fn(async () => new Response(JSON.stringify({ access_token: access, refresh_token: 'r2', expires_in: 3600 }), { status: 200 }));
        vi.stubGlobal('fetch', f);
        const a = await finishSignIn(`?code=c1&state=${url.searchParams.get('state')}`, 'http://localhost:3000');
        expect(a).toMatchObject({ email: 'maya@example.com', name: 'Maya Lopez', refresh_token: 'r2' });
        const [path, init] = f.mock.calls[0] as unknown as [string, RequestInit];
        expect(path).toBe('/api/personal-account');
        expect(JSON.parse(init.body as string)).toMatchObject({ grant_type: 'authorization_code', code: 'c1', redirect_uri: 'http://localhost:3000/account/callback' });
        expect(await accountToken()).toBe(access);
    });
});

describe('with the account, the authorship log + witness reach OUR live server with the token', () => {
    it('this copy’s /api/authorship/log and /witness forward to the live base URL, Authorization passed through', async () => {
        PERSONAL();
        const f = vi.fn(async () => new Response(JSON.stringify({ ok: true, receipts: [], conflicts: [] }), { status: 200, headers: { 'content-type': 'application/json' } }));
        vi.stubGlobal('fetch', f);
        const r1 = await logPOST(post('http://localhost:3000/api/authorship/log', { items: [logItem] }, 'tok-1'));
        expect(r1.status).toBe(200);
        const r2 = await witnessPOST(post('http://localhost:3000/api/authorship/witness', { seals: [] }, 'tok-1'));
        expect(r2.status).toBe(200);
        const calls = f.mock.calls as unknown as [string, RequestInit][];
        expect(calls.map(c => c[0])).toEqual(['https://live.example/api/authorship/log', 'https://live.example/api/authorship/witness']);
        for (const [, init] of calls) expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
        expect(JSON.parse(calls[0][1].body as string)).toEqual({ items: [logItem] });
    });

    it('no token → 401, nothing sent; live server down → 503 with plain words (the sender keeps the decisions)', async () => {
        PERSONAL();
        const f = vi.fn(async () => { throw new TypeError('fetch failed'); });
        vi.stubGlobal('fetch', f);
        expect((await logPOST(post('http://localhost:3000/api/authorship/log', { items: [logItem] }))).status).toBe(401);
        expect(f).not.toHaveBeenCalled();
        const down = await logPOST(post('http://localhost:3000/api/authorship/log', { items: [logItem] }, 'tok-1'));
        expect(down.status).toBe(503);
        expect((await down.json()).error).toMatch(/can't reach Story Town/);
    });

    it('token route: public-client form body (client_id, no secret) to our Supabase Auth /oauth/token; userinfo = the connected check', async () => {
        PERSONAL();
        const f = vi.fn(async () => new Response('{}', { status: 200 }));
        vi.stubGlobal('fetch', f);
        await acctPOST(post('http://localhost:3000/api/personal-account', { grant_type: 'authorization_code', code: 'c', redirect_uri: 'http://localhost:3000/account/callback', code_verifier: 'v' }));
        const [u, init] = f.mock.calls[0] as unknown as [string, RequestInit];
        expect(u).toBe('https://auth.example/auth/v1/oauth/token');
        expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/x-www-form-urlencoded');
        expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({ grant_type: 'authorization_code', client_id: 'client-123', code: 'c', redirect_uri: 'http://localhost:3000/account/callback', code_verifier: 'v' });
        expect((await acctPOST(post('http://localhost:3000/api/personal-account', { grant_type: 'password' }))).status).toBe(400);
        await acctGET(new NextRequest('http://localhost:3000/api/personal-account', { headers: { Authorization: 'Bearer t' } }));
        expect((f.mock.calls[1] as unknown as [string])[0]).toBe('https://auth.example/auth/v1/oauth/userinfo');
    });

    it('the browser side: personal copy uses accountToken(); the cloud record copy stays OFF', () => {
        const cap = read('src/hooks/use-authorship-capture.ts');
        expect(cap).toMatch(/isPersonalMode\(\) \? accountToken\(\) :/);
        expect(cap).toMatch(/token: serverToken,[\s\S]*token: serverToken,/);
        expect(cap).toMatch(/if \(isPersonalMode\(\)\) return; \/\/ personal mode: the record stays on this computer/);
    });
});

describe('the live site (SaaS) is unchanged', () => {
    it('no first-launch screen; the account route is a 404; the log route does NOT forward', async () => {
        SAAS();
        const { host, unmount } = await mount();
        expect(host.querySelector('[data-testid="the-app"]')).not.toBeNull();
        unmount();
        expect((await acctPOST(post('https://app.example/api/personal-account', { grant_type: 'refresh_token', refresh_token: 'r' }))).status).toBe(404);
        const f = vi.fn();
        vi.stubGlobal('fetch', f);
        expect((await logPOST(post('https://app.example/api/authorship/log', { items: [logItem] }))).status).toBe(401);
        expect(f).not.toHaveBeenCalled();
    });

    it('fail-closed on Vercel: no Supabase settings there is NOT the personal copy (no gate, no forward)', async () => {
        vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', '');
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
        vi.stubEnv('VERCEL', '1');
        const { host, unmount } = await mount();
        expect(host.querySelector('[data-testid="the-app"]')).not.toBeNull();
        unmount();
        expect((await acctPOST(post('https://app.example/api/personal-account', {}))).status).toBe(404);
    });

    it('an OAuth access token (client_id claim) passes the live login checks: requireUser', async () => {
        SAAS();
        getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
        const req = new NextRequest('https://app.example/api/x', { headers: { Authorization: 'Bearer oauth-token' } });
        expect(await requireUser(req)).toEqual({ userId: 'user-1' });
        expect(getUser).toHaveBeenCalledWith('oauth-token');
        // The middleware JWT check: personal-account-live-token.test.ts (node env — jose can't sign under jsdom).
    });

    it('the consent page is Supabase’s own block, credited; the AD only READS the account (authorshipStatus)', () => {
        expect(read('src/components/oauth-consent/use-oauth-consent.ts')).toContain('supabase.auth.oauth.approveAuthorization(authorizationId, {');
        expect(read('src/app/oauth/consent/page.tsx')).toMatch(/signInPath="\/"/);
        expect(read('src/lib/credits.ts')).toContain('https://supabase.com/ui/docs/nextjs/oauth-consent');
        const ad = read('src/lib/assistant-director/ad-authorship-tools.ts');
        expect(ad).toMatch(/m\.accountStatus\(\)/);
        expect(ad).not.toMatch(/startSignIn|signOutAccount/);
    });
});

const click = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click(); }); };
const $ = (host: ParentNode, id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null;

describe('the licence: "I agree to the Story Town Community License" (owner 2026-11-26)', () => {
    it('Sign in / Create account stay disabled until ticked; the licence name opens the LICENSE read-only', async () => {
        PERSONAL();
        vi.stubGlobal('fetch', vi.fn(async (u: string) => u === '/api/personal-account/licence' ? new Response('Story Town Community License Agreement\n...') : new Response('{}', { status: 404 })));
        const { host, unmount } = await mount();
        expect(host.textContent).toContain('I agree to the Story Town Community License');
        expect($(host, 'personal-sign-in')!.disabled).toBe(true);
        expect($(host, 'personal-create-account')!.disabled).toBe(true);
        await click($(host, 'personal-licence-open'));
        expect($(document, 'personal-licence-text')?.textContent).toContain('Story Town Community License Agreement');
        expect($(host, 'personal-sign-in')!.disabled).toBe(true); // opening the licence is not agreeing
        await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
        await click($(host, 'personal-licence-tick'));
        expect($(host, 'personal-sign-in')!.disabled).toBe(false);
        expect($(host, 'personal-create-account')!.disabled).toBe(false);
        expect(licenceAgreement()).toBeNull(); // kept only when they actually go on
        unmount();
    });

    it('the licence route serves this copy’s licence text (personal), 404 on the live site', async () => {
        PERSONAL();
        expect(await (await licGET()).text()).toContain('Story Town Community License Agreement');
        SAAS();
        expect((await licGET()).status).toBe(404);
    });

    it('recorded locally (version + ISO date) AND on the account (user_metadata via the live site, with the token)', async () => {
        PERSONAL();
        signIn();
        const a = agreeLicence();
        expect(a).toMatchObject({ version: LICENCE_VERSION, recorded: false });
        expect(new Date(a.at).toISOString()).toBe(a.at);
        const f = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
        vi.stubGlobal('fetch', f);
        expect(await recordLicence()).toMatchObject({ recorded: true, problem: null });
        const [path, init] = f.mock.calls[0] as unknown as [string, RequestInit];
        expect(path).toBe('/api/personal-account/licence');
        expect((init.headers as Record<string, string>).Authorization).toMatch(/^Bearer /);
        expect(JSON.parse(init.body as string)).toEqual({ version: LICENCE_VERSION, at: a.at });
        expect(licenceLine(licenceAgreement())).toBe(`Licence agreed: ${a.at.slice(0, 10)} (${LICENCE_VERSION}).`);
        // This copy's route forwards to the live site; the live site writes the signed-in person's user_metadata.
        const fw = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
        vi.stubGlobal('fetch', fw);
        await licPOST(post('http://localhost:3000/api/personal-account/licence', { version: LICENCE_VERSION, at: a.at }, 'tok-1'));
        expect((fw.mock.calls[0] as unknown as [string])[0]).toBe('https://live.example/api/personal-account/licence');
        SAAS();
        vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'svc');
        getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
        updateUserById.mockResolvedValue({ data: {}, error: null });
        const r = await licPOST(post('https://app.example/api/personal-account/licence', { version: LICENCE_VERSION, at: a.at }, 'tok-1'));
        expect(r.status).toBe(200);
        expect(updateUserById).toHaveBeenCalledWith('user-1', { user_metadata: { licence_accepted: { version: LICENCE_VERSION, at: a.at, recorded_at: expect.any(String) } } });
        expect((await licPOST(post('https://app.example/api/personal-account/licence', { version: LICENCE_VERSION, at: 'yesterday' }, 'tok-1'))).status).toBe(400);
    });

    it('saving on the account fails → plain "not recorded … will retry" line; the next launch retries and records it', async () => {
        PERSONAL();
        signIn();
        agreeLicence();
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: "can't reach Story Town (fetch failed)" }), { status: 503 })));
        const a = await recordLicence();
        expect(a).toMatchObject({ recorded: false, problem: "can't reach Story Town (fetch failed)" });
        expect(licenceLine(a)).toMatch(/Licence agreed: \d{4}-\d{2}-\d{2} \(.+\)\. Licence agreement not recorded on your account yet — will retry \(can't reach Story Town/);
        const f = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
        vi.stubGlobal('fetch', f);
        const m = await mount(); // next launch
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(m.host.querySelector('[data-testid="the-app"]')).not.toBeNull();
        expect(licenceAgreement()?.recorded).toBe(true);
        m.unmount();
    });

    it('new licence version → the tick is asked once more (no sign-in); ticking opens the app', async () => {
        PERSONAL();
        signIn();
        localStorage.setItem('storytown-licence', JSON.stringify({ version: 'story-town-community-0.9', at: '2026-01-01T00:00:00.000Z', recorded: true, problem: null }));
        vi.stubGlobal('fetch', vi.fn(async () => new Response('{"ok":true}', { status: 200 })));
        const { host, unmount } = await mount();
        expect(host.querySelector('[data-testid="the-app"]')).toBeNull();
        expect($(host, 'personal-sign-in')).toBeNull();
        expect($(host, 'personal-licence-continue')!.disabled).toBe(true);
        await click($(host, 'personal-licence-tick'));
        await click($(host, 'personal-licence-continue'));
        expect(host.querySelector('[data-testid="the-app"]')).not.toBeNull();
        expect(licenceAgreement()?.version).toBe(LICENCE_VERSION);
        unmount();
    });

    it('offline → the app still opens; the agreement stays local with the reason, never thrown away', async () => {
        PERSONAL();
        signIn();
        agreeLicence();
        vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
        const { host, unmount } = await mount();
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(host.querySelector('[data-testid="the-app"]')).not.toBeNull();
        expect(licenceAgreement()).toMatchObject({ version: LICENCE_VERSION, recorded: false, problem: expect.stringMatching(/fetch failed/) });
        unmount();
    });
});
