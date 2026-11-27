import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

/** Live outage 2026-11-04: after the vanity address switch (v2.5.1) every signed-in API call got
 *  401 "unexpected iss": Supabase still writes the permanent <ref>.supabase.co into `iss`. */
const REF = 'abcdefghijklmnopqrst';
const VANITY = 'https://my-project.supabase.co';

async function setup(iss: string) {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256' };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'content-type': 'application/json' } })));
    const token = await new SignJWT({ role: 'authenticated' })
        .setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject('user-1').setAudience('authenticated')
        .setIssuer(iss).setIssuedAt().setExpirationTime('5m').sign(privateKey);
    vi.resetModules();
    return { token, mod: await import('@/lib/jwt-verify') };
}

describe('login check accepts every address of OUR project only', () => {
    afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

    it('vanity env + token issued by the permanent ref address → valid (the live case)', async () => {
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', VANITY); vi.stubEnv('NEXT_PUBLIC_SUPABASE_PROJECT_REF', REF);
        const { token, mod } = await setup(`https://${REF}.supabase.co/auth/v1`);
        expect(await mod.verifyJWT(token)).toMatchObject({ valid: true, sub: 'user-1' });
    });

    it('vanity env + token issued by the vanity address → valid', async () => {
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `${VANITY}/\r\n`); vi.stubEnv('NEXT_PUBLIC_SUPABASE_PROJECT_REF', REF);
        const { token, mod } = await setup(`${VANITY}/auth/v1`);
        expect(await mod.verifyJWT(token)).toMatchObject({ valid: true });
    });

    it("someone else's project → refused", async () => {
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', VANITY); vi.stubEnv('NEXT_PUBLIC_SUPABASE_PROJECT_REF', REF);
        const { token, mod } = await setup('https://otherproject.supabase.co/auth/v1');
        const r = await mod.verifyJWT(token);
        expect(r.valid).toBe(false);
        if (!r.valid) expect(r.reason).toMatch(/iss/);
    });

    it('allowedIssuers lists both addresses', async () => {
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', VANITY); vi.stubEnv('NEXT_PUBLIC_SUPABASE_PROJECT_REF', REF);
        vi.resetModules();
        const { allowedIssuers } = await import('@/lib/jwt-verify');
        expect(allowedIssuers().sort()).toEqual([`${VANITY}/auth/v1`, `https://${REF}.supabase.co/auth/v1`].sort());
    });
});
