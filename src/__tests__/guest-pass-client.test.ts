// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   KEY-G1c Part B — browser-side guest pass tests.
   - guest-pass-client.ts: cache read/write, refresh from /api/guest-pass, clear.
   - providerStore.ts: getProviderConfig() overlay for a guest, byte-identical for
     a non-guest, saveProviderConfig() strips the placeholder before persisting.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { initUserScope, scopedKey } from '@/lib/user-storage';

const USER_ID = 'test-guest-user-1';

describe('guest-pass-client', () => {
    beforeEach(() => {
        localStorage.clear();
        initUserScope(USER_ID);
    });
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('getCachedGuestPassStatus() returns {guest:false} when nothing is cached', async () => {
        const { getCachedGuestPassStatus } = await import('@/lib/guest-pass-client');
        expect(getCachedGuestPassStatus()).toEqual({ guest: false });
    });

    it('getCachedGuestPassStatus() reads back whatever is stored under the user-scoped key', async () => {
        const { getCachedGuestPassStatus } = await import('@/lib/guest-pass-client');
        const status = { guest: true, label: 'Test Guest', budgetCents: 500, spentCents: 120, active: true, providers: ['google'] };
        localStorage.setItem(scopedKey('storytown-guest-pass'), JSON.stringify(status));
        expect(getCachedGuestPassStatus()).toEqual(status);
    });

    it('refreshGuestPassStatus() fetches /api/guest-pass, caches the answer, and fires provider-keys-changed', async () => {
        const status = { guest: true, label: 'Test Guest', budgetCents: 500, spentCents: 50, active: true, providers: ['google', 'fal'] };
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => status });
        vi.stubGlobal('fetch', fetchMock);
        const fired = vi.fn();
        window.addEventListener('provider-keys-changed', fired);

        const { refreshGuestPassStatus, getCachedGuestPassStatus } = await import('@/lib/guest-pass-client');
        const result = await refreshGuestPassStatus();

        expect(fetchMock).toHaveBeenCalledWith('/api/guest-pass');
        expect(result).toEqual(status);
        expect(getCachedGuestPassStatus()).toEqual(status);
        expect(fired).toHaveBeenCalled();
        window.removeEventListener('provider-keys-changed', fired);
    });

    it('refreshGuestPassStatus() never fetches while signed out (anon)', async () => {
        initUserScope(null);
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        const { refreshGuestPassStatus } = await import('@/lib/guest-pass-client');
        const result = await refreshGuestPassStatus();
        expect(fetchMock).not.toHaveBeenCalled();
        expect(result).toEqual({ guest: false });
    });

    it('refreshGuestPassStatus() keeps the last cached status on a network failure (never worse than before)', async () => {
        const status = { guest: true, label: 'Test Guest', budgetCents: 500, spentCents: 50, active: true, providers: ['google'] };
        localStorage.setItem(scopedKey('storytown-guest-pass'), JSON.stringify(status));
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
        const { refreshGuestPassStatus } = await import('@/lib/guest-pass-client');
        const result = await refreshGuestPassStatus();
        expect(result).toEqual(status);
    });

    it('clearCachedGuestPassStatus() removes the cached status for the current scope', async () => {
        const { getCachedGuestPassStatus, clearCachedGuestPassStatus } = await import('@/lib/guest-pass-client');
        localStorage.setItem(scopedKey('storytown-guest-pass'), JSON.stringify({ guest: true, providers: ['google'] }));
        clearCachedGuestPassStatus();
        expect(getCachedGuestPassStatus()).toEqual({ guest: false });
    });

    it('initUserScope(null) (sign-out) clears the PREVIOUS account\'s cached guest-pass mirror', async () => {
        localStorage.setItem(scopedKey('storytown-guest-pass'), JSON.stringify({ guest: true, providers: ['google'] }));
        initUserScope(null); // sign out
        expect(localStorage.getItem(`u:${USER_ID}:storytown-guest-pass`)).toBeNull();
    });
});

describe('providerStore — guest-pass overlay (KEY-G1c B2)', () => {
    beforeEach(async () => {
        localStorage.clear();
        initUserScope(USER_ID);
        const { clearCachedGuestPassStatus } = await import('@/lib/guest-pass-client');
        clearCachedGuestPassStatus();
    });

    it('a non-guest config is byte-identical to before — no guest status cached, nothing overlaid', async () => {
        const { getProviderConfig, saveProviderConfig } = await import('@/lib/providerStore');
        const saved = { preferredCloud: 'openai' as const, openaiKey: 'sk-real-key-abc123' };
        saveProviderConfig(saved);
        expect(getProviderConfig()).toEqual({ comfyEnabled: false, ...saved });
    });

    it('a guest config overlays the placeholder on exactly the fields the pass covers', async () => {
        const { scopedKey: sk } = await import('@/lib/user-storage');
        localStorage.setItem(sk('storytown-guest-pass'), JSON.stringify({
            guest: true, label: 'Test Guest', budgetCents: 500, spentCents: 50, active: true, providers: ['google', 'fal'],
        }));
        const { getProviderConfig } = await import('@/lib/providerStore');
        const { GUEST_PASS_PLACEHOLDER } = await import('@/lib/guest-pass-client');
        const cfg = getProviderConfig();
        expect(cfg.googleKey).toBe(GUEST_PASS_PLACEHOLDER);
        expect(cfg.falKey).toBe(GUEST_PASS_PLACEHOLDER);
        // Providers NOT in the guest pass's list are untouched.
        expect(cfg.openaiKey).toBeUndefined();
    });

    it('saveProviderConfig() strips the guest-pass placeholder before persisting — it never reaches localStorage', async () => {
        const { scopedKey: sk } = await import('@/lib/user-storage');
        localStorage.setItem(sk('storytown-guest-pass'), JSON.stringify({
            guest: true, label: 'Test Guest', budgetCents: 500, spentCents: 50, active: true, providers: ['google'],
        }));
        const { getProviderConfig, saveProviderConfig } = await import('@/lib/providerStore');
        const { GUEST_PASS_PLACEHOLDER } = await import('@/lib/guest-pass-client');
        const overlaid = getProviderConfig();
        expect(overlaid.googleKey).toBe(GUEST_PASS_PLACEHOLDER);
        // Something UI code might do: re-save the overlaid config (e.g. after changing an unrelated field).
        saveProviderConfig({ ...overlaid, preferredCloud: 'google' });
        const raw = JSON.parse(localStorage.getItem(sk('storytown-providers')) || '{}');
        expect(raw.googleKey).toBeUndefined();
    });
});
