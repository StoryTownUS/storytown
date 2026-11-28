/* The personal copy's Story Town account — where our server lives (owner 2026-11-24: "it's free, but you gotta sign
   in … just once"). Read live (functions, not constants) so a test or a tester's env can point it elsewhere. */

/** Our live server (authorship log + witness, later the update check). */
export function accountUrl(): string {
    return (process.env.NEXT_PUBLIC_STORYTOWN_ACCOUNT_URL || 'https://app.storytown.us').replace(/\/+$/, '');
}

/** Our Supabase Auth (the OAuth 2.1 Server: /auth/v1/oauth/authorize + /token + /userinfo). The live site's public
 *  project address (supabase-ref.ts: the vanity name since v2.5.1) — public, it ships in the live site's own page. */
export function accountAuthUrl(): string {
    return (process.env.NEXT_PUBLIC_STORYTOWN_ACCOUNT_AUTH_URL || 'https://ktqicdvykudmnaamtpez.supabase.co').replace(/\/+$/, '');
}

/** TODO(owner): paste the client id of "Story Town personal" (Supabase → Authentication → OAuth Apps) here. Public,
 *  not a secret (a public client has none). Until then the sign-in button says so loudly. */
export const STORYTOWN_OAUTH_CLIENT_ID = '6f229333-1882-4e81-a10e-b9d184077c48'; // public client "Story Town personal", registered by the owner 2026-11-26 (not a secret) gitleaks:allow

export const NO_CLIENT_ID = 'This copy has no Story Town sign-in id yet (STORYTOWN_OAUTH_CLIENT_ID in src/lib/personal-account/config.ts, or env NEXT_PUBLIC_STORYTOWN_OAUTH_CLIENT_ID).';

export function oauthClientId(): string {
    const id = process.env.NEXT_PUBLIC_STORYTOWN_OAUTH_CLIENT_ID || STORYTOWN_OAUTH_CLIENT_ID;
    if (!id) throw new Error(NO_CLIENT_ID);
    return id;
}

export const CALLBACK_PATH = '/account/callback';
/** Supabase matches redirect URIs EXACTLY (port included, no wildcards) and allows at most 10 per app, so 3000–3004 × {localhost, 127.0.0.1} are registered (owner 2026-11-26). The sign-in server = the project's own address (the issuer in its tokens), not the vanity name. */
export const SIGN_IN_PORTS = { from: 3000, to: 3004 };

/** The redirect URI for this window, or a plain reason why this address can't sign in. */
export function redirectUriFor(origin: string): string {
    const u = new URL(origin);
    const port = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
    if (u.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(u.hostname) || port < SIGN_IN_PORTS.from || port > SIGN_IN_PORTS.to) {
        throw new Error(`Sign-in works when Story Town runs at http://localhost:${SIGN_IN_PORTS.from}–${SIGN_IN_PORTS.to} (this window is ${u.origin}).`);
    }
    return `http://${u.hostname}:${port}${CALLBACK_PATH}`;
}

/** The licence each person agrees to at first launch (owner 2026-11-24/26: a dated record per person). Change this
 *  when the licence text changes → the gate asks for the tick once more (no new sign-in). */
export const LICENCE_VERSION = 'story-town-community-1.1-2026-11-27';
export const LICENCE_NAME = 'Story Town Community License';

/** The live site's "Create a free account" checkpoint (owner 2026-11-27, shared school computers): it asks "is this
 *  you?" and never drops anyone into someone else's app. The personal copy's button opens accountUrl() + this. */
export const NEW_ACCOUNT_PATH = '/account/new';
export const NEW_ACCOUNT_DONE = 'Your account is ready. Go back to your Story Town app and click "Sign in with Story Town".';
