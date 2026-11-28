/* The personal copy's Story Town account (owner 2026-11-24). Browser-only, React-free.
   Sign in = Supabase's OAuth 2.1 Server, authorization code + PKCE, PUBLIC client
   (https://supabase.com/docs/guides/auth/oauth-server/oauth-flows). The PKCE helpers are the app's own
   (openrouter-connect.ts). Token calls go through this copy's own route /api/personal-account (server side, no CORS).

   NEVER LOCKS ANYONE OUT: the first launch asks for the sign-in once (`everSignedIn`); afterwards nothing here can
   stop the app opening — an expired / unrefreshable token, our server down or no internet only make
   `accountStatus()` say "not connected (reason)". The local user stays 'personal' (all local data is scoped to it);
   the account only sits next to it. The tokens are never logged. */

import { decodeJwt } from 'jose';
import { computeCodeChallenge, generateCodeVerifier, generateState } from '@/lib/openrouter-connect';
import { accountAuthUrl, oauthClientId, redirectUriFor } from './config';

export interface StoredAccount { access_token: string; refresh_token: string; expires_at: number; email: string | null; name: string | null }

export interface AccountStatus {
    signedIn: boolean;
    email: string | null;
    name: string | null;
    connected: boolean;
    /** Plain reason when not connected. */
    reason: string | null;
}

const ACCOUNT_KEY = 'storytown-account';
/** Set at sign-in, cleared at Sign out. The gate itself asks hasAccount() (an old leftover flag never lets anyone in). */
const SEEN_KEY = 'storytown-account-seen';
const VERIFIER_KEY = 'storytown_account_pkce_verifier';
const STATE_KEY = 'storytown_account_pkce_state';
const ROUTE = '/api/personal-account';

export const NOT_CONNECTED_TAIL = 'Your record and Bitcoin stamps still work.';

export function storedAccount(): StoredAccount | null {
    try {
        const raw = localStorage.getItem(ACCOUNT_KEY);
        const a = raw ? JSON.parse(raw) as StoredAccount : null;
        return a && typeof a.access_token === 'string' ? a : null;
    } catch { return null; }
}
export const hasAccount = (): boolean => storedAccount() !== null;
export function everSignedIn(): boolean {
    try { return hasAccount() || localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; }
}

/** Email + name for display / the credit, read from the token Supabase gave us (its own claims). */
function who(accessToken: string): { email: string | null; name: string | null } {
    try {
        const c = decodeJwt(accessToken) as { email?: unknown; user_metadata?: Record<string, unknown> };
        const m = c.user_metadata ?? {};
        const name = [m.full_name, m.name].find(v => typeof v === 'string' && v.trim()) as string | undefined;
        return { email: typeof c.email === 'string' ? c.email : null, name: name?.trim() ?? null };
    } catch { return { email: null, name: null }; }
}

function keep(t: { access_token: string; refresh_token?: string; expires_in?: number }, old: StoredAccount | null): StoredAccount {
    const a: StoredAccount = {
        access_token: t.access_token,
        // Refresh tokens may rotate — keep the new one whenever it comes (docs, "Refresh").
        refresh_token: t.refresh_token || old?.refresh_token || '',
        expires_at: Date.now() + (t.expires_in ?? 3600) * 1000,
        ...who(t.access_token),
    };
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(a));
    localStorage.setItem(SEEN_KEY, '1');
    return a;
}

/** The authorize URL to send this window to. Throws the plain reason (no client id, wrong port). */
export async function startSignIn(origin: string = window.location.origin): Promise<string> {
    const clientId = oauthClientId();
    const redirectUri = redirectUriFor(origin);
    const verifier = generateCodeVerifier();
    const state = generateState();
    sessionStorage.setItem(VERIFIER_KEY, verifier);
    sessionStorage.setItem(STATE_KEY, state);
    const q = new URLSearchParams({
        response_type: 'code', client_id: clientId, redirect_uri: redirectUri, state, scope: 'email profile',
        code_challenge: await computeCodeChallenge(verifier), code_challenge_method: 'S256',
    });
    return `${accountAuthUrl()}/auth/v1/oauth/authorize?${q}`;
}

type TokenReply = { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };

async function tokenCall(params: Record<string, string>): Promise<{ status: number; body: TokenReply }> {
    const res = await fetch(ROUTE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params) });
    return { status: res.status, body: await res.json().catch(() => ({})) as TokenReply };
}
const said = (b: TokenReply, status: number) => b.error_description || b.error || `status ${status}`;

