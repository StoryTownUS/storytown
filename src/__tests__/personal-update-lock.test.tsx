// @vitest-environment jsdom
/* LOCK — PERSONAL COPY UPDATES THROUGH THE ACCOUNT (owner 2026-11-26). The personal copy asks the live site once per
 * launch (≤ once per 12 h after a good answer) "what's the newest version?" through its account; the live site records
 * {version, last_opened} on the person's user_metadata (ONLY that key) and answers its own APP_VERSION. Offline / no
 * token / server down never blocks the app: no notice, the reason in Settings. Dismiss hides THAT version only. The
 * live site never runs the check. The owner's People rows show the personal copy line, or why it wasn't read. */
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextRequest } from 'next/server';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));
const getUser = vi.hoisted(() => vi.fn());
const updateUserById = vi.hoisted(() => vi.fn());
vi.mock('@supabase/supabase-js', async (orig) => ({
    ...(await orig<object>()),
    createClient: () => ({ auth: { getUser, admin: { updateUserById } } }),
}));

import PersonalAccountGate from '@/components/personal-account/PersonalAccountGate';
import { UpdateBrand } from '@/components/personal-account/UpdateNotice';
import AccountSection from '@/components/personal-account/AccountSection';
import { checkForUpdate, isNewer, lastUpdateCheck, resetUpdateLaunch, updateLine, UPDATE_EVERY_MS } from '@/lib/personal-account/update-check';
import { agreeLicence } from '@/lib/personal-account/licence';
import { GET as ciGET, POST as ciPOST } from '@/app/api/personal-account/check-in/route';
import { APP_VERSION } from '@/lib/version';
import { personalCopyLine, type PersonRow } from '@/lib/observability/people-shape';
import { readPersonalCopies } from '@/lib/observability/people-reads';
import { PeopleList } from '@/app/observability/PeopleView';

const PERSONAL = () => {
    vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', 'personal');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_STORYTOWN_ACCOUNT_URL', 'https://live.example');
};
const SAAS = () => {
    vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abcdefghijklmnop.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-test-key');
};
const signIn = () => localStorage.setItem('storytown-account', JSON.stringify({
    access_token: 'x.e30.y', refresh_token: 'r1', expires_at: Date.now() + 3600_000, email: 'maya@example.com', name: 'Maya',
}));
const answers = (latest: string) => vi.fn(async () => new Response(JSON.stringify({ ok: true, latest }), { status: 200 }));
const post = (url: string, body: unknown, token?: string) => new NextRequest(url, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
});
const memStore = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)); }, removeItem: (k: string) => { m.delete(k); }, clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };

async function render(el: React.ReactElement) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(el); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    return { host, unmount: () => { act(() => root.unmount()); host.remove(); } };
}
// The app as it runs: the gate around a page whose header carries the wordmark (AppHeader wraps it in UpdateBrand).
const app = () => <PersonalAccountGate><div data-testid="the-app"><UpdateBrand><span data-testid="brand">Story Town {APP_VERSION}</span></UpdateBrand></div></PersonalAccountGate>;
const $ = (root: ParentNode, id: string) => root.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

