/* ═══════════════════════════════════════════════════════════════
   Story Town — Guest Pass (browser mirror) — KEY-G1c Part B, B1

   The server (guest-pass.ts) decides who is a guest and what they're allowed to
   spend; this file is just a CACHED, user-scoped mirror of `GET /api/guest-pass`
   so `getProviderConfig()` (providerStore.ts) can answer "do I have a key?"
   synchronously, without a network round-trip on every one of its ~63 call sites.

   House law: NEVER a real provider key crosses the wire here — only names
   (`providers: string[]`) and spend/budget numbers. The actual key swap happens
   server-side in guest-pass.ts's resolveKeyBag/resolveLLMKeyBag.

   Lifecycle:
   - `refreshGuestPassStatus()` is called once after sign-in (auth.tsx, the same
     spot that already calls fetchTier) and again whenever any /api/* response
     comes back 402 (api-auth-fetch.ts — the one place that sees every response).
   - The cache is cleared on sign-out by user-storage.ts's initUserScope (same
     sweep spot that already resets scope on a real→anon transition).
   - Both the refresh and the clear re-fire 'provider-keys-changed' so every
     existing listener (KeyGate, SettingsPanel, the top-bar key light) re-checks.
   ═══════════════════════════════════════════════════════════════ */

import { isPersonalMode } from './personal-mode';
import { scopedKey, getUserId } from '@/lib/user-storage';

const STORAGE_KEY_RAW = 'storytown-guest-pass';

/** Never a real key — only the placeholder `getProviderConfig()` overlays onto a guest's
 *  key fields, so none of the ~63 "do I have a key?" checks in the app says no for a guest.
 *  `saveProviderConfig()` strips it before anything reaches localStorage. */
export const GUEST_PASS_PLACEHOLDER = 'storytown-guest-pass';

/** Mirrors GET /api/guest-pass's shape (getGuestPassStatus, guest-pass.ts). */
export interface GuestPassStatus {
    guest: boolean;
    label?: string;
    budgetCents?: number;
    spentCents?: number;
    active?: boolean;
    /** Provider names StoryTown holds a key for on this guest's behalf — e.g. ['google','fal']. */
    providers?: string[];
}

const NOT_GUEST: GuestPassStatus = { guest: false };

/** Synchronous read of the last-known status — what getProviderConfig() overlays from. */
export function getCachedGuestPassStatus(): GuestPassStatus {
    if (typeof window === 'undefined') return NOT_GUEST;
    try {
        const raw = localStorage.getItem(scopedKey(STORAGE_KEY_RAW));
        if (!raw) return NOT_GUEST;
        const parsed = JSON.parse(raw) as GuestPassStatus;
        return parsed && typeof parsed === 'object' ? parsed : NOT_GUEST;
    } catch {
        return NOT_GUEST;
    }
}

function storeGuestPassStatus(status: GuestPassStatus): void {
    if (typeof window === 'undefined') return;
    try {
        localStorage.setItem(scopedKey(STORAGE_KEY_RAW), JSON.stringify(status));
    } catch { /* quota exceeded — status just won't be cached this session, next refresh retries */ }
    window.dispatchEvent(new CustomEvent('provider-keys-changed'));
}

/** Drop the cached status for the CURRENT scope — called on sign-out before the scope flips. */
export function clearCachedGuestPassStatus(): void {
    if (typeof window === 'undefined') return;
    try { localStorage.removeItem(scopedKey(STORAGE_KEY_RAW)); } catch { /* ignore */ }
}

/**
 * GET /api/guest-pass and cache the answer under this user's scope. Call:
 *  - once after sign-in resolves (auth.tsx, alongside fetchTier)
 *  - whenever any /api/* call returns 402 (api-auth-fetch.ts) — a guest's spend/active
 *    status just changed server-side and the cached overlay is now stale.
 * A network failure keeps the LAST cached answer (loud console warning, never silent) —
 * never worse than before the call: a cache miss just means the user is treated as
 * "no guest pass" until the next successful refresh.
 */
export async function refreshGuestPassStatus(): Promise<GuestPassStatus> {
    if (typeof window === 'undefined' || getUserId() === 'anon' || isPersonalMode()) return NOT_GUEST;
    try {
        const res = await fetch('/api/guest-pass');
        if (!res.ok) {
            console.warn(`[guest-pass-client] GET /api/guest-pass → ${res.status}; keeping last cached status.`);
            return getCachedGuestPassStatus();
        }
        const status = (await res.json()) as GuestPassStatus;
        storeGuestPassStatus(status);
        return status;
    } catch (err) {
        console.warn('[guest-pass-client] could not refresh guest-pass status:', err instanceof Error ? err.message : String(err));
        return getCachedGuestPassStatus();
    }
}