/** The callback (/account/callback?code=…&state=…): checks state, exchanges the code, keeps the account. Throws the real reason. */
export async function finishSignIn(search: string, origin: string = window.location.origin): Promise<StoredAccount> {
    const q = new URLSearchParams(search);
    const verifier = sessionStorage.getItem(VERIFIER_KEY);
    const state = sessionStorage.getItem(STATE_KEY);
    sessionStorage.removeItem(VERIFIER_KEY);
    sessionStorage.removeItem(STATE_KEY);
    if (q.get('error')) throw new Error(`Story Town sign-in was not finished: ${q.get('error_description') || q.get('error')}`);
    const code = q.get('code');
    if (!code) throw new Error('Story Town did not send a sign-in code back.');
    if (!verifier || !state) throw new Error('This window never started a sign-in (opened in another tab?). Start again.');
    if (q.get('state') !== state) throw new Error("This sign-in answer doesn't match the one this window started. Start again.");
    const { status, body } = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirectUriFor(origin), code_verifier: verifier });
    if (status !== 200 || !body.access_token) throw new Error(`Story Town refused the sign-in: ${said(body, status)}`);
    return keep(body as { access_token: string }, null);
}

let lastProblem: string | null = null;

/** THE SEAM (authorship now, the update check later): a live access token for our server, refreshed when needed,
 *  or null (not signed in / can't refresh — the reason is in `accountStatus()`). Never throws, never logs the token. */
export async function accountToken(): Promise<string | null> {
    const a = storedAccount();
    if (!a) { lastProblem = 'not signed in'; return null; }
    if (a.expires_at - Date.now() > 60_000) { lastProblem = null; return a.access_token; }
    if (!a.refresh_token) { lastProblem = 'the sign-in expired — sign in again'; return null; }
    try { oauthClientId(); } catch (err) { lastProblem = (err as Error).message; return null; }
    try {
        const { status, body } = await tokenCall({ grant_type: 'refresh_token', refresh_token: a.refresh_token });
        if (status === 200 && body.access_token) { lastProblem = null; return keep(body as { access_token: string }, a).access_token; }
        lastProblem = status === 503 ? `can't reach Story Town: ${said(body, status)}` : `the sign-in expired and couldn't be renewed (${said(body, status)}) — sign in again`;
    } catch (err) {
        lastProblem = `can't reach this copy's own server: ${(err as Error).message}`;
    }
    return null;
}

/** Settings → Authorship, the Settings personal line and the AD's authorshipStatus read THIS (one door). Asks our
 *  server who the token belongs to, so "connected" is a real answer, not a guess. */
export async function accountStatus(): Promise<AccountStatus> {
    const a = storedAccount();
    if (!a) return { signedIn: false, email: null, name: null, connected: false, reason: 'not signed in' };
    const base = { signedIn: true, email: a.email, name: a.name };
    const token = await accountToken();
    if (!token) return { ...base, connected: false, reason: lastProblem };
    try {
        const res = await fetch(ROUTE, { headers: { Authorization: `Bearer ${token}` } });
        if (res.ok) return { ...base, connected: true, reason: null };
        const b = await res.json().catch(() => ({})) as TokenReply;
        return { ...base, connected: false, reason: res.status === 503 ? `can't reach Story Town: ${said(b, res.status)}` : `Story Town refused the sign-in (${said(b, res.status)}) — sign in again` };
    } catch (err) {
        return { ...base, connected: false, reason: `can't reach this copy's own server: ${(err as Error).message}` };
    }
}

/** The one plain line. */
export function accountLine(s: AccountStatus): string {
    if (s.connected) return `Story Town account: connected (${s.email ?? 'signed in'}).`;
    return `Story Town account: not connected (${(s.reason ?? 'unknown').replace(/\.$/, '')}). ${NOT_CONNECTED_TAIL}`;
}

/** Sign out: forgets the tokens on this computer. Local work is untouched; the app never asks for the first sign-in again. */
/** Sign out = back to the welcome screen (owner 2026-11-27: one person, one account; a shared computer must never
 *  leave the next person inside the last one's account). The next person ticks the licence and signs in themselves.
 *  (Being OFFLINE is different: a signed-in copy still opens, "not connected".) */
export function signOutAccount(): void {
    localStorage.removeItem(ACCOUNT_KEY);
    localStorage.removeItem(SEEN_KEY);
    localStorage.removeItem('storytown-licence'); // licence.ts KEY: the agreement is the person's, not the computer's
}