beforeEach(() => { vi.stubGlobal('localStorage', memStore()); vi.stubGlobal('sessionStorage', memStore()); resetUpdateLaunch(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('isNewer: vMAJOR.MINOR[.PATCH] as numbers', () => {
    it('newer / older / equal / garbage', () => {
        expect(isNewer('v2.17', 'v2.16')).toBe(true);
        expect(isNewer('v2.10', 'v2.9')).toBe(true);
        expect(isNewer('v3.0', 'v2.16')).toBe(true);
        expect(isNewer('v2.16.1', 'v2.16')).toBe(true);
        expect(isNewer('v2.9', 'v2.10')).toBe(false);
        expect(isNewer('v2.16', 'v2.16')).toBe(false);
        expect(isNewer('v2.16.0', 'v2.16')).toBe(false);
        for (const g of ['2.17', 'latest', '', null, undefined, 'v2', 'v2.17-beta']) expect(isNewer(g as string, 'v2.16')).toBe(false);
        expect(isNewer('v2.17', 'main')).toBe(false);
    });
    it('the ONE version source is APP_VERSION, never package.json', async () => {
        const { readFileSync } = await import('node:fs');
        const src = readFileSync('src/lib/personal-account/update-check.ts', 'utf8') + readFileSync('src/lib/personal-account/check-in-server.ts', 'utf8');
        expect(src).not.toMatch(/package\.json|npm_package_version/);
        expect(src).toMatch(/APP_VERSION/);
    });
});

describe('the notice (personal copy)', () => {
    it('newer → an amber dot on the wordmark; click → "vX is out (you have vY)" + the steps + What\'s new; Not now hides THAT version only', async () => {
        PERSONAL(); signIn(); agreeLicence();
        const f = answers('v99.1');
        vi.stubGlobal('fetch', f);
        let m = await render(app());
        expect($(m.host, 'the-app')).not.toBeNull();
        const badge = $(m.host, 'update-badge')!;
        expect(badge.contains($(m.host, 'brand'))).toBe(true);
        const call = (f.mock.calls as unknown as [string, RequestInit][]).find(c => c[0] === '/api/personal-account/check-in')!;
        expect((call[1].headers as Record<string, string>).Authorization).toBe('Bearer x.e30.y');
        expect(JSON.parse(call[1].body as string)).toEqual({ version: APP_VERSION });
        await act(async () => { badge.click(); });
        const pop = $(document, 'update-popover')!.textContent!;
        expect(pop).toContain(`Story Town v99.1 is out (you have ${APP_VERSION})`);
        expect(pop).toMatch(/git pull[\s\S]*npm install[\s\S]*restart/);
        expect(pop).toContain('Story Town GitHub page');
        expect(pop).toContain('Your projects stay on this computer either way.');
        expect(($(document, 'update-whats-new') as HTMLAnchorElement).href).toBe('https://github.com/StoryTownUS/storytown/commits/main');
        await act(async () => { $(document, 'update-dismiss')!.click(); });
        expect($(m.host, 'update-badge')).toBeNull();
        expect($(m.host, 'brand')).not.toBeNull();
        m.unmount();
        // next launch, same version → stays hidden
        resetUpdateLaunch();
        m = await render(app());
        expect($(m.host, 'update-badge')).toBeNull();
        m.unmount();
        // an even newer version → shown again
        localStorage.removeItem('storytown-update-check');
        resetUpdateLaunch();
        vi.stubGlobal('fetch', answers('v99.2'));
        m = await render(app());
        expect($(m.host, 'update-badge')?.getAttribute('aria-label')).toBe('Story Town v99.2 is out');
        m.unmount();
    });

    it('LOCK (owner 2026-11-27): no bottom toast — the gate draws nothing next to the app; the dot sits on the header wordmark', async () => {
        PERSONAL(); signIn(); agreeLicence();
        vi.stubGlobal('fetch', answers('v99.1'));
        const m = await render(app());
        expect($(m.host, 'update-badge')).not.toBeNull();
        expect($(document, 'update-notice')).toBeNull();
        expect(document.body.textContent).not.toContain('A new version of Story Town is out');
        m.unmount();
        const { readFileSync } = await import('node:fs');
        const notice = readFileSync('src/components/personal-account/UpdateNotice.tsx', 'utf8');
        expect(notice).not.toMatch(/fixed bottom|bottom-\d/);
        expect(readFileSync('src/components/personal-account/PersonalAccountGate.tsx', 'utf8')).not.toMatch(/<UpdateNotice|<UpdateBrand/);
        expect(readFileSync('src/components/AppHeader.tsx', 'utf8')).toMatch(/<UpdateBrand>\s*<span className="app-header-brand"/);
    });

    it('older / equal → no notice; Settings says up to date', async () => {
        PERSONAL(); signIn(); agreeLicence();
        vi.stubGlobal('fetch', answers(APP_VERSION));
        const m = await render(app());
        expect($(m.host, 'update-badge')).toBeNull();
        expect(updateLine(lastUpdateCheck())).toMatch(new RegExp(`^Updates: up to date \\(${APP_VERSION}\\) · checked .+\\.$`));
        m.unmount();
    });

    for (const [name, setup, reason] of [
        ['no token', () => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}'))), /not signed in/],
        ['offline', () => { signIn(); vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); })); }, /can't reach this copy's own server: fetch failed/],
        ['server 503', () => { signIn(); vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: "Story Town can't record it right now (server setting missing)" }), { status: 503 }))); }, /server setting missing/],
    ] as const) {
        it(`${name} → the app opens, no notice, Settings shows the reason in red; the account is kept`, async () => {
            PERSONAL();
            localStorage.setItem('storytown-account-seen', '1');
            agreeLicence();
            setup();
            const before = localStorage.getItem('storytown-account');
            const m = await render(app());
            if (name === 'no token') {
                // Owner 2026-11-27: no account on this computer = the welcome screen, never the app.
                expect($(m.host, 'the-app')).toBeNull();
                expect($(m.host, 'personal-first-launch')).not.toBeNull();
                m.unmount();
                return;
            }
            expect($(m.host, 'the-app')).not.toBeNull();
            expect($(m.host, 'update-badge')).toBeNull();
            m.unmount();
            if (name === 'no token') expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(c => c[0] === '/api/personal-account/check-in')).toBe(false);
            expect(localStorage.getItem('storytown-account')).toBe(before);
            const s = await render(<AccountSection st={{ signedIn: true, email: null, name: null, connected: false, reason: 'x' }} reload={() => {}} />);
            const line = $(s.host, 'auth-update-line')!;
            expect(line.textContent).toMatch(/^Updates: not checked — /);
            expect(line.textContent).toMatch(reason);
            expect(line.className).toBe('stw-err');
            s.unmount();
        });
    }

    it('once per launch + the 12 h throttle (fake timers): re-renders and remounts do not ask again', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-11-26T08:00:00Z'));
        PERSONAL(); signIn();
        const f = answers(APP_VERSION);
        vi.stubGlobal('fetch', f);
        const n = () => (f.mock.calls as unknown as [string][]).filter(c => c[0] === '/api/personal-account/check-in').length;
        await checkForUpdate(); await checkForUpdate();
        expect(n()).toBe(1);
        resetUpdateLaunch(); // a new launch 11 h later → still the stored answer
        vi.setSystemTime(Date.now() + UPDATE_EVERY_MS - 3600_000);
        signIn();
        await checkForUpdate();
        expect(n()).toBe(1);
        resetUpdateLaunch(); // 13 h after the answer → asks again
        vi.setSystemTime(Date.now() + 2 * 3600_000);
        signIn();
        await checkForUpdate();
        expect(n()).toBe(2);
    });

    it('the live site never runs the check and never shows the notice', async () => {
        SAAS();
        const f = vi.fn();
        vi.stubGlobal('fetch', f);
        expect(await checkForUpdate()).toBeNull();
        const m = await render(app());
        expect($(m.host, 'the-app')).not.toBeNull();
        expect($(m.host, 'update-badge')).toBeNull();
        expect(f).not.toHaveBeenCalled();
        m.unmount();
    });
});

