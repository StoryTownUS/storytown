/* LOCK (with personal-account-lock.test.tsx): a token from our Supabase OAuth 2.1 Server — the personal copy's account
 * token, a normal Supabase JWT with a `client_id` claim (https://supabase.com/docs/guides/auth/oauth-server/token-security)
 * — passes the live site's middleware login check unchanged (aud authenticated, our issuer). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

describe('live login check accepts the personal copy’s OAuth token', () => {
    afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

    it('ES256 token with client_id + session_id → valid', async () => {
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abcdefghijklmnop.supabase.co');
        const { publicKey, privateKey } = await generateKeyPair('ES256');
        const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256' };
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'content-type': 'application/json' } })));
        const token = await new SignJWT({ role: 'authenticated', client_id: 'client-123', session_id: 's1' })
            .setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject('user-1').setAudience('authenticated')
            .setIssuer('https://abcdefghijklmnop.supabase.co/auth/v1').setIssuedAt().setExpirationTime('5m').sign(privateKey);
        vi.resetModules();
        const { verifyJWT } = await import('@/lib/jwt-verify');
        expect(await verifyJWT(token)).toMatchObject({ valid: true, sub: 'user-1' });
    });
});
