// @vitest-environment jsdom
/* LOCK — "CREATE A FREE ACCOUNT" CHECKPOINT (owner 2026-11-27, school example: a shared computer already signed in
 * must stop and ask, never drop the next person into someone's app). /account/new on the live site: signed in →
 * "You're signed in as <email>" + That's me / Not you?; it NEVER sends anyone into the app. Signed out → the app's own
 * sign-up on "/" with ?next= back here. Also: the consent page's plain words (restyle + reword only, the block's
 * logic untouched) and the personal copy's button pointing at the checkpoint. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const auth = vi.hoisted(() => ({ user: null as null | { email: string }, loading: false, signOut: vi.fn(async () => {}) }));
vi.mock('@/lib/auth', () => ({ useAuth: () => auth }));
const bounce = vi.hoisted(() => vi.fn((p: string) => `/?next=${encodeURIComponent(p)}`));
vi.mock('@/lib/return-to', async (orig) => ({ ...(await orig<object>()), bounceUrl: bounce }));

import NewAccountPage from '@/app/account/new/page';
import { NEW_ACCOUNT_DONE, NEW_ACCOUNT_PATH } from '@/lib/personal-account/config';

async function render(el: React.ReactElement) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(el); });
    return { host, unmount: () => { act(() => root.unmount()); host.remove(); } };
}
const $ = (root: ParentNode, id: string) => root.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

afterEach(() => { vi.unstubAllEnvs(); bounce.mockClear(); auth.signOut.mockClear(); auth.user = null; });

describe('/account/new — the checkpoint', () => {
    it('signed in: asks "is this you?"; That\'s me → "go back to your Story Town app" — never a redirect into the app', async () => {
        auth.user = { email: 'maya@school.example' };
        const before = window.location.href;
        const m = await render(<NewAccountPage />);
        expect($(m.host, 'new-account-email')!.textContent).toBe('maya@school.example');
        expect($(m.host, 'new-account-me')!.textContent).toBe("That's me — continue as maya@school.example");
        expect($(m.host, 'new-account-not-me')!.textContent).toBe('Not you? Sign out and create a new account');
        expect(bounce).not.toHaveBeenCalled();
        await act(async () => { $(m.host, 'new-account-me')!.click(); });
        expect($(m.host, 'new-account-done')!.textContent).toBe(NEW_ACCOUNT_DONE);
        expect(NEW_ACCOUNT_DONE).toContain('Go back to your Story Town app and click "Sign in with Story Town"');
        expect(bounce).not.toHaveBeenCalled();
        expect(window.location.href).toBe(before);
        m.unmount();
    });

    it('Not you? → signs out (then the sign-up); signed out → the app\'s own sign-up on "/" with ?next=/account/new', async () => {
        auth.user = { email: 'maya@school.example' };
        const m = await render(<NewAccountPage />);
        await act(async () => { $(m.host, 'new-account-not-me')!.click(); });
        expect(auth.signOut).toHaveBeenCalledTimes(1);
        m.unmount();
        auth.user = null;
        const m2 = await render(<NewAccountPage />);
        expect(bounce).toHaveBeenCalledWith(NEW_ACCOUNT_PATH);
        expect(m2.host.textContent).toContain('One moment…');
        m2.unmount();
    });

    it('the page has no door into the app (no router, no app paths, no location.assign/href)', () => {
        const src = readFileSync('src/app/account/new/page.tsx', 'utf8');
        expect(src).not.toMatch(/useRouter|router\.|location\.assign|location\.href\s*=|\/develop|\/storyboard|\/bible|\/muybridge/);
        expect(src.match(/location\.replace\(/g)).toHaveLength(1);
        expect(src).toContain('window.location.replace(bounceUrl(NEW_ACCOUNT_PATH))');
    });

    it('the personal copy\'s "Create a free account" opens the checkpoint, not the bare live site', () => {
        expect(readFileSync('src/components/personal-account/PersonalAccountGate.tsx', 'utf8')).toContain("window.open(`${accountUrl()}${NEW_ACCOUNT_PATH}`, '_blank', 'noreferrer')");
    });
});

describe('the sign-in approve page: Story Town words, the block\'s logic', () => {
    it('plain words, the Story Town logo (no initial circles), Not you?', () => {
        const src = readFileSync('src/components/oauth-consent/oauth-consent.tsx', 'utf8');
        for (const w of ['Sign in to your Story Town app?', '>App<', '>Goes back to<', '>Your account<', '>Shares<', 'your email and name', 'Not you? Use another account', "'Cancel'", "'Yes, sign me in'", '/logo.svg'])
            expect(src).toContain(w);
        expect(src).not.toMatch(/getInitial|Allow access|Authorize \{clientName\}/);
        expect(src).toContain('COPIED VERBATIM from the Supabase UI Library block');
        // the hook (the logic) is the block's, untouched
        expect(readFileSync('src/components/oauth-consent/use-oauth-consent.ts', 'utf8')).toContain('supabase.auth.oauth.approveAuthorization(authorizationId, {');
    });
});