describe('the check-in route', () => {
    it('personal copy: POST forwards to the live site with the token; GET 404 in both modes', async () => {
        PERSONAL();
        const f = vi.fn(async () => new Response(JSON.stringify({ ok: true, latest: 'v2.17' }), { status: 200 }));
        vi.stubGlobal('fetch', f);
        const r = await ciPOST(post('http://localhost:3000/api/personal-account/check-in', { version: 'v2.16' }, 'tok-1'));
        expect(r.status).toBe(200);
        const [u, init] = f.mock.calls[0] as unknown as [string, RequestInit];
        expect(u).toBe('https://live.example/api/personal-account/check-in');
        expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
        expect((await ciPOST(post('http://localhost:3000/api/personal-account/check-in', { version: 'v2.16' }))).status).toBe(401);
        expect((await ciGET()).status).toBe(404);
        SAAS();
        expect((await ciGET()).status).toBe(404);
    });

    it('live site: writes EXACTLY {personal_copy:{version,last_opened}} (licence_accepted + name survive the merge) and answers latest = APP_VERSION', async () => {
        SAAS();
        vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'svc');
        getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
        updateUserById.mockReset().mockResolvedValue({ data: {}, error: null });
        const r = await ciPOST(post('https://app.example/api/personal-account/check-in', { version: 'v2.16', licence_accepted: 'evil', name: 'x' }, 'tok-1'));
        expect(r.status).toBe(200);
        const body = await r.json();
        expect(body).toMatchObject({ ok: true, latest: APP_VERSION, recorded: { version: 'v2.16' } });
        expect(updateUserById).toHaveBeenCalledTimes(1);
        const [id, payload] = updateUserById.mock.calls[0];
        expect(id).toBe('user-1');
        expect(Object.keys(payload)).toEqual(['user_metadata']);
        expect(Object.keys(payload.user_metadata)).toEqual(['personal_copy']);
        expect(payload.user_metadata.personal_copy).toEqual({ version: 'v2.16', last_opened: expect.any(String) });
        expect(new Date(payload.user_metadata.personal_copy.last_opened).toISOString()).toBe(payload.user_metadata.personal_copy.last_opened);
        expect((await ciPOST(post('https://app.example/api/personal-account/check-in', { version: 'x'.repeat(41) }, 'tok-1'))).status).toBe(400);
    });

    it('live site: dev-bypass refused; missing server setting → 503; Supabase error → 502, plain words', async () => {
        SAAS();
        vi.stubEnv('AUTH_GUARD_BYPASS', 'true');
        updateUserById.mockReset();
        const dev = await ciPOST(post('https://app.example/api/personal-account/check-in', { version: 'v2.16' }));
        expect(dev.status).toBe(401);
        expect((await dev.json()).error).toBe('A real Story Town account is needed');
        expect(updateUserById).not.toHaveBeenCalled();
        vi.unstubAllEnvs(); SAAS();
        getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
        vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
        const missing = await ciPOST(post('https://app.example/api/personal-account/check-in', { version: 'v2.16' }, 'tok-1'));
        expect(missing.status).toBe(503);
        expect((await missing.json()).error).toMatch(/server setting missing/);
        vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'svc');
        updateUserById.mockReset().mockResolvedValue({ data: null, error: { message: 'User not found' } });
        const bad = await ciPOST(post('https://app.example/api/personal-account/check-in', { version: 'v2.16' }, 'tok-1'));
        expect(bad.status).toBe(502);
        expect((await bad.json()).error).toBe("Story Town couldn't record it: User not found");
    });
});

