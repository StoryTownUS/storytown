/**
 * Owner 2026-11-03: he signed out, a NEW user signed in on the same browser, and his API keys
 * were there for them. Cause: the anon → account sweep moved `u:anon:storytown-providers` into
 * the new account. Rules: keys never move between scopes; leftovers are never handed to a
 * second account; keys are never saved while signed out; a returning user keeps their keys.
 */
import { describe, it, expect, beforeEach } from 'vitest';

// Minimal browser stand-ins (node env; no jsdom in this repo): a real Storage-like map + window events.
class MemStorage {
    private m = new Map<string, string>();
    get length() { return this.m.size; }
    key(i: number) { return [...this.m.keys()][i] ?? null; }
    getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
    setItem(k: string, v: string) { this.m.set(k, String(v)); }
    removeItem(k: string) { this.m.delete(k); }
    clear() { this.m.clear(); }
}
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = new MemStorage();
g.window = Object.assign(new EventTarget(), { localStorage: g.localStorage });
g.indexedDB = undefined; // IDB sweep is skipped/caught — this test is about the key bag

const { initUserScope, migrateAnonToUser, forgetKeysOnThisBrowser } = await import('@/lib/user-storage');
const { getProviderConfig, saveProviderConfig } = await import('@/lib/providerStore');

const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const B = 'bbbbbbbb-0000-0000-0000-000000000002';

beforeEach(() => { localStorage.clear(); initUserScope(null); });

describe('API keys never cross accounts on a shared browser', () => {
    it('A signs out, NEW user B signs in: B gets none of A\'s keys or leftovers', async () => {
        initUserScope(A); await migrateAnonToUser(A);
        saveProviderConfig({ ...getProviderConfig(), falKey: 'A-SECRET-FAL-KEY-123456' });
        // A signs out; something parks A's data in the signed-out slot (the old leak path)
        initUserScope(null);
        localStorage.setItem('u:anon:storytown-providers', JSON.stringify({ falKey: 'A-SECRET-FAL-KEY-123456' }));
        localStorage.setItem('u:anon:storytown-ad-notes', 'A private note');
        // B: first sign-in on this browser
        initUserScope(B); await migrateAnonToUser(B);
        expect(getProviderConfig().falKey).toBeUndefined();
        expect(localStorage.getItem(`u:${B}:storytown-ad-notes`)).toBeNull();
        expect(localStorage.getItem('u:anon:storytown-providers')).toBeNull();
    });

    it('plain sign out / sign in keeps the user\'s own keys (owner: not removed by default)', async () => {
        initUserScope(A); await migrateAnonToUser(A);
        saveProviderConfig({ ...getProviderConfig(), falKey: 'A-KEY-0000000000000000' });
        initUserScope(null);
        initUserScope(A); await migrateAnonToUser(A);
        expect(getProviderConfig().falKey).toBe('A-KEY-0000000000000000');
    });

    it('"Remove my keys from this browser" deletes them (user\'s choice)', async () => {
        initUserScope(A); await migrateAnonToUser(A);
        saveProviderConfig({ ...getProviderConfig(), falKey: 'A-KEY-0000000000000000' });
        localStorage.setItem('u:anon:storytown-providers', '{"falKey":"stray"}');
        forgetKeysOnThisBrowser();
        expect(localStorage.getItem(`u:${A}:storytown-providers`)).toBeNull();
        expect(localStorage.getItem('u:anon:storytown-providers')).toBeNull();
        initUserScope(null);
        initUserScope(A); await migrateAnonToUser(A);
        expect(getProviderConfig().falKey).toBeUndefined();
    });

    it('keys are never saved while signed out', () => {
        saveProviderConfig({ ...getProviderConfig(), falKey: 'NOBODYS-KEY-000000000000' });
        expect(localStorage.getItem('u:anon:storytown-providers')).toBeNull();
    });

    it('first account on a fresh browser still gets its own pre-sign-in work (never keys)', async () => {
        localStorage.setItem('u:anon:storytown-ad-notes', 'my early note');
        localStorage.setItem('u:anon:storytown-providers', JSON.stringify({ falKey: 'X' }));
        initUserScope(A); await migrateAnonToUser(A);
        expect(localStorage.getItem(`u:${A}:storytown-ad-notes`)).toBe('my early note');
        expect(localStorage.getItem(`u:${A}:storytown-providers`)).toBeNull();
    });
});
