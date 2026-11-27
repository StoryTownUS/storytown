/* The REAL published Story Town witness key (no mocks). The private half is only in the server env. */
import { describe, it, expect } from 'vitest';
import { STORYTOWN_WITNESS_KEYS, CURRENT_WITNESS_KEY, witnessProblem } from '@/lib/authorship/witness';
import { isPublicJwk, jwkFromSecret, secretKeySigner } from '@/lib/authorship/keys';
import { b64uEncode, witnessBytes, type SealStatement } from '@/lib/authorship';

const st: SealStatement = { v: 'authorship/v1', chain: 'Hq3abcdefghijklmnopqrs', seal: 0, seq: 3, head: 'sha256:' + 'a'.repeat(64), reason: 'export', at: '2026-11-05T15:00:00.000Z', key: 'sha256:' + 'b'.repeat(64) };

describe('published witness key', () => {
    it('is a valid P-256 public key under the current id, and holds no private part', () => {
        const k = STORYTOWN_WITNESS_KEYS[CURRENT_WITNESS_KEY];
        expect(k.alg).toBe('ES256');
        expect(isPublicJwk(k.jwk)).toBe(true);
        expect(JSON.stringify(STORYTOWN_WITNESS_KEYS)).not.toMatch(/"d"/);
        expect(Object.isFrozen(STORYTOWN_WITNESS_KEYS)).toBe(true);
    });
    it('a witness made with any other key under its name is refused', async () => {
        const secret = new Uint8Array(32).fill(3);
        const received = '2026-11-05T15:00:01.000Z';
        const w = { key: CURRENT_WITNESS_KEY, received, sig: b64uEncode(await secretKeySigner(secret).sign(witnessBytes(st, received))) };
        expect(witnessProblem(st, w)).toMatch(/doesn't verify/);
        expect(witnessProblem(st, { ...w, key: 'storytown-witness-x' })).toMatch(/not a published/);
        expect(witnessProblem(st, { ...w, received: 'yesterday' })).toMatch(/malformed/);
        expect(witnessProblem(st, w, { [CURRENT_WITNESS_KEY]: { kind: 'device', alg: 'ES256', jwk: jwkFromSecret(secret) } })).toBeNull();
    });
});