describe('Observatory → People: the personal copy line', () => {
    it('version · last opened · licence (or not agreed); nothing for a person without a personal copy', () => {
        expect(personalCopyLine({ name: 'Maya', personal_copy: { version: 'v2.16', last_opened: '2026-11-26T09:00:00.000Z' }, licence_accepted: { version: 'story-town-community-1.0-2026-11-24', at: '2026-11-24T10:00:00.000Z' } }))
            .toBe('Personal copy · v2.16 · last opened 2026-11-26 · licence agreed 2026-11-24 (story-town-community-1.0-2026-11-24)');
        expect(personalCopyLine({ personal_copy: { version: 'v2.16', last_opened: '2026-11-26T09:00:00.000Z' } })).toBe('Personal copy · v2.16 · last opened 2026-11-26 · licence not agreed');
        expect(personalCopyLine({ name: 'Maya' })).toBeNull();
    });

    it('read per person with the service client; a read failure is that person\'s line, never hidden; rendered under the name', async () => {
        const U1 = '11111111-1111-4111-8111-111111111111', U2 = '22222222-2222-4222-8222-222222222222', U3 = '33333333-3333-4333-8333-333333333333';
        const sb = { auth: { admin: { getUserById: vi.fn(async (id: string) => id === U1
            ? { data: { user: { user_metadata: { personal_copy: { version: 'v2.16', last_opened: '2026-11-26T09:00:00.000Z' } } } }, error: null }
            : id === U2 ? { data: { user: null }, error: { message: 'permission denied' } } : { data: { user: { user_metadata: {} } }, error: null }) } } };
        const map = await readPersonalCopies(sb as never, [U1, U2, U3]);
        expect(map.get(U1)).toBe('Personal copy · v2.16 · last opened 2026-11-26 · licence not agreed');
        expect(map.get(U2)).toBe('personal copy info not read (permission denied)');
        expect(map.has(U3)).toBe(false);
        const row = (label: string, personalCopy?: string): PersonRow => ({ key: label, label, isYou: false, research: true, conversations: 0, jobs: 0, cost: 0, lastSeen: '', projects: [], ...(personalCopy ? { personalCopy } : {}) });
        const html = renderToStaticMarkup(<PeopleList people={[row('Person 1', map.get(U1)), row('Person 2', map.get(U2)), row('Person 3')]} />);
        expect(html).toContain('Personal copy · v2.16 · last opened 2026-11-26 · licence not agreed');
        expect(html).toContain('personal copy info not read (permission denied)');
        expect(html.match(/data-testid="person-personal-copy"/g)).toHaveLength(2);
    });
});
